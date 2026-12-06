import { getColorById, isValidColorId, quantizeGridColors } from './palette';
import type {
  BomEntry,
  Brick,
  BrickAssemblyRole,
  BuiltModel,
  ModelRecipe,
  ModelStats,
  OverhangCell,
  PrintProfile,
  SideLockConnector,
  SideLockDirection,
  VoxelGrid,
} from './types';

export interface BrickPhysicalDims {
  tol: number;
  heightRatio: number;
  heightMm: number;
  wall: number;
  roofThickness: number;
  cavityH: number;
  studRadius: number;
  studHeight: number;
  tubeOuterRadius: number;
  tubeInnerRadius: number;
  ribRadius: number;
  slotDepth: number;
  slotBottomZ: number;
  neckHalf: number;
  headHalf: number;
  bossSpanHalf: number;
  bossTotalDepth: number;
}

/**
 * Single source of truth for physical FDM-printable brick geometry shared by
 * voxelEngine.ts (analytical PLA mass) and stlEngine.ts (binary STL mesh builder).
 * - 'standard': Classic LEGO-compatible height (1.2x pitch) with hollow coupling tubes (~20% lighter than solid tubes).
 * - 'eco': Filament-saving thin-wall profile (0.9x height, 2-perimeter 0.84mm walls, 0.80mm deck, hollow rings -> ~45-55% less PLA!).
 */
export function getBrickPhysicalDims(
  pitchMm = 8.0,
  toleranceMm = 0.15,
  printProfile: PrintProfile = 'standard',
): BrickPhysicalDims {
  const tol = Math.max(0.05, Math.min(0.35, toleranceMm));
  const isEco = printProfile === 'eco';
  const heightRatio = isEco ? 0.9 : 1.2;
  const heightMm = pitchMm * heightRatio;
  const wall = isEco ? Math.max(0.8, pitchMm * 0.105) : Math.max(1.0, pitchMm * 0.15);
  const roofThickness = isEco ? Math.max(0.75, pitchMm * 0.1) : Math.max(0.95, pitchMm * 0.14);
  const cavityH = Math.max(0.5, heightMm - roofThickness);
  const studRadius = Math.max(1.1, (pitchMm * (isEco ? 0.58 : 0.6)) / 2 - tol * 0.25);
  const studHeight = pitchMm * (isEco ? 0.175 : 0.2125);

  // Real LEGO hollow underside coupling rings (instead of solid plastic rods)
  const tubeOuterRadius = Math.max(0.9, pitchMm * 0.34 - tol * 0.5);
  const tubeWall = isEco ? Math.max(0.68, pitchMm * 0.088) : Math.max(0.82, pitchMm * 0.105);
  const tubeInnerRadius = tubeOuterRadius > tubeWall + 0.45 ? tubeOuterRadius - tubeWall : 0;
  const ribRadius = isEco ? Math.max(0.52, pitchMm * 0.13) : Math.max(0.62, pitchMm * 0.16);

  // Vertical dovetail connector dimensions (FDM support-free & stud-clearance safe for both profiles)
  const slotDepth = pitchMm * (isEco ? 0.125 : 0.14);
  const slotBottomZ = Math.min(cavityH - 0.75, studHeight + (isEco ? 0.32 : 0.45));
  const neckHalf = pitchMm * 0.13;
  const headHalf = pitchMm * 0.21;
  const bossSpanHalf = Math.min(pitchMm * 0.3, headHalf + (isEco ? 0.55 : 0.75));
  const bossTotalDepth = Math.max(wall + 0.5, slotDepth + (isEco ? 0.75 : 0.95));

  return {
    tol,
    heightRatio,
    heightMm,
    wall,
    roofThickness,
    cavityH,
    studRadius,
    studHeight,
    tubeOuterRadius,
    tubeInnerRadius,
    ribRadius,
    slotDepth,
    slotBottomZ,
    neckHalf,
    headHalf,
    bossSpanHalf,
    bossTotalDepth,
  };
}

export function voxelKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseVoxelKey(key: string): [number, number, number] {
  const c1 = key.indexOf(',');
  const c2 = key.indexOf(',', c1 + 1);
  return [Number(key.slice(0, c1)), Number(key.slice(c1 + 1, c2)), Number(key.slice(c2 + 1))];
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
  const needsShift = minX !== 0 || minY !== 0 || minZ !== 0;
  for (const [key, colorId] of voxels.entries()) {
    const validColor = isValidColorId(colorId) ? colorId : 'light_gray';
    if (!needsShift) {
      shifted.set(key, validColor);
    } else {
      const [x, y, z] = parseVoxelKey(key);
      shifted.set(voxelKey(x - minX, y - minY, z - minZ), validColor);
    }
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

  if (Array.isArray(recipe.parts)) {
    for (const part of recipe.parts) {
      if (
        !part ||
        !Number.isFinite(part.x0) ||
        !Number.isFinite(part.x1) ||
        !Number.isFinite(part.y0) ||
        !Number.isFinite(part.y1) ||
        !Number.isFinite(part.z0) ||
        !Number.isFinite(part.z1)
      ) {
        continue;
      }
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
  }

  if (Array.isArray(recipe.details)) {
    for (const d of recipe.details) {
      if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.y) || !Number.isFinite(d.z)) {
        continue;
      }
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

/**
 * Fast zero-string-allocation 6-connected component counter over flat per-layer occupancy masks.
 */
function countComponentsFromLayerOcc(
  occByLayer: Uint8Array[],
  width: number,
  height: number,
  depth: number,
): number {
  const layerSize = width * depth;
  const totalCells = layerSize * height;
  if (totalCells <= 0) return 0;

  const visited = new Uint8Array(totalCells);
  const queue = new Int32Array(totalCells);
  let compCount = 0;

  for (let y = 0; y < height; y++) {
    const layerOcc = occByLayer[y];
    const yBase = y * layerSize;
    for (let xz = 0; xz < layerSize; xz++) {
      if (!layerOcc[xz]) continue;
      const start = yBase + xz;
      if (visited[start]) continue;

      compCount++;
      visited[start] = 1;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;

      while (head < tail) {
        const curr = queue[head++];
        const cy = (curr / layerSize) | 0;
        const rem = curr - cy * layerSize;
        const cz = (rem / width) | 0;
        const cx = rem - cz * width;

        if (cx + 1 < width) {
          const n = curr + 1;
          if (!visited[n] && occByLayer[cy][rem + 1]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cx > 0) {
          const n = curr - 1;
          if (!visited[n] && occByLayer[cy][rem - 1]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cz + 1 < depth) {
          const n = curr + width;
          if (!visited[n] && occByLayer[cy][rem + width]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cz > 0) {
          const n = curr - width;
          if (!visited[n] && occByLayer[cy][rem - width]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy + 1 < height) {
          const n = curr + layerSize;
          if (!visited[n] && occByLayer[cy + 1][rem]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy > 0) {
          const n = curr - layerSize;
          if (!visited[n] && occByLayer[cy - 1][rem]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
    }
  }

  return compCount;
}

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
  if (normalized.voxels.size <= 1) return normalized;

  const { width, height, depth } = normalized;
  const layerSize = width * depth;
  const totalCells = layerSize * height;
  if (totalCells > 0 && totalCells <= 1_000_000) {
    const occByLayer: Uint8Array[] = Array.from({ length: height }, () => new Uint8Array(layerSize));
    for (const key of normalized.voxels.keys()) {
      const [x, y, z] = parseVoxelKey(key);
      if (x >= 0 && x < width && y >= 0 && y < height && z >= 0 && z < depth) {
        occByLayer[y][z * width + x] = 1;
      }
    }
    if (countComponentsFromLayerOcc(occByLayer, width, height, depth) <= 1) {
      return normalized;
    }
  }

  const voxels = new Map(normalized.voxels);
  const components = findConnectedComponents(voxels);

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
  { sx: 8, sz: 2 },
  { sx: 6, sz: 2 },
  { sx: 4, sz: 2 },
  { sx: 3, sz: 2 },
  { sx: 2, sz: 2 },
  { sx: 8, sz: 1 },
  { sx: 6, sz: 1 },
  { sx: 4, sz: 1 },
  { sx: 3, sz: 1 },
  { sx: 2, sz: 1 },
  { sx: 2, sz: 8 },
  { sx: 2, sz: 6 },
  { sx: 2, sz: 4 },
  { sx: 2, sz: 3 },
  { sx: 1, sz: 8 },
  { sx: 1, sz: 6 },
  { sx: 1, sz: 4 },
  { sx: 1, sz: 3 },
  { sx: 1, sz: 2 },
  { sx: 1, sz: 1 },
];

const ODD_LAYER_SHAPES: BrickShape[] = [
  { sx: 2, sz: 8 },
  { sx: 2, sz: 6 },
  { sx: 2, sz: 4 },
  { sx: 2, sz: 3 },
  { sx: 2, sz: 2 },
  { sx: 1, sz: 8 },
  { sx: 1, sz: 6 },
  { sx: 1, sz: 4 },
  { sx: 1, sz: 3 },
  { sx: 1, sz: 2 },
  { sx: 8, sz: 2 },
  { sx: 6, sz: 2 },
  { sx: 4, sz: 2 },
  { sx: 3, sz: 2 },
  { sx: 8, sz: 1 },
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

interface FlatLayerGrid {
  colorsByLayer: Array<Array<string | undefined>>;
  occByLayer: Uint8Array[];
  counts: Int32Array;
}

function buildFlatLayerGrid(
  voxels: Map<string, string>,
  width: number,
  height: number,
  depth: number,
): FlatLayerGrid {
  const cellCount = width * depth;
  const colorsByLayer: Array<Array<string | undefined>> = Array.from(
    { length: height },
    () => new Array<string | undefined>(cellCount),
  );
  const occByLayer: Uint8Array[] = Array.from({ length: height }, () => new Uint8Array(cellCount));
  const counts = new Int32Array(height);

  for (const [key, colorId] of voxels.entries()) {
    const [x, y, z] = parseVoxelKey(key);
    if (x < 0 || x >= width || y < 0 || y >= height || z < 0 || z >= depth) continue;
    const idx = z * width + x;
    colorsByLayer[y][idx] = colorId;
    occByLayer[y][idx] = 1;
    counts[y]++;
  }

  return { colorsByLayer, occByLayer, counts };
}

function mergeLayerFromFlat(
  layerColors: Array<string | undefined>,
  remaining: number,
  y: number,
  width: number,
  depth: number,
  belowOccupied: Uint8Array | null = null,
): Brick[] {
  const cellCount = width * depth;
  if (cellCount <= 0 || remaining <= 0) return [];

  let totalSupported = 0;
  let totalUnsupported = 0;
  if (belowOccupied) {
    for (let idx = 0; idx < cellCount; idx++) {
      if (layerColors[idx]) {
        if (belowOccupied[idx]) totalSupported++;
        else totalUnsupported++;
      }
    }
  }

  const shapes = y % 2 === 0 ? EVEN_LAYER_SHAPES : ODD_LAYER_SHAPES;

  const runMerge = (useCantileverPass: boolean): Brick[] => {
    const assigned = new Uint8Array(cellCount);
    const layerBricks: Brick[] = [];
    let rem = remaining;
    let unsupRem = totalUnsupported;

    const commitBrick = (x: number, z: number, sx: number, sz: number, colorId: string) => {
      let supportedCells = 0;
      for (let dz = 0; dz < sz; dz++) {
        const markRow = (z + dz) * width + x;
        for (let dx = 0; dx < sx; dx++) {
          const idx = markRow + dx;
          assigned[idx] = 1;
          if (belowOccupied && belowOccupied[idx]) {
            supportedCells++;
          }
        }
      }
      const area = sx * sz;
      rem -= area;
      if (belowOccupied) {
        unsupRem -= area - supportedCells;
      }
      const hasVerticalSupport = y === 0 || !belowOccupied || supportedCells > 0;
      const assemblyRole: BrickAssemblyRole =
        y === 0
          ? 'grounded'
          : !hasVerticalSupport
            ? 'sub-assembly'
            : supportedCells === area
              ? 'supported'
              : 'cantilever';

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
        hasVerticalSupport,
        assemblyRole,
        sideLocks: [],
      });
    };

    if (useCantileverPass && belowOccupied) {
      while (rem > 0 && unsupRem > 0) {
        let bestScore = -1;
        let best: { x: number; z: number; sx: number; sz: number; colorId: string } | null = null;

        for (let sIdx = 0; sIdx < shapes.length; sIdx++) {
          const { sx, sz } = shapes[sIdx];
          const area = sx * sz;
          if (area <= 1 || sx > width || sz > depth) continue;
          const maxZ = depth - sz;
          const maxX = width - sx;
          const orientBonus = sIdx < 8 ? 3 : 0;

          for (let z = 0; z <= maxZ; z++) {
            const rowOffset = z * width;
            for (let x = 0; x <= maxX; x++) {
              const baseIdx = rowOffset + x;
              if (assigned[baseIdx]) continue;
              const colorId = layerColors[baseIdx];
              if (!colorId) continue;

              let fits = true;
              let supCount = 0;
              let unsupCount = 0;
              for (let dz = 0; dz < sz && fits; dz++) {
                const checkRow = (z + dz) * width + x;
                for (let dx = 0; dx < sx; dx++) {
                  const idx = checkRow + dx;
                  if (assigned[idx] || layerColors[idx] !== colorId) {
                    fits = false;
                    break;
                  }
                  if (belowOccupied[idx]) supCount++;
                  else unsupCount++;
                }
              }

              if (fits && supCount > 0 && unsupCount > 0) {
                const score = unsupCount * 22 + area * 14 + supCount * 4 + orientBonus;
                if (score > bestScore) {
                  bestScore = score;
                  best = { x, z, sx, sz, colorId };
                }
              }
            }
          }
        }

        if (!best) break;
        commitBrick(best.x, best.z, best.sx, best.sz, best.colorId);
      }
    }

    for (const shape of shapes) {
      if (rem === 0) break;
      const { sx, sz } = shape;
      if (sx > width || sz > depth) continue;
      const maxZ = depth - sz;
      const maxX = width - sx;

      for (let z = 0; z <= maxZ; z++) {
        if (rem === 0) break;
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
            commitBrick(x, z, sx, sz, colorId);
            if (rem === 0) break;
          }
        }
      }
    }

    return layerBricks;
  };

  // Standard greedy interlocking merge first; only engage cantilever pass when it strictly reduces unsupported bricks!
  const standardBricks = runMerge(false);
  if (!(y > 0 && belowOccupied && totalSupported > 0 && totalUnsupported > 0)) {
    return standardBricks;
  }

  let standardUnsupported = 0;
  for (const b of standardBricks) {
    if (!b.hasVerticalSupport) standardUnsupported++;
  }
  if (standardUnsupported === 0) {
    return standardBricks;
  }

  const cantileverBricks = runMerge(true);
  let cantileverUnsupported = 0;
  for (const b of cantileverBricks) {
    if (!b.hasVerticalSupport) cantileverUnsupported++;
  }

  if (
    cantileverUnsupported < standardUnsupported ||
    (cantileverUnsupported === standardUnsupported &&
      cantileverBricks.length < standardBricks.length)
  ) {
    return cantileverBricks;
  }
  return standardBricks;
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
  printProfile: PrintProfile = 'standard',
): VoxelGrid {
  const { voxels, width, height, depth } = grid;
  if (voxels.size < 16 || height <= 1) return cloneVoxelGrid(grid);

  const cellCount = width * depth;
  const solidFlat = buildFlatLayerGrid(voxels, width, height, depth);
  const byLayerSolid = Array.from({ length: height }, () => new Map<string, string>());
  const byLayerShell = Array.from({ length: height }, () => new Map<string, string>());
  const shellColorsByLayer: Array<Array<string | undefined>> = Array.from(
    { length: height },
    () => new Array<string | undefined>(cellCount),
  );
  const shellOccByLayer: Uint8Array[] = Array.from({ length: height }, () => new Uint8Array(cellCount));
  const shellCounts = new Int32Array(height);

  for (const [key, colorId] of voxels.entries()) {
    const [x, y, z] = parseVoxelKey(key);
    if (x < 0 || x >= width || y < 0 || y >= height || z < 0 || z >= depth) continue;
    const idx = z * width + x;
    byLayerSolid[y].set(key, colorId);

    let isExposed = y === 0;
    if (!isExposed) {
      if (
        x === 0 ||
        x === width - 1 ||
        z === 0 ||
        z === depth - 1 ||
        y === height - 1 ||
        !solidFlat.occByLayer[y][idx - 1] ||
        !solidFlat.occByLayer[y][idx + 1] ||
        !solidFlat.occByLayer[y][idx - width] ||
        !solidFlat.occByLayer[y][idx + width] ||
        !solidFlat.occByLayer[y - 1][idx] ||
        !solidFlat.occByLayer[y + 1][idx]
      ) {
        isExposed = true;
      }
    }
    if (isExposed) {
      byLayerShell[y].set(key, colorId);
      shellColorsByLayer[y][idx] = colorId;
      shellOccByLayer[y][idx] = 1;
      shellCounts[y]++;
    }
  }

  const solidLayerBrickCounts = new Int32Array(height).fill(-1);
  const getSolidBrickCount = (y: number): number => {
    if (solidLayerBrickCounts[y] >= 0) return solidLayerBrickCounts[y];
    const belowMask = y > 0 ? solidFlat.occByLayer[y - 1] : null;
    const bricks = mergeLayerFromFlat(
      solidFlat.colorsByLayer[y],
      solidFlat.counts[y],
      y,
      width,
      depth,
      belowMask,
    );
    solidLayerBrickCounts[y] = bricks.length;
    return bricks.length;
  };

  const kept = new Map<string, string>();
  const keptColorsByLayer: Array<Array<string | undefined>> = new Array(height);
  const keptOccByLayer: Uint8Array[] = new Array(height);
  const keptCounts = new Int32Array(height);
  const layerModified = new Uint8Array(height);

  const sumLayerPla = (bricks: Brick[]): number => {
    let g = 0;
    for (const b of bricks) {
      g += computeBrickPlaGrams(b.sizeX, b.sizeZ, pitchMm, toleranceMm, undefined, printProfile);
    }
    return g;
  };

  for (let y = 0; y < height; y++) {
    const solidMap = byLayerSolid[y];
    const shellMap = byLayerShell[y];
    if (solidMap.size === 0) {
      keptColorsByLayer[y] = solidFlat.colorsByLayer[y];
      keptOccByLayer[y] = solidFlat.occByLayer[y];
      keptCounts[y] = 0;
      continue;
    }

    if (shellMap.size === solidMap.size) {
      for (const [k, c] of solidMap.entries()) kept.set(k, c);
      keptColorsByLayer[y] = solidFlat.colorsByLayer[y];
      keptOccByLayer[y] = solidFlat.occByLayer[y];
      keptCounts[y] = solidFlat.counts[y];
      continue;
    }

    const solidBelowMask = y > 0 ? solidFlat.occByLayer[y - 1] : null;
    const solidBricks = mergeLayerFromFlat(
      solidFlat.colorsByLayer[y],
      solidFlat.counts[y],
      y,
      width,
      depth,
      solidBelowMask,
    );
    solidLayerBrickCounts[y] = solidBricks.length;

    const keptBelowMask = y > 0 ? keptOccByLayer[y - 1] : null;
    const shellBricks = mergeLayerFromFlat(
      shellColorsByLayer[y],
      shellCounts[y],
      y,
      width,
      depth,
      keptBelowMask,
    );

    const solidPla = sumLayerPla(solidBricks);
    const shellPla = sumLayerPla(shellBricks);

    // Only hollow this layer if it does NOT increase brick count AND strictly saves PLA
    if (shellBricks.length <= solidBricks.length && shellPla < solidPla) {
      for (const [k, c] of shellMap.entries()) kept.set(k, c);
      keptColorsByLayer[y] = shellColorsByLayer[y];
      keptOccByLayer[y] = shellOccByLayer[y];
      keptCounts[y] = shellCounts[y];
      layerModified[y] = 1;
    } else {
      for (const [k, c] of solidMap.entries()) kept.set(k, c);
      keptColorsByLayer[y] = solidFlat.colorsByLayer[y];
      keptOccByLayer[y] = solidFlat.occByLayer[y];
      keptCounts[y] = solidFlat.counts[y];
    }
  }

  // Fast path: if no interior voxels were removed, connectivity is unchanged
  if (kept.size === voxels.size) {
    return { width, height, depth, voxels: kept };
  }

  // Verify 6-connectivity: if any stepped-in shell section became disconnected from the main grounded body,
  // restore the shortest path of original raw voxels connecting it back.
  const keptCompCount = countComponentsFromLayerOcc(keptOccByLayer, width, height, depth);
  const rawCompCount =
    keptCompCount <= 1 ? 1 : countComponentsFromLayerOcc(solidFlat.occByLayer, width, height, depth);
  if (keptCompCount > rawCompCount) {
    const keptComps = findConnectedComponents(kept);
    keptComps.sort((a, b) => {
      const aGrounded = a.some((k) => parseVoxelKey(k)[1] === 0) ? 1 : 0;
      const bGrounded = b.some((k) => parseVoxelKey(k)[1] === 0) ? 1 : 0;
      if (aGrounded !== bGrounded) return bGrounded - aGrounded;
      return b.length - a.length;
    });

    const mainSet = new Set<string>(keptComps[0]);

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
            const col = voxels.get(cur)!;
            kept.set(cur, col);
            const [rx, ry, rz] = parseVoxelKey(cur);
            if (rx >= 0 && rx < width && ry >= 0 && ry < height && rz >= 0 && rz < depth) {
              const idx = rz * width + rx;
              keptColorsByLayer[ry][idx] = col;
              if (!keptOccByLayer[ry][idx]) {
                keptOccByLayer[ry][idx] = 1;
                keptCounts[ry]++;
              }
              layerModified[ry] = 1;
            }
          }
          mainSet.add(cur);
          cur = parent.get(cur) ?? null;
        }
      }
      for (const k of keptComps[i]) mainSet.add(k);
    }
  }

  const restoreLayerToSolid = (y: number) => {
    for (const [k, c] of byLayerSolid[y].entries()) {
      kept.set(k, c);
    }
    keptColorsByLayer[y] = solidFlat.colorsByLayer[y];
    keptOccByLayer[y] = solidFlat.occByLayer[y];
    keptCounts[y] = solidFlat.counts[y];
    layerModified[y] = 0;
  };

  // Final economy guard: if hollowing a layer (or removing support under an upper cap layer)
  // caused any layer to require more bricks than the solid baseline, revert that layer (or y-1) to solid.
  for (let y = 0; y < height; y++) {
    if (byLayerSolid[y].size === 0) continue;
    // Skip re-merge when neither this layer nor the supporting layer below was modified
    if (!layerModified[y] && (y === 0 || !layerModified[y - 1])) continue;

    const solidCount = getSolidBrickCount(y);
    const belowMask = y > 0 ? keptOccByLayer[y - 1] : null;
    const currentCount = mergeLayerFromFlat(
      keptColorsByLayer[y],
      keptCounts[y],
      y,
      width,
      depth,
      belowMask,
    ).length;
    if (currentCount > solidCount) {
      restoreLayerToSolid(y);
      if (y > 0 && layerModified[y - 1]) {
        const recheckMask = keptOccByLayer[y - 1];
        if (
          mergeLayerFromFlat(keptColorsByLayer[y], keptCounts[y], y, width, depth, recheckMask)
            .length > solidCount
        ) {
          restoreLayerToSolid(y - 1);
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

interface SharedFaceMatch {
  anchorDir: SideLockDirection;
  targetDir: SideLockDirection;
  /** Shared stud coordinates along the face tangent */
  coords: number[];
  anchorStart: number;
  targetStart: number;
}

function findSharedFaceBetweenBricks(anchor: Brick, target: Brick): SharedFaceMatch | null {
  if (anchor.y !== target.y) return null;

  // Target is to the +X of Anchor
  if (anchor.x + anchor.sizeX === target.x) {
    const z0 = Math.max(anchor.z, target.z);
    const z1 = Math.min(anchor.z + anchor.sizeZ, target.z + target.sizeZ) - 1;
    if (z1 >= z0) {
      const coords: number[] = [];
      for (let z = z0; z <= z1; z++) coords.push(z);
      return { anchorDir: 'x+', targetDir: 'x-', coords, anchorStart: anchor.z, targetStart: target.z };
    }
  }
  // Target is to the -X of Anchor
  if (target.x + target.sizeX === anchor.x) {
    const z0 = Math.max(anchor.z, target.z);
    const z1 = Math.min(anchor.z + anchor.sizeZ, target.z + target.sizeZ) - 1;
    if (z1 >= z0) {
      const coords: number[] = [];
      for (let z = z0; z <= z1; z++) coords.push(z);
      return { anchorDir: 'x-', targetDir: 'x+', coords, anchorStart: anchor.z, targetStart: target.z };
    }
  }
  // Target is to the +Z of Anchor
  if (anchor.z + anchor.sizeZ === target.z) {
    const x0 = Math.max(anchor.x, target.x);
    const x1 = Math.min(anchor.x + anchor.sizeX, target.x + target.sizeX) - 1;
    if (x1 >= x0) {
      const coords: number[] = [];
      for (let x = x0; x <= x1; x++) coords.push(x);
      return { anchorDir: 'z+', targetDir: 'z-', coords, anchorStart: anchor.x, targetStart: target.x };
    }
  }
  // Target is to the -Z of Anchor
  if (target.z + target.sizeZ === anchor.z) {
    const x0 = Math.max(anchor.x, target.x);
    const x1 = Math.min(anchor.x + anchor.sizeX, target.x + target.sizeX) - 1;
    if (x1 >= x0) {
      const coords: number[] = [];
      for (let x = x0; x <= x1; x++) coords.push(x);
      return { anchorDir: 'z-', targetDir: 'z+', coords, anchorStart: anchor.x, targetStart: target.x };
    }
  }
  return null;
}

function pickDovetailPositions(coords: number[]): number[] {
  const n = coords.length;
  if (n <= 0) return [];
  if (n <= 2) return [coords[0]];
  if (n <= 4) return [coords[0], coords[n - 1]];
  // For long shared faces (5-6 studs), inset 1 stud from ends for balanced torque resistance
  return [coords[1], coords[n - 2]];
}

function attachSideLockPair(anchor: Brick, target: Brick, match: SharedFaceMatch): number {
  const picks = pickDovetailPositions(match.coords);
  let added = 0;
  for (const coord of picks) {
    const anchorOffset = coord - match.anchorStart;
    const targetOffset = coord - match.targetStart;
    // Prevent duplicate lock on the exact same cell & face
    const existsOnAnchor = anchor.sideLocks.some(
      (l) => l.dir === match.anchorDir && l.offset === anchorOffset,
    );
    const existsOnTarget = target.sideLocks.some(
      (l) => l.dir === match.targetDir && l.offset === targetOffset,
    );
    if (existsOnAnchor || existsOnTarget) continue;

    anchor.sideLocks.push({
      dir: match.anchorDir,
      offset: anchorOffset,
      kind: 'slot',
      partnerBrickId: target.id,
    });
    target.sideLocks.push({
      dir: match.targetDir,
      offset: targetOffset,
      kind: 'tab',
      partnerBrickId: anchor.id,
    });
    added++;
  }
  return added;
}

/**
 * Interlocking Brick Merger + Hybrid Side-Lock Structural Pass:
 * 1. Alternates preferred axis orientation per layer (X on even, Z on odd) while prioritizing
 *    support-anchored cantilevers whenever a layer overhangs layer y - 1.
 * 2. When sideLocksEnabled is true, detects unsupported bricks (and top layers of side-hung
 *    appendages such as wings) and attaches reciprocal vertical sliding dovetail joints
 *    (female 'slot' on anchored brick, male 'tab' on hanging brick) along hidden internal faces.
 * 3. Orders each layer structurally so anchored ('slot') bricks are always placed before
 *    their mated ('tab') bricks in step-by-step assembly.
 */
export function mergeVoxelsToBricks(
  grid: VoxelGrid,
  sideLocksEnabled = true,
): { bricks: Brick[]; layers: Brick[][]; needsSideLocks: boolean } {
  const layers: Brick[][] = [];
  const allBricks: Brick[] = [];

  const flat = buildFlatLayerGrid(grid.voxels, grid.width, grid.height, grid.depth);

  // Pre-build raw layers first
  for (let y = 0; y < grid.height; y++) {
    const belowMask = y > 0 ? flat.occByLayer[y - 1] : null;
    const layerBricks = mergeLayerFromFlat(
      flat.colorsByLayer[y],
      flat.counts[y],
      y,
      grid.width,
      grid.depth,
      belowMask,
    );
    layers.push(layerBricks);
  }

  // Track which bricks are vertically connected to ground (y = 0) via vertical studs only
  const verticallyGrounded = new Set<string>();
  const layerCellMaps: Array<Array<Brick | undefined>> = [];
  const cellCount = grid.width * grid.depth;

  for (let y = 0; y < grid.height; y++) {
    const map = new Array<Brick | undefined>(cellCount);
    for (const b of layers[y]) {
      for (let dz = 0; dz < b.sizeZ; dz++) {
        const row = (b.z + dz) * grid.width + b.x;
        for (let dx = 0; dx < b.sizeX; dx++) {
          map[row + dx] = b;
        }
      }
    }
    layerCellMaps.push(map);

    for (const b of layers[y]) {
      if (y === 0) {
        verticallyGrounded.add(b.id);
      } else {
        const belowMap = layerCellMaps[y - 1];
        let touchesGrounded = false;
        outer: for (let dz = 0; dz < b.sizeZ; dz++) {
          const row = (b.z + dz) * grid.width + b.x;
          for (let dx = 0; dx < b.sizeX; dx++) {
            const belowBrick = belowMap[row + dx];
            if (belowBrick && verticallyGrounded.has(belowBrick.id)) {
              touchesGrounded = true;
              break outer;
            }
          }
        }
        if (touchesGrounded) {
          verticallyGrounded.add(b.id);
        }
      }
    }
  }

  let globalIndex = 1;

  for (let y = 0; y < grid.height; y++) {
    const layerBricks = layers[y];
    const depthMap = new Map<string, number>();

    if (y === 0) {
      if (grid.height === 1 && sideLocksEnabled && layerBricks.length > 1) {
        // 2D Mosaic Mode (single layer): interlock all adjacent bricks (across & within colors)
        // with a strictly acyclic DAG of vertical sliding dovetail side-locks so each color can be
        // 3D-printed separately on its own plate and snapped together into a rigid 2D sheet.
        const layerMap = layerCellMaps[0];
        const neighborsOf = (brick: Brick): Array<{ brick: Brick; match: SharedFaceMatch }> => {
          const seen = new Set<string>([brick.id]);
          const found: Array<{ brick: Brick; match: SharedFaceMatch }> = [];
          const consider = (x: number, z: number) => {
            if (x < 0 || x >= grid.width || z < 0 || z >= grid.depth) return;
            const other = layerMap[z * grid.width + x];
            if (!other || seen.has(other.id)) return;
            seen.add(other.id);
            const match = findSharedFaceBetweenBricks(brick, other);
            if (match) found.push({ brick: other, match });
          };
          for (let dx = 0; dx < brick.sizeX; dx++) {
            consider(brick.x + dx, brick.z - 1);
            consider(brick.x + dx, brick.z + brick.sizeZ);
          }
          for (let dz = 0; dz < brick.sizeZ; dz++) {
            consider(brick.x - 1, brick.z + dz);
            consider(brick.x + brick.sizeX, brick.z + dz);
          }
          return found;
        };

        const visitOrder = new Map<string, number>();
        let nextOrder = 0;

        // Pick largest top-left brick as primary anchor in each 2D component
        const remainingRoots = [...layerBricks].sort((a, b) => {
          const areaDiff = b.sizeX * b.sizeZ - a.sizeX * a.sizeZ;
          if (areaDiff !== 0) return areaDiff;
          return a.z !== b.z ? a.z - b.z : a.x - b.x;
        });

        for (const root of remainingRoots) {
          if (visitOrder.has(root.id)) continue;
          visitOrder.set(root.id, nextOrder++);
          depthMap.set(root.id, 0);
          root.assemblyRole = 'grounded';

          const queue: Brick[] = [root];
          let head = 0;
          while (head < queue.length) {
            const current = queue[head++];
            const adj = neighborsOf(current)
              .filter((n) => !visitOrder.has(n.brick.id))
              .sort((a, b) => b.match.coords.length - a.match.coords.length);

            for (const cand of adj) {
              if (visitOrder.has(cand.brick.id)) continue;
              const childOrder = nextOrder++;
              visitOrder.set(cand.brick.id, childOrder);

              // Find all already-placed neighbors of cand.brick (strictly lower visitOrder -> DAG)
              const placedParents: Array<{ parent: Brick; match: SharedFaceMatch; score: number }> = [];
              for (const nb of neighborsOf(cand.brick)) {
                const pOrder = visitOrder.get(nb.brick.id);
                if (pOrder === undefined || pOrder >= childOrder) continue;
                const pMatch = findSharedFaceBetweenBricks(nb.brick, cand.brick);
                if (!pMatch) continue;
                const pDepth = depthMap.get(nb.brick.id) ?? 0;
                const crossColorBonus = nb.brick.colorId !== cand.brick.colorId ? 4 : 0;
                const score = pMatch.coords.length * 10 + crossColorBonus - pDepth * 2;
                placedParents.push({ parent: nb.brick, match: pMatch, score });
              }

              placedParents.sort((a, b) => b.score - a.score);
              if (placedParents.length > 0) {
                const primary = placedParents[0];
                const added = attachSideLockPair(primary.parent, cand.brick, primary.match);
                let maxParentDepth = depthMap.get(primary.parent.id) ?? 0;

                // Reinforce with one perpendicular already-placed neighbor so the 2D sheet cannot flex/hinge
                const primaryIsX = primary.match.targetDir === 'x-' || primary.match.targetDir === 'x+';
                for (let pi = 1; pi < placedParents.length; pi++) {
                  const sec = placedParents[pi];
                  const secIsX = sec.match.targetDir === 'x-' || sec.match.targetDir === 'x+';
                  if (secIsX !== primaryIsX) {
                    const secAdded = attachSideLockPair(sec.parent, cand.brick, sec.match);
                    if (secAdded > 0) {
                      maxParentDepth = Math.max(maxParentDepth, depthMap.get(sec.parent.id) ?? 0);
                      break;
                    }
                  }
                }

                if (added > 0) {
                  cand.brick.assemblyRole = 'side-locked';
                }
                depthMap.set(cand.brick.id, maxParentDepth + 1);
              } else {
                depthMap.set(cand.brick.id, 0);
              }
              queue.push(cand.brick);
            }
          }
        }

        // Relax topological depth across all slot -> tab edges so every slot brick precedes its tab brick
        let changed = true;
        for (let iter = 0; iter < layerBricks.length && changed; iter++) {
          changed = false;
          for (const b of layerBricks) {
            const db = depthMap.get(b.id) ?? 0;
            for (const lock of b.sideLocks) {
              if (lock.kind !== 'slot') continue;
              const partnerDepth = depthMap.get(lock.partnerBrickId) ?? 0;
              if (partnerDepth <= db) {
                depthMap.set(lock.partnerBrickId, db + 1);
                changed = true;
              }
            }
          }
        }
      } else {
        for (const b of layerBricks) depthMap.set(b.id, 0);
      }
    } else {
      // Initial anchored set: bricks that have vertical support from y - 1
      const anchoredIds = new Set<string>();
      const queue: Brick[] = [];

      for (const b of layerBricks) {
        if (b.hasVerticalSupport) {
          anchoredIds.add(b.id);
          depthMap.set(b.id, 0);
          queue.push(b);
        }
      }

      if (sideLocksEnabled) {
        // Phase A: BFS from vertically supported bricks to side-lock all unsupported overhanging bricks on this layer
        let head = 0;
        while (head < queue.length) {
          const current = queue[head++];
          const currentDepth = depthMap.get(current.id) ?? 0;

          // Collect unanchored same-layer neighbors sorted by shared contact length (longest edge first for strongest grip)
          const candidates: Array<{ brick: Brick; match: SharedFaceMatch }> = [];
          for (const other of layerBricks) {
            if (anchoredIds.has(other.id)) continue;
            const match = findSharedFaceBetweenBricks(current, other);
            if (match) {
              candidates.push({ brick: other, match });
            }
          }
          candidates.sort((a, b) => b.match.coords.length - a.match.coords.length);

          for (const cand of candidates) {
            if (anchoredIds.has(cand.brick.id)) continue;
            // Find the best ALREADY-anchored neighbor for cand.brick (maximizing shared face contact & preferring lower depth)
            let bestParent = current;
            let bestMatch = cand.match;
            let bestParentScore =
              cand.match.coords.length * 10 - currentDepth * 3 + (verticallyGrounded.has(current.id) ? 6 : 0);

            for (const potential of layerBricks) {
              if (!anchoredIds.has(potential.id) || potential.id === current.id) continue;
              const pMatch = findSharedFaceBetweenBricks(potential, cand.brick);
              if (!pMatch) continue;
              const pDepth = depthMap.get(potential.id) ?? 0;
              const pScore =
                pMatch.coords.length * 10 - pDepth * 3 + (verticallyGrounded.has(potential.id) ? 6 : 0);
              if (pScore > bestParentScore) {
                bestParentScore = pScore;
                bestParent = potential;
                bestMatch = pMatch;
              }
            }

            const added = attachSideLockPair(bestParent, cand.brick, bestMatch);
            if (added > 0) {
              const childDepth = (depthMap.get(bestParent.id) ?? 0) + 1;
              cand.brick.assemblyRole = 'side-locked';
              anchoredIds.add(cand.brick.id);
              depthMap.set(cand.brick.id, childDepth);
              queue.push(cand.brick);

              if (Math.max(cand.brick.sizeX, cand.brick.sizeZ) >= 4) {
                for (const otherParent of layerBricks) {
                  if (otherParent.id === bestParent.id || !anchoredIds.has(otherParent.id)) continue;
                  const opDepth = depthMap.get(otherParent.id) ?? 99;
                  if (opDepth >= childDepth) continue;
                  const opMatch = findSharedFaceBetweenBricks(otherParent, cand.brick);
                  if (opMatch && opMatch.targetDir === bestMatch.targetDir) {
                    attachSideLockPair(otherParent, cand.brick, opMatch);
                  }
                }
              }
            }
          }
        }

        // Phase B: Top-cap reinforcement for multi-layer side-hung appendages (e.g. chicken wings).
        // If a brick is NOT vertically connected to ground AND has no brick directly above it,
        // reinforce it with a side-lock to an adjacent vertically-grounded body brick so the appendage cannot peel outward.
        const aboveMap = y + 1 < grid.height ? layerCellMaps[y + 1] : null;
        for (const b of layerBricks) {
          if (verticallyGrounded.has(b.id)) continue;
          if (b.sideLocks.some((l) => l.kind === 'tab')) continue;

          // Check if this brick is at the top of its ungrounded vertical column
          let hasBrickAbove = false;
          if (aboveMap) {
            for (let dz = 0; dz < b.sizeZ && !hasBrickAbove; dz++) {
              const row = (b.z + dz) * grid.width + b.x;
              for (let dx = 0; dx < b.sizeX; dx++) {
                if (aboveMap[row + dx]) {
                  hasBrickAbove = true;
                  break;
                }
              }
            }
          }
          if (hasBrickAbove) continue;

          let bestAnchor: Brick | null = null;
          let bestMatch: SharedFaceMatch | null = null;
          for (const candidate of layerBricks) {
            if (!verticallyGrounded.has(candidate.id)) continue;
            const match = findSharedFaceBetweenBricks(candidate, b);
            if (match && (!bestMatch || match.coords.length > bestMatch.coords.length)) {
              bestAnchor = candidate;
              bestMatch = match;
            }
          }
          if (bestAnchor && bestMatch) {
            const added = attachSideLockPair(bestAnchor, b, bestMatch);
            if (added > 0) {
              b.assemblyRole = 'side-locked';
              const anchorDepth = depthMap.get(bestAnchor.id) ?? 0;
              depthMap.set(b.id, Math.max(depthMap.get(b.id) ?? 0, anchorDepth + 1));
            }
          }
        }
      }

      // Relax topological depth across all slot -> tab edges (guarantees slot ALWAYS precedes tab even across Phase A + Phase B chains)
      if (sideLocksEnabled) {
        let changed = true;
        for (let iter = 0; iter < layerBricks.length && changed; iter++) {
          changed = false;
          for (const b of layerBricks) {
            const db = depthMap.get(b.id) ?? 0;
            for (const lock of b.sideLocks) {
              if (lock.kind !== 'slot') continue;
              const partnerDepth = depthMap.get(lock.partnerBrickId) ?? 0;
              if (partnerDepth <= db) {
                depthMap.set(lock.partnerBrickId, db + 1);
                changed = true;
              }
            }
          }
        }
      }

      // Any remaining unanchored brick stays 'sub-assembly' and is placed last in the layer
      for (const b of layerBricks) {
        if (!depthMap.has(b.id)) {
          depthMap.set(b.id, 999);
        }
      }
    }

    // Sort layer bricks by structural assembly depth first (anchored/slot before tab!),
    // then back-to-front (z ascending), left-to-right (x ascending).
    layerBricks.sort((a, b) => {
      const da = depthMap.get(a.id) ?? 0;
      const db = depthMap.get(b.id) ?? 0;
      if (da !== db) return da - db;
      return a.z !== b.z ? a.z - b.z : a.x - b.x;
    });

    layerBricks.forEach((b, idx) => {
      b.indexInLayer = idx + 1;
      b.globalIndex = globalIndex++;
      allBricks.push(b);
    });
  }

  return { bricks: allBricks, layers, needsSideLocks: detectNeedsSideLocks(grid, layers, verticallyGrounded) };
}

/**
 * Checks whether the merged layer geometry actually contains any brick that benefits
 * from dovetail side-locks (invariant to the current `sideLocksEnabled` toggle!).
 */
function detectNeedsSideLocks(
  grid: VoxelGrid,
  layers: Brick[][],
  verticallyGrounded: Set<string>,
): boolean {
  if (grid.height === 1) {
    return (layers[0]?.length ?? 0) > 1;
  }

  for (let y = 1; y < grid.height; y++) {
    const layerBricks = layers[y];
    if (!layerBricks || layerBricks.length <= 1) continue;

    // Any unsupported brick sharing a face with a neighbor on this layer benefits from side-locks
    for (const b of layerBricks) {
      if (!b.hasVerticalSupport) {
        for (const other of layerBricks) {
          if (other.id !== b.id && findSharedFaceBetweenBricks(other, b)) {
            return true;
          }
        }
      }
    }

    // Any top-of-appendage ungrounded brick touching a vertically grounded neighbor benefits from side-locks
    const above = y + 1 < grid.height ? layers[y + 1] : [];
    for (const b of layerBricks) {
      if (verticallyGrounded.has(b.id)) continue;
      const hasAbove = above.some(
        (ab) =>
          ab.x < b.x + b.sizeX &&
          ab.x + ab.sizeX > b.x &&
          ab.z < b.z + b.sizeZ &&
          ab.z + ab.sizeZ > b.z,
      );
      if (hasAbove) continue;
      for (const cand of layerBricks) {
        if (verticallyGrounded.has(cand.id) && findSharedFaceBetweenBricks(cand, b)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Resamples any 3D or 2D VoxelGrid cleanly to a new target maximum stud dimension
 * while preserving dominant colors, high-contrast facial accents (eyes), grounding, and connectivity.
 */
export function resampleVoxelGrid(grid: VoxelGrid, targetMaxStuds: number): VoxelGrid {
  if (grid.voxels.size === 0) return cloneVoxelGrid(grid);
  const clampedTarget = Math.max(6, Math.min(40, Math.round(targetMaxStuds)));
  const is2D = grid.height <= 1;
  const currentMax = is2D
    ? Math.max(grid.width, grid.depth)
    : Math.max(grid.width, grid.height, grid.depth);

  if (currentMax <= 0 || currentMax === clampedTarget) {
    return cloneVoxelGrid(grid);
  }

  const factor = clampedTarget / currentMax;
  const nextW = Math.max(2, Math.round(grid.width * factor));
  const nextH = is2D ? 1 : Math.max(3, Math.round(grid.height * factor));
  const nextD = Math.max(2, Math.round(grid.depth * factor));

  const nextVoxels = new Map<string, string>();

  if (factor > 1) {
    // Clean nearest-neighbor upsampling preserves crisp voxel edges and details
    for (let y = 0; y < nextH; y++) {
      const sy = is2D ? 0 : Math.min(grid.height - 1, Math.floor((y / nextH) * grid.height));
      for (let z = 0; z < nextD; z++) {
        const sz = Math.min(grid.depth - 1, Math.floor((z / nextD) * grid.depth));
        for (let x = 0; x < nextW; x++) {
          const sx = Math.min(grid.width - 1, Math.floor((x / nextW) * grid.width));
          const col = grid.voxels.get(voxelKey(sx, sy, sz));
          if (col) {
            nextVoxels.set(voxelKey(x, y, z), col);
          }
        }
      }
    }
  } else {
    // Mode downsampling with high-contrast eye/accent preservation
    for (let y = 0; y < nextH; y++) {
      const sy0 = is2D ? 0 : Math.floor((y / nextH) * grid.height);
      const sy1 = is2D ? 1 : Math.max(sy0 + 1, Math.floor(((y + 1) / nextH) * grid.height));
      for (let z = 0; z < nextD; z++) {
        const sz0 = Math.floor((z / nextD) * grid.depth);
        const sz1 = Math.max(sz0 + 1, Math.floor(((z + 1) / nextD) * grid.depth));
        for (let x = 0; x < nextW; x++) {
          const sx0 = Math.floor((x / nextW) * grid.width);
          const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) / nextW) * grid.width));

          const counts = new Map<string, number>();
          let filled = 0;
          let total = 0;
          for (let sy = sy0; sy < sy1 && sy < grid.height; sy++) {
            for (let sz = sz0; sz < sz1 && sz < grid.depth; sz++) {
              for (let sx = sx0; sx < sx1 && sx < grid.width; sx++) {
                total++;
                const col = grid.voxels.get(voxelKey(sx, sy, sz));
                if (col) {
                  filled++;
                  counts.set(col, (counts.get(col) ?? 0) + 1);
                }
              }
            }
          }

          if (total === 0 || filled / total < 0.34) continue;

          // Prefer front-most (+Z) color bias on exterior cells so facial details stay crisp
          let bestCol = '';
          let bestScore = -1;
          for (const [col, cnt] of counts.entries()) {
            const accentBoost = (col === 'black' || col === 'white') && cnt / filled >= 0.25 ? 1.25 : 1;
            const score = cnt * accentBoost;
            if (score > bestScore) {
              bestScore = score;
              bestCol = col;
            }
          }
          if (bestCol) {
            nextVoxels.set(voxelKey(x, y, z), bestCol);
          }
        }
      }
    }
  }

  const normalized = normalizeVoxelGrid(nextVoxels);
  return ensureConnectivityAndGrounding(normalized);
}

/**
 * Detects overhang cells (voxels at y > 0 with empty space directly below) for Mode B monolithic printing.
 */
export function detectOverhangs(grid: VoxelGrid): OverhangCell[] {
  const { width, height, depth, voxels } = grid;
  const overhangs: OverhangCell[] = [];
  if (height <= 1 || voxels.size === 0) return overhangs;

  const layerSize = width * depth;
  const totalCells = layerSize * height;
  if (totalCells > 0 && totalCells <= 1_000_000) {
    const occ = new Uint8Array(totalCells);
    const coords: Array<[number, number, number]> = [];
    for (const key of voxels.keys()) {
      const c = parseVoxelKey(key);
      const [x, y, z] = c;
      if (x >= 0 && x < width && y >= 0 && y < height && z >= 0 && z < depth) {
        occ[y * layerSize + z * width + x] = 1;
        if (y > 0) coords.push(c);
      }
    }
    for (const [x, y, z] of coords) {
      const xz = z * width + x;
      if (!occ[(y - 1) * layerSize + xz]) {
        let supportBottomY = 0;
        for (let sy = y - 2; sy >= 0; sy--) {
          if (occ[sy * layerSize + xz]) {
            supportBottomY = sy + 1;
            break;
          }
        }
        overhangs.push({ x, y, z, supportBottomY });
      }
    }
    return overhangs;
  }

  for (const key of voxels.keys()) {
    const [x, y, z] = parseVoxelKey(key);
    if (y === 0) continue;
    if (!voxels.has(voxelKey(x, y - 1, z))) {
      // Find lowest solid surface or build plate y = 0 directly below
      let supportBottomY = 0;
      for (let sy = y - 2; sy >= 0; sy--) {
        if (voxels.has(voxelKey(x, sy, z))) {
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
 * Computes exact physical plastic volume delta (in mm³) for vertical dovetail side-locks
 * matching stlEngine.ts's printable dovetail geometry.
 */
export function computeSideLocksPlasticVolumeDeltaMm3(
  sideLocks: SideLockConnector[] | undefined,
  pitchMm = 8.0,
  toleranceMm = 0.15,
  printProfile: PrintProfile = 'standard',
): number {
  if (!sideLocks || sideLocks.length === 0) return 0;
  const dims = getBrickPhysicalDims(pitchMm, toleranceMm, printProfile);
  const { tol, heightMm, wall, slotDepth, slotBottomZ, neckHalf, headHalf, bossSpanHalf, bossTotalDepth } =
    dims;
  const slotH = Math.max(0.8, heightMm - slotBottomZ);

  // Male tab dimensions
  const tabNeckHalf = Math.max(0.55, neckHalf - tol * 0.75);
  const tabHeadHalf = Math.max(tabNeckHalf + 0.3, headHalf - tol * 0.75);
  const tabZ0 = slotBottomZ + tol;
  const tabH = Math.max(0.7, heightMm - tabZ0);
  const tabTrapezoidArea = (tabNeckHalf + tabHeadHalf) * slotDepth;

  // Female slot backing boss dimensions (solid internal reinforcement minus carved dovetail groove)
  const bossSpan = bossSpanHalf * 2;
  const bossExtraDepth = Math.max(0, bossTotalDepth - wall);
  const slotGrooveArea = (neckHalf + headHalf) * slotDepth;

  let delta = 0;
  for (const lock of sideLocks) {
    if (lock.kind === 'tab') {
      delta += tabTrapezoidArea * tabH * 0.9;
    } else {
      const addedBoss = bossSpan * bossExtraDepth * slotH;
      const carvedGroove = slotGrooveArea * slotH;
      delta += addedBoss - carvedGroove;
    }
  }
  return delta;
}

/**
 * Computes the exact physical plastic volume (in mm³) of a single 3D-printable hollow-underside
 * LEGO brick matching stlEngine.ts's addPrintableBrick geometry:
 * top ceiling deck + 4 perimeter walls + hollow underside coupling tubes/ribs + top studs + optional dovetail locks.
 */
export function computeBrickPlasticVolumeMm3(
  sizeX: number,
  sizeZ: number,
  pitchMm = 8.0,
  toleranceMm = 0.15,
  sideLocks?: SideLockConnector[],
  printProfile: PrintProfile = 'standard',
): number {
  const sx = Math.max(1, Math.round(sizeX));
  const sy = Math.max(1, Math.round(sizeZ));
  const dims = getBrickPhysicalDims(pitchMm, toleranceMm, printProfile);
  const {
    tol,
    wall,
    roofThickness,
    cavityH,
    studRadius,
    studHeight,
    tubeOuterRadius,
    tubeInnerRadius,
    ribRadius,
  } = dims;

  const outerW = Math.max(1, sx * pitchMm - tol);
  const outerD = Math.max(1, sy * pitchMm - tol);

  // 1. Solid top ceiling slab
  const volCeiling = outerW * outerD * roofThickness;

  // 2. Four perimeter walls enclosing underside socket cavity
  const innerW = Math.max(0, outerW - 2 * wall);
  const innerD = Math.max(0, outerD - 2 * wall);
  const volWalls = (outerW * outerD - innerW * innerD) * cavityH;

  // 3. Hollow underside coupling rings (real LEGO hollow tubes!) or slim ribs
  let volPosts = 0;
  if (sx >= 2 && sy >= 2) {
    const tubeCount = (sx - 1) * (sy - 1);
    const ringArea = Math.PI * (tubeOuterRadius * tubeOuterRadius - tubeInnerRadius * tubeInnerRadius);
    volPosts = tubeCount * ringArea * cavityH;
  } else if (sx > 1 && sy === 1) {
    volPosts = (sx - 1) * Math.PI * ribRadius * ribRadius * cavityH;
  } else if (sy > 1 && sx === 1) {
    volPosts = (sy - 1) * Math.PI * ribRadius * ribRadius * cavityH;
  }

  // 4. Top cylindrical studs
  const volStuds = sx * sy * Math.PI * studRadius * studRadius * studHeight;

  const lockDelta = computeSideLocksPlasticVolumeDeltaMm3(sideLocks, pitchMm, toleranceMm, printProfile);

  return Math.max(1, volCeiling + volWalls + volPosts + volStuds + lockDelta);
}

export function computeBrickPlaGrams(
  sizeX: number,
  sizeZ: number,
  pitchMm = 8.0,
  toleranceMm = 0.15,
  sideLocks?: SideLockConnector[],
  printProfile: PrintProfile = 'standard',
): number {
  const cm3 =
    computeBrickPlasticVolumeMm3(sizeX, sizeZ, pitchMm, toleranceMm, sideLocks, printProfile) / 1000;
  return cm3 * PLA_DENSITY_G_PER_CM3;
}

export function getBomTypeLabel(brick: Brick): string {
  return brick.sideLocks.length > 0 ? `${brick.typeLabel} (Kilitli)` : brick.typeLabel;
}

export function buildBom(
  bricks: Brick[],
  pitchMm = 8.0,
  toleranceMm = 0.15,
  printProfile: PrintProfile = 'standard',
): BomEntry[] {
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
    const label = getBomTypeLabel(b);
    const key = `${b.colorId}__${label}`;
    const brickVolMm3 = computeBrickPlasticVolumeMm3(
      b.sizeX,
      b.sizeZ,
      pitchMm,
      toleranceMm,
      b.sideLocks,
      printProfile,
    );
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
        typeLabel: label,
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
  printProfile: PrintProfile = 'standard',
  needsSideLocks = false,
): ModelStats {
  const dims = getBrickPhysicalDims(pitchMm, toleranceMm, printProfile);
  const brickHeightMm = dims.heightMm;
  const widthMm = Number((finalGrid.width * pitchMm).toFixed(1));
  const depthMm = Number((finalGrid.depth * pitchMm).toFixed(1));
  const heightMm = Number((finalGrid.height * brickHeightMm).toFixed(1));

  const colors = new Set<string>();
  let totalVolumeMm3 = 0;
  let unsupportedBrickCount = 0;
  let sideLockTabCount = 0;
  let sideLockedBrickCount = 0;
  let subAssemblyBrickCount = 0;

  for (const b of bricks) {
    colors.add(b.colorId);
    totalVolumeMm3 += computeBrickPlasticVolumeMm3(
      b.sizeX,
      b.sizeZ,
      pitchMm,
      toleranceMm,
      b.sideLocks,
      printProfile,
    );
    if (!b.hasVerticalSupport) unsupportedBrickCount++;
    if (b.assemblyRole === 'side-locked') sideLockedBrickCount++;
    if (b.assemblyRole === 'sub-assembly') subAssemblyBrickCount++;
    for (const l of b.sideLocks) {
      if (l.kind === 'tab') sideLockTabCount++;
    }
  }

  const rawVolumeCm3 = totalVolumeMm3 / 1000;
  const estimatedVolumeCm3 = Number(rawVolumeCm3.toFixed(1));
  const estimatedGramsPla = Number((rawVolumeCm3 * PLA_DENSITY_G_PER_CM3).toFixed(1));
  const estimatedPrintMinutes = Math.max(12, Math.round(estimatedGramsPla * 4.8 + 8));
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
    unsupportedBrickCount,
    sideLockPairCount: sideLockTabCount,
    sideLockedBrickCount,
    subAssemblyBrickCount,
    needsSideLocks: needsSideLocks || sideLockTabCount > 0,
  };
}

export interface BuildOptions {
  hollowEnabled?: boolean;
  sideLocksEnabled?: boolean;
  pitchMm?: number;
  toleranceMm?: number;
  printProfile?: PrintProfile;
  maxColors?: number;
  skipConnectivity?: boolean;
}

export function buildModelFromGrid(
  inputGrid: VoxelGrid,
  meta: { title: string; description: string },
  options: BuildOptions = {},
): BuiltModel {
  const hollowEnabled = options.hollowEnabled ?? true;
  const sideLocksEnabled = options.sideLocksEnabled ?? true;
  const pitchMm = options.pitchMm ?? 8.0;
  const toleranceMm = options.toleranceMm ?? 0.15;
  const printProfile: PrintProfile = options.printProfile ?? 'standard';

  const connectedRaw = options.skipConnectivity
    ? normalizeVoxelGrid(inputGrid.voxels)
    : ensureConnectivityAndGrounding(inputGrid);

  const finalGrid = hollowEnabled
    ? hollowVoxels(connectedRaw, pitchMm, toleranceMm, printProfile)
    : cloneVoxelGrid(connectedRaw);
  const { bricks, layers, needsSideLocks } = mergeVoxelsToBricks(finalGrid, sideLocksEnabled);
  const bom = buildBom(bricks, pitchMm, toleranceMm, printProfile);
  // Detect overhangs on the exterior sculpture (connectedRaw) used by Mode B monolithic STL,
  // NEVER on the hollowed interior cavity!
  const overhangs = detectOverhangs(connectedRaw);
  const stats = computeModelStats(
    connectedRaw,
    finalGrid,
    bricks,
    overhangs,
    pitchMm,
    toleranceMm,
    printProfile,
    needsSideLocks,
  );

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
    sideLocksEnabled,
    pitchMm,
    toleranceMm,
    printProfile,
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
