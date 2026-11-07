"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
    AlertCircle,
    AlertTriangle,
    ChevronLeft,
    ChevronRight,
    Eye,
    Ghost,
    Info,
    Layers as LayersIcon,
    Pause,
    Play,
    ShieldCheck,
    SkipBack,
    SkipForward,
    Sparkles,
} from "lucide-react";
import { PHYSICAL_SPECS } from "@/constants/brickSpecs";
import {
    analyzeLayerIntegrity,
} from "@/lib/structuralIntegrity";
import { useBrickStore } from "@/store/useBrickStore";

export type LayerViewMode = "CUMULATIVE" | "SINGLE_LAYER" | "WITH_GHOST";

interface LayerIntegrityBarProps {
    layerViewMode: LayerViewMode;
    setLayerViewMode: (mode: LayerViewMode) => void;
    showIntegrityColors: boolean;
    setShowIntegrityColors: (show: boolean | ((prev: boolean) => boolean)) => void;
    onLayerChanged?: () => void;
}

export function LayerIntegrityBar({
    layerViewMode,
    setLayerViewMode,
    showIntegrityColors,
    setShowIntegrityColors,
    onLayerChanged,
}: LayerIntegrityBarProps) {
    const layers = useBrickStore((state) => state.layers);
    const currentStepLayer = useBrickStore((state) => state.currentStepLayer);
    const setCurrentStepLayer = useBrickStore((state) => state.setCurrentStepLayer);

    const [isPlaying, setIsPlaying] = useState(false);
    const [playSpeed, setPlaySpeed] = useState<1 | 2>(1);
    const [showIntegrityModal, setShowIntegrityModal] = useState(false);

    const totalLayers = layers.length;
    const currentLayer = layers[currentStepLayer];

    // Structural integrity report for current layer relative to layer below
    const integrityReport = useMemo(
        () =>
            analyzeLayerIntegrity(
                currentLayer,
                currentStepLayer > 0 ? layers[currentStepLayer - 1] : undefined,
            ),
        [currentLayer, layers, currentStepLayer],
    );

    const previousStep = useCallback(() => {
        onLayerChanged?.();
        setCurrentStepLayer(Math.max(0, currentStepLayer - 1));
    }, [currentStepLayer, onLayerChanged, setCurrentStepLayer]);

    const nextStep = useCallback(() => {
        onLayerChanged?.();
        setCurrentStepLayer(Math.min(totalLayers - 1, currentStepLayer + 1));
    }, [currentStepLayer, totalLayers, onLayerChanged, setCurrentStepLayer]);

    const jumpToLayer = useCallback((layerIdx: number) => {
        onLayerChanged?.();
        setCurrentStepLayer(Math.max(0, Math.min(totalLayers - 1, layerIdx)));
    }, [totalLayers, onLayerChanged, setCurrentStepLayer]);

    // Auto-scrub timer
    useEffect(() => {
        if (!isPlaying || totalLayers < 2) return;

        const intervalMs = playSpeed === 2 ? 600 : 1200;
        const timer = window.setInterval(() => {
            const nextLayer = useBrickStore.getState().currentStepLayer + 1;
            if (nextLayer >= useBrickStore.getState().layers.length) {
                setIsPlaying(false);
            } else {
                onLayerChanged?.();
                setCurrentStepLayer(nextLayer);
            }
        }, intervalMs);

        return () => window.clearInterval(timer);
    }, [isPlaying, playSpeed, setCurrentStepLayer, totalLayers, onLayerChanged]);

    // Keyboard navigation
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (
                e.target instanceof HTMLInputElement ||
                e.target instanceof HTMLTextAreaElement ||
                e.target instanceof HTMLSelectElement
            ) {
                return;
            }

            if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                e.preventDefault();
                previousStep();
            } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                e.preventDefault();
                nextStep();
            } else if (e.key === "Home") {
                e.preventDefault();
                jumpToLayer(0);
            } else if (e.key === "End") {
                e.preventDefault();
                jumpToLayer(totalLayers - 1);
            } else if (e.key === " " && totalLayers > 1) {
                e.preventDefault();
                setIsPlaying((p) => !p);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [previousStep, nextStep, jumpToLayer, totalLayers]);

    // Mouse wheel scrolling on scrubber
    const handleWheelOnScrubber = (e: React.WheelEvent) => {
        if (e.deltaY > 0 || e.deltaX > 0) {
            nextStep();
        } else if (e.deltaY < 0 || e.deltaX < 0) {
            previousStep();
        }
    };

    const currentLayerHeightMm = (
        (currentStepLayer + 1) *
        PHYSICAL_SPECS.BRICK_HEIGHT_MM
    ).toFixed(1);

    return (
        <div
            className="shrink-0 border-t border-slate-200 bg-white px-3 py-2.5 sm:px-4 sm:py-3 shadow-xs select-none"
            onWheel={handleWheelOnScrubber}
        >
            {/* Upper Status & Mode Row */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2">
                {/* Left: Layer Specs */}
                <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-900">
                        Katman {totalLayers === 0 ? 0 : currentStepLayer + 1} / {totalLayers}
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                        Yükseklik:{" "}
                        <strong className="text-slate-800">
                            {currentLayerHeightMm} mm
                        </strong>
                    </span>
                    <span className="hidden text-xs text-slate-400 sm:inline">•</span>
                    <span className="hidden text-xs text-slate-500 sm:inline">
                        <strong className="text-slate-800">
                            {currentLayer?.bricks.length ?? 0}
                        </strong>{" "}
                        brick (
                        <strong className="text-slate-800">
                            {integrityReport.totalStuds}
                        </strong>{" "}
                        stud)
                    </span>
                </div>

                {/* Center: Structural Integrity Badge */}
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => setShowIntegrityModal((prev) => !prev)}
                        className="group flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition hover:shadow-xs"
                        style={{
                            backgroundColor:
                                integrityReport.status === "EXCELLENT"
                                    ? "#f0fdf4"
                                    : integrityReport.status === "WARNING"
                                      ? "#fffbeb"
                                      : "#fef2f2",
                            borderColor:
                                integrityReport.status === "EXCELLENT"
                                    ? "#bbf7d0"
                                    : integrityReport.status === "WARNING"
                                      ? "#fde68a"
                                      : "#fecaca",
                            color:
                                integrityReport.status === "EXCELLENT"
                                    ? "#166534"
                                    : integrityReport.status === "WARNING"
                                      ? "#92400e"
                                      : "#991b1b",
                        }}
                        title="Yapısal Bütünlük Raporu ve Ayrıntıları Gör"
                    >
                        {integrityReport.status === "EXCELLENT" ? (
                            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                        ) : integrityReport.status === "WARNING" ? (
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                        ) : (
                            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 animate-pulse" />
                        )}
                        <span className="truncate max-w-[220px] sm:max-w-none">
                            {integrityReport.statusLabel}
                        </span>
                        <Info className="h-3 w-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                    </button>
                </div>

                {/* Right: View Modes & QA Heatmap Toggle */}
                <div className="flex items-center gap-1">
                    <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                        <button
                            type="button"
                            onClick={() => setLayerViewMode("CUMULATIVE")}
                            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                                layerViewMode === "CUMULATIVE"
                                    ? "bg-white text-slate-900 shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                            title="Yığılmalı Görünüm: 1. katmandan seçili katmana kadar gösterir"
                        >
                            <LayersIcon className="h-3 w-3" />
                            <span className="hidden md:inline">Yığılmalı</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setLayerViewMode("SINGLE_LAYER")}
                            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                                layerViewMode === "SINGLE_LAYER"
                                    ? "bg-white text-slate-900 shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                            title="Tek Katman Kesiti: Yalnızca bu katmanı gösterir (iç hazne/kavite denetimi)"
                        >
                            <Eye className="h-3 w-3" />
                            <span className="hidden md:inline">Tek Kesit</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setLayerViewMode("WITH_GHOST")}
                            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                                layerViewMode === "WITH_GHOST"
                                    ? "bg-white text-slate-900 shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                            title="Alt Katman Hayaleti: Alt katmanı yarı şeffaf göstererek derz kilitlenmesini doğrular"
                        >
                            <Ghost className="h-3 w-3" />
                            <span className="hidden md:inline">Alt Hayalet</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => setShowIntegrityColors((prev) => !prev)}
                        className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                            showIntegrityColors
                                ? "border-emerald-600 bg-emerald-50 text-emerald-800 shadow-xs"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                        title="Yapısal Bütünlük Renkleri: Yeşil = Kenetlenmiş, Sarı = Çıkıntı, Kırmızı = Havada"
                    >
                        <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="hidden xl:inline">Bütünlük Renkleri</span>
                    </button>
                </div>
            </div>

            {/* Lower Scrubber & Controls Row */}
            <div className="flex items-center gap-2 pt-1">
                {/* Navigation Buttons: First & Prev */}
                <button
                    type="button"
                    onClick={() => jumpToLayer(0)}
                    disabled={totalLayers === 0 || currentStepLayer === 0}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
                    title="İlk Katman (Home)"
                    aria-label="İlk Katman"
                >
                    <SkipBack className="h-3.5 w-3.5" />
                </button>

                <button
                    type="button"
                    onClick={previousStep}
                    disabled={totalLayers === 0 || currentStepLayer === 0}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
                    title="Önceki Katman (Sol Ok)"
                    aria-label="Önceki Katman"
                >
                    <ChevronLeft className="h-4 w-4" />
                </button>

                {/* Interactive Full-Width Scrubber Track */}
                <div className="relative flex-1 flex items-center">
                    <input
                        type="range"
                        min="0"
                        max={Math.max(0, totalLayers - 1)}
                        value={Math.min(
                            currentStepLayer,
                            Math.max(0, totalLayers - 1),
                        )}
                        onChange={(event) =>
                            jumpToLayer(Number(event.target.value))
                        }
                        disabled={totalLayers === 0}
                        aria-label="Katman Seçici ve Bütünlük Kaydırıcısı"
                        className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-blue-600 disabled:opacity-40"
                    />
                </div>

                {/* Navigation Buttons: Next & Last */}
                <button
                    type="button"
                    onClick={nextStep}
                    disabled={
                        totalLayers === 0 ||
                        currentStepLayer >= totalLayers - 1
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
                    title="Sonraki Katman (Sağ Ok)"
                    aria-label="Sonraki Katman"
                >
                    <ChevronRight className="h-4 w-4" />
                </button>

                <button
                    type="button"
                    onClick={() => jumpToLayer(totalLayers - 1)}
                    disabled={
                        totalLayers === 0 ||
                        currentStepLayer >= totalLayers - 1
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
                    title="Son Katman (End)"
                    aria-label="Son Katman"
                >
                    <SkipForward className="h-3.5 w-3.5" />
                </button>

                {/* Divider */}
                <div className="h-5 w-px bg-slate-200 mx-1 hidden sm:block" />

                {/* Auto-Scrub Play / Pause Button */}
                <button
                    type="button"
                    onClick={() => setIsPlaying((playing) => !playing)}
                    disabled={totalLayers < 2}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        isPlaying
                            ? "bg-amber-500 text-slate-950 shadow-xs"
                            : "bg-blue-600 text-white hover:bg-blue-700 shadow-xs"
                    } disabled:opacity-40`}
                    title="Katmanları otomatik sırayla tara (Boşluk Tuşu)"
                >
                    {isPlaying ? (
                        <>
                            <Pause className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Duraklat</span>
                        </>
                    ) : (
                        <>
                            <Play className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Otomatik Oynat</span>
                        </>
                    )}
                </button>

                {/* Speed Selector (1x / 2x) */}
                <button
                    type="button"
                    onClick={() =>
                        setPlaySpeed((speed) => (speed === 1 ? 2 : 1))
                    }
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                    title="Oynatma hızı"
                >
                    {playSpeed}x
                </button>
            </div>

            {/* Structural Integrity Analysis Modal */}
            {showIntegrityModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
                    <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2">
                                <ShieldCheck className="h-5 w-5 text-blue-600" />
                                <h3 className="text-sm font-bold text-slate-900">
                                    Katman {currentStepLayer + 1} Yapısal Bütünlük Raporu
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowIntegrityModal(false)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="mt-4 space-y-3 text-xs">
                            <div className="grid grid-cols-2 gap-2">
                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                                    <span className="text-[10px] uppercase font-bold text-slate-500">
                                        Katman Yüksekliği
                                    </span>
                                    <p className="mt-0.5 text-base font-extrabold text-slate-900">
                                        {currentLayerHeightMm} mm
                                    </p>
                                    <span className="text-[10px] text-slate-400">
                                        {currentStepLayer + 1}. Katman / {totalLayers}
                                    </span>
                                </div>

                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                                    <span className="text-[10px] uppercase font-bold text-slate-500">
                                        Taban Desteği
                                    </span>
                                    <p className="mt-0.5 text-base font-extrabold text-slate-900">
                                        %{integrityReport.supportPercentage}
                                    </p>
                                    <span className="text-[10px] text-slate-400">
                                        {integrityReport.supportedStuds} / {integrityReport.totalStuds} stud destekli
                                    </span>
                                </div>

                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                                    <span className="text-[10px] uppercase font-bold text-slate-500">
                                        Kenetlenme (Running Bond)
                                    </span>
                                    <p className="mt-0.5 text-base font-extrabold text-slate-900">
                                        %{integrityReport.interlockPercentage}
                                    </p>
                                    <span className="text-[10px] text-slate-400">
                                        {integrityReport.interlockedBricksCount} parça alt derzleri kilitliyor
                                    </span>
                                </div>

                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                                    <span className="text-[10px] uppercase font-bold text-slate-500">
                                        Havada Kalan Parça
                                    </span>
                                    <p
                                        className={`mt-0.5 text-base font-extrabold ${
                                            integrityReport.floatingBricksCount > 0
                                                ? "text-rose-600"
                                                : "text-emerald-600"
                                        }`}
                                    >
                                        {integrityReport.floatingBricksCount} adet
                                    </p>
                                    <span className="text-[10px] text-slate-400">
                                        {integrityReport.floatingBricksCount === 0
                                            ? "Destek gerektirmez"
                                            : "Destek açılması gerekir"}
                                    </span>
                                </div>
                            </div>

                            <div className="rounded-lg border border-blue-100 bg-blue-50/70 p-3 text-[11px] text-blue-900 leading-relaxed">
                                <strong className="block font-bold">
                                    3D Baskı Bütünlüğü İpucu:
                                </strong>
                                Tuğlaların alt katmandaki birleşim çizgilerini çaprazlamasına örtmesi (running bond), modelin katman ayrışmasını (delamination) engeller. &quot;Alt Hayalet&quot; görünümünü kullanarak derzlerin sağlam kilitlendiğini doğrulayabilirsiniz.
                            </div>
                        </div>

                        <div className="mt-4 flex justify-end">
                            <button
                                type="button"
                                onClick={() => setShowIntegrityModal(false)}
                                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                            >
                                Anladım
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
