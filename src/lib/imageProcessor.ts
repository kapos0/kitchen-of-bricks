import type { ColorCalibrationSettings, FilamentColor } from "@/types/brick";
import { IMAGE_LIMITS, STUD_GRID_LIMITS } from "@/constants/brickSpecs";

type LabColor = [number, number, number];
type Canvas = OffscreenCanvas | HTMLCanvasElement;
type CanvasContext =
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D;

export function rgbToLab(r: number, g: number, b: number): LabColor {
    const linearize = (value: number): number => {
        const normalized = value / 255;
        return normalized > 0.04045
            ? ((normalized + 0.055) / 1.055) ** 2.4
            : normalized / 12.92;
    };

    const red = linearize(r);
    const green = linearize(g);
    const blue = linearize(b);

    const x =
        (red * 0.4124564 + green * 0.3575761 + blue * 0.1804375) / 0.95047;
    const y = red * 0.2126729 + green * 0.7151522 + blue * 0.072175;
    const z = (red * 0.0193339 + green * 0.119192 + blue * 0.9503041) / 1.08883;

    const pivot = (value: number): number =>
        value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116;

    const xPivot = pivot(x);
    const yPivot = pivot(y);
    const zPivot = pivot(z);

    return [
        116 * yPivot - 16,
        500 * (xPivot - yPivot),
        200 * (yPivot - zPivot),
    ];
}

function describeRgb(r: number, g: number, b: number): string {
    const maximum = Math.max(r, g, b);
    const minimum = Math.min(r, g, b);
    const lightness = (maximum + minimum) / 510;
    const saturation =
        maximum === minimum
            ? 0
            : (maximum - minimum) / (255 - Math.abs(2 * lightness - 1) * 255);

    if (saturation < 0.12) {
        if (lightness < 0.15) return "Siyah";
        if (lightness > 0.88) return "Beyaz";
        return lightness < 0.5 ? "Koyu Gri" : "Açık Gri";
    }
    if (lightness < 0.2) return "Koyu Ton";
    if (lightness > 0.82) return "Açık Pastel";

    const hue =
        maximum === r
            ? ((g - b) / (maximum - minimum) + (g < b ? 6 : 0)) * 60
            : maximum === g
              ? ((b - r) / (maximum - minimum) + 2) * 60
              : ((r - g) / (maximum - minimum) + 4) * 60;
    const colorName =
        hue < 15 || hue >= 345
            ? "Kırmızı"
            : hue < 45
              ? "Turuncu"
              : hue < 70
                ? "Sarı"
                : hue < 165
                  ? "Yeşil"
                  : hue < 195
                    ? "Turkuaz"
                    : hue < 255
                      ? "Mavi"
                      : hue < 315
                        ? "Mor"
                        : "Pembe";
    return `${lightness < 0.38 ? "Koyu " : lightness > 0.7 ? "Açık " : ""}${colorName}`;
}

export function deltaE76(lab1: LabColor, lab2: LabColor): number {
    const deltaL = lab1[0] - lab2[0];
    const deltaA = lab1[1] - lab2[1];
    const deltaB = lab1[2] - lab2[2];

    return Math.sqrt(deltaL ** 2 + deltaA ** 2 + deltaB ** 2);
}

export function deltaE2000(
    lab1: LabColor,
    lab2: LabColor,
    kL = 2.0,
    kC = 1.0,
    kH = 1.0,
): number {
    const [L1, a1, b1] = lab1;
    const [L2, a2, b2] = lab2;

    const c1 = Math.sqrt(a1 * a1 + b1 * b1);
    const c2 = Math.sqrt(a2 * a2 + b2 * b2);
    const avgC = (c1 + c2) / 2;

    const G = 0.5 * (1 - Math.sqrt(avgC ** 7 / (avgC ** 7 + 25 ** 7)));
    const a1Prime = (1 + G) * a1;
    const a2Prime = (1 + G) * a2;

    const c1Prime = Math.sqrt(a1Prime * a1Prime + b1 * b1);
    const c2Prime = Math.sqrt(a2Prime * a2Prime + b2 * b2);

    let h1Prime = (Math.atan2(b1, a1Prime) * 180) / Math.PI;
    if (h1Prime < 0) h1Prime += 360;
    let h2Prime = (Math.atan2(b2, a2Prime) * 180) / Math.PI;
    if (h2Prime < 0) h2Prime += 360;

    const deltaLPrime = L2 - L1;
    const deltaCPrime = c2Prime - c1Prime;

    let deltahPrime = 0;
    if (c1Prime * c2Prime !== 0) {
        const diff = h2Prime - h1Prime;
        if (Math.abs(diff) <= 180) {
            deltahPrime = diff;
        } else if (diff > 180) {
            deltahPrime = diff - 360;
        } else {
            deltahPrime = diff + 360;
        }
    }
    const deltaHPrime =
        2 *
        Math.sqrt(c1Prime * c2Prime) *
        Math.sin(((deltahPrime / 2) * Math.PI) / 180);

    const avgLPrime = (L1 + L2) / 2;
    const avgCPrime = (c1Prime + c2Prime) / 2;

    let avgHPrime = h1Prime + h2Prime;
    if (c1Prime * c2Prime !== 0) {
        if (Math.abs(h1Prime - h2Prime) <= 180) {
            avgHPrime = (h1Prime + h2Prime) / 2;
        } else if (h1Prime + h2Prime < 360) {
            avgHPrime = (h1Prime + h2Prime + 360) / 2;
        } else {
            avgHPrime = (h1Prime + h2Prime - 360) / 2;
        }
    }

    const T =
        1 -
        0.17 * Math.cos(((avgHPrime - 30) * Math.PI) / 180) +
        0.24 * Math.cos((2 * avgHPrime * Math.PI) / 180) +
        0.32 * Math.cos(((3 * avgHPrime + 6) * Math.PI) / 180) -
        0.2 * Math.cos(((4 * avgHPrime - 63) * Math.PI) / 180);

    const deltaTheta = 30 * Math.exp(-(((avgHPrime - 275) / 25) ** 2));
    const RC = 2 * Math.sqrt(avgCPrime ** 7 / (avgCPrime ** 7 + 25 ** 7));
    const SL =
        1 +
        (0.015 * (avgLPrime - 50) ** 2) / Math.sqrt(20 + (avgLPrime - 50) ** 2);
    const SC = 1 + 0.045 * avgCPrime;
    const SH = 1 + 0.015 * avgCPrime * T;
    const RT = -Math.sin((2 * deltaTheta * Math.PI) / 180) * RC;

    const termL = deltaLPrime / (kL * SL);
    const termC = deltaCPrime / (kC * SC);
    const termH = deltaHPrime / (kH * SH);

    return Math.sqrt(termL ** 2 + termC ** 2 + termH ** 2 + RT * termC * termH);
}

export function applyColorCalibration(
    r: number,
    g: number,
    b: number,
    calibration?: Partial<ColorCalibrationSettings>,
): [number, number, number] {
    if (!calibration) return [r, g, b];
    const {
        brightness = 0,
        contrast = 0,
        saturation = 0,
        temperature = 0,
    } = calibration;

    if (
        brightness === 0 &&
        contrast === 0 &&
        saturation === 0 &&
        temperature === 0
    ) {
        return [r, g, b];
    }

    let curR = r;
    let curG = g;
    let curB = b;

    // 1. Brightness (-50 to +50 -> -127.5 to +127.5 offset)
    if (brightness !== 0) {
        const bOffset = brightness * 2.55;
        curR += bOffset;
        curG += bOffset;
        curB += bOffset;
    }

    // 2. Contrast (-50 to +50)
    if (contrast !== 0) {
        const cFactor =
            (259 * (contrast * 2 + 255)) / (255 * (259 - contrast * 2));
        curR = cFactor * (curR - 128) + 128;
        curG = cFactor * (curG - 128) + 128;
        curB = cFactor * (curB - 128) + 128;
    }

    // 3. Saturation (-50 to +50: -50=monochrome/grayscale, 0=neutral, +50=2x saturated)
    if (saturation !== 0) {
        const gray = 0.2989 * curR + 0.587 * curG + 0.114 * curB;
        const sFactor = 1 + saturation / 50;
        curR = gray + sFactor * (curR - gray);
        curG = gray + sFactor * (curG - gray);
        curB = gray + sFactor * (curB - gray);
    }

    // 4. Color Temperature (-50=cool/blue, +50=warm/amber-red)
    if (temperature !== 0) {
        curR += temperature * 1.2;
        curB -= temperature * 1.2;
    }

    const clampByte = (val: number): number =>
        Math.min(255, Math.max(0, Math.round(val)));

    return [clampByte(curR), clampByte(curG), clampByte(curB)];
}

interface PaletteShortcutCache {
    white?: FilamentColor;
    lightGray?: FilamentColor;
    darkGray?: FilamentColor;
    black?: FilamentColor;
    azure?: FilamentColor;
    blue?: FilamentColor;
    navy?: FilamentColor;
    purple?: FilamentColor;
    brown?: FilamentColor;
    tan?: FilamentColor;
    nougat?: FilamentColor;
    chromaticCandidates: FilamentColor[];
    rgbCache: Map<number, FilamentColor>;
}

const paletteLookupCache = new WeakMap<FilamentColor[], PaletteShortcutCache>();

function getPaletteCache(palette: FilamentColor[]): PaletteShortcutCache {
    const existing = paletteLookupCache.get(palette);
    if (existing) return existing;

    const byId = new Map(palette.map((p) => [p.id, p]));
    const findByIds = (ids: readonly string[]) => {
        for (const id of ids) {
            const match = byId.get(id);
            if (match) return match;
        }
        return undefined;
    };

    const entry: PaletteShortcutCache = {
        white: findByIds(["brick-white", "pla-white", "white"]),
        lightGray: findByIds(["brick-light-gray", "pla-silver", "gray"]),
        darkGray: findByIds(["brick-dark-gray", "gray"]),
        black: findByIds(["brick-black", "pla-black", "black"]),
        azure: findByIds(["brick-medium-azure", "pla-cyan", "cyan", "light-blue"]),
        blue: findByIds(["brick-blue", "pla-blue"]),
        navy: findByIds(["brick-dark-blue", "navy"]),
        purple: findByIds(["brick-dark-blue", "brick-purple", "pla-purple"]),
        brown: findByIds(["brick-brown", "pla-brown", "brown"]),
        tan: findByIds(["brick-tan", "beige"]),
        nougat: findByIds(["brick-medium-nougat", "brick-tan"]),
        chromaticCandidates: palette.filter(
            (filament) =>
                filament.id !== "brick-black" &&
                filament.id !== "brick-white" &&
                filament.id !== "pla-black" &&
                filament.id !== "pla-white",
        ),
        rgbCache: new Map<number, FilamentColor>(),
    };

    paletteLookupCache.set(palette, entry);
    return entry;
}

export function findNearestFilament(
    r: number,
    g: number,
    b: number,
    palette: FilamentColor[],
): FilamentColor {
    if (palette.length === 0) {
        throw new Error("Cannot find a nearest filament in an empty palette.");
    }

    const cache = getPaletteCache(palette);
    const cacheKey = ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
    const cached = cache.rgbCache.get(cacheKey);
    if (cached) {
        return cached;
    }

    const storeAndReturn = (result: FilamentColor): FilamentColor => {
        if (cache.rgbCache.size < 4096) {
            cache.rgbCache.set(cacheKey, result);
        }
        return result;
    };

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = max - min;
    const sat = max > 0 ? chroma / max : 0;

    // 1. ACHROMATIC COLORS (White, Light Gray, Dark Gray, Black)
    // Low saturation / low chroma pixels MUST NEVER match to chromatic colors like Cyan, Blue, Red, Green.
    if (sat < 0.15 || chroma < 18) {
        if (max >= 190 && cache.white) return storeAndReturn(cache.white);
        if (max >= 110 && cache.lightGray) return storeAndReturn(cache.lightGray);
        if (max >= 50 && cache.darkGray) return storeAndReturn(cache.darkGray);
        if (cache.black) return storeAndReturn(cache.black);
    }

    // 2. CYAN / TURQUOISE HUE (155 - 205 deg) with genuine color saturation
    let hue = 0;
    if (chroma > 0) {
        if (max === r) {
            hue = ((g - b) / chroma + (g < b ? 6 : 0)) * 60;
        } else if (max === g) {
            hue = ((b - r) / chroma + 2) * 60;
        } else {
            hue = ((r - g) / chroma + 4) * 60;
        }
    }

    if (hue >= 155 && hue <= 205 && sat >= 0.2 && cache.azure) {
        return storeAndReturn(cache.azure);
    }

    // 3. BLUE / DARK BLUE / NAVY HUE (205 - 260 deg) with saturation
    if (hue > 205 && hue <= 260 && sat >= 0.18) {
        if (max > 130 && b > 140 && cache.blue) {
            return storeAndReturn(cache.blue);
        }
        if (cache.navy) return storeAndReturn(cache.navy);
    }

    // 4. PURPLE / INDIGO HUE (260 - 315 deg)
    if (hue > 260 && hue <= 315 && sat >= 0.18 && cache.purple) {
        return storeAndReturn(cache.purple);
    }

    // 5. WARM TONES: Skin vs Hair vs Tan (15 - 48 deg, R > G and G > B)
    if (hue >= 15 && hue <= 48 && sat >= 0.15 && r > g && g > b) {
        if ((r < 54 || max < 54) && cache.brown) {
            return storeAndReturn(cache.brown);
        }
        if (max >= 185 && g >= 165 && cache.tan) {
            return storeAndReturn(cache.tan);
        }
        if (cache.nougat) {
            return storeAndReturn(cache.nougat);
        }
    }

    // 6. CIE DeltaE 2:1:1 (kL=2.0) Perceptual Color Matching
    const sourceLab = rgbToLab(r, g, b);
    const candidates =
        sat >= 0.2 && cache.chromaticCandidates.length > 0
            ? cache.chromaticCandidates
            : palette;
    let nearest = candidates[0];
    let nearestDistance = Infinity;

    for (const filament of candidates) {
        const distance = deltaE2000(sourceLab, filament.lab, 2.0);
        if (distance < nearestDistance) {
            nearest = filament;
            nearestDistance = distance;
        }
    }

    return storeAndReturn(nearest);
}

export function removeSolidBackground(
    imageData: ImageData,
    tolerance = 28,
): ImageData {
    const { width, height, data } = imageData;
    if (width < 2 || height < 2) return imageData;

    const cornerOffsets = [
        0,
        (width - 1) * 4,
        (height - 1) * width * 4,
        ((height - 1) * width + (width - 1)) * 4,
    ];

    let transparentCorners = 0;
    for (const offset of cornerOffsets) {
        if (data[offset + 3] < 128) transparentCorners += 1;
    }
    if (transparentCorners >= 2) {
        return imageData;
    }

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let cornerCount = 0;
    for (const offset of cornerOffsets) {
        if (data[offset + 3] >= 128) {
            rSum += data[offset];
            gSum += data[offset + 1];
            bSum += data[offset + 2];
            cornerCount += 1;
        }
    }
    if (cornerCount === 0) return imageData;

    const bgR = rSum / cornerCount;
    const bgG = gSum / cornerCount;
    const bgB = bSum / cornerCount;

    const visited = new Uint8Array(width * height);
    const queue: number[] = [];

    const isBgMatch = (idx: number): boolean => {
        const offset = idx * 4;
        if (data[offset + 3] < 128) return true;
        const dr = data[offset] - bgR;
        const dg = data[offset + 1] - bgG;
        const db = data[offset + 2] - bgB;
        return Math.sqrt(dr * dr + dg * dg + db * db) <= tolerance;
    };

    for (let x = 0; x < width; x += 1) {
        const topIdx = x;
        const botIdx = (height - 1) * width + x;
        if (isBgMatch(topIdx)) {
            visited[topIdx] = 1;
            queue.push(topIdx);
        }
        if (isBgMatch(botIdx)) {
            visited[botIdx] = 1;
            queue.push(botIdx);
        }
    }
    for (let y = 0; y < height; y += 1) {
        const leftIdx = y * width;
        const rightIdx = y * width + (width - 1);
        if (isBgMatch(leftIdx)) {
            visited[leftIdx] = 1;
            queue.push(leftIdx);
        }
        if (isBgMatch(rightIdx)) {
            visited[rightIdx] = 1;
            queue.push(rightIdx);
        }
    }

    let head = 0;
    while (head < queue.length) {
        const curr = queue[head++];
        const cx = curr % width;
        const cy = Math.floor(curr / width);

        const neighbors = [
            cy > 0 ? (cy - 1) * width + cx : -1,
            cy < height - 1 ? (cy + 1) * width + cx : -1,
            cx > 0 ? cy * width + (cx - 1) : -1,
            cx < width - 1 ? cy * width + (cx + 1) : -1,
        ];

        for (const n of neighbors) {
            if (n !== -1 && !visited[n] && isBgMatch(n)) {
                visited[n] = 1;
                queue.push(n);
            }
        }
    }

    const outData = new Uint8ClampedArray(data);
    for (let i = 0; i < visited.length; i += 1) {
        if (visited[i]) {
            outData[i * 4 + 3] = 0;
        }
    }

    return new ImageData(outData, width, height);
}

export function trimTransparentBounds(
    imageData: ImageData,
    alphaThreshold = 128,
): ImageData {
    const { width, height, data } = imageData;
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const alpha = data[(y * width + x) * 4 + 3];
            if (alpha >= alphaThreshold) {
                left = Math.min(left, x);
                top = Math.min(top, y);
                right = Math.max(right, x);
                bottom = Math.max(bottom, y);
            }
        }
    }

    if (right < left || bottom < top) {
        return new ImageData(1, 1);
    }

    const trimmedWidth = right - left + 1;
    const trimmedHeight = bottom - top + 1;
    const trimmedData = new Uint8ClampedArray(trimmedWidth * trimmedHeight * 4);

    for (let y = 0; y < trimmedHeight; y += 1) {
        const sourceStart = ((top + y) * width + left) * 4;
        const targetStart = y * trimmedWidth * 4;
        trimmedData.set(
            data.subarray(sourceStart, sourceStart + trimmedWidth * 4),
            targetStart,
        );
    }

    return new ImageData(trimmedData, trimmedWidth, trimmedHeight);
}

export async function getRecommendedTargetWidthStuds(
    file: File | Blob,
    autoRemoveBg = false,
): Promise<number> {
    validateImageFile(file);
    const bitmap = await createImageBitmap(file);
    try {
        validateImageDimensions(bitmap.width, bitmap.height);
        const source = createCanvas(bitmap.width, bitmap.height);
        source.context.drawImage(bitmap, 0, 0);
        let rawData = source.context.getImageData(
            0,
            0,
            bitmap.width,
            bitmap.height,
        );
        if (autoRemoveBg) {
            rawData = removeSolidBackground(rawData);
        }
        const bounds = trimTransparentBounds(rawData);
        const aspectRatio = bounds.width / Math.max(1, bounds.height);

        // Cute, chunky desktop brick proportions: 22 to 28 studs wide
        // Produces clean, charming, uncluttered models instead of noisy high-step mosaics
        let recommended: number;
        if (aspectRatio < 0.65) {
            recommended = 22;
        } else if (aspectRatio <= 1.35) {
            recommended = 24;
        } else if (aspectRatio <= 1.8) {
            recommended = 26;
        } else {
            recommended = 28;
        }

        // If the source image is tiny native pixel art (e.g., 16-24px sprite), respect its native width
        if (bounds.width < recommended && bounds.width >= 12) {
            recommended = bounds.width;
        }

        return Math.min(STUD_GRID_LIMITS.MAX_WIDTH, Math.max(16, recommended));
    } finally {
        bitmap.close();
    }
}

export async function extractImagePalette(
    file: File | Blob,
    maxColors = 24,
    autoRemoveBg = false,
    calibration?: ColorCalibrationSettings,
): Promise<FilamentColor[]> {
    if (!Number.isInteger(maxColors) || maxColors < 1) {
        throw new RangeError("maxColors must be a positive integer.");
    }

    validateImageFile(file);
    const bitmap = await createImageBitmap(file);
    try {
        validateImageDimensions(bitmap.width, bitmap.height);
        const source = createCanvas(bitmap.width, bitmap.height);
        source.context.drawImage(bitmap, 0, 0);
        let rawData = source.context.getImageData(
            0,
            0,
            bitmap.width,
            bitmap.height,
        );
        if (autoRemoveBg) {
            rawData = removeSolidBackground(rawData);
        }

        interface ColorBucket {
            totalWeight: number;
            rSum: number;
            gSum: number;
            bSum: number;
            maxSat: number;
            maxSatRgb: [number, number, number];
        }

        const buckets = new Map<string, ColorBucket>();

        for (let offset = 0; offset < rawData.data.length; offset += 4) {
            const alpha = rawData.data[offset + 3];
            // Filter out edge transition/halo pixels with alpha < 160 for cleaner palette extraction
            if (alpha < 160) {
                continue;
            }
            let r = rawData.data[offset];
            let g = rawData.data[offset + 1];
            let b = rawData.data[offset + 2];

            if (calibration) {
                [r, g, b] = applyColorCalibration(r, g, b, calibration);
            }

            const key = `${r >> 3}:${g >> 3}:${b >> 3}`;
            const weight = alpha / 255;
            const maxVal = Math.max(r, g, b);
            const minVal = Math.min(r, g, b);
            const sat = maxVal > 0 ? (maxVal - minVal) / maxVal : 0;
            const bucket = buckets.get(key);
            if (bucket) {
                bucket.totalWeight += weight;
                bucket.rSum += r * weight;
                bucket.gSum += g * weight;
                bucket.bSum += b * weight;
                if (sat > bucket.maxSat) {
                    bucket.maxSat = sat;
                    bucket.maxSatRgb = [r, g, b];
                }
            } else {
                buckets.set(key, {
                    totalWeight: weight,
                    rSum: r * weight,
                    gSum: g * weight,
                    bSum: b * weight,
                    maxSat: sat,
                    maxSatRgb: [r, g, b],
                });
            }
        }

        const rawCandidates = [...buckets.values()]
            .sort((a, b) => b.totalWeight - a.totalWeight)
            .map((bucket) => {
                const rgb: [number, number, number] =
                    bucket.maxSat > 0.15
                        ? bucket.maxSatRgb
                        : [
                              Math.round(bucket.rSum / bucket.totalWeight),
                              Math.round(bucket.gSum / bucket.totalWeight),
                              Math.round(bucket.bSum / bucket.totalWeight),
                          ];
                return {
                    rgb,
                    lab: rgbToLab(rgb[0], rgb[1], rgb[2]),
                    weight: bucket.totalWeight,
                };
            });

        // Select distinct colors using DeltaE2000 (kL=2.0) with threshold >= 12.0
        // Prevents muddy shadows from crowding out vibrant hues & highlights
        const distinctColors: typeof rawCandidates = [];
        for (const candidate of rawCandidates) {
            const isClose = distinctColors.some(
                (d) => deltaE2000(candidate.lab, d.lab, 2.0) < 12.0,
            );
            if (!isClose) {
                distinctColors.push(candidate);
                if (distinctColors.length >= maxColors) break;
            }
        }

        const colors = distinctColors
            .sort((a, b) => b.weight - a.weight)
            .slice(0, maxColors)
            .map((c) => {
                const [r, g, b] = c.rgb;
                const hex = `#${[r, g, b]
                    .map((val) => val.toString(16).padStart(2, "0"))
                    .join("")
                    .toUpperCase()}`;
                return {
                    id: `image-color-${hex.slice(1).toLowerCase()}`,
                    name: `${describeRgb(r, g, b)} (${hex})`,
                    hex,
                    rgb: [r, g, b] as [number, number, number],
                    lab: c.lab,
                };
            });

        if (colors.length === 0) {
            throw new Error("Görselde opak piksel bulunamadı.");
        }
        return colors;
    } finally {
        bitmap.close();
    }
}

export function applyDynamicEdgeSmoothing(
    grid2D: (string | null)[][],
    width: number,
    height: number,
): (string | null)[][] {
    const smoothed = grid2D.map((row) => [...row]);

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const current = grid2D[y][x];

            const north = y > 0 ? grid2D[y - 1][x] : null;
            const south = y < height - 1 ? grid2D[y + 1][x] : null;
            const west = x > 0 ? grid2D[y][x - 1] : null;
            const east = x < width - 1 ? grid2D[y][x + 1] : null;

            const solidNeighbors = [north, south, west, east].filter(
                (n) => n !== null,
            );

            // 1. Remove isolated single-stud floating specks (0 orthogonal solid neighbors)
            if (current !== null && solidNeighbors.length === 0) {
                smoothed[y][x] = null;
                continue;
            }

            // 2. Fill single-cell isolated notches/holes inside solid bodies (3 or 4 neighbors of same color)
            if (current === null && solidNeighbors.length >= 3) {
                const colorCounts = new Map<string, number>();
                for (const col of solidNeighbors) {
                    if (col) {
                        colorCounts.set(col, (colorCounts.get(col) ?? 0) + 1);
                    }
                }
                for (const [col, count] of colorCounts) {
                    if (count >= 3) {
                        smoothed[y][x] = col;
                        break;
                    }
                }
            }
        }
    }

    // Pass 2: Feature-preserving chromatic despeckle.
    // Removes stray isolated 1x1 photographic grain dots that match 0 orthogonal neighbors
    // while >= 3 orthogonal neighbors share the exact same solid color (preserves 2px eyes & clean lines).
    const cleaned = smoothed.map((row) => [...row]);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const current = smoothed[y][x];
            if (current === null) continue;

            const neighbors = [
                y > 0 ? smoothed[y - 1][x] : null,
                y < height - 1 ? smoothed[y + 1][x] : null,
                x > 0 ? smoothed[y][x - 1] : null,
                x < width - 1 ? smoothed[y][x + 1] : null,
            ];

            // Keep pixel if at least one orthogonal neighbor shares its color
            if (neighbors.some((n) => n === current)) {
                continue;
            }

            const counts = new Map<string, number>();
            for (const n of neighbors) {
                if (n !== null) {
                    counts.set(n, (counts.get(n) ?? 0) + 1);
                }
            }
            for (const [col, count] of counts) {
                if (count >= 3) {
                    cleaned[y][x] = col;
                    break;
                }
            }
        }
    }

    return cleaned;
}

function getDominantOpaquePixel(
    imageData: ImageData,
    targetX: number,
    targetY: number,
    targetWidth: number,
    targetHeight: number,
    enableEdgeSmoothing = true,
): [number, number, number, number] {
    const sourceWidth = imageData.width;
    const sourceHeight = imageData.height;
    const startX = Math.floor((targetX * sourceWidth) / targetWidth);
    const endX = Math.max(
        startX + 1,
        Math.ceil(((targetX + 1) * sourceWidth) / targetWidth),
    );
    const startY = Math.floor((targetY * sourceHeight) / targetHeight);
    const endY = Math.max(
        startY + 1,
        Math.ceil(((targetY + 1) * sourceHeight) / targetHeight),
    );

    const centerX = (startX + endX) / 2;
    const centerY = (startY + endY) / 2;
    const radiusSq = Math.max(
        1,
        ((endX - startX) ** 2 + (endY - startY) ** 2) / 4,
    );

    const buckets = new Map<
        string,
        { weight: number; red: number; green: number; blue: number }
    >();
    let opaquePixels = 0;

    for (let y = startY; y < Math.min(endY, sourceHeight); y += 1) {
        for (let x = startX; x < Math.min(endX, sourceWidth); x += 1) {
            const offset = (y * sourceWidth + x) * 4;
            const pixelAlpha = imageData.data[offset + 3];
            if (pixelAlpha < 128) {
                continue;
            }
            const red = imageData.data[offset];
            const green = imageData.data[offset + 1];
            const blue = imageData.data[offset + 2];
            const key = `${red >> 3}:${green >> 3}:${blue >> 3}`;

            // Dinamik Kenar Yumuşatma: Hücre merkezine yakın piksellere ağırlık vererek dış kenar halelenmesini ve merdivenleşmeyi önler
            let weight = pixelAlpha;
            if (enableEdgeSmoothing) {
                const distSq = (x - centerX) ** 2 + (y - centerY) ** 2;
                const spatialWeight =
                    0.5 + 0.5 * Math.exp(-distSq / (2 * radiusSq));
                weight *= spatialWeight;
            }

            const bucket = buckets.get(key);
            if (bucket) {
                bucket.weight += weight;
                bucket.red += red * weight;
                bucket.green += green * weight;
                bucket.blue += blue * weight;
            } else {
                buckets.set(key, {
                    weight,
                    red: red * weight,
                    green: green * weight,
                    blue: blue * weight,
                });
            }
            opaquePixels += 1;
        }
    }

    const totalSamplePixels =
        (Math.min(endY, sourceHeight) - startY) *
        (Math.min(endX, sourceWidth) - startX);
    if (totalSamplePixels <= 0 || opaquePixels === 0 || buckets.size === 0) {
        return [0, 0, 0, 0];
    }

    // Require at least 18% opaque coverage to avoid phantom single-pixel fringe bricks
    const coverage = opaquePixels / totalSamplePixels;
    if (coverage < 0.18) {
        return [0, 0, 0, 0];
    }

    const dominant = [...buckets.values()].reduce((current, candidate) =>
        candidate.weight > current.weight ? candidate : current,
    );
    return [
        Math.round(dominant.red / dominant.weight),
        Math.round(dominant.green / dominant.weight),
        Math.round(dominant.blue / dominant.weight),
        255,
    ];
}

function createCanvas(
    width: number,
    height: number,
): {
    canvas: Canvas;
    context: CanvasContext;
} {
    if (typeof OffscreenCanvas !== "undefined") {
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        if (!context) {
            throw new Error("Unable to create an OffscreenCanvas 2D context.");
        }
        return { canvas, context };
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("Unable to create an HTMLCanvasElement 2D context.");
    }
    return { canvas, context };
}

function validateImageFile(file: File | Blob): void {
    if (file.size > IMAGE_LIMITS.MAX_FILE_SIZE_BYTES) {
        throw new RangeError("Görsel dosyası 10 MB sınırını aşamaz.");
    }
}

function validateImageDimensions(width: number, height: number): void {
    if (
        width < 1 ||
        height < 1 ||
        width > IMAGE_LIMITS.MAX_DIMENSION_PX ||
        height > IMAGE_LIMITS.MAX_DIMENSION_PX
    ) {
        throw new RangeError(
            `Görsel boyutları ${IMAGE_LIMITS.MAX_DIMENSION_PX}x${IMAGE_LIMITS.MAX_DIMENSION_PX} pikseli aşamaz.`,
        );
    }
}

export async function processImageToStudGrid(
    file: File | Blob,
    targetWidthStuds: number,
    palette: FilamentColor[],
    alphaThreshold = 128,
    autoRemoveBg = false,
    calibration?: ColorCalibrationSettings,
): Promise<{
    grid2D: (string | null)[][];
    width: number;
    height: number;
}> {
    if (!Number.isSafeInteger(targetWidthStuds) || targetWidthStuds < 1) {
        throw new RangeError(
            "targetWidthStuds must be a positive safe integer.",
        );
    }
    if (targetWidthStuds > STUD_GRID_LIMITS.MAX_WIDTH) {
        throw new RangeError(
            `targetWidthStuds must not exceed ${STUD_GRID_LIMITS.MAX_WIDTH}.`,
        );
    }
    if (
        !Number.isInteger(alphaThreshold) ||
        alphaThreshold < 0 ||
        alphaThreshold > 255
    ) {
        throw new RangeError(
            "alphaThreshold must be an integer from 0 to 255.",
        );
    }
    if (palette.length === 0) {
        throw new Error("Cannot process an image with an empty palette.");
    }

    validateImageFile(file);
    const sourceBitmap = await createImageBitmap(file);
    try {
        validateImageDimensions(sourceBitmap.width, sourceBitmap.height);
        const sourceCanvas = createCanvas(
            sourceBitmap.width,
            sourceBitmap.height,
        );
        sourceCanvas.context.drawImage(sourceBitmap, 0, 0);
        let sourceImageData = sourceCanvas.context.getImageData(
            0,
            0,
            sourceBitmap.width,
            sourceBitmap.height,
        );
        if (autoRemoveBg) {
            sourceImageData = removeSolidBackground(sourceImageData);
        }
        const trimmedImageData = trimTransparentBounds(
            sourceImageData,
            alphaThreshold,
        );
        if (trimmedImageData.width < 1 || trimmedImageData.height < 1) {
            throw new Error(
                "Görselde geçerli bir nesne veya opak piksel bulunamadı.",
            );
        }
        const targetHeightStuds = Math.max(
            1,
            Math.round(
                (targetWidthStuds * trimmedImageData.height) /
                    trimmedImageData.width,
            ),
        );

        // Pre-sample calibrated cells into float buffer
        interface SampledCell {
            r: number;
            g: number;
            b: number;
            isOpaque: boolean;
        }

        const edgeSmoothing = calibration?.edgeSmoothing ?? true;

        const cellGrid: SampledCell[][] = [];
        for (let gridY = 0; gridY < targetHeightStuds; gridY += 1) {
            const sourceY = targetHeightStuds - 1 - gridY;
            const rowCells: SampledCell[] = [];

            for (let x = 0; x < targetWidthStuds; x += 1) {
                const [red, green, blue, alpha] = getDominantOpaquePixel(
                    trimmedImageData,
                    x,
                    sourceY,
                    targetWidthStuds,
                    targetHeightStuds,
                    edgeSmoothing,
                );
                if (alpha < alphaThreshold) {
                    rowCells.push({ r: 0, g: 0, b: 0, isOpaque: false });
                } else {
                    const [calR, calG, calB] = applyColorCalibration(
                        red,
                        green,
                        blue,
                        calibration,
                    );
                    rowCells.push({
                        r: calR,
                        g: calG,
                        b: calB,
                        isOpaque: true,
                    });
                }
            }
            cellGrid.push(rowCells);
        }

        const grid2D: (string | null)[][] = [];
        const overrides = calibration?.colorOverrides ?? {};

        if (calibration?.dithering) {
            for (let y = 0; y < targetHeightStuds; y += 1) {
                const row: (string | null)[] = [];
                for (let x = 0; x < targetWidthStuds; x += 1) {
                    const cell = cellGrid[y][x];
                    if (!cell.isOpaque) {
                        row.push(null);
                        continue;
                    }

                    const clampedR = Math.min(
                        255,
                        Math.max(0, Math.round(cell.r)),
                    );
                    const clampedG = Math.min(
                        255,
                        Math.max(0, Math.round(cell.g)),
                    );
                    const clampedB = Math.min(
                        255,
                        Math.max(0, Math.round(cell.b)),
                    );

                    const nearestFilament = findNearestFilament(
                        clampedR,
                        clampedG,
                        clampedB,
                        palette,
                    );
                    const finalColorId =
                        overrides[nearestFilament.id] ?? nearestFilament.id;
                    row.push(finalColorId);

                    // Diffuse quantization error to neighboring cells
                    const errR = cell.r - nearestFilament.rgb[0];
                    const errG = cell.g - nearestFilament.rgb[1];
                    const errB = cell.b - nearestFilament.rgb[2];

                    const distribute = (
                        dx: number,
                        dy: number,
                        weight: number,
                    ) => {
                        const nx = x + dx;
                        const ny = y + dy;
                        if (
                            ny >= 0 &&
                            ny < targetHeightStuds &&
                            nx >= 0 &&
                            nx < targetWidthStuds
                        ) {
                            const neighbor = cellGrid[ny][nx];
                            if (neighbor.isOpaque) {
                                neighbor.r += errR * (weight / 16);
                                neighbor.g += errG * (weight / 16);
                                neighbor.b += errB * (weight / 16);
                            }
                        }
                    };

                    distribute(1, 0, 7);
                    distribute(-1, 1, 3);
                    distribute(0, 1, 5);
                    distribute(1, 1, 1);
                }
                grid2D.push(row);
            }
        } else {
            for (let y = 0; y < targetHeightStuds; y += 1) {
                const row: (string | null)[] = [];
                for (let x = 0; x < targetWidthStuds; x += 1) {
                    const cell = cellGrid[y][x];
                    if (!cell.isOpaque) {
                        row.push(null);
                        continue;
                    }
                    const nearestFilament = findNearestFilament(
                        cell.r,
                        cell.g,
                        cell.b,
                        palette,
                    );
                    const finalColorId =
                        overrides[nearestFilament.id] ?? nearestFilament.id;
                    row.push(finalColorId);
                }
                grid2D.push(row);
            }
        }

        const finalGrid = edgeSmoothing
            ? applyDynamicEdgeSmoothing(
                  grid2D,
                  targetWidthStuds,
                  targetHeightStuds,
              )
            : grid2D;

        return {
            grid2D: finalGrid,
            width: targetWidthStuds,
            height: targetHeightStuds,
        };
    } finally {
        sourceBitmap.close();
    }
}
