import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { PRESET_MODELS, type PresetModel } from '../engine/presets';
import type {
  AiStyle,
  ImageQuantizeOptions,
  SupportReport,
} from '../engine/types';
import type { LoadedImageBuffer } from '../utils/browserImage';

interface StudioSidebarProps {
  activePresetId: string | null;
  onSelectPreset: (preset: PresetModel) => void;
  onUploadPhoto: (file: File) => void;
  uploadedPhoto: LoadedImageBuffer | null;
  aiEnhancedPhoto: LoadedImageBuffer | null;
  usingAiPhoto: boolean;
  aiLoading: boolean;
  aiError: string | null;
  selectedAiStyle: AiStyle | null;
  onRunAiEnhance: (style: AiStyle) => void;
  onCancelAiEnhance: () => void;
  onToggleAiSource: (useAi: boolean) => void;
  onRevertToOriginalPhoto: () => void;
  gridSize: number;
  onGridSizeChange: (size: number) => void;
  supportReport: SupportReport;
  autoSupportEnabled: boolean;
  onAutoSupportChange: (enabled: boolean) => void;
  highlightOverhangs: boolean;
  onHighlightOverhangsChange: (enabled: boolean) => void;
  quantizeOptions: ImageQuantizeOptions;
  onQuantizeOptionsChange: (next: ImageQuantizeOptions) => void;
  showStuds: boolean;
  onShowStudsChange: (show: boolean) => void;
  depthScale: number;
  onDepthScaleChange: (scale: number) => void;
}

const AI_STYLES: { id: AiStyle; label: string; desc: string }[] = [
  { id: 'minecraft_voxel', label: 'Minecraft Voxel', desc: 'Net bloklu sade renkler' },
  { id: 'lego_style', label: 'Lego Tarzı', desc: 'Parlak figür sadeliği' },
  { id: 'cute_voxel', label: 'Sevimli Voxel', desc: 'Yumuşak şirin oranlar' },
];

export default function StudioSidebar({
  activePresetId,
  onSelectPreset,
  onUploadPhoto,
  uploadedPhoto,
  aiEnhancedPhoto,
  usingAiPhoto,
  aiLoading,
  aiError,
  selectedAiStyle,
  onRunAiEnhance,
  onCancelAiEnhance,
  onToggleAiSource,
  onRevertToOriginalPhoto,
  gridSize,
  onGridSizeChange,
  supportReport,
  autoSupportEnabled,
  onAutoSupportChange,
  highlightOverhangs,
  onHighlightOverhangsChange,
  quantizeOptions,
  onQuantizeOptionsChange,
  showStuds,
  onShowStudsChange,
  depthScale,
  onDepthScaleChange,
}: StudioSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const isMonolithicMode = !showStuds;

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto rounded-xl border border-[#E4E4E0] bg-white lg:w-[348px] shrink-0">
      <div className="divide-y divide-[#EFEFEA] p-5">
        {/* STEP 1: Görsel Yükle / Hazır Örnek */}
        <section className="pb-5">
          <h2 className="font-display text-sm font-semibold text-[#18181B]">
            1. Görsel Yükle veya Örnek Seç
          </h2>
          <p className="mt-1 text-xs text-[#57534E]">
            Fotoğrafınızın arka planı otomatik temizlenir ve temiz renklere eşlenir.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            data-testid="photo-upload-input"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadPhoto(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#D94826] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C13D1E] transition-colors"
          >
            <Upload className="h-4 w-4" />
            <span>Fotoğraf Yükle (PNG / JPG / WEBP)</span>
          </button>

          {/* Starter Presets */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            {PRESET_MODELS.map((preset) => {
              const active = activePresetId === preset.id && !uploadedPhoto;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset)}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                    active
                      ? 'border-[#18181B] bg-[#18181B] text-white'
                      : 'border-[#E4E4E0] bg-[#FAF9F6] text-[#18181B] hover:border-[#CFCFC7]'
                  }`}
                >
                  <p className="truncate text-xs font-semibold">{preset.name}</p>
                  <p
                    className={`mt-0.5 truncate text-[11px] ${
                      active ? 'text-white/75' : 'text-[#57534E]'
                    }`}
                  >
                    {preset.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* GEMINI AI ENHANCEMENT — Strictly visible ONLY after user uploads their own photo */}
        {uploadedPhoto && (
          <section className="py-5" data-testid="ai-enhance-section">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-[#D94826]" />
                <h2 className="font-display text-sm font-semibold text-[#18181B]">
                  AI Görsel İyileştirme
                </h2>
              </div>
              {aiEnhancedPhoto && (
                <button
                  type="button"
                  onClick={onRevertToOriginalPhoto}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#57534E] hover:text-[#18181B]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Orijinale Dön</span>
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-[#57534E]">
              Karmaşık fotoğrafı daha az renkli ve bloğa uygun hale getirin.
            </p>

            {/* Style Buttons */}
            <div className="mt-3 flex flex-col gap-1.5">
              {AI_STYLES.map((st) => {
                const isSelected = selectedAiStyle === st.id && usingAiPhoto;
                return (
                  <button
                    key={st.id}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => onRunAiEnhance(st.id)}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors disabled:opacity-55 ${
                      isSelected
                        ? 'border-[#D94826] bg-[#D94826]/8 text-[#18181B]'
                        : 'border-[#E4E4E0] hover:bg-[#F6F6F3]'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-semibold text-[#18181B]">{st.label}</p>
                      <p className="text-[11px] text-[#57534E]">{st.desc}</p>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-[#57534E]" />
                  </button>
                );
              })}
            </div>

            {/* Loading + Cancel State */}
            {aiLoading && (
              <div className="mt-3 flex items-center justify-between rounded-lg border border-[#E4E4E0] bg-[#F6F6F3] px-3 py-2.5">
                <div className="flex items-center gap-2 text-xs text-[#18181B]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#D94826]" />
                  <span>Gemini ile sadeleştiriliyor...</span>
                </div>
                <button
                  type="button"
                  onClick={onCancelAiEnhance}
                  className="inline-flex items-center gap-1 rounded-md border border-[#D4D4CE] bg-white px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F4F4F0]"
                >
                  <X className="h-3 w-3" />
                  <span>İptal</span>
                </button>
              </div>
            )}

            {/* Error State */}
            {aiError && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{aiError}</span>
              </div>
            )}

            {/* Side-by-Side Original vs AI Comparison */}
            {aiEnhancedPhoto && !aiLoading && (
              <div className="mt-3.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleAiSource(false)}
                    className={`overflow-hidden rounded-lg border p-1.5 text-left transition-colors ${
                      !usingAiPhoto ? 'border-[#18181B] bg-[#F6F6F3]' : 'border-[#E4E4E0]'
                    }`}
                  >
                    <img
                      src={uploadedPhoto.dataUrl}
                      alt="Yüklenen orijinal fotoğraf"
                      referrerPolicy="no-referrer"
                      className="aspect-square w-full rounded object-cover bg-[#F4F4F0]"
                    />
                    <p className="mt-1.5 text-center text-[11px] font-medium text-[#18181B]">
                      Orijinal
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleAiSource(true)}
                    className={`overflow-hidden rounded-lg border p-1.5 text-left transition-colors ${
                      usingAiPhoto ? 'border-[#D94826] bg-[#D94826]/5' : 'border-[#E4E4E0]'
                    }`}
                  >
                    <img
                      src={aiEnhancedPhoto.dataUrl}
                      alt="AI ile iyileştirilmiş çizim"
                      referrerPolicy="no-referrer"
                      className="aspect-square w-full rounded object-cover bg-[#F4F4F0]"
                    />
                    <p className="mt-1.5 text-center text-[11px] font-medium text-[#18181B]">
                      AI Çizimi
                    </p>
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* STEP 2: Model Boyutu */}
        <section className="py-5">
          <h2 className="font-display text-sm font-semibold text-[#18181B]">
            2. Model Boyutu
          </h2>
          <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-lg bg-[#F4F4F0] p-1" role="group" aria-label="Model boyutu">
            {[
              { size: 16, label: 'Küçük (16)' },
              { size: 24, label: 'Orta (24)' },
              { size: 32, label: 'Büyük (32)' },
            ].map((opt) => (
              <button
                key={opt.size}
                type="button"
                onClick={() => onGridSizeChange(opt.size)}
                className={`rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  gridSize === opt.size
                    ? 'bg-white text-[#18181B] shadow-xs'
                    : 'text-[#57534E] hover:text-[#18181B]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* STEP 3: Baskı / Görünüm Türü */}
        <section className="py-5">
          <h2 className="font-display text-sm font-semibold text-[#18181B]">
            3. Baskı Türü
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg bg-[#F4F4F0] p-1" role="group" aria-label="Baskı türü">
            <button
              type="button"
              onClick={() => onShowStudsChange(true)}
              className={`rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                showStuds
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              Parçalı Brick
            </button>
            <button
              type="button"
              onClick={() => onShowStudsChange(false)}
              className={`rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                !showStuds
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              Tek Parça
            </button>
          </div>
          <p className="mt-2 text-[11px] text-[#57534E]">
            {showStuds
              ? 'Tuğlalar tablalarda düz basılıp elde birleştirilir.'
              : 'Model tek parça halinde basılır; havada kalan kısımlar için destek ekleyebilirsiniz.'}
          </p>
        </section>

        {/* Structural Support / Overhang Check — Strictly for Tek Parça (Monolithic) mode */}
        {isMonolithicMode && (
          <section className="py-5" data-testid="monolithic-support-section">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                {supportReport.hasIssues && !autoSupportEnabled ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                )}
                <div>
                  <p className="text-xs font-semibold text-[#18181B]">
                    {autoSupportEnabled
                      ? 'Tek Parça Desteği Aktif'
                      : supportReport.hasIssues
                        ? `${supportReport.unsupportedBrickIds.length} Havada Kalan Kısım Tespit Edildi`
                        : 'Tek Parça Baskıya Uygun'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#57534E]">
                    {autoSupportEnabled
                      ? 'Havada kalan kısımlar alt tablaya destek kolonlarıyla bağlandı.'
                      : supportReport.hasIssues
                        ? 'Tek parça STL baskısında sarkmayı önlemek için destek ekleyebilirsiniz.'
                        : 'Baskı sırasında havada kalan kısım bulunmuyor.'}
                  </p>
                </div>
              </div>
            </div>

            {(supportReport.hasIssues || autoSupportEnabled) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onAutoSupportChange(!autoSupportEnabled)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    autoSupportEnabled
                      ? 'bg-[#18181B] text-white'
                      : 'border border-[#D94826] bg-[#D94826]/8 text-[#D94826] hover:bg-[#D94826]/15'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{autoSupportEnabled ? 'Desteği Kaldır' : 'Havada Kalanları Destekle'}</span>
                </button>

                {!autoSupportEnabled && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#57534E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highlightOverhangs}
                      onChange={(e) => onHighlightOverhangsChange(e.target.checked)}
                      className="rounded border-[#D4D4CE] accent-[#D94826]"
                    />
                    <span>Vurgula</span>
                  </label>
                )}
              </div>
            )}
          </section>
        )}

        {/* COLLAPSIBLE ADVANCED SETTINGS (Closed by default!) */}
        <section className="pt-4">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((v) => !v)}
            className="flex w-full items-center justify-between py-1 text-left text-xs font-semibold text-[#57534E] hover:text-[#18181B]"
          >
            <span>Gelişmiş Ayarlar</span>
            {advancedOpen ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>

          {advancedOpen && (
            <div className="mt-4 space-y-4">
              {/* Depth Fullness */}
              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="depth-slider" className="font-medium text-[#18181B]">
                    Hacim Derinliği
                  </label>
                  <span className="font-mono text-[#57534E] tabular-nums">
                    {Math.round(depthScale * 100)}%
                  </span>
                </div>
                <input
                  id="depth-slider"
                  type="range"
                  min={0.6}
                  max={1.5}
                  step={0.1}
                  value={depthScale}
                  onChange={(e) => onDepthScaleChange(Number(e.target.value))}
                  className="studio-slider mt-2 w-full"
                />
              </div>

              {/* Auto Background Removal */}
              <div className="flex items-center justify-between">
                <label htmlFor="bg-remove-chk" className="text-xs font-medium text-[#18181B]">
                  Arka Planı Otomatik Temizle
                </label>
                <input
                  id="bg-remove-chk"
                  type="checkbox"
                  checked={quantizeOptions.removeBackground}
                  onChange={(e) =>
                    onQuantizeOptionsChange({
                      ...quantizeOptions,
                      removeBackground: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-[#D94826]"
                />
              </div>

              {/* Background Tolerance */}
              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="bg-tol-slider" className="font-medium text-[#18181B]">
                    Arka Plan Hassasiyeti
                  </label>
                  <span className="font-mono text-[#57534E] tabular-nums">
                    {quantizeOptions.bgTolerance}
                  </span>
                </div>
                <input
                  id="bg-tol-slider"
                  type="range"
                  min={10}
                  max={45}
                  step={1}
                  value={quantizeOptions.bgTolerance}
                  onChange={(e) =>
                    onQuantizeOptionsChange({
                      ...quantizeOptions,
                      bgTolerance: Number(e.target.value),
                    })
                  }
                  className="studio-slider mt-2 w-full"
                />
              </div>

              {/* Max Colors */}
              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="max-colors-slider" className="font-medium text-[#18181B]">
                    Maksimum Renk Sayısı
                  </label>
                  <span className="font-mono text-[#57534E] tabular-nums">
                    {quantizeOptions.maxColors}
                  </span>
                </div>
                <input
                  id="max-colors-slider"
                  type="range"
                  min={4}
                  max={16}
                  step={1}
                  value={quantizeOptions.maxColors}
                  onChange={(e) =>
                    onQuantizeOptionsChange({
                      ...quantizeOptions,
                      maxColors: Number(e.target.value),
                    })
                  }
                  className="studio-slider mt-2 w-full"
                />
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
