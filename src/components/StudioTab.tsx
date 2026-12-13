import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Coffee,
  Crop,
  Download,
  FolderOpen,
  Grid2x2,
  ImagePlus,
  Layers,
  Leaf,
  Loader2,
  Minus,
  Orbit,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { PRESET_TEMPLATES } from '../engine/presets';
import { SCALE_SPECS, STYLE_SPECS } from '../engine/types';
import type { BuiltModel, DesignStyle, PrintProfile, ScalePreset } from '../engine/types';
import { CREATOR_INFO } from '../config/creator';
import { LazyBrickViewport3D, type CameraPresetKey } from './LazyBrickViewport3D';
import { ImageCropModal } from './ImageCropModal';
import { SupportModal } from './SupportModal';

interface StudioTabProps {
  model: BuiltModel;
  activePresetId: string | null;
  promptText: string;
  onPromptTextChange: (val: string) => void;
  uploadedImage: string | null;
  uploadedImageName?: string | null;
  onUploadedImageChange: (dataUrl: string | null, fileName?: string | null) => void;
  style: DesignStyle;
  onStyleChange: (style: DesignStyle) => void;
  scale: ScalePreset;
  onScaleChange: (scale: ScalePreset) => void;
  targetStuds: number;
  onTargetStudsChange: (val: number) => void;
  maxColors: number;
  onMaxColorsChange: (val: number) => void;
  hollowEnabled: boolean;
  onHollowToggle: (val: boolean) => void;
  sideLocksEnabled: boolean;
  onSideLocksToggle: (val: boolean) => void;
  printProfile: PrintProfile;
  onPrintProfileChange: (profile: PrintProfile) => void;
  isGenerating: boolean;
  aiAvailable?: boolean | null;
  errorMessage: string | null;
  infoMessage?: string | null;
  onClearError: () => void;
  onGenerateAi: (options?: { variation?: boolean; refineCurrent?: boolean }) => void;
  onGenerateLocal3D: (preferImage?: boolean) => void;
  onCancelGenerate?: () => void;
  onConvertLocalImage: () => void;
  onSwitchDimension: (target: '3d' | '2d') => void;
  onSelectPreset: (presetId: string) => void;
  buildAnimNonce?: number;
  onReplayBuildAnim?: () => void;
  lastSavedAt?: string | null;
  onExportProjectJson?: () => void;
  onImportProjectJson?: (file: File) => void;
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
  uploadedImageName = null,
  onUploadedImageChange,
  style,
  onStyleChange,
  scale,
  onScaleChange,
  targetStuds,
  onTargetStudsChange,
  maxColors,
  onMaxColorsChange,
  hollowEnabled,
  onHollowToggle,
  sideLocksEnabled,
  onSideLocksToggle,
  printProfile,
  onPrintProfileChange,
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
  buildAnimNonce = 0,
  onReplayBuildAnim,
  lastSavedAt = null,
  onExportProjectJson,
  onImportProjectJson,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const projectImportRef = useRef<HTMLInputElement | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [isPresetsOpen, setIsPresetsOpen] = useState(false);
  const [presetCategory, setPresetCategory] = useState<string>('Tümü');
  const [visibleMaxLayer, setVisibleMaxLayer] = useState<number>(model.stats.layerCount - 1);
  const [explodedView, setExplodedView] = useState(false);
  const [autoTurntable, setAutoTurntable] = useState(false);
  const [localAnimNonce, setLocalAnimNonce] = useState(0);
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

  const effectiveBuildAnimNonce = buildAnimNonce + localAnimNonce;
  const generatingStageLabel =
    elapsedSec < 3
      ? '3B geometri planlanıyor'
      : elapsedSec < 8
        ? 'Parçalar ve detaylar oluşturuluyor'
        : 'Bağlantı ve baskı kontrolü yapılıyor';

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
            onUploadedImageChange(rawDataUrl, file.name);
            onClearError();
            return;
          }
          const ratio = Math.min(1, maxDim / Math.max(natW, natH));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(16, Math.round(natW * ratio));
          canvas.height = Math.max(16, Math.round(natH * ratio));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            onUploadedImageChange(rawDataUrl, file.name);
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
          onUploadedImageChange(optimized, file.name);
          onClearError();
        } catch {
          onUploadedImageChange(rawDataUrl, file.name);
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

  const is2D = model.stats.layerCount <= 1;
  const minStuds = is2D ? 10 : 8;
  const maxStuds = is2D ? 36 : 28;
  const clampedStuds = Math.max(minStuds, Math.min(maxStuds, Math.round(targetStuds)));

  const activeSwatches = useMemo(() => {
    const map = new Map<string, { colorId: string; colorName: string; hex: string; bricks: number }>();
    for (const row of model.bom) {
      const existing = map.get(row.colorId);
      if (existing) {
        existing.bricks += row.count;
      } else {
        map.set(row.colorId, {
          colorId: row.colorId,
          colorName: row.colorName,
          hex: row.hex,
          bricks: row.count,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.bricks - a.bricks);
  }, [model.bom]);

  const hollowSavingsPct =
    model.stats.rawVoxelCount > 0
      ? Math.round((model.stats.hollowedSavedCount / model.stats.rawVoxelCount) * 100)
      : 0;

  return (
    <div className="flex flex-col lg:flex-row h-full min-h-0 overflow-hidden">
      {/* Left Design Workbench Sidebar */}
      <aside className="w-full lg:w-[364px] xl:w-[384px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E4E4DF] overflow-y-auto">
        <div className="p-5 space-y-5">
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
              disabled={isGenerating}
              value={promptText}
              onChange={(e) => {
                onPromptTextChange(e.target.value);
                if (errorMessage) onClearError();
              }}
              placeholder="Örn: Oturan turuncu kedi, Minecraft tavuğu, minik masaüstü robotu..."
              className="w-full rounded-lg border border-[#D8D8D2] bg-[#FAFAF8] px-3 py-2.5 text-sm text-[#1E2022] placeholder:text-[#8C9196] focus:outline-none focus:border-[#D9381E] focus:bg-white disabled:opacity-60 disabled:cursor-not-allowed transition-colors resize-none"
            />

            {/* Image Upload & Crop */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={isGenerating}
              className="hidden"
              onChange={(e) => {
                handleFileChange(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {!uploadedImage ? (
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (isGenerating) return;
                  handleFileChange(e.dataTransfer.files?.[0]);
                }}
                className="w-full flex items-center justify-center gap-2.5 px-3 py-3 rounded-lg border border-dashed border-[#CECEC7] bg-[#FAFAF8] hover:border-[#D9381E] hover:bg-[#FFF9F7] disabled:opacity-55 disabled:cursor-not-allowed text-xs font-medium text-[#5C6166] hover:text-[#1E2022] transition-colors cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 text-[#D9381E] shrink-0" />
                <span>Görsel yükle (Fotoğraf, şeffaf PNG, 3/4 karakter)</span>
              </button>
            ) : (
              <div className="rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-3 space-y-2.5">
                <div className="flex items-center gap-3">
                  <img
                    src={uploadedImage}
                    alt="Yüklenen referans görsel"
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-lg object-contain bg-[#EFEFEA] border border-[#E4E4DF] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#1E2022] truncate">
                      {uploadedImageName ? `${uploadedImageName}` : 'Referans görsel hazır'}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => setCropOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1E2022] bg-white border border-[#D8D8D2] rounded-md hover:border-[#1E2022] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Crop className="w-3 h-3" />
                        Kırp
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => onUploadedImageChange(null, null)}
                        aria-label="Görseli kaldır"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5C6166] hover:text-[#D9381E] disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap cursor-pointer"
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
                    disabled={isGenerating}
                    onClick={() => onGenerateLocal3D(true)}
                    data-testid="studio-image-local-3d-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1E2022] bg-white border border-[#D8D8D2] hover:border-[#1E2022] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Box className="w-3.5 h-3.5 text-[#D9381E]" />
                    Yerel 3B (AI&apos;sız)
                  </button>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={onConvertLocalImage}
                    data-testid="studio-image-local-2d-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1E2022] bg-white border border-[#D8D8D2] hover:border-[#1E2022] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer whitespace-nowrap"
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

          {/* Scale Presets + Fine Model Stud Resolution Control */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-semibold text-[#1E2022]">
                Model Boyutu (Stud Ayarı)
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#5C6166]">
                {model.stats.widthStuds}×{model.stats.depthStuds}×{model.stats.heightLayers} stud
              </span>
            </div>

            {/* Quick Scale Presets */}
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Hızlı ölçek ön ayarları">
              {(Object.keys(SCALE_SPECS) as ScalePreset[]).map((key) => {
                const active = scale === key;
                const shortLabel =
                  key === 'compact' ? 'Kompakt' : key === 'balanced' ? 'Dengeli' : 'Detaylı';
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => onScaleChange(key)}
                    aria-pressed={active}
                    title={SCALE_SPECS[key].rangeLabel}
                    className={`px-2 py-1.5 text-center rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                      active
                        ? 'border-[#D9381E] bg-[#FFF8F6] text-[#D9381E]'
                        : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#1E2022] hover:border-[#BCBCB4]'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Live Stud Count Slider with Steppers */}
            <div className="rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="studio-stud-slider"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E2022]"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#D9381E]" />
                  Hedef Stud Çözünürlüğü
                </label>
                <span className="text-xs font-mono tabular-nums font-bold text-[#D9381E]">
                  {clampedStuds} stud
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating || clampedStuds <= minStuds}
                  onClick={() => onTargetStudsChange(Math.max(minStuds, clampedStuds - 1))}
                  aria-label="Stud sayısını azalt"
                  className="w-7 h-7 rounded-md border border-[#D8D8D2] bg-white hover:border-[#1E2022] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center text-[#1E2022] transition-colors cursor-pointer shrink-0"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  id="studio-stud-slider"
                  data-testid="studio-stud-slider"
                  type="range"
                  min={minStuds}
                  max={maxStuds}
                  step={1}
                  disabled={isGenerating}
                  value={clampedStuds}
                  onChange={(e) => onTargetStudsChange(Number(e.target.value))}
                  className="flex-1 h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                />
                <button
                  type="button"
                  disabled={isGenerating || clampedStuds >= maxStuds}
                  onClick={() => onTargetStudsChange(Math.min(maxStuds, clampedStuds + 1))}
                  aria-label="Stud sayısını artır"
                  className="w-7 h-7 rounded-md border border-[#D8D8D2] bg-white hover:border-[#1E2022] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center text-[#1E2022] transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex justify-between text-[10px] text-[#8C9196] font-mono">
                <span>{minStuds} (Az filament)</span>
                <span>{Math.round((minStuds + maxStuds) / 2)} (Dengeli)</span>
                <span>{maxStuds} (Yüksek detay)</span>
              </div>
            </div>
          </section>

          {/* Filament Economy, Color Limit & Smart Geometry */}
          <section className="space-y-3.5 rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-3.5">
            {/* Print Profile (Eco vs Standard) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E2022]">
                  <Leaf className="w-3.5 h-3.5 text-[#2E8B47]" />
                  Filament Profili
                </span>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-[#2E8B47]">
                  ~{model.stats.estimatedGramsPla} g PLA
                </span>
              </div>
              <div
                className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#EAEAE4]"
                role="group"
                aria-label="Filament baskı profili"
              >
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onPrintProfileChange('eco')}
                  aria-pressed={printProfile === 'eco'}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                    printProfile === 'eco'
                      ? 'bg-white text-[#1B5A32] shadow-2xs'
                      : 'text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  Ekonomik (-%45 PLA)
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onPrintProfileChange('standard')}
                  aria-pressed={printProfile === 'standard'}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                    printProfile === 'standard'
                      ? 'bg-white text-[#1E2022] shadow-2xs'
                      : 'text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  Standart Profil
                </button>
              </div>
            </div>

            {/* Color Economy */}
            <div className="space-y-1.5 pt-2.5 border-t border-[#EAEAE4]">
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
                disabled={isGenerating}
                value={maxColors}
                onChange={(e) => onMaxColorsChange(Number(e.target.value))}
                className="w-full h-1.5 bg-[#E4E4DF] rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <div className="flex justify-between text-[10px] text-[#8C9196] font-mono">
                <span>4 (En ucuz)</span>
                <span>8 (Dengeli)</span>
                <span>12 (Detaylı)</span>
              </div>
            </div>

            {/* Smart Hollowing (3D only) & Conditional Side-Lock Toggle (shown ONLY when needed) */}
            {(model.stats.layerCount > 1 || model.stats.needsSideLocks) && (
              <div className="space-y-3 pt-2.5 border-t border-[#EAEAE4]">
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
                      disabled={isGenerating}
                      aria-checked={hollowEnabled}
                      aria-label="İçi Boşalt Ekonomik Kabuk Modu"
                      onClick={() => onHollowToggle(!hollowEnabled)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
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

                {model.stats.needsSideLocks && (
                  <div
                    className={`flex items-start justify-between gap-3 ${
                      model.stats.layerCount > 1 ? 'pt-2.5 border-t border-[#ECECE7]' : ''
                    }`}
                  >
                    <div>
                      <label
                        htmlFor="sidelocks-toggle"
                        className="block text-xs font-semibold text-[#1E2022] cursor-pointer"
                      >
                        Yandan Geçmeli Kilit (2B Parça Birleştirici)
                      </label>
                      <p
                        className="text-[11px] text-[#5C6166] mt-0.5 leading-snug"
                        data-testid="studio-sidelocks-summary"
                      >
                        {sideLocksEnabled
                          ? `${model.stats.sideLockPairCount} kırlangıç geçme · Her renk ayrı basılıp yandan kilitlenir`
                          : 'Kapalı · 2B renk parçaları birbirine kilitlenmez'}
                      </p>
                    </div>
                    <button
                      id="sidelocks-toggle"
                      data-testid="studio-sidelocks-toggle"
                      type="button"
                      role="switch"
                      disabled={isGenerating}
                      aria-checked={sideLocksEnabled}
                      aria-label="Yandan Geçmeli Kilit"
                      onClick={() => onSideLocksToggle(!sideLocksEnabled)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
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
              </div>
            )}
          </section>

          {/* Error / Fallback Info Feedback (Dismissible) */}
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded-lg border border-[#D9381E]/35 bg-[#FFF5F3] px-3 py-2.5 text-xs text-[#9E2412]"
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={onClearError}
                aria-label="Uyarıyı kapat"
                className="p-0.5 text-[#9E2412]/70 hover:text-[#9E2412] shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="flex items-start justify-between gap-2 rounded-lg border border-[#D4B483] bg-[#FDF8EF] px-3 py-2.5 text-xs text-[#6E4F1D]"
            >
              <span>{infoMessage}</span>
              <button
                type="button"
                onClick={onClearError}
                aria-label="Bilgiyi kapat"
                className="p-0.5 text-[#6E4F1D]/70 hover:text-[#6E4F1D] shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Compact Always-Visible Style Bar + 1-Click Primary AI + Local 3D Action Buttons */}
          <section className="space-y-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#5C6166]">Tasarım Stili</span>
                <span className="text-[11px] text-[#8C9196] truncate">{STYLE_SPECS[style].hint}</span>
              </div>
              <div
                className="grid grid-cols-4 gap-1"
                role="group"
                aria-label="3B tasarım stili"
              >
                {(Object.keys(STYLE_SPECS) as DesignStyle[]).map((key) => {
                  const active = style === key;
                  const shortName =
                    key === 'blockfig'
                      ? 'Küp Figür'
                      : key === 'voxel'
                        ? 'Voxel'
                        : key === 'chibi'
                          ? 'Chibi'
                          : 'Mini';
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => onStyleChange(key)}
                      aria-pressed={active}
                      title={STYLE_SPECS[key].hint}
                      className={`px-2 py-1.5 text-center rounded-md border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${
                        active
                          ? 'border-[#1E2022] bg-[#1E2022] text-white'
                          : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#1E2022] hover:border-[#BCBCB4]'
                      }`}
                    >
                      {shortName}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={isGenerating}
              onClick={() => onGenerateAi({ variation: false, refineCurrent: false })}
              data-testid="studio-ai-generate-btn"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] disabled:opacity-70 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {generatingStageLabel}...{elapsedSec > 0 ? ` (${elapsedSec} sn)` : ''}
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>AI ile 3B Model Üret</span>
                </>
              )}
            </button>

            {aiAvailable === false && !isGenerating && (
              <p className="text-[11px] text-[#5C6166] text-center">
                AI anahtarı yapılandırılmadı — Yerel 3B ve 2B motorlar anında çevrimdışı çalışır.
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => onGenerateLocal3D(false)}
                data-testid="studio-local-3d-btn"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-[#FAFAF8] hover:border-[#1E2022] hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed text-[#1E2022] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5 text-[#D9381E]" />
                Yerel 3B (AI&apos;sız)
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => onGenerateAi({ variation: true, refineCurrent: false })}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] disabled:opacity-45 disabled:cursor-not-allowed text-[#1E2022] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Varyasyon
              </button>
            </div>

            {promptText.trim().length > 0 && !isGenerating && (
              <button
                type="button"
                onClick={() => onGenerateAi({ variation: false, refineCurrent: true })}
                data-testid="studio-ai-refine-btn"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D9381E]/35 bg-[#FFF9F7] hover:bg-[#FFF0EC] text-[#9E2412] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Mevcut Modeli Tarife Göre AI ile Geliştir
              </button>
            )}

            {isGenerating && onCancelGenerate && (
              <button
                type="button"
                onClick={onCancelGenerate}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-[#D9381E]/40 bg-[#FFF5F3] hover:bg-[#FFEAE6] text-[#9E2412] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                İptal Et
              </button>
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
                        disabled={isGenerating}
                        onClick={() => {
                          onSelectPreset(preset.id);
                          setIsPresetsOpen(false);
                        }}
                        aria-pressed={active}
                        className={`w-full px-3 py-2 text-left rounded-lg border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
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

          {/* Project Save / Load (.brickkitchen.json) + Quiet Autosave Status */}
          {(onExportProjectJson || onImportProjectJson) && (
            <section className="pt-2 border-t border-[#ECECE7] space-y-2">
              <input
                ref={projectImportRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file && onImportProjectJson) {
                    onImportProjectJson(file);
                  }
                  e.target.value = '';
                }}
              />
              <div className="grid grid-cols-2 gap-1.5">
                {onExportProjectJson && (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={onExportProjectJson}
                    data-testid="studio-export-project-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] hover:bg-white text-[11px] font-semibold text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-[#5C6166]" />
                    Proje Kaydet
                  </button>
                )}
                {onImportProjectJson && (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => projectImportRef.current?.click()}
                    data-testid="studio-import-project-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] hover:bg-white text-[11px] font-semibold text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#5C6166]" />
                    Proje Aç (.json)
                  </button>
                )}
              </div>
              {lastSavedAt && (
                <p className="text-[10px] text-[#8C9196] text-center font-mono">
                  Tarayıcıya otomatik kaydedildi · {lastSavedAt}
                </p>
              )}
            </section>
          )}

          {/* Open-Source Creator Attribution & Coffee Support Strip */}
          <footer className="pt-2.5 border-t border-[#ECECE7] flex items-center justify-between gap-2">
            <a
              href={CREATOR_INFO.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 text-[10.5px] text-[#5C6166] hover:text-[#1E2022] transition-colors truncate"
              title={`${CREATOR_INFO.repoSlug} (${CREATOR_INFO.licenseShort})`}
            >
              <span className="font-semibold text-[#1E2022]">{CREATOR_INFO.authorName}</span>
              <span className="mx-1 text-[#BCBCB4]">·</span>
              <span className="font-mono">{CREATOR_INFO.licenseShort}</span>
            </a>
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              data-testid="studio-support-btn"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#FFF7D6] hover:bg-[#FFEDAA] border border-[#E8D58A] text-[#5C4400] text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Coffee className="w-3 h-3" />
              Destek Ol
            </button>
          </footer>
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
                disabled={isGenerating}
                aria-pressed={model.stats.layerCount > 1}
                onClick={() => onSwitchDimension('3d')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${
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
                disabled={isGenerating}
                aria-pressed={model.stats.layerCount <= 1}
                onClick={() => onSwitchDimension('2d')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${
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
            className="flex flex-wrap items-center gap-2.5 text-xs text-[#5C6166] font-mono tabular-nums"
            data-testid="studio-summary-metrics"
          >
            {/* Active Filament Color Swatches */}
            {activeSwatches.length > 0 && (
              <div
                className="hidden md:flex items-center gap-1 pr-1.5 border-r border-[#E4E4DF]"
                aria-label="Aktif filament renkleri"
              >
                {activeSwatches.slice(0, 8).map((swatch) => (
                  <span
                    key={swatch.colorId}
                    title={`${swatch.colorName} (${swatch.bricks} tuğla)`}
                    style={{ backgroundColor: swatch.hex }}
                    className="w-3 h-3 rounded-[3px] border border-black/15 shrink-0"
                  />
                ))}
                {activeSwatches.length > 8 && (
                  <span className="text-[10px] text-[#8C9196]">+{activeSwatches.length - 8}</span>
                )}
              </div>
            )}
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
            <span className="inline-flex items-center gap-1">
              <strong className="text-[#1B5A32] font-semibold">
                ~{model.stats.estimatedGramsPla} g
              </strong>
              <span>PLA</span>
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
          {isGenerating && (
            <div
              role="status"
              className="absolute top-3 left-3 z-10 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-[#E4E4DF] shadow-sm text-xs font-medium text-[#1E2022]"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D9381E]" />
              <span>
                AI tasarım hazırlanıyor{elapsedSec > 0 ? ` (${elapsedSec} sn)` : '...'}
              </span>
            </div>
          )}
          <LazyBrickViewport3D
            model={model}
            mode="studio"
            visibleMaxLayer={effectiveVisibleLayer}
            cameraTrigger={cameraTrigger}
            explodedFactor={explodedView ? 0.85 : 0}
            buildAnimNonce={effectiveBuildAnimNonce}
            autoTurntable={autoTurntable}
            testId="studio-viewport-3d"
          />
        </div>

        {/* Bottom Docked Camera + Animation + Layer Cutaway Controls (Solid surface, no backdrop-blur over WebGL) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-white border-t border-[#E4E4DF]">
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

            <span className="mx-1 text-[#DCDCD4]" aria-hidden="true">
              |
            </span>

            {/* 3D Animation Controls: Build Reveal, Exploded Layers, 360 Turntable */}
            {!is2D && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setVisibleMaxLayer(maxLayerIdx);
                    setLocalAnimNonce((n) => n + 1);
                    onReplayBuildAnim?.();
                  }}
                  title="Katman katman inşa animasyonunu oynat"
                  data-testid="studio-build-anim-btn"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#1E2022] bg-[#F4F4F0] hover:bg-[#E7E7E0] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3 h-3 text-[#D9381E]" />
                  İnşa Et
                </button>
                <button
                  type="button"
                  onClick={() => setExplodedView((v) => !v)}
                  aria-pressed={explodedView}
                  data-testid="studio-exploded-toggle"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    explodedView
                      ? 'bg-[#FFF5F3] text-[#D9381E] border border-[#D9381E]/40'
                      : 'text-[#3D4145] bg-[#F4F4F0] hover:bg-[#E7E7E0] hover:text-[#1E2022]'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  Katman Ayır
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setAutoTurntable((v) => !v)}
              aria-pressed={autoTurntable}
              data-testid="studio-turntable-toggle"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                autoTurntable
                  ? 'bg-[#1E2022] text-white'
                  : 'text-[#3D4145] bg-[#F4F4F0] hover:bg-[#E7E7E0] hover:text-[#1E2022]'
              }`}
            >
              <Orbit className="w-3 h-3" />
              360°
            </button>
          </div>

          {/* Layer Cutaway Slider */}
          <div className="flex items-center gap-3 flex-1 min-w-[200px] max-w-xs">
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
            onUploadedImageChange(cropped, uploadedImageName);
            setCropOpen(false);
          }}
          onClose={() => setCropOpen(false)}
        />
      )}

      <SupportModal open={supportOpen} onClose={() => setSupportOpen(false)} />
    </div>
  );
};
