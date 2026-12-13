import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { PRESET_TEMPLATES } from './engine/presets';
import { quantizeGridColors } from './engine/palette';
import {
  buildModelFromGrid,
  cloneVoxelGrid,
  ensureConnectivityAndGrounding,
  rasterizeRecipe,
  resampleVoxelGrid,
} from './engine/voxelEngine';
import {
  convertImageDataTo2DMosaicGrid,
  convertImageDataTo3DSculptureGrid,
  project3DGridTo2DMosaicGrid,
} from './engine/localImageTo3d';
import { generateLocal3DModelFromPrompt } from './engine/local3dGenerator';
import {
  loadAutosavedProject,
  parseProjectFromJson,
  saveAutosavedProject,
  serializeProjectToJson,
} from './engine/projectStorage';
import { downloadBlob, slugifyTurkish } from './engine/utils';
import type {
  DesignStyle,
  ExportMode,
  ModelRecipe,
  PrintProfile,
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

type TabKey = 'studio' | 'assembly' | 'editor' | 'print';

const NAV_TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'studio', label: 'Stüdyo' },
  { key: 'assembly', label: 'Montaj Kılavuzu' },
  { key: 'editor', label: 'Katman Editörü' },
  { key: 'print', label: 'Baskı & STL' },
];

const INITIAL_MAX_COLORS = 6;

const DEFAULT_STUDS_3D: Record<ScalePreset, number> = {
  compact: 13,
  balanced: 17,
  detailed: 23,
};

const DEFAULT_STUDS_2D: Record<ScalePreset, number> = {
  compact: 18,
  balanced: 26,
  detailed: 34,
};

function getGridMaxDimension(grid: VoxelGrid): number {
  return grid.height <= 1
    ? Math.max(grid.width, grid.depth)
    : Math.max(grid.width, grid.height, grid.depth);
}

function formatImageFileTitle(fileName?: string | null): string | null {
  if (!fileName) return null;
  const stem = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stem || /^(img|image|photo|media|screenshot|ekran|unnamed|download)[\s0-9]*$/i.test(stem)) {
    return null;
  }
  const clipped = stem.length > 44 ? stem.slice(0, 44).trim() : stem;
  return clipped.charAt(0).toLocaleUpperCase('tr-TR') + clipped.slice(1);
}

export default function App() {
  const initialPreset = PRESET_TEMPLATES[0];
  const [initialBoot] = useState(() => {
    const saved = loadAutosavedProject();
    if (saved) {
      return {
        saved,
        defaultFull: null as VoxelGrid | null,
        defaultRaw: null as VoxelGrid | null,
      };
    }
    const defaultFull = rasterizeRecipe(initialPreset.recipe, 16);
    const defaultRaw = rasterizeRecipe(initialPreset.recipe, INITIAL_MAX_COLORS);
    return { saved: null, defaultFull, defaultRaw };
  });

  const [activeTab, setActiveTab] = useState<TabKey>('studio');
  const [activePresetId, setActivePresetId] = useState<string | null>(() =>
    initialBoot.saved ? initialBoot.saved.activePresetId : initialPreset.id,
  );
  const [modelMeta, setModelMeta] = useState(() =>
    initialBoot.saved
      ? { title: initialBoot.saved.title, description: initialBoot.saved.description }
      : {
          title: initialPreset.recipe.title,
          description: initialPreset.recipe.description,
        },
  );

  // Core editable raw voxel grid + pristine unquantized/unscaled source + Undo/Redo stacks
  const [sourceUnquantizedGrid, setSourceUnquantizedGrid] = useState<VoxelGrid | null>(() =>
    initialBoot.saved ? initialBoot.saved.sourceUnquantizedGrid : initialBoot.defaultFull,
  );
  const [rawGrid, setRawGrid] = useState<VoxelGrid>(() =>
    initialBoot.saved ? initialBoot.saved.rawGrid : initialBoot.defaultRaw!,
  );
  const [undoStack, setUndoStack] = useState<Array<{ grid: VoxelGrid; meta: { title: string; description: string } }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ grid: VoxelGrid; meta: { title: string; description: string } }>>([]);

  // Studio controls
  const [promptText, setPromptText] = useState('');
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [uploadedImageName, setUploadedImageName] = useState<string | null>(null);
  const [style, setStyle] = useState<DesignStyle>(() => initialBoot.saved?.style ?? 'blockfig');
  const [scale, setScale] = useState<ScalePreset>(() => initialBoot.saved?.scale ?? 'balanced');
  const [targetStuds, setTargetStuds] = useState<number>(() =>
    initialBoot.saved
      ? initialBoot.saved.targetStuds
      : getGridMaxDimension(initialBoot.defaultFull!),
  );
  const [maxColors, setMaxColors] = useState<number>(
    () => initialBoot.saved?.maxColors ?? INITIAL_MAX_COLORS,
  );
  const [hollowEnabled, setHollowEnabled] = useState<boolean>(
    () => initialBoot.saved?.hollowEnabled ?? true,
  );
  const [sideLocksEnabled, setSideLocksEnabled] = useState<boolean>(
    () => initialBoot.saved?.sideLocksEnabled ?? true,
  );
  const [variationCount, setVariationCount] = useState<number>(0);
  const [buildAnimNonce, setBuildAnimNonce] = useState<number>(0);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(() =>
    initialBoot.saved?.savedAt
      ? new Date(initialBoot.saved.savedAt).toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
        })
      : null,
  );
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<number>(0);
  // Tracks the last prompt that produced a model so uploading a fresh image never inherits a stale title
  const lastCommittedPromptRef = useRef<string>('');

  // Cache decoded ImageData by dataUrl so switching styles/scales/studs/2D/3D is instant (<15ms)
  const decodedImageCacheRef = useRef<{ url: string; data: ImageData } | null>(null);
  // Tracks whether the currently displayed model is a live local image conversion
  const localImageModeRef = useRef<'image-3d' | 'image-2d' | null>(null);

  // Shared Print & STL settings synced 2-way across PrintExportTab and Studio
  const [exportMode, setExportMode] = useState<ExportMode>(
    () => initialBoot.saved?.exportMode ?? 'modular',
  );
  const [printProfile, setPrintProfile] = useState<PrintProfile>(
    () => initialBoot.saved?.printProfile ?? 'eco',
  );
  const [pitchMm, setPitchMm] = useState<number>(() => initialBoot.saved?.pitchMm ?? 8);
  const [toleranceMm, setToleranceMm] = useState<number>(
    () => initialBoot.saved?.toleranceMm ?? 0.15,
  );
  const [bedGapMm, setBedGapMm] = useState<number>(() => initialBoot.saved?.bedGapMm ?? 3.0);
  const [includeAutoSupports, setIncludeAutoSupports] = useState<boolean>(
    () => initialBoot.saved?.includeAutoSupports ?? false,
  );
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

  // Debounced autosave of current project & settings to localStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const json = serializeProjectToJson({
        title: modelMeta.title,
        description: modelMeta.description,
        activePresetId,
        promptText,
        rawGrid,
        sourceUnquantizedGrid,
        style,
        scale,
        targetStuds,
        maxColors,
        hollowEnabled,
        sideLocksEnabled,
        exportMode,
        printProfile,
        pitchMm,
        toleranceMm,
        bedGapMm,
        includeAutoSupports,
      });
      if (saveAutosavedProject(json)) {
        setLastSavedAt(
          new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
        );
      }
    }, 550);
    return () => window.clearTimeout(timer);
  }, [
    modelMeta,
    activePresetId,
    promptText,
    rawGrid,
    sourceUnquantizedGrid,
    style,
    scale,
    targetStuds,
    maxColors,
    hollowEnabled,
    sideLocksEnabled,
    exportMode,
    printProfile,
    pitchMm,
    toleranceMm,
    bedGapMm,
    includeAutoSupports,
  ]);

  // Memoize connectivity + grounding separately so calibration sliders and shell toggles avoid re-running it
  const connectedRawGrid = useMemo(() => ensureConnectivityAndGrounding(rawGrid), [rawGrid]);
  const autoBridgedCount = Math.max(0, connectedRawGrid.voxels.size - rawGrid.voxels.size);

  // Derived physical 3D brick model (reactive to grid edits, hollowing, side-locks, pitch, tolerance & print profile)
  const builtModel = useMemo(
    () =>
      buildModelFromGrid(connectedRawGrid, modelMeta, {
        hollowEnabled,
        sideLocksEnabled,
        pitchMm,
        toleranceMm,
        printProfile,
        skipConnectivity: true,
      }),
    [connectedRawGrid, modelMeta, hollowEnabled, sideLocksEnabled, pitchMm, toleranceMm, printProfile],
  );

  const commitNewGrid = useCallback(
    (
      nextGrid: VoxelGrid,
      nextMeta?: { title: string; description: string },
      options?: { skipUndoPush?: boolean; unquantizedSource?: VoxelGrid | null },
    ) => {
      if (!options?.skipUndoPush) {
        setUndoStack((prev) => [
          ...prev.slice(-24),
          { grid: cloneVoxelGrid(rawGrid), meta: { ...modelMeta } },
        ]);
        setRedoStack([]);
      }
      if (options && 'unquantizedSource' in options) {
        setSourceUnquantizedGrid(options.unquantizedSource ?? null);
      }
      setRawGrid(nextGrid);
      if (nextMeta) setModelMeta(nextMeta);
    },
    [rawGrid, modelMeta],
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
    setRedoStack((r) => [...r, { grid: cloneVoxelGrid(rawGrid), meta: { ...modelMeta } }]);
    setUndoStack((u) => u.slice(0, -1));
    setSourceUnquantizedGrid(null);
    setRawGrid(previous.grid);
    setModelMeta(previous.meta);
    setTargetStuds(getGridMaxDimension(previous.grid));
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    localImageModeRef.current = null;
    setUndoStack((u) => [...u, { grid: cloneVoxelGrid(rawGrid), meta: { ...modelMeta } }]);
    setRedoStack((r) => r.slice(0, -1));
    setSourceUnquantizedGrid(null);
    setRawGrid(next.grid);
    setModelMeta(next.meta);
    setTargetStuds(getGridMaxDimension(next.grid));
  };

  const handleSelectPreset = (presetId: string) => {
    if (isGenerating) return;
    const found = PRESET_TEMPLATES.find((p) => p.id === presetId);
    if (!found) return;
    saved3DStateRef.current = null;
    localImageModeRef.current = null;
    setActivePresetId(found.id);
    setSelectedPlateColorId(null);
    setErrorMessage(null);
    setInfoMessage(null);
    const fullSource = rasterizeRecipe(found.recipe, 16);
    const nextGrid = quantizeGridColors(fullSource, maxColors);
    setTargetStuds(getGridMaxDimension(fullSource));
    setBuildAnimNonce((n) => n + 1);
    commitNewGrid(
      nextGrid,
      {
        title: found.recipe.title,
        description: found.recipe.description,
      },
      { unquantizedSource: fullSource },
    );
  };

  const handleExportProjectJson = () => {
    const json = serializeProjectToJson({
      title: modelMeta.title,
      description: modelMeta.description,
      activePresetId,
      promptText,
      rawGrid,
      sourceUnquantizedGrid,
      style,
      scale,
      targetStuds,
      maxColors,
      hollowEnabled,
      sideLocksEnabled,
      exportMode,
      printProfile,
      pitchMm,
      toleranceMm,
      bedGapMm,
      includeAutoSupports,
    });
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `${slugifyTurkish(modelMeta.title)}.brickkitchen.json`);
    setErrorMessage(null);
    setInfoMessage(`"${modelMeta.title}" projesi JSON dosyası olarak indirildi.`);
  };

  const handleImportProjectJson = async (file: File) => {
    if (isGenerating) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrorMessage('Proje dosyası 5 MB sınırını aşıyor.');
      return;
    }
    try {
      const text = await file.text();
      const loaded = parseProjectFromJson(text);
      if (!loaded) {
        setErrorMessage('Geçerli bir Brick\'kitchen (.json) proje dosyası okunamadı.');
        return;
      }
      saved3DStateRef.current = null;
      localImageModeRef.current = null;
      setActivePresetId(loaded.activePresetId);
      setStyle(loaded.style);
      setScale(loaded.scale);
      setTargetStuds(loaded.targetStuds);
      setMaxColors(loaded.maxColors);
      setHollowEnabled(loaded.hollowEnabled);
      setSideLocksEnabled(loaded.sideLocksEnabled);
      setExportMode(loaded.exportMode);
      setPrintProfile(loaded.printProfile);
      setPitchMm(loaded.pitchMm);
      setToleranceMm(loaded.toleranceMm);
      setBedGapMm(loaded.bedGapMm);
      setIncludeAutoSupports(loaded.includeAutoSupports);
      setSelectedPlateColorId(null);
      setErrorMessage(null);
      setInfoMessage(`"${loaded.title}" projesi başarıyla yüklendi.`);
      setBuildAnimNonce((n) => n + 1);
      commitNewGrid(
        loaded.rawGrid,
        { title: loaded.title, description: loaded.description },
        { unquantizedSource: loaded.sourceUnquantizedGrid },
      );
    } catch {
      setErrorMessage('Proje dosyası okunurken bir hata oluştu.');
    }
  };

  const handleMaxColorsChange = (nextLimit: number) => {
    if (isGenerating) return;
    setMaxColors(nextLimit);
    if (sourceUnquantizedGrid) {
      const base =
        getGridMaxDimension(sourceUnquantizedGrid) === targetStuds
          ? sourceUnquantizedGrid
          : resampleVoxelGrid(sourceUnquantizedGrid, targetStuds);
      setRawGrid(quantizeGridColors(base, nextLimit));
    } else if (activePresetId) {
      const found = PRESET_TEMPLATES.find((p) => p.id === activePresetId);
      if (found) {
        const fullSource = rasterizeRecipe(found.recipe, 16);
        setSourceUnquantizedGrid(fullSource);
        const base =
          getGridMaxDimension(fullSource) === targetStuds
            ? fullSource
            : resampleVoxelGrid(fullSource, targetStuds);
        setRawGrid(quantizeGridColors(base, nextLimit));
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
    studs: number;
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
          const maxDim = 640;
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
    overrides?: { scale?: ScalePreset; targetStuds?: number; skipUndoPush?: boolean },
  ): Promise<boolean> => {
    const imageData = await loadImageDataFromUrl(dataUrl);
    if (!imageData) return false;
    try {
      const targetScale = overrides?.scale ?? scale;
      const resolvedStuds = overrides?.targetStuds ?? DEFAULT_STUDS_2D[targetScale];
      const fullSource = convertImageDataTo2DMosaicGrid(imageData, targetScale, 16, resolvedStuds);
      const grid = quantizeGridColors(fullSource, maxColors);
      if (grid.voxels.size === 0) {
        setErrorMessage('Görselden geçerli brick pikseli çıkarılamadı. Farklı bir görsel deneyin.');
        return false;
      }
      localImageModeRef.current = 'image-2d';
      setActivePresetId(null);
      setSelectedPlateColorId(null);
      setTargetStuds(overrides?.targetStuds !== undefined ? resolvedStuds : getGridMaxDimension(grid));
      setErrorMessage(null);
      if (fallbackNotice !== undefined) {
        setInfoMessage(fallbackNotice);
      } else {
        setInfoMessage(
          'Görsel yerel algoritma ile 2B brick mozaiğe dönüştürüldü. Stud boyutu ve renk limitini anlık ayarlayabilirsiniz.',
        );
      }
      const freshPrompt =
        promptText.trim() && promptText.trim() !== lastCommittedPromptRef.current
          ? promptText.trim()
          : '';
      const imageBaseTitle = freshPrompt || uploadedImageName || '2B Brick Mozaik';
      const mosaicTitle = imageBaseTitle.includes('(2B')
        ? imageBaseTitle
        : imageBaseTitle === '2B Brick Mozaik'
          ? imageBaseTitle
          : `${imageBaseTitle} (2B Mozaik)`;
      commitNewGrid(
        grid,
        {
          title: mosaicTitle,
          description:
            'Yüklenen görselden yerel algoritma ile dönüştürülen, renk ayrımlı ve yandan geçmeli kilitli 2B brick mozaik tablosu.',
        },
        { unquantizedSource: fullSource, skipUndoPush: overrides?.skipUndoPush },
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
    overrides?: {
      style?: DesignStyle;
      scale?: ScalePreset;
      targetStuds?: number;
      printProfile?: PrintProfile;
      skipUndoPush?: boolean;
    },
  ): Promise<boolean> => {
    const imageData = await loadImageDataFromUrl(dataUrl);
    if (!imageData) return false;
    try {
      const targetStyle = overrides?.style ?? style;
      const targetScale = overrides?.scale ?? scale;
      const resolvedStuds = overrides?.targetStuds ?? targetStuds;
      const resolvedProfile = overrides?.printProfile ?? printProfile;
      const fullSource = convertImageDataTo3DSculptureGrid(
        imageData,
        targetStyle,
        targetScale,
        16,
        resolvedStuds,
        resolvedProfile,
      );
      const grid = quantizeGridColors(fullSource, maxColors);
      if (grid.voxels.size === 0) {
        setErrorMessage('Görselden geçerli 3B brick hacmi çıkarılamadı. Farklı bir görsel deneyin.');
        return false;
      }
      saved3DStateRef.current = null;
      localImageModeRef.current = 'image-3d';
      setActivePresetId(null);
      setSelectedPlateColorId(null);
      setTargetStuds(overrides?.targetStuds !== undefined ? resolvedStuds : getGridMaxDimension(grid));
      setErrorMessage(null);
      if (fallbackNotice !== undefined) {
        setInfoMessage(fallbackNotice);
      } else {
        setInfoMessage(
          'Görsel yerel 3B motor ile dönüştürüldü (AI kullanılmadı). Stil, stud boyutu ve renk sayısını anlık değiştirebilirsiniz.',
        );
      }
      const freshPrompt =
        promptText.trim() && promptText.trim() !== lastCommittedPromptRef.current
          ? promptText.trim()
          : '';
      commitNewGrid(
        grid,
        {
          title: freshPrompt || uploadedImageName || 'Yerel 3B Brick Figürü',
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

  const applyTargetStudsToActiveModel = (nextStuds: number, nextScale?: ScalePreset) => {
    const isCurrently2D = builtModel.stats.layerCount <= 1;
    const clamped = isCurrently2D
      ? Math.max(10, Math.min(36, Math.round(nextStuds)))
      : Math.max(8, Math.min(28, Math.round(nextStuds)));
    setTargetStuds(clamped);

    if (uploadedImage && localImageModeRef.current === 'image-3d') {
      void convertUploadedImageTo3DSculpture(
        uploadedImage,
        `Model boyutu ${clamped} stud olarak güncellendi.`,
        { scale: nextScale ?? scale, targetStuds: clamped, skipUndoPush: true },
      );
      return;
    }
    if (uploadedImage && localImageModeRef.current === 'image-2d') {
      void convertUploadedImageTo2DMosaic(
        uploadedImage,
        `2B mozaik boyutu ${clamped} stud olarak güncellendi.`,
        { scale: nextScale ?? scale, targetStuds: clamped, skipUndoPush: true },
      );
      return;
    }

    // Resample any active 3D/2D model (presets, AI recipes, prompt models) cleanly from unquantized source
    const baseSource = sourceUnquantizedGrid ?? cloneVoxelGrid(rawGrid);
    if (!sourceUnquantizedGrid) {
      setSourceUnquantizedGrid(baseSource);
    }
    const resampled = resampleVoxelGrid(baseSource, clamped);
    const quantized = quantizeGridColors(resampled, maxColors);
    setSelectedPlateColorId(null);
    commitNewGrid(quantized, undefined, { skipUndoPush: true });
  };

  const handlePrintProfileChange = (nextProfile: PrintProfile) => {
    if (isGenerating) return;
    setPrintProfile(nextProfile);
    if (uploadedImage && localImageModeRef.current === 'image-3d') {
      void convertUploadedImageTo3DSculpture(
        uploadedImage,
        nextProfile === 'eco'
          ? 'Ekonomik profil uygulandı — oranlar 0,9× tuğla yüksekliğine göre dengelendi.'
          : 'Standart profil uygulandı — oranlar 1,2× tuğla yüksekliğine göre dengelendi.',
        { printProfile: nextProfile, targetStuds, skipUndoPush: true },
      );
    }
  };

  const handleStyleChange = (nextStyle: DesignStyle) => {
    if (isGenerating) return;
    setStyle(nextStyle);
    if (uploadedImage && localImageModeRef.current === 'image-3d') {
      void convertUploadedImageTo3DSculpture(
        uploadedImage,
        'Tasarım stili yerel 3B modele anlık uygulandı.',
        { style: nextStyle, targetStuds, skipUndoPush: true },
      );
    }
  };

  const handleScaleChange = (nextScale: ScalePreset) => {
    if (isGenerating) return;
    setScale(nextScale);
    const isCurrently2D = builtModel.stats.layerCount <= 1;
    const presetStuds = isCurrently2D ? DEFAULT_STUDS_2D[nextScale] : DEFAULT_STUDS_3D[nextScale];
    applyTargetStudsToActiveModel(presetStuds, nextScale);
  };

  const handleTargetStudsChange = (nextStuds: number) => {
    if (isGenerating) return;
    const isCurrently2D = builtModel.stats.layerCount <= 1;
    const inferredScale: ScalePreset = isCurrently2D
      ? nextStuds <= 20
        ? 'compact'
        : nextStuds <= 28
          ? 'balanced'
          : 'detailed'
      : nextStuds <= 14
        ? 'compact'
        : nextStuds <= 19
          ? 'balanced'
          : 'detailed';
    setScale(inferredScale);
    applyTargetStudsToActiveModel(nextStuds, inferredScale);
  };

  const handleUploadedImageChange = (nextUrl: string | null, fileName?: string | null) => {
    if (isGenerating) return;
    setUploadedImage(nextUrl);
    if (!nextUrl) {
      setUploadedImageName(null);
      decodedImageCacheRef.current = null;
      localImageModeRef.current = null;
    } else {
      const formatted = formatImageFileTitle(fileName);
      if (fileName !== undefined) {
        setUploadedImageName(formatted);
      }
      // If prompt box still holds the prompt of an earlier completed model, clear it
      // so the previous model's name (e.g. "kalpli kupa") never leaks onto this new image!
      if (promptText.trim() && promptText.trim() === lastCommittedPromptRef.current) {
        setPromptText('');
      }
    }
  };

  const generateLocal3DFromPrompt = (
    promptInput: string,
    variationSeed?: number,
    notice?: string,
  ) => {
    const cleanedPrompt = promptInput.trim();
    if (cleanedPrompt) {
      lastCommittedPromptRef.current = cleanedPrompt;
    }
    const recipe = generateLocal3DModelFromPrompt({
      prompt: promptInput,
      style,
      scale,
      maxColors,
      variationSeed,
    });
    const fullSource = rasterizeRecipe(recipe, 16);
    const desiredStuds = Math.max(
      8,
      Math.min(28, targetStuds > 28 ? DEFAULT_STUDS_3D[scale] : targetStuds),
    );
    const sized =
      getGridMaxDimension(fullSource) === desiredStuds
        ? fullSource
        : resampleVoxelGrid(fullSource, desiredStuds);
    const nextGrid = quantizeGridColors(sized, maxColors);
    saved3DStateRef.current = null;
    localImageModeRef.current = null;
    setActivePresetId(null);
    setSelectedPlateColorId(null);
    setTargetStuds(desiredStuds);
    setErrorMessage(null);
    setBuildAnimNonce((n) => n + 1);
    setInfoMessage(
      notice ??
        'Yerel 3B motor ile model oluşturuldu (AI kullanılmadı). Stud boyutunu ve renk sayısını anlık ayarlayabilirsiniz.',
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

  const handleGenerateAi = async (options?: { variation?: boolean; refineCurrent?: boolean }) => {
    if (isGenerating) return;
    const variation = Boolean(options?.variation);
    const refineCurrent = Boolean(options?.refineCurrent);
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

      const refineFromModel =
        refineCurrent && modelMeta.title
          ? {
              title: modelMeta.title,
              description: modelMeta.description,
              dimensions: `${builtModel.stats.widthStuds}x${builtModel.stats.depthStuds}x${builtModel.stats.heightLayers} stud`,
              colors: Array.from(new Set(builtModel.bom.map((b) => b.colorId))).slice(0, 8),
            }
          : undefined;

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
          targetStuds: Math.max(8, Math.min(28, targetStuds)),
          maxColors,
          variationSeed: nextVariationSeed,
          refineFromModel,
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
            `${prefix}Yüklenen görsel yerel 3B motor ile 3B brick figüre dönüştürüldü.`,
          );
          return;
        }
        generateLocal3DFromPrompt(
          effectivePrompt,
          nextVariationSeed,
          `${prefix}Tarifiniz yerel 3B motor ile 3B brick modele dönüştürüldü.`,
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
      setTargetStuds(getGridMaxDimension(fullSource));
      setBuildAnimNonce((n) => n + 1);
      if (trimmed) {
        lastCommittedPromptRef.current = trimmed;
      }
      const resolvedAiTitle =
        data.recipe.title?.trim() || trimmed || uploadedImageName || '3B Brick Modeli';
      commitNewGrid(
        nextGrid,
        {
          title: resolvedAiTitle,
          description: data.recipe.description || 'AI destekli 3B brick modeli.',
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

  const handleGenerateLocal3D = (preferImage = false) => {
    if (isGenerating) return;
    setErrorMessage(null);
    const studs3D = Math.max(8, Math.min(28, targetStuds > 28 ? DEFAULT_STUDS_3D[scale] : targetStuds));
    const trimmed = promptText.trim();
    if (uploadedImage && (preferImage || !trimmed)) {
      void convertUploadedImageTo3DSculpture(uploadedImage, undefined, { targetStuds: studs3D });
      return;
    }
    const effectivePrompt = trimmed || modelMeta.title || 'Özel 3B Figür';
    const nextSeed = variationCount + 1;
    setVariationCount(nextSeed);
    generateLocal3DFromPrompt(effectivePrompt, nextSeed);
  };

  const handleConvertLocalImage = () => {
    if (isGenerating || !uploadedImage) return;
    setErrorMessage(null);
    if (rawGrid.height > 1) {
      saved3DStateRef.current = {
        grid: cloneVoxelGrid(rawGrid),
        unquantized: sourceUnquantizedGrid ? cloneVoxelGrid(sourceUnquantizedGrid) : null,
        meta: { ...modelMeta },
        presetId: activePresetId,
        localMode: localImageModeRef.current,
        studs: targetStuds,
      };
    }
    void convertUploadedImageTo2DMosaic(
      uploadedImage,
      'Görsel yerel algoritma ile 2B brick mozaiğe dönüştürüldü (AI kullanılmadı).',
      { targetStuds: DEFAULT_STUDS_2D[scale] },
    );
  };

  const handleSwitchDimension = (target: '3d' | '2d') => {
    if (isGenerating) return;
    const isCurrently2D = builtModel.stats.layerCount <= 1;
    if (target === '2d' && !isCurrently2D) {
      setErrorMessage(null);
      saved3DStateRef.current = {
        grid: cloneVoxelGrid(rawGrid),
        unquantized: sourceUnquantizedGrid ? cloneVoxelGrid(sourceUnquantizedGrid) : null,
        meta: { ...modelMeta },
        presetId: activePresetId,
        localMode: localImageModeRef.current,
        studs: targetStuds,
      };
      if (uploadedImage && localImageModeRef.current === 'image-3d') {
        void convertUploadedImageTo2DMosaic(
          uploadedImage,
          '2B mozaik moduna geçildi. Stud boyutunu ve renk sayısını anlık ayarlayabilirsiniz.',
          { targetStuds: DEFAULT_STUDS_2D[scale] },
        );
        return;
      }
      const full2D = project3DGridTo2DMosaicGrid(connectedRawGrid, 16);
      const quantized2D = quantizeGridColors(full2D, maxColors);
      localImageModeRef.current = null;
      setActivePresetId(null);
      setSelectedPlateColorId(null);
      setTargetStuds(getGridMaxDimension(quantized2D));
      setInfoMessage('Model 2B mozaik görünümüne dönüştürüldü.');
      commitNewGrid(
        quantized2D,
        {
          title: modelMeta.title.includes('(2B') ? modelMeta.title : `${modelMeta.title} (2B Mozaik)`,
          description: 'Renk bazlı ayrı baskı için 2B mozaik görünümü.',
        },
        { unquantizedSource: full2D },
      );
    } else if (target === '3d' && isCurrently2D) {
      setErrorMessage(null);
      if (saved3DStateRef.current) {
        const restored = saved3DStateRef.current;
        saved3DStateRef.current = null;
        localImageModeRef.current = restored.localMode;
        setActivePresetId(restored.presetId);
        setSelectedPlateColorId(null);
        setTargetStuds(restored.studs);
        setInfoMessage('3B figür görünümüne geri dönüldü.');
        commitNewGrid(restored.grid, restored.meta, {
          unquantizedSource: restored.unquantized,
        });
      } else if (uploadedImage) {
        void convertUploadedImageTo3DSculpture(uploadedImage, undefined, {
          targetStuds: DEFAULT_STUDS_3D[scale],
        });
      } else {
        generateLocal3DFromPrompt(promptText.trim() || modelMeta.title);
      }
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#F7F7F5] text-[#1E2022]">
      {/* Top Bar Contract: Single Row on Desktop (Brand | 4 Nav Tabs | 1 Primary Action), clean 2-row wrap on mobile */}
      <header className="shrink-0 bg-white border-b border-[#E4E4DF] px-4 lg:px-6 flex flex-wrap md:flex-nowrap items-center justify-between gap-x-4 md:gap-x-6 md:h-14">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('studio')}
          className="order-1 h-12 md:h-full inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span
            aria-hidden="true"
            className="w-7 h-7 rounded-md bg-[#D9381E] grid grid-cols-2 gap-0.5 p-1.5 shrink-0 shadow-2xs"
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

        {/* Zone 2: 4 Clean Single-Line Navigation Tabs */}
        <nav
          aria-label="Ana sekmeler"
          className="order-3 md:order-2 w-full md:w-auto flex items-center overflow-x-auto no-scrollbar h-10 md:h-full border-t border-[#EFEFEA] md:border-t-0 -mx-4 px-4 md:mx-0 md:px-0"
        >
          <div role="tablist" aria-label="Çalışma sekmeleri" className="flex items-center justify-between md:justify-start w-full md:w-auto gap-1 sm:gap-5 h-full">
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={`relative h-full inline-flex items-center px-1.5 sm:px-2 text-[11.5px] sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
        <div className="order-2 md:order-3 h-12 md:h-full shrink-0 flex items-center gap-2.5">
          <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F4F4F0] text-[11px] font-mono tabular-nums text-[#5C6166]">
            {printProfile === 'eco' ? 'Ekonomik' : 'Standart'} · ~{builtModel.stats.estimatedGramsPla} g
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('print')}
            className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-[#1E2022] hover:bg-[#34383C] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            STL Dışa Aktar
          </button>
        </div>
      </header>

      {/* Active Workspace Tab */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'studio' && (
          <div key="tab-studio" className="h-full w-full bk-tab-enter">
            <StudioTab
              model={builtModel}
              activePresetId={activePresetId}
              promptText={promptText}
              onPromptTextChange={setPromptText}
              uploadedImage={uploadedImage}
              uploadedImageName={uploadedImageName}
              onUploadedImageChange={handleUploadedImageChange}
              style={style}
              onStyleChange={handleStyleChange}
              scale={scale}
              onScaleChange={handleScaleChange}
              targetStuds={targetStuds}
              onTargetStudsChange={handleTargetStudsChange}
              maxColors={maxColors}
              onMaxColorsChange={handleMaxColorsChange}
              hollowEnabled={hollowEnabled}
              onHollowToggle={setHollowEnabled}
              sideLocksEnabled={sideLocksEnabled}
              onSideLocksToggle={setSideLocksEnabled}
              printProfile={printProfile}
              onPrintProfileChange={handlePrintProfileChange}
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
              buildAnimNonce={buildAnimNonce}
              onReplayBuildAnim={() => setBuildAnimNonce((n) => n + 1)}
              lastSavedAt={lastSavedAt}
              onExportProjectJson={handleExportProjectJson}
              onImportProjectJson={handleImportProjectJson}
            />
          </div>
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
            {activeTab === 'assembly' && (
              <div key="tab-assembly" className="h-full w-full bk-tab-enter">
                <AssemblyTab model={builtModel} />
              </div>
            )}

            {activeTab === 'editor' && (
              <div key="tab-editor" className="h-full w-full bk-tab-enter">
                <EditorTab
                  model={builtModel}
                  onGridCommit={(next, isStrokeContinuation) => {
                    localImageModeRef.current = null;
                    setActivePresetId(null);
                    setTargetStuds(getGridMaxDimension(next));
                    commitNewGrid(next, undefined, {
                      skipUndoPush: Boolean(isStrokeContinuation),
                      unquantizedSource: null,
                    });
                  }}
                  canUndo={undoStack.length > 0}
                  canRedo={redoStack.length > 0}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  autoBridgedCount={autoBridgedCount}
                />
              </div>
            )}

            {activeTab === 'print' && (
              <div key="tab-print" className="h-full w-full bk-tab-enter">
                <PrintExportTab
                  model={builtModel}
                  exportMode={exportMode}
                  onExportModeChange={setExportMode}
                  printProfile={printProfile}
                  onPrintProfileChange={handlePrintProfileChange}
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
              </div>
            )}
          </Suspense>
        )}
      </div>
    </div>
  );
}
