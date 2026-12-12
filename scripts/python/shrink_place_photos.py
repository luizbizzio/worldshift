"""Converts the downloaded photographs of places to small WebP files (at most 360 by 270 pixels,
quality 72), the way a card of the map shows them.
Usage: python scripts/python/shrink_place_photos.py   (requires Pillow)"""
import pathlib
from PIL import Image, ImageOps

src = pathlib.Path(__file__).resolve().parents[2] / "data" / "raw" / "place-photos"
out = src / "webp"
out.mkdir(exist_ok=True)
Image.MAX_IMAGE_PIXELS = None
made = skipped = 0
for f in sorted(src.iterdir()):
    if f.suffix.lower() not in (".jpg", ".jpeg", ".png", ".webp"):
        continue
    target = out / (f.stem + ".webp")
    if target.exists() and target.stat().st_mtime >= f.stat().st_mtime:
        skipped += 1
        continue
    try:
        im = ImageOps.exif_transpose(Image.open(f))
        if im.mode in ("P", "LA", "RGBA"):
            im = im.convert("RGBA")
            bg = Image.new("RGB", im.size, (28, 39, 53))
            bg.paste(im, mask=im.split()[3])
            im = bg
        else:
            im = im.convert("RGB")
        im.thumbnail((360, 270), Image.LANCZOS)
        im.save(target, "WEBP", quality=72, method=6)
        made += 1
    except Exception as err:  # a damaged download is left out, not guessed at
        print(f"[worldshift] place photo {f.name}: {err}")
print(f"[worldshift] place photos: {made} WebP files made, {skipped} kept")
