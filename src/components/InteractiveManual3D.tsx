"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
    Bounds,
    Edges,
    Grid,
    OrbitControls,
} from "@react-three/drei";
import { PHYSICAL_SPECS } from "@/constants/brickSpecs";
import { createPrintableBrickGeometry } from "@/lib/brickGeometryFactory";
import { useBrickStore } from "@/store/useBrickStore";
import type { BuildLayer, FilamentColor, PlacedBrick } from "@/types/brick";

interface BrickMeshProps {
    brick: PlacedBrick;
    highlighted: boolean;
    studToleranceMm: number;
    isNewlyPlaced: boolean;
}

const EMPTY_BRICK_SET = new Set<string>();

function BrickMesh({
    brick,
    highlighted,
    studToleranceMm,
    isNewlyPlaced,
}: BrickMeshProps) {
    const meshRef = useRef<THREE.Mesh>(null);
    const color = useBrickStore((state) => state.palette).find(
        (filament) => filament.id === brick.colorId,
    )?.hex;
    const geometry = useMemo(
        () =>
            createPrintableBrickGeometry(
                brick.widthStuds,
                brick.depthStuds,
                studToleranceMm,
            ),
        [brick.widthStuds, brick.depthStuds, studToleranceMm],
    );

    useFrame((_, delta) => {
        if (!meshRef.current || !isNewlyPlaced) return;
        const targetY = brick.y * PHYSICAL_SPECS.BRICK_HEIGHT_MM;
        meshRef.current.position.y = THREE.MathUtils.damp(
            meshRef.current.position.y,
            targetY,
            7,
            delta,
        );
    });

    return (
        <mesh
            ref={meshRef}
            geometry={geometry}
            position={[
                (brick.x + brick.widthStuds / 2) *
                    PHYSICAL_SPECS.STUD_PITCH_MM,
                (brick.y + (isNewlyPlaced ? 5 : 0)) *
                    PHYSICAL_SPECS.BRICK_HEIGHT_MM,
                (brick.z + brick.depthStuds / 2) *
                    PHYSICAL_SPECS.STUD_PITCH_MM,
            ]}
        >
            <meshStandardMaterial color={color ?? "#808080"} />
            {highlighted && <Edges color="#ffffff" threshold={15} />}
        </mesh>
    );
}

function BuildScene({
    layers,
    currentStepLayer,
    studToleranceMm,
    placedBrickIds,
    previewCompletedModel,
}: {
    layers: BuildLayer[];
    currentStepLayer: number;
    studToleranceMm: number;
    placedBrickIds: Set<string>;
    previewCompletedModel: boolean;
}) {
    const visibleLayers = previewCompletedModel
        ? layers
        : layers
              .filter((layer) => layer.layerIndex <= currentStepLayer)
              .map((layer) =>
                  layer.layerIndex === currentStepLayer
                      ? {
                            ...layer,
                            bricks: layer.bricks.filter((brick) =>
                                placedBrickIds.has(brick.uid),
                            ),
                        }
                      : layer,
              );
    const maxWidth = Math.max(
        1,
        ...layers.flatMap((layer) =>
            layer.bricks.map(
                (brick) => brick.x + brick.widthStuds,
            ),
        ),
    );
    const maxDepth = Math.max(
        1,
        ...layers.flatMap((layer) =>
            layer.bricks.map(
                (brick) => brick.z + brick.depthStuds,
            ),
        ),
    );
    const centerX = (maxWidth * PHYSICAL_SPECS.STUD_PITCH_MM) / 2;
    const centerZ = (maxDepth * PHYSICAL_SPECS.STUD_PITCH_MM) / 2;
    const modelSize = Math.max(maxWidth, maxDepth) * PHYSICAL_SPECS.STUD_PITCH_MM;
    const cameraDistance = Math.max(140, modelSize * 1.65);

    return (
        <>
            <color attach="background" args={["#e2e8f0"]} />
            <ambientLight intensity={1.8} />
            <directionalLight position={[120, 180, 100]} intensity={2.2} />
            <directionalLight position={[-100, 80, -120]} intensity={0.8} />
            <Bounds fit clip observe margin={1.25}>
                <group position={[-centerX, 0, -centerZ]}>
                    {visibleLayers.flatMap((layer) =>
                        layer.bricks.map((brick) => (
                            <BrickMesh
                                key={brick.uid}
                                brick={brick}
                                highlighted={
                                    !previewCompletedModel &&
                                    layer.layerIndex === currentStepLayer
                                }
                                studToleranceMm={studToleranceMm}
                                isNewlyPlaced={
                                    !previewCompletedModel &&
                                    layer.layerIndex === currentStepLayer
                                }
                            />
                        )),
                    )}
                </group>
            </Bounds>
            <Grid
                args={[
                    Math.max(maxWidth, maxDepth) *
                        PHYSICAL_SPECS.STUD_PITCH_MM,
                    Math.max(maxWidth, maxDepth) *
                        PHYSICAL_SPECS.STUD_PITCH_MM,
                ]}
                cellSize={PHYSICAL_SPECS.STUD_PITCH_MM}
                cellThickness={0.6}
                cellColor="#94a3b8"
                sectionSize={PHYSICAL_SPECS.STUD_PITCH_MM * 4}
                sectionThickness={1.2}
                sectionColor="#64748b"
                position={[0, -0.02, 0]}
            />
            <OrbitControls
                makeDefault
                target={[
                    0,
                    Math.max(
                        10,
                        (currentStepLayer + 1) *
                            PHYSICAL_SPECS.BRICK_HEIGHT_MM /
                            2,
                    ),
                    0,
                ]}
                minDistance={Math.max(40, cameraDistance * 0.35)}
                maxDistance={cameraDistance * 4}
            />
        </>
    );
}

function getLayerParts(
    layer: BuildLayer | undefined,
    palette: FilamentColor[],
) {
    const groups = new Map<
        string,
        { colorId: string; colorName: string; colorHex: string; partId: string; count: number }
    >();

    for (const brick of layer?.bricks ?? []) {
        const filament = palette.find(
            (color) => color.id === brick.colorId,
        );
        const shortSide = Math.min(brick.widthStuds, brick.depthStuds);
        const longSide = Math.max(brick.widthStuds, brick.depthStuds);
        const partId = `${shortSide}x${longSide}`;
        const key = `${partId}_${brick.colorId}`;
        const existing = groups.get(key);
        if (existing) {
            existing.count += 1;
        } else {
            groups.set(key, {
                colorId: brick.colorId,
                colorName: filament?.name ?? brick.colorId,
                colorHex: filament?.hex ?? "#808080",
                partId,
                count: 1,
            });
        }
    }

    return [...groups.values()].sort(
        (first, second) =>
            first.colorName.localeCompare(second.colorName, "tr") ||
            second.partId.localeCompare(first.partId, "en"),
    );
}

function getModelColorSummary(layers: BuildLayer[], palette: FilamentColor[]) {
    const groups = new Map<
        string,
        { colorId: string; colorName: string; colorHex: string; count: number }
    >();

    for (const layer of layers) {
        for (const brick of layer.bricks) {
            const filament = palette.find(
                (color) => color.id === brick.colorId,
            );
            const existing = groups.get(brick.colorId);
            if (existing) {
                existing.count += 1;
            } else {
                groups.set(brick.colorId, {
                    colorId: brick.colorId,
                    colorName: filament?.name ?? brick.colorId,
                    colorHex: filament?.hex ?? "#808080",
                    count: 1,
                });
            }
        }
    }

    return [...groups.values()].sort(
        (first, second) =>
            second.count - first.count ||
            first.colorName.localeCompare(second.colorName, "tr"),
    );
}

export function InteractiveManual3D() {
    const layers = useBrickStore((state) => state.layers);
    const palette = useBrickStore((state) => state.palette);
    const currentStepLayer = useBrickStore((state) => state.currentStepLayer);
    const studToleranceMm = useBrickStore(
        (state) => state.printerConfig.studToleranceMm,
    );
    const setCurrentStepLayer = useBrickStore(
        (state) => state.setCurrentStepLayer,
    );
    const [isPlaying, setIsPlaying] = useState(false);
    const [previewCompletedModel, setPreviewCompletedModel] = useState(false);
    const [webglAvailable, setWebglAvailable] = useState<boolean | null>(null);
    const [webglContextLost, setWebglContextLost] = useState(false);
    const [rendererCanvas, setRendererCanvas] =
        useState<HTMLCanvasElement | null>(null);
    const [placedBricksByLayer, setPlacedBricksByLayer] = useState<
        Record<number, Set<string>>
    >({});
    const totalLayers = layers.length;
    const currentLayer = layers[currentStepLayer];
    const layerParts = useMemo(
        () => getLayerParts(currentLayer, palette),
        [currentLayer, palette],
    );
    const modelColorSummary = useMemo(
        () => getModelColorSummary(layers, palette),
        [layers, palette],
    );

    const placedBrickIds = useMemo(
        () => placedBricksByLayer[currentStepLayer] ?? EMPTY_BRICK_SET,
        [currentStepLayer, placedBricksByLayer],
    );

    const remainingParts = useMemo(() => {
        const parts = new Map<string, { partId: string; colorId: string; colorName: string; colorHex: string; count: number }>();
        for (const brick of currentLayer?.bricks ?? []) {
            if (placedBrickIds.has(brick.uid)) continue;
            const filament = palette.find(
                (color) => color.id === brick.colorId,
            );
            const shortSide = Math.min(brick.widthStuds, brick.depthStuds);
            const longSide = Math.max(brick.widthStuds, brick.depthStuds);
            const partId = `${shortSide}x${longSide}`;
            const key = `${partId}_${brick.colorId}`;
            const existing = parts.get(key);
            if (existing) existing.count += 1;
            else {
                parts.set(key, {
                    partId,
                    colorId: brick.colorId,
                    colorName: filament?.name ?? brick.colorId,
                    colorHex: filament?.hex ?? "#808080",
                    count: 1,
                });
            }
        }
        return [...parts.values()];
    }, [currentLayer, palette, placedBrickIds]);

    const placePart = (partId: string, colorId: string) => {
        const brick = currentLayer?.bricks.find((candidate) => {
            const shortSide = Math.min(candidate.widthStuds, candidate.depthStuds);
            const longSide = Math.max(candidate.widthStuds, candidate.depthStuds);
            return (
                !placedBrickIds.has(candidate.uid) &&
                `${shortSide}x${longSide}` === partId &&
                candidate.colorId === colorId
            );
        });
        if (!brick) return;
        setPlacedBricksByLayer((current) => ({
            ...current,
            [currentStepLayer]: new Set(
                current[currentStepLayer] ?? new Set<string>(),
            ).add(brick.uid),
        }));
    };

    const handleDrop = (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        const [partId, colorId] = event.dataTransfer
            .getData("text/plain")
            .split("|");
        if (partId && colorId) placePart(partId, colorId);
    };

    useEffect(() => {
        if (!isPlaying || totalLayers < 2) {
            return;
        }

        const timer = window.setInterval(() => {
            const nextLayer = useBrickStore.getState().currentStepLayer + 1;
            if (nextLayer >= useBrickStore.getState().layers.length) {
                setIsPlaying(false);
            } else {
                setCurrentStepLayer(nextLayer);
            }
        }, 1400);

        return () => window.clearInterval(timer);
    }, [isPlaying, setCurrentStepLayer, totalLayers]);

    const previousStep = () =>
        setCurrentStepLayer(Math.max(0, currentStepLayer - 1));
    const nextStep = () =>
        setCurrentStepLayer(Math.min(totalLayers - 1, currentStepLayer + 1));

    useEffect(() => {
        const canvas = document.createElement("canvas");
        const context =
            canvas.getContext("webgl2") ?? canvas.getContext("webgl");
        const frame = window.requestAnimationFrame(() =>
            setWebglAvailable(context !== null),
        );
        return () => window.cancelAnimationFrame(frame);
    }, []);

    useEffect(() => {
        if (!rendererCanvas) return;

        const handleContextLost = (event: Event) => {
            event.preventDefault();
            setWebglContextLost(true);
        };
        const handleContextRestored = () => setWebglContextLost(false);

        rendererCanvas.addEventListener("webglcontextlost", handleContextLost);
        rendererCanvas.addEventListener(
            "webglcontextrestored",
            handleContextRestored,
        );
        return () => {
            rendererCanvas.removeEventListener(
                "webglcontextlost",
                handleContextLost,
            );
            rendererCanvas.removeEventListener(
                "webglcontextrestored",
                handleContextRestored,
            );
        };
    }, [rendererCanvas]);

    const sceneContent =
        webglAvailable === false || webglContextLost ? (
            <div className="flex h-full min-h-0 items-center justify-center bg-slate-900 p-6 text-center">
                <div className="max-w-md rounded-2xl border border-white/10 bg-white/10 p-8 text-white">
                    <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-400 text-2xl text-slate-950">
                        3D
                    </div>
                    <h2 className="mt-4 text-xl font-bold">
                        3D görünüm başlatılamadı
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-slate-300">
                        Tarayıcınızda WebGL kapalı veya grafik belleği
                        tükendi. Kılavuz
                        kontrolleri ve parça listesi çalışmaya devam eder;
                        3D görünümü görmek için donanım hızlandırmayı
                        etkinleştirip sayfayı yenileyin.
                    </p>
                </div>
            </div>
        ) : webglAvailable === null ? (
            <div className="flex h-full min-h-0 items-center justify-center bg-slate-900 text-sm text-slate-300">
                3D görünüm hazırlanıyor...
            </div>
        ) : (
            <Canvas
                camera={{ position: [0, 120, 420], fov: 38, near: 0.1, far: 5000 }}
                className="h-full w-full"
                onCreated={({ gl }) => setRendererCanvas(gl.domElement)}
            >
                <BuildScene
                    layers={layers}
                    currentStepLayer={currentStepLayer}
                    studToleranceMm={studToleranceMm}
                    placedBrickIds={
                        previewCompletedModel
                            ? new Set(
                                  layers.flatMap((layer) =>
                                      layer.bricks.map((brick) => brick.uid),
                                  ),
                              )
                            : placedBrickIds
                    }
                    previewCompletedModel={previewCompletedModel}
                />
            </Canvas>
        );

    return (
        <section
            className="relative h-full min-h-0 overflow-hidden rounded-xl bg-slate-100 shadow-inner"
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleDrop}
        >
            {sceneContent}

            {previewCompletedModel ? (
                <button
                    type="button"
                    className="absolute right-4 top-4 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-sm font-semibold text-slate-700 shadow-lg backdrop-blur transition hover:bg-white"
                    onClick={() => setPreviewCompletedModel(false)}
                >
                    Montaj moduna dön
                </button>
            ) : (
                <div className="absolute right-4 top-4 max-h-[calc(100%-7rem)] w-80 overflow-y-auto rounded-lg bg-white/95 p-4 shadow-lg backdrop-blur sm:w-96">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
                            Montaj modu
                        </p>
                        <h2 className="mt-1 font-semibold text-slate-900">
                            Parçaları yerine tak
                        </h2>
                    </div>
                    <button
                        type="button"
                        className={`mt-3 w-full rounded-lg px-3 py-2 text-sm font-semibold transition ${
                            previewCompletedModel
                                ? "bg-blue-600 text-white"
                                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                        onClick={() =>
                            setPreviewCompletedModel((previewing) => !previewing)
                        }
                    >
                        {previewCompletedModel
                            ? "Montaj moduna dön"
                            : "Bitmiş modeli ön izle"}
                    </button>
                    <span className="rounded-full bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700">
                        {currentLayer?.bricks.filter((brick) =>
                            placedBrickIds.has(brick.uid),
                        ).length ?? 0}
                        /{currentLayer?.bricks.length ?? 0}
                    </span>
                </div>
                {currentLayer && remainingParts.length === 0 ? (
                    <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                        <strong>Katman tamamlandı!</strong>
                        <span className="mt-1 block text-xs">
                            Sonraki adıma geçmeye hazırsın.
                        </span>
                    </div>
                ) : layerParts.length === 0 ? (
                    <p className="mt-2 text-sm text-slate-500">
                        Henüz oluşturulmuş bir katman yok.
                    </p>
                ) : (
                    <ul className="mt-3 space-y-2">
                        {remainingParts.map((part) => (
                            <li
                                key={`${part.partId}_${part.colorId}`}
                                draggable
                                onDragStart={(event) => {
                                    event.dataTransfer.setData(
                                        "text/plain",
                                        `${part.partId}|${part.colorId}`,
                                    );
                                }}
                                onClick={() => placePart(part.partId, part.colorId)}
                                className="group flex cursor-grab items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm transition hover:border-blue-300 hover:bg-blue-50 active:cursor-grabbing"
                            >
                                <span className="flex items-center gap-2 text-slate-700">
                                    <span
                                        className="h-7 w-7 rounded-md border border-slate-300 shadow-sm"
                                        style={{ backgroundColor: part.colorHex }}
                                    />
                                    <span>
                                        <strong className="block text-xs text-slate-800">
                                            {part.partId} brick
                                        </strong>
                                        <span className="text-[11px] text-slate-500">
                                            {part.colorName}
                                        </span>
                                    </span>
                                </span>
                                <span className="flex items-center gap-2">
                                    <strong className="text-slate-900">×{part.count}</strong>
                                    <span className="text-[10px] font-semibold text-blue-600 opacity-0 transition group-hover:opacity-100">
                                        Tak
                                    </span>
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
                <p className="mt-3 text-[11px] leading-4 text-slate-400">
                    Parçayı sürükleyip modele bırak veya kartına tıkla.
                </p>
                {modelColorSummary.length > 0 && (
                    <div className="mt-4 border-t border-slate-200 pt-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                            Modelin toplam renkleri
                        </h3>
                        <ul className="mt-2 grid grid-cols-2 gap-1.5">
                            {modelColorSummary.map((color) => (
                                <li
                                    key={color.colorId}
                                    className="flex items-center gap-1.5 text-xs text-slate-600"
                                >
                                    <span
                                        className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-300"
                                        style={{ backgroundColor: color.colorHex }}
                                    />
                                    <span className="truncate" title={color.colorName}>
                                        {color.colorName}
                                    </span>
                                    <strong className="ml-auto text-slate-800">
                                        {color.count}
                                    </strong>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
                </div>
            )}

            {!previewCompletedModel && (
                <div className="absolute bottom-4 left-1/2 flex w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-lg bg-white/95 p-3 shadow-lg backdrop-blur">
                <button
                    type="button"
                    className="rounded bg-slate-800 px-3 py-2 text-sm text-white disabled:opacity-40"
                    onClick={() => setCurrentStepLayer(0)}
                    disabled={totalLayers === 0 || currentStepLayer === 0}
                >
                    « İlk Katman
                </button>
                <button
                    type="button"
                    className="rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-40"
                    onClick={previousStep}
                    disabled={totalLayers === 0 || currentStepLayer === 0}
                >
                    ‹ Önceki Adım
                </button>
                <span className="min-w-32 text-center text-sm font-medium text-slate-700">
                    Katman {totalLayers === 0 ? 0 : currentStepLayer + 1} /{" "}
                    {totalLayers}
                </span>
                <input
                    type="range"
                    min="0"
                    max={Math.max(0, totalLayers - 1)}
                    value={Math.min(currentStepLayer, Math.max(0, totalLayers - 1))}
                    onChange={(event) =>
                        setCurrentStepLayer(Number(event.target.value))
                    }
                    disabled={totalLayers === 0}
                    aria-label="Katman seçici"
                />
                <button
                    type="button"
                    className="rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-40"
                    onClick={nextStep}
                    disabled={totalLayers === 0 || currentStepLayer >= totalLayers - 1}
                >
                    Sonraki Adım ›
                </button>
                <button
                    type="button"
                    className="rounded bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-40"
                    onClick={() => setIsPlaying((playing) => !playing)}
                    disabled={totalLayers < 2}
                >
                    {isPlaying ? "Duraklat" : "Otomatik Oynat"}
                </button>
                </div>
            )}
        </section>
    );
}
