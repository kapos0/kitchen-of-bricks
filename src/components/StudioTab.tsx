import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Crop,
  Grid2x2,
  ImagePlus,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { PRESET_TEMPLATES } from '../engine/presets';
import { SCALE_SPECS, STYLE_SPECS } from '../engine/types';
import type { BuiltModel, DesignStyle, ScalePreset } from '../engine/types';
import { LazyBrickViewport3D, type CameraPresetKey } from './LazyBrickViewport3D';
import { ImageCropModal } from './ImageCropModal';

interface StudioTabProps {
  model: BuiltModel;
  activePresetId: string | null;
  promptText: string;
  onPromptTextChange: (val: string) => void;
  uploadedImage: string | null;
  onUploadedImageChange: (dataUrl: string | null) => void;
  style: DesignStyle;
  onStyleChange: (style: DesignStyle) => void;
  scale: ScalePreset;
  onScaleChange: (scale: ScalePreset) => void;
  maxColors: number;
  onMaxColorsChange: (val: number) => void;
  hollowEnabled: boolean;
  onHollowToggle: (val: boolean) => void;
  sideLocksEnabled: boolean;
  onSideLocksToggle: (val: boolean) => void;
  isGenerating: boolean;
  aiAvailable?: boolean | null;
  errorMessage: string | null;
  infoMessage?: string | null;
  onClearError: () => void;
  onGenerateAi: (variation?: boolean) => void;
  onGenerateLocal3D: () => void;
  onCancelGenerate?: () => void;
  onConvertLocalImage: () => void;
  onSwitchDimension: (target: '3d' | '2d') => void;
  onSelectPreset: (presetId: string) => void;
}

const CAMERA_BUTTONS: Array<{ key: CameraPresetKey; label: string }> = [
  { key: 'iso', label: '3B Açılı' },
  { key: 'front', label: 'Ön' },
  { key: 'back', label: 'Arka' },
  { key: 'side', label: 'Yan' },
  { key: 'top', label: 'Üst' },
  { key: 'reset', label: 'Sıfırla' },
];

export const StudioTab: React.FC<StudioTabProps> = ({
  model,
  activePresetId,
  promptText,
  onPromptTextChange,
  uploadedImage,
  onUploadedImageChange,
  style,
  onStyleChange,
  scale,
  onScaleChange,
  maxColors,
  onMaxColorsChange,
  hollowEnabled,
  onHollowToggle,
  sideLocksEnabled,
  onSideLocksToggle,
  isGenerating,
  aiAvailable = null,
  errorMessage,
  infoMessage = null,
  onClearError,
  onGenerateAi,
  onGenerateLocal3D,
  onCancelGenerate,
  onConvertLocalImage,
  onSwitchDimension,
  onSelectPreset,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [isPresetsOpen, setIsPresetsOpen] = useState(false);
  const [presetCategory, setPresetCategory] = useState<string>('Tümü');
  const [visibleMaxLayer, setVisibleMaxLayer] = useState<number>(model.stats.layerCount - 1);
  const [cameraTrigger, setCameraTrigger] = useState<{
    preset: CameraPresetKey;
    nonce: number;
  } | null>(null);

  const presetCategories = [
    'Tümü',
    ...Array.from(new Set(PRESET_TEMPLATES.map((p) => p.category))),
  ];
  const filteredPresets =
    presetCategory === 'Tümü'
      ? PRESET_TEMPLATES
      : PRESET_TEMPLATES.filter((p) => p.category === presetCategory);
  const activePreset = PRESET_TEMPLATES.find((p) => p.id === activePresetId);

  const [uploadError, setUploadError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!isGenerating) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [isGenerating]);

  // Clamp visible layer if model height changes
  const maxLayerIdx = Math.max(0, model.stats.layerCount - 1);
  const effectiveVisibleLayer = Math.min(visibleMaxLayer, maxLayerIdx);

  // Sync cutaway slider to top cleanly via effect whenever a different model or height loads
  useEffect(() => {
    setVisibleMaxLayer(maxLayerIdx);
  }, [model.title, maxLayerIdx]);

  const handleFileChange = (file: File | null | undefined) => {
    if (!file) return;
    setUploadError(null);
    if (!file.type.startsWith('image/')) {
      setUploadError('Lütfen yalnızca PNG, JPG veya WEBP formatında bir görsel dosyası seçin.');
      return;
    }
    const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      setUploadError('Görsel dosyası 20 MB sınırını aşıyor. Lütfen daha küçük bir görsel seçin.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 768;
          const natW = img.naturalWidth || img.width || 1;
          const natH = img.naturalHeight || img.height || 1;
          const needsResize = natW > maxDim || natH > maxDim || rawDataUrl.length > 800_000;
          if (!needsResize) {
            onUploadedImageChange(rawDataUrl);
            onClearError();
            return;
          }
          const ratio = Math.min(1, maxDim / Math.max(natW, natH));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(16, Math.round(natW * ratio));
          canvas.height = Math.max(16, Math.round(natH * ratio));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            onUploadedImageChange(rawDataUrl);
            onClearError();
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          // Preserve transparency for PNG/WEBP when any translucent pixel exists; otherwise JPEG saves ~80% size
          let hasAlpha = false;
          if (file.type === 'image/png' || file.type === 'image/webp') {
            const sample = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            for (let i = 3; i < sample.length; i += 16) {
              if (sample[i] < 250) {
                hasAlpha = true;
                break;
              }
            }
          }
          const optimized = hasAlpha
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', 0.88);
          onUploadedImageChange(optimized);
          onClearError();
        } catch {
          onUploadedImageChange(rawDataUrl);
          onClearError();
        }
      };
      img.onerror = () => {
        setUploadError('Görsel okunamadı. Lütfen geçerli bir PNG, JPG veya WEBP dosyası deneyin.');
      };
      img.src = rawDataUrl;
    };
    reader.onerror = () => {
      setUploadError('Dosya okunurken bir hata oluştu.');
    };
    reader.readAsDataURL(file);
  };

  const triggerCamera = (preset: CameraPresetKey) => {
    setCameraTrigger((prev) => ({ preset, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  const hollowSavingsPct =
    model.stats.rawVoxelCount > 0
      ? Math.round((model.stats.hollowedSavedCount / model.stats.rawVoxelCount) * 100)
      : 0;

  return (
    <div className="flex flex-col lg:flex-row h-full min-h-0 overflow-hidden">
      {/* Left Design Workbench Sidebar */}
      <aside className="w-full lg:w-[356px] xl:w-[376px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E4E4DF] overflow-y-auto">
        <div className="p-5 space-y-6">
          {/* Prompt & Image Input */}
          <section className="space-y-3">
            <div>
              <label
                htmlFor="studio-prompt-input"
                className="block font-display text-sm font-semibold text-[#1E2022]"
              >
                Ne tasarlamak istersiniz?
              </label>
              <p className="text-xs text-[#5C6166] mt-0.5">
                Metin tarifi yazın, görsel yükleyin veya ikisini birlikte kullanın.
              </p>
            </div>

            <textarea
              id="studio-prompt-input"
              rows={3}
              value={promptText}
              onChange={(e) => {
                onPromptTextChange(e.target.value);
                if (errorMessage) onClearError();
              }}
              placeholder="Örn: Oturan turuncu kedi, Minecraft tavuğu, minik masaüstü robotu..."
              className="w-full rounded-lg border border-[#D8D8D2] bg-[#FAFAF8] px-3 py-2.5 text-sm text-[#1E2022] placeholder:text-[#8C9196] focus:outline-none focus:border-[#D9381E] focus:bg-white transition-colors resize-none"
            />

            {/* Image Upload & Crop */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                handleFileChange(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {!uploadedImage ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileChange(e.dataTransfer.files?.[0]);
                }}
                className="w-full flex items-center justify-center gap-2.5 px-3 py-3 rounded-lg border border-dashed border-[#CECEC7] bg-[#FAFAF8] hover:border-[#D9381E] hover:bg-[#FFF9F7] text-xs font-medium text-[#5C6166] hover:text-[#1E2022] transition-colors"
              >
                <ImagePlus className="w-4 h-4 text-[#D9381E] shrink-0" />
                <span>Görsel yükle (Fotoğraf, şeffaf PNG, 3/4 karakter)</span>
              </button>
            ) : (
              <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-2.5 space-y-2">
                <div className="flex items-center gap-3">
                  <img
                    src={uploadedImage}
                    alt="Yüklenen referans görsel"
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-md object-contain bg-[#EFEFEA] border border-[#E4E4DF] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#1E2022] truncate">
                      Referans görsel hazır
                    </p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <button
                        type="button"
                        onClick={() => setCropOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1E2022] bg-white border border-[#D8D8D2] rounded-md hover:border-[#1E2022] transition-colors whitespace-nowrap"
                      >
                        <Crop className="w-3 h-3" />
                        Kırp
                      </button>
                      <button
                        type="button"
                        onClick={() => onUploadedImageChange(null)}
                        aria-label="Görseli kaldır"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5C6166] hover:text-[#D9381E] rounded-md transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        Kaldır
                      </button>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onGenerateLocal3D}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1E2022] bg-white border border-[#D8D8D2] hover:border-[#1E2022] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Box className="w-3.5 h-3.5 text-[#D9381E]" />
                    Yerel 3B (AI&apos;sız)
                  </button>
                  <button
                    type="button"
                    onClick={onConvertLocalImage}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1E2022] bg-white border border-[#D8D8D2] hover:border-[#1E2022] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Grid2x2 className="w-3.5 h-3.5 text-[#1D5FD6]" />
                    2B Mozaik (AI&apos;sız)
                  </button>
                </div>
              </div>
            )}

            {uploadError && (
              <p role="alert" className="text-xs text-[#9E2412]">
                {uploadError}
              </p>
            )}
          </section>

          <hr className="border-[#ECECE7]" />

          {/* Design Style */}
          <section className="space-y-2.5">
            <span className="block font-display text-sm font-semibold text-[#1E2022]">
              Tasarım Stili
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(STYLE_SPECS) as DesignStyle[]).map((key) => {
                const active = style === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onStyleChange(key)}
                    aria-pressed={active}
                    className={`px-2.5 py-2 text-left rounded-lg border text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#1E2022] bg-[#1E2022] text-white'
                        : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#1E2022] hover:border-[#BCBCB4]'
                    }`}
                  >
                    <span className="block truncate">{STYLE_SPECS[key].label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Scale & Budget */}
          <section className="space-y-2">
            <span className="block font-display text-sm font-semibold text-[#1E2022]">
              Ölçek ve Parça Bütçesi
            </span>
            <div className="space-y-1.5">
              {(Object.keys(SCALE_SPECS) as ScalePreset[]).map((key) => {
                const active = scale === key;
                const spec = SCALE_SPECS[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onScaleChange(key)}
                    aria-pressed={active}
                    className={`w-full px-3 py-2 text-left rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#D9381E] bg-[#FFF8F6]'
                        : 'border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#BCBCB4]'
                    }`}
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-semibold text-[#1E2022] whitespace-nowrap">
                        {spec.label}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#5C6166] whitespace-nowrap">
                        {spec.rangeLabel}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Color Economy + Hollowing */}
          <section className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="color-economy-slider"
                  className="text-xs font-semibold text-[#1E2022]"
                >
                  Renk Ekonomisi (Filament Limiti)
                </label>
                <span className="text-xs font-mono tabular-nums font-semibold text-[#D9381E]">
                  {maxColors} renk
                </span>
              </div>
              <input
                id="color-economy-slider"
                type="range"
                min={4}
                max={12}
                step={1}
                value={maxColors}
                onChange={(e) => onMaxColorsChange(Number(e.target.value))}
                className="w-full h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#8C9196] font-mono">
                <span>4 (En ucuz)</span>
                <span>8 (Dengeli)</span>
                <span>12 (Detaylı)</span>
              </div>
            </div>

            {/* Smart Hollowing (3D only) & Side-Lock Toggle (both 3D overhangs and 2D color-separated mosaics) */}
            <div className="space-y-3.5 pt-1">
              {model.stats.layerCount > 1 && (
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <label
                      htmlFor="hollow-toggle"
                      className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                    >
                      İçi Boşalt (Ekonomik Kabuk)
                    </label>
                    <p className="text-[11px] text-[#5C6166] mt-0.5 leading-snug">
                      {hollowEnabled
                        ? hollowSavingsPct > 0
                          ? `İç dolgu boşaltıldı · %${hollowSavingsPct} daha az iç blok`
                          : 'İnce kabuk olduğu için ek iç boşaltma gerekmedi'
                        : 'Dolu gövde aktif (daha fazla filament harcar)'}
                    </p>
                  </div>
                  <button
                    id="hollow-toggle"
                    type="button"
                    role="switch"
                    aria-checked={hollowEnabled}
                    aria-label="İçi Boşalt Ekonomik Kabuk Modu"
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

              <div
                className={`flex items-start justify-between gap-3 ${
                  model.stats.layerCount > 1 ? 'pt-2.5 border-t border-[#F0F0EC]' : ''
                }`}
              >
                <div>
                  <label
                    htmlFor="sidelocks-toggle"
                    className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                  >
                    {model.stats.layerCount === 1
                      ? 'Yandan Geçmeli Kilit (2B Parça Birleştirici)'
                      : 'Yandan Geçmeli Kilit (Çıkıntı Tutucu)'}
                  </label>
                  <p
                    className="text-[11px] text-[#5C6166] mt-0.5 leading-snug"
                    data-testid="studio-sidelocks-summary"
                  >
                    {sideLocksEnabled
                      ? model.stats.layerCount === 1
                        ? model.stats.sideLockPairCount > 0
                          ? `${model.stats.sideLockPairCount} kırlangıç geçme · Her renk ayrı basılıp yandan kilitlenir`
                          : 'Aktif · Tek parçalı 2B model'
                        : model.stats.sideLockPairCount > 0
                          ? `${model.stats.sideLockPairCount} kırlangıç geçme · ${model.stats.sideLockedBrickCount} çıkıntı tuğlası sabitlendi`
                          : 'Aktif · Bu modelde ekstra yan kilit gerekmedi'
                      : model.stats.layerCount === 1
                        ? 'Kapalı · 2B renk parçaları birbirine kilitlenmez'
                        : 'Kapalı · Çıkıntı parçalarında yan geçme üretilmez'}
                  </p>
                </div>
                <button
                  id="sidelocks-toggle"
                  data-testid="studio-sidelocks-toggle"
                  type="button"
                  role="switch"
                  aria-checked={sideLocksEnabled}
                  aria-label="Yandan Geçmeli Kilit"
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
            </div>
          </section>

          {/* Error / Fallback Info Feedback */}
          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-[#D9381E]/35 bg-[#FFF5F3] px-3 py-2.5 text-xs text-[#9E2412]"
            >
              {errorMessage}
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="rounded-lg border border-[#D4B483] bg-[#FDF8EF] px-3 py-2.5 text-xs text-[#6E4F1D]"
            >
              {infoMessage}
            </div>
          )}

          {/* Primary AI + Local 3D Action Buttons */}
          <section className="space-y-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => onGenerateAi(false)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  3B Brick Model Tasarlanıyor...{elapsedSec > 0 ? ` (${elapsedSec} sn)` : ''}
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  AI ile 3B Model Üret
                </>
              )}
            </button>

            {aiAvailable === false && !isGenerating && (
              <p className="text-[11px] text-[#5C6166] text-center">
                AI anahtarı yapılandırılmadı — Yerel 3B ve 2B motorlar anında çevrimdışı çalışır.
              </p>
            )}

            {isGenerating && onCancelGenerate ? (
              <button
                type="button"
                onClick={onCancelGenerate}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-[#D9381E]/40 bg-[#FFF5F3] hover:bg-[#FFEAE6] text-[#9E2412] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                İptal Et
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={onGenerateLocal3D}
                  data-testid="studio-local-3d-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-[#FAFAF8] hover:border-[#1E2022] hover:bg-white disabled:opacity-50 text-[#1E2022] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Wand2 className="w-3.5 h-3.5 text-[#D9381E]" />
                  Yerel 3B (AI&apos;sız)
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onGenerateAi(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] disabled:opacity-50 text-[#1E2022] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Varyasyon
                </button>
              </div>
            )}
          </section>

          <hr className="border-[#ECECE7]" />

          {/* Ready-to-try 3D Presets (Collapsible, Closed by Default) */}
          <section className="space-y-2.5">
            <button
              type="button"
              aria-expanded={isPresetsOpen}
              aria-controls="studio-presets-panel"
              onClick={() => setIsPresetsOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#BCBCB4] hover:bg-white transition-colors cursor-pointer text-left"
            >
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display text-sm font-semibold text-[#1E2022] whitespace-nowrap">
                    Hazır 3B Örnek Modeller
                  </span>
                  <span className="text-xs font-mono tabular-nums text-[#5C6166]">
                    ({PRESET_TEMPLATES.length})
                  </span>
                </div>
                <p className="text-[11px] text-[#5C6166] mt-0.5 truncate">
                  {activePreset
                    ? `Seçili: ${activePreset.name}`
                    : 'Hemen denemek için açıp bir model seçin'}
                </p>
              </div>
              {isPresetsOpen ? (
                <ChevronDown className="w-4 h-4 text-[#5C6166] shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-[#5C6166] shrink-0" />
              )}
            </button>

            {isPresetsOpen && (
              <div id="studio-presets-panel" className="space-y-2.5 pt-0.5">
                {/* Category filter tabs */}
                <div
                  className="flex flex-wrap gap-1"
                  role="group"
                  aria-label="Hazır model kategorileri"
                >
                  {presetCategories.map((cat) => {
                    const activeCat = presetCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setPresetCategory(cat)}
                        aria-pressed={activeCat}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          activeCat
                            ? 'bg-[#1E2022] text-white'
                            : 'bg-[#F4F4F0] text-[#5C6166] hover:text-[#1E2022] hover:bg-[#E8E8E2]'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>

                {/* Preset model list */}
                <div className="max-h-[300px] overflow-y-auto pr-1 space-y-1.5">
                  {filteredPresets.map((preset) => {
                    const active = activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          onSelectPreset(preset.id);
                          setIsPresetsOpen(false);
                        }}
                        aria-pressed={active}
                        className={`w-full px-3 py-2 text-left rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1E2022] bg-[#F4F4F0]'
                            : 'border-[#E4E4DF] bg-white hover:border-[#BCBCB4]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#1E2022] truncate">
                            {preset.name}
                          </span>
                          <span className="flex items-center gap-1 shrink-0" aria-hidden="true">
                            {preset.swatchHexes.slice(0, 4).map((hex, idx) => (
                              <span
                                key={`${preset.id}-${hex}-${idx}`}
                                style={{ backgroundColor: hex }}
                                className="w-2.5 h-2.5 rounded-[2px] border border-black/15"
                              />
                            ))}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5C6166] mt-0.5 line-clamp-1">
                          {preset.tagline}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>
      </aside>

      {/* Main 3D Stage */}
      <main className="flex-1 flex flex-col min-w-0 min-h-[420px] bg-[#EFEFEA] relative">
        {/* Top Clean Unboxed Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 bg-white border-b border-[#E4E4DF]">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="font-display text-base font-semibold text-[#1E2022] truncate">
              {model.title}
            </h1>
            <div
              className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#EFEFEA] border border-[#E4E4DF] shrink-0"
              role="group"
              aria-label="Model boyut modu"
              data-testid="dimension-mode-switch"
            >
              <button
                type="button"
                aria-pressed={model.stats.layerCount > 1}
                onClick={() => onSwitchDimension('3d')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  model.stats.layerCount > 1
                    ? 'bg-white text-[#1E2022] shadow-xs'
                    : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <Box className="w-3 h-3 text-[#D9381E]" />
                3B Figür
              </button>
              <button
                type="button"
                aria-pressed={model.stats.layerCount <= 1}
                onClick={() => onSwitchDimension('2d')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  model.stats.layerCount <= 1
                    ? 'bg-white text-[#1E2022] shadow-xs'
                    : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                <Grid2x2 className="w-3 h-3 text-[#1D5FD6]" />
                2B Mozaik
              </button>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-2 text-xs text-[#5C6166] font-mono tabular-nums"
            data-testid="studio-summary-metrics"
          >
            <span>
              <strong className="text-[#1E2022] font-semibold">{model.stats.brickCount}</strong> tuğla
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-[#1E2022] font-semibold">{model.stats.layerCount}</strong> katman
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-[#1E2022] font-semibold">{model.stats.colorCount}</strong> renk
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-[#1E2022] font-semibold">
                ~{model.stats.estimatedGramsPla} g
              </strong>{' '}
              PLA
            </span>
            <span aria-hidden="true" className="hidden sm:inline">
              ·
            </span>
            <span className="hidden sm:inline">
              {model.stats.widthMm}×{model.stats.depthMm}×{model.stats.heightMm} mm
            </span>
          </div>
        </div>

        {/* 3D Canvas Container */}
        <div className="flex-1 relative min-h-0">
          <LazyBrickViewport3D
            model={model}
            mode="studio"
            visibleMaxLayer={effectiveVisibleLayer}
            cameraTrigger={cameraTrigger}
            testId="studio-viewport-3d"
          />
        </div>

        {/* Bottom Docked Camera + Layer Cutaway Controls (Solid surface, no backdrop-blur over WebGL) */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 bg-white border-t border-[#E4E4DF]">
          {/* Camera Shortcuts */}
          <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Kamera açıları">
            {CAMERA_BUTTONS.map((btn) => (
              <button
                key={btn.key}
                type="button"
                onClick={() => triggerCamera(btn.key)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#3D4145] bg-[#F4F4F0] hover:bg-[#E7E7E0] hover:text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
              >
                {btn.key === 'reset' && <RotateCcw className="w-3 h-3" />}
                {btn.label}
              </button>
            ))}
          </div>

          {/* Layer Cutaway Slider */}
          <div className="flex items-center gap-3 flex-1 min-w-[210px] max-w-sm">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#5C6166] whitespace-nowrap">
              <Layers className="w-3.5 h-3.5 text-[#D9381E]" />
              <label htmlFor="studio-layer-slider">Katman Kesiti</label>
            </div>
            <input
              id="studio-layer-slider"
              type="range"
              min={0}
              max={maxLayerIdx}
              step={1}
              disabled={maxLayerIdx === 0}
              value={effectiveVisibleLayer}
              onChange={(e) => setVisibleMaxLayer(Number(e.target.value))}
              className="flex-1 h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            />
            <span className="text-xs font-mono tabular-nums font-semibold text-[#1E2022] w-14 text-right">
              {effectiveVisibleLayer + 1} / {model.stats.layerCount}
            </span>
          </div>
        </div>
      </main>

      {cropOpen && uploadedImage && (
        <ImageCropModal
          imageDataUrl={uploadedImage}
          onApply={(cropped) => {
            onUploadedImageChange(cropped);
            setCropOpen(false);
          }}
          onClose={() => setCropOpen(false)}
        />
      )}
    </div>
  );
};
