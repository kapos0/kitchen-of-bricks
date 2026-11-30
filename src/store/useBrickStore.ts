"use client";

import { create } from "zustand";
import {
    BAMBU_PLA_PALETTE,
    CLASSIC_BRICK_PALETTE,
    DEFAULT_FILAMENT_PALETTE,
    STUD_GRID_LIMITS,
    SUPPORT_COLOR_ID,
} from "@/constants/brickSpecs";
import { generateBOM, resolveFloatingBricks } from "@/lib/bomGenerator";
import {
    extractImagePalette,
    getRecommendedTargetWidthStuds,
    processImageToStudGrid,
} from "@/lib/imageProcessor";
import {
    dataUrlToFile,
    prepareImageForAiUpload,
    type AiEnhanceStyle,
} from "@/lib/aiEnhanceHelper";
import {
    cloneGrid,
    countFilledPixels,
    createEmptyGrid,
    type PixelGrid,
} from "@/lib/pixelEditorUtils";
import { SAMPLE_MODELS } from "@/lib/sampleModels";
import { voxelGridToBuildLayers } from "@/lib/greedyMesher";
import { extrudeGridTo3DVoxels } from "@/lib/voxelizer";
import type {
    BOMItem,
    BuildLayer,
    ColorCalibrationSettings,
    FilamentColor,
    PaletteType,
    PrinterConfig,
    VolumeGenerationMode,
} from "@/types/brick";

export type StudioTab =
    | "BUILDER_3D"
    | "PIXEL_EDITOR"
    | "PRINT_PLATES"
    | "BOM_LIST";

interface BrickStore {
    sourceFile: File | null;
    originalSourceFile: File | null;
    selectedSampleId: string | null;
    grid2D: PixelGrid;
    photoGrid2D: PixelGrid;
    hasPixelEdits: boolean;
    isBlankPixelCanvas: boolean;
    palette: FilamentColor[];
    paletteType: PaletteType;
    maxColors: number;
    volumeMode: VolumeGenerationMode;
    isHollow: boolean;
    autoRemoveBg: boolean;
    targetWidthStuds: number;
    depthStuds: number;
    addBaseplate: boolean;
    autoSupportFloating: boolean;
    printerConfig: PrinterConfig;
    calibration: ColorCalibrationSettings;
    layers: BuildLayer[];
    bom: BOMItem[];
    currentStepLayer: number;
    activeTab: StudioTab;
    isProcessing: boolean;
    processingError: string | null;
    modelRevision: number;
    isAiEnhanced: boolean;
    aiEnhancedPreviewUrl: string | null;
    aiEnhanceStyle: AiEnhanceStyle;
    appliedAiStyle: AiEnhanceStyle | null;
    aiStyleCache: Partial<
        Record<AiEnhanceStyle, { file: File; previewUrl: string }>
    >;
    isAiEnhancing: boolean;
    aiEnhanceError: string | null;

    setSourceFile: (sourceFile: File | null) => void;
    loadSampleModel: (sampleId: string) => Promise<void>;
    setVolumeMode: (volumeMode: VolumeGenerationMode) => void;
    setIsHollow: (isHollow: boolean) => void;
    setPaletteType: (paletteType: PaletteType) => void;
    setMaxColors: (maxColors: number) => void;
    setAutoRemoveBg: (autoRemoveBg: boolean) => void;
    setTargetWidthStuds: (targetWidthStuds: number) => void;
    optimizeModelDimensions: () => Promise<void>;
    setDepthStuds: (depthStuds: number) => void;
    setAddBaseplate: (addBaseplate: boolean) => void;
    setAutoSupportFloating: (autoSupportFloating: boolean) => void;
    setPrinterTolerance: (studToleranceMm: number) => void;
    setCalibration: (settings: Partial<ColorCalibrationSettings>) => void;
    setColorOverride: (originalColorId: string, targetColorId: string) => void;
    resetCalibration: () => void;
    setCurrentStepLayer: (currentStepLayer: number) => void;
    setActiveTab: (activeTab: StudioTab) => void;
    setAiEnhanceStyle: (style: AiEnhanceStyle) => void;
    enhanceWithAi: (forceRedraw?: boolean) => Promise<void>;
    cancelAiEnhance: () => void;
    revertToOriginalImage: () => void;
    clearAiEnhanceError: () => void;
    runPipeline: () => Promise<void>;
    rebuildFromGrid: () => void;
    updatePixelGrid: (nextGrid: PixelGrid) => void;
    startBlankPixelCanvas: (width?: number, height?: number) => void;
    resetPixelEditsToPhoto: () => void;
}

const clamp = (value: number, minimum: number, maximum: number): number =>
    Math.min(maximum, Math.max(minimum, value));

const AI_FETCH_TIMEOUT_MS = 65_000;

let latestPipelineRun = 0;
let latestAiEnhanceRun = 0;
let activeAiAbortController: AbortController | null = null;
let lastBuilt3DSnapshot: {
    grid2D: PixelGrid;
    depthStuds: number;
    addBaseplate: boolean;
    autoSupportFloating: boolean;
    volumeMode: VolumeGenerationMode;
    isHollow: boolean;
} | null = null;

function abortActiveAiRequest(): void {
    if (activeAiAbortController) {
        activeAiAbortController.abort();
        activeAiAbortController = null;
    }
}

function getBasePaletteForType(paletteType: PaletteType): FilamentColor[] {
    return paletteType === "FILAMENT_PLA"
        ? BAMBU_PLA_PALETTE
        : CLASSIC_BRICK_PALETTE;
}

function getSupportColor(palette: FilamentColor[]): FilamentColor {
    return (
        DEFAULT_FILAMENT_PALETTE.find(
            (color) => color.id === SUPPORT_COLOR_ID,
        ) ?? palette[0]
    );
}

function ensurePaletteCoversGrid(
    basePalette: FilamentColor[],
    grid: PixelGrid,
    existingPalette: FilamentColor[],
): FilamentColor[] {
    const supportColor = getSupportColor(basePalette);
    const palette = basePalette.some((color) => color.id === supportColor.id)
        ? [...basePalette]
        : [...basePalette, supportColor];

    const knownById = new Map<string, FilamentColor>();
    for (const color of [
        ...DEFAULT_FILAMENT_PALETTE,
        ...CLASSIC_BRICK_PALETTE,
        ...BAMBU_PLA_PALETTE,
        ...existingPalette,
        ...palette,
    ]) {
        if (!knownById.has(color.id)) {
            knownById.set(color.id, color);
        }
    }

    const inPalette = new Set(palette.map((color) => color.id));
    for (const row of grid) {
        for (const colorId of row) {
            if (!colorId || inPalette.has(colorId)) continue;
            const found = knownById.get(colorId);
            if (found) {
                palette.push(found);
                inPalette.add(colorId);
            }
        }
    }
    return palette;
}

function build3DFromGrid(params: {
    grid2D: PixelGrid;
    palette: FilamentColor[];
    depthStuds: number;
    addBaseplate: boolean;
    autoSupportFloating: boolean;
    volumeMode: VolumeGenerationMode;
    isHollow: boolean;
}): { layers: BuildLayer[]; bom: BOMItem[]; palette: FilamentColor[] } {
    const {
        grid2D,
        palette: rawPalette,
        depthStuds,
        addBaseplate,
        autoSupportFloating,
        volumeMode,
        isHollow,
    } = params;

    const palette = ensurePaletteCoversGrid(rawPalette, grid2D, rawPalette);
    if (grid2D.length === 0 || countFilledPixels(grid2D) === 0) {
        return { layers: [], bom: [], palette };
    }

    const supportColor = getSupportColor(palette);
    const baseplateColorId = palette[0].id;
    const voxelGrid = extrudeGridTo3DVoxels(
        grid2D,
        depthStuds,
        addBaseplate,
        baseplateColorId,
        {
            mode: volumeMode,
            isHollow,
            wallThicknessStuds: 1,
        },
    );

    let layers = voxelGridToBuildLayers(voxelGrid);
    if (autoSupportFloating) {
        layers = resolveFloatingBricks(layers, supportColor.id);
    }
    const bom = generateBOM(layers, palette);
    return { layers, bom, palette };
}

export const useBrickStore = create<BrickStore>((set, get) => ({
    sourceFile: null,
    originalSourceFile: null,
    selectedSampleId: null,
    grid2D: [],
    photoGrid2D: [],
    hasPixelEdits: false,
    isBlankPixelCanvas: false,
    palette: CLASSIC_BRICK_PALETTE,
    paletteType: "CLASSIC_BRICK",
    maxColors: 12,
    volumeMode: "CHARACTER_VOXEL",
    isHollow: false,
    autoRemoveBg: true,
    targetWidthStuds: 24,
    depthStuds: 12,
    addBaseplate: true,
    autoSupportFloating: false,
    printerConfig: {
        bedWidthMm: 220,
        bedDepthMm: 220,
        studToleranceMm: 0.12,
        partSpacingMm: 2.0,
    },
    calibration: {
        brightness: 0,
        contrast: 0,
        saturation: 0,
        temperature: 0,
        dithering: false,
        edgeSmoothing: true,
        colorOverrides: {},
    },
    layers: [],
    bom: [],
    currentStepLayer: 0,
    activeTab: "BUILDER_3D",
    isProcessing: false,
    processingError: null,
    modelRevision: 0,
    isAiEnhanced: false,
    aiEnhancedPreviewUrl: null,
    aiEnhanceStyle: "minecraft",
    appliedAiStyle: null,
    aiStyleCache: {},
    isAiEnhancing: false,
    aiEnhanceError: null,

    setSourceFile: (sourceFile) => {
        const previousWidth = get().targetWidthStuds;
        const currentMode = get().volumeMode;
        // User uploads custom image: if previous was coffee cup, default to CHARACTER_VOXEL
        const nextMode = currentMode === "CUP_REVOLVE" ? "CHARACTER_VOXEL" : currentMode;
        latestPipelineRun += 1;
        latestAiEnhanceRun += 1;
        abortActiveAiRequest();
        set({
            sourceFile,
            originalSourceFile: sourceFile,
            selectedSampleId: null,
            isBlankPixelCanvas: false,
            hasPixelEdits: false,
            volumeMode: nextMode,
            isHollow: false,
            isAiEnhanced: false,
            aiEnhancedPreviewUrl: null,
            appliedAiStyle: null,
            aiStyleCache: {},
            isAiEnhancing: false,
            aiEnhanceError: null,
        });
        if (!sourceFile) {
            set({
                grid2D: [],
                photoGrid2D: [],
                layers: [],
                bom: [],
                palette: DEFAULT_FILAMENT_PALETTE,
                currentStepLayer: 0,
                isProcessing: false,
                processingError: null,
                modelRevision: get().modelRevision + 1,
            });
            return;
        }

        void getRecommendedTargetWidthStuds(sourceFile, get().autoRemoveBg)
            .then((recommendedWidth) => {
                const state = get();
                if (
                    state.sourceFile === sourceFile &&
                    state.targetWidthStuds === previousWidth
                ) {
                    set({ targetWidthStuds: recommendedWidth });
                }
            })
            .catch((error) => {
                console.error("Görsel çözünürlüğü tespit edilemedi.", error);
            });
    },

    loadSampleModel: async (sampleId: string) => {
        const sample = SAMPLE_MODELS.find((s) => s.id === sampleId);
        if (!sample) return;

        try {
            latestAiEnhanceRun += 1;
            abortActiveAiRequest();
            set({
                isProcessing: true,
                selectedSampleId: sampleId,
                isBlankPixelCanvas: false,
                hasPixelEdits: false,
                isAiEnhanced: false,
                aiEnhancedPreviewUrl: null,
                appliedAiStyle: null,
                aiStyleCache: {},
                isAiEnhancing: false,
                aiEnhanceError: null,
            });
            const file = await sample.createFile();
            set({
                sourceFile: file,
                originalSourceFile: file,
                volumeMode: sample.mode,
                depthStuds: sample.defaultDepth,
                targetWidthStuds: sample.defaultWidth,
                isHollow: sample.mode === "CUP_REVOLVE",
            });
        } catch (err) {
            console.error("Örnek model yüklenemedi:", err);
            set({ isProcessing: false });
        }
    },

    setVolumeMode: (volumeMode) => set({ volumeMode }),
    setIsHollow: (isHollow) => set({ isHollow }),
    setPaletteType: (paletteType) => {
        const state = get();
        if (state.isBlankPixelCanvas) {
            const basePalette = getBasePaletteForType(paletteType);
            const nextPalette = ensurePaletteCoversGrid(
                basePalette,
                state.grid2D,
                state.palette,
            );
            set({ paletteType, palette: nextPalette });
            return;
        }
        set({ paletteType });
    },
    setMaxColors: (maxColors) => set({ maxColors: clamp(maxColors, 2, 32) }),
    setAutoRemoveBg: (autoRemoveBg) => set({ autoRemoveBg }),

    setTargetWidthStuds: (targetWidthStuds) => {
        if (
            Number.isSafeInteger(targetWidthStuds) &&
            targetWidthStuds > 0 &&
            targetWidthStuds <= STUD_GRID_LIMITS.MAX_WIDTH
        ) {
            set({ targetWidthStuds });
        }
    },
    optimizeModelDimensions: async () => {
        const { sourceFile, autoRemoveBg } = get();
        if (!sourceFile) {
            set({ targetWidthStuds: 24, depthStuds: 12 });
            return;
        }
        try {
            const recommended = await getRecommendedTargetWidthStuds(
                sourceFile,
                autoRemoveBg,
            );
            set({
                targetWidthStuds: recommended,
                depthStuds: Math.max(10, Math.min(14, Math.round(recommended * 0.5))),
            });
        } catch {
            set({ targetWidthStuds: 24, depthStuds: 12 });
        }
    },
    setDepthStuds: (depthStuds) =>
        set({
            depthStuds: clamp(
                Math.round(depthStuds),
                STUD_GRID_LIMITS.MIN_DEPTH,
                STUD_GRID_LIMITS.MAX_DEPTH,
            ),
        }),
    setAddBaseplate: (addBaseplate) => set({ addBaseplate }),
    setAutoSupportFloating: (autoSupportFloating) =>
        set({ autoSupportFloating }),
    setPrinterTolerance: (studToleranceMm) =>
        set({
            printerConfig: {
                ...get().printerConfig,
                studToleranceMm: clamp(studToleranceMm, 0, 0.25),
            },
        }),
    setCalibration: (settings) =>
        set((state) => ({
            calibration: {
                ...state.calibration,
                ...settings,
            },
        })),
    setColorOverride: (originalColorId, targetColorId) =>
        set((state) => {
            const nextOverrides = { ...state.calibration.colorOverrides };
            if (originalColorId === targetColorId) {
                delete nextOverrides[originalColorId];
            } else {
                nextOverrides[originalColorId] = targetColorId;
            }
            return {
                calibration: {
                    ...state.calibration,
                    colorOverrides: nextOverrides,
                },
            };
        }),
    resetCalibration: () =>
        set({
            calibration: {
                brightness: 0,
                contrast: 0,
                saturation: 0,
                temperature: 0,
                dithering: false,
                edgeSmoothing: true,
                colorOverrides: {},
            },
        }),
    setCurrentStepLayer: (currentStepLayer) =>
        set({
            currentStepLayer: clamp(
                Math.round(currentStepLayer),
                0,
                Math.max(0, get().layers.length - 1),
            ),
        }),
    setActiveTab: (activeTab) => set({ activeTab }),
    setAiEnhanceStyle: (aiEnhanceStyle) => {
        const cached = get().aiStyleCache[aiEnhanceStyle];
        if (cached && !get().isAiEnhancing) {
            const { targetWidthStuds } = get();
            const nextWidth =
                targetWidthStuds < 20 || targetWidthStuds > 30
                    ? 24
                    : targetWidthStuds;
            set({
                aiEnhanceStyle,
                appliedAiStyle: aiEnhanceStyle,
                sourceFile: cached.file,
                isAiEnhanced: true,
                aiEnhancedPreviewUrl: cached.previewUrl,
                aiEnhanceError: null,
                autoRemoveBg: true,
                volumeMode: "CHARACTER_VOXEL",
                isHollow: false,
                targetWidthStuds: nextWidth,
                depthStuds: Math.max(
                    10,
                    Math.min(14, Math.round(nextWidth * 0.5)),
                ),
            });
            return;
        }
        set({ aiEnhanceStyle, aiEnhanceError: null });
    },
    clearAiEnhanceError: () => set({ aiEnhanceError: null }),

    cancelAiEnhance: () => {
        latestAiEnhanceRun += 1;
        abortActiveAiRequest();
        set({
            isAiEnhancing: false,
            aiEnhanceError: null,
        });
    },

    revertToOriginalImage: () => {
        const { originalSourceFile } = get();
        if (!originalSourceFile) return;
        latestAiEnhanceRun += 1;
        abortActiveAiRequest();
        set({
            sourceFile: originalSourceFile,
            isAiEnhanced: false,
            aiEnhancedPreviewUrl: null,
            appliedAiStyle: null,
            isAiEnhancing: false,
            aiEnhanceError: null,
        });
    },

    enhanceWithAi: async (forceRedraw = true) => {
        const {
            originalSourceFile,
            sourceFile,
            aiEnhanceStyle,
            aiStyleCache,
            targetWidthStuds,
            isAiEnhancing,
        } = get();
        if (isAiEnhancing) return;

        const baseFile = originalSourceFile ?? sourceFile;
        if (!baseFile) return;

        if (!forceRedraw && aiStyleCache[aiEnhanceStyle]) {
            const cached = aiStyleCache[aiEnhanceStyle]!;
            set({
                sourceFile: cached.file,
                originalSourceFile: baseFile,
                isAiEnhanced: true,
                appliedAiStyle: aiEnhanceStyle,
                aiEnhancedPreviewUrl: cached.previewUrl,
                aiEnhanceError: null,
            });
            return;
        }

        const enhanceRunId = ++latestAiEnhanceRun;
        abortActiveAiRequest();
        const controller = new AbortController();
        activeAiAbortController = controller;
        let didTimeout = false;
        const timeoutId = window.setTimeout(() => {
            didTimeout = true;
            controller.abort();
        }, AI_FETCH_TIMEOUT_MS);

        set({ isAiEnhancing: true, aiEnhanceError: null });

        try {
            const { uploadBlob, uploadFilename, aspectRatio } =
                await prepareImageForAiUpload(baseFile);

            if (enhanceRunId !== latestAiEnhanceRun || controller.signal.aborted) {
                return;
            }

            const formData = new FormData();
            formData.append("image", uploadBlob, uploadFilename);
            formData.append("style", aiEnhanceStyle);
            formData.append("aspectRatio", aspectRatio);

            const response = await fetch("/api/ai-enhance", {
                method: "POST",
                body: formData,
                signal: controller.signal,
            });

            const payload = (await response.json().catch(() => null)) as {
                imageDataUrl?: string;
                error?: string;
            } | null;

            if (enhanceRunId !== latestAiEnhanceRun) return;

            if (!response.ok || !payload?.imageDataUrl) {
                throw new Error(
                    payload?.error ??
                        "AI görsel iyileştirme tamamlanamadı. Lütfen tekrar deneyin.",
                );
            }

            const cleanBaseName = baseFile.name.replace(/\.[^.]+$/, "");
            const enhancedFile = dataUrlToFile(
                payload.imageDataUrl,
                `ai-${aiEnhanceStyle}-${cleanBaseName}.png`,
            );

            const nextWidth =
                targetWidthStuds < 20 || targetWidthStuds > 30
                    ? 24
                    : targetWidthStuds;

            set((state) => ({
                sourceFile: enhancedFile,
                originalSourceFile: baseFile,
                isAiEnhanced: true,
                appliedAiStyle: aiEnhanceStyle,
                aiEnhancedPreviewUrl: payload.imageDataUrl!,
                aiStyleCache: {
                    ...state.aiStyleCache,
                    [aiEnhanceStyle]: {
                        file: enhancedFile,
                        previewUrl: payload.imageDataUrl!,
                    },
                },
                isAiEnhancing: false,
                aiEnhanceError: null,
                autoRemoveBg: true,
                volumeMode: "CHARACTER_VOXEL",
                isHollow: false,
                targetWidthStuds: nextWidth,
                depthStuds: Math.max(
                    10,
                    Math.min(14, Math.round(nextWidth * 0.5)),
                ),
            }));
        } catch (error) {
            if (enhanceRunId !== latestAiEnhanceRun) return;
            const isAbortError =
                error instanceof Error && error.name === "AbortError";
            if (isAbortError && !didTimeout) {
                set({ isAiEnhancing: false });
                return;
            }
            set({
                isAiEnhancing: false,
                aiEnhanceError: didTimeout
                    ? "AI servisi yanıt vermekte gecikti (zaman aşımı). Lütfen tekrar deneyin."
                    : error instanceof Error
                      ? error.message
                      : "AI iyileştirme sırasında bir hata oluştu.",
            });
        } finally {
            window.clearTimeout(timeoutId);
            if (activeAiAbortController === controller) {
                activeAiAbortController = null;
            }
        }
    },

    runPipeline: async () => {
        const {
            sourceFile,
            isBlankPixelCanvas,
            targetWidthStuds,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
            volumeMode,
            isHollow,
            paletteType,
            maxColors,
            autoRemoveBg,
            calibration,
        } = get();

        if (isBlankPixelCanvas) {
            return;
        }

        if (!sourceFile) {
            set({
                grid2D: [],
                photoGrid2D: [],
                hasPixelEdits: false,
                layers: [],
                bom: [],
                palette: DEFAULT_FILAMENT_PALETTE,
                currentStepLayer: 0,
            });
            return;
        }

        const runId = ++latestPipelineRun;
        set({ isProcessing: true, processingError: null });
        try {
            let activePalette: FilamentColor[];
            if (paletteType === "CLASSIC_BRICK") {
                activePalette = CLASSIC_BRICK_PALETTE;
            } else if (paletteType === "FILAMENT_PLA") {
                activePalette = BAMBU_PLA_PALETTE;
            } else {
                activePalette = await extractImagePalette(
                    sourceFile,
                    maxColors,
                    autoRemoveBg,
                    calibration,
                );
            }

            const supportColor = getSupportColor(activePalette);
            const palette = activePalette.some(
                (color) => color.id === supportColor.id,
            )
                ? [...activePalette]
                : [...activePalette, supportColor];

            // Ensure any color target in colorOverrides exists in palette for 3D/BOM rendering
            const allKnownColors = [
                ...DEFAULT_FILAMENT_PALETTE,
                ...CLASSIC_BRICK_PALETTE,
                ...BAMBU_PLA_PALETTE,
                ...activePalette,
            ];
            for (const targetId of Object.values(calibration.colorOverrides)) {
                if (!palette.some((p) => p.id === targetId)) {
                    const found = allKnownColors.find((c) => c.id === targetId);
                    if (found) {
                        palette.push(found);
                    }
                }
            }

            if (runId !== latestPipelineRun) return;

            const { grid2D } = await processImageToStudGrid(
                sourceFile,
                targetWidthStuds,
                palette,
                128,
                autoRemoveBg,
                calibration,
            );
            if (runId !== latestPipelineRun) return;

            const built = build3DFromGrid({
                grid2D,
                palette,
                depthStuds,
                addBaseplate,
                autoSupportFloating,
                volumeMode,
                isHollow,
            });
            if (runId !== latestPipelineRun) return;

            lastBuilt3DSnapshot = {
                grid2D,
                depthStuds,
                addBaseplate,
                autoSupportFloating,
                volumeMode,
                isHollow,
            };

            set({
                grid2D,
                photoGrid2D: cloneGrid(grid2D),
                hasPixelEdits: false,
                layers: built.layers,
                bom: built.bom,
                palette: built.palette,
                currentStepLayer: Math.min(
                    get().currentStepLayer,
                    Math.max(0, built.layers.length - 1),
                ),
                isProcessing: false,
                processingError: null,
                modelRevision: get().modelRevision + 1,
            });
        } catch (error) {
            console.error("Brick pipeline failed.", error);
            if (runId !== latestPipelineRun) return;
            set({
                grid2D: [],
                photoGrid2D: [],
                hasPixelEdits: false,
                layers: [],
                bom: [],
                palette: DEFAULT_FILAMENT_PALETTE,
                currentStepLayer: 0,
                isProcessing: false,
                processingError:
                    error instanceof Error
                        ? error.message
                        : "Model oluşturulurken bilinmeyen bir hata oluştu.",
                modelRevision: get().modelRevision + 1,
            });
        }
    },

    rebuildFromGrid: () => {
        const {
            grid2D,
            palette,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
            volumeMode,
            isHollow,
            currentStepLayer,
            modelRevision,
        } = get();

        if (grid2D.length === 0) return;

        if (
            lastBuilt3DSnapshot &&
            lastBuilt3DSnapshot.grid2D === grid2D &&
            lastBuilt3DSnapshot.depthStuds === depthStuds &&
            lastBuilt3DSnapshot.addBaseplate === addBaseplate &&
            lastBuilt3DSnapshot.autoSupportFloating === autoSupportFloating &&
            lastBuilt3DSnapshot.volumeMode === volumeMode &&
            lastBuilt3DSnapshot.isHollow === isHollow
        ) {
            return;
        }

        try {
            const built = build3DFromGrid({
                grid2D,
                palette,
                depthStuds,
                addBaseplate,
                autoSupportFloating,
                volumeMode,
                isHollow,
            });

            lastBuilt3DSnapshot = {
                grid2D,
                depthStuds,
                addBaseplate,
                autoSupportFloating,
                volumeMode,
                isHollow,
            };

            set({
                layers: built.layers,
                bom: built.bom,
                palette: built.palette,
                currentStepLayer: Math.min(
                    currentStepLayer,
                    Math.max(0, built.layers.length - 1),
                ),
                isProcessing: false,
                processingError: null,
                modelRevision: modelRevision + 1,
            });
        } catch (error) {
            console.error("3D grid rebuild failed.", error);
            set({
                processingError:
                    error instanceof Error
                        ? error.message
                        : "Model güncellenirken bir hata oluştu.",
            });
        }
    },

    updatePixelGrid: (nextGrid) => {
        const {
            palette,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
            volumeMode,
            isHollow,
            currentStepLayer,
            modelRevision,
        } = get();

        try {
            const built = build3DFromGrid({
                grid2D: nextGrid,
                palette,
                depthStuds,
                addBaseplate,
                autoSupportFloating,
                volumeMode,
                isHollow,
            });

            lastBuilt3DSnapshot = {
                grid2D: nextGrid,
                depthStuds,
                addBaseplate,
                autoSupportFloating,
                volumeMode,
                isHollow,
            };

            set({
                grid2D: nextGrid,
                hasPixelEdits: true,
                layers: built.layers,
                bom: built.bom,
                palette: built.palette,
                currentStepLayer: Math.min(
                    currentStepLayer,
                    Math.max(0, built.layers.length - 1),
                ),
                isProcessing: false,
                processingError: null,
                modelRevision: modelRevision + 1,
            });
        } catch (error) {
            console.error("Pixel grid update failed.", error);
            set({
                processingError:
                    error instanceof Error
                        ? error.message
                        : "Piksel düzenlemesi uygulanamadı.",
            });
        }
    },

    startBlankPixelCanvas: (width = 24, height = 24) => {
        latestPipelineRun += 1;
        latestAiEnhanceRun += 1;
        abortActiveAiRequest();

        const { paletteType, depthStuds, addBaseplate, autoSupportFloating, modelRevision } =
            get();
        const emptyGrid = createEmptyGrid(width, height);
        const basePalette = getBasePaletteForType(paletteType);
        const palette = ensurePaletteCoversGrid(
            basePalette,
            emptyGrid,
            basePalette,
        );

        lastBuilt3DSnapshot = {
            grid2D: emptyGrid,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
            volumeMode: "CHARACTER_VOXEL",
            isHollow: false,
        };

        set({
            sourceFile: null,
            originalSourceFile: null,
            selectedSampleId: null,
            isBlankPixelCanvas: true,
            hasPixelEdits: false,
            grid2D: emptyGrid,
            photoGrid2D: [],
            palette,
            layers: [],
            bom: [],
            volumeMode: "CHARACTER_VOXEL",
            isHollow: false,
            activeTab: "PIXEL_EDITOR",
            currentStepLayer: 0,
            isProcessing: false,
            processingError: null,
            isAiEnhanced: false,
            aiEnhancedPreviewUrl: null,
            appliedAiStyle: null,
            aiStyleCache: {},
            isAiEnhancing: false,
            aiEnhanceError: null,
            modelRevision: modelRevision + 1,
        });
    },

    resetPixelEditsToPhoto: () => {
        const {
            photoGrid2D,
            palette,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
            volumeMode,
            isHollow,
            currentStepLayer,
            modelRevision,
        } = get();

        if (photoGrid2D.length === 0) return;

        const restoredGrid = cloneGrid(photoGrid2D);
        const built = build3DFromGrid({
            grid2D: restoredGrid,
            palette,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
            volumeMode,
            isHollow,
        });

        lastBuilt3DSnapshot = {
            grid2D: restoredGrid,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
            volumeMode,
            isHollow,
        };

        set({
            grid2D: restoredGrid,
            hasPixelEdits: false,
            layers: built.layers,
            bom: built.bom,
            palette: built.palette,
            currentStepLayer: Math.min(
                currentStepLayer,
                Math.max(0, built.layers.length - 1),
            ),
            isProcessing: false,
            processingError: null,
            modelRevision: modelRevision + 1,
        });
    },
}));
