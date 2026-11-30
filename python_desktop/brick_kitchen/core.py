"""Core pure-Python engine for Brick'kitchen (Linux & Windows, CPU-friendly).

Includes:
- CIELAB perceptual color matching with white/gray/black neutral-axis protection
- Volumetric 3D voxelization (figure, sculpture, mug) with hollow shell carving
- Interlocking greedy layer-by-layer standard brick merger & BOM
- Overhang / floating part detection & automatic support pillar insertion
- Bidirectional pixel editor operations
- Mode A (brick plate with studs & tolerance) & Mode B (monolithic) binary STL export
- Binary/ASCII STL parser & 3D printer bed analyzer
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
import struct
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple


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


def _hex_to_rgb(hex_code: str) -> Tuple[int, int, int]:
    h = hex_code.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


_RAW_PALETTE = [
    ("white", "Beyaz", "#F7F7F4", True),
    ("light_gray", "Açık Gri", "#B4B8BC", True),
    ("dark_gray", "Koyu Gri", "#5D6369", True),
    ("black", "Siyah", "#1D2024", True),
    ("red", "Kırmızı", "#CF2D26", False),
    ("orange", "Turuncu", "#EE7026", False),
    ("yellow", "Sarı", "#F4C522", False),
    ("cream", "Krem Bej", "#E8D5B3", False),
    ("caramel", "Karamel", "#B87338", False),
    ("brown", "Kahverengi", "#6E4326", False),
    ("green", "Çimen Yeşili", "#2E8D4D", False),
    ("mint", "Mint Yeşili", "#7AC4A2", False),
    ("sky", "Gökyüzü Mavisi", "#499EE0", False),
    ("blue", "Kobalt Mavi", "#1F56A3", False),
    ("purple", "Lavanta Mor", "#885EC0", False),
    ("pink", "Şeker Pembe", "#EA7CA6", False),
]

BRICK_PALETTE: List[BrickColor] = [
    BrickColor(cid, name, hx, _hex_to_rgb(hx), rgb_to_lab(*_hex_to_rgb(hx)), neut)
    for cid, name, hx, neut in _RAW_PALETTE
]
COLOR_BY_ID: Dict[str, BrickColor] = {c.id: c for c in BRICK_PALETTE}
NEUTRAL_COLORS = [c for c in BRICK_PALETTE if c.is_neutral]
CHROMATIC_COLORS = [c for c in BRICK_PALETTE if not c.is_neutral]


def lab_distance(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> float:
    return math.sqrt(1.15 * (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)


def match_brick_color(
    r: int, g: int, b: int, allowed: Optional[Set[str]] = None
) -> BrickColor:
    max_c = max(r, g, b)
    min_c = min(r, g, b)
    delta = max_c - min_c
    sat = 0.0 if max_c == 0 else delta / max_c
    lab = rgb_to_lab(r, g, b)
    chroma = math.hypot(lab[1], lab[2])

    is_neutral = (
        (max_c < 42 and delta <= 24)
        or (min_c > 218 and delta <= 22)
        or (delta <= 20 and sat <= 0.14)
        or chroma < 7.5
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
    return min(
        candidates,
        key=lambda c: lab_distance(lab, c.lab) + (14.0 if c.is_neutral and chroma > 20 else 0.0),
    )


@dataclass
class PixelGrid:
    width: int
    height: int
    cells: List[Optional[str]]

    @classmethod
    def blank(cls, size: int) -> "PixelGrid":
        return cls(size, size, [None] * (size * size))

    def copy(self) -> "PixelGrid":
        return PixelGrid(self.width, self.height, list(self.cells))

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
    is_hollow: bool
    style: str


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


def hollow_out_voxels(voxels: Sequence[Voxel]) -> List[Voxel]:
    occupied = {(v.x, v.y, v.z) for v in voxels}
    dirs = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
    result: List[Voxel] = []
    for v in voxels:
        if v.y == 0:
            result.append(v)
            continue
        if any((v.x + dx, v.y + dy, v.z + dz) not in occupied for dx, dy, dz in dirs):
            result.append(v)
    return result


def quantize_rgba_to_grid(
    rgba_bytes: bytes,
    img_w: int,
    img_h: int,
    target_size: int = 16,
    bg_tolerance: float = 22.0,
    max_colors: int = 8,
) -> PixelGrid:
    """Clean photo-to-brick-grid extractor with border prototype background removal,
    dominant component isolation, and per-cell majority palette voting."""
    total = img_w * img_h
    alpha_mask = [1 if rgba_bytes[i * 4 + 3] >= 96 else 0 for i in range(total)]
    labs = [rgb_to_lab(rgba_bytes[i * 4], rgba_bytes[i * 4 + 1], rgba_bytes[i * 4 + 2]) for i in range(total)]

    transparent_ratio = alpha_mask.count(0) / max(1, total)
    mask = list(alpha_mask)

    if transparent_ratio < 0.08:
        # Build up to 4 border LAB prototypes
        step = max(1, min(img_w, img_h) // 32)
        samples: List[Tuple[float, float, float]] = []
        for x in range(0, img_w, step):
            samples.append(labs[x])
            if img_h > 1:
                samples.append(labs[(img_h - 1) * img_w + x])
        for y in range(0, img_h, step):
            samples.append(labs[y * img_w])
            if img_w > 1:
                samples.append(labs[y * img_w + (img_w - 1)])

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
        protos = [c[0] for c in clusters[:4]]

        if protos:
            from collections import deque
            visited = [False] * total
            q: deque[int] = deque()

            def min_pd(p: int) -> float:
                return min(lab_distance(labs[p], pr) for pr in protos)

            for x in range(img_w):
                for y in (0, img_h - 1):
                    p = y * img_w + x
                    if not visited[p] and mask[p] == 1 and min_pd(p) <= bg_tolerance:
                        visited[p] = True
                        mask[p] = 0
                        q.append(p)
            for y in range(img_h):
                for x in (0, img_w - 1):
                    p = y * img_w + x
                    if not visited[p] and mask[p] == 1 and min_pd(p) <= bg_tolerance:
                        visited[p] = True
                        mask[p] = 0
                        q.append(p)

            proto_lim = bg_tolerance * 1.12
            grad_lim = bg_tolerance * 1.48
            edge_step = max(7.0, bg_tolerance * 0.52)
            smooth_step = max(3.5, bg_tolerance * 0.22)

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

            if sum(mask) / max(1, total) < 0.04:
                mask = list(alpha_mask)

    # Keep dominant foreground component(s) to avoid stray background clutter
    labels = [0] * total
    comp_areas = [0]
    next_l = 1
    for p in range(total):
        if mask[p] == 0 or labels[p] != 0:
            continue
        lbl = next_l
        next_l += 1
        stack = [p]
        labels[p] = lbl
        area = 0
        while stack:
            cur = stack.pop()
            area += 1
            cx, cy = cur % img_w, cur // img_w
            for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                if 0 <= nx < img_w and 0 <= ny < img_h:
                    np = ny * img_w + nx
                    if mask[np] == 1 and labels[np] == 0:
                        labels[np] = lbl
                        stack.append(np)
        comp_areas.append(area)
    if next_l > 2:
        primary = max(range(1, next_l), key=lambda l: comp_areas[l])
        keep = {primary} | {l for l in range(1, next_l) if comp_areas[l] >= max(6, comp_areas[primary] * 0.12)}
        mask = [1 if labels[p] in keep else 0 for p in range(total)]

    xs = [p % img_w for p in range(total) if mask[p] == 1]
    ys = [p // img_w for p in range(total) if mask[p] == 1]
    if not xs:
        min_x, max_x, min_y, max_y = 0, img_w - 1, 0, img_h - 1
        mask = [1] * total
    else:
        min_x, max_x, min_y, max_y = min(xs), max(xs), min(ys), max(ys)

    crop_w = max_x - min_x + 1
    crop_h = max_y - min_y + 1
    pad = max(1, round(target_size * 0.05))
    inner = max(4, target_size - pad * 2)
    scale = min(inner / crop_w, inner / crop_h)
    out_w = max(1, round(crop_w * scale))
    out_h = max(1, round(crop_h * scale))
    off_x = (target_size - out_w) // 2
    off_y = target_size - pad - out_h

    # Silhouette coverage + per-cell dominant color collection
    cell_cov: List[float] = [0.0] * (target_size * target_size)
    cell_rgb_raw: List[Optional[Tuple[int, int, int]]] = [None] * (target_size * target_size)
    cell_accent_lock: List[bool] = [False] * (target_size * target_size)

    for gy in range(out_h):
        sy0 = min_y + int((gy / out_h) * crop_h)
        sy1 = min(max_y + 1, min_y + max(sy0 - min_y + 1, int(((gy + 1) / out_h) * crop_h)))
        for gx in range(out_w):
            sx0 = min_x + int((gx / out_w) * crop_w)
            sx1 = min(max_x + 1, min_x + max(sx0 - min_x + 1, int(((gx + 1) / out_w) * crop_w)))
            votes: Dict[str, List[float]] = {}
            fg = 0
            area = 0
            for sy in range(sy0, sy1):
                for sx in range(sx0, sx1):
                    area += 1
                    p = sy * img_w + sx
                    if mask[p] != 1:
                        continue
                    fg += 1
                    r, g, b = rgba_bytes[p * 4], rgba_bytes[p * 4 + 1], rgba_bytes[p * 4 + 2]
                    cid = match_brick_color(r, g, b).id
                    is_interior = 0 < gx < out_w - 1 and 0 < gy < out_h - 1
                    wt = 1.25 if (is_interior and cid == "black") else 1.0
                    bkt = votes.get(cid)
                    if bkt is None:
                        votes[cid] = [wt, float(r), float(g), float(b), 1.0]
                    else:
                        bkt[0] += wt
                        bkt[1] += r
                        bkt[2] += g
                        bkt[3] += b
                        bkt[4] += 1.0

            cov = fg / max(1, area)
            gi = (off_y + gy) * target_size + (off_x + gx)
            cell_cov[gi] = cov
            if fg > 0 and cov >= SILHOUETTE_WEAK_THRESHOLD and votes:
                best_cid, best_bkt = max(votes.items(), key=lambda kv: kv[1][0])
                n = max(1.0, best_bkt[4])
                cell_rgb_raw[gi] = (int(best_bkt[1] / n), int(best_bkt[2] / n), int(best_bkt[3] / n))
                if best_cid == "black":
                    cell_accent_lock[gi] = True

    # Hysteresis thresholding on silhouette coverage (blocks jagged 1-pixel teeth)
    cell_labs: List[Optional[Tuple[float, float, float]]] = [None] * (target_size * target_size)
    for y in range(target_size):
        for x in range(target_size):
            idx = y * target_size + x
            rgb = cell_rgb_raw[idx]
            if rgb is None:
                continue
            cov = cell_cov[idx]
            keep = cov >= SILHOUETTE_STRONG_THRESHOLD
            if not keep and cov >= SILHOUETTE_WEAK_THRESHOLD:
                strong_nb = 0
                if x > 0 and cell_cov[idx - 1] >= SILHOUETTE_STRONG_THRESHOLD:
                    strong_nb += 1
                if x + 1 < target_size and cell_cov[idx + 1] >= SILHOUETTE_STRONG_THRESHOLD:
                    strong_nb += 1
                if y > 0 and cell_cov[idx - target_size] >= SILHOUETTE_STRONG_THRESHOLD:
                    strong_nb += 1
                if y + 1 < target_size and cell_cov[idx + target_size] >= SILHOUETTE_STRONG_THRESHOLD:
                    strong_nb += 1
                keep = strong_nb >= 2
            if keep:
                cell_labs[idx] = rgb_to_lab(*rgb)

    # Edge-preserving LAB pixel-transition smoothing with explicit threshold
    smoothed_labs = _smooth_cell_lab_transitions(cell_labs, target_size, COLOR_TRANSITION_THRESHOLD_LAB)

    cells: List[Optional[str]] = [None] * (target_size * target_size)
    cell_rgbs: List[Optional[Tuple[int, int, int]]] = [None] * (target_size * target_size)
    global_counts: Dict[str, int] = {}

    for i in range(target_size * target_size):
        lab = smoothed_labs[i]
        if lab is None:
            continue
        rgb = cell_rgb_raw[i] if (cell_accent_lock[i] and cell_rgb_raw[i] is not None) else _lab_to_rgb(*lab)
        cid = match_brick_color(*rgb).id
        cells[i] = cid
        cell_rgbs[i] = rgb
        global_counts[cid] = global_counts.get(cid, 0) + 1

    if len(global_counts) > max_colors:
        top_ids = set(sorted(global_counts, key=lambda k: global_counts[k], reverse=True)[:max_colors])
        for i, cid in enumerate(cells):
            if cid is not None and cid not in top_ids and cell_rgbs[i] is not None:
                cells[i] = match_brick_color(*cell_rgbs[i], allowed=top_ids).id

    polished = _polish_quantized_grid(cells, target_size)
    return PixelGrid(target_size, target_size, polished)


COLOR_TRANSITION_THRESHOLD_LAB = 18.0
PALETTE_MERGE_THRESHOLD_LAB = 24.0
SILHOUETTE_STRONG_THRESHOLD = 0.52
SILHOUETTE_WEAK_THRESHOLD = 0.34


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


def _smooth_cell_lab_transitions(
    cell_labs: Sequence[Optional[Tuple[float, float, float]]],
    size: int,
    threshold_lab: float,
) -> List[Optional[Tuple[float, float, float]]]:
    out: List[Optional[Tuple[float, float, float]]] = [None] * (size * size)
    for y in range(size):
        for x in range(size):
            idx = y * size + x
            cur = cell_labs[idx]
            if cur is None:
                continue
            lsum, asum, bsum, wsum = cur[0] * 2.5, cur[1] * 2.5, cur[2] * 2.5, 2.5
            for dy in (-1, 0, 1):
                ny = y + dy
                if not (0 <= ny < size):
                    continue
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    nx = x + dx
                    if not (0 <= nx < size):
                        continue
                    nb = cell_labs[ny * size + nx]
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


def _polish_quantized_grid(cells: Sequence[Optional[str]], size: int) -> List[Optional[str]]:
    filled = list(cells)

    # 1) Fill 1-pixel interior pinholes
    for y in range(1, size - 1):
        for x in range(1, size - 1):
            idx = y * size + x
            if filled[idx] is not None:
                continue
            n4 = [cells[(y - 1) * size + x], cells[(y + 1) * size + x], cells[y * size + x - 1], cells[y * size + x + 1]]
            if all(c is not None for c in n4):
                filled[idx] = max(set(n4), key=n4.count)

    # 2) Remove tiny disconnected floating islands (8-connected)
    total_filled = sum(1 for c in filled if c is not None)
    if total_filled >= 16:
        labels = [0] * (size * size)
        comp_sizes = [0]
        next_l = 1
        for i in range(size * size):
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
                cx, cy = cur % size, cur // size
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < size and 0 <= ny < size:
                            np = ny * size + nx
                            if filled[np] is not None and labels[np] == 0:
                                labels[np] = lbl
                                stack.append(np)
            comp_sizes.append(cnt)
        if next_l > 2:
            max_comp = max(comp_sizes[1:])
            min_island = max(2, int(max_comp * 0.05))
            for i in range(size * size):
                if labels[i] > 0 and comp_sizes[labels[i]] < min_island:
                    filled[i] = None

    # 3) Prune single asymmetrical 1-pixel silhouette spurs
    if total_filled >= 24:
        snap = list(filled)
        for y in range(size):
            for x in range(size):
                idx = y * size + x
                if snap[idx] is None:
                    continue
                cn = 0
                if x > 0 and snap[idx - 1] is not None:
                    cn += 1
                if x + 1 < size and snap[idx + 1] is not None:
                    cn += 1
                if y > 0 and snap[idx - size] is not None:
                    cn += 1
                if y + 1 < size and snap[idx + size] is not None:
                    cn += 1
                if cn <= 1:
                    mx = size - 1 - x
                    if mx == x or snap[y * size + mx] is None:
                        filled[idx] = None

    # 4) Thresholded color transition smoothing & feature-preserving despeckle
    cleaned = list(filled)
    for y in range(1, size - 1):
        for x in range(1, size - 1):
            idx = y * size + x
            cur = filled[idx]
            if cur is None:
                continue
            n4 = [filled[(y - 1) * size + x], filled[(y + 1) * size + x], filled[y * size + x - 1], filled[y * size + x + 1]]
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
                is_accent = (
                    cur in ("black", "white")
                    and cur_col is not None
                    and dom_col is not None
                    and abs(cur_col.lab[0] - dom_col.lab[0]) > 42.0
                )
                if not is_accent:
                    cleaned[idx] = dom_id

    return cleaned


def _resolve_back_face_color(
    grid: PixelGrid, gx: int, gy: int, front_cid: str, edge_dist: float
) -> str:
    if edge_dist < 1.8:
        return front_cid
    w, h = grid.width, grid.height
    counts: Dict[str, int] = {}
    total_filled = 0
    same_as_front = 0
    for dy in range(-2, 3):
        ny = gy + dy
        if not (0 <= ny < h):
            continue
        for dx in range(-2, 3):
            nx = gx + dx
            if not (0 <= nx < w):
                continue
            cid = grid.cells[ny * w + nx]
            if cid is None:
                continue
            total_filled += 1
            if cid == front_cid:
                same_as_front += 1
            else:
                counts[cid] = counts.get(cid, 0) + 1
    if total_filled >= 12 and (same_as_front / total_filled) <= 0.25 and counts:
        best_id, best_cnt = max(counts.items(), key=lambda kv: kv[1])
        if (best_cnt / total_filled) >= 0.52:
            return best_id
    return front_cid


def build_voxel_model(grid: PixelGrid, style: str = "figure", is_hollow: bool = False) -> VoxelModel:
    if style == "mug":
        return _build_mug_model(grid, is_hollow)

    w, h = grid.width, grid.height
    filled_rows = [y for y in range(h) if any(grid.cells[y * w + x] is not None for x in range(w))]
    if not filled_rows:
        return VoxelModel(w, 1, 1, [], 0, is_hollow, style)

    top_row, bottom_row = filled_rows[0], filled_rows[-1]

    # Chamfer distance from transparent border (keeping bottom_row grounded)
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

    # Two-pass 3x3 weighted smoothing for clean sculpted depth transitions
    current = list(dist)
    for _pass in range(2):
        nxt = list(current)
        for y in range(h):
            for x in range(w):
                idx = y * w + x
                if grid.cells[idx] is None:
                    continue
                s_val = 0.0
                w_sum = 0.0
                for dy in (-1, 0, 1):
                    ny = y + dy
                    if not (0 <= ny < h):
                        continue
                    for dx in (-1, 0, 1):
                        nx = x + dx
                        if not (0 <= nx < w):
                            continue
                        nidx = ny * w + nx
                        if grid.cells[nidx] is None:
                            continue
                        wt = 4.0 if (dx == 0 and dy == 0) else (2.0 if (dx == 0 or dy == 0) else 1.0)
                        s_val += current[nidx] * wt
                        w_sum += wt
                if w_sum > 0:
                    nxt[idx] = s_val / w_sum
        current = nxt

    max_dist = max(current) if current else 1.0
    eff_max = min(max_dist, max(3.0, w * 0.28))
    base_half = max(3, round(w * 0.25)) if style == "sculpture" else max(2, round(w * 0.19))
    total_depth = base_half * 2 + 1

    # Compute half-span field and enforce <= 1 voxel neighbor step relaxation
    half_grid = [0] * (w * h)
    for gy in range(top_row, bottom_row + 1):
        for gx in range(w):
            idx = gy * w + gx
            if grid.cells[idx] is None:
                continue
            norm = min(1.0, max(0.0, (current[idx] - 0.85) / max(1.2, eff_max - 0.85)))
            curve = norm ** (0.58 if style == "sculpture" else 0.68)
            half_grid[idx] = max(1, round(1 + curve * (base_half - 1)))

    for _iter in range(2):
        for gy in range(top_row, bottom_row + 1):
            for gx in range(w):
                idx = gy * w + gx
                hv = half_grid[idx]
                if hv == 0:
                    continue
                min_nb = hv
                if gx > 0 and half_grid[idx - 1] > 0:
                    min_nb = min(min_nb, half_grid[idx - 1])
                if gx + 1 < w and half_grid[idx + 1] > 0:
                    min_nb = min(min_nb, half_grid[idx + 1])
                if gy > top_row and half_grid[idx - w] > 0:
                    min_nb = min(min_nb, half_grid[idx - w])
                if gy < bottom_row and half_grid[idx + w] > 0:
                    min_nb = min(min_nb, half_grid[idx + w])
                if hv > min_nb + 1:
                    half_grid[idx] = min_nb + 1

    solid: List[Voxel] = []
    for gy in range(top_row, bottom_row + 1):
        y = bottom_row - gy
        for gx in range(w):
            idx = gy * w + gx
            front_cid = grid.cells[idx]
            if not front_cid:
                continue
            half_span = half_grid[idx]
            back_cid = _resolve_back_face_color(grid, gx, gy, front_cid, current[idx])
            for z in range(max(0, base_half - half_span), min(total_depth - 1, base_half + half_span) + 1):
                cid = back_cid if z < base_half else front_cid
                solid.append(Voxel(gx, y, z, cid))

    final_voxels = hollow_out_voxels(solid) if is_hollow else solid
    return VoxelModel(w, bottom_row - top_row + 1, total_depth, final_voxels, len(solid), is_hollow, style)


def _build_mug_model(grid: PixelGrid, is_hollow: bool) -> VoxelModel:
    radius = max(4, min(10, round(grid.width * 0.36)))
    mug_h = max(8, min(20, round(grid.height * 0.85)))
    inner_r = max(1.5, radius - (1.55 if is_hollow else radius + 1))
    cx = cz = radius
    handle_extra = max(3, round(radius * 0.55))

    non_null = [c for c in grid.cells if c is not None]
    base_color = max(set(non_null), key=non_null.count) if non_null else "white"

    solid_map: Dict[Tuple[int, int, int], Voxel] = {}
    final_map: Dict[Tuple[int, int, int], Voxel] = {}

    for y in range(mug_h):
        gy = min(grid.height - 1, int(((mug_h - 1 - y) / mug_h) * grid.height))
        for z in range(radius * 2 + 1):
            for x in range(radius * 2 + 1):
                r = math.hypot(x - cx, z - cz)
                if r > radius + 0.35:
                    continue
                angle = math.atan2(x - cx, z - cz)
                u = ((angle / (math.pi * 2.0)) + 1.5) % 1.0
                gx = min(grid.width - 1, int(u * grid.width))
                cid = grid.cells[gy * grid.width + gx] or base_color
                v = Voxel(x, y, z, cid)
                solid_map[(x, y, z)] = v
                if not is_hollow or y <= 1 or r >= inner_r:
                    final_map[(x, y, z)] = v

    hb, ht = max(2, mug_h // 4), min(mug_h - 2, (mug_h * 3) // 4)
    hx = cx + radius + handle_extra
    for y in range(hb, ht + 1):
        is_arm = y in (hb, ht)
        for z in range(cz - 1, cz + 2):
            xs = range(cx + radius - 1, hx + 1) if is_arm else range(hx - 1, hx + 1)
            for x in xs:
                v = Voxel(x, y, z, base_color)
                solid_map[(x, y, z)] = v
                final_map[(x, y, z)] = v

    return VoxelModel(radius * 2 + handle_extra + 1, mug_h, radius * 2 + 1, list(final_map.values()), len(solid_map), is_hollow, "mug")


def merge_voxels_into_bricks(model: VoxelModel) -> List[Brick]:
    even_cands = [(4, 2), (2, 4), (3, 2), (2, 3), (2, 2), (4, 1), (1, 4), (3, 1), (1, 3), (2, 1), (1, 2), (1, 1)]
    odd_cands = [(2, 4), (4, 2), (2, 3), (3, 2), (2, 2), (1, 4), (4, 1), (1, 3), (3, 1), (1, 2), (2, 1), (1, 1)]

    by_layer: Dict[int, List[Voxel]] = {}
    for v in model.voxels:
        by_layer.setdefault(v.y, []).append(v)

    bricks: List[Brick] = []
    prev_cells: Dict[Tuple[int, int], str] = {}
    counter = 0

    for y in sorted(by_layer.keys()):
        odd = y % 2 == 1
        cands = odd_cands if odd else even_cands
        cell_map = {(v.x, v.z): v for v in by_layer[y]}
        used: Set[Tuple[int, int]] = set()
        curr_cells: Dict[Tuple[int, int], str] = {}

        xs = sorted({v.x for v in by_layer[y]}, reverse=odd)
        zs = sorted({v.z for v in by_layer[y]})
        coords = [(x, z) for x in xs for z in zs] if odd else [(x, z) for z in zs for x in xs]

        for x, z in coords:
            if (x, z) in used or (x, z) not in cell_map:
                continue
            anchor = cell_map[(x, z)]
            best = (1, 1)
            best_score = -1.0
            for sx, sz in cands:
                ok = True
                under: Set[str] = set()
                for dz in range(sz):
                    for dx in range(sx):
                        k = (x + dx, z + dz)
                        nb = cell_map.get(k)
                        if k in used or nb is None or nb.color_id != anchor.color_id or nb.is_support != anchor.is_support:
                            ok = False
                            break
                        if k in prev_cells:
                            under.add(prev_cells[k])
                    if not ok:
                        break
                if not ok:
                    continue
                orient = 1.5 if ((odd and sz > sx) or (not odd and sx > sz)) else 0.0
                score = (sx * sz) * 3.0 + max(0, len(under) - 1) * 2.2 + orient
                if score > best_score:
                    best_score = score
                    best = (sx, sz)

            bid = f"b_{y}_{counter}"
            counter += 1
            b = Brick(bid, x, y, z, best[0], best[1], anchor.color_id, anchor.is_support)
            bricks.append(b)
            for dz in range(b.span_z):
                for dx in range(b.span_x):
                    used.add((x + dx, z + dz))
                    curr_cells[(x + dx, z + dz)] = bid
        prev_cells = curr_cells

    return bricks


def analyze_supports(model: VoxelModel, bricks: Sequence[Brick]) -> List[Brick]:
    occupied = {(v.x, v.y, v.z) for v in model.voxels}
    cell_to_brick: Dict[Tuple[int, int, int], Brick] = {}
    for b in bricks:
        for dz in range(b.span_z):
            for dx in range(b.span_x):
                cell_to_brick[(b.x + dx, b.y, b.z + dz)] = b

    grounded: Set[str] = set()
    queue = [b for b in bricks if b.y == 0]
    for b in queue:
        grounded.add(b.id)
    head = 0
    while head < len(queue):
        cur = queue[head]
        head += 1
        for dz in range(cur.span_z):
            for dx in range(cur.span_x):
                for ny in (cur.y + 1, cur.y - 1):
                    if ny < 0:
                        continue
                    nb = cell_to_brick.get((cur.x + dx, ny, cur.z + dz))
                    if nb and nb.id not in grounded:
                        grounded.add(nb.id)
                        queue.append(nb)

    unsupported: List[Brick] = []
    for b in bricks:
        if b.y == 0:
            continue
        sup_cells = sum(
            1 for dz in range(b.span_z) for dx in range(b.span_x) if (b.x + dx, b.y - 1, b.z + dz) in occupied
        )
        if b.id not in grounded or sup_cells == 0:
            unsupported.append(b)
    return unsupported


def add_auto_supports(model: VoxelModel, bricks: Sequence[Brick]) -> VoxelModel:
    unsupported = sorted(analyze_supports(model, bricks), key=lambda b: b.y)
    if not unsupported:
        return model
    occ: Dict[Tuple[int, int, int], Voxel] = {(v.x, v.y, v.z): v for v in model.voxels}
    for b in unsupported:
        ax = b.x + b.span_x // 2
        az = b.z + b.span_z // 2
        for sy in range(b.y - 1, -1, -1):
            if (ax, sy, az) in occ:
                break
            occ[(ax, sy, az)] = Voxel(ax, sy, az, "light_gray", is_support=True)
    return VoxelModel(model.width, model.height, model.depth, list(occ.values()), model.solid_voxel_count, model.is_hollow, model.style)


Tri = Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]


def _push_quad(tris: List[Tri], a, b, c, d) -> None:
    tris.append((a, b, c))
    tris.append((a, c, d))


def _push_box(tris: List[Tri], x0: float, y0: float, z0: float, x1: float, y1: float, z1: float) -> None:
    _push_quad(tris, (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0))
    _push_quad(tris, (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1))
    _push_quad(tris, (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1))
    _push_quad(tris, (x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1))
    _push_quad(tris, (x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1))
    _push_quad(tris, (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1))


def _push_cylinder(tris: List[Tri], cx: float, cy: float, z0: float, z1: float, r: float, segs: int = 12) -> None:
    top_c = (cx, cy, z1)
    for i in range(segs):
        a0 = (i / segs) * math.tau
        a1 = ((i + 1) / segs) * math.tau
        x0, y0 = cx + math.cos(a0) * r, cy + math.sin(a0) * r
        x1, y1 = cx + math.cos(a1) * r, cy + math.sin(a1) * r
        _push_quad(tris, (x0, y0, z0), (x1, y1, z0), (x1, y1, z1), (x0, y0, z1))
        tris.append((top_c, (x0, y0, z1), (x1, y1, z1)))


def encode_binary_stl(tris: Sequence[Tri], label: str = "Brick'kitchen STL") -> bytes:
    header = label.encode("utf-8")[:80].ljust(80, b"\x00")
    out = bytearray(header)
    out.extend(struct.pack("<I", len(tris)))
    for a, b, c in tris:
        ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
        vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
        nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        out.extend(struct.pack("<12fH", nx / ln, ny / ln, nz / ln, *a, *b, *c, 0))
    return bytes(out)


def generate_brick_plate_stl(
    bricks: Sequence[Brick], pitch_mm: float = 8.0, height_mm: float = 9.6, tolerance_mm: float = 0.15
) -> bytes:
    stud_r = max(1.2, pitch_mm * 0.30 - tolerance_mm * 0.5)
    stud_h = max(1.1, pitch_mm * 0.21)
    wall_t = max(1.2, pitch_mm * 0.18)
    ceil_t = max(1.2, height_mm * 0.16)
    gap = 2.6
    tris: List[Tri] = []
    cx = cy = row_d = 0.0
    max_row = 180.0

    for b in sorted(bricks, key=lambda item: -(item.span_x * item.span_z)):
        bw = b.span_x * pitch_mm - tolerance_mm * 2.0
        bd = b.span_z * pitch_mm - tolerance_mm * 2.0
        if cx > 0 and cx + bw > max_row:
            cx = 0.0
            cy += row_d + gap
            row_d = 0.0
        x0, y0, x1, y1 = cx, cy, cx + bw, cy + bd
        zi = height_mm - ceil_t
        if bw > wall_t * 2.5 and bd > wall_t * 2.5:
            _push_box(tris, x0, y0, zi, x1, y1, height_mm)
            _push_box(tris, x0, y0, 0.0, x1, y0 + wall_t, zi)
            _push_box(tris, x0, y1 - wall_t, 0.0, x1, y1, zi)
            _push_box(tris, x0, y0 + wall_t, 0.0, x0 + wall_t, y1 - wall_t, zi)
            _push_box(tris, x1 - wall_t, y0 + wall_t, 0.0, x1, y1 - wall_t, zi)
        else:
            _push_box(tris, x0, y0, 0.0, x1, y1, height_mm)
        for sx in range(b.span_x):
            for sz in range(b.span_z):
                _push_cylinder(tris, x0 + (sx + 0.5) * pitch_mm - tolerance_mm, y0 + (sz + 0.5) * pitch_mm - tolerance_mm, height_mm, height_mm + stud_h, stud_r)
        cx += bw + gap
        row_d = max(row_d, bd)
    return encode_binary_stl(tris, "Brick'kitchen Brick Plate")


def generate_monolithic_stl(model: VoxelModel, voxel_mm: float = 6.0) -> bytes:
    occ = {(v.x, v.y, v.z) for v in model.voxels}
    tris: List[Tri] = []
    s = voxel_mm
    for v in model.voxels:
        x0, x1 = v.x * s, (v.x + 1) * s
        y0, y1 = v.z * s, (v.z + 1) * s
        z0, z1 = v.y * s, (v.y + 1) * s
        if (v.x + 1, v.y, v.z) not in occ:
            _push_quad(tris, (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1))
        if (v.x - 1, v.y, v.z) not in occ:
            _push_quad(tris, (x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1))
        if (v.x, v.y, v.z + 1) not in occ:
            _push_quad(tris, (x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1))
        if (v.x, v.y, v.z - 1) not in occ:
            _push_quad(tris, (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1))
        if (v.x, v.y + 1, v.z) not in occ:
            _push_quad(tris, (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1))
        if (v.x, v.y - 1, v.z) not in occ:
            _push_quad(tris, (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0))
    return encode_binary_stl(tris, "Brick'kitchen Monolithic")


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
    overflow_axes: List[str] = field(default_factory=list)


def analyze_binary_stl(data: bytes, bed_w: float = 220.0, bed_d: float = 220.0, bed_h: float = 250.0) -> StlReport:
    if len(data) < 84:
        raise ValueError("Geçersiz STL verisi")
    count = struct.unpack_from("<I", data, 80)[0]
    min_x = min_y = min_z = float("inf")
    max_x = max_y = max_z = float("-inf")
    signed_vol = 0.0
    offset = 84
    for _ in range(count):
        vals = struct.unpack_from("<12fH", data, offset)
        offset += 50
        x0, y0, z0 = vals[3], vals[4], vals[5]
        x1, y1, z1 = vals[6], vals[7], vals[8]
        x2, y2, z2 = vals[9], vals[10], vals[11]
        min_x, max_x = min(min_x, x0, x1, x2), max(max_x, x0, x1, x2)
        min_y, max_y = min(min_y, y0, y1, y2), max(max_y, y0, y1, y2)
        min_z, max_z = min(min_z, z0, z1, z2), max(max_z, z0, z1, z2)
        cx = y1 * z2 - z1 * y2
        cy = z1 * x2 - x1 * z2
        cz = x1 * y2 - y1 * x2
        signed_vol += (x0 * cx + y0 * cy + z0 * cz) / 6.0

    w = max(0.0, max_x - min_x)
    d = max(0.0, max_y - min_y)
    h = max(0.0, max_z - min_z)
    vol_cm3 = abs(signed_vol) / 1000.0
    grams = max(0.5, vol_cm3 * 1.24 * 0.48)
    mins = max(5, round(vol_cm3 * 4.2 + h * 0.45))
    overflow = [ax for ax, val, lim in (("X", w, bed_w), ("Y", d, bed_d), ("Z", h, bed_h)) if val > lim]
    return StlReport(count, w, d, h, vol_cm3, grams, mins, len(overflow) == 0, overflow)
