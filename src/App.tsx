/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import BrickViewport3D from './components/BrickViewport3D';
import DesktopDownloadModal from './components/DesktopDownloadModal';
import ExportBomView from './components/ExportBomView';
import PixelEditorView from './components/PixelEditorView';
import StlPrinterPreview from './components/StlPrinterPreview';
import StudioSidebar from './components/StudioSidebar';
import { buildBom, mergeVoxelsIntoBricks } from './engine/brickMerger';
import {
  cloneGrid,
  createBlankGrid,
  quantizeRgbaToGrid,
  resizePixelGrid,
} from './engine/pixelTools';
import { PRESET_MODELS, type PresetModel } from './engine/presets';
import { DEFAULT_PRINT_SETTINGS } from './engine/stlGenerator';
import { addAutoSupports, analyzeSupports } from './engine/supportAnalyzer';
import type {
  AiStyle,
  AppTab,
  BrickPrintSettings,
  GuideViewMode,
  ImageQuantizeOptions,
  PixelGrid,
} from './engine/types';
import { buildVoxelModel } from './engine/voxelizer';
import {
  loadImageFromDataUrl,
  readFileAsImageBuffer,
  type LoadedImageBuffer,
} from './utils/browserImage';

const DEFAULT_QUANTIZE_OPTIONS: ImageQuantizeOptions = {
  removeBackground: true,
  bgTolerance: 22,
  maxColors: 8,
  contrastBoost: 0.15,
};

export default function App() {
  const initialPreset = PRESET_MODELS[0];

  const [activeTab, setActiveTab] = useState<AppTab>('studio');
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);

  // Source & Pixel Grid State (with Undo/Redo)
  const [activePresetId, setActivePresetId] = useState<string | null>(initialPreset.id);
  const [grid, setGrid] = useState<PixelGrid>(() => cloneGrid(initialPreset.grid));
  const [history, setHistory] = useState<PixelGrid[]>([]);
  const [future, setFuture] = useState<PixelGrid[]>([]);

  // User Photo & Gemini AI Enhancement State
  const [uploadedPhoto, setUploadedPhoto] = useState<LoadedImageBuffer | null>(null);
  const [aiEnhancedPhoto, setAiEnhancedPhoto] = useState<LoadedImageBuffer | null>(null);
  const [usingAiPhoto, setUsingAiPhoto] = useState<boolean>(false);
  const [selectedAiStyle, setSelectedAiStyle] = useState<AiStyle | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  // 3D Model Settings
  const [gridSize, setGridSize] = useState<number>(16);
  const [depthScale, setDepthScale] = useState<number>(1.0);
  const [showStuds, setShowStuds] = useState<boolean>(true);
  const [quantizeOptions, setQuantizeOptions] = useState<ImageQuantizeOptions>(
    DEFAULT_QUANTIZE_OPTIONS
  );

  // Build Guide & Monolithic Support State
  const [guideMode, setGuideMode] = useState<GuideViewMode>('complete');
  const [activeLayer, setActiveLayer] = useState<number>(16);
  const [autoSupportEnabled, setAutoSupportEnabled] = useState<boolean>(false);
  const [highlightOverhangs, setHighlightOverhangs] = useState<boolean>(false);

  // Print Settings & STL Preview Handoff
  const [printSettings, setPrintSettings] = useState<BrickPrintSettings>(DEFAULT_PRINT_SETTINGS);
  const [previewStl, setPreviewStl] = useState<{ buffer: ArrayBuffer; fileName: string } | null>(
    null
  );

  // Base 3D model & bricks (Brick mode NEVER adds support pillars)
  const baseModel = useMemo(
    () => buildVoxelModel(grid, 'figure', false, depthScale),
    [grid, depthScale]
  );

  const brickAssembly = useMemo(() => mergeVoxelsIntoBricks(baseModel), [baseModel]);

  const baseSupportReport = useMemo(
    () => analyzeSupports(baseModel, brickAssembly),
    [baseModel, brickAssembly]
  );

  // Monolithic (Tek Parça) model optionally includes overhang supports
  const monolithicModel = useMemo(() => {
    if (autoSupportEnabled && baseSupportReport.hasIssues) {
      return addAutoSupports(baseModel, brickAssembly);
    }
    return baseModel;
  }, [autoSupportEnabled, baseSupportReport, baseModel, brickAssembly]);

  const monolithicBricks = useMemo(() => {
    if (monolithicModel === baseModel) return brickAssembly;
    return mergeVoxelsIntoBricks(monolithicModel);
  }, [monolithicModel, baseModel, brickAssembly]);

  const monolithicSupportReport = useMemo(() => {
    if (monolithicModel === baseModel) return baseSupportReport;
    return analyzeSupports(monolithicModel, monolithicBricks);
  }, [monolithicModel, baseModel, baseSupportReport, monolithicBricks]);

  // Viewport displays clean bricks in Brick mode, or optionally supported voxels in Tek Parça mode
  const activeViewportModel = showStuds ? baseModel : monolithicModel;
  const activeViewportBricks = showStuds ? brickAssembly : monolithicBricks;

  // BOM & Mode A plates always reflect clean interlocking bricks without support pillars
  const bom = useMemo(() => buildBom(brickAssembly), [brickAssembly]);

  // Keep active layer within valid model bounds
  useEffect(() => {
    const maxL = Math.max(1, activeViewportModel.height);
    setActiveLayer((prev) => (prev > maxL ? maxL : prev < 1 ? 1 : prev));
  }, [activeViewportModel.height]);

  // Re-quantize active photo when quantizeOptions or gridSize change while a user photo is loaded
  useEffect(() => {
    const activePhoto = usingAiPhoto && aiEnhancedPhoto ? aiEnhancedPhoto : uploadedPhoto;
    if (!activePhoto) return;
    const quantized = quantizeRgbaToGrid(
      activePhoto.rgba,
      activePhoto.width,
      activePhoto.height,
      gridSize,
      quantizeOptions
    );
    setGrid(quantized);
    setHistory([]);
    setFuture([]);
  }, [uploadedPhoto, aiEnhancedPhoto, usingAiPhoto, gridSize, quantizeOptions]);

  const handleGridChange = useCallback(
    (next: PixelGrid, pushHistory = true) => {
      if (pushHistory) {
        setHistory((h) => [...h.slice(-29), grid]);
        setFuture([]);
      }
      setGrid(next);
    },
    [grid]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setFuture((f) => [grid, ...f.slice(0, 29)]);
      setGrid(last);
      return prev.slice(0, -1);
    });
  }, [grid]);

  const handleRedo = useCallback(() => {
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      const [first, ...rest] = prev;
      setHistory((h) => [...h.slice(-29), grid]);
      setGrid(first);
      return rest;
    });
  }, [grid]);

  const handleSelectPreset = (preset: PresetModel) => {
    aiAbortRef.current?.abort();
    setUploadedPhoto(null);
    setAiEnhancedPhoto(null);
    setUsingAiPhoto(false);
    setSelectedAiStyle(null);
    setAiError(null);
    setAiLoading(false);

    setActivePresetId(preset.id);
    setAutoSupportEnabled(false);
    setGuideMode('complete');

    const resized = resizePixelGrid(preset.grid, gridSize);
    setGrid(resized);
    setActiveLayer(resized.height);
    setHistory([]);
    setFuture([]);
  };

  const handleUploadPhoto = async (file: File) => {
    aiAbortRef.current?.abort();
    setAiError(null);
    setAiLoading(false);
    setAiEnhancedPhoto(null);
    setUsingAiPhoto(false);
    setSelectedAiStyle(null);
    setActivePresetId(null);
    setAutoSupportEnabled(false);
    setGuideMode('complete');

    try {
      const loaded = await readFileAsImageBuffer(file);
      setUploadedPhoto(loaded);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Fotoğraf yüklenemedi.');
    }
  };

  const handleRunAiEnhance = async (style: AiStyle) => {
    if (!uploadedPhoto) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiLoading(true);
    setAiError(null);
    setSelectedAiStyle(style);

    try {
      const resp = await fetch('/api/ai-enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: uploadedPhoto.base64,
          mimeType: uploadedPhoto.mimeType,
          style,
        }),
      });
      const payload = await resp.json();
      if (!resp.ok) {
        throw new Error(payload?.error || 'AI görsel iyileştirme başarısız oldu.');
      }
      if (!payload?.imageDataUrl) {
        throw new Error('AI yanıtında görsel bulunamadı.');
      }
      const loadedAi = await loadImageFromDataUrl(payload.imageDataUrl, 'image/png');
      setAiEnhancedPhoto(loadedAi);
      setUsingAiPhoto(true);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setAiError('AI iyileştirme işlemi iptal edildi.');
      } else {
        setAiError(err instanceof Error ? err.message : 'AI iyileştirme sırasında hata oluştu.');
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleCancelAiEnhance = () => {
    aiAbortRef.current?.abort();
    setAiLoading(false);
  };

  const handleRevertToOriginalPhoto = () => {
    setUsingAiPhoto(false);
    setSelectedAiStyle(null);
    setAiError(null);
  };

  const handleGridSizeChange = (nextSize: number) => {
    setGridSize(nextSize);
    if (!uploadedPhoto) {
      setGrid((prev) => resizePixelGrid(prev, nextSize));
      setHistory([]);
      setFuture([]);
    }
  };

  const handleResizeBlankCanvas = (size: number) => {
    setUploadedPhoto(null);
    setAiEnhancedPhoto(null);
    setUsingAiPhoto(false);
    setActivePresetId(null);
    setGridSize(size);
    setHistory((h) => [...h.slice(-29), grid]);
    setFuture([]);
    setGrid(createBlankGrid(size));
  };

  const handleResetFromSource = () => {
    const activePhoto = usingAiPhoto && aiEnhancedPhoto ? aiEnhancedPhoto : uploadedPhoto;
    if (activePhoto) {
      const quantized = quantizeRgbaToGrid(
        activePhoto.rgba,
        activePhoto.width,
        activePhoto.height,
        gridSize,
        quantizeOptions
      );
      handleGridChange(quantized, true);
      return;
    }
    if (activePresetId) {
      const preset = PRESET_MODELS.find((p) => p.id === activePresetId);
      if (preset) {
        handleGridChange(resizePixelGrid(preset.grid, gridSize), true);
      }
    }
  };

  const handlePreviewStl = (buffer: ArrayBuffer, fileName: string) => {
    setPreviewStl({ buffer, fileName });
    setActiveTab('preview');
  };

  const NAV_ITEMS: { id: AppTab; label: string }[] = [
    { id: 'studio', label: 'Stüdyo' },
    { id: 'pixel', label: 'Piksel Editör' },
    { id: 'export', label: 'Baskı & STL' },
    { id: 'preview', label: 'Yazıcı Önizleme' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F6F3] text-[#18181B]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E4E4E0] bg-white">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-8 px-5">
          {/* Zone 1: Single wordmark */}
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('studio');
            }}
            className="font-display text-lg font-bold tracking-tight text-[#18181B] whitespace-nowrap shrink-0"
          >
            Brick&apos;kitchen
          </a>

          {/* Zone 2: 4 clean single-line navigation links */}
          <nav
            aria-label="Ana gezinme"
            className="flex items-center gap-6 overflow-x-auto text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-4 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#18181B] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-[#D94826]'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setDesktopModalOpen(true)}
              className="rounded-lg bg-[#18181B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0"
            >
              Python Masaüstü
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 p-4 sm:p-5">
        {activeTab === 'studio' && (
          <div className="mx-auto flex h-[calc(100vh-96px)] min-h-[580px] max-w-[1400px] flex-col gap-5 lg:flex-row">
            <StudioSidebar
              activePresetId={activePresetId}
              onSelectPreset={handleSelectPreset}
              onUploadPhoto={handleUploadPhoto}
              uploadedPhoto={uploadedPhoto}
              aiEnhancedPhoto={aiEnhancedPhoto}
              usingAiPhoto={usingAiPhoto}
              aiLoading={aiLoading}
              aiError={aiError}
              selectedAiStyle={selectedAiStyle}
              onRunAiEnhance={handleRunAiEnhance}
              onCancelAiEnhance={handleCancelAiEnhance}
              onToggleAiSource={setUsingAiPhoto}
              onRevertToOriginalPhoto={handleRevertToOriginalPhoto}
              gridSize={gridSize}
              onGridSizeChange={handleGridSizeChange}
              supportReport={monolithicSupportReport}
              autoSupportEnabled={autoSupportEnabled}
              onAutoSupportChange={setAutoSupportEnabled}
              highlightOverhangs={highlightOverhangs}
              onHighlightOverhangsChange={setHighlightOverhangs}
              quantizeOptions={quantizeOptions}
              onQuantizeOptionsChange={setQuantizeOptions}
              showStuds={showStuds}
              onShowStudsChange={setShowStuds}
              depthScale={depthScale}
              onDepthScaleChange={setDepthScale}
            />

            <div className="min-h-[420px] flex-1">
              <BrickViewport3D
                model={activeViewportModel}
                bricks={activeViewportBricks}
                supportReport={monolithicSupportReport}
                guideMode={guideMode}
                onGuideModeChange={setGuideMode}
                activeLayer={activeLayer}
                onActiveLayerChange={setActiveLayer}
                showStuds={showStuds}
                highlightOverhangs={!showStuds && highlightOverhangs && !autoSupportEnabled}
              />
            </div>
          </div>
        )}

        {activeTab === 'pixel' && (
          <PixelEditorView
            grid={grid}
            onGridChange={handleGridChange}
            canUndo={history.length > 0}
            canRedo={future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canResetFromSource={Boolean(uploadedPhoto || activePresetId)}
            onResetFromSource={handleResetFromSource}
            onResizeBlank={handleResizeBlankCanvas}
            voxelCount={activeViewportModel.voxels.length}
            brickCount={brickAssembly.length}
            onOpenStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'export' && (
          <ExportBomView
            monolithicModel={monolithicModel}
            bricks={brickAssembly}
            bom={bom}
            hasMonolithicOverhangs={baseSupportReport.hasIssues}
            autoSupportEnabled={autoSupportEnabled}
            onAutoSupportChange={setAutoSupportEnabled}
            printSettings={printSettings}
            onPrintSettingsChange={setPrintSettings}
            onPreviewStl={handlePreviewStl}
          />
        )}

        {activeTab === 'preview' && (
          <div className="h-[calc(100vh-96px)] min-h-[560px]">
            <StlPrinterPreview
              initialStl={previewStl}
              model={monolithicModel}
              bricks={brickAssembly}
              printSettings={printSettings}
            />
          </div>
        )}
      </main>

      <DesktopDownloadModal
        open={desktopModalOpen}
        onClose={() => setDesktopModalOpen(false)}
      />
    </div>
  );
}
