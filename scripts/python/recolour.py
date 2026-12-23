"""Gives a picture of classes new colours without its source data: every pixel of the picture and of its
sharper tiles holds one of the colours of the legend, so each old colour is swapped for the new one.
The build scripts hold the same colours, for the next time the pictures are made from their data.

Usage: python scripts/python/recolour.py crops "#f9b700,#fbf05b,..."   (one colour per class, in order)
"""
import json
import pathlib
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
FOLDERS = [ROOT / "data" / "processed" / "layers", ROOT / "data" / "raw" / "layers" / "out"]


def key(rgb):
    rgb = rgb.astype(np.uint32)
    return rgb[..., 0] << 16 | rgb[..., 1] << 8 | rgb[..., 2]


def recolour(file, old, new):
    data = np.array(Image.open(file).convert("RGBA"))
    seen, solid = key(data[..., :3]), data[..., 3] == 255
    done = ~solid
    out = data.copy()
    for a, b in zip(old, new):
        here = solid & (seen == int(a[1:], 16))
        out[here, :3] = list(bytes.fromhex(b[1:]))
        done |= here
    if not done.all():
        raise ValueError(f"{file}: a colour that is not in the legend")
    Image.fromarray(out, "RGBA").save(file, "WEBP", lossless=True, method=6 if data.shape[0] > 1500 else 4, exact=True)


def main(name, new):
    book = ROOT / "data" / "processed" / "extras.json"
    text = book.read_text(encoding="utf8")
    old = json.loads(text)["layers"]["rasters"][name]["colors"]
    if len(old) != len(new) or len(set(new)) != len(new):
        raise SystemExit(f"{name} has {len(old)} classes, each with a colour of its own")
    files = [f for folder in FOLDERS for f in [folder / f"{name}.webp", *(folder / "sharp" / name).rglob("*.webp")] if f.exists()]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda f: recolour(f, old, new), files))
    # the legend, wherever it is written: the whole list of colours at once, whatever its spacing
    listed = re.compile(r"\s*,\s*".join(f'"{c}"' for c in old))
    for book in [book, *(ROOT / "data" / "raw" / "layers" / "out").glob("*.json")]:
        text = book.read_text(encoding="utf8")
        fresh = listed.sub(lambda m: re.sub(r'"#[0-9a-f]{6}"', lambda _, it=iter(new): f'"{next(it)}"', m[0]), text)
        if fresh != text:
            book.write_text(fresh, encoding="utf8", newline="\n")
    print(f"[worldshift] {name}: {len(files)} pictures")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2].split(","))
