"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IMAGE_LIMITS, STUD_GRID_LIMITS } from "@/constants/brickSpecs";
import { SAMPLE_MODELS } from "@/lib/sampleModels";
import { useBrickStore } from "@/store/useBrickStore";
import { ColorCalibrationSection } from "@/components/ColorCalibrationSection";
import type { PaletteType } from "@/types/brick";

const isSupportedImage = (file: File): boolean =>
    file.type.startsWith("image/") ||
    /\.(png|jpe?g|webp)$/i.test(file.name);

export function ControlSidebar() {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [fileError, setFileError] = useState<string | null>(null);

    const sourceFile = useBrickStore((state) => state.sourceFile);
    const selectedSampleId = useBrickStore((state) => state.selectedSampleId);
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
    const studToleranceMm = useBrickStore(
        (state) => state.printerConfig.studToleranceMm,
    );
    const calibration = useBrickStore((state) => state.calibration);
    const isProcessing = useBrickStore((state) => state.isProcessing);

    const setSourceFile = useBrickStore((state) => state.setSourceFile);
    const loadSampleModel = useBrickStore((state) => state.loadSampleModel);
    const setVolumeMode = useBrickStore((state) => state.setVolumeMode);
    const setIsHollow = useBrickStore((state) => state.setIsHollow);
    const setPaletteType = useBrickStore((state) => state.setPaletteType);
    const setMaxColors = useBrickStore((state) => state.setMaxColors);
    const setAutoRemoveBg = useBrickStore((state) => state.setAutoRemoveBg);
    const setTargetWidthStuds = useBrickStore(
        (state) => state.setTargetWidthStuds,
    );
    const optimizeModelDimensions = useBrickStore(
        (state) => state.optimizeModelDimensions,
    );
    const setDepthStuds = useBrickStore((state) => state.setDepthStuds);
    const setAddBaseplate = useBrickStore((state) => state.setAddBaseplate);
    const setAutoSupportFloating = useBrickStore(
        (state) => state.setAutoSupportFloating,
    );
    const setPrinterTolerance = useBrickStore(
        (state) => state.setPrinterTolerance,
    );
    const runPipeline = useBrickStore((state) => state.runPipeline);

    // Auto-load the 3D Mug on first open if no file is chosen
    useEffect(() => {
        if (!sourceFile) {
            void loadSampleModel("coffee-mug");
        }
    }, [loadSampleModel, sourceFile]);

    useEffect(() => {
        if (sourceFile) {
            void runPipeline();
        }
    }, [
        sourceFile,
        targetWidthStuds,
        depthStuds,
        volumeMode,
        isHollow,
        paletteType,
        maxColors,
        autoRemoveBg,
        addBaseplate,
        autoSupportFloating,
        calibration,
        runPipeline,
    ]);

    const selectFile = useCallback(
        (file: File | undefined) => {
            if (!file) return;

            if (!isSupportedImage(file)) {
                setFileError("Lütfen geçerli bir görsel yükleyin (PNG, JPG, WEBP).");
                return;
            }
            if (file.size > IMAGE_LIMITS.MAX_FILE_SIZE_BYTES) {
                setFileError("Görsel dosyası en fazla 10 MB olabilir.");
                return;
            }

            setFileError(null);
            setSourceFile(file);
        },
        [setSourceFile],
    );

    return (
        <aside className="flex max-h-full w-full shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-200 bg-white p-4 lg:w-72">
            <div>
                <h2 className="text-base font-bold text-slate-900">
                    Model Ayarları
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                    Görsellerini gerçek 3B brick modellerine dönüştür.
                </p>
            </div>

            {/* Quick Sample Models */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Hızlı Örnek Modeller
                </span>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {SAMPLE_MODELS.map((sample) => {
                        const isSelected = selectedSampleId === sample.id;
                        return (
                            <button
                                key={sample.id}
                                type="button"
                                onClick={() => void loadSampleModel(sample.id)}
                                className={`flex flex-col items-center rounded-md border p-1.5 text-center transition ${
                                    isSelected
                                        ? "border-blue-600 bg-blue-50 text-blue-800 shadow-sm"
                                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                                }`}
                                title={sample.description}
                            >
                                <span className="text-base">
                                    {sample.id === "coffee-mug"
                                        ? "☕"
                                        : sample.id === "cute-duck"
                                          ? "🦆"
                                          : "❤️"}
                                </span>
                                <span className="mt-1 text-[10px] font-semibold leading-tight line-clamp-1">
                                    {sample.id === "coffee-mug"
                                        ? "3B Kupa"
                                        : sample.id === "cute-duck"
                                          ? "Ördek"
                                          : "Kalp"}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Image Upload Box */}
            <div>
                <span className="block text-xs font-semibold text-slate-700">
                    Görsel Dosyası
                </span>
                <button
                    type="button"
                    className={`mt-1.5 w-full rounded-lg border-2 border-dashed p-3 text-center transition ${
                        isDragging
                            ? "border-blue-500 bg-blue-50"
                            : "border-slate-300 hover:border-blue-400"
                    }`}
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(event) => {
                        event.preventDefault();
                        setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(event) => {
                        event.preventDefault();
                        setIsDragging(false);
                        selectFile(event.dataTransfer.files[0]);
                    }}
                >
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                        className="hidden"
                        onChange={(event) => selectFile(event.target.files?.[0])}
                    />
                    <span className="block truncate text-xs font-semibold text-slate-800">
                        {sourceFile ? sourceFile.name : "Görsel seç veya sürükle"}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-slate-500">
                        PNG, JPG veya WEBP (10 MB&apos;a kadar)
                    </span>
                </button>
                {fileError && (
                    <p className="mt-1.5 text-xs font-medium text-red-600" role="alert">
                        {fileError}
                    </p>
                )}
            </div>

            {/* 3D Volume Mode Selector */}
            <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">
                    3B Hacimlendirme Şekli
                </label>
                <div className="grid grid-cols-1 gap-1.5 text-xs">
                    <button
                        type="button"
                        onClick={() => setVolumeMode("CHARACTER_VOXEL")}
                        className={`flex items-start gap-2 rounded-lg border p-2 text-left transition ${
                            volumeMode === "CHARACTER_VOXEL"
                                ? "border-blue-600 bg-blue-50 text-blue-900 shadow-sm"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                        <span className="text-base">🧍</span>
                        <div>
                            <strong className="block text-xs font-bold">
                                3B Karakter &amp; Figür (Önerilen)
                            </strong>
                            <span className="text-[11px] text-slate-500">
                                Oyun karakterleri, figürler ve nesneler için dolu gövde, kafa ve uzuvlar.
                            </span>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => setVolumeMode("CUP_REVOLVE")}
                        className={`flex items-start gap-2 rounded-lg border p-2 text-left transition ${
                            volumeMode === "CUP_REVOLVE"
                                ? "border-blue-600 bg-blue-50 text-blue-900 shadow-sm"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                        <span className="text-base">☕</span>
                        <div>
                            <strong className="block text-xs font-bold">
                                Kupa / Bardak (Silindirik 3B)
                            </strong>
                            <span className="text-[11px] text-slate-500">
                                Kulplu, yuvarlak gövdeli ve içi boşluklu model.
                            </span>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => setVolumeMode("SCULPTED_ROUND")}
                        className={`flex items-start gap-2 rounded-lg border p-2 text-left transition ${
                            volumeMode === "SCULPTED_ROUND"
                                ? "border-blue-600 bg-blue-50 text-blue-900 shadow-sm"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                        <span className="text-base">🧸</span>
                        <div>
                            <strong className="block text-xs font-bold">
                                Yuvarlak / Organik Heykel
                            </strong>
                            <span className="text-[11px] text-slate-500">
                                Kenarlardan merkeze kavisli, pürüzsüz 3B hacim.
                            </span>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => setVolumeMode("BAS_RELIEF")}
                        className={`flex items-start gap-2 rounded-lg border p-2 text-left transition ${
                            volumeMode === "BAS_RELIEF"
                                ? "border-blue-600 bg-blue-50 text-blue-900 shadow-sm"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                        <span className="text-base">🖼️</span>
                        <div>
                            <strong className="block text-xs font-bold">
                                3B Rölyef / Kabartma Tablo
                            </strong>
                            <span className="text-[11px] text-slate-500">
                                Düz arka yüzey, öne doğru yükselen kabartma.
                            </span>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => setVolumeMode("FLAT_EXTRUDE")}
                        className={`flex items-start gap-2 rounded-lg border p-2 text-left transition ${
                            volumeMode === "FLAT_EXTRUDE"
                                ? "border-blue-600 bg-blue-50 text-blue-900 shadow-sm"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                        <span className="text-base">📐</span>
                        <div>
                            <strong className="block text-xs font-bold">
                                Düz Ekstrüzyon (2.5D Plaka)
                            </strong>
                            <span className="text-[11px] text-slate-500">
                                Klasik sabit derinlikli düz duvar.
                            </span>
                        </div>
                    </button>
                </div>

                {volumeMode === "CUP_REVOLVE" && (
                    <label className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/60 p-2 text-xs font-medium text-blue-900">
                        <span>İçi Boşluklu (Gerçek Kupa Haznesi)</span>
                        <input
                            type="checkbox"
                            checked={isHollow}
                            onChange={(e) => setIsHollow(e.target.checked)}
                            className="h-4 w-4 accent-blue-600"
                        />
                    </label>
                )}
            </div>

            {/* Color & Palette Settings */}
            <div className="space-y-2 border-t border-slate-200 pt-3">
                <span className="block text-xs font-semibold text-slate-700">
                    Renk &amp; Palet Ayarları
                </span>

                <label className="flex flex-col gap-1 text-xs text-slate-600">
                    Palet Türü
                    <select
                        value={paletteType}
                        onChange={(e) => setPaletteType(e.target.value as PaletteType)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                    >
                        <option value="CLASSIC_BRICK">Klasik Tuğla Paleti (Önerilen)</option>
                        <option value="ADAPTIVE">Görselden Akıllı Renkler</option>
                        <option value="FILAMENT_PLA">3D Yazıcı Filamentleri (PLA)</option>
                    </select>
                </label>

                {paletteType === "ADAPTIVE" && (
                    <label className="flex flex-col gap-1 text-xs text-slate-600">
                        Maksimum Renk Sayısı: {maxColors} renk
                        <input
                            type="range"
                            min="2"
                            max="24"
                            step="2"
                            value={maxColors}
                            onChange={(e) => setMaxColors(Number(e.target.value))}
                        />
                    </label>
                )}

                <label className="flex items-center justify-between gap-3 text-xs text-slate-700">
                    <span>Düz/Beyaz Arka Planı Otomatik Sil</span>
                    <input
                        type="checkbox"
                        checked={autoRemoveBg}
                        onChange={(e) => setAutoRemoveBg(e.target.checked)}
                        className="h-4 w-4 accent-blue-600"
                    />
                </label>
            </div>

            {/* Color Calibration & Swatch Remapping */}
            <ColorCalibrationSection />

            {/* Dimensions and Tolerances */}
            <div className="space-y-2.5 border-t border-slate-200 pt-3">
                <span className="block text-xs font-semibold text-slate-700">
                    Ölçüler ve Baskı Ayarları
                </span>

                <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-slate-700">
                            Genişlik: <span className="font-semibold text-blue-600">{targetWidthStuds} stud</span>
                        </label>
                        <button
                            type="button"
                            onClick={() => void optimizeModelDimensions()}
                            className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-100"
                            title="Yüksek çözünürlüklü fotoğraflarda aşırı adım sayısını önler, ideal masaüstü tuğla ölçeğine optimize eder"
                        >
                            ⚡ Akıllı Optimize Et
                        </button>
                    </div>

                    <input
                        type="number"
                        min="8"
                        max={STUD_GRID_LIMITS.MAX_WIDTH}
                        step="1"
                        value={targetWidthStuds}
                        className="w-full rounded border border-slate-300 px-2.5 py-1 text-xs"
                        onChange={(event) =>
                            setTargetWidthStuds(Number(event.target.value))
                        }
                    />

                    {/* Quick presets for balanced step count */}
                    <div className="flex items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] text-slate-400">Önayar:</span>
                        <button
                            type="button"
                            onClick={() => setTargetWidthStuds(24)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                                targetWidthStuds === 24
                                    ? "bg-slate-800 text-white"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                        >
                            24 (Kompakt)
                        </button>
                        <button
                            type="button"
                            onClick={() => setTargetWidthStuds(28)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                                targetWidthStuds === 28
                                    ? "bg-slate-800 text-white"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                        >
                            28 (Dengeli)
                        </button>
                        <button
                            type="button"
                            onClick={() => setTargetWidthStuds(36)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                                targetWidthStuds === 36
                                    ? "bg-slate-800 text-white"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                        >
                            36 (Detaylı)
                        </button>
                    </div>
                    <p className="text-[10px] leading-tight text-slate-400">
                        HD/4K görsellerde adım patlamasını önlemek için 24-32 stud önerilir.
                    </p>
                </div>

                <label className="flex flex-col gap-1 text-xs text-slate-600">
                    Derinlik (Z Ekseni): {depthStuds} stud
                    <input
                        type="range"
                        min={STUD_GRID_LIMITS.MIN_DEPTH}
                        max={STUD_GRID_LIMITS.MAX_DEPTH}
                        step="1"
                        value={depthStuds}
                        onChange={(event) =>
                            setDepthStuds(Number(event.target.value))
                        }
                    />
                </label>

                <label className="flex items-center justify-between gap-3 text-xs text-slate-700">
                    <span>Kaide (Baseplate) Ekle</span>
                    <input
                        type="checkbox"
                        checked={addBaseplate}
                        onChange={(event) => setAddBaseplate(event.target.checked)}
                        className="h-4 w-4 accent-blue-600"
                    />
                </label>

                <label className="flex items-center justify-between gap-3 text-xs text-slate-700">
                    <span>Havada Kalan Parçaları Destekle</span>
                    <input
                        type="checkbox"
                        checked={autoSupportFloating}
                        onChange={(event) =>
                            setAutoSupportFloating(event.target.checked)
                        }
                        className="h-4 w-4 accent-blue-600"
                    />
                </label>

                <label className="flex flex-col gap-1 text-xs text-slate-600">
                    Yazıcı Toleransı: {studToleranceMm.toFixed(2)} mm
                    <input
                        type="range"
                        min="0"
                        max="0.25"
                        step="0.02"
                        value={studToleranceMm}
                        onChange={(event) =>
                            setPrinterTolerance(Number(event.target.value))
                        }
                    />
                </label>
            </div>

            {isProcessing && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-2 text-center text-xs font-semibold text-blue-700" role="status">
                    Model 3B işleniyor...
                </div>
            )}
        </aside>
    );
}
