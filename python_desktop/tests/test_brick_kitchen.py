"""Automated unit tests for Brick'kitchen Python core engine."""
from __future__ import annotations

import unittest

from brick_kitchen.core import (
    PixelGrid,
    Voxel,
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


def _sample_grid() -> PixelGrid:
    grid = PixelGrid.blank(12)
    for y in range(2, 10):
        for x in range(2, 10):
            cid = "white" if (4 <= x <= 7 and 4 <= y <= 7) else "orange"
            grid.cells[y * 12 + x] = cid
    return grid


class TestBrickKitchenCore(unittest.TestCase):
    def test_neutral_color_protection(self) -> None:
        self.assertEqual(match_brick_color(255, 255, 255).id, "white")
        self.assertEqual(match_brick_color(178, 180, 182).id, "light_gray")
        self.assertEqual(match_brick_color(94, 96, 98).id, "dark_gray")
        self.assertEqual(match_brick_color(16, 17, 19).id, "black")
        self.assertEqual(match_brick_color(215, 42, 36).id, "red")

    def test_hollow_reduces_voxels_and_preserves_shell(self) -> None:
        grid = _sample_grid()
        solid = build_voxel_model(grid, style="sculpture", is_hollow=False)
        hollow = build_voxel_model(grid, style="sculpture", is_hollow=True)
        self.assertGreater(len(solid.voxels), 0)
        self.assertLess(len(hollow.voxels), len(solid.voxels))
        self.assertEqual(hollow.solid_voxel_count, len(solid.voxels))

    def test_brick_merging_consolidates_voxels(self) -> None:
        model = build_voxel_model(_sample_grid(), style="figure", is_hollow=False)
        bricks = merge_voxels_into_bricks(model)
        covered = sum(b.span_x * b.span_z for b in bricks)
        self.assertEqual(covered, len(model.voxels))
        self.assertLess(len(bricks), len(model.voxels) * 0.55)
        self.assertTrue(any(b.span_x * b.span_z > 1 for b in bricks))

    def test_floating_detection_and_auto_support(self) -> None:
        voxels = [
            Voxel(0, 0, 0, "red"),
            Voxel(1, 0, 0, "red"),
            Voxel(4, 3, 0, "yellow"),
            Voxel(5, 3, 0, "yellow"),
        ]
        model = VoxelModel(6, 4, 2, voxels, len(voxels), False, "figure")
        bricks = merge_voxels_into_bricks(model)
        self.assertGreaterEqual(len(analyze_supports(model, bricks)), 1)

        fixed = add_auto_supports(model, bricks)
        fixed_bricks = merge_voxels_into_bricks(fixed)
        self.assertEqual(len(analyze_supports(fixed, fixed_bricks)), 0)

    def test_pixel_editing_operations(self) -> None:
        g = PixelGrid.blank(8).set_pixel(1, 2, "blue", mirror=True)
        self.assertEqual(g.cells[2 * 8 + 1], "blue")
        self.assertEqual(g.cells[2 * 8 + 6], "blue")
        filled = g.flood_fill(0, 0, "cream")
        self.assertEqual(filled.cells.count(None), 0)
        flipped = PixelGrid.blank(4).set_pixel(0, 0, "red").flip_horizontal()
        self.assertEqual(flipped.cells[3], "red")

    def test_stl_generation_and_analysis_mode_a_and_b(self) -> None:
        grid = _sample_grid()
        solid = build_voxel_model(grid, style="figure", is_hollow=False)
        hollow = build_voxel_model(grid, style="figure", is_hollow=True)
        bricks = merge_voxels_into_bricks(solid)

        plate_stl = generate_brick_plate_stl(bricks)
        plate_rep = analyze_binary_stl(plate_stl)
        self.assertGreater(plate_rep.triangle_count, 100)
        self.assertGreater(plate_rep.volume_cm3, 1.0)

        mono_solid_rep = analyze_binary_stl(generate_monolithic_stl(solid, 6.0))
        mono_hollow_rep = analyze_binary_stl(generate_monolithic_stl(hollow, 6.0))
        self.assertLess(mono_hollow_rep.volume_cm3, mono_solid_rep.volume_cm3)
        self.assertTrue(mono_solid_rep.fits_bed)

    def test_photo_thresholding_and_clean_back_face(self) -> None:
        import math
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

        grid = quantize_rgba_to_grid(bytes(buf), w, h, target_size=16)
        unique_colors = {c for c in grid.cells if c is not None}
        self.assertIn("black", unique_colors)
        self.assertLessEqual(len(unique_colors), 3)

        model = build_voxel_model(grid, style="figure", is_hollow=False)
        center_z = model.depth // 2
        front_black = sum(1 for v in model.voxels if v.color_id == "black" and v.z >= center_z)
        back_black = sum(1 for v in model.voxels if v.color_id == "black" and v.z < center_z)
        self.assertGreater(front_black, 0)
        self.assertEqual(back_black, 0)


if __name__ == "__main__":
    unittest.main()
