"""Core pure-Python engine for Brick'kitchen (Linux & Windows, 100% local & CPU-friendly).

Capabilities:
- 32-color authentic LEGO/PLA filament palette with protected white/gray/black neutral axis
- Auto-detecting dual-pipeline image extractor (Crisp Illustration/PNG vs Real Photo)
- Aspect-preserving non-square grids + interactive normalized crop support
- Multi-prototype edge-stopped LAB background removal, hysteresis thresholding & LAB transition smoothing
- Dual single-image 3D voxelizers (Sculpted organic volume & Blocky crisp cubic volume)
- True multi-view 3D Visual Hull (Space Carving) reconstruction from Front + Side (+ Back) views
- Interlocking greedy layer-by-layer standard brick merger & CSV BOM
- Overhang / floating part detection & automatic support pillars (Monolithic mode only)
- Mode A (brick plates with real studs & tolerance) & Mode B (monolithic) binary STL generator
- Binary & ASCII STL parser + 3D printer bed fit/volume/PLA/time analyzer
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import csv
import io
import math
import struct
from typing import Dict, List, Optional, Sequence, Set, Tuple

# Explicit thresholding constants
COLOR_TRANSITION_THRESHOLD_LAB = 18.0
PALETTE_MERGE_THRESHOLD_LAB = 24.0
SILHOUETTE_STRONG_THRESHOLD = 0.52
SILHOUETTE_WEAK_THRESHOLD = 0.34
ILLUSTRATION_COVERAGE_THRESHOLD = 0.30


@dataclass(frozen=True)
class BrickColor:
    id: str
    name: str
    hex_code: str
    rgb: Tuple[int, int, int]
    lab: Tuple[float, float, float]
    is_neutral: bool


def _srgb_to_linear(c: int) -> float:
    v = c / 255.0
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def rgb_to_lab(r: int, g: int, b: int) -> Tuple[float, float, float]:
    rl = _srgb_to_linear(r)
    gl = _srgb_to_linear(g)
    bl = _srgb_to_linear(b)

    x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
    y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.00000
    z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883

    def f(t: float) -> float:
        return t ** (1.0 / 3.0) if t > 0.008856 else 7.787 * t + 16.0 / 116.0

    fx, fy, fz = f(x), f(y), f(z)
    return (116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz))


def _lab_to_rgb(L: float, a: float, b: float) -> Tuple[int, int, int]:
    fy = (L + 16.0) / 116.0
    fx = a / 500.0 + fy
    fz = fy - b / 200.0

    def finv(t: float) -> float:
        return t ** 3 if t > 0.20689655 else (t - 16.0 / 116.0) / 7.787

    x = finv(fx) * 0.95047
    y = finv(fy) * 1.00000
    z = finv(fz) * 1.08883

    rl = x * 3.2404542 - y * 1.5371385 - z * 0.4985314
    gl = -x * 0.9692660 + y * 1.8760108 + z * 0.0415560
    bl = x * 0.0556434 - y * 0.2040259 + z * 1.0572252

    def to_srgb(c: float) -> int:
        clamped = max(0.0, min(1.0, c))
        s = 12.92 * clamped if clamped <= 0.0031308 else 1.055 * (clamped ** (1.0 / 2.4)) - 0.055
        return max(0, min(255, round(s * 255.0)))

    return (to_srgb(rl), to_srgb(gl), to_srgb(bl))


def _hex_to_rgb(hex_code: str) -> Tuple[int, int, int]:
    h = hex_code.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


# 36-color authentic LEGO / PLA filament palette
_RAW_PALETTE = [
    # 4 Protected Neutrals
    ("white", "Beyaz", "#F7F7F4", True),
    ("light_gray", "Açık Gri", "#B8BCBF", True),
    ("dark_gray", "Koyu Gri", "#5E646B", True),
    ("black", "Siyah", "#1D2024", True),
    # Skin & Warm Earth Tones
    ("peach", "Açık Ten", "#F4C7A6", False),
    ("tan", "Kum Ten", "#D9A77E", False),
    ("medium_tan", "Bronz Ten", "#B5825E", False),
    ("cream", "Krem Bej", "#EAE0C8", False),
    ("caramel", "Karamel", "#B87338", False),
    ("brown", "Kahverengi", "#6E4326", False),
    ("dark_brown", "Koyu Kahve", "#422819", False),
    # Reds & Pinks
    ("red", "Kırmızı", "#CF2D26", False),
    ("dark_red", "Bordo", "#861F24", False),
    ("coral", "Mercan", "#EE6C5B", False),
    ("pink", "Şeker Pembe", "#EA7CA6", False),
    ("magenta", "Fuşya", "#B9377A", False),
    # Oranges, Yellows & Olive
    ("orange", "Turuncu", "#EE7026", False),
    ("amber", "Kehribar", "#E69B24", False),
    ("yellow", "Sarı", "#F4C522", False),
    ("light_yellow", "Pastel Sarı", "#F7E37A", False),
    ("olive", "Zeytin Yeşili", "#7A8035", False),
    # Greens
    ("lime", "Limon Yeşili", "#8EC63F", False),
    ("green", "Çimen Yeşili", "#2E8D4D", False),
    ("dark_green", "Orman Yeşili", "#1B5B35", False),
    ("mint", "Mint Yeşili", "#7AC4A2", False),
    # Cyans & Blues
    ("cyan", "Parlak Camgöbeği", "#2FE0D0", False),
    ("teal", "Turkuaz", "#169EA3", False),
    ("dark_teal", "Koyu Turkuaz", "#126973", False),
    ("deep_teal", "Koyu Çam Turkuaz", "#0E423E", False),
    ("sky", "Gökyüzü Mavisi", "#499EE0", False),
    ("blue", "Kobalt Mavi", "#1F56A3", False),
    ("indigo", "Çivit Mavi", "#3E3B96", False),
    ("navy", "Lacivert", "#1E3264", False),
    # Purples
    ("lavender", "Açık Lila", "#B89CE0", False),
    ("purple", "Lavanta Mor", "#885EC0", False),
    ("dark_purple", "Koyu Mor", "#4D2C7A", False),
]

BRICK_PALETTE: List[BrickColor] = [
    BrickColor(cid, name, hx, _hex_to_rgb(hx), rgb_to_lab(*_hex_to_rgb(hx)), neut)
    for cid, name, hx, neut in _RAW_PALETTE
]
COLOR_BY_ID: Dict[str, BrickColor] = {c.id: c for c in BRICK_PALETTE}
NEUTRAL_COLORS = [c for c in BRICK_PALETTE if c.is_neutral]
CHROMATIC_COLORS = [c for c in BRICK_PALETTE if not c.is_neutral]


def lab_distance(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> float:
    return math.sqrt(1.12 * (a[0] - b[0]) ** 2 + 1.25 * (a[1] - b[1]) ** 2 + 1.25 * (a[2] - b[2]) ** 2)


def match_brick_color(
    r: int,
    g: int,
    b: int,
    allowed: Optional[Set[str]] = None,
    chroma_priority: bool = False,
) -> BrickColor:
    max_c = max(r, g, b)
    min_c = min(r, g, b)
    delta = max_c - min_c
    sat = 0.0 if max_c == 0 else delta / max_c
    lab = rgb_to_lab(r, g, b)
    chroma = math.hypot(lab[1], lab[2])

    is_neutral = (
        (max_c < 36 and delta <= 16)
        or (min_c > 220 and delta <= 18)
        or (delta <= 16 and sat <= 0.12)
        or chroma < 6.5
    )

    def pick(pool: Sequence[BrickColor]) -> Sequence[BrickColor]:
        if not allowed:
            return pool
        sub = [c for c in pool if c.id in allowed]
        return sub or pool

    if is_neutral:
        candidates = pick(NEUTRAL_COLORS)
        return min(candidates, key=lambda c: abs(lab[0] - c.lab[0]))

    candidates = pick(BRICK_PALETTE)
    if chroma_priority and chroma > 14.0:
        l1, a1, b1 = lab
        def _chroma_cost(c: BrickColor) -> float:
            l2, a2, b2 = c.lab
            dl = 0.76 * (l1 - l2)
            da = 1.08 * (a1 - a2)
            db = 1.08 * (b1 - b2)
            pen = 18.0 if (c.is_neutral and chroma > 16.0 and 22.0 < l1 < 86.0) else 0.0
            return math.sqrt(dl * dl + da * da + db * db) + pen
        return min(candidates, key=_chroma_cost)

    return min(
        candidates,
        key=lambda c: lab_distance(lab, c.lab) + (16.0 if c.is_neutral and chroma > 14.0 else 0.0),
    )


@dataclass
class PixelGrid:
    width: int
    height: int
    cells: List[Optional[str]]

    @classmethod
    def blank(cls, width: int, height: Optional[int] = None) -> "PixelGrid":
        h = width if height is None else height
        return cls(width, h, [None] * (width * h))

    def copy(self) -> "PixelGrid":
        return PixelGrid(self.width, self.height, list(self.cells))

    def get_pixel(self, x: int, y: int) -> Optional[str]:
        if not (0 <= x < self.width and 0 <= y < self.height):
            return None
        return self.cells[y * self.width + x]

    def set_pixel(self, x: int, y: int, color_id: Optional[str], mirror: bool = False) -> "PixelGrid":
        if not (0 <= x < self.width and 0 <= y < self.height):
            return self
        out = self.copy()
        out.cells[y * self.width + x] = color_id
        if mirror:
            out.cells[y * self.width + (self.width - 1 - x)] = color_id
        return out

    def flood_fill(self, x: int, y: int, color_id: Optional[str]) -> "PixelGrid":
        if not (0 <= x < self.width and 0 <= y < self.height):
            return self
        target = self.cells[y * self.width + x]
        if target == color_id:
            return self
        out = self.copy()
        stack = [(x, y)]
        seen: Set[Tuple[int, int]] = set()
        while stack:
            cx, cy = stack.pop()
            if (cx, cy) in seen:
                continue
            seen.add((cx, cy))
            idx = cy * self.width + cx
            if out.cells[idx] != target:
                continue
            out.cells[idx] = color_id
            for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                if 0 <= nx < self.width and 0 <= ny < self.height:
                    stack.append((nx, ny))
        return out

    def flip_horizontal(self) -> "PixelGrid":
        cells: List[Optional[str]] = [None] * (self.width * self.height)
        for y in range(self.height):
            for x in range(self.width):
                cells[y * self.width + (self.width - 1 - x)] = self.cells[y * self.width + x]
        return PixelGrid(self.width, self.height, cells)

    def resize(self, new_w: int, new_h: Optional[int] = None) -> "PixelGrid":
        nh = new_w if new_h is None else new_h
        if self.width == new_w and self.height == nh:
            return self.copy()
        cells: List[Optional[str]] = [None] * (new_w * nh)
        for y in range(nh):
            sy = min(self.height - 1, int((y / nh) * self.height))
            for x in range(new_w):
                sx = min(self.width - 1, int((x / new_w) * self.width))
                cells[y * new_w + x] = self.cells[sy * self.width + sx]
        return PixelGrid(new_w, nh, cells)


@dataclass(frozen=True)
class Voxel:
    x: int
    y: int
    z: int
    color_id: str
    is_support: bool = False


@dataclass
class VoxelModel:
    width: int
    height: int
    depth: int
    voxels: List[Voxel]
    solid_voxel_count: int
    profile: str = "sculpted"


@dataclass(frozen=True)
class Brick:
    id: str
    x: int
    y: int
    z: int
    span_x: int
    span_z: int
    color_id: str
    is_support: bool = False


@dataclass(frozen=True)
class BomEntry:
    color_id: str
    color_name: str
    size_label: str
    span_x: int
    span_z: int
    count: int


# ---------------------------------------------------------------------------
# Image Analysis & Quantization (Dual Pipeline: Illustration/PNG vs Photo)
# ---------------------------------------------------------------------------


def detect_source_mode(rgba_bytes: bytes, img_w: int, img_h: int) -> str:
    """Auto-classifies an RGBA image as 'illustration' (crisp PNG/sprite/cartoon/AI render)
    or 'photo' (camera photo with gradients/noise) so crisp art never gets blurred away."""
    total = img_w * img_h
    if total == 0:
        return "photo"

    step = max(1, int(math.sqrt(total / 2500.0)))
    transparent = 0
    sampled = 0
    quant_buckets: Set[Tuple[int, int, int]] = set()
    flat_neighbors = 0
    edge_pairs = 0

    for y in range(0, img_h, step):
        for x in range(0, img_w, step):
            p = y * img_w + x
            a = rgba_bytes[p * 4 + 3]
            sampled += 1
            if a < 96:
                transparent += 1
                continue
            r, g, b = rgba_bytes[p * 4], rgba_bytes[p * 4 + 1], rgba_bytes[p * 4 + 2]
            quant_buckets.add((r >> 4, g >> 4, b >> 4))
            if x + step < img_w:
                p2 = y * img_w + (x + step)
                if rgba_bytes[p2 * 4 + 3] >= 96:
                    edge_pairs += 1
                    dr = abs(r - rgba_bytes[p2 * 4])
                    dg = abs(g - rgba_bytes[p2 * 4 + 1])
                    db = abs(b - rgba_bytes[p2 * 4 + 2])
                    if dr + dg + db <= 6:
                        flat_neighbors += 1

    trans_ratio = transparent / max(1, sampled)
    flat_ratio = flat_neighbors / max(1, edge_pairs)

    # Any PNG with real transparent cutout (>=10% alpha) or crisp low-palette art -> illustration
    if trans_ratio >= 0.10:
        return "illustration"
    if len(quant_buckets) <= 48 and flat_ratio >= 0.52:
        return "illustration"
    return "photo"


def _measure_grid_purity(
    rgba_bytes: bytes,
    img_w: int,
    mask: Sequence[int],
    x0: int,
    y0: int,
    cw: int,
    ch: int,
    n_max: int,
) -> Tuple[float, int, int]:
    cell_f = max(cw, ch) / float(n_max)
    if cell_f < 3.0:
        return (0.0, 0, 0)
    nw = max(1, round(cw / cell_f))
    nh = max(1, round(ch / cell_f))
    pure_cells = 0
    total_fg_cells = 0
    for gy in range(nh):
        sy0 = y0 + int(gy * ch / nh)
        sy1 = y0 + int((gy + 1) * ch / nh)
        pad_y = max(1, (sy1 - sy0) // 5)
        my0 = min(sy1 - 1, sy0 + pad_y)
        my1 = max(my0 + 1, sy1 - pad_y)
        for gx in range(nw):
            sx0 = x0 + int(gx * cw / nw)
            sx1 = x0 + int((gx + 1) * cw / nw)
            pad_x = max(1, (sx1 - sx0) // 5)
            mx0 = min(sx1 - 1, sx0 + pad_x)
            mx1 = max(mx0 + 1, sx1 - pad_x)
            ref = None
            fg_c = 0
            same_c = 0
            tot_c = 0
            for sy in range(my0, my1):
                for sx in range(mx0, mx1):
                    p = sy * img_w + sx
                    tot_c += 1
                    is_fg = mask[p] == 1
                    if is_fg:
                        fg_c += 1
                    col = (rgba_bytes[p * 4], rgba_bytes[p * 4 + 1], rgba_bytes[p * 4 + 2], 1 if is_fg else 0)
                    if ref is None:
                        ref = col
                    if (
                        col[3] == ref[3]
                        and abs(col[0] - ref[0]) + abs(col[1] - ref[1]) + abs(col[2] - ref[2]) <= 24
                    ):
                        same_c += 1
            if fg_c > 0:
                total_fg_cells += 1
                if tot_c > 0 and (same_c / tot_c) >= 0.92:
                    pure_cells += 1
    return (pure_cells / max(1, total_fg_cells), nw, nh)


def detect_pixel_art_grid(
    rgba_bytes: bytes,
    img_w: int,
    mask: Sequence[int],
    min_x: int,
    max_x: int,
    min_y: int,
    max_y: int,
) -> Optional[Tuple[int, int]]:
    """Detects whether a cropped foreground subject is upscaled pixel art (e.g. 16x16 sprite)
    by checking for a sharp resonance peak in per-cell color purity."""
    cw = max_x - min_x + 1
    ch = max_y - min_y + 1
    if max(cw, ch) < 40:
        return None

    scores: Dict[int, Tuple[float, int, int]] = {}
    for n in range(9, 34):
        if max(cw, ch) / float(n) < 3.2:
            break
        scores[n] = _measure_grid_purity(rgba_bytes, img_w, mask, min_x, min_y, cw, ch, n)

    for n in sorted(scores.keys()):
        if n < 10 or n > 32:
            continue
        pur, nw, nh = scores[n]
        if pur < 0.91:
            continue
        prev_p = scores.get(n - 1, (0.0, 0, 0))[0]
        next_p = scores.get(n + 1, (0.0, 0, 0))[0]
        # True pixel art produces a sharp purity drop at n-1 and n+1 (resonance peak)
        if pur - max(prev_p, next_p) >= 0.12:
            return (nw, nh)
    return None


def suggest_voxel_profile(grid: PixelGrid, is_illustration: bool = True) -> str:
    """Automatically suggests the cleanest 3D profile ('flat', 'blocky', or 'sculpted')
    based on silhouette geometry (2D thickness & fill ratio) and source type."""
    w, h = grid.width, grid.height
    filled = [(x, y) for y in range(h) for x in range(w) if grid.cells[y * w + x] is not None]
    if not filled:
        return "sculpted"

    xs = [p[0] for p in filled]
    ys = [p[1] for p in filled]
    bw = max(xs) - min(xs) + 1
    bh = max(ys) - min(ys) + 1
    fill_ratio = len(filled) / max(1, bw * bh)

    # Measure maximum 2D interior distance from empty/background cells
    inf = 1e6
    dist = [0.0 if c is None else inf for c in grid.cells]
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            if dist[idx] == 0.0:
                continue
            if x == 0 or y == 0 or x == w - 1 or y == h - 1:
                dist[idx] = 1.0
            d = dist[idx]
            if x > 0:
                d = min(d, dist[idx - 1] + 1.0)
            if y > 0:
                d = min(d, dist[idx - w] + 1.0)
            dist[idx] = d
    for y in range(h - 1, -1, -1):
        for x in range(w - 1, -1, -1):
            idx = y * w + x
            if dist[idx] == 0.0:
                continue
            d = dist[idx]
            if x + 1 < w:
                d = min(d, dist[idx + 1] + 1.0)
            if y + 1 < h:
                d = min(d, dist[idx + w] + 1.0)
            dist[idx] = d
    max_dist = max(dist) if dist else 1.0

    # Thin/slender/diagonal sprites, swords, tools, logos, icons -> sleek 'flat' relief
    if is_illustration and (max_dist <= 2.2 or (max_dist <= 3.1 and fill_ratio <= 0.42)):
        return "flat"
    if is_illustration:
        return "blocky"
    return "sculpted"


def _crop_rgba(
    rgba_bytes: bytes, img_w: int, img_h: int, crop_box: Tuple[float, float, float, float]
) -> Tuple[bytes, int, int]:
    x0_f, y0_f, x1_f, y1_f = crop_box
    x0 = max(0, min(img_w - 1, int(round(x0_f * img_w))))
    y0 = max(0, min(img_h - 1, int(round(y0_f * img_h))))
    x1 = max(x0 + 1, min(img_w, int(round(x1_f * img_w))))
    y1 = max(y0 + 1, min(img_h, int(round(y1_f * img_h))))
    nw, nh = x1 - x0, y1 - y0
    out = bytearray(nw * nh * 4)
    row_bytes = nw * 4
    for row in range(nh):
        src_start = ((y0 + row) * img_w + x0) * 4
        dst_start = row * row_bytes
        out[dst_start : dst_start + row_bytes] = rgba_bytes[src_start : src_start + row_bytes]
    return bytes(out), nw, nh


def _smooth_cell_lab_transitions(
    cell_labs: Sequence[Optional[Tuple[float, float, float]]],
    w: int,
    h: int,
    threshold_lab: float,
) -> List[Optional[Tuple[float, float, float]]]:
    out: List[Optional[Tuple[float, float, float]]] = [None] * (w * h)
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            cur = cell_labs[idx]
            if cur is None:
                continue
            lsum, asum, bsum, wsum = cur[0] * 2.5, cur[1] * 2.5, cur[2] * 2.5, 2.5
            for dy in (-1, 0, 1):
                ny = y + dy
                if not (0 <= ny < h):
                    continue
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    nx = x + dx
                    if not (0 <= nx < w):
                        continue
                    nb = cell_labs[ny * w + nx]
                    if nb is None:
                        continue
                    d = lab_distance(cur, nb)
                    if d <= threshold_lab:
                        sw = 1.0 if (dx == 0 or dy == 0) else 0.6
                        rw = max(0.15, 1.0 - d / (threshold_lab * 1.25))
                        wt = sw * rw
                        lsum += nb[0] * wt
                        asum += nb[1] * wt
                        bsum += nb[2] * wt
                        wsum += wt
            out[idx] = (lsum / wsum, asum / wsum, bsum / wsum)
    return out


def _polish_quantized_grid(
    cells: Sequence[Optional[str]],
    w: int,
    h: int,
    is_illustration: bool,
    is_native_pixel_art: bool = False,
) -> List[Optional[str]]:
    filled = list(cells)

    # 1) Fill 1-pixel interior pinholes
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            idx = y * w + x
            if filled[idx] is not None:
                continue
            n4 = [cells[(y - 1) * w + x], cells[(y + 1) * w + x], cells[y * w + x - 1], cells[y * w + x + 1]]
            if all(c is not None for c in n4):
                filled[idx] = max(set(n4), key=n4.count)

    # 2) Remove tiny disconnected floating islands (only stray 1-2px debris)
    total_filled = sum(1 for c in filled if c is not None)
    if total_filled >= 16:
        labels = [0] * (w * h)
        comp_sizes = [0]
        next_l = 1
        for i in range(w * h):
            if filled[i] is None or labels[i] != 0:
                continue
            lbl = next_l
            next_l += 1
            stack = [i]
            labels[i] = lbl
            cnt = 0
            while stack:
                cur = stack.pop()
                cnt += 1
                cx, cy = cur % w, cur // w
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h:
                            np = ny * w + nx
                            if filled[np] is not None and labels[np] == 0:
                                labels[np] = lbl
                                stack.append(np)
            comp_sizes.append(cnt)
        if next_l > 2:
            max_comp = max(comp_sizes[1:])
            min_island = 2 if is_illustration else max(2, int(max_comp * 0.05))
            for i in range(w * h):
                if labels[i] > 0 and comp_sizes[labels[i]] < min_island:
                    filled[i] = None

    # Native pixel art stops immediately so every hand-crafted pixel stays 100% intact
    if is_native_pixel_art:
        return filled

    # Non-pixel-art illustrations/3D renders: only clean isolated 1-pixel lighting speckles
    # (same_cnt == 0, >=3 identical neighbors within close LAB shade <= 22) without touching sharp features
    if is_illustration:
        cleaned_il = list(filled)
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                idx = y * w + x
                cur = filled[idx]
                if cur is None:
                    continue
                n4 = [filled[(y - 1) * w + x], filled[(y + 1) * w + x], filled[y * w + x - 1], filled[y * w + x + 1]]
                if sum(1 for c in n4 if c == cur) > 0:
                    continue
                freq: Dict[str, int] = {}
                for nc in n4:
                    if nc is not None:
                        freq[nc] = freq.get(nc, 0) + 1
                if not freq:
                    continue
                dom_id, dom_cnt = max(freq.items(), key=lambda kv: kv[1])
                if dom_cnt >= 3 and dom_id != cur:
                    c1, c2 = COLOR_BY_ID.get(cur), COLOR_BY_ID.get(dom_id)
                    if c1 and c2 and lab_distance(c1.lab, c2.lab) <= 22.0:
                        cleaned_il[idx] = dom_id
        return cleaned_il

    # 3) Photo mode: prune single asymmetrical 1-pixel hanging silhouette spurs
    if total_filled >= 24:
        snap = list(filled)
        for y in range(h):
            for x in range(w):
                idx = y * w + x
                if snap[idx] is None:
                    continue
                cn = 0
                if x > 0 and snap[idx - 1] is not None:
                    cn += 1
                if x + 1 < w and snap[idx + 1] is not None:
                    cn += 1
                if y > 0 and snap[idx - w] is not None:
                    cn += 1
                if y + 1 < h and snap[idx + w] is not None:
                    cn += 1
                if cn <= 1:
                    mx = w - 1 - x
                    if mx == x or snap[y * w + mx] is None:
                        filled[idx] = None

    # 4) Photo mode: thresholded color transition smoothing & universal high-contrast feature-preserving despeckle
    cleaned = list(filled)
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            idx = y * w + x
            cur = filled[idx]
            if cur is None:
                continue
            n4 = [filled[(y - 1) * w + x], filled[(y + 1) * w + x], filled[y * w + x - 1], filled[y * w + x + 1]]
            same_cnt = sum(1 for c in n4 if c == cur)
            freq: Dict[str, int] = {}
            for nc in n4:
                if nc is not None:
                    freq[nc] = freq.get(nc, 0) + 1
            if not freq:
                continue
            dom_id, dom_cnt = max(freq.items(), key=lambda kv: kv[1])
            if dom_id == cur:
                continue
            cur_col = COLOR_BY_ID.get(cur)
            dom_col = COLOR_BY_ID.get(dom_id)
            delta_lab = lab_distance(cur_col.lab, dom_col.lab) if (cur_col and dom_col) else 999.0

            if delta_lab <= PALETTE_MERGE_THRESHOLD_LAB and same_cnt <= 1 and dom_cnt >= 2:
                cleaned[idx] = dom_id
                continue
            if same_cnt == 0 and dom_cnt >= 3:
                # Preserve ANY high-contrast interior accent (eyes of any color, nose, buttons, emblems)
                is_accent = delta_lab >= 32.0 or (
                    cur in ("black", "white")
                    and cur_col is not None
                    and dom_col is not None
                    and abs(cur_col.lab[0] - dom_col.lab[0]) > 38.0
                )
                if not is_accent:
                    cleaned[idx] = dom_id

    return cleaned


def quantize_rgba_to_grid(
    rgba_bytes: bytes,
    img_w: int,
    img_h: int,
    target_size: int = 24,
    bg_tolerance: float = 22.0,
    max_colors: int = 10,
    remove_background: bool = True,
    source_mode: str = "auto",
    preserve_aspect: bool = True,
    crop_box: Optional[Tuple[float, float, float, float]] = None,
) -> PixelGrid:
    """General-purpose image-to-brick-grid extractor.

    Automatically distinguishes crisp illustrations/PNGs from real camera photos,
    preserves subject aspect ratio without crushing tall/wide figures, supports
    interactive cropping, and applies LAB transition thresholding where appropriate.
    """
    if crop_box is not None:
        rgba_bytes, img_w, img_h = _crop_rgba(rgba_bytes, img_w, img_h, crop_box)

    resolved_mode = detect_source_mode(rgba_bytes, img_w, img_h) if source_mode == "auto" else source_mode
    is_illustration = resolved_mode == "illustration"

    total = img_w * img_h
    alpha_mask = [1 if rgba_bytes[i * 4 + 3] >= 96 else 0 for i in range(total)]
    labs = [rgb_to_lab(rgba_bytes[i * 4], rgba_bytes[i * 4 + 1], rgba_bytes[i * 4 + 2]) for i in range(total)]

    transparent_ratio = alpha_mask.count(0) / max(1, total)
    has_real_alpha = transparent_ratio >= 0.08
    mask = list(alpha_mask)

    if remove_background and not has_real_alpha:
        # Build up to 4 border LAB prototypes from TOP & SIDE edges (protecting bottom-center where
        # standing people, portrait torsos, and tabletop subjects naturally touch the frame!)
        step = max(1, min(img_w, img_h) // 36)
        corner_x = max(1, int(img_w * 0.12))
        samples: List[Tuple[float, float, float]] = []
        for x in range(0, img_w, step):
            samples.append(labs[x])
            if img_h > 1 and (x < corner_x or x >= img_w - corner_x):
                samples.append(labs[(img_h - 1) * img_w + x])
        for y in range(0, img_h, step):
            samples.append(labs[y * img_w])
            if img_w > 1:
                samples.append(labs[y * img_w + (img_w - 1)])
        # Top corner boost (almost always true background in camera photos & renders)
        for cx, cy in ((0, 0), (img_w - 1, 0)):
            samples.append(labs[cy * img_w + cx])
            samples.append(labs[cy * img_w + cx])

        clusters: List[Tuple[Tuple[float, float, float], int]] = []
        for s in samples:
            best_i = -1
            best_d = 1e9
            for idx_c, (clab, _cnt) in enumerate(clusters):
                d = lab_distance(s, clab)
                if d < best_d:
                    best_d = d
                    best_i = idx_c
            if best_i >= 0 and best_d <= 18.0:
                clab, cnt = clusters[best_i]
                n = cnt + 1
                clusters[best_i] = (
                    ((clab[0] * cnt + s[0]) / n, (clab[1] * cnt + s[1]) / n, (clab[2] * cnt + s[2]) / n),
                    n,
                )
            else:
                clusters.append((s, 1))
        clusters.sort(key=lambda c: c[1], reverse=True)
        min_cnt = max(2, int(len(samples) * 0.08))
        protos = [c[0] for c in clusters if c[1] >= min_cnt][:4] or ([clusters[0][0]] if clusters else [])

        if protos:
            visited = [False] * total
            q: deque[int] = deque()
            eff_tol = bg_tolerance * (0.85 if is_illustration else 1.0)

            def min_pd(p: int) -> float:
                return min(lab_distance(labs[p], pr) for pr in protos)

            # Seed top edge + left/right edges normally; protect bottom-center unless tight match to top/side bg
            for x in range(img_w):
                p_top = x
                if not visited[p_top] and mask[p_top] == 1 and min_pd(p_top) <= eff_tol:
                    visited[p_top] = True
                    mask[p_top] = 0
                    q.append(p_top)
                if img_h > 1:
                    p_bot = (img_h - 1) * img_w + x
                    bot_tol = eff_tol if (x < corner_x or x >= img_w - corner_x) else eff_tol * 0.65
                    if not visited[p_bot] and mask[p_bot] == 1 and min_pd(p_bot) <= bot_tol:
                        visited[p_bot] = True
                        mask[p_bot] = 0
                        q.append(p_bot)
            for y in range(img_h):
                for x in (0, img_w - 1):
                    p = y * img_w + x
                    if not visited[p] and mask[p] == 1 and min_pd(p) <= eff_tol:
                        visited[p] = True
                        mask[p] = 0
                        q.append(p)

            proto_lim = eff_tol * 1.12
            grad_lim = eff_tol * 1.45
            edge_step = max(7.0, eff_tol * 0.50)
            smooth_step = max(3.5, eff_tol * 0.22)

            while q:
                cur = q.popleft()
                cx, cy = cur % img_w, cur // img_w
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < img_w and 0 <= ny < img_h:
                        np = ny * img_w + nx
                        if not visited[np] and mask[np] == 1:
                            pd = min_pd(np)
                            sd = lab_distance(labs[cur], labs[np])
                            if (pd <= proto_lim and sd <= edge_step) or (pd <= grad_lim and sd <= smooth_step):
                                visited[np] = True
                                mask[np] = 0
                                q.append(np)

            # Punch out enclosed interior background pockets (e.g. inside mug handles, curled tails, arm/leg gaps)
            hole_tol = eff_tol * 0.80
            hole_mean_tol = eff_tol * 0.66
            hole_seen = [False] * total
            min_hole_area = max(4, int(total * 0.0025))
            max_hole_area = int(total * 0.16)
            for p0 in range(total):
                if mask[p0] != 1 or hole_seen[p0]:
                    continue
                d0 = min_pd(p0)
                if d0 > hole_tol:
                    continue
                comp: List[int] = []
                stack_h = [p0]
                hole_seen[p0] = True
                pd_sum = 0.0
                edge_jump_sum = 0.0
                edge_jump_cnt = 0
                while stack_h:
                    cp = stack_h.pop()
                    comp.append(cp)
                    pd_sum += min_pd(cp)
                    hx, hy = cp % img_w, cp // img_w
                    for nx, ny in ((hx - 1, hy), (hx + 1, hy), (hx, hy - 1), (hx, hy + 1)):
                        if 0 <= nx < img_w and 0 <= ny < img_h:
                            np = ny * img_w + nx
                            if mask[np] == 1 and not hole_seen[np]:
                                if min_pd(np) <= hole_tol:
                                    hole_seen[np] = True
                                    stack_h.append(np)
                                else:
                                    edge_jump_sum += lab_distance(labs[cp], labs[np])
                                    edge_jump_cnt += 1
                area_h = len(comp)
                if (
                    min_hole_area <= area_h <= max_hole_area
                    and (pd_sum / area_h) <= hole_mean_tol
                    and edge_jump_cnt >= 6
                    and (edge_jump_sum / edge_jump_cnt) >= 15.0
                ):
                    for cp in comp:
                        mask[cp] = 0

            if sum(mask) / max(1, total) < 0.04:
                mask = list(alpha_mask)

    # Connected component isolation (drops stray background corner clutter while keeping real limbs/parts)
    if remove_background or has_real_alpha:
        labels = [0] * total
        comp_areas = [0]
        comp_scores = [0.0]
        next_l = 1
        cx_img, cy_img = img_w / 2.0, img_h / 2.0
        max_r = math.hypot(cx_img, cy_img) or 1.0

        for p in range(total):
            if mask[p] == 0 or labels[p] != 0:
                continue
            lbl = next_l
            next_l += 1
            stack = [p]
            labels[p] = lbl
            area = 0
            sx_sum = 0
            sy_sum = 0
            border_hits = 0
            while stack:
                cur = stack.pop()
                area += 1
                cx, cy = cur % img_w, cur // img_w
                sx_sum += cx
                sy_sum += cy
                if cx == 0 or cy == 0 or cx == img_w - 1 or cy == img_h - 1:
                    border_hits += 1
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < img_w and 0 <= ny < img_h:
                        np = ny * img_w + nx
                        if mask[np] == 1 and labels[np] == 0:
                            labels[np] = lbl
                            stack.append(np)
            dist_norm = math.hypot(sx_sum / area - cx_img, sy_sum / area - cy_img) / max_r
            center_wt = 1.35 - dist_norm * 0.7
            border_pen = 0.55 if (border_hits / max(1, area)) > 0.25 else 1.0
            comp_areas.append(area)
            comp_scores.append(area * center_wt * border_pen)

        if next_l > 2:
            primary = max(range(1, next_l), key=lambda l: comp_scores[l])
            min_ratio = 0.06 if is_illustration else 0.12
            keep = {primary} | {l for l in range(1, next_l) if comp_areas[l] >= max(6, comp_areas[primary] * min_ratio)}
            mask = [1 if labels[p] in keep else 0 for p in range(total)]

    # Tight foreground bounding box
    xs = [p % img_w for p in range(total) if mask[p] == 1]
    ys = [p // img_w for p in range(total) if mask[p] == 1]
    if not xs:
        min_x, max_x, min_y, max_y = 0, img_w - 1, 0, img_h - 1
        mask = [1] * total
    else:
        min_x, max_x, min_y, max_y = min(xs), max(xs), min(ys), max(ys)

    crop_w = max_x - min_x + 1
    crop_h = max_y - min_y + 1

    # Auto-snap upscaled pixel art (e.g. 16x16 sprite) to its exact native grid to eliminate 1.5x aliasing
    native_pixel_grid: Optional[Tuple[int, int]] = None
    if is_illustration and preserve_aspect:
        native_pixel_grid = detect_pixel_art_grid(rgba_bytes, img_w, mask, min_x, max_x, min_y, max_y)

    # Aspect-preserving non-square grid dimensions (no wasted empty margin crushing tall/wide figures!)
    if native_pixel_grid is not None and max(native_pixel_grid) <= max(target_size, 32):
        out_w, out_h = native_pixel_grid
        grid_w, grid_h = out_w, out_h
        off_x, off_y = 0, 0
    elif preserve_aspect:
        scale = target_size / max(crop_w, crop_h)
        out_w = max(4, min(target_size, round(crop_w * scale)))
        out_h = max(4, min(target_size, round(crop_h * scale)))
        grid_w = max(out_w, 8)
        grid_h = max(out_h, 8)
        off_x = (grid_w - out_w) // 2
        off_y = grid_h - out_h
    else:
        pad = max(1, round(target_size * 0.04))
        inner = max(4, target_size - pad * 2)
        scale = min(inner / crop_w, inner / crop_h)
        out_w = max(1, round(crop_w * scale))
        out_h = max(1, round(crop_h * scale))
        grid_w = target_size
        grid_h = target_size
        off_x = (grid_w - out_w) // 2
        off_y = grid_h - pad - out_h

    # Step 1: Collect coverage + crisp per-cell dominant palette vote
    cell_cov: List[float] = [0.0] * (grid_w * grid_h)
    cell_rgb_raw: List[Optional[Tuple[int, int, int]]] = [None] * (grid_w * grid_h)
    cell_voted_id: List[Optional[str]] = [None] * (grid_w * grid_h)
    cell_accent_lock: List[bool] = [False] * (grid_w * grid_h)

    weak_cov = ILLUSTRATION_COVERAGE_THRESHOLD if is_illustration else SILHOUETTE_WEAK_THRESHOLD
    is_native_pixel_art = native_pixel_grid is not None and (out_w, out_h) == native_pixel_grid

    for gy in range(out_h):
        sy0 = min_y + int((gy / out_h) * crop_h)
        sy1 = min(max_y + 1, min_y + max(sy0 - min_y + 1, int(((gy + 1) / out_h) * crop_h)))
        # For detected native pixel art, sample the clean inner 60% of each cell to avoid border anti-aliasing
        if is_native_pixel_art and (sy1 - sy0) >= 5:
            pad_y = (sy1 - sy0) // 5
            sy0_s, sy1_s = sy0 + pad_y, max(sy0 + pad_y + 1, sy1 - pad_y)
        else:
            sy0_s, sy1_s = sy0, sy1
        for gx in range(out_w):
            sx0 = min_x + int((gx / out_w) * crop_w)
            sx1 = min(max_x + 1, min_x + max(sx0 - min_x + 1, int(((gx + 1) / out_w) * crop_w)))
            if is_native_pixel_art and (sx1 - sx0) >= 5:
                pad_x = (sx1 - sx0) // 5
                sx0_s, sx1_s = sx0 + pad_x, max(sx0 + pad_x + 1, sx1 - pad_x)
            else:
                sx0_s, sx1_s = sx0, sx1
            votes: Dict[str, List[float]] = {}
            fg = 0
            fg_wt = 0.0
            area = 0
            use_chroma_prio = not is_native_pixel_art
            cy_mid = (sy0_s + sy1_s - 1) * 0.5
            cx_mid = (sx0_s + sx1_s - 1) * 0.5
            hy_half = max(0.5, (sy1_s - sy0_s) * 0.5)
            hx_half = max(0.5, (sx1_s - sx0_s) * 0.5)
            for sy in range(sy0_s, sy1_s):
                uy = abs(sy - cy_mid) / hy_half if not is_native_pixel_art else 0.0
                wy = 1.0 - 0.45 * min(1.0, uy)
                for sx in range(sx0_s, sx1_s):
                    area += 1
                    p = sy * img_w + sx
                    if mask[p] != 1:
                        continue
                    fg += 1
                    ux = abs(sx - cx_mid) / hx_half if not is_native_pixel_art else 0.0
                    w_xy = wy * (1.0 - 0.45 * min(1.0, ux))
                    fg_wt += w_xy
                    r, g, b = rgba_bytes[p * 4], rgba_bytes[p * 4 + 1], rgba_bytes[p * 4 + 2]
                    cid = match_brick_color(r, g, b, chroma_priority=use_chroma_prio).id
                    bkt = votes.get(cid)
                    if bkt is None:
                        votes[cid] = [w_xy, float(r) * w_xy, float(g) * w_xy, float(b) * w_xy, w_xy]
                    else:
                        bkt[0] += w_xy
                        bkt[1] += r * w_xy
                        bkt[2] += g * w_xy
                        bkt[3] += b * w_xy
                        bkt[4] += w_xy

            cov = fg / max(1, area)
            gi = (off_y + gy) * grid_w + (off_x + gx)
            cell_cov[gi] = cov
            if fg > 0 and cov >= weak_cov and votes:
                # General high-contrast feature preservation (keeps eyes of any color, pupils, noses, highlights, emblems)
                is_interior = 0 < gx < out_w - 1 and 0 < gy < out_h - 1
                boosted_winner = False
                raw_dom_id = max(votes.items(), key=lambda kv: kv[1][4])[0]
                if is_interior and not is_native_pixel_art and len(votes) >= 2:
                    dom_lab = COLOR_BY_ID[raw_dom_id].lab
                    contrasting: List[Tuple[str, float, float]] = []
                    total_contrast_frac = 0.0
                    for cid, bkt in votes.items():
                        if cid == raw_dom_id:
                            continue
                        frac = bkt[4] / max(1e-6, fg_wt)
                        dist_c = lab_distance(COLOR_BY_ID[cid].lab, dom_lab)
                        if dist_c >= 26.0:
                            total_contrast_frac += frac
                            contrasting.append((cid, frac, dist_c))
                    for cid, frac, dist_c in contrasting:
                        if frac >= 0.27 or (total_contrast_frac >= 0.44 and frac >= 0.21):
                            boost = 1.68 if dist_c >= 36.0 else 1.42
                            votes[cid][0] *= boost
                best_cid, best_bkt = max(votes.items(), key=lambda kv: kv[1][0])
                if best_cid != raw_dom_id:
                    boosted_winner = True
                n = max(1e-6, best_bkt[4])
                cell_rgb_raw[gi] = (int(best_bkt[1] / n), int(best_bkt[2] / n), int(best_bkt[3] / n))
                cell_voted_id[gi] = best_cid
                if best_cid in ("black", "white") or boosted_winner:
                    cell_accent_lock[gi] = True

    cells: List[Optional[str]] = [None] * (grid_w * grid_h)
    cell_rgbs: List[Optional[Tuple[int, int, int]]] = [None] * (grid_w * grid_h)
    global_counts: Dict[str, int] = {}

    if is_illustration:
        # Crisp mode: keep exact voted colors without blurring sharp boundaries
        for i in range(grid_w * grid_h):
            if cell_voted_id[i] is not None and cell_rgb_raw[i] is not None:
                cid = cell_voted_id[i]
                cells[i] = cid
                cell_rgbs[i] = cell_rgb_raw[i]
                global_counts[cid] = global_counts.get(cid, 0) + 1
    else:
        # Photo mode: silhouette hysteresis thresholding + LAB transition smoothing
        cell_labs: List[Optional[Tuple[float, float, float]]] = [None] * (grid_w * grid_h)
        for y in range(grid_h):
            for x in range(grid_w):
                idx = y * grid_w + x
                rgb = cell_rgb_raw[idx]
                if rgb is None:
                    continue
                cov = cell_cov[idx]
                keep = cov >= SILHOUETTE_STRONG_THRESHOLD
                if not keep and cov >= SILHOUETTE_WEAK_THRESHOLD:
                    strong_nb = 0
                    if x > 0 and cell_cov[idx - 1] >= SILHOUETTE_STRONG_THRESHOLD:
                        strong_nb += 1
                    if x + 1 < grid_w and cell_cov[idx + 1] >= SILHOUETTE_STRONG_THRESHOLD:
                        strong_nb += 1
                    if y > 0 and cell_cov[idx - grid_w] >= SILHOUETTE_STRONG_THRESHOLD:
                        strong_nb += 1
                    if y + 1 < grid_h and cell_cov[idx + grid_w] >= SILHOUETTE_STRONG_THRESHOLD:
                        strong_nb += 1
                    keep = strong_nb >= 2
                if keep:
                    cell_labs[idx] = rgb_to_lab(*rgb)

        # Also lock isolated high-contrast colored features (e.g. green/blue eyes, pink nose) against smoothing
        for y in range(1, grid_h - 1):
            for x in range(1, grid_w - 1):
                idx = y * grid_w + x
                clab = cell_labs[idx]
                if clab is None or cell_accent_lock[idx]:
                    continue
                nbs = [
                    cell_labs[(y - 1) * grid_w + x],
                    cell_labs[(y + 1) * grid_w + x],
                    cell_labs[y * grid_w + x - 1],
                    cell_labs[y * grid_w + x + 1],
                ]
                valid_nbs = [nb for nb in nbs if nb is not None]
                if len(valid_nbs) >= 3:
                    far = sum(1 for nb in valid_nbs if lab_distance(clab, nb) >= 30.0)
                    if far >= 3:
                        cell_accent_lock[idx] = True

        smoothed_labs = _smooth_cell_lab_transitions(cell_labs, grid_w, grid_h, COLOR_TRANSITION_THRESHOLD_LAB)
        for i in range(grid_w * grid_h):
            lab = smoothed_labs[i]
            if lab is None:
                continue
            if cell_accent_lock[i] and cell_rgb_raw[i] is not None and cell_voted_id[i] is not None:
                rgb = cell_rgb_raw[i]
                cid = cell_voted_id[i]
            else:
                rgb = _lab_to_rgb(*lab)
                cid = match_brick_color(*rgb, chroma_priority=True).id
            cells[i] = cid
            cell_rgbs[i] = rgb
            global_counts[cid] = global_counts.get(cid, 0) + 1

    # Contrast-preserving adaptive color budgeting (protects small eye/nose/accent colors even at 1-2 cells)
    cap = max(2, min(36, max_colors))
    if len(global_counts) > cap:
        ranked = sorted(global_counts.keys(), key=lambda k: global_counts[k], reverse=True)
        chosen: List[str] = []
        locked_ids: List[str] = []
        for c in ("white", "black"):
            if global_counts.get(c, 0) >= 1:
                locked_ids.append(c)
        for i, is_lock in enumerate(cell_accent_lock):
            if is_lock and cells[i] is not None and cells[i] not in locked_ids:
                locked_ids.append(cells[i])
                if len(locked_ids) >= 3:
                    break
        accents = locked_ids[: min(3, max(1, cap // 3))]
        for cid in ranked:
            if len(chosen) >= cap - len(accents):
                break
            if cid not in accents:
                chosen.append(cid)
        for cid in accents:
            if cid not in chosen and len(chosen) < cap:
                chosen.append(cid)
        for cid in ranked:
            if len(chosen) >= cap:
                break
            if cid not in chosen:
                chosen.append(cid)
        top_ids = set(chosen)
        for i, cid in enumerate(cells):
            if cid is not None and cid not in top_ids and cell_rgbs[i] is not None:
                cells[i] = match_brick_color(*cell_rgbs[i], allowed=top_ids, chroma_priority=(not is_native_pixel_art)).id

    polished = _polish_quantized_grid(
        cells, grid_w, grid_h, is_illustration=is_illustration, is_native_pixel_art=is_native_pixel_art
    )
    return PixelGrid(grid_w, grid_h, polished)


def split_turnaround_rgba(
    rgba_bytes: bytes, img_w: int, img_h: int
) -> Tuple[Tuple[bytes, int, int], Tuple[bytes, int, int], Tuple[bytes, int, int]]:
    """Splits a 3-panel horizontal orthographic turnaround sheet (Front | Side | Back)
    into three aligned RGBA buffers by finding the two cleanest background valleys."""
    if img_w < 12:
        c1, c2 = max(1, img_w // 3), max(2, (2 * img_w) // 3)
    else:
        # Measure per-column non-background pixel density (comparing against corner background)
        bg_lab = rgb_to_lab(rgba_bytes[0], rgba_bytes[1], rgba_bytes[2])
        col_density = [0] * img_w
        y_step = max(1, img_h // 64)
        for x in range(img_w):
            fg_hits = 0
            for y in range(0, img_h, y_step):
                p = (y * img_w + x) * 4
                if rgba_bytes[p + 3] < 96:
                    continue
                if lab_distance(rgb_to_lab(rgba_bytes[p], rgba_bytes[p + 1], rgba_bytes[p + 2]), bg_lab) > 16.0:
                    fg_hits += 1
            col_density[x] = fg_hits

        def best_cut(lo_frac: float, hi_frac: float, default_x: int) -> int:
            lo = max(1, int(img_w * lo_frac))
            hi = min(img_w - 2, int(img_w * hi_frac))
            if hi <= lo:
                return default_x
            min_d = min(col_density[lo : hi + 1])
            # Average all columns sharing the minimum density so the cut lands cleanly in the middle of the gap
            best_cols = [x for x in range(lo, hi + 1) if col_density[x] == min_d]
            return best_cols[len(best_cols) // 2] if best_cols else default_x

        c1 = best_cut(0.24, 0.44, img_w // 3)
        c2 = best_cut(0.56, 0.76, (2 * img_w) // 3)
        if c2 <= c1 + 2:
            c1, c2 = img_w // 3, (2 * img_w) // 3

    bounds = ((0, c1), (c1, c2), (c2, img_w))
    panels: List[Tuple[bytes, int, int]] = []
    for x0, x1 in bounds:
        pw = max(1, x1 - x0)
        buf = bytearray(pw * img_h * 4)
        for y in range(img_h):
            src_s = (y * img_w + x0) * 4
            dst_s = y * pw * 4
            buf[dst_s : dst_s + pw * 4] = rgba_bytes[src_s : src_s + pw * 4]
        panels.append((bytes(buf), pw, img_h))
    return panels[0], panels[1], panels[2]


# ---------------------------------------------------------------------------
# 3D Voxelization (Single-View Sculpted/Blocky + Multi-View Visual Hull)
# ---------------------------------------------------------------------------


def _build_clean_back_grid(grid: PixelGrid, dist: Sequence[float]) -> List[Optional[str]]:
    """Generates a clean back-face color map for single-view 3D figurines by replacing
    small interior front-only details (eyes, pupils, noses, mouths, buttons, logos)
    with the dominant color of their surrounding exterior surface ring."""
    w, h = grid.width, grid.height
    out: List[Optional[str]] = list(grid.cells)
    total_filled = sum(1 for c in grid.cells if c is not None)
    if total_filled < 16:
        return out

    # Step 1: 4-connected same-color components
    comp_id = [-1] * (w * h)
    comps: List[List[int]] = []
    comp_colors: List[str] = []
    for i, cid in enumerate(grid.cells):
        if cid is None or comp_id[i] != -1:
            continue
        cid_idx = len(comps)
        stack = [i]
        comp_id[i] = cid_idx
        members: List[int] = []
        while stack:
            cur = stack.pop()
            members.append(cur)
            cx, cy = cur % w, cur // w
            for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                if 0 <= nx < w and 0 <= ny < h:
                    np = ny * w + nx
                    if comp_id[np] == -1 and grid.cells[np] == cid:
                        comp_id[np] = cid_idx
                        stack.append(np)
        comps.append(members)
        comp_colors.append(cid)

    # Step 2: Identify small interior candidate detail components (not touching outer silhouette)
    single_max = max(8, int(total_filled * 0.035))
    cluster_max = max(12, int(total_filled * 0.05))
    is_small_interior = [False] * len(comps)
    for idx_c, members in enumerate(comps):
        if len(members) > single_max:
            continue
        inner_cnt = sum(1 for p in members if dist[p] > 1.05)
        if inner_cnt == len(members) or (len(members) <= 3 and inner_cnt >= max(1, len(members) - 1)):
            is_small_interior[idx_c] = True

    # Step 3: Merge adjacent small interior components (e.g. sclera + pupil forming an eye)
    seen_small = [False] * len(comps)
    for start_c in range(len(comps)):
        if not is_small_interior[start_c] or seen_small[start_c]:
            continue
        cluster_comps = [start_c]
        seen_small[start_c] = True
        queue_c = [start_c]
        while queue_c:
            cur_c = queue_c.pop()
            for p in comps[cur_c]:
                cx, cy = p % w, p // w
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < w and 0 <= ny < h:
                        nb_c = comp_id[ny * w + nx]
                        if nb_c >= 0 and is_small_interior[nb_c] and not seen_small[nb_c]:
                            seen_small[nb_c] = True
                            cluster_comps.append(nb_c)
                            queue_c.append(nb_c)

        cluster_cells = [p for c_idx in cluster_comps for p in comps[c_idx]]
        if len(cluster_cells) > cluster_max:
            continue

        # Collect 1-ring exterior perimeter (excluding cells inside this cluster)
        cluster_set = set(cluster_cells)
        ring_counts: Dict[str, int] = {}
        ring_labs: List[Tuple[float, float, float]] = []
        for p in cluster_cells:
            cx, cy = p % w, p // w
            for dy in (-1, 0, 1):
                ny = cy + dy
                if not (0 <= ny < h):
                    continue
                for dx in (-1, 0, 1):
                    nx = cx + dx
                    if not (0 <= nx < w):
                        continue
                    np = ny * w + nx
                    if np in cluster_set:
                        continue
                    nc = grid.cells[np]
                    if nc is None:
                        continue
                    ring_counts[nc] = ring_counts.get(nc, 0) + 1
                    col_obj = COLOR_BY_ID.get(nc)
                    if col_obj is not None:
                        ring_labs.append(col_obj.lab)

        if len(ring_labs) < 4 or not ring_counts:
            continue

        # Compute average LAB of exterior perimeter vs cluster to verify it's a contrasting front feature
        avg_ring = (
            sum(l[0] for l in ring_labs) / len(ring_labs),
            sum(l[1] for l in ring_labs) / len(ring_labs),
            sum(l[2] for l in ring_labs) / len(ring_labs),
        )
        c_labs = [COLOR_BY_ID[grid.cells[p]].lab for p in cluster_cells if grid.cells[p] in COLOR_BY_ID]
        if not c_labs:
            continue
        max_contrast = max(lab_distance(cl, avg_ring) for cl in c_labs)
        if max_contrast >= 16.0:
            dom_ring_cid = max(ring_counts.items(), key=lambda kv: kv[1])[0]
            for p in cluster_cells:
                out[p] = dom_ring_cid

    return out


def build_voxel_model(
    grid: PixelGrid,
    profile: str = "sculpted",
    depth_scale: float = 1.0,
) -> VoxelModel:
    """Builds a well-proportioned volumetric 3D voxel model from a single front PixelGrid.

    Profiles:
    - 'flat': Crisp 2-3 stud deep brick-art relief (ideal for pixel art items, swords, tools, icons, logos).
    - 'blocky': Proportional BrickHeadz-style cubic figurine volume using Medial Axis part thickness
      and clean back-face detail removal (ideal for characters, cartoons, robots, 3D renders).
    - 'sculpted': Grounded ellipsoidal 3D sculpted volume over Medial Axis part thickness with smooth
      rounded contours and clean back-face projection (ideal for real camera photos, portraits, pets).
    """
    w, h = grid.width, grid.height
    filled_rows = [y for y in range(h) if any(grid.cells[y * w + x] is not None for x in range(w))]
    if not filled_rows:
        return VoxelModel(w, 1, 1, [], 0, profile)

    top_row, bottom_row = filled_rows[0], filled_rows[-1]
    model_h = bottom_row - top_row + 1

    # Profile 1: Flat / Crisp Brick Relief (2-3 studs deep, flat front & back)
    if profile == "flat":
        total_depth = 3 if depth_scale >= 1.25 else 2
        solid_flat: List[Voxel] = []
        for gy in range(top_row, bottom_row + 1):
            y = bottom_row - gy
            for gx in range(w):
                cid = grid.cells[gy * w + gx]
                if not cid:
                    continue
                for z in range(total_depth):
                    solid_flat.append(Voxel(gx, y, z, cid))
        return VoxelModel(w, model_h, total_depth, solid_flat, len(solid_flat), "flat")

    # Compute chamfer 2D edge distance (keeping bottom_row grounded)
    inf = 1e6
    dist = [0.0 if c is None else inf for c in grid.cells]
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            if dist[idx] == 0.0:
                continue
            if x == 0 or y == 0 or x == w - 1 or (y == h - 1 and y != bottom_row):
                dist[idx] = 1.0
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            if dist[idx] == 0.0:
                continue
            d = dist[idx]
            if x > 0:
                d = min(d, dist[idx - 1] + 1.0)
            if y > 0:
                d = min(d, dist[idx - w] + 1.0)
            dist[idx] = d
    for y in range(h - 1, -1, -1):
        for x in range(w - 1, -1, -1):
            idx = y * w + x
            if dist[idx] == 0.0:
                continue
            d = dist[idx]
            if x + 1 < w:
                d = min(d, dist[idx + 1] + 1.0)
            if y + 1 < h and y < bottom_row:
                d = min(d, dist[idx + w] + 1.0)
            dist[idx] = d

    if bottom_row > 0:
        for x in range(w):
            idx = bottom_row * w + x
            above = (bottom_row - 1) * w + x
            if grid.cells[idx] is not None and grid.cells[above] is not None:
                dist[idx] = max(dist[idx], dist[above] * 0.92)

    # Medial Axis Region Thickness Propagation:
    # Propagate each interior disk's inscribed radius outward over its disk so entire solid parts
    # (heads, torsos, bodies) get UNIFORM reference thickness, while thin appendages
    # (swords, tails, antennae, ears) naturally stay sleek & centered!
    region_r = list(dist)
    for gy in range(top_row, bottom_row + 1):
        for gx in range(w):
            r = dist[gy * w + gx]
            if r < 1.5:
                continue
            ir = int(math.ceil(r))
            r2 = (r + 0.45) ** 2
            for dy in range(-ir, ir + 1):
                ny = gy + dy
                if not (top_row <= ny <= bottom_row):
                    continue
                for dx in range(-ir, ir + 1):
                    nx = gx + dx
                    if not (0 <= nx < w):
                        continue
                    if dx * dx + dy * dy <= r2:
                        nidx = ny * w + nx
                        if grid.cells[nidx] is not None and r > region_r[nidx]:
                            region_r[nidx] = r

    back_cells = _build_clean_back_grid(grid, dist)
    ref_span = max(8, min(w, model_h))

    # Profile 2: Blocky Figurine — clean uniform BrickHeadz-style cubic depth per part (zero stair-stepping!)
    if profile == "blocky":
        max_depth = max(3, min(7, round(ref_span * 0.24 * depth_scale)))
        thick_grid = [0] * (w * h)
        for gy in range(top_row, bottom_row + 1):
            for gx in range(w):
                idx = gy * w + gx
                if grid.cells[idx] is None:
                    continue
                rr = region_r[idx]
                if rr <= 1.6:
                    t = 2
                else:
                    t = max(3, min(max_depth, round(rr * 1.45 * depth_scale)))
                thick_grid[idx] = t

        actual_depth = max(2, max(thick_grid))
        solid: List[Voxel] = []
        for gy in range(top_row, bottom_row + 1):
            y = bottom_row - gy
            for gx in range(w):
                idx = gy * w + gx
                front_cid = grid.cells[idx]
                if not front_cid:
                    continue
                thick = thick_grid[idx]
                back_cid = back_cells[idx] or front_cid
                z_start = max(0, (actual_depth - thick) // 2)
                z_end = min(actual_depth, z_start + thick)
                for z in range(z_start, z_end):
                    cid = back_cid if (thick >= 3 and z == z_start) else front_cid
                    solid.append(Voxel(gx, y, z, cid))
        return VoxelModel(w, model_h, actual_depth, solid, len(solid), "blocky")

    # Profile 3: Sculpted Volume — smooth ellipsoidal 3D cross-section over Medial Axis part thickness
    # Produces genuinely rounded plush/organic 3D contours without pointy pyramids or flat slabs!
    max_depth = max(4, min(9, round(ref_span * 0.30 * depth_scale)))
    thick_s = [0] * (w * h)
    for gy in range(top_row, bottom_row + 1):
        for gx in range(w):
            idx = gy * w + gx
            if grid.cells[idx] is None:
                continue
            rr = region_r[idx]
            if rr <= 1.6:
                t = 2
            else:
                base_t = max(4, min(max_depth, round(rr * 1.60 * depth_scale)))
                u = min(1.0, dist[idx] / max(1.0, rr))
                ellip = math.sqrt(max(0.0, 2.0 * u - u * u))
                t = max(2, min(base_t, round(base_t * (0.36 + 0.64 * ellip))))
            thick_s[idx] = t

    # Keep bottom row firmly grounded on the print bed
    if bottom_row > top_row:
        for gx in range(w):
            idx = bottom_row * w + gx
            above = (bottom_row - 1) * w + gx
            if thick_s[idx] > 0 and thick_s[above] > 0:
                thick_s[idx] = max(thick_s[idx], max(2, thick_s[above] - 1))

    # One monotone neighbor-clamping pass to prevent harsh depth cliffs
    clamped = list(thick_s)
    for gy in range(top_row, bottom_row + 1):
        for gx in range(w):
            idx = gy * w + gx
            if thick_s[idx] == 0:
                continue
            nbs = []
            if gx > 0 and thick_s[idx - 1] > 0:
                nbs.append(thick_s[idx - 1])
            if gx + 1 < w and thick_s[idx + 1] > 0:
                nbs.append(thick_s[idx + 1])
            if gy > top_row and thick_s[idx - w] > 0:
                nbs.append(thick_s[idx - w])
            if gy < bottom_row and thick_s[idx + w] > 0:
                nbs.append(thick_s[idx + w])
            if nbs:
                min_nb = min(nbs)
                if clamped[idx] > min_nb + 2:
                    clamped[idx] = min_nb + 2
    thick_s = clamped

    actual_depth_s = max(2, max(thick_s))
    center_z = actual_depth_s // 2
    solid_voxels: List[Voxel] = []
    for gy in range(top_row, bottom_row + 1):
        y = bottom_row - gy
        for gx in range(w):
            idx = gy * w + gx
            front_cid = grid.cells[idx]
            if not front_cid:
                continue
            thick = thick_s[idx]
            back_cid = back_cells[idx] or front_cid
            z_start = max(0, (actual_depth_s - thick) // 2)
            z_end = min(actual_depth_s, z_start + thick)
            for z in range(z_start, z_end):
                cid = back_cid if (z < center_z) else front_cid
                solid_voxels.append(Voxel(gx, y, z, cid))

    return VoxelModel(w, model_h, actual_depth_s, solid_voxels, len(solid_voxels), "sculpted")


def _crop_tight_grid(grid: PixelGrid) -> PixelGrid:
    xs = [x for y in range(grid.height) for x in range(grid.width) if grid.cells[y * grid.width + x] is not None]
    ys = [y for y in range(grid.height) for x in range(grid.width) if grid.cells[y * grid.width + x] is not None]
    if not xs:
        return grid
    x0, x1 = min(xs), max(xs)
    y0, y1 = min(ys), max(ys)
    nw, nh = x1 - x0 + 1, y1 - y0 + 1
    cells = [grid.cells[(y0 + y) * grid.width + (x0 + x)] for y in range(nh) for x in range(nw)]
    return PixelGrid(nw, nh, cells)


def build_voxel_model_from_turnaround(
    front_grid: PixelGrid,
    side_grid: PixelGrid,
    back_grid: Optional[PixelGrid] = None,
) -> VoxelModel:
    """True 3D Visual Hull (Space Carving) reconstruction from aligned Front + Side (+ Back) views.

    For every (x, y, z), a voxel exists where both the Front silhouette (x, y) and Side
    silhouette (z, y) are occupied, producing true 3D depth (protruding snouts, cubic heads,
    thinner torsos, vehicle hoods/trunks, handles, tails) with accurate front/side/back colors.
    """
    fg = _crop_tight_grid(front_grid)
    sg = _crop_tight_grid(side_grid)
    if not any(fg.cells):
        return VoxelModel(fg.width, 1, 1, [], 0, "turnaround_3d")
    if not any(sg.cells):
        return build_voxel_model(fg, profile="sculpted")

    w, h = fg.width, fg.height
    # Resample Side grid vertically to match Front height while preserving its relative depth aspect
    side_d = max(3, min(max(w, h), round(sg.width * (h / max(1, sg.height)))))
    sg_aligned = sg.resize(side_d, h)
    bg_aligned = _crop_tight_grid(back_grid).resize(w, h) if (back_grid and any(back_grid.cells)) else None

    # Space carving intersection: occupied(x, y, z) <=> front(x, y) AND side(z, y)
    # Note: z = side_d - 1 is Front (+Z), z = 0 is Back (-Z); side view faces right (+Z at x=side_d-1)
    occ: Dict[Tuple[int, int, int], bool] = {}
    for gy in range(h):
        y = h - 1 - gy
        # Find side columns filled at this row (fallback to center thickness if row empty in side view)
        filled_zs = [z for z in range(side_d) if sg_aligned.get_pixel(z, gy) is not None]
        if not filled_zs:
            mid = side_d // 2
            filled_zs = [max(0, mid - 1), mid, min(side_d - 1, mid + 1)]
        for gx in range(w):
            if fg.get_pixel(gx, gy) is None:
                continue
            for z in filled_zs:
                occ[(gx, y, z)] = True

    if not occ:
        return build_voxel_model(fg, profile="sculpted")

    # Surface color projection: nearest visible orthographic view wins
    voxels: List[Voxel] = []
    for (x, y, z) in occ.keys():
        gy = h - 1 - y
        front_c = fg.get_pixel(x, gy) or "light_gray"
        side_c = sg_aligned.get_pixel(z, gy) or front_c
        back_c = (bg_aligned.get_pixel(w - 1 - x, gy) if bg_aligned else None) or front_c

        on_front = (x, y, z + 1) not in occ
        on_back = (x, y, z - 1) not in occ
        on_left = (x - 1, y, z) not in occ
        on_right = (x + 1, y, z) not in occ

        if on_front:
            cid = front_c
        elif on_back:
            cid = back_c
        elif on_left or on_right:
            cid = side_c
        else:
            # Interior voxel: match front or back half for strong brick merging
            cid = front_c if z >= side_d // 2 else back_c

        voxels.append(Voxel(x, y, z, cid))

    return VoxelModel(w, h, side_d, voxels, len(voxels), "turnaround_3d")


# ---------------------------------------------------------------------------
# Interlocking Brick Merger & BOM
# ---------------------------------------------------------------------------

_BRICK_SIZES_A = [(2, 4), (2, 3), (2, 2), (1, 4), (1, 3), (1, 2), (4, 2), (3, 2), (4, 1), (3, 1), (2, 1), (1, 1)]
_BRICK_SIZES_B = [(4, 2), (3, 2), (2, 2), (4, 1), (3, 1), (2, 1), (2, 4), (2, 3), (1, 4), (1, 3), (1, 2), (1, 1)]


def merge_voxels_into_bricks(model: VoxelModel) -> List[Brick]:
    by_layer: Dict[int, Dict[Tuple[int, int], Voxel]] = {}
    for v in model.voxels:
        by_layer.setdefault(v.y, {})[(v.x, v.z)] = v

    bricks: List[Brick] = []
    counter = 1
    for y in sorted(by_layer.keys()):
        layer = by_layer[y]
        used: Set[Tuple[int, int]] = set()
        sizes = _BRICK_SIZES_A if (y % 2 == 0) else _BRICK_SIZES_B
        coords = sorted(layer.keys(), key=lambda p: (p[1], p[0]))
        for x, z in coords:
            if (x, z) in used:
                continue
            seed = layer[(x, z)]
            for sx, sz in sizes:
                fits = True
                for dx in range(sx):
                    for dz in range(sz):
                        pos = (x + dx, z + dz)
                        cand = layer.get(pos)
                        if not cand or pos in used or cand.color_id != seed.color_id or cand.is_support != seed.is_support:
                            fits = False
                            break
                    if not fits:
                        break
                if fits:
                    for dx in range(sx):
                        for dz in range(sz):
                            used.add((x + dx, z + dz))
                    bricks.append(Brick(f"b{counter}", x, y, z, sx, sz, seed.color_id, seed.is_support))
                    counter += 1
                    break
    return bricks


def build_bom(bricks: Sequence[Brick]) -> List[BomEntry]:
    grouped: Dict[Tuple[str, int, int], int] = {}
    for b in bricks:
        s_min, s_max = sorted((b.span_x, b.span_z))
        key = (b.color_id, s_min, s_max)
        grouped[key] = grouped.get(key, 0) + 1
    entries: List[BomEntry] = []
    for (cid, s_min, s_max), count in grouped.items():
        col = COLOR_BY_ID.get(cid)
        entries.append(
            BomEntry(
                color_id=cid,
                color_name=col.name if col else cid,
                size_label=f"{s_min}×{s_max}",
                span_x=s_min,
                span_z=s_max,
                count=count,
            )
        )
    entries.sort(key=lambda e: (e.color_name, -(e.span_x * e.span_z), -e.count))
    return entries


def export_bom_csv(bricks: Sequence[Brick]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Renk", "Renk Kodu", "Tuğla Ölçüsü", "Adet"])
    for entry in build_bom(bricks):
        col = COLOR_BY_ID.get(entry.color_id)
        writer.writerow([entry.color_name, col.hex_code if col else "", entry.size_label, entry.count])
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Monolithic-Only Overhang / Floating Part Analyzer & Auto-Supports
# ---------------------------------------------------------------------------


def analyze_supports(model: VoxelModel, bricks: Sequence[Brick]) -> List[str]:
    occupied = {(v.x, v.y, v.z) for v in model.voxels}
    unsupported_ids: List[str] = []
    for b in bricks:
        if b.y == 0:
            continue
        supported_cells = 0
        for dx in range(b.span_x):
            for dz in range(b.span_z):
                if (b.x + dx, b.y - 1, b.z + dz) in occupied:
                    supported_cells += 1
        if supported_cells == 0:
            unsupported_ids.append(b.id)
    return unsupported_ids


def add_auto_supports(model: VoxelModel, bricks: Sequence[Brick]) -> VoxelModel:
    occupied: Dict[Tuple[int, int, int], Voxel] = {(v.x, v.y, v.z): v for v in model.voxels}
    unsupported = set(analyze_supports(model, bricks))
    for b in sorted(bricks, key=lambda item: item.y):
        if b.id not in unsupported:
            continue
        col_x = b.x + b.span_x // 2
        col_z = b.z + b.span_z // 2
        for y in range(b.y - 1, -1, -1):
            if (col_x, y, col_z) in occupied:
                break
            occupied[(col_x, y, col_z)] = Voxel(col_x, y, col_z, "light_gray", is_support=True)
    new_voxels = list(occupied.values())
    return VoxelModel(model.width, model.height, model.depth, new_voxels, model.solid_voxel_count, model.profile)


# ---------------------------------------------------------------------------
# Binary STL Generation (Mode A: Brick Plates with Studs, Mode B: Monolithic)
# ---------------------------------------------------------------------------


def _tri_normal(
    v0: Tuple[float, float, float],
    v1: Tuple[float, float, float],
    v2: Tuple[float, float, float],
) -> Tuple[float, float, float]:
    ax, ay, az = v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]
    bx, by, bz = v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]
    nx, ny, nz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
    length = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
    return (nx / length, ny / length, nz / length)


def _append_box(
    tris: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]],
    x0: float,
    y0: float,
    z0: float,
    x1: float,
    y1: float,
    z1: float,
) -> None:
    p000, p100, p110, p010 = (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)
    p001, p101, p111, p011 = (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)
    quads = [
        (p000, p010, p110, p100),
        (p001, p101, p111, p011),
        (p000, p100, p101, p001),
        (p010, p011, p111, p110),
        (p000, p001, p011, p010),
        (p100, p110, p111, p101),
    ]
    for a, b, c, d in quads:
        tris.append((a, b, c))
        tris.append((a, c, d))


def _append_cylinder(
    tris: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]],
    cx: float,
    cy: float,
    z0: float,
    z1: float,
    radius: float,
    segments: int = 12,
) -> None:
    top_c = (cx, cy, z1)
    bot_c = (cx, cy, z0)
    for i in range(segments):
        a0 = (i / segments) * math.tau
        a1 = ((i + 1) / segments) * math.tau
        x0, y0 = cx + math.cos(a0) * radius, cy + math.sin(a0) * radius
        x1, y1 = cx + math.cos(a1) * radius, cy + math.sin(a1) * radius
        b0, b1 = (x0, y0, z0), (x1, y1, z0)
        t0, t1 = (x0, y0, z1), (x1, y1, z1)
        tris.append((b0, b1, t1))
        tris.append((b0, t1, t0))
        tris.append((top_c, t0, t1))
        tris.append((bot_c, b1, b0))


def _pack_binary_stl(
    tris: Sequence[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]],
    header_text: str,
) -> bytes:
    header = header_text.encode("ascii", errors="ignore")[:80].ljust(80, b" ")
    chunks = [header, struct.pack("<I", len(tris))]
    pack_tri = struct.Struct("<12fH").pack
    for v0, v1, v2 in tris:
        n = _tri_normal(v0, v1, v2)
        chunks.append(pack_tri(*n, *v0, *v1, *v2, 0))
    return b"".join(chunks)


def generate_brick_plate_stl(
    bricks: Sequence[Brick],
    pitch_mm: float = 8.0,
    brick_height_mm: float = 9.6,
    stud_diameter_mm: float = 4.8,
    stud_height_mm: float = 1.7,
    tolerance_mm: float = 0.15,
    spacing_mm: float = 3.0,
) -> bytes:
    tris: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]] = []
    ordered = sorted(bricks, key=lambda b: -(b.span_x * b.span_z))
    cursor_x = 0.0
    cursor_y = 0.0
    row_depth = 0.0
    max_row_w = 195.0
    stud_r = max(1.0, (stud_diameter_mm - tolerance_mm * 0.6) / 2.0)

    for b in ordered:
        bw = b.span_x * pitch_mm - tolerance_mm * 2.0
        bd = b.span_z * pitch_mm - tolerance_mm * 2.0
        if cursor_x > 0 and cursor_x + bw > max_row_w:
            cursor_x = 0.0
            cursor_y += row_depth + spacing_mm
            row_depth = 0.0
        _append_box(tris, cursor_x, cursor_y, 0.0, cursor_x + bw, cursor_y + bd, brick_height_mm)
        for sx in range(b.span_x):
            for sz in range(b.span_z):
                scx = cursor_x + (sx + 0.5) * pitch_mm - tolerance_mm
                scy = cursor_y + (sz + 0.5) * pitch_mm - tolerance_mm
                _append_cylinder(tris, scx, scy, brick_height_mm, brick_height_mm + stud_height_mm, stud_r, 12)
        cursor_x += bw + spacing_mm
        row_depth = max(row_depth, bd)
    return _pack_binary_stl(tris, "Brick'kitchen Mode A Brick Plate")


def generate_monolithic_stl(model: VoxelModel, voxel_mm: float = 6.0) -> bytes:
    """Mode B: Watertight single-piece monolithic STL without studs (internal faces culled)."""
    occupied = {(v.x, v.y, v.z) for v in model.voxels}
    tris: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]] = []
    s = voxel_mm
    for v in model.voxels:
        # Map voxel (x, y_up, z) -> STL (x, y=z, z_up=y)
        x0, x1 = v.x * s, (v.x + 1) * s
        y0, y1 = v.z * s, (v.z + 1) * s
        z0, z1 = v.y * s, (v.y + 1) * s
        p000, p100, p110, p010 = (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)
        p001, p101, p111, p011 = (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)

        if (v.x, v.y + 1, v.z) not in occupied:
            tris.extend([(p001, p101, p111), (p001, p111, p011)])
        if (v.x, v.y - 1, v.z) not in occupied:
            tris.extend([(p000, p010, p110), (p000, p110, p100)])
        if (v.x + 1, v.y, v.z) not in occupied:
            tris.extend([(p100, p110, p111), (p100, p111, p101)])
        if (v.x - 1, v.y, v.z) not in occupied:
            tris.extend([(p000, p001, p011), (p000, p011, p010)])
        if (v.x, v.y, v.z + 1) not in occupied:
            tris.extend([(p010, p011, p111), (p010, p111, p110)])
        if (v.x, v.y, v.z - 1) not in occupied:
            tris.extend([(p000, p100, p101), (p000, p101, p001)])

    return _pack_binary_stl(tris, "Brick'kitchen Mode B Monolithic")


# ---------------------------------------------------------------------------
# STL Parser & 3D Printer Bed Analyzer
# ---------------------------------------------------------------------------

PRINTER_BEDS: List[Tuple[str, float, float, float]] = [
    ("Prusa MINI / Bambu A1 mini (180×180×180 mm)", 180.0, 180.0, 180.0),
    ("Standart Ender 3 / Prusa MK4 (220×220×250 mm)", 220.0, 220.0, 250.0),
    ("Bambu Lab P1S / X1C (256×256×256 mm)", 256.0, 256.0, 256.0),
    ("Büyük Tabla CR-10 / Voron (300×300×350 mm)", 300.0, 300.0, 350.0),
]


@dataclass
class StlReport:
    triangle_count: int
    width_mm: float
    depth_mm: float
    height_mm: float
    volume_cm3: float
    filament_grams: float
    estimated_minutes: int
    fits_bed: bool
    overflow_axes: List[str]
    min_bounds: Tuple[float, float, float]
    max_bounds: Tuple[float, float, float]
    preview_tris: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]]


def analyze_binary_stl(
    data: bytes, bed_w: float = 220.0, bed_d: float = 220.0, bed_h: float = 250.0
) -> StlReport:
    """Parses both binary and ASCII STL files and computes exact print metrics + preview triangles."""
    tris: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]] = []

    is_binary = False
    if len(data) >= 84:
        count = struct.unpack_from("<I", data, 80)[0]
        if 84 + count * 50 == len(data):
            is_binary = True
            offset = 84
            unpack_v = struct.Struct("<9f").unpack_from
            for _ in range(count):
                vals = unpack_v(data, offset + 12)
                tris.append(((vals[0], vals[1], vals[2]), (vals[3], vals[4], vals[5]), (vals[6], vals[7], vals[8])))
                offset += 50

    if not is_binary:
        # ASCII STL parser fallback
        text = data.decode("utf-8", errors="ignore")
        verts: List[Tuple[float, float, float]] = []
        for line in text.splitlines():
            parts = line.strip().split()
            if len(parts) == 4 and parts[0].lower() == "vertex":
                try:
                    verts.append((float(parts[1]), float(parts[2]), float(parts[3])))
                except ValueError:
                    continue
        for i in range(0, len(verts) - 2, 3):
            tris.append((verts[i], verts[i + 1], verts[i + 2]))

    if not tris:
        raise ValueError("Geçersiz veya boş STL dosyası.")

    min_x = min_y = min_z = float("inf")
    max_x = max_y = max_z = float("-inf")
    signed_vol = 0.0

    for v0, v1, v2 in tris:
        for vx, vy, vz in (v0, v1, v2):
            if vx < min_x:
                min_x = vx
            if vy < min_y:
                min_y = vy
            if vz < min_z:
                min_z = vz
            if vx > max_x:
                max_x = vx
            if vy > max_y:
                max_y = vy
            if vz > max_z:
                max_z = vz
        signed_vol += (
            v0[0] * (v1[1] * v2[2] - v1[2] * v2[1])
            - v0[1] * (v1[0] * v2[2] - v1[2] * v2[0])
            + v0[2] * (v1[0] * v2[1] - v1[1] * v2[0])
        ) / 6.0

    w_mm = max(0.0, max_x - min_x)
    d_mm = max(0.0, max_y - min_y)
    h_mm = max(0.0, max_z - min_z)
    vol_cm3 = abs(signed_vol) / 1000.0
    grams = vol_cm3 * 1.24 * 0.42
    minutes = max(8, round(vol_cm3 * 3.4 + (h_mm / 0.2) * 0.14))

    overflow: List[str] = []
    if w_mm > bed_w:
        overflow.append("X")
    if d_mm > bed_d:
        overflow.append("Y")
    if h_mm > bed_h:
        overflow.append("Z")

    # Downsample triangles to <= 1200 for silky CPU-friendly 3D printer bed preview
    step = max(1, len(tris) // 1200)
    preview_tris = tris[::step]

    return StlReport(
        triangle_count=len(tris),
        width_mm=w_mm,
        depth_mm=d_mm,
        height_mm=h_mm,
        volume_cm3=vol_cm3,
        filament_grams=grams,
        estimated_minutes=minutes,
        fits_bed=len(overflow) == 0,
        overflow_axes=overflow,
        min_bounds=(min_x, min_y, min_z),
        max_bounds=(max_x, max_y, max_z),
        preview_tris=preview_tris,
    )
