import { getColorOrDefault } from './palette';
import type { BomEntry, Brick, Voxel, VoxelModel } from './types';

interface CandidateSize {
  spanX: number;
  spanZ: number;
  area: number;
}

const EVEN_LAYER_CANDIDATES: CandidateSize[] = [
  { spanX: 4, spanZ: 2, area: 8 },
  { spanX: 2, spanZ: 4, area: 8 },
  { spanX: 3, spanZ: 2, area: 6 },
  { spanX: 2, spanZ: 3, area: 6 },
  { spanX: 2, spanZ: 2, area: 4 },
  { spanX: 4, spanZ: 1, area: 4 },
  { spanX: 1, spanZ: 4, area: 4 },
  { spanX: 3, spanZ: 1, area: 3 },
  { spanX: 1, spanZ: 3, area: 3 },
  { spanX: 2, spanZ: 1, area: 2 },
  { spanX: 1, spanZ: 2, area: 2 },
  { spanX: 1, spanZ: 1, area: 1 },
];

const ODD_LAYER_CANDIDATES: CandidateSize[] = [
  { spanX: 2, spanZ: 4, area: 8 },
  { spanX: 4, spanZ: 2, area: 8 },
  { spanX: 2, spanZ: 3, area: 6 },
  { spanX: 3, spanZ: 2, area: 6 },
  { spanX: 2, spanZ: 2, area: 4 },
  { spanX: 1, spanZ: 4, area: 4 },
  { spanX: 4, spanZ: 1, area: 4 },
  { spanX: 1, spanZ: 3, area: 3 },
  { spanX: 3, spanZ: 1, area: 3 },
  { spanX: 1, spanZ: 2, area: 2 },
  { spanX: 2, spanZ: 1, area: 2 },
  { spanX: 1, spanZ: 1, area: 1 },
];

/**
 * Merges individual voxels layer-by-layer into interlocking standard bricks
 * (2×4, 2×3, 2×2, 1×4, 1×3, 1×2, 1×1).
 * Alternates scan direction and orientation per layer AND rewards placements
 * that cross seam boundaries of the layer directly beneath so the structure locks together.
 */
export function mergeVoxelsIntoBricks(model: VoxelModel): Brick[] {
  const byLayer = new Map<number, Voxel[]>();
  for (const v of model.voxels) {
    let arr = byLayer.get(v.y);
    if (!arr) {
      arr = [];
      byLayer.set(v.y, arr);
    }
    arr.push(v);
  }

  const layers = [...byLayer.keys()].sort((a, b) => a - b);
  const allBricks: Brick[] = [];
  let prevLayerBrickAtCell = new Map<string, string>();
  let brickCounter = 0;

  for (const y of layers) {
    const layerVoxels = byLayer.get(y)!;
    const isOddLayer = y % 2 === 1;
    const candidates = isOddLayer ? ODD_LAYER_CANDIDATES : EVEN_LAYER_CANDIDATES;

    // Index voxels on this layer by "x,z"
    const cellMap = new Map<string, Voxel>();
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const v of layerVoxels) {
      cellMap.set(`${v.x},${v.z}`, v);
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.z < minZ) minZ = v.z;
      if (v.z > maxZ) maxZ = v.z;
    }

    const used = new Set<string>();
    const currentLayerBrickAtCell = new Map<string, string>();

    // Alternate scan traversal on odd/even layers to naturally stagger brick seams
    const zCoords: number[] = [];
    for (let z = minZ; z <= maxZ; z++) zCoords.push(z);
    const xCoords: number[] = [];
    for (let x = minX; x <= maxX; x++) xCoords.push(x);
    if (isOddLayer) {
      xCoords.reverse();
    }

    const outerLoop = isOddLayer ? xCoords : zCoords;
    const innerLoop = isOddLayer ? zCoords : xCoords;

    for (const o of outerLoop) {
      for (const i of innerLoop) {
        const x = isOddLayer ? o : i;
        const z = isOddLayer ? i : o;
        const key = `${x},${z}`;
        if (used.has(key)) continue;
        const anchor = cellMap.get(key);
        if (!anchor) continue;

        let bestCandidate: CandidateSize = { spanX: 1, spanZ: 1, area: 1 };
        let bestScore = -1;

        for (const cand of candidates) {
          // Verify all cells in candidate footprint exist, unused, same color & support flag
          let fits = true;
          const underneathBrickIds = new Set<string>();

          for (let dz = 0; dz < cand.spanZ && fits; dz++) {
            for (let dx = 0; dx < cand.spanX; dx++) {
              const ck = `${x + dx},${z + dz}`;
              if (used.has(ck)) {
                fits = false;
                break;
              }
              const neighbor = cellMap.get(ck);
              if (
                !neighbor ||
                neighbor.colorId !== anchor.colorId ||
                Boolean(neighbor.isSupport) !== Boolean(anchor.isSupport)
              ) {
                fits = false;
                break;
              }
              const belowId = prevLayerBrickAtCell.get(ck);
              if (belowId) underneathBrickIds.add(belowId);
            }
          }

          if (!fits) continue;

          // Score favors larger bricks + bridging multiple bricks underneath (true interlocking)
          // + matching alternating layer orientation
          const orientationBonus =
            (isOddLayer && cand.spanZ > cand.spanX) || (!isOddLayer && cand.spanX > cand.spanZ)
              ? 1.5
              : 0;
          const interlockingBonus = Math.max(0, underneathBrickIds.size - 1) * 2.2;
          const score = cand.area * 3.0 + interlockingBonus + orientationBonus;

          if (score > bestScore) {
            bestScore = score;
            bestCandidate = cand;
          }
        }

        const brickId = `b_${y}_${brickCounter++}`;
        const brick: Brick = {
          id: brickId,
          x,
          y,
          z,
          spanX: bestCandidate.spanX,
          spanZ: bestCandidate.spanZ,
          colorId: anchor.colorId,
          isSupport: anchor.isSupport,
        };
        allBricks.push(brick);

        for (let dz = 0; dz < brick.spanZ; dz++) {
          for (let dx = 0; dx < brick.spanX; dx++) {
            const ck = `${x + dx},${z + dz}`;
            used.add(ck);
            currentLayerBrickAtCell.set(ck, brickId);
          }
        }
      }
    }

    prevLayerBrickAtCell = currentLayerBrickAtCell;
  }

  return allBricks;
}

/**
 * Generates a sorted Bill of Materials (Parça Listesi) grouped by color and canonical brick size.
 */
export function buildBom(bricks: Brick[]): BomEntry[] {
  const map = new Map<string, BomEntry>();

  for (const b of bricks) {
    const spanA = Math.min(b.spanX, b.spanZ);
    const spanB = Math.max(b.spanX, b.spanZ);
    const sizeLabel = `${spanA}×${spanB}`;
    const key = `${b.colorId}|${sizeLabel}|${b.isSupport ? 'sup' : 'std'}`;

    const existing = map.get(key);
    if (existing) {
      existing.count++;
    } else {
      const color = getColorOrDefault(b.colorId);
      map.set(key, {
        colorId: b.colorId,
        colorName: b.isSupport ? `${color.name} (Destek)` : color.name,
        hex: color.hex,
        sizeLabel,
        spanA,
        spanB,
        count: 1,
        isSupport: b.isSupport,
      });
    }
  }

  return [...map.values()].sort((a, b) => {
    if (Boolean(a.isSupport) !== Boolean(b.isSupport)) return a.isSupport ? 1 : -1;
    if (a.colorName !== b.colorName) return a.colorName.localeCompare(b.colorName, 'tr');
    if (b.spanA * b.spanB !== a.spanA * a.spanB) return b.spanA * b.spanB - a.spanA * a.spanB;
    return a.sizeLabel.localeCompare(b.sizeLabel);
  });
}
