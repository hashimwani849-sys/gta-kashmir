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
    y0, x0 = int(0.865 * h), int(0.735 * w)
    mask[y0:h, x0:w] = 255
    # Bottom-left copyright line on slide 1
    if slide_idx == 1:
        mask[int(0.958 * h):h, 0:int(0.38 * w)] = 255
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
    h, w = bgr.shape[:2]
    alpha = None

    if HAS_REMBG:
        try:
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            rgba = np.array(rembg_remove(Image.fromarray(rgb)))
            alpha = rgba[:, :, 3]
        except Exception:
            alpha = None

    if alpha is None:
        # GrabCut seeded on central hero subject (excluding top-left GTA Kashmir logo)
        gc_mask = np.full((h, w), cv2.GC_PR_BGD, dtype=np.uint8)
        gc_mask[0:int(0.45 * h), 0:int(0.24 * w)] = cv2.GC_BGD  # Keep logo on static/bg cleanly
        gc_mask[int(0.14 * h):int(0.95 * h), int(0.22 * w):int(0.84 * w)] = cv2.GC_PR_FGD
        gc_mask[int(0.32 * h):int(0.88 * h), int(0.34 * w):int(0.68 * w)] = cv2.GC_FGD
        bgd_model = np.zeros((1, 65), np.float64)
        fgd_model = np.zeros((1, 65), np.float64)
        try:
            cv2.grabCut(bgr, gc_mask, None, bgd_model, fgd_model, 3, cv2.GC_INIT_WITH_MASK)
            alpha = np.where((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
        except Exception:
            return None, None

    # Exclude top-left logo box from moving foreground so logo never tears
    alpha[0:int(0.46 * h), 0:int(0.25 * w)] = 0
    fg_frac = float(np.count_nonzero(alpha > 128)) / float(h * w)
    if fg_frac < 0.12 or fg_frac > 0.72:
        return None, None

    # Clean 1.5px feathered edges
    alpha_soft = cv2.GaussianBlur(alpha, (5, 5), 1.5)
    rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGBA)
    rgba[:, :, 3] = alpha_soft

    # Dilate mask by 12px and inpaint background so counter-drift never reveals ghost halo
    dilated = cv2.dilate((alpha > 100).astype(np.uint8) * 255, np.ones((15, 15), np.uint8), iterations=1)
    bg_clean = cv2.inpaint(bgr, dilated, 11, cv2.INPAINT_TELEA)
    return rgba, bg_clean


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
