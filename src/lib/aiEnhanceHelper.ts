export type AiEnhanceStyle = "minecraft" | "lego" | "chibi-voxel";
export type AiAspectRatio = "1:1" | "3:4" | "4:3";

export const ALLOWED_AI_STYLES: readonly AiEnhanceStyle[] = [
    "minecraft",
    "lego",
    "chibi-voxel",
];

export const ALLOWED_AI_ASPECT_RATIOS: readonly AiAspectRatio[] = [
    "1:1",
    "3:4",
    "4:3",
];

export const ALLOWED_IMAGE_MIME_TYPES = [
    "image/png",
    "image/jpeg",
    "image/webp",
] as const;

export type SupportedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export function normalizeAiEnhanceStyle(raw: unknown): AiEnhanceStyle {
    if (
        typeof raw === "string" &&
        (ALLOWED_AI_STYLES as readonly string[]).includes(raw)
    ) {
        return raw as AiEnhanceStyle;
    }
    return "minecraft";
}

export function normalizeAiAspectRatio(raw: unknown): AiAspectRatio {
    if (
        typeof raw === "string" &&
        (ALLOWED_AI_ASPECT_RATIOS as readonly string[]).includes(raw)
    ) {
        return raw as AiAspectRatio;
    }
    return "1:1";
}

export function pickAspectRatioForDimensions(
    width: number,
    height: number,
): AiAspectRatio {
    if (!Number.isFinite(width) || !Number.isFinite(height) || height <= 0) {
        return "1:1";
    }
    const ratio = width / height;
    if (ratio < 0.85) {
        return "3:4";
    }
    if (ratio > 1.2) {
        return "4:3";
    }
    return "1:1";
}

export function detectImageMimeFromBytes(
    bytes: Uint8Array,
): SupportedImageMimeType | null {
    if (bytes.byteLength < 12) {
        return null;
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
    ) {
        return "image/png";
    }

    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return "image/jpeg";
    }

    // WEBP: "RIFF" .... "WEBP"
    if (
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return "image/webp";
    }

    return null;
}

export function validateUploadedImageBuffer(
    bytes: Uint8Array,
    declaredMimeType: string,
    maxBytes: number,
):
    | { valid: true; mimeType: SupportedImageMimeType }
    | { valid: false; error: string } {
    if (bytes.byteLength === 0) {
        return { valid: false, error: "Yüklenen görsel dosyası boş." };
    }
    if (bytes.byteLength > maxBytes) {
        return {
            valid: false,
            error: "Görsel dosyası izin verilen maksimum boyutu (10 MB) aşıyor.",
        };
    }

    const detectedMime = detectImageMimeFromBytes(bytes);
    if (!detectedMime) {
        return {
            valid: false,
            error: "Geçersiz veya desteklenmeyen görsel formatı. Lütfen PNG, JPG veya WEBP yükleyin.",
        };
    }

    const normalizedDeclared = declaredMimeType.toLowerCase().trim();
    const isAllowedDeclared =
        normalizedDeclared === "" ||
        normalizedDeclared === "application/octet-stream" ||
        normalizedDeclared === "image/jpg" ||
        (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
            normalizedDeclared,
        );

    if (!isAllowedDeclared) {
        return {
            valid: false,
            error: "Desteklenmeyen dosya türü. Sadece PNG, JPG ve WEBP kabul edilir.",
        };
    }

    return { valid: true, mimeType: detectedMime };
}

export function buildBrickRedrawPrompt(style: AiEnhanceStyle): string {
    const sharedConstraints = [
        "STRICT SIMPLICITY & COLOR RULES FOR CLEAN 3D BRICK CONVERSION:",
        "- USE ONLY 5 TO 7 FLAT, SOLID, BRIGHT COLORS MAXIMUM (pick from classic clean toy colors: pure white, dark black, red, bright blue, navy, turquoise, yellow, orange, green, warm light peach/tan skin, brown, light gray). Never introduce muddy mid-tones or dozens of shades.",
        "- 100% FLAT UNSHADED COLOR AREAS: NO gradients, NO soft shadows, NO directional lighting highlights, NO glossy reflections, NO ambient occlusion, NO fabric/skin noise, NO thin black sketch outlines.",
        "- Keep the main subject unmistakably recognizable (hair style & color, skin tone, main outfit colors, glasses/hat if present), but simplify all tiny busy details into cute, bold, large, readable color blocks.",
        "- CUTE, CHUNKY TOY PROPORTIONS: slightly larger charming head, simple clear expressive eyes, thick sturdy torso and limbs, bold cohesive silhouette with NO thin dangling hairs, floating dots, or tiny accessories.",
        "- STRAIGHT FRONT ORTHOGRAPHIC VIEW centered on a 100% PURE FLAT SOLID WHITE (#FFFFFF) background with clean white margins on all sides.",
        "- NO background scenery, NO ground/floor, NO cast drop shadow, NO text, NO watermark, NO frame.",
    ].join("\n");

    if (style === "lego") {
        return [
            "Redraw the subject of this image as an adorable, ultra-clean LEGO BrickHeadz / classic LEGO minifigure style collectible toy character.",
            "- Give the character charming blocky collectible-toy proportions: a cute oversized square-block head, iconic simple friendly dot eyes and minimal happy smile, chunky blocky hair, and a clean compact blocky torso and legs.",
            "- Keep the illustration super cute, cheerful, and toy-like—simplified into large flat solid plastic-brick color zones with zero complex textures or realistic shading.",
            sharedConstraints,
        ].join("\n");
    }

    if (style === "chibi-voxel") {
        return [
            "Redraw the subject of this image as a cute, charming chibi 3D voxel toy figurine with clean chunky proportions.",
            "- Turn complex facial features into a sweet minimalist voxel face (simple clear eyes, tiny cute smile/beard, bold clean hair block) and chunky simplified clothing blocks.",
            "- Keep shapes adorable, simple, and uncluttered with large clean flat color regions.",
            sharedConstraints,
        ].join("\n");
    }

    return [
        "Redraw the subject of this image as a cute, crisp, ultra-clean Minecraft-style blocky voxel toy character.",
        "- Transform realistic faces, pets, or complex photos into charming cubic geometry: a clean square head, friendly iconic pixel eyes (crisp white + dark pupil), bold blocky hair/beard, and clean rectangular torso and arms.",
        "- Eliminate all photographic clutter and shading—use only clean, cheerful, flat solid voxel color blocks so every section converts cleanly into a neat 3D brick model.",
        sharedConstraints,
    ].join("\n");
}

export const AI_STYLE_LABELS: Record<AiEnhanceStyle, string> = {
    minecraft: "Minecraft Voxel",
    lego: "Lego Tarzı",
    "chibi-voxel": "Sevimli Voxel",
};

const MAX_AI_UPLOAD_EDGE_PX = 1024;

export async function prepareImageForAiUpload(file: File): Promise<{
    uploadBlob: Blob;
    uploadFilename: string;
    aspectRatio: AiAspectRatio;
}> {
    if (
        typeof createImageBitmap !== "function" ||
        (typeof OffscreenCanvas === "undefined" &&
            typeof document === "undefined")
    ) {
        return {
            uploadBlob: file,
            uploadFilename: file.name || "photo.png",
            aspectRatio: "1:1",
        };
    }

    let bitmap: ImageBitmap | null = null;
    try {
        bitmap = await createImageBitmap(file);
        const aspectRatio = pickAspectRatioForDimensions(
            bitmap.width,
            bitmap.height,
        );
        const maxEdge = Math.max(bitmap.width, bitmap.height);

        // If already compact and reasonably sized, send as-is
        if (maxEdge <= MAX_AI_UPLOAD_EDGE_PX && file.size <= 1_500_000) {
            return {
                uploadBlob: file,
                uploadFilename: file.name || "photo.png",
                aspectRatio,
            };
        }

        const scale = Math.min(1, MAX_AI_UPLOAD_EDGE_PX / maxEdge);
        const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
        const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

        if (typeof OffscreenCanvas !== "undefined") {
            const canvas = new OffscreenCanvas(targetWidth, targetHeight);
            const ctx = canvas.getContext("2d");
            if (ctx) {
                ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
                const resizedBlob = await canvas.convertToBlob({
                    type: "image/png",
                });
                if (resizedBlob.size > 0 && resizedBlob.size < file.size) {
                    const cleanName = (file.name || "photo").replace(
                        /\.[^.]+$/,
                        "",
                    );
                    return {
                        uploadBlob: resizedBlob,
                        uploadFilename: `${cleanName}.png`,
                        aspectRatio,
                    };
                }
            }
        } else if (typeof document !== "undefined") {
            const canvas = document.createElement("canvas");
            canvas.width = targetWidth;
            canvas.height = targetHeight;
            const ctx = canvas.getContext("2d");
            if (ctx) {
                ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
                const resizedBlob = await new Promise<Blob | null>((resolve) =>
                    canvas.toBlob(resolve, "image/png"),
                );
                if (
                    resizedBlob &&
                    resizedBlob.size > 0 &&
                    resizedBlob.size < file.size
                ) {
                    const cleanName = (file.name || "photo").replace(
                        /\.[^.]+$/,
                        "",
                    );
                    return {
                        uploadBlob: resizedBlob,
                        uploadFilename: `${cleanName}.png`,
                        aspectRatio,
                    };
                }
            }
        }

        return {
            uploadBlob: file,
            uploadFilename: file.name || "photo.png",
            aspectRatio,
        };
    } catch {
        return {
            uploadBlob: file,
            uploadFilename: file.name || "photo.png",
            aspectRatio: "1:1",
        };
    } finally {
        bitmap?.close();
    }
}

export function dataUrlToFile(dataUrl: string, fileName: string): File {
    const commaIndex = dataUrl.indexOf(",");
    if (commaIndex === -1) {
        throw new Error("Geçersiz görsel verisi alındı.");
    }
    const header = dataUrl.slice(0, commaIndex);
    const base64 = dataUrl.slice(commaIndex + 1);
    const mimeMatch = /^data:(image\/(?:png|jpeg|webp));base64$/i.exec(header);
    const mimeType = mimeMatch ? mimeMatch[1].toLowerCase() : "image/png";

    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i += 1) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return new File([bytes], fileName, { type: mimeType });
}
