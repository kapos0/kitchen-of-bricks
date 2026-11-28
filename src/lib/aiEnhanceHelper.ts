export type AiEnhanceStyle = "minecraft" | "chibi-voxel";
export type AiAspectRatio = "1:1" | "3:4" | "4:3";

export const ALLOWED_AI_STYLES: readonly AiEnhanceStyle[] = [
    "minecraft",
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
        "CRITICAL REQUIREMENTS FOR 3D VOXEL BRICK CONVERSION:",
        "- Keep the main subject's recognizable identity, hairstyle, hair color, skin tone, clothing colors, glasses, hat, or key accessories from the original image.",
        "- Place the subject centered on a COMPLETELY PURE, FLAT SOLID WHITE (#FFFFFF) background with generous clean margins on all four sides.",
        "- NO background scenery, NO floor, NO cast shadow, NO drop shadow, NO text, NO border, NO watermark, NO extra floating props.",
        "- Use BOLD, FLAT, SOLID COLOR BLOCKS with crisp hard pixel/block edges and minimal shading—avoid photorealistic skin pores, soft gradients, lens blur, haze, or dark muddy shadows.",
        "- Keep the silhouette bold, thick, cohesive, and structurally solid (no hair-thin strands or tiny disconnected dots) so every part converts cleanly into buildable 3D bricks.",
        "- Front-facing (or very slight 3/4) full upper-body or full-body pose matching the framing of the original image.",
    ].join("\n");

    if (style === "chibi-voxel") {
        return [
            "Redraw the subject of this image as a cute, stylized blocky 3D voxel figurine designed to be built out of colorful plastic building bricks.",
            "- Transform any realistic human face or complex photo into a clean, charming geometric voxel head with big simple blocky eyes (2x1 crisp white + dark pupil), minimal cute mouth/beard shapes, and clear hair blocks.",
            "- Simplify clothing and body into clean, chunky cuboid blocks with vibrant distinct solid colors.",
            sharedConstraints,
        ].join("\n");
    }

    return [
        "Redraw the subject of this image as a crisp, iconic Minecraft-style blocky voxel character (similar to classic cubic block-game characters).",
        "- Transform realistic human faces, pets, or complex objects into clean cubic/blocky geometry: a clean square cuboid head, iconic simple pixel eyes (crisp white sclera + dark square iris/pupil), simple blocky hair/beard/eyebrows, and clean rectangular torso and arms.",
        "- Simplify all complex photographic textures into clean pixel-art / voxel color blocks with clear, distinct hues (e.g., clear skin tone, clear hair color, clear shirt/jacket color, clear pants color).",
        "- Make sure the character looks unmistakably like the original person or subject, just reimagined cleanly as a vibrant, buildable Minecraft-style blocky character.",
        sharedConstraints,
    ].join("\n");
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
