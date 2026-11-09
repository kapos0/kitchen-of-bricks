import type { BrickDimension, FilamentColor } from "@/types/brick";

export const PHYSICAL_SPECS = {
    STUD_PITCH_MM: 8.0,
    BRICK_HEIGHT_MM: 9.6,
    STUD_DIAMETER_MM: 4.8,
    STUD_HEIGHT_MM: 1.7,
    WALL_THICKNESS_MM: 1.5,
    INTER_BRICK_CLEARANCE_MM: 0.2,
} as const;

export const STUD_GRID_LIMITS = {
    MIN_DEPTH: 2,
    MAX_DEPTH: 48,
    MAX_WIDTH: 128,
} as const;

export const IMAGE_LIMITS = {
    MAX_FILE_SIZE_BYTES: 10 * 1024 * 1024,
    MAX_DIMENSION_PX: 8192,
} as const;

export const SUPPORT_COLOR_ID = "white";

export const BRICK_CATALOG: BrickDimension[] = [
    { id: "2x4", label: "2x4", widthStuds: 4, depthStuds: 2 },
    { id: "2x3", label: "2x3", widthStuds: 3, depthStuds: 2 },
    { id: "2x2", label: "2x2", widthStuds: 2, depthStuds: 2 },
    { id: "1x4", label: "1x4", widthStuds: 4, depthStuds: 1 },
    { id: "1x3", label: "1x3", widthStuds: 3, depthStuds: 1 },
    { id: "1x2", label: "1x2", widthStuds: 2, depthStuds: 1 },
    { id: "1x1", label: "1x1", widthStuds: 1, depthStuds: 1 },
];

export const DEFAULT_FILAMENT_PALETTE: FilamentColor[] = [
    { id: "white", name: "Beyaz", hex: "#FFFFFF", rgb: [255, 255, 255], lab: [100, 0, 0] },
    { id: "black", name: "Siyah", hex: "#111111", rgb: [17, 17, 17], lab: [5.2, 0, 0] },
    { id: "red", name: "Kırmızı", hex: "#DC143C", rgb: [220, 20, 60], lab: [47.03, 70.94, 33.59] },
    { id: "blue", name: "Mavi", hex: "#1E5AC8", rgb: [30, 90, 200], lab: [40.83, 22.93, -62.39] },
    { id: "yellow", name: "Sarı", hex: "#FFD700", rgb: [255, 215, 0], lab: [86.93, -1.92, 87.14] },
    { id: "green", name: "Yeşil", hex: "#228B22", rgb: [34, 139, 34], lab: [50.59, -49.59, 45.02] },
    { id: "orange", name: "Turuncu", hex: "#FF8C00", rgb: [255, 140, 0], lab: [69.48, 36.83, 75.49] },
    { id: "brown", name: "Kahverengi", hex: "#8B4513", rgb: [139, 69, 19], lab: [37.47, 26.45, 40.99] },
    { id: "beige", name: "Bej", hex: "#F5DEB3", rgb: [245, 222, 179], lab: [89.35, 1.51, 24] },
    { id: "light-blue", name: "Açık Mavi", hex: "#87CEEB", rgb: [135, 206, 235], lab: [79.21, -14.83, -21.28] },
    { id: "navy", name: "Lacivert", hex: "#19376E", rgb: [25, 55, 110], lab: [23.88, 10.05, -35.2] },
    { id: "gray", name: "Gri", hex: "#808080", rgb: [128, 128, 128], lab: [53.59, 0, 0] },
];

export const CLASSIC_BRICK_PALETTE: FilamentColor[] = [
    { id: "brick-white", name: "Klasik Beyaz", hex: "#FFFFFF", rgb: [255, 255, 255], lab: [100, 0, 0] },
    { id: "brick-black", name: "Klasik Siyah", hex: "#05131D", rgb: [5, 19, 29], lab: [6.1, -2.5, -6.8] },
    { id: "brick-red", name: "Klasik Kırmızı", hex: "#C91A09", rgb: [201, 26, 9], lab: [43.6, 62.4, 52.8] },
    { id: "brick-blue", name: "Klasik Mavi", hex: "#0055BF", rgb: [0, 85, 191], lab: [38.2, 13.9, -60.8] },
    { id: "brick-yellow", name: "Klasik Sarı", hex: "#F2CD37", rgb: [242, 205, 55], lab: [83.4, 2.4, 73.8] },
    { id: "brick-green", name: "Klasik Yeşil", hex: "#237841", rgb: [35, 120, 65], lab: [45.1, -41.2, 22.8] },
    { id: "brick-orange", name: "Klasik Turuncu", hex: "#FE8A18", rgb: [254, 138, 24], lab: [66.8, 41.2, 69.8] },
    { id: "brick-bright-light-orange", name: "Klasik Parlak Turuncu", hex: "#F8BB3D", rgb: [248, 187, 61], lab: [78.6, 12.3, 67.5] },
    { id: "brick-lime", name: "Klasik Fıstık Yeşili", hex: "#BBE90B", rgb: [187, 233, 11], lab: [85.9, -38.4, 82.2] },
    { id: "brick-tan", name: "Klasik Ten Rengi", hex: "#E4CD9E", rgb: [228, 205, 158], lab: [83.2, 1.8, 26.5] },
    { id: "brick-dark-tan", name: "Klasik Koyu Ten", hex: "#958A73", rgb: [149, 138, 115], lab: [57.8, 1.1, 14.2] },
    { id: "brick-medium-nougat", name: "Klasik Orta Nuga", hex: "#AA7D55", rgb: [170, 125, 85], lab: [55.6, 13.8, 29.5] },
    { id: "brick-brown", name: "Klasik Kızıl Kahve", hex: "#582A12", rgb: [88, 42, 18], lab: [23.1, 20.2, 23.9] },
    { id: "brick-light-gray", name: "Klasik Açık Gri", hex: "#A0A5A9", rgb: [160, 165, 169], lab: [67.8, -1.2, -2.5] },
    { id: "brick-dark-gray", name: "Klasik Koyu Gri", hex: "#6C6E68", rgb: [108, 110, 104], lab: [46.4, -1.8, 3.2] },
    { id: "brick-medium-azure", name: "Klasik Turkuaz", hex: "#36AEBF", rgb: [54, 174, 191], lab: [66.1, -26.3, -20.9] },
    { id: "brick-dark-blue", name: "Klasik Lacivert", hex: "#0A3463", rgb: [10, 52, 99], lab: [22.4, 2.5, -31.4] },
    { id: "brick-purple", name: "Klasik Mor", hex: "#81007B", rgb: [129, 0, 123], lab: [29.8, 59.8, -32.5] },
    { id: "brick-pink", name: "Klasik Parlak Pembe", hex: "#E4ADC8", rgb: [228, 173, 200], lab: [74.5, 25.1, -6.8] },
];

export const BAMBU_PLA_PALETTE: FilamentColor[] = [
    { id: "pla-white", name: "Bambu PLA Beyaz", hex: "#FFFFFF", rgb: [255, 255, 255], lab: [100, 0, 0] },
    { id: "pla-black", name: "Bambu PLA Siyah", hex: "#111111", rgb: [17, 17, 17], lab: [5.2, 0, 0] },
    { id: "pla-red", name: "Bambu PLA Kırmızı", hex: "#C81D25", rgb: [200, 29, 37], lab: [44.2, 63.8, 43.1] },
    { id: "pla-blue", name: "Bambu PLA Mavi", hex: "#1F51FF", rgb: [31, 81, 255], lab: [41.2, 33.1, -85.2] },
    { id: "pla-cyan", name: "Bambu PLA Camgöbeği", hex: "#00A6ED", rgb: [0, 166, 237], lab: [63.8, -13.5, -46.2] },
    { id: "pla-yellow", name: "Bambu PLA Sarı", hex: "#FFD100", rgb: [255, 209, 0], lab: [85.5, 3.8, 86.8] },
    { id: "pla-green", name: "Bambu PLA Yeşil", hex: "#008F39", rgb: [0, 143, 57], lab: [51.5, -52.8, 35.1] },
    { id: "pla-orange", name: "Bambu PLA Turuncu", hex: "#FF6B00", rgb: [255, 107, 0], lab: [63.2, 54.1, 69.8] },
    { id: "pla-purple", name: "Bambu PLA Mor", hex: "#7828C8", rgb: [120, 40, 200], lab: [36.2, 58.1, -68.4] },
    { id: "pla-magenta", name: "Bambu PLA Magenta", hex: "#EC008C", rgb: [236, 0, 140], lab: [51.8, 83.2, -14.2] },
    { id: "pla-silver", name: "Bambu PLA Gümüş/Gri", hex: "#8E9093", rgb: [142, 144, 147], lab: [60.2, -0.6, -1.8] },
    { id: "pla-brown", name: "Bambu PLA Kahverengi", hex: "#703816", rgb: [112, 56, 22], lab: [29.8, 23.1, 29.5] },
    { id: "pla-gold", name: "Bambu PLA İpeksi Altın", hex: "#D4AF37", rgb: [212, 175, 55], lab: [72.8, 3.8, 64.2] },
];

export const DEFAULT_CALIBRATION = {
    brightness: 0,
    contrast: 0,
    saturation: 0,
    temperature: 0,
    dithering: false,
    edgeSmoothing: true,
    colorOverrides: {},
} as const;

