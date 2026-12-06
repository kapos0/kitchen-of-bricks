import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Layers,
  Leaf,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  computeColorPlateLayouts,
  computeMonolithicPrintMetrics,
  parseStlBuffer,
} from '../engine/stlEngine';
import { getBrickPhysicalDims } from '../engine/voxelEngine';
import { PRINTER_PRESETS } from '../engine/types';
import type {
  BuiltModel,
  ExportMode,
  ExternalStlAnalysis,
  PrinterPreset,
  PrintProfile,
} from '../engine/types';
import { BrickViewport3D, type CameraPresetKey } from './BrickViewport3D';

interface PrinterPreviewTabProps {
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

export const PrinterPreviewTab: React.FC<PrinterPreviewTabProps> = ({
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
  const [selectedPrinterId, setSelectedPrinterId] = useState<string>(PRINTER_PRESETS[0].id);
  const [customInputs, setCustomInputs] = useState({ widthMm: '200', depthMm: '200', heightMm: '200' });
  const [plaPriceInput, setPlaPriceInput] = useState<string>('850');
  const [externalStl, setExternalStl] = useState<ExternalStlAnalysis | null>(null);
  const [sourceMode, setSourceMode] = useState<'model' | 'external'>('model');
  const [printerViewMode, setPrinterViewMode] = useState<'print-layout' | 'assembled'>('print-layout');
  const [stlError, setStlError] = useState<string | null>(null);
  const [cameraTrigger, setCameraTrigger] = useState<{ preset: CameraPresetKey; nonce: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Compute exact millimeter-accurate Mode A color plate layouts (shared with stlEngine.ts!)
  const plateLayouts = useMemo(
    () =>
      computeColorPlateLayouts(model, {
        pitchMm,
        toleranceMm,
        bedGapMm,
        printProfile,
      }),
    [model, pitchMm, toleranceMm, bedGapMm, printProfile],
  );

  // Resolve active color plate safely (defaults to largest plate when selected color disappears)
  const activePlateLayout = useMemo(() => {
    if (plateLayouts.length === 0) return null;
    if (selectedPlateColorId) {
      const found = plateLayouts.find((p) => p.summary.colorId === selectedPlateColorId);
      if (found) return found;
    }
    return plateLayouts[0];
  }, [plateLayouts, selectedPlateColorId]);

  // Compute exact Mode B monolithic metrics (including support pillars when enabled)
  const monoMetrics = useMemo(
    () =>
      computeMonolithicPrintMetrics(model, {
        pitchMm,
        toleranceMm,
        includeAutoSupports,
        printProfile,
      }),
    [model, pitchMm, toleranceMm, includeAutoSupports, printProfile],
  );

  const physDims = useMemo(
    () => getBrickPhysicalDims(pitchMm, toleranceMm, printProfile),
    [pitchMm, toleranceMm, printProfile],
  );
  const brickHeightWithStudMm = Number((physDims.heightMm + physDims.studHeight).toFixed(1));

  // Check if ANY Mode A plate exceeds the current printer bed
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

  const showingFlatModeA =
    !showingExternal && exportMode === 'modular' && printerViewMode === 'print-layout' && activePlateLayout !== null;
  const showingMonoModeB =
    !showingExternal && exportMode === 'monolithic' && printerViewMode === 'print-layout';

  const activeMetrics = useMemo(() => {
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

    if (showingFlatModeA && activePlateLayout) {
      const s = activePlateLayout.summary;
      const plateMinutes = Math.max(8, Math.round(s.estimatedGramsPla * 4.8 + 8));
      return {
        title: `${s.colorName} Tablası (${s.brickCount} tuğla)`,
        subtitle: `Mod A · ${pitchMm} mm · Tol. ${toleranceMm.toFixed(2)} mm · Aralık ${activePlateLayout.effectiveGapMm} mm`,
        widthMm: s.plateWidthMm,
        depthMm: s.plateDepthMm,
        heightMm: brickHeightWithStudMm,
        volumeCm3: s.estimatedVolumeCm3,
        gramsPla: s.estimatedGramsPla,
        printMinutes: plateMinutes,
        costTry: Number(((s.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1)),
      };
    }

    if (showingMonoModeB) {
      return {
        title: `${model.title} (Tek Parça)`,
        subtitle: `Mod B · ${pitchMm} mm${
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

    // Assembled full brick model reference
    return {
      title: `${model.title} (Birleştirilmiş)`,
      subtitle: `${model.stats.brickCount} tuğla · ${pitchMm} mm`,
      widthMm: model.stats.widthMm,
      depthMm: model.stats.depthMm,
      heightMm: model.stats.heightMm,
      volumeCm3: model.stats.estimatedVolumeCm3,
      gramsPla: model.stats.estimatedGramsPla,
      printMinutes: model.stats.estimatedPrintMinutes,
      costTry: Number(((model.stats.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1)),
    };
  }, [
    showingExternal,
    externalStl,
    showingFlatModeA,
    activePlateLayout,
    showingMonoModeB,
    monoMetrics,
    model,
    pitchMm,
    toleranceMm,
    includeAutoSupports,
    brickHeightWithStudMm,
    plaPricePerKg,
  ]);

  const fitsWidth = activeMetrics.widthMm <= activePrinter.widthMm;
  const fitsDepth = activeMetrics.depthMm <= activePrinter.depthMm;
  const fitsHeight = activeMetrics.heightMm <= activePrinter.heightMm;
  const fitsAll = fitsWidth && fitsDepth && fitsHeight;

  const utilX = Math.round((activeMetrics.widthMm / Math.max(1, activePrinter.widthMm)) * 100);
  const utilY = Math.round((activeMetrics.depthMm / Math.max(1, activePrinter.depthMm)) * 100);
  const utilZ = Math.round((activeMetrics.heightMm / Math.max(1, activePrinter.heightMm)) * 100);

  const totalModelCostTry = Number(((model.stats.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1));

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
    } catch {
      setStlError('STL dosyası okunamadı. Dosyanın geçerli bir ikili (binary) veya ASCII STL olduğundan emin olun.');
    }
  };

  return (
    <div className="flex flex-col lg:flex-row h-full min-h-0 overflow-hidden bg-[#F7F7F5]">
      {/* Left Panel: Synced Print & STL Controls, Printer Selection, Fit Analysis, Cost & External STL */}
      <aside className="w-full lg:w-[400px] xl:w-[420px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E4E4DF] overflow-y-auto">
        <div className="p-5 space-y-5">
          {/* Synced Print & STL Settings Panel */}
          {!showingExternal && (
            <section
              className="rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-3.5 space-y-3.5"
              data-testid="printer-synced-settings"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#D9381E]" />
                  <h2 className="font-display text-xs font-semibold text-[#1E2022]">
                    Baskı &amp; STL Ayarları (Canlı Eşli)
                  </h2>
                </div>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-[#E4E4DF] text-[#5C6166]">
                  {exportMode === 'modular' ? 'Mod A' : 'Mod B'} · {pitchMm}mm
                </span>
              </div>

              {/* Mode A / Mode B */}
              <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#EAEAE4] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    onExportModeChange('modular');
                    setPrinterViewMode('print-layout');
                  }}
                  aria-pressed={exportMode === 'modular'}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    exportMode === 'modular'
                      ? 'bg-white text-[#1E2022] shadow-2xs'
                      : 'text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  <Layers className="w-3 h-3 text-[#D9381E]" />
                  Mod A (Parçalı)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExportModeChange('monolithic');
                    setPrinterViewMode('print-layout');
                  }}
                  aria-pressed={exportMode === 'monolithic'}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    exportMode === 'monolithic'
                      ? 'bg-white text-[#1E2022] shadow-2xs'
                      : 'text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  <Box className="w-3 h-3 text-[#1D5FD6]" />
                  Mod B (Monolitik)
                </button>
              </div>

              {/* Filament Profile: Eco vs Standard */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#5C6166]">
                    <Leaf className="w-3 h-3 text-[#2E8B47]" />
                    Filament Profili
                  </span>
                  <span className="font-mono font-semibold text-[#1B5A32]">
                    {printProfile === 'eco' ? 'Ekonomik' : 'Standart'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#EAEAE4] rounded-lg">
                  <button
                    type="button"
                    onClick={() => onPrintProfileChange('eco')}
                    aria-pressed={printProfile === 'eco'}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      printProfile === 'eco'
                        ? 'bg-white text-[#1B5A32] shadow-2xs'
                        : 'text-[#5C6166] hover:text-[#1E2022]'
                    }`}
                  >
                    Ekonomik (-%45 PLA)
                  </button>
                  <button
                    type="button"
                    onClick={() => onPrintProfileChange('standard')}
                    aria-pressed={printProfile === 'standard'}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      printProfile === 'standard'
                        ? 'bg-white text-[#1E2022] shadow-2xs'
                        : 'text-[#5C6166] hover:text-[#1E2022]'
                    }`}
                  >
                    Standart LEGO
                  </button>
                </div>
              </div>

              {/* Stud Pitch: Quick 6mm/8mm + 5-10mm fine slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="preview-pitch-slider" className="font-medium text-[#5C6166]">
                    Çivi (Stud) Ölçeği
                  </label>
                  <span className="font-mono font-semibold text-[#D9381E]">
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
                    Mini 6 mm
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
                    Standart 8 mm
                  </button>
                </div>
                <input
                  id="preview-pitch-slider"
                  type="range"
                  min={5}
                  max={10}
                  step={0.5}
                  value={pitchMm}
                  onChange={(e) => onPitchMmChange(Number(e.target.value))}
                  className="w-full h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer"
                />
              </div>

              {exportMode === 'modular' ? (
                <div className="space-y-3 pt-1">
                  {/* Tolerance & Bed Gap sliders */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <label htmlFor="preview-tol-slider" className="text-[#5C6166] font-medium">
                          Tolerans
                        </label>
                        <span className="font-mono font-semibold text-[#D9381E]">
                          {toleranceMm.toFixed(2)} mm
                        </span>
                      </div>
                      <input
                        id="preview-tol-slider"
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
                        <label htmlFor="preview-gap-slider" className="text-[#5C6166] font-medium">
                          Parça Aralığı
                        </label>
                        <span className="font-mono font-semibold text-[#D9381E]">
                          {bedGapMm.toFixed(1)} mm
                        </span>
                      </div>
                      <input
                        id="preview-gap-slider"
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

                  {/* Conditional Side-locks (only when needed) & Hollow toggles */}
                  {(model.stats.needsSideLocks || model.stats.layerCount > 1) && (
                    <div className="space-y-2 pt-1.5 border-t border-[#ECECE7]">
                      {model.stats.needsSideLocks && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#1E2022]">
                            Yandan Geçmeli Kilit{' '}
                            <span className="font-mono text-[#5C6166]">
                              ({model.stats.sideLockPairCount} çift)
                            </span>
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={sideLocksEnabled}
                            aria-label="Yandan Geçmeli Kilit"
                            onClick={() => onSideLocksToggle(!sideLocksEnabled)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                              sideLocksEnabled ? 'bg-[#D9381E]' : 'bg-[#D0D0C8]'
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

                      {model.stats.layerCount > 1 && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#1E2022]">
                            İçi Boşalt (Ekonomik Kabuk)
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={hollowEnabled}
                            aria-label="İçi Boşalt"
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
                    </div>
                  )}

                  {/* Per-Color Plate Selector */}
                  {plateLayouts.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-[#ECECE7]">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#1E2022]">
                          Önizlenen Renk Tablası ({plateLayouts.length})
                        </span>
                        {oversizedPlateNames.length > 0 && (
                          <span className="text-[#9E2412] font-semibold">
                            {oversizedPlateNames.length} tabla taşıyor
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Renk tablaları">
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
                                <span
                                  aria-label="Tabla taşıyor"
                                  className="w-1.5 h-1.5 rounded-full bg-[#D9381E] shrink-0"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Mode B Auto-Supports Live Toggle (No warning when ON or when overhangCount === 0) */
                <div className="pt-1.5 border-t border-[#ECECE7]">
                  {model.stats.overhangCount === 0 ? (
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#1B5A32]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#2E8B47] shrink-0" />
                      <span>Havada kalan parça yok · Desteksiz basılabilir</span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="block text-[11px] font-semibold text-[#1E2022]">
                          Havada Kalan Parçaları Destekle
                        </span>
                        <span
                          className={`block text-[10px] ${
                            includeAutoSupports ? 'text-[#1B5A32]' : 'text-[#9A5B06]'
                          }`}
                        >
                          {includeAutoSupports
                            ? `Destek aktif · ${monoMetrics.supportPillarCount} konik direk tablada`
                            : `${model.stats.overhangCount} sarkma var · destek kapalı`}
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={includeAutoSupports}
                        aria-label="Otomatik Destek Direği"
                        onClick={() => onIncludeAutoSupportsToggle(!includeAutoSupports)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          includeAutoSupports ? 'bg-[#2E8B47]' : 'bg-[#D0D0C8]'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                            includeAutoSupports ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Printer Preset Selector */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Printer className="w-4 h-4 text-[#D9381E]" />
              <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                3B Yazıcı Tablası
              </h2>
            </div>

            <div className="space-y-1.5">
              {PRINTER_PRESETS.map((preset) => {
                const active = selectedPrinterId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedPrinterId(preset.id)}
                    aria-pressed={active}
                    className={`w-full px-3 py-2 text-left rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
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
              <div className="grid grid-cols-3 gap-2 pt-2">
                <div>
                  <label htmlFor="custom-w" className="block text-[11px] text-[#5C6166] mb-1">
                    Genişlik (mm)
                  </label>
                  <input
                    id="custom-w"
                    type="number"
                    min={60}
                    max={500}
                    value={customInputs.widthMm}
                    onChange={(e) => setCustomInputs((s) => ({ ...s, widthMm: e.target.value }))}
                    onBlur={() =>
                      setCustomInputs((s) => ({ ...s, widthMm: String(clampDim(s.widthMm)) }))
                    }
                    className="w-full rounded-md border border-[#D8D8D2] px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="custom-d" className="block text-[11px] text-[#5C6166] mb-1">
                    Derinlik (mm)
                  </label>
                  <input
                    id="custom-d"
                    type="number"
                    min={60}
                    max={500}
                    value={customInputs.depthMm}
                    onChange={(e) => setCustomInputs((s) => ({ ...s, depthMm: e.target.value }))}
                    onBlur={() =>
                      setCustomInputs((s) => ({ ...s, depthMm: String(clampDim(s.depthMm)) }))
                    }
                    className="w-full rounded-md border border-[#D8D8D2] px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="custom-h" className="block text-[11px] text-[#5C6166] mb-1">
                    Yükseklik (mm)
                  </label>
                  <input
                    id="custom-h"
                    type="number"
                    min={60}
                    max={500}
                    value={customInputs.heightMm}
                    onChange={(e) => setCustomInputs((s) => ({ ...s, heightMm: e.target.value }))}
                    onBlur={() =>
                      setCustomInputs((s) => ({ ...s, heightMm: String(clampDim(s.heightMm)) }))
                    }
                    className="w-full rounded-md border border-[#D8D8D2] px-2 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Fit Status Banner + Bed Axis Utilization Bars */}
          <section
            className={`rounded-xl border p-3.5 space-y-2.5 ${
              fitsAll
                ? 'border-[#2E8B47]/35 bg-[#F3FAF5] text-[#1B5A32]'
                : 'border-[#D9381E]/40 bg-[#FFF5F3] text-[#9E2412]'
            }`}
            data-testid="printer-fit-status"
          >
            <div className="flex items-start gap-2.5">
              {fitsAll ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="text-xs min-w-0 flex-1">
                <p className="font-semibold">
                  {fitsAll
                    ? showingFlatModeA
                      ? `Seçili renk tablası ${activePrinter.name} yüzeyine sığıyor`
                      : `Model ${activePrinter.name} tablasına rahatça sığıyor`
                    : `Uyarı: Aktif baskı ${activePrinter.name} hacmini aşıyor`}
                </p>
                <p className="opacity-85 mt-0.5 font-mono tabular-nums">
                  Baskı: {activeMetrics.widthMm}×{activeMetrics.depthMm}×{activeMetrics.heightMm} mm ·
                  Tabla: {activePrinter.widthMm}×{activePrinter.depthMm}×{activePrinter.heightMm} mm
                </p>
                {showingFlatModeA && oversizedPlateNames.length > 0 && fitsAll && (
                  <p className="mt-1 text-[#9E2412] font-medium">
                    Not: Diğer tablalar arasında taşan var ({oversizedPlateNames.join(', ')}). Mini 6 mm ölçeği deneyebilirsiniz.
                  </p>
                )}
              </div>
            </div>

            {/* Compact X / Y / Z Bed Utilization Bars */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-black/10">
              {[
                { axis: 'X', pct: utilX, fits: fitsWidth },
                { axis: 'Y', pct: utilY, fits: fitsDepth },
                { axis: 'Z', pct: utilZ, fits: fitsHeight },
              ].map((item) => (
                <div key={item.axis} className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                    <span>{item.axis} ekseni</span>
                    <span className="font-semibold">%{item.pct}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        !item.fits
                          ? 'bg-[#D9381E]'
                          : item.pct > 85
                            ? 'bg-[#D97706]'
                            : 'bg-[#2E8B47]'
                      }`}
                      style={{ width: `${Math.min(100, item.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Physical Dimensions & Filament Cost Analysis */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#1E2022]">
                Ölçü ve Maliyet Analizi
              </h3>
              {showingFlatModeA && (
                <span className="text-[11px] font-mono text-[#5C6166]">
                  Aktif Tabla
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-3">
                <span className="block text-[11px] text-[#5C6166]">Fiziksel Boyut</span>
                <span className="block text-sm font-mono tabular-nums font-semibold text-[#1E2022] mt-1">
                  {activeMetrics.widthMm}×{activeMetrics.depthMm}×{activeMetrics.heightMm} mm
                </span>
              </div>
              <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-3">
                <span className="block text-[11px] text-[#5C6166]">Tahmini Hacim</span>
                <span className="block text-sm font-mono tabular-nums font-semibold text-[#1E2022] mt-1">
                  {activeMetrics.volumeCm3} cm³
                </span>
              </div>
              <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-3">
                <span className="block text-[11px] text-[#5C6166]">PLA Filament</span>
                <span className="block text-sm font-mono tabular-nums font-semibold text-[#1E2022] mt-1">
                  ~{activeMetrics.gramsPla} g
                </span>
              </div>
              <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-3">
                <span className="block text-[11px] text-[#5C6166]">Yaklaşık Baskı Süresi</span>
                <span className="block text-sm font-mono tabular-nums font-semibold text-[#1E2022] mt-1">
                  {formatDurationTurkish(activeMetrics.printMinutes)}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-3.5 flex items-center justify-between gap-3">
              <div>
                <span className="block text-[11px] text-[#5C6166]">
                  {showingFlatModeA ? 'Bu Tablanın Maliyeti' : 'Tahmini Filament Maliyeti'}
                </span>
                <span className="block text-lg font-mono tabular-nums font-bold text-[#D9381E] mt-0.5">
                  ~{activeMetrics.costTry.toFixed(1)} ₺
                </span>
                {showingFlatModeA && (
                  <span className="block text-[11px] font-mono text-[#5C6166] mt-0.5">
                    Tüm model ({plateLayouts.length} tabla): ~{model.stats.estimatedGramsPla} g · ~{totalModelCostTry.toFixed(1)} ₺
                  </span>
                )}
              </div>
              <div className="text-right">
                <label htmlFor="pla-kg-price" className="block text-[11px] text-[#5C6166]">
                  PLA Makara (₺/kg)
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
                  className="mt-1 w-24 rounded-md border border-[#D8D8D2] bg-white px-2 py-1 text-xs font-mono text-right"
                />
              </div>
            </div>
          </section>

          <hr className="border-[#ECECE7]" />

          {/* External STL Drop Zone */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#1E2022]">
                Harici .STL Dosyası Analiz Et
              </h3>
              {externalStl && (
                <div className="flex items-center gap-1 p-0.5 bg-[#F2F2EE] rounded-md">
                  <button
                    type="button"
                    onClick={() => setSourceMode('model')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                      sourceMode === 'model' ? 'bg-white text-[#1E2022]' : 'text-[#5C6166]'
                    }`}
                  >
                    Brick Modeli
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceMode('external')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                      sourceMode === 'external' ? 'bg-white text-[#1E2022]' : 'text-[#5C6166]'
                    }`}
                  >
                    Yüklenen STL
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
              className="w-full rounded-xl border border-dashed border-[#CECEC7] bg-[#FAFAF8] hover:border-[#D9381E] hover:bg-[#FFF9F7] px-4 py-4 text-center transition-colors cursor-pointer"
            >
              <Upload className="w-5 h-5 text-[#D9381E] mx-auto mb-1.5" />
              <span className="block text-xs font-semibold text-[#1E2022]">
                .STL dosyasını sürükleyip bırakın veya seçin
              </span>
              <span className="block text-[11px] text-[#5C6166] mt-0.5">
                Tablaya sığma, hacim ve gramaj anında hesaplanır
              </span>
            </button>

            {stlError && (
              <p role="alert" className="text-xs text-[#9E2412]">
                {stlError}
              </p>
            )}

            {externalStl && (
              <div className="flex items-center justify-between rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-[#1E2022] truncate">{externalStl.fileName}</p>
                  <p className="text-[11px] font-mono text-[#5C6166]">
                    {externalStl.triangleCount.toLocaleString('tr-TR')} üçgen
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Harici STL dosyasını kaldır"
                  onClick={() => {
                    setExternalStl(null);
                    setSourceMode('model');
                  }}
                  className="p-1.5 text-[#5C6166] hover:text-[#D9381E] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>
        </div>
      </aside>

      {/* Right 3D Printer Bed Preview */}
      <main className="flex-1 flex flex-col min-w-0 min-h-[380px] bg-[#EFEFEA]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-white border-b border-[#E4E4DF]">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <h1 className="font-display text-base font-semibold text-[#1E2022] truncate">
              {activePrinter.name} — 3B Tabla Önizleme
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
                  {exportMode === 'modular' ? 'Baskı Tablası (Mod A)' : 'Tek Parça (Mod B)'}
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
                  Birleştirilmiş Figür
                </button>
              </div>
            )}
          </div>
          <div className="text-xs font-mono tabular-nums text-[#5C6166]">
            {activeMetrics.title} · {activeMetrics.widthMm}×{activeMetrics.depthMm}×{activeMetrics.heightMm} mm
          </div>
        </div>

        {/* Active Print Settings Ribbon */}
        {!showingExternal && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 bg-[#FAFAF8] border-b border-[#E4E4DF] text-[11px] text-[#5C6166]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono">
              <span>
                Mod: <strong className="text-[#1E2022]">{exportMode === 'modular' ? 'Parçalı Brick (Mod A)' : 'Monolitik (Mod B)'}</strong>
              </span>
              <span>·</span>
              <span>
                Profil:{' '}
                <strong className={printProfile === 'eco' ? 'text-[#1B5A32]' : 'text-[#1E2022]'}>
                  {printProfile === 'eco' ? 'Ekonomik' : 'Standart'}
                </strong>
              </span>
              <span>·</span>
              <span>
                Ölçek: <strong className="text-[#1E2022]">{pitchMm} mm</strong>
              </span>
              {exportMode === 'modular' ? (
                <>
                  <span>·</span>
                  <span>
                    Tolerans: <strong className="text-[#1E2022]">{toleranceMm.toFixed(2)} mm</strong>
                  </span>
                  <span>·</span>
                  <span>
                    Aralık: <strong className="text-[#1E2022]">{activePlateLayout?.effectiveGapMm ?? bedGapMm} mm</strong>
                  </span>
                  {model.stats.needsSideLocks && (
                    <>
                      <span>·</span>
                      <span>
                        Yan Kilit:{' '}
                        <strong className={sideLocksEnabled ? 'text-[#D9381E]' : 'text-[#5C6166]'}>
                          {sideLocksEnabled ? `Açık (${model.stats.sideLockPairCount})` : 'Kapalı'}
                        </strong>
                      </span>
                    </>
                  )}
                  {model.stats.layerCount > 1 && (
                    <>
                      <span>·</span>
                      <span>
                        Kabuk:{' '}
                        <strong className="text-[#1E2022]">{hollowEnabled ? 'Ekonomik Boş' : 'Dolu'}</strong>
                      </span>
                    </>
                  )}
                </>
              ) : (
                model.stats.overhangCount > 0 && (
                  <>
                    <span>·</span>
                    <span>
                      Otomatik Destek:{' '}
                      <strong className={includeAutoSupports ? 'text-[#1B5A32]' : 'text-[#5C6166]'}>
                        {includeAutoSupports
                          ? `Açık (${monoMetrics.supportPillarCount} direk)`
                          : 'Kapalı'}
                      </strong>
                    </span>
                  </>
                )
              )}
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0">
          <BrickViewport3D
            model={model}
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

        {/* Bottom Camera Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 bg-white border-t border-[#E4E4DF]">
          <div className="flex items-center gap-1" role="group" aria-label="Yazıcı kamerası açıları">
            {CAMERA_SHORTCUTS.map((btn) => (
              <button
                key={btn.key}
                type="button"
                onClick={() =>
                  setCameraTrigger((prev) => ({ preset: btn.key, nonce: (prev?.nonce ?? 0) + 1 }))
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#3D4145] bg-[#F4F4F0] hover:bg-[#E7E7E0] hover:text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
              >
                {btn.key === 'reset' && <RotateCcw className="w-3 h-3" />}
                {btn.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-[#5C6166]">
            Kırmızı şerit yazıcı tablasının ön kenarını gösterir · {activeMetrics.subtitle}
          </span>
        </div>
      </main>
    </div>
  );
};
