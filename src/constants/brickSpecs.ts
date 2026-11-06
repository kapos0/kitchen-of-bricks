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
    MAX_DEPTH: 8,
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
    { id: "black", name: "Siyah", hex: "#000000", rgb: [0, 0, 0], lab: [0, 0, 0] },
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
