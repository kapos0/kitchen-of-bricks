import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Eraser,
  FlipHorizontal2,
  Info,
  Layers,
  PaintBucket,
  Paintbrush,
  Pipette,
  Plus,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { PLA_PALETTE, getColorById } from '../engine/palette';
import { cloneVoxelGrid, voxelKey } from '../engine/voxelEngine';
import type { BuiltModel, VoxelGrid } from '../engine/types';
import { LazyBrickViewport3D } from './LazyBrickViewport3D';
import { useI18n } from '../i18n/i18n';
import { getLocalizedColorName } from '../i18n/catalog';

type EditorTool = 'brush' | 'eraser' | 'fill' | 'eyedropper';

interface EditorTabProps {
  model: BuiltModel;
  editableGrid?: VoxelGrid;
  onGridCommit: (nextGrid: VoxelGrid, isStrokeContinuation?: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  autoBridgedCount?: number;
}

export const EditorTab: React.FC<EditorTabProps> = ({
  model,
  editableGrid,
  onGridCommit,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  autoBridgedCount = 0,
}) => {
  const { lang, tx } = useI18n();
  const [activeLayer, setActiveLayer] = useState(0);
  const [layerAnimDir, setLayerAnimDir] = useState<'up' | 'down' | null>(null);
  const [tool, setTool] = useState<EditorTool>('brush');
  const [selectedColorId, setSelectedColorId] = useState<string>(() => {
    const first = model.bom[0]?.colorId;
    return first || 'red';
  });
  const [symmetryX, setSymmetryX] = useState(false);
  const [explodedPreview, setExplodedPreview] = useState(false);
  const [hoveredCell, setHoveredCell] = useState<{ x: number; z: number } | null>(null);
  const [poppingKeys, setPoppingKeys] = useState<Set<string>>(() => new Set());
  const [guardNotice, setGuardNotice] = useState<string | null>(null);
  const isPaintingRef = useRef(false);
  const strokeCommittedRef = useRef(false);
  const popTimersRef = useRef<Map<string, number>>(new Map());

  // Release painting state cleanly even if pointer leaves browser window
  useEffect(() => {
    const endStroke = () => {
      isPaintingRef.current = false;
      strokeCommittedRef.current = false;
    };
    window.addEventListener('pointerup', endStroke);
    window.addEventListener('pointercancel', endStroke);
    window.addEventListener('blur', endStroke);
    return () => {
      window.removeEventListener('pointerup', endStroke);
      window.removeEventListener('pointercancel', endStroke);
      window.removeEventListener('blur', endStroke);
    };
  }, []);

  // Keyboard shortcuts for Undo (Ctrl/Cmd+Z) and Redo (Ctrl/Cmd+Shift+Z or Ctrl+Y)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          onUndo();
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (canRedo) {
          e.preventDefault();
          onRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUndo, canRedo, onUndo, onRedo]);

  // Edit the unbridged source grid when provided so preview-only auto-bridges are never permanently baked
  const grid = editableGrid ?? model.rawGrid;
  const maxLayerIdx = Math.max(0, grid.height - 1);
  const safeLayer = Math.min(activeLayer, maxLayerIdx);

  // Clean up voxel pop timers on unmount
  useEffect(() => {
    const timers = popTimersRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

  // Colors already used in model shown at top for quick access
  const modelColors = useMemo(() => {
    const ids = Array.from(new Set(model.bom.map((b) => b.colorId)));
    return ids.map(getColorById);
  }, [model.bom]);

  // Keep selected color valid if model changes (without clobbering manual full-palette picks on language toggle)
  const modelStructKey = `${model.stats.widthStuds}x${model.stats.heightLayers}x${model.stats.depthStuds}`;
  useEffect(() => {
    if (modelColors.length > 0 && !PLA_PALETTE.some((c) => c.id === selectedColorId)) {
      setSelectedColorId(modelColors[0].id);
    }
  }, [modelStructKey, modelColors, selectedColorId]);

  const selectLayer = (nextLayer: number) => {
    const clamped = Math.max(0, Math.min(maxLayerIdx, nextLayer));
    if (clamped !== safeLayer) {
      setLayerAnimDir(clamped > safeLayer ? 'up' : 'down');
    }
    setActiveLayer(clamped);
  };

  const triggerVoxelPop = (keys: string[]) => {
    if (keys.length === 0) return;
    setPoppingKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
    for (const k of keys) {
      const existing = popTimersRef.current.get(k);
      if (existing) window.clearTimeout(existing);
      const timerId = window.setTimeout(() => {
        popTimersRef.current.delete(k);
        setPoppingKeys((prev) => {
          if (!prev.has(k)) return prev;
          const next = new Set(prev);
          next.delete(k);
          return next;
        });
      }, 240);
      popTimersRef.current.set(k, timerId);
    }
  };

  const applyCellAction = (x: number, z: number, isDragStep = false) => {
    const key = voxelKey(x, safeLayer, z);

    if (tool === 'eyedropper') {
      const picked = grid.voxels.get(key);
      if (picked) {
        setSelectedColorId(picked);
        setTool('brush');
      }
      return;
    }

    const next = cloneVoxelGrid(grid);

    let changed = false;
    const popped: string[] = [];
    const mutateAt = (cx: number, cz: number) => {
      if (cx < 0 || cx >= next.width || cz < 0 || cz >= next.depth) return;
      const k = voxelKey(cx, safeLayer, cz);
      if (tool === 'brush') {
        if (next.voxels.get(k) !== selectedColorId) {
          next.voxels.set(k, selectedColorId);
          popped.push(`${cx}-${cz}`);
          changed = true;
        }
      } else if (tool === 'eraser') {
        if (next.voxels.has(k)) {
          next.voxels.delete(k);
          changed = true;
        }
      }
    };

    if (tool === 'fill') {
      const targetColor = next.voxels.get(key) ?? null;
      if (targetColor === selectedColorId) return;
      const queue: Array<[number, number]> = [[x, z]];
      const visited = new Set<string>([`${x},${z}`]);
      let head = 0;
      while (head < queue.length) {
        const [cx, cz] = queue[head++];
        next.voxels.set(voxelKey(cx, safeLayer, cz), selectedColorId);
        if (popped.length < 36) popped.push(`${cx}-${cz}`);
        const dirs = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        for (const [dx, dz] of dirs) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nx >= next.width || nz < 0 || nz >= next.depth) continue;
          const vk = `${nx},${nz}`;
          if (visited.has(vk)) continue;
          const cur = next.voxels.get(voxelKey(nx, safeLayer, nz)) ?? null;
          if (cur === targetColor) {
            visited.add(vk);
            queue.push([nx, nz]);
          }
        }
      }
      triggerVoxelPop(popped);
      onGridCommit(next, false);
      return;
    }

    mutateAt(x, z);
    if (symmetryX) {
      const mirrorX = next.width - 1 - x;
      mutateAt(mirrorX, z);
    }

    if (changed && next.voxels.size > 0) {
      setGuardNotice(null);
      triggerVoxelPop(popped);
      const isContinuation = isDragStep && strokeCommittedRef.current;
      strokeCommittedRef.current = true;
      onGridCommit(next, isContinuation);
    } else if (changed && next.voxels.size === 0) {
      setGuardNotice(
        tx(
          'Modelde en az 1 tuğla kalmalıdır; son blok silinemedi.',
          'At least 1 brick must remain in the model; cannot erase the last voxel.',
        ),
      );
    }
  };

  const handleAddTopLayer = () => {
    const next = cloneVoxelGrid(grid);
    const newY = next.height;
    let anchorX = Math.floor(next.width / 2);
    let anchorZ = Math.floor(next.depth / 2);
    // Anchor directly above an existing top-layer voxel to prevent floating struts
    if (newY > 0 && !next.voxels.has(voxelKey(anchorX, newY - 1, anchorZ))) {
      for (const k of next.voxels.keys()) {
        const parts = k.split(',');
        if (Number(parts[1]) === newY - 1) {
          anchorX = Number(parts[0]);
          anchorZ = Number(parts[2]);
          break;
        }
      }
    }
    next.voxels.set(voxelKey(anchorX, newY, anchorZ), selectedColorId);
    next.height = newY + 1;
    onGridCommit(next);
    setLayerAnimDir('up');
    setActiveLayer(newY);
  };

  const handleCopyBelowLayer = () => {
    if (safeLayer <= 0) return;
    const next = cloneVoxelGrid(grid);
    let copied = 0;
    const popped: string[] = [];
    for (let z = 0; z < next.depth; z++) {
      for (let x = 0; x < next.width; x++) {
        const belowColor = next.voxels.get(voxelKey(x, safeLayer - 1, z));
        if (belowColor) {
          next.voxels.set(voxelKey(x, safeLayer, z), belowColor);
          copied++;
          if (popped.length < 40) popped.push(`${x}-${z}`);
        }
      }
    }
    if (copied > 0) {
      triggerVoxelPop(popped);
      onGridCommit(next, false);
    }
  };

  const handleClearActiveLayer = () => {
    const next = cloneVoxelGrid(grid);
    let removed = 0;
    for (let z = 0; z < next.depth; z++) {
      for (let x = 0; x < next.width; x++) {
        if (next.voxels.delete(voxelKey(x, safeLayer, z))) {
          removed++;
        }
      }
    }
    if (removed > 0 && next.voxels.size > 0) {
      setGuardNotice(null);
      onGridCommit(next, false);
    } else if (removed > 0 && next.voxels.size === 0) {
      setGuardNotice(
        tx(
          'Tek dolu katman temizlenemez; modelde en az 1 tuğla kalmalıdır.',
          'Cannot clear the only occupied layer; at least 1 voxel must remain.',
        ),
      );
    }
  };

  const activeColorDef = getColorById(selectedColorId);
  const activeColorLabel = getLocalizedColorName(activeColorDef.id, activeColorDef.name, lang);
  const mirrorHoverX = hoveredCell && symmetryX ? grid.width - 1 - hoveredCell.x : null;

  const TOOLS: Array<{ id: EditorTool; label: string; icon: React.ReactNode }> = [
    { id: 'brush', label: tx('Fırça', 'Brush'), icon: <Paintbrush className="w-3.5 h-3.5" /> },
    { id: 'eraser', label: tx('Silgi', 'Eraser'), icon: <Eraser className="w-3.5 h-3.5" /> },
    { id: 'fill', label: tx('Doldur', 'Fill'), icon: <PaintBucket className="w-3.5 h-3.5" /> },
    { id: 'eyedropper', label: tx('Damlalık', 'Eyedropper'), icon: <Pipette className="w-3.5 h-3.5" /> },
  ];

  return (
    <div
      className="flex flex-col lg:h-full lg:min-h-0 lg:overflow-hidden bg-[#F7F7F5]"
      onPointerUp={() => {
        isPaintingRef.current = false;
        strokeCommittedRef.current = false;
      }}
    >
      {/* Editor Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 py-2 sm:py-2.5 bg-white border-b border-[#E4E4DF]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Tools */}
          <div
            className="flex items-center gap-1 p-1 bg-[#F2F2EE] rounded-lg"
            role="group"
            aria-label={tx('Çizim araçları', 'Drawing tools')}
          >
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTool(t.id)}
                aria-pressed={tool === t.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  tool === t.id
                    ? 'bg-[#1E2022] text-white'
                    : 'text-[#5C6166] hover:text-[#1E2022]'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          {/* Symmetry Toggle */}
          <button
            type="button"
            onClick={() => setSymmetryX((s) => !s)}
            aria-pressed={symmetryX}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              symmetryX
                ? 'border-[#D9381E] bg-[#FFF8F6] text-[#D9381E]'
                : 'border-[#E4E4DF] bg-white text-[#5C6166] hover:text-[#1E2022]'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            {tx('Ayna (X Simetri)', 'Mirror (X-Symmetry)')}
          </button>

          {/* Undo / Redo */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label={tx('Geri Al', 'Undo')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-white hover:border-[#1E2022] disabled:opacity-40 text-xs font-medium text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="w-3.5 h-3.5" />
              {tx('Geri Al', 'Undo')}
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label={tx('İleri Al', 'Redo')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-white hover:border-[#1E2022] disabled:opacity-40 text-xs font-medium text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Redo2 className="w-3.5 h-3.5" />
              {tx('İleri Al', 'Redo')}
            </button>
          </div>
        </div>

        {/* Layer Selector & Quick Layer Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="editor-layer-select" className="text-xs font-medium text-[#5C6166]">
            {tx('Aktif Katman:', 'Active Layer:')}
          </label>
          <select
            id="editor-layer-select"
            value={safeLayer}
            onChange={(e) => selectLayer(Number(e.target.value))}
            className="rounded-lg border border-[#D8D8D2] bg-white px-2.5 py-1.5 text-xs font-mono font-semibold text-[#1E2022] focus:outline-none focus:border-[#D9381E]"
          >
            {Array.from({ length: grid.height }).map((_, idx) => (
              <option key={idx} value={idx}>
                {tx('Katman', 'Layer')} {idx + 1} / {grid.height}
              </option>
            ))}
          </select>
          {safeLayer > 0 && (
            <button
              type="button"
              onClick={handleCopyBelowLayer}
              title={tx(
                'Alt katmandaki vokselleri bu katmana kopyala',
                'Copy voxels from the layer below into this layer',
              )}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] text-xs font-medium text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              {tx('Altı Kopyala', 'Copy Below')}
            </button>
          )}
          <button
            type="button"
            onClick={handleClearActiveLayer}
            title={tx('Bu katmandaki tüm vokselleri temizle', 'Clear all voxels on this layer')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#D9381E] hover:text-[#D9381E] text-xs font-medium text-[#5C6166] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {tx('Temizle', 'Clear')}
          </button>
          <button
            type="button"
            onClick={handleAddTopLayer}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] text-xs font-medium text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {tx('Üste Katman', 'Add Layer')}
          </button>
        </div>
      </div>

      {/* Main Split: Left 2D Voxel Grid + Palette | Right Live 3D Preview */}
      <main className="flex-1 flex flex-col lg:flex-row lg:min-h-0 lg:overflow-hidden">
        {/* Left: 2D Grid & Palette */}
        <div className="w-full lg:w-[54%] flex flex-col lg:min-h-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E4E4DF] lg:overflow-y-auto p-3 sm:p-5 space-y-4 sm:space-y-5">
          {/* Interactive 2D Grid */}
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                  {tx(
                    `Katman ${safeLayer + 1} Voksel Izgarası (${grid.width}×${grid.depth})`,
                    `Layer ${safeLayer + 1} Voxel Grid (${grid.width}×${grid.depth})`,
                  )}
                </h2>
                {hoveredCell && (
                  <span className="text-[11px] font-mono tabular-nums text-[#D9381E] font-semibold">
                    X:{hoveredCell.x + 1} Z:{hoveredCell.z + 1}
                    {mirrorHoverX !== null && mirrorHoverX !== hoveredCell.x
                      ? ` ↔ X:${mirrorHoverX + 1}`
                      : ''}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-[#5C6166]">
                {safeLayer === 0
                  ? tx('Zemin katmanı (baskı tablası)', 'Base layer (print bed)')
                  : tx(
                      `Silik kareler alt katmanı (Katman ${safeLayer}) gösterir`,
                      `Faded cells show the layer below (Layer ${safeLayer})`,
                    )}
              </span>
            </div>

            {autoBridgedCount > 0 && (
              <div
                role="status"
                className="mb-2.5 flex items-center gap-2 rounded-lg border border-[#D4B483] bg-[#FDF8EF] px-3 py-1.5 text-[11px] text-[#6E4F1D]"
              >
                <Info className="w-3.5 h-3.5 shrink-0 text-[#B87D1E]" />
                <span>
                  {tx(
                    `Havada kopuk parça kalmaması için ${autoBridgedCount} bağlantı bloğu 3B önizlemede otomatik desteklendi.`,
                    `${autoBridgedCount} connector voxels were automatically bridged in 3D preview to prevent floating parts.`,
                  )}
                </span>
              </div>
            )}

            <div
              className="w-full overflow-x-auto rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-4 flex justify-center"
              onPointerLeave={() => setHoveredCell(null)}
            >
              <div
                key={`layer-grid-${safeLayer}`}
                style={{
                  gridTemplateColumns: `repeat(${grid.width}, minmax(24px, 30px))`,
                }}
                className={`grid gap-1 select-none touch-none ${
                  layerAnimDir === 'up'
                    ? 'bk-layer-up'
                    : layerAnimDir === 'down'
                      ? 'bk-layer-down'
                      : ''
                }`}
                data-testid="editor-voxel-grid"
              >
                {Array.from({ length: grid.depth }).map((_, z) =>
                  Array.from({ length: grid.width }).map((__, x) => {
                    const colorId = grid.voxels.get(voxelKey(x, safeLayer, z));
                    const belowColorId =
                      safeLayer > 0 ? grid.voxels.get(voxelKey(x, safeLayer - 1, z)) : undefined;
                    const col = colorId ? getColorById(colorId) : null;
                    const colLabel = col ? getLocalizedColorName(col.id, col.name, lang) : '';
                    const belowCol = !col && belowColorId ? getColorById(belowColorId) : null;
                    const isCenterAxis = symmetryX && x === Math.floor(grid.width / 2);
                    const isMirrorPreview =
                      hoveredCell !== null &&
                      mirrorHoverX !== null &&
                      hoveredCell.z === z &&
                      mirrorHoverX === x &&
                      mirrorHoverX !== hoveredCell.x;
                    const isPopping = poppingKeys.has(`${x}-${z}`);

                    return (
                      <button
                        key={`${x}-${z}`}
                        type="button"
                        aria-label={tx(
                          `Hücre X ${x + 1}, Z ${z + 1}${col ? `, ${colLabel}` : ', boş'}`,
                          `Cell X ${x + 1}, Z ${z + 1}${col ? `, ${colLabel}` : ', empty'}`,
                        )}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          isPaintingRef.current = true;
                          strokeCommittedRef.current = false;
                          applyCellAction(x, z, false);
                        }}
                        onPointerEnter={() => {
                          setHoveredCell({ x, z });
                          if (isPaintingRef.current && (tool === 'brush' || tool === 'eraser')) {
                            applyCellAction(x, z, true);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            applyCellAction(x, z, false);
                          }
                        }}
                        style={{
                          backgroundColor: col
                            ? col.hex
                            : belowCol
                              ? `${belowCol.hex}35`
                              : '#FFFFFF',
                        }}
                        className={`aspect-square rounded-[4px] border transition-transform hover:scale-105 cursor-pointer relative ${
                          col
                            ? 'border-black/25 shadow-2xs'
                            : 'border-[#E0E0D9] hover:border-[#999990]'
                        } ${isCenterAxis ? 'ring-1 ring-[#D9381E]/45' : ''} ${
                          isMirrorPreview ? 'ring-2 ring-[#D9381E] scale-105' : ''
                        } ${isPopping ? 'bk-voxel-pop' : ''}`}
                      >
                        {col && (
                          <span className="block w-2.5 h-2.5 mx-auto rounded-full border border-black/15 bg-white/15" />
                        )}
                      </button>
                    );
                  }),
                )}
              </div>
            </div>
          </div>

          {guardNotice && (
            <p
              role="status"
              className="text-xs text-[#6E4F1D] bg-[#FFFBEB] border border-[#F5E0A9] rounded-lg px-3 py-2"
            >
              {guardNotice}
            </p>
          )}

          {/* Palette Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  style={{ backgroundColor: activeColorDef.hex }}
                  className="w-5 h-5 rounded-md border border-black/20"
                />
                <span className="text-xs font-semibold text-[#1E2022]">
                  {tx('Aktif Renk:', 'Active Color:')} {activeColorLabel}
                </span>
                <span className="text-[11px] font-mono text-[#8C9196]">{activeColorDef.hex}</span>
              </div>
              <span className="text-[11px] text-[#5C6166] font-mono">
                {PLA_PALETTE.length} {tx('PLA rengi', 'PLA colors')}
              </span>
            </div>

            {modelColors.length > 0 && (
              <div className="space-y-1">
                <span className="text-[11px] font-medium text-[#5C6166]">
                  {tx('Modelde Kullanılanlar', 'Used in Model')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {modelColors.map((c) => {
                    const cLabel = getLocalizedColorName(c.id, c.name, lang);
                    return (
                      <button
                        key={`m-${c.id}`}
                        type="button"
                        title={cLabel}
                        aria-pressed={selectedColorId === c.id}
                        aria-label={tx(`Renk seç: ${cLabel}`, `Select color: ${cLabel}`)}
                        onClick={() => {
                          setSelectedColorId(c.id);
                          if (tool === 'eraser') setTool('brush');
                        }}
                        style={{ backgroundColor: c.hex }}
                        className={`w-7 h-7 rounded-md border cursor-pointer transition-transform ${
                          selectedColorId === c.id
                            ? 'ring-2 ring-[#D9381E] ring-offset-1 border-black/30 scale-105'
                            : 'border-black/20 hover:scale-105'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <span className="text-[11px] font-medium text-[#5C6166]">
                {tx('Tüm Filament Paleti', 'Full Filament Palette')}
              </span>
              <div className="grid grid-cols-8 sm:grid-cols-10 md:grid-cols-13 gap-1.5">
                {PLA_PALETTE.map((c) => {
                  const cLabel = getLocalizedColorName(c.id, c.name, lang);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      title={cLabel}
                      aria-pressed={selectedColorId === c.id}
                      aria-label={tx(`Palet rengi: ${cLabel}`, `Palette color: ${cLabel}`)}
                      onClick={() => {
                        setSelectedColorId(c.id);
                        if (tool === 'eraser') setTool('brush');
                      }}
                      style={{ backgroundColor: c.hex }}
                      className={`aspect-square rounded-[4px] border cursor-pointer transition-transform ${
                        selectedColorId === c.id
                          ? 'ring-2 ring-[#D9381E] ring-offset-1 border-black/30 scale-110'
                          : 'border-black/15 hover:scale-105'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Live 3D Preview with Active Layer Highlight */}
        <div className="flex-1 flex flex-col min-w-0 bg-[#EFEFEA]">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 sm:py-2.5 bg-white border-b border-[#E4E4DF] text-xs">
            <div className="flex items-center gap-2">
              <span className="font-display font-semibold text-[#1E2022]">
                {tx('Canlı 3B Önizleme', 'Live 3D Preview')}
              </span>
              {grid.height > 1 && (
                <button
                  type="button"
                  onClick={() => setExplodedPreview((v) => !v)}
                  aria-pressed={explodedPreview}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                    explodedPreview
                      ? 'border-[#D9381E] bg-[#FFF8F6] text-[#D9381E]'
                      : 'border-[#E4E4DF] bg-[#FAFAF8] text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  {tx('Katman Ayır', 'Explode')}
                </button>
              )}
            </div>
            <span className="font-mono tabular-nums text-[#5C6166]">
              {model.stats.brickCount} {tx('tuğla', 'bricks')} · {model.stats.colorCount}{' '}
              {tx('renk', 'colors')} · ~{model.stats.estimatedGramsPla} g PLA
            </span>
          </div>
          <div className="relative h-[280px] sm:h-[340px] lg:h-auto lg:flex-1 lg:min-h-0 overflow-hidden">
            <LazyBrickViewport3D
              model={model}
              mode="studio"
              editorHighlightLayer={safeLayer}
              explodedFactor={explodedPreview ? 0.65 : 0}
              testId="editor-viewport-3d"
            />
          </div>
        </div>
      </main>
    </div>
  );
};
