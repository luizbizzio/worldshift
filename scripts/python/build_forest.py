"""Where tree cover was lost since 2000: the yearly loss layer of Global Forest Change (Hansen and
others, University of Maryland, CC BY 4.0), 30 m pixels in files of ten degrees.

  fetch   downloads one file at a time, counts its loss pixels of each year in squares of 0.02
          degrees into data/raw/forest/cells/, and deletes it (about 10 GB pass through in all;
          files already counted are skipped, so it can be run again after an interruption)
  build   -> forestloss*.webp, their sharper tiles and hansen.json (the loss of each country by year)

Usage: python scripts/python/build_forest.py fetch | build   (requires Pillow and numpy)
"""
import hashlib
import json
import math
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

import build_layers as bl
import build_nc as nc
import build_sharp as bs

Image.MAX_IMAGE_PIXELS = None
VERSION = "GFC-2025-v1.13"
BASE = f"https://storage.googleapis.com/earthenginepartners-hansen/{VERSION}"
AGENT = "data-pipeline/1.0"
FOLDER = bl.SRC.parent / "forest"
YEARS = 25  # 2001 to 2025
SIDE = 40000  # pixels of a file of ten degrees
BLOCK = 80  # pixels to a square of 0.02 degrees
CELLS = SIDE // BLOCK
STEP = 10 / CELLS
PERIODS = [("", 1, YEARS), ("2005", 1, 5), ("2010", 6, 10), ("2015", 11, 15), ("2020", 16, 20), ("2025", 21, 25)]
EDGES = [0.5, 1, 2, 4, 7, 10, 15, 20, 30, 40, 55, 70, 101]
bl.RAMPS["forestloss"] = ("log", [(0.6, "#33402a"), (2, "#6b6a2c"), (5, "#b58a2e"), (12, "#e8782f"), (25, "#dd3f4f"), (48, "#c0398a"), (90, "#ffd9f0")])


def download(url, dest, tries=5):
    for attempt in range(tries):
        try:
            digest, size = hashlib.sha256(), 0
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=120) as answer, open(dest, "wb") as out:
                expected = int(answer.headers.get("Content-Length") or 0)
                while block := answer.read(1 << 22):
                    out.write(block)
                    digest.update(block)
                    size += len(block)
            if expected and size != expected:
                raise ValueError(f"{size} bytes of {expected}")
            return size, digest.hexdigest()
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(5 * (attempt + 1))


def corner(name):
    """The north and west edges of a file, from its name (…_10N_060W.tif)."""
    lat, ns, lon, ew = re.search(r"_(\d\d)([NS])_(\d{3})([EW])\.tif$", name).groups()
    return int(lat) * (1 if ns == "N" else -1), int(lon) * (1 if ew == "E" else -1)


def count(file):
    """Loss pixels of each year in each square: (squares, years), only squares with any."""
    with Image.open(file) as im:
        if im.size != (SIDE, SIDE) or im.mode != "L":
            raise ValueError(f"unexpected layout: {im.size} {im.mode}")
        pixels = np.array(im)
    total = np.zeros(CELLS * CELLS * (YEARS + 1), np.int64)
    for top in range(0, SIDE, 4000):
        part = pixels[top:top + 4000]
        r, c = np.nonzero(part)
        year = part[r, c]
        if year.size and year.max() > YEARS:
            raise ValueError(f"a year beyond 20{YEARS}")
        key = (((r + top) // BLOCK) * CELLS + c // BLOCK) * (YEARS + 1) + year
        total += np.bincount(key, minlength=total.size)
    table = total.reshape(CELLS * CELLS, YEARS + 1)[:, 1:]
    held = np.flatnonzero(table.any(1))
    return held.astype(np.int32), table[held].astype(np.uint16)


def fetch():
    cells = FOLDER / "cells"
    cells.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(f"{BASE}/lossyear.txt", headers={"User-Agent": AGENT}), timeout=90) as r:
        urls = r.read().decode().split()
    if len(urls) < 250 or not all(u.startswith("https://storage.googleapis.com/earthenginepartners-hansen/") for u in urls):
        raise ValueError(f"unexpected list of {len(urls)} files")
    done = [0]

    def one(url):
        name = url.rsplit("/", 1)[1]
        north, west = corner(name)
        out = cells / f"{north}_{west}.npz"
        if not out.exists():
            held = FOLDER / name
            try:
                size, sha = download(url, held)
                squares, table = count(held)
            finally:
                held.unlink(missing_ok=True)
            part = out.with_name(out.stem + ".part.npz")
            np.savez_compressed(part, squares=squares, table=table, bytes=size, sha256=sha, url=url)
            part.replace(out)
        done[0] += 1
        if done[0] % 20 == 0:
            print(f"[worldshift] forest: {done[0]} of {len(urls)} files", flush=True)
        with np.load(out) as z:
            return {"file": name, "bytes": int(z["bytes"]), "sha256": str(z["sha256"])}

    with ThreadPoolExecutor(3) as pool:
        listed = list(pool.map(one, urls))
    (FOLDER / "tiles.json").write_text(json.dumps({"version": VERSION, "files": listed}, indent=0) + "\n", encoding="utf8")
    print(f"[worldshift] forest: {len(listed)} files, {sum(f['bytes'] for f in listed) / 1e9:.1f} GB")


def build():
    cols, rows = round(360 / STEP), round(180 / STEP)
    share = [np.zeros((rows, cols), np.float32) for _ in PERIODS]  # % of each square lost in the period
    world = nc.Countries()
    lost = np.zeros((len(world.codes), YEARS))  # hectares
    pixel = (0.00025 * 111320) ** 2 / 10000  # hectares at the equator
    files = sorted((FOLDER / "cells").glob("*.npz"))
    if len(files) < 250:
        raise ValueError(f"only {len(files)} files counted: run fetch again")
    for file in files:
        north, west = (int(v) for v in file.stem.split("_"))
        with np.load(file) as z:
            squares, table = z["squares"], z["table"].astype(np.float32)
        if not len(squares):
            continue
        r, c = np.divmod(squares, CELLS)
        row, col = r + round((90 - north) / STEP), c + round((west + 180) / STEP)
        for grid, (_, first, last) in zip(share, PERIODS):
            grid[row, col] = 100 * table[:, first - 1:last].sum(1) / (BLOCK * BLOCK)
        lat, lon = north - (r + 0.5) * STEP, west + (c + 0.5) * STEP
        country = world.of(lon, lat)
        area = pixel * np.cos(np.radians(lat))
        for y in range(YEARS):
            lost[:, y] += np.bincount(country, table[:, y] * area, len(world.codes))
    values = bl.mids(EDGES)
    colors = bl.palette("forestloss", values)
    labels = [f"2001–2025", "2001–2005", "2006–2010", "2011–2015", "2016–2020", "2021–2025"]
    for (frame, _, _), grid in zip(PERIODS, share):
        name = f"forestloss-{frame}" if frame else "forestloss"
        coarse = grid.reshape(rows // 5, 5, cols // 5, 5).mean((1, 3))
        picture = bl.from_latlon(coarse, 3600)
        levels = bl.levels_of(np.where(picture < EDGES[0], np.nan, picture), EDGES)
        if not frame:
            nc.write(name, levels, "% of the square that lost its trees", values, colors)
            bl.meta[name].update({"frames": [f for f, _, _ in PERIODS], "labels": labels, "start": 0})
        else:
            bl.write_picture(name, levels)
    whole = share[0]
    bs.cut("forestloss", bs.of_grid(lambda z: (whole, STEP), -180.0, 90.0, lambda v: bl.levels_of(np.where(v < EDGES[0], np.nan, v), EDGES)), colors, levels=(4,))
    bl.meta["forestloss"]["countries"] = {code: [round(float(v / 1000), 1) for v in lost[i]]
                                          for i, code in enumerate(world.codes) if i and lost[i].sum() >= 1000 and code not in nc.TOO_SMALL}
    nc.finish("hansen", {})
    total = lost.sum(0) / 1e6
    print(f"[worldshift] forest: {total.sum():,.0f} million ha lost on land of a country, {total[-1]:.1f} in 2025; {len(bl.meta['forestloss']['countries'])} countries")


if __name__ == "__main__":
    {"fetch": fetch, "build": build}[sys.argv[1]]()
