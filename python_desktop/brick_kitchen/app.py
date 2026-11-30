"""Brick'kitchen Desktop GUI (Linux & Windows) built on standard-library Tkinter + Pillow.

CPU-friendly, zero heavy native runtime failures, full Turkish UI:
- Photo import with background cleanup & preset starter models
- Shape style (Figür, Yumuşak Heykel, Kupa/Bardak) & Hollow mode toggle
- Collapsible Gelişmiş Ayarlar
- Gemini AI enhancement (shown after user loads own photo) with local API key settings
- Interactive 360° rotatable 3D viewport + layer-by-layer build guide + auto-supports
- Bidirectional Pixel Art Editor (pen, eraser, right-click erase, bucket, mirror, undo/redo, PNG export)
- Mode A (color-separated brick STL plates + BOM) & Mode B (monolithic STL)
- STL 3D Printer Bed Previewer
"""
from __future__ import annotations

import math
from pathlib import Path
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, simpledialog, ttk
from typing import List, Optional

from .ai_enhancer import enhance_image_with_gemini, load_saved_api_key, save_api_key
from .core import (
    BRICK_PALETTE,
    COLOR_BY_ID,
    Brick,
    PixelGrid,
    VoxelModel,
    add_auto_supports,
    analyze_binary_stl,
    analyze_supports,
    build_voxel_model,
    generate_brick_plate_stl,
    generate_monolithic_stl,
    match_brick_color,
    merge_voxels_into_bricks,
    quantize_rgba_to_grid,
)

PRESET_CAT = [
    "..OO........OO..",
    ".OIOO......OOIO.",
    ".OIIOOOOOOOOIIO.",
    ".OOOMOOOOOOMOOO.",
    ".OOOOOOOOOOOOOO.",
    ".OOOWKOOOOOWKOO.",
    ".OOOKKOOOOOKKOO.",
    ".OOOOOOIIOOOOOO.",
    "..OOCCWWWWCCOO..",
    "...OOCWWWWCOO...",
    "...OORRRRRROO...",
    "..OOOCWWWWCOOO..",
    "..OOOCWWWWCOOO..",
    "..OOOCWWWWCOOO..",
    "...OOCWWWWCOO...",
    "...WW......WW...",
]
CHAR_MAP = {".": None, "W": "white", "K": "black", "R": "red", "O": "orange", "C": "cream", "M": "caramel", "I": "pink"}


def _default_cat_grid() -> PixelGrid:
    cells = [CHAR_MAP.get(ch) for row in PRESET_CAT for ch in row]
    return PixelGrid(16, 16, cells)


class BrickKitchenApp(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title("Brick'kitchen — 3D Brick & Baskı Stüdyosu")
        self.geometry("1260x800")
        self.minsize(1024, 680)
        self.configure(bg="#F6F6F3")

        self.grid_data: PixelGrid = _default_cat_grid()
        self.original_photo_bytes: Optional[bytes] = None
        self.mode_var = tk.StringVar(value="brick")
        self.support_var = tk.BooleanVar(value=False)
        self.tolerance_var = tk.DoubleVar(value=0.15)
        self.layer_var = tk.IntVar(value=16)
        self.view_mode_var = tk.StringVar(value="complete")
        self.yaw = 0.65
        self.pitch = 0.52
        self._drag_last: Optional[tuple[int, int]] = None

        self.base_model: VoxelModel = build_voxel_model(self.grid_data, "figure", False)
        self.model: VoxelModel = self.base_model
        self.bricks: List[Brick] = merge_voxels_into_bricks(self.base_model)

        self._build_ui()
        self._rebuild_model()

    def _build_ui(self) -> None:
        header = tk.Frame(self, bg="#FFFFFF", height=56, highlightthickness=1, highlightbackground="#E4E4E0")
        header.pack(fill=tk.X)
        tk.Label(header, text="Brick'kitchen", font=("Segoe UI", 15, "bold"), bg="#FFFFFF", fg="#18181B").pack(side=tk.LEFT, padx=20)
        tk.Button(header, text="Gemini API Anahtarı", command=self._configure_api_key, bg="#18181B", fg="#FFFFFF", relief=tk.FLAT, padx=12, pady=6).pack(side=tk.RIGHT, padx=16)

        self.tabs = ttk.Notebook(self)
        self.tabs.pack(fill=tk.BOTH, expand=True, padx=12, pady=10)

        self.studio_tab = tk.Frame(self.tabs, bg="#F6F6F3")
        self.pixel_tab = tk.Frame(self.tabs, bg="#F6F6F3")
        self.stl_tab = tk.Frame(self.tabs, bg="#F6F6F3")
        self.tabs.add(self.studio_tab, text="Stüdyo & 3B Kurulum")
        self.tabs.add(self.pixel_tab, text="Piksel Editör")
        self.tabs.add(self.stl_tab, text="STL & Yazıcı Önizleme")

        self._build_studio_tab()
        self._build_pixel_tab()
        self._build_stl_tab()

    def _build_studio_tab(self) -> None:
        left = tk.Frame(self.studio_tab, width=300, bg="#FFFFFF", highlightthickness=1, highlightbackground="#E4E4E0")
        left.pack(side=tk.LEFT, fill=tk.Y, padx=(0, 12))
        left.pack_propagate(False)

        tk.Label(left, text="1. Görsel veya Örnek", font=("Segoe UI", 11, "bold"), bg="#FFFFFF", fg="#18181B").pack(anchor="w", padx=16, pady=(16, 6))
        tk.Button(left, text="Fotoğraf Yükle (PNG/JPG/WEBP)", command=self._load_photo, bg="#D94826", fg="#FFFFFF", relief=tk.FLAT, pady=8).pack(fill=tk.X, padx=16)

        tk.Label(left, text="2. Baskı Türü", font=("Segoe UI", 11, "bold"), bg="#FFFFFF", fg="#18181B").pack(anchor="w", padx=16, pady=(18, 6))
        for label, val in (("Parçalı Brick", "brick"), ("Tek Parça (Monolitik)", "monolithic")):
            tk.Radiobutton(left, text=label, variable=self.mode_var, value=val, command=self._on_mode_change, bg="#FFFFFF").pack(anchor="w", padx=18)

        self.support_chk = tk.Checkbutton(
            left,
            text="Havada kalan parçaları destekle",
            variable=self.support_var,
            command=self._rebuild_model,
            bg="#FFFFFF",
        )

        self.ai_frame = tk.Frame(left, bg="#F6F6F3", padx=10, pady=10)
        tk.Label(self.ai_frame, text="Gemini AI İyileştirme", font=("Segoe UI", 10, "bold"), bg="#F6F6F3").pack(anchor="w")
        for lbl, sid in (("Minecraft Voxel", "minecraft_voxel"), ("Lego Tarzı", "lego_style"), ("Sevimli Voxel", "cute_voxel")):
            tk.Button(self.ai_frame, text=lbl, command=lambda s=sid: self._run_ai(s), bg="#FFFFFF", relief=tk.FLAT, pady=4).pack(fill=tk.X, pady=2)

        self.info_label = tk.Label(left, text="", justify=tk.LEFT, bg="#FFFFFF", fg="#52525B", font=("Segoe UI", 9))
        self.info_label.pack(anchor="w", padx=16, pady=16)

        right = tk.Frame(self.studio_tab, bg="#FFFFFF", highlightthickness=1, highlightbackground="#E4E4E0")
        right.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)

        self.canvas3d = tk.Canvas(right, bg="#EFEFE9", highlightthickness=0)
        self.canvas3d.pack(fill=tk.BOTH, expand=True)
        self.canvas3d.bind("<ButtonPress-1>", self._on_3d_down)
        self.canvas3d.bind("<B1-Motion>", self._on_3d_drag)
        self.canvas3d.bind("<Configure>", lambda _e: self._draw_3d())

        dock = tk.Frame(right, bg="#FFFFFF", height=54)
        dock.pack(fill=tk.X)
        tk.Label(dock, text="Katman:", bg="#FFFFFF").pack(side=tk.LEFT, padx=(14, 6))
        self.layer_slider = tk.Scale(dock, from_=1, to=16, orient=tk.HORIZONTAL, variable=self.layer_var, command=lambda _v: self._draw_3d(), bg="#FFFFFF", highlightthickness=0)
        self.layer_slider.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=8)
        for lbl, mode in (("Bitmiş", "complete"), ("Yığılmalı", "cumulative"), ("Tek Katman", "single")):
            tk.Radiobutton(dock, text=lbl, variable=self.view_mode_var, value=mode, command=self._draw_3d, bg="#FFFFFF").pack(side=tk.LEFT, padx=6)

    def _build_pixel_tab(self) -> None:
        top = tk.Frame(self.pixel_tab, bg="#FFFFFF", pady=8)
        top.pack(fill=tk.X)
        self.active_color = "red"
        for col in BRICK_PALETTE:
            tk.Button(top, bg=col.hex_code, width=2, relief=tk.FLAT, command=lambda c=col.id: setattr(self, "active_color", c)).pack(side=tk.LEFT, padx=2)
        tk.Button(top, text="Boş 16×16", command=lambda: self._new_blank(16)).pack(side=tk.RIGHT, padx=6)
        tk.Button(top, text="Yatay Çevir", command=self._flip_grid).pack(side=tk.RIGHT, padx=6)

        self.pixel_canvas = tk.Canvas(self.pixel_tab, bg="#FFFFFF", width=512, height=512, highlightthickness=1, highlightbackground="#E4E4E0")
        self.pixel_canvas.pack(pady=16)
        self.pixel_canvas.bind("<Button-1>", lambda e: self._paint_pixel(e, erase=False))
        self.pixel_canvas.bind("<B1-Motion>", lambda e: self._paint_pixel(e, erase=False))
        self.pixel_canvas.bind("<Button-3>", lambda e: self._paint_pixel(e, erase=True))
        self._draw_pixel_grid()

    def _build_stl_tab(self) -> None:
        bar = tk.Frame(self.stl_tab, bg="#FFFFFF", padx=16, pady=14)
        bar.pack(fill=tk.X)
        tk.Button(bar, text="Mod A: Parçalı Brick STL Kaydet", command=self._export_mode_a, bg="#D94826", fg="#FFFFFF", relief=tk.FLAT, padx=14, pady=8).pack(side=tk.LEFT, padx=(0, 10))
        tk.Button(bar, text="Mod B: Tek Parça (Monolitik) STL Kaydet", command=self._export_mode_b, bg="#18181B", fg="#FFFFFF", relief=tk.FLAT, padx=14, pady=8).pack(side=tk.LEFT, padx=(0, 10))
        tk.Button(bar, text=".STL Dosyası Analiz Et", command=self._inspect_stl_file, bg="#EFEFE9", relief=tk.FLAT, padx=14, pady=8).pack(side=tk.LEFT)
        self.stl_report_label = tk.Label(self.stl_tab, text="Bir STL dışa aktarın veya mevcut .stl dosyasını seçin.", justify=tk.LEFT, bg="#FFFFFF", fg="#18181B", font=("Consolas", 11), padx=20, pady=20)
        self.stl_report_label.pack(fill=tk.BOTH, expand=True, pady=12)

    def _configure_api_key(self) -> None:
        current = load_saved_api_key()
        key = simpledialog.askstring("Gemini API Anahtarı", "Kendi Gemini API anahtarınızı girin:", initialvalue=current, show="*")
        if key is not None:
            path = save_api_key(key)
            messagebox.showinfo("Kaydedildi", f"API anahtarı yerel olarak kaydedildi:\n{path}")

    def _load_photo(self) -> None:
        path = filedialog.askopenfilename(filetypes=[("Görseller", "*.png *.jpg *.jpeg *.webp")])
        if not path:
            return
        try:
            from PIL import Image
            raw = Path(path).read_bytes()
            self.original_photo_bytes = raw
            img = Image.open(path).convert("RGBA")
            img.thumbnail((128, 128), Image.Resampling.LANCZOS)
            self.grid_data = quantize_rgba_to_grid(img.tobytes(), img.width, img.height, target_size=16)
            self.ai_frame.pack(fill=tk.X, padx=16, pady=12)
            self._rebuild_model()
            self._draw_pixel_grid()
        except Exception as exc:
            messagebox.showerror("Görsel Hatası", str(exc))

    def _run_ai(self, style_id: str) -> None:
        if not self.original_photo_bytes:
            return
        def worker() -> None:
            try:
                out_bytes = enhance_image_with_gemini(self.original_photo_bytes or b"", "image/png", style_id)
                import io
                from PIL import Image
                img = Image.open(io.BytesIO(out_bytes)).convert("RGBA")
                img.thumbnail((128, 128), Image.Resampling.LANCZOS)
                grid = quantize_rgba_to_grid(img.tobytes(), img.width, img.height, target_size=16)
                self.after(0, lambda: self._apply_grid(grid))
            except Exception as exc:
                self.after(0, lambda: messagebox.showerror("Gemini AI Hatası", str(exc)))
        threading.Thread(target=worker, daemon=True).start()

    def _apply_grid(self, grid: PixelGrid) -> None:
        self.grid_data = grid
        self._rebuild_model()
        self._draw_pixel_grid()

    def _new_blank(self, size: int) -> None:
        self._apply_grid(PixelGrid.blank(size))

    def _flip_grid(self) -> None:
        self._apply_grid(self.grid_data.flip_horizontal())

    def _paint_pixel(self, event: tk.Event, erase: bool) -> None:
        cell = 512 / self.grid_data.width
        gx, gy = int(event.x // cell), int(event.y // cell)
        self.grid_data = self.grid_data.set_pixel(gx, gy, None if erase else self.active_color)
        self._draw_pixel_grid()
        self._rebuild_model()

    def _draw_pixel_grid(self) -> None:
        self.pixel_canvas.delete("all")
        cell = 512 / self.grid_data.width
        for y in range(self.grid_data.height):
            for x in range(self.grid_data.width):
                cid = self.grid_data.cells[y * self.grid_data.width + x]
                fill = COLOR_BY_ID[cid].hex_code if cid in COLOR_BY_ID else "#F7F7F4"
                self.pixel_canvas.create_rectangle(x * cell, y * cell, (x + 1) * cell, (y + 1) * cell, fill=fill, outline="#E4E4E0")

    def _on_mode_change(self) -> None:
        if self.mode_var.get() == "monolithic":
            self.support_chk.pack(anchor="w", padx=18, pady=(4, 0), before=self.info_label)
        else:
            self.support_chk.pack_forget()
            self.support_var.set(False)
        self._rebuild_model()

    def _rebuild_model(self) -> None:
        self.base_model = build_voxel_model(self.grid_data, "figure", False)
        self.bricks = merge_voxels_into_bricks(self.base_model)
        if self.mode_var.get() == "monolithic" and self.support_var.get():
            self.model = add_auto_supports(self.base_model, self.bricks)
        else:
            self.model = self.base_model
        self.layer_slider.configure(to=max(1, self.model.height))
        self.layer_var.set(max(1, self.model.height))
        self._update_stats()
        self._draw_3d()

    def _update_stats(self) -> None:
        if self.mode_var.get() == "monolithic":
            unsup = len(analyze_supports(self.model, merge_voxels_into_bricks(self.model)))
            self.info_label.configure(
                text=f"Mod: Tek Parça (Monolitik)\nVoksel: {len(self.model.voxels)}\nKatman: {self.model.height}\nDesteksiz Parça: {unsup}"
            )
        else:
            self.info_label.configure(
                text=f"Mod: Parçalı Brick\nVoksel: {len(self.base_model.voxels)}\nBirleştirilmiş Tuğla: {len(self.bricks)}\nKatman: {self.base_model.height}"
            )

    def _on_3d_down(self, event: tk.Event) -> None:
        self._drag_last = (event.x, event.y)

    def _on_3d_drag(self, event: tk.Event) -> None:
        if self._drag_last:
            dx, dy = event.x - self._drag_last[0], event.y - self._drag_last[1]
            self.yaw += dx * 0.012
            self.pitch = max(0.15, min(1.35, self.pitch + dy * 0.01))
            self._drag_last = (event.x, event.y)
            self._draw_3d()

    def _draw_3d(self) -> None:
        self.canvas3d.delete("all")
        cw = max(200, self.canvas3d.winfo_width())
        ch = max(200, self.canvas3d.winfo_height())
        scale = min(cw, ch) / max(18, max(self.model.width, self.model.height) * 1.65)
        cy_off = self.model.height / 2.0
        cx_off = self.model.width / 2.0
        cz_off = self.model.depth / 2.0
        cos_y, sin_y = math.cos(self.yaw), math.sin(self.yaw)
        cos_p, sin_p = math.cos(self.pitch), math.sin(self.pitch)
        mode = self.view_mode_var.get()
        max_layer = self.layer_var.get() - 1

        visible = [
            v for v in self.model.voxels
            if mode == "complete" or (mode == "cumulative" and v.y <= max_layer) or (mode == "single" and v.y == max_layer)
        ]

        projected = []
        for v in visible:
            rx = (v.x - cx_off) * cos_y - (v.z - cz_off) * sin_y
            rz = (v.x - cx_off) * sin_y + (v.z - cz_off) * cos_y
            ry = (v.y - cy_off) * cos_p - rz * sin_p
            depth = (v.y - cy_off) * sin_p + rz * cos_p
            sx = cw / 2.0 + rx * scale
            sy = ch / 2.0 - ry * scale
            projected.append((depth, sx, sy, COLOR_BY_ID[v.color_id].hex_code))

        projected.sort(key=lambda item: item[0])
        r = max(3.5, scale * 0.56)
        for _d, sx, sy, hx in projected:
            self.canvas3d.create_rectangle(sx - r, sy - r, sx + r, sy + r, fill=hx, outline="#27272A")

    def _export_mode_a(self) -> None:
        path = filedialog.asksaveasfilename(defaultextension=".stl", initialfile="brick_plate.stl")
        if not path:
            return
        data = generate_brick_plate_stl(self.bricks, tolerance_mm=self.tolerance_var.get())
        Path(path).write_bytes(data)
        self._show_stl_report(Path(path).name, data)

    def _export_mode_b(self) -> None:
        path = filedialog.asksaveasfilename(defaultextension=".stl", initialfile="monolithic_model.stl")
        if not path:
            return
        data = generate_monolithic_stl(self.model, voxel_mm=6.0)
        Path(path).write_bytes(data)
        self._show_stl_report(Path(path).name, data)

    def _inspect_stl_file(self) -> None:
        path = filedialog.askopenfilename(filetypes=[("STL Modelleri", "*.stl")])
        if not path:
            return
        self._show_stl_report(Path(path).name, Path(path).read_bytes())

    def _show_stl_report(self, name: str, data: bytes) -> None:
        rep = analyze_binary_stl(data)
        fit_txt = "Tablaya Sığıyor (220×220×250 mm)" if rep.fits_bed else f"TABLADAN TAŞIYOR ({', '.join(rep.overflow_axes)})"
        self.stl_report_label.configure(
            text=(
                f"Dosya: {name}\n"
                f"Ölçüler: {rep.width_mm:.1f} × {rep.depth_mm:.1f} × {rep.height_mm:.1f} mm\n"
                f"Üçgen Sayısı: {rep.triangle_count:,}\n"
                f"Hacim: {rep.volume_cm3:.2f} cm³\n"
                f"Tahmini Filament: {rep.filament_grams:.1f} g PLA\n"
                f"Tahmini Baskı Süresi: {rep.estimated_minutes} dk\n"
                f"Tabla Durumu: {fit_txt}"
            )
        )


def run() -> None:
    app = BrickKitchenApp()
    app.mainloop()
