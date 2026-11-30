"use client";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type PointerEvent as ReactPointerEvent,
} from "react";
import {
    ArrowLeftRight,
    Box,
    Download,
    Eraser,
    FlipHorizontal2,
    Grid3X3,
    PaintBucket,
    Pencil,
    Pipette,
    PlusSquare,
    Redo2,
    RotateCcw,
    Trash2,
    Undo2,
    ZoomIn,
    ZoomOut,
} from "lucide-react";
import {
    applyStrokeToGrid,
    cloneGrid,
    countFilledPixels,
    createEmptyGrid,
    exportPixelGridToPngBlob,
    flipGridHorizontal,
    floodFillGrid,
    interpolateLine,
    viewYToGridY,
    type GridPoint,
    type PixelGrid,
    type PixelTool,
} from "@/lib/pixelEditorUtils";
import { useBrickStore } from "@/store/useBrickStore";

const MAX_HISTORY_STEPS = 40;
const CANVAS_PRESETS = [
    { label: "16×16", size: 16 },
    { label: "24×24", size: 24 },
    { label: "32×32", size: 32 },
] as const;

const TOOLS: {
    id: PixelTool;
    label: string;
    shortcut: string;
    icon: typeof Pencil;
}[] = [
    { id: "pencil", label: "Kalem", shortcut: "B", icon: Pencil },
    { id: "eraser", label: "Silgi", shortcut: "E", icon: Eraser },
    { id: "bucket", label: "Boya Kovası", shortcut: "G", icon: PaintBucket },
    { id: "eyedropper", label: "Damlalık", shortcut: "I", icon: Pipette },
];

export function PixelArtEditor() {
    const storeGrid = useBrickStore((state) => state.grid2D);
    const photoGrid2D = useBrickStore((state) => state.photoGrid2D);
    const hasPixelEdits = useBrickStore((state) => state.hasPixelEdits);
    const isBlankPixelCanvas = useBrickStore(
        (state) => state.isBlankPixelCanvas,
    );
    const palette = useBrickStore((state) => state.palette);
    const layers = useBrickStore((state) => state.layers);
    const bom = useBrickStore((state) => state.bom);

    const updatePixelGrid = useBrickStore((state) => state.updatePixelGrid);
    const startBlankPixelCanvas = useBrickStore(
        (state) => state.startBlankPixelCanvas,
    );
    const resetPixelEditsToPhoto = useBrickStore(
        (state) => state.resetPixelEditsToPhoto,
    );
    const setActiveTab = useBrickStore((state) => state.setActiveTab);

    const [activeTool, setActiveTool] = useState<PixelTool>("pencil");
    const [selectedColorId, setSelectedColorId] = useState<string>(
        () => palette[0]?.id ?? "brick-red",
    );
    const [mirrorX, setMirrorX] = useState(false);
    const [showGrid, setShowGrid] = useState(true);
    const [cellSize, setCellSize] = useState(20);
    const [hoverCell, setHoverCell] = useState<GridPoint | null>(null);
    const [isExportingPng, setIsExportingPng] = useState(false);
    const [statusNote, setStatusNote] = useState<string | null>(null);

    // Local display grid for 60fps painting during pointer drag; synced with store on stroke end
    const [draftGrid, setDraftGrid] = useState<PixelGrid | null>(null);
    const [undoStack, setUndoStack] = useState<PixelGrid[]>([]);
    const [redoStack, setRedoStack] = useState<PixelGrid[]>([]);

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const lastCommittedGridRef = useRef<PixelGrid | null>(null);

    // Active drag stroke mutable refs (zero React re-renders per pixel while dragging)
    const isDrawingRef = useRef(false);
    const strokeEraseRef = useRef(false);
    const strokeStartGridRef = useRef<PixelGrid | null>(null);
    const strokeLiveGridRef = useRef<PixelGrid | null>(null);
    const strokeChangedRef = useRef(false);
    const lastCellRef = useRef<GridPoint | null>(null);

    const activeGrid = draftGrid ?? storeGrid;
    const gridHeight = activeGrid.length;
    const gridWidth = activeGrid[0]?.length ?? 0;

    const pickerPalette = useMemo(() => {
        const hasNamedWhite = palette.some(
            (color) => color.id === "brick-white" || color.id === "pla-white",
        );
        return hasNamedWhite
            ? palette.filter((color) => color.id !== "white")
            : palette;
    }, [palette]);

    // Ensure selectedColorId always points to an available color in the active palette
    const resolvedColorId = useMemo(() => {
        if (pickerPalette.some((color) => color.id === selectedColorId)) {
            return selectedColorId;
        }
        return pickerPalette[0]?.id ?? palette[0]?.id ?? "";
    }, [pickerPalette, palette, selectedColorId]);

    const activeColor = useMemo(
        () =>
            pickerPalette.find((color) => color.id === resolvedColorId) ??
            pickerPalette[0] ??
            palette[0],
        [pickerPalette, palette, resolvedColorId],
    );

    const paletteHexById = useMemo(
        () => new Map(palette.map((color) => [color.id, color.hex])),
        [palette],
    );

    const filledPixelCount = useMemo(
        () => countFilledPixels(activeGrid),
        [activeGrid],
    );

    const totalBrickCount = useMemo(
        () => bom.reduce((sum, item) => sum + item.count, 0),
        [bom],
    );

    // Reset undo/redo history when an external pipeline/sample/blank-canvas update replaces storeGrid
    useEffect(() => {
        if (storeGrid !== lastCommittedGridRef.current) {
            setDraftGrid(null);
            setUndoStack([]);
            setRedoStack([]);
            lastCommittedGridRef.current = storeGrid;
        }
    }, [storeGrid]);

    // Auto-fit zoom whenever grid dimensions change significantly
    const fitCanvasToViewport = useCallback(() => {
        const container = viewportRef.current;
        if (!container || gridWidth === 0 || gridHeight === 0) return;
        const padding = 48;
        const availW = Math.max(180, container.clientWidth - padding);
        const availH = Math.max(180, container.clientHeight - padding);
        const ideal = Math.floor(
            Math.min(availW / gridWidth, availH / gridHeight),
        );
        setCellSize(Math.max(10, Math.min(30, ideal)));
    }, [gridWidth, gridHeight]);

    useEffect(() => {
        fitCanvasToViewport();
    }, [fitCanvasToViewport]);

    const commitGridChange = useCallback(
        (nextGrid: PixelGrid, previousGrid: PixelGrid) => {
            setUndoStack((prev) => {
                const next = [...prev, cloneGrid(previousGrid)];
                return next.length > MAX_HISTORY_STEPS
                    ? next.slice(next.length - MAX_HISTORY_STEPS)
                    : next;
            });
            setRedoStack([]);
            lastCommittedGridRef.current = nextGrid;
            setDraftGrid(null);
            updatePixelGrid(nextGrid);
        },
        [updatePixelGrid],
    );

    const handleUndo = useCallback(() => {
        if (undoStack.length === 0) return;
        const previous = undoStack[undoStack.length - 1];
        setUndoStack((prev) => prev.slice(0, -1));
        setRedoStack((prev) => [
            ...prev.slice(-(MAX_HISTORY_STEPS - 1)),
            cloneGrid(storeGrid),
        ]);
        lastCommittedGridRef.current = previous;
        setDraftGrid(null);
        updatePixelGrid(previous);
    }, [undoStack, storeGrid, updatePixelGrid]);

    const handleRedo = useCallback(() => {
        if (redoStack.length === 0) return;
        const next = redoStack[redoStack.length - 1];
        setRedoStack((prev) => prev.slice(0, -1));
        setUndoStack((prev) => [
            ...prev.slice(-(MAX_HISTORY_STEPS - 1)),
            cloneGrid(storeGrid),
        ]);
        lastCommittedGridRef.current = next;
        setDraftGrid(null);
        updatePixelGrid(next);
    }, [redoStack, storeGrid, updatePixelGrid]);

    // Keyboard shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Y, B/E/G/I tools
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT")
            ) {
                return;
            }
            const key = event.key.toLowerCase();
            if ((event.ctrlKey || event.metaKey) && key === "z") {
                event.preventDefault();
                if (event.shiftKey) {
                    handleRedo();
                } else {
                    handleUndo();
                }
                return;
            }
            if ((event.ctrlKey || event.metaKey) && key === "y") {
                event.preventDefault();
                handleRedo();
                return;
            }
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (key === "b") setActiveTool("pencil");
            else if (key === "e") setActiveTool("eraser");
            else if (key === "g") setActiveTool("bucket");
            else if (key === "i") setActiveTool("eyedropper");
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [handleUndo, handleRedo]);

    // Render crisp 2D brick-pixel canvas
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || gridWidth === 0 || gridHeight === 0) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = gridWidth * cellSize;
        const cssH = gridHeight * cellSize;
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        // 1. Transparency checkerboard background
        for (let viewY = 0; viewY < gridHeight; viewY += 1) {
            for (let x = 0; x < gridWidth; x += 1) {
                ctx.fillStyle = (x + viewY) % 2 === 0 ? "#f8fafc" : "#e2e8f0";
                ctx.fillRect(x * cellSize, viewY * cellSize, cellSize, cellSize);
            }
        }

        // 2. Brick cells with subtle bevel + stud highlight
        const drawStud = cellSize >= 16;
        for (let viewY = 0; viewY < gridHeight; viewY += 1) {
            const gridY = viewYToGridY(viewY, gridHeight);
            const row = activeGrid[gridY];
            if (!row) continue;
            for (let x = 0; x < gridWidth; x += 1) {
                const colorId = row[x];
                if (!colorId) continue;
                const hex = paletteHexById.get(colorId) ?? "#64748b";
                const px = x * cellSize;
                const py = viewY * cellSize;

                ctx.fillStyle = hex;
                ctx.fillRect(px, py, cellSize, cellSize);

                // Subtle top highlight & bottom shade for tactile brick depth
                ctx.fillStyle = "rgba(255,255,255,0.18)";
                ctx.fillRect(px, py, cellSize, Math.max(1, cellSize * 0.12));
                ctx.fillStyle = "rgba(15,23,42,0.14)";
                ctx.fillRect(
                    px,
                    py + cellSize - Math.max(1, cellSize * 0.12),
                    cellSize,
                    Math.max(1, cellSize * 0.12),
                );

                if (drawStud) {
                    ctx.beginPath();
                    ctx.arc(
                        px + cellSize / 2,
                        py + cellSize / 2,
                        cellSize * 0.22,
                        0,
                        Math.PI * 2,
                    );
                    ctx.fillStyle = "rgba(255,255,255,0.16)";
                    ctx.fill();
                    ctx.strokeStyle = "rgba(15,23,42,0.14)";
                    ctx.lineWidth = 0.75;
                    ctx.stroke();
                }
            }
        }

        // 3. Pixel grid lines
        if (showGrid) {
            ctx.strokeStyle = "rgba(15, 23, 42, 0.12)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let x = 0; x <= gridWidth; x += 1) {
                const pos = Math.round(x * cellSize) + 0.5;
                ctx.moveTo(pos, 0);
                ctx.lineTo(pos, cssH);
            }
            for (let y = 0; y <= gridHeight; y += 1) {
                const pos = Math.round(y * cellSize) + 0.5;
                ctx.moveTo(0, pos);
                ctx.lineTo(cssW, pos);
            }
            ctx.stroke();
        }

        // 4. Mirror symmetry axis indicator
        if (mirrorX) {
            const midX = (gridWidth * cellSize) / 2;
            ctx.save();
            ctx.strokeStyle = "#2563eb";
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(midX, 0);
            ctx.lineTo(midX, cssH);
            ctx.stroke();
            ctx.restore();
        }

        // 5. Hover cell outline (+ mirrored preview when symmetry enabled)
        if (hoverCell) {
            const drawOutline = (cx: number, cy: number, dashed = false) => {
                if (cx < 0 || cx >= gridWidth || cy < 0 || cy >= gridHeight) {
                    return;
                }
                ctx.save();
                ctx.strokeStyle =
                    activeTool === "eraser" ? "#dc2626" : "#0f172a";
                ctx.lineWidth = 1.75;
                if (dashed) ctx.setLineDash([2, 2]);
                ctx.strokeRect(
                    cx * cellSize + 1,
                    cy * cellSize + 1,
                    cellSize - 2,
                    cellSize - 2,
                );
                ctx.restore();
            };

            drawOutline(hoverCell.x, hoverCell.viewY);
            if (
                mirrorX &&
                (activeTool === "pencil" || activeTool === "eraser")
            ) {
                const mirroredX = gridWidth - 1 - hoverCell.x;
                if (mirroredX !== hoverCell.x) {
                    drawOutline(mirroredX, hoverCell.viewY, true);
                }
            }
        }
    }, [
        activeGrid,
        gridWidth,
        gridHeight,
        cellSize,
        paletteHexById,
        showGrid,
        mirrorX,
        hoverCell,
        activeTool,
    ]);

    const getCellFromPointerEvent = (
        event: ReactPointerEvent<HTMLCanvasElement>,
    ): GridPoint | null => {
        const canvas = canvasRef.current;
        if (!canvas || gridWidth === 0 || gridHeight === 0) return null;
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const x = Math.floor(((event.clientX - rect.left) / rect.width) * gridWidth);
        const viewY = Math.floor(
            ((event.clientY - rect.top) / rect.height) * gridHeight,
        );
        if (x < 0 || x >= gridWidth || viewY < 0 || viewY >= gridHeight) {
            return null;
        }
        return { x, viewY };
    };

    const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        event.preventDefault();
        const cell = getCellFromPointerEvent(event);
        if (!cell) return;
        setHoverCell(cell);

        const isRightClick = event.button === 2;
        const effectiveTool: PixelTool = isRightClick ? "eraser" : activeTool;

        if (effectiveTool === "eyedropper") {
            const gridY = viewYToGridY(cell.viewY, gridHeight);
            const picked = activeGrid[gridY]?.[cell.x];
            if (picked) {
                setSelectedColorId(picked);
                setActiveTool("pencil");
            }
            return;
        }

        if (effectiveTool === "bucket") {
            const fillColor = resolvedColorId || null;
            const { grid: filled, changed } = floodFillGrid(
                storeGrid,
                cell.x,
                cell.viewY,
                fillColor,
            );
            if (changed) {
                commitGridChange(filled, storeGrid);
            }
            return;
        }

        // Start pencil or eraser drag stroke
        event.currentTarget.setPointerCapture(event.pointerId);
        isDrawingRef.current = true;
        strokeEraseRef.current = effectiveTool === "eraser";
        strokeStartGridRef.current = storeGrid;
        lastCellRef.current = cell;

        const paintColor = strokeEraseRef.current ? null : resolvedColorId || null;
        const { grid: nextGrid, changed } = applyStrokeToGrid(
            storeGrid,
            [cell],
            paintColor,
            mirrorX,
        );
        strokeLiveGridRef.current = nextGrid;
        strokeChangedRef.current = changed;
        if (changed) {
            setDraftGrid(nextGrid);
        }
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const cell = getCellFromPointerEvent(event);
        setHoverCell(cell);
        if (!isDrawingRef.current || !cell) return;

        const prev = lastCellRef.current ?? cell;
        if (prev.x === cell.x && prev.viewY === cell.viewY) return;

        const points = interpolateLine(prev.x, prev.viewY, cell.x, cell.viewY);
        const base = strokeLiveGridRef.current ?? storeGrid;
        const paintColor = strokeEraseRef.current ? null : resolvedColorId || null;
        const { grid: nextGrid, changed } = applyStrokeToGrid(
            base,
            points,
            paintColor,
            mirrorX,
        );
        lastCellRef.current = cell;
        if (changed) {
            strokeLiveGridRef.current = nextGrid;
            strokeChangedRef.current = true;
            setDraftGrid(nextGrid);
        }
    };

    const finishStroke = () => {
        if (!isDrawingRef.current) return;
        isDrawingRef.current = false;
        lastCellRef.current = null;

        const finalGrid = strokeLiveGridRef.current;
        const startGrid = strokeStartGridRef.current;
        const didChange = strokeChangedRef.current;

        strokeLiveGridRef.current = null;
        strokeStartGridRef.current = null;
        strokeChangedRef.current = false;

        if (didChange && finalGrid && startGrid) {
            commitGridChange(finalGrid, startGrid);
        } else {
            setDraftGrid(null);
        }
    };

    const handleFlipHorizontal = () => {
        if (gridWidth === 0 || gridHeight === 0) return;
        const flipped = flipGridHorizontal(storeGrid);
        commitGridChange(flipped, storeGrid);
    };

    const handleClearCanvas = () => {
        if (gridWidth === 0 || gridHeight === 0 || filledPixelCount === 0) return;
        const cleared = createEmptyGrid(gridWidth, gridHeight);
        commitGridChange(cleared, storeGrid);
    };

    const handleExportPng = async () => {
        if (filledPixelCount === 0 || isExportingPng) return;
        setIsExportingPng(true);
        setStatusNote(null);
        try {
            const blob = await exportPixelGridToPngBlob(activeGrid, palette);
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = `brick-pixel-${gridWidth}x${gridHeight}.png`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            setStatusNote("Şeffaf PNG indirildi.");
        } catch (error) {
            setStatusNote(
                error instanceof Error
                    ? error.message
                    : "PNG dışa aktarılamadı.",
            );
        } finally {
            setIsExportingPng(false);
        }
    };

    const hasCanvas = gridWidth > 0 && gridHeight > 0;

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {/* Top Studio Toolbar */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                    {/* Drawing Tools */}
                    <div
                        className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5"
                        role="group"
                        aria-label="Çizim araçları"
                    >
                        {TOOLS.map((tool) => {
                            const Icon = tool.icon;
                            const isActive = activeTool === tool.id;
                            return (
                                <button
                                    key={tool.id}
                                    type="button"
                                    onClick={() => setActiveTool(tool.id)}
                                    aria-pressed={isActive}
                                    title={`${tool.label} (${tool.shortcut})`}
                                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                                        isActive
                                            ? "bg-slate-900 text-white"
                                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                                    }`}
                                >
                                    <Icon className="h-3.5 w-3.5" />
                                    <span className="hidden sm:inline">
                                        {tool.label}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="h-5 w-px bg-slate-200" />

                    {/* Symmetry & Grid Toggles */}
                    <button
                        type="button"
                        onClick={() => setMirrorX((prev) => !prev)}
                        aria-pressed={mirrorX}
                        title="Dikey eksende simetrik çizim"
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            mirrorX
                                ? "border-blue-600 bg-blue-50 text-blue-700"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                    >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                        <span>Simetri</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setShowGrid((prev) => !prev)}
                        aria-pressed={showGrid}
                        title="Piksel ızgarasını aç/kapat"
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            showGrid
                                ? "border-slate-300 bg-slate-100 text-slate-800"
                                : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                        }`}
                    >
                        <Grid3X3 className="h-3.5 w-3.5" />
                        <span className="hidden md:inline">Izgara</span>
                    </button>

                    <div className="h-5 w-px bg-slate-200" />

                    {/* History & Quick Canvas Operations */}
                    <button
                        type="button"
                        onClick={handleUndo}
                        disabled={undoStack.length === 0}
                        aria-label="Geri al"
                        title="Geri Al (Ctrl+Z)"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <Undo2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleRedo}
                        disabled={redoStack.length === 0}
                        aria-label="İleri al"
                        title="İleri Al (Ctrl+Y)"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <Redo2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleFlipHorizontal}
                        disabled={!hasCanvas || filledPixelCount === 0}
                        aria-label="Yatay çevir"
                        title="Modeli Yatay Çevir"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleClearCanvas}
                        disabled={!hasCanvas || filledPixelCount === 0}
                        aria-label="Tuvali temizle"
                        title="Tüm Pikselleri Temizle"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-rose-600 transition hover:border-rose-200 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <Trash2 className="h-3.5 w-3.5" />
                    </button>

                    {hasPixelEdits && photoGrid2D.length > 0 && (
                        <button
                            type="button"
                            onClick={() => resetPixelEditsToPhoto()}
                            title="Piksel değişikliklerini geri al ve fotoğraf modeline dön"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Fotoğraftan Sıfırla</span>
                        </button>
                    )}
                </div>

                {/* Right Actions: PNG Download & Primary 3D CTA */}
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => void handleExportPng()}
                        disabled={filledPixelCount === 0 || isExportingPng}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <Download className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">PNG İndir</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab("BUILDER_3D")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700"
                    >
                        <Box className="h-3.5 w-3.5" />
                        <span>3B Modelde Gör</span>
                    </button>
                </div>
            </div>

            {/* Main Split Workspace: Interactive Canvas + Right Palette Rail */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
                {/* Interactive Pixel Canvas Stage */}
                <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-slate-100/80">
                    <div
                        ref={viewportRef}
                        className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4"
                    >
                        {!hasCanvas ? (
                            <div className="max-w-sm rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center">
                                <p className="text-sm font-bold text-slate-800">
                                    Boş bir piksel tuvali başlat
                                </p>
                                <p className="mt-1 text-xs text-slate-500">
                                    Kendi 3B brick karakterini sıfırdan çizmek
                                    için bir tuval boyutu seç.
                                </p>
                                <div className="mt-4 flex justify-center gap-2">
                                    {CANVAS_PRESETS.map((preset) => (
                                        <button
                                            key={preset.size}
                                            type="button"
                                            onClick={() =>
                                                startBlankPixelCanvas(
                                                    preset.size,
                                                    preset.size,
                                                )
                                            }
                                            className="rounded-lg border border-slate-300 bg-slate-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-blue-600"
                                        >
                                            {preset.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="inline-block rounded-lg border border-slate-300 bg-white p-2 shadow-sm">
                                <canvas
                                    ref={canvasRef}
                                    onPointerDown={handlePointerDown}
                                    onPointerMove={handlePointerMove}
                                    onPointerUp={finishStroke}
                                    onPointerCancel={finishStroke}
                                    onPointerLeave={() => {
                                        setHoverCell(null);
                                        finishStroke();
                                    }}
                                    onContextMenu={(event) =>
                                        event.preventDefault()
                                    }
                                    className="block touch-none select-none cursor-crosshair"
                                    aria-label="Piksel tasarım tuvali"
                                />
                            </div>
                        )}
                    </div>

                    {/* Clean Bottom Status & Zoom Bar */}
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="font-semibold text-slate-800">
                                {gridWidth} × {gridHeight} piksel
                            </span>
                            <span>{filledPixelCount} dolu</span>
                            <span className="text-slate-400">·</span>
                            <span>
                                {layers.length} katman · {totalBrickCount} parça
                            </span>
                            {hoverCell ? (
                                <span className="font-mono text-[11px] text-slate-500">
                                    ({hoverCell.x + 1}, {hoverCell.viewY + 1})
                                </span>
                            ) : (
                                <span className="hidden text-[11px] text-slate-400 xl:inline">
                                    Sağ tık siler · Ctrl+Z geri alır
                                </span>
                            )}
                            {statusNote && (
                                <span className="font-medium text-emerald-700">
                                    {statusNote}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() =>
                                    setCellSize((size) => Math.max(8, size - 3))
                                }
                                aria-label="Uzaklaş"
                                className="grid h-7 w-7 place-items-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
                            >
                                <ZoomOut className="h-3.5 w-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={fitCanvasToViewport}
                                className="h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50"
                            >
                                Sığdır
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    setCellSize((size) =>
                                        Math.min(36, size + 3),
                                    )
                                }
                                aria-label="Yakınlaş"
                                className="grid h-7 w-7 place-items-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
                            >
                                <ZoomIn className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    </div>
                </div>

                {/* Right Palette & New Blank Canvas Rail */}
                <aside className="flex max-h-60 w-full shrink-0 flex-col border-t border-slate-200 bg-white lg:max-h-full lg:w-64 lg:border-l lg:border-t-0">
                    {/* Active Color Indicator */}
                    <div className="shrink-0 border-b border-slate-100 p-3">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Tuğla Renkleri
                            </span>
                            <span className="text-[11px] text-slate-400">
                                {isBlankPixelCanvas
                                    ? "Serbest çizim"
                                    : hasPixelEdits
                                      ? "Düzenlendi"
                                      : "Modelden alındı"}
                            </span>
                        </div>

                        {activeColor && (
                            <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2">
                                <span
                                    className="h-7 w-7 shrink-0 rounded-md border border-slate-300 shadow-xs"
                                    style={{ backgroundColor: activeColor.hex }}
                                />
                                <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-slate-900">
                                        {activeColor.name}
                                    </p>
                                    <p className="font-mono text-[10px] uppercase text-slate-500">
                                        {activeColor.hex}
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Swatch Picker Grid */}
                    <div className="min-h-0 flex-1 overflow-y-auto p-3">
                        <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-6 lg:grid-cols-4">
                            {pickerPalette.map((color) => {
                                const isSelected =
                                    resolvedColorId === color.id &&
                                    activeTool !== "eraser";
                                return (
                                    <button
                                        key={color.id}
                                        type="button"
                                        onClick={() => {
                                            setSelectedColorId(color.id);
                                            if (
                                                activeTool === "eraser" ||
                                                activeTool === "eyedropper"
                                            ) {
                                                setActiveTool("pencil");
                                            }
                                        }}
                                        aria-label={`Renk seç: ${color.name}`}
                                        aria-pressed={isSelected}
                                        title={`${color.name} (${color.hex})`}
                                        className={`group relative aspect-square w-full rounded-lg border transition ${
                                            isSelected
                                                ? "scale-105 border-slate-900 ring-2 ring-blue-500 ring-offset-1"
                                                : "border-slate-300 hover:scale-105 hover:border-slate-500"
                                        }`}
                                        style={{ backgroundColor: color.hex }}
                                    />
                                );
                            })}
                        </div>
                    </div>

                    {/* New Blank Canvas Quick Presets */}
                    <div className="shrink-0 border-t border-slate-200 bg-slate-50/70 p-3">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            <PlusSquare className="h-3.5 w-3.5 text-blue-600" />
                            <span>Yeni Boş Tuval</span>
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-1.5">
                            {CANVAS_PRESETS.map((preset) => {
                                const isCurrentBlank =
                                    isBlankPixelCanvas &&
                                    gridWidth === preset.size &&
                                    gridHeight === preset.size;
                                return (
                                    <button
                                        key={preset.size}
                                        type="button"
                                        onClick={() =>
                                            startBlankPixelCanvas(
                                                preset.size,
                                                preset.size,
                                            )
                                        }
                                        className={`rounded-lg border py-1.5 text-xs font-semibold transition ${
                                            isCurrentBlank
                                                ? "border-blue-600 bg-blue-50 text-blue-700"
                                                : "border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-700"
                                        }`}
                                    >
                                        {preset.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </aside>
            </div>
        </div>
    );
}
