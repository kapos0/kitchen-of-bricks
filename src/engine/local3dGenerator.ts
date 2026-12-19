import { PRESET_TEMPLATES } from './presets';
import { isValidColorId } from './palette';
import type { BrickPrimitive, DesignStyle, DetailPoint, ModelRecipe, ScalePreset } from './types';

interface LocalPromptRequest {
  prompt: string;
  style: DesignStyle;
  scale: ScalePreset;
  maxColors: number;
  variationSeed?: number;
  language?: 'tr' | 'en';
}

const COLOR_KEYWORDS: Array<{ colorId: string; words: string[] }> = [
  // Multi-word / shade-specific colors listed first so longest-match-first span masking prevents double-matching!
  { colorId: 'dark_green', words: ['orman yeşili', 'orman yesili', 'koyu yeşil', 'koyu yesil', 'dark green', 'forest green'] },
  { colorId: 'lime', words: ['fıstık yeşili', 'fistik yesili', 'neon yeşil', 'neon yesil', 'fıstık', 'fistik', 'lime green', 'lime'] },
  { colorId: 'olive', words: ['zeytin yeşili', 'zeytin yesili', 'zeytin', 'olive green', 'olive'] },
  { colorId: 'mint', words: ['nane yeşili', 'nane yesili', 'nane', 'mint green', 'mint'] },
  { colorId: 'teal', words: ['cam göbeği', 'cam gobegi', 'petrol yeşili', 'teal'] },
  { colorId: 'ice_blue', words: ['buz mavisi', 'buz mavi', 'ice blue'] },
  { colorId: 'sky_blue', words: ['açık mavi', 'acik mavi', 'gök mavisi', 'gok mavisi', 'gök mavi', 'sky blue', 'light blue'] },
  { colorId: 'navy', words: ['koyu mavi', 'gece mavisi', 'lacivert', 'dark blue', 'navy blue', 'navy'] },
  { colorId: 'dark_red', words: ['koyu kırmızı', 'koyu kirmizi', 'bordo', 'vişne', 'visne', 'dark red', 'maroon', 'burgundy'] },
  { colorId: 'dark_orange', words: ['koyu turuncu', 'pas rengi', 'yanık turuncu', 'dark orange', 'rust'] },
  { colorId: 'silver_gray', words: ['gümüş gri', 'gumus gri', 'gümüş', 'gumus', 'silver gray', 'silver grey', 'silver'] },
  { colorId: 'dark_gray', words: ['koyu gri', 'kurşun gri', 'dark gray', 'dark grey', 'charcoal'] },
  { colorId: 'anthracite', words: ['antrasit', 'füme', 'fume', 'anthracite'] },
  { colorId: 'dark_brown', words: ['koyu kahverengi', 'koyu kahve', 'dark brown', 'espresso'] },
  { colorId: 'light_brown', words: ['açık kahverengi', 'acik kahverengi', 'açık kahve', 'acik kahve', 'karamel', 'light brown', 'caramel'] },
  { colorId: 'reddish_brown', words: ['kızıl kahve', 'kizil kahve', 'kestane', 'reddish brown', 'chestnut'] },
  { colorId: 'white', words: ['kar beyazı', 'kar beyaz', 'beyaz', 'white', 'snow white'] },
  { colorId: 'cream', words: ['krem bej', 'krem', 'bej', 'fildişi', 'cream', 'beige', 'ivory'] },
  { colorId: 'tan', words: ['kum kahvesi', 'kum rengi', 'kum kahve', 'haki', 'sand', 'khaki', 'tan'] },
  { colorId: 'skin', words: ['ten rengi', 'açık ten', 'acik ten', 'skin'] },
  { colorId: 'peach', words: ['şeftali', 'seftali', 'peach'] },
  { colorId: 'salmon', words: ['somon', 'salmon'] },
  { colorId: 'coral', words: ['mercan', 'coral'] },
  { colorId: 'lemon', words: ['limon sarısı', 'limon sarisi', 'limon', 'lemon'] },
  { colorId: 'mustard', words: ['hardal sarısı', 'hardal', 'mustard'] },
  { colorId: 'gold', words: ['altın sarısı', 'altin sarisi', 'altın', 'altin', 'bronz', 'gold', 'bronze'] },
  { colorId: 'yellow', words: ['güneş sarısı', 'sarı', 'sari', 'yellow'] },
  { colorId: 'red', words: ['tuğla kırmızısı', 'kırmızı', 'kirmizi', 'red', 'crimson', 'scarlet'] },
  { colorId: 'orange', words: ['turuncu', 'portakal', 'orange'] },
  { colorId: 'green', words: ['çimen yeşili', 'yeşil', 'yesil', 'zümrüt', 'green', 'emerald'] },
  { colorId: 'cyan', words: ['turkuaz', 'cyan', 'aqua', 'turquoise'] },
  { colorId: 'indigo', words: ['çivit mavi', 'çivit', 'civit', 'indigo'] },
  { colorId: 'blue', words: ['kobalt mavisi', 'kobalt', 'mavi', 'blue', 'cobalt'] },
  { colorId: 'lavender', words: ['lila', 'lavanta', 'lavender', 'lilac'] },
  { colorId: 'purple', words: ['mor', 'eflatun', 'menekşe', 'purple', 'violet'] },
  { colorId: 'magenta', words: ['fuşya', 'fusya', 'magenta'] },
  { colorId: 'pink', words: ['şeker pembe', 'pembe', 'pink'] },
  { colorId: 'black', words: ['kömür siyahı', 'siyah', 'kara', 'black'] },
  { colorId: 'light_gray', words: ['açık gri', 'acik gri', 'gri', 'light gray', 'light grey', 'gray', 'grey'] },
  { colorId: 'brown', words: ['çikolata kahve', 'kahverengi', 'kahve', 'çikolata', 'brown', 'chocolate'] },
];

const COMPLEMENT_ACCENT: Record<string, string> = {
  red: 'yellow',
  dark_red: 'gold',
  coral: 'cream',
  salmon: 'white',
  orange: 'cream',
  dark_orange: 'cream',
  peach: 'brown',
  skin: 'blue',
  yellow: 'blue',
  lemon: 'teal',
  gold: 'navy',
  mustard: 'navy',
  green: 'cream',
  lime: 'dark_green',
  dark_green: 'gold',
  olive: 'cream',
  mint: 'navy',
  teal: 'cream',
  indigo: 'white',
  blue: 'cyan',
  navy: 'yellow',
  cyan: 'white',
  ice_blue: 'navy',
  sky_blue: 'white',
  purple: 'lavender',
  lavender: 'white',
  pink: 'white',
  magenta: 'yellow',
  white: 'red',
  cream: 'brown',
  black: 'red',
  anthracite: 'cyan',
  dark_gray: 'yellow',
  silver_gray: 'blue',
  light_gray: 'blue',
  dark_brown: 'tan',
  light_brown: 'cream',
  reddish_brown: 'cream',
  brown: 'cream',
  tan: 'brown',
};

function normalizeText(text: string): string {
  return text.toLocaleLowerCase('tr-TR').trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Word-boundary safe matcher for Turkish/English prompts so words like "cam göbeği" never trigger
 * "çam ağacı", and "kartal"/"tavşan"/"armored" never trigger false color/subject keywords.
 */
function findWordMatch(normalizedPrompt: string, phrase: string): { start: number; end: number } | null {
  const isAsciiWord = /^[a-z0-9 ]+$/.test(phrase);
  const suffixPattern = isAsciiWord
    ? `(?=$|[^a-zçğıöşü0-9]|e?s(?=$|[^a-zçğıöşü0-9])|l[ae]r|l[ıiuü]|s[ıiuü]|n[ıiuü]|y[ıiuü]|d[ae]|t[ae])`
    : `(?=$|[^a-zçğıöşü0-9]|l[ae]r|l[ıiuü]|s[ıiuü]|n[ıiuü]|y[ıiuü]|d[ae]|t[ae])`;
  const re = new RegExp(`(^|[^a-zçğıöşü0-9])(${escapeRegex(phrase)})${suffixPattern}`, 'i');
  const m = re.exec(normalizedPrompt);
  if (!m) return null;
  const start = m.index + m[1].length;
  return { start, end: start + m[2].length };
}

function findWordIndex(normalizedPrompt: string, phrase: string): number {
  const match = findWordMatch(normalizedPrompt, phrase);
  return match ? match.start : -1;
}

function hasAnyKeyword(normalizedPrompt: string, words: string[]): boolean {
  return words.some((w) => findWordIndex(normalizedPrompt, w) >= 0);
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Longest-match-first span-masking color extractor so compound colors like
 * "koyu yeşil", "dark green", "açık mavi", "sky blue", "dark gray" NEVER
 * double-match their base color word ("green", "blue", "gray").
 */
function extractPromptColors(normalizedPrompt: string): string[] {
  const candidates: Array<{ phrase: string; colorId: string }> = [];
  for (const entry of COLOR_KEYWORDS) {
    for (const w of entry.words) {
      candidates.push({ phrase: w, colorId: entry.colorId });
    }
  }
  candidates.sort((a, b) => b.phrase.length - a.phrase.length);

  const masked = new Uint8Array(normalizedPrompt.length);
  const found: Array<{ idx: number; colorId: string }> = [];

  for (const cand of candidates) {
    const isAsciiWord = /^[a-z0-9 ]+$/.test(cand.phrase);
    const suffixPattern = isAsciiWord
      ? `(?=$|[^a-zçğıöşü0-9]|e?s(?=$|[^a-zçğıöşü0-9])|l[ae]r|l[ıiuü]|s[ıiuü]|n[ıiuü]|y[ıiuü]|d[ae]|t[ae])`
      : `(?=$|[^a-zçğıöşü0-9]|l[ae]r|l[ıiuü]|s[ıiuü]|n[ıiuü]|y[ıiuü]|d[ae]|t[ae])`;
    const re = new RegExp(`(^|[^a-zçğıöşü0-9])(${escapeRegex(cand.phrase)})${suffixPattern}`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(normalizedPrompt)) !== null) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      let overlaps = false;
      for (let i = start; i < end; i++) {
        if (masked[i]) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        for (let i = start; i < end; i++) masked[i] = 1;
        if (!found.some((f) => f.colorId === cand.colorId)) {
          found.push({ idx: start, colorId: cand.colorId });
        }
      }
    }
  }

  found.sort((a, b) => a.idx - b.idx);
  return found.map((f) => f.colorId);
}

function pickContrastingAccent(primary: string, preferred: string, fallback = 'white'): string {
  if (preferred !== primary) return preferred;
  const comp = COMPLEMENT_ACCENT[primary];
  if (comp && comp !== primary) return comp;
  return fallback !== primary ? fallback : 'yellow';
}

function capitalizeTitle(prompt: string, fallback: string, lang: 'tr' | 'en' = 'tr'): string {
  const cleaned = prompt.trim().replace(/\s+/g, ' ');
  if (!cleaned) return fallback;
  const shortened = cleaned.length > 48 ? `${cleaned.slice(0, 45).trim()}...` : cleaned;
  return shortened.charAt(0).toLocaleUpperCase(lang === 'en' ? 'en-US' : 'tr-TR') + shortened.slice(1);
}

function recolorRecipePrimary(recipe: ModelRecipe, requestedColors: string[]): ModelRecipe {
  if (requestedColors.length === 0) return recipe;

  // Compute net non-carved volume excluding facial/skin accents so primary body color is chosen accurately
  const counts = new Map<string, number>();
  for (const p of recipe.parts) {
    const vol = (Math.abs(p.x1 - p.x0) + 1) * (Math.abs(p.y1 - p.y0) + 1) * (Math.abs(p.z1 - p.z0) + 1);
    if (p.operation === 'carve') {
      const prev = counts.get(p.colorId);
      if (prev !== undefined) counts.set(p.colorId, Math.max(0, prev - vol));
      continue;
    }
    counts.set(p.colorId, (counts.get(p.colorId) ?? 0) + vol);
  }
  const excluded = new Set(['black', 'skin', 'peach']);
  let ranked = [...counts.entries()]
    .filter(([c, v]) => v > 0 && !excluded.has(c))
    .sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) {
    ranked = [...counts.entries()].filter(([c, v]) => v > 0 && c !== 'black').sort((a, b) => b[1] - a[1]);
  }
  if (ranked.length === 0) return recipe;

  const remap = new Map<string, string>();
  remap.set(ranked[0][0], requestedColors[0]);
  if (requestedColors.length >= 2 && ranked.length >= 2) {
    const secondTarget = requestedColors[1] === requestedColors[0] ? pickContrastingAccent(requestedColors[0], ranked[1][0]) : requestedColors[1];
    remap.set(ranked[1][0], secondTarget);
  } else if (ranked.length >= 2 && ranked[1][0] === requestedColors[0]) {
    // Prevent primary/secondary collapsing into one solid color
    remap.set(ranked[1][0], pickContrastingAccent(requestedColors[0], ranked[0][0]));
  }

  return {
    ...recipe,
    parts: recipe.parts.map((p) => ({
      ...p,
      colorId: remap.get(p.colorId) ?? p.colorId,
    })),
    details: recipe.details.map((d) => ({
      ...d,
      colorId: remap.get(d.colorId) ?? d.colorId,
    })),
  };
}

function scaleRecipeIfNeeded(recipe: ModelRecipe, scale: ScalePreset): ModelRecipe {
  if (scale !== 'detailed') return recipe;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let hasAdd = false;
  for (const p of recipe.parts) {
    if (p.operation === 'carve') continue;
    hasAdd = true;
    if (p.x0 < minX) minX = p.x0;
    if (p.x1 > maxX) maxX = p.x1;
    if (p.z0 < minZ) minZ = p.z0;
    if (p.z1 > maxZ) maxZ = p.z1;
  }
  if (!hasAdd) return recipe;
  const shiftedParts: BrickPrimitive[] = [
    {
      name: 'Sergi tabanı',
      x0: minX,
      x1: maxX,
      y0: 0,
      y1: 0,
      z0: minZ,
      z1: maxZ,
      colorId: 'anthracite',
      operation: 'add',
    },
    ...recipe.parts.map((p) => ({ ...p, y0: p.y0 + 1, y1: p.y1 + 1 })),
  ];
  const shiftedDetails: DetailPoint[] = recipe.details.map((d) => ({ ...d, y: d.y + 1 }));
  return {
    ...recipe,
    scale,
    parts: shiftedParts,
    details: shiftedDetails,
  };
}

/**
 * Applies gentle style sculpting across archetypes (e.g. subtle rounded top outer corners in chibi).
 */
function applyStyleAccent(recipe: ModelRecipe, style: DesignStyle): ModelRecipe {
  if (style !== 'chibi') return recipe;
  let maxY = -Infinity;
  for (const p of recipe.parts) {
    if (p.operation !== 'carve' && p.y1 > maxY) maxY = p.y1;
  }
  if (!Number.isFinite(maxY) || maxY < 6) return recipe;
  const topBlocks = recipe.parts.filter(
    (p) => p.operation !== 'carve' && p.y1 === maxY && p.x1 - p.x0 >= 4 && p.z1 - p.z0 >= 3,
  );
  if (topBlocks.length === 0) return recipe;
  const carves: BrickPrimitive[] = [];
  for (const tb of topBlocks.slice(0, 1)) {
    carves.push(
      { name: 'Chibi sol pah', x0: tb.x0, x1: tb.x0, y0: maxY, y1: maxY, z0: tb.z0, z1: tb.z1, colorId: tb.colorId, operation: 'carve' },
      { name: 'Chibi sağ pah', x0: tb.x1, x1: tb.x1, y0: maxY, y1: maxY, z0: tb.z0, z1: tb.z1, colorId: tb.colorId, operation: 'carve' },
    );
  }
  return { ...recipe, parts: [...recipe.parts, ...carves] };
}

function buildDogRecipe(primary: string, secondary: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Sevimli Yavru Köpek',
    description: 'Sarkık kulaklı, tasmalı ve dik kuyruklu 3B brick yavru köpek figürü.',
    style,
    scale,
    parts: [
      { name: 'Sol ön pati', x0: 2, x1: 3, y0: 0, y1: 2, z0: 7, z1: 8, colorId: secondary, operation: 'add' },
      { name: 'Sağ ön pati', x0: 6, x1: 7, y0: 0, y1: 2, z0: 7, z1: 8, colorId: secondary, operation: 'add' },
      { name: 'Sol arka bacak', x0: 2, x1: 3, y0: 0, y1: 3, z0: 2, z1: 4, colorId: primary, operation: 'add' },
      { name: 'Sağ arka bacak', x0: 6, x1: 7, y0: 0, y1: 3, z0: 2, z1: 4, colorId: primary, operation: 'add' },
      { name: 'Gövde', x0: 2, x1: 7, y0: 1, y1: 6, z0: 2, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Göğüs tüyü', x0: 3, x1: 6, y0: 2, y1: 5, z0: 8, z1: 8, colorId: secondary, operation: 'add' },
      { name: 'Tasma', x0: 2, x1: 7, y0: 6, y1: 6, z0: 3, z1: 8, colorId: accent, operation: 'add' },
      { name: 'Kuyruk', x0: 4, x1: 5, y0: 3, y1: 7, z0: 1, z1: 1, colorId: primary, operation: 'add' },
      { name: 'Kuyruk ucu', x0: 4, x1: 5, y0: 7, y1: 8, z0: 0, z1: 1, colorId: secondary, operation: 'add' },
      { name: 'Kafa', x0: 2, x1: 7, y0: 7, y1: 12, z0: 3, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Burun çıkıntısı', x0: 3, x1: 6, y0: 7, y1: 9, z0: 10, z1: 11, colorId: secondary, operation: 'add' },
      { name: 'Sol sarkık kulak', x0: 1, x1: 1, y0: 8, y1: 12, z0: 4, z1: 7, colorId: 'brown', operation: 'add' },
      { name: 'Sağ sarkık kulak', x0: 8, x1: 8, y0: 8, y1: 12, z0: 4, z1: 7, colorId: 'brown', operation: 'add' },
    ],
    details: [
      { name: 'Sol göz', x: 3, y: 10, z: 9, colorId: 'black' },
      { name: 'Sağ göz', x: 6, y: 10, z: 9, colorId: 'black' },
      { name: 'Burun ucu sol', x: 4, y: 9, z: 11, colorId: 'black' },
      { name: 'Burun ucu sağ', x: 5, y: 9, z: 11, colorId: 'black' },
      { name: 'Tasma madalyası', x: 4, y: 6, z: 8, colorId: 'gold' },
    ],
  };
}

function buildRabbitRecipe(primary: string, secondary: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Uzun Kulaklı Tavşan',
    description: 'Uzun pembe içli kulaklı, tombul gövdeli ve ponpon kuyruklu 3B tavşan figürü.',
    style,
    scale,
    parts: [
      { name: 'Sol ayak', x0: 2, x1: 3, y0: 0, y1: 0, z0: 4, z1: 8, colorId: secondary, operation: 'add' },
      { name: 'Sağ ayak', x0: 6, x1: 7, y0: 0, y1: 0, z0: 4, z1: 8, colorId: secondary, operation: 'add' },
      { name: 'Gövde', x0: 2, x1: 7, y0: 1, y1: 6, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Göbek', x0: 3, x1: 6, y0: 1, y1: 5, z0: 7, z1: 7, colorId: secondary, operation: 'add' },
      { name: 'Ponpon kuyruk', x0: 4, x1: 5, y0: 1, y1: 2, z0: 1, z1: 1, colorId: 'white', operation: 'add' },
      { name: 'Kafa', x0: 2, x1: 7, y0: 7, y1: 11, z0: 2, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Yanaklar', x0: 3, x1: 6, y0: 7, y1: 8, z0: 8, z1: 9, colorId: secondary, operation: 'add' },
      { name: 'Sol uzun kulak', x0: 2, x1: 3, y0: 12, y1: 16, z0: 4, z1: 5, colorId: primary, operation: 'add' },
      { name: 'Sağ uzun kulak', x0: 6, x1: 7, y0: 12, y1: 16, z0: 4, z1: 5, colorId: primary, operation: 'add' },
      { name: 'Sol kulak içi', x0: 2, x1: 2, y0: 12, y1: 15, z0: 5, z1: 5, colorId: accent, operation: 'add' },
      { name: 'Sağ kulak içi', x0: 7, x1: 7, y0: 12, y1: 15, z0: 5, z1: 5, colorId: accent, operation: 'add' },
    ],
    details: [
      { name: 'Sol göz', x: 3, y: 10, z: 8, colorId: 'black' },
      { name: 'Sağ göz', x: 6, y: 10, z: 8, colorId: 'black' },
      { name: 'Burun', x: 4, y: 8, z: 9, colorId: accent },
      { name: 'Burun sağ', x: 5, y: 8, z: 9, colorId: accent },
    ],
  };
}

function buildCarRecipe(primary: string, secondary: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Klasik Brick Spor Araba',
    description: 'Dört tekerlekli, ön camlı, farlı ve arka kanatlı 3B brick spor araba.',
    style,
    scale,
    parts: [
      { name: 'Ön sol teker', x0: 0, x1: 1, y0: 0, y1: 2, z0: 10, z1: 12, colorId: 'black', operation: 'add' },
      { name: 'Ön sağ teker', x0: 8, x1: 9, y0: 0, y1: 2, z0: 10, z1: 12, colorId: 'black', operation: 'add' },
      { name: 'Arka sol teker', x0: 0, x1: 1, y0: 0, y1: 2, z0: 2, z1: 4, colorId: 'black', operation: 'add' },
      { name: 'Arka sağ teker', x0: 8, x1: 9, y0: 0, y1: 2, z0: 2, z1: 4, colorId: 'black', operation: 'add' },
      { name: 'Alt şasi', x0: 1, x1: 8, y0: 1, y1: 2, z0: 1, z1: 13, colorId: 'anthracite', operation: 'add' },
      { name: 'Ana gövde', x0: 1, x1: 8, y0: 2, y1: 4, z0: 1, z1: 13, colorId: primary, operation: 'add' },
      { name: 'Yarış şeridi', x0: 4, x1: 5, y0: 4, y1: 4, z0: 1, z1: 13, colorId: secondary, operation: 'add' },
      { name: 'Kabin', x0: 2, x1: 7, y0: 5, y1: 7, z0: 4, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Ön cam', x0: 2, x1: 7, y0: 5, y1: 6, z0: 9, z1: 9, colorId: 'cyan', operation: 'add' },
      { name: 'Arka cam', x0: 2, x1: 7, y0: 5, y1: 6, z0: 4, z1: 4, colorId: 'cyan', operation: 'add' },
      { name: 'Spoiler ayakları', x0: 2, x1: 7, y0: 5, y1: 5, z0: 1, z1: 1, colorId: 'anthracite', operation: 'add' },
      { name: 'Spoiler kanadı', x0: 1, x1: 8, y0: 6, y1: 6, z0: 1, z1: 2, colorId: primary, operation: 'add' },
    ],
    details: [
      { name: 'Sol far', x: 2, y: 3, z: 13, colorId: 'yellow' },
      { name: 'Sağ far', x: 7, y: 3, z: 13, colorId: 'yellow' },
      { name: 'Sol stop', x: 2, y: 3, z: 1, colorId: 'red' },
      { name: 'Sağ stop', x: 7, y: 3, z: 1, colorId: 'red' },
    ],
  };
}

function buildHeartRecipe(primary: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: '3B Sergi Kalbi',
    description: 'Stand üzerinde yükselen, katmanlı kademeli 3B brick kalp heykeli.',
    style,
    scale,
    parts: [
      { name: 'Stand tabanı', x0: 3, x1: 8, y0: 0, y1: 0, z0: 2, z1: 6, colorId: 'anthracite', operation: 'add' },
      { name: 'Stand boynu', x0: 5, x1: 6, y0: 1, y1: 2, z0: 3, z1: 5, colorId: 'light_gray', operation: 'add' },
      { name: 'Kalp alt uç', x0: 5, x1: 6, y0: 3, y1: 4, z0: 3, z1: 5, colorId: primary, operation: 'add' },
      { name: 'Kalp alt genişleme', x0: 4, x1: 7, y0: 5, y1: 6, z0: 2, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Kalp orta gövde', x0: 2, x1: 9, y0: 7, y1: 9, z0: 2, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Kalp üst geniş', x0: 1, x1: 10, y0: 9, y1: 11, z0: 2, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Sol tepe lob', x0: 2, x1: 4, y0: 12, y1: 13, z0: 2, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Sağ tepe lob', x0: 7, x1: 9, y0: 12, y1: 13, z0: 2, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Orta çentik', x0: 5, x1: 6, y0: 11, y1: 11, z0: 2, z1: 6, colorId: primary, operation: 'carve' },
      { name: 'Ön parlaklık', x0: 3, x1: 4, y0: 10, y1: 11, z0: 6, z1: 6, colorId: accent, operation: 'add' },
    ],
    details: [
      { name: 'Işık noktası', x: 3, y: 12, z: 6, colorId: 'white' },
    ],
  };
}

function buildSnowmanRecipe(accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Şapkalı Kardan Adam',
    description: 'Üç katmanlı kar küresi gövdeli, havuç burunlu, atkılı ve silindir şapkalı 3B kardan adam.',
    style,
    scale,
    parts: [
      { name: 'Alt kar küresi', x0: 2, x1: 9, y0: 0, y1: 4, z0: 2, z1: 9, colorId: 'white', operation: 'add' },
      { name: 'Orta kar küresi', x0: 3, x1: 8, y0: 5, y1: 8, z0: 3, z1: 8, colorId: 'white', operation: 'add' },
      { name: 'Sol dal kol', x0: 1, x1: 2, y0: 7, y1: 7, z0: 5, z1: 6, colorId: 'brown', operation: 'add' },
      { name: 'Sağ dal kol', x0: 9, x1: 10, y0: 7, y1: 7, z0: 5, z1: 6, colorId: 'brown', operation: 'add' },
      { name: 'Atkı', x0: 3, x1: 8, y0: 9, y1: 9, z0: 3, z1: 9, colorId: accent, operation: 'add' },
      { name: 'Atkı ucu', x0: 7, x1: 8, y0: 6, y1: 8, z0: 9, z1: 9, colorId: accent, operation: 'add' },
      { name: 'Kafa', x0: 3, x1: 8, y0: 10, y1: 13, z0: 3, z1: 8, colorId: 'white', operation: 'add' },
      { name: 'Havuç burun', x0: 5, x1: 6, y0: 11, y1: 11, z0: 9, z1: 10, colorId: 'orange', operation: 'add' },
      { name: 'Şapka kenarı', x0: 2, x1: 9, y0: 14, y1: 14, z0: 2, z1: 9, colorId: 'anthracite', operation: 'add' },
      { name: 'Şapka bandı', x0: 3, x1: 8, y0: 15, y1: 15, z0: 3, z1: 8, colorId: accent, operation: 'add' },
      { name: 'Şapka tepe', x0: 3, x1: 8, y0: 16, y1: 17, z0: 3, z1: 8, colorId: 'anthracite', operation: 'add' },
    ],
    details: [
      { name: 'Sol göz', x: 4, y: 12, z: 8, colorId: 'black' },
      { name: 'Sağ göz', x: 7, y: 12, z: 8, colorId: 'black' },
      { name: 'Üst düğme', x: 5, y: 7, z: 8, colorId: 'black' },
      { name: 'Alt düğme', x: 5, y: 5, z: 8, colorId: 'black' },
    ],
  };
}

function buildTreeRecipe(primary: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Katmanlı Brick Çam Ağacı',
    description: 'Ahşap gövdeli, kademeli yeşil dallı ve yıldız tepeli 3B brick ağaç.',
    style,
    scale,
    parts: [
      { name: 'Çimen taban', x0: 2, x1: 9, y0: 0, y1: 0, z0: 2, z1: 9, colorId: 'lime', operation: 'add' },
      { name: 'Ağaç gövdesi', x0: 5, x1: 6, y0: 1, y1: 4, z0: 5, z1: 6, colorId: 'brown', operation: 'add' },
      { name: 'Alt yaprak katmanı', x0: 1, x1: 10, y0: 4, y1: 6, z0: 1, z1: 10, colorId: 'dark_green', operation: 'add' },
      { name: 'Orta yaprak katmanı', x0: 2, x1: 9, y0: 7, y1: 9, z0: 2, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Üst yaprak katmanı', x0: 3, x1: 8, y0: 10, y1: 12, z0: 3, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Tepe yaprak', x0: 4, x1: 7, y0: 13, y1: 14, z0: 4, z1: 7, colorId: 'lime', operation: 'add' },
      { name: 'Yıldız tepe', x0: 5, x1: 6, y0: 15, y1: 16, z0: 5, z1: 6, colorId: 'yellow', operation: 'add' },
    ],
    details: [
      { name: 'Süs 1', x: 3, y: 5, z: 10, colorId: accent },
      { name: 'Süs 2', x: 8, y: 5, z: 10, colorId: 'yellow' },
      { name: 'Süs 3', x: 4, y: 8, z: 9, colorId: 'yellow' },
      { name: 'Süs 4', x: 7, y: 11, z: 8, colorId: accent },
    ],
  };
}

function buildCastleRecipe(primary: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Minik Brick Kale',
    description: 'Kemerli ahşap kapılı, mazgallı burçlu ve bayraklı 3B kale kulesi.',
    style,
    scale,
    parts: [
      { name: 'Taş zemin', x0: 1, x1: 10, y0: 0, y1: 0, z0: 1, z1: 10, colorId: 'green', operation: 'add' },
      { name: 'Ana kale duvarı', x0: 2, x1: 9, y0: 1, y1: 8, z0: 2, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Ahşap kale kapısı', x0: 5, x1: 6, y0: 1, y1: 4, z0: 9, z1: 9, colorId: 'brown', operation: 'add' },
      { name: 'Üst sur çıkıntısı', x0: 1, x1: 10, y0: 9, y1: 10, z0: 1, z1: 10, colorId: 'dark_gray', operation: 'add' },
      { name: 'Sol ön mazgal', x0: 1, x1: 2, y0: 11, y1: 12, z0: 9, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Sağ ön mazgal', x0: 9, x1: 10, y0: 11, y1: 12, z0: 9, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Sol arka mazgal', x0: 1, x1: 2, y0: 11, y1: 12, z0: 1, z1: 2, colorId: primary, operation: 'add' },
      { name: 'Sağ arka mazgal', x0: 9, x1: 10, y0: 11, y1: 12, z0: 1, z1: 2, colorId: primary, operation: 'add' },
      { name: 'İç merkez kule', x0: 4, x1: 7, y0: 11, y1: 14, z0: 4, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Kule çatısı', x0: 4, x1: 7, y0: 15, y1: 16, z0: 4, z1: 7, colorId: accent, operation: 'add' },
      { name: 'Bayrak direği', x0: 5, x1: 5, y0: 17, y1: 18, z0: 5, z1: 5, colorId: 'anthracite', operation: 'add' },
      { name: 'Bayrak', x0: 6, x1: 7, y0: 18, y1: 18, z0: 5, z1: 5, colorId: accent, operation: 'add' },
    ],
    details: [
      { name: 'Sol meşale', x: 3, y: 5, z: 9, colorId: 'orange' },
      { name: 'Sağ meşale', x: 8, y: 5, z: 9, colorId: 'orange' },
      { name: 'Kule penceresi', x: 5, y: 12, z: 7, colorId: 'yellow' },
    ],
  };
}

function buildSteveRecipe(primary: string, secondary: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Kılıçlı Blok Kahraman (Steve)',
    description: 'Cam göbeği tişörtlü, çivit mavi pantolonlu, beyaz-mor gözlü ve ince piksel kılıçlı 3B kübik kahraman.',
    style,
    scale,
    parts: [
      // Ayakkabılar & Bacaklar (sağlam taban)
      { name: 'Sol ayakkabı', x0: 5, x1: 7, y0: 0, y1: 0, z0: 3, z1: 6, colorId: 'anthracite', operation: 'add' },
      { name: 'Sağ ayakkabı', x0: 8, x1: 10, y0: 0, y1: 0, z0: 3, z1: 6, colorId: 'anthracite', operation: 'add' },
      { name: 'Sol bacak', x0: 5, x1: 7, y0: 1, y1: 5, z0: 3, z1: 6, colorId: secondary, operation: 'add' },
      { name: 'Sağ bacak', x0: 8, x1: 10, y0: 1, y1: 5, z0: 3, z1: 6, colorId: secondary, operation: 'add' },
      // Gövde (Cam göbeği tişört)
      { name: 'Gövde tişört', x0: 5, x1: 10, y0: 6, y1: 11, z0: 3, z1: 6, colorId: primary, operation: 'add' },
      // Kollar
      { name: 'Sol kol üst', x0: 3, x1: 4, y0: 9, y1: 11, z0: 3, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Sol kol alt', x0: 3, x1: 4, y0: 6, y1: 8, z0: 3, z1: 6, colorId: 'light_brown', operation: 'add' },
      { name: 'Sağ kol üst', x0: 11, x1: 12, y0: 9, y1: 11, z0: 3, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Sağ kol alt', x0: 11, x1: 12, y0: 6, y1: 8, z0: 3, z1: 6, colorId: 'light_brown', operation: 'add' },
      // İnce 2B/3B Piksel Kılıç (sol elde, ince 1-2 stud kalınlıkta)
      { name: 'Kılıç kabza', x0: 2, x1: 3, y0: 6, y1: 7, z0: 5, z1: 6, colorId: 'black', operation: 'add' },
      { name: 'Kılıç koruma', x0: 2, x1: 2, y0: 5, y1: 8, z0: 5, z1: 6, colorId: 'black', operation: 'add' },
      { name: 'Kılıç namlu', x0: 0, x1: 1, y0: 5, y1: 7, z0: 5, z1: 5, colorId: 'light_gray', operation: 'add' },
      // Kafa
      { name: 'Kafa', x0: 5, x1: 10, y0: 12, y1: 17, z0: 2, z1: 7, colorId: 'light_brown', operation: 'add' },
      { name: 'Saç üst', x0: 5, x1: 10, y0: 16, y1: 17, z0: 2, z1: 7, colorId: 'dark_brown', operation: 'add' },
      { name: 'Saç arka', x0: 5, x1: 10, y0: 13, y1: 16, z0: 2, z1: 4, colorId: 'dark_brown', operation: 'add' },
      { name: 'Sakal / ağız', x0: 6, x1: 9, y0: 12, y1: 12, z0: 7, z1: 7, colorId: 'brown', operation: 'add' },
    ],
    details: [
      { name: 'Sol göz akı', x: 5, y: 14, z: 7, colorId: 'white' },
      { name: 'Sol göz bebeği', x: 6, y: 14, z: 7, colorId: secondary },
      { name: 'Sağ göz bebeği', x: 9, y: 14, z: 7, colorId: secondary },
      { name: 'Sağ göz akı', x: 10, y: 14, z: 7, colorId: 'white' },
      { name: 'Burun', x: 7, y: 13, z: 7, colorId: 'brown' },
      { name: 'Burun sağ', x: 8, y: 13, z: 7, colorId: 'brown' },
      { name: 'Sol favori', x: 5, y: 15, z: 7, colorId: 'dark_brown' },
      { name: 'Sağ favori', x: 10, y: 15, z: 7, colorId: 'dark_brown' },
    ],
  };
}

function buildDragonRecipe(primary: string, secondary: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Minik Ateş Ejderhası',
    description: 'Kanatlı, boynuzlu, uzun kuyruklu ve karın zırhlı 3B brick ejderha figürü.',
    style,
    scale,
    parts: [
      { name: 'Sol pençe', x0: 2, x1: 3, y0: 0, y1: 1, z0: 4, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Sağ pençe', x0: 6, x1: 7, y0: 0, y1: 1, z0: 4, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Gövde', x0: 2, x1: 7, y0: 2, y1: 7, z0: 3, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Karın zırhı', x0: 3, x1: 6, y0: 2, y1: 6, z0: 8, z1: 8, colorId: secondary, operation: 'add' },
      { name: 'Kuyruk', x0: 4, x1: 5, y0: 2, y1: 4, z0: 0, z1: 2, colorId: primary, operation: 'add' },
      { name: 'Sol kanat', x0: 0, x1: 1, y0: 4, y1: 9, z0: 3, z1: 5, colorId: accent, operation: 'add' },
      { name: 'Sağ kanat', x0: 8, x1: 9, y0: 4, y1: 9, z0: 3, z1: 5, colorId: accent, operation: 'add' },
      { name: 'Kafa', x0: 2, x1: 7, y0: 8, y1: 12, z0: 4, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Burun', x0: 3, x1: 6, y0: 8, y1: 10, z0: 10, z1: 11, colorId: primary, operation: 'add' },
      { name: 'Sol boynuz', x0: 2, x1: 2, y0: 13, y1: 14, z0: 4, z1: 5, colorId: secondary, operation: 'add' },
      { name: 'Sağ boynuz', x0: 7, x1: 7, y0: 13, y1: 14, z0: 4, z1: 5, colorId: secondary, operation: 'add' },
    ],
    details: [
      { name: 'Sol göz', x: 3, y: 11, z: 9, colorId: 'yellow' },
      { name: 'Sağ göz', x: 6, y: 11, z: 9, colorId: 'yellow' },
      { name: 'Ateş nefesi sol', x: 4, y: 9, z: 11, colorId: 'orange' },
      { name: 'Ateş nefesi sağ', x: 5, y: 9, z: 11, colorId: 'orange' },
    ],
  };
}

function buildHeartMugRecipe(
  primary: string,
  accent: string,
  withHeart: boolean,
  style: DesignStyle,
  scale: ScalePreset,
): ModelRecipe {
  const parts: BrickPrimitive[] = [
    // Yuvarlatılmış 8-kenarlı kupa tabanı ve gövdesi
    { name: 'Kupa tabanı', x0: 2, x1: 9, y0: 0, y1: 1, z0: 2, z1: 9, colorId: primary, operation: 'add' },
    { name: 'Kupa gövdesi', x0: 1, x1: 10, y0: 1, y1: 10, z0: 2, z1: 9, colorId: primary, operation: 'add' },
    { name: 'Kupa ön-arka hacim', x0: 2, x1: 9, y0: 1, y1: 10, z0: 1, z1: 10, colorId: primary, operation: 'add' },
    // İçi oyulmuş gerçek kupa boşluğu ve sıcak kahve katmanı
    { name: 'İç kupa boşluğu', x0: 3, x1: 8, y0: 3, y1: 10, z0: 3, z1: 8, colorId: primary, operation: 'carve' },
    { name: 'Kahve / kakao yüzeyi', x0: 3, x1: 8, y0: 7, y1: 7, z0: 3, z1: 8, colorId: 'dark_brown', operation: 'add' },
    // Sağ yanda (+X) sağlam C-şekilli kupa kulpu
    { name: 'Kulp üst bağlantı', x0: 11, x1: 13, y0: 8, y1: 9, z0: 5, z1: 6, colorId: primary, operation: 'add' },
    { name: 'Kulp dikey gövde', x0: 13, x1: 14, y0: 3, y1: 8, z0: 5, z1: 6, colorId: primary, operation: 'add' },
    { name: 'Kulp alt bağlantı', x0: 11, x1: 13, y0: 2, y1: 3, z0: 5, z1: 6, colorId: primary, operation: 'add' },
    // Üst kenar şeridi
    { name: 'Ağız şeridi ön', x0: 2, x1: 9, y0: 10, y1: 10, z0: 10, z1: 10, colorId: accent, operation: 'add' },
    { name: 'Ağız şeridi arka', x0: 2, x1: 9, y0: 10, y1: 10, z0: 1, z1: 1, colorId: accent, operation: 'add' },
  ];

  const details: DetailPoint[] = [];
  if (withHeart) {
    // Ön (+Z=10) yüzde belirgin piksel kalp motifi
    const heartCoords: Array<[number, number]> = [
      [4, 7], [7, 7],
      [3, 6], [4, 6], [5, 6], [6, 6], [7, 6], [8, 6],
      [3, 5], [4, 5], [5, 5], [6, 5], [7, 5], [8, 5],
      [4, 4], [5, 4], [6, 4], [7, 4],
      [5, 3], [6, 3],
    ];
    for (const [hx, hy] of heartCoords) {
      details.push({ name: 'Kalp motifi', x: hx, y: hy, z: 10, colorId: accent });
    }
    details.push({ name: 'Kalp parıltısı', x: 4, y: 6, z: 10, colorId: 'pink' });
  } else {
    for (let x = 2; x <= 9; x++) {
      details.push({ name: 'Kupa şeridi', x, y: 5, z: 10, colorId: accent });
    }
  }

  return {
    title: withHeart ? 'Kalpli 3B Brick Kupa' : '3B Brick Kahve Kupası',
    description: withHeart
      ? 'İçi oyulmuş hazneli, C-kulplu ve ön yüzünde kabartmalı kalp motifli 3B brick kupa.'
      : 'İçi oyulmuş hazneli, ergonomik C-kulplu ve şeritli 3B brick kupa.',
    style,
    scale,
    parts,
    details,
  };
}

function buildZombieRecipe(primary: string, shirt: string, pants: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Kübik Blok Zombi',
    description: 'Yeşil tenli, ileri uzatılmış kollu, turkuaz tişörtlü ve koyu gözlü 3B kübik zombi figürü.',
    style,
    scale,
    parts: [
      // Ayakkabılar ve bacaklar
      { name: 'Sol bot', x0: 3, x1: 5, y0: 0, y1: 0, z0: 3, z1: 6, colorId: 'anthracite', operation: 'add' },
      { name: 'Sağ bot', x0: 6, x1: 8, y0: 0, y1: 0, z0: 3, z1: 6, colorId: 'anthracite', operation: 'add' },
      { name: 'Sol bacak', x0: 3, x1: 5, y0: 1, y1: 5, z0: 3, z1: 6, colorId: pants, operation: 'add' },
      { name: 'Sağ bacak', x0: 6, x1: 8, y0: 1, y1: 5, z0: 3, z1: 6, colorId: pants, operation: 'add' },
      // Yırtık gövde tişörtü
      { name: 'Gövde tişört', x0: 3, x1: 8, y0: 6, y1: 11, z0: 3, z1: 6, colorId: shirt, operation: 'add' },
      // Klasik ileri uzatılmış (+Z) zombi kolları
      { name: 'Sol omuz', x0: 1, x1: 2, y0: 9, y1: 11, z0: 4, z1: 7, colorId: shirt, operation: 'add' },
      { name: 'Sol ön kol', x0: 1, x1: 2, y0: 9, y1: 10, z0: 8, z1: 11, colorId: primary, operation: 'add' },
      { name: 'Sağ omuz', x0: 9, x1: 10, y0: 9, y1: 11, z0: 4, z1: 7, colorId: shirt, operation: 'add' },
      { name: 'Sağ ön kol', x0: 9, x1: 10, y0: 9, y1: 10, z0: 8, z1: 11, colorId: primary, operation: 'add' },
      // Kafa
      { name: 'Zombi kafası', x0: 3, x1: 8, y0: 12, y1: 17, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Koyu saç tepe', x0: 3, x1: 8, y0: 16, y1: 17, z0: 2, z1: 7, colorId: 'dark_green', operation: 'add' },
      { name: 'Saç arka', x0: 3, x1: 8, y0: 14, y1: 16, z0: 2, z1: 4, colorId: 'dark_green', operation: 'add' },
    ],
    details: [
      { name: 'Sol göz 1', x: 3, y: 14, z: 7, colorId: 'black' },
      { name: 'Sol göz 2', x: 4, y: 14, z: 7, colorId: 'black' },
      { name: 'Sağ göz 1', x: 7, y: 14, z: 7, colorId: 'black' },
      { name: 'Sağ göz 2', x: 8, y: 14, z: 7, colorId: 'black' },
      { name: 'Burun', x: 5, y: 13, z: 7, colorId: 'dark_green' },
      { name: 'Burun sağ', x: 6, y: 13, z: 7, colorId: 'dark_green' },
      { name: 'Ağız sol', x: 4, y: 12, z: 7, colorId: 'dark_green' },
      { name: 'Ağız orta', x: 5, y: 12, z: 7, colorId: 'black' },
      { name: 'Ağız orta 2', x: 6, y: 12, z: 7, colorId: 'black' },
      { name: 'Ağız sağ', x: 7, y: 12, z: 7, colorId: 'dark_green' },
      { name: 'Tişört yırtığı', x: 4, y: 7, z: 6, colorId: primary },
      { name: 'Tişört yırtığı 2', x: 7, y: 8, z: 6, colorId: primary },
    ],
  };
}

function buildGhostRecipe(primary: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Sevimli Brick Hayalet',
    description: 'Dalgalı etek tabanlı, yuvarlatılmış tepe kubbeli ve pembe yanaklı sevimli 3B hayalet.',
    style,
    scale,
    parts: [
      // Dalgalı ama dengeli taban uçları
      { name: 'Taban sol uç', x0: 2, x1: 3, y0: 0, y1: 1, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Taban orta uç', x0: 5, x1: 6, y0: 0, y1: 1, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Taban sağ uç', x0: 8, x1: 9, y0: 0, y1: 1, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      // Ana hayalet gövdesi
      { name: 'Gövde', x0: 2, x1: 9, y0: 2, y1: 10, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Üst kubbe', x0: 3, x1: 8, y0: 11, y1: 12, z0: 3, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Tepe', x0: 4, x1: 7, y0: 13, y1: 13, z0: 3, z1: 6, colorId: primary, operation: 'add' },
      // Minik yan kollar
      { name: 'Sol minik kol', x0: 1, x1: 1, y0: 5, y1: 7, z0: 4, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Sağ minik kol', x0: 10, x1: 10, y0: 5, y1: 7, z0: 4, z1: 6, colorId: primary, operation: 'add' },
    ],
    details: [
      { name: 'Sol göz alt', x: 3, y: 8, z: 7, colorId: 'black' },
      { name: 'Sol göz üst', x: 3, y: 9, z: 7, colorId: 'black' },
      { name: 'Sağ göz alt', x: 8, y: 8, z: 7, colorId: 'black' },
      { name: 'Sağ göz üst', x: 8, y: 9, z: 7, colorId: 'black' },
      { name: 'Sol yanak', x: 2, y: 7, z: 7, colorId: accent },
      { name: 'Sağ yanak', x: 9, y: 7, z: 7, colorId: accent },
      { name: 'Ağız sol', x: 5, y: 7, z: 7, colorId: 'black' },
      { name: 'Ağız sağ', x: 6, y: 7, z: 7, colorId: 'black' },
    ],
  };
}

function buildDuckRecipe(primary: string, billColor: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Sarı 3B Brick Ördek',
    description: 'Turuncu gagalı, kabartma kanatlı ve dik kuyruklu klasik 3B brick ördek figürü.',
    style,
    scale,
    parts: [
      { name: 'Alt taban', x0: 2, x1: 7, y0: 0, y1: 0, z0: 2, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Ana gövde', x0: 2, x1: 7, y0: 1, y1: 5, z0: 1, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Sol kanat', x0: 1, x1: 1, y0: 2, y1: 4, z0: 3, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Sağ kanat', x0: 8, x1: 8, y0: 2, y1: 4, z0: 3, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Kuyruk çıkıntısı', x0: 3, x1: 6, y0: 5, y1: 7, z0: 1, z1: 2, colorId: primary, operation: 'add' },
      { name: 'Kafa', x0: 2, x1: 7, y0: 6, y1: 10, z0: 6, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Tepe tüyü', x0: 4, x1: 5, y0: 11, y1: 11, z0: 7, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Turuncu gaga', x0: 3, x1: 6, y0: 7, y1: 8, z0: 11, z1: 12, colorId: billColor, operation: 'add' },
    ],
    details: [
      { name: 'Sol göz', x: 3, y: 9, z: 10, colorId: 'black' },
      { name: 'Sağ göz', x: 6, y: 9, z: 10, colorId: 'black' },
      { name: 'Sol göz parıltı', x: 3, y: 10, z: 10, colorId: 'white' },
      { name: 'Sağ göz parıltı', x: 6, y: 10, z: 10, colorId: 'white' },
    ],
  };
}

function buildBearRecipe(primary: string, muzzle: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Oturan 3B Brick Ayıcık',
    description: 'Yuvarlak kulaklı, açık renk göbekli ve oturan patili sevimli 3B brick ayıcık.',
    style,
    scale,
    parts: [
      { name: 'Sol ön pati', x0: 1, x1: 3, y0: 0, y1: 2, z0: 7, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Sağ ön pati', x0: 6, x1: 8, y0: 0, y1: 2, z0: 7, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Gövde', x0: 2, x1: 7, y0: 0, y1: 6, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Göbek yaması', x0: 3, x1: 6, y0: 1, y1: 5, z0: 7, z1: 7, colorId: muzzle, operation: 'add' },
      { name: 'Sol kol', x0: 1, x1: 1, y0: 3, y1: 6, z0: 4, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Sağ kol', x0: 8, x1: 8, y0: 3, y1: 6, z0: 4, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Papyon', x0: 3, x1: 6, y0: 6, y1: 6, z0: 8, z1: 8, colorId: accent, operation: 'add' },
      { name: 'Kafa', x0: 2, x1: 7, y0: 7, y1: 12, z0: 2, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Ağızlık', x0: 3, x1: 6, y0: 7, y1: 9, z0: 9, z1: 9, colorId: muzzle, operation: 'add' },
      { name: 'Sol kulak', x0: 1, x1: 2, y0: 12, y1: 13, z0: 4, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Sağ kulak', x0: 7, x1: 8, y0: 12, y1: 13, z0: 4, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Minik kuyruk', x0: 4, x1: 5, y0: 1, y1: 2, z0: 1, z1: 1, colorId: primary, operation: 'add' },
    ],
    details: [
      { name: 'Sol göz', x: 3, y: 10, z: 8, colorId: 'black' },
      { name: 'Sağ göz', x: 6, y: 10, z: 8, colorId: 'black' },
      { name: 'Burun sol', x: 4, y: 9, z: 9, colorId: 'black' },
      { name: 'Burun sağ', x: 5, y: 9, z: 9, colorId: 'black' },
      { name: 'Sol pati yastığı', x: 2, y: 1, z: 9, colorId: muzzle },
      { name: 'Sağ pati yastığı', x: 7, y: 1, z: 9, colorId: muzzle },
    ],
  };
}

function buildHouseRecipe(wallColor: string, roofColor: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Bahçeli 3B Brick Ev',
    description: 'Eğimli çatılı, bacalı, pencereli ve ahşap kapılı sevimli 3B brick ev maketi.',
    style,
    scale,
    parts: [
      { name: 'Bahçe zemini', x0: 0, x1: 11, y0: 0, y1: 0, z0: 0, z1: 10, colorId: 'green', operation: 'add' },
      { name: 'Giriş yolu', x0: 5, x1: 6, y0: 0, y1: 0, z0: 8, z1: 10, colorId: 'light_gray', operation: 'add' },
      { name: 'Ana duvarlar', x0: 1, x1: 10, y0: 1, y1: 7, z0: 1, z1: 8, colorId: wallColor, operation: 'add' },
      { name: 'Ahşap kapı', x0: 5, x1: 6, y0: 1, y1: 4, z0: 8, z1: 8, colorId: 'brown', operation: 'add' },
      { name: 'Çatı katman 1', x0: 0, x1: 11, y0: 8, y1: 8, z0: 0, z1: 9, colorId: roofColor, operation: 'add' },
      { name: 'Çatı katman 2', x0: 1, x1: 10, y0: 9, y1: 9, z0: 1, z1: 8, colorId: roofColor, operation: 'add' },
      { name: 'Çatı katman 3', x0: 2, x1: 9, y0: 10, y1: 10, z0: 2, z1: 7, colorId: roofColor, operation: 'add' },
      { name: 'Çatı mahya', x0: 3, x1: 8, y0: 11, y1: 11, z0: 3, z1: 6, colorId: roofColor, operation: 'add' },
      { name: 'Baca', x0: 8, x1: 9, y0: 10, y1: 13, z0: 2, z1: 3, colorId: 'anthracite', operation: 'add' },
    ],
    details: [
      { name: 'Sol pencere 1', x: 2, y: 3, z: 8, colorId: 'sky_blue' },
      { name: 'Sol pencere 2', x: 3, y: 3, z: 8, colorId: 'sky_blue' },
      { name: 'Sol pencere 3', x: 2, y: 4, z: 8, colorId: 'sky_blue' },
      { name: 'Sol pencere 4', x: 3, y: 4, z: 8, colorId: 'sky_blue' },
      { name: 'Sağ pencere 1', x: 8, y: 3, z: 8, colorId: 'sky_blue' },
      { name: 'Sağ pencere 2', x: 9, y: 3, z: 8, colorId: 'sky_blue' },
      { name: 'Sağ pencere 3', x: 8, y: 4, z: 8, colorId: 'sky_blue' },
      { name: 'Sağ pencere 4', x: 9, y: 4, z: 8, colorId: 'sky_blue' },
      { name: 'Kapı kolu', x: 6, y: 2, z: 8, colorId: 'gold' },
    ],
  };
}

function buildSwordRecipe(bladeColor: string, hiltColor: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Sergi Standlı 3B Piksel Kılıç',
    description: 'Sağlam kaide üzerinde dik duran, kabzalı ve parlak namlulu 3B brick piksel kılıç.',
    style,
    scale,
    parts: [
      { name: 'Sergi kaidesi', x0: 2, x1: 9, y0: 0, y1: 0, z0: 1, z1: 5, colorId: 'anthracite', operation: 'add' },
      { name: 'Kabza topuzu', x0: 5, x1: 6, y0: 1, y1: 2, z0: 2, z1: 4, colorId: 'gold', operation: 'add' },
      { name: 'Kabza tutamağı', x0: 5, x1: 6, y0: 3, y1: 5, z0: 2, z1: 4, colorId: hiltColor, operation: 'add' },
      { name: 'Koruma siperi', x0: 2, x1: 9, y0: 6, y1: 7, z0: 2, z1: 4, colorId: 'gold', operation: 'add' },
      { name: 'Namlu dış kenar', x0: 4, x1: 7, y0: 8, y1: 15, z0: 2, z1: 4, colorId: bladeColor, operation: 'add' },
      { name: 'Namlu orta damar', x0: 5, x1: 6, y0: 8, y1: 16, z0: 2, z1: 4, colorId: 'white', operation: 'add' },
      { name: 'Kılıç ucu', x0: 5, x1: 6, y0: 16, y1: 17, z0: 3, z1: 3, colorId: bladeColor, operation: 'add' },
    ],
    details: [
      { name: 'Siper mücevheri', x: 5, y: 6, z: 4, colorId: 'red' },
      { name: 'Siper mücevheri 2', x: 6, y: 6, z: 4, colorId: 'red' },
    ],
  };
}

function buildAirplaneRecipe(primary: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: '3B Brick Yolcu & Akrobasi Uçağı',
    description: 'Geniş kanatlı, kokpit camlı, dikey kuyruklu ve iniş takımlı 3B brick uçak maketi.',
    style,
    scale,
    parts: [
      { name: 'İniş tekerleri ön', x0: 6, x1: 7, y0: 0, y1: 1, z0: 11, z1: 12, colorId: 'anthracite', operation: 'add' },
      { name: 'İniş tekerleri arka sol', x0: 4, x1: 5, y0: 0, y1: 1, z0: 6, z1: 7, colorId: 'anthracite', operation: 'add' },
      { name: 'İniş tekerleri arka sağ', x0: 8, x1: 9, y0: 0, y1: 1, z0: 6, z1: 7, colorId: 'anthracite', operation: 'add' },
      { name: 'Ana gövde', x0: 5, x1: 8, y0: 2, y1: 5, z0: 2, z1: 13, colorId: primary, operation: 'add' },
      { name: 'Burun konisi', x0: 6, x1: 7, y0: 2, y1: 4, z0: 14, z1: 15, colorId: accent, operation: 'add' },
      { name: 'Kokpit camı', x0: 6, x1: 7, y0: 4, y1: 5, z0: 11, z1: 13, colorId: 'cyan', operation: 'add' },
      { name: 'Gövde şeridi', x0: 5, x1: 8, y0: 3, y1: 3, z0: 2, z1: 13, colorId: accent, operation: 'add' },
      { name: 'Sol ana kanat', x0: 0, x1: 4, y0: 2, y1: 3, z0: 6, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Sağ ana kanat', x0: 9, x1: 13, y0: 2, y1: 3, z0: 6, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Sol motor', x0: 2, x1: 3, y0: 1, y1: 2, z0: 8, z1: 10, colorId: 'anthracite', operation: 'add' },
      { name: 'Sağ motor', x0: 10, x1: 11, y0: 1, y1: 2, z0: 8, z1: 10, colorId: 'anthracite', operation: 'add' },
      { name: 'Kuyruk yatay kanat', x0: 3, x1: 10, y0: 4, y1: 4, z0: 1, z1: 3, colorId: primary, operation: 'add' },
      { name: 'Kuyruk dikey yüzgeç', x0: 6, x1: 7, y0: 5, y1: 9, z0: 1, z1: 4, colorId: accent, operation: 'add' },
    ],
    details: [
      { name: 'Sol kanat ışığı', x: 0, y: 3, z: 10, colorId: 'red' },
      { name: 'Sağ kanat ışığı', x: 13, y: 3, z: 10, colorId: 'green' },
      { name: 'Pencere 1', x: 5, y: 4, z: 9, colorId: 'sky_blue' },
      { name: 'Pencere 2', x: 5, y: 4, z: 7, colorId: 'sky_blue' },
      { name: 'Pencere 3', x: 8, y: 4, z: 9, colorId: 'sky_blue' },
      { name: 'Pencere 4', x: 8, y: 4, z: 7, colorId: 'sky_blue' },
    ],
  };
}

function buildShipRecipe(hullColor: string, sailColor: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Yelkenli 3B Brick Gemi',
    description: 'Ahşap gövdeli, yüksek direkli, şişkin yelkenli ve bayraklı 3B brick yelkenli gemi.',
    style,
    scale,
    parts: [
      { name: 'Deniz kaidesi', x0: 1, x1: 10, y0: 0, y1: 0, z0: 0, z1: 13, colorId: 'blue', operation: 'add' },
      { name: 'Alt karina', x0: 3, x1: 8, y0: 1, y1: 2, z0: 2, z1: 11, colorId: hullColor, operation: 'add' },
      { name: 'Üst gövde', x0: 2, x1: 9, y0: 3, y1: 4, z0: 1, z1: 12, colorId: hullColor, operation: 'add' },
      { name: 'Pruva ucu', x0: 4, x1: 7, y0: 3, y1: 4, z0: 13, z1: 13, colorId: accent, operation: 'add' },
      { name: 'Güverte içi', x0: 3, x1: 8, y0: 4, y1: 4, z0: 2, z1: 11, colorId: 'tan', operation: 'add' },
      { name: 'Kıç kamara', x0: 3, x1: 8, y0: 5, y1: 6, z0: 1, z1: 4, colorId: 'dark_brown', operation: 'add' },
      { name: 'Ana direk', x0: 5, x1: 6, y0: 5, y1: 14, z0: 7, z1: 8, colorId: 'dark_brown', operation: 'add' },
      { name: 'Ana yelken', x0: 2, x1: 9, y0: 7, y1: 12, z0: 8, z1: 9, colorId: sailColor, operation: 'add' },
      { name: 'Yelken şeridi', x0: 2, x1: 9, y0: 9, y1: 10, z0: 9, z1: 9, colorId: accent, operation: 'add' },
      { name: 'Tepe bayrağı', x0: 5, x1: 8, y0: 14, y1: 15, z0: 7, z1: 8, colorId: accent, operation: 'add' },
    ],
    details: [
      { name: 'Pruva amblemi', x: 5, y: 4, z: 13, colorId: 'gold' },
      { name: 'Pruva amblemi 2', x: 6, y: 4, z: 13, colorId: 'gold' },
      { name: 'Lumboz 1', x: 2, y: 3, z: 5, colorId: 'yellow' },
      { name: 'Lumboz 2', x: 2, y: 3, z: 9, colorId: 'yellow' },
      { name: 'Lumboz 3', x: 9, y: 3, z: 5, colorId: 'yellow' },
      { name: 'Lumboz 4', x: 9, y: 3, z: 9, colorId: 'yellow' },
    ],
  };
}

function buildCakeRecipe(frosting: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Mumlu 3B Doğum Günü Pastası',
    description: 'İki katlı kremalı, renkli şekerlemeli ve yanan mumlu neşeli 3B brick doğum günü pastası.',
    style,
    scale,
    parts: [
      { name: 'Pasta tabağı', x0: 0, x1: 11, y0: 0, y1: 0, z0: 0, z1: 11, colorId: 'white', operation: 'add' },
      { name: 'Alt kek katı', x0: 1, x1: 10, y0: 1, y1: 4, z0: 1, z1: 10, colorId: 'cream', operation: 'add' },
      { name: 'Alt kat krema şeridi', x0: 1, x1: 10, y0: 4, y1: 5, z0: 1, z1: 10, colorId: frosting, operation: 'add' },
      { name: 'Üst kek katı', x0: 2, x1: 9, y0: 6, y1: 8, z0: 2, z1: 9, colorId: 'cream', operation: 'add' },
      { name: 'Üst kat krema örtüsü', x0: 2, x1: 9, y0: 9, y1: 9, z0: 2, z1: 9, colorId: frosting, operation: 'add' },
      { name: 'Sol mum', x0: 3, x1: 3, y0: 10, y1: 12, z0: 5, z1: 6, colorId: 'sky_blue', operation: 'add' },
      { name: 'Orta mum', x0: 5, x1: 6, y0: 10, y1: 13, z0: 5, z1: 6, colorId: accent, operation: 'add' },
      { name: 'Sağ mum', x0: 8, x1: 8, y0: 10, y1: 12, z0: 5, z1: 6, colorId: 'lime', operation: 'add' },
      { name: 'Sol alev', x0: 3, x1: 3, y0: 13, y1: 13, z0: 5, z1: 6, colorId: 'yellow', operation: 'add' },
      { name: 'Orta alev', x0: 5, x1: 6, y0: 14, y1: 15, z0: 5, z1: 6, colorId: 'orange', operation: 'add' },
      { name: 'Sağ alev', x0: 8, x1: 8, y0: 13, y1: 13, z0: 5, z1: 6, colorId: 'yellow', operation: 'add' },
    ],
    details: [
      { name: 'Şekerleme 1', x: 2, y: 4, z: 10, colorId: 'yellow' },
      { name: 'Şekerleme 2', x: 5, y: 4, z: 10, colorId: 'cyan' },
      { name: 'Şekerleme 3', x: 8, y: 4, z: 10, colorId: accent },
      { name: 'Şekerleme 4', x: 4, y: 9, z: 9, colorId: 'yellow' },
      { name: 'Şekerleme 5', x: 7, y: 9, z: 9, colorId: 'cyan' },
      { name: 'Krema damlası 1', x: 3, y: 3, z: 10, colorId: frosting },
      { name: 'Krema damlası 2', x: 7, y: 3, z: 10, colorId: frosting },
    ],
  };
}

function buildBurgerRecipe(style: DesignStyle, scale: ScalePreset, bunColor = 'orange'): ModelRecipe {
  return {
    title: 'Katmanlı 3B Brick Hamburger',
    description: 'Susamlı ekmek, erimiş peynir, köfte, domates ve marul katmanlı 3B brick burger.',
    style,
    scale,
    parts: [
      { name: 'Alt ekmek', x0: 2, x1: 9, y0: 0, y1: 1, z0: 2, z1: 9, colorId: bunColor === 'orange' ? 'tan' : bunColor, operation: 'add' },
      { name: 'Marul katmanı', x0: 1, x1: 10, y0: 2, y1: 2, z0: 1, z1: 10, colorId: 'lime', operation: 'add' },
      { name: 'Izgara köfte', x0: 1, x1: 10, y0: 3, y1: 4, z0: 1, z1: 10, colorId: 'dark_brown', operation: 'add' },
      { name: 'Cheddar peynir', x0: 1, x1: 10, y0: 5, y1: 5, z0: 1, z1: 10, colorId: 'yellow', operation: 'add' },
      { name: 'Domates dilimi', x0: 2, x1: 9, y0: 6, y1: 6, z0: 2, z1: 9, colorId: 'red', operation: 'add' },
      { name: 'Üst ekmek alt', x0: 1, x1: 10, y0: 7, y1: 8, z0: 1, z1: 10, colorId: bunColor, operation: 'add' },
      { name: 'Üst ekmek kubbe', x0: 2, x1: 9, y0: 9, y1: 9, z0: 2, z1: 9, colorId: bunColor, operation: 'add' },
      { name: 'Üst ekmek tepe', x0: 3, x1: 8, y0: 10, y1: 10, z0: 3, z1: 8, colorId: bunColor, operation: 'add' },
    ],
    details: [
      { name: 'Susam 1', x: 4, y: 10, z: 7, colorId: 'cream' },
      { name: 'Susam 2', x: 7, y: 10, z: 6, colorId: 'cream' },
      { name: 'Susam 3', x: 5, y: 10, z: 4, colorId: 'cream' },
      { name: 'Susam 4', x: 3, y: 9, z: 9, colorId: 'cream' },
      { name: 'Susam 5', x: 8, y: 9, z: 9, colorId: 'cream' },
    ],
  };
}

function buildKnightRecipe(armor: string, plume: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Zırhlı 3B Şövalye',
    description: 'Sorguçlu miğfer, kalkan, omuzluk ve kılıç taşıyan 3B brick şövalye figürü.',
    style,
    scale,
    parts: [
      { name: 'Sol çizme', x0: 3, x1: 4, y0: 0, y1: 2, z0: 3, z1: 6, colorId: 'anthracite', operation: 'add' },
      { name: 'Sağ çizme', x0: 6, x1: 7, y0: 0, y1: 2, z0: 3, z1: 6, colorId: 'anthracite', operation: 'add' },
      { name: 'Zırhlı gövde', x0: 3, x1: 7, y0: 3, y1: 7, z0: 3, z1: 6, colorId: armor, operation: 'add' },
      { name: 'Kemer', x0: 3, x1: 7, y0: 3, y1: 3, z0: 3, z1: 6, colorId: 'brown', operation: 'add' },
      { name: 'Pelerin', x0: 3, x1: 7, y0: 2, y1: 7, z0: 2, z1: 2, colorId: plume, operation: 'add' },
      { name: 'Sol omuzluk/kol', x0: 2, x1: 2, y0: 4, y1: 7, z0: 4, z1: 5, colorId: armor, operation: 'add' },
      { name: 'Kalkan', x0: 0, x1: 1, y0: 3, y1: 7, z0: 4, z1: 6, colorId: plume, operation: 'add' },
      { name: 'Sağ kol', x0: 8, x1: 8, y0: 4, y1: 7, z0: 4, z1: 5, colorId: armor, operation: 'add' },
      { name: 'Kılıç kabzası', x0: 9, x1: 9, y0: 4, y1: 5, z0: 4, z1: 6, colorId: 'gold', operation: 'add' },
      { name: 'Kılıç bıçağı', x0: 9, x1: 9, y0: 6, y1: 12, z0: 5, z1: 5, colorId: 'silver_gray', operation: 'add' },
      { name: 'Miğfer', x0: 3, x1: 7, y0: 8, y1: 12, z0: 3, z1: 7, colorId: armor, operation: 'add' },
      { name: 'Vizör yarığı', x0: 4, x1: 6, y0: 10, y1: 10, z0: 7, z1: 7, colorId: 'black', operation: 'add' },
      { name: 'Sorguç', x0: 5, x1: 5, y0: 13, y1: 14, z0: 2, z1: 7, colorId: plume, operation: 'add' },
    ],
    details: [
      { name: 'Kalkan arması', x: 0, y: 5, z: 5, colorId: 'gold' },
      { name: 'Kemer tokası', x: 5, y: 3, z: 6, colorId: 'gold' },
      { name: 'Göğüs haç/amblem', x: 5, y: 5, z: 6, colorId: plume },
    ],
  };
}

function buildSubmarineRecipe(hull: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: '3B Keşif Denizaltısı',
    description: 'Periskoplu kule, lumboz pencereler ve kuyruk pervaneli kompakt 3B brick denizaltı.',
    style,
    scale,
    parts: [
      { name: 'Alt taban desteği', x0: 2, x1: 9, y0: 0, y1: 0, z0: 3, z1: 6, colorId: 'navy', operation: 'add' },
      { name: 'Ana gövde', x0: 2, x1: 10, y0: 1, y1: 4, z0: 2, z1: 7, colorId: hull, operation: 'add' },
      { name: 'Burun kubbe', x0: 11, x1: 11, y0: 2, y1: 3, z0: 3, z1: 6, colorId: hull, operation: 'add' },
      { name: 'Kuyruk gövde', x0: 1, x1: 1, y0: 2, y1: 3, z0: 3, z1: 6, colorId: hull, operation: 'add' },
      { name: 'Pervane', x0: 0, x1: 0, y0: 1, y1: 4, z0: 4, z1: 5, colorId: accent, operation: 'add' },
      { name: 'Kule', x0: 5, x1: 8, y0: 5, y1: 7, z0: 3, z1: 6, colorId: hull, operation: 'add' },
      { name: 'Kule şeridi', x0: 5, x1: 8, y0: 6, y1: 6, z0: 3, z1: 6, colorId: accent, operation: 'add' },
      { name: 'Periskop direği', x0: 6, x1: 6, y0: 8, y1: 10, z0: 4, z1: 5, colorId: 'anthracite', operation: 'add' },
      { name: 'Periskop ucu', x0: 7, x1: 7, y0: 10, y1: 10, z0: 4, z1: 5, colorId: 'anthracite', operation: 'add' },
      { name: 'Yan kanatçık sol', x0: 5, x1: 7, y0: 2, y1: 2, z0: 1, z1: 1, colorId: accent, operation: 'add' },
      { name: 'Yan kanatçık sağ', x0: 5, x1: 7, y0: 2, y1: 2, z0: 8, z1: 8, colorId: accent, operation: 'add' },
    ],
    details: [
      { name: 'Lumboz ön sol', x: 8, y: 3, z: 7, colorId: 'cyan' },
      { name: 'Lumboz orta sol', x: 5, y: 3, z: 7, colorId: 'cyan' },
      { name: 'Lumboz ön sağ', x: 8, y: 3, z: 2, colorId: 'cyan' },
      { name: 'Lumboz orta sağ', x: 5, y: 3, z: 2, colorId: 'cyan' },
      { name: 'Burun camı', x: 11, y: 3, z: 4, colorId: 'ice_blue' },
    ],
  };
}

function buildLighthouseRecipe(stripe: string, base: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: '3B Deniz Feneri',
    description: 'Kayalık taban, kırmızı-beyaz kule, balkon ve ışıldayan fener odalı 3B brick deniz feneri.',
    style,
    scale,
    parts: [
      { name: 'Kayalık taban', x0: 1, x1: 9, y0: 0, y1: 1, z0: 1, z1: 9, colorId: 'dark_gray', operation: 'add' },
      { name: 'Deniz kenarı', x0: 0, x1: 10, y0: 0, y1: 0, z0: 0, z1: 10, colorId: 'blue', operation: 'add' },
      { name: 'Alt kule', x0: 3, x1: 7, y0: 2, y1: 4, z0: 3, z1: 7, colorId: base, operation: 'add' },
      { name: 'Şerit 1', x0: 3, x1: 7, y0: 5, y1: 6, z0: 3, z1: 7, colorId: stripe, operation: 'add' },
      { name: 'Orta kule', x0: 3, x1: 7, y0: 7, y1: 8, z0: 3, z1: 7, colorId: base, operation: 'add' },
      { name: 'Şerit 2', x0: 3, x1: 7, y0: 9, y1: 10, z0: 3, z1: 7, colorId: stripe, operation: 'add' },
      { name: 'Balkon tablası', x0: 2, x1: 8, y0: 11, y1: 11, z0: 2, z1: 8, colorId: 'anthracite', operation: 'add' },
      { name: 'Fener cam odası', x0: 4, x1: 6, y0: 12, y1: 13, z0: 4, z1: 6, colorId: 'yellow', operation: 'add' },
      { name: 'Kubbe çatı', x0: 3, x1: 7, y0: 14, y1: 14, z0: 3, z1: 7, colorId: stripe, operation: 'add' },
      { name: 'Çatı ucu', x0: 5, x1: 5, y0: 15, y1: 16, z0: 5, z1: 5, colorId: 'anthracite', operation: 'add' },
    ],
    details: [
      { name: 'Giriş kapısı', x: 5, y: 2, z: 7, colorId: 'brown' },
      { name: 'Kapı üstü', x: 5, y: 3, z: 7, colorId: 'brown' },
      { name: 'Pencere 1', x: 5, y: 7, z: 7, colorId: 'black' },
      { name: 'Pencere 2', x: 5, y: 10, z: 7, colorId: 'black' },
    ],
  };
}

function buildTruckRecipe(primary: string, secondary: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: '3B Brick Kamyon',
    description: 'Sağlam tekerlekli, geniş kasalı, camlı kabinli ve farlı 3B brick kamyon.',
    style,
    scale,
    parts: [
      { name: 'Ön sol teker', x0: 1, x1: 2, y0: 0, y1: 1, z0: 8, z1: 9, colorId: 'black', operation: 'add' },
      { name: 'Ön sağ teker', x0: 6, x1: 7, y0: 0, y1: 1, z0: 8, z1: 9, colorId: 'black', operation: 'add' },
      { name: 'Arka sol teker', x0: 1, x1: 2, y0: 0, y1: 1, z0: 2, z1: 3, colorId: 'black', operation: 'add' },
      { name: 'Arka sağ teker', x0: 6, x1: 7, y0: 0, y1: 1, z0: 2, z1: 3, colorId: 'black', operation: 'add' },
      { name: 'Şasi', x0: 2, x1: 6, y0: 1, y1: 1, z0: 1, z1: 10, colorId: 'anthracite', operation: 'add' },
      { name: 'Kasa tabanı', x0: 1, x1: 7, y0: 2, y1: 5, z0: 1, z1: 6, colorId: secondary, operation: 'add' },
      { name: 'Kasa içi oyuk', x0: 2, x1: 6, y0: 3, y1: 5, z0: 2, z1: 5, colorId: secondary, operation: 'carve' },
      { name: 'Kabin alt', x0: 1, x1: 7, y0: 2, y1: 3, z0: 7, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Kabin camı', x0: 1, x1: 7, y0: 4, y1: 5, z0: 7, z1: 9, colorId: 'sky_blue', operation: 'add' },
      { name: 'Kabin tavanı', x0: 1, x1: 7, y0: 6, y1: 6, z0: 7, z1: 9, colorId: primary, operation: 'add' },
    ],
    details: [
      { name: 'Far sol', x: 2, y: 2, z: 10, colorId: 'yellow' },
      { name: 'Far sağ', x: 6, y: 2, z: 10, colorId: 'yellow' },
      { name: 'Izgara', x: 4, y: 2, z: 10, colorId: 'silver_gray' },
      { name: 'Stop sol', x: 2, y: 2, z: 1, colorId: 'red' },
      { name: 'Stop sağ', x: 6, y: 2, z: 1, colorId: 'red' },
    ],
  };
}

function buildFishRecipe(primary: string, secondary: string, isShark: boolean, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: isShark ? '3B Brick Köpekbalığı' : 'Renkli 3B Tropik Balık',
    description: isShark
      ? 'Sivri sırt yüzgeçli, dişli ve güçlü kuyruklu 3B brick köpekbalığı.'
      : 'Dalgalı yüzgeçli, parlak çizgili ve büyük gözlü 3B brick balık figürü.',
    style,
    scale,
    parts: [
      { name: 'Stand tabanı', x0: 3, x1: 7, y0: 0, y1: 0, z0: 4, z1: 6, colorId: 'navy', operation: 'add' },
      { name: 'Stand direği', x0: 5, x1: 5, y0: 1, y1: 2, z0: 5, z1: 5, colorId: 'ice_blue', operation: 'add' },
      { name: 'Ana gövde', x0: 2, x1: 9, y0: 3, y1: 6, z0: 3, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Karın şeridi', x0: 3, x1: 9, y0: 2, y1: 3, z0: 4, z1: 6, colorId: secondary, operation: 'add' },
      { name: 'Sırt yüzgeci', x0: 4, x1: 6, y0: 7, y1: isShark ? 9 : 8, z0: 5, z1: 5, colorId: primary, operation: 'add' },
      { name: 'Kuyruk sapı', x0: 1, x1: 1, y0: 4, y1: 5, z0: 4, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Kuyruk yüzgeci', x0: 0, x1: 0, y0: 2, y1: 7, z0: 5, z1: 5, colorId: isShark ? primary : secondary, operation: 'add' },
      { name: 'Yan yüzgeç sol', x0: 5, x1: 6, y0: 3, y1: 4, z0: 2, z1: 2, colorId: secondary, operation: 'add' },
      { name: 'Yan yüzgeç sağ', x0: 5, x1: 6, y0: 3, y1: 4, z0: 8, z1: 8, colorId: secondary, operation: 'add' },
    ],
    details: [
      { name: 'Sol göz', x: 8, y: 5, z: 7, colorId: 'black' },
      { name: 'Sağ göz', x: 8, y: 5, z: 3, colorId: 'black' },
      { name: 'Ağız', x: 9, y: 4, z: 5, colorId: isShark ? 'white' : 'black' },
    ],
  };
}

function buildWhaleRecipe(primary: string, belly: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: '3B Brick Balina',
    description: 'Su fışkırtan, geniş kuyruk yüzgeçli ve beyaz karınlı sevimli 3B brick balina.',
    style,
    scale,
    parts: [
      { name: 'Alt karın', x0: 2, x1: 9, y0: 0, y1: 1, z0: 3, z1: 7, colorId: belly, operation: 'add' },
      { name: 'Ana gövde', x0: 2, x1: 10, y0: 2, y1: 5, z0: 2, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Kuyruk sapı', x0: 1, x1: 1, y0: 2, y1: 4, z0: 4, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Kuyruk kanat', x0: 0, x1: 0, y0: 4, y1: 5, z0: 2, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Yan yüzgeç sol', x0: 5, x1: 6, y0: 1, y1: 2, z0: 1, z1: 1, colorId: primary, operation: 'add' },
      { name: 'Yan yüzgeç sağ', x0: 5, x1: 6, y0: 1, y1: 2, z0: 9, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Su fışkırtma sapı', x0: 7, x1: 7, y0: 6, y1: 7, z0: 5, z1: 5, colorId: 'ice_blue', operation: 'add' },
      { name: 'Su damlası sol', x0: 6, x1: 6, y0: 8, y1: 8, z0: 4, z1: 4, colorId: 'cyan', operation: 'add' },
      { name: 'Su damlası sağ', x0: 8, x1: 8, y0: 8, y1: 8, z0: 6, z1: 6, colorId: 'cyan', operation: 'add' },
    ],
    details: [
      { name: 'Göz sol', x: 9, y: 3, z: 8, colorId: 'black' },
      { name: 'Göz sağ', x: 9, y: 3, z: 2, colorId: 'black' },
      { name: 'Parıltı sol', x: 9, y: 4, z: 8, colorId: 'white' },
      { name: 'Parıltı sağ', x: 9, y: 4, z: 2, colorId: 'white' },
    ],
  };
}

function buildCameraRecipe(bodyColor: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Retro 3B Fotoğraf Makinesi',
    description: 'Kademeli objektifli, üst vizörlü, flaşlı ve deklanşör düğmeli klasik 3B brick kamera.',
    style,
    scale,
    parts: [
      { name: 'Alt şasi', x0: 1, x1: 12, y0: 0, y1: 1, z0: 2, z1: 6, colorId: 'light_gray', operation: 'add' },
      { name: 'Ana gövde', x0: 1, x1: 12, y0: 2, y1: 6, z0: 2, z1: 6, colorId: bodyColor, operation: 'add' },
      { name: 'Üst kapak', x0: 1, x1: 12, y0: 7, y1: 8, z0: 2, z1: 6, colorId: 'light_gray', operation: 'add' },
      { name: 'Vizör çıkıntısı', x0: 5, x1: 8, y0: 9, y1: 10, z0: 2, z1: 6, colorId: 'anthracite', operation: 'add' },
      { name: 'Deklanşör düğmesi', x0: 2, x1: 3, y0: 9, y1: 9, z0: 4, z1: 5, colorId: accent, operation: 'add' },
      { name: 'Ayar tekeri', x0: 10, x1: 11, y0: 9, y1: 9, z0: 3, z1: 5, colorId: 'anthracite', operation: 'add' },
      { name: 'Objektif dış halka', x0: 4, x1: 9, y0: 2, y1: 7, z0: 7, z1: 8, colorId: 'anthracite', operation: 'add' },
      { name: 'Objektif orta halka', x0: 5, x1: 8, y0: 3, y1: 6, z0: 9, z1: 10, colorId: 'light_gray', operation: 'add' },
      { name: 'Objektif camı', x0: 5, x1: 8, y0: 3, y1: 6, z0: 10, z1: 10, colorId: 'cyan', operation: 'add' },
    ],
    details: [
      { name: 'Flaş penceresi 1', x: 10, y: 7, z: 6, colorId: 'white' },
      { name: 'Flaş penceresi 2', x: 11, y: 7, z: 6, colorId: 'yellow' },
      { name: 'Kayıt ışığı', x: 2, y: 7, z: 6, colorId: accent },
      { name: 'Lens yansıması', x: 6, y: 5, z: 10, colorId: 'white' },
    ],
  };
}

function buildGuitarRecipe(bodyColor: string, accent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Standlı 3B Brick Gitar',
    description: 'Kaide üzerinde dik duran, ses delikli, uzun saplı ve burgulu 3B brick gitar maketi.',
    style,
    scale,
    parts: [
      { name: 'Sergi kaidesi', x0: 2, x1: 9, y0: 0, y1: 0, z0: 1, z1: 5, colorId: 'anthracite', operation: 'add' },
      { name: 'Alt gövde', x0: 2, x1: 9, y0: 1, y1: 4, z0: 2, z1: 4, colorId: bodyColor, operation: 'add' },
      { name: 'Gövde beli', x0: 3, x1: 8, y0: 5, y1: 6, z0: 2, z1: 4, colorId: bodyColor, operation: 'add' },
      { name: 'Üst gövde', x0: 2, x1: 9, y0: 7, y1: 9, z0: 2, z1: 4, colorId: bodyColor, operation: 'add' },
      { name: 'Pickguard', x0: 7, x1: 8, y0: 2, y1: 5, z0: 4, z1: 4, colorId: accent, operation: 'add' },
      { name: 'Gitar sapı', x0: 5, x1: 6, y0: 10, y1: 16, z0: 2, z1: 3, colorId: 'dark_brown', operation: 'add' },
      { name: 'Kafa / burguluk', x0: 4, x1: 7, y0: 17, y1: 19, z0: 2, z1: 3, colorId: bodyColor, operation: 'add' },
    ],
    details: [
      { name: 'Ses deliği 1', x: 5, y: 6, z: 4, colorId: 'black' },
      { name: 'Ses deliği 2', x: 6, y: 6, z: 4, colorId: 'black' },
      { name: 'Ses deliği 3', x: 5, y: 5, z: 4, colorId: 'black' },
      { name: 'Ses deliği 4', x: 6, y: 5, z: 4, colorId: 'black' },
      { name: 'Köprü', x: 5, y: 3, z: 4, colorId: 'dark_brown' },
      { name: 'Köprü 2', x: 6, y: 3, z: 4, colorId: 'dark_brown' },
      { name: 'Burgu sol', x: 4, y: 18, z: 3, colorId: 'gold' },
      { name: 'Burgu sağ', x: 7, y: 18, z: 3, colorId: 'gold' },
    ],
  };
}

function buildButterflyRecipe(wingPrimary: string, wingAccent: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Renkli 3B Brick Kelebek',
    description: 'Kaide üzerinde kanat açmış, simetrik desenli ve antenli 3B brick kelebek heykeli.',
    style,
    scale,
    parts: [
      { name: 'Çiçekli taban', x0: 4, x1: 9, y0: 0, y1: 0, z0: 2, z1: 6, colorId: 'green', operation: 'add' },
      { name: 'Gövde', x0: 6, x1: 7, y0: 1, y1: 9, z0: 3, z1: 5, colorId: 'anthracite', operation: 'add' },
      { name: 'Sol alt kanat', x0: 2, x1: 5, y0: 2, y1: 5, z0: 3, z1: 5, colorId: wingPrimary, operation: 'add' },
      { name: 'Sağ alt kanat', x0: 8, x1: 11, y0: 2, y1: 5, z0: 3, z1: 5, colorId: wingPrimary, operation: 'add' },
      { name: 'Sol üst kanat', x0: 1, x1: 5, y0: 6, y1: 10, z0: 3, z1: 5, colorId: wingPrimary, operation: 'add' },
      { name: 'Sağ üst kanat', x0: 8, x1: 12, y0: 6, y1: 10, z0: 3, z1: 5, colorId: wingPrimary, operation: 'add' },
      { name: 'Sol anten', x0: 5, x1: 5, y0: 10, y1: 11, z0: 4, z1: 5, colorId: 'black', operation: 'add' },
      { name: 'Sağ anten', x0: 8, x1: 8, y0: 10, y1: 11, z0: 4, z1: 5, colorId: 'black', operation: 'add' },
    ],
    details: [
      { name: 'Sol üst benek', x: 3, y: 8, z: 5, colorId: wingAccent },
      { name: 'Sağ üst benek', x: 10, y: 8, z: 5, colorId: wingAccent },
      { name: 'Sol alt benek', x: 3, y: 3, z: 5, colorId: 'white' },
      { name: 'Sağ alt benek', x: 10, y: 3, z: 5, colorId: 'white' },
      { name: 'Sol kenar vurgu', x: 1, y: 9, z: 5, colorId: 'black' },
      { name: 'Sağ kenar vurgu', x: 12, y: 9, z: 5, colorId: 'black' },
    ],
  };
}

function buildFrogRecipe(primary: string, belly: string, style: DesignStyle, scale: ScalePreset): ModelRecipe {
  return {
    title: 'Sevimli 3B Brick Kurbağa',
    description: 'Tepede çıkıntılı büyük gözlü, açık göbekli ve oturan patili 3B brick kurbağa figürü.',
    style,
    scale,
    parts: [
      { name: 'Sol arka ayak', x0: 0, x1: 2, y0: 0, y1: 1, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Sağ arka ayak', x0: 8, x1: 10, y0: 0, y1: 1, z0: 2, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Gövde', x0: 2, x1: 8, y0: 0, y1: 5, z0: 2, z1: 8, colorId: primary, operation: 'add' },
      { name: 'Göbek', x0: 3, x1: 7, y0: 1, y1: 4, z0: 8, z1: 8, colorId: belly, operation: 'add' },
      { name: 'Kafa', x0: 1, x1: 9, y0: 5, y1: 8, z0: 2, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Sol göz tepesi', x0: 2, x1: 3, y0: 9, y1: 10, z0: 5, z1: 8, colorId: 'white', operation: 'add' },
      { name: 'Sağ göz tepesi', x0: 7, x1: 8, y0: 9, y1: 10, z0: 5, z1: 8, colorId: 'white', operation: 'add' },
    ],
    details: [
      { name: 'Sol göz bebeği', x: 2, y: 9, z: 8, colorId: 'black' },
      { name: 'Sağ göz bebeği', x: 8, y: 9, z: 8, colorId: 'black' },
      { name: 'Sol yanak', x: 2, y: 6, z: 9, colorId: 'pink' },
      { name: 'Sağ yanak', x: 8, y: 6, z: 9, colorId: 'pink' },
      { name: 'Gülümseme 1', x: 4, y: 6, z: 9, colorId: 'dark_green' },
      { name: 'Gülümseme 2', x: 5, y: 6, z: 9, colorId: 'dark_green' },
      { name: 'Gülümseme 3', x: 6, y: 6, z: 9, colorId: 'dark_green' },
    ],
  };
}

function buildCrownOrTrophyRecipe(
  isTrophy: boolean,
  primary: string,
  gemColor: string,
  style: DesignStyle,
  scale: ScalePreset,
): ModelRecipe {
  if (isTrophy) {
    return {
      title: 'Altın Şampiyonluk Kupası',
      description: 'Koyu sergi kaideli, çift kulplu ve parlak altın gövdeli 3B brick ödül kupası.',
      style,
      scale,
      parts: [
        { name: 'Kaide taban', x0: 2, x1: 9, y0: 0, y1: 2, z0: 2, z1: 7, colorId: 'anthracite', operation: 'add' },
        { name: 'Kupa ayağı', x0: 4, x1: 7, y0: 3, y1: 5, z0: 3, z1: 6, colorId: primary, operation: 'add' },
        { name: 'Kupa gövdesi', x0: 3, x1: 8, y0: 6, y1: 11, z0: 2, z1: 7, colorId: primary, operation: 'add' },
        { name: 'Kupa ağız oyuğu', x0: 4, x1: 7, y0: 9, y1: 11, z0: 3, z1: 6, colorId: primary, operation: 'carve' },
        { name: 'Sol kulp üst', x0: 1, x1: 2, y0: 10, y1: 10, z0: 4, z1: 5, colorId: primary, operation: 'add' },
        { name: 'Sol kulp yan', x0: 1, x1: 1, y0: 7, y1: 10, z0: 4, z1: 5, colorId: primary, operation: 'add' },
        { name: 'Sol kulp alt', x0: 1, x1: 2, y0: 7, y1: 7, z0: 4, z1: 5, colorId: primary, operation: 'add' },
        { name: 'Sağ kulp üst', x0: 9, x1: 10, y0: 10, y1: 10, z0: 4, z1: 5, colorId: primary, operation: 'add' },
        { name: 'Sağ kulp yan', x0: 10, x1: 10, y0: 7, y1: 10, z0: 4, z1: 5, colorId: primary, operation: 'add' },
        { name: 'Sağ kulp alt', x0: 9, x1: 10, y0: 7, y1: 7, z0: 4, z1: 5, colorId: primary, operation: 'add' },
      ],
      details: [
        { name: 'Kaide plaketi 1', x: 4, y: 1, z: 7, colorId: 'gold' },
        { name: 'Kaide plaketi 2', x: 5, y: 1, z: 7, colorId: 'gold' },
        { name: 'Kaide plaketi 3', x: 6, y: 1, z: 7, colorId: 'gold' },
        { name: 'Kaide plaketi 4', x: 7, y: 1, z: 7, colorId: 'gold' },
        { name: 'Yıldız mücevher', x: 5, y: 8, z: 7, colorId: gemColor },
        { name: 'Yıldız mücevher 2', x: 6, y: 8, z: 7, colorId: gemColor },
      ],
    };
  }

  return {
    title: 'Mücevherli 3B Kraliyet Tacı',
    description: 'Kırmızı kadife iç kubbeli, altın sivri uçlu ve renkli mücevherli 3B brick taç.',
    style,
    scale,
    parts: [
      { name: 'Taç alt çemberi', x0: 1, x1: 10, y0: 0, y1: 2, z0: 1, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Kadife iç kubbe', x0: 2, x1: 9, y0: 1, y1: 5, z0: 2, z1: 9, colorId: gemColor, operation: 'add' },
      { name: 'Ön orta sivri uç', x0: 5, x1: 6, y0: 3, y1: 6, z0: 9, z1: 10, colorId: primary, operation: 'add' },
      { name: 'Arka orta sivri uç', x0: 5, x1: 6, y0: 3, y1: 6, z0: 1, z1: 2, colorId: primary, operation: 'add' },
      { name: 'Sol sivri uç', x0: 1, x1: 2, y0: 3, y1: 6, z0: 5, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Sağ sivri uç', x0: 9, x1: 10, y0: 3, y1: 6, z0: 5, z1: 6, colorId: primary, operation: 'add' },
      { name: 'Tepe küresi', x0: 5, x1: 6, y0: 6, y1: 7, z0: 5, z1: 6, colorId: primary, operation: 'add' },
    ],
    details: [
      { name: 'Ön yakut', x: 5, y: 1, z: 10, colorId: gemColor },
      { name: 'Ön yakut 2', x: 6, y: 1, z: 10, colorId: gemColor },
      { name: 'Sol safir', x: 2, y: 1, z: 10, colorId: 'cyan' },
      { name: 'Sağ safir', x: 9, y: 1, z: 10, colorId: 'cyan' },
    ],
  };
}

/**
 * Universal parameterized BlockFig / Voxel / Chibi / Mini 3D character generator
 * used for arbitrary prompts when no dedicated preset/archetype keyword matches.
 * Actively detects prompt modifiers (wizard hat, crown, cape, glasses, headphones, sword/wand).
 */
/**
 * Charming 2-figure keepsake couple / friends / wedding diorama standing on a shared plinth
 * with distinct hair silhouettes, expressive faces (eyes, sparkles, blush cheeks, smiles),
 * optional glasses, and a romantic heart accent between them.
 */
function buildCoupleDioramaRecipe(
  prompt: string,
  normPrompt: string,
  colors: string[],
  style: DesignStyle,
  scale: ScalePreset,
  seed: number,
): ModelRecipe {
  const isWedding = hasAnyKeyword(normPrompt, ['düğün', 'dugun', 'wedding', 'gelin', 'damat', 'bride', 'groom', 'evlilik']);
  const isFriends = hasAnyKeyword(normPrompt, ['arkadaş', 'arkadas', 'friends', 'best friends', 'kanka', 'anne', 'baba', 'mom', 'dad', 'kardeş', 'sibling']);
  const wantsGlasses = hasAnyKeyword(normPrompt, ['gözlük', 'gozluk', 'glasses']);

  const leftOutfit = isWedding ? 'white' : (colors[0] ?? (isFriends ? 'teal' : 'coral'));
  const rightOutfit = isWedding ? 'anthracite' : (colors[1] ?? pickContrastingAccent(leftOutfit, 'navy'));
  const skinA = seed % 2 === 0 ? 'peach' : 'skin';
  const skinB = seed % 3 === 0 ? 'tan' : 'skin';
  const hairPool = ['brown', 'dark_brown', 'anthracite', 'gold', 'reddish_brown', 'black'];
  const hairA = hairPool[seed % hairPool.length];
  const hairB = hairPool[(seed + 2) % hairPool.length];

  const headH = style === 'mini' ? 5 : 6;
  const bodyTop = 6;
  const headBase = 7;
  const headTop = headBase + headH - 1;
  const eyeY = headBase + Math.floor(headH / 2);

  // Shared plinth spans x=0..18, z=1..8 (width 19 studs -> plenty of room for two expressive 7-stud heads!)
  const parts: BrickPrimitive[] = [
    { name: 'Ortak sergi tabanı', x0: 0, x1: 18, y0: 0, y1: 0, z0: 1, z1: 8, colorId: isWedding ? 'cream' : 'anthracite', operation: 'add' },

    // Left figure (centered at x=4)
    { name: 'Sol figür ayaklar', x0: 2, x1: 6, y0: 1, y1: 1, z0: 3, z1: 6, colorId: isWedding ? 'white' : 'dark_gray', operation: 'add' },
    { name: 'Sol figür gövde', x0: 2, x1: 6, y0: 2, y1: bodyTop, z0: 3, z1: 6, colorId: leftOutfit, operation: 'add' },
    { name: 'Sol figür kollar', x0: 1, x1: 7, y0: 4, y1: bodyTop - 1, z0: 4, z1: 5, colorId: leftOutfit, operation: 'add' },
    { name: 'Sol figür el (el ele)', x0: 8, x1: 8, y0: 4, y1: 4, z0: 4, z1: 5, colorId: skinA, operation: 'add' },
    { name: 'Sol figür kafa', x0: 1, x1: 7, y0: headBase, y1: headTop, z0: 2, z1: 7, colorId: skinA, operation: 'add' },
    // Longer flowing hair silhouette for visual variety
    { name: 'Sol figür saç üst', x0: 1, x1: 7, y0: headTop, y1: headTop + 1, z0: 2, z1: 7, colorId: hairA, operation: 'add' },
    { name: 'Sol figür uzun saç arka', x0: 1, x1: 7, y0: headBase - 1, y1: headTop, z0: 1, z1: 3, colorId: hairA, operation: 'add' },
    { name: 'Sol figür yan saç sol', x0: 1, x1: 1, y0: headBase, y1: headTop, z0: 4, z1: 6, colorId: hairA, operation: 'add' },

    // Right figure (centered at x=14)
    { name: 'Sağ figür ayaklar', x0: 12, x1: 16, y0: 1, y1: 1, z0: 3, z1: 6, colorId: 'black', operation: 'add' },
    { name: 'Sağ figür gövde', x0: 12, x1: 16, y0: 2, y1: bodyTop, z0: 3, z1: 6, colorId: rightOutfit, operation: 'add' },
    { name: 'Sağ figür kollar', x0: 11, x1: 17, y0: 4, y1: bodyTop - 1, z0: 4, z1: 5, colorId: rightOutfit, operation: 'add' },
    { name: 'Sağ figür el (el ele)', x0: 9, x1: 10, y0: 4, y1: 4, z0: 4, z1: 5, colorId: skinB, operation: 'add' },
    { name: 'Sağ figür kafa', x0: 11, x1: 17, y0: headBase, y1: headTop, z0: 2, z1: 7, colorId: skinB, operation: 'add' },
    { name: 'Sağ figür saç üst', x0: 11, x1: 17, y0: headTop, y1: headTop + 1, z0: 2, z1: 7, colorId: hairB, operation: 'add' },
    { name: 'Sağ figür saç arka', x0: 11, x1: 17, y0: headBase + 1, y1: headTop, z0: 2, z1: 5, colorId: hairB, operation: 'add' },
  ];

  // Wedding veil / bowtie accents
  if (isWedding) {
    parts.push(
      { name: 'Gelin duvağı', x0: 1, x1: 7, y0: headBase - 2, y1: headTop, z0: 0, z1: 0, colorId: 'white', operation: 'add' },
      { name: 'Gelin eteği', x0: 1, x1: 7, y0: 1, y1: 3, z0: 2, z1: 7, colorId: 'white', operation: 'add' },
    );
  }

  // Heart accent centered on the front edge between the two figures (grounded on the plinth!)
  if (!isFriends) {
    parts.push(
      { name: 'Kalp tabanı', x0: 9, x1: 9, y0: 1, y1: 1, z0: 7, z1: 7, colorId: 'red', operation: 'add' },
      { name: 'Kalp orta', x0: 8, x1: 10, y0: 2, y1: 2, z0: 7, z1: 7, colorId: 'red', operation: 'add' },
      { name: 'Kalp sol tepe', x0: 8, x1: 8, y0: 3, y1: 3, z0: 7, z1: 7, colorId: 'pink', operation: 'add' },
      { name: 'Kalp sağ tepe', x0: 10, x1: 10, y0: 3, y1: 3, z0: 7, z1: 7, colorId: 'pink', operation: 'add' },
    );
  }

  if (style === 'chibi') {
    parts.push(
      { name: 'Sol baş pah sol', x0: 1, x1: 1, y0: headTop + 1, y1: headTop + 1, z0: 2, z1: 7, colorId: hairA, operation: 'carve' },
      { name: 'Sol baş pah sağ', x0: 7, x1: 7, y0: headTop + 1, y1: headTop + 1, z0: 2, z1: 7, colorId: hairA, operation: 'carve' },
      { name: 'Sağ baş pah sol', x0: 11, x1: 11, y0: headTop + 1, y1: headTop + 1, z0: 2, z1: 7, colorId: hairB, operation: 'carve' },
      { name: 'Sağ baş pah sağ', x0: 17, x1: 17, y0: headTop + 1, y1: headTop + 1, z0: 2, z1: 7, colorId: hairB, operation: 'carve' },
    );
  }

  const details: DetailPoint[] = [
    // Left figure face
    { name: 'Sol figür sol göz', x: 3, y: eyeY, z: 7, colorId: 'black' },
    { name: 'Sol figür sağ göz', x: 5, y: eyeY, z: 7, colorId: 'black' },
    { name: 'Sol figür göz parıltı', x: 3, y: eyeY + 1, z: 7, colorId: 'white' },
    { name: 'Sol figür sağ parıltı', x: 5, y: eyeY + 1, z: 7, colorId: 'white' },
    { name: 'Sol figür yanak sol', x: 2, y: eyeY - 1, z: 7, colorId: 'pink' },
    { name: 'Sol figür yanak sağ', x: 6, y: eyeY - 1, z: 7, colorId: 'pink' },
    { name: 'Sol figür gülümseme', x: 4, y: headBase + 1, z: 7, colorId: 'coral' },

    // Right figure face
    { name: 'Sağ figür sol göz', x: 13, y: eyeY, z: 7, colorId: 'black' },
    { name: 'Sağ figür sağ göz', x: 15, y: eyeY, z: 7, colorId: 'black' },
    { name: 'Sağ figür göz parıltı', x: 13, y: eyeY + 1, z: 7, colorId: 'white' },
    { name: 'Sağ figür sağ parıltı', x: 15, y: eyeY + 1, z: 7, colorId: 'white' },
    { name: 'Sağ figür yanak sol', x: 12, y: eyeY - 1, z: 7, colorId: 'salmon' },
    { name: 'Sağ figür yanak sağ', x: 16, y: eyeY - 1, z: 7, colorId: 'salmon' },
    { name: 'Sağ figür gülümseme', x: 14, y: headBase + 1, z: 7, colorId: 'coral' },
  ];

  if (isWedding) {
    details.push(
      { name: 'Damat gömlek ön', x: 14, y: bodyTop - 1, z: 6, colorId: 'white' },
      { name: 'Damat papyon', x: 14, y: bodyTop, z: 6, colorId: 'red' },
    );
  }

  if (wantsGlasses) {
    details.push(
      { name: 'Sağ figür gözlük köprüsü', x: 14, y: eyeY, z: 7, colorId: 'anthracite' },
      { name: 'Sağ figür gözlük sol', x: 12, y: eyeY, z: 7, colorId: 'sky_blue' },
      { name: 'Sağ figür gözlük sağ', x: 16, y: eyeY, z: 7, colorId: 'sky_blue' },
    );
  }

  return {
    title: capitalizeTitle(prompt, isWedding ? '3B Gelin ve Damat' : isFriends ? '3B İkili Arkadaş Figürü' : 'Sevimli 3B Çift Dioraması'),
    description: isWedding
      ? 'Ortak krem taban üzerinde duvaklı gelin, smokinli damat ve kalpli 3B brick düğün dioraması.'
      : isFriends
        ? 'Ortak taban üzerinde el ele duran, gülen yüzlü 3B brick ikili arkadaş figürü.'
        : 'Ortak taban üzerinde el ele duran, farklı saç stilleri, pembe yanaklar ve kalp detaylı 3B brick çift dioraması.',
    style,
    scale,
    parts,
    details,
  };
}

function buildCustomCharacterRecipe(
  prompt: string,
  normPrompt: string,
  colors: string[],
  style: DesignStyle,
  scale: ScalePreset,
  seed: number,
): ModelRecipe {
  const palettePool = ['blue', 'red', 'orange', 'green', 'purple', 'teal', 'coral', 'gold'];
  const primary = colors[0] ?? palettePool[seed % palettePool.length];
  const secondary = colors[1] ?? COMPLEMENT_ACCENT[primary] ?? 'cream';
  const skinColor = seed % 3 === 0 ? 'peach' : 'skin';
  const hairPool = ['brown', 'anthracite', 'gold', 'dark_red', 'navy'];
  const hairColor = colors[2] ?? hairPool[(seed >>> 3) % hairPool.length];

  const wantsWizardHat = hasAnyKeyword(normPrompt, ['büyücü', 'buyucu', 'sihirbaz', 'cadı', 'cadi', 'wizard', 'witch', 'mage']);
  const wantsCrown = hasAnyKeyword(normPrompt, ['kral', 'kraliçe', 'kralice', 'prenses', 'prens', 'king', 'queen', 'princess']);
  const wantsCap = hasAnyKeyword(normPrompt, ['şapka', 'sapka', 'kasket', 'hat', 'cap', 'korsan', 'pirate']);
  const wantsHeadphones = hasAnyKeyword(normPrompt, ['kulaklık', 'kulaklik', 'dj', 'müzik', 'muzik', 'headphones']);
  const wantsCape = hasAnyKeyword(normPrompt, ['pelerin', 'süper', 'super', 'cape', 'hero', 'superhero', 'kahraman', 'vampir']);
  const wantsGlasses = hasAnyKeyword(normPrompt, ['gözlük', 'gozluk', 'glasses', 'bilim', 'profesör', 'profesor']);
  const wantsBlade = hasAnyKeyword(normPrompt, ['samuray', 'samurai', 'ninja', 'kılıç', 'kilic', 'katana', 'sword']);
  const wantsStaff = hasAnyKeyword(normPrompt, ['asa', 'wand', 'staff', 'sihirbaz', 'mage']);
  const wantsLongHair = hasAnyKeyword(normPrompt, ['uzun saç', 'uzun sac', 'long hair', 'at kuyruğu', 'ponytail', 'kız', 'kiz', 'girl', 'kadın', 'kadin', 'woman', 'prenses', 'princess']);
  const wantsBeard = hasAnyKeyword(normPrompt, ['sakal', 'sakallı', 'sakalli', 'bıyık', 'biyik', 'beard', 'mustache']);

  const headgearVariant = wantsWizardHat
    ? 4
    : wantsCrown
      ? 1
      : wantsCap
        ? 2
        : wantsHeadphones
          ? 3
          : (seed >>> 5) % 4; // 0: hair tuft, 1: crown/crest, 2: cap/hat, 3: headphones/ears

  const headH = style === 'blockfig' || style === 'chibi' ? 6 : 5;
  const bodyH = style === 'mini' ? 4 : 5;
  const bodyTop = 2 + bodyH;
  const headBase = bodyTop + 1;
  const headTop = headBase + headH - 1;

  const parts: BrickPrimitive[] = [
    { name: 'Sol bot', x0: 2, x1: 4, y0: 0, y1: 1, z0: 3, z1: 7, colorId: 'anthracite', operation: 'add' },
    { name: 'Sağ bot', x0: 6, x1: 8, y0: 0, y1: 1, z0: 3, z1: 7, colorId: 'anthracite', operation: 'add' },
    { name: 'Gövde', x0: 2, x1: 8, y0: 2, y1: bodyTop, z0: 3, z1: 7, colorId: primary, operation: 'add' },
    { name: 'Göğüs amblemi', x0: 4, x1: 6, y0: 3, y1: bodyTop - 1, z0: 7, z1: 7, colorId: secondary, operation: 'add' },
    { name: 'Sol kol', x0: 1, x1: 1, y0: 3, y1: bodyTop, z0: 4, z1: 6, colorId: primary, operation: 'add' },
    { name: 'Sol el', x0: 1, x1: 1, y0: 2, y1: 2, z0: 4, z1: 6, colorId: skinColor, operation: 'add' },
    { name: 'Sağ kol', x0: 9, x1: 9, y0: 3, y1: bodyTop, z0: 4, z1: 6, colorId: primary, operation: 'add' },
    { name: 'Sağ el', x0: 9, x1: 9, y0: 2, y1: 2, z0: 4, z1: 6, colorId: skinColor, operation: 'add' },
    {
      name: wantsCape ? 'Dalgalı pelerin' : 'Sırt çantası',
      x0: wantsCape ? 2 : 3,
      x1: wantsCape ? 8 : 7,
      y0: wantsCape ? 1 : 3,
      y1: bodyTop,
      z0: 2,
      z1: 2,
      colorId: secondary,
      operation: 'add',
    },
    { name: 'Kafa', x0: 2, x1: 8, y0: headBase, y1: headTop, z0: 2, z1: 8, colorId: skinColor, operation: 'add' },
    { name: 'Saç arka ve yanlar', x0: 2, x1: 8, y0: headBase + 1, y1: headTop, z0: 2, z1: 6, colorId: hairColor, operation: 'add' },
    { name: 'Saç üst', x0: 2, x1: 8, y0: headTop, y1: headTop + 1, z0: 2, z1: 8, colorId: hairColor, operation: 'add' },
  ];

  // Style-specific silhouette sculpting (carved rounded chibi head corners vs crisp voxel)
  if (style === 'chibi') {
    parts.push(
      { name: 'Sol üst pah', x0: 2, x1: 2, y0: headTop + 1, y1: headTop + 1, z0: 2, z1: 8, colorId: hairColor, operation: 'carve' },
      { name: 'Sağ üst pah', x0: 8, x1: 8, y0: headTop + 1, y1: headTop + 1, z0: 2, z1: 8, colorId: hairColor, operation: 'carve' },
    );
  }

  if (headgearVariant === 4) {
    // Pointed wizard hat
    parts.push(
      { name: 'Büyücü şapka kenarı', x0: 1, x1: 9, y0: headTop + 1, y1: headTop + 1, z0: 1, z1: 9, colorId: primary, operation: 'add' },
      { name: 'Büyücü şapka koni alt', x0: 3, x1: 7, y0: headTop + 2, y1: headTop + 3, z0: 3, z1: 7, colorId: primary, operation: 'add' },
      { name: 'Büyücü şapka koni uç', x0: 4, x1: 6, y0: headTop + 4, y1: headTop + 5, z0: 4, z1: 6, colorId: secondary, operation: 'add' },
    );
  } else if (headgearVariant === 1) {
    parts.push({
      name: 'Taç / amblem',
      x0: 3,
      x1: 7,
      y0: headTop + 2,
      y1: headTop + 2,
      z0: 5,
      z1: 8,
      colorId: 'gold',
      operation: 'add',
    });
  } else if (headgearVariant === 2) {
    parts.push({
      name: 'Şapka siperliği',
      x0: 2,
      x1: 8,
      y0: headTop + 1,
      y1: headTop + 1,
      z0: 9,
      z1: 10,
      colorId: secondary,
      operation: 'add',
    });
  } else if (headgearVariant === 3) {
    parts.push(
      { name: 'Sol kulaklık', x0: 1, x1: 1, y0: headBase + 2, y1: headBase + 4, z0: 4, z1: 6, colorId: secondary, operation: 'add' },
      { name: 'Sağ kulaklık', x0: 9, x1: 9, y0: headBase + 2, y1: headBase + 4, z0: 4, z1: 6, colorId: secondary, operation: 'add' },
    );
  }

  if (wantsBlade && !wantsWizardHat) {
    parts.push(
      { name: 'Kılıç kabzası', x0: 10, x1: 10, y0: 2, y1: 3, z0: 5, z1: 6, colorId: 'gold', operation: 'add' },
      { name: 'Kılıç / katana bıçağı', x0: 10, x1: 10, y0: 4, y1: bodyTop + 5, z0: 5, z1: 5, colorId: 'silver_gray', operation: 'add' },
    );
  } else if (wantsStaff || wantsWizardHat) {
    parts.push(
      { name: 'Asa / aksesuar sapı', x0: 10, x1: 10, y0: 0, y1: bodyTop + 3, z0: 5, z1: 6, colorId: 'brown', operation: 'add' },
      { name: 'Asa ucu kristali', x0: 10, x1: 10, y0: bodyTop + 4, y1: bodyTop + 5, z0: 5, z1: 6, colorId: 'cyan', operation: 'add' },
    );
  }

  if (wantsLongHair) {
    parts.push(
      { name: 'Uzun saç arka', x0: 2, x1: 8, y0: headBase - 2, y1: headBase, z0: 1, z1: 3, colorId: hairColor, operation: 'add' },
      { name: 'Uzun saç yan sol', x0: 1, x1: 1, y0: headBase, y1: headTop, z0: 3, z1: 6, colorId: hairColor, operation: 'add' },
      { name: 'Uzun saç yan sağ', x0: 9, x1: 9, y0: headBase, y1: headTop, z0: 3, z1: 6, colorId: hairColor, operation: 'add' },
    );
  }

  const eyeY = headBase + Math.floor(headH / 2);
  const details: DetailPoint[] = [
    { name: 'Sol göz', x: 3, y: eyeY, z: 8, colorId: 'black' },
    { name: 'Sağ göz', x: 7, y: eyeY, z: 8, colorId: 'black' },
    { name: 'Sol göz parıltı', x: 3, y: eyeY + 1, z: 8, colorId: 'white' },
    { name: 'Sağ göz parıltı', x: 7, y: eyeY + 1, z: 8, colorId: 'white' },
    { name: 'Sol yanak', x: 2, y: eyeY - 1, z: 8, colorId: 'pink' },
    { name: 'Sağ yanak', x: 8, y: eyeY - 1, z: 8, colorId: 'pink' },
    { name: 'Gülümseme', x: 5, y: headBase + 1, z: 8, colorId: 'coral' },
  ];

  if (wantsBeard) {
    details.push(
      { name: 'Sakal sol', x: 3, y: headBase, z: 8, colorId: hairColor },
      { name: 'Sakal orta', x: 4, y: headBase, z: 8, colorId: hairColor },
      { name: 'Sakal çene', x: 5, y: headBase, z: 8, colorId: hairColor },
      { name: 'Sakal sağ', x: 6, y: headBase, z: 8, colorId: hairColor },
      { name: 'Sakal uç', x: 7, y: headBase, z: 8, colorId: hairColor },
    );
  }

  if (wantsGlasses) {
    details.push(
      { name: 'Gözlük köprüsü', x: 5, y: eyeY, z: 8, colorId: 'anthracite' },
      { name: 'Gözlük sol cam', x: 4, y: eyeY, z: 8, colorId: 'sky_blue' },
      { name: 'Gözlük sağ cam', x: 6, y: eyeY, z: 8, colorId: 'sky_blue' },
    );
  }

  return {
    title: capitalizeTitle(prompt, 'Özel 3B Brick Figürü'),
    description: `"${prompt.trim() || 'Özel figür'}" tarifi için yerel 3B motorla oluşturulan özgün brick figür.`,
    style,
    scale,
    parts,
    details,
  };
}

const PRESET_KEYWORD_RULES: Array<{ presetId: string; keywords: string[] }> = [
  { presetId: 'minik-tilki', keywords: ['tilki', 'fox'] },
  { presetId: 'sevimli-kedi', keywords: ['kedi', 'kedisi', 'tekir', 'pisi', 'cat', 'kitten'] },
  { presetId: 'minecraft-tavuk', keywords: ['tavuk', 'civciv', 'horoz', 'chicken', 'chick', 'rooster', 'kuş', 'kus', 'bird'] },
  { presetId: 'minik-penguen', keywords: ['penguen', 'penguin'] },
  { presetId: 'masaustu-robot', keywords: ['robot', 'robota', 'droid', 'cyborg', 'android', 'meka', 'mech', 'ai bot', 'chatbot'] },
  { presetId: 'minik-kaktus', keywords: ['kaktüs', 'kaktus', 'cactus', 'saksı', 'saksi', 'çiçek', 'cicek', 'çiçeği', 'flower', 'plant', 'pot'] },
  { presetId: 'minecraft-creeper', keywords: ['creeper'] },
  { presetId: 'sevimli-panda', keywords: ['panda'] },
  { presetId: 'minik-astronot', keywords: ['astronot', 'astronaut', 'uzay adamı', 'kozmonot'] },
  { presetId: 'uzay-roketi', keywords: ['roket', 'rocket', 'uzay gemisi', 'spaceship', 'shuttle', 'mekik', 'füze', 'fuze'] },
  { presetId: 'bebek-dinozor', keywords: ['dinozor', 'dino', 't-rex', 'trex', 'dinosaur'] },
  { presetId: 'mantar-evi', keywords: ['mantar', 'mushroom'] },
  { presetId: 'minik-baykus', keywords: ['baykuş', 'baykus', 'owl'] },
  { presetId: 'retro-arcade', keywords: ['arcade', 'atari', 'oyun makinesi', 'konsol', 'console', 'gaming', 'bilgisayar', 'computer'] },
];

/**
 * Local / Offline Procedural 3D Brick Recipe Generator:
 * Generates a full, multi-layered, grounded 3D brick recipe from any Turkish or English text prompt
 * without requiring Gemini API connectivity.
 */
export function generateLocal3DModelFromPrompt(req: LocalPromptRequest): ModelRecipe {
  const norm = normalizeText(req.prompt);
  const lang = req.language ?? 'tr';
  const requestedColors = extractPromptColors(norm).filter(isValidColorId);
  const seed = hashString(`${norm}__${req.style}__${req.scale}__${req.variationSeed ?? 0}`);

  const primary = requestedColors[0];
  const secondary = requestedColors[1];
  const isPolar = hasAnyKeyword(norm, ['kutup', 'arctic', 'polar']);

  let recipe: ModelRecipe | null = null;
  let applyGlobalStyle = true;

  // 1. Check dedicated procedural archetypes (compound nouns BEFORE single-word nouns!)
  if (
    hasAnyKeyword(norm, [
      'çift',
      'cift',
      'sevgili',
      'sevgilim',
      'couple',
      'lovers',
      'el ele',
      'holding hands',
      'düğün',
      'dugun',
      'wedding',
      'gelin',
      'damat',
      'bride',
      'groom',
      'iki kişi',
      'iki arkadaş',
      'best friends',
      'anne ve çocuk',
      'aile',
      'family',
      'aşıklar',
    ])
  ) {
    recipe = buildCoupleDioramaRecipe(req.prompt, norm, requestedColors, req.style, req.scale, seed);
    applyGlobalStyle = false;
  } else if (hasAnyKeyword(norm, ['kutup tilkisi', 'arctic fox', 'polar fox'])) {
    const foxPreset = PRESET_TEMPLATES.find((p) => p.id === 'minik-tilki');
    if (foxPreset) {
      recipe = recolorRecipePrimary(foxPreset.recipe, [primary ?? 'white', secondary ?? 'ice_blue']);
    }
  } else if (hasAnyKeyword(norm, ['kutup ayısı', 'kutup ayisi', 'polar bear'])) {
    recipe = buildBearRecipe(primary ?? 'white', secondary ?? 'ice_blue', 'red', req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['deniz feneri', 'lighthouse'])) {
    const baseCol = primary ?? 'white';
    recipe = buildLighthouseRecipe(pickContrastingAccent(baseCol, secondary ?? 'red'), baseCol, req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['ödül', 'odul', 'şampiyon', 'sampiyon', 'şampiyonluk', 'sampiyonluk', 'trophy', 'award', 'champion'])) {
    const pCol = primary ?? 'gold';
    recipe = buildCrownOrTrophyRecipe(true, pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['kupa', 'fincan', 'bardak', 'mug', 'cup', 'kahve', 'coffee'])) {
    const hasHeart = hasAnyKeyword(norm, ['kalp', 'kalpli', 'kalbi', 'heart', 'aşk', 'aşkı', 'sevgi', 'love']);
    const pCol = primary ?? 'white';
    const sCol = pickContrastingAccent(pCol, secondary ?? 'red');
    recipe = buildHeartMugRecipe(pCol, sCol, hasHeart, req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['taç', 'tac', 'tacı', 'taci', 'crown'])) {
    const pCol = primary ?? 'gold';
    recipe = buildCrownOrTrophyRecipe(false, pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['denizaltı', 'denizalti', 'submarine'])) {
    const pCol = primary ?? 'yellow';
    recipe = buildSubmarineRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['kamyon', 'tır', 'tir', 'truck', 'itfaiye', 'firetruck', 'ambulans', 'ambulance'])) {
    const pCol = primary ?? (hasAnyKeyword(norm, ['itfaiye', 'firetruck']) ? 'red' : hasAnyKeyword(norm, ['ambulans', 'ambulance']) ? 'white' : 'red');
    const sCol = pickContrastingAccent(pCol, secondary ?? (hasAnyKeyword(norm, ['ambulans', 'ambulance']) ? 'red' : 'white'));
    recipe = buildTruckRecipe(pCol, sCol, req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['balina', 'whale', 'yunus', 'dolphin'])) {
    const pCol = primary ?? 'blue';
    recipe = buildWhaleRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'white'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['köpekbalığı', 'kopekbaligi', 'shark', 'balık', 'balik', 'balığı', 'fish'])) {
    const isShark = hasAnyKeyword(norm, ['köpekbalığı', 'kopekbaligi', 'shark']);
    const pCol = primary ?? (isShark ? 'silver_gray' : 'orange');
    const sCol = pickContrastingAccent(pCol, secondary ?? 'white');
    recipe = buildFishRecipe(pCol, sCol, isShark, req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['uçak', 'ucak', 'uçağı', 'jet', 'airplane', 'plane'])) {
    const pCol = primary ?? 'white';
    recipe = buildAirplaneRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['gemi', 'tekne', 'yat', 'yelkenli', 'ship', 'boat'])) {
    const pCol = primary ?? 'brown';
    const sCol = pickContrastingAccent(pCol, secondary ?? 'white');
    const acc = pickContrastingAccent(pCol, 'red', 'yellow');
    recipe = buildShipRecipe(pCol, sCol, acc, req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['pasta', 'kek', 'doğum günü', 'dogum gunu', 'cake', 'cupcake'])) {
    const pCol = primary ?? 'pink';
    recipe = buildCakeRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['burger', 'hamburger', 'sandviç', 'sandvic', 'sandwich'])) {
    recipe = buildBurgerRecipe(req.style, req.scale, primary ?? 'orange');
  } else if (hasAnyKeyword(norm, ['kamera', 'fotoğraf', 'fotograf', 'camera'])) {
    const pCol = primary ?? 'anthracite';
    recipe = buildCameraRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['gitar', 'guitar'])) {
    const pCol = primary ?? 'red';
    recipe = buildGuitarRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'white'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['kelebek', 'butterfly'])) {
    const pCol = primary ?? 'orange';
    recipe = buildButterflyRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'yellow'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['kurbağa', 'kurbaga', 'kurbağası', 'frog'])) {
    const pCol = primary ?? 'green';
    recipe = buildFrogRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'lime'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['zombi', 'zombie'])) {
    recipe = buildZombieRecipe(primary ?? 'green', secondary ?? 'teal', 'indigo', req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['büyücü', 'buyucu', 'sihirbaz', 'cadı', 'cadi', 'wizard', 'witch', 'mage', 'kahraman', 'süper kahraman', 'hero', 'superhero'])) {
    recipe = buildCustomCharacterRecipe(req.prompt, norm, requestedColors, req.style, req.scale, seed);
    applyGlobalStyle = false; // custom character already sculpts chibi corners
  } else if (hasAnyKeyword(norm, ['şövalye', 'sovalye', 'knight', 'savaşçı', 'savasci', 'warrior', 'paladin'])) {
    const pCol = primary ?? 'silver_gray';
    recipe = buildKnightRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['steve', 'kılıçlı', 'kilicli'])) {
    recipe = buildSteveRecipe(primary ?? 'teal', secondary ?? 'indigo', req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['kılıç', 'kilic', 'kılıcı', 'sword', 'katana'])) {
    const pCol = primary ?? 'cyan';
    recipe = buildSwordRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'brown'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['hayalet', 'ghost'])) {
    const pCol = primary ?? 'white';
    recipe = buildGhostRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'pink'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['ördek', 'ordek', 'ördeği', 'duck'])) {
    const pCol = primary ?? 'yellow';
    recipe = buildDuckRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'orange'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['ayıcık', 'ayicik', 'ayı', 'ayi', 'bear', 'teddy'])) {
    const pCol = primary ?? 'brown';
    recipe = buildBearRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'tan'), pickContrastingAccent(pCol, 'red', 'gold'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['ev', 'kulübe', 'kulube', 'villa', 'house', 'home']) && !hasAnyKeyword(norm, ['mantar', 'mushroom'])) {
    const pCol = primary ?? 'cream';
    recipe = buildHouseRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['köpek', 'kopek', 'köpeği', 'dog', 'puppy', 'kurt', 'wolf'])) {
    const pCol = primary ?? 'tan';
    recipe = buildDogRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'cream'), pickContrastingAccent(pCol, 'red', 'blue'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['tavşan', 'tavsan', 'tavşanı', 'rabbit', 'bunny'])) {
    const pCol = primary ?? 'white';
    recipe = buildRabbitRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'cream'), pickContrastingAccent(pCol, 'pink', 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['araba', 'otomobil', 'yarış', 'yaris', 'racing', 'f1', 'car'])) {
    const pCol = primary ?? 'red';
    recipe = buildCarRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'white'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['kalp', 'kalbi', 'heart', 'aşk', 'aşkı', 'sevgi', 'love'])) {
    const pCol = primary ?? 'red';
    recipe = buildHeartRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'pink'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['kardan adam', 'snowman', 'kış', 'kis', 'winter'])) {
    recipe = buildSnowmanRecipe(primary ?? 'red', req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['ağaç', 'agac', 'ağacı', 'çam', 'orman', 'pine', 'forest', 'tree', 'yılbaşı', 'yilbasi', 'christmas'])) {
    const pCol = primary ?? 'green';
    recipe = buildTreeRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'red'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['kale', 'kule', 'şato', 'sato', 'castle', 'tower'])) {
    const pCol = primary ?? 'light_gray';
    recipe = buildCastleRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'blue'), req.style, req.scale);
  } else if (hasAnyKeyword(norm, ['ejderha', 'dragon', 'canavar', 'monster'])) {
    const pCol = primary ?? 'red';
    recipe = buildDragonRecipe(pCol, pickContrastingAccent(pCol, secondary ?? 'yellow'), pickContrastingAccent(pCol, 'dark_red', 'orange'), req.style, req.scale);
  } else if (isPolar && !hasAnyKeyword(norm, ['tilki', 'fox', 'ayı', 'ayi', 'bear'])) {
    const penguin = PRESET_TEMPLATES.find((p) => p.id === 'minik-penguen');
    if (penguin) recipe = recolorRecipePrimary(penguin.recipe, requestedColors);
  }

  // 2. Match against handcrafted 14 preset templates + apply prompt color customization
  if (!recipe) {
    for (const rule of PRESET_KEYWORD_RULES) {
      if (hasAnyKeyword(norm, rule.keywords)) {
        const preset = PRESET_TEMPLATES.find((p) => p.id === rule.presetId);
        if (preset) {
          recipe = recolorRecipePrimary(preset.recipe, requestedColors);
          break;
        }
      }
    }
  }

  // 3. Universal custom 3D brick character for any other prompt (with prompt accessory detection)
  if (!recipe) {
    recipe = buildCustomCharacterRecipe(req.prompt, norm, requestedColors, req.style, req.scale, seed);
    applyGlobalStyle = false;
  }

  // Apply coordinated primary+secondary variation when user requests a variation without explicit colors
  if (req.variationSeed && req.variationSeed > 0 && requestedColors.length === 0) {
    const varPairs: Array<[string, string]> = [
      ['orange', 'cream'],
      ['blue', 'cyan'],
      ['green', 'lime'],
      ['red', 'yellow'],
      ['purple', 'lavender'],
      ['teal', 'white'],
      ['coral', 'cream'],
      ['gold', 'navy'],
    ];
    const [varPrimary, varSecondary] = varPairs[(seed + req.variationSeed * 3) % varPairs.length];
    recipe = recolorRecipePrimary(recipe, [varPrimary, varSecondary]);
  }

  const styledRecipe = applyGlobalStyle ? applyStyleAccent(recipe, req.style) : recipe;
  const finalRecipe = scaleRecipeIfNeeded(styledRecipe, req.scale);
  const localizedFallbackDesc =
    lang === 'en'
      ? `Offline procedural 3D brick model generated for "${req.prompt.trim() || 'Custom figure'}".`
      : finalRecipe.description;

  return {
    ...finalRecipe,
    title: req.prompt.trim() ? capitalizeTitle(req.prompt, finalRecipe.title, lang) : finalRecipe.title,
    description: lang === 'en' ? localizedFallbackDesc : finalRecipe.description,
    style: req.style,
    scale: req.scale,
  };
}
