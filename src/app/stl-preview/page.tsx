"use client";

import Link from "next/link";
import {
    useCallback,
    useMemo,
    useRef,
    useState,
    type ChangeEvent,
    type DragEvent,
} from "react";
import {
    AlertTriangle,
    ArrowLeft,
    Box,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Eye,
    EyeOff,
    Focus,
    Grid3x3,
    Layers,
    Plus,
    Printer,
    RotateCcw,
    SlidersHorizontal,
    Trash2,
    Upload,
} from "lucide-react";
import { BAMBU_PLA_PALETTE } from "@/constants/brickSpecs";
import { exportCalibrationPairSTL } from "@/lib/stlExporter";
import {
    LAYER_HEIGHT_OPTIONS,
    PRINTER_BED_PRESETS,
    formatFileSize,
    formatPrintDuration,
    validateStlFile,
    type StlMetrics,
} from "@/lib/stlAnalyzer";
import {
    StlPrinterViewport,
    type CameraCommand,
    type CameraPresetView,
    type LoadedStlModel,
} from "@/components/StlPrinterViewport";

const FILAMENT_SWATCHES = BAMBU_PLA_PALETTE.slice(0, 10);

const CAMERA_VIEWS: { id: CameraPresetView; label: string }[] = [
    { id: "iso", label: "İzo" },
    { id: "top", label: "Üst" },
    { id: "front", label: "Ön" },
    { id: "side", label: "Yan" },
];

export default function StlPreviewPage() {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const modelCounterRef = useRef(0);

    const [models, setModels] = useState<LoadedStlModel[]>([]);
    const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
    const [bedId, setBedId] = useState<string>(PRINTER_BED_PRESETS[0].id);
    const [layerHeightMm, setLayerHeightMm] = useState<number>(0.2);
    const [zUpImport, setZUpImport] = useState<boolean>(true);
    const [centerOnBed, setCenterOnBed] = useState<boolean>(true);
    const [showWireframe, setShowWireframe] = useState<boolean>(false);
    const [showBuildVolume, setShowBuildVolume] = useState<boolean>(true);
    const [slicePercent, setSlicePercent] = useState<number>(100);
    const [dockExpanded, setDockExpanded] = useState<boolean>(true);
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [parseError, setParseError] = useState<string | null>(null);

    const [aggregateMetrics, setAggregateMetrics] =
        useState<StlMetrics | null>(null);
    const [maxModelHeightMm, setMaxModelHeightMm] = useState<number>(0);
    const [cameraCommand, setCameraCommand] = useState<CameraCommand>({
        view: "iso",
        nonce: 0,
    });

    const activeBed = useMemo(
        () =>
            PRINTER_BED_PRESETS.find((preset) => preset.id === bedId) ??
            PRINTER_BED_PRESETS[0],
        [bedId],
    );

    const triggerCamera = useCallback((view: CameraPresetView) => {
        setCameraCommand((prev) => ({ view, nonce: prev.nonce + 1 }));
    }, []);

    const loadStlFiles = useCallback(
        async (fileList: FileList | File[]) => {
            const files = Array.from(fileList);
            if (files.length === 0) return;

            setUploadError(null);
            const loaded: LoadedStlModel[] = [];
            const errors: string[] = [];

            for (const file of files) {
                const check = validateStlFile(file.name, file.size);
                if (!check.valid) {
                    errors.push(`${file.name}: ${check.error}`);
                    continue;
                }
                try {
                    const buffer = await file.arrayBuffer();
                    modelCounterRef.current += 1;
                    const colorIdx =
                        (modelCounterRef.current + 4) %
                        FILAMENT_SWATCHES.length;
                    loaded.push({
                        id: `stl-${Date.now()}-${modelCounterRef.current}`,
                        name: file.name,
                        fileSizeBytes: file.size,
                        buffer,
                        colorHex: FILAMENT_SWATCHES[colorIdx].hex,
                        visible: true,
                    });
                } catch {
                    errors.push(`${file.name}: Dosya okunamadı.`);
                }
            }

            if (errors.length > 0) {
                setUploadError(errors[0]);
            }

            if (loaded.length > 0) {
                setModels((prev) => [...prev, ...loaded]);
                setSelectedModelId(loaded[loaded.length - 1].id);
                setSlicePercent(100);
                setDockExpanded(true);
                triggerCamera("fit");
            }
        },
        [triggerCamera],
    );

    const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
        if (event.target.files) {
            void loadStlFiles(event.target.files);
            event.target.value = "";
        }
    };

    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setIsDragging(false);
        if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
            void loadStlFiles(event.dataTransfer.files);
        }
    };

    const handleLoadCalibrationSample = async () => {
        setUploadError(null);
        try {
            const blob = exportCalibrationPairSTL(0.12);
            const buffer = await blob.arrayBuffer();
            modelCounterRef.current += 1;
            const sampleModel: LoadedStlModel = {
                id: `stl-sample-${Date.now()}-${modelCounterRef.current}`,
                name: "kalibrasyon-cifti-2x2.stl",
                fileSizeBytes: buffer.byteLength,
                buffer,
                colorHex: "#00A6ED",
                visible: true,
            };
            setModels((prev) => [...prev, sampleModel]);
            setSelectedModelId(sampleModel.id);
            setSlicePercent(100);
            setDockExpanded(true);
            triggerCamera("fit");
        } catch {
            setUploadError("Örnek kalibrasyon STL dosyası oluşturulamadı.");
        }
    };

    const handleColorSelect = (hex: string) => {
        setModels((prev) => {
            if (prev.length === 0) return prev;
            const targetId = selectedModelId ?? prev[prev.length - 1].id;
            return prev.map((m) =>
                m.id === targetId ? { ...m, colorHex: hex } : m,
            );
        });
    };

    const handleToggleVisibility = (id: string) => {
        setModels((prev) =>
            prev.map((m) => (m.id === id ? { ...m, visible: !m.visible } : m)),
        );
    };

    const handleRemoveModel = (id: string) => {
        setModels((prev) => {
            const next = prev.filter((m) => m.id !== id);
            if (selectedModelId === id) {
                setSelectedModelId(next.length > 0 ? next[next.length - 1].id : null);
            }
            if (next.length === 0) {
                setSlicePercent(100);
            }
            return next;
        });
    };

    const handleClearAll = () => {
        setModels([]);
        setSelectedModelId(null);
        setSlicePercent(100);
        setUploadError(null);
        setParseError(null);
        triggerCamera("iso");
    };

    const handleMetricsChange = useCallback(
        (aggregate: StlMetrics | null, maxH: number) => {
            setAggregateMetrics(aggregate);
            setMaxModelHeightMm(maxH);
        },
        [],
    );

    const activeModel = useMemo(
        () =>
            models.find((m) => m.id === selectedModelId) ??
            models[models.length - 1] ??
            null,
        [models, selectedModelId],
    );

    const activeLayerCount = aggregateMetrics?.layerCount ?? 0;
    const activeSliceLayer =
        activeLayerCount > 0
            ? Math.max(1, Math.round((slicePercent / 100) * activeLayerCount))
            : 0;
    const activeSliceHeightMm =
        maxModelHeightMm > 0
            ? (slicePercent / 100) * maxModelHeightMm
            : 0;

    const displayedError = uploadError ?? parseError;

    return (
        <main className="flex h-screen w-full flex-col overflow-hidden bg-[#11151d] text-slate-100">
            <input
                ref={fileInputRef}
                type="file"
                accept=".stl"
                multiple
                onChange={handleFileInputChange}
                className="sr-only"
                aria-label="STL dosyası yükle"
            />

            {/* Top Studio Navigation Bar */}
            <header className="flex shrink-0 items-center justify-between gap-6 border-b border-white/10 bg-slate-950 px-4 py-3 sm:px-6">
                <div className="flex items-center gap-6">
                    <Link
                        href="/"
                        className="flex items-center gap-3 transition hover:opacity-90"
                    >
                        <div className="grid h-9 w-9 place-items-center rounded-lg bg-amber-400 text-lg font-black text-slate-950 shadow-lg shadow-amber-400/20">
                            K
                        </div>
                        <div>
                            <p className="hidden text-[10px] font-semibold uppercase tracking-[0.24em] text-amber-300 sm:block">
                                Online brick studio
                            </p>
                            <span className="text-lg font-black tracking-tight text-white sm:text-xl">
                                Brick&apos;kitchen
                            </span>
                        </div>
                    </Link>

                    <nav
                        aria-label="Sayfa gezintisi"
                        className="hidden items-center gap-6 border-l border-white/10 pl-6 text-sm md:flex"
                    >
                        <Link
                            href="/"
                            className="flex items-center gap-1.5 font-medium text-slate-400 transition hover:text-white"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Stüdyo
                        </Link>
                        <span className="border-b-2 border-amber-400 pb-0.5 font-semibold text-white">
                            STL Yazıcı Önizleme
                        </span>
                    </nav>
                </div>

                <div className="flex items-center gap-3">
                    <Link
                        href="/"
                        className="flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-white/30 hover:text-white md:hidden"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Stüdyo
                    </Link>
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-2 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 sm:text-sm"
                    >
                        <Upload className="h-4 w-4" />
                        STL Yükle
                    </button>
                </div>
            </header>

            {/* Full-Viewport 3D Printer Build Plate Canvas + Minimal HUD */}
            <div
                className="relative min-h-0 flex-1 overflow-hidden"
                onDragOver={(event) => {
                    event.preventDefault();
                    if (!isDragging) setIsDragging(true);
                }}
                onDragLeave={(event) => {
                    if (
                        event.currentTarget.contains(
                            event.relatedTarget as Node | null,
                        )
                    ) {
                        return;
                    }
                    setIsDragging(false);
                }}
                onDrop={handleDrop}
            >
                <StlPrinterViewport
                    models={models}
                    bed={activeBed}
                    layerHeightMm={layerHeightMm}
                    zUpImport={zUpImport}
                    centerOnBed={centerOnBed}
                    showWireframe={showWireframe}
                    showBuildVolume={showBuildVolume}
                    slicePercent={slicePercent}
                    cameraCommand={cameraCommand}
                    onMetricsChange={handleMetricsChange}
                    onParseError={setParseError}
                />

                {/* Full-Viewport Drag Overlay */}
                {isDragging && (
                    <div className="pointer-events-none absolute inset-4 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-amber-400 bg-slate-950/85">
                        <div className="text-center">
                            <Upload className="mx-auto h-10 w-10 text-amber-400" />
                            <p className="mt-3 text-lg font-bold text-white">
                                STL dosyasını yazıcı tablasına bırak
                            </p>
                            <p className="mt-1 text-sm text-slate-400">
                                Binary ve ASCII .stl dosyaları desteklenir
                            </p>
                        </div>
                    </div>
                )}

                {/* Top-Left Compact Technical Readout (Unboxed Tabular Telemetry) */}
                {aggregateMetrics && aggregateMetrics.triangleCount > 0 && (
                    <div className="pointer-events-auto absolute left-4 top-4 z-10 max-w-md rounded-xl border border-white/10 bg-slate-950/92 px-4 py-3 shadow-xl">
                        <div className="flex items-center justify-between gap-4">
                            <div className="flex items-center gap-2">
                                <Printer className="h-4 w-4 text-amber-400" />
                                <span className="text-xs font-semibold text-slate-200">
                                    {activeBed.name}
                                </span>
                            </div>
                            {aggregateMetrics.fitsOnBed ? (
                                <span className="flex items-center gap-1 text-xs font-semibold text-emerald-400">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Tablaya Sığıyor
                                </span>
                            ) : (
                                <span className="flex items-center gap-1 text-xs font-semibold text-red-400">
                                    <AlertTriangle className="h-3.5 w-3.5" />
                                    Taşıyor ({aggregateMetrics.overflowAxes.join(", ")})
                                </span>
                            )}
                        </div>

                        <div className="mt-2.5 grid grid-cols-2 gap-x-5 gap-y-2 border-t border-white/10 pt-2.5 text-xs tabular-nums sm:grid-cols-4">
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                                    Ölçü (mm)
                                </p>
                                <p className="mt-0.5 font-semibold text-white">
                                    {aggregateMetrics.widthMm.toFixed(1)}×
                                    {aggregateMetrics.depthMm.toFixed(1)}×
                                    {aggregateMetrics.heightMm.toFixed(1)}
                                </p>
                            </div>
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                                    Katman
                                </p>
                                <p className="mt-0.5 font-semibold text-white">
                                    {aggregateMetrics.layerCount} katman
                                </p>
                            </div>
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                                    Tahmini PLA
                                </p>
                                <p className="mt-0.5 font-semibold text-white">
                                    {aggregateMetrics.estimatedWeightGrams.toFixed(1)} g ·{" "}
                                    {aggregateMetrics.estimatedFilamentMeters.toFixed(1)} m
                                </p>
                            </div>
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                                    Baskı Süresi
                                </p>
                                <p className="mt-0.5 font-semibold text-white">
                                    ~{formatPrintDuration(aggregateMetrics.estimatedPrintMinutes)}
                                </p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Top-Right Compact Camera Preset Strip */}
                <div className="pointer-events-auto absolute right-4 top-4 z-10 flex items-center gap-1 rounded-xl border border-white/10 bg-slate-950/92 p-1 shadow-xl">
                    {CAMERA_VIEWS.map((cam) => (
                        <button
                            key={cam.id}
                            type="button"
                            onClick={() => triggerCamera(cam.id)}
                            className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
                        >
                            {cam.label}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => triggerCamera("fit")}
                        title="Modele odaklan"
                        className="flex items-center gap-1 rounded-lg border-l border-white/10 px-2.5 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-white/10 hover:text-amber-200"
                    >
                        <Focus className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Odakla</span>
                    </button>
                </div>

                {/* Error Banner */}
                {displayedError && (
                    <div
                        role="alert"
                        className="pointer-events-auto absolute left-1/2 top-20 z-20 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/95 px-4 py-2.5 text-xs font-medium text-red-100 shadow-lg"
                    >
                        <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                        <span>{displayedError}</span>
                    </div>
                )}

                {/* Empty-State Floating Upload Card (Leaves 3D Printer Bed Visible) */}
                {models.length === 0 && (
                    <div className="pointer-events-auto absolute left-4 top-4 z-10 w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-white/15 bg-slate-950/92 p-5 shadow-2xl">
                        <div className="flex items-center gap-2 text-amber-400">
                            <Printer className="h-4 w-4" />
                            <span className="text-[11px] font-bold uppercase tracking-[0.18em]">
                                3B Yazıcı Tabla Önizleme
                            </span>
                        </div>
                        <h1 className="mt-2 text-lg font-bold tracking-tight text-white">
                            STL dosyanı baskı öncesi tablada kontrol et
                        </h1>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                            Brick&apos;kitchen&apos;da oluşturduğun veya elindeki herhangi bir{" "}
                            <span className="font-mono text-slate-200">.stl</span> dosyasını
                            bu ekrana sürükleyip bırak. Yazıcı tablasına oturumunu, katman
                            kesitini ve filament miktarını canlı gör.
                        </p>

                        <div className="mt-4 flex flex-col gap-2">
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-amber-300"
                            >
                                <Upload className="h-4 w-4" />
                                STL Dosyası Seç (.stl)
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleLoadCalibrationSample()}
                                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50 hover:bg-white/10"
                            >
                                <Box className="h-3.5 w-3.5 text-amber-400" />
                                Örnek Kalibrasyon STL&apos;i Yükle (2×2 Test)
                            </button>
                        </div>

                        <p className="mt-3 text-[11px] text-slate-500">
                            Sol tık: döndür · Sağ tık: kaydır · Tekerlek: yakınlaştır
                        </p>
                    </div>
                )}

                {/* Collapsible Bottom Slicer Control Dock */}
                <div className="pointer-events-auto absolute bottom-3 left-1/2 z-10 w-[min(980px,calc(100vw-1.5rem))] -translate-x-1/2">
                    <div className="mb-1.5 flex justify-center">
                        <button
                            type="button"
                            onClick={() => setDockExpanded((v) => !v)}
                            className="flex items-center gap-1.5 rounded-t-lg border border-white/15 bg-slate-950/95 px-3.5 py-1 text-xs font-semibold text-slate-200 shadow-lg transition hover:border-amber-400/50 hover:text-white"
                        >
                            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
                            Yazıcı &amp; Katman Ayarları
                            {dockExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                            ) : (
                                <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                            )}
                        </button>
                    </div>

                    {dockExpanded && (
                        <div className="rounded-2xl border border-white/12 bg-slate-950/94 p-3.5 shadow-2xl sm:p-4">
                            {/* Layer Slice Scrubber (Active when models are loaded) */}
                            {models.length > 0 && activeLayerCount > 0 && (
                                <div className="mb-3.5 border-b border-white/10 pb-3">
                                    <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                                        <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                                            <Layers className="h-3.5 w-3.5 text-amber-400" />
                                            Katman Kesiti (Z-Önizleme)
                                        </span>
                                        <div className="flex items-center gap-3 tabular-nums">
                                            <span className="text-slate-300">
                                                Katman{" "}
                                                <strong className="text-amber-300">
                                                    {activeSliceLayer}
                                                </strong>{" "}
                                                / {activeLayerCount} ·{" "}
                                                {activeSliceHeightMm.toFixed(1)} mm
                                            </span>
                                            {slicePercent < 100 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setSlicePercent(100)}
                                                    className="flex items-center gap-1 rounded border border-white/15 px-2 py-0.5 text-[11px] font-medium text-slate-300 hover:border-amber-400/50 hover:text-white"
                                                >
                                                    <RotateCcw className="h-3 w-3" />
                                                    Tam Model
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <input
                                        type="range"
                                        min={2}
                                        max={100}
                                        step={1}
                                        value={slicePercent}
                                        onChange={(e) =>
                                            setSlicePercent(Number(e.target.value))
                                        }
                                        aria-label="Katman kesit yüksekliği"
                                        className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-amber-400"
                                    />
                                </div>
                            )}

                            {/* Controls Grid */}
                            <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
                                {/* Printer Bed Presets */}
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                        Tabla
                                    </span>
                                    {PRINTER_BED_PRESETS.map((preset) => (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => setBedId(preset.id)}
                                            title={preset.name}
                                            className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                                                bedId === preset.id
                                                    ? "bg-amber-400 text-slate-950"
                                                    : "bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
                                            }`}
                                        >
                                            {preset.shortLabel}
                                        </button>
                                    ))}
                                </div>

                                {/* Layer Height */}
                                <div className="flex items-center gap-1">
                                    <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                        Katman
                                    </span>
                                    {LAYER_HEIGHT_OPTIONS.map((lh) => (
                                        <button
                                            key={lh}
                                            type="button"
                                            onClick={() => setLayerHeightMm(lh)}
                                            className={`rounded-lg px-2 py-1 text-xs font-semibold tabular-nums transition ${
                                                layerHeightMm === lh
                                                    ? "bg-slate-100 text-slate-950"
                                                    : "bg-white/5 text-slate-300 hover:bg-white/10"
                                            }`}
                                        >
                                            {lh.toFixed(2)}
                                        </button>
                                    ))}
                                </div>

                                {/* View & Orientation Toggles */}
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setZUpImport((v) => !v)}
                                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                            zUpImport
                                                ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                                                : "border-white/10 bg-white/5 text-slate-300"
                                        }`}
                                        title="Slicer Z-yukarı koordinat dönüşümü"
                                    >
                                        {zUpImport ? "Z-Yukarı (Slicer)" : "Y-Yukarı"}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setCenterOnBed((v) => !v)}
                                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                            centerOnBed
                                                ? "border-white/25 bg-white/15 text-white"
                                                : "border-white/10 bg-white/5 text-slate-400"
                                        }`}
                                    >
                                        Ortala
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowWireframe((v) => !v)}
                                        className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                            showWireframe
                                                ? "border-sky-400/50 bg-sky-400/15 text-sky-200"
                                                : "border-white/10 bg-white/5 text-slate-400 hover:text-slate-200"
                                        }`}
                                    >
                                        <Grid3x3 className="h-3.5 w-3.5" />
                                        Mesh
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowBuildVolume((v) => !v)}
                                        className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                            showBuildVolume
                                                ? "border-white/25 bg-white/15 text-white"
                                                : "border-white/10 bg-white/5 text-slate-400 hover:text-slate-200"
                                        }`}
                                    >
                                        <Box className="h-3.5 w-3.5" />
                                        Hacim
                                    </button>
                                </div>
                            </div>

                            {/* Filament Swatches + Loaded Files Strip */}
                            {models.length > 0 && (
                                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
                                    {/* Loaded Files */}
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {models.map((model) => {
                                            const isSelected =
                                                activeModel?.id === model.id;
                                            return (
                                                <div
                                                    key={model.id}
                                                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition ${
                                                        isSelected
                                                            ? "border-amber-400/60 bg-white/10 text-white"
                                                            : "border-white/10 bg-white/5 text-slate-300"
                                                    }`}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setSelectedModelId(model.id)
                                                        }
                                                        className="flex items-center gap-1.5 text-left"
                                                    >
                                                        <span
                                                            className="h-3 w-3 shrink-0 rounded-full border border-white/30"
                                                            style={{
                                                                backgroundColor:
                                                                    model.colorHex,
                                                            }}
                                                        />
                                                        <span className="max-w-[140px] truncate font-medium">
                                                            {model.name}
                                                        </span>
                                                        <span className="text-[10px] text-slate-400">
                                                            {formatFileSize(
                                                                model.fileSizeBytes,
                                                            )}
                                                        </span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleToggleVisibility(
                                                                model.id,
                                                            )
                                                        }
                                                        aria-label={
                                                            model.visible
                                                                ? "Modeli gizle"
                                                                : "Modeli göster"
                                                        }
                                                        className="p-0.5 text-slate-400 hover:text-white"
                                                    >
                                                        {model.visible ? (
                                                            <Eye className="h-3.5 w-3.5" />
                                                        ) : (
                                                            <EyeOff className="h-3.5 w-3.5 text-slate-600" />
                                                        )}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleRemoveModel(model.id)
                                                        }
                                                        aria-label="Dosyayı kaldır"
                                                        className="p-0.5 text-slate-400 hover:text-red-400"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                            );
                                        })}
                                        <button
                                            type="button"
                                            onClick={() =>
                                                fileInputRef.current?.click()
                                            }
                                            className="flex items-center gap-1 rounded-lg border border-dashed border-white/20 px-2 py-1 text-xs font-medium text-slate-300 transition hover:border-amber-400/60 hover:text-white"
                                        >
                                            <Plus className="h-3.5 w-3.5" />
                                            Ekle
                                        </button>
                                        {models.length > 1 && (
                                            <button
                                                type="button"
                                                onClick={handleClearAll}
                                                className="px-1.5 py-1 text-xs text-slate-400 hover:text-red-300"
                                            >
                                                Temizle
                                            </button>
                                        )}
                                    </div>

                                    {/* Filament Color Swatches */}
                                    <div className="flex items-center gap-1.5">
                                        <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                            Filament
                                        </span>
                                        {FILAMENT_SWATCHES.map((swatch) => {
                                            const selected =
                                                activeModel?.colorHex.toLowerCase() ===
                                                swatch.hex.toLowerCase();
                                            return (
                                                <button
                                                    key={swatch.id}
                                                    type="button"
                                                    onClick={() =>
                                                        handleColorSelect(
                                                            swatch.hex,
                                                        )
                                                    }
                                                    title={swatch.name}
                                                    aria-label={swatch.name}
                                                    className={`h-5 w-5 rounded-full border transition ${
                                                        selected
                                                            ? "scale-110 border-amber-400 ring-2 ring-amber-400/50"
                                                            : "border-white/25 hover:scale-105"
                                                    }`}
                                                    style={{
                                                        backgroundColor:
                                                            swatch.hex,
                                                    }}
                                                />
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </main>
    );
}
