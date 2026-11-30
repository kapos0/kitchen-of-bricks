import { COLOR_BY_ID, labDistance, matchBrickColor, rgbToLab } from './palette';
import type { ImageQuantizeOptions, PixelGrid } from './types';

export function createBlankGrid(size: number): PixelGrid {
  return {
    width: size,
    height: size,
    cells: new Array<string | null>(size * size).fill(null),
  };
}

export function cloneGrid(grid: PixelGrid): PixelGrid {
  return {
    width: grid.width,
    height: grid.height,
    cells: [...grid.cells],
  };
}

export function getPixel(grid: PixelGrid, x: number, y: number): string | null {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return null;
  return grid.cells[y * grid.width + x];
}

export function setPixel(
  grid: PixelGrid,
  x: number,
  y: number,
  colorId: string | null,
  mirrorX = false
): PixelGrid {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return grid;
  const idx = y * grid.width + x;
  const mirrorIdx = mirrorX ? y * grid.width + (grid.width - 1 - x) : -1;

  if (grid.cells[idx] === colorId && (mirrorIdx < 0 || grid.cells[mirrorIdx] === colorId)) {
    return grid;
  }

  const next = [...grid.cells];
  next[idx] = colorId;
  if (mirrorIdx >= 0) {
    next[mirrorIdx] = colorId;
  }
  return { width: grid.width, height: grid.height, cells: next };
}

export function floodFill(
  grid: PixelGrid,
  startX: number,
  startY: number,
  fillColorId: string | null
): PixelGrid {
  if (startX < 0 || startY < 0 || startX >= grid.width || startY >= grid.height) {
    return grid;
  }
  const target = grid.cells[startY * grid.width + startX];
  if (target === fillColorId) return grid;

  const next = [...grid.cells];
  const stack: [number, number][] = [[startX, startY]];
  const visited = new Uint8Array(grid.width * grid.height);

  while (stack.length > 0) {
    const [cx, cy] = stack.pop()!;
    const idx = cy * grid.width + cx;
    if (visited[idx]) continue;
    visited[idx] = 1;
    if (next[idx] !== target) continue;

    next[idx] = fillColorId;
    if (cx > 0) stack.push([cx - 1, cy]);
    if (cx + 1 < grid.width) stack.push([cx + 1, cy]);
    if (cy > 0) stack.push([cx, cy - 1]);
    if (cy + 1 < grid.height) stack.push([cx, cy + 1]);
  }

  return { width: grid.width, height: grid.height, cells: next };
}

export function flipHorizontal(grid: PixelGrid): PixelGrid {
  const next = new Array<string | null>(grid.width * grid.height);
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      next[y * grid.width + (grid.width - 1 - x)] = grid.cells[y * grid.width + x];
    }
  }
  return { width: grid.width, height: grid.height, cells: next };
}

export function countFilledPixels(grid: PixelGrid): number {
  let count = 0;
  for (const c of grid.cells) {
    if (c !== null) count++;
  }
  return count;
}

/**
 * Resize an existing pixel grid cleanly using nearest-neighbor sampling
 * so changing canvas size preserves artwork structure.
 */
export function resizePixelGrid(grid: PixelGrid, newSize: number): PixelGrid {
  if (grid.width === newSize && grid.height === newSize) return cloneGrid(grid);
  const cells = new Array<string | null>(newSize * newSize).fill(null);
  for (let y = 0; y < newSize; y++) {
    const sy = Math.min(grid.height - 1, Math.floor((y / newSize) * grid.height));
    for (let x = 0; x < newSize; x++) {
      const sx = Math.min(grid.width - 1, Math.floor((x / newSize) * grid.width));
      cells[y * newSize + x] = grid.cells[sy * grid.width + sx];
    }
  }
  return { width: newSize, height: newSize, cells };
}

interface LabCluster {
  lab: [number, number, number];
  count: number;
}

/**
 * Extracts up to `maxPrototypes` representative background LAB colors from the
 * image border so multi-tone backdrops (e.g., sky + floor, studio gradients)
 * are modeled accurately without averaging unrelated colors into gray.
 */
function buildBorderPrototypes(
  labBuf: Float32Array,
  alphaMask: Uint8Array,
  w: number,
  h: number,
  maxPrototypes = 4
): LabCluster[] {
  const samples: [number, number, number][] = [];
  const step = Math.max(1, Math.floor(Math.min(w, h) / 40));

  const pushSample = (x: number, y: number) => {
    const p = y * w + x;
    if (alphaMask[p] === 0) return;
    samples.push([labBuf[p * 3], labBuf[p * 3 + 1], labBuf[p * 3 + 2]]);
  };

  for (let x = 0; x < w; x += step) {
    pushSample(x, 0);
    if (h > 1) pushSample(x, h - 1);
  }
  for (let y = 0; y < h; y += step) {
    pushSample(0, y);
    if (w > 1) pushSample(w - 1, y);
  }
  // Extra weight for corners since subjects rarely occupy all 4 corners
  const corners: [number, number][] = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  for (const [cx, cy] of corners) {
    pushSample(cx, cy);
    pushSample(cx, cy);
  }

  if (samples.length === 0) return [];

  // Greedy LAB clustering (merge radius 18 LAB units)
  const clusters: LabCluster[] = [];
  for (const s of samples) {
    let bestCluster: LabCluster | null = null;
    let bestDist = Infinity;
    for (const c of clusters) {
      const d = labDistance(s, c.lab);
      if (d < bestDist) {
        bestDist = d;
        bestCluster = c;
      }
    }
    if (bestCluster && bestDist <= 18) {
      const n = bestCluster.count;
      bestCluster.lab = [
        (bestCluster.lab[0] * n + s[0]) / (n + 1),
        (bestCluster.lab[1] * n + s[1]) / (n + 1),
        (bestCluster.lab[2] * n + s[2]) / (n + 1),
      ];
      bestCluster.count = n + 1;
    } else {
      clusters.push({ lab: [s[0], s[1], s[2]], count: 1 });
    }
  }

  clusters.sort((a, b) => b.count - a.count);
  const minCount = Math.max(2, Math.floor(samples.length * 0.08));
  const kept = clusters.filter((c) => c.count >= minCount).slice(0, maxPrototypes);
  return kept.length > 0 ? kept : clusters.slice(0, 1);
}

/**
 * Runs edge-stopped, prototype-anchored border flood-fill to remove background
 * without leaking across subject contours.
 */
function runBorderBackgroundRemoval(
  labBuf: Float32Array,
  baseMask: Uint8Array,
  w: number,
  h: number,
  prototypes: LabCluster[],
  tol: number
): Uint8Array {
  const mask = new Uint8Array(baseMask);
  if (prototypes.length === 0) return mask;

  const totalPx = w * h;
  const visited = new Uint8Array(totalPx);
  const queue = new Int32Array(totalPx);
  let head = 0;
  let tail = 0;

  const minProtoDist = (p: number): number => {
    const l0 = labBuf[p * 3];
    const a0 = labBuf[p * 3 + 1];
    const b0 = labBuf[p * 3 + 2];
    let best = Infinity;
    for (const proto of prototypes) {
      const dL = l0 - proto.lab[0];
      const da = a0 - proto.lab[1];
      const db = b0 - proto.lab[2];
      const d = Math.sqrt(dL * dL * 1.15 + da * da + db * db);
      if (d < best) best = d;
    }
    return best;
  };

  const pixelStepDist = (p1: number, p2: number): number => {
    const dL = labBuf[p1 * 3] - labBuf[p2 * 3];
    const da = labBuf[p1 * 3 + 1] - labBuf[p2 * 3 + 1];
    const db = labBuf[p1 * 3 + 2] - labBuf[p2 * 3 + 2];
    return Math.sqrt(dL * dL * 1.15 + da * da + db * db);
  };

  const trySeed = (x: number, y: number) => {
    const p = y * w + x;
    if (visited[p] || mask[p] === 0) return;
    if (minProtoDist(p) <= tol) {
      visited[p] = 1;
      mask[p] = 0;
      queue[tail++] = p;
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

  // Strict prototype-anchored BFS: prevents smooth gradients inside the subject
  // from leaking the background flood-fill into faces/bodies.
  const protoLimit = tol * 1.12;
  const gradientProtoLimit = tol * 1.48;
  const edgeStopStep = Math.max(7, tol * 0.52);
  const smoothStep = Math.max(3.5, tol * 0.22);

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % w;
    const cy = (cur - cx) / w;

    if (cx > 0) {
      const np = cur - 1;
      if (!visited[np] && mask[np] === 1) {
        const pd = minProtoDist(np);
        const sd = pixelStepDist(cur, np);
        if ((pd <= protoLimit && sd <= edgeStopStep) || (pd <= gradientProtoLimit && sd <= smoothStep)) {
          visited[np] = 1;
          mask[np] = 0;
          queue[tail++] = np;
        }
      }
    }
    if (cx + 1 < w) {
      const np = cur + 1;
      if (!visited[np] && mask[np] === 1) {
        const pd = minProtoDist(np);
        const sd = pixelStepDist(cur, np);
        if ((pd <= protoLimit && sd <= edgeStopStep) || (pd <= gradientProtoLimit && sd <= smoothStep)) {
          visited[np] = 1;
          mask[np] = 0;
          queue[tail++] = np;
        }
      }
    }
    if (cy > 0) {
      const np = cur - w;
      if (!visited[np] && mask[np] === 1) {
        const pd = minProtoDist(np);
        const sd = pixelStepDist(cur, np);
        if ((pd <= protoLimit && sd <= edgeStopStep) || (pd <= gradientProtoLimit && sd <= smoothStep)) {
          visited[np] = 1;
          mask[np] = 0;
          queue[tail++] = np;
        }
      }
    }
    if (cy + 1 < h) {
      const np = cur + w;
      if (!visited[np] && mask[np] === 1) {
        const pd = minProtoDist(np);
        const sd = pixelStepDist(cur, np);
        if ((pd <= protoLimit && sd <= edgeStopStep) || (pd <= gradientProtoLimit && sd <= smoothStep)) {
          visited[np] = 1;
          mask[np] = 0;
          queue[tail++] = np;
        }
      }
    }
  }

  return mask;
}

/**
 * Cleans up a high-resolution binary foreground mask:
 * 1) Fills tiny interior pinholes and removes 1px hair/noise specks (majority filter)
 * 2) Extracts connected components and removes small stray background fragments
 *    (especially corner clutter) so bounding-box framing focuses tightly on the main subject.
 */
function cleanAndIsolateForegroundMask(mask: Uint8Array, w: number, h: number): Uint8Array {
  const totalPx = w * h;
  const smoothed = new Uint8Array(mask);

  // Light 3x3 morphological cleanup (only when image is large enough that 1px is noise)
  if (w >= 24 && h >= 24) {
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            neighbors += mask[(y + dy) * w + (x + dx)];
          }
        }
        if (mask[idx] === 1 && neighbors <= 2) {
          smoothed[idx] = 0; // Remove thin stray whisker/speck
        } else if (mask[idx] === 0 && neighbors >= 6) {
          smoothed[idx] = 1; // Fill tiny interior pinhole
        }
      }
    }
  }

  // Connected component labeling (4-connected)
  const labels = new Int32Array(totalPx);
  const compAreas: number[] = [0];
  const compScores: number[] = [0];
  const compTouchesBorder: boolean[] = [false];
  const queue = new Int32Array(totalPx);
  let nextLabel = 1;
  const cxImg = w / 2;
  const cyImg = h / 2;
  const maxR = Math.hypot(cxImg, cyImg) || 1;

  for (let p = 0; p < totalPx; p++) {
    if (smoothed[p] === 0 || labels[p] !== 0) continue;
    const label = nextLabel++;
    let head = 0;
    let tail = 0;
    labels[p] = label;
    queue[tail++] = p;

    let area = 0;
    let sumX = 0;
    let sumY = 0;
    let borderHits = 0;

    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur - x) / w;
      area++;
      sumX += x;
      sumY += y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) borderHits++;

      if (x > 0 && smoothed[cur - 1] === 1 && labels[cur - 1] === 0) {
        labels[cur - 1] = label;
        queue[tail++] = cur - 1;
      }
      if (x + 1 < w && smoothed[cur + 1] === 1 && labels[cur + 1] === 0) {
        labels[cur + 1] = label;
        queue[tail++] = cur + 1;
      }
      if (y > 0 && smoothed[cur - w] === 1 && labels[cur - w] === 0) {
        labels[cur - w] = label;
        queue[tail++] = cur - w;
      }
      if (y + 1 < h && smoothed[cur + w] === 1 && labels[cur + w] === 0) {
        labels[cur + w] = label;
        queue[tail++] = cur + w;
      }
    }

    const meanX = sumX / area;
    const meanY = sumY / area;
    const distNorm = Math.hypot(meanX - cxImg, meanY - cyImg) / maxR;
    const centerWeight = 1.35 - distNorm * 0.7;
    const borderRatio = borderHits / Math.max(1, area);
    const borderPenalty = borderRatio > 0.25 ? 0.55 : 1.0;

    compAreas.push(area);
    compScores.push(area * centerWeight * borderPenalty);
    compTouchesBorder.push(borderRatio > 0.18);
  }

  if (nextLabel <= 2) {
    return smoothed; // 0 or 1 component — already clean
  }

  let primaryLabel = 1;
  for (let l = 2; l < nextLabel; l++) {
    if (compScores[l] > compScores[primaryLabel]) {
      primaryLabel = l;
    }
  }

  const primaryArea = compAreas[primaryLabel];
  const keepLabel = new Uint8Array(nextLabel);
  keepLabel[primaryLabel] = 1;

  // Keep substantial secondary parts (e.g., separated ears/accessories near subject),
  // but drop tiny specks and corner background clutter.
  for (let l = 1; l < nextLabel; l++) {
    if (l === primaryLabel) continue;
    const minRatio = compTouchesBorder[l] ? 0.28 : 0.10;
    if (compAreas[l] >= Math.max(6, primaryArea * minRatio)) {
      keepLabel[l] = 1;
    }
  }

  const out = new Uint8Array(totalPx);
  for (let p = 0; p < totalPx; p++) {
    if (labels[p] > 0 && keepLabel[labels[p]] === 1) {
      out[p] = 1;
    }
  }
  return out;
}

/** Threshold (in CIE LAB units) below which adjacent pixel transitions are smoothed into one clean region */
export const COLOR_TRANSITION_THRESHOLD_LAB = 18.0;
/** Threshold (in CIE LAB units) for snapping isolated noisy palette transitions to neighbor majority */
export const PALETTE_MERGE_THRESHOLD_LAB = 24.0;
/** Hysteresis foreground coverage thresholds to prevent jagged 1-pixel silhouette teeth */
const SILHOUETTE_STRONG_THRESHOLD = 0.52;
const SILHOUETTE_WEAK_THRESHOLD = 0.34;

/**
 * Edge-preserving bilateral transition smoother in LAB space:
 * Blends neighboring cells ONLY when their perceptual color distance is within
 * `transitionThresholdLab`, eliminating blotchy lighting/JPEG transitions while
 * keeping crisp edges (eyes, outlines, clothing borders) razor-sharp.
 */
function smoothCellLabTransitions(
  cellLabs: ([number, number, number] | null)[],
  size: number,
  transitionThresholdLab: number
): ([number, number, number] | null)[] {
  const out: ([number, number, number] | null)[] = new Array(size * size).fill(null);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const cur = cellLabs[idx];
      if (!cur) continue;

      let lSum = cur[0] * 2.5;
      let aSum = cur[1] * 2.5;
      let bSum = cur[2] * 2.5;
      let wSum = 2.5;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= size) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= size) continue;
          const nb = cellLabs[ny * size + nx];
          if (!nb) continue;

          const dist = labDistance(cur, nb);
          if (dist <= transitionThresholdLab) {
            const spatialW = dx === 0 || dy === 0 ? 1.0 : 0.6;
            const rangeW = 1.0 - dist / (transitionThresholdLab * 1.25);
            const wt = spatialW * Math.max(0.15, rangeW);
            lSum += nb[0] * wt;
            aSum += nb[1] * wt;
            bSum += nb[2] * wt;
            wSum += wt;
          }
        }
      }

      out[idx] = [lSum / wSum, aSum / wSum, bSum / wSum];
    }
  }

  return out;
}

/**
 * Converts a CIE L*a*b* triple back to clamped sRGB (0-255) so smoothed LAB
 * representatives can pass cleanly through neutral-protected matchBrickColor.
 */
function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const finv = (t: number) => (t > 0.20689655 ? t * t * t : (t - 16 / 116) / 7.787);
  const x = finv(fx) * 0.95047;
  const y = finv(fy) * 1.0;
  const z = finv(fz) * 1.08883;

  const rl = x * 3.2404542 - y * 1.5371385 - z * 0.4985314;
  const gl = -x * 0.9692660 + y * 1.8760108 + z * 0.0415560;
  const bl = x * 0.0556434 - y * 0.2040259 + z * 1.0572252;

  const toSrgb = (c: number) => {
    const clamped = Math.max(0, Math.min(1, c));
    const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(s * 255)));
  };

  return [toSrgb(rl), toSrgb(gl), toSrgb(bl)];
}

/**
 * Post-processes the quantized brick grid so silhouettes are cohesive and clean:
 * - Fills 1-pixel interior pinholes
 * - Removes tiny disconnected floating specks (1-2 pixels)
 * - Prunes asymmetrical 1-pixel hanging silhouette spurs
 * - Applies LAB transition thresholding to merge subtle color jitter while preserving high-contrast accents
 */
function polishQuantizedGrid(cells: (string | null)[], size: number): (string | null)[] {
  const filled = [...cells];

  // 1) Fill 1-pixel completely enclosed interior pinholes
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = y * size + x;
      if (filled[idx] !== null) continue;
      const n4 = [
        cells[(y - 1) * size + x],
        cells[(y + 1) * size + x],
        cells[y * size + (x - 1)],
        cells[y * size + (x + 1)],
      ];
      if (n4.every((c) => c !== null)) {
        const freq = new Map<string, number>();
        for (const c of n4) {
          if (c) freq.set(c, (freq.get(c) ?? 0) + 1);
        }
        const best = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
        if (best) filled[idx] = best[0];
      }
    }
  }

  // 2) Remove tiny disconnected floating pixel islands (8-connected)
  const totalFilled = filled.filter((c) => c !== null).length;
  if (totalFilled >= 16) {
    const labels = new Int32Array(size * size);
    const compSizes: number[] = [0];
    let nextLabel = 1;

    for (let i = 0; i < filled.length; i++) {
      if (filled[i] === null || labels[i] !== 0) continue;
      const label = nextLabel++;
      const stack = [i];
      labels[i] = label;
      let count = 0;
      while (stack.length > 0) {
        const cur = stack.pop()!;
        count++;
        const cx = cur % size;
        const cy = (cur - cx) / size;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const np = ny * size + nx;
            if (filled[np] !== null && labels[np] === 0) {
              labels[np] = label;
              stack.push(np);
            }
          }
        }
      }
      compSizes.push(count);
    }

    if (nextLabel > 2) {
      let maxComp = 0;
      for (let l = 1; l < nextLabel; l++) {
        if (compSizes[l] > maxComp) maxComp = compSizes[l];
      }
      const minIsland = Math.max(2, Math.floor(maxComp * 0.05));
      for (let i = 0; i < filled.length; i++) {
        const l = labels[i];
        if (l > 0 && compSizes[l] < minIsland) {
          filled[i] = null;
        }
      }
    }
  }

  // 3) Prune single asymmetrical 1-pixel hanging silhouette spurs (protects symmetric ears/feet)
  if (totalFilled >= 24) {
    const spurSnapshot = [...filled];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        if (spurSnapshot[idx] === null) continue;
        let cardNeighbors = 0;
        if (x > 0 && spurSnapshot[idx - 1] !== null) cardNeighbors++;
        if (x + 1 < size && spurSnapshot[idx + 1] !== null) cardNeighbors++;
        if (y > 0 && spurSnapshot[idx - size] !== null) cardNeighbors++;
        if (y + 1 < size && spurSnapshot[idx + size] !== null) cardNeighbors++;
        if (cardNeighbors <= 1) {
          const mirrorX = size - 1 - x;
          const hasSymmetricPartner = mirrorX !== x && spurSnapshot[y * size + mirrorX] !== null;
          if (!hasSymmetricPartner) {
            filled[idx] = null;
          }
        }
      }
    }
  }

  // 4) Thresholded color-transition smoothing & feature-preserving despeckle
  const cleaned = [...filled];
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = y * size + x;
      const cur = filled[idx];
      if (!cur) continue;
      const n4 = [
        filled[(y - 1) * size + x],
        filled[(y + 1) * size + x],
        filled[y * size + (x - 1)],
        filled[y * size + (x + 1)],
      ];
      const sameCount = n4.filter((c) => c === cur).length;
      const freq = new Map<string, number>();
      for (const nc of n4) {
        if (nc) freq.set(nc, (freq.get(nc) ?? 0) + 1);
      }
      const sorted = [...freq.entries()].sort((a, b) => b[1] - a[1]);
      if (sorted.length === 0) continue;

      const [domId, domCount] = sorted[0];
      if (domId === cur) continue;

      const curColor = COLOR_BY_ID[cur];
      const domColor = COLOR_BY_ID[domId];
      const deltaLab =
        curColor && domColor ? labDistance(curColor.lab, domColor.lab) : 999;

      // Case A: Subtle color transition below threshold (e.g., cream/white or orange/caramel flicker)
      if (deltaLab <= PALETTE_MERGE_THRESHOLD_LAB && sameCount <= 1 && domCount >= 2) {
        cleaned[idx] = domId;
        continue;
      }

      // Case B: Isolated 1-pixel outlier surrounded by >= 3 identical neighbors
      if (sameCount === 0 && domCount >= 3) {
        const isIntentionalAccent =
          (cur === 'black' || cur === 'white') &&
          curColor &&
          domColor &&
          Math.abs(curColor.lab[0] - domColor.lab[0]) > 42;
        if (!isIntentionalAccent) {
          cleaned[idx] = domId;
        }
      }
    }
  }

  return cleaned;
}

/**
 * Quantizes an RGBA pixel buffer (from a photo or AI-styled image) into a clean
 * brick-palette PixelGrid with multi-cluster border background removal,
 * dominant subject isolation, silhouette hysteresis thresholding, LAB pixel-transition
 * smoothing, crisp majority-vote sampling, and speckle polish.
 */
export function quantizeRgbaToGrid(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
  targetSize: number,
  options: ImageQuantizeOptions
): PixelGrid {
  const totalPx = imgWidth * imgHeight;
  const alphaMask = new Uint8Array(totalPx); // 1 = opaque, 0 = transparent
  let transparentCount = 0;

  for (let i = 0; i < totalPx; i++) {
    if (rgba[i * 4 + 3] >= 96) {
      alphaMask[i] = 1;
    } else {
      alphaMask[i] = 0;
      transparentCount++;
    }
  }

  // Precompute LAB for all pixels once
  const labBuf = new Float32Array(totalPx * 3);
  for (let i = 0; i < totalPx; i++) {
    const [L, a, b] = rgbToLab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    labBuf[i * 3] = L;
    labBuf[i * 3 + 1] = a;
    labBuf[i * 3 + 2] = b;
  }

  // If the uploaded PNG already has a real transparent background (>= 8% transparent),
  // trust its alpha cutout rather than aggressively eating subject colors touching edges.
  const hasRealAlphaCutout = transparentCount / Math.max(1, totalPx) >= 0.08;
  let mask: Uint8Array = new Uint8Array(alphaMask);

  if (options.removeBackground && !hasRealAlphaCutout) {
    const prototypes = buildBorderPrototypes(labBuf, alphaMask, imgWidth, imgHeight, 4);
    const tol = Math.max(8, options.bgTolerance);
    let candidate = runBorderBackgroundRemoval(labBuf, alphaMask, imgWidth, imgHeight, prototypes, tol);

    let fgPixels = 0;
    for (let i = 0; i < totalPx; i++) fgPixels += candidate[i];

    // Safety fallback: if tolerance ate almost the whole subject (< 5% left), retry gently
    if (fgPixels / Math.max(1, totalPx) < 0.05) {
      candidate = runBorderBackgroundRemoval(
        labBuf,
        alphaMask,
        imgWidth,
        imgHeight,
        prototypes.slice(0, 1),
        Math.max(8, tol * 0.5)
      );
      fgPixels = 0;
      for (let i = 0; i < totalPx; i++) fgPixels += candidate[i];
    }

    if (fgPixels / Math.max(1, totalPx) >= 0.04) {
      mask = candidate;
    }
  }

  // Isolate dominant subject and discard stray background fragments before cropping
  if (options.removeBackground || hasRealAlphaCutout) {
    mask = cleanAndIsolateForegroundMask(mask, imgWidth, imgHeight);
  }

  // Find tight foreground bounding box
  let minX = imgWidth;
  let minY = imgHeight;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < imgHeight; y++) {
    for (let x = 0; x < imgWidth; x++) {
      if (mask[y * imgWidth + x] === 1) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Fallback if mask ended up empty
  if (maxX < minX || maxY < minY) {
    minX = 0;
    minY = 0;
    maxX = imgWidth - 1;
    maxY = imgHeight - 1;
    mask.fill(1);
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const pad = Math.max(1, Math.round(targetSize * 0.05));
  const innerSize = Math.max(4, targetSize - pad * 2);
  const scale = Math.min(innerSize / cropW, innerSize / cropH);
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));
  const offX = Math.floor((targetSize - outW) / 2);
  const offY = targetSize - pad - outH; // Ground subject neatly near bottom edge

  // Step 1: Collect cell coverage and dominant RGB/LAB representatives
  const cellCoverage = new Float32Array(targetSize * targetSize);
  const cellRgbRaw: ([number, number, number] | null)[] = new Array(targetSize * targetSize).fill(null);
  const cellAccentLock = new Uint8Array(targetSize * targetSize); // 1 = preserve crisp dark eye/accent
  const contrastFactor = options.contrastBoost > 0 ? 1 + options.contrastBoost * 0.32 : 1;

  for (let gy = 0; gy < outH; gy++) {
    const sy0 = minY + Math.floor((gy / outH) * cropH);
    const sy1 = Math.min(
      maxY + 1,
      minY + Math.max(sy0 - minY + 1, Math.floor(((gy + 1) / outH) * cropH))
    );
    for (let gx = 0; gx < outW; gx++) {
      const sx0 = minX + Math.floor((gx / outW) * cropW);
      const sx1 = Math.min(
        maxX + 1,
        minX + Math.max(sx0 - minX + 1, Math.floor(((gx + 1) / outW) * cropW))
      );

      let fgCount = 0;
      let totalArea = 0;
      const cellVotes = new Map<string, { weight: number; r: number; g: number; b: number; n: number }>();

      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          totalArea++;
          const p = sy * imgWidth + sx;
          if (mask[p] !== 1) continue;
          fgCount++;
          const idx = p * 4;
          let r = rgba[idx];
          let g = rgba[idx + 1];
          let b = rgba[idx + 2];
          if (contrastFactor !== 1) {
            r = Math.max(0, Math.min(255, (r - 128) * contrastFactor + 128));
            g = Math.max(0, Math.min(255, (g - 128) * contrastFactor + 128));
            b = Math.max(0, Math.min(255, (b - 128) * contrastFactor + 128));
          }
          const matched = matchBrickColor(r, g, b);
          const isInterior = gx > 0 && gy > 0 && gx < outW - 1 && gy < outH - 1;
          const weight = isInterior && matched.id === 'black' ? 1.25 : 1.0;
          const bucket = cellVotes.get(matched.id);
          if (bucket) {
            bucket.weight += weight;
            bucket.r += r;
            bucket.g += g;
            bucket.b += b;
            bucket.n += 1;
          } else {
            cellVotes.set(matched.id, { weight, r, g, b, n: 1 });
          }
        }
      }

      const cov = fgCount / Math.max(1, totalArea);
      const gridIdx = (offY + gy) * targetSize + (offX + gx);
      cellCoverage[gridIdx] = cov;

      if (fgCount > 0 && cov >= SILHOUETTE_WEAK_THRESHOLD) {
        let bestId = '';
        let bestBucket: { weight: number; r: number; g: number; b: number; n: number } | null = null;
        for (const [cid, bucket] of cellVotes.entries()) {
          if (!bestBucket || bucket.weight > bestBucket.weight) {
            bestId = cid;
            bestBucket = bucket;
          }
        }
        if (bestBucket) {
          cellRgbRaw[gridIdx] = [
            bestBucket.r / bestBucket.n,
            bestBucket.g / bestBucket.n,
            bestBucket.b / bestBucket.n,
          ];
          if (bestId === 'black') {
            cellAccentLock[gridIdx] = 1;
          }
        }
      }
    }
  }

  // Step 2: Silhouette coverage hysteresis thresholding
  // Strong cells (>= 0.52) are kept; weak border cells (0.34..0.52) are kept ONLY if
  // supported by >= 2 strong cardinal neighbors, eliminating spiky silhouette artifacts.
  const cellLabs: ([number, number, number] | null)[] = new Array(targetSize * targetSize).fill(null);
  for (let y = 0; y < targetSize; y++) {
    for (let x = 0; x < targetSize; x++) {
      const idx = y * targetSize + x;
      const rgb = cellRgbRaw[idx];
      if (!rgb) continue;
      const cov = cellCoverage[idx];
      let keep = cov >= SILHOUETTE_STRONG_THRESHOLD;
      if (!keep && cov >= SILHOUETTE_WEAK_THRESHOLD) {
        let strongNeighbors = 0;
        if (x > 0 && cellCoverage[idx - 1] >= SILHOUETTE_STRONG_THRESHOLD) strongNeighbors++;
        if (x + 1 < targetSize && cellCoverage[idx + 1] >= SILHOUETTE_STRONG_THRESHOLD) strongNeighbors++;
        if (y > 0 && cellCoverage[idx - targetSize] >= SILHOUETTE_STRONG_THRESHOLD) strongNeighbors++;
        if (y + 1 < targetSize && cellCoverage[idx + targetSize] >= SILHOUETTE_STRONG_THRESHOLD) strongNeighbors++;
        keep = strongNeighbors >= 2;
      }
      if (keep) {
        cellLabs[idx] = rgbToLab(rgb[0], rgb[1], rgb[2]);
      }
    }
  }

  // Step 3: Edge-preserving LAB pixel-transition smoothing with explicit threshold
  const smoothedLabs = smoothCellLabTransitions(
    cellLabs,
    targetSize,
    COLOR_TRANSITION_THRESHOLD_LAB
  );

  // Step 4: Match smoothed cells to brick palette (keeping locked dark accents sharp)
  const cellRgbRepresentatives: ([number, number, number] | null)[] = new Array(
    targetSize * targetSize
  ).fill(null);
  const initialCells: (string | null)[] = new Array(targetSize * targetSize).fill(null);
  const globalCounts = new Map<string, number>();

  for (let i = 0; i < targetSize * targetSize; i++) {
    const lab = smoothedLabs[i];
    if (!lab) continue;
    const rgb = cellAccentLock[i] && cellRgbRaw[i] ? cellRgbRaw[i]! : labToRgb(lab[0], lab[1], lab[2]);
    const matched = matchBrickColor(rgb[0], rgb[1], rgb[2]);
    initialCells[i] = matched.id;
    cellRgbRepresentatives[i] = rgb;
    globalCounts.set(matched.id, (globalCounts.get(matched.id) ?? 0) + 1);
  }

  // Step 5: Limit active colors to maxColors for clean, uncluttered brick models
  const maxColors = Math.max(2, Math.min(16, options.maxColors));
  let finalCells = initialCells;
  if (globalCounts.size > maxColors) {
    const topColors = new Set(
      [...globalCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxColors)
        .map(([id]) => id)
    );
    finalCells = cellRgbRepresentatives.map((rgb, i) => {
      if (!rgb || !initialCells[i]) return null;
      if (topColors.has(initialCells[i]!)) return initialCells[i];
      return matchBrickColor(rgb[0], rgb[1], rgb[2], topColors).id;
    });
  }

  const polished = polishQuantizedGrid(finalCells, targetSize);
  return { width: targetSize, height: targetSize, cells: polished };
}
