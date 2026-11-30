import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  Eraser,
  FlipHorizontal2,
  Grid3X3,
  PaintBucket,
  Pencil,
  Pipette,
  Redo2,
  RotateCcw,
  SplitSquareHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react';
import { BRICK_PALETTE, COLOR_BY_ID } from '../engine/palette';
import {
  countFilledPixels,
  createBlankGrid,
  flipHorizontal,
  floodFill,
  getPixel,
  setPixel,
} from '../engine/pixelTools';
import type { PixelGrid, PixelTool } from '../engine/types';
import { exportPixelGridToPng, triggerDownload } from '../utils/browserImage';

interface PixelEditorViewProps {
  grid: PixelGrid;
  onGridChange: (next: PixelGrid, pushHistory?: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canResetFromSource: boolean;
  onResetFromSource: () => void;
  onResizeBlank: (size: number) => void;
  voxelCount: number;
  brickCount: number;
  onOpenStudio: () => void;
}

export default function PixelEditorView({
  grid,
  onGridChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  canResetFromSource,
  onResetFromSource,
  onResizeBlank,
  voxelCount,
  brickCount,
  onOpenStudio,
}: PixelEditorViewProps) {
  const [tool, setTool] = useState<PixelTool>('pen');
  const [activeColorId, setActiveColorId] = useState<string>('orange');
  const [mirrorX, setMirrorX] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const activeButtonRef = useRef<number>(0);
  const workingGridRef = useRef<PixelGrid>(grid);
  workingGridRef.current = grid;

  const CANVAS_PX = 512;

  // Render crisp pixel art canvas with checkerboard transparency, grid lines, symmetry guide & hover outline
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cellPx = CANVAS_PX / grid.width;
    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);

    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const px = x * cellPx;
        const py = y * cellPx;
        const cid = grid.cells[y * grid.width + x];

        if (cid && COLOR_BY_ID[cid]) {
          ctx.fillStyle = COLOR_BY_ID[cid].hex;
          ctx.fillRect(px, py, Math.ceil(cellPx), Math.ceil(cellPx));
        } else {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#FFFFFF' : '#F2F2ED';
          ctx.fillRect(px, py, Math.ceil(cellPx), Math.ceil(cellPx));
        }
      }
    }

    if (showGrid) {
      ctx.strokeStyle = 'rgba(24, 24, 27, 0.085)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= grid.width; i++) {
        const pos = Math.round(i * cellPx) + 0.5;
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, CANVAS_PX);
        ctx.moveTo(0, pos);
        ctx.lineTo(CANVAS_PX, pos);
      }
      ctx.stroke();
    }

    if (mirrorX) {
      const mid = CANVAS_PX / 2;
      ctx.strokeStyle = '#D94826';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(mid, 0);
      ctx.lineTo(mid, CANVAS_PX);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (hoverCell) {
      const [hx, hy] = hoverCell;
      ctx.strokeStyle = '#18181B';
      ctx.lineWidth = 2;
      ctx.strokeRect(hx * cellPx + 1, hy * cellPx + 1, cellPx - 2, cellPx - 2);
      if (mirrorX) {
        const mx = grid.width - 1 - hx;
        ctx.strokeStyle = 'rgba(217, 72, 38, 0.75)';
        ctx.strokeRect(mx * cellPx + 1, hy * cellPx + 1, cellPx - 2, cellPx - 2);
      }
    }
  }, [grid, showGrid, mirrorX, hoverCell]);

  const getCellFromPointer = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>): [number, number] | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - rect.left) / rect.width) * grid.width);
      const y = Math.floor(((e.clientY - rect.top) / rect.height) * grid.height);
      if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return null;
      return [x, y];
    },
    [grid.width, grid.height]
  );

  const applyToolAt = useCallback(
    (x: number, y: number, button: number, isInitialClick: boolean) => {
      const current = workingGridRef.current;
      // Right click always triggers instant fast erase
      if (button === 2 || tool === 'eraser') {
        const next = setPixel(current, x, y, null, mirrorX);
        if (next !== current) {
          workingGridRef.current = next;
          onGridChange(next, isInitialClick);
        }
        return;
      }

      if (tool === 'eyedropper') {
        const picked = getPixel(current, x, y);
        if (picked) {
          setActiveColorId(picked);
          setTool('pen');
        }
        return;
      }

      if (tool === 'bucket') {
        if (!isInitialClick) return;
        const next = floodFill(current, x, y, activeColorId);
        if (next !== current) {
          workingGridRef.current = next;
          onGridChange(next, true);
        }
        return;
      }

      // Pen
      const next = setPixel(current, x, y, activeColorId, mirrorX);
      if (next !== current) {
        workingGridRef.current = next;
        onGridChange(next, isInitialClick);
      }
    },
    [tool, activeColorId, mirrorX, onGridChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const cell = getCellFromPointer(e);
    if (!cell) return;
    isDrawingRef.current = true;
    activeButtonRef.current = e.button;
    (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
    applyToolAt(cell[0], cell[1], e.button, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cell = getCellFromPointer(e);
    setHoverCell(cell);
    if (!isDrawingRef.current || !cell) return;
    if (tool === 'bucket' || tool === 'eyedropper') return;
    applyToolAt(cell[0], cell[1], activeButtonRef.current, false);
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const handleExportPng = async () => {
    const blob = await exportPixelGridToPng(grid, 24);
    triggerDownload(blob, `brick-kitchen-${grid.width}x${grid.height}.png`, 'image/png');
  };

  const filledCount = countFilledPixels(grid);
  const activeColor = COLOR_BY_ID[activeColorId] ?? BRICK_PALETTE[0];

  return (
    <div className="mx-auto flex h-full max-w-[1360px] flex-col gap-5 lg:flex-row">
      {/* Left: Tools & Canvas */}
      <div className="flex flex-1 flex-col rounded-xl border border-[#E4E4E0] bg-white p-5">
        {/* Top Tool Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEFEA] pb-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Çizim araçları">
            {(
              [
                ['pen', 'Kalem', Pencil],
                ['eraser', 'Silgi', Eraser],
                ['bucket', 'Boya Kovası', PaintBucket],
                ['eyedropper', 'Damlalık', Pipette],
              ] as [PixelTool, string, typeof Pencil][]
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTool(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  tool === id
                    ? 'bg-[#D94826] text-white'
                    : 'bg-[#F4F4F0] text-[#18181B] hover:bg-[#EAEAE4]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMirrorX((v) => !v)}
              aria-pressed={mirrorX}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                mirrorX
                  ? 'border-[#D94826] bg-[#D94826]/10 text-[#D94826]'
                  : 'border-[#E4E4E0] text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              <SplitSquareHorizontal className="h-3.5 w-3.5" />
              <span>Ayna Simetrisi</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGrid((v) => !v)}
              aria-pressed={showGrid}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                showGrid
                  ? 'border-[#18181B] bg-[#18181B] text-white'
                  : 'border-[#E4E4E0] text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              <span>Izgara</span>
            </button>

            <button
              type="button"
              onClick={() => onGridChange(flipHorizontal(grid), true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E0] px-3 py-2 text-xs font-medium text-[#57534E] hover:bg-[#F4F4F0] hover:text-[#18181B] whitespace-nowrap"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              <span>Yatay Çevir</span>
            </button>

            <div className="mx-1 h-5 w-px bg-[#E4E4E0]" aria-hidden="true" />

            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Geri al"
              title="Geri al"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E4E0] text-[#18181B] hover:bg-[#F4F4F0] disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="İleri al"
              title="İleri al"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E4E0] text-[#18181B] hover:bg-[#F4F4F0] disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Interactive Pixel Canvas */}
        <div className="flex flex-1 flex-col items-center justify-center py-5">
          <canvas
            ref={canvasRef}
            width={CANVAS_PX}
            height={CANVAS_PX}
            data-testid="pixel-canvas"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              isDrawingRef.current = false;
              setHoverCell(null);
            }}
            className="aspect-square w-full max-w-[496px] cursor-crosshair rounded-lg border border-[#D6D6D0] touch-none"
          />
          <p className="mt-3 text-xs text-[#57534E]">
            Sol tık ile çizin, sağ tık ile hızlıca silin. Değişiklikler 3B modele ve parça listesine anında yansır.
          </p>
        </div>
      </div>

      {/* Right: Palette, Blank Canvas Starters & Actions */}
      <aside className="flex w-full flex-col gap-5 lg:w-[340px] shrink-0">
        {/* Color Palette Panel */}
        <section className="rounded-xl border border-[#E4E4E0] bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#18181B]">Brick Renk Paleti</h2>
            <span className="text-xs text-[#57534E]">{activeColor.name}</span>
          </div>

          <div className="mt-3.5 grid grid-cols-4 gap-2">
            {BRICK_PALETTE.map((col) => {
              const selected = activeColorId === col.id;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => {
                    setActiveColorId(col.id);
                    if (tool === 'eraser') setTool('pen');
                  }}
                  aria-label={`Renk seç: ${col.name}`}
                  title={col.name}
                  className={`group flex flex-col items-center gap-1 rounded-lg border p-2 transition-colors ${
                    selected
                      ? 'border-[#D94826] bg-[#D94826]/5'
                      : 'border-[#EFEFEA] hover:border-[#D4D4CE]'
                  }`}
                >
                  <span
                    className="h-6 w-full rounded-sm border border-black/10"
                    style={{ backgroundColor: col.hex }}
                  />
                  <span className="w-full truncate text-center text-[10px] text-[#57534E]">
                    {col.id === 'brown'
                      ? 'Kahve'
                      : col.id === 'light_gray'
                        ? 'Açık Gri'
                        : col.id === 'dark_gray'
                          ? 'Koyu Gri'
                          : col.name.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Blank Canvas & Quick Actions */}
        <section className="rounded-xl border border-[#E4E4E0] bg-white p-5">
          <h2 className="font-display text-sm font-semibold text-[#18181B]">Sıfırdan Boş Tuval</h2>
          <p className="mt-1 text-xs text-[#57534E]">
            Mevcut çizimi temizleyip yeni bir boyutta sıfırdan tasarlayın.
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {[16, 24, 32].map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => onResizeBlank(sz)}
                className={`rounded-lg border px-3 py-2 font-mono text-xs font-medium transition-colors tabular-nums ${
                  grid.width === sz
                    ? 'border-[#18181B] bg-[#18181B] text-white'
                    : 'border-[#E4E4E0] text-[#18181B] hover:bg-[#F4F4F0]'
                }`}
              >
                {sz}×{sz}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-col gap-2 border-t border-[#EFEFEA] pt-4">
            <button
              type="button"
              onClick={() => onGridChange(createBlankGrid(grid.width), true)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#E4E4E0] px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F4F4F0]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Tuvali Temizle</span>
            </button>

            <button
              type="button"
              disabled={!canResetFromSource}
              onClick={onResetFromSource}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#E4E4E0] px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F4F4F0] disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Fotoğraftan / Kaynaktan Sıfırla</span>
            </button>

            <button
              type="button"
              onClick={handleExportPng}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#E4E4E0] px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F4F4F0]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Şeffaf PNG İndir</span>
            </button>
          </div>
        </section>

        {/* Live 3D Sync Summary */}
        <section className="rounded-xl border border-[#E4E4E0] bg-white p-5">
          <div className="flex items-center justify-between text-xs text-[#57534E]">
            <span>Dolu Piksel</span>
            <span className="font-mono font-semibold text-[#18181B] tabular-nums">{filledCount}</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#57534E]">
            <span>3B Voksel / Tuğla</span>
            <span className="font-mono font-semibold text-[#18181B] tabular-nums">
              {voxelCount} / {brickCount}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenStudio}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#D94826] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C13D1E] transition-colors"
          >
            <span>3B Modelde İncele</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </section>
      </aside>
    </div>
  );
}
