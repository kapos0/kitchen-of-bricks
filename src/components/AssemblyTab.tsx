import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { getColorById } from '../engine/palette';
import { buildBom } from '../engine/voxelEngine';
import { generatePrintableBookletHtml } from '../engine/exporters';
import type { Brick, BuiltModel } from '../engine/types';
import { BrickViewport3D, type CameraPresetKey } from './BrickViewport3D';

interface AssemblyTabProps {
  model: BuiltModel;
}

export const AssemblyTab: React.FC<AssemblyTabProps> = ({ model }) => {
  const [activeLayer, setActiveLayer] = useState(0);
  const [activeBrickIdx, setActiveBrickIdx] = useState(1); // 1-indexed inside activeLayer
  const [isPlaying, setIsPlaying] = useState(false);
  const [partsTab, setPartsTab] = useState<'brick' | 'layer'>('brick');
  const [cameraTrigger, setCameraTrigger] = useState<{
    preset: CameraPresetKey;
    nonce: number;
  } | null>(null);

  const totalLayers = Math.max(1, model.layers.length);
  const safeLayer = Math.min(activeLayer, totalLayers - 1);
  const layerBricks = model.layers[safeLayer] ?? [];
  const totalInLayer = Math.max(1, layerBricks.length);
  const safeBrickIdx = Math.min(Math.max(1, activeBrickIdx), totalInLayer);

  const activeBrick: Brick | null = layerBricks[safeBrickIdx - 1] ?? null;

  // Reset indices cleanly if model changes
  useEffect(() => {
    setActiveLayer(0);
    setActiveBrickIdx(1);
    setIsPlaying(false);
  }, [model.title, model.stats.brickCount]);

  const stepNextBrick = useCallback(() => {
    if (safeBrickIdx < layerBricks.length) {
      setActiveBrickIdx(safeBrickIdx + 1);
    } else if (safeLayer < totalLayers - 1) {
      let nextL = safeLayer + 1;
      while (nextL < totalLayers - 1 && (model.layers[nextL]?.length ?? 0) === 0) {
        nextL++;
      }
      setActiveLayer(nextL);
      setActiveBrickIdx(1);
    } else {
      setIsPlaying(false);
    }
  }, [safeBrickIdx, layerBricks.length, safeLayer, totalLayers, model.layers]);

  const stepPrevBrick = useCallback(() => {
    if (safeBrickIdx > 1) {
      setActiveBrickIdx(safeBrickIdx - 1);
    } else if (safeLayer > 0) {
      let prevL = safeLayer - 1;
      while (prevL > 0 && (model.layers[prevL]?.length ?? 0) === 0) {
        prevL--;
      }
      const prevCount = Math.max(1, model.layers[prevL]?.length ?? 1);
      setActiveLayer(prevL);
      setActiveBrickIdx(prevCount);
    }
  }, [safeBrickIdx, safeLayer, model.layers]);

  const stepNextLayer = useCallback(() => {
    if (safeLayer < totalLayers - 1) {
      let nextL = safeLayer + 1;
      while (nextL < totalLayers - 1 && (model.layers[nextL]?.length ?? 0) === 0) {
        nextL++;
      }
      setActiveLayer(nextL);
      setActiveBrickIdx(Math.max(1, model.layers[nextL]?.length ?? 1));
    }
  }, [safeLayer, totalLayers, model.layers]);

  const stepPrevLayer = useCallback(() => {
    if (safeLayer > 0) {
      let prevL = safeLayer - 1;
      while (prevL > 0 && (model.layers[prevL]?.length ?? 0) === 0) {
        prevL--;
      }
      setActiveLayer(prevL);
      setActiveBrickIdx(Math.max(1, model.layers[prevL]?.length ?? 1));
    }
  }, [safeLayer, model.layers]);

  // Keyboard arrow navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepNextBrick();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepPrevBrick();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepNextLayer();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepPrevLayer();
      } else if (e.key === ' ') {
        if (target && (target.tagName === 'BUTTON' || target.getAttribute('role') === 'button')) {
          return;
        }
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepNextBrick, stepPrevBrick, stepNextLayer, stepPrevLayer]);

  // Auto-play step timer
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      stepNextBrick();
    }, 1150);
    return () => window.clearInterval(timer);
  }, [isPlaying, stepNextBrick]);

  const layerBom = useMemo(
    () => buildBom(layerBricks, model.pitchMm, model.toleranceMm),
    [layerBricks, model.pitchMm, model.toleranceMm],
  );

  const handleDownloadBooklet = () => {
    const html = generatePrintableBookletHtml(model);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = model.title.toLowerCase().replace(/[^a-z0-9ğüşıöç]+/gi, '-').replace(/^-+|-+$/g, '');
    a.download = `${slug || 'brick-kitchen'}-montaj-kitapcigi.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const handleSelectBrickFrom3D = (brick: Brick | null) => {
    if (!brick) return;
    setIsPlaying(false);
    setActiveLayer(brick.y);
    setActiveBrickIdx(brick.indexInLayer);
  };

  // 2D Top-Down SVG Grid calculations
  const cellSize = 28;
  const pad = 26;
  const svgW = model.finalGrid.width * cellSize + pad * 2;
  const svgH = model.finalGrid.depth * cellSize + pad * 2;
  const prevLayerBricks = safeLayer > 0 ? model.layers[safeLayer - 1] ?? [] : [];

  const placedSoFar = activeBrick ? activeBrick.globalIndex : 0;

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden bg-[#F7F7F5]">
      {/* Two-Stage Assembly Step Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-white border-b border-[#E4E4DF]">
        <div className="flex flex-wrap items-center gap-4">
          {/* Layer Controls */}
          <div className="flex items-center gap-1" role="group" aria-label="Katman adımları">
            <button
              type="button"
              onClick={stepPrevLayer}
              disabled={safeLayer === 0}
              aria-label="Önceki Katman"
              className="p-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] disabled:opacity-40 transition-colors cursor-pointer"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>
            <div className="px-3 py-1.5 text-xs font-mono tabular-nums font-semibold text-[#1E2022] min-w-[116px] text-center">
              Katman {safeLayer + 1} / {totalLayers}
            </div>
            <button
              type="button"
              onClick={stepNextLayer}
              disabled={safeLayer >= totalLayers - 1}
              aria-label="Sonraki Katman"
              className="p-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] disabled:opacity-40 transition-colors cursor-pointer"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>

          <span className="text-[#D8D8D2] hidden sm:inline" aria-hidden="true">
            |
          </span>

          {/* Brick-by-Brick Controls */}
          <div className="flex items-center gap-1" role="group" aria-label="Tuğla adımları">
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                stepPrevBrick();
              }}
              disabled={safeLayer === 0 && safeBrickIdx <= 1}
              aria-label="Önceki Tuğla"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] disabled:opacity-40 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Önceki Tuğla
            </button>

            <div
              className="px-3 py-1.5 text-xs font-mono tabular-nums font-semibold text-[#D9381E] min-w-[106px] text-center"
              data-testid="assembly-brick-counter"
            >
              Tuğla {safeBrickIdx} / {layerBricks.length}
            </div>

            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                stepNextBrick();
              }}
              disabled={safeLayer >= totalLayers - 1 && safeBrickIdx >= layerBricks.length}
              aria-label="Sonraki Tuğla"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#1E2022] bg-[#1E2022] hover:bg-[#323539] disabled:opacity-40 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              Sonraki Tuğla
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Play/Pause & Reset */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              aria-label={isPlaying ? 'Otomatik oynatmayı duraklat' : 'Adımları otomatik oynat'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4DF] bg-white hover:border-[#1E2022] text-xs font-medium text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 text-[#D9381E]" /> : <Play className="w-3.5 h-3.5 text-[#D9381E]" />}
              {isPlaying ? 'Duraklat' : 'Oynat'}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setActiveLayer(0);
                setActiveBrickIdx(1);
              }}
              aria-label="Montajı başa sar"
              className="p-2 rounded-lg border border-[#E4E4DF] bg-white hover:border-[#1E2022] text-[#5C6166] hover:text-[#1E2022] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Progress + Printable Booklet Export */}
        <div className="flex items-center gap-4">
          <span className="text-xs font-mono tabular-nums text-[#5C6166] hidden md:inline">
            İlerleme: <strong className="text-[#1E2022]">{placedSoFar}</strong> / {model.stats.brickCount}
          </span>
          <button
            type="button"
            onClick={handleDownloadBooklet}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            HTML Kitapçık İndir (PDF)
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Left 3D Highlighted View + Right 2D Layer Plan & Parts Box */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* 3D Highlighted Assembly Viewport */}
        <div className="flex-1 flex flex-col min-w-0 min-h-[320px] relative">
          <div className="flex-1 min-h-0 relative">
            <BrickViewport3D
              model={model}
              mode="assembly"
              activeLayer={safeLayer}
              activeBrickIndex={safeBrickIdx}
              selectedBrickId={activeBrick?.id ?? null}
              onSelectBrick={handleSelectBrickFrom3D}
              cameraTrigger={cameraTrigger}
              testId="assembly-viewport-3d"
            />
          </div>

          <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white border-t border-[#E4E4DF] text-xs text-[#5C6166]">
            <span>Klavye kısayolları: ←/→ tuğla · ↑/↓ katman · Boşluk oynat</span>
            <div className="flex items-center gap-1">
              {(['iso', 'top', 'front'] as CameraPresetKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    setCameraTrigger((p) => ({ preset: key, nonce: (p?.nonce ?? 0) + 1 }))
                  }
                  className="px-2 py-1 rounded bg-[#F4F4F0] hover:bg-[#E7E7E0] text-[#1E2022] font-medium cursor-pointer"
                >
                  {key === 'iso' ? '3B' : key === 'top' ? 'Üst' : 'Ön'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Panel: 2D Top-Down Plan + Active Step Parts Box */}
        <aside className="w-full lg:w-[420px] xl:w-[460px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-[#E4E4DF] flex flex-col min-h-0 overflow-y-auto">
          {/* 2D Top-Down Layer Blueprint */}
          <div className="p-5 border-b border-[#E4E4DF]">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                  2B Üstten Katman Planı (Katman {safeLayer + 1})
                </h2>
                <p className="text-[11px] text-[#5C6166]">
                  Bir tuğlaya tıklayarak 3B görünümde vurgulayın · Kilit yönü:{' '}
                  {safeLayer % 2 === 0 ? 'X ekseni' : 'Z ekseni'}
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[#5C6166]">
                {model.finalGrid.width}×{model.finalGrid.depth} stud
              </span>
            </div>

            <div className="w-full overflow-x-auto rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-2 flex justify-center">
              <svg
                width={svgW}
                height={svgH}
                viewBox={`0 0 ${svgW} ${svgH}`}
                role="group"
                aria-label={`Katman ${safeLayer + 1} üstten 2B yerleşim planı`}
                className="max-w-full h-auto"
              >
                {/* Grid lines & X/Z coordinate rulers */}
                {Array.from({ length: model.finalGrid.width + 1 }).map((_, x) => (
                  <g key={`gx-${x}`}>
                    <line
                      x1={pad + x * cellSize}
                      y1={pad}
                      x2={pad + x * cellSize}
                      y2={pad + model.finalGrid.depth * cellSize}
                      stroke="#E5E5E0"
                      strokeWidth={1}
                    />
                    {x < model.finalGrid.width && (
                      <text
                        x={pad + (x + 0.5) * cellSize}
                        y={pad - 8}
                        textAnchor="middle"
                        fontSize={10}
                        fill="#7A7F85"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {x + 1}
                      </text>
                    )}
                  </g>
                ))}
                {Array.from({ length: model.finalGrid.depth + 1 }).map((_, z) => (
                  <g key={`gz-${z}`}>
                    <line
                      x1={pad}
                      y1={pad + z * cellSize}
                      x2={pad + model.finalGrid.width * cellSize}
                      y2={pad + z * cellSize}
                      stroke="#E5E5E0"
                      strokeWidth={1}
                    />
                    {z < model.finalGrid.depth && (
                      <text
                        x={pad - 9}
                        y={pad + (z + 0.5) * cellSize + 3.5}
                        textAnchor="end"
                        fontSize={10}
                        fill="#7A7F85"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {z + 1}
                      </text>
                    )}
                  </g>
                ))}

                {/* Previous layer ghost silhouette */}
                {prevLayerBricks.map((pb) => (
                  <rect
                    key={`ghost-${pb.id}`}
                    x={pad + pb.x * cellSize + 1}
                    y={pad + pb.z * cellSize + 1}
                    width={pb.sizeX * cellSize - 2}
                    height={pb.sizeZ * cellSize - 2}
                    rx={2}
                    fill="#EBEBE6"
                    stroke="#DCDCD5"
                    strokeWidth={0.75}
                  />
                ))}

                {/* Current layer bricks */}
                {layerBricks.map((brick) => {
                  const col = getColorById(brick.colorId);
                  const isActive = activeBrick?.id === brick.id;
                  const isFuture = brick.indexInLayer > safeBrickIdx;
                  const rx = pad + brick.x * cellSize + 1.5;
                  const ry = pad + brick.z * cellSize + 1.5;
                  const rw = brick.sizeX * cellSize - 3;
                  const rh = brick.sizeZ * cellSize - 3;
                  const luma = col.rgb[0] * 0.299 + col.rgb[1] * 0.587 + col.rgb[2] * 0.114;
                  const textColor = luma > 145 ? '#1E2022' : '#FFFFFF';

                  return (
                    <g
                      key={brick.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Tuğla ${brick.indexInLayer}: ${col.name} ${brick.typeLabel}, konum X ${brick.x + 1} Z ${brick.z + 1}`}
                      onClick={() => {
                        setIsPlaying(false);
                        setActiveBrickIdx(brick.indexInLayer);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setIsPlaying(false);
                          setActiveBrickIdx(brick.indexInLayer);
                        }
                      }}
                      className="cursor-pointer outline-none"
                      opacity={isFuture ? 0.32 : 1}
                    >
                      <rect
                        x={rx}
                        y={ry}
                        width={rw}
                        height={rh}
                        rx={3.5}
                        fill={col.hex}
                        stroke={isActive ? '#D9381E' : '#1E2022'}
                        strokeOpacity={isActive ? 1 : 0.35}
                        strokeWidth={isActive ? 2.6 : 1.1}
                      />
                      {/* Stud circles */}
                      {Array.from({ length: brick.sizeX }).map((_, sx) =>
                        Array.from({ length: brick.sizeZ }).map((__, sz) => (
                          <circle
                            key={`${sx}-${sz}`}
                            cx={pad + (brick.x + sx + 0.5) * cellSize}
                            cy={pad + (brick.z + sz + 0.5) * cellSize}
                            r={cellSize * 0.21}
                            fill="none"
                            stroke={textColor}
                            strokeOpacity={0.25}
                            strokeWidth={1}
                          />
                        )),
                      )}
                      <text
                        x={rx + rw / 2}
                        y={ry + rh / 2 + (brick.sizeX >= 2 || brick.sizeZ >= 2 ? 1 : 4)}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={700}
                        fill={textColor}
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        {brick.indexInLayer}
                      </text>
                      {(brick.sizeX >= 2 || brick.sizeZ >= 2) && (
                        <text
                          x={rx + rw / 2}
                          y={ry + rh / 2 + 11}
                          textAnchor="middle"
                          fontSize={8}
                          fontWeight={600}
                          fill={textColor}
                          fillOpacity={0.82}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {brick.typeLabel}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Step Parts Box */}
          <div className="p-5 flex-1 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[#1E2022]">
                Adım Parça Kutusu
              </h3>
              <div className="flex items-center gap-1 p-0.5 bg-[#F2F2EE] rounded-lg">
                <button
                  type="button"
                  onClick={() => setPartsTab('brick')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    partsTab === 'brick'
                      ? 'bg-white text-[#1E2022] shadow-xs'
                      : 'text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  Aktif Tuğla
                </button>
                <button
                  type="button"
                  onClick={() => setPartsTab('layer')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    partsTab === 'layer'
                      ? 'bg-white text-[#1E2022] shadow-xs'
                      : 'text-[#5C6166] hover:text-[#1E2022]'
                  }`}
                >
                  Tüm Katman ({layerBricks.length})
                </button>
              </div>
            </div>

            {partsTab === 'brick' && activeBrick ? (
              <div
                className="rounded-lg border border-[#D9381E]/35 bg-[#FFF9F7] p-4 space-y-3"
                data-testid="active-brick-card"
              >
                <div className="flex items-center gap-3">
                  <span
                    style={{ backgroundColor: getColorById(activeBrick.colorId).hex }}
                    className="w-10 h-10 rounded-lg border border-black/15 shrink-0"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#1E2022]">
                      #{activeBrick.indexInLayer} · {getColorById(activeBrick.colorId).name}
                    </p>
                    <p className="text-xs font-mono text-[#5C6166] mt-0.5">
                      Ölçü: <strong className="text-[#1E2022]">{activeBrick.typeLabel}</strong> · 1 adet
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#F0DDD8] text-xs">
                  <div>
                    <span className="text-[#6B7075] block text-[11px]">Katman (Y)</span>
                    <span className="font-mono font-semibold text-[#1E2022]">
                      {activeBrick.y + 1}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B7075] block text-[11px]">Konum (X, Z)</span>
                    <span className="font-mono font-semibold text-[#1E2022]">
                      {activeBrick.x + 1}, {activeBrick.z + 1}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B7075] block text-[11px]">Yönelim</span>
                    <span className="font-mono font-semibold text-[#1E2022]">
                      {activeBrick.sizeX}×{activeBrick.sizeZ}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[#ECECE7] border border-[#E4E4DF] rounded-lg bg-[#FAFAF8]">
                {layerBom.map((item) => (
                  <div
                    key={`${item.colorId}-${item.typeLabel}`}
                    className="flex items-center justify-between px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        style={{ backgroundColor: item.hex }}
                        className="w-4 h-4 rounded-[3px] border border-black/15 shrink-0"
                      />
                      <span className="font-medium text-[#1E2022] truncate">{item.colorName}</span>
                      <span className="font-mono text-[#5C6166]">{item.typeLabel}</span>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-[#1E2022]">
                      ×{item.count}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
