import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { PRESET_TEMPLATES } from './engine/presets';
import { quantizeGridColors } from './engine/palette';
import {
  buildModelFromGrid,
  cloneVoxelGrid,
  ensureConnectivityAndGrounding,
  rasterizeRecipe,
} from './engine/voxelEngine';
import {
  convertImageDataTo2DMosaicGrid,
  convertImageDataTo3DSculptureGrid,
  project3DGridTo2DMosaicGrid,
} from './engine/localImageTo3d';
import { generateLocal3DModelFromPrompt } from './engine/local3dGenerator';
import type {
  DesignStyle,
  ExportMode,
  ModelRecipe,
  ScalePreset,
  VoxelGrid,
} from './engine/types';
import { StudioTab } from './components/StudioTab';

const AssemblyTab = lazy(() =>
  import('./components/AssemblyTab').then((m) => ({ default: m.AssemblyTab })),
);
const EditorTab = lazy(() =>
  import('./components/EditorTab').then((m) => ({ default: m.EditorTab })),
);
const PrintExportTab = lazy(() =>
  import('./components/PrintExportTab').then((m) => ({ default: m.PrintExportTab })),
);
const PrinterPreviewTab = lazy(() =>
  import('./components/PrinterPreviewTab').then((m) => ({ default: m.PrinterPreviewTab })),
);

type TabKey = 'studio' | 'assembly' | 'editor' | 'print' | 'printer';

const NAV_TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'studio', label: 'Stüdyo' },
  { key: 'assembly', label: 'Montaj Kılavuzu' },
  { key: 'editor', label: 'Katman Editörü' },
  { key: 'print', label: 'Baskı & STL' },
  { key: 'printer', label: 'Yazıcı Önizleme' },
];

const INITIAL_MAX_COLORS = 6;

export default function App() {
  const initialPreset = PRESET_TEMPLATES[0];

  const [activeTab, setActiveTab] = useState<TabKey>('studio');
  const [activePresetId, setActivePresetId] = useState<string | null>(initialPreset.id);
  const [modelMeta, setModelMeta] = useState({
    title: initialPreset.recipe.title,
    description: initialPreset.recipe.description,
  });

  // Core editable raw voxel grid + Undo/Redo stacks
  const [sourceUnquantizedGrid, setSourceUnquantizedGrid] = useState<VoxelGrid | null>(() =>
    rasterizeRecipe(initialPreset.recipe, 16),
  );
  const [rawGrid, setRawGrid] = useState<VoxelGrid>(() =>
    rasterizeRecipe(initialPreset.recipe, INITIAL_MAX_COLORS),
  );
  const [undoStack, setUndoStack] = useState<VoxelGrid[]>([]);
  const [redoStack, setRedoStack] = useState<VoxelGrid[]>([]);

  // Studio controls
  const [promptText, setPromptText] = useState('');
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [style, setStyle] = useState<DesignStyle>('brickheadz');
  const [scale, setScale] = useState<ScalePreset>('balanced');
  const [maxColors, setMaxColors] = useState<number>(INITIAL_MAX_COLORS);
  const [hollowEnabled, setHollowEnabled] = useState<boolean>(true);
  const [sideLocksEnabled, setSideLocksEnabled] = useState<boolean>(true);
  const [variationCount, setVariationCount] = useState<number>(0);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<number>(0);

  // Cache decoded ImageData by dataUrl so switching styles/scales/2D/3D is instant (<15ms)
  const decodedImageCacheRef = useRef<{ url: string; data: ImageData } | null>(null);
  // Tracks whether the currently displayed model is a live local image conversion
  const localImageModeRef = useRef<'image-3d' | 'image-2d' | null>(null);

  // Shared Print & STL settings synced 2-way across PrintExportTab and PrinterPreviewTab
  const [exportMode, setExportMode] = useState<ExportMode>('modular');
  const [pitchMm, setPitchMm] = useState<number>(8);
  const [toleranceMm, setToleranceMm] = useState<number>(0.15);
  const [bedGapMm, setBedGapMm] = useState<number>(3.0);
  const [includeAutoSupports, setIncludeAutoSupports] = useState<boolean>(false);
  const [selectedPlateColorId, setSelectedPlateColorId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { aiConfigured?: boolean } | null) => {
        if (active && d && typeof d.aiConfigured === 'boolean') {
          setAiAvailable(d.aiConfigured);
        }
      })
      .catch(() => {
        if (active) setAiAvailable(false);
      });
    return () => {
      active = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  // Memoize connectivity + grounding separately so calibration sliders and shell toggles avoid re-running it
  const connectedRawGrid = useMemo(() => ensureConnectivityAndGrounding(rawGrid), [rawGrid]);

  // Derived physical 3D brick model (reactive to grid edits, hollowing, side-locks, pitch & tolerance)
  const builtModel = useMemo(
    () =>
      buildModelFromGrid(connectedRawGrid, modelMeta, {
        hollowEnabled,
        sideLocksEnabled,
        pitchMm,
        toleranceMm,
        skipConnectivity: true,
      }),
    [connectedRawGrid, modelMeta, hollowEnabled, sideLocksEnabled, pitchMm, toleranceMm],
  );

  const commitNewGrid = useCallback(
    (
      nextGrid: VoxelGrid,
      nextMeta?: { title: string; description: string },
      options?: { skipUndoPush?: boolean; unquantizedSource?: VoxelGrid | null },
    ) => {
      if (!options?.skipUndoPush) {
        setUndoStack((prev) => [...prev.slice(-24), cloneVoxelGrid(rawGrid)]);
        setRedoStack([]);
      }
      if (options && 'unquantizedSource' in options) {
        setSourceUnquantizedGrid(options.unquantizedSource ?? null);
      }
      setRawGrid(nextGrid);
      if (nextMeta) setModelMeta(nextMeta);
    },
    [rawGrid],
  );

  const abortInFlightAi = () => {
    activeRequestIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    localImageModeRef.current = null;
    setRedoStack((r) => [...r, cloneVoxelGrid(rawGrid)]);
    setUndoStack((u) => u.slice(0, -1));
    setSourceUnquantizedGrid(null);
    setRawGrid(previous);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    localImageModeRef.current = null;
    setUndoStack((u) => [...u, cloneVoxelGrid(rawGrid)]);
    setRedoStack((r) => r.slice(0, -1));
    setSourceUnquantizedGrid(null);
    setRawGrid(next);
  };

  const handleSelectPreset = (presetId: string) => {
    const found = PRESET_TEMPLATES.find((p) => p.id === presetId);
    if (!found) return;
    abortInFlightAi();
    saved3DStateRef.current = null;
    localImageModeRef.current = null;
    setActivePresetId(found.id);
    setSelectedPlateColorId(null);
    setErrorMessage(null);
    setInfoMessage(null);
    const fullSource = rasterizeRecipe(found.recipe, 16);
    const nextGrid = quantizeGridColors(fullSource, maxColors);
    commitNewGrid(
      nextGrid,
      {
        title: found.recipe.title,
        description: found.recipe.description,
      },
      { unquantizedSource: fullSource },
    );
  };

  const handleMaxColorsChange = (nextLimit: number) => {
    setMaxColors(nextLimit);
    if (sourceUnquantizedGrid) {
      setRawGrid(quantizeGridColors(sourceUnquantizedGrid, nextLimit));
    } else if (activePresetId) {
      const found = PRESET_TEMPLATES.find((p) => p.id === activePresetId);
      if (found) {
        const fullSource = rasterizeRecipe(found.recipe, 16);
        setSourceUnquantizedGrid(fullSource);
        setRawGrid(quantizeGridColors(fullSource, nextLimit));
      }
    } else {
      const snapshot = cloneVoxelGrid(rawGrid);
      setSourceUnquantizedGrid(snapshot);
      setRawGrid(quantizeGridColors(snapshot, nextLimit));
    }
  };

  // Snapshot of the most recent 3D model so users can toggle 3B <-> 2B cleanly without losing 3D geometry
  const saved3DStateRef = useRef<{
    grid: VoxelGrid;
    unquantized: VoxelGrid | null;
    meta: { title: string; description: string };
    presetId: string | null;
    localMode: 'image-3d' | 'image-2d' | null;
  } | null>(null);

  const loadImageDataFromUrl = useCallback((dataUrl: string): Promise<ImageData | null> => {
    if (decodedImageCacheRef.current?.url === dataUrl) {
      return Promise.resolve(decodedImageCacheRef.current.data);
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (imgData: ImageData | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        if (imgData) {
          decodedImageCacheRef.current = { url: dataUrl, data: imgData };
        }
        resolve(imgData);
      };

      const safetyTimer = window.setTimeout(() => {
        setErrorMessage('Görsel dönüştürme zaman aşımına uğradı. Lütfen daha küçük bir görsel deneyin.');
        finish(null);
      }, 8000);

      const processLoadedImage = (img: HTMLImageElement) => {
        try {
          const canvas = document.createElement('canvas');
          const maxDim = 256;
          const naturalW = img.naturalWidth || img.width || 64;
          const naturalH = img.naturalHeight || img.height || 64;
          const ratio = Math.min(1, maxDim / Math.max(naturalW, naturalH, 1));
          canvas.width = Math.max(16, Math.round(naturalW * ratio));
          canvas.height = Math.max(16, Math.round(naturalH * ratio));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setErrorMessage('Görsel işlenirken bir sorun oluştu.');
            finish(null);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          finish(ctx.getImageData(0, 0, canvas.width, canvas.height));
        } catch {
          setErrorMessage('Görsel işlenirken beklenmeyen bir hata oluştu.');
          finish(null);
        }
      };

      const img = new Image();
      img.onload = () => processLoadedImage(img);
      img.onerror = () => {
        setErrorMessage('Görsel işlenirken bir sorun oluştu.');
        finish(null);
      };
      img.src = dataUrl;
      if (img.complete && img.naturalWidth > 0) {
        processLoadedImage(img);
      }
    });
  }, []);

  const convertUploadedImageTo2DMosaic = async (
    dataUrl: string,
    fallbackNotice?: string,
    overrideScale?: ScalePreset,
    skipUndoPush = false,
  ): Promise<boolean> => {
    const imageData = await loadImageDataFromUrl(dataUrl);
    if (!imageData) return false;
    try {
      const targetScale = overrideScale ?? scale;
      const fullSource = convertImageDataTo2DMosaicGrid(imageData, targetScale, 16);
      const grid = quantizeGridColors(fullSource, maxColors);
      if (grid.voxels.size === 0) {
        setErrorMessage('Görselden geçerli brick pikseli çıkarılamadı. Farklı bir görsel deneyin.');
        return false;
      }
      localImageModeRef.current = 'image-2d';
      setActivePresetId(null);
      setSelectedPlateColorId(null);
      setErrorMessage(null);
      if (fallbackNotice !== undefined) {
        setInfoMessage(fallbackNotice);
      } else {
        setInfoMessage(
          'Görsel yerel algoritma ile 2B brick mozaiğe dönüştürüldü. Her renk ayrı tablada basılır ve yandan kilitlerle birleştirilir.',
        );
      }
      commitNewGrid(
        grid,
        {
          title: promptText.trim() || '2B Brick Mozaik',
          description:
            'Yüklenen görselden yerel algoritma ile dönüştürülen, renk ayrımlı ve yandan geçmeli kilitli 2B brick mozaik tablosu.',
        },
        { unquantizedSource: fullSource, skipUndoPush },
      );
      return true;
    } catch {
      setErrorMessage('Görsel mozaik olarak dönüştürülürken beklenmeyen bir hata oluştu.');
      return false;
    }
  };

  const convertUploadedImageTo3DSculpture = async (
    dataUrl: string,
    fallbackNotice?: string,
    overrides?: { style?: DesignStyle; scale?: ScalePreset; skipUndoPush?: boolean },
  ): Promise<boolean> => {
    const imageData = await loadImageDataFromUrl(dataUrl);
    if (!imageData) return false;
    try {
      const targetStyle = overrides?.style ?? style;
      const targetScale = overrides?.scale ?? scale;
      const fullSource = convertImageDataTo3DSculptureGrid(imageData, targetStyle, targetScale, 16);
      const grid = quantizeGridColors(fullSource, maxColors);
      if (grid.voxels.size === 0) {
        setErrorMessage('Görselden geçerli 3B brick hacmi çıkarılamadı. Farklı bir görsel deneyin.');
        return false;
      }
      saved3DStateRef.current = null;
      localImageModeRef.current = 'image-3d';
      setActivePresetId(null);
      setSelectedPlateColorId(null);
      setErrorMessage(null);
      if (fallbackNotice !== undefined) {
        setInfoMessage(fallbackNotice);
      } else {
        setInfoMessage(
          'Görsel yerel 3B hacim algoritması ile çok katmanlı 3B brick figüre dönüştürüldü (AI kullanılmadı). Stil, ölçek ve renk limitini anlık değiştirebilirsiniz.',
        );
      }
      commitNewGrid(
        grid,
        {
          title: promptText.trim() || 'Yerel 3B Brick Figürü',
          description:
            'Yüklenen görselden yerel 3B derinlik algoritması ile oluşturulan çok katmanlı 3B brick heykeli.',
        },
        { unquantizedSource: fullSource, skipUndoPush: overrides?.skipUndoPush },
      );
      return true;
    } catch {
      setErrorMessage('Görsel 3B figüre dönüştürülürken beklenmeyen bir hata oluştu.');
      return false;
    }
  };

  const handleStyleChange = (nextStyle: DesignStyle) => {
    setStyle(nextStyle);
    if (uploadedImage && localImageModeRef.current === 'image-3d') {
      void convertUploadedImageTo3DSculpture(
        uploadedImage,
        'Tasarım stili yerel 3B modele anlık uygulandı.',
        { style: nextStyle, skipUndoPush: true },
      );
    }
  };

  const handleScaleChange = (nextScale: ScalePreset) => {
    setScale(nextScale);
    if (uploadedImage && localImageModeRef.current === 'image-3d') {
      void convertUploadedImageTo3DSculpture(
        uploadedImage,
        'Yeni ölçek yerel 3B modele anlık uygulandı.',
        { scale: nextScale, skipUndoPush: true },
      );
    } else if (uploadedImage && localImageModeRef.current === 'image-2d') {
      void convertUploadedImageTo2DMosaic(
        uploadedImage,
        'Yeni ölçek yerel 2B mozaiğe anlık uygulandı.',
        nextScale,
        true,
      );
    }
  };

  const handleUploadedImageChange = (nextUrl: string | null) => {
    setUploadedImage(nextUrl);
    if (!nextUrl) {
      decodedImageCacheRef.current = null;
      localImageModeRef.current = null;
    }
  };

  const generateLocal3DFromPrompt = (
    promptInput: string,
    variationSeed?: number,
    notice?: string,
  ) => {
    const recipe = generateLocal3DModelFromPrompt({
      prompt: promptInput,
      style,
      scale,
      maxColors,
      variationSeed,
    });
    const fullSource = rasterizeRecipe(recipe, 16);
    const nextGrid = quantizeGridColors(fullSource, maxColors);
    saved3DStateRef.current = null;
    localImageModeRef.current = null;
    setActivePresetId(null);
    setSelectedPlateColorId(null);
    setErrorMessage(null);
    setInfoMessage(
      notice ??
        'Yerel 3B motor ile model oluşturuldu (AI kullanılmadı). İsterseniz üstten 2B Mozaik moduna geçebilirsiniz.',
    );
    commitNewGrid(
      nextGrid,
      {
        title: recipe.title,
        description: recipe.description,
      },
      { unquantizedSource: fullSource },
    );
  };

  const handleCancelGenerate = () => {
    abortInFlightAi();
    setInfoMessage('AI üretimi iptal edildi.');
  };

  const handleGenerateAi = async (variation = false) => {
    const trimmed = promptText.trim();
    const effectivePrompt =
      trimmed || (variation && modelMeta.title ? `${modelMeta.title} — yeni 3B varyasyon` : '');

    if (!effectivePrompt && !uploadedImage) {
      setErrorMessage(
        'Başlamak için bir metin tarifi yazın (örn. "oturan turuncu kedi") veya bir görsel yükleyin.',
      );
      return;
    }

    // Cancel any previous in-flight request cleanly
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqId = ++activeRequestIdRef.current;

    setErrorMessage(null);
    setInfoMessage(null);
    setIsGenerating(true);

    // Slightly above server 52s total budget so structured JSON fallback/error arrives before client abort
    const clientTimeout = window.setTimeout(() => {
      controller.abort();
    }, 58_000);

    const nextVariationSeed = variation ? variationCount + 1 : undefined;
    if (variation) setVariationCount((v) => v + 1);

    try {
      let imageMimeType = 'image/png';
      if (uploadedImage && uploadedImage.startsWith('data:')) {
        const mimeMatch = uploadedImage.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        if (mimeMatch) imageMimeType = mimeMatch[1];
      }

      const response = await fetch('/api/generate-brick-model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: effectivePrompt,
          imageBase64: uploadedImage ?? undefined,
          imageMimeType,
          style,
          scale,
          maxColors,
          variationSeed: nextVariationSeed,
        }),
      });

      if (activeRequestIdRef.current !== reqId) return;

      const rawBody = await response.text();
      let data: { recipe?: ModelRecipe; error?: string } = {};
      try {
        data = rawBody ? (JSON.parse(rawBody) as { recipe?: ModelRecipe; error?: string }) : {};
      } catch {
        data = {};
      }

      if (!response.ok || !data.recipe) {
        const prefix = data.error
          ? `${data.error} `
          : 'AI servisi şu an yanıt veremediği için ';
        if (uploadedImage) {
          await convertUploadedImageTo3DSculpture(
            uploadedImage,
            `${prefix}Yüklenen görsel yerel 3B motor ile 3B brick figüre dönüştürüldü. Dilerseniz üstten 2B Mozaik moduna geçebilirsiniz.`,
          );
          return;
        }
        generateLocal3DFromPrompt(
          effectivePrompt,
          nextVariationSeed,
          `${prefix}Tarifiniz yerel 3B motor ile 3B brick modele dönüştürüldü. Dilerseniz üstten 2B Mozaik moduna geçebilirsiniz.`,
        );
        return;
      }

      const fullSource = rasterizeRecipe(data.recipe, 16);
      const nextGrid = quantizeGridColors(fullSource, maxColors);
      if (nextGrid.voxels.size === 0) {
        if (uploadedImage) {
          await convertUploadedImageTo3DSculpture(
            uploadedImage,
            'AI çıktısı oluşturulamadı; yüklenen görsel yerel 3B motor ile 3B brick figüre dönüştürüldü.',
          );
          return;
        }
        generateLocal3DFromPrompt(
          effectivePrompt,
          nextVariationSeed,
          'AI çıktısı oluşturulamadı; tarifiniz yerel 3B motor ile 3B brick modele dönüştürüldü.',
        );
        return;
      }

      saved3DStateRef.current = null;
      localImageModeRef.current = null;
      setActivePresetId(null);
      setSelectedPlateColorId(null);
      commitNewGrid(
        nextGrid,
        {
          title: data.recipe.title,
          description: data.recipe.description,
        },
        { unquantizedSource: fullSource },
      );
    } catch (err: unknown) {
      if (activeRequestIdRef.current !== reqId) return;
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      const fallbackBase = aborted
        ? 'AI isteği zaman aşımına uğradığı için '
        : 'AI servisine ulaşılamadığı için ';
      if (uploadedImage) {
        await convertUploadedImageTo3DSculpture(
          uploadedImage,
          `${fallbackBase}yüklenen görsel yerel 3B motor ile 3B brick figüre dönüştürüldü.`,
        );
        return;
      }
      generateLocal3DFromPrompt(
        effectivePrompt,
        nextVariationSeed,
        `${fallbackBase}tarifiniz yerel 3B motor ile 3B brick modele dönüştürüldü.`,
      );
    } finally {
      window.clearTimeout(clientTimeout);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (activeRequestIdRef.current === reqId) {
        setIsGenerating(false);
      }
    }
  };

  const handleGenerateLocal3D = () => {
    abortInFlightAi();
    setErrorMessage(null);
    if (uploadedImage) {
      void convertUploadedImageTo3DSculpture(uploadedImage);
      return;
    }
    const effectivePrompt = promptText.trim() || modelMeta.title || 'Özel 3B Figür';
    const nextSeed = variationCount + 1;
    setVariationCount(nextSeed);
    generateLocal3DFromPrompt(effectivePrompt, nextSeed);
  };

  const handleConvertLocalImage = () => {
    if (!uploadedImage) return;
    abortInFlightAi();
    setErrorMessage(null);
    if (rawGrid.height > 1) {
      saved3DStateRef.current = {
        grid: cloneVoxelGrid(rawGrid),
        unquantized: sourceUnquantizedGrid ? cloneVoxelGrid(sourceUnquantizedGrid) : null,
        meta: { ...modelMeta },
        presetId: activePresetId,
        localMode: localImageModeRef.current,
      };
    }
    void convertUploadedImageTo2DMosaic(
      uploadedImage,
      'Görsel yerel algoritma ile 2B brick mozaiğe dönüştürüldü (AI kullanılmadı). Mod A baskıda her renk ayrı tablada basılır ve yandan kilitlerle birleştirilir.',
    );
  };

  const handleSwitchDimension = (target: '3d' | '2d') => {
    const isCurrently2D = builtModel.stats.layerCount <= 1;
    if (target === '2d' && !isCurrently2D) {
      abortInFlightAi();
      setErrorMessage(null);
      saved3DStateRef.current = {
        grid: cloneVoxelGrid(rawGrid),
        unquantized: sourceUnquantizedGrid ? cloneVoxelGrid(sourceUnquantizedGrid) : null,
        meta: { ...modelMeta },
        presetId: activePresetId,
        localMode: localImageModeRef.current,
      };
      if (uploadedImage && !activePresetId) {
        void convertUploadedImageTo2DMosaic(
          uploadedImage,
          '2B mozaik moduna geçildi. Her renk kendi baskı tablasında ayrı basılır ve yandan geçmeli kırlangıç kilitlerle birleştirilir.',
        );
        return;
      }
      const full2D = project3DGridTo2DMosaicGrid(connectedRawGrid, 16);
      const quantized2D = quantizeGridColors(full2D, maxColors);
      localImageModeRef.current = null;
      setActivePresetId(null);
      setSelectedPlateColorId(null);
      setInfoMessage(
        'Model 2B mozaik moduna dönüştürüldü. Her renk kendi baskı tablasında ayrı basılır ve yandan geçmeli kırlangıç kilitlerle birbirine kilitlenir.',
      );
      commitNewGrid(
        quantized2D,
        {
          title: modelMeta.title.includes('(2B)') ? modelMeta.title : `${modelMeta.title} (2B Mozaik)`,
          description:
            'Renk bazlı ayrı baskı ve yandan geçmeli kırlangıç kilit montajı için 2B mozaik görünümü.',
        },
        { unquantizedSource: full2D },
      );
    } else if (target === '3d' && isCurrently2D) {
      abortInFlightAi();
      setErrorMessage(null);
      if (saved3DStateRef.current) {
        const restored = saved3DStateRef.current;
        saved3DStateRef.current = null;
        localImageModeRef.current = restored.localMode;
        setActivePresetId(restored.presetId);
        setSelectedPlateColorId(null);
        setInfoMessage('3B figür görünümüne geri dönüldü.');
        commitNewGrid(restored.grid, restored.meta, {
          unquantizedSource: restored.unquantized,
        });
      } else if (uploadedImage) {
        void convertUploadedImageTo3DSculpture(uploadedImage);
      } else {
        generateLocal3DFromPrompt(promptText.trim() || modelMeta.title);
      }
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#F7F7F5] text-[#1E2022]">
      {/* Top Bar Contract: Single Row, 3 Clean Zones (Brand | 5 Nav Tabs | 1 Primary Action) */}
      <header className="h-14 shrink-0 bg-white border-b border-[#E4E4DF] px-4 lg:px-6 flex items-center justify-between gap-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('studio')}
          className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span
            aria-hidden="true"
            className="w-7 h-7 rounded-md bg-[#D9381E] grid grid-cols-2 gap-0.5 p-1.5 shrink-0"
          >
            <span className="rounded-full bg-white/95" />
            <span className="rounded-full bg-white/95" />
            <span className="rounded-full bg-white/95" />
            <span className="rounded-full bg-white/95" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-[#1E2022]">
            Brick&apos;kitchen
          </span>
        </button>

        {/* Zone 2: 5 Clean Single-Line Navigation Tabs */}
        <nav
          aria-label="Ana sekmeler"
          className="flex items-center overflow-x-auto no-scrollbar h-full"
        >
          <div role="tablist" aria-label="Çalışma sekmeleri" className="flex items-center gap-1 sm:gap-5 h-full">
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={`relative h-full inline-flex items-center px-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-[#1E2022] font-semibold'
                      : 'text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-1 right-1 bottom-0 h-[2.5px] bg-[#D9381E] rounded-t-full"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('print')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E2022] hover:bg-[#34383C] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            STL Dışa Aktar
          </button>
        </div>
      </header>

      {/* Active Workspace Tab */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'studio' && (
          <StudioTab
            model={builtModel}
            activePresetId={activePresetId}
            promptText={promptText}
            onPromptTextChange={setPromptText}
            uploadedImage={uploadedImage}
            onUploadedImageChange={handleUploadedImageChange}
            style={style}
            onStyleChange={handleStyleChange}
            scale={scale}
            onScaleChange={handleScaleChange}
            maxColors={maxColors}
            onMaxColorsChange={handleMaxColorsChange}
            hollowEnabled={hollowEnabled}
            onHollowToggle={setHollowEnabled}
            sideLocksEnabled={sideLocksEnabled}
            onSideLocksToggle={setSideLocksEnabled}
            isGenerating={isGenerating}
            aiAvailable={aiAvailable}
            errorMessage={errorMessage}
            infoMessage={infoMessage}
            onClearError={() => {
              setErrorMessage(null);
              setInfoMessage(null);
            }}
            onGenerateAi={handleGenerateAi}
            onGenerateLocal3D={handleGenerateLocal3D}
            onCancelGenerate={handleCancelGenerate}
            onConvertLocalImage={handleConvertLocalImage}
            onSwitchDimension={handleSwitchDimension}
            onSelectPreset={handleSelectPreset}
          />
        )}

        {activeTab !== 'studio' && (
          <Suspense
            fallback={
              <div className="h-full w-full flex items-center justify-center bg-[#F7F7F5] text-xs font-medium text-[#5C6166] gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#D9381E]" />
                <span>Sekme yükleniyor...</span>
              </div>
            }
          >
            {activeTab === 'assembly' && <AssemblyTab model={builtModel} />}

            {activeTab === 'editor' && (
              <EditorTab
                model={builtModel}
                onGridCommit={(next, isStrokeContinuation) => {
                  localImageModeRef.current = null;
                  setActivePresetId(null);
                  commitNewGrid(next, undefined, {
                    skipUndoPush: Boolean(isStrokeContinuation),
                    unquantizedSource: null,
                  });
                }}
                canUndo={undoStack.length > 0}
                canRedo={redoStack.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
              />
            )}

            {activeTab === 'print' && (
              <PrintExportTab
                model={builtModel}
                exportMode={exportMode}
                onExportModeChange={setExportMode}
                pitchMm={pitchMm}
                onPitchMmChange={setPitchMm}
                toleranceMm={toleranceMm}
                onToleranceMmChange={setToleranceMm}
                bedGapMm={bedGapMm}
                onBedGapMmChange={setBedGapMm}
                hollowEnabled={hollowEnabled}
                onHollowToggle={setHollowEnabled}
                sideLocksEnabled={sideLocksEnabled}
                onSideLocksToggle={setSideLocksEnabled}
                includeAutoSupports={includeAutoSupports}
                onIncludeAutoSupportsToggle={setIncludeAutoSupports}
                onPreviewInPrinter={(colorId) => {
                  if (colorId) setSelectedPlateColorId(colorId);
                  setActiveTab('printer');
                }}
              />
            )}

            {activeTab === 'printer' && (
              <PrinterPreviewTab
                model={builtModel}
                exportMode={exportMode}
                onExportModeChange={setExportMode}
                pitchMm={pitchMm}
                onPitchMmChange={setPitchMm}
                toleranceMm={toleranceMm}
                onToleranceMmChange={setToleranceMm}
                bedGapMm={bedGapMm}
                onBedGapMmChange={setBedGapMm}
                hollowEnabled={hollowEnabled}
                onHollowToggle={setHollowEnabled}
                sideLocksEnabled={sideLocksEnabled}
                onSideLocksToggle={setSideLocksEnabled}
                includeAutoSupports={includeAutoSupports}
                onIncludeAutoSupportsToggle={setIncludeAutoSupports}
                selectedPlateColorId={selectedPlateColorId}
                onSelectedPlateColorIdChange={setSelectedPlateColorId}
              />
            )}
          </Suspense>
        )}
      </div>
    </div>
  );
}
