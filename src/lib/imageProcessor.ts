import type { FilamentColor } from "@/types/brick";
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

    const x = (red * 0.4124564 + green * 0.3575761 + blue * 0.1804375) / 0.95047;
    const y = red * 0.2126729 + green * 0.7151522 + blue * 0.072175;
    const z =
        (red * 0.0193339 + green * 0.119192 + blue * 0.9503041) /
        1.08883;

    const pivot = (value: number): number =>
        value > 0.008856
            ? Math.cbrt(value)
            : 7.787 * value + 16 / 116;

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
            : (maximum - minimum) /
              (255 - Math.abs(2 * lightness - 1) * 255);

    if (saturation < 0.12) {
        if (lightness < 0.2) return "Koyu gri";
        if (lightness > 0.85) return "Beyaz";
        return "Gri";
    }
    if (lightness < 0.2) return "Koyu";
    if (lightness > 0.78) return "Açık";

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
              : hue < 75
                ? "Sarı"
                : hue < 165
                  ? "Yeşil"
                  : hue < 255
                    ? "Mavi"
                    : hue < 345
                      ? "Mor"
                      : "Kırmızı";
    return `${lightness < 0.42 ? "Koyu " : ""}${colorName}`;
}

export function deltaE76(lab1: LabColor, lab2: LabColor): number {
    const deltaL = lab1[0] - lab2[0];
    const deltaA = lab1[1] - lab2[1];
    const deltaB = lab1[2] - lab2[2];

    return Math.sqrt(deltaL ** 2 + deltaA ** 2 + deltaB ** 2);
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

    const sourceLab = rgbToLab(r, g, b);
    let nearest = palette[0];
    let nearestDistance = deltaE76(sourceLab, nearest.lab);

    for (const filament of palette.slice(1)) {
        const distance = deltaE76(sourceLab, filament.lab);
        if (distance < nearestDistance) {
            nearest = filament;
            nearestDistance = distance;
        }
    }

    return nearest;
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
    file: File,
): Promise<number> {
    validateImageFile(file);
    const bitmap = await createImageBitmap(file);
    try {
        validateImageDimensions(bitmap.width, bitmap.height);
        const source = createCanvas(bitmap.width, bitmap.height);
        source.context.drawImage(bitmap, 0, 0);
        const bounds = trimTransparentBounds(
            source.context.getImageData(0, 0, bitmap.width, bitmap.height),
        );
        const pixelArea = bounds.width * bounds.height;
        const recommended = Math.round(Math.sqrt(pixelArea) / 18);

        return Math.min(STUD_GRID_LIMITS.MAX_WIDTH, Math.max(1, recommended));
    } finally {
        bitmap.close();
    }
}

export async function extractImagePalette(
    file: File,
    maxColors = 24,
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
        const imageData = source.context.getImageData(
            0,
            0,
            bitmap.width,
            bitmap.height,
        );
        const buckets = new Map<string, { count: number; rgb: [number, number, number] }>();
        for (let offset = 0; offset < imageData.data.length; offset += 4) {
            const alpha = imageData.data[offset + 3];
            if (alpha < 128) {
                continue;
            }
            const rgb: [number, number, number] = [
                imageData.data[offset],
                imageData.data[offset + 1],
                imageData.data[offset + 2],
            ];
            const key = `${rgb[0] >> 3}:${rgb[1] >> 3}:${rgb[2] >> 3}`;
            const bucket = buckets.get(key);
            if (bucket) {
                bucket.count += alpha;
                bucket.rgb = [
                    Math.round((bucket.rgb[0] + rgb[0]) / 2),
                    Math.round((bucket.rgb[1] + rgb[1]) / 2),
                    Math.round((bucket.rgb[2] + rgb[2]) / 2),
                ];
            } else {
                buckets.set(key, { count: alpha, rgb });
            }
        }

        const colors = [...buckets.values()]
            .sort((first, second) => second.count - first.count)
            .slice(0, maxColors)
            .map((bucket) => {
                const [r, g, b] = bucket.rgb;
                const hex = `#${[r, g, b]
                    .map((channel) => channel.toString(16).padStart(2, "0"))
                    .join("")
                    .toUpperCase()}`;
                return {
                    id: `image-color-${hex.slice(1).toLowerCase()}`,
                    name: `${describeRgb(r, g, b)} (${hex})`,
                    hex,
                    rgb: bucket.rgb,
                    lab: rgbToLab(r, g, b),
                };
            });

        if (colors.length === 0) {
            throw new Error("The uploaded image contains no opaque pixels.");
        }
        return colors;
    } finally {
        bitmap.close();
    }
}

function getDominantOpaquePixel(
    imageData: ImageData,
    targetX: number,
    targetY: number,
    targetWidth: number,
    targetHeight: number,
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
            const weight = pixelAlpha;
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

    if (opaquePixels === 0 || buckets.size === 0) {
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

function createCanvas(width: number, height: number): {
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

function validateImageFile(file: File): void {
    if (file.size > IMAGE_LIMITS.MAX_FILE_SIZE_BYTES) {
        throw new RangeError("PNG file must not exceed 10 MB.");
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
            `Image dimensions must not exceed ${IMAGE_LIMITS.MAX_DIMENSION_PX}x${IMAGE_LIMITS.MAX_DIMENSION_PX} pixels.`,
        );
    }
}

export async function processImageToStudGrid(
    file: File,
    targetWidthStuds: number,
    palette: FilamentColor[],
    alphaThreshold = 128,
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
        throw new RangeError("alphaThreshold must be an integer from 0 to 255.");
    }
    if (palette.length === 0) {
        throw new Error("Cannot process an image with an empty palette.");
    }

    validateImageFile(file);
    const sourceBitmap = await createImageBitmap(file);
    try {
        validateImageDimensions(sourceBitmap.width, sourceBitmap.height);
        const sourceCanvas = createCanvas(sourceBitmap.width, sourceBitmap.height);
        sourceCanvas.context.drawImage(sourceBitmap, 0, 0);
        const sourceImageData = sourceCanvas.context.getImageData(
            0,
            0,
            sourceBitmap.width,
            sourceBitmap.height,
        );
        const trimmedImageData = trimTransparentBounds(
            sourceImageData,
            alphaThreshold,
        );
        if (trimmedImageData.width < 1 || trimmedImageData.height < 1) {
            throw new Error("The uploaded image contains no opaque pixels.");
        }
        const targetHeightStuds = Math.max(
            1,
            Math.round(
                (targetWidthStuds * trimmedImageData.height) /
                    trimmedImageData.width,
            ),
        );
        const grid2D: (string | null)[][] = [];

        for (let gridY = 0; gridY < targetHeightStuds; gridY += 1) {
            const sourceY = targetHeightStuds - 1 - gridY;
            const row: (string | null)[] = [];

            for (let x = 0; x < targetWidthStuds; x += 1) {
                const [red, green, blue, alpha] = getDominantOpaquePixel(
                    trimmedImageData,
                    x,
                    sourceY,
                    targetWidthStuds,
                    targetHeightStuds,
                );
                if (alpha < alphaThreshold) {
                    row.push(null);
                    continue;
                }

                const nearestFilament = findNearestFilament(
                    red,
                    green,
                    blue,
                    palette,
                );
                row.push(nearestFilament.id);
            }

            grid2D.push(row);
        }

        return {
            grid2D,
            width: targetWidthStuds,
            height: targetHeightStuds,
        };
    } finally {
        sourceBitmap.close();
    }
}
