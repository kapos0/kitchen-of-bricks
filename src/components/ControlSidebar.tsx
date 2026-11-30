"use client";

import { useCallback, useRef, useState } from "react";
import {
    Box,
    ChevronDown,
    ChevronUp,
    Coffee,
    Heart,
    ImageUp,
    Pencil,
    SlidersHorizontal,
    Sparkles,
    UserRound,
} from "lucide-react";
import { IMAGE_LIMITS, STUD_GRID_LIMITS } from "@/constants/brickSpecs";
import { SAMPLE_MODELS } from "@/lib/sampleModels";
import { useBrickStore } from "@/store/useBrickStore";
import { ColorCalibrationSection } from "@/components/ColorCalibrationSection";
import type { PaletteType, VolumeGenerationMode } from "@/types/brick";

const isSupportedImage = (file: File): boolean =>
    file.type.startsWith("image/") ||
    /\.(png|jpe?g|webp)$/i.test(file.name);

const SIZE_PRESETS = [
    { id: "small", label: "Küçük", sub: "Hızlı", width: 20, depth: 10 },
    { id: "medium", label: "Orta", sub: "Önerilen", width: 24, depth: 12 },
    { id: "large", label: "Büyük", sub: "Detaylı", width: 30, depth: 14 },
] as const;

const SIMPLE_SHAPES: {
    mode: VolumeGenerationMode;
    label: string;
    description: string;
}[] = [
    {
        mode: "CHARACTER_VOXEL",
        label: "Figür & Nesne",
        description: "Karakter, hayvan ve günlük nesneler",
    },
    {
        mode: "SCULPTED_ROUND",
        label: "Yumuşak Heykel",
        description: "Kenarları kavisli, tatlı 3B form",
    },
    {
        mode: "CUP_REVOLVE",
        label: "Kupa & Bardak",
        description: "Silindirik gövde ve içi boş hazne",
    },
];

export function ControlSidebar() {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [fileError, setFileError] = useState<string | null>(null);
    const [showAdvanced, setShowAdvanced] = useState(false);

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
    const setDepthStuds = useBrickStore((state) => state.setDepthStuds);
    const setAddBaseplate = useBrickStore((state) => state.setAddBaseplate);
    const setAutoSupportFloating = useBrickStore(
        (state) => state.setAutoSupportFloating,
    );
    const setPrinterTolerance = useBrickStore(
        (state) => state.setPrinterTolerance,
    );
    const startBlankPixelCanvas = useBrickStore(
        (state) => state.startBlankPixelCanvas,
    );
    const isBlankPixelCanvas = useBrickStore(
        (state) => state.isBlankPixelCanvas,
    );

    const selectFile = useCallback(
        (file: File | undefined) => {
            if (!file) return;

            if (!isSupportedImage(file)) {
                setFileError(
                    "Lütfen geçerli bir görsel yükleyin (PNG, JPG, WEBP).",
                );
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

    const applySizePreset = (width: number, depth: number) => {
        setTargetWidthStuds(width);
        setDepthStuds(depth);
    };

    const activeSizeId =
        targetWidthStuds <= 21
            ? "small"
            : targetWidthStuds <= 26
              ? "medium"
              : "large";

    return (
        <aside className="flex max-h-full w-full shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-200 bg-white p-4 lg:w-72">
            {/* Step 1: Image Upload */}
            <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                    1. Fotoğraf Yükle
                </span>
                <button
                    type="button"
                    className={`mt-2 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-3 py-4 text-center transition ${
                        isDragging
                            ? "border-blue-500 bg-blue-50"
                            : "border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/40"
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
                        onChange={(event) => {
                            selectFile(event.target.files?.[0]);
                            event.target.value = "";
                        }}
                    />
                    <ImageUp className="h-5 w-5 text-blue-600" />
                    <span className="mt-1.5 block max-w-full truncate text-xs font-bold text-slate-800">
                        {sourceFile && selectedSampleId === null
                            ? sourceFile.name
                            : "Fotoğraf seç veya sürükle"}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-slate-500">
                        PNG, JPG veya WEBP
                    </span>
                </button>
                {fileError && (
                    <p
                        className="mt-1.5 text-xs font-medium text-red-600"
                        role="alert"
                    >
                        {fileError}
                    </p>
                )}

                {/* Compact Quick Samples */}
                <div className="mt-2.5 flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-400">
                        Örnek:
                    </span>
                    {SAMPLE_MODELS.map((sample) => {
                        const isSelected = selectedSampleId === sample.id;
                        const label =
                            sample.id === "coffee-mug"
                                ? "Kupa"
                                : sample.id === "cute-duck"
                                  ? "Ördek"
                                  : "Kalp";
                        return (
                            <button
                                key={sample.id}
                                type="button"
                                onClick={() => void loadSampleModel(sample.id)}
                                className={`flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                                    isSelected
                                        ? "border-blue-600 bg-blue-50 text-blue-700"
                                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                }`}
                                title={sample.description}
                            >
                                {sample.id === "coffee-mug" ? (
                                    <Coffee className="h-3 w-3" />
                                ) : sample.id === "cute-duck" ? (
                                    <Sparkles className="h-3 w-3" />
                                ) : (
                                    <Heart className="h-3 w-3" />
                                )}
                                <span>{label}</span>
                            </button>
                        );
                    })}
                </div>

                <button
                    type="button"
                    onClick={() => startBlankPixelCanvas(24, 24)}
                    className={`mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                        isBlankPixelCanvas
                            ? "border-blue-600 bg-blue-50 text-blue-700"
                            : "border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50/40 hover:text-blue-700"
                    }`}
                >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Sıfırdan Piksel Tasarla</span>
                </button>
            </div>

            {/* Step 2: Simple Model Style (3 choices) */}
            <div className="space-y-2 border-t border-slate-100 pt-3.5">
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                    2. Model Şekli
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                    {SIMPLE_SHAPES.map((shape) => {
                        const isSelected = volumeMode === shape.mode;
                        return (
                            <button
                                key={shape.mode}
                                type="button"
                                onClick={() => {
                                    setVolumeMode(shape.mode);
                                    setIsHollow(shape.mode === "CUP_REVOLVE");
                                }}
                                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                                    isSelected
                                        ? "border-blue-600 bg-blue-50 text-blue-950 shadow-xs"
                                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                            >
                                {shape.mode === "CHARACTER_VOXEL" ? (
                                    <UserRound className="h-4 w-4 shrink-0 text-blue-600" />
                                ) : shape.mode === "SCULPTED_ROUND" ? (
                                    <Box className="h-4 w-4 shrink-0 text-blue-600" />
                                ) : (
                                    <Coffee className="h-4 w-4 shrink-0 text-blue-600" />
                                )}
                                <div className="min-w-0">
                                    <strong className="block text-xs font-bold">
                                        {shape.label}
                                    </strong>
                                    <span className="block truncate text-[11px] text-slate-500">
                                        {shape.description}
                                    </span>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Step 3: Simple Size Selector (3 human-friendly presets) */}
            <div className="space-y-2 border-t border-slate-100 pt-3.5">
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                    3. Boyut
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                    {SIZE_PRESETS.map((preset) => {
                        const active = activeSizeId === preset.id;
                        return (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() =>
                                    applySizePreset(preset.width, preset.depth)
                                }
                                className={`rounded-xl border px-2 py-2 text-center transition ${
                                    active
                                        ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                            >
                                <span className="block text-xs font-bold">
                                    {preset.label}
                                </span>
                                <span
                                    className={`mt-0.5 block text-[10px] ${
                                        active
                                            ? "text-slate-300"
                                            : "text-slate-400"
                                    }`}
                                >
                                    {preset.sub}
                                </span>
                            </button>
                        );
                    })}
                </div>

                <label className="mt-2 flex cursor-pointer items-center justify-between gap-3 rounded-lg px-1 py-1 text-xs font-medium text-slate-700">
                    <span>Altlık (Kaide) Ekle</span>
                    <input
                        type="checkbox"
                        checked={addBaseplate}
                        onChange={(event) =>
                            setAddBaseplate(event.target.checked)
                        }
                        className="h-4 w-4 accent-blue-600"
                    />
                </label>
            </div>

            {/* Collapsed Advanced Settings for Power Users */}
            <div className="border-t border-slate-200 pt-3">
                <button
                    type="button"
                    onClick={() => setShowAdvanced((prev) => !prev)}
                    className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
                    aria-expanded={showAdvanced}
                >
                    <span className="flex items-center gap-1.5">
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Gelişmiş Ayarlar
                    </span>
                    {showAdvanced ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                    )}
                </button>

                {showAdvanced && (
                    <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <label className="flex flex-col gap-1 text-xs text-slate-600">
                            Renk Paleti
                            <select
                                value={paletteType}
                                onChange={(e) =>
                                    setPaletteType(
                                        e.target.value as PaletteType,
                                    )
                                }
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
                            >
                                <option value="CLASSIC_BRICK">
                                    Klasik Tuğla Paleti (Önerilen)
                                </option>
                                <option value="FILAMENT_PLA">
                                    3D Yazıcı Filamentleri (PLA)
                                </option>
                                <option value="ADAPTIVE">
                                    Görselden Otomatik Renkler
                                </option>
                            </select>
                        </label>

                        {paletteType === "ADAPTIVE" && (
                            <label className="flex flex-col gap-1 text-xs text-slate-600">
                                Maksimum Renk: {maxColors}
                                <input
                                    type="range"
                                    min="4"
                                    max="16"
                                    step="2"
                                    value={maxColors}
                                    onChange={(e) =>
                                        setMaxColors(Number(e.target.value))
                                    }
                                />
                            </label>
                        )}

                        <label className="flex flex-col gap-1 text-xs text-slate-600">
                            Genişlik: {targetWidthStuds} stud
                            <input
                                type="range"
                                min="12"
                                max="48"
                                step="1"
                                value={Math.min(48, targetWidthStuds)}
                                onChange={(event) =>
                                    setTargetWidthStuds(
                                        Number(event.target.value),
                                    )
                                }
                            />
                        </label>

                        <label className="flex flex-col gap-1 text-xs text-slate-600">
                            Derinlik: {depthStuds} stud
                            <input
                                type="range"
                                min={STUD_GRID_LIMITS.MIN_DEPTH}
                                max="24"
                                step="1"
                                value={Math.min(24, depthStuds)}
                                onChange={(event) =>
                                    setDepthStuds(Number(event.target.value))
                                }
                            />
                        </label>

                        <label className="flex items-center justify-between gap-2 text-xs text-slate-700">
                            <span>Arka Planı Otomatik Sil</span>
                            <input
                                type="checkbox"
                                checked={autoRemoveBg}
                                onChange={(e) =>
                                    setAutoRemoveBg(e.target.checked)
                                }
                                className="h-4 w-4 accent-blue-600"
                            />
                        </label>

                        {volumeMode === "CUP_REVOLVE" && (
                            <label className="flex items-center justify-between gap-2 text-xs text-slate-700">
                                <span>İçi Boşluklu Kupa</span>
                                <input
                                    type="checkbox"
                                    checked={isHollow}
                                    onChange={(e) =>
                                        setIsHollow(e.target.checked)
                                    }
                                    className="h-4 w-4 accent-blue-600"
                                />
                            </label>
                        )}

                        <label className="flex items-center justify-between gap-2 text-xs text-slate-700">
                            <span>Havada Kalanları Destekle</span>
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
                                    setPrinterTolerance(
                                        Number(event.target.value),
                                    )
                                }
                            />
                        </label>

                        <ColorCalibrationSection />
                    </div>
                )}
            </div>

            {isProcessing && (
                <div
                    className="rounded-lg border border-blue-200 bg-blue-50 p-2 text-center text-xs font-semibold text-blue-700"
                    role="status"
                >
                    Model 3B işleniyor...
                </div>
            )}
        </aside>
    );
}
