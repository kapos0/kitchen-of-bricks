import { colorDistanceSq, findNearestColor, getColorById, quantizeGridColors } from './palette';
import {
  ensureConnectivityAndGrounding,
  normalizeVoxelGrid,
  parseVoxelKey,
  voxelKey,
} from './voxelEngine';
import type { DesignStyle, ScalePreset, VoxelGrid } from './types';

export interface ImageDataLike {
  width: number;
  height: number;
  data: Uint8ClampedArray | number[];
}

const MOSAIC_MAX_SIDE: Record<ScalePreset, number> = {
  compact: 18,
  balanced: 24,
  detailed: 32,
};

const SCULPT_MAX_SIDE: Record<ScalePreset, number> = {
  compact: 13,
  balanced: 17,
  detailed: 22,
};

/**
 * Algorithmic 2D Brick Mosaic Converter (AI-free / Offline):
 * Converts an uploaded image directly into a flat 1-layer brick mosaic (height = 1, y = 0)
 * using box-area color averaging so photos, drawings, and transparent PNGs map faithfully
 * onto color-separated, side-locked LEGO/PLA bricks.
 */
export function convertImageDataTo2DMosaicGrid(
  imageData: ImageDataLike,
  scale: ScalePreset,
  maxColors: number,
): VoxelGrid {
  const { width: imgW, height: imgH, data } = imageData;
  if (imgW <= 0 || imgH <= 0) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }

  const maxSide = MOSAIC_MAX_SIDE[scale] ?? 24;
  const aspect = imgW / Math.max(1, imgH);

  let targetWidth: number;
  let targetDepth: number;
  if (aspect >= 1) {
    targetWidth = maxSide;
    targetDepth = Math.max(6, Math.round(maxSide / aspect));
  } else {
    targetDepth = maxSide;
    targetWidth = Math.max(6, Math.round(maxSide * aspect));
  }

  const voxels = new Map<string, string>();

  for (let z = 0; z < targetDepth; z++) {
    const py0 = Math.floor((z / targetDepth) * imgH);
    const py1 = Math.max(py0 + 1, Math.floor(((z + 1) / targetDepth) * imgH));

    for (let x = 0; x < targetWidth; x++) {
      const px0 = Math.floor((x / targetWidth) * imgW);
      const px1 = Math.max(px0 + 1, Math.floor(((x + 1) / targetWidth) * imgW));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let opaqueCount = 0;
      let totalCount = 0;

      for (let py = py0; py < py1 && py < imgH; py++) {
        for (let px = px0; px < px1 && px < imgW; px++) {
          const idx = (py * imgW + px) * 4;
          const a = data[idx + 3] ?? 255;
          totalCount++;
          if (a >= 90) {
            sumR += data[idx];
            sumG += data[idx + 1];
            sumB += data[idx + 2];
            opaqueCount++;
          }
        }
      }

      if (totalCount === 0 || opaqueCount / totalCount < 0.35) {
        continue;
      }

      const avgR = Math.round(sumR / opaqueCount);
      const avgG = Math.round(sumG / opaqueCount);
      const avgB = Math.round(sumB / opaqueCount);
      const nearest = findNearestColor(avgR, avgG, avgB);

      // Strictly flat 2D mosaic on y = 0 (no 3D extrusion)
      voxels.set(voxelKey(x, 0, z), nearest.id);
    }
  }

  const normalized = normalizeVoxelGrid(voxels);
  return quantizeGridColors(normalized, maxColors);
}

/**
 * Builds a foreground mask (1 = subject, 0 = background) for an image.
 * - Uses alpha channel directly when transparent pixels exist.
 * - Otherwise detects uniform studio/solid borders and flood-fills from edges so interior light
 *   details (like eyes or white bellies) are never erased.
 */
function buildForegroundMask(imageData: ImageDataLike): Uint8Array {
  const { width: w, height: h, data } = imageData;
  const total = w * h;
  const mask = new Uint8Array(total);

  let transparentPixels = 0;
  for (let i = 0; i < total; i++) {
    const a = data[i * 4 + 3] ?? 255;
    if (a < 90) {
      transparentPixels++;
    } else {
      mask[i] = 1;
    }
  }

  // If the image already carries meaningful transparency, trust its alpha silhouette
  if (transparentPixels / Math.max(1, total) >= 0.04) {
    return mask;
  }

  // Sample border pixels to check for a uniform backdrop
  const borderRgb: Array<[number, number, number]> = [];
  const stepX = Math.max(1, Math.floor(w / 24));
  const stepY = Math.max(1, Math.floor(h / 24));
  for (let x = 0; x < w; x += stepX) {
    const top = x * 4;
    borderRgb.push([data[top], data[top + 1], data[top + 2]]);
    const bot = ((h - 1) * w + x) * 4;
    borderRgb.push([data[bot], data[bot + 1], data[bot + 2]]);
  }
  for (let y = 0; y < h; y += stepY) {
    const left = (y * w) * 4;
    borderRgb.push([data[left], data[left + 1], data[left + 2]]);
    const right = (y * w + (w - 1)) * 4;
    borderRgb.push([data[right], data[right + 1], data[right + 2]]);
  }

  if (borderRgb.length === 0) return mask;

  // Pick the most representative border sample (medoid by Redmean distance)
  let bestRef = borderRgb[0];
  let bestCloseCount = -1;
  const BG_THRESH_SQ = 4200; // perceptual match for near-uniform backdrop
  for (let i = 0; i < borderRgb.length; i++) {
    let close = 0;
    for (let j = 0; j < borderRgb.length; j++) {
      if (colorDistanceSq(borderRgb[i], borderRgb[j]) <= BG_THRESH_SQ) close++;
    }
    if (close > bestCloseCount) {
      bestCloseCount = close;
      bestRef = borderRgb[i];
    }
  }

  // Only remove background if at least 55% of border pixels match a clean backdrop
  if (bestCloseCount / borderRgb.length < 0.55) {
    return mask;
  }

  // Flood-fill background starting from matching border pixels
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (px: number, py: number) => {
    const idx = py * w + px;
    if (visited[idx]) return;
    const o = idx * 4;
    if (colorDistanceSq([data[o], data[o + 1], data[o + 2]], bestRef) <= BG_THRESH_SQ) {
      visited[idx] = 1;
      mask[idx] = 0;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  const FLOOD_THRESH_SQ = 5200;
  while (head < tail) {
    const curr = queue[head++];
    const cy = (curr / w) | 0;
    const cx = curr - cy * w;

    const visitNeighbor = (nx: number, ny: number) => {
      const nIdx = ny * w + nx;
      if (visited[nIdx]) return;
      const o = nIdx * 4;
      if (colorDistanceSq([data[o], data[o + 1], data[o + 2]], bestRef) <= FLOOD_THRESH_SQ) {
        visited[nIdx] = 1;
        mask[nIdx] = 0;
        queue[tail++] = nIdx;
      }
    };

    if (cx > 0) visitNeighbor(cx - 1, cy);
    if (cx + 1 < w) visitNeighbor(cx + 1, cy);
    if (cy > 0) visitNeighbor(cx, cy - 1);
    if (cy + 1 < h) visitNeighbor(cx, cy + 1);
  }

  // Safety guard: if flood-fill accidentally cleared almost everything, keep original opaque mask
  let remaining = 0;
  for (let i = 0; i < total; i++) remaining += mask[i];
  if (remaining < total * 0.04) {
    mask.fill(1);
  }

  return mask;
}

/**
 * Computes exact 2D Euclidean distance to the nearest background/boundary cell on a small binary silhouette.
 */
function computeSilhouetteDistance(mask: Uint8Array, w: number, h: number): Float32Array {
  const dist = new Float32Array(w * h);
  const bgPoints: Array<[number, number]> = [];

  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      if (x < 0 || x >= w || y < 0 || y >= h || !mask[y * w + x]) {
        bgPoints.push([x, y]);
      }
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      let minD2 = Infinity;
      for (let i = 0; i < bgPoints.length; i++) {
        const dx = x - bgPoints[i][0];
        const dy = y - bgPoints[i][1];
        const d2 = dx * dx + dy * dy;
        if (d2 < minD2) minD2 = d2;
      }
      dist[idx] = Math.sqrt(minD2);
    }
  }

  return dist;
}

/**
 * Local / Offline Volumetric 3D Brick Sculpture Converter (AI-free):
 * Converts an uploaded photo or transparent PNG into a genuine multi-layered 3D brick sculpture
 * using foreground segmentation, 2D Euclidean distance-transform sculptural inflation,
 * style-aware depth shaping, and clean front/back color separation (keeping facial details on +Z).
 */
export function convertImageDataTo3DSculptureGrid(
  imageData: ImageDataLike,
  style: DesignStyle,
  scale: ScalePreset,
  maxColors: number,
): VoxelGrid {
  const { width: imgW, height: imgH, data } = imageData;
  if (imgW <= 0 || imgH <= 0) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }

  const fgMask = buildForegroundMask(imageData);

  // Tightly crop to foreground bounding box so the 3D sculpture uses the full stud budget
  let minPx = imgW;
  let maxPx = -1;
  let minPy = imgH;
  let maxPy = -1;
  for (let py = 0; py < imgH; py++) {
    const row = py * imgW;
    for (let px = 0; px < imgW; px++) {
      if (fgMask[row + px]) {
        if (px < minPx) minPx = px;
        if (px > maxPx) maxPx = px;
        if (py < minPy) minPy = py;
        if (py > maxPy) maxPy = py;
      }
    }
  }
  if (maxPx < minPx || maxPy < minPy) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }

  const cropW = maxPx - minPx + 1;
  const cropH = maxPy - minPy + 1;
  const maxSide = SCULPT_MAX_SIDE[scale] ?? 17;
  const aspect = cropW / Math.max(1, cropH);

  // Account for LEGO brick aspect ratio (height 9.6mm vs width 8mm -> 1.2x taller per layer)
  let gridW: number;
  let gridH: number;
  if (aspect >= 1) {
    gridW = maxSide;
    gridH = Math.max(6, Math.round(maxSide / (aspect * 1.12)));
  } else {
    gridH = maxSide;
    gridW = Math.max(6, Math.round(maxSide * aspect * 1.12));
  }

  const silMask = new Uint8Array(gridW * gridH);
  const frontColors = new Array<string | undefined>(gridW * gridH);

  // Sample cropped foreground onto upright 2D front silhouette (y=0 bottom -> y=gridH-1 top)
  for (let gy = 0; gy < gridH; gy++) {
    // Flip image Y so top of image maps to highest voxel layer (gridH - 1)
    const imgRow = gridH - 1 - gy;
    const py0 = minPy + Math.floor((imgRow / gridH) * cropH);
    const py1 = Math.min(maxPy + 1, Math.max(py0 + 1, minPy + Math.floor(((imgRow + 1) / gridH) * cropH)));

    for (let gx = 0; gx < gridW; gx++) {
      const px0 = minPx + Math.floor((gx / gridW) * cropW);
      const px1 = Math.min(maxPx + 1, Math.max(px0 + 1, minPx + Math.floor(((gx + 1) / gridW) * cropW)));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let fgCount = 0;
      let totalCount = 0;

      for (let py = py0; py < py1; py++) {
        const row = py * imgW;
        for (let px = px0; px < px1; px++) {
          totalCount++;
          if (fgMask[row + px]) {
            const o = (row + px) * 4;
            sumR += data[o];
            sumG += data[o + 1];
            sumB += data[o + 2];
            fgCount++;
          }
        }
      }

      if (totalCount === 0 || fgCount / totalCount < 0.34) continue;
      const idx = gy * gridW + gx;
      silMask[idx] = 1;
      const nearest = findNearestColor(
        Math.round(sumR / fgCount),
        Math.round(sumG / fgCount),
        Math.round(sumB / fgCount),
      );
      frontColors[idx] = nearest.id;
    }
  }

  // Compute dominant body color per horizontal band so high-contrast facial details (eyes/mouth)
  // stay on the front +Z face without awkwardly duplicating onto the back (-Z) of the sculpture
  const colorFreq = new Map<string, number>();
  for (const c of frontColors) {
    if (c) colorFreq.set(c, (colorFreq.get(c) ?? 0) + 1);
  }
  const totalFgCells = Array.from(colorFreq.values()).reduce((a, b) => a + b, 0);

  const getBackColor = (gx: number, gy: number): string => {
    const self = frontColors[gy * gridW + gx] ?? 'light_gray';
    const selfRatio = (colorFreq.get(self) ?? 0) / Math.max(1, totalFgCells);
    // Keep major structural colors on the back too; only smooth tiny minority accent pixels (eyes/buttons)
    if (selfRatio >= 0.08) return self;

    const counts = new Map<string, number>();
    for (let dy = -2; dy <= 2; dy++) {
      const ny = gy + dy;
      if (ny < 0 || ny >= gridH) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = gx + dx;
        if (nx < 0 || nx >= gridW) continue;
        const nc = frontColors[ny * gridW + nx];
        if (!nc || nc === self) continue;
        counts.set(nc, (counts.get(nc) ?? 0) + 1);
      }
    }
    let bestColor = self;
    let bestCount = 0;
    for (const [c, cnt] of counts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestColor = c;
      }
    }
    return bestColor;
  };

  // Sculptural distance-transform inflation shaped by selected DesignStyle
  const dist = computeSilhouetteDistance(silMask, gridW, gridH);
  let maxDist = 1;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] > maxDist) maxDist = dist[i];
  }

  const depthFactorByStyle: Record<DesignStyle, { ratio: number; power: number; minDepth: number }> = {
    brickheadz: { ratio: 0.62, power: 0.42, minDepth: 3 },
    minecraft: { ratio: 0.58, power: 0.48, minDepth: 3 },
    chibi: { ratio: 0.72, power: 0.55, minDepth: 2 },
    mini: { ratio: 0.52, power: 0.5, minDepth: 2 },
  };
  const profile = depthFactorByStyle[style] ?? depthFactorByStyle.brickheadz;
  const maxTotalDepth = Math.max(4, Math.min(12, Math.round(Math.min(gridW, gridH) * profile.ratio)));
  const centerZ = Math.floor(maxTotalDepth / 2);

  const voxels = new Map<string, string>();
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gy * gridW + gx;
      if (!silMask[idx]) continue;

      const frontCol = frontColors[idx] ?? 'light_gray';
      const backCol = getBackColor(gx, gy);
      const normD = dist[idx] / maxDist;
      let thickness = Math.max(
        profile.minDepth,
        Math.round(profile.minDepth + (maxTotalDepth - profile.minDepth) * Math.pow(normD, profile.power)),
      );

      // Quantize steps crisply for Minecraft / BrickHeadz feel
      if (style === 'minecraft') {
        thickness = Math.max(2, Math.round(thickness / 2) * 2);
      } else if (style === 'brickheadz' && normD >= 0.32) {
        thickness = Math.max(thickness, maxTotalDepth - 1);
      }

      // Ensure bottom grounding layers have a stable footprint so the figure stands on a desk
      if (gy <= 1) {
        thickness = Math.max(thickness, Math.min(maxTotalDepth, 4));
      }

      const halfBack = Math.floor((thickness - 1) / 2);
      const halfFront = thickness - 1 - halfBack;
      const zMin = centerZ - halfBack;
      const zMax = centerZ + halfFront;

      for (let gz = zMin; gz <= zMax; gz++) {
        // Front face (+Z) preserves crisp image colors; interior & rear use smooth body color
        const col = gz >= zMax - (thickness >= 4 ? 1 : 0) ? frontCol : backCol;
        voxels.set(voxelKey(gx, gy, gz), col);
      }
    }
  }

  const normalized = normalizeVoxelGrid(voxels);
  const connected = ensureConnectivityAndGrounding(normalized);
  return quantizeGridColors(connected, maxColors);
}

/**
 * Projects any 3D VoxelGrid onto a flat 1-layer 2D brick mosaic (height = 1, y = 0)
 * by sampling the front-most (+Z) visible brick color at each (x, y) elevation cell.
 * Top of the 3D figure maps to z = 0 (top of the flat mosaic) and bottom maps to z = height - 1.
 */
export function project3DGridTo2DMosaicGrid(grid3d: VoxelGrid, maxColors = 12): VoxelGrid {
  if (grid3d.voxels.size === 0) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }
  if (grid3d.height <= 1) {
    return quantizeGridColors(normalizeVoxelGrid(grid3d.voxels), maxColors);
  }

  // For each (x, y), keep the front-most voxel (highest z)
  const frontBest = new Map<string, { z: number; colorId: string }>();
  for (const [key, colorId] of grid3d.voxels.entries()) {
    const [x, y, z] = parseVoxelKey(key);
    const k2d = `${x},${y}`;
    const prev = frontBest.get(k2d);
    if (!prev || z > prev.z) {
      frontBest.set(k2d, { z, colorId });
    }
  }

  const flatVoxels = new Map<string, string>();
  for (const [k2d, entry] of frontBest.entries()) {
    const comma = k2d.indexOf(',');
    const x = Number(k2d.slice(0, comma));
    const y = Number(k2d.slice(comma + 1));
    const mosaicZ = grid3d.height - 1 - y;
    const validColor = getColorById(entry.colorId).id;
    flatVoxels.set(voxelKey(x, 0, mosaicZ), validColor);
  }

  const normalized = normalizeVoxelGrid(flatVoxels);
  const connected = ensureConnectivityAndGrounding(normalized);
  return quantizeGridColors(connected, maxColors);
}
