import type { ColorDef, VoxelGrid } from './types.ts';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function def(id: string, name: string, hex: string): ColorDef {
  return { id, name, hex, rgb: hexToRgb(hex) };
}

/**
 * 40-color realistic PLA filament palette with Turkish names.
 */
export const PLA_PALETTE: ColorDef[] = [
  def('white', 'Kar Beyazı', '#F4F4F0'),
  def('cream', 'Krem Bej', '#E8DEC8'),
  def('light_gray', 'Açık Gri', '#B8BDC2'),
  def('silver_gray', 'Gümüş Gri', '#969DA3'),
  def('dark_gray', 'Koyu Gri', '#5E646A'),
  def('anthracite', 'Antrasit', '#363A3F'),
  def('black', 'Kömür Siyahı', '#1C1E21'),

  def('red', 'Tuğla Kırmızısı', '#D12F23'),
  def('dark_red', 'Bordo', '#7E1B1D'),
  def('coral', 'Mercan', '#EE6352'),
  def('salmon', 'Somon', '#F59B82'),
  def('pink', 'Şeker Pembe', '#F28CB1'),
  def('magenta', 'Fuşya', '#C42878'),

  def('orange', 'Turuncu', '#F2741F'),
  def('dark_orange', 'Koyu Turuncu', '#C25214'),
  def('peach', 'Şeftali', '#F9C49A'),
  def('skin', 'Açık Ten', '#EBC39B'),
  def('yellow', 'Güneş Sarısı', '#F7C927'),
  def('lemon', 'Limon Sarısı', '#F5E15B'),
  def('gold', 'Altın Sarısı', '#D4A024'),
  def('mustard', 'Hardal', '#C9962B'),

  def('lime', 'Fıstık Yeşili', '#9AC92B'),
  def('green', 'Çimen Yeşili', '#2E8B47'),
  def('dark_green', 'Orman Yeşili', '#1B5A32'),
  def('olive', 'Zeytin Yeşili', '#6E7A3E'),
  def('mint', 'Nane Yeşili', '#79D2B0'),
  def('teal', 'Cam Göbeği', '#1E8A8A'),

  def('cyan', 'Turkuaz', '#2EBCE6'),
  def('ice_blue', 'Buz Mavisi', '#A7D8F0'),
  def('sky_blue', 'Gök Mavisi', '#4C9BE8'),
  def('blue', 'Kobalt Mavisi', '#1D5FD6'),
  def('indigo', 'Çivit Mavi', '#3B358C'),
  def('navy', 'Lacivert', '#1C3166'),

  def('lavender', 'Lavanta', '#B49AE6'),
  def('purple', 'Mor', '#713FA8'),
  def('tan', 'Kum Kahvesi', '#D2B486'),
  def('light_brown', 'Açık Kahve', '#A66F42'),
  def('brown', 'Çikolata Kahve', '#6B3F26'),
  def('dark_brown', 'Koyu Kahve', '#3D2314'),
  def('reddish_brown', 'Kızıl Kahve', '#8A3E25'),
];

const PALETTE_MAP = new Map<string, ColorDef>(PLA_PALETTE.map((c) => [c.id, c]));

/**
 * Converts sRGB [0..255] to perceptual Oklab [L, a, b].
 * Oklab keeps hue lines straight so shaded surfaces (e.g. dark teal) stay on their true hue
 * instead of drifting into neighboring hues (e.g. dark green).
 */
export function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const sr = r / 255;
  const sg = g / 255;
  const sb = b / 255;
  const lr = sr <= 0.04045 ? sr / 12.92 : Math.pow((sr + 0.055) / 1.055, 2.4);
  const lg = sg <= 0.04045 ? sg / 12.92 : Math.pow((sg + 0.055) / 1.055, 2.4);
  const lb = sb <= 0.04045 ? sb / 12.92 : Math.pow((sb + 0.055) / 1.055, 2.4);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const PALETTE_OKLAB = new Map<string, [number, number, number]>(
  PLA_PALETTE.map((c) => [c.id, rgbToOklab(c.rgb[0], c.rgb[1], c.rgb[2])]),
);

/**
 * Hue-preserving perceptual distance in Oklab space.
 * Emphasizes chromaticity (hue + saturation) over lightness for colored pixels so
 * 3D-shaded surfaces stay true to their filament hue, while keeping neutral greys crisp.
 */
export function oklabPerceptualDistSq(
  labA: [number, number, number],
  labB: [number, number, number],
): number {
  const dL = labA[0] - labB[0];
  const da = labA[1] - labB[1];
  const db = labA[2] - labB[2];
  const cA = Math.hypot(labA[1], labA[2]);
  const cB = Math.hypot(labB[1], labB[2]);
  const maxC = Math.max(cA, cB);
  const minC = Math.min(cA, cB);

  // Neutral-to-neutral: keep balanced lightness precision (white / light_gray / dark_gray / black)
  if (maxC < 0.024) {
    return dL * dL + 2.4 * (da * da + db * db);
  }

  // Strongly penalize crossing between chromatic colors and neutral greys/blacks:
  // prevents shaded teal/brown from collapsing into charcoal grey, and prevents neutral grey
  // props (like metal swords) from turning teal or brown during quantization!
  let crossPenalty = 0;
  if (maxC >= 0.032 && minC < 0.018) {
    const excess = maxC - minC;
    crossPenalty = 0.038 + excess * 0.45;
  }

  // Chromatic colors: preserve hue direction and saturation against 3D lighting shadows
  let distSq = 0.48 * dL * dL + 2.3 * (da * da + db * db) + crossPenalty;
  if (cA > 0.028 && cB > 0.028) {
    const cosHue = (labA[1] * labB[1] + labA[2] * labB[2]) / (cA * cB);
    distSq += Math.max(0, 1 - cosHue) * 0.048;
  }
  return distSq;
}

export function getColorById(id: string): ColorDef {
  return PALETTE_MAP.get(id) ?? PALETTE_MAP.get('light_gray')!;
}

export function getColorOklab(id: string): [number, number, number] {
  return PALETTE_OKLAB.get(id) ?? PALETTE_OKLAB.get('light_gray')!;
}

export function isValidColorId(id: string): boolean {
  return PALETTE_MAP.has(id);
}

/**
 * Redmean perceptual RGB distance (fast, accurate for backdrop/threshold matching).
 */
export function colorDistanceSq(a: [number, number, number], b: [number, number, number]): number {
  const rMean = (a[0] + b[0]) * 0.5;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
}

// Fast 5-bit quantized RGB -> PLA_PALETTE index cache for full-palette nearest-color lookups
const FULL_PALETTE_LUT = new Int16Array(32 * 32 * 32).fill(-1);

export function findNearestColor(
  r: number,
  g: number,
  b: number,
  allowedIds?: Set<string> | string[],
): ColorDef {
  const safeR = Number.isFinite(r) ? r : 0;
  const safeG = Number.isFinite(g) ? g : 0;
  const safeB = Number.isFinite(b) ? b : 0;
  const cr = Math.max(0, Math.min(255, Math.round(safeR)));
  const cg = Math.max(0, Math.min(255, Math.round(safeG)));
  const cb = Math.max(0, Math.min(255, Math.round(safeB)));

  if (!allowedIds) {
    const lutKey = ((cr >> 3) << 10) | ((cg >> 3) << 5) | (cb >> 3);
    const cachedIdx = FULL_PALETTE_LUT[lutKey];
    if (cachedIdx >= 0) {
      return PLA_PALETTE[cachedIdx];
    }
    const targetLab = rgbToOklab(cr, cg, cb);
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < PLA_PALETTE.length; i++) {
      const col = PLA_PALETTE[i];
      const d = oklabPerceptualDistSq(targetLab, PALETTE_OKLAB.get(col.id)!);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    // Only cache strictly valid, finite lookups so FULL_PALETTE_LUT can never be poisoned
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      FULL_PALETTE_LUT[lutKey] = bestIdx;
    }
    return PLA_PALETTE[bestIdx];
  }

  const allowedSet = allowedIds instanceof Set ? allowedIds : new Set(allowedIds);
  if (allowedSet.size === 0) {
    return findNearestColor(cr, cg, cb);
  }
  const targetLab = rgbToOklab(cr, cg, cb);
  let best: ColorDef | null = null;
  let bestDist = Infinity;

  for (const col of PLA_PALETTE) {
    if (!allowedSet.has(col.id)) continue;
    const d = oklabPerceptualDistSq(targetLab, PALETTE_OKLAB.get(col.id)!);
    if (d < bestDist) {
      bestDist = d;
      best = col;
    }
  }
  return best ?? findNearestColor(cr, cg, cb);
}

/**
 * Limits the voxel grid to at most `maxColors` distinct filament colors using
 * iterative minimum-cost perceptual Oklab merging (similar to Ward clustering):
 * - Collapses near-duplicate shades (e.g. black + anthracite, dark_brown + brown) first
 *   so distinct visual hues (teal shirt, skin, pants, white eyes) are preserved cleanly.
 * - Preserves high-contrast minority accent details (such as black pupils and white eye sclera).
 */
export function quantizeGridColors(grid: VoxelGrid, maxColors: number): VoxelGrid {
  const limit = Math.max(2, Math.min(16, Math.round(maxColors)));
  const origCounts = new Map<string, number>();

  for (const colorId of grid.voxels.values()) {
    const validId = isValidColorId(colorId) ? colorId : 'light_gray';
    origCounts.set(validId, (origCounts.get(validId) ?? 0) + 1);
  }

  if (origCounts.size <= limit) {
    const normalized = new Map<string, string>();
    for (const [k, v] of grid.voxels.entries()) {
      normalized.set(k, isValidColorId(v) ? v : 'light_gray');
    }
    return { ...grid, voxels: normalized };
  }

  const totalVoxels = Math.max(1, grid.voxels.size);
  interface ColorCluster {
    repId: string;
    count: number;
    sumL: number;
    sumA: number;
    sumB: number;
  }

  const clusters: ColorCluster[] = [];
  for (const [id, count] of origCounts.entries()) {
    const lab = PALETTE_OKLAB.get(id)!;
    clusters.push({
      repId: id,
      count,
      sumL: lab[0] * count,
      sumA: lab[1] * count,
      sumB: lab[2] * count,
    });
  }

  const computeEffectiveWeight = (c: ColorCluster): number => {
    let w = Math.pow(Math.max(1, c.count), 0.65);
    if (c.repId === 'black' && limit >= 3) {
      w = Math.max(w, Math.pow(totalVoxels * 0.05, 0.65) * 1.5);
    } else if (c.repId === 'white' && limit >= 5 && c.count >= 2) {
      w = Math.max(w, Math.pow(totalVoxels * 0.04, 0.65) * 1.4);
    }
    const chroma = Math.hypot(c.sumA / c.count, c.sumB / c.count);
    if (chroma >= 0.075) {
      w *= 1.1;
    }
    return w;
  };

  const clusterMergeDistSq = (a: ColorCluster, b: ColorCluster): number => {
    const aL = a.sumL / a.count;
    const aA = a.sumA / a.count;
    const aB = a.sumB / a.count;
    const bL = b.sumL / b.count;
    const bA = b.sumA / b.count;
    const bB = b.sumB / b.count;
    const dL = aL - bL;
    const da = aA - bA;
    const db = aB - bB;
    const cA = Math.hypot(aA, aB);
    const cB = Math.hypot(bA, bB);
    const maxC = Math.max(cA, cB);
    const minC = Math.min(cA, cB);
    let crossPenalty = 0;
    if (maxC >= 0.032 && minC < 0.018) {
      crossPenalty = 0.032 + (maxC - minC) * 0.35;
    }
    return 1.35 * dL * dL + 2.1 * (da * da + db * db) + crossPenalty;
  };

  while (clusters.length > limit) {
    let bestDropIdx = -1;
    let bestTargetIdx = -1;
    let bestCost = Infinity;

    for (let i = 0; i < clusters.length; i++) {
      const cA = clusters[i];
      // Protect black accent when limit >= 3 (matches eye/detail preservation contract)
      if (cA.repId === 'black' && limit >= 3 && clusters.length > 3) continue;
      const weightA = computeEffectiveWeight(cA);

      for (let j = 0; j < clusters.length; j++) {
        if (i === j) continue;
        const cB = clusters[j];
        if (cA.count > cB.count * 2.2 && !(cB.repId === 'black' && limit >= 3)) continue;
        const distSq = clusterMergeDistSq(cA, cB);
        const cost = weightA * distSq;
        if (cost < bestCost) {
          bestCost = cost;
          bestDropIdx = i;
          bestTargetIdx = j;
        }
      }
    }

    if (bestDropIdx < 0 || bestTargetIdx < 0) {
      let minIdx = 0;
      let minCnt = Infinity;
      for (let i = 0; i < clusters.length; i++) {
        if (clusters[i].repId === 'black' && limit >= 3) continue;
        if (clusters[i].count < minCnt) {
          minCnt = clusters[i].count;
          minIdx = i;
        }
      }
      clusters.splice(minIdx, 1);
    } else {
      const drop = clusters[bestDropIdx];
      const target = clusters[bestTargetIdx];
      target.count += drop.count;
      target.sumL += drop.sumL;
      target.sumA += drop.sumA;
      target.sumB += drop.sumB;
      clusters.splice(bestDropIdx, 1);
    }
  }

  const kept = new Set<string>(clusters.map((c) => c.repId));
  const remap = new Map<string, string>();
  for (const id of origCounts.keys()) {
    if (kept.has(id)) {
      remap.set(id, id);
    } else {
      const src = getColorById(id);
      const nearest = findNearestColor(src.rgb[0], src.rgb[1], src.rgb[2], kept);
      remap.set(id, nearest.id);
    }
  }

  const nextVoxels = new Map<string, string>();
  for (const [key, colorId] of grid.voxels.entries()) {
    const validId = isValidColorId(colorId) ? colorId : 'light_gray';
    nextVoxels.set(key, remap.get(validId) ?? validId);
  }

  return {
    width: grid.width,
    height: grid.height,
    depth: grid.depth,
    voxels: nextVoxels,
  };
}

export function getPalettePromptSummary(): string {
  return PLA_PALETTE.map((c) => `${c.id} (${c.name}, ${c.hex})`).join(', ');
}
