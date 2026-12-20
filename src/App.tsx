import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, MonitorDown, Sparkles } from 'lucide-react';
import { CREATOR_INFO } from './config/creator';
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
  autoEnhancePhotoImageData,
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
import { DesktopAiModal } from './components/DesktopAiModal';
import { useI18n } from './i18n/i18n';
import { getLocalizedColorName, getLocalizedModelMeta } from './i18n/catalog';
import { buildAiRequestHeaders, loadUserGeminiApiKey } from './utils/userApiKey';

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

const NAV_TABS: Array<{ key: TabKey; tr: string; en: string }> = [
  { key: 'studio', tr: 'Stüdyo', en: 'Studio' },
  { key: 'assembly', tr: 'Montaj Kılavuzu', en: 'Assembly Guide' },
  { key: 'editor', tr: 'Katman Editörü', en: 'Layer Editor' },
  { key: 'print', tr: 'Baskı & STL', en: 'Print & STL' },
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

function formatImageFileTitle(fileName?: string | null, lang: 'tr' | 'en' = 'tr'): string | null {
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
  return clipped.charAt(0).toLocaleUpperCase(lang === 'en' ? 'en-US' : 'tr-TR') + clipped.slice(1);
}

interface HistoryEntry {
  grid: VoxelGrid;
  meta: { title: string; description: string };
  unquantizedSource: VoxelGrid | null;
  localMode: 'image-3d' | 'image-2d' | null;
}

export default function App() {
  const { lang, setLang, tx } = useI18n();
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
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);

  // Studio controls
  const [promptText, setPromptText] = useState(() => initialBoot.saved?.promptText ?? '');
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
      ? new Date(initialBoot.saved.savedAt).toLocaleTimeString(lang === 'en' ? 'en-US' : 'tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
        })
      : null,
  );
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [serverAiConfigured, setServerAiConfigured] = useState<boolean>(false);
  const [byokBackendSupported, setByokBackendSupported] = useState<boolean>(true);
  const [userApiKey, setUserApiKey] = useState<string>(() => loadUserGeminiApiKey().key);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [desktopAiModalOpen, setDesktopAiModalOpen] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<number>(0);
  const imageTaskSeqRef = useRef<number>(0);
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

  const refreshAiHealth = useCallback(async () => {
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      const d = r.ok
        ? ((await r.json()) as {
            aiConfigured?: boolean;
            serverAiConfigured?: boolean;
            byokSupported?: boolean;
            mode?: string;
          })
        : null;
      const hostKey = Boolean(d && (d.serverAiConfigured === true || d.aiConfigured === true));
      const supportsByok = Boolean(d && d.mode !== 'static' && d.byokSupported !== false);
      setServerAiConfigured(hostKey);
      setByokBackendSupported(supportsByok);
      setAiAvailable(hostKey);
    } catch {
      setServerAiConfigured(false);
      setByokBackendSupported(false);
      setAiAvailable(false);
    }
  }, []);

  useEffect(() => {
    void refreshAiHealth();
    return () => {
      activeRequestIdRef.current += 1;
      imageTaskSeqRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, [refreshAiHealth]);

  const effectiveAiAvailable: boolean | null =
    aiAvailable === null
      ? null
      : serverAiConfigured || (Boolean(userApiKey) && byokBackendSupported);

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
          new Date().toLocaleTimeString(lang === 'en' ? 'en-US' : 'tr-TR', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        );
      }
    }, 550);
    return () => window.clearTimeout(timer);
  }, [
    lang,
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

  // Derived physical 3D brick model (reactive to grid edits, hollowing, side-locks, pitch, tolerance, print profile & language)
  const localizedMeta = useMemo(
    () => getLocalizedModelMeta(activePresetId, modelMeta, lang),
    [activePresetId, modelMeta, lang],
  );

  const deferredPitchMm = useDeferredValue(pitchMm);
  const deferredToleranceMm = useDeferredValue(toleranceMm);
  const builtModel = useMemo(() => {
    const base = buildModelFromGrid(connectedRawGrid, localizedMeta, {
      hollowEnabled,
      sideLocksEnabled,
      pitchMm: deferredPitchMm,
      toleranceMm: deferredToleranceMm,
      printProfile,
      skipConnectivity: true,
    });
    if (lang === 'tr') return base;
    return {
      ...base,
      bom: base.bom.map((row) => ({
        ...row,
        colorName: getLocalizedColorName(row.colorId, row.colorName, lang),
        typeLabel: row.typeLabel.replace(/ \(Kilitli\)$/, ' (Locked)'),
      })),
    };
  }, [connectedRawGrid, localizedMeta, hollowEnabled, sideLocksEnabled, deferredPitchMm, deferredToleranceMm, printProfile, lang]);

  const commitNewGrid = useCallback(
    (
      nextGrid: VoxelGrid,
      nextMeta?: { title: string; description: string },
      options?: { skipUndoPush?: boolean; unquantizedSource?: VoxelGrid | null },
    ) => {
      if (!options?.skipUndoPush) {
        setUndoStack((prev) => [
          ...prev.slice(-24),
          {
            grid: cloneVoxelGrid(rawGrid),
            meta: { ...modelMeta },
            unquantizedSource: sourceUnquantizedGrid ? cloneVoxelGrid(sourceUnquantizedGrid) : null,
            localMode: localImageModeRef.current,
          },
        ]);
        setRedoStack([]);
      }
      if (options && 'unquantizedSource' in options) {
        setSourceUnquantizedGrid(options.unquantizedSource ?? null);
      }
      setRawGrid(nextGrid);
      if (nextMeta) setModelMeta(nextMeta);
    },
    [rawGrid, modelMeta, sourceUnquantizedGrid],
  );

  const abortInFlightAi = () => {
    activeRequestIdRef.current += 1;
    imageTaskSeqRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    imageTaskSeqRef.current += 1;
    localImageModeRef.current = previous.localMode;
    setRedoStack((r) => [
      ...r,
      {
        grid: cloneVoxelGrid(rawGrid),
        meta: { ...modelMeta },
        unquantizedSource: sourceUnquantizedGrid ? cloneVoxelGrid(sourceUnquantizedGrid) : null,
        localMode: localImageModeRef.current,
      },
    ]);
    setUndoStack((u) => u.slice(0, -1));
    setSourceUnquantizedGrid(previous.unquantizedSource);
    setRawGrid(previous.grid);
    setModelMeta(previous.meta);
    setTargetStuds(getGridMaxDimension(previous.grid));
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    imageTaskSeqRef.current += 1;
    localImageModeRef.current = next.localMode;
    setUndoStack((u) => [
      ...u,
      {
        grid: cloneVoxelGrid(rawGrid),
        meta: { ...modelMeta },
        unquantizedSource: sourceUnquantizedGrid ? cloneVoxelGrid(sourceUnquantizedGrid) : null,
        localMode: localImageModeRef.current,
      },
    ]);
    setRedoStack((r) => r.slice(0, -1));
    setSourceUnquantizedGrid(next.unquantizedSource);
    setRawGrid(next.grid);
    setModelMeta(next.meta);
    setTargetStuds(getGridMaxDimension(next.grid));
  };

  const handleSelectPreset = (presetId: string) => {
    if (isGenerating) return;
    const found = PRESET_TEMPLATES.find((p) => p.id === presetId);
    if (!found) return;
    imageTaskSeqRef.current += 1;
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
    downloadBlob(blob, `${slugifyTurkish(localizedMeta.title)}.brickkitchen.json`);
    setErrorMessage(null);
    setInfoMessage(
      tx(
        `"${localizedMeta.title}" projesi JSON dosyası olarak indirildi.`,
        `Exported "${localizedMeta.title}" as a project JSON file.`,
      ),
    );
  };

  const handleImportProjectJson = async (file: File) => {
    if (isGenerating) return;
    if (file.size > 8 * 1024 * 1024) {
      setErrorMessage(tx('Proje dosyası 8 MB sınırını aşıyor.', 'Project file exceeds the 8 MB limit.'));
      return;
    }
    try {
      const text = await file.text();
      const loaded = parseProjectFromJson(text);
      if (!loaded) {
        setErrorMessage(
          tx(
            "Geçerli bir Brick'kitchen (.json) proje dosyası okunamadı.",
            "Could not read a valid Brick'kitchen (.json) project file.",
          ),
        );
        return;
      }
      saved3DStateRef.current = null;
      imageTaskSeqRef.current += 1;
      localImageModeRef.current = null;
      setActivePresetId(loaded.activePresetId);
      setPromptText(loaded.promptText);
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
      setInfoMessage(
        tx(
          `"${loaded.title}" projesi başarıyla yüklendi.`,
          `Loaded project "${loaded.title}" successfully.`,
        ),
      );
      setBuildAnimNonce((n) => n + 1);
      commitNewGrid(
        loaded.rawGrid,
        { title: loaded.title, description: loaded.description },
        { unquantizedSource: loaded.sourceUnquantizedGrid },
      );
    } catch {
      setErrorMessage(
        tx('Proje dosyası okunurken bir hata oluştu.', 'An error occurred while reading the project file.'),
      );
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
      commitNewGrid(quantizeGridColors(base, nextLimit), undefined, { skipUndoPush: true });
    } else if (activePresetId) {
      const found = PRESET_TEMPLATES.find((p) => p.id === activePresetId);
      if (found) {
        const fullSource = rasterizeRecipe(found.recipe, 16);
        const base =
          getGridMaxDimension(fullSource) === targetStuds
            ? fullSource
            : resampleVoxelGrid(fullSource, targetStuds);
        commitNewGrid(quantizeGridColors(base, nextLimit), undefined, {
          skipUndoPush: true,
          unquantizedSource: fullSource,
        });
      }
    } else {
      const snapshot = cloneVoxelGrid(rawGrid);
      commitNewGrid(quantizeGridColors(snapshot, nextLimit), undefined, {
        unquantizedSource: snapshot,
      });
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
        setErrorMessage(
          tx(
            'Görsel dönüştürme zaman aşımına uğradı. Lütfen daha küçük bir görsel deneyin.',
            'Image conversion timed out. Please try a smaller image.',
          ),
        );
        finish(null);
      }, 8000);

      const processLoadedImage = (img: HTMLImageElement) => {
        if (settled) return;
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
            setErrorMessage(tx('Görsel işlenirken bir sorun oluştu.', 'Failed to process the image.'));
            finish(null);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          finish(ctx.getImageData(0, 0, canvas.width, canvas.height));
        } catch {
          setErrorMessage(
            tx(
              'Görsel işlenirken beklenmeyen bir hata oluştu.',
              'An unexpected error occurred while processing the image.',
            ),
          );
          finish(null);
        }
      };

      const img = new Image();
      img.onload = () => processLoadedImage(img);
      img.onerror = () => {
        setErrorMessage(tx('Görsel işlenirken bir sorun oluştu.', 'Failed to load the image.'));
        finish(null);
      };
      img.src = dataUrl;
      if (img.complete && img.naturalWidth > 0) {
        processLoadedImage(img);
      }
    });
  }, [tx]);

  const convertUploadedImageTo2DMosaic = async (
    dataUrl: string,
    fallbackNotice?: string,
    overrides?: { scale?: ScalePreset; targetStuds?: number; skipUndoPush?: boolean },
  ): Promise<boolean> => {
    const taskSeq = ++imageTaskSeqRef.current;
    const imageData = await loadImageDataFromUrl(dataUrl);
    if (!imageData || imageTaskSeqRef.current !== taskSeq) return false;
    try {
      const targetScale = overrides?.scale ?? scale;
      const resolvedStuds = overrides?.targetStuds ?? DEFAULT_STUDS_2D[targetScale];
      const fullSource = convertImageDataTo2DMosaicGrid(imageData, targetScale, 16, resolvedStuds);
      const grid = quantizeGridColors(fullSource, maxColors);
      if (grid.voxels.size === 0) {
        setErrorMessage(
          tx(
            'Görselden geçerli brick pikseli çıkarılamadı. Farklı bir görsel deneyin.',
            'Could not extract valid brick pixels from this image. Try another image.',
          ),
        );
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
          tx(
            'Görsel yerel algoritma ile 2B brick mozaiğe dönüştürüldü. Stud boyutu ve renk limitini anlık ayarlayabilirsiniz.',
            'Converted image into a 2D brick mosaic offline. Adjust stud resolution and color limit live.',
          ),
        );
      }
      const freshPrompt =
        promptText.trim() && promptText.trim() !== lastCommittedPromptRef.current
          ? promptText.trim()
          : '';
      const defaultMosaic = tx('2B Brick Mozaik', '2D Brick Mosaic');
      const imageBaseTitle = freshPrompt || uploadedImageName || defaultMosaic;
      const mosaicSuffix = tx('(2B Mozaik)', '(2D Mosaic)');
      const mosaicTitle =
        imageBaseTitle.includes('(2B') || imageBaseTitle.includes('(2D')
          ? imageBaseTitle
          : imageBaseTitle === defaultMosaic
            ? imageBaseTitle
            : `${imageBaseTitle} ${mosaicSuffix}`;
      commitNewGrid(
        grid,
        {
          title: mosaicTitle,
          description: tx(
            'Yüklenen görselden yerel algoritma ile dönüştürülen, renk ayrımlı ve yandan geçmeli kilitli 2B brick mozaik tablosu.',
            'Color-separated, side-locked 2D brick mosaic generated locally from your uploaded image.',
          ),
        },
        { unquantizedSource: fullSource, skipUndoPush: overrides?.skipUndoPush },
      );
      return true;
    } catch {
      setErrorMessage(
        tx(
          'Görsel mozaik olarak dönüştürülürken beklenmeyen bir hata oluştu.',
          'An unexpected error occurred while converting the image to a 2D mosaic.',
        ),
      );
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
    const taskSeq = ++imageTaskSeqRef.current;
    const imageData = await loadImageDataFromUrl(dataUrl);
    if (!imageData || imageTaskSeqRef.current !== taskSeq) return false;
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
        setErrorMessage(
          tx(
            'Görselden geçerli 3B brick hacmi çıkarılamadı. Farklı bir görsel deneyin.',
            'Could not extract a valid 3D brick volume from this image. Try another image.',
          ),
        );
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
          tx(
            'Görsel yerel 3B motor ile dönüştürüldü (AI kullanılmadı). Stil, stud boyutu ve renk sayısını anlık değiştirebilirsiniz.',
            'Image converted with the offline 3D engine (no AI used). Adjust style, stud size, and color count live.',
          ),
        );
      }
      const freshPrompt =
        promptText.trim() && promptText.trim() !== lastCommittedPromptRef.current
          ? promptText.trim()
          : '';
      commitNewGrid(
        grid,
        {
          title: freshPrompt || uploadedImageName || tx('Yerel 3B Brick Figürü', 'Local 3D Brick Figure'),
          description: tx(
            'Yüklenen görselden yerel 3B derinlik algoritması ile oluşturulan çok katmanlı 3B brick heykeli.',
            'Multi-layer 3D brick sculpture generated offline from your uploaded image.',
          ),
        },
        { unquantizedSource: fullSource, skipUndoPush: overrides?.skipUndoPush },
      );
      return true;
    } catch {
      setErrorMessage(
        tx(
          'Görsel 3B figüre dönüştürülürken beklenmeyen bir hata oluştu.',
          'An unexpected error occurred while converting the image to 3D.',
        ),
      );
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
        tx(
          `Model boyutu ${clamped} stud olarak güncellendi.`,
          `Model resolution updated to ${clamped} studs.`,
        ),
        { scale: nextScale ?? scale, targetStuds: clamped, skipUndoPush: true },
      );
      return;
    }
    if (uploadedImage && localImageModeRef.current === 'image-2d') {
      void convertUploadedImageTo2DMosaic(
        uploadedImage,
        tx(
          `2B mozaik boyutu ${clamped} stud olarak güncellendi.`,
          `2D mosaic resolution updated to ${clamped} studs.`,
        ),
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
          ? tx(
              'Ekonomik profil uygulandı — oranlar 0,9× tuğla yüksekliğine göre dengelendi.',
              'Eco profile applied — proportions balanced for 0.9× brick height.',
            )
          : tx(
              'Standart profil uygulandı — oranlar 1,2× tuğla yüksekliğine göre dengelendi.',
              'Standard profile applied — proportions balanced for 1.2× brick height.',
            ),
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
        tx(
          'Tasarım stili yerel 3B modele anlık uygulandı.',
          'Design style applied live to the offline 3D model.',
        ),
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
      imageTaskSeqRef.current += 1;
      setUploadedImageName(null);
      decodedImageCacheRef.current = null;
      localImageModeRef.current = null;
    } else {
      const formatted = formatImageFileTitle(fileName, lang);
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
      language: lang,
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
    imageTaskSeqRef.current += 1;
    saved3DStateRef.current = null;
    localImageModeRef.current = null;
    setActivePresetId(null);
    setSelectedPlateColorId(null);
    setTargetStuds(desiredStuds);
    setErrorMessage(null);
    setBuildAnimNonce((n) => n + 1);
    setInfoMessage(
      notice ??
        tx(
          'Yerel 3B motor ile model oluşturuldu (AI kullanılmadı). Stud boyutunu ve renk sayısını anlık ayarlayabilirsiniz.',
          'Generated 3D model offline (no AI used). Adjust stud size and color count live.',
        ),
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
    setInfoMessage(tx('AI üretimi iptal edildi.', 'AI generation cancelled.'));
  };

  const handleGenerateAi = async (options?: { variation?: boolean; refineCurrent?: boolean }) => {
    if (isGenerating) return;
    const variation = Boolean(options?.variation);
    const refineCurrent = Boolean(options?.refineCurrent);
    const trimmed = promptText.trim();
    const effectivePrompt =
      trimmed ||
      (variation && localizedMeta.title
        ? `${localizedMeta.title} — ${tx('yeni 3B varyasyon', 'new 3D variation')}`
        : '');

    if (!effectivePrompt && !uploadedImage) {
      setErrorMessage(
        tx(
          'Başlamak için bir metin tarifi yazın (örn. "oturan turuncu kedi") veya bir görsel yükleyin.',
          'Write a prompt (e.g. "sitting orange cat") or upload an image to begin.',
        ),
      );
      return;
    }

    // In static/offline deployments without a backend AI proxy or key, run local 3D directly with zero 404s
    if (!effectiveAiAvailable) {
      const nextSeed = variation ? variationCount + 1 : undefined;
      if (variation) setVariationCount((v) => v + 1);
      if (uploadedImage) {
        await convertUploadedImageTo3DSculpture(uploadedImage);
        return;
      }
      generateLocal3DFromPrompt(effectivePrompt, nextSeed);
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
      let imageForAi = uploadedImage ?? undefined;
      let imageMimeType = 'image/png';
      if (uploadedImage && uploadedImage.startsWith('data:')) {
        const mimeMatch = uploadedImage.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        if (mimeMatch) imageMimeType = mimeMatch[1];
        // Gently brighten dark / low-contrast / hazy selfies for Gemini vision (keeps original thumbnail intact)
        const imgData = await loadImageDataFromUrl(uploadedImage);
        if (activeRequestIdRef.current !== reqId) return;
        if (imgData) {
          const enhanced = autoEnhancePhotoImageData(imgData);
          if (enhanced !== imgData) {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = enhanced.width;
              canvas.height = enhanced.height;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                const pixels =
                  enhanced.data instanceof Uint8ClampedArray
                    ? new Uint8ClampedArray(enhanced.data)
                    : new Uint8ClampedArray(enhanced.data);
                ctx.putImageData(new ImageData(pixels, enhanced.width, enhanced.height), 0, 0);
                imageForAi = canvas.toDataURL('image/jpeg', 0.9);
                imageMimeType = 'image/jpeg';
              }
            } catch {
              // fallback silently to original image
            }
          }
        }
      }

      const refineFromModel =
        refineCurrent && localizedMeta.title
          ? {
              title: localizedMeta.title,
              description: localizedMeta.description,
              dimensions: `${builtModel.stats.widthStuds}x${builtModel.stats.depthStuds}x${builtModel.stats.heightLayers} stud`,
              colors: Array.from(new Set(builtModel.bom.map((b) => b.colorId))).slice(0, 8),
            }
          : undefined;

      const response = await fetch('/api/generate-brick-model', {
        method: 'POST',
        headers: buildAiRequestHeaders(userApiKey),
        signal: controller.signal,
        body: JSON.stringify({
          prompt: effectivePrompt,
          imageBase64: imageForAi,
          imageMimeType,
          style,
          scale,
          targetStuds: Math.max(8, Math.min(28, targetStuds)),
          maxColors,
          variationSeed: nextVariationSeed,
          refineFromModel,
          language: lang,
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
          : tx('AI servisi şu an yanıt veremediği için ', 'AI backend unavailable — ');
        if (uploadedImage) {
          await convertUploadedImageTo3DSculpture(
            uploadedImage,
            tx(
              `${prefix}Yüklenen görsel yerel 3B motor ile 3B brick figüre dönüştürüldü.`,
              `${prefix}converted your image into a 3D brick figure using the offline 3D engine.`,
            ),
          );
          return;
        }
        generateLocal3DFromPrompt(
          effectivePrompt,
          nextVariationSeed,
          tx(
            `${prefix}Tarifiniz yerel 3B motor ile 3B brick modele dönüştürüldü.`,
            `${prefix}generated a 3D brick model from your prompt using the offline 3D engine.`,
          ),
        );
        return;
      }

      const fullSource = rasterizeRecipe(data.recipe, 16);
      const nextGrid = quantizeGridColors(fullSource, maxColors);
      if (nextGrid.voxels.size === 0) {
        if (uploadedImage) {
          await convertUploadedImageTo3DSculpture(
            uploadedImage,
            tx(
              'AI çıktısı oluşturulamadı; yüklenen görsel yerel 3B motor ile 3B brick figüre dönüştürüldü.',
              'AI output was empty; converted your image with the offline 3D engine.',
            ),
          );
          return;
        }
        generateLocal3DFromPrompt(
          effectivePrompt,
          nextVariationSeed,
          tx(
            'AI çıktısı oluşturulamadı; tarifiniz yerel 3B motor ile 3B brick modele dönüştürüldü.',
            'AI output was empty; generated a 3D brick model with the offline 3D engine.',
          ),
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
        data.recipe.title?.trim() || trimmed || uploadedImageName || tx('3B Brick Modeli', '3D Brick Model');
      commitNewGrid(
        nextGrid,
        {
          title: resolvedAiTitle,
          description: data.recipe.description || tx('AI destekli 3B brick modeli.', 'AI-generated 3D brick model.'),
        },
        { unquantizedSource: fullSource },
      );
    } catch (err: unknown) {
      if (activeRequestIdRef.current !== reqId) return;
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      const fallbackBase = aborted
        ? tx('AI isteği zaman aşımına uğradığı için ', 'AI request timed out — ')
        : tx('AI servisine ulaşılamadığı için ', 'AI service unreachable — ');
      if (uploadedImage) {
        await convertUploadedImageTo3DSculpture(
          uploadedImage,
          tx(
            `${fallbackBase}yüklenen görsel yerel 3B motor ile 3B brick figüre dönüştürüldü.`,
            `${fallbackBase}converted your image using the offline 3D engine.`,
          ),
        );
        return;
      }
      generateLocal3DFromPrompt(
        effectivePrompt,
        nextVariationSeed,
        tx(
          `${fallbackBase}tarifiniz yerel 3B motor ile 3B brick modele dönüştürüldü.`,
          `${fallbackBase}generated your 3D brick model using the offline 3D engine.`,
        ),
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
    const effectivePrompt = trimmed || localizedMeta.title || tx('Özel 3B Figür', 'Custom 3D Figure');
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
      tx(
        'Görsel yerel algoritma ile 2B brick mozaiğe dönüştürüldü (AI kullanılmadı).',
        'Converted image into a 2D brick mosaic offline (no AI used).',
      ),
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
          tx(
            '2B mozaik moduna geçildi. Stud boyutunu ve renk sayısını anlık ayarlayabilirsiniz.',
            'Switched to 2D mosaic mode. Adjust stud size and color count live.',
          ),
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
      setInfoMessage(tx('Model 2B mozaik görünümüne dönüştürüldü.', 'Converted model to 2D mosaic view.'));
      commitNewGrid(
        quantized2D,
        {
          title:
            localizedMeta.title.includes('(2B') || localizedMeta.title.includes('(2D')
              ? localizedMeta.title
              : `${localizedMeta.title} ${tx('(2B Mozaik)', '(2D Mosaic)')}`,
          description: tx(
            'Renk bazlı ayrı baskı için 2B mozaik görünümü.',
            'Color-separated 2D mosaic projection ready for flat printing.',
          ),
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
        setInfoMessage(tx('3B figür görünümüne geri dönüldü.', 'Restored 3D figure view.'));
        commitNewGrid(restored.grid, restored.meta, {
          unquantizedSource: restored.unquantized,
        });
      } else if (uploadedImage) {
        void convertUploadedImageTo3DSculpture(uploadedImage, undefined, {
          targetStuds: DEFAULT_STUDS_3D[scale],
        });
      } else {
        generateLocal3DFromPrompt(promptText.trim() || localizedMeta.title);
      }
    }
  };

  const isElectron =
    typeof window !== 'undefined' && Boolean(window.brickKitchenDesktop?.isElectron);

  return (
    <div className="flex flex-col min-h-dvh lg:h-dvh w-full overflow-x-clip lg:overflow-hidden bg-[#F7F7F5] text-[#1E2022]">
      {/* Top Bar Contract: Single Row on Desktop (Brand | 4 Nav Tabs | 1 Primary Action), sticky 2-row wrap on mobile */}
      <header className="sticky top-0 z-30 lg:static shrink-0 bg-white border-b border-[#E4E4DF] px-3 sm:px-4 xl:px-6 flex flex-wrap md:flex-nowrap items-center justify-between gap-x-2 sm:gap-x-3 xl:gap-x-5 md:h-14">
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
          aria-label={tx('Ana sekmeler', 'Main tabs')}
          className="order-3 md:order-2 w-full md:w-auto flex items-center overflow-x-auto no-scrollbar h-10 md:h-full border-t border-[#EFEFEA] md:border-t-0 -mx-3 px-3 sm:-mx-4 sm:px-4 md:mx-0 md:px-0"
        >
          <div
            role="tablist"
            aria-label={tx('Çalışma sekmeleri', 'Workspace tabs')}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              const idx = NAV_TABS.findIndex((t) => t.key === activeTab);
              const nextIdx =
                e.key === 'ArrowRight'
                  ? (idx + 1) % NAV_TABS.length
                  : (idx - 1 + NAV_TABS.length) % NAV_TABS.length;
              setActiveTab(NAV_TABS[nextIdx].key);
            }}
            className="flex items-center justify-between md:justify-start w-full md:w-auto gap-1 sm:gap-2 xl:gap-5 h-full"
          >
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  id={`bk-tab-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`bk-panel-${tab.key}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setActiveTab(tab.key)}
                  className={`relative h-full inline-flex items-center px-1.5 xl:px-2 text-[11.5px] sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-[#1E2022] font-semibold'
                      : 'text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  {lang === 'en' ? tab.en : tab.tr}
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

        {/* Zone 3: Desktop App Download (web only) + AI Mode Status (hidden when server key active) + Language Switcher + Primary Action */}
        <div className="order-2 md:order-3 h-12 md:h-full shrink-0 flex items-center gap-1.5 sm:gap-2">
          <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F4F4F0] text-[11px] font-mono tabular-nums text-[#5C6166]">
            {printProfile === 'eco' ? tx('Ekonomik', 'Eco') : tx('Standart', 'Standard')} · ~
            {builtModel.stats.estimatedGramsPla} g
          </span>
          {!isElectron && (
            <a
              href={CREATOR_INFO.releasesUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="header-desktop-download-link"
              aria-label={tx(
                'Masaüstü Sürümünü İndir (Windows / Linux)',
                'Download Desktop App (Windows / Linux)',
              )}
              title={tx(
                'Masaüstü Sürümünü İndir (Windows / Linux)',
                'Download Desktop App (Windows / Linux)',
              )}
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022]/30 hover:bg-[#F2F2EC] text-[#1E2022] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <MonitorDown className="w-3.5 h-3.5 text-[#5C6166]" />
              <span className="hidden xl:inline">{tx('Masaüstü', 'Desktop')}</span>
            </a>
          )}
          {aiAvailable !== null && !serverAiConfigured && (
            <button
              type="button"
              onClick={() => setDesktopAiModalOpen(true)}
              data-testid="header-ai-mode-btn"
              aria-label={tx(
                'Kendi Gemini API Anahtarını Gir / AI Modu Ayarları',
                'Enter Your Own Gemini API Key / AI Mode Settings',
              )}
              title={tx(
                'Kendi Gemini API Anahtarını Gir / AI Modu Ayarları',
                'Enter Your Own Gemini API Key / AI Mode Settings',
              )}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                effectiveAiAvailable
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#14532D]'
                  : 'border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#D9381E]/50 hover:bg-[#FFF8F6] text-[#1E2022]'
              }`}
            >
              <Sparkles
                className={`w-3.5 h-3.5 ${effectiveAiAvailable ? 'text-[#15803D]' : 'text-[#D9381E]'}`}
              />
              <span className="hidden sm:inline">
                {effectiveAiAvailable
                  ? tx('API Anahtarı ✓', 'API Key ✓')
                  : tx('AI / API Anahtarı', 'AI / API Key')}
              </span>
            </button>
          )}
          <div
            className="inline-flex items-center p-0.5 rounded-md bg-[#F2F2EC] border border-[#E4E4DF]"
            role="group"
            aria-label={tx('Dil seçimi', 'Language selector')}
            data-testid="language-switcher"
          >
            <button
              type="button"
              onClick={() => setLang('tr')}
              aria-pressed={lang === 'tr'}
              data-testid="lang-toggle-tr"
              className={`px-1.5 py-0.5 rounded-[4px] text-[10.5px] font-mono font-semibold transition-colors cursor-pointer ${
                lang === 'tr'
                  ? 'bg-white text-[#1E2022] shadow-2xs'
                  : 'text-[#5C6166] hover:text-[#1E2022]'
              }`}
            >
              TR
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
              data-testid="lang-toggle-en"
              className={`px-1.5 py-0.5 rounded-[4px] text-[10.5px] font-mono font-semibold transition-colors cursor-pointer ${
                lang === 'en'
                  ? 'bg-white text-[#1E2022] shadow-2xs'
                  : 'text-[#5C6166] hover:text-[#1E2022]'
              }`}
            >
              EN
            </button>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('print')}
            aria-label={tx('STL Dışa Aktar', 'Export STL')}
            className="inline-flex items-center gap-1.5 px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-[#1E2022] hover:bg-[#34383C] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{tx('STL', 'STL')}</span>
            <span className="hidden sm:inline">{tx('Dışa Aktar', 'Export')}</span>
          </button>
        </div>
      </header>

      {/* Active Workspace Tab (full-document scroll on mobile, independent split panes on desktop lg+) */}
      <div className="flex-1 min-h-0 lg:overflow-hidden">
        {activeTab === 'studio' && (
          <div
            key="tab-studio"
            id="bk-panel-studio"
            role="tabpanel"
            aria-labelledby="bk-tab-studio"
            className="w-full lg:h-full bk-tab-enter"
          >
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
              aiAvailable={effectiveAiAvailable}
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
                <span>{tx('Sekme yükleniyor...', 'Loading workspace...')}</span>
              </div>
            }
          >
            {activeTab === 'assembly' && (
              <div
                key="tab-assembly"
                id="bk-panel-assembly"
                role="tabpanel"
                aria-labelledby="bk-tab-assembly"
                className="w-full lg:h-full bk-tab-enter"
              >
                <AssemblyTab model={builtModel} />
              </div>
            )}

            {activeTab === 'editor' && (
              <div
                key="tab-editor"
                id="bk-panel-editor"
                role="tabpanel"
                aria-labelledby="bk-tab-editor"
                className="w-full lg:h-full bk-tab-enter"
              >
                <EditorTab
                  model={builtModel}
                  editableGrid={rawGrid}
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
              <div
                key="tab-print"
                id="bk-panel-print"
                role="tabpanel"
                aria-labelledby="bk-tab-print"
                className="w-full lg:h-full bk-tab-enter"
              >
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

      <DesktopAiModal
        open={desktopAiModalOpen}
        onClose={() => setDesktopAiModalOpen(false)}
        userApiKey={userApiKey}
        onUserApiKeyChange={(nextKey) => {
          setUserApiKey(nextKey);
          void refreshAiHealth();
        }}
        serverAiConfigured={serverAiConfigured}
        byokBackendSupported={byokBackendSupported}
        onAiActivated={() => {
          void refreshAiHealth();
          setInfoMessage(
            tx(
              'AI modu etkinleştirildi! Artık AI ile 3B model üretebilirsiniz.',
              'AI mode activated! You can now generate 3D models with AI.',
            ),
          );
        }}
      />
    </div>
  );
}
