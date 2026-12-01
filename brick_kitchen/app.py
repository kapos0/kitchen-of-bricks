"""Brick'kitchen Desktop GUI (Linux & Windows) built on standard-library Tkinter + Pillow.

100% local, account-free, CPU-friendly Turkish desktop application:
- Dual-pipeline photo/PNG importer (auto-detects Illustration/PNG vs Real Photo)
- Aspect-preserving grids (16/24/32) + interactive Crop dialog
- Optional local Gemini AI enhancement (with 3-view Turnaround Visual Hull 3D reconstruction)
- Shaded 3D isometric/perspective brick & stud viewport + layer-by-layer build guide
- Bidirectional 32-color Pixel Art Editor (pen, eraser, right-click erase, bucket, eyedropper, mirror, undo/redo, PNG export)
- Mode A (per-color brick STL plates + CSV BOM) & Mode B (monolithic STL with optional overhang support)
- Interactive 3D STL Printer Bed Previewer
"""
from __future__ import annotations

import io
import math
from pathlib import Path
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, simpledialog, ttk
from typing import Dict, List, Optional, Tuple

from .ai_enhancer import (
    AI_STYLES,
    enhance_image_with_gemini,
    load_saved_api_key,
    save_api_key,
)
from .core import (
    BRICK_PALETTE,
    COLOR_BY_ID,
    PRINTER_BEDS,
    Brick,
    PixelGrid,
    StlReport,
    VoxelModel,
    add_auto_supports,
    analyze_binary_stl,
    analyze_supports,
    build_bom,
    build_voxel_model,
    build_voxel_model_from_turnaround,
    detect_source_mode,
    export_bom_csv,
    generate_brick_plate_stl,
    generate_monolithic_stl,
    merge_voxels_into_bricks,
    quantize_rgba_to_grid,
    split_turnaround_rgba,
    suggest_voxel_profile,
)
from .presets import PRESET_MODELS, PresetModel


def _shade_hex(hex_code: str, factor: float) -> str:
    h = hex_code.lstrip("#")
    r = max(0, min(255, int(int(h[0:2], 16) * factor)))
    g = max(0, min(255, int(int(h[2:4], 16) * factor)))
    b = max(0, min(255, int(int(h[4:6], 16) * factor)))
    return f"#{r:02x}{g:02x}{b:02x}"


def _edge_hex(hex_code: str) -> str:
    """Subtle brick seam color: slightly darker for bright bricks, slightly lifted for very dark bricks."""
    h = hex_code.lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    if luma < 68:
        return f"#{min(255, r + 22):02x}{min(255, g + 22):02x}{min(255, b + 22):02x}"
    return _shade_hex(hex_code, 0.84)


def _format_duration(minutes: int) -> str:
    h, m = divmod(minutes, 60)
    return f"{m} dk" if h == 0 else f"{h} sa {m} dk"


class CropDialog(tk.Toplevel):
    """Interactive drag-to-crop modal for framing any part of an uploaded photo."""

    def __init__(self, master: tk.Misc, image_bytes: bytes, current_box: Optional[Tuple[float, float, float, float]]) -> None:
        super().__init__(master)
        self.title("Görseli Kırp — Odak Alanını Seçin")
        self.configure(bg="#F6F6F3")
        self.resizable(False, False)
        self.result_box: Optional[Tuple[float, float, float, float]] = current_box
        self.confirmed = False

        from PIL import Image, ImageTk

        raw_img = Image.open(io.BytesIO(image_bytes)).convert("RGBA")
        max_side = 520
        scale = min(1.0, max_side / max(1, raw_img.width, raw_img.height))
        disp_w = max(80, int(raw_img.width * scale))
        disp_h = max(80, int(raw_img.height * scale))
        self.disp_w, self.disp_h = disp_w, disp_h
        self._photo_img = ImageTk.PhotoImage(raw_img.resize((disp_w, disp_h), Image.Resampling.LANCZOS))

        tk.Label(
            self,
            text="Fareyle sürükleyerek modele dönüştürmek istediğiniz alanı seçin.",
            bg="#F6F6F3",
            fg="#18181B",
            font=("Segoe UI", 10),
        ).pack(padx=14, pady=(12, 6))

        self.canvas = tk.Canvas(self, width=disp_w, height=disp_h, bg="#E4E4E0", highlightthickness=1, highlightbackground="#D4D4CE", cursor="crosshair")
        self.canvas.pack(padx=14, pady=4)
        self.canvas.create_image(0, 0, anchor="nw", image=self._photo_img)

        self._rect_id: Optional[int] = None
        self._start: Optional[Tuple[int, int]] = None
        if current_box:
            x0, y0, x1, y1 = current_box
            self._rect_id = self.canvas.create_rectangle(
                x0 * disp_w, y0 * disp_h, x1 * disp_w, y1 * disp_h, outline="#D94826", width=2
            )

        self.canvas.bind("<ButtonPress-1>", self._on_down)
        self.canvas.bind("<B1-Motion>", self._on_drag)
        self.canvas.bind("<ButtonRelease-1>", self._on_up)

        btn_row = tk.Frame(self, bg="#F6F6F3")
        btn_row.pack(fill=tk.X, padx=14, pady=12)
        tk.Button(btn_row, text="Kırpmayı Sıfırla", command=self._reset_crop, bg="#FFFFFF", relief=tk.FLAT, padx=12, pady=6).pack(side=tk.LEFT)
        tk.Button(btn_row, text="İptal", command=self.destroy, bg="#E4E4E0", relief=tk.FLAT, padx=12, pady=6).pack(side=tk.RIGHT, padx=(8, 0))
        tk.Button(btn_row, text="Uygula", command=self._apply, bg="#D94826", fg="#FFFFFF", relief=tk.FLAT, padx=16, pady=6).pack(side=tk.RIGHT)

        self.transient(master)
        self.grab_set()

    def _on_down(self, event: tk.Event) -> None:
        x = max(0, min(self.disp_w, event.x))
        y = max(0, min(self.disp_h, event.y))
        self._start = (x, y)
        if self._rect_id is not None:
            self.canvas.delete(self._rect_id)
        self._rect_id = self.canvas.create_rectangle(x, y, x, y, outline="#D94826", width=2)

    def _on_drag(self, event: tk.Event) -> None:
        if not self._start or self._rect_id is None:
            return
        x = max(0, min(self.disp_w, event.x))
        y = max(0, min(self.disp_h, event.y))
        self.canvas.coords(self._rect_id, self._start[0], self._start[1], x, y)

    def _on_up(self, event: tk.Event) -> None:
        if not self._start:
            return
        x = max(0, min(self.disp_w, event.x))
        y = max(0, min(self.disp_h, event.y))
        x0, x1 = sorted((self._start[0], x))
        y0, y1 = sorted((self._start[1], y))
        if (x1 - x0) >= 12 and (y1 - y0) >= 12:
            self.result_box = (x0 / self.disp_w, y0 / self.disp_h, x1 / self.disp_w, y1 / self.disp_h)

    def _reset_crop(self) -> None:
        self.result_box = None
        self.confirmed = True
        self.destroy()

    def _apply(self) -> None:
        self.confirmed = True
        self.destroy()


class BrickKitchenApp(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title("Brick'kitchen — Yerel 3D Brick & Baskı Stüdyosu")
        self.geometry("1340x840")
        self.minsize(1060, 700)
        self.configure(bg="#F6F6F3")

        # Model & Photo State
        initial = PRESET_MODELS[0]
        self.grid_data: PixelGrid = initial.grid.copy()
        self.turnaround_views: Optional[Tuple[PixelGrid, PixelGrid, Optional[PixelGrid]]] = None
        self.history: List[PixelGrid] = []
        self.future: List[PixelGrid] = []

        self.original_photo_bytes: Optional[bytes] = None
        self.original_photo_mime: str = "image/png"
        self.ai_photo_bytes: Optional[bytes] = None
        self.ai_style_used: Optional[str] = None
        self.using_ai_photo: bool = False
        self.crop_box: Optional[Tuple[float, float, float, float]] = None
        self._ai_cancel_event: Optional[threading.Event] = None

        # Studio Control Variables
        self.size_var = tk.IntVar(value=16)
        self.mode_var = tk.StringVar(value="brick")  # "brick" | "monolithic"
        self.support_var = tk.BooleanVar(value=False)
        self.source_mode_var = tk.StringVar(value="auto")  # "auto" | "illustration" | "photo"
        self.profile_var = tk.StringVar(value="sculpted")  # "flat" | "blocky" | "sculpted"
        self.preserve_aspect_var = tk.BooleanVar(value=True)
        self.remove_bg_var = tk.BooleanVar(value=True)
        self.bg_tol_var = tk.DoubleVar(value=22.0)
        self.max_colors_var = tk.IntVar(value=12)
        self.tolerance_var = tk.DoubleVar(value=0.15)
        self.voxel_mm_var = tk.DoubleVar(value=6.0)
        self.advanced_open = False
        self._size_btns: Dict[int, tk.Button] = {}
        self._profile_btns: Dict[str, tk.Button] = {}

        # 3D Viewport Camera & Build Guide State (hero 3/4 front angle)
        self.layer_var = tk.IntVar(value=16)
        self.view_mode_var = tk.StringVar(value="complete")
        self.yaw = 0.34
        self.pitch = 0.28
        self.zoom = 1.0
        self._drag_last: Optional[Tuple[int, int]] = None

        # Pixel Editor State
        self.active_color = "orange"
        self.pixel_tool = tk.StringVar(value="pen")  # pen | eraser | bucket | eyedropper
        self.mirror_var = tk.BooleanVar(value=False)
        self.show_grid_var = tk.BooleanVar(value=True)

        # STL Preview State
        self.stl_bed_var = tk.StringVar(value=PRINTER_BEDS[1][0])
        self.current_stl_bytes: Optional[bytes] = None
        self.current_stl_name: str = ""
        self.current_stl_report: Optional[StlReport] = None
        self.stl_yaw = 0.68
        self.stl_pitch = 0.48
        self._stl_drag_last: Optional[Tuple[int, int]] = None

        self.base_model: VoxelModel = build_voxel_model(self.grid_data, profile="sculpted")
        self.model: VoxelModel = self.base_model
        self.bricks: List[Brick] = merge_voxels_into_bricks(self.base_model)

        self._build_ui()
        self._rebuild_model()

    # ------------------------------------------------------------------
    # UI Construction
    # ------------------------------------------------------------------

    def _build_ui(self) -> None:
        style = ttk.Style()
        try:
            style.theme_use("clam")
        except tk.TclError:
            pass
        style.configure("TNotebook", background="#F6F6F3", borderwidth=0)
        style.configure("TNotebook.Tab", padding=(16, 8), font=("Segoe UI", 10, "bold"))

        # Top Brand & Action Bar
        header = tk.Frame(self, bg="#FFFFFF", height=54, highlightthickness=1, highlightbackground="#E4E4E0")
        header.pack(fill=tk.X)
        header.pack_propagate(False)
        tk.Label(
            header, text="Brick'kitchen", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 15, "bold")
        ).pack(side=tk.LEFT, padx=(18, 8))
        tk.Label(
            header,
            text="Yerel 3D Brick & Baskı Stüdyosu (Hesapsız · Çevrimdışı)",
            bg="#FFFFFF",
            fg="#71717A",
            font=("Segoe UI", 9),
        ).pack(side=tk.LEFT)

        tk.Button(
            header,
            text="Gemini API Anahtarı",
            command=self._configure_api_key,
            bg="#18181B",
            fg="#FFFFFF",
            activebackground="#27272A",
            activeforeground="#FFFFFF",
            relief=tk.FLAT,
            padx=12,
            pady=6,
            cursor="hand2",
        ).pack(side=tk.RIGHT, padx=16, pady=10)

        self.notebook = ttk.Notebook(self)
        self.notebook.pack(fill=tk.BOTH, expand=True, padx=12, pady=10)

        self.studio_tab = tk.Frame(self.notebook, bg="#F6F6F3")
        self.pixel_tab = tk.Frame(self.notebook, bg="#F6F6F3")
        self.export_tab = tk.Frame(self.notebook, bg="#F6F6F3")
        self.stl_tab = tk.Frame(self.notebook, bg="#F6F6F3")

        self.notebook.add(self.studio_tab, text="  Stüdyo  ")
        self.notebook.add(self.pixel_tab, text="  Piksel Editör  ")
        self.notebook.add(self.export_tab, text="  Baskı & STL  ")
        self.notebook.add(self.stl_tab, text="  Yazıcı Önizleme  ")

        self._build_studio_tab()
        self._build_pixel_tab()
        self._build_export_tab()
        self._build_stl_tab()

    def _build_studio_tab(self) -> None:
        # Scrollable left sidebar so all controls fit cleanly on any screen height
        left_shell = tk.Frame(self.studio_tab, bg="#FFFFFF", width=336, highlightthickness=1, highlightbackground="#E4E4E0")
        left_shell.pack(side=tk.LEFT, fill=tk.Y, padx=(0, 12))
        left_shell.pack_propagate(False)

        left_canvas = tk.Canvas(left_shell, bg="#FFFFFF", highlightthickness=0)
        left_scroll = ttk.Scrollbar(left_shell, orient=tk.VERTICAL, command=left_canvas.yview)
        left = tk.Frame(left_canvas, bg="#FFFFFF")
        left.bind("<Configure>", lambda _e: left_canvas.configure(scrollregion=left_canvas.bbox("all")))
        left_canvas.create_window((0, 0), window=left, anchor="nw", width=318)
        left_canvas.configure(yscrollcommand=left_scroll.set)
        left_canvas.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        left_scroll.pack(side=tk.RIGHT, fill=tk.Y)

        def _scroll_sidebar(delta_units: int) -> None:
            left_canvas.yview_scroll(delta_units, "units")

        def _bind_sidebar_wheel(_e: tk.Event) -> None:
            left_canvas.bind_all("<MouseWheel>", lambda ev: _scroll_sidebar(-1 if ev.delta > 0 else 1))
            left_canvas.bind_all("<Button-4>", lambda _ev: _scroll_sidebar(-1))
            left_canvas.bind_all("<Button-5>", lambda _ev: _scroll_sidebar(1))

        def _unbind_sidebar_wheel(_e: tk.Event) -> None:
            left_canvas.unbind_all("<MouseWheel>")
            left_canvas.unbind_all("<Button-4>")
            left_canvas.unbind_all("<Button-5>")

        left_shell.bind("<Enter>", _bind_sidebar_wheel)
        left_shell.bind("<Leave>", _unbind_sidebar_wheel)

        # 1. Image Upload & Presets
        tk.Label(left, text="1. Görsel Yükle veya Örnek Seç", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 11, "bold")).pack(anchor="w", padx=14, pady=(14, 4))
        tk.Label(
            left,
            text="Fotoğraflar ve şeffaf PNG çizimler otomatik algılanır, en-boy oranı korunur.",
            bg="#FFFFFF",
            fg="#57534E",
            font=("Segoe UI", 8),
            wraplength=290,
            justify=tk.LEFT,
        ).pack(anchor="w", padx=14, pady=(0, 8))

        upload_row = tk.Frame(left, bg="#FFFFFF")
        upload_row.pack(fill=tk.X, padx=14)
        tk.Button(
            upload_row,
            text="Fotoğraf / PNG Yükle",
            command=self._load_photo,
            bg="#D94826",
            fg="#FFFFFF",
            activebackground="#B93B1E",
            activeforeground="#FFFFFF",
            relief=tk.FLAT,
            pady=8,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2",
        ).pack(side=tk.LEFT, fill=tk.X, expand=True)

        self.crop_btn = tk.Button(
            upload_row,
            text="Kırp",
            command=self._open_crop_dialog,
            bg="#EFEFE9",
            fg="#18181B",
            relief=tk.FLAT,
            padx=10,
            pady=8,
            state=tk.DISABLED,
            cursor="hand2",
        )
        self.crop_btn.pack(side=tk.LEFT, padx=(6, 0))

        # Preset grid (2x2)
        presets_box = tk.Frame(left, bg="#FFFFFF")
        presets_box.pack(fill=tk.X, padx=14, pady=(10, 6))
        for idx, preset in enumerate(PRESET_MODELS):
            r, c = divmod(idx, 2)
            btn = tk.Button(
                presets_box,
                text=f"{preset.name}\n{preset.subtitle}",
                command=lambda p=preset: self._select_preset(p),
                bg="#F8F8F5",
                fg="#18181B",
                activebackground="#EFEFE9",
                relief=tk.FLAT,
                highlightthickness=1,
                highlightbackground="#E4E4E0",
                justify=tk.LEFT,
                anchor="w",
                padx=8,
                pady=6,
                font=("Segoe UI", 8),
                cursor="hand2",
            )
            btn.grid(row=r, column=c, sticky="ew", padx=(0 if c == 0 else 4, 0), pady=3)
        presets_box.columnconfigure(0, weight=1)
        presets_box.columnconfigure(1, weight=1)

        # AI Enhancement Section (hidden until user uploads own photo)
        self.ai_frame = tk.Frame(left, bg="#F6F6F3", padx=10, pady=10, highlightthickness=1, highlightbackground="#E4E4E0")
        tk.Label(self.ai_frame, text="Gemini AI Görsel İyileştirme", font=("Segoe UI", 10, "bold"), bg="#F6F6F3", fg="#18181B").pack(anchor="w")
        tk.Label(
            self.ai_frame,
            text="Karmaşık fotoğrafları temiz 3B figüre dönüştürün (kendi yerel API anahtarınızla).",
            font=("Segoe UI", 8),
            bg="#F6F6F3",
            fg="#57534E",
            wraplength=266,
            justify=tk.LEFT,
        ).pack(anchor="w", pady=(2, 6))
        for sid, lbl, desc in AI_STYLES:
            bg_c = "#18181B" if sid == "turnaround_3d" else "#FFFFFF"
            fg_c = "#FFFFFF" if sid == "turnaround_3d" else "#18181B"
            tk.Button(
                self.ai_frame,
                text=f"{lbl}\n{desc}",
                command=lambda s=sid: self._run_ai(s),
                bg=bg_c,
                fg=fg_c,
                activebackground="#27272A" if sid == "turnaround_3d" else "#EFEFE9",
                activeforeground=fg_c,
                relief=tk.FLAT,
                justify=tk.LEFT,
                anchor="w",
                wraplength=258,
                padx=8,
                pady=6,
                font=("Segoe UI", 8),
                cursor="hand2",
            ).pack(fill=tk.X, pady=2)

        self.ai_status_label = tk.Label(self.ai_frame, text="", bg="#F6F6F3", fg="#B93B1E", font=("Segoe UI", 8), wraplength=266, justify=tk.LEFT)
        self.ai_status_label.pack(anchor="w", pady=(4, 2))

        ai_ctrl = tk.Frame(self.ai_frame, bg="#F6F6F3")
        ai_ctrl.pack(fill=tk.X, pady=(2, 0))
        self.ai_cancel_btn = tk.Button(ai_ctrl, text="İptal Et", command=self._cancel_ai, bg="#FEE2E2", fg="#991B1B", relief=tk.FLAT, padx=8, pady=4, state=tk.DISABLED)
        self.ai_cancel_btn.pack(side=tk.LEFT)
        self.ai_toggle_btn = tk.Button(ai_ctrl, text="Orijinale Dön", command=self._toggle_ai_original, bg="#FFFFFF", fg="#18181B", relief=tk.FLAT, padx=8, pady=4, state=tk.DISABLED)
        self.ai_toggle_btn.pack(side=tk.RIGHT)

        # 2. Model Size & 3D Depth Style (crisp readable active/inactive toggle buttons)
        self.size_heading = tk.Label(left, text="2. Model Boyutu ve Kalınlık", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 11, "bold"))
        self.size_heading.pack(anchor="w", padx=14, pady=(12, 4))
        size_row = tk.Frame(left, bg="#FFFFFF")
        size_row.pack(fill=tk.X, padx=14)
        for lbl, sz in (("16", 16), ("24", 24), ("32", 32), ("40", 40)):
            btn = tk.Button(
                size_row,
                text=lbl,
                command=lambda s=sz: self._select_size(s),
                bg="#FFFFFF",
                fg="#18181B",
                relief=tk.FLAT,
                padx=6,
                pady=6,
                font=("Segoe UI", 8, "bold"),
                highlightthickness=1,
                highlightbackground="#E4E4E0",
                cursor="hand2",
            )
            btn.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=2)
            self._size_btns[sz] = btn

        prof_row = tk.Frame(left, bg="#FFFFFF")
        prof_row.pack(fill=tk.X, padx=14, pady=(6, 0))
        for lbl, pid in (("İnce (2B)", "flat"), ("Kübik Figür", "blocky"), ("Yumuşak", "sculpted")):
            btn = tk.Button(
                prof_row,
                text=lbl,
                command=lambda p=pid: self._select_profile(p),
                bg="#FFFFFF",
                fg="#18181B",
                relief=tk.FLAT,
                padx=6,
                pady=5,
                font=("Segoe UI", 8),
                highlightthickness=1,
                highlightbackground="#E4E4E0",
                cursor="hand2",
            )
            btn.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=2)
            self._profile_btns[pid] = btn
        self._refresh_toggle_styles()

        # 3. Print Mode (Brick vs Monolithic; support strictly in Monolithic!)
        tk.Label(left, text="3. Baskı Türü", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 11, "bold")).pack(anchor="w", padx=14, pady=(14, 4))
        mode_row = tk.Frame(left, bg="#FFFFFF")
        mode_row.pack(fill=tk.X, padx=14)
        for label, val in (("Parçalı Brick", "brick"), ("Tek Parça", "monolithic")):
            tk.Radiobutton(
                mode_row,
                text=label,
                variable=self.mode_var,
                value=val,
                command=self._on_mode_change,
                bg="#FFFFFF",
                fg="#18181B",
            ).pack(side=tk.LEFT, padx=(0, 12))

        self.mode_hint_label = tk.Label(
            left,
            text="Tuğlalar tablalarda düz basılıp elde birleştirilir.",
            bg="#FFFFFF",
            fg="#57534E",
            font=("Segoe UI", 8),
            wraplength=288,
            justify=tk.LEFT,
        )
        self.mode_hint_label.pack(anchor="w", padx=14, pady=(2, 4))

        self.support_chk = tk.Checkbutton(
            left,
            text="Havada kalan parçaları destekle (Tek Parça)",
            variable=self.support_var,
            command=self._rebuild_model,
            bg="#FFFFFF",
            fg="#18181B",
            font=("Segoe UI", 9),
        )

        # Collapsible Gelişmiş Ayarlar (closed by default)
        self.adv_btn = tk.Button(
            left,
            text="▸ Gelişmiş Ayarlar",
            command=self._toggle_advanced,
            bg="#F8F8F5",
            fg="#18181B",
            relief=tk.FLAT,
            anchor="w",
            padx=10,
            pady=6,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2",
        )
        self.adv_btn.pack(fill=tk.X, padx=14, pady=(10, 4))

        self.adv_frame = tk.Frame(left, bg="#F8F8F5", padx=10, pady=8, highlightthickness=1, highlightbackground="#E4E4E0")

        tk.Label(self.adv_frame, text="Görsel İşleme Modu:", bg="#F8F8F5", font=("Segoe UI", 8, "bold")).pack(anchor="w")
        sm_row = tk.Frame(self.adv_frame, bg="#F8F8F5")
        sm_row.pack(fill=tk.X, pady=(2, 6))
        for lbl, val in (("Otomatik", "auto"), ("Çizim/PNG", "illustration"), ("Fotoğraf", "photo")):
            tk.Radiobutton(sm_row, text=lbl, variable=self.source_mode_var, value=val, command=self._requantize_photo, bg="#F8F8F5", font=("Segoe UI", 8)).pack(side=tk.LEFT, padx=(0, 4))

        tk.Checkbutton(self.adv_frame, text="En-boy oranını koru", variable=self.preserve_aspect_var, command=self._requantize_photo, bg="#F8F8F5", font=("Segoe UI", 8)).pack(anchor="w")
        tk.Checkbutton(self.adv_frame, text="Arka planı otomatik temizle", variable=self.remove_bg_var, command=self._requantize_photo, bg="#F8F8F5", font=("Segoe UI", 8)).pack(anchor="w")

        tk.Label(self.adv_frame, text="Arka Plan Toleransı:", bg="#F8F8F5", font=("Segoe UI", 8)).pack(anchor="w", pady=(4, 0))
        tk.Scale(self.adv_frame, from_=10, to=45, resolution=2, orient=tk.HORIZONTAL, variable=self.bg_tol_var, command=lambda _v: self._requantize_photo(), bg="#F8F8F5", highlightthickness=0).pack(fill=tk.X)

        tk.Label(self.adv_frame, text="Maksimum Renk Sayısı (4-16):", bg="#F8F8F5", font=("Segoe UI", 8)).pack(anchor="w")
        tk.Scale(self.adv_frame, from_=4, to=16, orient=tk.HORIZONTAL, variable=self.max_colors_var, command=lambda _v: self._requantize_photo(), bg="#F8F8F5", highlightthickness=0).pack(fill=tk.X)

        tk.Label(self.adv_frame, text="Brick Yazıcı Toleransı (mm):", bg="#F8F8F5", font=("Segoe UI", 8)).pack(anchor="w")
        tk.Scale(self.adv_frame, from_=0.05, to=0.35, resolution=0.05, orient=tk.HORIZONTAL, variable=self.tolerance_var, bg="#F8F8F5", highlightthickness=0).pack(fill=tk.X)

        tk.Label(self.adv_frame, text="Tek Parça Voksel Ölçeği (mm):", bg="#F8F8F5", font=("Segoe UI", 8)).pack(anchor="w")
        tk.Scale(self.adv_frame, from_=3.0, to=10.0, resolution=0.5, orient=tk.HORIZONTAL, variable=self.voxel_mm_var, bg="#F8F8F5", highlightthickness=0).pack(fill=tk.X)

        # Stats summary
        self.info_label = tk.Label(left, text="", justify=tk.LEFT, bg="#FFFFFF", fg="#52525B", font=("Segoe UI", 9))
        self.info_label.pack(anchor="w", padx=14, pady=(12, 16))

        # Right 3D Interactive Viewport
        right = tk.Frame(self.studio_tab, bg="#FFFFFF", highlightthickness=1, highlightbackground="#E4E4E0")
        right.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)

        cam_bar = tk.Frame(right, bg="#FFFFFF", pady=6, padx=10)
        cam_bar.pack(fill=tk.X)
        self.viewport_hud = tk.Label(cam_bar, text="", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 9, "bold"))
        self.viewport_hud.pack(side=tk.LEFT)
        for lbl, y_ang, p_ang in (
            ("Sıfırla", 0.34, 0.28),
            ("Yan", math.pi / 2.0, 0.16),
            ("Ön", 0.0, 0.14),
            ("Üst", 0.0, 1.48),
            ("3B Açılı", 0.34, 0.28),
        ):
            tk.Button(
                cam_bar,
                text=lbl,
                command=lambda ya=y_ang, pa=p_ang: self._set_camera(ya, pa),
                bg="#F4F4F0",
                fg="#18181B",
                relief=tk.FLAT,
                padx=8,
                pady=3,
                font=("Segoe UI", 8),
                cursor="hand2",
            ).pack(side=tk.RIGHT, padx=2)

        self.canvas3d = tk.Canvas(right, bg="#EFEFE9", highlightthickness=0, cursor="fleur")
        self.canvas3d.pack(fill=tk.BOTH, expand=True)
        self.canvas3d.bind("<ButtonPress-1>", self._on_3d_down)
        self.canvas3d.bind("<B1-Motion>", self._on_3d_drag)
        self.canvas3d.bind("<MouseWheel>", self._on_3d_wheel)
        self.canvas3d.bind("<Button-4>", lambda _e: self._zoom_3d(1.1))
        self.canvas3d.bind("<Button-5>", lambda _e: self._zoom_3d(0.9))
        self.canvas3d.bind("<Configure>", lambda _e: self._draw_3d())

        dock = tk.Frame(right, bg="#FFFFFF", height=54, highlightthickness=1, highlightbackground="#E4E4E0")
        dock.pack(fill=tk.X)
        tk.Label(dock, text="Katman:", bg="#FFFFFF", font=("Segoe UI", 9, "bold")).pack(side=tk.LEFT, padx=(12, 4))
        tk.Button(dock, text="◀", command=lambda: self._step_layer(-1), bg="#F4F4F0", relief=tk.FLAT, padx=6).pack(side=tk.LEFT)
        self.layer_slider = tk.Scale(dock, from_=1, to=16, orient=tk.HORIZONTAL, variable=self.layer_var, command=lambda _v: self._draw_3d(), bg="#FFFFFF", highlightthickness=0)
        self.layer_slider.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=6)
        tk.Button(dock, text="▶", command=lambda: self._step_layer(1), bg="#F4F4F0", relief=tk.FLAT, padx=6).pack(side=tk.LEFT, padx=(0, 8))
        for lbl, mode in (("Bitmiş", "complete"), ("Yığılmalı", "cumulative"), ("Tek Katman", "single"), ("Hayalet", "ghost")):
            tk.Radiobutton(dock, text=lbl, variable=self.view_mode_var, value=mode, command=self._draw_3d, bg="#FFFFFF", font=("Segoe UI", 8)).pack(side=tk.LEFT, padx=4)

    def _build_pixel_tab(self) -> None:
        tools_bar = tk.Frame(self.pixel_tab, bg="#FFFFFF", padx=12, pady=8, highlightthickness=1, highlightbackground="#E4E4E0")
        tools_bar.pack(fill=tk.X)

        for lbl, tid in (("Kalem", "pen"), ("Silgi", "eraser"), ("Boya Kovası", "bucket"), ("Damlalık", "eyedropper")):
            tk.Radiobutton(tools_bar, text=lbl, variable=self.pixel_tool, value=tid, bg="#FFFFFF", font=("Segoe UI", 9)).pack(side=tk.LEFT, padx=4)

        tk.Checkbutton(tools_bar, text="Ayna Simetrisi", variable=self.mirror_var, bg="#FFFFFF", font=("Segoe UI", 9)).pack(side=tk.LEFT, padx=(12, 4))
        tk.Checkbutton(tools_bar, text="Izgara", variable=self.show_grid_var, command=self._draw_pixel_grid, bg="#FFFFFF", font=("Segoe UI", 9)).pack(side=tk.LEFT, padx=4)

        tk.Button(tools_bar, text="PNG Kaydet", command=self._export_pixel_png, bg="#D94826", fg="#FFFFFF", relief=tk.FLAT, padx=10, pady=4).pack(side=tk.RIGHT, padx=3)
        tk.Button(tools_bar, text="Fotoğraftan Sıfırla", command=self._requantize_photo, bg="#F4F4F0", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.RIGHT, padx=3)
        tk.Button(tools_bar, text="Boş 24×24", command=lambda: self._new_blank(24), bg="#F4F4F0", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.RIGHT, padx=3)
        tk.Button(tools_bar, text="Boş 16×16", command=lambda: self._new_blank(16), bg="#F4F4F0", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.RIGHT, padx=3)
        tk.Button(tools_bar, text="Yatay Çevir", command=self._flip_grid, bg="#F4F4F0", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.RIGHT, padx=3)
        tk.Button(tools_bar, text="İleri Al", command=self._redo, bg="#F4F4F0", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.RIGHT, padx=3)
        tk.Button(tools_bar, text="Geri Al", command=self._undo, bg="#F4F4F0", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.RIGHT, padx=3)

        # 36-color palette bar (2 clean rows of 18)
        pal_frame = tk.Frame(self.pixel_tab, bg="#FFFFFF", padx=12, pady=8, highlightthickness=1, highlightbackground="#E4E4E0")
        pal_frame.pack(fill=tk.X, pady=(8, 0))
        self.active_color_lbl = tk.Label(pal_frame, text="Seçili Renk: Turuncu", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 9, "bold"))
        self.active_color_lbl.pack(anchor="w", pady=(0, 4))
        sw_grid = tk.Frame(pal_frame, bg="#FFFFFF")
        sw_grid.pack(anchor="w")
        for idx, col in enumerate(BRICK_PALETTE):
            r, c = divmod(idx, 18)
            tk.Button(
                sw_grid,
                bg=col.hex_code,
                activebackground=col.hex_code,
                width=2,
                height=1,
                relief=tk.SOLID,
                bd=1,
                command=lambda cid=col.id, cname=col.name: self._pick_color(cid, cname),
                cursor="hand2",
            ).grid(row=r, column=c, padx=2, pady=2)

        canvas_wrap = tk.Frame(self.pixel_tab, bg="#F6F6F3")
        canvas_wrap.pack(fill=tk.BOTH, expand=True, pady=10)
        self.pixel_canvas = tk.Canvas(canvas_wrap, bg="#FFFFFF", width=560, height=560, highlightthickness=1, highlightbackground="#D4D4CE")
        self.pixel_canvas.pack(expand=True)
        self.pixel_canvas.bind("<ButtonPress-1>", lambda e: self._on_pixel_click(e, erase=False, push_hist=True))
        self.pixel_canvas.bind("<B1-Motion>", lambda e: self._on_pixel_click(e, erase=False, push_hist=False))
        self.pixel_canvas.bind("<ButtonPress-3>", lambda e: self._on_pixel_click(e, erase=True, push_hist=True))
        self.pixel_canvas.bind("<B3-Motion>", lambda e: self._on_pixel_click(e, erase=True, push_hist=False))

    def _build_export_tab(self) -> None:
        container = tk.Frame(self.export_tab, bg="#F6F6F3")
        container.pack(fill=tk.BOTH, expand=True, pady=6)

        # Left: BOM Table
        bom_card = tk.Frame(container, bg="#FFFFFF", padx=14, pady=14, highlightthickness=1, highlightbackground="#E4E4E0")
        bom_card.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(0, 10))
        tk.Label(bom_card, text="Parça Listesi (BOM — Parçalı Brick)", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 11, "bold")).pack(anchor="w")
        self.bom_summary_lbl = tk.Label(bom_card, text="", bg="#FFFFFF", fg="#57534E", font=("Segoe UI", 9))
        self.bom_summary_lbl.pack(anchor="w", pady=(2, 8))

        cols = ("renk", "olcu", "adet")
        self.bom_tree = ttk.Treeview(bom_card, columns=cols, show="headings", height=18)
        self.bom_tree.heading("renk", text="Renk")
        self.bom_tree.heading("olcu", text="Tuğla Ölçüsü")
        self.bom_tree.heading("adet", text="Adet")
        self.bom_tree.column("renk", width=180)
        self.bom_tree.column("olcu", width=110, anchor="center")
        self.bom_tree.column("adet", width=80, anchor="e")
        self.bom_tree.pack(fill=tk.BOTH, expand=True)

        # Right: Mode A & Mode B Export Cards
        right_col = tk.Frame(container, bg="#F6F6F3", width=440)
        right_col.pack(side=tk.LEFT, fill=tk.Y)
        right_col.pack_propagate(False)

        card_a = tk.Frame(right_col, bg="#FFFFFF", padx=16, pady=16, highlightthickness=1, highlightbackground="#E4E4E0")
        card_a.pack(fill=tk.X, pady=(0, 12))
        tk.Label(card_a, text="Mod A — Parçalı Brick Baskısı", bg="#FFFFFF", fg="#D94826", font=("Segoe UI", 11, "bold")).pack(anchor="w")
        tk.Label(
            card_a,
            text="Her renk için ayrı yazıcı tablaları (gerçek stud çıkıntılı ve toleranslı) ve CSV parça listesi oluşturur.",
            bg="#FFFFFF",
            fg="#57534E",
            font=("Segoe UI", 9),
            wraplength=390,
            justify=tk.LEFT,
        ).pack(anchor="w", pady=(4, 10))
        tk.Button(
            card_a,
            text="Tüm Renk Tablalarını + CSV Listeyi Klasöre Kaydet",
            command=self._export_mode_a_folder,
            bg="#D94826",
            fg="#FFFFFF",
            relief=tk.FLAT,
            pady=9,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2",
        ).pack(fill=tk.X, pady=(0, 8))
        tk.Button(
            card_a,
            text="Tüm Tuğlaları Tek Tabla STL Olarak Kaydet",
            command=self._export_mode_a_single,
            bg="#F4F4F0",
            fg="#18181B",
            relief=tk.FLAT,
            pady=7,
            cursor="hand2",
        ).pack(fill=tk.X)

        card_b = tk.Frame(right_col, bg="#FFFFFF", padx=16, pady=16, highlightthickness=1, highlightbackground="#E4E4E0")
        card_b.pack(fill=tk.X)
        tk.Label(card_b, text="Mod B — Tek Parça (Monolitik) Baskı", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 11, "bold")).pack(anchor="w")
        tk.Label(
            card_b,
            text="Tuğla ve geçme çıkıntısı olmadan doğrudan tek seferde basılabilir yekpare STL dosyası üretir.",
            bg="#FFFFFF",
            fg="#57534E",
            font=("Segoe UI", 9),
            wraplength=390,
            justify=tk.LEFT,
        ).pack(anchor="w", pady=(4, 10))
        self.mode_b_support_lbl = tk.Label(card_b, text="", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 9))
        self.mode_b_support_lbl.pack(anchor="w", pady=(0, 8))
        tk.Button(
            card_b,
            text="Tek Parça (Monolitik) STL Kaydet",
            command=self._export_mode_b,
            bg="#18181B",
            fg="#FFFFFF",
            relief=tk.FLAT,
            pady=9,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2",
        ).pack(fill=tk.X, pady=(0, 8))
        tk.Button(
            card_b,
            text="Yazıcı Tablasında Önizle",
            command=self._preview_current_monolithic,
            bg="#F4F4F0",
            fg="#18181B",
            relief=tk.FLAT,
            pady=7,
            cursor="hand2",
        ).pack(fill=tk.X)

    def _build_stl_tab(self) -> None:
        left = tk.Frame(self.stl_tab, bg="#FFFFFF", width=340, padx=14, pady=14, highlightthickness=1, highlightbackground="#E4E4E0")
        left.pack(side=tk.LEFT, fill=tk.Y, padx=(0, 12))
        left.pack_propagate(False)

        tk.Label(left, text="STL Yazıcı Önizleme", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 11, "bold")).pack(anchor="w")
        tk.Button(left, text="Bilgisayardan .STL Seç", command=self._inspect_stl_file, bg="#D94826", fg="#FFFFFF", relief=tk.FLAT, pady=8, font=("Segoe UI", 9, "bold"), cursor="hand2").pack(fill=tk.X, pady=(10, 6))
        tk.Button(left, text="Mevcut Tek Parçayı Yükle", command=self._preview_current_monolithic, bg="#F4F4F0", fg="#18181B", relief=tk.FLAT, pady=6).pack(fill=tk.X, pady=2)
        tk.Button(left, text="Mevcut Brick Tablasını Yükle", command=self._preview_current_brick_plate, bg="#F4F4F0", fg="#18181B", relief=tk.FLAT, pady=6).pack(fill=tk.X, pady=2)

        tk.Label(left, text="3D Yazıcı Tabla Boyutu:", bg="#FFFFFF", fg="#18181B", font=("Segoe UI", 9, "bold")).pack(anchor="w", pady=(14, 4))
        bed_menu = ttk.Combobox(left, textvariable=self.stl_bed_var, values=[b[0] for b in PRINTER_BEDS], state="readonly")
        bed_menu.pack(fill=tk.X)
        bed_menu.bind("<<ComboboxSelected>>", lambda _e: self._reanalyze_stl())

        self.stl_report_label = tk.Label(
            left,
            text="Bir .stl dosyası seçin veya mevcut modeli yükleyin.",
            justify=tk.LEFT,
            bg="#F8F8F5",
            fg="#18181B",
            font=("Consolas", 9),
            padx=12,
            pady=12,
            anchor="nw",
            wraplength=296,
        )
        self.stl_report_label.pack(fill=tk.BOTH, expand=True, pady=(14, 0))

        right = tk.Frame(self.stl_tab, bg="#FFFFFF", highlightthickness=1, highlightbackground="#E4E4E0")
        right.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        self.stl_canvas = tk.Canvas(right, bg="#EAEAE4", highlightthickness=0, cursor="fleur")
        self.stl_canvas.pack(fill=tk.BOTH, expand=True)
        self.stl_canvas.bind("<ButtonPress-1>", self._on_stl_down)
        self.stl_canvas.bind("<B1-Motion>", self._on_stl_drag)
        self.stl_canvas.bind("<Configure>", lambda _e: self._draw_stl_preview())

    # ------------------------------------------------------------------
    # Handlers & Model Pipeline
    # ------------------------------------------------------------------

    def _toggle_advanced(self) -> None:
        self.advanced_open = not self.advanced_open
        if self.advanced_open:
            self.adv_btn.configure(text="▾ Gelişmiş Ayarlar")
            self.adv_frame.pack(fill=tk.X, padx=14, pady=(0, 8), before=self.info_label)
        else:
            self.adv_btn.configure(text="▸ Gelişmiş Ayarlar")
            self.adv_frame.pack_forget()

    def _configure_api_key(self) -> None:
        current = load_saved_api_key()
        key = simpledialog.askstring(
            "Gemini API Anahtarı",
            "Kendi Gemini API anahtarınızı girin (yalnızca bu bilgisayara yerel kaydedilir):",
            initialvalue=current,
            show="*",
        )
        if key is not None:
            path = save_api_key(key)
            messagebox.showinfo("Kaydedildi", f"API anahtarı yerel olarak kaydedildi:\n{path}")

    def _refresh_toggle_styles(self) -> None:
        cur_sz = self.size_var.get()
        for sz, btn in self._size_btns.items():
            active = sz == cur_sz
            btn.configure(
                bg="#18181B" if active else "#FFFFFF",
                fg="#FFFFFF" if active else "#18181B",
                activebackground="#27272A" if active else "#F4F4F0",
                activeforeground="#FFFFFF" if active else "#18181B",
            )
        cur_prof = self.profile_var.get()
        for pid, btn in self._profile_btns.items():
            active = pid == cur_prof
            btn.configure(
                bg="#D94826" if active else "#FFFFFF",
                fg="#FFFFFF" if active else "#18181B",
                activebackground="#B93B1E" if active else "#F4F4F0",
                activeforeground="#FFFFFF" if active else "#18181B",
            )

    def _select_size(self, sz: int) -> None:
        self.size_var.set(sz)
        self._refresh_toggle_styles()
        self._on_size_change()

    def _select_profile(self, prof: str) -> None:
        self.profile_var.set(prof)
        self._refresh_toggle_styles()
        self._rebuild_model()

    def _select_preset(self, preset: PresetModel) -> None:
        self._cancel_ai()
        self.original_photo_bytes = None
        self.ai_photo_bytes = None
        self.using_ai_photo = False
        self.crop_box = None
        self.turnaround_views = None
        self.crop_btn.configure(state=tk.DISABLED)
        self.ai_frame.pack_forget()
        self.profile_var.set(preset.profile)
        self._refresh_toggle_styles()
        self.yaw, self.pitch, self.zoom = 0.34, 0.28, 1.0
        sz = self.size_var.get()
        self.grid_data = preset.grid.resize(sz, sz)
        self.history.clear()
        self.future.clear()
        self._rebuild_model()
        self._draw_pixel_grid()

    def _load_photo(self) -> None:
        path = filedialog.askopenfilename(filetypes=[("Görseller", "*.png *.jpg *.jpeg *.webp")])
        if not path:
            return
        try:
            raw = Path(path).read_bytes()
            ext = Path(path).suffix.lower()
            mime = "image/jpeg" if ext in (".jpg", ".jpeg") else ("image/webp" if ext == ".webp" else "image/png")
            self.original_photo_bytes = raw
            self.original_photo_mime = mime
            self.ai_photo_bytes = None
            self.using_ai_photo = False
            self.crop_box = None
            self.turnaround_views = None
            self.crop_btn.configure(state=tk.NORMAL)
            self.ai_toggle_btn.configure(state=tk.DISABLED)
            self.ai_status_label.configure(text="")

            # Smart default resolution 24 for uploaded photos so figures/faces stay legible
            if self.size_var.get() < 24:
                self.size_var.set(24)
            self._refresh_toggle_styles()
            self.yaw, self.pitch, self.zoom = 0.34, 0.28, 1.0

            if not self.ai_frame.winfo_ismapped():
                self.ai_frame.pack(fill=tk.X, padx=14, pady=(8, 4), before=self.size_heading)

            self._requantize_photo(auto_profile=True)
        except Exception as exc:
            messagebox.showerror("Görsel Hatası", str(exc))

    def _open_crop_dialog(self) -> None:
        active_bytes = self.ai_photo_bytes if (self.using_ai_photo and self.ai_photo_bytes) else self.original_photo_bytes
        if not active_bytes:
            return
        dlg = CropDialog(self, active_bytes, self.crop_box)
        self.wait_window(dlg)
        if dlg.confirmed:
            self.crop_box = dlg.result_box
            self._requantize_photo(auto_profile=True)

    def _requantize_photo(self, auto_profile: bool = False) -> None:
        active_bytes = self.ai_photo_bytes if (self.using_ai_photo and self.ai_photo_bytes) else self.original_photo_bytes
        if not active_bytes:
            return
        try:
            from PIL import Image

            img = Image.open(io.BytesIO(active_bytes)).convert("RGBA")
            is_turnaround = self.using_ai_photo and self.ai_style_used == "turnaround_3d" and self.crop_box is None
            # Keep crisp working resolution: <=768px for 3-view turnaround sheets (256px/panel), <=384px for single images
            max_cap = 768 if is_turnaround else 384
            max_side = max(img.width, img.height)
            if max_side > max_cap:
                scale = float(max_cap) / max_side
                img = img.resize(
                    (max(1, int(img.width * scale)), max(1, int(img.height * scale))),
                    Image.Resampling.BILINEAR,
                )

            rgba = img.tobytes()
            sz = self.size_var.get()

            if is_turnaround:
                # 3-view orthographic turnaround sheet -> real 3D Visual Hull!
                (fb, fw, fh), (sb, sw, sh), (bb, bw, bh) = split_turnaround_rgba(rgba, img.width, img.height)
                fg = quantize_rgba_to_grid(fb, fw, fh, target_size=sz, bg_tolerance=self.bg_tol_var.get(), max_colors=self.max_colors_var.get(), remove_background=True, source_mode="illustration", preserve_aspect=True)
                sg = quantize_rgba_to_grid(sb, sw, sh, target_size=sz, bg_tolerance=self.bg_tol_var.get(), max_colors=self.max_colors_var.get(), remove_background=True, source_mode="illustration", preserve_aspect=True)
                bg = quantize_rgba_to_grid(bb, bw, bh, target_size=sz, bg_tolerance=self.bg_tol_var.get(), max_colors=self.max_colors_var.get(), remove_background=True, source_mode="illustration", preserve_aspect=True)
                self.turnaround_views = (fg, sg, bg)
                self.grid_data = fg
            else:
                self.turnaround_views = None
                req_mode = self.source_mode_var.get()
                auto_mode = detect_source_mode(rgba, img.width, img.height) if req_mode == "auto" else req_mode
                self.grid_data = quantize_rgba_to_grid(
                    rgba,
                    img.width,
                    img.height,
                    target_size=sz,
                    bg_tolerance=self.bg_tol_var.get(),
                    max_colors=self.max_colors_var.get(),
                    remove_background=self.remove_bg_var.get(),
                    source_mode=req_mode,
                    preserve_aspect=self.preserve_aspect_var.get(),
                    crop_box=self.crop_box,
                )
                if auto_profile:
                    suggested = suggest_voxel_profile(self.grid_data, is_illustration=(auto_mode == "illustration"))
                    self.profile_var.set(suggested)
                    self._refresh_toggle_styles()

            self.history.clear()
            self.future.clear()
            self._rebuild_model()
            self._draw_pixel_grid()
        except Exception as exc:
            messagebox.showerror("Görsel İşleme Hatası", str(exc))

    def _run_ai(self, style_id: str) -> None:
        if not self.original_photo_bytes:
            return
        self._cancel_ai()
        cancel_ev = threading.Event()
        self._ai_cancel_event = cancel_ev
        self.ai_cancel_btn.configure(state=tk.NORMAL)
        self.ai_status_label.configure(text="Gemini AI ile görsel hazırlanıyor, lütfen bekleyin...")

        raw_bytes = self.original_photo_bytes
        mime = self.original_photo_mime

        def worker() -> None:
            try:
                out_bytes = enhance_image_with_gemini(raw_bytes, mime, style_id, cancel_event=cancel_ev)
                if cancel_ev.is_set():
                    return
                self.after(0, lambda: self._on_ai_success(out_bytes, style_id))
            except InterruptedError:
                self.after(0, lambda: self._on_ai_error("İşlem iptal edildi."))
            except Exception as exc:
                self.after(0, lambda m=str(exc): self._on_ai_error(m))

        threading.Thread(target=worker, daemon=True).start()

    def _cancel_ai(self) -> None:
        if self._ai_cancel_event:
            self._ai_cancel_event.set()
            self._ai_cancel_event = None
        if hasattr(self, "ai_cancel_btn"):
            self.ai_cancel_btn.configure(state=tk.DISABLED)

    def _on_ai_success(self, out_bytes: bytes, style_id: str) -> None:
        self._ai_cancel_event = None
        self.ai_cancel_btn.configure(state=tk.DISABLED)
        self.ai_photo_bytes = out_bytes
        self.ai_style_used = style_id
        self.using_ai_photo = True
        self.crop_box = None
        self.yaw, self.pitch, self.zoom = 0.34, 0.28, 1.0
        self.ai_toggle_btn.configure(state=tk.NORMAL, text="Orijinale Dön")
        self.ai_status_label.configure(text="AI görseli uygulandı! Dilerseniz orijinalle karşılaştırabilirsiniz.")
        self._requantize_photo(auto_profile=True)

    def _on_ai_error(self, msg: str) -> None:
        self._ai_cancel_event = None
        self.ai_cancel_btn.configure(state=tk.DISABLED)
        self.ai_status_label.configure(text=msg)

    def _toggle_ai_original(self) -> None:
        if not self.ai_photo_bytes:
            return
        self.using_ai_photo = not self.using_ai_photo
        self.yaw, self.pitch, self.zoom = 0.34, 0.28, 1.0
        self.ai_toggle_btn.configure(text="Orijinale Dön" if self.using_ai_photo else "AI Sonucuna Geç")
        self._requantize_photo(auto_profile=True)

    def _on_size_change(self) -> None:
        if self.original_photo_bytes:
            self._requantize_photo()
        else:
            sz = self.size_var.get()
            self.grid_data = self.grid_data.resize(sz, sz)
            self._rebuild_model()
            self._draw_pixel_grid()

    def _on_mode_change(self) -> None:
        if self.mode_var.get() == "monolithic":
            self.mode_hint_label.configure(text="Tek parça basılır; havada kalan kısımlar için destek ekleyebilirsiniz.")
            if not self.support_chk.winfo_ismapped():
                self.support_chk.pack(anchor="w", padx=14, pady=(2, 4), before=self.adv_btn)
        else:
            self.mode_hint_label.configure(text="Tuğlalar tablalarda düz basılıp elde birleştirilir.")
            self.support_chk.pack_forget()
            self.support_var.set(False)
        self._rebuild_model()

    def _rebuild_model(self) -> None:
        if self.turnaround_views is not None:
            fg, sg, bg = self.turnaround_views
            self.base_model = build_voxel_model_from_turnaround(fg, sg, bg)
        else:
            self.base_model = build_voxel_model(self.grid_data, profile=self.profile_var.get())

        self.bricks = merge_voxels_into_bricks(self.base_model)
        if self.mode_var.get() == "monolithic" and self.support_var.get():
            self.model = add_auto_supports(self.base_model, self.bricks)
        else:
            self.model = self.base_model

        max_h = max(1, self.model.height)
        self.layer_slider.configure(to=max_h)
        if self.layer_var.get() > max_h or self.view_mode_var.get() == "complete":
            self.layer_var.set(max_h)

        self._update_stats_and_bom()
        self._draw_3d()

    def _update_stats_and_bom(self) -> None:
        prof_lbl = {
            "turnaround_3d": "Gerçek 3B (Çok Açılı)",
            "flat": "İnce (2B Rölyef)",
            "blocky": "Kübik Figür",
            "sculpted": "Yumuşak Hacim",
        }.get(self.base_model.profile, self.base_model.profile)
        if self.mode_var.get() == "monolithic":
            unsup = len(analyze_supports(self.model, merge_voxels_into_bricks(self.model)))
            self.info_label.configure(
                text=(
                    f"Mod: Tek Parça (Monolitik)\n"
                    f"Stil: {prof_lbl}\n"
                    f"Boyut: {self.model.width}×{self.model.height}×{self.model.depth}\n"
                    f"Voksel: {len(self.model.voxels)} · Katman: {self.model.height}\n"
                    f"Desteksiz Kısım: {unsup}"
                )
            )
            self.viewport_hud.configure(text=f"Tek Parça ({prof_lbl}) · {len(self.model.voxels)} voksel · {self.model.height} katman")
        else:
            self.info_label.configure(
                text=(
                    f"Mod: Parçalı Brick\n"
                    f"Stil: {prof_lbl}\n"
                    f"Boyut: {self.base_model.width}×{self.base_model.height}×{self.base_model.depth}\n"
                    f"Tuğla: {len(self.bricks)} · Voksel: {len(self.base_model.voxels)}"
                )
            )
            self.viewport_hud.configure(text=f"Brick ({prof_lbl}) · {len(self.bricks)} tuğla · {len(self.base_model.voxels)} voksel · {self.base_model.height} katman")

        # Update BOM tree & Mode B status
        for item in self.bom_tree.get_children():
            self.bom_tree.delete(item)
        bom = build_bom(self.bricks)
        colors_used = len({b.color_id for b in self.bricks})
        self.bom_summary_lbl.configure(text=f"Toplam {len(self.bricks)} birleştirilmiş tuğla · {colors_used} farklı renk")
        for entry in bom:
            self.bom_tree.insert("", tk.END, values=(entry.color_name, entry.size_label, entry.count))

        sup_txt = "Havada Kalan Destek: Aktif (destek kolonları eklendi)" if self.support_var.get() else "Havada Kalan Destek: Kapalı (Stüdyo > Tek Parça'dan açılabilir)"
        self.mode_b_support_lbl.configure(text=sup_txt)

    # ------------------------------------------------------------------
    # Shaded 3D Isometric/Perspective Brick & Stud Renderer
    # ------------------------------------------------------------------

    def _set_camera(self, yaw: float, pitch: float) -> None:
        self.yaw = yaw
        self.pitch = pitch
        self.zoom = 1.0
        self._draw_3d()

    def _step_layer(self, delta: int) -> None:
        nxt = max(1, min(max(1, self.model.height), self.layer_var.get() + delta))
        self.layer_var.set(nxt)
        if self.view_mode_var.get() == "complete":
            self.view_mode_var.set("cumulative")
        self._draw_3d()

    def _on_3d_down(self, event: tk.Event) -> None:
        self._drag_last = (event.x, event.y)

    def _on_3d_drag(self, event: tk.Event) -> None:
        if self._drag_last:
            dx, dy = event.x - self._drag_last[0], event.y - self._drag_last[1]
            self.yaw -= dx * 0.012
            self.pitch = max(0.08, min(1.52, self.pitch + dy * 0.01))
            self._drag_last = (event.x, event.y)
            self._draw_3d()

    def _on_3d_wheel(self, event: tk.Event) -> None:
        self._zoom_3d(1.1 if event.delta > 0 else 0.9)

    def _zoom_3d(self, factor: float) -> None:
        self.zoom = max(0.45, min(2.4, self.zoom * factor))
        self._draw_3d()

    def _draw_3d(self) -> None:
        self.canvas3d.delete("all")
        cw = max(240, self.canvas3d.winfo_width())
        ch = max(240, self.canvas3d.winfo_height())
        if not self.model.voxels:
            self.canvas3d.create_text(cw / 2, ch / 2, text="Henüz voksel yok. Görsel yükleyin veya Piksel Editörde çizin.", fill="#57534E", font=("Segoe UI", 10))
            return

        max_dim = max(self.model.width, self.model.height, self.model.depth, 10)
        scale = (min(cw, ch) / (max_dim * 1.32)) * self.zoom
        cx_off = (self.model.width - 1) / 2.0
        cy_off = (self.model.height - 1) / 2.0
        cz_off = (self.model.depth - 1) / 2.0
        cos_y, sin_y = math.cos(self.yaw), math.sin(self.yaw)
        cos_p, sin_p = math.cos(self.pitch), math.sin(self.pitch)

        def project(px: float, py: float, pz: float) -> Tuple[float, float, float]:
            rx = (px - cx_off) * cos_y - (pz - cz_off) * sin_y
            rz = (px - cx_off) * sin_y + (pz - cz_off) * cos_y
            ry = (py - cy_off) * cos_p - rz * sin_p
            depth = (py - cy_off) * sin_p + rz * cos_p
            return (cw / 2.0 + rx * scale, ch / 2.0 - ry * scale, depth)

        # Draw subtle drafting grid at y = -0.5
        grid_half = max(self.model.width, self.model.depth) // 2 + 4
        for g in range(-grid_half, grid_half + 1, 2):
            p1 = project(cx_off + g, -0.5, cz_off - grid_half)
            p2 = project(cx_off + g, -0.5, cz_off + grid_half)
            self.canvas3d.create_line(p1[0], p1[1], p2[0], p2[1], fill="#E0E0D8")
            q1 = project(cx_off - grid_half, -0.5, cz_off + g)
            q2 = project(cx_off + grid_half, -0.5, cz_off + g)
            self.canvas3d.create_line(q1[0], q1[1], q2[0], q2[1], fill="#E0E0D8")

        mode = self.view_mode_var.get()
        max_layer = self.layer_var.get() - 1
        show_studs = self.mode_var.get() == "brick"

        visible = []
        for v in self.model.voxels:
            if mode == "complete":
                visible.append((v, False))
            elif mode == "cumulative" and v.y <= max_layer:
                visible.append((v, False))
            elif mode == "single" and v.y == max_layer:
                visible.append((v, False))
            elif mode == "ghost" and v.y <= max_layer:
                visible.append((v, v.y < max_layer))

        vis_occ = {(v.x, v.y, v.z) for v, _ in visible}

        # Determine which side faces (+X/-X and +Z/-Z) face the camera
        show_pos_x = sin_y >= 0
        show_pos_z = cos_y >= 0
        dx_vis = 1 if show_pos_x else -1
        dz_vis = 1 if show_pos_z else -1

        # Cull completely buried interior voxels before depth-sorting (2.5x-4x faster rotation!)
        items = []
        for v, is_ghost in visible:
            if (
                (v.x, v.y, v.z + dz_vis) in vis_occ
                and (v.x + dx_vis, v.y, v.z) in vis_occ
                and (v.x, v.y + 1, v.z) in vis_occ
            ):
                continue
            _, _, depth = project(v.x, v.y, v.z)
            items.append((depth, v, is_ghost))
        items.sort(key=lambda t: t[0])

        for _d, v, is_ghost in items:
            base_hex = "#D4D4CE" if is_ghost else COLOR_BY_ID.get(v.color_id, COLOR_BY_ID["light_gray"]).hex_code
            top_c = _shade_hex(base_hex, 1.12)
            front_c = _shade_hex(base_hex, 1.02)
            side_c = _shade_hex(base_hex, 0.78)
            outline = "#C8C8C0" if is_ghost else _edge_hex(base_hex)

            x0, x1 = v.x - 0.5, v.x + 0.5
            y0, y1 = v.y - 0.5, v.y + 0.5
            z0, z1 = v.z - 0.5, v.z + 0.5

            # Front/Back face along Z (+Z or -Z)
            fz = z1 if show_pos_z else z0
            if (v.x, v.y, v.z + (1 if show_pos_z else -1)) not in vis_occ:
                pts = [project(x0, y0, fz), project(x1, y0, fz), project(x1, y1, fz), project(x0, y1, fz)]
                self.canvas3d.create_polygon([c for p in pts for c in p[:2]], fill=front_c, outline=outline)

            # Side face along X (+X or -X)
            fx = x1 if show_pos_x else x0
            if (v.x + (1 if show_pos_x else -1), v.y, v.z) not in vis_occ:
                pts = [project(fx, y0, z0), project(fx, y0, z1), project(fx, y1, z1), project(fx, y1, z0)]
                self.canvas3d.create_polygon([c for p in pts for c in p[:2]], fill=side_c, outline=outline)

            # Top face (+Y)
            if (v.x, v.y + 1, v.z) not in vis_occ:
                pts = [project(x0, y1, z0), project(x1, y1, z0), project(x1, y1, z1), project(x0, y1, z1)]
                self.canvas3d.create_polygon([c for p in pts for c in p[:2]], fill=top_c, outline=outline)
                # Render LEGO stud cap on exposed top face in Brick mode
                if show_studs and not is_ghost and scale >= 7.5:
                    scx, scy, _ = project(v.x, y1 + 0.14, v.z)
                    srx = scale * 0.27
                    sry = max(1.4, scale * 0.27 * math.sin(self.pitch))
                    self.canvas3d.create_oval(scx - srx, scy - sry, scx + srx, scy + sry, fill=_shade_hex(base_hex, 1.13), outline=outline)

        # Subtle orientation badge in bottom-left of viewport so Front vs Back is always unmistakable
        face_txt = "Ön Görünüm" if show_pos_z else "Arka Görünüm"
        self.canvas3d.create_text(14, ch - 14, anchor="sw", text=face_txt, fill="#71717A", font=("Segoe UI", 8, "bold"))

    # ------------------------------------------------------------------
    # Pixel Editor Handlers
    # ------------------------------------------------------------------

    def _pick_color(self, cid: str, cname: str) -> None:
        self.active_color = cid
        self.active_color_lbl.configure(text=f"Seçili Renk: {cname}")
        if self.pixel_tool.get() == "eraser":
            self.pixel_tool.set("pen")

    def _push_history(self) -> None:
        self.history.append(self.grid_data.copy())
        if len(self.history) > 30:
            self.history.pop(0)
        self.future.clear()

    def _undo(self) -> None:
        if not self.history:
            return
        self.future.append(self.grid_data.copy())
        self.grid_data = self.history.pop()
        self.turnaround_views = None
        self._draw_pixel_grid()
        self._rebuild_model()

    def _redo(self) -> None:
        if not self.future:
            return
        self.history.append(self.grid_data.copy())
        self.grid_data = self.future.pop()
        self.turnaround_views = None
        self._draw_pixel_grid()
        self._rebuild_model()

    def _new_blank(self, size: int) -> None:
        self._push_history()
        self.turnaround_views = None
        self.grid_data = PixelGrid.blank(size, size)
        self.size_var.set(size)
        self._draw_pixel_grid()
        self._rebuild_model()

    def _flip_grid(self) -> None:
        self._push_history()
        self.turnaround_views = None
        self.grid_data = self.grid_data.flip_horizontal()
        self._draw_pixel_grid()
        self._rebuild_model()

    def _pixel_canvas_metrics(self) -> Tuple[float, float, float]:
        cw, ch = 560.0, 560.0
        cell = min(cw / max(1, self.grid_data.width), ch / max(1, self.grid_data.height))
        ox = (cw - cell * self.grid_data.width) / 2.0
        oy = (ch - cell * self.grid_data.height) / 2.0
        return cell, ox, oy

    def _on_pixel_click(self, event: tk.Event, erase: bool, push_hist: bool) -> None:
        cell, ox, oy = self._pixel_canvas_metrics()
        gx = int((event.x - ox) // cell)
        gy = int((event.y - oy) // cell)
        if not (0 <= gx < self.grid_data.width and 0 <= gy < self.grid_data.height):
            return

        tool = "eraser" if erase else self.pixel_tool.get()
        if tool == "eyedropper":
            cid = self.grid_data.get_pixel(gx, gy)
            if cid and cid in COLOR_BY_ID:
                self._pick_color(cid, COLOR_BY_ID[cid].name)
                self.pixel_tool.set("pen")
            return

        if push_hist:
            self._push_history()

        self.turnaround_views = None
        if tool == "bucket":
            self.grid_data = self.grid_data.flood_fill(gx, gy, self.active_color)
        elif tool == "eraser":
            self.grid_data = self.grid_data.set_pixel(gx, gy, None, mirror=self.mirror_var.get())
        else:
            self.grid_data = self.grid_data.set_pixel(gx, gy, self.active_color, mirror=self.mirror_var.get())

        self._draw_pixel_grid()
        self._rebuild_model()

    def _draw_pixel_grid(self) -> None:
        self.pixel_canvas.delete("all")
        cell, ox, oy = self._pixel_canvas_metrics()
        show_grid = self.show_grid_var.get()
        for y in range(self.grid_data.height):
            for x in range(self.grid_data.width):
                cid = self.grid_data.cells[y * self.grid_data.width + x]
                if cid and cid in COLOR_BY_ID:
                    fill = COLOR_BY_ID[cid].hex_code
                else:
                    fill = "#F5F5F0" if (x + y) % 2 == 0 else "#ECECE6"
                outline = "#DDDCD6" if show_grid else fill
                self.pixel_canvas.create_rectangle(
                    ox + x * cell,
                    oy + y * cell,
                    ox + (x + 1) * cell,
                    oy + (y + 1) * cell,
                    fill=fill,
                    outline=outline,
                )

    def _export_pixel_png(self) -> None:
        path = filedialog.asksaveasfilename(defaultextension=".png", initialfile="brick_kitchen_piksel.png", filetypes=[("PNG Görsel", "*.png")])
        if not path:
            return
        try:
            from PIL import Image

            scale = 24
            img = Image.new("RGBA", (self.grid_data.width * scale, self.grid_data.height * scale), (0, 0, 0, 0))
            px = img.load()
            for y in range(self.grid_data.height):
                for x in range(self.grid_data.width):
                    cid = self.grid_data.cells[y * self.grid_data.width + x]
                    if not cid or cid not in COLOR_BY_ID:
                        continue
                    r, g, b = COLOR_BY_ID[cid].rgb
                    for dy in range(scale):
                        for dx in range(scale):
                            px[x * scale + dx, y * scale + dy] = (r, g, b, 255)
            img.save(path, "PNG")
            messagebox.showinfo("Kaydedildi", f"Şeffaf PNG dışa aktarıldı:\n{path}")
        except Exception as exc:
            messagebox.showerror("PNG Hatası", str(exc))

    # ------------------------------------------------------------------
    # Export & STL Preview Handlers
    # ------------------------------------------------------------------

    def _export_mode_a_folder(self) -> None:
        folder = filedialog.askdirectory(title="Renk Tablaları ve Parça Listesi İçin Klasör Seçin")
        if not folder:
            return
        out_dir = Path(folder)
        by_color: Dict[str, List[Brick]] = {}
        for b in self.bricks:
            by_color.setdefault(b.color_id, []).append(b)
        tol = self.tolerance_var.get()
        for cid, group in by_color.items():
            data = generate_brick_plate_stl(group, tolerance_mm=tol)
            (out_dir / f"tabla_{cid}.stl").write_bytes(data)
        (out_dir / "parca_listesi_BOM.csv").write_text(export_bom_csv(self.bricks), encoding="utf-8-sig")
        messagebox.showinfo("Tamamlandı", f"{len(by_color)} renk tablası (.stl) ve parça listesi (.csv) kaydedildi:\n{out_dir}")

    def _export_mode_a_single(self) -> None:
        path = filedialog.asksaveasfilename(defaultextension=".stl", initialfile="brick_kitchen_tum_tuglalar.stl", filetypes=[("STL Model", "*.stl")])
        if not path:
            return
        data = generate_brick_plate_stl(self.bricks, tolerance_mm=self.tolerance_var.get())
        Path(path).write_bytes(data)
        self._load_stl_into_preview(Path(path).name, data)
        self.notebook.select(self.stl_tab)

    def _export_mode_b(self) -> None:
        path = filedialog.asksaveasfilename(defaultextension=".stl", initialfile="brick_kitchen_tek_parca.stl", filetypes=[("STL Model", "*.stl")])
        if not path:
            return
        mono_model = add_auto_supports(self.base_model, self.bricks) if self.support_var.get() else self.base_model
        data = generate_monolithic_stl(mono_model, voxel_mm=self.voxel_mm_var.get())
        Path(path).write_bytes(data)
        self._load_stl_into_preview(Path(path).name, data)
        self.notebook.select(self.stl_tab)

    def _preview_current_monolithic(self) -> None:
        mono_model = add_auto_supports(self.base_model, self.bricks) if self.support_var.get() else self.base_model
        data = generate_monolithic_stl(mono_model, voxel_mm=self.voxel_mm_var.get())
        self._load_stl_into_preview("brick_kitchen_tek_parca.stl", data)
        self.notebook.select(self.stl_tab)

    def _preview_current_brick_plate(self) -> None:
        data = generate_brick_plate_stl(self.bricks, tolerance_mm=self.tolerance_var.get())
        self._load_stl_into_preview("brick_kitchen_tugla_tablasi.stl", data)
        self.notebook.select(self.stl_tab)

    def _inspect_stl_file(self) -> None:
        path = filedialog.askopenfilename(filetypes=[("STL Modelleri", "*.stl")])
        if not path:
            return
        try:
            self._load_stl_into_preview(Path(path).name, Path(path).read_bytes())
        except Exception as exc:
            messagebox.showerror("STL Okuma Hatası", str(exc))

    def _selected_bed(self) -> Tuple[str, float, float, float]:
        name = self.stl_bed_var.get()
        for b in PRINTER_BEDS:
            if b[0] == name:
                return b
        return PRINTER_BEDS[1]

    def _load_stl_into_preview(self, name: str, data: bytes) -> None:
        self.current_stl_name = name
        self.current_stl_bytes = data
        self._reanalyze_stl()

    def _reanalyze_stl(self) -> None:
        if not self.current_stl_bytes:
            return
        _bname, bw, bd, bh = self._selected_bed()
        rep = analyze_binary_stl(self.current_stl_bytes, bed_w=bw, bed_d=bd, bed_h=bh)
        self.current_stl_report = rep
        fit_txt = "UYGUN — Tablaya sorunsuz sığıyor" if rep.fits_bed else f"UYARI — Tabladan taşıyor ({', '.join(rep.overflow_axes)})"
        self.stl_report_label.configure(
            text=(
                f"Dosya: {self.current_stl_name}\n\n"
                f"Durum: {fit_txt}\n\n"
                f"Ölçüler (G×D×Y):\n  {rep.width_mm:.1f} × {rep.depth_mm:.1f} × {rep.height_mm:.1f} mm\n"
                f"Üçgen Sayısı: {rep.triangle_count:,}\n"
                f"Hacim: {rep.volume_cm3:.2f} cm³\n"
                f"Tahmini PLA: ~{rep.filament_grams:.1f} g\n"
                f"Tahmini Süre: ~{_format_duration(rep.estimated_minutes)}"
            )
        )
        self._draw_stl_preview()

    def _on_stl_down(self, event: tk.Event) -> None:
        self._stl_drag_last = (event.x, event.y)

    def _on_stl_drag(self, event: tk.Event) -> None:
        if self._stl_drag_last:
            dx, dy = event.x - self._stl_drag_last[0], event.y - self._stl_drag_last[1]
            self.stl_yaw += dx * 0.012
            self.stl_pitch = max(0.1, min(1.45, self.stl_pitch + dy * 0.01))
            self._stl_drag_last = (event.x, event.y)
            self._draw_stl_preview()

    def _draw_stl_preview(self) -> None:
        self.stl_canvas.delete("all")
        cw = max(240, self.stl_canvas.winfo_width())
        ch = max(240, self.stl_canvas.winfo_height())
        _bname, bw, bd, bh = self._selected_bed()

        scale = min(cw, ch) / (max(bw, bd, bh) * 1.55)
        cos_y, sin_y = math.cos(self.stl_yaw), math.sin(self.stl_yaw)
        cos_p, sin_p = math.cos(self.stl_pitch), math.sin(self.stl_pitch)

        def proj(x: float, y: float, z: float) -> Tuple[float, float, float]:
            # STL coords: x=right, y=depth, z=up -> screen
            rx = x * cos_y - y * sin_y
            rz = x * sin_y + y * cos_y
            ry = (z - bh * 0.28) * cos_p - rz * sin_p
            d = (z - bh * 0.28) * sin_p + rz * cos_p
            return (cw / 2.0 + rx * scale, ch / 2.0 - ry * scale, d)

        # Draw PEI printer bed base & build volume cage
        hw, hd = bw / 2.0, bd / 2.0
        bed_pts = [proj(-hw, -hd, 0), proj(hw, -hd, 0), proj(hw, hd, 0), proj(-hw, hd, 0)]
        self.stl_canvas.create_polygon([c for p in bed_pts for c in p[:2]], fill="#2E323A", outline="#18181B", width=2)
        for step in range(-int(hw), int(hw) + 1, 20):
            a, b = proj(step, -hd, 0), proj(step, hd, 0)
            self.stl_canvas.create_line(a[0], a[1], b[0], b[1], fill="#424854")
        for step in range(-int(hd), int(hd) + 1, 20):
            a, b = proj(-hw, step, 0), proj(hw, step, 0)
            self.stl_canvas.create_line(a[0], a[1], b[0], b[1], fill="#424854")

        cage_col = "#DC2626" if (self.current_stl_report and not self.current_stl_report.fits_bed) else "#9CA3AF"
        top_pts = [proj(-hw, -hd, bh), proj(hw, -hd, bh), proj(hw, hd, bh), proj(-hw, hd, bh)]
        for i in range(4):
            j = (i + 1) % 4
            self.stl_canvas.create_line(bed_pts[i][0], bed_pts[i][1], top_pts[i][0], top_pts[i][1], fill=cage_col, dash=(3, 3))
            self.stl_canvas.create_line(top_pts[i][0], top_pts[i][1], top_pts[j][0], top_pts[j][1], fill=cage_col, dash=(3, 3))

        rep = self.current_stl_report
        if not rep:
            self.stl_canvas.create_text(cw / 2, ch * 0.16, text="Yazıcı tablasında görmek için soldan bir STL yükleyin", fill="#57534E", font=("Segoe UI", 10))
            return

        cx = (rep.min_bounds[0] + rep.max_bounds[0]) / 2.0
        cy = (rep.min_bounds[1] + rep.max_bounds[1]) / 2.0
        min_z = rep.min_bounds[2]
        mesh_fill = "#D94826" if rep.fits_bed else "#DC2626"
        mesh_edge = "#9A3018" if rep.fits_bed else "#991B1B"

        draw_tris = []
        for v0, v1, v2 in rep.preview_tris:
            p0 = proj(v0[0] - cx, v0[1] - cy, v0[2] - min_z)
            p1 = proj(v1[0] - cx, v1[1] - cy, v1[2] - min_z)
            p2 = proj(v2[0] - cx, v2[1] - cy, v2[2] - min_z)
            avg_d = (p0[2] + p1[2] + p2[2]) / 3.0
            draw_tris.append((avg_d, p0, p1, p2))
        draw_tris.sort(key=lambda t: t[0])

        for _d, p0, p1, p2 in draw_tris:
            self.stl_canvas.create_polygon(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], fill=mesh_fill, outline=mesh_edge)


def run() -> None:
    app = BrickKitchenApp()
    app.mainloop()
