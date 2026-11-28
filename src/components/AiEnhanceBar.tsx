"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import {
    AlertCircle,
    Eye,
    Loader2,
    RefreshCw,
    RotateCcw,
    Sparkles,
    X,
} from "lucide-react";
import { useBrickStore } from "@/store/useBrickStore";
import {
    AI_STYLE_LABELS,
    type AiEnhanceStyle,
} from "@/lib/aiEnhanceHelper";

export function AiEnhanceBar() {
    const sourceFile = useBrickStore((state) => state.sourceFile);
    const originalSourceFile = useBrickStore(
        (state) => state.originalSourceFile,
    );
    const selectedSampleId = useBrickStore((state) => state.selectedSampleId);
    const layers = useBrickStore((state) => state.layers);
    const isProcessing = useBrickStore((state) => state.isProcessing);
    const isAiEnhanced = useBrickStore((state) => state.isAiEnhanced);
    const aiEnhancedPreviewUrl = useBrickStore(
        (state) => state.aiEnhancedPreviewUrl,
    );
    const aiEnhanceStyle = useBrickStore((state) => state.aiEnhanceStyle);
    const appliedAiStyle = useBrickStore((state) => state.appliedAiStyle);
    const aiStyleCache = useBrickStore((state) => state.aiStyleCache);
    const isAiEnhancing = useBrickStore((state) => state.isAiEnhancing);
    const aiEnhanceError = useBrickStore((state) => state.aiEnhanceError);

    const setAiEnhanceStyle = useBrickStore((state) => state.setAiEnhanceStyle);
    const enhanceWithAi = useBrickStore((state) => state.enhanceWithAi);
    const cancelAiEnhance = useBrickStore((state) => state.cancelAiEnhance);
    const revertToOriginalImage = useBrickStore(
        (state) => state.revertToOriginalImage,
    );
    const clearAiEnhanceError = useBrickStore(
        (state) => state.clearAiEnhanceError,
    );

    const [showCompareModal, setShowCompareModal] = useState(false);

    const originalPreviewUrl = useMemo(() => {
        if (!showCompareModal || !originalSourceFile) {
            return null;
        }
        return URL.createObjectURL(originalSourceFile);
    }, [showCompareModal, originalSourceFile]);

    useEffect(() => {
        if (!originalPreviewUrl) return;
        return () => {
            URL.revokeObjectURL(originalPreviewUrl);
        };
    }, [originalPreviewUrl]);

    useEffect(() => {
        if (!showCompareModal) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setShowCompareModal(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [showCompareModal]);

    // Yalnızca kullanıcı kendi fotoğrafını yükleyip model oluşturduktan sonra görünür
    const isUserUploadedPhoto =
        Boolean(sourceFile) && selectedSampleId === null;
    const isVisible =
        isUserUploadedPhoto &&
        (layers.length > 0 || isAiEnhancing || isAiEnhanced);
    if (!isVisible) {
        return null;
    }

    const selectedStyleLabel = AI_STYLE_LABELS[aiEnhanceStyle];
    const appliedStyleLabel = appliedAiStyle
        ? AI_STYLE_LABELS[appliedAiStyle]
        : null;
    const isDifferentStyleSelected =
        isAiEnhanced && appliedAiStyle !== aiEnhanceStyle;

    return (
        <>
            <div className="mb-3 shrink-0 space-y-2">
                <div
                    className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2 shadow-sm transition ${
                        isAiEnhanced
                            ? "border-emerald-200 bg-emerald-50/80"
                            : "border-indigo-200/80 bg-gradient-to-r from-indigo-50/90 via-white to-blue-50/70"
                    }`}
                >
                    <div className="flex min-w-0 items-center gap-2.5">
                        {isAiEnhanced && aiEnhancedPreviewUrl ? (
                            <button
                                type="button"
                                onClick={() => setShowCompareModal(true)}
                                className="group relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-emerald-300 bg-white shadow-xs transition hover:ring-2 hover:ring-emerald-400"
                                aria-label="AI çizimini orijinal görselle karşılaştır"
                                title="Orijinal ve AI çizimini karşılaştır"
                            >
                                <Image
                                    src={aiEnhancedPreviewUrl}
                                    alt="AI tarafından yeniden çizilen blok karakter"
                                    fill
                                    sizes="36px"
                                    referrerPolicy="no-referrer"
                                    className="object-contain"
                                />
                            </button>
                        ) : (
                            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-600 text-white shadow-xs">
                                <Sparkles className="h-4 w-4" />
                            </div>
                        )}

                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-900">
                                    {isAiEnhancing
                                        ? `AI görseli ${selectedStyleLabel} tarzında yeniden çiziyor...`
                                        : isAiEnhanced
                                          ? "AI ile Blok Karakter Olarak İyileştirildi"
                                          : "Gerçek yüz veya karmaşık görsel mi?"}
                                </span>
                                {isAiEnhanced && !isAiEnhancing && appliedStyleLabel && (
                                    <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                        {appliedStyleLabel}
                                    </span>
                                )}
                            </div>
                            <p className="truncate text-[11px] text-slate-600">
                                {isAiEnhancing
                                    ? "Yeni çizim hazır olunca 3B brick modeli otomatik güncellenecek."
                                    : isDifferentStyleSelected
                                      ? `${selectedStyleLabel} stilini görmek için sağdaki çizim butonuna basın.`
                                      : isAiEnhanced
                                        ? "Orijinal fotoğrafınız korundu; başka bir stil deneyebilir veya orijinale dönebilirsiniz."
                                        : "Fotoğrafını AI ile az renkli, tatlı Minecraft Voxel veya Lego tarzında baştan çizip çok daha temiz bir 3B model elde et."}
                            </p>
                        </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <select
                            aria-label="AI çizim stili"
                            value={aiEnhanceStyle}
                            disabled={isAiEnhancing}
                            onChange={(event) =>
                                setAiEnhanceStyle(
                                    event.target.value as AiEnhanceStyle,
                                )
                            }
                            className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 shadow-xs focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                        >
                            <option value="minecraft">
                                Minecraft Voxel{aiStyleCache.minecraft ? " ✓" : ""}
                            </option>
                            <option value="lego">
                                Lego Tarzı{aiStyleCache.lego ? " ✓" : ""}
                            </option>
                            <option value="chibi-voxel">
                                Sevimli Voxel Figür{aiStyleCache["chibi-voxel"] ? " ✓" : ""}
                            </option>
                        </select>

                        {isAiEnhanced && aiEnhancedPreviewUrl && !isAiEnhancing && (
                            <button
                                type="button"
                                onClick={() => setShowCompareModal(true)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
                            >
                                <Eye className="h-3.5 w-3.5" />
                                <span>Karşılaştır</span>
                            </button>
                        )}

                        {isAiEnhanced && !isAiEnhancing && (
                            <button
                                type="button"
                                onClick={() => revertToOriginalImage()}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800"
                            >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>Orijinale Dön</span>
                            </button>
                        )}

                        {isAiEnhancing && (
                            <button
                                type="button"
                                onClick={() => cancelAiEnhance()}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-700 shadow-xs transition hover:bg-rose-50"
                            >
                                <X className="h-3.5 w-3.5" />
                                <span>İptal</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => void enhanceWithAi(true)}
                            disabled={isAiEnhancing || isProcessing}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:bg-indigo-400"
                        >
                            {isAiEnhancing ? (
                                <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    <span>AI Çiziyor...</span>
                                </>
                            ) : isDifferentStyleSelected ? (
                                <>
                                    <Sparkles className="h-3.5 w-3.5" />
                                    <span>{selectedStyleLabel} ile Çiz</span>
                                </>
                            ) : isAiEnhanced ? (
                                <>
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    <span>AI ile Yeniden Çiz</span>
                                </>
                            ) : (
                                <>
                                    <Sparkles className="h-3.5 w-3.5" />
                                    <span>AI ile İyileştir</span>
                                </>
                            )}
                        </button>
                    </div>
                </div>

                {aiEnhanceError && (
                    <div
                        role="alert"
                        className="flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
                    >
                        <div className="flex items-start gap-2">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                            <span>{aiEnhanceError}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => clearAiEnhanceError()}
                            aria-label="Hata mesajını kapat"
                            className="rounded p-0.5 text-rose-500 transition hover:bg-rose-100 hover:text-rose-700"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    </div>
                )}
            </div>

            {showCompareModal && aiEnhancedPreviewUrl && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="ai-compare-modal-title"
                    onClick={() => setShowCompareModal(false)}
                >
                    <div
                        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                            <div>
                                <h3
                                    id="ai-compare-modal-title"
                                    className="text-sm font-bold text-slate-900"
                                >
                                    Orijinal Görsel ve AI Blok Çizimi
                                </h3>
                                <p className="text-xs text-slate-500">
                                    3B brick modeli sağdaki AI blok çizimi
                                    kullanılarak oluşturuldu.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowCompareModal(false)}
                                aria-label="Karşılaştırma penceresini kapat"
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                            <div className="space-y-2">
                                <span className="block text-xs font-semibold text-slate-600">
                                    Orijinal Görsel
                                </span>
                                <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                                    {originalPreviewUrl ? (
                                        <Image
                                            src={originalPreviewUrl}
                                            alt="Kullanıcının yüklediği orijinal görsel"
                                            fill
                                            sizes="(max-width: 640px) 100vw, 320px"
                                            referrerPolicy="no-referrer"
                                            className="object-contain p-2"
                                        />
                                    ) : (
                                        <span className="text-xs text-slate-400">
                                            Önizleme yükleniyor...
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-2">
                                <span className="block text-xs font-semibold text-emerald-700">
                                    AI Blok Karakter Çizimi
                                </span>
                                <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-emerald-200 bg-white p-2">
                                    <Image
                                        src={aiEnhancedPreviewUrl}
                                        alt="AI tarafından Minecraft tarzında yeniden çizilen görsel"
                                        fill
                                        sizes="(max-width: 640px) 100vw, 320px"
                                        referrerPolicy="no-referrer"
                                        className="object-contain p-2"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                            <button
                                type="button"
                                onClick={() => {
                                    setShowCompareModal(false);
                                    revertToOriginalImage();
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Orijinale Dön
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowCompareModal(false)}
                                className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                            >
                                Kapat
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
