"""Converts the downloaded passport cover photos to small WebP files (300 px tall, quality 80).
Usage: python scripts/python/shrink_passport_photos.py   (requires Pillow)"""
import pathlib
from PIL import Image

src = pathlib.Path(__file__).resolve().parents[2] / "data" / "raw" / "passport-photos"
out = src / "webp"
out.mkdir(exist_ok=True)
n = 0
for f in sorted(src.iterdir()):
    if f.suffix.lower() not in (".jpg", ".jpeg", ".png", ".webp"):
        continue
    im = Image.open(f)
    im = im.convert("RGBA") if im.mode in ("P", "LA", "RGBA") else im.convert("RGB")
    if im.mode == "RGBA":
        bg = Image.new("RGB", im.size, (13, 23, 42))
        bg.paste(im, mask=im.split()[3])
        im = bg
    h = 300
    w = round(im.width * h / im.height)
    im.resize((w, h), Image.LANCZOS).save(out / (f.stem + ".webp"), "WEBP", quality=80, method=6)
    n += 1
print(f"[worldshift] passport photos: {n} WebP files")
