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
  Loader2,
} from 'lucide-react';
import {
  computeColorPlateSummaries,
  computeMonolithicPrintMetrics,
  generateColorPlateStls,
  generateMonolithicStl,
  generateSingleColorPlateStl,
} from '../engine/stlEngine';
import { generateBomCsv, generatePrintableBookletHtml } from '../engine/exporters';
import type { BuiltModel, ExportMode } from '../engine/types';

interface PrintExportTabProps {
  model: BuiltModel;
  exportMode: ExportMode;
  onExportModeChange: (mode: ExportMode) => void;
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

  // Mode A: Lightweight per-color plate summaries (instant O(N), zero heavy ArrayBuffer work on slider drags)
  const colorPlates = useMemo(() => {
    if (exportMode !== 'modular') return [];
    return computeColorPlateSummaries(model, {
      pitchMm,
      toleranceMm,
      bedGapMm,
    });
  }, [model, pitchMm, toleranceMm, bedGapMm, exportMode]);

  // Mode B: Accurate monolithic dimensions, infill-adjusted PLA weight, and support pillar stats
  const monoMetrics = useMemo(() => {
    if (exportMode !== 'monolithic') return null;
    return computeMonolithicPrintMetrics(model, {
      pitchMm,
      toleranceMm,
      includeAutoSupports,
    });
  }, [model, pitchMm, toleranceMm, includeAutoSupports, exportMode]);

  const handleDownloadPlateStl = (colorId: string) => {
    const plate = generateSingleColorPlateStl(model, colorId, {
      pitchMm,
      toleranceMm,
      bedGapMm,
    });
    if (!plate) return;
    const blob = new Blob([plate.buffer], { type: 'model/stl' });
    downloadBlob(blob, `${slugify(model.title)}-${plate.colorId}-${pitchMm}mm.stl`);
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
      });
      const zip = new JSZip();
      const baseSlug = slugify(model.title);
      const platesFolder = zip.folder('renk-tablalari-stl');
      for (const plate of platesWithBuffers) {
        platesFolder?.file(`${baseSlug}-${plate.colorId}-${pitchMm}mm.stl`, plate.buffer);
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
    });
    const blob = new Blob([result.buffer], { type: 'model/stl' });
    const suffix = includeAutoSupports ? 'monolitik-destekli' : 'monolitik';
    downloadBlob(blob, `${slugify(model.title)}-${suffix}-${pitchMm}mm.stl`);
    setStatusNotice(
      `Tek parça binary STL indirildi (${result.triangleCount.toLocaleString('tr-TR')} üçgen${
        result.supportPillarCount > 0 ? `, ${result.supportPillarCount} destek direği` : ''
      }).`,
    );
  };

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
              {exportMode === 'monolithic' && monoMetrics
                ? monoMetrics.estimatedGramsPla
                : model.stats.estimatedGramsPla}{' '}
              g PLA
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

        {/* Shared Print Scale & Calibration Bar */}
        <div className="bg-white border border-[#E4E4DF] rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Scale Selection */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#1E2022]">
              Fiziksel Tuğla Ölçeği (Çivi Aralığı)
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onPitchMmChange(8)}
                aria-pressed={pitchMm === 8}
                className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  pitchMm === 8
                    ? 'border-[#1E2022] bg-[#1E2022] text-white'
                    : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#1E2022] hover:border-[#BCBCB4]'
                }`}
              >
                <span className="block text-xs font-semibold">Standart (8 mm)</span>
                <span
                  className={`block text-[11px] font-mono mt-0.5 ${
                    pitchMm === 8 ? 'text-white/75' : 'text-[#5C6166]'
                  }`}
                >
                  9,6 mm katman
                </span>
              </button>
              <button
                type="button"
                onClick={() => onPitchMmChange(6)}
                aria-pressed={pitchMm === 6}
                className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  pitchMm === 6
                    ? 'border-[#1E2022] bg-[#1E2022] text-white'
                    : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#1E2022] hover:border-[#BCBCB4]'
                }`}
              >
                <span className="block text-xs font-semibold">Mini (6 mm)</span>
                <span
                  className={`block text-[11px] font-mono mt-0.5 ${
                    pitchMm === 6 ? 'text-white/75' : 'text-[#5C6166]'
                  }`}
                >
                  7,2 mm · -%55 PLA
                </span>
              </button>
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

        {/* Status Feedback */}
        {statusNotice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-[#2E8B47]/30 bg-[#F3FAF5] px-4 py-2.5 text-xs font-medium text-[#1B5A32]"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}
        {errorNotice && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-[#D9381E]/35 bg-[#FFF5F3] px-4 py-2.5 text-xs font-medium text-[#9E2412]"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorNotice}</span>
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
                    Her tuğla üst çivili ve alt geçme yuvalı olarak tablaya düz dizilir. Destek direği gerektirmez ve eklenmez.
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3.5 border-t border-[#F0F0EC]">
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
                        ? model.stats.sideLockPairCount > 0
                          ? `Aktif · ${model.stats.sideLockPairCount} kırlangıç geçme kilidi STL ve Yazıcı Önizleme'ye işlenir.`
                          : 'Aktif · Bu modelde ekstra yan kilit gerekmedi.'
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

                {model.stats.layerCount > 1 && (
                  <div className="flex items-center justify-between gap-4 md:border-l md:border-[#F0F0EC] md:pl-4">
                    <div>
                      <label
                        htmlFor="print-hollow-toggle"
                        className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                      >
                        İçi Boşalt (Ekonomik Kabuk)
                      </label>
                      <p className="text-[11px] text-[#5C6166] mt-0.5">
                        {hollowEnabled
                          ? `Aktif · ${model.stats.hollowedSavedCount} iç blok tasarrufu sağlandı.`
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

            {/* Overhang Detection & Auto-Support (STRICTLY MODE B ONLY) */}
            <div className="rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-4 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    model.stats.overhangCount > 0 ? 'text-[#D97706]' : 'text-[#2E8B47]'
                  }`}
                />
                <div className="flex-1">
                  <h3 className="text-sm font-semibold text-[#1E2022]">
                    Sarkma (Overhang) Analizi:{' '}
                    <span className="font-mono tabular-nums">
                      {model.stats.overhangCount} hücre tespit edildi
                    </span>
                  </h3>
                  <p className="text-xs text-[#5C6166] mt-0.5">
                    {model.stats.overhangCount > 0
                      ? 'Gaga, kanat, kol veya çıkıntı altlarında havada kalan yüzeyler bulundu. Kırılabilir otomatik destek direklerini açtığınızda Yazıcı Önizleme sekmesinde de canlı görünür.'
                      : 'Bu modelde havada kalan belirgin bir sarkma bulunmuyor; desteksiz basılabilir.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-3 border-t border-[#E8E8E2]">
                <div>
                  <label
                    htmlFor="monolithic-support-toggle"
                    className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                  >
                    Otomatik Destek Direği Ekle (Yalnızca Monolitik Mod)
                  </label>
                  <p className="text-[11px] text-[#5C6166] mt-0.5">
                    Sarkma altlarına ince konik uçlu, baskı sonrası kolayca koparılabilen dikey destek sütunları yerleştirir.
                  </p>
                </div>
                <button
                  id="monolithic-support-toggle"
                  type="button"
                  role="switch"
                  aria-checked={includeAutoSupports}
                  aria-label="Otomatik Destek Direği Ekle"
                  onClick={() => onIncludeAutoSupportsToggle(!includeAutoSupports)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    includeAutoSupports ? 'bg-[#1D5FD6]' : 'bg-[#D0D0C8]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                      includeAutoSupports ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="text-xs text-[#5C6166]">
                Önerilen dilimleyici ayarları: <strong className="text-[#1E2022]">0.20 mm katman · %15–20 dolgu · 2 duvar</strong>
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
