import type { ModelStyle, PixelGrid, Voxel, VoxelModel } from './types';

export function voxelKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/**
 * Computes distance-to-transparent-edge (in grid cells) for every filled cell
 * using two-pass chamfer/Euclidean approximation, giving plump, rounded 3D volumes
 * rather than flat extruded slabs.
 */
function computeEdgeDistanceMap(grid: PixelGrid, bottomFilledRow: number): Float32Array {
  const { width, height, cells } = grid;
  const dist = new Float32Array(width * height);
  const INF = 1e6;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (cells[idx] === null) {
        dist[idx] = 0;
      } else if (x === 0 || y === 0 || x === width - 1) {
        dist[idx] = 1;
      } else if (y === height - 1 && y !== bottomFilledRow) {
        dist[idx] = 1;
      } else {
        dist[idx] = INF;
      }
    }
  }

  // Forward pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
      if (y > 0) d = Math.min(d, dist[idx - width] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[idx - width - 1] + 1.414);
      if (x + 1 < width && y > 0) d = Math.min(d, dist[idx - width + 1] + 1.414);
      dist[idx] = d;
    }
  }

  // Backward pass (skip pinching upward from floor below bottomFilledRow so base stays solid)
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const idx = y * width + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x + 1 < width) d = Math.min(d, dist[idx + 1] + 1);
      if (y + 1 < height && y < bottomFilledRow) d = Math.min(d, dist[idx + width] + 1);
      if (x + 1 < width && y + 1 < height && y < bottomFilledRow) {
        d = Math.min(d, dist[idx + width + 1] + 1.414);
      }
      if (x > 0 && y + 1 < height && y < bottomFilledRow) {
        d = Math.min(d, dist[idx + width - 1] + 1.414);
      }
      dist[idx] = d;
    }
  }

  // Grounded base stabilization: ensure bottom-most contact row doesn't pinch thinner
  // than the layer directly above it.
  if (bottomFilledRow > 0) {
    for (let x = 0; x < width; x++) {
      const idx = bottomFilledRow * width + x;
      const aboveIdx = (bottomFilledRow - 1) * width + x;
      if (cells[idx] !== null && cells[aboveIdx] !== null) {
        dist[idx] = Math.max(dist[idx], dist[aboveIdx] * 0.92);
      }
    }
  }

  // Two-pass 3x3 Gaussian-like smoothing over filled cells to eliminate bumpy photo-edge ridges
  let current = dist;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(current.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (cells[idx] === null) continue;
        let sum = 0;
        let wSum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (cells[nIdx] === null) continue;
            const wt = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
            sum += current[nIdx] * wt;
            wSum += wt;
          }
        }
        next[idx] = wSum > 0 ? sum / wSum : current[idx];
      }
    }
    current = next;
  }

  return current;
}

/**
 * Computes a clean back-side color for each cell so small isolated front facial
 * accents (like eyes/nose completely surrounded by head/body color) stay on the
 * front of the 3D figurine instead of showing duplicate eyes on the back of the head.
 */
function resolveBackFaceColor(
  grid: PixelGrid,
  gx: number,
  gy: number,
  frontColorId: string,
  edgeDist: number
): string {
  if (edgeDist < 1.8) return frontColorId;
  const { width, height, cells } = grid;

  // Check 5x5 local neighborhood for dominant surrounding body/head color
  const counts = new Map<string, number>();
  let totalFilled = 0;
  let sameAsFront = 0;
  for (let dy = -2; dy <= 2; dy++) {
    const ny = gy + dy;
    if (ny < 0 || ny >= height) continue;
    for (let dx = -2; dx <= 2; dx++) {
      const nx = gx + dx;
      if (nx < 0 || nx >= width) continue;
      const cid = cells[ny * width + nx];
      if (!cid) continue;
      totalFilled++;
      if (cid === frontColorId) sameAsFront++;
      else counts.set(cid, (counts.get(cid) ?? 0) + 1);
    }
  }

  // Only replace small localized front details (<= 22% of 5x5 neighborhood)
  // surrounded strongly (>= 55%) by one dominant body color
  if (totalFilled >= 12 && sameAsFront / totalFilled <= 0.25) {
    let bestId = frontColorId;
    let bestCount = 0;
    for (const [cid, cnt] of counts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestId = cid;
      }
    }
    if (bestCount / totalFilled >= 0.52) {
      return bestId;
    }
  }

  return frontColorId;
}

/**
 * Finds the dominant color in a grid (used for mug interior/handle fallback).
 */
function dominantColor(grid: PixelGrid): string {
  const freq = new Map<string, number>();
  for (const c of grid.cells) {
    if (c) freq.set(c, (freq.get(c) ?? 0) + 1);
  }
  let best = 'white';
  let bestCount = -1;
  for (const [id, count] of freq.entries()) {
    if (count > bestCount) {
      bestCount = count;
      best = id;
    }
  }
  return best;
}

/**
 * Generates a charming, volumetric 3D voxel model from a 2D pixel grid.
 * Produces plump, smoothly rounded collectible figurines with grounded bases,
 * monotone-stepped sculptural contours, and clean front/back color distribution.
 */
export function buildVoxelModel(
  grid: PixelGrid,
  style: ModelStyle,
  isHollow: boolean,
  depthScale = 1.0
): VoxelModel {
  if (style === 'mug') {
    return buildMugModel(grid, isHollow);
  }

  const { width, height, cells } = grid;

  // Map filled grid rows so bottom-most filled pixel rests flush on y = 0
  let bottomFilledRow = height - 1;
  let topFilledRow = 0;
  let hasAny = false;
  for (let gy = 0; gy < height; gy++) {
    for (let gx = 0; gx < width; gx++) {
      if (cells[gy * width + gx] !== null) {
        if (!hasAny) {
          topFilledRow = gy;
          hasAny = true;
        }
        bottomFilledRow = gy;
      }
    }
  }

  if (!hasAny) {
    return {
      width,
      height: 1,
      depth: 1,
      voxels: [],
      solidVoxelCount: 0,
      isHollow,
      style,
    };
  }

  const distMap = computeEdgeDistanceMap(grid, bottomFilledRow);

  let maxDist = 1;
  for (let i = 0; i < distMap.length; i++) {
    if (distMap[i] > maxDist) maxDist = distMap[i];
  }
  // Cap effective normalization radius so thin ears/limbs & wide torsos stay balanced
  const effectiveMaxDist = Math.min(maxDist, Math.max(3, width * 0.28));

  // Balanced Z thickness proportional to grid size (avoids overly bloated slabs on large grids)
  const rawHalfDepth =
    style === 'sculpture'
      ? Math.round(width * 0.25 * depthScale)
      : Math.round(width * 0.19 * depthScale);
  const baseHalfDepth = Math.max(
    2,
    Math.min(Math.max(4, Math.round(width * 0.24 * depthScale)), rawHalfDepth)
  );
  const totalDepth = baseHalfDepth * 2 + 1;
  const centerZ = baseHalfDepth;

  // Compute integer halfSpan field first, then enforce <= 1 voxel step difference
  // between adjacent cells so the 3D contour never forms harsh abrupt cliffs.
  const halfSpanGrid = new Int32Array(width * height);
  for (let gy = topFilledRow; gy <= bottomFilledRow; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const idx = gy * width + gx;
      if (!cells[idx]) continue;
      const d = distMap[idx];
      const norm = Math.min(1, Math.max(0, (d - 0.85) / Math.max(1.2, effectiveMaxDist - 0.85)));
      const curve = style === 'sculpture' ? Math.pow(norm, 0.58) : Math.pow(norm, 0.68);
      halfSpanGrid[idx] = Math.max(1, Math.round(1 + curve * (baseHalfDepth - 1)));
    }
  }

  // Monotone relaxation: clamp neighbor jumps to at most 1 voxel per grid step
  for (let iter = 0; iter < 2; iter++) {
    for (let gy = topFilledRow; gy <= bottomFilledRow; gy++) {
      for (let gx = 0; gx < width; gx++) {
        const idx = gy * width + gx;
        const hVal = halfSpanGrid[idx];
        if (hVal === 0) continue;
        let minNb = hVal;
        if (gx > 0 && halfSpanGrid[idx - 1] > 0) minNb = Math.min(minNb, halfSpanGrid[idx - 1]);
        if (gx + 1 < width && halfSpanGrid[idx + 1] > 0) minNb = Math.min(minNb, halfSpanGrid[idx + 1]);
        if (gy > topFilledRow && halfSpanGrid[idx - width] > 0) minNb = Math.min(minNb, halfSpanGrid[idx - width]);
        if (gy < bottomFilledRow && halfSpanGrid[idx + width] > 0) minNb = Math.min(minNb, halfSpanGrid[idx + width]);
        if (hVal > minNb + 1) {
          halfSpanGrid[idx] = minNb + 1;
        }
      }
    }
  }

  const modelHeight = bottomFilledRow - topFilledRow + 1;
  const voxelMap = new Map<string, Voxel>();

  for (let gy = topFilledRow; gy <= bottomFilledRow; gy++) {
    const y = bottomFilledRow - gy; // y=0 at bottom build plate
    for (let gx = 0; gx < width; gx++) {
      const idx = gy * width + gx;
      const frontColorId = cells[idx];
      if (!frontColorId) continue;

      const halfSpan = halfSpanGrid[idx];
      const zMin = Math.max(0, centerZ - halfSpan);
      const zMax = Math.min(totalDepth - 1, centerZ + halfSpan);
      const backColorId = resolveBackFaceColor(grid, gx, gy, frontColorId, distMap[idx]);

      for (let z = zMin; z <= zMax; z++) {
        // Keep facial details crisp on front half (z >= centerZ), clean body color on back
        const colorId = z < centerZ ? backColorId : frontColorId;
        voxelMap.set(voxelKey(gx, y, z), {
          x: gx,
          y,
          z,
          colorId,
        });
      }
    }
  }

  const solidVoxels = Array.from(voxelMap.values());
  const solidVoxelCount = solidVoxels.length;
  const finalVoxels = isHollow ? hollowOutVoxels(solidVoxels, false) : solidVoxels;

  return {
    width,
    height: modelHeight,
    depth: totalDepth,
    voxels: finalVoxels,
    solidVoxelCount,
    isHollow,
    style,
  };
}

/**
 * Builds a cute 3D cylindrical mug with the pixel art wrapped onto the cylinder surface
 * and a chunky ergonomic handle on the right side.
 */
function buildMugModel(grid: PixelGrid, isHollow: boolean): VoxelModel {
  const { width, height, cells } = grid;
  const radius = Math.max(4, Math.min(10, Math.round(width * 0.36)));
  const wallThickness = isHollow ? 1.55 : radius + 1;
  const mugHeight = Math.max(8, Math.min(20, Math.round(height * 0.85)));
  const handleExtraX = Math.max(3, Math.round(radius * 0.55));
  const cx = radius;
  const cz = radius;
  const baseColor = dominantColor(grid);

  // Extract non-empty rows from grid to map cleanly onto the mug body
  let minRow = height;
  let maxRow = -1;
  let minCol = width;
  let maxCol = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (cells[y * width + x] !== null) {
        minRow = Math.min(minRow, y);
        maxRow = Math.max(maxRow, y);
        minCol = Math.min(minCol, x);
        maxCol = Math.max(maxCol, x);
      }
    }
  }
  if (maxRow < minRow) {
    minRow = 0;
    maxRow = height - 1;
    minCol = 0;
    maxCol = width - 1;
  }
  const spanRow = Math.max(1, maxRow - minRow + 1);
  const spanCol = Math.max(1, maxCol - minCol + 1);

  const solidMap = new Map<string, Voxel>();
  const finalMap = new Map<string, Voxel>();

  const innerR = Math.max(1.5, radius - wallThickness);

  for (let y = 0; y < mugHeight; y++) {
    const gy = minRow + Math.min(spanRow - 1, Math.floor(((mugHeight - 1 - y) / mugHeight) * spanRow));
    for (let z = 0; z <= radius * 2; z++) {
      for (let x = 0; x <= radius * 2; x++) {
        const dx = x - cx;
        const dz = z - cz;
        const r = Math.hypot(dx, dz);
        if (r > radius + 0.35) continue;

        // Cylindrical angle mapped to front face artwork
        const angle = Math.atan2(dx, dz); // 0 at +Z front
        const u = ((angle / (Math.PI * 2)) + 1.5) % 1; // wraps nicely around
        const gx = minCol + Math.min(spanCol - 1, Math.floor(u * spanCol));
        const sampled = cells[gy * width + gx] ?? baseColor;

        const key = voxelKey(x, y, z);
        const voxel: Voxel = { x, y, z, colorId: sampled };
        solidMap.set(key, voxel);

        // If hollow, keep floor (y <= 1) and outer circular wall (r >= innerR)
        if (!isHollow || y <= 1 || r >= innerR) {
          finalMap.set(key, voxel);
        }
      }
    }
  }

  // Sculpted C-handle attached on the +X side of the mug
  const handleBottom = Math.max(2, Math.floor(mugHeight * 0.22));
  const handleTop = Math.min(mugHeight - 2, Math.ceil(mugHeight * 0.78));
  const handleOuterX = cx + radius + handleExtraX;

  for (let y = handleBottom; y <= handleTop; y++) {
    const isArm = y === handleBottom || y === handleTop;
    for (let z = cz - 1; z <= cz + 1; z++) {
      if (isArm) {
        for (let x = cx + radius - 1; x <= handleOuterX; x++) {
          const key = voxelKey(x, y, z);
          const v: Voxel = { x, y, z, colorId: baseColor };
          solidMap.set(key, v);
          finalMap.set(key, v);
        }
      } else {
        for (let x = handleOuterX - 1; x <= handleOuterX; x++) {
          const key = voxelKey(x, y, z);
          const v: Voxel = { x, y, z, colorId: baseColor };
          solidMap.set(key, v);
          finalMap.set(key, v);
        }
      }
    }
  }

  return {
    width: radius * 2 + handleExtraX + 1,
    height: mugHeight,
    depth: radius * 2 + 1,
    voxels: Array.from(finalMap.values()),
    solidVoxelCount: solidMap.size,
    isHollow,
    style: 'mug',
  };
}

/**
 * Removes completely enclosed interior voxels while preserving a watertight 1-voxel outer shell.
 * Keeps bottom layer (y = 0) intact for strong bed adhesion.
 */
export function hollowOutVoxels(voxels: Voxel[], keepTopOpen = false): Voxel[] {
  const occupied = new Set<string>();
  let maxY = 0;
  for (const v of voxels) {
    occupied.add(voxelKey(v.x, v.y, v.z));
    if (v.y > maxY) maxY = v.y;
  }

  const dirs: [number, number, number][] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];

  return voxels.filter((v) => {
    if (v.y === 0) return true; // Solid base layer for stable printing
    if (keepTopOpen && v.y === maxY) return false;
    for (const [dx, dy, dz] of dirs) {
      if (!occupied.has(voxelKey(v.x + dx, v.y + dy, v.z + dz))) {
        return true; // Exposed outer shell voxel — keep!
      }
    }
    return false; // Completely surrounded interior voxel — remove to hollow out!
  });
}
