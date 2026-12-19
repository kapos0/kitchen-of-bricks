import type { Brick, SideLockConnector } from './types';

const TURKISH_ASCII_MAP: Record<string, string> = {
  ğ: 'g',
  ü: 'u',
  ş: 's',
  ı: 'i',
  ö: 'o',
  ç: 'c',
};

/**
 * Converts a Turkish/Unicode title into an ASCII filename-safe slug.
 */
export function slugifyTurkish(str: string, fallback = 'brick-kitchen-model'): string {
  return (
    str
      .toLocaleLowerCase('tr-TR')
      .replace(/[ğüşıöç]/g, (ch) => TURKISH_ASCII_MAP[ch] ?? ch)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback
  );
}

/**
 * Builds SVG polygon points string for a vertical sliding dovetail slot or tab
 * rendered on top-down 2D layer blueprints (AssemblyTab & printable HTML booklet).
 */
export function buildDovetailSvgPolygon(
  brick: Brick,
  lock: SideLockConnector,
  cellSize: number,
  pad: number,
  variant: 'interactive' | 'print' = 'interactive',
): string {
  const s = cellSize / 26;
  const inset = 1.5 * s;
  const neck = (variant === 'print' ? 3.0 : 3.2) * s;
  const head = (variant === 'print' ? 5.0 : 5.4) * s;
  const depth =
    (variant === 'print'
      ? lock.kind === 'tab'
        ? 4.4
        : 3.8
      : lock.kind === 'tab'
        ? 4.8
        : 4.2) * s;
  const sign = lock.kind === 'tab' ? 1 : -1;

  if (lock.dir === 'z-' || lock.dir === 'z+') {
    const cx = pad + (brick.x + lock.offset + 0.5) * cellSize;
    const edgeY =
      lock.dir === 'z-'
        ? pad + brick.z * cellSize + inset
        : pad + (brick.z + brick.sizeZ) * cellSize - inset;
    const outDir = lock.dir === 'z-' ? -1 : 1;
    const tipY = edgeY + outDir * sign * depth;
    return `${cx - neck},${edgeY} ${cx + neck},${edgeY} ${cx + head},${tipY} ${cx - head},${tipY}`;
  }

  const cy = pad + (brick.z + lock.offset + 0.5) * cellSize;
  const edgeX =
    lock.dir === 'x-'
      ? pad + brick.x * cellSize + inset
      : pad + (brick.x + brick.sizeX) * cellSize - inset;
  const outDir = lock.dir === 'x-' ? -1 : 1;
  const tipX = edgeX + outDir * sign * depth;
  return `${edgeX},${cy - neck} ${edgeX},${cy + neck} ${tipX},${cy + head} ${tipX},${cy - head}`;
}

/**
 * Triggers a clean browser file download for a Blob and revokes its URL safely.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
