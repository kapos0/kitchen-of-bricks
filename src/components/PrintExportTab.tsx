import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Box,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Layers,
  Leaf,
  Loader2,
  X,
} from 'lucide-react';
import {
  computeColorPlateSummaries,
  computeMonolithicPrintMetrics,
  generateColorPlateStls,
  generateMonolithicStl,
  generateSingleColorPlateStl,
} from '../engine/stlEngine';
import { getBrickPhysicalDims } from '../engine/voxelEngine';
import { generateBomCsv, generatePrintableBookletHtml } from '../engine/exporters';
import type { BuiltModel, ExportMode, PrintProfile } from '../engine/types';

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
  onPreviewInPrinter: (colorId?: string) => void;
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
  onPreviewInPrinter,
}) => {
  const [isZipping, setIsZipping] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const physDims = useMemo(
    () => getBrickPhysicalDims(pitchMm, toleranceMm, printProfile),
    [pitchMm, toleranceMm, printProfile],
  );

  // Mode A: Lightweight per-color plate summaries (instant O(N), zero heavy ArrayBuffer work on slider drags)
  const colorPlates = useMemo(() => {
    if (exportMode !== 'modular') return [];
    return computeColorPlateSummaries(model, {
      pitchMm,
      toleranceMm,
      bedGapMm,
      printProfile,
    });
  }, [model, pitchMm, toleranceMm, bedGapMm, printProfile, exportMode]);

  // Mode B: Accurate monolithic dimensions, infill-adjusted PLA weight, and support pillar stats
  const monoMetrics = useMemo(() => {
    if (exportMode !== 'monolithic') return null;
    return computeMonolithicPrintMetrics(model, {
      pitchMm,
      toleranceMm,
      includeAutoSupports,
      printProfile,
    });
  }, [model, pitchMm, toleranceMm, includeAutoSupports, printProfile, exportMode]);

  // Standard profile baseline grams so the user sees exact real filament savings from Eco mode
  const ecoSavings = useMemo(() => {
    if (exportMode === 'modular') {
      const ecoPlates =
        printProfile === 'eco'
          ? colorPlates
          : computeColorPlateSummaries(model, {
              pitchMm,
              toleranceMm,
              bedGapMm,
              printProfile: 'eco',
            });
      const stdPlates =
        printProfile === 'standard'
          ? colorPlates
          : computeColorPlateSummaries(model, {
              pitchMm,
              toleranceMm,
              bedGapMm,
              printProfile: 'standard',
            });
      const ecoGrams = ecoPlates.reduce((sum, p) => sum + p.estimatedGramsPla, 0);
      const stdGrams = stdPlates.reduce((sum, p) => sum + p.estimatedGramsPla, 0);
      const savedGrams = Math.max(0, Number((stdGrams - ecoGrams).toFixed(1)));
      const savedPct = stdGrams > 0 ? Math.round(((stdGrams - ecoGrams) / stdGrams) * 100) : 0;
      return { ecoGrams: Number(ecoGrams.toFixed(1)), stdGrams: Number(stdGrams.toFixed(1)), savedGrams, savedPct };
    }
    const ecoMono =
      printProfile === 'eco' && monoMetrics
        ? monoMetrics
        : computeMonolithicPrintMetrics(model, {
            pitchMm,
            toleranceMm,
            includeAutoSupports,
            printProfile: 'eco',
          });
    const stdMono =
      printProfile === 'standard' && monoMetrics
        ? monoMetrics
        : computeMonolithicPrintMetrics(model, {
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
  }, [exportMode, printProfile, colorPlates, monoMetrics, model, pitchMm, toleranceMm, bedGapMm, includeAutoSupports]);

  const activeGramsPla =
    exportMode === 'monolithic' && monoMetrics
      ? monoMetrics.estimatedGramsPla
      : model.stats.estimatedGramsPla;

  const handleDownloadPlateStl = (colorId: string) => {
    const plate = generateSingleColorPlateStl(model, colorId, {
      pitchMm,
      toleranceMm,
      bedGapMm,
      printProfile,
    });
    if (!plate) return;
    const blob = new Blob([plate.buffer], { type: 'model/stl' });
    const profileTag = printProfile === 'eco' ? 'eco' : 'std';
    downloadBlob(blob, `${slugify(model.title)}-${plate.colorId}-${profileTag}-${pitchMm}mm.stl`);
    setStatusNotice(
      `${plate.colorName} baskı tablası indirildi (${plate.brickCount} tuğla · ~${plate.estimatedGramsPla} g PLA).`,
    );
  };

  const handleDownloadAllZip = async () => {
    setIsZipping(true);
    setStatusNotice(null);
    setErrorNotice(null);
    try {
      // Yield a tick so the loading spinner paints before CPU-intensive STL generation
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      const { default: JSZip } = await import('jszip');
      const platesWithBuffers = generateColorPlateStls(model, {
        pitchMm,
        toleranceMm,
        bedGapMm,
        printProfile,
      });
      const zip = new JSZip();
      const baseSlug = slugify(model.title);
      const profileTag = printProfile === 'eco' ? 'eco' : 'std';
      const platesFolder = zip.folder('renk-tablalari-stl');
      for (const plate of platesWithBuffers) {
        platesFolder?.file(`${baseSlug}-${plate.colorId}-${profileTag}-${pitchMm}mm.stl`, plate.buffer);
      }
      zip.file(`${baseSlug}-parca-listesi-bom.csv`, generateBomCsv(model));
      zip.file(`${baseSlug}-montaj-kitapcigi.html`, generatePrintableBookletHtml(model));

      const blob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(blob, `${baseSlug}-brick-paketi.zip`);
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
    const csv = generateBomCsv(model);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `${slugify(model.title)}-parca-listesi-bom.csv`);
    setStatusNotice('CSV Parça Listesi (BOM) indirildi.');
  };

  const handleDownloadMonolithic = () => {
    const result = generateMonolithicStl(model, {
      pitchMm,
      toleranceMm,
      includeAutoSupports,
      printProfile,
    });
    const blob = new Blob([result.buffer], { type: 'model/stl' });
    const suffix = includeAutoSupports && model.stats.overhangCount > 0 ? 'monolitik-destekli' : 'monolitik';
    const profileTag = printProfile === 'eco' ? 'eco' : 'std';
    downloadBlob(blob, `${slugify(model.title)}-${suffix}-${profileTag}-${pitchMm}mm.stl`);
    setStatusNotice(
      `Tek parça binary STL indirildi (${result.triangleCount.toLocaleString('tr-TR')} üçgen${
        result.supportPillarCount > 0 ? `, ${result.supportPillarCount} destek direği` : ''
      }).`,
    );
  };

  const showModeAGeometryRow = model.stats.needsSideLocks || model.stats.layerCount > 1;

  return (
    <main className="h-full overflow-y-auto bg-[#F7F7F5]">
      <div className="max-w-6xl mx-auto px-5 py-7 space-y-6">
        {/* Page Header + Mode Switcher */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E4E4DF] pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#1E2022]">
              Baskı ve STL Dışa Aktarım
            </h1>
            <p className="text-sm text-[#5C6166] mt-1">
              {model.title} · {model.stats.brickCount} tuğla · {model.stats.colorCount} filament rengi · ~
              {activeGramsPla} g PLA
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            <div
              className="inline-flex items-center gap-1 p-1 bg-[#EAEAE4] rounded-lg"
              role="tablist"
              aria-label="STL Dışa Aktarım Modu"
            >
              <button
                type="button"
                role="tab"
                aria-selected={exportMode === 'modular'}
                onClick={() => onExportModeChange('modular')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  exportMode === 'modular'
                    ? 'bg-white text-[#1E2022] shadow-xs'
                    : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-[#D9381E]" />
                Mod A: Parçalı LEGO Brick Baskı
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={exportMode === 'monolithic'}
                onClick={() => onExportModeChange('monolithic')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  exportMode === 'monolithic'
                    ? 'bg-white text-[#1E2022] shadow-xs'
                    : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <Box className="w-3.5 h-3.5 text-[#1D5FD6]" />
                Mod B: Tek Parça (Monolitik) STL
              </button>
            </div>
            <button
              type="button"
              onClick={() => onPreviewInPrinter()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] text-xs font-semibold text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-[#D9381E]" />
              Yazıcıda Önizle
            </button>
          </div>
        </div>

        {/* Filament Economy Profile Selector */}
        <div className="bg-white border border-[#E4E4DF] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-lg bg-[#F3FAF5] border border-[#2E8B47]/20 inline-flex items-center justify-center shrink-0">
              <Leaf className="w-4 h-4 text-[#2E8B47]" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                  Filament Optimizasyon Profili
                </h2>
                {ecoSavings.savedPct > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F3FAF5] border border-[#2E8B47]/25 text-[11px] font-mono font-semibold text-[#1B5A32]">
                    {printProfile === 'eco'
                      ? `-%${ecoSavings.savedPct} PLA · ${ecoSavings.savedGrams} g tasarruf aktif`
                      : `Ekonomik profil ile %${ecoSavings.savedPct} (${ecoSavings.savedGrams} g) tasarruf`}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5C6166] mt-0.5">
                {printProfile === 'eco'
                  ? 'İnce 2 duvar (0,84 mm), hafif tavan ve içi boş bağlantı halkalarıyla yüksek filament tasarrufu.'
                  : 'Klasik 1,2× LEGO blok yüksekliği ve kalın yan duvarlar (içi boş alt bağlantı halkalı).'}
              </p>
            </div>
          </div>

          <div
            className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#EFEFEA] shrink-0"
            role="group"
            aria-label="Baskı filament profili"
          >
            <button
              type="button"
              onClick={() => onPrintProfileChange('eco')}
              aria-pressed={printProfile === 'eco'}
              className={`px-3 py-2 rounded-md text-left transition-colors cursor-pointer ${
                printProfile === 'eco'
                  ? 'bg-white text-[#1E2022] shadow-xs'
                  : 'text-[#5C6166] hover:text-[#1E2022]'
              }`}
            >
              <span className="block text-xs font-semibold text-[#1B5A32]">Ekonomik Profil</span>
              <span className="block text-[11px] font-mono tabular-nums text-[#5C6166]">
                ~{ecoSavings.ecoGrams} g PLA
              </span>
            </button>
            <button
              type="button"
              onClick={() => onPrintProfileChange('standard')}
              aria-pressed={printProfile === 'standard'}
              className={`px-3 py-2 rounded-md text-left transition-colors cursor-pointer ${
                printProfile === 'standard'
                  ? 'bg-white text-[#1E2022] shadow-xs'
                  : 'text-[#5C6166] hover:text-[#1E2022]'
              }`}
            >
              <span className="block text-xs font-semibold">Standart LEGO</span>
              <span className="block text-[11px] font-mono tabular-nums text-[#5C6166]">
                ~{ecoSavings.stdGrams} g PLA
              </span>
            </button>
          </div>
        </div>

        {/* Shared Print Scale & Calibration Bar */}
        <div className="bg-white border border-[#E4E4DF] rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Scale Selection (Quick buttons + 5-10mm fine slider) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="print-pitch-slider" className="text-xs font-semibold text-[#1E2022]">
                Fiziksel Çivi (Stud) Ölçeği
              </label>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#D9381E]">
                {pitchMm} mm · {physDims.heightMm.toFixed(1)} mm katman
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onPitchMmChange(6)}
                aria-pressed={pitchMm === 6}
                className={`px-2.5 py-1.5 rounded-lg border text-center text-xs font-semibold transition-colors cursor-pointer ${
                  pitchMm === 6
                    ? 'border-[#1E2022] bg-[#1E2022] text-white'
                    : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#1E2022] hover:border-[#BCBCB4]'
                }`}
              >
                Mini (6 mm)
              </button>
              <button
                type="button"
                onClick={() => onPitchMmChange(8)}
                aria-pressed={pitchMm === 8}
                className={`px-2.5 py-1.5 rounded-lg border text-center text-xs font-semibold transition-colors cursor-pointer ${
                  pitchMm === 8
                    ? 'border-[#1E2022] bg-[#1E2022] text-white'
                    : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#1E2022] hover:border-[#BCBCB4]'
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
              <span>8 mm (LEGO)</span>
              <span>10 mm (Büyük)</span>
            </div>
          </div>

          {/* Tolerance Slider (active for Mode A) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="tolerance-slider"
                className="text-xs font-semibold text-[#1E2022]"
              >
                Geçme Toleransı (Boşluk)
              </label>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#D9381E]">
                {toleranceMm.toFixed(2)} mm
              </span>
            </div>
            <input
              id="tolerance-slider"
              type="range"
              min={0.1}
              max={0.25}
              step={0.01}
              disabled={exportMode !== 'modular'}
              value={toleranceMm}
              onChange={(e) => onToleranceMmChange(Number(e.target.value))}
              className="w-full h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer disabled:opacity-40"
            />
            <p className="text-[11px] text-[#5C6166]">
              {exportMode === 'modular'
                ? 'Varsayılan 0.15 mm çoğu 0.4 mm FDM nozul için ideal sıkı geçme sağlar.'
                : 'Monolitik baskıda tüm gövde tek parça olduğu için geçme boşluğu uygulanmaz.'}
            </p>
          </div>

          {/* Bed Gap Slider (active for Mode A plate layout) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="bedgap-slider"
                className="text-xs font-semibold text-[#1E2022]"
              >
                Tabla Parça Aralığı
              </label>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#D9381E]">
                {bedGapMm.toFixed(1)} mm
              </span>
            </div>
            <input
              id="bedgap-slider"
              type="range"
              min={2}
              max={6}
              step={0.5}
              disabled={exportMode !== 'modular'}
              value={bedGapMm}
              onChange={(e) => onBedGapMmChange(Number(e.target.value))}
              className="w-full h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer disabled:opacity-40"
            />
            <p className="text-[11px] text-[#5C6166]">
              {exportMode === 'modular'
                ? 'Baskı tablasında yan yana dizilen tuğlalar arası boşluk (Yazıcı Önizleme ile canlı eşlenir).'
                : 'Tek parça baskıda parça aralığı uygulanmaz.'}
            </p>
          </div>
        </div>

        {/* Status Feedback (Dismissible) */}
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

        {/* MODE A — Modular Brick Plates + ZIP + CSV BOM */}
        {exportMode === 'modular' ? (
          <div className="space-y-6">
            {/* Primary Export Action Row + Synced Mode A Geometry Toggles */}
            <div className="bg-white border border-[#E4E4DF] rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#1E2022]">
                    Renk Bazlı Baskı Tablaları ({colorPlates.length} renk)
                  </h2>
                  <p className="text-xs text-[#5C6166] mt-0.5">
                    Her tuğla üst çivili ve içi boş alt geçme halkalı olarak tablaya düz dizilir. Destek direği gerektirmez.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadCsvBom}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] text-xs font-semibold text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    CSV Parça Listesi (BOM)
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
                    Tümünü ZIP İndir (STL + BOM + Kitapçık)
                  </button>
                </div>
              </div>

              {showModeAGeometryRow && (
                <div
                  className={`grid grid-cols-1 ${
                    model.stats.needsSideLocks && model.stats.layerCount > 1 ? 'md:grid-cols-2' : ''
                  } gap-4 pt-3.5 border-t border-[#F0F0EC]`}
                >
                  {model.stats.needsSideLocks && (
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label
                          htmlFor="print-sidelocks-toggle"
                          className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                        >
                          {model.stats.layerCount === 1
                            ? '2B Yandan Geçmeli Kilit (Renk Birleştirme)'
                            : 'Yandan Geçmeli Kilit (45° Desteksiz)'}
                        </label>
                        <p className="text-[11px] text-[#5C6166] mt-0.5">
                          {sideLocksEnabled
                            ? `Aktif · ${model.stats.sideLockPairCount} kırlangıç geçme kilidi STL ve Yazıcı Önizleme'ye işlenir.`
                            : 'Kapalı · Tüm parçalar düz yan duvarlı üretilir.'}
                        </p>
                      </div>
                      <button
                        id="print-sidelocks-toggle"
                        data-testid="print-sidelocks-toggle"
                        type="button"
                        role="switch"
                        aria-checked={sideLocksEnabled}
                        aria-label="Yandan Geçmeli Kilit Geometrisi"
                        onClick={() => onSideLocksToggle(!sideLocksEnabled)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          sideLocksEnabled ? 'bg-[#D9381E]' : 'bg-[#D0D0C8]'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                            sideLocksEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  )}

                  {model.stats.layerCount > 1 && (
                    <div
                      className={`flex items-center justify-between gap-4 ${
                        model.stats.needsSideLocks ? 'md:border-l md:border-[#F0F0EC] md:pl-4' : ''
                      }`}
                    >
                      <div>
                        <label
                          htmlFor="print-hollow-toggle"
                          className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                        >
                          İçi Boşalt (Ekonomik Kabuk)
                        </label>
                        <p className="text-[11px] text-[#5C6166] mt-0.5">
                          {hollowEnabled
                            ? model.stats.hollowedSavedCount > 0
                              ? `Aktif · ${model.stats.hollowedSavedCount} iç blok tasarrufu sağlandı.`
                              : 'Aktif · İnce kabuk olduğu için ek iç blok boşaltma gerekmedi.'
                            : 'Kapalı · Dolu iç gövde (daha fazla tuğla ve filament).'}
                        </p>
                      </div>
                      <button
                        id="print-hollow-toggle"
                        type="button"
                        role="switch"
                        aria-checked={hollowEnabled}
                        aria-label="İçi Boşalt Ekonomik Kabuk"
                        onClick={() => onHollowToggle(!hollowEnabled)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          hollowEnabled ? 'bg-[#D9381E]' : 'bg-[#D0D0C8]'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                            hollowEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Per-Color Plate Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {colorPlates.map((plate) => (
                <div
                  key={plate.colorId}
                  className="bg-white border border-[#E4E4DF] rounded-xl p-4 flex flex-col justify-between gap-3.5"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          style={{ backgroundColor: plate.hex }}
                          className="w-9 h-9 rounded-lg border border-black/15 shrink-0"
                        />
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-[#1E2022] truncate">
                            {plate.colorName}
                          </h3>
                          <p className="text-xs font-mono tabular-nums text-[#5C6166] mt-0.5">
                            {plate.brickCount} tuğla · ~{plate.estimatedGramsPla} g PLA
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[#8C9196] shrink-0">
                        {plate.plateWidthMm}×{plate.plateDepthMm} mm
                      </span>
                    </div>

                    {/* Exact brick-size breakdown for this color plate */}
                    <p className="text-[11px] font-mono tabular-nums text-[#5C6166] leading-relaxed">
                      {plate.breakdown.map((b) => `${b.typeLabel} ×${b.count}`).join(' · ')}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#F0F0EC]">
                    <span className="text-[11px] font-mono tabular-nums text-[#8C9196] truncate">
                      {plate.totalStuds} çivi · {plate.triangleCount.toLocaleString('tr-TR')} üçgen
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewInPrinter(plate.colorId)}
                        title="Bu renk tablasını 3B yazıcı tablasında önizle"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-white hover:border-[#1E2022] text-xs font-medium text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#D9381E]" />
                        Önizle
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadPlateStl(plate.colorId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4F4F0] hover:bg-[#1E2022] hover:text-white text-xs font-semibold text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        STL
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Full Bill of Materials Table */}
            <div className="bg-white border border-[#E4E4DF] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E4DF] flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                  Tam Parça Listesi (BOM)
                </h2>
                <span className="text-xs font-mono tabular-nums text-[#5C6166]">
                  {model.stats.brickCount} tuğla · {model.stats.voxelCount} çivi · ~{model.stats.estimatedGramsPla} g PLA
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-[#FAFAF8] border-b border-[#ECECE7] text-[#5C6166]">
                      <th className="px-5 py-2.5 font-semibold">Filament Rengi</th>
                      <th className="px-5 py-2.5 font-semibold">Parça Ölçüsü</th>
                      <th className="px-5 py-2.5 font-semibold text-right">Adet</th>
                      <th className="px-5 py-2.5 font-semibold text-right">Toplam Çivi</th>
                      <th className="px-5 py-2.5 font-semibold text-right">Tahmini PLA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F0EC]">
                    {model.bom.map((row) => (
                      <tr key={`${row.colorId}-${row.typeLabel}`}>
                        <td className="px-5 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <span
                              style={{ backgroundColor: row.hex }}
                              className="w-3.5 h-3.5 rounded-[3px] border border-black/15 shrink-0"
                            />
                            <span className="font-medium text-[#1E2022]">{row.colorName}</span>
                          </div>
                        </td>
                        <td className="px-5 py-2.5 font-mono text-[#1E2022]">{row.typeLabel}</td>
                        <td className="px-5 py-2.5 font-mono tabular-nums text-right font-semibold text-[#1E2022]">
                          {row.count}
                        </td>
                        <td className="px-5 py-2.5 font-mono tabular-nums text-right text-[#5C6166]">
                          {row.count * row.studsPerBrick}
                        </td>
                        <td className="px-5 py-2.5 font-mono tabular-nums text-right text-[#5C6166]">
                          {row.estimatedGramsPla.toFixed(1)} g
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#F4F4F0] border-t border-[#DFDFD8] font-semibold text-[#1E2022]">
                      <td className="px-5 py-2.5">TOPLAM ({model.stats.colorCount} renk)</td>
                      <td className="px-5 py-2.5 font-mono text-[#5C6166]">—</td>
                      <td className="px-5 py-2.5 font-mono tabular-nums text-right">
                        {model.stats.brickCount}
                      </td>
                      <td className="px-5 py-2.5 font-mono tabular-nums text-right">
                        {model.stats.voxelCount}
                      </td>
                      <td className="px-5 py-2.5 font-mono tabular-nums text-right text-[#D9381E]">
                        ~{model.stats.estimatedGramsPla} g
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        ) : (
          /* MODE B — Monolithic Single-Piece STL + Overhang Auto-Support */
          <div className="bg-white border border-[#E4E4DF] rounded-xl p-6 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1E2022]">
                  Tek Parça (Monolitik) Binary STL
                </h2>
                <p className="text-xs text-[#5C6166] mt-1 max-w-2xl">
                  Tüm figür tek parça bütünleşik kabuk ve üst çivilerle birleştirilerek doğrudan dilimleyiciye (Bambu Studio, PrusaSlicer, Cura) hazır hale getirilir.
                </p>
              </div>
              <div className="text-xs font-mono tabular-nums text-[#5C6166] shrink-0 text-right">
                <div>
                  Fiziksel boyut:{' '}
                  <strong className="text-[#1E2022]">
                    {monoMetrics
                      ? `${monoMetrics.widthMm}×${monoMetrics.depthMm}×${monoMetrics.heightMm}`
                      : `${model.stats.widthMm}×${model.stats.depthMm}×${model.stats.heightMm}`}{' '}
                    mm
                  </strong>
                </div>
                {monoMetrics && (
                  <div className="mt-0.5">
                    Tahmini PLA: <strong className="text-[#D9381E]">~{monoMetrics.estimatedGramsPla} g</strong>
                    {monoMetrics.supportPillarCount > 0
                      ? ` (${monoMetrics.supportPillarCount} destek direği dahil)`
                      : ''}
                  </div>
                )}
              </div>
            </div>

            {/* Overhang Detection & Auto-Support (STRICTLY MODE B ONLY; NO warning when auto-supports are enabled or no overhangs exist) */}
            {model.stats.overhangCount === 0 ? (
              <div
                className="rounded-xl border border-[#2E8B47]/25 bg-[#F3FAF5] p-4 flex items-start gap-3"
                data-testid="monolithic-overhang-panel"
              >
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#2E8B47]" />
                <div>
                  <h3 className="text-sm font-semibold text-[#1B5A32]">
                    Desteksiz Baskıya Hazır
                  </h3>
                  <p className="text-xs text-[#2B6640] mt-0.5">
                    Bu modelde havada kalan parça (sarkma) bulunmuyor; ekstra destek direği olmadan temiz basılabilir.
                  </p>
                </div>
              </div>
            ) : includeAutoSupports ? (
              <div
                className="rounded-xl border border-[#2E8B47]/25 bg-[#F3FAF5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                data-testid="monolithic-overhang-panel"
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#2E8B47]" />
                  <div>
                    <label
                      htmlFor="monolithic-support-toggle"
                      className="block text-sm font-semibold text-[#1B5A32] cursor-pointer"
                    >
                      Havada Kalan Parçalar Destekleniyor
                    </label>
                    <p className="text-xs text-[#2B6640] mt-0.5">
                      {monoMetrics?.supportPillarCount ?? 0} adet kolay koparılabilir konik destek direği otomatik eklendi ve Yazıcı Önizleme&apos;de canlı gösteriliyor.
                    </p>
                  </div>
                </div>
                <button
                  id="monolithic-support-toggle"
                  type="button"
                  role="switch"
                  aria-checked={includeAutoSupports}
                  aria-label="Otomatik Destek Direği Ekle"
                  onClick={() => onIncludeAutoSupportsToggle(!includeAutoSupports)}
                  className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-[#2E8B47] transition-colors cursor-pointer"
                >
                  <span className="inline-block h-4 w-4 rounded-full bg-white shadow-sm translate-x-6 transition-transform" />
                </button>
              </div>
            ) : (
              <div
                className="rounded-xl border border-[#D97706]/35 bg-[#FFFBF2] p-4 space-y-3.5"
                data-testid="monolithic-overhang-panel"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-[#D97706]" />
                  <div className="flex-1">
                    <h3 className="text-sm font-semibold text-[#1E2022]">
                      Havada Kalan Parça (Sarkma) Tespit Edildi:{' '}
                      <span className="font-mono tabular-nums">
                        {model.stats.overhangCount} hücre
                      </span>
                    </h3>
                    <p className="text-xs text-[#5C6166] mt-0.5">
                      Gaga, kanat, kol veya çıkıntı altlarında desteksiz yüzeyler bulundu. Otomatik destek direklerini açarak temiz baskı alabilirsiniz.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 pt-3 border-t border-[#EEDDBB]">
                  <div>
                    <label
                      htmlFor="monolithic-support-toggle"
                      className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                    >
                      Havada Kalan Parçaları Otomatik Destekle
                    </label>
                    <p className="text-[11px] text-[#5C6166] mt-0.5">
                      Sarkma altlarına ince konik uçlu, baskı sonrası kolayca koparılabilen dikey destek sütunları ekler.
                    </p>
                  </div>
                  <button
                    id="monolithic-support-toggle"
                    type="button"
                    role="switch"
                    aria-checked={includeAutoSupports}
                    aria-label="Otomatik Destek Direği Ekle"
                    onClick={() => onIncludeAutoSupportsToggle(!includeAutoSupports)}
                    className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-[#D0D0C8] transition-colors cursor-pointer"
                  >
                    <span className="inline-block h-4 w-4 rounded-full bg-white shadow-sm translate-x-1 transition-transform" />
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="text-xs text-[#5C6166]">
                Önerilen dilimleyici ayarları:{' '}
                <strong className="text-[#1E2022]">
                  {printProfile === 'eco'
                    ? '0.20 mm katman · %10–12 gyroid dolgu · 2 duvar'
                    : '0.20 mm katman · %15–20 dolgu · 2–3 duvar'}
                </strong>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPreviewInPrinter()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] text-[#1E2022] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-4 h-4 text-[#1D5FD6]" />
                  Yazıcıda Önizle
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMonolithic}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  Tek Parça Binary STL İndir
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
