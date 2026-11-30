import type { ModelStyle, PixelGrid } from './types';

export interface PresetModel {
  id: string;
  name: string;
  subtitle: string;
  defaultStyle: ModelStyle;
  defaultHollow: boolean;
  grid: PixelGrid;
}

const CHAR_MAP: Record<string, string | null> = {
  '.': null,
  'W': 'white',
  'L': 'light_gray',
  'D': 'dark_gray',
  'K': 'black',
  'R': 'red',
  'O': 'orange',
  'Y': 'yellow',
  'C': 'cream',
  'M': 'caramel',
  'B': 'brown',
  'G': 'green',
  'T': 'mint',
  'S': 'sky',
  'U': 'blue',
  'P': 'purple',
  'I': 'pink',
};

function parseArt(rows: string[]): PixelGrid {
  const height = rows.length;
  const width = rows[0].length;
  const cells: (string | null)[] = [];
  for (const row of rows) {
    for (let i = 0; i < width; i++) {
      const ch = row[i] ?? '.';
      cells.push(CHAR_MAP[ch] ?? null);
    }
  }
  return { width, height, cells };
}

export const PRESET_MODELS: PresetModel[] = [
  {
    id: 'sevimli-kedi',
    name: 'Sevimli Kedi',
    subtitle: 'Turuncu kedi figürü',
    defaultStyle: 'figure',
    defaultHollow: false,
    grid: parseArt([
      '..OO........OO..',
      '.OIOO......OOIO.',
      '.OIIOOOOOOOOIIO.',
      '.OOOMOOOOOOMOOO.',
      '.OOOOOOOOOOOOOO.',
      '.OOOWKOOOOOWKOO.',
      '.OOOKKOOOOOKKOO.',
      '.OOOOOOIIOOOOOO.',
      '..OOCCWWWWCCOO..',
      '...OOCWWWWCOO...',
      '...OORRRRRROO...',
      '..OOOCWWWWCOOO..',
      '..OOOCWWWWCOOO..',
      '..OOOCWWWWCOOO.',
      '...OOCWWWWCOO...',
      '...WW......WW...',
    ].map((r) => r.padEnd(16, '.'))),
  },
  {
    id: 'sevimli-penguen',
    name: 'Minik Penguen',
    subtitle: 'Siyah-beyaz penguen',
    defaultStyle: 'figure',
    defaultHollow: false,
    grid: parseArt([
      '.....KKKKKK.....',
      '...KKKKKKKKKK...',
      '..KKKKKKKKKKKK..',
      '..KKKWWKKWWKKK..',
      '..KKWKKWWKKWKK..',
      '..KKWWWWWWWWKK..',
      '..KKWIIYYIIWKK..',
      '..KKKWWYYWWKKK..',
      '.KKKKWWWWWWKKKK.',
      '.KKKWWWWWWWWKKK.',
      '.KKKWWWWWWWWKKK.',
      '.KKKWWWWWWWWKKK.',
      '..KKWWWWWWWWKK..',
      '...KKWWWWWWKK...',
      '...KKKKKKKKKK...',
      '...OOO....OOO...',
    ]),
  },
  {
    id: 'kupa-bardak',
    name: 'Kalpli Blok',
    subtitle: 'Kırmızı kalpli desen',
    defaultStyle: 'figure',
    defaultHollow: false,
    grid: parseArt([
      '.CCCCCCCCCCCCCC.',
      '.CCCCCCCCCCCCCC.',
      '.UUUUUUUUUUUUUU.',
      '.CCCCCCCCCCCCCC.',
      '.CCCCRRCCRRCCCC.',
      '.CCCRRRRRRRRCCC.',
      '.CCCRRRRRRRRCCC.',
      '.CCCCRRRRRRCCCC.',
      '.CCCCCRRRRCCCCC.',
      '.CCCCCCRRCCCCCC.',
      '.CCCCCCCCCCCCCC.',
      '.UUUUUUUUUUUUUU.',
      '.SSSSSSSSSSSSSS.',
      '.UUUUUUUUUUUUUU.',
      '.CCCCCCCCCCCCCC.',
      '.CCCCCCCCCCCCCC.',
    ]),
  },
  {
    id: 'minik-robot',
    name: 'Minik Robot',
    subtitle: 'Antenli masaüstü robot',
    defaultStyle: 'figure',
    defaultHollow: false,
    grid: parseArt([
      '.......OO.......',
      '.......LL.......',
      '....SSSSSSSS....',
      '...SWWWWWWWWS...',
      '...SWKKSWKKWS...',
      '...SWWWWWWWWS...',
      '...SWWOOOOOWS...',
      '....SSSSSSSS....',
      '......DDDD......',
      '..TTSSSSSSSSST..',
      '..TTSWWWWWWSTT..',
      '..TTSWROOOWSTT..',
      '..TTSWWWWWWSTT..',
      '....SSSSSSSS....',
      '....DDD..DDD....',
      '...DDDD..DDDD...',
    ]),
  },
];
