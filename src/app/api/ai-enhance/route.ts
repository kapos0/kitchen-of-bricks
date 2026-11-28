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
export const maxDuration = 60;

const AI_IMAGE_MODEL = "gemini-3.1-flash-lite-image";
const AI_REQUEST_TIMEOUT_MS = 45_000;
const SAFE_OUTPUT_MIME_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
]);

class AiTimeoutError extends Error {
    constructor() {
        super("AI_REQUEST_TIMEOUT");
        this.name = "AiTimeoutError";
    }
}

async function withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    signal?: AbortSignal,
): Promise<T> {
    if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
    }

    let timerId: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timerId = setTimeout(() => {
            reject(new AiTimeoutError());
        }, timeoutMs);

        if (signal) {
            onAbort = () => {
                reject(new DOMException("Aborted", "AbortError"));
            };
            signal.addEventListener("abort", onAbort, { once: true });
        }
    });

    try {
        return await Promise.race([promise, timeoutPromise]);
    } finally {
        if (timerId !== undefined) {
            clearTimeout(timerId);
        }
        if (signal && onAbort) {
            signal.removeEventListener("abort", onAbort);
        }
    }
}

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

    if (
        error instanceof AiTimeoutError ||
        rawMessage === "AI_REQUEST_TIMEOUT"
    ) {
        return {
            status: 504,
            message:
                "AI servisi yanıt vermekte gecikti (zaman aşımı). Lütfen tekrar deneyin.",
            retryable: false,
        };
    }

    if (
        (error instanceof Error && error.name === "AbortError") ||
        rawMessage === "Aborted"
    ) {
        return {
            status: 499,
            message: "AI görsel isteği iptal edildi.",
            retryable: false,
        };
    }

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
                response = await withTimeout(
                    ai.models.generateContent({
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
                    }),
                    AI_REQUEST_TIMEOUT_MS,
                    request.signal,
                );
                lastError = null;
                break;
            } catch (err) {
                lastError = err;
                const classified = classifyGeminiError(err);
                if (
                    !classified.retryable ||
                    attempt === 1 ||
                    request.signal.aborted
                ) {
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

        const primaryCandidate = response.candidates?.[0];
        const parts = primaryCandidate?.content?.parts ?? [];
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
            const finishReason = String(primaryCandidate?.finishReason ?? "");
            const safetyBlocked =
                finishReason === "SAFETY" ||
                finishReason === "IMAGE_SAFETY" ||
                finishReason === "PROHIBITED_CONTENT" ||
                finishReason === "BLOCKLIST";
            return NextResponse.json(
                {
                    error: safetyBlocked
                        ? "AI güvenlik filtresi bu görsel için çizim üretemedi. Farklı bir stil veya fotoğraf deneyebilirsiniz."
                        : "AI modeli bu denemede görsel döndüremedi. Lütfen tekrar deneyin.",
                },
                { status: safetyBlocked ? 422 : 502 },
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
