export interface PrinterBedPreset {
    id: string;
    name: string;
    shortLabel: string;
    widthMm: number;
    depthMm: number;
    heightMm: number;
}

export const PRINTER_BED_PRESETS: readonly PrinterBedPreset[] = [
    {
        id: "bambu-256",
        name: "Bambu Lab X1 / P1 / A1",
        shortLabel: "256×256 mm",
        widthMm: 256,
        depthMm: 256,
        heightMm: 256,
    },
    {
        id: "ender-220",
        name: "Ender-3 / Standart",
        shortLabel: "220×220 mm",
        widthMm: 220,
        depthMm: 220,
        heightMm: 250,
    },
    {
        id: "a1-mini",
        name: "Bambu Lab A1 Mini",
        shortLabel: "180×180 mm",
        widthMm: 180,
        depthMm: 180,
        heightMm: 180,
    },
    {
        id: "large-300",
        name: "Geniş Format Tabla",
        shortLabel: "300×300 mm",
        widthMm: 300,
        depthMm: 300,
        heightMm: 300,
    },
] as const;

export const LAYER_HEIGHT_OPTIONS = [0.12, 0.16, 0.2, 0.28] as const;

export const STL_MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

export type OverflowAxis = "X" | "Y" | "Z";

export interface StlMetrics {
    widthMm: number;
    depthMm: number;
    heightMm: number;
    triangleCount: number;
    volumeMm3: number;
    volumeCm3: number;
    estimatedWeightGrams: number;
    estimatedFilamentMeters: number;
    layerCount: number;
    estimatedPrintMinutes: number;
    fitsOnBed: boolean;
    overflowAxes: OverflowAxis[];
}

export type StlValidationResult =
    | { valid: true }
    | { valid: false; error: string };

/**
 * Validates uploaded STL file metadata before parsing.
 */
export function validateStlFile(
    fileName: string,
    byteLength: number,
    maxBytes: number = STL_MAX_FILE_BYTES,
): StlValidationResult {
    const trimmed = fileName.trim();
    if (!trimmed.toLowerCase().endsWith(".stl")) {
        return {
            valid: false,
            error: "Yalnızca .stl uzantılı 3B baskı dosyaları desteklenir.",
        };
    }
    if (byteLength <= 0) {
        return {
            valid: false,
            error: "Seçilen STL dosyası boş görünüyor.",
        };
    }
    if (byteLength > maxBytes) {
        return {
            valid: false,
            error: `STL dosyası en fazla ${Math.round(maxBytes / (1024 * 1024))} MB olabilir.`,
        };
    }
    return { valid: true };
}

// PLA physical constants for 1.75 mm filament
const PLA_DENSITY_G_PER_CM3 = 1.24;
const FILAMENT_RADIUS_CM = 0.175 / 2;
const FILAMENT_SECTION_CM2 = Math.PI * FILAMENT_RADIUS_CM * FILAMENT_RADIUS_CM;
const EFFECTIVE_SOLID_FACTOR = 0.88; // Accounts for typical 15-20% infill inside thicker walls

/**
 * Computes physical dimensions, signed volume, PLA mass, layer count, print
 * duration estimate, and printer bed fit from flat triangle vertex positions
 * oriented in Three.js Y-up space (X = width, Z = depth, Y = print height).
 */
export function analyzeStlGeometry(
    positions: ArrayLike<number>,
    bed: PrinterBedPreset,
    layerHeightMm: number,
): StlMetrics {
    const triangleCount = Math.floor(positions.length / 9);
    const safeLayerHeight = Math.max(0.04, layerHeightMm);

    if (triangleCount === 0) {
        return {
            widthMm: 0,
            depthMm: 0,
            heightMm: 0,
            triangleCount: 0,
            volumeMm3: 0,
            volumeCm3: 0,
            estimatedWeightGrams: 0,
            estimatedFilamentMeters: 0,
            layerCount: 0,
            estimatedPrintMinutes: 0,
            fitsOnBed: true,
            overflowAxes: [],
        };
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let signedVolume6 = 0;

    for (let i = 0; i < triangleCount * 9; i += 9) {
        const ax = positions[i];
        const ay = positions[i + 1];
        const az = positions[i + 2];

        const bx = positions[i + 3];
        const by = positions[i + 4];
        const bz = positions[i + 5];

        const cx = positions[i + 6];
        const cy = positions[i + 7];
        const cz = positions[i + 8];

        if (ax < minX) minX = ax;
        if (ax > maxX) maxX = ax;
        if (ay < minY) minY = ay;
        if (ay > maxY) maxY = ay;
        if (az < minZ) minZ = az;
        if (az > maxZ) maxZ = az;

        if (bx < minX) minX = bx;
        if (bx > maxX) maxX = bx;
        if (by < minY) minY = by;
        if (by > maxY) maxY = by;
        if (bz < minZ) minZ = bz;
        if (bz > maxZ) maxZ = bz;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cz < minZ) minZ = cz;
        if (cz > maxZ) maxZ = cz;

        // Signed tetrahedron volume * 6 = a · (b × c)
        const crossX = by * cz - bz * cy;
        const crossY = bz * cx - bx * cz;
        const crossZ = bx * cy - by * cx;
        signedVolume6 += ax * crossX + ay * crossY + az * crossZ;
    }

    const widthMm = Math.max(0, maxX - minX);
    const heightMm = Math.max(0, maxY - minY);
    const depthMm = Math.max(0, maxZ - minZ);

    const volumeMm3 = Math.abs(signedVolume6) / 6;
    const volumeCm3 = volumeMm3 / 1000;
    const effectiveVolumeCm3 = volumeCm3 * EFFECTIVE_SOLID_FACTOR;

    const estimatedWeightGrams = effectiveVolumeCm3 * PLA_DENSITY_G_PER_CM3;
    const estimatedFilamentMeters =
        effectiveVolumeCm3 / (FILAMENT_SECTION_CM2 * 100);

    const layerCount = Math.max(1, Math.ceil(heightMm / safeLayerHeight));

    // Volumetric extrusion flow rate scaled by layer height + per-layer travel/retraction overhead
    const effectiveFlowMm3PerSec = 6.2 * (safeLayerHeight / 0.2);
    const extrusionSeconds =
        (volumeMm3 * EFFECTIVE_SOLID_FACTOR) /
        Math.max(1.5, effectiveFlowMm3PerSec);
    const travelAndLayerOverheadSeconds = layerCount * 4.2 + 120; // includes heating & prime line
    const estimatedPrintMinutes = Math.max(
        1,
        Math.round((extrusionSeconds + travelAndLayerOverheadSeconds) / 60),
    );

    const overflowAxes: OverflowAxis[] = [];
    const toleranceMm = 0.05;
    if (widthMm > bed.widthMm + toleranceMm) overflowAxes.push("X");
    if (depthMm > bed.depthMm + toleranceMm) overflowAxes.push("Y");
    if (heightMm > bed.heightMm + toleranceMm) overflowAxes.push("Z");

    return {
        widthMm,
        depthMm,
        heightMm,
        triangleCount,
        volumeMm3,
        volumeCm3,
        estimatedWeightGrams,
        estimatedFilamentMeters,
        layerCount,
        estimatedPrintMinutes,
        fitsOnBed: overflowAxes.length === 0,
        overflowAxes,
    };
}

/**
 * Formats estimated print minutes in concise Turkish duration format.
 */
export function formatPrintDuration(totalMinutes: number): string {
    const rounded = Math.max(0, Math.round(totalMinutes));
    const hours = Math.floor(rounded / 60);
    const minutes = rounded % 60;
    if (hours === 0) {
        return `${minutes} dk`;
    }
    if (minutes === 0) {
        return `${hours} sa`;
    }
    return `${hours} sa ${minutes} dk`;
}

/**
 * Formats byte size into human-readable KB / MB string.
 */
export function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
