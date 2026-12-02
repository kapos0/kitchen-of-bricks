import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Printer,
  Trash2,
  Upload,
} from 'lucide-react';
import { parseStlBuffer } from '../engine/stlEngine';
import { PRINTER_PRESETS } from '../engine/types';
import type { BuiltModel, ExternalStlAnalysis, PrinterPreset } from '../engine/types';
import { BrickViewport3D } from './BrickViewport3D';

interface PrinterPreviewTabProps {
  model: BuiltModel;
}

function formatDurationTurkish(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const mins = Math.round(totalMinutes % 60);
  if (hours <= 0) return `${mins} dk`;
  if (mins === 0) return `${hours} sa`;
  return `${hours} sa ${mins} dk`;
}

export const PrinterPreviewTab: React.FC<PrinterPreviewTabProps> = ({ model }) => {
  const [selectedPrinterId, setSelectedPrinterId] = useState<string>(PRINTER_PRESETS[0].id);
  const [customInputs, setCustomInputs] = useState({ widthMm: '200', depthMm: '200', heightMm: '200' });
  const [plaPriceInput, setPlaPriceInput] = useState<string>('850');
  const [externalStl, setExternalStl] = useState<ExternalStlAnalysis | null>(null);
  const [sourceMode, setSourceMode] = useState<'model' | 'external'>('model');
  const [stlError, setStlError] = useState<string | null>(null);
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

  const activeMetrics = showingExternal
    ? {
        title: externalStl.fileName,
        widthMm: externalStl.sizeXMm,
        depthMm: externalStl.sizeYMm,
        heightMm: externalStl.sizeZMm,
        volumeCm3: externalStl.volumeCm3,
        gramsPla: externalStl.estimatedGramsPla,
        printMinutes: externalStl.estimatedPrintMinutes,
        costTry: Number(((externalStl.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1)),
      }
    : {
        title: model.title,
        widthMm: model.stats.widthMm,
        depthMm: model.stats.depthMm,
        heightMm: model.stats.heightMm,
        volumeCm3: model.stats.estimatedVolumeCm3,
        gramsPla: model.stats.estimatedGramsPla,
        printMinutes: model.stats.estimatedPrintMinutes,
        costTry: Number(((model.stats.estimatedGramsPla / 1000) * plaPricePerKg).toFixed(1)),
      };

  const fitsWidth = activeMetrics.widthMm <= activePrinter.widthMm;
  const fitsDepth = activeMetrics.depthMm <= activePrinter.depthMm;
  const fitsHeight = activeMetrics.heightMm <= activePrinter.heightMm;
  const fitsAll = fitsWidth && fitsDepth && fitsHeight;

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
      {/* Left Panel: Printer Selection, Fit Analysis, Cost & External STL Upload */}
      <aside className="w-full lg:w-[390px] xl:w-[410px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E4E4DF] overflow-y-auto">
        <div className="p-5 space-y-6">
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

          <hr className="border-[#ECECE7]" />

          {/* Fit Status Banner (Icon + Text, never color alone) */}
          <section
            className={`rounded-xl border p-3.5 flex items-start gap-2.5 ${
              fitsAll
                ? 'border-[#2E8B47]/35 bg-[#F3FAF5] text-[#1B5A32]'
                : 'border-[#D9381E]/40 bg-[#FFF5F3] text-[#9E2412]'
            }`}
            data-testid="printer-fit-status"
          >
            {fitsAll ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div className="text-xs">
              <p className="font-semibold">
                {fitsAll
                  ? `Model ${activePrinter.name} tablasına rahatça sığıyor`
                  : `Uyarı: Model ${activePrinter.name} baskı hacmini aşıyor`}
              </p>
              <p className="opacity-85 mt-0.5 font-mono tabular-nums">
                Model: {activeMetrics.widthMm}×{activeMetrics.depthMm}×{activeMetrics.heightMm} mm ·
                Tabla: {activePrinter.widthMm}×{activePrinter.depthMm}×{activePrinter.heightMm} mm
              </p>
            </div>
          </section>

          {/* Physical Dimensions & Filament Cost Analysis */}
          <section className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#1E2022]">
              Ölçü ve Maliyet Analizi
            </h3>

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
                <span className="block text-[11px] text-[#5C6166]">Tahmini Filament Maliyeti</span>
                <span className="block text-lg font-mono tabular-nums font-bold text-[#D9381E] mt-0.5">
                  ~{activeMetrics.costTry.toFixed(1)} ₺
                </span>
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
          <div>
            <h1 className="font-display text-base font-semibold text-[#1E2022]">
              {activePrinter.name} — 3B Tabla Önizleme
            </h1>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#5C6166]">
            {activeMetrics.title} · {activeMetrics.widthMm}×{activeMetrics.depthMm}×{activeMetrics.heightMm} mm
          </div>
        </div>

        <div className="flex-1 min-h-0">
          <BrickViewport3D
            model={model}
            mode="printer"
            printer={activePrinter}
            externalStl={externalStl}
            showExternalStl={showingExternal}
            testId="printer-viewport-3d"
          />
        </div>
      </main>
    </div>
  );
};
