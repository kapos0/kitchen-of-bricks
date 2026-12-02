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
 * 38-color realistic PLA / LEGO filament palette with Turkish names.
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
  def('navy', 'Lacivert', '#1C3166'),

  def('lavender', 'Lavanta', '#B49AE6'),
  def('purple', 'Mor', '#713FA8'),
  def('tan', 'Kum Kahvesi', '#D2B486'),
  def('light_brown', 'Açık Kahve', '#A66F42'),
  def('brown', 'Çikolata Kahve', '#6B3F26'),
  def('reddish_brown', 'Kızıl Kahve', '#8A3E25'),
];

const PALETTE_MAP = new Map<string, ColorDef>(PLA_PALETTE.map((c) => [c.id, c]));

export function getColorById(id: string): ColorDef {
  return PALETTE_MAP.get(id) ?? PALETTE_MAP.get('light_gray')!;
}

export function isValidColorId(id: string): boolean {
  return PALETTE_MAP.has(id);
}

/**
 * Redmean perceptual RGB distance (fast, accurate for filament matching).
 */
export function colorDistanceSq(a: [number, number, number], b: [number, number, number]): number {
  const rMean = (a[0] + b[0]) * 0.5;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
}

export function findNearestColor(
  r: number,
  g: number,
  b: number,
  allowedIds?: Set<string> | string[],
): ColorDef {
  const allowedSet = allowedIds
    ? allowedIds instanceof Set
      ? allowedIds
      : new Set(allowedIds)
    : null;
  let best = PLA_PALETTE[0];
  let bestDist = Infinity;
  const target: [number, number, number] = [r, g, b];

  for (const col of PLA_PALETTE) {
    if (allowedSet && !allowedSet.has(col.id)) continue;
    const d = colorDistanceSq(target, col.rgb);
    if (d < bestDist) {
      bestDist = d;
      best = col;
    }
  }
  return best;
}

/**
 * Limits the voxel grid to at most `maxColors` distinct filament colors
 * to keep 3D printing economical while preserving high-contrast accent details (like black eyes).
 */
export function quantizeGridColors(grid: VoxelGrid, maxColors: number): VoxelGrid {
  const limit = Math.max(2, Math.min(16, Math.round(maxColors)));
  const counts = new Map<string, number>();

  for (const colorId of grid.voxels.values()) {
    const validId = isValidColorId(colorId) ? colorId : 'light_gray';
    counts.set(validId, (counts.get(validId) ?? 0) + 1);
  }

  if (counts.size <= limit) {
    const normalized = new Map<string, string>();
    for (const [k, v] of grid.voxels.entries()) {
      normalized.set(k, isValidColorId(v) ? v : 'light_gray');
    }
    return { ...grid, voxels: normalized };
  }

  // Keep the most frequent colors, plus preserve very high-contrast minority accents like black/white if present
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const kept = new Set<string>();

  // Reserve slots for top colors; ensure black is preserved if used for eyes/details
  for (const [id] of sorted) {
    if (kept.size < limit) {
      kept.add(id);
    }
  }
  if (counts.has('black') && !kept.has('black') && limit >= 3) {
    const arr = [...kept];
    kept.delete(arr[arr.length - 1]);
    kept.add('black');
  }

  const remap = new Map<string, string>();
  for (const [id] of sorted) {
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
