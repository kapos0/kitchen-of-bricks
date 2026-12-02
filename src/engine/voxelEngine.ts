import { getColorById, isValidColorId, quantizeGridColors } from './palette';
import type {
  BomEntry,
  Brick,
  BuiltModel,
  ModelRecipe,
  ModelStats,
  OverhangCell,
  VoxelGrid,
} from './types';

export function voxelKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseVoxelKey(key: string): [number, number, number] {
  const parts = key.split(',');
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

export function cloneVoxelGrid(grid: VoxelGrid): VoxelGrid {
  return {
    width: grid.width,
    height: grid.height,
    depth: grid.depth,
    voxels: new Map(grid.voxels),
  };
}

/**
 * Normalizes coordinates so minX = 0, minY = 0 (grounded on build plate), minZ = 0.
 */
export function normalizeVoxelGrid(voxels: Map<string, string>): VoxelGrid {
  if (voxels.size === 0) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const key of voxels.keys()) {
    const [x, y, z] = parseVoxelKey(key);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const shifted = new Map<string, string>();
  for (const [key, colorId] of voxels.entries()) {
    const [x, y, z] = parseVoxelKey(key);
    shifted.set(voxelKey(x - minX, y - minY, z - minZ), isValidColorId(colorId) ? colorId : 'light_gray');
  }

  return {
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    depth: maxZ - minZ + 1,
    voxels: shifted,
  };
}

/**
 * Converts a structured 3D ModelRecipe (add/carve box primitives + detail points) into a normalized VoxelGrid.
 */
export function rasterizeRecipe(recipe: ModelRecipe, maxColors = 8): VoxelGrid {
  const raw = new Map<string, string>();

  // Clamp coordinates to safe bounds (max 32 per axis)
  const clampCoord = (n: number) => Math.max(-4, Math.min(30, Math.round(n)));

  for (const part of recipe.parts) {
    const x0 = clampCoord(Math.min(part.x0, part.x1));
    const x1 = clampCoord(Math.max(part.x0, part.x1));
    const y0 = clampCoord(Math.min(part.y0, part.y1));
    const y1 = clampCoord(Math.max(part.y0, part.y1));
    const z0 = clampCoord(Math.min(part.z0, part.z1));
    const z1 = clampCoord(Math.max(part.z0, part.z1));
    const colorId = isValidColorId(part.colorId) ? part.colorId : 'light_gray';

    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          const key = voxelKey(x, y, z);
          if (part.operation === 'carve') {
            raw.delete(key);
          } else {
            raw.set(key, colorId);
          }
        }
      }
    }
  }

  if (Array.isArray(recipe.details)) {
    for (const d of recipe.details) {
      const x = clampCoord(d.x);
      const y = clampCoord(d.y);
      const z = clampCoord(d.z);
      const colorId = isValidColorId(d.colorId) ? d.colorId : 'black';
      raw.set(voxelKey(x, y, z), colorId);
    }
  }

  const normalized = normalizeVoxelGrid(raw);
  return quantizeGridColors(normalized, maxColors);
}

const NEIGHBORS_6: ReadonlyArray<[number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function findConnectedComponents(voxels: Map<string, string>): string[][] {
  const visited = new Set<string>();
  const components: string[][] = [];

  for (const key of voxels.keys()) {
    if (visited.has(key)) continue;
    const comp: string[] = [];
    const queue: string[] = [key];
    visited.add(key);

    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      comp.push(curr);
      const [x, y, z] = parseVoxelKey(curr);
      for (const [dx, dy, dz] of NEIGHBORS_6) {
        const nk = voxelKey(x + dx, y + dy, z + dz);
        if (voxels.has(nk) && !visited.has(nk)) {
          visited.add(nk);
          queue.push(nk);
        }
      }
    }
    components.push(comp);
  }

  return components;
}

/**
 * Ensures the entire model sits firmly on y = 0 and has zero detached floating islands.
 * Detached clusters are bridged cleanly to the main grounded component via the shortest Manhattan strut.
 */
export function ensureConnectivityAndGrounding(inputGrid: VoxelGrid): VoxelGrid {
  const normalized = normalizeVoxelGrid(inputGrid.voxels);
  if (normalized.voxels.size === 0) return normalized;

  const voxels = new Map(normalized.voxels);
  let components = findConnectedComponents(voxels);

  if (components.length <= 1) {
    return normalized;
  }

  // Sort components: prefer components touching y=0 and larger ones as the main anchor
  components.sort((a, b) => {
    const aGrounded = a.some((k) => parseVoxelKey(k)[1] === 0) ? 1 : 0;
    const bGrounded = b.some((k) => parseVoxelKey(k)[1] === 0) ? 1 : 0;
    if (aGrounded !== bGrounded) return bGrounded - aGrounded;
    return b.length - a.length;
  });

  const mainSet = new Set<string>(components[0]);

  for (let i = 1; i < components.length; i++) {
    const island = components[i];
    // Find closest pair between island and mainSet
    let bestDist = Infinity;
    let bestA: [number, number, number] = parseVoxelKey(island[0]);
    let bestB: [number, number, number] = parseVoxelKey(components[0][0]);
    let bridgeColor = voxels.get(island[0]) ?? 'light_gray';

    const extractBoundaryCoords = (keys: Iterable<string>, lookup: Set<string> | Map<string, string>) => {
      const boundary: Array<[number, number, number]> = [];
      const fallback: Array<[number, number, number]> = [];
      for (const k of keys) {
        const coords = parseVoxelKey(k);
        fallback.push(coords);
        const [x, y, z] = coords;
        let isSurface = false;
        for (const [dx, dy, dz] of NEIGHBORS_6) {
          if (!lookup.has(voxelKey(x + dx, y + dy, z + dz))) {
            isSurface = true;
            break;
          }
        }
        if (isSurface) boundary.push(coords);
      }
      const list = boundary.length > 0 ? boundary : fallback;
      if (list.length <= 160) return list;
      const stride = Math.ceil(list.length / 160);
      const sampled: Array<[number, number, number]> = [];
      for (let idx = 0; idx < list.length; idx += stride) {
        sampled.push(list[idx]);
      }
      return sampled;
    };

    const mainCoords = extractBoundaryCoords(mainSet, mainSet);
    const islandSet = new Set<string>(island);
    const islandCoords = extractBoundaryCoords(island, islandSet);

    outer: for (const a of islandCoords) {
      for (const b of mainCoords) {
        const dist = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
        if (dist < bestDist) {
          bestDist = dist;
          bestA = a;
          bestB = b;
          bridgeColor = voxels.get(voxelKey(a[0], a[1], a[2])) ?? bridgeColor;
          // Minimum Manhattan distance between two 6-disconnected components is 2
          if (bestDist <= 2) break outer;
        }
      }
    }

    // Carve a minimal Manhattan bridge from bestA to bestB (vertical first for structural support)
    let [cx, cy, cz] = bestA;
    while (cy !== bestB[1]) {
      cy += cy < bestB[1] ? 1 : -1;
      const k = voxelKey(cx, cy, cz);
      if (!voxels.has(k)) voxels.set(k, bridgeColor);
      mainSet.add(k);
    }
    while (cx !== bestB[0]) {
      cx += cx < bestB[0] ? 1 : -1;
      const k = voxelKey(cx, cy, cz);
      if (!voxels.has(k)) voxels.set(k, bridgeColor);
      mainSet.add(k);
    }
    while (cz !== bestB[2]) {
      cz += cz < bestB[2] ? 1 : -1;
      const k = voxelKey(cx, cy, cz);
      if (!voxels.has(k)) voxels.set(k, bridgeColor);
      mainSet.add(k);
    }
    for (const k of island) {
      mainSet.add(k);
    }
  }

  return normalizeVoxelGrid(voxels);
}

interface BrickShape {
  sx: number;
  sz: number;
}

const EVEN_LAYER_SHAPES: BrickShape[] = [
  { sx: 6, sz: 2 },
  { sx: 4, sz: 2 },
  { sx: 3, sz: 2 },
  { sx: 2, sz: 2 },
  { sx: 6, sz: 1 },
  { sx: 4, sz: 1 },
  { sx: 3, sz: 1 },
  { sx: 2, sz: 1 },
  { sx: 2, sz: 6 },
  { sx: 2, sz: 4 },
  { sx: 2, sz: 3 },
  { sx: 1, sz: 6 },
  { sx: 1, sz: 4 },
  { sx: 1, sz: 3 },
  { sx: 1, sz: 2 },
  { sx: 1, sz: 1 },
];

const ODD_LAYER_SHAPES: BrickShape[] = [
  { sx: 2, sz: 6 },
  { sx: 2, sz: 4 },
  { sx: 2, sz: 3 },
  { sx: 2, sz: 2 },
  { sx: 1, sz: 6 },
  { sx: 1, sz: 4 },
  { sx: 1, sz: 3 },
  { sx: 1, sz: 2 },
  { sx: 6, sz: 2 },
  { sx: 4, sz: 2 },
  { sx: 3, sz: 2 },
  { sx: 6, sz: 1 },
  { sx: 4, sz: 1 },
  { sx: 3, sz: 1 },
  { sx: 2, sz: 1 },
  { sx: 1, sz: 1 },
];

export function formatBrickType(sizeX: number, sizeZ: number): string {
  const a = Math.min(sizeX, sizeZ);
  const b = Math.max(sizeX, sizeZ);
  return `${a}x${b}`;
}

function mergeLayerVoxels(
  voxels: Map<string, string>,
  y: number,
  width: number,
  depth: number,
): Brick[] {
  const cellCount = width * depth;
  if (cellCount <= 0) return [];

  // Flatten this single Y layer once to eliminate ~100k+ inner-loop string allocations
  const layerColors = new Array<string | undefined>(cellCount);
  let remaining = 0;
  for (let z = 0; z < depth; z++) {
    const rowOffset = z * width;
    for (let x = 0; x < width; x++) {
      const colorId = voxels.get(voxelKey(x, y, z));
      if (colorId) {
        layerColors[rowOffset + x] = colorId;
        remaining++;
      }
    }
  }

  if (remaining === 0) return [];

  const shapes = y % 2 === 0 ? EVEN_LAYER_SHAPES : ODD_LAYER_SHAPES;
  const assigned = new Uint8Array(cellCount);
  const layerBricks: Brick[] = [];

  for (const shape of shapes) {
    if (remaining === 0) break;
    const { sx, sz } = shape;
    if (sx > width || sz > depth) continue;
    const maxZ = depth - sz;
    const maxX = width - sx;

    for (let z = 0; z <= maxZ; z++) {
      if (remaining === 0) break;
      const rowOffset = z * width;
      for (let x = 0; x <= maxX; x++) {
        const baseIdx = rowOffset + x;
        if (assigned[baseIdx]) continue;
        const colorId = layerColors[baseIdx];
        if (!colorId) continue;

        let fits = true;
        for (let dz = 0; dz < sz && fits; dz++) {
          const checkRow = (z + dz) * width + x;
          for (let dx = 0; dx < sx; dx++) {
            const idx = checkRow + dx;
            if (assigned[idx] || layerColors[idx] !== colorId) {
              fits = false;
              break;
            }
          }
        }

        if (fits) {
          for (let dz = 0; dz < sz; dz++) {
            const markRow = (z + dz) * width + x;
            for (let dx = 0; dx < sx; dx++) {
              assigned[markRow + dx] = 1;
            }
          }
          remaining -= sx * sz;
          layerBricks.push({
            id: `b-${y}-${x}-${z}`,
            indexInLayer: 0,
            globalIndex: 0,
            x,
            y,
            z,
            sizeX: sx,
            sizeZ: sz,
            colorId,
            typeLabel: formatBrickType(sx, sz),
          });
          if (remaining === 0) break;
        }
      }
    }
  }

  return layerBricks;
}

/**
 * Smart Hollowing ("Ekonomik Kabuk Modu"):
 * Removes completely enclosed interior voxels invisible from outside, while guaranteeing:
 * 1. Ground layer (y = 0) stays firm for build-plate contact.
 * 2. Per-layer brick & PLA economy guard: never hollows a thin cross-section (e.g. 4x4)
 *    if doing so would shatter 2 big bricks into 4 tiny bricks — hollowing ALWAYS results
 *    in fewer-or-equal bricks AND lower PLA weight than the solid version.
 * 3. Full 6-connectivity preservation: if a stepped-in upper shell (e.g. head on shoulders)
 *    loses direct vertical contact after hollowing, restores the minimal raw anchor voxels
 *    via BFS inside the original solid volume so zero floating shells or orphan bricks occur.
 */
export function hollowVoxels(
  grid: VoxelGrid,
  pitchMm = 8.0,
  toleranceMm = 0.15,
): VoxelGrid {
  const { voxels, width, height, depth } = grid;
  if (voxels.size < 16 || height <= 1) return cloneVoxelGrid(grid);

  const byLayerSolid = Array.from({ length: height }, () => new Map<string, string>());
  const byLayerShell = Array.from({ length: height }, () => new Map<string, string>());

  for (const [key, colorId] of voxels.entries()) {
    const [x, y, z] = parseVoxelKey(key);
    if (y < 0 || y >= height) continue;
    byLayerSolid[y].set(key, colorId);

    if (y === 0) {
      byLayerShell[y].set(key, colorId);
      continue;
    }

    let isExposed = false;
    for (const [dx, dy, dz] of NEIGHBORS_6) {
      if (!voxels.has(voxelKey(x + dx, y + dy, z + dz))) {
        isExposed = true;
        break;
      }
    }
    if (isExposed) {
      byLayerShell[y].set(key, colorId);
    }
  }

  const solidLayerBrickCounts = new Array<number>(height).fill(0);
  const kept = new Map<string, string>();

  const sumLayerPla = (bricks: Brick[]): number => {
    let g = 0;
    for (const b of bricks) {
      g += computeBrickPlaGrams(b.sizeX, b.sizeZ, pitchMm, toleranceMm);
    }
    return g;
  };

  for (let y = 0; y < height; y++) {
    const solidMap = byLayerSolid[y];
    const shellMap = byLayerShell[y];
    if (solidMap.size === 0) continue;

    if (shellMap.size === solidMap.size) {
      for (const [k, c] of solidMap.entries()) kept.set(k, c);
      continue;
    }

    const solidBricks = mergeLayerVoxels(solidMap, y, width, depth);
    const shellBricks = mergeLayerVoxels(shellMap, y, width, depth);
    solidLayerBrickCounts[y] = solidBricks.length;

    const solidPla = sumLayerPla(solidBricks);
    const shellPla = sumLayerPla(shellBricks);

    // Only hollow this layer if it does NOT increase brick count AND strictly saves PLA
    if (shellBricks.length <= solidBricks.length && shellPla < solidPla) {
      for (const [k, c] of shellMap.entries()) kept.set(k, c);
    } else {
      for (const [k, c] of solidMap.entries()) kept.set(k, c);
    }
  }

  // Fast path: if no interior voxels were removed, connectivity is unchanged
  if (kept.size === voxels.size) {
    return { width, height, depth, voxels: kept };
  }

  // Verify 6-connectivity: if any stepped-in shell section became disconnected from the main grounded body,
  // restore the shortest path of original raw voxels connecting it back.
  const rawCompCount = findConnectedComponents(voxels).length;
  const keptComps = findConnectedComponents(kept);
  if (keptComps.length > rawCompCount) {
    keptComps.sort((a, b) => {
      const aGrounded = a.some((k) => parseVoxelKey(k)[1] === 0) ? 1 : 0;
      const bGrounded = b.some((k) => parseVoxelKey(k)[1] === 0) ? 1 : 0;
      if (aGrounded !== bGrounded) return bGrounded - aGrounded;
      return b.length - a.length;
    });

    const mainSet = new Set<string>(keptComps[0]);
    const touchedLayers = new Set<number>();

    for (let i = 1; i < keptComps.length; i++) {
      const parent = new Map<string, string | null>();
      const queue: string[] = [];
      for (const k of keptComps[i]) {
        parent.set(k, null);
        queue.push(k);
      }

      let hit: string | null = null;
      let head = 0;
      while (head < queue.length && !hit) {
        const curr = queue[head++];
        const [x, y, z] = parseVoxelKey(curr);
        for (const [dx, dy, dz] of NEIGHBORS_6) {
          const nk = voxelKey(x + dx, y + dy, z + dz);
          if (!voxels.has(nk) || parent.has(nk)) continue;
          parent.set(nk, curr);
          if (mainSet.has(nk)) {
            hit = nk;
            break;
          }
          queue.push(nk);
        }
      }

      if (hit) {
        let cur: string | null = hit;
        while (cur) {
          if (!kept.has(cur)) {
            kept.set(cur, voxels.get(cur)!);
            touchedLayers.add(parseVoxelKey(cur)[1]);
          }
          mainSet.add(cur);
          cur = parent.get(cur) ?? null;
        }
      }
      for (const k of keptComps[i]) mainSet.add(k);
    }

    // Re-check brick count on any layer touched by bridge restoration;
    // reverting a single layer to solid is a superset so it preserves connectivity while capping brick count.
    for (const y of touchedLayers) {
      const solidCount =
        solidLayerBrickCounts[y] || mergeLayerVoxels(byLayerSolid[y], y, width, depth).length;
      const currentBricks = mergeLayerVoxels(kept, y, width, depth);
      if (currentBricks.length > solidCount) {
        for (const [k, c] of byLayerSolid[y].entries()) {
          kept.set(k, c);
        }
      }
    }
  }

  return {
    width,
    height,
    depth,
    voxels: kept,
  };
}

/**
 * Interlocking Brick Merger:
 * Alternates preferred axis orientation per layer (even layers along X, odd layers along Z)
 * and greedily fits standard bricks from largest (2x6, 2x4, 2x3, 2x2, 1x6, 1x4, 1x3, 1x2) down to 1x1.
 */
export function mergeVoxelsToBricks(grid: VoxelGrid): { bricks: Brick[]; layers: Brick[][] } {
  const layers: Brick[][] = [];
  const allBricks: Brick[] = [];
  let globalIndex = 1;

  for (let y = 0; y < grid.height; y++) {
    const layerBricks = mergeLayerVoxels(grid.voxels, y, grid.width, grid.depth);

    // Sort layer bricks cleanly back-to-front (z ascending), left-to-right (x ascending)
    layerBricks.sort((a, b) => (a.z !== b.z ? a.z - b.z : a.x - b.x));

    layerBricks.forEach((b, idx) => {
      b.indexInLayer = idx + 1;
      b.globalIndex = globalIndex++;
      allBricks.push(b);
    });

    layers.push(layerBricks);
  }

  return { bricks: allBricks, layers };
}

/**
 * Detects overhang cells (voxels at y > 0 with empty space directly below) for Mode B monolithic printing.
 */
export function detectOverhangs(grid: VoxelGrid): OverhangCell[] {
  const overhangs: OverhangCell[] = [];
  for (const key of grid.voxels.keys()) {
    const [x, y, z] = parseVoxelKey(key);
    if (y === 0) continue;
    if (!grid.voxels.has(voxelKey(x, y - 1, z))) {
      // Find lowest solid surface or build plate y = 0 directly below
      let supportBottomY = 0;
      for (let sy = y - 2; sy >= 0; sy--) {
        if (grid.voxels.has(voxelKey(x, sy, z))) {
          supportBottomY = sy + 1;
          break;
        }
      }
      overhangs.push({ x, y, z, supportBottomY });
    }
  }
  return overhangs;
}

export const PLA_DENSITY_G_PER_CM3 = 1.24;

/**
 * Computes the exact physical plastic volume (in mm³) of a single 3D-printable hollow-underside
 * LEGO brick matching stlEngine.ts's addPrintableBrick geometry:
 * top ceiling deck + 4 perimeter walls + underside coupling tubes/ribs + top cylindrical studs.
 */
export function computeBrickPlasticVolumeMm3(
  sizeX: number,
  sizeZ: number,
  pitchMm = 8.0,
  toleranceMm = 0.15,
): number {
  const sx = Math.max(1, Math.round(sizeX));
  const sy = Math.max(1, Math.round(sizeZ));
  const tol = Math.max(0.05, Math.min(0.35, toleranceMm));
  const heightMm = pitchMm * 1.2;
  const outerW = Math.max(1, sx * pitchMm - tol);
  const outerD = Math.max(1, sy * pitchMm - tol);
  const wall = Math.max(1.0, pitchMm * 0.16);
  const roofThickness = Math.max(1.0, pitchMm * 0.15);
  const cavityH = Math.max(0, heightMm - roofThickness);

  // 1. Solid top ceiling slab
  const volCeiling = outerW * outerD * roofThickness;

  // 2. Four perimeter walls enclosing underside socket cavity
  const innerW = Math.max(0, outerW - 2 * wall);
  const innerD = Math.max(0, outerD - 2 * wall);
  const volWalls = (outerW * outerD - innerW * innerD) * cavityH;

  // 3. Underside inner coupling posts/ribs
  let volPosts = 0;
  if (sx >= 2 && sy >= 2) {
    const tubeRadius = Math.max(0.9, pitchMm * 0.34 - tol * 0.5);
    const tubeCount = (sx - 1) * (sy - 1);
    volPosts = tubeCount * Math.PI * tubeRadius * tubeRadius * cavityH;
  } else if (sx > 1 && sy === 1) {
    const ribRadius = Math.max(0.65, pitchMm * 0.17);
    volPosts = (sx - 1) * Math.PI * ribRadius * ribRadius * cavityH;
  } else if (sy > 1 && sx === 1) {
    const ribRadius = Math.max(0.65, pitchMm * 0.17);
    volPosts = (sy - 1) * Math.PI * ribRadius * ribRadius * cavityH;
  }

  // 4. Top cylindrical studs
  const studRadius = Math.max(1.2, (pitchMm * 0.6) / 2 - tol * 0.25);
  const studHeight = pitchMm * 0.2125;
  const volStuds = sx * sy * Math.PI * studRadius * studRadius * studHeight;

  return volCeiling + volWalls + volPosts + volStuds;
}

export function computeBrickPlaGrams(
  sizeX: number,
  sizeZ: number,
  pitchMm = 8.0,
  toleranceMm = 0.15,
): number {
  const cm3 = computeBrickPlasticVolumeMm3(sizeX, sizeZ, pitchMm, toleranceMm) / 1000;
  return cm3 * PLA_DENSITY_G_PER_CM3;
}

export function buildBom(bricks: Brick[], pitchMm = 8.0, toleranceMm = 0.15): BomEntry[] {
  const map = new Map<
    string,
    {
      colorId: string;
      colorName: string;
      hex: string;
      typeLabel: string;
      count: number;
      studsPerBrick: number;
      rawVolumeMm3: number;
    }
  >();

  for (const b of bricks) {
    const key = `${b.colorId}__${b.typeLabel}`;
    const brickVolMm3 = computeBrickPlasticVolumeMm3(b.sizeX, b.sizeZ, pitchMm, toleranceMm);
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      existing.rawVolumeMm3 += brickVolMm3;
    } else {
      const col = getColorById(b.colorId);
      map.set(key, {
        colorId: b.colorId,
        colorName: col.name,
        hex: col.hex,
        typeLabel: b.typeLabel,
        count: 1,
        studsPerBrick: b.sizeX * b.sizeZ,
        rawVolumeMm3: brickVolMm3,
      });
    }
  }

  return [...map.values()]
    .map((item) => {
      const volumeCm3 = Number((item.rawVolumeMm3 / 1000).toFixed(2));
      const estimatedGramsPla = Number(((item.rawVolumeMm3 / 1000) * PLA_DENSITY_G_PER_CM3).toFixed(1));
      return {
        colorId: item.colorId,
        colorName: item.colorName,
        hex: item.hex,
        typeLabel: item.typeLabel,
        count: item.count,
        studsPerBrick: item.studsPerBrick,
        volumeCm3,
        estimatedGramsPla,
      };
    })
    .sort((a, b) => {
      if (a.colorName !== b.colorName) return a.colorName.localeCompare(b.colorName, 'tr');
      if (b.studsPerBrick !== a.studsPerBrick) return b.studsPerBrick - a.studsPerBrick;
      return a.typeLabel.localeCompare(b.typeLabel);
    });
}

export function computeModelStats(
  rawGrid: VoxelGrid,
  finalGrid: VoxelGrid,
  bricks: Brick[],
  overhangs: OverhangCell[],
  pitchMm = 8.0,
  toleranceMm = 0.15,
): ModelStats {
  const brickHeightMm = pitchMm * 1.2; // Standard LEGO 8mm pitch -> 9.6mm height
  const widthMm = Number((finalGrid.width * pitchMm).toFixed(1));
  const depthMm = Number((finalGrid.depth * pitchMm).toFixed(1));
  const heightMm = Number((finalGrid.height * brickHeightMm).toFixed(1));

  const colors = new Set<string>();
  let totalVolumeMm3 = 0;
  for (const b of bricks) {
    colors.add(b.colorId);
    totalVolumeMm3 += computeBrickPlasticVolumeMm3(b.sizeX, b.sizeZ, pitchMm, toleranceMm);
  }

  const rawVolumeCm3 = totalVolumeMm3 / 1000;
  const estimatedVolumeCm3 = Number(rawVolumeCm3.toFixed(1));
  // Exact PLA mass from real hollow-underside brick wall + ceiling + coupling post + stud volume
  const estimatedGramsPla = Number((rawVolumeCm3 * PLA_DENSITY_G_PER_CM3).toFixed(1));
  // Realistic FDM speed (~11–13 g/hour including retractions & stud tops -> ~4.8 min/g + 8 min heat/level)
  const estimatedPrintMinutes = Math.max(12, Math.round(estimatedGramsPla * 4.8 + 8));
  // Average PLA filament price in Turkey: ~850 TRY / 1000g -> 0.85 TRY/g
  const estimatedCostTry = Number((estimatedGramsPla * 0.85).toFixed(1));

  return {
    brickCount: bricks.length,
    voxelCount: finalGrid.voxels.size,
    rawVoxelCount: rawGrid.voxels.size,
    hollowedSavedCount: Math.max(0, rawGrid.voxels.size - finalGrid.voxels.size),
    layerCount: finalGrid.height,
    colorCount: colors.size,
    widthStuds: finalGrid.width,
    heightLayers: finalGrid.height,
    depthStuds: finalGrid.depth,
    widthMm,
    heightMm,
    depthMm,
    estimatedVolumeCm3,
    estimatedGramsPla,
    estimatedPrintMinutes,
    estimatedCostTry,
    overhangCount: overhangs.length,
  };
}

export interface BuildOptions {
  hollowEnabled?: boolean;
  pitchMm?: number;
  toleranceMm?: number;
  maxColors?: number;
  skipConnectivity?: boolean;
}

export function buildModelFromGrid(
  inputGrid: VoxelGrid,
  meta: { title: string; description: string },
  options: BuildOptions = {},
): BuiltModel {
  const hollowEnabled = options.hollowEnabled ?? true;
  const pitchMm = options.pitchMm ?? 8.0;
  const toleranceMm = options.toleranceMm ?? 0.15;

  const connectedRaw = options.skipConnectivity
    ? normalizeVoxelGrid(inputGrid.voxels)
    : ensureConnectivityAndGrounding(inputGrid);

  const finalGrid = hollowEnabled
    ? hollowVoxels(connectedRaw, pitchMm, toleranceMm)
    : cloneVoxelGrid(connectedRaw);
  const { bricks, layers } = mergeVoxelsToBricks(finalGrid);
  const bom = buildBom(bricks, pitchMm, toleranceMm);
  // Detect overhangs on the exterior sculpture (connectedRaw) used by Mode B monolithic STL,
  // NEVER on the hollowed interior cavity!
  const overhangs = detectOverhangs(connectedRaw);
  const stats = computeModelStats(connectedRaw, finalGrid, bricks, overhangs, pitchMm, toleranceMm);

  return {
    title: meta.title,
    description: meta.description,
    rawGrid: connectedRaw,
    finalGrid,
    bricks,
    layers,
    bom,
    overhangs,
    stats,
    hollowEnabled,
    pitchMm,
    toleranceMm,
  };
}

export function buildModelFromRecipe(
  recipe: ModelRecipe,
  options: BuildOptions = {},
): BuiltModel {
  const rawGrid = rasterizeRecipe(recipe, options.maxColors ?? 8);
  return buildModelFromGrid(
    rawGrid,
    { title: recipe.title, description: recipe.description },
    options,
  );
}
