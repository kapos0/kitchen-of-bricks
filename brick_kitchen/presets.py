"""Built-in starter pixel models for Brick'kitchen."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional

from .core import PixelGrid

_CHAR_MAP: Dict[str, Optional[str]] = {
    ".": None,
    "W": "white",
    "L": "light_gray",
    "D": "dark_gray",
    "K": "black",
    "R": "red",
    "O": "orange",
    "Y": "yellow",
    "C": "cream",
    "M": "caramel",
    "B": "brown",
    "G": "green",
    "T": "mint",
    "S": "sky",
    "U": "blue",
    "P": "purple",
    "I": "pink",
    "E": "peach",
    "N": "navy",
    "Q": "teal",
}


def _parse_art(rows: List[str]) -> PixelGrid:
    h = len(rows)
    w = max(len(r) for r in rows)
    cells: List[Optional[str]] = []
    for row in rows:
        padded = row.ljust(w, ".")
        for ch in padded:
            cells.append(_CHAR_MAP.get(ch))
    return PixelGrid(w, h, cells)


@dataclass(frozen=True)
class PresetModel:
    id: str
    name: str
    subtitle: str
    profile: str
    grid: PixelGrid


PRESET_MODELS: List[PresetModel] = [
    PresetModel(
        id="sevimli-kedi",
        name="Sevimli Kedi",
        subtitle="Turuncu kedi figürü",
        profile="sculpted",
        grid=_parse_art([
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
        ]),
    ),
    PresetModel(
        id="sevimli-penguen",
        name="Minik Penguen",
        subtitle="Siyah-beyaz penguen",
        profile="sculpted",
        grid=_parse_art([
            ".....KKKKKK.....",
            "...KKKKKKKKKK...",
            "..KKKKKKKKKKKK..",
            "..KKKWWKKWWKKK..",
            "..KKWKKWWKKWKK..",
            "..KKWWWWWWWWKK..",
            "..KKWIIYYIIWKK..",
            "..KKKWWYYWWKKK..",
            ".KKKKWWWWWWKKKK.",
            ".KKKWWWWWWWWKKK.",
            ".KKKWWWWWWWWKKK.",
            ".KKKWWWWWWWWKKK.",
            "..KKWWWWWWWWKK..",
            "...KKWWWWWWKK...",
            "...KKKKKKKKKK...",
            "...OOO....OOO...",
        ]),
    ),
    PresetModel(
        id="kalpli-blok",
        name="Kalpli Blok",
        subtitle="Kırmızı kalpli desen",
        profile="blocky",
        grid=_parse_art([
            ".CCCCCCCCCCCCCC.",
            ".CCCCCCCCCCCCCC.",
            ".UUUUUUUUUUUUUU.",
            ".CCCCCCCCCCCCCC.",
            ".CCCCRRCCRRCCCC.",
            ".CCCRRRRRRRRCCC.",
            ".CCCRRRRRRRRCCC.",
            ".CCCCRRRRRRCCCC.",
            ".CCCCCRRRRCCCCC.",
            ".CCCCCCRRCCCCCC.",
            ".CCCCCCCCCCCCCC.",
            ".UUUUUUUUUUUUUU.",
            ".SSSSSSSSSSSSSS.",
            ".UUUUUUUUUUUUUU.",
            ".CCCCCCCCCCCCCC.",
            ".CCCCCCCCCCCCCC.",
        ]),
    ),
    PresetModel(
        id="minik-robot",
        name="Minik Robot",
        subtitle="Antenli masaüstü robot",
        profile="blocky",
        grid=_parse_art([
            ".......OO.......",
            ".......LL.......",
            "....SSSSSSSS....",
            "...SWWWWWWWWS...",
            "...SWKKSWKKWS...",
            "...SWWWWWWWWS...",
            "...SWWOOOOOWS...",
            "....SSSSSSSS....",
            "......DDDD......",
            "..TTSSSSSSSSST..",
            "..TTSWWWWWWSTT..",
            "..TTSWROOOWSTT..",
            "..TTSWWWWWWSTT..",
            "....SSSSSSSS....",
            "....DDD..DDD....",
            "...DDDD..DDDD...",
        ]),
    ),
]
