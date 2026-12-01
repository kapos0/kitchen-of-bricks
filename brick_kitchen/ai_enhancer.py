"""Local-only Gemini AI image enhancement & orthographic 3-view turnaround generator.

No external accounts or third-party APIs: uses ONLY the user's own Gemini API key
stored locally in the user's OS config directory.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import threading
from typing import Dict, Optional, Tuple

AI_STYLES: Tuple[Tuple[str, str, str], ...] = (
    (
        "turnaround_3d",
        "Gerçek 3B Çok Açılı (Ön + Yan + Arka)",
        "Tek fotoğraftan 3 açılı çizim üretip gerçek 3B hacim çıkarır",
    ),
    (
        "minecraft_voxel",
        "Minecraft Voxel",
        "Keskin kübik bloklu ön görünüm",
    ),
    (
        "lego_style",
        "Lego Tarzı",
        "Parlak oyuncak figür sadeliği",
    ),
    (
        "cute_voxel",
        "Sevimli Voxel",
        "Yumuşak şirin chibi oranlar",
    ),
)

STYLE_PROMPTS: Dict[str, str] = {
    "turnaround_3d": (
        "Redraw the single main subject of this photo as a clean, adorable, straight-standing voxel/LEGO collectible figurine "
        "in a strict orthographic 3-view turnaround sheet on a 100% pure flat solid white (#FFFFFF) background with wide clean white gaps between panels: "
        "LEFT = straight dead-on FRONT view facing directly forward (symmetrical upright pose, clear bold eyes/face), "
        "CENTER = straight RIGHT-SIDE profile view facing right, RIGHT = straight BACK view. "
        "CRITICAL: straighten any angled 3/4 input pose into strict orthographic alignment; all 3 views MUST share the EXACT same vertical height and ground baseline, "
        "zero perspective tilt, zero cast shadows, zero divider lines or text, 6 to 10 crisp flat solid colors."
    ),
    "minecraft_voxel": (
        "Redraw the single main subject of this photo straightened into a symmetrical, dead-on straight FRONT orthographic view "
        "(facing directly at the camera, NOT angled 3/4) as a crisp Minecraft-style blocky voxel figurine centered on a 100% pure flat solid white (#FFFFFF) background. "
        "Make the eyes, face, and main silhouette super bold, clear, and symmetrical; zero background objects, zero floor shadows, zero gradients, 6 to 9 flat solid colors."
    ),
    "lego_style": (
        "Redraw the single main subject of this photo straightened into a dead-on straight FRONT orthographic view "
        "(facing directly at the camera, symmetrical upright pose) as a cute LEGO BrickHeadz-style toy figurine centered on a 100% pure flat solid white (#FFFFFF) background. "
        "Remove all clutter and cast shadows. Use bold readable eyes/face, chunky cohesive silhouette, and 6 to 9 crisp flat solid plastic colors."
    ),
    "cute_voxel": (
        "Redraw the single main subject of this photo straightened into a dead-on straight FRONT orthographic view "
        "(facing directly forward, cute symmetrical chibi pose) as a charming voxel collectible figurine centered on a 100% pure flat solid white (#FFFFFF) background. "
        "Zero background scenery, zero ground shadows, zero wispy thin strands; use bold clear eyes, chunky cute proportions, and 6 to 8 flat solid colors."
    ),
}


def get_config_path() -> Path:
    if os.name == "nt":
        base = Path(os.environ.get("APPDATA", Path.home()))
        return base / "BrickKitchen" / "config.json"
    return Path.home() / ".config" / "brick_kitchen" / "config.json"


def load_saved_api_key() -> str:
    env_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if env_key:
        return env_key
    cfg_path = get_config_path()
    if cfg_path.exists():
        try:
            data = json.loads(cfg_path.read_text(encoding="utf-8"))
            return str(data.get("gemini_api_key", "")).strip()
        except Exception:
            return ""
    return ""


def save_api_key(api_key: str) -> Path:
    cfg_path = get_config_path()
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    cfg_path.write_text(json.dumps({"gemini_api_key": api_key.strip()}, indent=2), encoding="utf-8")
    try:
        os.chmod(cfg_path, 0o600)
    except OSError:
        pass
    return cfg_path


def enhance_image_with_gemini(
    image_bytes: bytes,
    mime_type: str,
    style_id: str,
    api_key: Optional[str] = None,
    cancel_event: Optional[threading.Event] = None,
) -> bytes:
    key = (api_key or load_saved_api_key()).strip()
    if not key:
        raise RuntimeError(
            "Gemini API anahtarı kayıtlı değil. Sağ üstteki 'Gemini API Anahtarı' butonundan kendi anahtarınızı girip yerel olarak kaydedebilirsiniz."
        )
    if style_id not in STYLE_PROMPTS:
        raise ValueError(f"Bilinmeyen AI stili: {style_id}")
    if cancel_event and cancel_event.is_set():
        raise InterruptedError("AI işlemi kullanıcı tarafından iptal edildi.")

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=key)
    aspect = "16:9" if style_id == "turnaround_3d" else "1:1"
    response = client.models.generate_content(
        model="gemini-3.1-flash-lite-image",
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            STYLE_PROMPTS[style_id],
        ],
        config=types.GenerateContentConfig(
            image_config=types.ImageConfig(aspect_ratio=aspect),
        ),
    )

    if cancel_event and cancel_event.is_set():
        raise InterruptedError("AI işlemi kullanıcı tarafından iptal edildi.")

    candidates = getattr(response, "candidates", None) or []
    if candidates and getattr(candidates[0], "content", None):
        for part in candidates[0].content.parts:
            if getattr(part, "inline_data", None) and part.inline_data.data:
                return part.inline_data.data
    raise RuntimeError("Gemini API yanıtında görsel verisi üretilemedi. Farklı bir fotoğraf veya stil deneyin.")
