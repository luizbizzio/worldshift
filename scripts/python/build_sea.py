"""What a higher sea would cover: for every square of NOAA's ETOPO 2022 relief model (30 arc
seconds, about 900 m) the first of a list of sea levels at which water from the ocean reaches it.
A square below the new level but cut off from the sea by higher ground stays dry until the water
rises over that ground.

  -> sealevel.webp, its sharper tiles and etopo.json (the share of each country under water at each
     level)

The pictures hold numbers, not colours: red is 8 × the step (the place of the level in LEVELS) at
which a square goes under, green is 200 for water that is not the ocean (the Caspian, large
lakes), and today's ocean is empty. The site colours them (views/sealevel.js).

Usage: python scripts/python/build_sea.py   (requires Pillow, numpy and scipy; about 15 GB of
memory and a quarter of an hour)
"""
import json
import math

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

import build_layers as bl
import build_nc as nc
import build_sharp as bs

Image.MAX_IMAGE_PIXELS = None
RAW = bl.SRC.parent
# metres above today's sea; about 66 m is all the ice on land, beyond that there is not water enough
LEVELS = [1, 2, 3, 5, 7, 10, 15, 20, 25, 30, 40, 50, 66, 80, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8849]
N = len(LEVELS)
# seas joined to the ocean by straits narrower than a square (longitude, latitude of a point in each)
SEAS = [(34.0, 43.2), (36.6, 46.0), (28.0, 40.7)]  # the Black Sea, the Sea of Azov, the Sea of Marmara
STEP = 1 / 120  # degrees of a square
ROWS, COLS = 21600, 43200


def land_mask():
    """Land as Natural Earth draws it at its finest scale, north first."""
    drawn = Image.new("L", (COLS, ROWS), 0)
    pen = ImageDraw.Draw(drawn)
    for name in ("ne_10m_land", "ne_10m_minor_islands"):
        for f in json.loads((RAW / "naturalearth" / f"{name}.geojson").read_text(encoding="utf8"))["features"]:
            g = f["geometry"]
            for poly in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
                pts = [[((x + 180) / STEP, (90 - y) / STEP) for x, y in ring] for ring in poly]
                if len(pts[0]) >= 3:
                    pen.polygon(pts[0], fill=1)
                    for hole in pts[1:]:
                        if len(hole) >= 3:
                            pen.polygon(hole, fill=0)
    return np.array(drawn, dtype=bool)


def elevation():
    """The heights in whole metres, rounded up (a square 0.4 m high is not under a sea 0 m up). Read
    with Pillow, whose libtiff undoes the file's floating-point predictor."""
    with Image.open(RAW / "etopo" / "surface30s.tif") as im:
        if im.size != (COLS, ROWS) or im.mode != "F":
            raise ValueError(f"unexpected file {im.size} {im.mode}")
        data = np.asarray(im)
    out = np.empty((ROWS, COLS), np.int16)
    for top in range(0, ROWS, 1000):
        out[top:top + 1000] = np.ceil(data[top:top + 1000]).astype(np.int16)
    return out


ALL = np.ones((3, 3), bool)


def reached(passable, seeds):
    """The squares of `passable` joined to a square of `seeds`, around the date line too."""
    labels, count = ndimage.label(passable, structure=ALL, output=np.int32)
    keep = np.zeros(count + 1, bool)
    for top in range(0, ROWS, 2000):
        part = labels[top:top + 2000]
        keep[part[seeds[top:top + 2000]]] = True
    keep[0] = False
    west, east = labels[:, 0], labels[:, -1]
    for _ in range(4):
        for a, b in ((west, east), (east, west)):
            for shift in (-1, 0, 1):
                other = np.roll(b, shift)
                keep[a[keep[other] & (a > 0)]] = True
    out = np.empty_like(passable)
    for top in range(0, ROWS, 2000):
        out[top:top + 2000] = keep[labels[top:top + 2000]]
    return out


def flood():
    """(land today, the step at which each square goes under: 1 … N, lake squares)."""
    height = elevation()
    land = land_mask() | (height > 0)
    water = ~land
    # the ocean is the great body of water (the date line may cut it); other waters are lakes
    labels, count = ndimage.label(water, structure=ALL, output=np.int32)
    sizes = np.zeros(count + 1, np.int64)
    for top in range(0, ROWS, 2000):
        sizes += np.bincount(labels[top:top + 2000].ravel(), minlength=count + 1)
    sizes[0] = 0
    great = sizes > 5_000_000
    for lon, lat in SEAS:
        label = labels[int((90 - lat) / STEP), int((lon + 180) / STEP)]
        if not label:
            raise ValueError(f"no water at {lon}, {lat}")
        great[label] = True
    # the other large waters, to check that no sea is taken for a lake
    for label in np.argsort(-np.where(great, 0, sizes))[:6]:
        rows = np.flatnonzero((labels == label).any(1))
        row = rows[len(rows) // 2]
        col = np.flatnonzero(labels[row] == label)
        print(f"[worldshift] sea: lake of {sizes[label]:,} squares near {col[len(col) // 2] * STEP - 180:.1f}, {90 - row * STEP:.1f}", flush=True)
    ocean = np.empty_like(water)
    for top in range(0, ROWS, 2000):
        ocean[top:top + 2000] = great[labels[top:top + 2000]]
    del labels, water
    lakes = ~land & ~ocean
    print(f"[worldshift] sea: ocean {ocean.mean():.1%} of the squares, lakes {lakes.mean():.2%}", flush=True)
    first = np.zeros((ROWS, COLS), np.uint8)
    under = ocean
    for k, level in enumerate(LEVELS, 1):
        now = reached(under | (height <= level), under)
        first[now & ~under] = k
        under = now
        print(f"[worldshift] sea: +{level} m, {(land & under).sum() / land.sum():.1%} of today's land squares under", flush=True)
    first[~ocean & (first == 0)] = N
    return land, first, lakes


def codes(first, lakes):
    """0 for today's ocean, 1 … N for ground by the step that covers it, N + 1 … 2N for lakes."""
    return np.where(lakes & (first > 0), first + N, first).astype(np.uint8)


def colours():
    return [[k * 8, 0, 0] for k in range(1, N + 1)] + [[k * 8, 200, 0] for k in range(1, N + 1)]


def country_shares(land, first):
    world = nc.Countries()
    n = len(world.codes)
    table = np.zeros((n, N + 1))
    lon = (np.arange(COLS) + 0.5) * STEP - 180
    for r in range(ROWS):
        here = np.flatnonzero(land[r])
        if not len(here):
            continue
        lat = 90 - (r + 0.5) * STEP
        c = world.of(lon[here], np.full(len(here), lat))
        table += np.bincount(c * (N + 1) + first[r, here], minlength=n * (N + 1)).reshape(n, N + 1) * math.cos(math.radians(lat))
    out = {}
    for i, code in enumerate(world.codes):
        total = table[i].sum()
        if i and total > 0 and code not in nc.TOO_SMALL:
            out[code] = [round(float(v), 1) for v in 100 * np.cumsum(table[i, 1:]) / total]
    return out


def main():
    land, first, lakes = flood()
    grid = codes(first, lakes)
    countries = country_shares(land, first)
    del land, lakes, first
    lon, lat = bl.grid(3600)
    col = np.clip(((lon + 180) / STEP).astype(int), 0, COLS - 1)
    row = np.clip(((90 - lat) / STEP).astype(int), 0, ROWS - 1)
    colors = colours()
    nc.write("sealevel", grid[row][:, col], "step of LEVELS at which a square goes under", list(range(1, 2 * N + 1)), colors)
    bl.meta["sealevel"].update({"levels": LEVELS, "countries": countries})
    bs.cut("sealevel", bs.of_grid(lambda z: (grid, STEP), -180.0, 90.0, lambda v: v.copy()), colors, levels=(4, 5))
    nc.finish("etopo", {})
    print(f"[worldshift] sea: {len(countries)} countries")


if __name__ == "__main__":
    main()
