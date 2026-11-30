"use client";

import Link from "next/link";
import { Printer } from "lucide-react";
import { AiEnhanceBar } from "@/components/AiEnhanceBar";
import { ControlSidebar } from "@/components/ControlSidebar";
import { InteractiveManual3D } from "@/components/InteractiveManual3D";
import { PixelArtEditor } from "@/components/PixelArtEditor";
import { PrintPlatesView } from "@/components/PrintPlatesView";
import { useEffect, useState } from "react";
import { useBrickStore } from "@/store/useBrickStore";

const tabs = [
    { id: "BUILDER_3D" as const, label: "3D Kurulum" },
    { id: "PIXEL_EDITOR" as const, label: "Piksel Editör" },
    { id: "PRINT_PLATES" as const, label: "Baskı Plakaları" },
    { id: "BOM_LIST" as const, label: "Parça Listesi" },
];

export default function Home() {
    const [isFullscreen, setIsFullscreen] = useState(false);
    const activeTab = useBrickStore((state) => state.activeTab);
    const setActiveTab = useBrickStore((state) => state.setActiveTab);
    const layers = useBrickStore((state) => state.layers);
    const bom = useBrickStore((state) => state.bom);
    const isProcessing = useBrickStore((state) => state.isProcessing);
    const processingError = useBrickStore((state) => state.processingError);

    const sourceFile = useBrickStore((state) => state.sourceFile);
    const isBlankPixelCanvas = useBrickStore(
        (state) => state.isBlankPixelCanvas,
    );
    const hasGrid = useBrickStore((state) => state.grid2D.length > 0);
    const targetWidthStuds = useBrickStore((state) => state.targetWidthStuds);
    const depthStuds = useBrickStore((state) => state.depthStuds);
    const volumeMode = useBrickStore((state) => state.volumeMode);
    const isHollow = useBrickStore((state) => state.isHollow);
    const paletteType = useBrickStore((state) => state.paletteType);
    const maxColors = useBrickStore((state) => state.maxColors);
    const autoRemoveBg = useBrickStore((state) => state.autoRemoveBg);
    const addBaseplate = useBrickStore((state) => state.addBaseplate);
    const autoSupportFloating = useBrickStore(
        (state) => state.autoSupportFloating,
    );
    const calibration = useBrickStore((state) => state.calibration);
    const loadSampleModel = useBrickStore((state) => state.loadSampleModel);
    const runPipeline = useBrickStore((state) => state.runPipeline);
    const rebuildFromGrid = useBrickStore((state) => state.rebuildFromGrid);

    // Keep initial sample load reactive unless user opened a blank pixel canvas
    useEffect(() => {
        if (!sourceFile && !isBlankPixelCanvas) {
            void loadSampleModel("coffee-mug");
        }
    }, [loadSampleModel, sourceFile, isBlankPixelCanvas]);

    // Stage 1: Image -> 2D Stud Grid (only runs when source image or 2D quantization settings change)
    useEffect(() => {
        if (sourceFile && !isBlankPixelCanvas) {
            void runPipeline();
        }
    }, [
        sourceFile,
        isBlankPixelCanvas,
        targetWidthStuds,
        paletteType,
        maxColors,
        autoRemoveBg,
        calibration,
        runPipeline,
    ]);

    // Stage 2: 2D Stud Grid -> 3D Voxels / Greedy Mesh / BOM (instant synchronous rebuild on 3D tweaks)
    useEffect(() => {
        if (hasGrid) {
            rebuildFromGrid();
        }
    }, [
        hasGrid,
        depthStuds,
        volumeMode,
        isHollow,
        addBaseplate,
        autoSupportFloating,
        rebuildFromGrid,
    ]);

    return (
        <main
            className={`flex h-screen w-full flex-col overflow-hidden text-slate-900 ${
                isFullscreen ? "fixed inset-0 z-50 bg-slate-100" : "bg-slate-950"
            }`}
        >
            {!isFullscreen && <header className="shrink-0 border-b border-white/10 bg-slate-950 px-4 py-3 text-white sm:px-6">
                <div className="flex w-full items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="grid h-9 w-9 place-items-center rounded-lg bg-amber-400 text-lg font-black text-slate-950 shadow-lg shadow-amber-400/20">
                            K
                        </div>
                        <div>
                            <p className="hidden text-[10px] font-semibold uppercase tracking-[0.24em] text-amber-300 sm:block">
                                Online brick studio
                            </p>
                            <h1 className="text-xl font-black tracking-tight sm:text-2xl">
                                Brick&apos;kitchen
                            </h1>
                        </div>
                    </div>
                    <div className="flex items-center gap-4">
                        <Link
                            href="/stl-preview"
                            className="flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs font-semibold text-amber-300 transition hover:border-amber-400 hover:bg-amber-400 hover:text-slate-950 sm:text-sm"
                        >
                            <Printer className="h-4 w-4" />
                            <span>STL Yazıcı Önizleme</span>
                        </Link>
                        <div className="hidden text-right md:block">
                            <p className="text-xs text-slate-300">
                                Görselini yükle, kendi modelini üret.
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                                3D yazıcıya hazır · katman katman kılavuz
                            </p>
                        </div>
                    </div>
                </div>
            </header>}

            <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-slate-100 lg:flex-row">
                {!isFullscreen && <ControlSidebar />}
                <section className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${
                    isFullscreen ? "p-2 sm:p-3" : "p-3 sm:p-4 lg:p-5"
                }`}>
                    {!isFullscreen && <div className="mb-3 flex shrink-0 flex-wrap items-end justify-between gap-3">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                                Çalışma alanı
                            </p>
                            <h2 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                                Fotoğrafını veya piksel çizimini 3B brick modele dönüştür
                            </h2>
                            <p className="mt-1 max-w-xl text-xs text-slate-500 sm:text-sm">
                                Fotoğraf yükle ya da piksel editörde sıfırdan tasarla; katman katman kurulum ve 3B baskı dosyalarını hemen al.
                            </p>
                        </div>
                        <div className="flex items-center gap-3 text-xs font-medium text-slate-600">
                            <span>{layers.length} katman</span>
                            <span className="text-slate-300">·</span>
                            <span>
                                {bom.reduce(
                                    (total, item) => total + item.count,
                                    0,
                                )}{" "}
                                parça
                            </span>
                        </div>
                    </div>}

                    <nav className="mb-3 flex shrink-0 items-center justify-between gap-2 overflow-x-auto rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
                        <div className="flex gap-1">
                            {tabs.map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`whitespace-nowrap rounded-md px-3 py-2 text-xs font-semibold transition sm:text-sm ${
                                        activeTab === tab.id
                                            ? "bg-slate-900 text-white shadow"
                                            : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={() => setIsFullscreen((fullscreen) => !fullscreen)}
                            className="shrink-0 rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                            aria-label={isFullscreen ? "Tam ekrandan çık" : "Tam ekranı aç"}
                        >
                            {isFullscreen ? "Tam ekrandan çık" : "⛶ Tam ekran"}
                        </button>
                    </nav>

                    {activeTab === "BUILDER_3D" && (
                        <>
                            <AiEnhanceBar />
                            {isProcessing && (
                                <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-700 sm:text-sm">
                                    Model hazırlanıyor; görsel boyutuna göre bu
                                    işlem birkaç saniye sürebilir.
                                </div>
                            )}
                            {processingError && (
                                <div
                                    className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 sm:text-sm"
                                    role="alert"
                                >
                                    Model oluşturulamadı: {processingError}
                                </div>
                            )}
                            <div className="min-h-0 flex-1">
                                <InteractiveManual3D />
                            </div>
                        </>
                    )}

                    {activeTab === "PIXEL_EDITOR" && <PixelArtEditor />}

                    {activeTab === "PRINT_PLATES" && (
                        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                            <div className="mb-6">
                                <p className="text-sm font-semibold text-blue-600">
                                    Üretim merkezi
                                </p>
                                <h2 className="mt-1 text-xl font-bold text-slate-900">
                                    Yazıcı tablalarını hazırla
                                </h2>
                                <p className="mt-1 text-sm text-slate-500">
                                    Her renk için ayrı STL dosyası oluşturulur.
                                </p>
                            </div>
                            <PrintPlatesView />
                        </div>
                    )}

                    {activeTab === "BOM_LIST" && (
                        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                            <div className="mb-6">
                                <p className="text-sm font-semibold text-blue-600">
                                    Malzeme listesi
                                </p>
                                <h2 className="mt-1 text-xl font-bold text-slate-900">
                                    Gerekli parçalar
                                </h2>
                                <p className="mt-1 text-sm text-slate-500">
                                    Modeli tamamlamak için gereken toplam parça
                                    adedi.
                                </p>
                            </div>
                            {bom.length === 0 ? (
                                <EmptyState />
                            ) : (
                                <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-100">
                                    <table className="w-full min-w-140 text-left text-sm">
                                        <thead className="sticky top-0 z-10 border-b border-slate-200 bg-white text-xs uppercase tracking-wide text-slate-400">
                                            <tr>
                                                <th className="px-3 py-3">
                                                    Renk
                                                </th>
                                                <th className="px-3 py-3">
                                                    Parça
                                                </th>
                                                <th className="px-3 py-3">
                                                    Ölçü
                                                </th>
                                                <th className="px-3 py-3 text-right">
                                                    Adet
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {bom.map((item) => (
                                                <tr
                                                    key={`${item.partId}_${item.colorId}`}
                                                >
                                                    <td className="px-3 py-4">
                                                        <span className="flex items-center gap-2 font-medium text-slate-700">
                                                            <span
                                                                className="h-4 w-4 rounded-full border border-slate-300"
                                                                style={{
                                                                    backgroundColor:
                                                                        item.colorHex,
                                                                }}
                                                            />
                                                            {item.colorName}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-4 text-slate-600">
                                                        {item.partLabel}
                                                    </td>
                                                    <td className="px-3 py-4 text-slate-500">
                                                        {item.widthStuds} ×{" "}
                                                        {item.depthStuds} stud
                                                    </td>
                                                    <td className="px-3 py-4 text-right text-base font-bold text-slate-900">
                                                        {item.count}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </section>
            </div>
        </main>
    );
}

function EmptyState() {
    return (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-100 text-2xl">
                🧱
            </div>
            <h3 className="mt-4 font-semibold text-slate-800">
                Henüz model oluşturulmadı
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
                Soldaki alana şeffaf arka planlı bir PNG bırak. Modelin
                oluşturulduğunda parçalar burada görünecek.
            </p>
        </div>
    );
}
