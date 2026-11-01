"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { STUD_GRID_LIMITS } from "@/constants/brickSpecs";
import { useBrickStore } from "@/store/useBrickStore";

const isPngFile = (file: File): boolean =>
    file.type === "image/png" || file.name.toLowerCase().endsWith(".png");

interface ControlSidebarProps {
    isOpen: boolean;
    onToggle: () => void;
}

export function ControlSidebar({
    isOpen,
    onToggle,
}: ControlSidebarProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const sourceFile = useBrickStore((state) => state.sourceFile);
    const targetWidthStuds = useBrickStore((state) => state.targetWidthStuds);
    const depthStuds = useBrickStore((state) => state.depthStuds);
    const addBaseplate = useBrickStore((state) => state.addBaseplate);
    const autoSupportFloating = useBrickStore(
        (state) => state.autoSupportFloating,
    );
    const studToleranceMm = useBrickStore(
        (state) => state.printerConfig.studToleranceMm,
    );
    const isProcessing = useBrickStore((state) => state.isProcessing);
    const setSourceFile = useBrickStore((state) => state.setSourceFile);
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
    const runPipeline = useBrickStore((state) => state.runPipeline);

    useEffect(() => {
        void runPipeline();
    }, [
        sourceFile,
        targetWidthStuds,
        depthStuds,
        addBaseplate,
        autoSupportFloating,
        runPipeline,
    ]);

    const selectFile = useCallback(
        (file: File | undefined) => {
            if (file && isPngFile(file)) {
                setSourceFile(file);
            }
        },
        [setSourceFile],
    );

    if (!isOpen) {
        return (
            <aside className="flex w-12 shrink-0 items-start justify-center border-r border-slate-200 bg-white p-2">
                <button
                    type="button"
                    onClick={onToggle}
                    aria-label="Model ayarlarını aç"
                    title="Model ayarlarını aç"
                    className="grid h-9 w-9 place-items-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600"
                >
                    ⚙
                </button>
            </aside>
        );
    }

    return (
        <aside className="flex max-h-full w-full max-w-xs shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-200 bg-white p-4">
            <div>
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-semibold text-slate-900">
                            Model Ayarları
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">
                            PNG görselini brick modeline dönüştür.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onToggle}
                        aria-label="Ayarları kapat"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-lg leading-none text-slate-500 hover:bg-slate-100"
                    >
                        ‹
                    </button>
                </div>
            </div>

            <button
                type="button"
                className={`rounded-lg border-2 border-dashed p-4 text-center transition ${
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
                    accept="image/png,.png"
                    className="hidden"
                    onChange={(event) => selectFile(event.target.files?.[0])}
                />
                <span className="text-sm font-medium text-slate-700">
                    {sourceFile
                        ? sourceFile.name
                        : "PNG dosyasını sürükle veya seç"}
                </span>
                <span className="mt-1 block text-xs text-slate-500">
                    Yalnızca şeffaf arka planlı PNG
                </span>
            </button>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
                Genişlik: {targetWidthStuds} stud
                <span className="text-xs font-normal text-slate-500">
                    Yeni görselde çözünürlük otomatik önerilir; istediğin değeri
                    yazabilirsin.
                </span>
                <input
                    type="number"
                    min="1"
                    step="1"
                    value={targetWidthStuds}
                    className="rounded border border-slate-300 px-2 py-1"
                    onChange={(event) =>
                        setTargetWidthStuds(Number(event.target.value))
                    }
                />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
                Derinlik: {depthStuds} stud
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

            <label className="flex items-center justify-between gap-4 text-sm font-medium text-slate-700">
                Kaide (Baseplate)
                <input
                    type="checkbox"
                    checked={addBaseplate}
                    onChange={(event) => setAddBaseplate(event.target.checked)}
                    className="h-4 w-4 accent-blue-600"
                />
            </label>

            <label className="flex items-center justify-between gap-4 text-sm font-medium text-slate-700">
                Havada kalan parçaları destekle
                <input
                    type="checkbox"
                    checked={autoSupportFloating}
                    onChange={(event) =>
                        setAutoSupportFloating(event.target.checked)
                    }
                    className="h-4 w-4 accent-blue-600"
                />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
                Yazıcı toleransı: {studToleranceMm.toFixed(2)} mm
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

            {isProcessing && (
                <p className="text-sm text-blue-600" role="status">
                    Model işleniyor...
                </p>
            )}
        </aside>
    );
}
