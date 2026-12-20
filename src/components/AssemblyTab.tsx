import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  Layers,
  Link2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { getColorById } from '../engine/palette';
import { buildBom, getBomTypeLabel } from '../engine/voxelEngine';
import { generatePrintableBookletHtml } from '../engine/exporters';
import { buildDovetailSvgPolygon, downloadBlob, slugifyTurkish } from '../engine/utils';
import type { Brick, BuiltModel, SideLockConnector } from '../engine/types';
import { LazyBrickViewport3D, type CameraPresetKey } from './LazyBrickViewport3D';
import { useI18n } from '../i18n/i18n';
import { getLocalizedColorName } from '../i18n/catalog';

type PlaybackSpeed = 0.5 | 1 | 2;
const SPEED_INTERVAL_MS: Record<PlaybackSpeed, number> = {
  0.5: 1850,
  1: 1050,
  2: 520,
};

interface AssemblyTabProps {
  model: BuiltModel;
}

export const AssemblyTab: React.FC<AssemblyTabProps> = ({ model }) => {
  const { lang, tx } = useI18n();
  const [activeLayer, setActiveLayer] = useState(0);
  const [activeBrickIdx, setActiveBrickIdx] = useState(1); // 1-indexed inside activeLayer
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [explodedView, setExplodedView] = useState(false);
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

  // Reset indices cleanly only when structural model geometry changes (not on TR/EN title translation)
  useEffect(() => {
    setActiveLayer(0);
    setActiveBrickIdx(1);
    setIsPlaying(false);
  }, [model.stats.widthStuds, model.stats.heightLayers, model.stats.depthStuds, model.stats.brickCount]);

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

  // Auto-play step timer with selectable playback speed
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      stepNextBrick();
    }, SPEED_INTERVAL_MS[playbackSpeed]);
    return () => window.clearInterval(timer);
  }, [isPlaying, playbackSpeed, stepNextBrick]);

  const layerBom = useMemo(
    () => buildBom(layerBricks, model.pitchMm, model.toleranceMm, model.printProfile),
    [layerBricks, model.pitchMm, model.toleranceMm, model.printProfile],
  );

  const handleDownloadBooklet = () => {
    const html = generatePrintableBookletHtml(model, lang);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    downloadBlob(
      blob,
      `${slugifyTurkish(model.title)}-${tx('montaj-kitapcigi', 'assembly-booklet')}.html`,
    );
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
  const progressFraction =
    model.stats.brickCount > 0 ? Math.min(1, placedSoFar / model.stats.brickCount) : 0;

  const layerSideLockedCount = useMemo(
    () => layerBricks.filter((b) => b.assemblyRole === 'side-locked').length,
    [layerBricks],
  );
  const layerSubAssemblyCount = useMemo(
    () => layerBricks.filter((b) => b.assemblyRole === 'sub-assembly').length,
    [layerBricks],
  );
  const layerBrickIndexById = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of layerBricks) map.set(b.id, b.indexInLayer);
    return map;
  }, [layerBricks]);

  const activeBrickGuidance = useMemo(() => {
    if (!activeBrick) return null;
    const tabs = activeBrick.sideLocks.filter((l) => l.kind === 'tab');
    const slots = activeBrick.sideLocks.filter((l) => l.kind === 'slot');

    const formatPartners = (locks: SideLockConnector[]) => {
      const nums = Array.from(
        new Set(
          locks
            .map((l) => layerBrickIndexById.get(l.partnerBrickId))
            .filter((n): n is number => typeof n === 'number'),
        ),
      ).sort((a, b) => a - b);
      return nums.map((n) => `#${n}`).join(', ');
    };

    if (tabs.length > 0) {
      const partners = formatPartners(tabs);
      return {
        tone: 'lock' as const,
        title: tx(
          `Yandan geçmeli kilit (${tabs.length} erkek tırnak)`,
          `Side dovetail lock (${tabs.length} male ${tabs.length === 1 ? 'tab' : 'tabs'})`,
        ),
        detail: partners
          ? tx(
              `Bu parçayı üstten dikey olarak ${partners} numaralı tuğlanın yan kanalına kaydırarak oturtun.`,
              `Slide this brick vertically from above into the side slot of brick ${partners}.`,
            )
          : tx(
              'Bu parçayı üstten dikey olarak komşu tuğlanın yan kanalına kaydırarak oturtun.',
              'Slide this brick vertically from above into the adjacent brick side slot.',
            ),
      };
    }
    if (slots.length > 0) {
      const partners = formatPartners(slots);
      return {
        tone: 'anchor' as const,
        title: tx(
          `Kilit taşıyıcı tuğla (${slots.length} dişi kanal)`,
          `Lock anchor brick (${slots.length} female ${slots.length === 1 ? 'slot' : 'slots'})`,
        ),
        detail: partners
          ? tx(
              `Önce bu parçayı alt çivilere sağlamca oturtun; ardından ${partners} parçaları yan kanallarına geçecektir.`,
              `Press this brick firmly onto the lower studs first; brick ${partners} will slide into its side slots next.`,
            )
          : tx(
              'Önce bu parçayı alt çivilere oturtun; sonraki çıkıntı parçaları yan kanallarına geçecektir.',
              'Seat this brick onto the lower studs first; subsequent cantilever pieces will slide into its side slots.',
            ),
      };
    }
    if (activeBrick.assemblyRole === 'cantilever') {
      return {
        tone: 'anchor' as const,
        title: tx('Çıkıntı taşıyıcı (konsol)', 'Cantilever support brick'),
        detail: tx(
          'Alt katmandaki çivilere oturarak yan çıkıntıyı düşmeden taşır.',
          'Anchors onto the lower layer studs to carry the side overhang cleanly.',
        ),
      };
    }
    if (activeBrick.assemblyRole === 'sub-assembly') {
      return {
        tone: 'warn' as const,
        title: tx('Üst katman bağlantılı parça', 'Upper-layer sub-assembly piece'),
        detail: tx(
          'Bu parçanın altında doğrudan destek yoktur; bir sonraki katmandaki birleştirici tuğla ile birlikte alt-montaj olarak takın.',
          'This brick has no direct support underneath; attach it together with the bridging brick on the next layer as a sub-assembly.',
        ),
      };
    }
    return null;
  }, [activeBrick, layerBrickIndexById, tx]);

  return (
    <div className="flex flex-col lg:h-full lg:min-h-0 lg:overflow-hidden bg-[#F7F7F5]">
      {/* Two-Stage Assembly Step Bar */}
      <div className="relative bg-white border-b border-[#E4E4DF]">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 py-2.5 sm:py-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Layer Controls */}
            <div className="flex items-center gap-1" role="group" aria-label={tx('Katman adımları', 'Layer controls')}>
              <button
                type="button"
                onClick={stepPrevLayer}
                disabled={safeLayer === 0}
                aria-label={tx('Önceki Katman', 'Previous Layer')}
                className="p-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <div className="px-3 py-1.5 text-xs font-mono tabular-nums font-semibold text-[#1E2022] min-w-[116px] text-center">
                {tx('Katman', 'Layer')} {safeLayer + 1} / {totalLayers}
              </div>
              <button
                type="button"
                onClick={stepNextLayer}
                disabled={safeLayer >= totalLayers - 1}
                aria-label={tx('Sonraki Katman', 'Next Layer')}
                className="p-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>

            <span className="text-[#D8D8D2] hidden sm:inline" aria-hidden="true">
              |
            </span>

            {/* Brick-by-Brick Controls */}
            <div className="flex items-center gap-1" role="group" aria-label={tx('Tuğla adımları', 'Brick steps')}>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  stepPrevBrick();
                }}
                disabled={safeLayer === 0 && safeBrickIdx <= 1}
                aria-label={tx('Önceki Tuğla', 'Previous Brick')}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:border-[#1E2022] disabled:opacity-40 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                {tx('Önceki Tuğla', 'Prev Brick')}
              </button>

              <div
                className="px-3 py-1.5 text-xs font-mono tabular-nums font-semibold text-[#D9381E] min-w-[106px] text-center"
                data-testid="assembly-brick-counter"
              >
                {tx('Tuğla', 'Brick')} {safeBrickIdx} / {layerBricks.length}
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  stepNextBrick();
                }}
                disabled={safeLayer >= totalLayers - 1 && safeBrickIdx >= layerBricks.length}
                aria-label={tx('Sonraki Tuğla', 'Next Brick')}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#1E2022] bg-[#1E2022] hover:bg-[#323539] disabled:opacity-40 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                {tx('Sonraki Tuğla', 'Next Brick')}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Play/Pause, Speed, Exploded View & Reset */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={
                  isPlaying
                    ? tx('Otomatik oynatmayı duraklat', 'Pause autoplay')
                    : tx('Adımları otomatik oynat', 'Autoplay steps')
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4DF] bg-white hover:border-[#1E2022] text-xs font-medium text-[#1E2022] transition-colors cursor-pointer whitespace-nowrap"
              >
                {isPlaying ? (
                  <Pause className="w-3.5 h-3.5 text-[#D9381E]" />
                ) : (
                  <Play className="w-3.5 h-3.5 text-[#D9381E]" />
                )}
                {isPlaying ? tx('Duraklat', 'Pause') : tx('Oynat', 'Play')}
              </button>
              <div
                className="inline-flex items-center rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-0.5"
                role="group"
                aria-label={tx('Oynatma hızı', 'Playback speed')}
              >
                {([0.5, 1, 2] as PlaybackSpeed[]).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackSpeed(spd)}
                    aria-pressed={playbackSpeed === spd}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                      playbackSpeed === spd
                        ? 'bg-[#1E2022] text-white'
                        : 'text-[#5C6166] hover:text-[#1E2022]'
                    }`}
                  >
                    {spd}×
                  </button>
                ))}
              </div>
              {totalLayers > 1 && (
                <button
                  type="button"
                  onClick={() => setExplodedView((v) => !v)}
                  aria-pressed={explodedView}
                  data-testid="assembly-exploded-toggle"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    explodedView
                      ? 'border-[#D9381E] bg-[#FFF8F6] text-[#D9381E]'
                      : 'border-[#E4E4DF] bg-white text-[#5C6166] hover:border-[#1E2022] hover:text-[#1E2022]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  {tx('Katman Ayır', 'Explode')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setActiveLayer(0);
                  setActiveBrickIdx(1);
                }}
                aria-label={tx('Montajı başa sar', 'Restart assembly')}
                className="p-2 rounded-lg border border-[#E4E4DF] bg-white hover:border-[#1E2022] text-[#5C6166] hover:text-[#1E2022] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Progress + Printable Booklet Export */}
          <div className="flex items-center gap-4">
            <span className="text-xs font-mono tabular-nums text-[#5C6166] hidden md:inline">
              {tx('İlerleme:', 'Progress:')}{' '}
              <strong className="text-[#1E2022]">{placedSoFar}</strong> / {model.stats.brickCount}
            </span>
            <button
              type="button"
              onClick={handleDownloadBooklet}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              {tx('HTML Kitapçık İndir (PDF)', 'Download Booklet (HTML/PDF)')}
            </button>
          </div>
        </div>
        {/* Smooth compositor-only progress bar */}
        <div className="h-[2.5px] w-full bg-[#ECECE7] overflow-hidden" aria-hidden="true">
          <div
            className="h-full w-full bg-[#D9381E] origin-left transition-transform duration-300 ease-out"
            style={{ transform: `scaleX(${progressFraction})` }}
          />
        </div>
      </div>

      {/* Main Split Workspace: Left 3D Highlighted View + Right 2D Layer Plan & Parts Box */}
      <div className="flex-1 flex flex-col lg:flex-row lg:min-h-0 lg:overflow-hidden">
        {/* 3D Highlighted Assembly Viewport */}
        <main className="flex-1 flex flex-col min-w-0 relative">
          <div className="relative h-[300px] sm:h-[360px] lg:h-auto lg:flex-1 lg:min-h-0 overflow-hidden">
            <LazyBrickViewport3D
              model={model}
              mode="assembly"
              activeLayer={safeLayer}
              activeBrickIndex={safeBrickIdx}
              selectedBrickId={activeBrick?.id ?? null}
              onSelectBrick={handleSelectBrickFrom3D}
              explodedFactor={explodedView ? 0.85 : 0}
              cameraTrigger={cameraTrigger}
              testId="assembly-viewport-3d"
            />
          </div>

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 sm:py-2.5 bg-white border-t border-[#E4E4DF] text-xs text-[#5C6166]">
            <span className="hidden sm:inline">
              {tx(
                'Klavye kısayolları: ←/→ tuğla · ↑/↓ katman · Boşluk oynat',
                'Shortcuts: ←/→ brick · ↑/↓ layer · Space play',
              )}
            </span>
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
                  {key === 'iso'
                    ? tx('3B', '3D')
                    : key === 'top'
                      ? tx('Üst', 'Top')
                      : tx('Ön', 'Front')}
                </button>
              ))}
            </div>
          </div>
        </main>

        {/* Right Panel: 2D Top-Down Plan + Active Step Parts Box */}
        <aside className="w-full lg:w-[420px] xl:w-[460px] lg:shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-[#E4E4DF] flex flex-col lg:min-h-0 lg:overflow-y-auto">
          {/* 2D Top-Down Layer Blueprint */}
          <div className="p-4 sm:p-5 border-b border-[#E4E4DF]">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#1E2022]">
                  {tx(
                    `2B Üstten Katman Planı (Katman ${safeLayer + 1})`,
                    `2D Top-Down Layer Plan (Layer ${safeLayer + 1})`,
                  )}
                </h2>
                <p className="text-[11px] text-[#5C6166]">
                  {tx("Tuğlaya tıklayarak 3B'de vurgulayın · Kilit yönü:", 'Click a brick to highlight in 3D · Interlock axis:')}{' '}
                  {safeLayer % 2 === 0 ? tx('X ekseni', 'X-axis') : tx('Z ekseni', 'Z-axis')}
                  {layerSideLockedCount > 0
                    ? tx(
                        ` · ${layerSideLockedCount} yandan kilitli`,
                        ` · ${layerSideLockedCount} side-locked`,
                      )
                    : ''}
                  {layerSubAssemblyCount > 0
                    ? tx(
                        ` · ${layerSubAssemblyCount} alt-montaj`,
                        ` · ${layerSubAssemblyCount} sub-assembly`,
                      )
                    : ''}
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[#5C6166]">
                {model.finalGrid.width}×{model.finalGrid.depth} {tx('stud', 'studs')}
              </span>
            </div>

            <div className="w-full overflow-x-auto rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-2 flex justify-center">
              <svg
                width={svgW}
                height={svgH}
                viewBox={`0 0 ${svgW} ${svgH}`}
                role="group"
                aria-label={tx(
                  `Katman ${safeLayer + 1} üstten 2B yerleşim planı`,
                  `Layer ${safeLayer + 1} 2D top-down layout plan`,
                )}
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
                  const colName = getLocalizedColorName(col.id, col.name, lang);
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
                      aria-label={tx(
                        `Tuğla ${brick.indexInLayer}: ${colName} ${brick.typeLabel}, konum X ${brick.x + 1} Z ${brick.z + 1}`,
                        `Brick ${brick.indexInLayer}: ${colName} ${brick.typeLabel}, position X ${brick.x + 1} Z ${brick.z + 1}`,
                      )}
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
                      className={`cursor-pointer outline-none ${isActive ? 'bk-brick-pop' : ''}`}
                      opacity={isFuture ? 0.32 : 1}
                    >
                      <rect
                        x={rx}
                        y={ry}
                        width={rw}
                        height={rh}
                        rx={3.5}
                        fill={col.hex}
                        stroke={
                          isActive
                            ? '#D9381E'
                            : brick.assemblyRole === 'sub-assembly'
                              ? '#D97706'
                              : '#1E2022'
                        }
                        strokeOpacity={
                          isActive ? 1 : brick.assemblyRole === 'sub-assembly' ? 0.9 : 0.35
                        }
                        strokeWidth={isActive ? 2.6 : brick.assemblyRole === 'sub-assembly' ? 1.6 : 1.1}
                        strokeDasharray={
                          !isActive && brick.assemblyRole === 'sub-assembly' ? '3 2' : undefined
                        }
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
                      {/* Vertical dovetail lock markers (trapezoidal slots & tabs on shared internal edges) */}
                      {brick.sideLocks.map((lock, lockIdx) => (
                        <polygon
                          key={`${brick.id}-lock-${lockIdx}`}
                          points={buildDovetailSvgPolygon(brick, lock, cellSize, pad, 'interactive')}
                          fill={
                            lock.kind === 'tab'
                              ? isActive
                                ? '#D9381E'
                                : col.hex
                              : isActive
                                ? '#D9381E'
                                : '#1E2022'
                          }
                          fillOpacity={lock.kind === 'tab' ? 0.96 : isActive ? 0.85 : 0.55}
                          stroke={isActive ? '#FFFFFF' : '#1E2022'}
                          strokeWidth={0.9}
                        />
                      ))}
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
                {tx('Adım Parça Kutusu', 'Step Parts Box')}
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
                  {tx('Aktif Tuğla', 'Active Brick')}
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
                  {tx('Tüm Katman', 'Full Layer')} ({layerBricks.length})
                </button>
              </div>
            </div>

            {partsTab === 'brick' && activeBrick ? (
              <div
                key={activeBrick.id}
                className="bk-step-enter rounded-lg border border-[#D9381E]/35 bg-[#FFF9F7] p-4 space-y-3"
                data-testid="active-brick-card"
              >
                <div className="flex items-center gap-3">
                  <span
                    style={{ backgroundColor: getColorById(activeBrick.colorId).hex }}
                    className="w-10 h-10 rounded-lg border border-black/15 shrink-0"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#1E2022]">
                      #{activeBrick.indexInLayer} ·{' '}
                      {getLocalizedColorName(
                        activeBrick.colorId,
                        getColorById(activeBrick.colorId).name,
                        lang,
                      )}
                    </p>
                    <p className="text-xs font-mono text-[#5C6166] mt-0.5">
                      {tx('Ölçü:', 'Size:')}{' '}
                      <strong className="text-[#1E2022]">{getBomTypeLabel(activeBrick)}</strong> ·{' '}
                      {tx('1 adet', '1 pc')}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#F0DDD8] text-xs">
                  <div>
                    <span className="text-[#6B7075] block text-[11px]">
                      {tx('Katman (Y)', 'Layer (Y)')}
                    </span>
                    <span className="font-mono font-semibold text-[#1E2022]">
                      {activeBrick.y + 1}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B7075] block text-[11px]">
                      {tx('Konum (X, Z)', 'Position (X, Z)')}
                    </span>
                    <span className="font-mono font-semibold text-[#1E2022]">
                      {activeBrick.x + 1}, {activeBrick.z + 1}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B7075] block text-[11px]">
                      {tx('Yönelim', 'Footprint')}
                    </span>
                    <span className="font-mono font-semibold text-[#1E2022]">
                      {activeBrick.sizeX}×{activeBrick.sizeZ}
                    </span>
                  </div>
                </div>

                {activeBrickGuidance && (
                  <div
                    data-testid="active-brick-lock-note"
                    className={`rounded-md border px-3 py-2 text-xs flex items-start gap-2 ${
                      activeBrickGuidance.tone === 'warn'
                        ? 'border-[#E6C58D] bg-[#FDF8EF] text-[#6E4F1D]'
                        : 'border-[#E6D5CF] bg-white text-[#1E2022]'
                    }`}
                  >
                    {activeBrickGuidance.tone === 'warn' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5 text-[#D9381E] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold leading-snug">{activeBrickGuidance.title}</p>
                      <p className="text-[11px] text-[#5C6166] mt-0.5 leading-snug">
                        {activeBrickGuidance.detail}
                      </p>
                    </div>
                  </div>
                )}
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
                      <span className="font-medium text-[#1E2022] truncate">
                        {getLocalizedColorName(item.colorId, item.colorName, lang)}
                      </span>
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
