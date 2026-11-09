export interface FilamentColor {
    id: string;
    name: string;
    hex: string;
    rgb: [number, number, number];
    lab: [number, number, number];
}

export interface BrickDimension {
    id: string;
    label: string;
    widthStuds: number;
    depthStuds: number;
}

export interface VoxelCell {
    x: number;
    y: number;
    z: number;
    colorId: string | null;
}

export interface PlacedBrick {
    uid: string;
    partId: string;
    colorId: string;
    x: number;
    y: number;
    z: number;
    widthStuds: number;
    depthStuds: number;
    isSupported: boolean;
}

export interface BuildLayer {
    layerIndex: number;
    bricks: PlacedBrick[];
    requiredPartsSummary: Record<string, number>;
}

export interface BOMItem {
    partId: string;
    partLabel: string;
    colorId: string;
    colorName: string;
    colorHex: string;
    count: number;
    widthStuds: number;
    depthStuds: number;
}

export interface PrinterConfig {
    bedWidthMm: number;
    bedDepthMm: number;
    studToleranceMm: number;
    partSpacingMm: number;
}

export type VolumeGenerationMode =
    | "CHARACTER_VOXEL" // 3B Karakter & Figür (Oyun, dizi, piksel karakterler - dolu gövde & uzuvlar)
    | "SCULPTED_ROUND"  // Yuvarlak / Organik Heykel (Dolu bombeli 3B hacim)
    | "CUP_REVOLVE"     // Kupa / Bardak (Silindirik 3B, kulplu & içi boşluklu)
    | "BAS_RELIEF"      // 3B Rölyef / Kabartma Tablo
    | "FLAT_EXTRUDE";   // Düz Ekstrüzyon (Klasik blok plaka)

export type PaletteType =
    | "ADAPTIVE"        // Görselden Akıllı Renkler
    | "CLASSIC_BRICK"   // Klasik Tuğla Paleti
    | "FILAMENT_PLA";   // 3D Yazıcı Filamentleri

export interface ColorCalibrationSettings {
    brightness: number; // -50 to 50
    contrast: number;   // -50 to 50
    saturation: number; // -50 to 50
    temperature: number; // -50 to 50 (warm/cool)
    dithering: boolean;
    edgeSmoothing?: boolean; // Dinamik kenar yumuşatma
    colorOverrides: Record<string, string>; // originalColorId -> newColorId
}
