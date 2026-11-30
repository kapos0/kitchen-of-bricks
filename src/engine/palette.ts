import type { BrickColor } from './types';

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** Convert sRGB (0-255) to CIE L*a*b* (D65 illuminant) */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);

  // sRGB to XYZ (D65)
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  const L = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const bVal = 200 * (fy - fz);
  return [L, a, bVal];
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

interface RawColorDef {
  id: string;
  name: string;
  hex: string;
  isNeutral: boolean;
}

const RAW_PALETTE: RawColorDef[] = [
  // Neutrals — protected achromatic ramp
  { id: 'white', name: 'Beyaz', hex: '#F7F7F4', isNeutral: true },
  { id: 'light_gray', name: 'Açık Gri', hex: '#B4B8BC', isNeutral: true },
  { id: 'dark_gray', name: 'Koyu Gri', hex: '#5D6369', isNeutral: true },
  { id: 'black', name: 'Siyah', hex: '#1D2024', isNeutral: true },

  // Warm & classic brick hues
  { id: 'red', name: 'Kırmızı', hex: '#CF2D26', isNeutral: false },
  { id: 'orange', name: 'Turuncu', hex: '#EE7026', isNeutral: false },
  { id: 'yellow', name: 'Sarı', hex: '#F4C522', isNeutral: false },
  { id: 'cream', name: 'Krem Bej', hex: '#E8D5B3', isNeutral: false },
  { id: 'caramel', name: 'Karamel', hex: '#B87338', isNeutral: false },
  { id: 'brown', name: 'Kahverengi', hex: '#6E4326', isNeutral: false },

  // Cool & playful hues
  { id: 'green', name: 'Çimen Yeşili', hex: '#2E8D4D', isNeutral: false },
  { id: 'mint', name: 'Mint Yeşili', hex: '#7AC4A2', isNeutral: false },
  { id: 'sky', name: 'Gökyüzü Mavisi', hex: '#499EE0', isNeutral: false },
  { id: 'blue', name: 'Kobalt Mavi', hex: '#1F56A3', isNeutral: false },
  { id: 'purple', name: 'Lavanta Mor', hex: '#885EC0', isNeutral: false },
  { id: 'pink', name: 'Şeker Pembe', hex: '#EA7CA6', isNeutral: false },
];

export const BRICK_PALETTE: BrickColor[] = RAW_PALETTE.map((item) => {
  const rgb = hexToRgb(item.hex);
  return {
    ...item,
    rgb,
    lab: rgbToLab(rgb[0], rgb[1], rgb[2]),
  };
});

export const COLOR_BY_ID: Record<string, BrickColor> = Object.fromEntries(
  BRICK_PALETTE.map((c) => [c.id, c])
);

const NEUTRAL_COLORS = BRICK_PALETTE.filter((c) => c.isNeutral);
const CHROMATIC_COLORS = BRICK_PALETTE.filter((c) => !c.isNeutral);

/** Perceptual CIE76 weighted distance with chroma preservation */
export function labDistance(lab1: [number, number, number], lab2: [number, number, number]): number {
  const dL = lab1[0] - lab2[0];
  const da = lab1[1] - lab2[1];
  const db = lab1[2] - lab2[2];
  return Math.sqrt(dL * dL * 1.15 + da * da + db * db);
}

/**
 * Matches an arbitrary RGB color to the closest BrickColor in the palette.
 * Neutral protection ensures whites, grays, and blacks stay strictly neutral
 * and never drift into pale blues, greens, pinks, or creams.
 */
export function matchBrickColor(
  r: number,
  g: number,
  b: number,
  allowedColorIds?: Set<string>
): BrickColor {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const delta = maxC - minC;
  const sat = maxC === 0 ? 0 : delta / maxC;
  const lab = rgbToLab(r, g, b);
  const chroma = Math.hypot(lab[1], lab[2]);

  // Strong achromatic protection for white, gray, and black tones
  const isNearBlack = maxC < 42 && delta <= 24;
  const isNearWhite = minC > 218 && delta <= 22;
  const isNeutralTone = isNearBlack || isNearWhite || (delta <= 20 && sat <= 0.14) || chroma < 7.5;

  const filterAllowed = (list: BrickColor[]) => {
    if (!allowedColorIds || allowedColorIds.size === 0) return list;
    const subset = list.filter((c) => allowedColorIds.has(c.id));
    return subset.length > 0 ? subset : list;
  };

  if (isNeutralTone) {
    const candidates = filterAllowed(NEUTRAL_COLORS);
    let best = candidates[0];
    let bestDiff = Infinity;
    for (const c of candidates) {
      const diff = Math.abs(lab[0] - c.lab[0]);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = c;
      }
    }
    return best;
  }

  // Chromatic pixel: compare against full palette (or allowed subset),
  // adding a small neutral penalty when pixel clearly has color so vibrant
  // tones don't accidentally wash out to gray.
  const candidates = filterAllowed(
    chroma > 18 ? [...CHROMATIC_COLORS, ...NEUTRAL_COLORS] : BRICK_PALETTE
  );

  let best = candidates[0];
  let bestDist = Infinity;
  for (const c of candidates) {
    let dist = labDistance(lab, c.lab);
    if (c.isNeutral && chroma > 20) {
      dist += 14;
    }
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}

export function getColorOrDefault(colorId: string): BrickColor {
  return COLOR_BY_ID[colorId] ?? COLOR_BY_ID.light_gray;
}
