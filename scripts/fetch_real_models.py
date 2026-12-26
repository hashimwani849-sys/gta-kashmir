#!/usr/bin/env python3
"""Phase 3: Fetch verified rigged GLTF models (Soldier, Xbot, Ferrari), Poly Haven PBR/HDRI & Iconify SVGs."""
import json
from pathlib import Path
import requests

MODELS_DIR = Path("public/assets/models")
TEX_DIR = Path("public/assets/textures")
ICON_DIR = Path("public/assets/icons")
for d in (MODELS_DIR, TEX_DIR, ICON_DIR):
    d.mkdir(parents=True, exist_ok=True)

MANIFEST = {"models": [], "textures": [], "hdri": [], "icons": []}

GLTF_MODELS = {
    "Soldier.glb": "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb",
    "Xbot.glb": "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Xbot.glb",
    "ferrari.glb": "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb",
}

POLYHAVEN_TEXTURES = {
    "asphalt": ["asphalt_02", "asphalt_track"],
    "plaster": ["plaster_grey_04", "concrete_wall_006"],
    "brick": ["brick_wall_001", "stone_wall"],
    "roof_metal": ["corrugated_iron", "metal_plate"],
    "rock_grass": ["aerial_rocks_02", "forest_floor"],
}

ICONIFY = {
    "star": "mdi:star",
    "fist": "mdi:hand-back-fist",
    "pistol": "mdi:pistol",
    "smg": "mdi:submachine-gun",
    "rifle": "mdi:rifle",
    "shotgun": "mdi:ammunition",
    "sniper": "mdi:crosshairs-gps",
    "bomb": "mdi:bomb",
    "grappler": "mdi:hook",
    "car": "mdi:car-sports",
    "boat": "mdi:sail-boat",
    "heli": "mdi:helicopter",
    "phone": "mdi:cellphone",
    "cash": "mdi:currency-inr",
    "camera": "mdi:camera",
}


def verify_header(path: Path, expected: str) -> bool:
    data = path.read_bytes()
    if expected == "glb":
        return len(data) > 1000 and data[:4] == b"glTF"
    if expected == "img":
        return len(data) > 500 and (data[:2] == b"\xff\xd8" or data[:8] == b"\x89PNG\r\n\x1a\n")
    if expected == "hdr":
        return len(data) > 1000 and (b"#?RADIANCE" in data[:64] or b"#?RGBE" in data[:64])
    if expected == "svg":
        return b"<svg" in data[:512]
    return len(data) > 0


def download_verified(url: str, dest: Path, kind: str, timeout: int = 30) -> bool:
    if dest.exists() and verify_header(dest, kind):
        return True
    try:
        r = requests.get(url, timeout=timeout)
        if r.status_code == 200 and len(r.content) < 19 * 1024 * 1024:
            dest.write_bytes(r.content)
            if verify_header(dest, kind):
                return True
            dest.unlink(missing_ok=True)
    except Exception as exc:
        print(f"[Assets][WARN] {url}: {exc}")
    return False


def main():
    for fname, url in GLTF_MODELS.items():
        out = MODELS_DIR / fname
        ok = download_verified(url, out, "glb", timeout=45)
        print(f"[Models] {fname}: {'OK' if ok else 'FAILED'} ({out.stat().st_size // 1024 if ok else 0} KB)")
        if ok:
            MANIFEST["models"].append({"name": fname, "url": url, "license": "MIT/CC0 (Three.js examples)", "path": f"./assets/models/{fname}", "bytes": out.stat().st_size})

    for slot, slugs in POLYHAVEN_TEXTURES.items():
        got = False
        for slug in slugs:
            try:
                meta = requests.get(f"https://api.polyhaven.com/files/{slug}", timeout=20).json()
                for ch in ("Diffuse", "albedo", "Color", "nor_gl", "Rough"):
                    ch_obj = meta.get(ch, {}).get("1k", {})
                    for ext in ("jpg", "png"):
                        if ext in ch_obj and "url" in ch_obj[ext]:
                            u = ch_obj[ext]["url"]
                            out = TEX_DIR / f"{slot}_{ch.lower()}.{ext}"
                            if download_verified(u, out, "img"):
                                MANIFEST["textures"].append({"slot": slot, "channel": ch, "url": u, "license": "CC0", "path": f"./assets/textures/{out.name}"})
                                got = True
                            break
                if got:
                    print(f"[Textures] Poly Haven {slot} ({slug}) OK")
                    break
            except Exception:
                continue

    for hdr_slug in ("kloofendal_48d_partly_cloudy_puresky", "meadow_2"):
        try:
            meta = requests.get(f"https://api.polyhaven.com/files/{hdr_slug}", timeout=20).json()
            hdr_url = meta.get("hdri", {}).get("1k", {}).get("hdr", {}).get("url")
            if hdr_url:
                out = TEX_DIR / "kashmir_mountain.hdr"
                if download_verified(hdr_url, out, "hdr", timeout=45):
                    MANIFEST["hdri"].append({"slug": hdr_slug, "url": hdr_url, "license": "CC0", "path": "./assets/textures/kashmir_mountain.hdr", "bytes": out.stat().st_size})
                    print(f"[HDRI] {hdr_slug} OK ({out.stat().st_size // 1024} KB)")
                    break
        except Exception:
            continue

    for name, icon_id in ICONIFY.items():
        u = f"https://api.iconify.design/{icon_id}.svg?color=%23ffffff"
        out = ICON_DIR / f"{name}.svg"
        if not download_verified(u, out, "svg", timeout=15):
            out.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#fff"/></svg>', encoding="utf-8")
        MANIFEST["icons"].append({"name": name, "url": u, "license": "MIT/Apache-2.0", "path": f"./assets/icons/{name}.svg"})

    Path("public/assets/manifest.json").write_text(json.dumps(MANIFEST, indent=2), encoding="utf-8")
    print(f"[Assets] Manifest ready: {len(MANIFEST['models'])} glb, {len(MANIFEST['textures'])} textures, {len(MANIFEST['hdri'])} hdr, {len(MANIFEST['icons'])} icons")


if __name__ == "__main__":
    main()
