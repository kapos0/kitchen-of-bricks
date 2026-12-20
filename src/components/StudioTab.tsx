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
import { useI18n } from '../i18n/i18n';
import {
  getLocalizedCategory,
  PRESET_EN_META,
  SCALE_EN_SPECS,
  SCALE_TR_SHORT,
  STYLE_EN_SPECS,
  STYLE_TR_SHORT,
} from '../i18n/catalog';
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

const CAMERA_BUTTONS: Array<{ key: CameraPresetKey; tr: string; en: string }> = [
  { key: 'iso', tr: '3B Açılı', en: '3D Iso' },
  { key: 'front', tr: 'Ön', en: 'Front' },
  { key: 'back', tr: 'Arka', en: 'Back' },
  { key: 'side', tr: 'Yan', en: 'Side' },
  { key: 'top', tr: 'Üst', en: 'Top' },
  { key: 'reset', tr: 'Sıfırla', en: 'Reset' },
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
  const { lang, tx } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const projectImportRef = useRef<HTMLInputElement | null>(null);
  const uploadSeqRef = useRef<number>(0);
  const [cropOpen, setCropOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [isPresetsOpen, setIsPresetsOpen] = useState(false);
  const [presetCategory, setPresetCategory] = useState<string>('__all__');
  const [visibleMaxLayer, setVisibleMaxLayer] = useState<number>(model.stats.layerCount - 1);
  const [explodedView, setExplodedView] = useState(false);
  const [autoTurntable, setAutoTurntable] = useState(false);
  const [cameraTrigger, setCameraTrigger] = useState<{
    preset: CameraPresetKey;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      uploadSeqRef.current += 1;
    };
  }, []);

  const presetCategories = [
    '__all__',
    ...Array.from(new Set(PRESET_TEMPLATES.map((p) => p.category))),
  ];
  const filteredPresets =
    presetCategory === '__all__'
      ? PRESET_TEMPLATES
      : PRESET_TEMPLATES.filter((p) => p.category === presetCategory);
  const activePreset = PRESET_TEMPLATES.find((p) => p.id === activePresetId);
  const activePresetDisplayName = activePreset
    ? lang === 'en' && Object.prototype.hasOwnProperty.call(PRESET_EN_META, activePreset.id)
      ? PRESET_EN_META[activePreset.id].name
      : activePreset.name
    : null;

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

  const effectiveBuildAnimNonce = buildAnimNonce;
  const generatingStageLabel =
    elapsedSec < 3
      ? tx('3B geometri planlanıyor', 'Planning 3D geometry')
      : elapsedSec < 8
        ? tx('Parçalar ve detaylar oluşturuluyor', 'Building parts & details')
        : tx('Bağlantı ve baskı kontrolü yapılıyor', 'Checking grounding & printability');

  // Clamp visible layer if model height changes
  const maxLayerIdx = Math.max(0, model.stats.layerCount - 1);
  const effectiveVisibleLayer = Math.min(visibleMaxLayer, maxLayerIdx);

  // Sync cutaway slider to top cleanly whenever structural height or dimensions change (not on TR/EN title change)
  useEffect(() => {
    setVisibleMaxLayer(maxLayerIdx);
  }, [model.stats.widthStuds, model.stats.depthStuds, maxLayerIdx]);

  const handleFileChange = (file: File | null | undefined) => {
    if (!file) return;
    setUploadError(null);
    const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
      setUploadError(
        tx(
          'Lütfen yalnızca PNG, JPG veya WEBP formatında bir görsel dosyası seçin.',
          'Please select a PNG, JPG, or WEBP image file.',
        ),
      );
      return;
    }
    const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      setUploadError(
        tx(
          'Görsel dosyası 20 MB sınırını aşıyor. Lütfen daha küçük bir görsel seçin.',
          'Image file exceeds the 20 MB limit. Please choose a smaller image.',
        ),
      );
      return;
    }
    const reqSeq = ++uploadSeqRef.current;
    const reader = new FileReader();
    reader.onload = () => {
      if (uploadSeqRef.current !== reqSeq) return;
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        if (uploadSeqRef.current !== reqSeq) return;
        try {
          const maxDim = 1024;
          const natW = img.naturalWidth || img.width || 1;
          const natH = img.naturalHeight || img.height || 1;
          const needsResize = natW > maxDim || natH > maxDim || rawDataUrl.length > 1_200_000;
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
            if (rawDataUrl.length > 8 * 1024 * 1024) {
              setUploadError(
                tx(
                  'Görsel küçültülemedi ve boyutu çok büyük. Lütfen daha küçük bir PNG, JPG veya WEBP seçin.',
                  'Could not resize image and it is too large. Please pick a smaller PNG, JPG, or WEBP file.',
                ),
              );
              return;
            }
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
          if (rawDataUrl.length > 8 * 1024 * 1024) {
            setUploadError(
              tx(
                'Görsel işlenemedi ve boyutu çok büyük. Lütfen daha küçük bir dosya deneyin.',
                'Failed to process image and it is too large. Please try a smaller file.',
              ),
            );
            return;
          }
          onUploadedImageChange(rawDataUrl, file.name);
          onClearError();
        }
      };
      img.onerror = () => {
        if (uploadSeqRef.current !== reqSeq) return;
        setUploadError(
          tx(
            'Görsel okunamadı. Lütfen geçerli bir PNG, JPG veya WEBP dosyası deneyin.',
            'Could not read image. Please try a valid PNG, JPG, or WEBP file.',
          ),
        );
      };
      img.src = rawDataUrl;
    };
    reader.onerror = () => {
      if (uploadSeqRef.current !== reqSeq) return;
      setUploadError(tx('Dosya okunurken bir hata oluştu.', 'Failed to read file.'));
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
    <div className="flex flex-col lg:flex-row lg:h-full lg:min-h-0 lg:overflow-hidden">
      {/* Left Design Workbench Sidebar (below 3D stage on mobile for instant visual feedback) */}
      <aside className="order-2 lg:order-1 w-full lg:w-[364px] xl:w-[384px] lg:shrink-0 bg-white border-t lg:border-t-0 lg:border-r border-[#E4E4DF] lg:overflow-y-auto">
        <div className="p-4 sm:p-5 space-y-5">
          {/* Prompt & Image Input */}
          <section className="space-y-3">
            <div>
              <label
                htmlFor="studio-prompt-input"
                className="block font-display text-sm font-semibold text-[#1E2022]"
              >
                {tx('Ne tasarlamak istersiniz?', 'What would you like to build?')}
              </label>
              <p className="text-xs text-[#5C6166] mt-0.5">
                {tx(
                  'Metin tarifi yazın, görsel yükleyin veya ikisini birlikte kullanın.',
                  'Write a prompt, upload a photo/PNG, or combine both.',
                )}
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
              placeholder={tx(
                'Örn: Oturan turuncu kedi, Minecraft tavuğu, minik masaüstü robotu...',
                'e.g. Sitting orange cat, birthday cake, retro camera, mini desktop robot...',
              )}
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
                <span>
                  {tx(
                    'Görsel yükle (Fotoğraf, şeffaf PNG, 3/4 karakter)',
                    'Upload image (Photo, transparent PNG, character art)',
                  )}
                </span>
              </button>
            ) : (
              <div className="rounded-xl border border-[#E4E4DF] bg-[#FAFAF8] p-3 space-y-2.5">
                <div className="flex items-center gap-3">
                  <img
                    src={uploadedImage}
                    alt={tx('Yüklenen referans görsel', 'Uploaded reference image')}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-lg object-contain bg-[#EFEFEA] border border-[#E4E4DF] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#1E2022] truncate">
                      {uploadedImageName
                        ? `${uploadedImageName}`
                        : tx('Referans görsel hazır', 'Reference image ready')}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => setCropOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1E2022] bg-white border border-[#D8D8D2] rounded-md hover:border-[#1E2022] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Crop className="w-3 h-3" />
                        {tx('Kırp', 'Crop')}
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => onUploadedImageChange(null, null)}
                        aria-label={tx('Görseli kaldır', 'Remove image')}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5C6166] hover:text-[#D9381E] disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        {tx('Kaldır', 'Remove')}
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
                    {tx("Yerel 3B (AI'sız)", 'Local 3D (Offline)')}
                  </button>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={onConvertLocalImage}
                    data-testid="studio-image-local-2d-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1E2022] bg-white border border-[#D8D8D2] hover:border-[#1E2022] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Grid2x2 className="w-3.5 h-3.5 text-[#1D5FD6]" />
                    {tx("2B Mozaik (AI'sız)", '2D Mosaic (Offline)')}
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
                {tx('Model Boyutu (Stud Ayarı)', 'Model Size (Studs)')}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#5C6166]">
                {model.stats.widthStuds}×{model.stats.depthStuds}×{model.stats.heightLayers}{' '}
                {tx('stud', 'studs')}
              </span>
            </div>

            {/* Quick Scale Presets */}
            <div
              className="grid grid-cols-3 gap-1.5"
              role="group"
              aria-label={tx('Hızlı ölçek ön ayarları', 'Quick scale presets')}
            >
              {(Object.keys(SCALE_SPECS) as ScalePreset[]).map((key) => {
                const active = scale === key;
                const shortLabel = lang === 'en' ? SCALE_EN_SPECS[key].shortLabel : SCALE_TR_SHORT[key];
                const rangeTitle =
                  lang === 'en' ? SCALE_EN_SPECS[key].rangeLabel : SCALE_SPECS[key].rangeLabel;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => onScaleChange(key)}
                    aria-pressed={active}
                    title={rangeTitle}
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
                  {tx('Hedef Stud Çözünürlüğü', 'Target Stud Resolution')}
                </label>
                <span className="text-xs font-mono tabular-nums font-bold text-[#D9381E]">
                  {clampedStuds} {tx('stud', 'studs')}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating || clampedStuds <= minStuds}
                  onClick={() => onTargetStudsChange(Math.max(minStuds, clampedStuds - 1))}
                  aria-label={tx('Stud sayısını azalt', 'Decrease stud count')}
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
                  aria-label={tx('Stud sayısını artır', 'Increase stud count')}
                  className="w-7 h-7 rounded-md border border-[#D8D8D2] bg-white hover:border-[#1E2022] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center text-[#1E2022] transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex justify-between text-[10px] text-[#8C9196] font-mono">
                <span>
                  {minStuds} ({tx('Az filament', 'Low PLA')})
                </span>
                <span>
                  {Math.round((minStuds + maxStuds) / 2)} ({tx('Dengeli', 'Balanced')})
                </span>
                <span>
                  {maxStuds} ({tx('Yüksek detay', 'High detail')})
                </span>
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
                  {tx('Filament Profili', 'Filament Profile')}
                </span>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-[#2E8B47]">
                  ~{model.stats.estimatedGramsPla} g PLA
                </span>
              </div>
              <div
                className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#EAEAE4]"
                role="group"
                aria-label={tx('Filament baskı profili', 'Filament print profile')}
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
                  {tx('Ekonomik (-%45 PLA)', 'Eco (-45% PLA)')}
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
                  {tx('Standart Profil', 'Standard Profile')}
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
                  {tx('Renk Ekonomisi (Filament Limiti)', 'Color Economy (Spool Limit)')}
                </label>
                <span className="text-xs font-mono tabular-nums font-semibold text-[#D9381E]">
                  {maxColors} {tx('renk', 'colors')}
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
                <span>4 ({tx('En ucuz', 'Lowest cost')})</span>
                <span>8 ({tx('Dengeli', 'Balanced')})</span>
                <span>12 ({tx('Detaylı', 'Detailed')})</span>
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
                        {tx('İçi Boşalt (Ekonomik Kabuk)', 'Hollow Interior (Eco Shell)')}
                      </label>
                      <p className="text-[11px] text-[#5C6166] mt-0.5 leading-snug">
                        {hollowEnabled
                          ? hollowSavingsPct > 0
                            ? tx(
                                `İç dolgu boşaltıldı · %${hollowSavingsPct} daha az iç blok`,
                                `Interior hollowed · ${hollowSavingsPct}% fewer inner bricks`,
                              )
                            : tx(
                                'İnce kabuk olduğu için ek iç boşaltma gerekmedi',
                                'Already thin-walled — no extra hollowing needed',
                              )
                          : tx(
                              'Dolu gövde aktif (daha fazla filament harcar)',
                              'Solid core active (uses more filament)',
                            )}
                      </p>
                    </div>
                    <button
                      id="hollow-toggle"
                      type="button"
                      role="switch"
                      disabled={isGenerating}
                      aria-checked={hollowEnabled}
                      aria-label={tx('İçi Boşalt Ekonomik Kabuk Modu', 'Hollow Interior Eco Shell Mode')}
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
                        {tx('Yandan Geçmeli Kilit (2B Parça Birleştirici)', 'Side-Lock Dovetails (2D Joiner)')}
                      </label>
                      <p
                        className="text-[11px] text-[#5C6166] mt-0.5 leading-snug"
                        data-testid="studio-sidelocks-summary"
                      >
                        {sideLocksEnabled
                          ? tx(
                              `${model.stats.sideLockPairCount} kırlangıç geçme · Her renk ayrı basılıp yandan kilitlenir`,
                              `${model.stats.sideLockPairCount} dovetail joints · Print each color separately & lock`,
                            )
                          : tx(
                              'Kapalı · 2B renk parçaları birbirine kilitlenmez',
                              'Off · 2D color pieces will not interlock',
                            )}
                      </p>
                    </div>
                    <button
                      id="sidelocks-toggle"
                      data-testid="studio-sidelocks-toggle"
                      type="button"
                      role="switch"
                      disabled={isGenerating}
                      aria-checked={sideLocksEnabled}
                      aria-label={tx('Yandan Geçmeli Kilit', 'Side-Lock Dovetails')}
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
                aria-label={tx('Uyarıyı kapat', 'Dismiss alert')}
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
                aria-label={tx('Bilgiyi kapat', 'Dismiss notice')}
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
                <span className="text-[11px] font-semibold text-[#5C6166]">
                  {tx('Tasarım Stili', 'Design Style')}
                </span>
                <span className="text-[11px] text-[#8C9196] truncate">
                  {lang === 'en' ? STYLE_EN_SPECS[style].hint : STYLE_SPECS[style].hint}
                </span>
              </div>
              <div
                className="grid grid-cols-4 gap-1"
                role="group"
                aria-label={tx('3B tasarım stili', '3D design style')}
              >
                {(Object.keys(STYLE_SPECS) as DesignStyle[]).map((key) => {
                  const active = style === key;
                  const shortName = lang === 'en' ? STYLE_EN_SPECS[key].shortLabel : STYLE_TR_SHORT[key];
                  const hintTitle = lang === 'en' ? STYLE_EN_SPECS[key].hint : STYLE_SPECS[key].hint;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => onStyleChange(key)}
                      aria-pressed={active}
                      title={hintTitle}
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

            {aiAvailable !== true ? (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onGenerateLocal3D(false)}
                  data-testid="studio-local-3d-btn"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] disabled:opacity-70 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
                >
                  <Wand2 className="w-4 h-4" />
                  <span>{tx('3B Model Üret', 'Generate 3D Model')}</span>
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onGenerateLocal3D(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] disabled:opacity-45 disabled:cursor-not-allowed text-[#1E2022] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {tx('Yeni Varyasyon Üret', 'Generate Variation')}
                </button>
              </div>
            ) : (
              <>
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
                      {generatingStageLabel}...{elapsedSec > 0 ? ` (${elapsedSec}${tx(' sn', 's')})` : ''}
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>{tx('AI ile 3B Model Üret', 'Generate 3D with AI')}</span>
                    </>
                  )}
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => onGenerateLocal3D(false)}
                    data-testid="studio-local-3d-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-[#FAFAF8] hover:border-[#1E2022] hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed text-[#1E2022] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[#D9381E]" />
                    {tx("Yerel 3B (AI'sız)", 'Local 3D (Offline)')}
                  </button>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => onGenerateAi({ variation: true, refineCurrent: false })}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8D8D2] bg-white hover:border-[#1E2022] disabled:opacity-45 disabled:cursor-not-allowed text-[#1E2022] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {tx('Varyasyon', 'Variation')}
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
                    {tx('Mevcut Modeli Tarife Göre AI ile Geliştir', 'Refine Current Model with AI')}
                  </button>
                )}
              </>
            )}

            {isGenerating && onCancelGenerate && (
              <button
                type="button"
                onClick={onCancelGenerate}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-[#D9381E]/40 bg-[#FFF5F3] hover:bg-[#FFEAE6] text-[#9E2412] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {tx('İptal Et', 'Cancel')}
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
                    {tx('Hazır 3B Örnek Modeller', 'Ready-to-Try 3D Presets')}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-[#5C6166]">
                    ({PRESET_TEMPLATES.length})
                  </span>
                </div>
                <p className="text-[11px] text-[#5C6166] mt-0.5 truncate">
                  {activePresetDisplayName
                    ? tx(`Seçili: ${activePresetDisplayName}`, `Selected: ${activePresetDisplayName}`)
                    : tx('Hemen denemek için açıp bir model seçin', 'Open to pick a ready-made 3D model')}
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
                  aria-label={tx('Hazır model kategorileri', 'Preset categories')}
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
                        {cat === '__all__' ? tx('Tümü', 'All') : getLocalizedCategory(cat, lang)}
                      </button>
                    );
                  })}
                </div>

                {/* Preset model list */}
                <div className="max-h-[300px] overflow-y-auto pr-1 space-y-1.5">
                  {filteredPresets.map((preset) => {
                    const active = activePresetId === preset.id;
                    const enMeta =
                      lang === 'en' && Object.prototype.hasOwnProperty.call(PRESET_EN_META, preset.id)
                        ? PRESET_EN_META[preset.id]
                        : null;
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
                            {enMeta ? enMeta.name : preset.name}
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
                          {enMeta ? enMeta.tagline : preset.tagline}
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
                    {tx('Proje Kaydet', 'Save Project')}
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
                    {tx('Proje Aç (.json)', 'Open (.json)')}
                  </button>
                )}
              </div>
              {lastSavedAt && (
                <p className="text-[10px] text-[#8C9196] text-center font-mono">
                  {tx(
                    `Tarayıcıya otomatik kaydedildi · ${lastSavedAt}`,
                    `Autosaved locally · ${lastSavedAt}`,
                  )}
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
              {tx('Destek Ol', 'Support')}
            </button>
          </footer>
        </div>
      </aside>

      {/* Main 3D Stage */}
      <main className="order-1 lg:order-2 flex-1 flex flex-col min-w-0 lg:min-h-[420px] bg-[#EFEFEA] relative">
        {/* Top Clean Unboxed Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 sm:px-5 py-2.5 sm:py-3 bg-white border-b border-[#E4E4DF]">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
            <h1 className="font-display text-base font-semibold text-[#1E2022] truncate">
              {model.title}
            </h1>
            <div
              className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#EFEFEA] border border-[#E4E4DF] shrink-0"
              role="group"
              aria-label={tx('Model boyut modu', 'Model dimension mode')}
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
                {tx('3B Figür', '3D Figure')}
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
                {tx('2B Mozaik', '2D Mosaic')}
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
                aria-label={tx('Aktif filament renkleri', 'Active filament colors')}
              >
                {activeSwatches.slice(0, 8).map((swatch) => (
                  <span
                    key={swatch.colorId}
                    title={tx(
                      `${swatch.colorName} (${swatch.bricks} tuğla)`,
                      `${swatch.colorName} (${swatch.bricks} bricks)`,
                    )}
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
              <strong className="text-[#1E2022] font-semibold">{model.stats.brickCount}</strong>{' '}
              {tx('tuğla', 'bricks')}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-[#1E2022] font-semibold">{model.stats.layerCount}</strong>{' '}
              {tx('katman', 'layers')}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-[#1E2022] font-semibold">{model.stats.colorCount}</strong>{' '}
              {tx('renk', 'colors')}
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
        <div className="relative h-[300px] sm:h-[360px] lg:h-auto lg:flex-1 lg:min-h-0 overflow-hidden">
          {isGenerating && (
            <div
              role="status"
              className="absolute top-3 left-3 z-10 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-[#E4E4DF] shadow-sm text-xs font-medium text-[#1E2022]"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D9381E]" />
              <span>
                {tx(
                  `AI tasarım hazırlanıyor${elapsedSec > 0 ? ` (${elapsedSec} sn)` : '...'}`,
                  `Generating AI model${elapsedSec > 0 ? ` (${elapsedSec}s)` : '...'}`,
                )}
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
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-5 py-2.5 sm:py-3 bg-white border-t border-[#E4E4DF]">
          {/* Camera Shortcuts */}
          <div
            className="flex items-center gap-1 flex-wrap max-w-full"
            role="group"
            aria-label={tx('Kamera açıları', 'Camera views')}
          >
            {CAMERA_BUTTONS.map((btn) => (
              <button
                key={btn.key}
                type="button"
                onClick={() => triggerCamera(btn.key)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#3D4145] bg-[#F4F4F0] hover:bg-[#E7E7E0] hover:text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
              >
                {btn.key === 'reset' && <RotateCcw className="w-3 h-3" />}
                {tx(btn.tr, btn.en)}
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
                    onReplayBuildAnim?.();
                  }}
                  title={tx(
                    'Katman katman inşa animasyonunu oynat',
                    'Play layer-by-layer build animation',
                  )}
                  data-testid="studio-build-anim-btn"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#1E2022] bg-[#F4F4F0] hover:bg-[#E7E7E0] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3 h-3 text-[#D9381E]" />
                  {tx('İnşa Et', 'Build')}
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
                  {tx('Katman Ayır', 'Explode')}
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
          <div className="flex items-center gap-2.5 sm:gap-3 w-full sm:w-auto sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#5C6166] whitespace-nowrap">
              <Layers className="w-3.5 h-3.5 text-[#D9381E]" />
              <label htmlFor="studio-layer-slider">{tx('Katman Kesiti', 'Layer Slice')}</label>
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
