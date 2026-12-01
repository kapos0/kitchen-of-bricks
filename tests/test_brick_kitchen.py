"""Comprehensive unit tests for Brick'kitchen pure-Python core engine."""
from __future__ import annotations

import math
import unittest

from brick_kitchen.core import (
    BRICK_PALETTE,
    PixelGrid,
    Voxel,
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
    match_brick_color,
    merge_voxels_into_bricks,
    quantize_rgba_to_grid,
    split_turnaround_rgba,
    suggest_voxel_profile,
)


def _sample_grid() -> PixelGrid:
    grid = PixelGrid.blank(12)
    for y in range(2, 10):
        for x in range(2, 10):
            cid = "white" if (4 <= x <= 7 and 4 <= y <= 7) else "orange"
            grid.cells[y * 12 + x] = cid
    return grid


class TestBrickKitchenCore(unittest.TestCase):
    def test_36_color_palette_and_neutral_protection(self) -> None:
        self.assertEqual(len(BRICK_PALETTE), 36)
        self.assertEqual(match_brick_color(255, 255, 255).id, "white")
        self.assertEqual(match_brick_color(182, 184, 186).id, "light_gray")
        self.assertEqual(match_brick_color(94, 96, 98).id, "dark_gray")
        self.assertEqual(match_brick_color(16, 17, 19).id, "black")
        # Skin, bright cyan, dark teal outline, and indigo/navy tones must match cleanly
        self.assertIn(match_brick_color(220, 170, 130).id, ("tan", "peach"))
        self.assertEqual(match_brick_color(164, 114, 80).id, "medium_tan")
        self.assertEqual(match_brick_color(45, 224, 208).id, "cyan")
        self.assertEqual(match_brick_color(11, 59, 54).id, "deep_teal")
        self.assertEqual(match_brick_color(20, 160, 165).id, "teal")
        self.assertEqual(match_brick_color(30, 50, 105).id, "navy")
        self.assertEqual(match_brick_color(64, 58, 148).id, "indigo")

    def test_aspect_preserving_tall_transparent_illustration_preserves_limbs_and_face(self) -> None:
        # Synthetic tall 1:2 transparent PNG sprite (e.g. standing character with skin, teal shirt, navy pants, eyes)
        w, h = 64, 128
        buf = bytearray(w * h * 4)  # starts transparent (alpha=0)
        for y in range(h):
            for x in range(w):
                idx = (y * w + x) * 4
                # Head (y: 8..40, x: 16..48)
                if 16 <= x < 48 and 8 <= y < 40:
                    r, g, b = 216, 168, 126  # tan skin
                    if y < 16:
                        r, g, b = 70, 42, 24  # dark brown hair
                    if (22 <= x < 28 or 36 <= x < 42) and 22 <= y < 27:
                        r, g, b = 20, 22, 26  # crisp eyes
                    buf[idx : idx + 4] = bytes((r, g, b, 255))
                # Torso + arms (y: 40..84, x: 6..58)
                elif 6 <= x < 58 and 40 <= y < 84:
                    if 16 <= x < 48:
                        buf[idx : idx + 4] = bytes((22, 158, 164, 255))  # teal shirt
                    elif y < 56:
                        buf[idx : idx + 4] = bytes((22, 158, 164, 255))  # sleeves
                    else:
                        buf[idx : idx + 4] = bytes((216, 168, 126, 255))  # arms
                # Legs (y: 84..122, x: 16..48)
                elif 16 <= x < 48 and 84 <= y < 122:
                    buf[idx : idx + 4] = bytes((30, 50, 100, 255))  # navy pants

        self.assertEqual(detect_source_mode(bytes(buf), w, h), "illustration")
        grid = quantize_rgba_to_grid(bytes(buf), w, h, target_size=24, preserve_aspect=True)
        # Aspect ratio preserved (tall non-square grid, height == 24, width < height)
        self.assertEqual(grid.height, 24)
        self.assertGreaterEqual(grid.width, 10)
        self.assertLess(grid.width, 20)

        colors = {c for c in grid.cells if c is not None}
        self.assertIn("teal", colors)
        self.assertIn("navy", colors)
        self.assertIn("black", colors)
        self.assertTrue("tan" in colors or "peach" in colors)
        # Chunky character should auto-suggest 'blocky' with balanced depth (<= 7)
        self.assertEqual(suggest_voxel_profile(grid, is_illustration=True), "blocky")
        vm = build_voxel_model(grid, profile="blocky")
        self.assertLessEqual(vm.depth, 7)
        # Main body interior voxels (head/torso) must share the crisp front plane (z == vm.depth - 1)
        front_xy = {(v.x, v.y) for v in vm.voxels if v.z == vm.depth - 1}
        self.assertGreater(len(front_xy), len({(v.x, v.y) for v in vm.voxels}) * 0.6)

    def test_pixel_art_native_grid_and_flat_profile(self) -> None:
        # Upscaled 16x16 diagonal pixel-art item (like a sword/wand) rendered at 160x160
        cell = 10
        w = h = 16 * cell
        buf = bytearray(w * h * 4)
        for gy in range(16):
            for gx in range(16):
                dist_diag = abs(gx - gy)
                if dist_diag > 1:
                    continue
                rgb = (45, 224, 208) if dist_diag == 0 else (11, 59, 54)
                for dy in range(cell):
                    for dx in range(cell):
                        p = ((gy * cell + dy) * w + (gx * cell + dx)) * 4
                        buf[p : p + 4] = bytes((rgb[0], rgb[1], rgb[2], 255))

        grid = quantize_rgba_to_grid(bytes(buf), w, h, target_size=24, preserve_aspect=True)
        # Must snap cleanly to native 16x16 instead of 1.5x-aliased 24x24
        self.assertEqual((grid.width, grid.height), (16, 16))
        colors = {c for c in grid.cells if c is not None}
        self.assertEqual(colors, {"cyan", "deep_teal"})
        # Slender diagonal pixel-art item must auto-suggest crisp 2-stud 'flat' profile
        self.assertEqual(suggest_voxel_profile(grid, is_illustration=True), "flat")
        vm = build_voxel_model(grid, profile="flat")
        self.assertEqual(vm.depth, 2)

    def test_crop_box_isolates_selected_region(self) -> None:
        w, h = 64, 64
        buf = bytearray(w * h * 4)
        for y in range(h):
            for x in range(w):
                idx = (y * w + x) * 4
                # Left half red, right half green
                if x < 32:
                    buf[idx : idx + 4] = bytes((210, 40, 35, 255))
                else:
                    buf[idx : idx + 4] = bytes((45, 145, 75, 255))
        grid = quantize_rgba_to_grid(
            bytes(buf),
            w,
            h,
            target_size=16,
            remove_background=False,
            crop_box=(0.55, 0.1, 0.95, 0.9),
        )
        colors = {c for c in grid.cells if c is not None}
        self.assertEqual(colors, {"green"})

    def test_photo_thresholding_and_clean_back_face(self) -> None:
        w = h = 64
        buf = bytearray(w * h * 4)
        for y in range(h):
            for x in range(w):
                idx = (y * w + x) * 4
                r, g, b = 252, 252, 252
                if math.hypot(x - 32, y - 32) <= 22:
                    ripple = 10 if ((x + y) % 2 == 0) else -10
                    r = max(0, min(255, 225 + ripple))
                    g = max(0, min(255, 112 + ripple))
                    b = 42
                    if math.hypot(x - 25, y - 28) <= 2.4 or math.hypot(x - 39, y - 28) <= 2.4:
                        r, g, b = 16, 16, 18
                buf[idx : idx + 4] = bytes((r, g, b, 255))

        grid = quantize_rgba_to_grid(bytes(buf), w, h, target_size=16, source_mode="photo")
        unique_colors = {c for c in grid.cells if c is not None}
        self.assertIn("black", unique_colors)
        self.assertLessEqual(len(unique_colors), 3)

        model = build_voxel_model(grid, profile="sculpted")
        center_z = model.depth // 2
        front_black = sum(1 for v in model.voxels if v.color_id == "black" and v.z >= center_z)
        back_black = sum(1 for v in model.voxels if v.color_id == "black" and v.z < center_z)
        self.assertGreater(front_black, 0)
        self.assertEqual(back_black, 0)

    def test_turnaround_visual_hull_carves_true_3d_depth(self) -> None:
        # Front view: 8x12 standing figure; Side view: wider head (6 deep) and thinner torso (2 deep)!
        front = PixelGrid.blank(8, 12)
        side = PixelGrid.blank(6, 12)
        back = PixelGrid.blank(8, 12)
        for y in range(12):
            for x in range(8):
                front.cells[y * 8 + x] = "tan" if y < 5 else "teal"
                back.cells[y * 8 + x] = "brown" if y < 5 else "teal"
            # Side profile: head occupies full depth 0..5, torso occupies narrow depth 2..3
            z_range = range(0, 6) if y < 5 else range(2, 4)
            for z in z_range:
                side.cells[y * 6 + z] = "tan" if y < 5 else "teal"

        model = build_voxel_model_from_turnaround(front, side, back)
        # Head layer (y=10) should be deeper along Z than torso layer (y=2)
        head_zs = {v.z for v in model.voxels if v.y == 10}
        torso_zs = {v.z for v in model.voxels if v.y == 2}
        self.assertGreater(len(head_zs), len(torso_zs))
        # Back surface of head should use back view color ('brown'), front surface should use 'tan'
        head_front_colors = {v.color_id for v in model.voxels if v.y == 10 and v.z == max(head_zs)}
        head_back_colors = {v.color_id for v in model.voxels if v.y == 10 and v.z == min(head_zs)}
        self.assertEqual(head_front_colors, {"tan"})
        self.assertEqual(head_back_colors, {"brown"})

    def test_split_turnaround_rgba(self) -> None:
        # Three unevenly spaced colored panels on pure white background: valley splitter must cut inside gaps
        w, h = 90, 30
        buf = bytearray([255] * (w * h * 4))
        for y in range(4, 26):
            for x in range(4, 26):  # panel 1 (ends at 26)
                buf[(y * w + x) * 4 : (y * w + x) * 4 + 4] = bytes((200, 40, 40, 255))
            for x in range(36, 56):  # panel 2 (gap 26..36, ends at 56)
                buf[(y * w + x) * 4 : (y * w + x) * 4 + 4] = bytes((40, 160, 60, 255))
            for x in range(66, 86):  # panel 3 (gap 56..66)
                buf[(y * w + x) * 4 : (y * w + x) * 4 + 4] = bytes((40, 60, 200, 255))
        p1, p2, p3 = split_turnaround_rgba(bytes(buf), w, h)
        self.assertEqual(p1[1] + p2[1] + p3[1], w)
        # Cut 1 should land inside gap [26..36] and cut 2 inside gap [56..66]
        self.assertGreaterEqual(p1[1], 26)
        self.assertLessEqual(p1[1], 36)
        self.assertGreaterEqual(p1[1] + p2[1], 56)
        self.assertLessEqual(p1[1] + p2[1], 66)

    def test_brick_merging_and_bom_csv(self) -> None:
        model = build_voxel_model(_sample_grid(), profile="blocky")
        bricks = merge_voxels_into_bricks(model)
        covered = sum(b.span_x * b.span_z for b in bricks)
        self.assertEqual(covered, len(model.voxels))
        self.assertLess(len(bricks), len(model.voxels) * 0.55)
        self.assertTrue(any(b.span_x * b.span_z > 1 for b in bricks))
        bom = build_bom(bricks)
        self.assertEqual(sum(e.count for e in bom), len(bricks))
        csv_text = export_bom_csv(bricks)
        self.assertIn("Tuğla Ölçüsü", csv_text)

    def test_monolithic_floating_detection_and_auto_support(self) -> None:
        voxels = [
            Voxel(0, 0, 0, "red"),
            Voxel(1, 0, 0, "red"),
            Voxel(4, 3, 0, "yellow"),
            Voxel(5, 3, 0, "yellow"),
        ]
        model = VoxelModel(6, 4, 2, voxels, len(voxels), "sculpted")
        bricks = merge_voxels_into_bricks(model)
        self.assertGreaterEqual(len(analyze_supports(model, bricks)), 1)

        fixed = add_auto_supports(model, bricks)
        fixed_bricks = merge_voxels_into_bricks(fixed)
        self.assertEqual(len(analyze_supports(fixed, fixed_bricks)), 0)

    def test_stl_generation_and_printer_bed_analysis(self) -> None:
        grid = _sample_grid()
        model = build_voxel_model(grid, profile="sculpted")
        bricks = merge_voxels_into_bricks(model)

        plate_stl = generate_brick_plate_stl(bricks)
        plate_rep = analyze_binary_stl(plate_stl)
        self.assertGreater(plate_rep.triangle_count, 100)
        self.assertGreater(plate_rep.volume_cm3, 1.0)

        mono_stl = generate_monolithic_stl(model, 6.0)
        mono_rep = analyze_binary_stl(mono_stl, bed_w=220.0, bed_d=220.0, bed_h=250.0)
        self.assertTrue(mono_rep.fits_bed)

        tiny_rep = analyze_binary_stl(mono_stl, bed_w=20.0, bed_d=20.0, bed_h=20.0)
        self.assertFalse(tiny_rep.fits_bed)
        self.assertGreater(len(tiny_rep.overflow_axes), 0)

    def test_transparent_shaded_png_mode_and_uniform_medial_thickness(self) -> None:
        # Shaded 3D transparent PNG (smooth gradients inside opaque body, >=10% alpha background)
        # must still classify as 'illustration' rather than camera 'photo'.
        w, h = 64, 64
        buf = bytearray(w * h * 4)
        for y in range(10, 56):
            for x in range(16, 48):
                p = (y * w + x) * 4
                buf[p] = min(255, 60 + x * 3)
                buf[p + 1] = min(255, 90 + y * 2)
                buf[p + 2] = min(255, 110 + ((x + y) % 40) * 2)
                buf[p + 3] = 255
        self.assertEqual(detect_source_mode(bytes(buf), w, h), "illustration")

        # Medial-axis thickness check: 10x12 solid body + 2-cell-thin side appendage
        grid = PixelGrid.blank(16, 14)
        for y in range(2, 14):
            for x in range(6, 16):
                grid.cells[y * 16 + x] = "teal"
        for y in range(7, 9):
            for x in range(0, 6):
                grid.cells[y * 16 + x] = "dark_gray"

        model = build_voxel_model(grid, profile="blocky")
        corner_zs = {v.z for v in model.voxels if v.x == 6 and v.y == 11}
        center_zs = {v.z for v in model.voxels if v.x == 10 and v.y == 6}
        appendage_zs = {v.z for v in model.voxels if v.x == 1 and v.y == 6}
        self.assertEqual(len(corner_zs), len(center_zs))
        self.assertGreaterEqual(len(center_zs), 3)
        self.assertEqual(len(appendage_zs), 2)

    def test_real_photo_bottom_protection_hole_punch_and_clean_back(self) -> None:
        # 1) Opaque photo with red subject touching bottom-center and enclosed background ring hole
        w, h = 80, 80
        buf = bytearray(w * h * 4)
        for y in range(h):
            for x in range(w):
                # Cool gray-blue wall background
                r, g, b = 192, 200, 210
                # Subject: red torso touching bottom-center + orange ring with background hole inside
                if y >= 36 and 18 <= x <= 62:
                    r, g, b = 205, 42, 38
                dx, dy = x - 40, y - 24
                d2 = dx * dx + dy * dy
                if 36 <= d2 <= 225:  # hollow ring (hole radius 6, outer radius 15)
                    r, g, b = 230, 130, 45
                p = (y * w + x) * 4
                buf[p : p + 4] = bytes((r, g, b, 255))

        grid = quantize_rgba_to_grid(bytes(buf), w, h, target_size=24, remove_background=True, source_mode="photo")
        red_cells = sum(1 for c in grid.cells if c in ("red", "dark_red"))
        self.assertGreater(red_cells, 40)  # bottom-touching torso preserved!
        # Center of hollow ring (y=24 inside cropped y=9..79 -> ~21% from top) should be punched out (None)
        ring_center = grid.get_pixel(grid.width // 2, round(grid.height * 0.21))
        self.assertIsNone(ring_center)

        # 2) Multi-color eye+pupil cluster on a shaded 2-tone face must NOT appear on back face
        face = PixelGrid.blank(12, 12)
        for y in range(12):
            for x in range(12):
                face.cells[y * 12 + x] = "tan" if x < 6 else "medium_tan"
        face.cells[5 * 12 + 4] = "white"
        face.cells[5 * 12 + 5] = "black"
        model = build_voxel_model(face, profile="blocky")
        min_z = min(v.z for v in model.voxels)
        back_eye_voxels = [v for v in model.voxels if v.z == min_z and v.color_id in ("white", "black")]
        self.assertEqual(len(back_eye_voxels), 0)


if __name__ == "__main__":
    unittest.main()
