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
