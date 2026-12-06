import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Box,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Grid2x2,
  Layers,
  Leaf,
  Loader2,
  Printer,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  computeColorPlateLayouts,
  computeMonolithicPrintMetrics,
  generateColorPlateStls,
  generateMonolithicStl,
  generateSingleColorPlateStl,
  parseStlBuffer,
} from '../engine/stlEngine';
import { buildModelFromGrid, getBrickPhysicalDims } from '../engine/voxelEngine';
import { project3DGridTo2DMosaicGrid } from '../engine/localImageTo3d';
import { generateBomCsv, generatePrintableBookletHtml } from '../engine/exporters';
import { PRINTER_PRESETS } from '../engine/types';
import type {
  BuiltModel,
  ExportMode,
  ExternalStlAnalysis,
  PrinterPreset,
  PrintProfile,
} from '../engine/types';
import { LazyBrickViewport3D, type CameraPresetKey } from './LazyBrickViewport3D';

interface PrintExportTabProps {
  model: BuiltModel;
  exportMode: ExportMode;
  onExportModeChange: (mode: ExportMode) => void;
  printProfile: PrintProfile;
  onPrintProfileChange: (profile: PrintProfile) => void;
  pitchMm: number;
  onPitchMmChange: (val: number) => void;
  toleranceMm: number;
  onToleranceMmChange: (val: number) => void;
  bedGapMm: number;
  onBedGapMmChange: (val: number) => void;
  hollowEnabled: boolean;
  onHollowToggle: (val: boolean) => void;
  sideLocksEnabled: boolean;
  onSideLocksToggle: (val: boolean) => void;
  includeAutoSupports: boolean;
  onIncludeAutoSupportsToggle: (val: boolean) => void;
  selectedPlateColorId: string | null;
  onSelectedPlateColorIdChange: (colorId: string | null) => void;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const TURKISH_ASCII_MAP: Record<string, string> = {
  ğ: 'g',
  ü: 'u',
  ş: 's',
  ı: 'i',
  ö: 'o',
  ç: 'c',
};

function slugify(str: string): string {
  return (
    str
      .toLocaleLowerCase('tr-TR')
      .replace(/[ğüşıöç]/g, (ch) => TURKISH_ASCII_MAP[ch] ?? ch)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'brick-kitchen-model'
  );
}

function formatDurationTurkish(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const mins = Math.round(totalMinutes % 60);
  if (hours <= 0) return `${mins} dk`;
  if (mins === 0) return `${hours} sa`;
  return `${hours} sa ${mins} dk`;
}

const CAMERA_SHORTCUTS: Array<{ key: CameraPresetKey; label: string }> = [
  { key: 'iso', label: '3B' },
  { key: 'top', label: 'Üst' },
  { key: 'front', label: 'Ön' },
  { key: 'side', label: 'Yan' },
  { key: 'reset', label: 'Sıfırla' },
];

export const PrintExportTab: React.FC<PrintExportTabProps> = ({
  model,
  exportMode,
  onExportModeChange,
  printProfile,
  onPrintProfileChange,
  pitchMm,
  onPitchMmChange,
  toleranceMm,
  onToleranceMmChange,
  bedGapMm,
  onBedGapMmChange,
  hollowEnabled,
  onHollowToggle,
  sideLocksEnabled,
  onSideLocksToggle,
  includeAutoSupports,
  onIncludeAutoSupportsToggle,
  selectedPlateColorId,
  onSelectedPlateColorIdChange,
}) => {
  const [isZipping, setIsZipping] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  // Integrated 3D Printer Preview state
  const [selectedPrinterId, setSelectedPrinterId] = useState<string>(PRINTER_PRESETS[0].id);
  const [customInputs, setCustomInputs] = useState({ widthMm: '200', depthMm: '200', heightMm: '200' });
  const [plaPriceInput, setPlaPriceInput] = useState<string>('850');
  const [externalStl, setExternalStl] = useState<ExternalStlAnalysis | null>(null);
  const [sourceMode, setSourceMode] = useState<'model' | 'external'>('model');
  const [printerViewMode, setPrinterViewMode] = useState<'print-layout' | 'assembled'>('print-layout');
  const [stlError, setStlError] = useState<string | null>(null);
  const [cameraTrigger, setCameraTrigger] = useState<{ preset: CameraPresetKey; nonce: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCardRef = useRef<HTMLDivElement | null>(null);

  const clampDim = (raw: string, fallback = 200) => {
    const n = Number(raw);
    if (!Number.isFinite(n) || raw.trim() === '') return fallback;
    return Math.min(500, Math.max(60, Math.round(n)));
  };

  const clampPrice = (raw: string) => {
    const n = Number(raw);
    if (!Number.isFinite(n) || raw.trim() === '') return 850;
    return Math.min(5000, Math.max(100, Math.round(n)));
  };

  const customSize = {
    widthMm: clampDim(customInputs.widthMm),
    depthMm: clampDim(customInputs.depthMm),
    heightMm: clampDim(customInputs.heightMm),
  };
  const plaPricePerKg = clampPrice(plaPriceInput);

  const activePrinter: PrinterPreset =
    selectedPrinterId === 'custom'
      ? {
          id: 'custom',
          name: 'Özel Tabla',
          widthMm: customSize.widthMm,
          depthMm: customSize.depthMm,
          heightMm: customSize.heightMm,
        }
      : PRINTER_PRESETS.find((p) => p.id === selectedPrinterId) ?? PRINTER_PRESETS[0];

  const showingExternal = sourceMode === 'external' && externalStl !== null;

  // Derived 2D mosaic BuiltModel for Mod C (if active model is already 2D, reuse directly!)
  const mosaic2DModel = useMemo<BuiltModel | null>(() => {
    if (exportMode !== 'mosaic2d') return null;
    if (model.stats.layerCount <= 1) return model;
    const flatGrid = project3DGridTo2DMosaicGrid(model.rawGrid, 16);
    const title2d = model.title.includes('(2B') ? model.title : `${model.title} (2B Mozaik)`;
    return buildModelFromGrid(
      flatGrid,
      {
        title: title2d,
        description: 'Renk bazlı ayrı baskı ve yandan geçmeli kilit için 2B mozaik modeli.',
      },
      {
        hollowEnabled: false,
        sideLocksEnabled,
        pitchMm,
        toleranceMm,
        printProfile,
      },
    );
  }, [exportMode, model, sideLocksEnabled, pitchMm, toleranceMm, printProfile]);

  const activeModel = exportMode === 'mosaic2d' && mosaic2DModel ? mosaic2DModel : model;
  const isPlateMode = exportMode === 'modular' || exportMode === 'mosaic2d';

  const physDims = useMemo(
    () => getBrickPhysicalDims(pitchMm, toleranceMm, printProfile),
    [pitchMm, toleranceMm, printProfile],
  );
  const brickHeightWithStudMm = Number((physDims.heightMm + physDims.studHeight).toFixed(1));

  // Mode A (3B) & Mode C (2B): Exact per-color plate layouts (shared with STL exporter & 3D printer bed!)
  const plateLayouts = useMemo(() => {
    if (!isPlateMode) return [];
    return computeColorPlateLayouts(activeModel, {
      pitchMm,
      toleranceMm,
      bedGapMm,
      printProfile,
    });
  }, [activeModel, pitchMm, toleranceMm, bedGapMm, printProfile, isPlateMode]);

  const colorPlates = useMemo(() => plateLayouts.map((l) => l.summary), [plateLayouts]);

  const activePlateLayout = useMemo(() => {
    if (plateLayouts.length === 0) return null;
    if (selectedPlateColorId) {
      const found = plateLayouts.find((p) => p.summary.colorId === selectedPlateColorId);
      if (found) return found;
    }
    return plateLayouts[0];
  }, [plateLayouts, selectedPlateColorId]);

  // Mode B: Accurate monolithic dimensions, infill-adjusted PLA weight, and support pillar stats
  const monoMetrics = useMemo(() => {
    if (exportMode !== 'monolithic') return null;
    return computeMonolithicPrintMetrics(activeModel, {
      pitchMm,
      toleranceMm,
      includeAutoSupports,
      printProfile,
    });
  }, [activeModel, pitchMm, toleranceMm, includeAutoSupports, printProfile, exportMode]);

  // Standard vs Eco exact filament savings badge
  const ecoSavings = useMemo(() => {
    if (isPlateMode) {
      const ecoPlates =
        printProfile === 'eco'
          ? plateLayouts
          : computeColorPlateLayouts(activeModel, {
              pitchMm,
              toleranceMm,
              bedGapMm,
              printProfile: 'eco',
            });
      const stdPlates =
        printProfile === 'standard'
          ? plateLayouts
          : computeColorPlateLayouts(activeModel, {
              pitchMm,
              toleranceMm,
              bedGapMm,
              printProfile: 'standard',
            });
      const ecoGrams = ecoPlates.reduce((sum, p) => sum + p.summary.estimatedGramsPla, 0);
      const stdGrams = stdPlates.reduce((sum, p) => sum + p.summary.estimatedGramsPla, 0);
      const savedGrams = Math.max(0, Number((stdGrams - ecoGrams).toFixed(1)));
      const savedPct = stdGrams > 0 ? Math.round(((stdGrams - ecoGrams) / stdGrams) * 100) : 0;
      return {
        ecoGrams: Number(ecoGrams.toFixed(1)),
        stdGrams: Number(stdGrams.toFixed(1)),
        savedGrams,
        savedPct,
      };
    }

    const ecoMono =
      printProfile === 'eco' && monoMetrics
        ? monoMetrics
        : computeMonolithicPrintMetrics(activeModel, {
            pitchMm,
            toleranceMm,
            includeAutoSupports,
            printProfile: 'eco',
          });
    const stdMono =
      printProfile === 'standard' && monoMetrics
        ? monoMetrics
        : computeMonolithicPrintMetrics(activeModel, {
            pitchMm,
            toleranceMm,
            includeAutoSupports,
            printProfile: 'standard',
          });
    const savedGrams = Math.max(0, Number((stdMono.estimatedGramsPla - ecoMono.estimatedGramsPla).toFixed(1)));
    const savedPct =
      stdMono.estimatedGramsPla > 0
        ? Math.round(((stdMono.estimatedGramsPla - ecoMono.estimatedGramsPla) / stdMono.estimatedGramsPla) * 100)
        : 0;
    return {
      ecoGrams: ecoMono.estimatedGramsPla,
      stdGrams: stdMono.estimatedGramsPla,
      savedGrams,
      savedPct,
    };
  }, [
    isPlateMode,
    printProfile,
    plateLayouts,
    monoMetrics,
    activeModel,
    pitchMm,
    toleranceMm,
    bedGapMm,
    includeAutoSupports,
  ]);

  const oversizedPlateNames = useMemo(() => {
    return plateLayouts
      .filter(
        (p) =>
          p.summary.plateWidthMm > activePrinter.widthMm ||
          p.summary.plateDepthMm > activePrinter.depthMm ||
          brickHeightWithStudMm > activePrinter.heightMm,
      )
      .map((p) => p.summary.colorName);
  }, [plateLayouts, activePrinter, brickHeightWithStudMm]);

  const showingFlatPlate =
    !showingExternal && isPlateMode && printerViewMode === 'print-layout' && activePlateLayout !== null;
  const showingMonoModeB =
    !showingExternal && exportMode === 'monolithic' && printerViewMode === 'print-layout';

  const previewMetrics = useMemo(() => {
    if (showingExternal && externalStl) {
      return {
        title: externalStl.fileName,
        subtitle: 'Harici .STL Dosyası',
        widthMm: externalStl.sizeXMm,
        depthMm: externalStl.sizeYMm,
        heightMm: externalStl.sizeZMm,
        volumeCm3: externalStl.volumeCm3,
        gramsPla: externalStl.estimatedGramsPla,
        printMinutes: externalStl.estimatedPrintMinutes,
        costTry: Number(((externalStl.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1)),
      };
    }

    if (showingFlatPlate && activePlateLayout) {
      const s = activePlateLayout.summary;
      const plateMinutes = Math.max(8, Math.round(s.estimatedGramsPla * 4.8 + 8));
      return {
        title: `${s.colorName} Tablası (${s.brickCount} tuğla)`,
        subtitle: `${exportMode === 'mosaic2d' ? '2B Mozaik' : 'Parçalı 3B'} · ${pitchMm} mm · Tol. ${toleranceMm.toFixed(2)} mm · Aralık ${activePlateLayout.effectiveGapMm} mm`,
        widthMm: s.plateWidthMm,
        depthMm: s.plateDepthMm,
        heightMm: brickHeightWithStudMm,
        volumeCm3: s.estimatedVolumeCm3,
        gramsPla: s.estimatedGramsPla,
        printMinutes: plateMinutes,
        costTry: Number(((s.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1)),
      };
    }

    if (showingMonoModeB && monoMetrics) {
      return {
        title: `${activeModel.title} (Tek Parça)`,
        subtitle: `Monolitik · ${pitchMm} mm${
          includeAutoSupports && monoMetrics.supportPillarCount > 0
            ? ` · ${monoMetrics.supportPillarCount} destek direği`
            : ' · Desteksiz'
        }`,
        widthMm: monoMetrics.widthMm,
        depthMm: monoMetrics.depthMm,
        heightMm: monoMetrics.heightMm,
        volumeCm3: monoMetrics.volumeCm3,
        gramsPla: monoMetrics.estimatedGramsPla,
        printMinutes: monoMetrics.estimatedPrintMinutes,
        costTry: Number(((monoMetrics.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1)),
      };
    }

    return {
      title: `${activeModel.title} (Birleştirilmiş)`,
      subtitle: `${activeModel.stats.brickCount} tuğla · ${pitchMm} mm`,
      widthMm: activeModel.stats.widthMm,
      depthMm: activeModel.stats.depthMm,
      heightMm: activeModel.stats.heightMm,
      volumeCm3: activeModel.stats.estimatedVolumeCm3,
      gramsPla: activeModel.stats.estimatedGramsPla,
      printMinutes: activeModel.stats.estimatedPrintMinutes,
      costTry: Number(((activeModel.stats.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1)),
    };
  }, [
    showingExternal,
    externalStl,
    showingFlatPlate,
    activePlateLayout,
    showingMonoModeB,
    monoMetrics,
    activeModel,
    exportMode,
    pitchMm,
    toleranceMm,
    includeAutoSupports,
    brickHeightWithStudMm,
    plaPricePerKg,
  ]);

  const fitsWidth = previewMetrics.widthMm <= activePrinter.widthMm;
  const fitsDepth = previewMetrics.depthMm <= activePrinter.depthMm;
  const fitsHeight = previewMetrics.heightMm <= activePrinter.heightMm;
  const fitsAll = fitsWidth && fitsDepth && fitsHeight;

  const utilX = Math.round((previewMetrics.widthMm / Math.max(1, activePrinter.widthMm)) * 100);
  const utilY = Math.round((previewMetrics.depthMm / Math.max(1, activePrinter.depthMm)) * 100);
  const utilZ = Math.round((previewMetrics.heightMm / Math.max(1, activePrinter.heightMm)) * 100);

  const totalModelGrams =
    exportMode === 'monolithic' && monoMetrics
      ? monoMetrics.estimatedGramsPla
      : activeModel.stats.estimatedGramsPla;
  const totalModelCostTry = Number(((totalModelGrams / 1000) * plaPricePerKg).toFixed(1));

  // File downloads
  const handleDownloadPlateStl = (colorId: string) => {
    const plate = generateSingleColorPlateStl(activeModel, colorId, {
      pitchMm,
      toleranceMm,
      bedGapMm,
      printProfile,
    });
    if (!plate) return;
    const blob = new Blob([plate.buffer], { type: 'model/stl' });
    const profileTag = printProfile === 'eco' ? 'eco' : 'std';
    const modeTag = exportMode === 'mosaic2d' ? '2b' : '3b';
    downloadBlob(blob, `${slugify(activeModel.title)}-${modeTag}-${plate.colorId}-${profileTag}-${pitchMm}mm.stl`);
    setStatusNotice(
      `${plate.colorName} baskı tablası indirildi (${plate.brickCount} tuğla · ~${plate.estimatedGramsPla} g PLA).`,
    );
  };

  const handleDownloadAllZip = async () => {
    setIsZipping(true);
    setStatusNotice(null);
    setErrorNotice(null);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      const { default: JSZip } = await import('jszip');
      const platesWithBuffers = generateColorPlateStls(activeModel, {
        pitchMm,
        toleranceMm,
        bedGapMm,
        printProfile,
      });
      const zip = new JSZip();
      const baseSlug = slugify(activeModel.title);
      const profileTag = printProfile === 'eco' ? 'eco' : 'std';
      const modeTag = exportMode === 'mosaic2d' ? '2b' : '3b';
      const platesFolder = zip.folder('renk-tablalari-stl');
      for (const plate of platesWithBuffers) {
        platesFolder?.file(
          `${baseSlug}-${modeTag}-${plate.colorId}-${profileTag}-${pitchMm}mm.stl`,
          plate.buffer,
        );
      }
      zip.file(`${baseSlug}-parca-listesi-bom.csv`, generateBomCsv(activeModel));
      zip.file(`${baseSlug}-montaj-kitapcigi.html`, generatePrintableBookletHtml(activeModel));

      const blob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(blob, `${baseSlug}-${modeTag}-paketi.zip`);
      setStatusNotice(
        `${platesWithBuffers.length} renk STL tablası, CSV parça listesi ve montaj kitapçığı ZIP olarak indirildi.`,
      );
    } catch {
      setErrorNotice('ZIP paketi oluşturulurken bir hata oluştu. Lütfen tekrar deneyin.');
    } finally {
      setIsZipping(false);
    }
  };

  const handleDownloadCsvBom = () => {
    const csv = generateBomCsv(activeModel);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `${slugify(activeModel.title)}-parca-listesi-bom.csv`);
    setStatusNotice('CSV Parça Listesi (BOM) indirildi.');
  };

  const handleDownloadBookletHtml = () => {
    const html = generatePrintableBookletHtml(activeModel);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    downloadBlob(blob, `${slugify(activeModel.title)}-montaj-kitapcigi.html`);
    setStatusNotice(`${activeModel.title} montaj kitapçığı (HTML) indirildi.`);
  };

  const handleDownloadMonolithic = () => {
    const result = generateMonolithicStl(activeModel, {
      pitchMm,
      toleranceMm,
      includeAutoSupports,
      printProfile,
    });
    const blob = new Blob([result.buffer], { type: 'model/stl' });
    const suffix = includeAutoSupports && activeModel.stats.overhangCount > 0 ? 'monolitik-destekli' : 'monolitik';
    const profileTag = printProfile === 'eco' ? 'eco' : 'std';
    downloadBlob(blob, `${slugify(activeModel.title)}-${suffix}-${profileTag}-${pitchMm}mm.stl`);
    setStatusNotice(
      `Tek parça binary STL indirildi (${result.triangleCount.toLocaleString('tr-TR')} üçgen${
        result.supportPillarCount > 0 ? `, ${result.supportPillarCount} destek direği` : ''
      }).`,
    );
  };

  const handleStlFile = async (file: File | null | undefined) => {
    if (!file) return;
    setStlError(null);
    if (!file.name.toLowerCase().endsWith('.stl')) {
      setStlError('Lütfen yalnızca .STL uzantılı bir 3B baskı dosyası yükleyin.');
      return;
    }
    const MAX_STL_BYTES = 30 * 1024 * 1024;
    if (file.size > MAX_STL_BYTES) {
      setStlError('STL dosyası 30 MB sınırını aşıyor. Lütfen daha küçük bir dosya seçin.');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseStlBuffer(buf, file.name);
      setExternalStl(parsed);
      setSourceMode('external');
      previewCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch {
      setStlError('STL dosyası okunamadı. Dosyanın geçerli bir binary veya ASCII STL olduğundan emin olun.');
    }
  };

  const inspectPlateOnBed = (colorId: string) => {
    setSourceMode('model');
    onSelectedPlateColorIdChange(colorId);
    setPrinterViewMode('print-layout');
    previewCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="flex flex-col lg:flex-row h-full min-h-0 overflow-hidden bg-[#F7F7F5]">
      {/* Left Unified Print, Calibration, Printer Bed & Cost Sidebar */}
      <aside className="w-full lg:w-[400px] xl:w-[424px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E4E4DF] overflow-y-auto">
        <div className="p-5 space-y-5">
          {/* 1. Export Mode Switcher (Mod A: 3B Parçalı | Mod B: Monolitik | Mod C: 2B Mozaik) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                Baskı ve STL Modu
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-[#5C6166]">
                ~{totalModelGrams} g PLA
              </span>
            </div>

            <div
              className="grid grid-cols-3 gap-1 p-1 bg-[#EAEAE4] rounded-lg"
              role="tablist"
              aria-label="STL Dışa Aktarım Modu"
            >
              <button
                type="button"
                role="tab"
                aria-selected={exportMode === 'modular'}
                onClick={() => {
                  setSourceMode('model');
                  onExportModeChange('modular');
                  setPrinterViewMode('print-layout');
                }}
                className={`inline-flex flex-col items-center justify-center gap-0.5 px-2 py-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  exportMode === 'modular'
                    ? 'bg-white text-[#1E2022] shadow-xs'
                    : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-[#D9381E]" />
                <span>Parçalı 3B</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={exportMode === 'monolithic'}
                onClick={() => {
                  setSourceMode('model');
                  onExportModeChange('monolithic');
                  setPrinterViewMode('print-layout');
                }}
                className={`inline-flex flex-col items-center justify-center gap-0.5 px-2 py-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  exportMode === 'monolithic'
                    ? 'bg-white text-[#1E2022] shadow-xs'
                    : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <Box className="w-3.5 h-3.5 text-[#1D5FD6]" />
                <span>Tek Parça</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={exportMode === 'mosaic2d'}
                onClick={() => {
                  setSourceMode('model');
                  onExportModeChange('mosaic2d');
                  setPrinterViewMode('print-layout');
                }}
                data-testid="print-mode-2d-tab"
                className={`inline-flex flex-col items-center justify-center gap-0.5 px-2 py-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  exportMode === 'mosaic2d'
                    ? 'bg-white text-[#1E2022] shadow-xs'
                    : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <Grid2x2 className="w-3.5 h-3.5 text-[#2E8B47]" />
                <span>2B Mozaik</span>
              </button>
            </div>
          </section>

          {/* 2. Filament Economy Profile */}
          <section className="rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E2022]">
                <Leaf className="w-3.5 h-3.5 text-[#2E8B47]" />
                Filament Profili
              </span>
              {ecoSavings.savedPct > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#F3FAF5] border border-[#2E8B47]/25 text-[10px] font-mono font-semibold text-[#1B5A32]">
                  {printProfile === 'eco'
                    ? `-%${ecoSavings.savedPct} PLA (-${ecoSavings.savedGrams} g)`
                    : `Eco ile -%${ecoSavings.savedPct}`}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#EAEAE4]" role="group" aria-label="Filament baskı profili">
              <button
                type="button"
                onClick={() => onPrintProfileChange('eco')}
                aria-pressed={printProfile === 'eco'}
                className={`px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer ${
                  printProfile === 'eco' ? 'bg-white shadow-2xs' : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <span className="block text-[11px] font-semibold text-[#1B5A32]">Ekonomik</span>
                <span className="block text-[10px] font-mono tabular-nums text-[#5C6166]">
                  ~{ecoSavings.ecoGrams} g PLA
                </span>
              </button>
              <button
                type="button"
                onClick={() => onPrintProfileChange('standard')}
                aria-pressed={printProfile === 'standard'}
                className={`px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer ${
                  printProfile === 'standard' ? 'bg-white shadow-2xs' : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <span className="block text-[11px] font-semibold text-[#1E2022]">Standart Profil</span>
                <span className="block text-[10px] font-mono tabular-nums text-[#5C6166]">
                  ~{ecoSavings.stdGrams} g PLA
                </span>
              </button>
            </div>
          </section>

          {/* 3. Physical Stud Pitch + Mode Calibration */}
          <section className="rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-3.5 space-y-3.5">
            {/* Stud Pitch */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="print-pitch-slider" className="text-xs font-semibold text-[#1E2022]">
                  Fiziksel Çivi (Stud) Ölçeği
                </label>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-[#D9381E]">
                  {pitchMm} mm · {physDims.heightMm.toFixed(1)} mm katman
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onPitchMmChange(6)}
                  aria-pressed={pitchMm === 6}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                    pitchMm === 6
                      ? 'border-[#1E2022] bg-[#1E2022] text-white'
                      : 'border-[#E4E4DF] bg-white text-[#1E2022] hover:border-[#BCBCB4]'
                  }`}
                >
                  Mini (6 mm)
                </button>
                <button
                  type="button"
                  onClick={() => onPitchMmChange(8)}
                  aria-pressed={pitchMm === 8}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                    pitchMm === 8
                      ? 'border-[#1E2022] bg-[#1E2022] text-white'
                      : 'border-[#E4E4DF] bg-white text-[#1E2022] hover:border-[#BCBCB4]'
                  }`}
                >
                  Standart (8 mm)
                </button>
              </div>
              <input
                id="print-pitch-slider"
                type="range"
                min={5}
                max={10}
                step={0.5}
                value={pitchMm}
                onChange={(e) => onPitchMmChange(Number(e.target.value))}
                className="w-full h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#8C9196]">
                <span>5 mm (En hafif)</span>
                <span>8 mm (Standart)</span>
                <span>10 mm (Büyük)</span>
              </div>
            </div>

            {/* Plate-mode sliders & toggles */}
            {isPlateMode && (
              <div className="space-y-3 pt-2.5 border-t border-[#EAEAE4]">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="tolerance-slider" className="text-[#5C6166] font-medium">
                        Geçme Toleransı
                      </label>
                      <span className="font-mono font-semibold text-[#D9381E]">
                        {toleranceMm.toFixed(2)} mm
                      </span>
                    </div>
                    <input
                      id="tolerance-slider"
                      type="range"
                      min={0.1}
                      max={0.25}
                      step={0.01}
                      value={toleranceMm}
                      onChange={(e) => onToleranceMmChange(Number(e.target.value))}
                      className="w-full h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="bedgap-slider" className="text-[#5C6166] font-medium">
                        Parça Aralığı
                      </label>
                      <span className="font-mono font-semibold text-[#D9381E]">
                        {bedGapMm.toFixed(1)} mm
                      </span>
                    </div>
                    <input
                      id="bedgap-slider"
                      type="range"
                      min={2}
                      max={6}
                      step={0.5}
                      value={bedGapMm}
                      onChange={(e) => onBedGapMmChange(Number(e.target.value))}
                      className="w-full h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer"
                    />
                  </div>
                </div>

                {/* Hollowing toggle (3B modular mode only) */}
                {exportMode === 'modular' && activeModel.stats.layerCount > 1 && (
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#ECECE7]">
                    <div>
                      <label
                        htmlFor="print-hollow-toggle"
                        className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                      >
                        İçi Boşalt (Ekonomik Kabuk)
                      </label>
                      <p className="text-[10px] text-[#5C6166]">
                        {hollowEnabled
                          ? activeModel.stats.hollowedSavedCount > 0
                            ? `${activeModel.stats.hollowedSavedCount} iç blok boşaltıldı`
                            : 'İnce kabuk (ek boşaltma gerekmedi)'
                          : 'Dolu iç gövde aktif'}
                      </p>
                    </div>
                    <button
                      id="print-hollow-toggle"
                      type="button"
                      role="switch"
                      aria-checked={hollowEnabled}
                      aria-label="İçi Boşalt Ekonomik Kabuk"
                      onClick={() => onHollowToggle(!hollowEnabled)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        hollowEnabled ? 'bg-[#D9381E]' : 'bg-[#D0D0C8]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                          hollowEnabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                )}

                {/* Side-lock toggle STRICTLY for 2D models when needed */}
                {activeModel.stats.needsSideLocks && (
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#ECECE7]">
                    <div>
                      <label
                        htmlFor="print-sidelocks-toggle"
                        className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                      >
                        2B Yandan Geçmeli Kilit
                      </label>
                      <p className="text-[10px] text-[#5C6166]">
                        {sideLocksEnabled
                          ? `${activeModel.stats.sideLockPairCount} kırlangıç geçme · Renk tablaları yandan kilitlenir`
                          : 'Kapalı · Düz yan kenarlı 2B parçalar'}
                      </p>
                    </div>
                    <button
                      id="print-sidelocks-toggle"
                      data-testid="print-sidelocks-toggle"
                      type="button"
                      role="switch"
                      aria-checked={sideLocksEnabled}
                      aria-label="2B Yandan Geçmeli Kilit"
                      onClick={() => onSideLocksToggle(!sideLocksEnabled)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        sideLocksEnabled ? 'bg-[#2E8B47]' : 'bg-[#D0D0C8]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                          sideLocksEnabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Mode B Conditional Overhang & Support Control (ZERO warning when supports are ON or overhangCount === 0) */}
            {exportMode === 'monolithic' && (
              <div className="pt-2.5 border-t border-[#EAEAE4]" data-testid="monolithic-overhang-panel">
                {activeModel.stats.overhangCount === 0 ? (
                  <div className="flex items-start gap-2 rounded-lg bg-[#F3FAF5] border border-[#2E8B47]/25 p-2.5 text-xs text-[#1B5A32]">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#2E8B47]" />
                    <span>Havada kalan parça yok · Desteksiz temiz basılabilir.</span>
                  </div>
                ) : includeAutoSupports ? (
                  <div className="flex items-center justify-between gap-2.5 rounded-lg bg-[#F3FAF5] border border-[#2E8B47]/25 p-2.5">
                    <div className="flex items-start gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#2E8B47]" />
                      <div className="text-[11px] text-[#1B5A32]">
                        <label htmlFor="monolithic-support-toggle" className="block font-semibold cursor-pointer">
                          Havada Kalan Parçalar Destekleniyor
                        </label>
                        <span className="block text-[10px] text-[#2B6640]">
                          {monoMetrics?.supportPillarCount ?? 0} konik destek direği tablada aktif
                        </span>
                      </div>
                    </div>
                    <button
                      id="monolithic-support-toggle"
                      type="button"
                      role="switch"
                      aria-checked={includeAutoSupports}
                      aria-label="Havada Kalan Parçaları Otomatik Destekle"
                      onClick={() => onIncludeAutoSupportsToggle(false)}
                      className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-[#2E8B47] transition-colors cursor-pointer"
                    >
                      <span className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm translate-x-4.5 transition-transform" />
                    </button>
                  </div>
                ) : (
                  <div className="rounded-lg bg-[#FFFBF2] border border-[#D97706]/35 p-2.5 space-y-2">
                    <div className="flex items-start gap-2 text-xs text-[#7C4A03]">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                      <div>
                        <p className="font-semibold text-[11px]">
                          Havada Kalan Parça ({activeModel.stats.overhangCount} hücre)
                        </p>
                        <p className="text-[10px] opacity-90">
                          Çıkıntı altları için otomatik kırılabilir destek açabilirsiniz.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#EEDDBB]">
                      <label htmlFor="monolithic-support-toggle" className="text-[11px] font-semibold text-[#1E2022] cursor-pointer">
                        Otomatik Destek Direği Ekle
                      </label>
                      <button
                        id="monolithic-support-toggle"
                        type="button"
                        role="switch"
                        aria-checked={includeAutoSupports}
                        aria-label="Havada Kalan Parçaları Otomatik Destekle"
                        onClick={() => onIncludeAutoSupportsToggle(true)}
                        className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-[#D0D0C8] transition-colors cursor-pointer"
                      >
                        <span className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm translate-x-1 transition-transform" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          <hr className="border-[#ECECE7]" />

          {/* 4. 3D Printer Bed Preset + Fit + Cost Calculator */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Printer className="w-4 h-4 text-[#D9381E]" />
              <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                3B Yazıcı Tablası
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {PRINTER_PRESETS.map((preset) => {
                const active = selectedPrinterId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedPrinterId(preset.id)}
                    aria-pressed={active}
                    className={`w-full px-3 py-1.5 text-left rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      active
                        ? 'border-[#1E2022] bg-[#1E2022] text-white'
                        : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#1E2022] hover:border-[#BCBCB4]'
                    }`}
                  >
                    <span className="text-xs font-semibold">{preset.name}</span>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        active ? 'text-white/75' : 'text-[#5C6166]'
                      }`}
                    >
                      {preset.id === 'custom'
                        ? `${customSize.widthMm}×${customSize.depthMm}×${customSize.heightMm} mm`
                        : `${preset.widthMm}×${preset.depthMm}×${preset.heightMm} mm`}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedPrinterId === 'custom' && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <label htmlFor="custom-w" className="block text-[10px] text-[#5C6166] mb-1">
                    Genişlik (mm)
                  </label>
                  <input
                    id="custom-w"
                    type="number"
                    min={60}
                    max={500}
                    value={customInputs.widthMm}
                    onChange={(e) => setCustomInputs((s) => ({ ...s, widthMm: e.target.value }))}
                    onBlur={() => setCustomInputs((s) => ({ ...s, widthMm: String(clampDim(s.widthMm)) }))}
                    className="w-full rounded-md border border-[#D8D8D2] px-2 py-1 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="custom-d" className="block text-[10px] text-[#5C6166] mb-1">
                    Derinlik (mm)
                  </label>
                  <input
                    id="custom-d"
                    type="number"
                    min={60}
                    max={500}
                    value={customInputs.depthMm}
                    onChange={(e) => setCustomInputs((s) => ({ ...s, depthMm: e.target.value }))}
                    onBlur={() => setCustomInputs((s) => ({ ...s, depthMm: String(clampDim(s.depthMm)) }))}
                    className="w-full rounded-md border border-[#D8D8D2] px-2 py-1 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="custom-h" className="block text-[10px] text-[#5C6166] mb-1">
                    Yükseklik (mm)
                  </label>
                  <input
                    id="custom-h"
                    type="number"
                    min={60}
                    max={500}
                    value={customInputs.heightMm}
                    onChange={(e) => setCustomInputs((s) => ({ ...s, heightMm: e.target.value }))}
                    onBlur={() => setCustomInputs((s) => ({ ...s, heightMm: String(clampDim(s.heightMm)) }))}
                    className="w-full rounded-md border border-[#D8D8D2] px-2 py-1 text-xs font-mono"
                  />
                </div>
              </div>
            )}

            {/* Fit Status & X/Y/Z Bed Utilization */}
            <div
              className={`rounded-xl border p-3 space-y-2 ${
                fitsAll
                  ? 'border-[#2E8B47]/35 bg-[#F3FAF5] text-[#1B5A32]'
                  : 'border-[#D9381E]/40 bg-[#FFF5F3] text-[#9E2412]'
              }`}
              data-testid="printer-fit-status"
            >
              <div className="flex items-start gap-2">
                {fitsAll ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div className="text-xs min-w-0 flex-1">
                  <p className="font-semibold">
                    {fitsAll
                      ? showingFlatPlate
                        ? `Aktif renk tablası ${activePrinter.name} yüzeyine sığıyor`
                        : `Model ${activePrinter.name} tablasına sığıyor`
                      : `Uyarı: Baskı ${activePrinter.name} hacmini aşıyor`}
                  </p>
                  <p className="opacity-85 mt-0.5 font-mono tabular-nums text-[11px]">
                    {previewMetrics.widthMm}×{previewMetrics.depthMm}×{previewMetrics.heightMm} mm
                  </p>
                  {showingFlatPlate && oversizedPlateNames.length > 0 && fitsAll && (
                    <p className="mt-1 text-[#9E2412] text-[11px] font-medium">
                      Diğer tablalardan taşan var: {oversizedPlateNames.join(', ')}
                    </p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-black/10">
                {[
                  { axis: 'X', pct: utilX, fits: fitsWidth },
                  { axis: 'Y', pct: utilY, fits: fitsDepth },
                  { axis: 'Z', pct: utilZ, fits: fitsHeight },
                ].map((item) => (
                  <div key={item.axis} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                      <span>{item.axis}</span>
                      <span className="font-semibold">%{item.pct}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-black/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          !item.fits ? 'bg-[#D9381E]' : item.pct > 85 ? 'bg-[#D97706]' : 'bg-[#2E8B47]'
                        }`}
                        style={{ width: `${Math.min(100, item.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Cost & Print Time Summary */}
            <div className="rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                <div>
                  <span className="block text-[10px] font-sans text-[#5C6166]">PLA Filament</span>
                  <strong className="text-[#1E2022]">~{previewMetrics.gramsPla} g</strong>
                </div>
                <div>
                  <span className="block text-[10px] font-sans text-[#5C6166]">Yaklaşık Süre</span>
                  <strong className="text-[#1E2022]">{formatDurationTurkish(previewMetrics.printMinutes)}</strong>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#EAEAE4]">
                <div>
                  <span className="block text-[10px] text-[#5C6166]">
                    {showingFlatPlate ? 'Bu Tablanın Maliyeti' : 'Tahmini Maliyet'}
                  </span>
                  <span className="block text-base font-mono tabular-nums font-bold text-[#D9381E]">
                    ~{previewMetrics.costTry.toFixed(1)} ₺
                  </span>
                  {showingFlatPlate && (
                    <span className="block text-[10px] font-mono text-[#5C6166]">
                      Toplam ({plateLayouts.length} tabla): ~{totalModelGrams} g · ~{totalModelCostTry.toFixed(1)} ₺
                    </span>
                  )}
                </div>
                <div className="text-right">
                  <label htmlFor="pla-kg-price" className="block text-[10px] text-[#5C6166]">
                    PLA (₺/kg)
                  </label>
                  <input
                    id="pla-kg-price"
                    type="number"
                    min={100}
                    max={5000}
                    step={50}
                    value={plaPriceInput}
                    onChange={(e) => setPlaPriceInput(e.target.value)}
                    onBlur={() => setPlaPriceInput(String(clampPrice(plaPriceInput)))}
                    className="mt-0.5 w-20 rounded-md border border-[#D8D8D2] bg-white px-2 py-1 text-xs font-mono text-right"
                  />
                </div>
              </div>
            </div>
          </section>

          <hr className="border-[#ECECE7]" />

          {/* 5. External .STL Dropzone Analyzer */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xs font-semibold text-[#1E2022]">
                Harici .STL Analiz Et
              </h3>
              {externalStl && (
                <div className="flex items-center gap-1 p-0.5 bg-[#F2F2EE] rounded-md">
                  <button
                    type="button"
                    onClick={() => setSourceMode('model')}
                    className={`px-2 py-0.5 text-[10px] font-medium rounded cursor-pointer ${
                      sourceMode === 'model' ? 'bg-white text-[#1E2022]' : 'text-[#5C6166]'
                    }`}
                  >
                    Model
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceMode('external')}
                    className={`px-2 py-0.5 text-[10px] font-medium rounded cursor-pointer ${
                      sourceMode === 'external' ? 'bg-white text-[#1E2022]' : 'text-[#5C6166]'
                    }`}
                  >
                    STL
                  </button>
                </div>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".stl"
              className="hidden"
              onChange={(e) => {
                handleStlFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleStlFile(e.dataTransfer.files?.[0]);
              }}
              className="w-full rounded-lg border border-dashed border-[#CECEC7] bg-[#FAFAF8] hover:border-[#D9381E] hover:bg-[#FFF9F7] px-3 py-3 text-center transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#D9381E] mx-auto mb-1" />
              <span className="block text-[11px] font-semibold text-[#1E2022]">
                .STL yükleyip tablada ölçün
              </span>
            </button>

            {stlError && (
              <p role="alert" className="text-[11px] text-[#9E2412]">
                {stlError}
              </p>
            )}

            {externalStl && (
              <div className="flex items-center justify-between rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-[#1E2022] truncate">{externalStl.fileName}</p>
                  <p className="text-[10px] font-mono text-[#5C6166]">
                    {externalStl.triangleCount.toLocaleString('tr-TR')} üçgen · ~{externalStl.estimatedGramsPla} g
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Harici STL dosyasını kaldır"
                  onClick={() => {
                    setExternalStl(null);
                    setSourceMode('model');
                  }}
                  className="p-1 text-[#5C6166] hover:text-[#D9381E] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>
        </div>
      </aside>

      {/* Right Main Workspace: Live 3D Printer Bed Preview + STL Downloads & BOM */}
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-5 space-y-5">
          {/* Live 3D Printer Bed Preview Card (Merged Printer Preview!) */}
          <section
            ref={previewCardRef}
            className="bg-white border border-[#E4E4DF] rounded-xl overflow-hidden shadow-2xs"
          >
            {/* Preview Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#E4E4DF]">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <h1 className="font-display text-sm sm:text-base font-semibold text-[#1E2022] truncate">
                  {activePrinter.name} — 3B Yazıcı Tablası Önizleme
                </h1>
                {!showingExternal && (
                  <div
                    className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#EFEFEA] border border-[#E4E4DF]"
                    role="group"
                    aria-label="Önizleme görünüm modu"
                  >
                    <button
                      type="button"
                      aria-pressed={printerViewMode === 'print-layout'}
                      onClick={() => setPrinterViewMode('print-layout')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        printerViewMode === 'print-layout'
                          ? 'bg-white text-[#1E2022] shadow-2xs'
                          : 'text-[#5C6166] hover:text-[#1E2022]'
                      }`}
                    >
                      {exportMode === 'mosaic2d'
                        ? '2B Baskı Tablası'
                        : exportMode === 'modular'
                          ? '3B Baskı Tablası'
                          : 'Tek Parça (Monolitik)'}
                    </button>
                    <button
                      type="button"
                      aria-pressed={printerViewMode === 'assembled'}
                      onClick={() => setPrinterViewMode('assembled')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        printerViewMode === 'assembled'
                          ? 'bg-white text-[#1E2022] shadow-2xs'
                          : 'text-[#5C6166] hover:text-[#1E2022]'
                      }`}
                    >
                      Birleştirilmiş
                    </button>
                  </div>
                )}
              </div>
              <span className="text-xs font-mono tabular-nums text-[#5C6166]">
                {previewMetrics.title} · {previewMetrics.widthMm}×{previewMetrics.depthMm}×{previewMetrics.heightMm} mm
              </span>
            </div>

            {/* Color Plate Selector Strip (for Mod A 3B & Mod C 2B) */}
            {!showingExternal && isPlateMode && plateLayouts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 bg-[#FAFAF8] border-b border-[#E4E4DF]">
                <span className="text-[11px] font-semibold text-[#5C6166] mr-1">
                  Önizlenen Renk ({plateLayouts.length}):
                </span>
                {plateLayouts.map((plate) => {
                  const s = plate.summary;
                  const isSelected = activePlateLayout?.summary.colorId === s.colorId;
                  const plateFits =
                    s.plateWidthMm <= activePrinter.widthMm &&
                    s.plateDepthMm <= activePrinter.depthMm &&
                    brickHeightWithStudMm <= activePrinter.heightMm;
                  return (
                    <button
                      key={s.colorId}
                      type="button"
                      onClick={() => {
                        onSelectedPlateColorIdChange(s.colorId);
                        setPrinterViewMode('print-layout');
                      }}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#1E2022] bg-[#1E2022] text-white'
                          : 'border-[#DFDFD8] bg-white text-[#1E2022] hover:border-[#999990]'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: s.hex }}
                        className="w-3 h-3 rounded-[3px] border border-black/20 shrink-0"
                      />
                      <span className="truncate max-w-[90px]">{s.colorName}</span>
                      <span
                        className={`font-mono text-[10px] ${
                          isSelected ? 'text-white/75' : 'text-[#5C6166]'
                        }`}
                      >
                        {s.brickCount}
                      </span>
                      {!plateFits && (
                        <span aria-label="Tabla taşıyor" className="w-1.5 h-1.5 rounded-full bg-[#D9381E] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* 3D WebGL Printer Bed Viewport */}
            <div className="h-[340px] sm:h-[400px] bg-[#EFEFEA] relative">
              <LazyBrickViewport3D
                model={activeModel}
                mode="printer"
                printer={activePrinter}
                externalStl={externalStl}
                showExternalStl={showingExternal}
                exportMode={exportMode}
                plateLayout={activePlateLayout}
                includeAutoSupports={includeAutoSupports}
                printerViewMode={printerViewMode}
                cameraTrigger={cameraTrigger}
                testId="printer-viewport-3d"
              />
            </div>

            {/* Camera Shortcuts Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-white border-t border-[#E4E4DF]">
              <div className="flex items-center gap-1" role="group" aria-label="Yazıcı kamerası açıları">
                {CAMERA_SHORTCUTS.map((btn) => (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() =>
                      setCameraTrigger((prev) => ({ preset: btn.key, nonce: (prev?.nonce ?? 0) + 1 }))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#3D4145] bg-[#F4F4F0] hover:bg-[#E7E7E0] hover:text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {btn.key === 'reset' && <RotateCcw className="w-3 h-3" />}
                    {btn.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[#5C6166] font-mono">
                {previewMetrics.subtitle}
              </span>
            </div>
          </section>

          {/* Status Feedback */}
          {statusNotice && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-lg border border-[#2E8B47]/30 bg-[#F3FAF5] px-4 py-2.5 text-xs font-medium text-[#1B5A32]"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{statusNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                aria-label="Bildirimi kapat"
                className="p-0.5 text-[#1B5A32]/70 hover:text-[#1B5A32] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {errorNotice && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-lg border border-[#D9381E]/35 bg-[#FFF5F3] px-4 py-2.5 text-xs font-medium text-[#9E2412]"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorNotice(null)}
                aria-label="Hatayı kapat"
                className="p-0.5 text-[#9E2412]/70 hover:text-[#9E2412] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* MODE A (3B Modular) & MODE C (2B Mosaic) — Plates, ZIP, CSV BOM & Booklet */}
          {isPlateMode ? (
            <div className="space-y-5">
              {/* Primary Batch Export Card */}
              <div className="bg-white border border-[#E4E4DF] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#1E2022]">
                    {exportMode === 'mosaic2d'
                      ? `2B Mozaik Baskı Tablaları (${colorPlates.length} renk)`
                      : `3B Parçalı Baskı Tablaları (${colorPlates.length} renk)`}
                  </h2>
                  <p className="text-xs text-[#5C6166] mt-0.5">
                    {exportMode === 'mosaic2d'
                      ? 'Tek katmanlı 2B renk parçaları tablaya düz dizilir; yandan geçme kilidi ile yapıştırıcısız birleşir.'
                      : 'Üst çivili ve içi boş alt bağlantı halkalı 3B parçalar tablaya düz dizilir; destek direği gerektirmez.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadBookletHtml}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] text-xs font-semibold text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    HTML Kitapçık
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCsvBom}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] text-xs font-semibold text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    CSV BOM
                  </button>
                  <button
                    type="button"
                    disabled={isZipping}
                    onClick={handleDownloadAllZip}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isZipping ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Archive className="w-3.5 h-3.5" />
                    )}
                    Tümünü ZIP İndir
                  </button>
                </div>
              </div>

              {/* Per-Color Plate Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {colorPlates.map((plate) => {
                  const isActive = activePlateLayout?.summary.colorId === plate.colorId && !showingExternal;
                  return (
                    <div
                      key={plate.colorId}
                      className={`bg-white border rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors ${
                        isActive ? 'border-[#1E2022] ring-1 ring-[#1E2022]/10' : 'border-[#E4E4DF]'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              style={{ backgroundColor: plate.hex }}
                              className="w-8 h-8 rounded-lg border border-black/15 shrink-0"
                            />
                            <div className="min-w-0">
                              <h3 className="text-sm font-semibold text-[#1E2022] truncate">
                                {plate.colorName}
                              </h3>
                              <p className="text-xs font-mono tabular-nums text-[#5C6166]">
                                {plate.brickCount} tuğla · ~{plate.estimatedGramsPla} g PLA
                              </p>
                            </div>
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-[#8C9196] shrink-0">
                            {plate.plateWidthMm}×{plate.plateDepthMm} mm
                          </span>
                        </div>
                        <p className="text-[11px] font-mono tabular-nums text-[#5C6166] leading-relaxed">
                          {plate.breakdown.map((b) => `${b.typeLabel} ×${b.count}`).join(' · ')}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#F0F0EC]">
                        <span className="text-[11px] font-mono tabular-nums text-[#8C9196] truncate">
                          {plate.totalStuds} çivi
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => inspectPlateOnBed(plate.colorId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-white hover:border-[#1E2022] text-xs font-medium text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#D9381E]" />
                            Tablada Gör
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadPlateStl(plate.colorId)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F4F4F0] hover:bg-[#1E2022] hover:text-white text-xs font-semibold text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            STL
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Full Bill of Materials Table */}
              <div className="bg-white border border-[#E4E4DF] rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E4DF] flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                    Tam Parça Listesi (BOM) — {activeModel.title}
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-[#5C6166]">
                    {activeModel.stats.brickCount} tuğla · {activeModel.stats.voxelCount} çivi · ~
                    {activeModel.stats.estimatedGramsPla} g PLA
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-[#FAFAF8] border-b border-[#ECECE7] text-[#5C6166]">
                        <th className="px-4 py-2 font-semibold">Filament Rengi</th>
                        <th className="px-4 py-2 font-semibold">Parça Ölçüsü</th>
                        <th className="px-4 py-2 font-semibold text-right">Adet</th>
                        <th className="px-4 py-2 font-semibold text-right">Toplam Çivi</th>
                        <th className="px-4 py-2 font-semibold text-right">Tahmini PLA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F0EC]">
                      {activeModel.bom.map((row) => (
                        <tr key={`${row.colorId}-${row.typeLabel}`}>
                          <td className="px-4 py-2">
                            <div className="flex items-center gap-2">
                              <span
                                style={{ backgroundColor: row.hex }}
                                className="w-3.5 h-3.5 rounded-[3px] border border-black/15 shrink-0"
                              />
                              <span className="font-medium text-[#1E2022]">{row.colorName}</span>
                            </div>
                          </td>
                          <td className="px-4 py-2 font-mono text-[#1E2022]">{row.typeLabel}</td>
                          <td className="px-4 py-2 font-mono tabular-nums text-right font-semibold text-[#1E2022]">
                            {row.count}
                          </td>
                          <td className="px-4 py-2 font-mono tabular-nums text-right text-[#5C6166]">
                            {row.count * row.studsPerBrick}
                          </td>
                          <td className="px-4 py-2 font-mono tabular-nums text-right text-[#5C6166]">
                            {row.estimatedGramsPla.toFixed(1)} g
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#F4F4F0] border-t border-[#DFDFD8] font-semibold text-[#1E2022]">
                        <td className="px-4 py-2.5">TOPLAM ({activeModel.stats.colorCount} renk)</td>
                        <td className="px-4 py-2.5 font-mono text-[#5C6166]">—</td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-right">
                          {activeModel.stats.brickCount}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-right">
                          {activeModel.stats.voxelCount}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-right text-[#D9381E]">
                          ~{activeModel.stats.estimatedGramsPla} g
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            /* MODE B — Monolithic Single-Piece STL Export Card */
            <div className="bg-white border border-[#E4E4DF] rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#1E2022]">
                    Tek Parça (Monolitik) Binary STL — {activeModel.title}
                  </h2>
                  <p className="text-xs text-[#5C6166] mt-0.5 max-w-xl">
                    Tüm figür tek parça bütünleşik kabuk ve üst çivilerle birleştirilerek doğrudan dilimleyiciye (Bambu Studio, PrusaSlicer, Cura) hazır hale getirilir.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadMonolithic}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" />
                  Tek Parça Binary STL İndir
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#F0F0EC] text-xs text-[#5C6166]">
                <span>
                  Önerilen dilimleyici ayarları:{' '}
                  <strong className="text-[#1E2022]">
                    {printProfile === 'eco'
                      ? '0.20 mm katman · %10–12 gyroid dolgu · 2 duvar'
                      : '0.20 mm katman · %15–20 dolgu · 2–3 duvar'}
                  </strong>
                </span>
                {monoMetrics && (
                  <span className="font-mono tabular-nums">
                    {monoMetrics.widthMm}×{monoMetrics.depthMm}×{monoMetrics.heightMm} mm · ~{monoMetrics.estimatedGramsPla} g PLA
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
