#!/usr/bin/env python3
"""Clean the 4 GTA Kashmir opening slides (inpaint watermarks/bars, 35mm grain, vignette, 2.5D fg/bg)."""
import json
from pathlib import Path
import cv2
import numpy as np
from PIL import Image

RAW_DIR = Path("public/assets/opening/raw")
OUT_DIR = Path("public/assets/opening")
OUT_DIR.mkdir(parents=True, exist_ok=True)

try:
    from rembg import remove as rembg_remove
    HAS_REMBG = True
except Exception:
    HAS_REMBG = False


def build_cleanup_mask(h: int, w: int, slide_idx: int) -> np.ndarray:
    mask = np.zeros((h, w), dtype=np.uint8)
    # Bottom-right "LOADING STORY MODE... 18%" bar + circular spinner + Gemini sparkle
    y0, x0 = int(0.855 * h), int(0.725 * w)
    mask[y0:h, x0:w] = 255
    # Bottom-left copyright line on slide 1
    if slide_idx == 1:
        mask[int(0.945 * h):h, 0:int(0.42 * w)] = 255
    return mask


def apply_cinema_grade(bgr: np.ndarray, seed: int) -> np.ndarray:
    h, w = bgr.shape[:2]
    f = bgr.astype(np.float32)
    # Subtle lifted matte blacks
    f = f * 0.965 + 4.5
    # Gentle outer 12% cinema vignette
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx - w * 0.5) / (w * 0.5)
    ny = (yy - h * 0.5) / (h * 0.5)
    r = np.sqrt(nx * nx + ny * ny)
    vig = 1.0 - 0.18 * np.clip((r - 0.62) / 0.78, 0.0, 1.0) ** 1.6
    f *= vig[:, :, None]
    # Micro 35mm film grain (~3%)
    rng = np.random.default_rng(seed)
    grain = rng.normal(0.0, 4.2, (h, w, 1)).astype(np.float32)
    f = np.clip(f + grain, 0, 255).astype(np.uint8)
    return f


def extract_fg_bg(bgr: np.ndarray, slide_idx: int):
    """Extract 2.5D parallax fg/bg ONLY via rembg with strict halo-free quality gate.
    Never uses grabCut so there are zero smudged background artifacts."""
    if not HAS_REMBG:
        return None, None
    h, w = bgr.shape[:2]
    try:
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        rgba = np.array(rembg_remove(Image.fromarray(rgb)))
        alpha = rgba[:, :, 3]
    except Exception:
        return None, None

    # Exclude top-left logo box from moving foreground so logo never tears
    alpha[0:int(0.46 * h), 0:int(0.25 * w)] = 0
    fg_frac = float(np.count_nonzero(alpha > 128)) / float(h * w)
    if fg_frac < 0.14 or fg_frac > 0.50:
        return None, None

    # Quality gate: reject fragmented masks with many small holes/islands
    num_labels, _ = cv2.connectedComponents((alpha > 128).astype(np.uint8))
    if num_labels > 18:
        return None, None

    # Erode 1px then 1.5px feather to prevent white halos
    eroded = cv2.erode(alpha, np.ones((3, 3), np.uint8), iterations=1)
    alpha_soft = cv2.GaussianBlur(eroded, (5, 5), 1.5)
    out_rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGBA)
    out_rgba[:, :, 3] = alpha_soft

    dilated = cv2.dilate((alpha > 100).astype(np.uint8) * 255, np.ones((15, 15), np.uint8), iterations=1)
    bg_clean = cv2.inpaint(bgr, dilated, 11, cv2.INPAINT_TELEA)
    return out_rgba, bg_clean


def main():
    manifest = {"has_rembg": HAS_REMBG, "slides": []}
    for i in range(1, 5):
        raw_path = RAW_DIR / f"slide{i}.png"
        if not raw_path.exists():
            print(f"[OpeningPrep][WARN] Missing {raw_path}")
            continue
        bgr = cv2.imread(str(raw_path))
        if bgr is None:
            print(f"[OpeningPrep][WARN] Unreadable {raw_path}")
            continue

        h, w = bgr.shape[:2]
        mask = build_cleanup_mask(h, w, i)
        cleaned = cv2.inpaint(bgr, mask, 9, cv2.INPAINT_TELEA)

        # Resize to max 1920x1080 and apply 35mm cinema grade
        if w > 1920 or h > 1080:
            cleaned = cv2.resize(cleaned, (1920, 1080), interpolation=cv2.INTER_LANCZOS4)
        graded = apply_cinema_grade(cleaned, seed=100 + i)

        clean_out = OUT_DIR / f"slide{i}_clean.webp"
        Image.fromarray(cv2.cvtColor(graded, cv2.COLOR_BGR2RGB)).save(clean_out, "WEBP", quality=90)

        rgba_fg, bgr_bg = (extract_fg_bg(graded, i) if HAS_REMBG else (None, None))
        entry = {"id": f"slide{i}", "clean": f"./assets/opening/slide{i}_clean.webp", "parallax": False}
        if rgba_fg is not None and bgr_bg is not None:
            fg_out = OUT_DIR / f"slide{i}_fg.webp"
            bg_out = OUT_DIR / f"slide{i}_bg.webp"
            Image.fromarray(rgba_fg, "RGBA").save(fg_out, "WEBP", quality=90)
            Image.fromarray(cv2.cvtColor(bgr_bg, cv2.COLOR_BGR2RGB)).save(bg_out, "WEBP", quality=90)
            entry.update({"parallax": True, "fg": f"./assets/opening/slide{i}_fg.webp", "bg": f"./assets/opening/slide{i}_bg.webp"})
            print(f"[OpeningPrep] slide{i}: cleaned + 2.5D fg/bg extracted ({clean_out.stat().st_size//1024} KB)")
        else:
            print(f"[OpeningPrep] slide{i}: cleaned + Ken Burns fallback ({clean_out.stat().st_size//1024} KB)")
        manifest["slides"].append(entry)

    OUT_DIR.joinpath("opening_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
