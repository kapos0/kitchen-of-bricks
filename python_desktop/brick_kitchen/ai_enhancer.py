"""Cross-platform local Gemini API configuration & image enhancement client."""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Optional

STYLE_PROMPTS = {
    "minecraft_voxel": (
        "Isolate ONLY the single main subject of this photo and redraw it as a clean, adorable Minecraft-style "
        "blocky voxel figurine centered on a 100% pure flat solid white (#FFFFFF) background. Zero background objects, "
        "zero floor shadows, zero gradients, zero messy outlines or floating specks. Use 6 to 8 crisp flat solid "
        "colors with clear bold silhouette and readable face, straight front orthographic view ready for 3D brick building."
    ),
    "lego_style": (
        "Isolate ONLY the single main subject of this photo and redraw it as a cute, simplified LEGO brick toy figurine "
        "centered on a 100% pure flat solid white (#FFFFFF) background. Remove all clutter, scenery, and cast shadows "
        "completely. Simplify textures and faces into 6 to 8 bold flat solid plastic colors with a cohesive chunky "
        "silhouette and clean edges, straight front view."
    ),
    "cute_voxel": (
        "Isolate ONLY the single main subject of this photo and redraw it as a charming chibi voxel collectible figurine "
        "centered on a 100% pure flat solid white (#FFFFFF) background. Zero background scenery, zero ground shadows, "
        "zero wispy thin hairs or floating pieces. Use chunky cute proportions, crisp thick silhouette, and 6 to 7 flat "
        "unshaded solid colors, straight front view."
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


def enhance_image_with_gemini(image_bytes: bytes, mime_type: str, style_id: str, api_key: Optional[str] = None) -> bytes:
    key = (api_key or load_saved_api_key()).strip()
    if not key:
        raise RuntimeError(
            "Gemini API anahtarı bulunamadı. Lütfen Ayarlar > Gemini API Anahtarı bölümünden kendi anahtarınızı kaydedin."
        )
    if style_id not in STYLE_PROMPTS:
        raise ValueError(f"Bilinmeyen AI stili: {style_id}")

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=key)
    response = client.models.generate_content(
        model="gemini-3.1-flash-lite-image",
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            STYLE_PROMPTS[style_id],
        ],
    )
    for part in response.candidates[0].content.parts:
        if getattr(part, "inline_data", None) and part.inline_data.data:
            return part.inline_data.data
    raise RuntimeError("Gemini API yanıtında görsel verisi bulunamadı.")
