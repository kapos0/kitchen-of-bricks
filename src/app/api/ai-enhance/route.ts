import { NextRequest, NextResponse } from "next/server";
import { IMAGE_LIMITS } from "@/constants/brickSpecs";
import {
    buildBrickRedrawPrompt,
    normalizeAiAspectRatio,
    normalizeAiEnhanceStyle,
    validateUploadedImageBuffer,
} from "@/lib/aiEnhanceHelper";
import { getGeminiServerClient } from "@/lib/geminiServer";

export const runtime = "nodejs";

const AI_IMAGE_MODEL = "gemini-3.1-flash-lite-image";
const SAFE_OUTPUT_MIME_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
]);

interface UpstreamErrorInfo {
    status: number;
    message: string;
    retryable: boolean;
}

function classifyGeminiError(error: unknown): UpstreamErrorInfo {
    const rawMessage =
        error instanceof Error ? error.message : String(error ?? "");
    const statusCode =
        typeof (error as { status?: unknown })?.status === "number"
            ? (error as { status: number }).status
            : undefined;

    if (rawMessage === "GEMINI_API_KEY_MISSING") {
        return {
            status: 503,
            message:
                "AI servisi için API anahtarı yapılandırılmamış. Lütfen Settings > Secrets panelinden GEMINI_API_KEY ayarını kontrol edin.",
            retryable: false,
        };
    }

    if (
        statusCode === 403 ||
        rawMessage.includes("PERMISSION_DENIED") ||
        rawMessage.includes("API_KEY_INVALID") ||
        rawMessage.includes("API key not valid")
    ) {
        return {
            status: 403,
            message:
                "Gemini API anahtarı geçersiz veya yetkisiz. Lütfen Settings > Secrets panelinden geçerli bir ücretli API anahtarı seçin.",
            retryable: false,
        };
    }

    if (
        statusCode === 429 ||
        rawMessage.includes("RESOURCE_EXHAUSTED") ||
        rawMessage.includes("quota")
    ) {
        return {
            status: 429,
            message:
                "AI görsel üretimi için kota sınırına ulaşıldı. Daha yüksek kota için Settings > Secrets panelinden faturalandırması açık bir API anahtarı seçebilir veya biraz sonra tekrar deneyebilirsiniz.",
            retryable: false,
        };
    }

    if (statusCode === 404 || rawMessage.includes("NOT_FOUND")) {
        return {
            status: 502,
            message:
                "Görsel düzenleme modeline şu anda ulaşılamadı. Lütfen tekrar deneyin.",
            retryable: false,
        };
    }

    if (
        (statusCode !== undefined && statusCode >= 500) ||
        rawMessage.includes("fetch failed") ||
        rawMessage.includes("ECONNRESET") ||
        rawMessage.includes("ETIMEDOUT")
    ) {
        return {
            status: 502,
            message:
                "AI servisinde geçici bir bağlantı sorunu oluştu. Lütfen tekrar deneyin.",
            retryable: true,
        };
    }

    return {
        status: 500,
        message:
            "Görsel AI ile yeniden çizilirken beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.",
        retryable: false,
    };
}

export async function POST(request: NextRequest) {
    try {
        const contentType = request.headers.get("content-type") ?? "";
        if (!contentType.toLowerCase().includes("multipart/form-data")) {
            return NextResponse.json(
                { error: "İstek multipart/form-data formatında olmalıdır." },
                { status: 400 },
            );
        }

        const contentLengthHeader = request.headers.get("content-length");
        if (contentLengthHeader) {
            const declaredLength = Number(contentLengthHeader);
            // Allow up to 256 KB overhead for multipart boundaries and form fields
            const maxMultipartBytes =
                IMAGE_LIMITS.MAX_FILE_SIZE_BYTES + 256 * 1024;
            if (Number.isFinite(declaredLength) && declaredLength > maxMultipartBytes) {
                return NextResponse.json(
                    {
                        error: `Görsel dosyası en fazla ${Math.round(IMAGE_LIMITS.MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB olabilir.`,
                    },
                    { status: 413 },
                );
            }
        }

        const formData = await request.formData();
        const uploaded = formData.get("image");
        if (!(uploaded instanceof File)) {
            return NextResponse.json(
                { error: "Lütfen iyileştirmek için bir görsel dosyası gönderin." },
                { status: 400 },
            );
        }

        if (uploaded.size > IMAGE_LIMITS.MAX_FILE_SIZE_BYTES) {
            return NextResponse.json(
                {
                    error: `Görsel dosyası en fazla ${Math.round(IMAGE_LIMITS.MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB olabilir.`,
                },
                { status: 413 },
            );
        }

        const rawBytes = new Uint8Array(await uploaded.arrayBuffer());
        const validation = validateUploadedImageBuffer(
            rawBytes,
            uploaded.type,
            IMAGE_LIMITS.MAX_FILE_SIZE_BYTES,
        );
        if (!validation.valid) {
            return NextResponse.json(
                { error: validation.error },
                { status: 400 },
            );
        }

        const style = normalizeAiEnhanceStyle(formData.get("style"));
        const aspectRatio = normalizeAiAspectRatio(formData.get("aspectRatio"));
        const prompt = buildBrickRedrawPrompt(style);
        const base64Image = Buffer.from(rawBytes).toString("base64");

        const ai = getGeminiServerClient();

        let response = null;
        let lastError: unknown = null;

        for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
                response = await ai.models.generateContent({
                    model: AI_IMAGE_MODEL,
                    contents: {
                        parts: [
                            {
                                inlineData: {
                                    data: base64Image,
                                    mimeType: validation.mimeType,
                                },
                            },
                            {
                                text: prompt,
                            },
                        ],
                    },
                    config: {
                        imageConfig: {
                            aspectRatio,
                        },
                    },
                });
                lastError = null;
                break;
            } catch (err) {
                lastError = err;
                const classified = classifyGeminiError(err);
                if (!classified.retryable || attempt === 1) {
                    throw err;
                }
                await new Promise((resolve) =>
                    setTimeout(resolve, 750 * (attempt + 1)),
                );
            }
        }

        if (lastError || !response) {
            throw lastError ?? new Error("Empty response from image model");
        }

        const parts = response.candidates?.[0]?.content?.parts ?? [];
        let outputBase64: string | null = null;
        let outputMime = "image/png";

        for (const part of parts) {
            if (part.inlineData?.data) {
                outputBase64 = part.inlineData.data;
                const candidateMime = (
                    part.inlineData.mimeType ?? "image/png"
                ).toLowerCase();
                if (SAFE_OUTPUT_MIME_TYPES.has(candidateMime)) {
                    outputMime = candidateMime;
                }
                break;
            }
        }

        if (!outputBase64) {
            return NextResponse.json(
                {
                    error: "AI modeli yeni bir görsel üretemedi. Lütfen farklı bir görselle tekrar deneyin.",
                },
                { status: 502 },
            );
        }

        return NextResponse.json({
            imageDataUrl: `data:${outputMime};base64,${outputBase64}`,
            mimeType: outputMime,
            style,
            aspectRatio,
        });
    } catch (error) {
        const classified = classifyGeminiError(error);
        console.error("[/api/ai-enhance] failed:", classified.status);
        return NextResponse.json(
            { error: classified.message },
            { status: classified.status },
        );
    }
}
