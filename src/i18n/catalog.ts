import type { DesignStyle, ScalePreset } from '../engine/types';

export type Language = 'tr' | 'en';

export const LANG_STORAGE_KEY = 'brick_kitchen_lang_v1';

/**
 * Pure language detection helper:
 * 1. Explicit URL query (?lang=en or ?lang=tr)
 * 2. Saved localStorage preference
 * 3. Browser navigator.language (Turkish -> 'tr', otherwise -> 'en' for global visitors)
 */
export function detectInitialLanguage(
  search = '',
  stored: string | null = null,
  navigatorLanguage: string | null = null,
): Language {
  if (search) {
    try {
      const params = new URLSearchParams(search);
      const q = params.get('lang')?.trim().toLowerCase();
      if (q === 'en' || q === 'tr') return q;
    } catch {
      // ignore malformed query strings
    }
  }
  if (stored === 'en' || stored === 'tr') return stored;
  if (navigatorLanguage && navigatorLanguage.trim().length > 0) {
    return navigatorLanguage.toLowerCase().startsWith('tr') ? 'tr' : 'en';
  }
  return 'tr';
}

export const PALETTE_EN_NAMES: Record<string, string> = {
  white: 'Snow White',
  cream: 'Warm Cream',
  light_gray: 'Light Gray',
  silver_gray: 'Silver Gray',
  dark_gray: 'Dark Gray',
  anthracite: 'Anthracite',
  black: 'Coal Black',

  red: 'Brick Red',
  dark_red: 'Burgundy',
  coral: 'Coral',
  salmon: 'Salmon',
  pink: 'Candy Pink',
  magenta: 'Magenta',

  orange: 'Orange',
  dark_orange: 'Burnt Orange',
  peach: 'Peach',
  skin: 'Light Skin',
  yellow: 'Sun Yellow',
  lemon: 'Lemon Yellow',
  gold: 'Gold Yellow',
  mustard: 'Mustard',

  lime: 'Lime Green',
  green: 'Grass Green',
  dark_green: 'Forest Green',
  olive: 'Olive Green',
  mint: 'Mint Green',
  teal: 'Teal',

  cyan: 'Cyan',
  ice_blue: 'Ice Blue',
  sky_blue: 'Sky Blue',
  blue: 'Cobalt Blue',
  indigo: 'Indigo',
  navy: 'Navy Blue',

  lavender: 'Lavender',
  purple: 'Purple',
  tan: 'Sand Tan',
  light_brown: 'Light Brown',
  brown: 'Chocolate Brown',
  dark_brown: 'Dark Brown',
  reddish_brown: 'Reddish Brown',
};

export function getLocalizedColorName(
  colorId: string,
  fallbackTrName: string,
  lang: Language,
): string {
  if (lang === 'en') {
    return PALETTE_EN_NAMES[colorId] ?? fallbackTrName;
  }
  return fallbackTrName;
}

export const PRESET_EN_META: Record<
  string,
  { name: string; title: string; description: string; tagline: string; category: string }
> = {
  'minecraft-tavuk': {
    name: 'Minecraft Chicken',
    title: 'Minecraft Chicken',
    tagline: 'Blocky body, angled wings, red comb, and yellow feet',
    description: 'Classic blocky chicken figure with white body, angled wings, orange beak, and red comb.',
    category: 'Games',
  },
  'sevimli-kedi': {
    name: 'Cute Orange Cat',
    title: 'Cute Orange Cat',
    tagline: 'Sitting tabby cat with cream belly, pink ears, and curled tail',
    description: 'Sitting orange tabby cat with cream belly, pink nose, and curved tail.',
    category: 'Animals',
  },
  'minik-penguen': {
    name: 'Mini Penguin',
    title: 'Mini Penguin',
    tagline: 'Chubby polar penguin with red scarf, white belly, and orange beak',
    description: 'Compact anthracite penguin with red scarf, snow-white belly, and orange beak.',
    category: 'Animals',
  },
  'masaustu-robot': {
    name: 'Desktop Robot',
    title: 'Desktop Robot',
    tagline: 'Cyan visor screen, cobalt armor, and tiny red antenna',
    description: 'Retro-modern cobalt and silver desktop companion robot with cyan visor and red antenna.',
    category: 'Space & Sci-Fi',
  },
  'minik-kaktus': {
    name: 'Mini Potted Cactus',
    title: 'Mini Potted Cactus',
    tagline: 'Terracotta pot with two-armed desert cactus and pink blossom',
    description: 'Decorative desktop cactus in a terracotta pot topped with a bright pink bloom.',
    category: 'Decor',
  },
  'minecraft-creeper': {
    name: 'Minecraft Creeper',
    title: 'Minecraft Creeper',
    tagline: 'Two-tone green blocky body, four stubby feet, and iconic face',
    description: 'Classic Creeper figure with four short feet, two-tone green body, and black pixel expression.',
    category: 'Games',
  },
  'minik-tilki': {
    name: 'Red Woodland Fox',
    title: 'Red Woodland Fox',
    tagline: 'Black-tipped pointed ears, white chest, and fluffy tail',
    description: 'Sitting red forest fox with white snout, black-tipped ears, and fluffy white-tipped tail.',
    category: 'Animals',
  },
  'sevimli-panda': {
    name: 'Bamboo Panda',
    title: 'Bamboo Panda',
    tagline: 'Black-and-white sitting panda with round ears and green bamboo',
    description: 'Cute sitting panda with dark eye patches, round ears, and a green bamboo stalk.',
    category: 'Animals',
  },
  'minik-astronot': {
    name: 'Mini Astronaut',
    title: 'Mini Astronaut',
    tagline: 'Gold visor helmet, white spacesuit, and oxygen backpack',
    description: 'Mini astronaut with reflective gold visor, life-support backpack, and chest console.',
    category: 'Space & Sci-Fi',
  },
  'uzay-roketi': {
    name: 'Classic Space Rocket',
    title: 'Classic Space Rocket',
    tagline: 'Four red fins, cyan porthole, and glowing flame nozzle',
    description: 'White fuselage space rocket resting on four red fins with cyan porthole and orange thruster.',
    category: 'Space & Sci-Fi',
  },
  'bebek-dinozor': {
    name: 'Green Baby Dino',
    title: 'Green Baby Dino',
    tagline: 'Cream belly, dark dorsal spikes, and tiny T-Rex arms',
    description: 'Standing baby dinosaur with dark green spikes, cream belly, and big expressive head.',
    category: 'Animals',
  },
  'mantar-evi': {
    name: 'Red Mushroom House',
    title: 'Red Mushroom House',
    tagline: 'White-spotted red dome roof and cozy wooden door',
    description: 'Storybook mushroom cottage on a green lawn with cream walls, wooden door, and spotted red cap.',
    category: 'Decor',
  },
  'minik-baykus': {
    name: 'Wise Mini Owl',
    title: 'Wise Mini Owl',
    tagline: 'Big yellow eyes, brown plumage, and tiny ear tufts',
    description: 'Charming desktop owl with oversized yellow eyes, sand-tan chest, and ear tufts.',
    category: 'Animals',
  },
  'retro-arcade': {
    name: 'Mini Arcade Cabinet',
    title: 'Mini Arcade Cabinet',
    tagline: 'Blue cabinet, cyan screen, red joystick, and glowing marquee',
    description: 'Retro tabletop arcade machine with cyan pixel screen, red joystick, yellow buttons, and marquee.',
    category: 'Games',
  },
};

export const CATEGORY_EN_MAP: Record<string, string> = {
  Tümü: 'All',
  Oyun: 'Games',
  Hayvan: 'Animals',
  'Uzay & Bilim': 'Space & Sci-Fi',
  Dekoratif: 'Decor',
};

export function getLocalizedCategory(catTr: string, lang: Language): string {
  return lang === 'en' ? CATEGORY_EN_MAP[catTr] ?? catTr : catTr;
}

export const STYLE_EN_SPECS: Record<
  DesignStyle,
  { label: string; shortLabel: string; hint: string }
> = {
  blockfig: {
    label: 'Block Figure',
    shortLabel: 'BlockFig',
    hint: 'Collectible big-head blocky character',
  },
  voxel: {
    label: 'Crisp Voxel',
    shortLabel: 'Voxel',
    hint: 'Sharp cubic volumes and crisp pixel details',
  },
  chibi: {
    label: 'Cute Chibi',
    shortLabel: 'Chibi',
    hint: 'Oversized head, soft rounded silhouette',
  },
  mini: {
    label: 'Simple Mini',
    shortLabel: 'Mini',
    hint: 'Minimal brick count with a clean silhouette',
  },
};

export const STYLE_TR_SHORT: Record<DesignStyle, string> = {
  blockfig: 'Küp Figür',
  voxel: 'Voxel',
  chibi: 'Chibi',
  mini: 'Mini',
};

export const SCALE_EN_SPECS: Record<
  ScalePreset,
  { label: string; shortLabel: string; rangeLabel: string; summary: string }
> = {
  compact: {
    label: 'Compact / Eco',
    shortLabel: 'Compact',
    rangeLabel: '10–14 studs · ~45–100 bricks',
    summary: 'Lowest filament usage and fastest print',
  },
  balanced: {
    label: 'Balanced Figure',
    shortLabel: 'Balanced',
    rangeLabel: '14–18 studs · ~85–160 bricks',
    summary: 'Ideal balance of detail and filament economy',
  },
  detailed: {
    label: 'Detailed Display',
    shortLabel: 'Detailed',
    rangeLabel: '18–24 studs · ~150–260 bricks',
    summary: 'Showcase volume and fine pixel detail',
  },
};

export const SCALE_TR_SHORT: Record<ScalePreset, string> = {
  compact: 'Kompakt',
  balanced: 'Dengeli',
  detailed: 'Detaylı',
};

export function getLocalizedPrinterName(
  printerId: string,
  fallbackTrName: string,
  lang: Language,
): string {
  if (lang === 'en' && printerId === 'custom') return 'Custom Bed';
  return fallbackTrName;
}

export function getLocalizedModelMeta(
  activePresetId: string | null,
  rawMeta: { title: string; description: string },
  lang: Language,
): { title: string; description: string } {
  if (
    lang === 'en' &&
    activePresetId &&
    Object.prototype.hasOwnProperty.call(PRESET_EN_META, activePresetId)
  ) {
    const enPreset = PRESET_EN_META[activePresetId];
    return { title: enPreset.title, description: enPreset.description };
  }
  return rawMeta;
}
