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
  getBrickPhysicalDims,
  normalizeVoxelGrid,
  parseVoxelKey,
  voxelKey,
} from './voxelEngine';
import type { DesignStyle, PrintProfile, ScalePreset, VoxelGrid } from './types';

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
 * Computes approximate global share (0..1) of each palette color across the cropped foreground
 * so resampling & despeckling can distinguish compact minority accents (eyes, pink cheeks, highlights)
 * from broad structural regions (body, background, scarf, hood) without hardcoding color names.
 */
function computeGlobalColorShares(
  imageData: ImageDataLike,
  fgMask: Uint8Array | null,
  minPx: number,
  minPy: number,
  cropW: number,
  cropH: number,
): Map<string, number> {
  const { width: imgW, data } = imageData;
  const stepX = Math.max(1, Math.floor(cropW / 72));
  const stepY = Math.max(1, Math.floor(cropH / 72));
  const counts = new Map<string, number>();
  let totalFg = 0;

  for (let py = minPy; py < minPy + cropH; py += stepY) {
    const rowOffset = py * imgW;
    for (let px = minPx; px < minPx + cropW; px += stepX) {
      const idx = rowOffset + px;
      const o = idx * 4;
      const isFg = fgMask ? fgMask[idx] === 1 : (data[o + 3] ?? 255) >= 90;
      if (!isFg) continue;
      totalFg++;
      const cid = findNearestColor(data[o], data[o + 1], data[o + 2]).id;
      counts.set(cid, (counts.get(cid) ?? 0) + 1);
    }
  }

  const shares = new Map<string, number>();
  if (totalFg > 0) {
    for (const [cid, cnt] of counts.entries()) {
      shares.set(cid, cnt / totalFg);
    }
  }
  return shares;
}

interface DetectedPixelArtGrid {
  width: number;
  height: number;
  mask: Uint8Array;
  colors: Array<string | undefined>;
  isSymmetric: boolean;
}

/**
 * Automatically detects crisp upscaled pixel-art / voxel-art sprites (e.g. 20x22 sprite upscaled to 560x560
 * or resized cleanly) by measuring run-length steps and validating 3x3 interior cell uniformity.
 * Returns the exact native discrete color matrix when detected, or null for smooth photos / 3D renders.
 */
function detectPixelArtGrid(
  imageData: ImageDataLike,
  fgMask: Uint8Array | null,
  minPx: number,
  minPy: number,
  cropW: number,
  cropH: number,
): DetectedPixelArtGrid | null {
  if (cropW < 32 || cropH < 32) return null;

  const { width: imgW, data } = imageData;
  const isFgAt = (px: number, py: number): boolean => {
    const idx = py * imgW + px;
    return fgMask ? fgMask[idx] === 1 : (data[idx * 4 + 3] ?? 255) >= 90;
  };
  const rgbAt = (px: number, py: number): [number, number, number] => {
    const o = (py * imgW + px) * 4;
    return [data[o], data[o + 1], data[o + 2]];
  };

  // Sample horizontal and vertical color-change run lengths.
  // Collapse single-pixel anti-aliased edge transitions between solid runs so lightly resized
  // or JPEG-compressed pixel art still reveals its true underlying block pitch cleanly.
  const runHist = new Map<number, number>();
  let totalRuns = 0;
  let shortRuns = 0;
  const DIFF_SQ = 900;

  const recordScanLine = (len: number, getAt: (i: number) => { fg: boolean; rgb: [number, number, number] }) => {
    const rawRuns: number[] = [];
    let runLen = 1;
    let prev = getAt(0);
    for (let i = 1; i < len; i++) {
      const cur = getAt(i);
      const changed = cur.fg !== prev.fg || (cur.fg && colorDistanceSq(prev.rgb, cur.rgb) > DIFF_SQ);
      if (changed) {
        rawRuns.push(runLen);
        runLen = 1;
        prev = cur;
      } else {
        runLen++;
      }
    }
    rawRuns.push(runLen);

    // Count effective runs: a 1-2px transition band sandwiched between two >=4px solid runs
    // is a bilinear resize edge, so absorb it into the preceding run instead of treating it as texture noise.
    for (let i = 0; i < rawRuns.length; i++) {
      let r = rawRuns[i];
      if (
        r <= 2 &&
        i > 0 &&
        i + 1 < rawRuns.length &&
        rawRuns[i - 1] >= 4 &&
        rawRuns[i + 1] >= 4
      ) {
        continue;
      }
      if (
        r >= 4 &&
        i + 2 < rawRuns.length &&
        rawRuns[i + 1] <= 2 &&
        rawRuns[i + 2] >= 4
      ) {
        r += rawRuns[i + 1];
      }
      totalRuns++;
      if (r <= 2) shortRuns++;
      else runHist.set(r, (runHist.get(r) ?? 0) + 1);
    }
  };

  const sampleRows = Math.min(28, cropH);
  for (let r = 0; r < sampleRows; r++) {
    const py = minPy + Math.floor(((r + 0.5) / sampleRows) * cropH);
    recordScanLine(cropW, (dx) => {
      const px = minPx + dx;
      return { fg: isFgAt(px, py), rgb: rgbAt(px, py) };
    });
  }

  const sampleCols = Math.min(28, cropW);
  for (let c = 0; c < sampleCols; c++) {
    const px = minPx + Math.floor(((c + 0.5) / sampleCols) * cropW);
    recordScanLine(cropH, (dy) => {
      const py = minPy + dy;
      return { fg: isFgAt(px, py), rgb: rgbAt(px, py) };
    });
  }

  // Smooth photos / shaded 3D renders have lots of 1-2px transitions; reject early
  if (totalRuns < 10 || shortRuns / totalRuns > 0.48) return null;

  // Collect candidate block sizes B from frequent smallest run lengths
  const sortedRuns = Array.from(runHist.entries())
    .filter(([len]) => len >= 3 && len <= Math.floor(Math.min(cropW, cropH) / 6))
    .sort((a, b) => a[0] - b[0]);

  const candidateSteps = new Set<number>();
  const frequentSmall = sortedRuns.filter(([, cnt]) => cnt >= 3).slice(0, 6);
  const topByCount = [...sortedRuns].sort((a, b) => b[1] - a[1]).slice(0, 5);
  for (const [len] of [...frequentSmall, ...topByCount]) {
    candidateSteps.add(len);
    if (len >= 4) candidateSteps.add(len - 0.5);
    candidateSteps.add(len + 0.5);
    if (len >= 6) candidateSteps.add(len / 2);
    if (len >= 9) candidateSteps.add(len / 3);
  }

  // Convert step estimates into unique candidate (nativeW, nativeH) pairs, sorted coarsest-first
  const candidateDims: Array<{ nw: number; nh: number }> = [];
  const seenDims = new Set<string>();
  for (const step of candidateSteps) {
    if (step < 3) continue;
    const nw = Math.round(cropW / step);
    const nh = Math.round(cropH / step);
    if (nw < 6 || nw > 48 || nh < 6 || nh > 48) continue;
    const sx = cropW / nw;
    const sy = cropH / nh;
    if (sx < 3 || sy < 3) continue;
    if (Math.abs(sx - sy) / Math.max(sx, sy) > 0.08) continue;
    const key = `${nw}x${nh}`;
    if (!seenDims.has(key)) {
      seenDims.add(key);
      candidateDims.push({ nw, nh });
    }
  }

  candidateDims.sort((a, b) => a.nw * a.nh - b.nw * b.nh);

  // Evaluate ALL candidates using interior probes [0.28, 0.5, 0.72] (clear of 1-2px resize blur
  // yet wide enough that off-by-one grids like 20x21 drop sharply), picking highest uniformity.
  const offsets = [0.28, 0.5, 0.72];
  let bestCandidate: { nw: number; nh: number; uniformity: number } | null = null;

  for (const { nw, nh } of candidateDims) {
    let checked = 0;
    let matched = 0;
    const stepX = cropW / nw;
    const stepY = cropH / nh;

    for (let ny = 0; ny < nh; ny++) {
      const cy = Math.min(minPy + cropH - 1, minPy + Math.floor((ny + 0.5) * stepY));
      for (let nx = 0; nx < nw; nx++) {
        const cx = Math.min(minPx + cropW - 1, minPx + Math.floor((nx + 0.5) * stepX));
        const cFg = isFgAt(cx, cy);
        const cRgb = rgbAt(cx, cy);

        for (let oy = 0; oy < 3; oy++) {
          const sy = Math.min(minPy + cropH - 1, minPy + Math.floor((ny + offsets[oy]) * stepY));
          for (let ox = 0; ox < 3; ox++) {
            if (ox === 1 && oy === 1) continue;
            const sx = Math.min(minPx + cropW - 1, minPx + Math.floor((nx + offsets[ox]) * stepX));
            const sFg = isFgAt(sx, sy);
            checked++;
            if (sFg === cFg && (!cFg || colorDistanceSq(cRgb, rgbAt(sx, sy)) <= 950)) {
              matched++;
            }
          }
        }
      }
    }

    const uniformity = checked > 0 ? matched / checked : 0;
    if (uniformity < 0.95) continue;

    if (
      !bestCandidate ||
      uniformity > bestCandidate.uniformity + 0.006 ||
      (Math.abs(uniformity - bestCandidate.uniformity) <= 0.006 &&
        nw * nh < bestCandidate.nw * bestCandidate.nh)
    ) {
      bestCandidate = { nw, nh, uniformity };
    }
  }

  if (bestCandidate) {
    const { nw, nh } = bestCandidate;
    const stepX = cropW / nw;
    const stepY = cropH / nh;
    const decodeOffsets = [0.32, 0.5, 0.68];

    // Decode exact discrete sprite matrix cleanly from each cell's 3x3 interior
    const mask = new Uint8Array(nw * nh);
    const colors = new Array<string | undefined>(nw * nh);
    const distinctColors = new Set<string>();

    for (let ny = 0; ny < nh; ny++) {
      for (let nx = 0; nx < nw; nx++) {
        let fgVotes = 0;
        const colorVotes = new Map<string, number>();
        for (let oy = 0; oy < 3; oy++) {
          const sy = Math.min(minPy + cropH - 1, minPy + Math.floor((ny + decodeOffsets[oy]) * stepY));
          for (let ox = 0; ox < 3; ox++) {
            const sx = Math.min(minPx + cropW - 1, minPx + Math.floor((nx + decodeOffsets[ox]) * stepX));
            if (!isFgAt(sx, sy)) continue;
            fgVotes++;
            const rgb = rgbAt(sx, sy);
            const cid = findNearestColor(rgb[0], rgb[1], rgb[2]).id;
            const w = ox === 1 && oy === 1 ? 2 : 1;
            colorVotes.set(cid, (colorVotes.get(cid) ?? 0) + w);
          }
        }
        if (fgVotes >= 5) {
          let bestId = '';
          let bestW = -1;
          for (const [cid, w] of colorVotes.entries()) {
            if (w > bestW) {
              bestW = w;
              bestId = cid;
            }
          }
          if (bestId) {
            const idx = ny * nw + nx;
            mask[idx] = 1;
            colors[idx] = bestId;
            distinctColors.add(bestId);
          }
        }
      }
    }

    if (distinctColors.size > 0) {
      // Measure horizontal silhouette mirror symmetry
      let fgTotal = 0;
      let symMatch = 0;
      for (let ny = 0; ny < nh; ny++) {
        for (let nx = 0; nx < nw; nx++) {
          if (mask[ny * nw + nx]) {
            fgTotal++;
            if (mask[ny * nw + (nw - 1 - nx)]) symMatch++;
          }
        }
      }
      const isSymmetric = fgTotal > 0 && symMatch / fgTotal >= 0.88;
      return { width: nw, height: nh, mask, colors, isSymmetric };
    }
  }

  return null;
}

/**
 * Content-aware symmetric discrete pixel-art resampler:
 * - When downsampling (nw > targetW or nh > targetH), prunes the most visually redundant
 *   duplicate rows and columns (in exact mirror pairs when the sprite is symmetric!) while
 *   strictly guarding unique feature rows/cols (such as 1px pink cheeks, eyes, beak, scarf)
 *   so there is ZERO 50/50 row blending, ZERO confetti bleed, ZERO L-shaped eyes, and ZERO
 *   filled-in gaps between legs/feet.
 * - When upsampling (targetW > nw or targetH > nh), uses crisp symmetric nearest-neighbor mapping.
 */
function resampleDiscreteSpriteGrid(
  native: DetectedPixelArtGrid,
  targetW: number,
  targetH: number,
): { mask: Uint8Array; coverage: Float32Array; colors: Array<string | undefined>; globalShares: Map<string, number> } {
  const { width: nw, height: nh, mask: nMask, colors: nColors, isSymmetric } = native;
  const globalCounts = new Map<string, number>();
  let totalNativeFg = 0;
  for (let i = 0; i < nMask.length; i++) {
    if (nMask[i] && nColors[i]) {
      totalNativeFg++;
      globalCounts.set(nColors[i]!, (globalCounts.get(nColors[i]!) ?? 0) + 1);
    }
  }
  const globalShares = new Map<string, number>();
  for (const [cid, cnt] of globalCounts.entries()) {
    globalShares.set(cid, cnt / Math.max(1, totalNativeFg));
  }

  const cellKey = (nx: number, ny: number): string => {
    const idx = ny * nw + nx;
    return nMask[idx] && nColors[idx] ? nColors[idx]! : '';
  };

  // Step 1: Select exact targetH source rows (preserving unique rows like 1-row cheeks & crisp boundaries)
  let rowIndices: number[];
  if (targetH === nh) {
    rowIndices = Array.from({ length: nh }, (_, i) => i);
  } else if (targetH > nh) {
    rowIndices = Array.from({ length: targetH }, (_, ty) =>
      Math.min(nh - 1, Math.floor(((ty + 0.5) / targetH) * nh)),
    );
  } else {
    rowIndices = Array.from({ length: nh }, (_, i) => i);
    while (rowIndices.length > targetH) {
      // Track how many remaining rows contain each color so we never erase the sole row of a rare color
      const colorRowPresence = new Map<string, number>();
      for (const r of rowIndices) {
        const seen = new Set<string>();
        for (let x = 0; x < nw; x++) {
          const c = cellKey(x, r);
          if (c) seen.add(c);
        }
        for (const c of seen) colorRowPresence.set(c, (colorRowPresence.get(c) ?? 0) + 1);
      }

      let bestPos = 1;
      let bestCost = Infinity;
      // Keep top (0) and bottom (len-1) silhouette boundary rows intact whenever len > 2
      const startPos = rowIndices.length > 2 ? 1 : 0;
      const endPos = rowIndices.length > 2 ? rowIndices.length - 1 : rowIndices.length;

      for (let pos = startPos; pos < endPos; pos++) {
        const r = rowIndices[pos];
        const rPrev = pos > 0 ? rowIndices[pos - 1] : -1;
        const rNext = pos + 1 < rowIndices.length ? rowIndices[pos + 1] : -1;

        let diffPrev = 0;
        let diffNext = 0;
        let featureLossPenalty = 0;
        let soleColorPenalty = 0;
        const rowColors = new Set<string>();

        for (let x = 0; x < nw; x++) {
          const c = cellKey(x, r);
          const cp = rPrev >= 0 ? cellKey(x, rPrev) : '';
          const cn = rNext >= 0 ? cellKey(x, rNext) : '';
          if (c) rowColors.add(c);
          const gShare = c ? (globalShares.get(c) ?? 1) : 1;
          const cellWeight = c && gShare <= 0.085 ? 3.5 : 1.0;

          if (c !== cp) diffPrev += cellWeight;
          if (c !== cn) diffNext += cellWeight;
          // Protect any 1-row-tall local feature (pink cheeks, thin beak ridge, narrow outline)
          if (c && c !== cp && c !== cn) {
            featureLossPenalty += gShare <= 0.085 ? 28 : 4.5;
          }
        }

        for (const c of rowColors) {
          if ((colorRowPresence.get(c) ?? 0) <= 1) {
            soleColorPenalty += 1000;
          }
        }

        // Strongly prefer removing a row that is nearly identical to an immediate neighbor;
        // add gentle gap penalty to spread removals evenly across the sprite height
        const gapSpan = (rNext >= 0 ? rNext : nh) - (rPrev >= 0 ? rPrev : -1);
        const cost =
          Math.min(diffPrev, diffNext) +
          0.18 * Math.max(diffPrev, diffNext) +
          featureLossPenalty +
          soleColorPenalty +
          gapSpan * 0.12;

        if (cost < bestCost) {
          bestCost = cost;
          bestPos = pos;
        }
      }
      rowIndices.splice(bestPos, 1);
    }
  }

  // Step 2: Select exact targetW source columns (in exact mirror pairs when sprite is left-right symmetric!)
  let colIndices: number[];
  if (targetW === nw) {
    colIndices = Array.from({ length: nw }, (_, i) => i);
  } else if (targetW > nw) {
    colIndices = Array.from({ length: targetW }, (_, tx) =>
      Math.min(nw - 1, Math.floor(((tx + 0.5) / targetW) * nw)),
    );
  } else {
    colIndices = Array.from({ length: nw }, (_, i) => i);

    const scoreColPos = (pos: number, colorColPresence: Map<string, number>): number => {
      const cIdx = colIndices[pos];
      const cPrev = pos > 0 ? colIndices[pos - 1] : -1;
      const cNext = pos + 1 < colIndices.length ? colIndices[pos + 1] : -1;

      let diffPrev = 0;
      let diffNext = 0;
      let featureLossPenalty = 0;
      let soleColorPenalty = 0;
      const colColors = new Set<string>();

      for (const r of rowIndices) {
        const c = cellKey(cIdx, r);
        const cp = cPrev >= 0 ? cellKey(cPrev, r) : '';
        const cn = cNext >= 0 ? cellKey(cNext, r) : '';
        if (c) colColors.add(c);
        const gShare = c ? (globalShares.get(c) ?? 1) : 1;
        const cellWeight = c && gShare <= 0.085 ? 3.5 : 1.0;

        if (c !== cp) diffPrev += cellWeight;
        if (c !== cn) diffNext += cellWeight;

        // Measure current horizontal run width of this color on row r across active colIndices
        // so dropping a column from a wide 6-stud uniform area is strongly preferred over
        // shrinking a narrow 1-3 stud facial feature (beak, eyes, pink cheeks, scarf tail)!
        if (c) {
          let runLen = 1;
          for (let k = pos - 1; k >= 0 && cellKey(colIndices[k], r) === c; k--) runLen++;
          for (let k = pos + 1; k < colIndices.length && cellKey(colIndices[k], r) === c; k++) runLen++;
          if (runLen === 1) {
            featureLossPenalty += gShare <= 0.085 ? 40 : 14;
          } else if (runLen <= 3) {
            featureLossPenalty += (gShare <= 0.085 ? 8 : 3.5) / runLen;
          }
        }
      }

      for (const c of colColors) {
        if ((colorColPresence.get(c) ?? 0) <= 1) {
          soleColorPenalty += 1000;
        }
      }

      const gapSpan = (cNext >= 0 ? cNext : nw) - (cPrev >= 0 ? cPrev : -1);
      return (
        Math.min(diffPrev, diffNext) +
        0.18 * Math.max(diffPrev, diffNext) +
        featureLossPenalty +
        soleColorPenalty +
        gapSpan * 0.12
      );
    };

    while (colIndices.length > targetW) {
      const colorColPresence = new Map<string, number>();
      for (const cIdx of colIndices) {
        const seen = new Set<string>();
        for (const r of rowIndices) {
          const c = cellKey(cIdx, r);
          if (c) seen.add(c);
        }
        for (const c of seen) colorColPresence.set(c, (colorColPresence.get(c) ?? 0) + 1);
      }

      const toRemove = colIndices.length - targetW;
      if (isSymmetric && toRemove >= 2 && colIndices.length >= 4) {
        // Drop exact mirror pairs (pos, len - 1 - pos) to maintain 100% left-right symmetry!
        const half = Math.floor(colIndices.length / 2);
        const startPos = colIndices.length > 4 ? 1 : 0;
        let bestPos = startPos;
        let bestPairCost = Infinity;

        for (let pos = startPos; pos < half; pos++) {
          const mirrorPos = colIndices.length - 1 - pos;
          if (mirrorPos === pos) continue;
          // Penalize dropping a mirror pair if one column hits a rare facial detail while its mirror does not
          let mismatchPenalty = 0;
          const colA = colIndices[pos];
          const colB = colIndices[mirrorPos];
          for (const r of rowIndices) {
            const cA = cellKey(colA, r);
            const cB = cellKey(colB, r);
            if (cA !== cB) {
              const rareA = cA && (globalShares.get(cA) ?? 1) <= 0.085;
              const rareB = cB && (globalShares.get(cB) ?? 1) <= 0.085;
              if (rareA || rareB) mismatchPenalty += 12;
            }
          }
          const pairCost =
            scoreColPos(pos, colorColPresence) +
            scoreColPos(mirrorPos, colorColPresence) +
            mismatchPenalty;
          if (pairCost < bestPairCost) {
            bestPairCost = pairCost;
            bestPos = pos;
          }
        }

        const mirrorPos = colIndices.length - 1 - bestPos;
        colIndices.splice(mirrorPos, 1);
        colIndices.splice(bestPos, 1);
      } else {
        const startPos = colIndices.length > 2 ? 1 : 0;
        const endPos = colIndices.length > 2 ? colIndices.length - 1 : colIndices.length;
        let bestPos = startPos;
        let bestCost = Infinity;

        for (let pos = startPos; pos < endPos; pos++) {
          const cost = scoreColPos(pos, colorColPresence);
          if (cost < bestCost) {
            bestCost = cost;
            bestPos = pos;
          }
        }
        colIndices.splice(bestPos, 1);
      }
    }
  }

  // Step 3: Materialize exact discrete output grid
  const outMask = new Uint8Array(targetW * targetH);
  const outCov = new Float32Array(targetW * targetH);
  const outColors = new Array<string | undefined>(targetW * targetH);

  for (let ty = 0; ty < targetH; ty++) {
    const srcY = rowIndices[ty];
    const srcRowOff = srcY * nw;
    const outRowOff = ty * targetW;
    for (let tx = 0; tx < targetW; tx++) {
      const srcX = colIndices[tx];
      const srcIdx = srcRowOff + srcX;
      if (nMask[srcIdx] && nColors[srcIdx]) {
        const outIdx = outRowOff + tx;
        outMask[outIdx] = 1;
        outCov[outIdx] = 1;
        outColors[outIdx] = nColors[srcIdx];
      }
    }
  }

  return { mask: outMask, coverage: outCov, colors: outColors, globalShares };
}

/**
 * High-contrast salience-preserving cell sampler:
 * Maps foreground pixels via perceptual Oklab to crisp filament colors and picks the center-weighted
 * mode — preserving genuinely compact minority details (eyes, pink cheeks, specular highlights) when
 * anchored in the tight cell core, while preventing large adjacent regions from bleeding across borders.
 */
function sampleSharpCellColor(
  imageData: ImageDataLike,
  px0: number,
  py0: number,
  px1: number,
  py1: number,
  fgMask: Uint8Array | null,
  globalColorShares?: Map<string, number>,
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
  const coreVotes = new Map<string, number>();
  let fgCount = 0;
  let totalCount = 0;
  let totalCoreFg = 0;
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
      // Tight central core (central 45% radius) is immune to adjacent-row/edge bleed
      const isCore = nx <= 0.48 && ny <= 0.48;
      const isMid = nx <= 0.7 && ny <= 0.7;
      const w = isCore ? 1.85 : isMid ? 1.2 : 0.75;

      const colorId = findNearestColor(data[o], data[o + 1], data[o + 2]).id;
      weightedVotes.set(colorId, (weightedVotes.get(colorId) ?? 0) + w);
      rawVotes.set(colorId, (rawVotes.get(colorId) ?? 0) + 1);
      if (isCore) {
        coreVotes.set(colorId, (coreVotes.get(colorId) ?? 0) + 1);
        totalCoreFg++;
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

  // Salient compact-feature preservation (eyes, pink blush cheeks, white sclera, crisp dark pupils):
  // Tight core check guarantees adjacent scarves/hoods/borders NEVER dilate across cell boundaries.
  if (weightedVotes.size > 1 && modeWeight / totalWeight < 0.72 && coverage >= 0.55 && totalCoreFg > 0) {
    const modeLab = getColorOklab(modeId);
    let bestSalientId = '';
    let bestSalientScore = 0;

    for (const [candId, w] of weightedVotes.entries()) {
      if (candId === modeId) continue;
      const rawShare = (rawVotes.get(candId) ?? 0) / fgCount;
      const weightShare = w / totalWeight;
      const coreShare = (coreVotes.get(candId) ?? 0) / totalCoreFg;
      const globalShare = globalColorShares?.get(candId) ?? 0.5;
      const isMinorityFeature = globalShare <= 0.085;
      const isEyeOrHighlight =
        candId === 'white' ||
        candId === 'black' ||
        candId === 'indigo' ||
        candId === 'purple';

      // Never artificially dilate broad non-eye regions (hoods, scarves, shirts, pants)
      if (!isMinorityFeature && !isEyeOrHighlight) continue;

      const minRaw = isMinorityFeature ? 0.14 : 0.18;
      const minWeight = isMinorityFeature ? 0.17 : 0.22;
      const minCore = isMinorityFeature ? 0.22 : 0.34;
      if (rawShare < minRaw || weightShare < minWeight || coreShare < minCore) continue;

      const candLab = getColorOklab(candId);
      const contrast = oklabPerceptualDistSq(candLab, modeLab);
      const contrastThreshold = isMinorityFeature ? 0.032 : 0.055;
      if (contrast >= contrastThreshold) {
        const score = weightShare * Math.sqrt(contrast) * (isMinorityFeature ? 1.35 : 1.05);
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
 * Smooths isolated 1-cell speckles surrounded by 3+ identical orthogonal neighbors
 * while protecting ALL compact minority accents (eyes, pink cheeks, highlights) via global share.
 */
export interface MosaicConvertOptions {
  /** Remove uniform or checkerboard backdrop before building 2D mosaic */
  removeBackground?: boolean;
  /** Crop tightly to foreground silhouette before resizing (best for isolated stickers/sprites) */
  cropToSubject?: boolean;
  /** Bridge detached floating islands into a single 6-connected mosaic sheet */
  bridgeIslands?: boolean;
}

function isValidImageData(imageData: ImageDataLike | null | undefined): boolean {
  if (!imageData) return false;
  const { width, height, data } = imageData;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return false;
  }
  if (!data || typeof data.length !== 'number') return false;
  const required = width * height * 4;
  return required > 0 && Number.isSafeInteger(required) && data.length >= required;
}

/**
 * Adaptive exposure, contrast, and bounded white-balance enhancer for real-world selfies
 * and low-light / hazy phone photos. Only triggers when a photo is demonstrably dark,
 * overexposed, narrow-dynamic-range, or strongly color-cast — leaving crisp icons,
 * sprites, and well-lit studio renders untouched.
 */
export function autoEnhancePhotoImageData(
  imageData: ImageDataLike,
  fgMask?: Uint8Array | null,
): ImageDataLike {
  const { width, height, data } = imageData;
  const total = width * height;
  if (total < 64) return imageData;

  // Strided luminance & channel average sampling (strictly on foreground when mask provided)
  const stride = Math.max(1, Math.floor(total / 4096));
  const lumHist = new Uint32Array(256);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let samples = 0;

  for (let i = 0; i < total; i += stride) {
    if (fgMask && fgMask[i] !== 1) continue;
    const o = i * 4;
    if ((data[o + 3] ?? 255) < 120) continue;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const lum = Math.max(0, Math.min(255, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
    lumHist[lum]++;
    sumR += r;
    sumG += g;
    sumB += b;
    samples++;
  }

  if (samples < 64) return imageData;

  const percentile = (p: number): number => {
    const target = samples * p;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += lumHist[v];
      if (acc >= target) return v;
    }
    return 255;
  };

  const p05 = percentile(0.05);
  const p50 = percentile(0.5);
  const p95 = percentile(0.95);
  const spread = p95 - p05;

  // Skip flat solid-color graphics / logos so single-hue shapes are never crushed to black/white
  if (spread < 12) return imageData;

  const isLowContrast = spread < 155;
  const isDark = p50 < 92;
  const isOverexposed = p50 > 200;

  const meanR = sumR / samples;
  const meanG = sumG / samples;
  const meanB = sumB / samples;
  const grayAvg = (meanR + meanG + meanB) / 3;
  const maxMeanDiff = Math.max(
    Math.abs(meanR - grayAvg),
    Math.abs(meanG - grayAvg),
    Math.abs(meanB - grayAvg),
  );
  // Bounded gray-world white balance only for noticeable indoor yellow/blue casts (keeps colorful art intact)
  const needsWhiteBalance = grayAvg > 35 && grayAvg < 220 && maxMeanDiff > 16 && maxMeanDiff < 48;

  if (!isLowContrast && !isDark && !isOverexposed && !needsWhiteBalance) {
    return imageData;
  }

  const gainR = needsWhiteBalance ? Math.max(0.86, Math.min(1.16, grayAvg / Math.max(1, meanR))) : 1;
  const gainG = needsWhiteBalance ? Math.max(0.86, Math.min(1.16, grayAvg / Math.max(1, meanG))) : 1;
  const gainB = needsWhiteBalance ? Math.max(0.86, Math.min(1.16, grayAvg / Math.max(1, meanB))) : 1;

  const gamma = isDark ? 0.8 : isOverexposed ? 1.18 : 1;
  const stretchMin = isLowContrast ? p05 : 0;
  const stretchScale = isLowContrast ? 255 / Math.max(36, spread) : 1;
  const blend = isLowContrast || isDark ? 0.65 : 0.45;

  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const a = data[o + 3] ?? 255;
    if (a < 90) {
      out[o] = data[o];
      out[o + 1] = data[o + 1];
      out[o + 2] = data[o + 2];
      out[o + 3] = a;
      continue;
    }
    const enhanceChannel = (v: number, gain: number): number => {
      const balanced = v * gain;
      const stretched = (balanced - stretchMin) * stretchScale;
      const clamped01 = Math.max(0, Math.min(1, stretched / 255));
      const corrected = Math.pow(clamped01, gamma) * 255;
      return Math.max(0, Math.min(255, Math.round(v * (1 - blend) + corrected * blend)));
    };
    out[o] = enhanceChannel(data[o], gainR);
    out[o + 1] = enhanceChannel(data[o + 1], gainG);
    out[o + 2] = enhanceChannel(data[o + 2], gainB);
    out[o + 3] = a;
  }

  return { width, height, data: out };
}

/**
 * Downscales oversized raw ImageData inputs (> maxDim) cleanly using nearest-strided sampling
 * so direct Node/engine calls with 4000x4000 images stay fast and memory-safe.
 */
function downscaleImageDataIfHuge(imageData: ImageDataLike, maxDim = 640): ImageDataLike {
  const { width, height, data } = imageData;
  const longest = Math.max(width, height);
  if (longest <= maxDim) return imageData;
  const scale = maxDim / longest;
  const nextW = Math.max(1, Math.round(width * scale));
  const nextH = Math.max(1, Math.round(height * scale));
  const out = new Uint8ClampedArray(nextW * nextH * 4);
  for (let y = 0; y < nextH; y++) {
    const sy = Math.min(height - 1, Math.floor((y / nextH) * height));
    for (let x = 0; x < nextW; x++) {
      const sx = Math.min(width - 1, Math.floor((x / nextW) * width));
      const si = (sy * width + sx) * 4;
      const di = (y * nextW + x) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = data[si + 3];
    }
  }
  return { width: nextW, height: nextH, data: out };
}

function despeckleSampledColors(
  colors: Array<string | undefined>,
  w: number,
  h: number,
  globalColorShares?: Map<string, number>,
): void {
  const snapshot = colors.slice();
  const PROTECTED = new Set(['white', 'black', 'indigo', 'purple', 'yellow', 'red', 'pink', 'coral']);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const self = snapshot[idx];
      if (!self) continue;
      if (PROTECTED.has(self) || (globalColorShares && (globalColorShares.get(self) ?? 1) <= 0.085)) {
        continue;
      }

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
 * using pixel-art grid auto-detection, exact symmetric sampling, and minority-feature preservation.
 */
export function convertImageDataTo2DMosaicGrid(
  rawImageData: ImageDataLike,
  scale: ScalePreset,
  maxColors: number,
  targetMaxStuds?: number,
  options?: MosaicConvertOptions,
): VoxelGrid {
  if (!isValidImageData(rawImageData)) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }
  const imageData = downscaleImageDataIfHuge(rawImageData);
  const { width: imgW, height: imgH } = imageData;

  const fgMask = options?.removeBackground ? buildForegroundMask(imageData) : null;
  let minPx = 0;
  let minPy = 0;
  let maxPx = imgW - 1;
  let maxPy = imgH - 1;
  if (fgMask && options?.cropToSubject) {
    minPx = imgW;
    minPy = imgH;
    maxPx = -1;
    maxPy = -1;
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
  }
  const cropW = maxPx - minPx + 1;
  const cropH = maxPy - minPy + 1;

  const maxSide =
    typeof targetMaxStuds === 'number' && Number.isFinite(targetMaxStuds)
      ? Math.max(8, Math.min(40, Math.round(targetMaxStuds)))
      : (MOSAIC_MAX_SIDE[scale] ?? 26);
  const aspect = cropW / Math.max(1, cropH);

  let targetWidth: number;
  let targetDepth: number;
  if (aspect >= 1) {
    targetWidth = maxSide;
    targetDepth = Math.max(6, Math.round(maxSide / aspect));
  } else {
    targetDepth = maxSide;
    targetWidth = Math.max(6, Math.round(maxSide * aspect));
  }

  const nativePixelArt = detectPixelArtGrid(imageData, fgMask, minPx, minPy, cropW, cropH);
  let sampledColors: Array<string | undefined>;

  if (nativePixelArt) {
    if (nativePixelArt.isSymmetric && nativePixelArt.width % 2 !== targetWidth % 2) {
      if (targetWidth + 1 <= maxSide) targetWidth += 1;
      else if (targetWidth - 1 >= 6) targetWidth -= 1;
    }
    const resampled = resampleDiscreteSpriteGrid(nativePixelArt, targetWidth, targetDepth);
    sampledColors = resampled.colors;
  } else {
    const globalShares = computeGlobalColorShares(imageData, fgMask, minPx, minPy, cropW, cropH);
    sampledColors = new Array<string | undefined>(targetWidth * targetDepth);

    for (let z = 0; z < targetDepth; z++) {
      const py0 = minPy + Math.round((z / targetDepth) * cropH);
      const py1 = Math.min(maxPy + 1, Math.max(py0 + 1, minPy + Math.round(((z + 1) / targetDepth) * cropH)));

      for (let x = 0; x < targetWidth; x++) {
        const px0 = minPx + Math.round((x / targetWidth) * cropW);
        const px1 = Math.min(maxPx + 1, Math.max(px0 + 1, minPx + Math.round(((x + 1) / targetWidth) * cropW)));

        const { colorId, coverage } = sampleSharpCellColor(
          imageData,
          px0,
          py0,
          px1,
          py1,
          fgMask,
          globalShares,
        );
        if (!colorId || coverage < 0.35) continue;

        sampledColors[z * targetWidth + x] = colorId;
      }
    }

    despeckleSampledColors(sampledColors, targetWidth, targetDepth, globalShares);
  }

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
  const finalized = options?.bridgeIslands ? ensureConnectivityAndGrounding(normalized) : normalized;
  return quantizeGridColors(finalized, maxColors);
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
    pruneTinyMaskComponents(mask, w, h, 0.02);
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

  // Check for secondary backdrop color (detects both light AND dark/tinted baked-in checkerboards!)
  const bgRefs: Array<[number, number, number]> = [bestRef];
  let combinedClose = bestCloseCount;
  if (bestCloseCount / borderRgb.length < 0.72) {
    const remaining = borderRgb.filter((c) => colorDistanceSq(c, bestRef) > BG_THRESH_SQ);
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
      const isBothNeutral =
        Math.max(...bestRef) - Math.min(...bestRef) <= 24 &&
        Math.max(...secondRef) - Math.min(...secondRef) <= 24;
      const minCombined = isBothNeutral ? 0.68 : 0.76;
      const refDist = colorDistanceSq(bestRef, secondRef);
      if ((bestCloseCount + secondCount) / borderRgb.length >= minCombined && refDist <= 28000) {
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
  pruneTinyMaskComponents(mask, w, h, 0.025);

  // Safety guard: only revert to full mask if flood-fill cleared essentially everything (< 0.4% and < 8px)
  let remaining = 0;
  for (let i = 0; i < total; i++) remaining += mask[i];
  if (remaining < Math.max(8, total * 0.004)) {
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
 * Topological outer-shell back-color synthesizer:
 * Distinguishes structural outer-shell regions (hood, body perimeter, wrapping scarf bands,
 * sleeves, legs, feet) from enclosed interior front-face details (eyes, blush cheeks, beaks,
 * noses, white penguin faces/bellies, hanging scarf tails, chest emblems).
 * Front-only features stay strictly on the +Z front face, while the back (-Z) and interior
 * extrude the clean enclosing shell color so the 3D model looks coherent from all 360 degrees.
 */
function computeBackColorGrid(
  silMask: Uint8Array,
  frontColors: Array<string | undefined>,
  thinPropGrid: Uint8Array,
  gridW: number,
  gridH: number,
  isFullFramePhoto: boolean,
): Array<string | undefined> {
  const total = gridW * gridH;
  const backColors = new Array<string | undefined>(total);

  // 1) Find 4-connected color components on the front silhouette
  const compIds = new Int32Array(total);
  const compSizes: number[] = [0];
  const compTopLeftRightTouches: number[] = [0];
  const compBottomGroundTouches: number[] = [0];
  const queue = new Int32Array(total);
  let nextComp = 1;
  let totalFg = 0;

  for (let i = 0; i < total; i++) {
    if (silMask[i]) totalFg++;
  }

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const start = gy * gridW + gx;
      const col = frontColors[start];
      if (!silMask[start] || !col || compIds[start] !== 0) continue;

      const cid = nextComp++;
      let head = 0;
      let tail = 0;
      let tlrTouches = 0;
      let groundTouches = 0;
      compIds[start] = cid;
      queue[tail++] = start;

      while (head < tail) {
        const curr = queue[head++];
        const cy = (curr / gridW) | 0;
        const cx = curr - cy * gridW;

        const leftBg = cx === 0 || !silMask[curr - 1];
        const rightBg = cx === gridW - 1 || !silMask[curr + 1];
        const topBg = cy === gridH - 1 || !silMask[curr + gridW];
        if (leftBg || rightBg || topBg) tlrTouches++;
        if (cy <= 1) groundTouches++;

        const tryPush = (nx: number, ny: number) => {
          const nIdx = ny * gridW + nx;
          if (silMask[nIdx] && !compIds[nIdx] && frontColors[nIdx] === col) {
            compIds[nIdx] = cid;
            queue[tail++] = nIdx;
          }
        };
        if (cx > 0) tryPush(cx - 1, cy);
        if (cx + 1 < gridW) tryPush(cx + 1, cy);
        if (cy > 0) tryPush(cx, cy - 1);
        if (cy + 1 < gridH) tryPush(cx, cy + 1);
      }

      compSizes[cid] = tail;
      compTopLeftRightTouches[cid] = tlrTouches;
      compBottomGroundTouches[cid] = groundTouches;
    }
  }

  // 2) Classify front-only interior details vs structural shell cells
  const isFrontOnly = new Uint8Array(total);
  const rowLeftX = new Int32Array(gridH).fill(-1);
  const rowRightX = new Int32Array(gridH).fill(-1);

  for (let gy = 0; gy < gridH; gy++) {
    const rowOff = gy * gridW;
    for (let gx = 0; gx < gridW; gx++) {
      if (silMask[rowOff + gx]) {
        if (rowLeftX[gy] < 0) rowLeftX[gy] = gx;
        rowRightX[gy] = gx;
      }
    }
  }

  if (!isFullFramePhoto) {
    for (let gy = 0; gy < gridH; gy++) {
      const rowOff = gy * gridW;
      const rLeft = rowLeftX[gy];
      const rRight = rowRightX[gy];
      const rWidth = rLeft >= 0 ? rRight - rLeft + 1 : 0;

      // Scan horizontal same-color runs on this row so narrow hanging interior strips
      // (like a scarf tail hanging onto a belly) stay front-only while full-width bands wrap around 3D!
      let gx = 0;
      while (gx < gridW) {
        const idx = rowOff + gx;
        const col = frontColors[idx];
        if (!silMask[idx] || !col) {
          gx++;
          continue;
        }
        let end = gx + 1;
        while (end < gridW && silMask[rowOff + end] && frontColors[rowOff + end] === col) {
          end++;
        }
        const runLen = end - gx;
        const touchesRowOuterEdge = gx <= rLeft + 1 || end - 1 >= rRight - 1;

        for (let x = gx; x < end; x++) {
          const cIdx = rowOff + x;
          if (thinPropGrid[cIdx]) continue;
          const cid = compIds[cIdx];
          const tlr = compTopLeftRightTouches[cid] ?? 0;
          const ground = compBottomGroundTouches[cid] ?? 0;
          const size = compSizes[cid] ?? 0;

          const completelyEnclosed = tlr === 0 && ground === 0;
          const tinyNonBaseDetail = size <= totalFg * 0.045 && ground === 0 && tlr <= 1;
          const narrowInteriorAppendage =
            gy >= 2 &&
            !touchesRowOuterEdge &&
            runLen <= Math.max(2, Math.round(rWidth * 0.28)) &&
            size < totalFg * 0.2;

          if (completelyEnclosed || tinyNonBaseDetail || narrowInteriorAppendage) {
            isFrontOnly[cIdx] = 1;
          }
        }
        gx = end;
      }
    }
  }

  // 3) Compute dominant crown color (top 2 rows) and global dominant shell color
  const crownCounts = new Map<string, number>();
  const shellCounts = new Map<string, number>();
  const crownStartY = Math.max(0, gridH - 2);

  for (let gy = 0; gy < gridH; gy++) {
    const rowOff = gy * gridW;
    for (let gx = 0; gx < gridW; gx++) {
      const idx = rowOff + gx;
      const col = frontColors[idx];
      if (!silMask[idx] || !col || isFrontOnly[idx] || thinPropGrid[idx]) continue;
      shellCounts.set(col, (shellCounts.get(col) ?? 0) + 1);
      if (gy >= crownStartY) {
        crownCounts.set(col, (crownCounts.get(col) ?? 0) + 1);
      }
    }
  }

  let crownColor: string | null = null;
  let crownTotal = 0;
  let crownMax = 0;
  for (const [col, cnt] of crownCounts.entries()) {
    crownTotal += cnt;
    if (cnt > crownMax) {
      crownMax = cnt;
      crownColor = col;
    }
  }
  const hasStrongCrown = crownColor !== null && crownTotal > 0 && crownMax / crownTotal >= 0.65;

  let dominantShellColor = 'light_gray';
  let dominantShellMax = 0;
  for (const [col, cnt] of shellCounts.entries()) {
    if (cnt > dominantShellMax) {
      dominantShellMax = cnt;
      dominantShellColor = col;
    }
  }

  // 4) Assign clean back color for every foreground cell
  for (let gy = 0; gy < gridH; gy++) {
    const rowOff = gy * gridW;

    // Identify leftmost and rightmost structural outer-shell cells on this row
    let leftShellX = -1;
    let leftShellCol: string | null = null;
    let rightShellX = -1;
    let rightShellCol: string | null = null;
    for (let gx = 0; gx < gridW; gx++) {
      const idx = rowOff + gx;
      if (silMask[idx] && frontColors[idx] && !isFrontOnly[idx] && !thinPropGrid[idx]) {
        if (leftShellX < 0) {
          leftShellX = gx;
          leftShellCol = frontColors[idx]!;
        }
        rightShellX = gx;
        rightShellCol = frontColors[idx]!;
      }
    }

    for (let gx = 0; gx < gridW; gx++) {
      const idx = rowOff + gx;
      if (!silMask[idx]) continue;
      const self = frontColors[idx] ?? dominantShellColor;

      if (!isFrontOnly[idx]) {
        backColors[idx] = self;
        continue;
      }

      // Enclosed front-only cell -> fill back strictly from surrounding outer shell!
      if (leftShellCol && rightShellCol && leftShellCol === rightShellCol) {
        backColors[idx] = leftShellCol;
        continue;
      }

      if (
        hasStrongCrown &&
        crownColor &&
        gy >= Math.floor(gridH * 0.6) &&
        (leftShellCol === crownColor || rightShellCol === crownColor)
      ) {
        backColors[idx] = crownColor;
        continue;
      }

      if (leftShellCol && rightShellCol) {
        const dL = Math.abs(gx - leftShellX);
        const dR = Math.abs(gx - rightShellX);
        if (dL < dR) backColors[idx] = leftShellCol;
        else if (dR < dL) backColors[idx] = rightShellCol;
        else {
          const cL = shellCounts.get(leftShellCol) ?? 0;
          const cR = shellCounts.get(rightShellCol) ?? 0;
          backColors[idx] = cL >= cR ? leftShellCol : rightShellCol;
        }
        continue;
      }

      if (leftShellCol) {
        backColors[idx] = leftShellCol;
        continue;
      }

      // Search vertically in same column for nearest structural shell cell
      let foundVert: string | null = null;
      for (let d = 1; d < gridH; d++) {
        if (gy + d < gridH) {
          const uIdx = (gy + d) * gridW + gx;
          if (silMask[uIdx] && frontColors[uIdx] && !isFrontOnly[uIdx] && !thinPropGrid[uIdx]) {
            foundVert = frontColors[uIdx]!;
            break;
          }
        }
        if (gy - d >= 0) {
          const dIdx = (gy - d) * gridW + gx;
          if (silMask[dIdx] && frontColors[dIdx] && !isFrontOnly[dIdx] && !thinPropGrid[dIdx]) {
            foundVert = frontColors[dIdx]!;
            break;
          }
        }
      }
      backColors[idx] = foundVert ?? (hasStrongCrown && crownColor && gy >= Math.floor(gridH * 0.6) ? crownColor : dominantShellColor);
    }
  }

  return backColors;
}

/**
 * Local / Offline Volumetric 3D Brick Sculpture Converter (AI-free):
 * Converts an uploaded photo, pixel art, character art, or transparent PNG into a genuine
 * multi-layered 3D brick sculpture:
 * - Automatic pixel-art native grid decoding + exact symmetric parity-aware resampling
 * - True physical brick height-ratio compensation for both Eco (0.9x) and Standard (1.2x) profiles
 * - Perceptual Oklab minority-feature sampling (preserves eyes, pink cheeks, pupils without boundary bleed)
 * - Local-width-bounded distance-transform depth (thin props like swords stay 1–2 studs thin)
 * - Topological outer-shell back-face synthesis (eyes/beaks/cheeks/bellies stay strictly on +Z front)
 */
export function convertImageDataTo3DSculptureGrid(
  rawImageData: ImageDataLike,
  style: DesignStyle,
  scale: ScalePreset,
  maxColors: number,
  targetMaxStuds?: number,
  printProfile: PrintProfile = 'standard',
): VoxelGrid {
  if (!isValidImageData(rawImageData)) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }
  const rawScaled = downscaleImageDataIfHuge(rawImageData);
  const { width: imgW, height: imgH } = rawScaled;

  const fgMask = buildForegroundMask(rawScaled);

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

  const nativePixelArt = detectPixelArtGrid(rawScaled, fgMask, minPx, minPy, cropW, cropH);
  // Enhance dark/hazy/color-cast real-world selfies using foreground-only stats (ignores backdrops & solid sprites)
  const imageData = nativePixelArt ? rawScaled : autoEnhancePhotoImageData(rawScaled, fgMask);
  const aspect = nativePixelArt
    ? nativePixelArt.width / Math.max(1, nativePixelArt.height)
    : cropW / Math.max(1, cropH);

  // Compensate exact physical brick height-to-width ratio (0.9x in Eco, 1.2x in Standard)
  const brickHeightRatio = getBrickPhysicalDims(8, 0.15, printProfile).heightRatio;
  const brickAspect = aspect * brickHeightRatio;
  let gridW: number;
  let gridH: number;
  if (brickAspect >= 1) {
    gridW = maxSide;
    gridH = Math.max(6, Math.round(maxSide / brickAspect));
  } else {
    gridH = maxSide;
    gridW = Math.max(6, Math.round(maxSide * brickAspect));
  }

  // For symmetric pixel art, align horizontal parity (even<->even, odd<->odd) to prevent 1-stud drift
  if (nativePixelArt && nativePixelArt.isSymmetric && nativePixelArt.width % 2 !== gridW % 2) {
    const idealW = gridH * brickAspect;
    const candUp = gridW + 1 <= maxSide ? gridW + 1 : -1;
    const candDown = gridW - 1 >= 6 ? gridW - 1 : -1;
    if (candUp > 0 && candDown > 0) {
      gridW = Math.abs(candUp - idealW) <= Math.abs(candDown - idealW) ? candUp : candDown;
    } else if (candDown > 0) {
      gridW = candDown;
    } else if (candUp > 0) {
      gridW = candUp;
    }
  }

  const silMask = new Uint8Array(gridW * gridH);
  const coverageGrid = new Float32Array(gridW * gridH);
  const frontColors = new Array<string | undefined>(gridW * gridH);

  if (nativePixelArt) {
    const resampled = resampleDiscreteSpriteGrid(nativePixelArt, gridW, gridH);
    // Flip image Y (top=0) to 3D voxel Y (bottom=0 -> top=gridH-1)
    for (let gy = 0; gy < gridH; gy++) {
      const imgRow = gridH - 1 - gy;
      for (let gx = 0; gx < gridW; gx++) {
        const srcIdx = imgRow * gridW + gx;
        const dstIdx = gy * gridW + gx;
        silMask[dstIdx] = resampled.mask[srcIdx];
        coverageGrid[dstIdx] = resampled.coverage[srcIdx];
        frontColors[dstIdx] = resampled.colors[srcIdx];
      }
    }
  } else {
    const globalShares = computeGlobalColorShares(imageData, fgMask, minPx, minPy, cropW, cropH);

    // Sample cropped foreground onto upright 2D front silhouette (y=0 bottom -> y=gridH-1 top)
    for (let gy = 0; gy < gridH; gy++) {
      // Flip image Y so top of image maps to highest voxel layer (gridH - 1)
      const imgRow = gridH - 1 - gy;
      const py0 = minPy + Math.round((imgRow / gridH) * cropH);
      const py1 = Math.min(
        maxPy + 1,
        Math.max(py0 + 1, minPy + Math.round(((imgRow + 1) / gridH) * cropH)),
      );

      for (let gx = 0; gx < gridW; gx++) {
        const px0 = minPx + Math.round((gx / gridW) * cropW);
        const px1 = Math.min(
          maxPx + 1,
          Math.max(px0 + 1, minPx + Math.round(((gx + 1) / gridW) * cropW)),
        );

        const { colorId, coverage } = sampleSharpCellColor(
          imageData,
          px0,
          py0,
          px1,
          py1,
          fgMask,
          globalShares,
        );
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
    pruneTinyMaskComponents(silMask, gridW, gridH, 0.03);
    for (let i = 0; i < silMask.length; i++) {
      if (!silMask[i]) frontColors[i] = undefined;
    }
    despeckleSampledColors(frontColors, gridW, gridH, globalShares);
  }

  let totalFgCells = 0;
  for (let i = 0; i < silMask.length; i++) {
    if (silMask[i]) totalFgCells++;
  }

  // True local-width-bounded distance-transform volumetric depth
  const dist = computeSilhouetteDistance(silMask, gridW, gridH);
  const localMaxDist = computeLocalMaxDistance(dist, silMask, gridW, gridH, 2);

  let maxDist = 1;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] > maxDist) maxDist = dist[i];
  }

  // Detect full-frame rectangular photos (including panoramic wide banners!) -> bas-relief plaque
  // instead of a giant filament-wasting solid pillow
  const silhouetteFillRatio = totalFgCells / Math.max(1, gridW * gridH);
  const isFullFramePhoto = silhouetteFillRatio >= 0.9 && Math.max(gridW, gridH) >= 10;

  // Bound max sculpture depth strictly by actual core silhouette width (2 * maxDist),
  // preventing characters holding wide props from bloating deeper than their body!
  const styleDepthCap: Record<DesignStyle, { coreMult: number; maxCap: number; minBody: number }> = {
    blockfig: { coreMult: 1.75, maxCap: 7, minBody: 3 },
    voxel: { coreMult: 1.7, maxCap: 7, minBody: 3 },
    chibi: { coreMult: 1.85, maxCap: 8, minBody: 2 },
    mini: { coreMult: 1.25, maxCap: 4, minBody: 2 },
  };
  const cfg = styleDepthCap[style] ?? styleDepthCap.blockfig;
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
        // Multi-level Oklab luminance-guided bas-relief plaque (2..4 layers for richer depth & contrast)
        const cLab = getColorOklab(frontColors[idx] ?? 'light_gray');
        const reliefBoost = cLab[0] >= 0.72 ? 2 : cLab[0] >= 0.48 ? 1 : 0;
        const borderBase = d >= 2 ? 3 : 2;
        thickness = Math.max(2, Math.min(maxCoreDepth, borderBase + reliefBoost));
      } else if (isThinProp) {
        thickness = d >= 1.4 ? 2 : 1;
      } else if (style === 'voxel') {
        const target = Math.round(Math.min(maxCoreDepth, lMax * 1.6));
        thickness = Math.max(cfg.minBody, Math.min(maxCoreDepth, target));
        if (d <= 1.05 && thickness >= 5) thickness -= 1;
      } else if (style === 'blockfig') {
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

  // Synthesize clean outer-shell back colors (enclosed facial/belly features stay strictly on +Z)
  const backColors = computeBackColorGrid(
    silMask,
    frontColors,
    thinPropGrid,
    gridW,
    gridH,
    isFullFramePhoto,
  );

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
      const backCol = backColors[idx] ?? frontCol;
      const d = dist[idx];
      const thickness = Math.max(1, smoothedThickness[idx]);
      const isThinProp = thinPropGrid[idx] === 1;

      let zMin: number;
      let zMax: number;

      if (isThinProp) {
        const propFrontZ = Math.max(centerZ, coreFrontZ - 1);
        zMax = propFrontZ;
        zMin = propFrontZ - (thickness - 1);
      } else if (style === 'chibi' && !isFullFramePhoto) {
        const halfBack = Math.floor((thickness - 1) / 2);
        const halfFront = thickness - 1 - halfBack;
        zMin = centerZ - halfBack;
        zMax = centerZ + halfFront;
      } else {
        const frontRecess =
          !isFullFramePhoto && style === 'blockfig' && d <= 1.05 && thickness <= maxCoreDepth - 2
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
    return quantizeGridColors(ensureConnectivityAndGrounding(normalizeVoxelGrid(grid3d.voxels)), maxColors);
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
