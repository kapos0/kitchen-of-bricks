import {
  colorDistanceSq,
  findNearestColor,
  getColorById,
  getColorOklab,
  oklabPerceptualDistSq,
  quantizeGridColors,
} from './palette';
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
  balanced: 26,
  detailed: 34,
};

const SCULPT_MAX_SIDE: Record<ScalePreset, number> = {
  compact: 14,
  balanced: 18,
  detailed: 24,
};

/**
 * High-contrast salience-preserving cell sampler:
 * Instead of blindly averaging RGB across a sampling cell (which turns white eyes + skin into tan mud
 * and black outlines + silver blade into flat dark grey), maps foreground pixels via perceptual Oklab
 * to crisp filament colors and picks the center-weighted mode — while preserving small high-contrast
 * facial/accent details (like eyes, pupils, specular highlights) when strongly centered inside the cell.
 */
function sampleSharpCellColor(
  imageData: ImageDataLike,
  px0: number,
  py0: number,
  px1: number,
  py1: number,
  fgMask: Uint8Array | null,
): { colorId: string | null; coverage: number } {
  const { width: imgW, height: imgH, data } = imageData;
  const xStart = Math.max(0, px0);
  const yStart = Math.max(0, py0);
  const xEnd = Math.min(imgW, Math.max(xStart + 1, px1));
  const yEnd = Math.min(imgH, Math.max(yStart + 1, py1));
  const cellW = xEnd - xStart;
  const cellH = yEnd - yStart;

  // Stride cleanly on very large cells so sampling stays O(1) fast while capturing fine interior details
  const stepX = cellW > 14 ? Math.max(1, Math.floor(cellW / 12)) : 1;
  const stepY = cellH > 14 ? Math.max(1, Math.floor(cellH / 12)) : 1;

  const centerX = (xStart + xEnd) * 0.5;
  const centerY = (yStart + yEnd) * 0.5;
  const invHalfW = 2 / Math.max(1, cellW);
  const invHalfH = 2 / Math.max(1, cellH);

  const weightedVotes = new Map<string, number>();
  const rawVotes = new Map<string, number>();
  const centerVotes = new Map<string, number>();
  let fgCount = 0;
  let totalCount = 0;
  let totalCenterFg = 0;
  let totalWeight = 0;

  for (let py = yStart; py < yEnd; py += stepY) {
    const rowOffset = py * imgW;
    const ny = Math.abs((py + 0.5 - centerY) * invHalfH);
    for (let px = xStart; px < xEnd; px += stepX) {
      totalCount++;
      const pixelIdx = rowOffset + px;
      const o = pixelIdx * 4;
      const isFg = fgMask ? fgMask[pixelIdx] === 1 : (data[o + 3] ?? 255) >= 90;
      if (!isFg) continue;

      fgCount++;
      const nx = Math.abs((px + 0.5 - centerX) * invHalfW);
      const isInner = nx <= 0.65 && ny <= 0.65;
      const w = isInner ? 1.55 : 0.85;

      const colorId = findNearestColor(data[o], data[o + 1], data[o + 2]).id;
      weightedVotes.set(colorId, (weightedVotes.get(colorId) ?? 0) + w);
      rawVotes.set(colorId, (rawVotes.get(colorId) ?? 0) + 1);
      if (isInner) {
        centerVotes.set(colorId, (centerVotes.get(colorId) ?? 0) + 1);
        totalCenterFg++;
      }
      totalWeight += w;
    }
  }

  const coverage = totalCount > 0 ? fgCount / totalCount : 0;
  if (fgCount === 0 || totalWeight <= 0) {
    return { colorId: null, coverage };
  }

  // Find dominant (mode) palette color in this cell
  let modeId = '';
  let modeWeight = -1;
  for (const [id, w] of weightedVotes.entries()) {
    if (w > modeWeight) {
      modeWeight = w;
      modeId = id;
    }
  }

  // Salient high-contrast detail preservation (eyes, white sclera, bright speculars, crisp dark pupils):
  // Require decent coverage (>= 0.58) and real center presence so silhouette anti-aliasing fringes
  // on noisy photos never turn into harsh dark speckles, while crisp interior eyes stay sharp!
  if (weightedVotes.size > 1 && modeWeight / totalWeight < 0.72 && coverage >= 0.58 && totalCenterFg > 0) {
    const modeLab = getColorOklab(modeId);
    let bestSalientId = '';
    let bestSalientScore = 0;

    for (const [candId, w] of weightedVotes.entries()) {
      if (candId === modeId) continue;
      const rawShare = (rawVotes.get(candId) ?? 0) / fgCount;
      const weightShare = w / totalWeight;
      const innerShare = (centerVotes.get(candId) ?? 0) / totalCenterFg;
      const isEyeOrHighlight =
        candId === 'white' ||
        candId === 'cream' ||
        candId === 'light_gray' ||
        candId === 'silver_gray' ||
        candId === 'black' ||
        candId === 'indigo' ||
        candId === 'purple';
      const minRaw = isEyeOrHighlight ? 0.14 : 0.2;
      const minWeight = isEyeOrHighlight ? 0.17 : 0.23;
      const minInner = isEyeOrHighlight ? 0.15 : 0.24;
      if (rawShare < minRaw || weightShare < minWeight || innerShare < minInner) continue;

      const candLab = getColorOklab(candId);
      const contrast = oklabPerceptualDistSq(candLab, modeLab);
      const contrastThreshold = isEyeOrHighlight ? 0.048 : 0.1;
      if (contrast >= contrastThreshold) {
        const score = weightShare * Math.sqrt(contrast) * (isEyeOrHighlight ? 1.3 : 1.0);
        if (score > bestSalientScore) {
          bestSalientScore = score;
          bestSalientId = candId;
        }
      }
    }

    if (bestSalientId) {
      return { colorId: bestSalientId, coverage };
    }
  }

  return { colorId: modeId, coverage };
}

/**
 * Removes tiny disconnected noise islands (< minFraction of largest component) on a binary mask
 * so stray corner specks or watermarks never corrupt bounding boxes or shoot unwanted voxel bridges.
 */
function pruneTinyMaskComponents(mask: Uint8Array, w: number, h: number, minFraction = 0.035): void {
  const total = w * h;
  const labels = new Int32Array(total);
  const compSizes: number[] = [0];
  const queue = new Int32Array(total);
  let nextLabel = 1;
  let maxCompSize = 0;

  for (let i = 0; i < total; i++) {
    if (!mask[i] || labels[i] !== 0) continue;
    const label = nextLabel++;
    let head = 0;
    let tail = 0;
    labels[i] = label;
    queue[tail++] = i;

    while (head < tail) {
      const curr = queue[head++];
      const cy = (curr / w) | 0;
      const cx = curr - cy * w;
      if (cx > 0 && mask[curr - 1] && !labels[curr - 1]) {
        labels[curr - 1] = label;
        queue[tail++] = curr - 1;
      }
      if (cx + 1 < w && mask[curr + 1] && !labels[curr + 1]) {
        labels[curr + 1] = label;
        queue[tail++] = curr + 1;
      }
      if (cy > 0 && mask[curr - w] && !labels[curr - w]) {
        labels[curr - w] = label;
        queue[tail++] = curr - w;
      }
      if (cy + 1 < h && mask[curr + w] && !labels[curr + w]) {
        labels[curr + w] = label;
        queue[tail++] = curr + w;
      }
    }

    compSizes[label] = tail;
    if (tail > maxCompSize) maxCompSize = tail;
  }

  if (nextLabel <= 2 || maxCompSize <= 0) return;
  const threshold = Math.max(2, Math.floor(maxCompSize * minFraction));
  for (let i = 0; i < total; i++) {
    const lbl = labels[i];
    if (lbl > 0 && compSizes[lbl] < threshold) {
      mask[i] = 0;
    }
  }
}

/**
 * Gentle single-pixel noise cleanup on sampled 2D color grids:
 * Smooths isolated 1-cell non-eye speckles surrounded by 3+ identical orthogonal neighbors
 * so flat surfaces look cleaner and merge into larger, cheaper bricks.
 */
function despeckleSampledColors(
  colors: Array<string | undefined>,
  w: number,
  h: number,
): void {
  const snapshot = colors.slice();
  const PROTECTED = new Set(['white', 'black', 'indigo', 'purple', 'yellow', 'red']);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const self = snapshot[idx];
      if (!self || PROTECTED.has(self)) continue;

      const counts = new Map<string, number>();
      let same = 0;
      const check = (nx: number, ny: number) => {
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) return;
        const nc = snapshot[ny * w + nx];
        if (!nc) return;
        if (nc === self) same++;
        else counts.set(nc, (counts.get(nc) ?? 0) + 1);
      };
      check(x - 1, y);
      check(x + 1, y);
      check(x, y - 1);
      check(x, y + 1);

      if (same === 0) {
        for (const [nc, cnt] of counts.entries()) {
          if (cnt >= 3) {
            colors[idx] = nc;
            break;
          }
        }
      }
    }
  }
}

/**
 * Algorithmic 2D Brick Mosaic Converter (AI-free / Offline):
 * Converts an uploaded image directly into a flat 1-layer brick mosaic (height = 1, y = 0)
 * using perceptual Oklab mode + salience-preserving sampling so photos, pixel art, 3/4 characters,
 * and transparent PNGs retain crisp colors, eyes, and outlines on color-separated side-locked plates.
 */
export function convertImageDataTo2DMosaicGrid(
  imageData: ImageDataLike,
  scale: ScalePreset,
  maxColors: number,
  targetMaxStuds?: number,
): VoxelGrid {
  const { width: imgW, height: imgH } = imageData;
  if (imgW <= 0 || imgH <= 0) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }

  const maxSide =
    typeof targetMaxStuds === 'number' && Number.isFinite(targetMaxStuds)
      ? Math.max(8, Math.min(40, Math.round(targetMaxStuds)))
      : (MOSAIC_MAX_SIDE[scale] ?? 26);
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

  const sampledColors = new Array<string | undefined>(targetWidth * targetDepth);

  for (let z = 0; z < targetDepth; z++) {
    const py0 = Math.floor((z / targetDepth) * imgH);
    const py1 = Math.max(py0 + 1, Math.floor(((z + 1) / targetDepth) * imgH));

    for (let x = 0; x < targetWidth; x++) {
      const px0 = Math.floor((x / targetWidth) * imgW);
      const px1 = Math.max(px0 + 1, Math.floor(((x + 1) / targetWidth) * imgW));

      const { colorId, coverage } = sampleSharpCellColor(imageData, px0, py0, px1, py1, null);
      if (!colorId || coverage < 0.35) continue;

      sampledColors[z * targetWidth + x] = colorId;
    }
  }

  despeckleSampledColors(sampledColors, targetWidth, targetDepth);

  const voxels = new Map<string, string>();
  for (let z = 0; z < targetDepth; z++) {
    for (let x = 0; x < targetWidth; x++) {
      const col = sampledColors[z * targetWidth + x];
      if (col) {
        // Strictly flat 2D mosaic on y = 0 (no 3D extrusion)
        voxels.set(voxelKey(x, 0, z), col);
      }
    }
  }

  const normalized = normalizeVoxelGrid(voxels);
  return quantizeGridColors(normalized, maxColors);
}

/**
 * Builds a foreground mask (1 = subject, 0 = background) for an image.
 * - Uses alpha channel directly when transparent pixels exist (and prunes tiny stray alpha dust).
 * - Detects baked-in checkerboard pseudo-transparency AND uniform/gradient studio backdrops,
 *   flood-filling strictly from edges so interior light details (eyes, white bellies) stay intact.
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

  // If the image already carries meaningful transparency, trust its alpha silhouette (prune stray dust flecks)
  if (transparentPixels / Math.max(1, total) >= 0.04) {
    pruneTinyMaskComponents(mask, w, h, 0.025);
    return mask;
  }

  // Sample border pixels to check for a uniform backdrop or baked-in checkerboard PNG backdrop
  const borderRgb: Array<[number, number, number]> = [];
  const stepX = Math.max(1, Math.floor(w / 28));
  const stepY = Math.max(1, Math.floor(h / 28));
  for (let x = 0; x < w; x += stepX) {
    const top = x * 4;
    borderRgb.push([data[top], data[top + 1], data[top + 2]]);
    const bot = ((h - 1) * w + x) * 4;
    borderRgb.push([data[bot], data[bot + 1], data[bot + 2]]);
  }
  for (let y = 0; y < h; y += stepY) {
    const left = y * w * 4;
    borderRgb.push([data[left], data[left + 1], data[left + 2]]);
    const right = (y * w + (w - 1)) * 4;
    borderRgb.push([data[right], data[right + 1], data[right + 2]]);
  }

  if (borderRgb.length === 0) return mask;

  // Pick the most representative border sample (primary backdrop medoid)
  let bestRef = borderRgb[0];
  let bestCloseCount = -1;
  const BG_THRESH_SQ = 4500;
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

  // Check for secondary neutral backdrop color (detects baked-in white + light-gray checkerboard PNGs!)
  const bgRefs: Array<[number, number, number]> = [bestRef];
  let combinedClose = bestCloseCount;
  const isNeutralLight = (rgb: [number, number, number]) => {
    const spread = Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]);
    const avg = (rgb[0] + rgb[1] + rgb[2]) / 3;
    return spread <= 20 && avg >= 150;
  };
  if (bestCloseCount / borderRgb.length < 0.7 && isNeutralLight(bestRef)) {
    const remaining = borderRgb.filter(
      (c) => colorDistanceSq(c, bestRef) > BG_THRESH_SQ && isNeutralLight(c),
    );
    if (remaining.length >= borderRgb.length * 0.2) {
      let secondRef = remaining[0];
      let secondCount = -1;
      for (let i = 0; i < remaining.length; i++) {
        let close = 0;
        for (let j = 0; j < remaining.length; j++) {
          if (colorDistanceSq(remaining[i], remaining[j]) <= BG_THRESH_SQ) close++;
        }
        if (close > secondCount) {
          secondCount = close;
          secondRef = remaining[i];
        }
      }
      if ((bestCloseCount + secondCount) / borderRgb.length >= 0.68) {
        bgRefs.push(secondRef);
        combinedClose = bestCloseCount + secondCount;
      }
    }
  }

  // Only remove background if at least 55% of border pixels match a clean backdrop (or 68% checkerboard)
  if (combinedClose / borderRgb.length < 0.55) {
    return mask;
  }

  const matchesBackdrop = (rgb: [number, number, number], threshSq: number): boolean => {
    for (let k = 0; k < bgRefs.length; k++) {
      if (colorDistanceSq(rgb, bgRefs[k]) <= threshSq) return true;
    }
    return false;
  };

  // Gradient-tolerant edge flood-fill starting from matching border pixels
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (px: number, py: number) => {
    const idx = py * w + px;
    if (visited[idx]) return;
    const o = idx * 4;
    if (matchesBackdrop([data[o], data[o + 1], data[o + 2]], BG_THRESH_SQ)) {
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

  const FLOOD_THRESH_SQ = 5600;
  const GRADIENT_MAX_SQ = 8200;
  const STEP_THRESH_SQ = 1200;
  while (head < tail) {
    const curr = queue[head++];
    const cy = (curr / w) | 0;
    const cx = curr - cy * w;
    const co = curr * 4;
    const currRgb: [number, number, number] = [data[co], data[co + 1], data[co + 2]];

    const visitNeighbor = (nx: number, ny: number) => {
      const nIdx = ny * w + nx;
      if (visited[nIdx]) return;
      const o = nIdx * 4;
      const nRgb: [number, number, number] = [data[o], data[o + 1], data[o + 2]];
      const directMatch = matchesBackdrop(nRgb, FLOOD_THRESH_SQ);
      const smoothGradMatch =
        !directMatch &&
        colorDistanceSq(currRgb, nRgb) <= STEP_THRESH_SQ &&
        matchesBackdrop(nRgb, GRADIENT_MAX_SQ);
      if (directMatch || smoothGradMatch) {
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

  // Prune tiny isolated background noise islands left behind
  pruneTinyMaskComponents(mask, w, h, 0.03);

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
 * Computes the local maximum Euclidean silhouette distance reachable within `steps` 4-connected
 * foreground hops (NEVER jumping across background gaps!).
 * This cleanly separates:
 * - Thin accessories / props (e.g. a sword blade & crossguard, wand, tail: localMaxDist <= 2.1 -> 1–2 studs thin)
 * - Medium limbs (arms, legs: localMaxDist ~ 2.2..2.8 -> 3–4 studs)
 * - Chunky body/head cores and their boxy corners (localMaxDist >= 2.9 -> full cubic depth without pyramid tapering!)
 */
function computeLocalMaxDistance(
  dist: Float32Array,
  mask: Uint8Array,
  w: number,
  h: number,
  steps = 2,
): Float32Array {
  let prev = new Float32Array(dist);
  for (let s = 0; s < steps; s++) {
    const next = new Float32Array(prev);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (!mask[idx]) continue;
        let best = prev[idx];
        // 8-connected foreground propagation: walks smoothly into square head/body corners
        // while NEVER jumping across empty background gaps (keeping sword/props crisp & thin)
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          const nRow = ny * w;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const nIdx = nRow + nx;
            if (!mask[nIdx]) continue;
            // For diagonal moves, require at least one shared orthogonal foreground bridge
            if (dx !== 0 && dy !== 0 && !mask[y * w + nx] && !mask[nRow + x]) continue;
            if (prev[nIdx] > best) best = prev[nIdx];
          }
        }
        next[idx] = best;
      }
    }
    prev = next;
  }
  return prev;
}

/**
 * Local / Offline Volumetric 3D Brick Sculpture Converter (AI-free):
 * Converts an uploaded photo, character art, or transparent PNG into a genuine multi-layered 3D brick sculpture:
 * - Perceptual Oklab salience-preserving sampling (keeps eyes, pupils, outfits, and crisp hues intact)
 * - Local-width-bounded distance-transform depth (thin props like swords stay 1–2 studs thin while
 *   head/torso reach realistic cubic depth proportional to their actual cross-section)
 * - Style-aware front-plane alignment (clean flat-front cubic faces for Minecraft/BrickHeadz,
 *   rounded dome curvature for Chibi, compact depth for Mini)
 * - Clean front/back color separation (facial features stay strictly on +Z front face)
 */
export function convertImageDataTo3DSculptureGrid(
  imageData: ImageDataLike,
  style: DesignStyle,
  scale: ScalePreset,
  maxColors: number,
  targetMaxStuds?: number,
): VoxelGrid {
  const { width: imgW, height: imgH } = imageData;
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
  const maxSide =
    typeof targetMaxStuds === 'number' && Number.isFinite(targetMaxStuds)
      ? Math.max(8, Math.min(32, Math.round(targetMaxStuds)))
      : (SCULPT_MAX_SIDE[scale] ?? 18);
  const aspect = cropW / Math.max(1, cropH);

  // Exact LEGO brick aspect ratio: height 9.6mm vs width 8.0mm -> 1.2x taller per vertical layer
  const brickAspect = aspect * 1.2;
  let gridW: number;
  let gridH: number;
  if (brickAspect >= 1) {
    gridW = maxSide;
    gridH = Math.max(6, Math.round(maxSide / brickAspect));
  } else {
    gridH = maxSide;
    gridW = Math.max(6, Math.round(maxSide * brickAspect));
  }

  const silMask = new Uint8Array(gridW * gridH);
  const coverageGrid = new Float32Array(gridW * gridH);
  const frontColors = new Array<string | undefined>(gridW * gridH);

  // Sample cropped foreground onto upright 2D front silhouette (y=0 bottom -> y=gridH-1 top)
  for (let gy = 0; gy < gridH; gy++) {
    // Flip image Y so top of image maps to highest voxel layer (gridH - 1)
    const imgRow = gridH - 1 - gy;
    const py0 = minPy + Math.floor((imgRow / gridH) * cropH);
    const py1 = Math.min(
      maxPy + 1,
      Math.max(py0 + 1, minPy + Math.floor(((imgRow + 1) / gridH) * cropH)),
    );

    for (let gx = 0; gx < gridW; gx++) {
      const px0 = minPx + Math.floor((gx / gridW) * cropW);
      const px1 = Math.min(
        maxPx + 1,
        Math.max(px0 + 1, minPx + Math.floor(((gx + 1) / gridW) * cropW)),
      );

      const { colorId, coverage } = sampleSharpCellColor(imageData, px0, py0, px1, py1, fgMask);
      if (!colorId || coverage < 0.34) continue;

      const idx = gy * gridW + gx;
      silMask[idx] = 1;
      coverageGrid[idx] = coverage;
      frontColors[idx] = colorId;
    }
  }

  // Prune low-coverage isolated anti-aliasing fringe spikes + tiny disconnected silhouette islands
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gy * gridW + gx;
      if (!silMask[idx] || coverageGrid[idx] >= 0.55) continue;
      let orthoNeighbors = 0;
      if (gx > 0 && silMask[idx - 1]) orthoNeighbors++;
      if (gx + 1 < gridW && silMask[idx + 1]) orthoNeighbors++;
      if (gy > 0 && silMask[idx - gridW]) orthoNeighbors++;
      if (gy + 1 < gridH && silMask[idx + gridW]) orthoNeighbors++;
      if (orthoNeighbors === 0) {
        silMask[idx] = 0;
        frontColors[idx] = undefined;
      }
    }
  }
  pruneTinyMaskComponents(silMask, gridW, gridH, 0.04);
  for (let i = 0; i < silMask.length; i++) {
    if (!silMask[i]) frontColors[i] = undefined;
  }
  despeckleSampledColors(frontColors, gridW, gridH);

  // Compute color frequencies so high-contrast minority facial details (eyes, mouth, emblems)
  // stay crisp on the front +Z face without duplicating awkwardly onto the back (-Z)
  const colorFreq = new Map<string, number>();
  for (const c of frontColors) {
    if (c) colorFreq.set(c, (colorFreq.get(c) ?? 0) + 1);
  }
  const totalFgCells = Array.from(colorFreq.values()).reduce((a, b) => a + b, 0);

  // Precompute local 3x3 same-color coherence for every silhouette cell so isolated facial details
  // (eyes, pupils, nose dots, buttons) stay strictly on +Z and are NEVER copied onto neighboring back cells
  const localCoherence = new Uint8Array(gridW * gridH);
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gy * gridW + gx;
      const self = frontColors[idx];
      if (!self) continue;
      let same = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= gridH) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= gridW) continue;
          if (frontColors[ny * gridW + nx] === self) same++;
        }
      }
      localCoherence[idx] = same;
    }
  }

  // Detect dominant crown/hair color in the top 2 rows of silhouette for clean back-of-head fill
  const crownCounts = new Map<string, number>();
  const crownStartY = Math.max(0, gridH - 2);
  for (let gy = crownStartY; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gy * gridW + gx;
      const c = frontColors[idx];
      if (c && localCoherence[idx] >= 2) {
        crownCounts.set(c, (crownCounts.get(c) ?? 0) + 1);
      }
    }
  }
  let crownColor: string | null = null;
  let crownMax = 0;
  for (const [c, cnt] of crownCounts.entries()) {
    if (cnt > crownMax) {
      crownMax = cnt;
      crownColor = c;
    }
  }

  const getBackColor = (gx: number, gy: number): string => {
    const idx = gy * gridW + gx;
    const self = frontColors[idx] ?? 'light_gray';
    const selfCoherence = localCoherence[idx];
    const selfRatio = (colorFreq.get(self) ?? 0) / Math.max(1, totalFgCells);
    const isFacialAccent = self === 'white' || self === 'black' || self === 'purple' || self === 'indigo';

    // Top crown/hair rows keep their own hair color cleanly
    if (gy >= gridH - 2 && selfCoherence >= 2 && self !== 'white' && self !== 'indigo' && self !== 'purple') {
      return self;
    }

    // Broad cohesive regions (shirt, pants, arms, hair) extrude cleanly through back
    if (selfCoherence >= 3 && selfRatio >= 0.08 && !(isFacialAccent && gy >= Math.floor(gridH * 0.6))) {
      return self;
    }

    // Replace isolated detail pixels using only cohesive surrounding neighbors (never another isolated eye pixel!)
    const counts = new Map<string, number>();
    for (let dy = -2; dy <= 2; dy++) {
      const ny = gy + dy;
      if (ny < 0 || ny >= gridH) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = gx + dx;
        if (nx < 0 || nx >= gridW) continue;
        const nIdx = ny * gridW + nx;
        const nc = frontColors[nIdx];
        if (!nc || nc === self || localCoherence[nIdx] < 3) continue;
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
    if (bestCount === 0 && crownColor && gy >= Math.floor(gridH * 0.72)) {
      return crownColor;
    }
    return bestColor;
  };

  // True local-width-bounded distance-transform volumetric depth
  const dist = computeSilhouetteDistance(silMask, gridW, gridH);
  const localMaxDist = computeLocalMaxDistance(dist, silMask, gridW, gridH, 2);

  let maxDist = 1;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] > maxDist) maxDist = dist[i];
  }

  // Detect full-frame rectangular photos (no isolated subject silhouette -> bas-relief plaque
  // instead of a giant filament-wasting solid pillow!)
  const silhouetteFillRatio = totalFgCells / Math.max(1, gridW * gridH);
  const isFullFramePhoto = silhouetteFillRatio >= 0.91 && gridW >= 10 && gridH >= 10;

  // Bound max sculpture depth strictly by actual core silhouette width (2 * maxDist),
  // preventing characters holding wide props (like Steve + sword) from bloating deeper than their body!
  const styleDepthCap: Record<DesignStyle, { coreMult: number; maxCap: number; minBody: number }> = {
    brickheadz: { coreMult: 1.75, maxCap: 7, minBody: 3 },
    minecraft: { coreMult: 1.7, maxCap: 7, minBody: 3 },
    chibi: { coreMult: 1.85, maxCap: 8, minBody: 2 },
    mini: { coreMult: 1.35, maxCap: 5, minBody: 2 },
  };
  const cfg = styleDepthCap[style] ?? styleDepthCap.brickheadz;
  const maxCoreDepth = isFullFramePhoto
    ? Math.min(4, cfg.maxCap)
    : Math.max(4, Math.min(cfg.maxCap, Math.round(maxDist * cfg.coreMult)));
  const centerZ = Math.floor(maxCoreDepth / 2);
  const coreFrontZ = centerZ + Math.floor(maxCoreDepth / 2);

  // First pass: compute raw per-cell thickness & thin-prop classification
  const thicknessGrid = new Uint8Array(gridW * gridH);
  const thinPropGrid = new Uint8Array(gridW * gridH);

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gy * gridW + gx;
      if (!silMask[idx]) continue;

      const d = dist[idx];
      const lMax = localMaxDist[idx];

      let neighborMaxL = lMax;
      if (gx > 0 && silMask[idx - 1]) neighborMaxL = Math.max(neighborMaxL, localMaxDist[idx - 1]);
      if (gx + 1 < gridW && silMask[idx + 1]) neighborMaxL = Math.max(neighborMaxL, localMaxDist[idx + 1]);
      if (gy > 0 && silMask[idx - gridW]) neighborMaxL = Math.max(neighborMaxL, localMaxDist[idx - gridW]);
      if (gy + 1 < gridH && silMask[idx + gridW]) neighborMaxL = Math.max(neighborMaxL, localMaxDist[idx + gridW]);

      let thickness: number;
      const isThinProp = !isFullFramePhoto && lMax <= 2.1 && neighborMaxL <= 2.35;
      if (isThinProp) thinPropGrid[idx] = 1;

      if (isFullFramePhoto) {
        // Luminance-guided sculpted bas-relief plaque for full-bleed photos (economical & crisp!)
        const cLab = getColorOklab(frontColors[idx] ?? 'light_gray');
        const reliefBoost = cLab[0] >= 0.55 ? 1 : 0;
        thickness = Math.max(2, Math.min(maxCoreDepth, (d >= 2 ? 3 : 2) + reliefBoost));
      } else if (isThinProp) {
        thickness = d >= 1.4 ? 2 : 1;
      } else if (style === 'minecraft') {
        const target = Math.round(Math.min(maxCoreDepth, lMax * 1.6));
        thickness = Math.max(cfg.minBody, Math.min(maxCoreDepth, target));
        if (d <= 1.05 && thickness >= 5) thickness -= 1;
      } else if (style === 'brickheadz') {
        const target = Math.round(Math.min(maxCoreDepth, lMax * 1.7));
        thickness = Math.max(cfg.minBody, Math.min(maxCoreDepth, target));
        if (d <= 1.05 && thickness >= 5) thickness -= 1;
      } else if (style === 'chibi') {
        const normD = d / Math.max(1, maxDist);
        thickness = Math.max(
          2,
          Math.min(maxCoreDepth, Math.round(2 + (maxCoreDepth - 2) * Math.pow(normD, 0.58))),
        );
      } else {
        const target = Math.round(Math.min(maxCoreDepth, lMax * 1.3));
        thickness = Math.max(2, Math.min(maxCoreDepth, target));
      }

      // Grounding stability on bottom 2 layers ONLY for main body/feet (never inflate low prop tips)
      if (gy <= 1 && !isThinProp) {
        thickness = Math.max(thickness, Math.min(maxCoreDepth, isFullFramePhoto ? 3 : 4));
      }
      thicknessGrid[idx] = thickness;
    }
  }

  // Gentle 1-pass median smoothing on body thickness (skipping thin props) eliminates
  // awkward 1-stud jagged back ledges -> fewer tiny 1x1 bricks, fewer overhangs, and lower PLA!
  const smoothedThickness = new Uint8Array(thicknessGrid);
  for (let gy = 1; gy < gridH - 1; gy++) {
    for (let gx = 1; gx < gridW - 1; gx++) {
      const idx = gy * gridW + gx;
      if (!silMask[idx] || thinPropGrid[idx]) continue;
      const vals: number[] = [thicknessGrid[idx]];
      if (silMask[idx - 1] && !thinPropGrid[idx - 1]) vals.push(thicknessGrid[idx - 1]);
      if (silMask[idx + 1] && !thinPropGrid[idx + 1]) vals.push(thicknessGrid[idx + 1]);
      if (silMask[idx - gridW] && !thinPropGrid[idx - gridW]) vals.push(thicknessGrid[idx - gridW]);
      if (silMask[idx + gridW] && !thinPropGrid[idx + gridW]) vals.push(thicknessGrid[idx + gridW]);
      if (vals.length >= 4) {
        vals.sort((a, b) => a - b);
        smoothedThickness[idx] = vals[Math.floor(vals.length / 2)];
      }
    }
  }

  const voxels = new Map<string, string>();
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gy * gridW + gx;
      if (!silMask[idx]) continue;

      const frontCol = frontColors[idx] ?? 'light_gray';
      const backCol = getBackColor(gx, gy);
      const d = dist[idx];
      const thickness = Math.max(1, smoothedThickness[idx]);
      const isThinProp = thinPropGrid[idx] === 1;

      let zMin: number;
      let zMax: number;

      if (style === 'chibi' && !isFullFramePhoto) {
        const halfBack = Math.floor((thickness - 1) / 2);
        const halfFront = thickness - 1 - halfBack;
        zMin = centerZ - halfBack;
        zMax = centerZ + halfFront;
      } else if (isThinProp) {
        const propFrontZ = Math.max(centerZ, coreFrontZ - 1);
        zMax = propFrontZ;
        zMin = propFrontZ - (thickness - 1);
      } else {
        const frontRecess =
          !isFullFramePhoto && style === 'brickheadz' && d <= 1.05 && thickness <= maxCoreDepth - 2
            ? 1
            : 0;
        zMax = coreFrontZ - frontRecess;
        zMin = zMax - (thickness - 1);
      }

      for (let gz = zMin; gz <= zMax; gz++) {
        const isFrontSurface = gz === zMax || (thickness <= 2 && gz === zMin);
        const col = isFrontSurface ? frontCol : backCol;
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
