"use client";

import { create } from "zustand";
import { DEFAULT_FILAMENT_PALETTE } from "@/constants/brickSpecs";
import { generateBOM, resolveFloatingBricks } from "@/lib/bomGenerator";
import { processImageToStudGrid } from "@/lib/imageProcessor";
import { voxelGridToBuildLayers } from "@/lib/greedyMesher";
import { extrudeGridTo3DVoxels } from "@/lib/voxelizer";
import type { BOMItem, BuildLayer, PrinterConfig } from "@/types/brick";

const DEFAULT_BASEPLATE_COLOR_ID = "gray";

interface BrickStore {
    sourceFile: File | null;
    targetWidthStuds: number;
    depthStuds: number;
    addBaseplate: boolean;
    autoSupportFloating: boolean;
    printerConfig: PrinterConfig;
    layers: BuildLayer[];
    bom: BOMItem[];
    currentStepLayer: number;
    activeTab: "BUILDER_3D" | "PRINT_PLATES" | "BOM_LIST";
    isProcessing: boolean;
    setSourceFile: (sourceFile: File | null) => void;
    setTargetWidthStuds: (targetWidthStuds: number) => void;
    setDepthStuds: (depthStuds: number) => void;
    setAddBaseplate: (addBaseplate: boolean) => void;
    setAutoSupportFloating: (autoSupportFloating: boolean) => void;
    setPrinterTolerance: (studToleranceMm: number) => void;
    setCurrentStepLayer: (currentStepLayer: number) => void;
    setActiveTab: (
        activeTab: "BUILDER_3D" | "PRINT_PLATES" | "BOM_LIST",
    ) => void;
    runPipeline: () => Promise<void>;
}

const clamp = (value: number, minimum: number, maximum: number): number =>
    Math.min(maximum, Math.max(minimum, value));

export const useBrickStore = create<BrickStore>((set, get) => ({
    sourceFile: null,
    targetWidthStuds: 24,
    depthStuds: 4,
    addBaseplate: true,
    autoSupportFloating: true,
    printerConfig: {
        bedWidthMm: 220,
        bedDepthMm: 220,
        studToleranceMm: 0.12,
        partSpacingMm: 2.0,
    },
    layers: [],
    bom: [],
    currentStepLayer: 0,
    activeTab: "BUILDER_3D",
    isProcessing: false,

    setSourceFile: (sourceFile) => set({ sourceFile }),
    setTargetWidthStuds: (targetWidthStuds) =>
        set({ targetWidthStuds: clamp(Math.round(targetWidthStuds), 12, 48) }),
    setDepthStuds: (depthStuds) =>
        set({ depthStuds: clamp(Math.round(depthStuds), 2, 8) }),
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
    setCurrentStepLayer: (currentStepLayer) =>
        set({
            currentStepLayer: clamp(
                Math.round(currentStepLayer),
                0,
                Math.max(0, get().layers.length - 1),
            ),
        }),
    setActiveTab: (activeTab) => set({ activeTab }),

    runPipeline: async () => {
        const {
            sourceFile,
            targetWidthStuds,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
        } = get();

        if (!sourceFile) {
            set({ layers: [], bom: [], currentStepLayer: 0 });
            return;
        }

        set({ isProcessing: true });
        try {
            const { grid2D } = await processImageToStudGrid(
                sourceFile,
                targetWidthStuds,
                DEFAULT_FILAMENT_PALETTE,
            );
            const voxelGrid = extrudeGridTo3DVoxels(
                grid2D,
                depthStuds,
                addBaseplate,
                DEFAULT_BASEPLATE_COLOR_ID,
            );
            let layers = voxelGridToBuildLayers(voxelGrid);
            if (autoSupportFloating) {
                layers = resolveFloatingBricks(
                    layers,
                    DEFAULT_BASEPLATE_COLOR_ID,
                );
            }
            const bom = generateBOM(layers, DEFAULT_FILAMENT_PALETTE);

            set({
                layers,
                bom,
                currentStepLayer: Math.min(
                    get().currentStepLayer,
                    Math.max(0, layers.length - 1),
                ),
                isProcessing: false,
            });
        } catch (error) {
            console.error("Brick pipeline failed.", error);
            set({ isProcessing: false });
        }
    },
}));
