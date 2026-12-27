#!/usr/bin/env python3
"""Clean the 4 GTA Kashmir opening slides (inpaint watermarks/bars, 35mm grain, vignette, 2.5D fg/bg).

Runs locally with Pillow + NumPy. In CI (GitHub Actions) OpenCV + rembg are also installed, which
unlocks true foreground/background parallax layer extraction. Either way the script always emits
slideN_clean.webp + opening_manifest.json.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

RAW_DIR = Path("public/assets/opening/raw")
OUT_DIR = Path("public/assets/opening")
OUT_DIR.mkdir(parents=True, exist_ok=True)

try:
    import cv2  # noqa: F401  (optional, used below when available)
    HAS_CV2 = True
except Exception:
    HAS_CV2 = False

try:
    from rembg import remove as rembg_remove  # noqa: F401
    HAS_REMBG = True
except Exception:
    HAS_REMBG = False


# --------------------------------------------------------------------------- cleanup regions (fractions of h/w)

def cleanup_mask(h: int, w: int, slide_idx: int) -> np.ndarray:
    """White = region to remove. Bottom-right LOADING bar/spinner/sparkle on all slides;
    bottom-left copyright text on slide 1 only."""
    mask = np.zeros((h, w), dtype=np.uint8)
    y0, x0 = int(0.84 * h), int(0.70 * w)
    mask[y0:h, x0:w] = 255
    if slide_idx == 1:
        mask[int(0.945 * h):h, 0:int(0.42 * w)] = 255
    return mask


# --------------------------------------------------------------------------- inpaint

def inpaint_pil(img: Image.Image, mask: np.ndarray) -> Image.Image:
    """Approximate OpenCV Telea inpaint using PIL: blur the image and copy blurred pixels
    into the masked region, then blend back edges. Good enough for UI-bar removal."""
    arr = np.array(img.convert("RGB")).astype(np.float32)
    blurred = np.array(img.filter(ImageFilter.GaussianBlur(radius=9))).astype(np.float32)
    m = (mask > 0)[..., None]
    out = np.where(m, blurred, arr)
    # soften the mask boundary so there are no hard seams
    soft = (cv2.GaussianBlur(mask.astype(np.float32), (21, 21), 6)[..., None] / 255.0) if HAS_CV2 else None
    if soft is None:
        # PIL-based soft boundary: dilate mask then blur via rank filter
        soft = np.array(Image.fromarray((mask > 0).astype(np.uint8) * 255)
                        .filter(ImageFilter.GaussianBlur(radius=12)))[..., None] / 255.0
    out = arr * (1 - soft * m) + blurred * (soft * m)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def inpaint_cv2(bgr: np.ndarray, mask: np.ndarray) -> np.ndarray:
    return cv2.inpaint(bgr, mask, 9, cv2.INPAINT_TELEA)


# --------------------------------------------------------------------------- cinema grade

def apply_cinema_grade(rgb: np.ndarray, seed: int) -> np.ndarray:
    h, w = rgb.shape[:2]
    f = rgb.astype(np.float32)
    # Slightly lifted matte blacks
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


# --------------------------------------------------------------------------- 2.5D fg/bg extraction (OpenCV + rembg only)

def extract_fg_bg(bgr: np.ndarray, slide_idx: int):
    """Return (fg_rgba, bg_bgr) parallax layers, or (None, None) if rembg unavailable / low quality."""
    if not HAS_CV2 or not HAS_REMBG:
        return None, None
    import cv2  # noqa: F811
    from rembg import remove as rembg_remove
    from PIL import Image as _PILImage
    h, w = bgr.shape[:2]
    try:
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        rgba = np.array(rembg_remove(_PILImage.fromarray(rgb)))
        alpha = rgba[:, :, 3]
    except Exception:
        return None, None

    # Keep the top-left logo static (never tears out of place)
    alpha[0:int(0.46 * h), 0:int(0.25 * w)] = 0
    fg_frac = float(np.count_nonzero(alpha > 128)) / float(h * w)
    if fg_frac < 0.14 or fg_frac > 0.50:
        return None, None

    # Quality gate: reject fragmented masks (many small holes/islands)
    num_labels, _ = cv2.connectedComponents((alpha > 128).astype(np.uint8))
    if num_labels > 18:
        return None, None

    eroded = cv2.erode(alpha, np.ones((3, 3), np.uint8), iterations=1)
    alpha_soft = cv2.GaussianBlur(eroded, (5, 5), 1.5)
    out_rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGBA)
    out_rgba[:, :, 3] = alpha_soft

    dilated = cv2.dilate((alpha > 100).astype(np.uint8) * 255, np.ones((15, 15), np.uint8), iterations=1)
    bg_clean = cv2.inpaint(bgr, dilated, 11, cv2.INPAINT_TELEA)
    return out_rgba, bg_clean


# --------------------------------------------------------------------------- main

def main():
    manifest = {"has_rembg": HAS_REMBG and HAS_CV2, "slides": []}
    for i in range(1, 5):
        raw_path = RAW_DIR / f"slide{i}.png"
        if not raw_path.exists():
            print(f"[OpeningPrep][WARN] Missing {raw_path}")
            continue
        src = Image.open(raw_path).convert("RGB")
        w, h = src.size
        mask = cleanup_mask(h, w, i)

        if HAS_CV2:
            bgr = cv2.imread(str(raw_path))
            cleaned = inpaint_cv2(bgr, mask)
        else:
            cleaned = inpaint_pil(src, mask)
            cleaned = cv2.cvtColor(np.array(cleaned), cv2.COLOR_RGB2BGR) if HAS_CV2 else np.array(cleaned)[:, :, ::-1]

        # Resize to max 1920x1080 keeping aspect
        if max(cleaned.shape[1], cleaned.shape[0]) > 1920:
            scale = 1920.0 / max(cleaned.shape[1], cleaned.shape[0])
            cleaned = cv2.resize(cleaned, (int(cleaned.shape[1] * scale), int(cleaned.shape[0] * scale)),
                                 interpolation=cv2.INTER_LANCZOS4) if HAS_CV2 else np.array(
                Image.fromarray(cleaned[:, :, ::-1]).resize(
                    (int(cleaned.shape[1] * scale), int(cleaned.shape[0] * scale)), Image.LANCZOS))[:, :, ::-1]

        # Keep within 1080 height
        if HAS_CV2:
            if cleaned.shape[0] > 1080:
                scale = 1080.0 / cleaned.shape[0]
                cleaned = cv2.resize(cleaned, (int(cleaned.shape[1] * scale), 1080),
                                     interpolation=cv2.INTER_LANCZOS4)
            rgb_for_grade = cv2.cvtColor(cleaned, cv2.COLOR_BGR2RGB)
        else:
            if cleaned.shape[0] > 1080:
                scale = 1080.0 / cleaned.shape[0]
                cleaned = np.array(Image.fromarray(cleaned[:, :, ::-1]).resize(
                    (int(cleaned.shape[1] * scale), 1080), Image.LANCZOS))[:, :, ::-1]
            rgb_for_grade = cleaned[:, :, ::-1]

        graded = apply_cinema_grade(rgb_for_grade, seed=100 + i)

        clean_out = OUT_DIR / f"slide{i}_clean.webp"
        Image.fromarray(graded).save(clean_out, "WEBP", quality=90)
        clean_kb = clean_out.stat().st_size // 1024

        entry = {"id": f"slide{i}", "clean": f"./assets/opening/slide{i}_clean.webp", "parallax": False}
        rgba_fg, bgr_bg = extract_fg_bg(cleaned, i)
        if rgba_fg is not None and bgr_bg is not None:
            fg_out = OUT_DIR / f"slide{i}_fg.webp"
            bg_out = OUT_DIR / f"slide{i}_bg.webp"
            Image.fromarray(cv2.cvtColor(rgba_fg, cv2.COLOR_RGBA2RGBA)).save(fg_out, "WEBP", quality=90)
            Image.fromarray(cv2.cvtColor(bgr_bg, cv2.COLOR_BGR2RGB)).save(bg_out, "WEBP", quality=90)
            entry.update({"parallax": True,
                          "fg": f"./assets/opening/slide{i}_fg.webp",
                          "bg": f"./assets/opening/slide{i}_bg.webp"})
            print(f"[OpeningPrep] slide{i}: cleaned + 2.5D fg/bg extracted ({clean_kb} KB)")
        else:
            print(f"[OpeningPrep] slide{i}: cleaned + Ken Burns fallback ({clean_kb} KB)")
        manifest["slides"].append(entry)

    OUT_DIR.joinpath("opening_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[OpeningPrep] wrote {OUT_DIR / 'opening_manifest.json'} (rembg={HAS_REMBG}, cv2={HAS_CV2})")


if __name__ == "__main__":
    main()
