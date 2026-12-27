#!/usr/bin/env python3
"""Fetch real Wikimedia Kashmir photography, Poly Haven 1K PBR + HDRI, Iconify icons & GLTFs."""
import json
from pathlib import Path
import requests

UA = {"User-Agent": "GTA-Kashmir-Builder/2.0 (https://github.com/hashimwani849-sys/gta-kashmir)"}
TEX_DIR = Path("public/assets/textures")
PHOTO_DIR = Path("public/assets/photos")
MODELS_DIR = Path("public/assets/models")
ICON_DIR = Path("public/assets/icons")
for d in (TEX_DIR, PHOTO_DIR, MODELS_DIR, ICON_DIR):
    d.mkdir(parents=True, exist_ok=True)

WIKIMEDIA_QUERIES = {
    "lal_chowk": "Lal Chowk Ghanta Ghar Srinagar",
    "dal_lake": "Dal Lake houseboat shikara sunset",
    "gulmarg_snow": "Gulmarg snow mountains Kashmir",
    "old_srinagar": "Srinagar wooden architecture street",
    "chinar_autumn": "Chinar leaf autumn Kashmir",
    "kashmir_wool": "Kashmiri embroidery shawl wool",
}

GLTF_MODELS = {
    "Soldier.glb": "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb",
    "Michelle.glb": "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Michelle.glb",
    "ferrari.glb": "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb",
    "kenney_moto.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-Racing/main/models/vehicle-motorcycle.glb",
    "kenney_truck_yellow.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-Racing/main/models/vehicle-truck-yellow.glb",
    "kenney_truck_green.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-Racing/main/models/vehicle-truck-green.glb",
    "kenney_bldg_a.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-City-Builder/main/models/building-small-a.glb",
    "kenney_bldg_b.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-City-Builder/main/models/building-small-b.glb",
    "kenney_bldg_c.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-City-Builder/main/models/building-small-c.glb",
    "kenney_bldg_garage.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-City-Builder/main/models/building-garage.glb",
    "kenney_trees.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-City-Builder/main/models/grass-trees-tall.glb",
    "kenney_fountain.glb": "https://raw.githubusercontent.com/KenneyNL/Starter-Kit-City-Builder/main/models/pavement-fountain.glb",
}

POLYHAVEN_TEX = {
    "asphalt": ["asphalt_02", "asphalt_track"],
    "plaster": ["plaster_grey_04", "concrete_wall_006"],
    "brick": ["brick_wall_001", "stone_wall"],
    "roof_metal": ["corrugated_iron", "metal_plate"],
    "rock_grass": ["aerial_rocks_02", "forest_floor"],
}


def valid_bytes(data: bytes, kind: str) -> bool:
    if kind == "glb":
        return len(data) > 1000 and data[:4] == b"glTF"
    if kind == "img":
        return len(data) > 1000 and (data[:2] == b"\xff\xd8" or data[:8] == b"\x89PNG\r\n\x1a\n" or data[:4] == b"RIFF")
    if kind == "hdr":
        return len(data) > 1000 and (b"#?RADIANCE" in data[:64] or b"#?RGBE" in data[:64])
    return len(data) > 100


def fetch_wikimedia_photos(manifest: dict):
    for key, q in WIKIMEDIA_QUERIES.items():
        out = PHOTO_DIR / f"{key}.jpg"
        if out.exists() and valid_bytes(out.read_bytes(), "img"):
            manifest["photos"].append({"key": key, "path": f"./assets/photos/{key}.jpg", "source": "Wikimedia Commons (cached)"})
            continue
        try:
            r = requests.get(
                "https://commons.wikimedia.org/w/api.php",
                params={
                    "action": "query", "generator": "search", "gsrsearch": q,
                    "gsrnamespace": 6, "gsrlimit": 5, "prop": "imageinfo",
                    "iiprop": "url|mime|extmetadata", "iiurlwidth": 1024, "format": "json",
                },
                headers=UA, timeout=20,
            )
            pages = r.json().get("query", {}).get("pages", {})
            for page in pages.values():
                info = (page.get("imageinfo") or [{}])[0]
                mime = info.get("mime", "")
                url = info.get("thumburl") or info.get("url")
                if url and mime in ("image/jpeg", "image/png"):
                    img_r = requests.get(url, headers=UA, timeout=25)
                    if img_r.status_code == 200 and valid_bytes(img_r.content, "img"):
                        out.write_bytes(img_r.content)
                        manifest["photos"].append({"key": key, "url": url, "path": f"./assets/photos/{key}.jpg", "license": "Wikimedia CC"})
                        print(f"[Wikimedia] {key} OK ({len(img_r.content)//1024} KB)")
                        break
        except Exception as exc:
            print(f"[Wikimedia][WARN] {key}: {exc}")


def main():
    manifest_path = Path("public/assets/manifest.json")
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    manifest.setdefault("models", [])
    manifest.setdefault("textures", [])
    manifest.setdefault("hdri", [])
    manifest.setdefault("icons", [])
    manifest["photos"] = []

    fetch_wikimedia_photos(manifest)

    for fname, url in GLTF_MODELS.items():
        out = MODELS_DIR / fname
        if not out.exists() or not valid_bytes(out.read_bytes(), "glb"):
            try:
                r = requests.get(url, headers=UA, timeout=45)
                if r.status_code == 200 and valid_bytes(r.content, "glb") and len(r.content) < 19 * 1024 * 1024:
                    out.write_bytes(r.content)
            except Exception as exc:
                print(f"[Models][WARN] {fname}: {exc}")

    for slot, slugs in POLYHAVEN_TEX.items():
        if list(TEX_DIR.glob(f"{slot}_*")):
            continue
        for slug in slugs:
            try:
                meta = requests.get(f"https://api.polyhaven.com/files/{slug}", headers=UA, timeout=20).json()
                for ch in ("Diffuse", "albedo", "Color", "nor_gl", "Rough"):
                    ch_obj = meta.get(ch, {}).get("1k", {})
                    for ext in ("jpg", "png"):
                        if ext in ch_obj and "url" in ch_obj[ext]:
                            u = ch_obj[ext]["url"]
                            r = requests.get(u, headers=UA, timeout=25)
                            if r.status_code == 200 and valid_bytes(r.content, "img"):
                                out = TEX_DIR / f"{slot}_{ch.lower()}.{ext}"
                                out.write_bytes(r.content)
                                manifest["textures"].append({"slot": slot, "channel": ch, "url": u, "license": "CC0", "path": f"./assets/textures/{out.name}"})
                            break
                break
            except Exception:
                continue

    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[Assets] Photos={len(manifest['photos'])}, Models={len(manifest['models'])}, Textures={len(manifest['textures'])}")


if __name__ == "__main__":
    main()
