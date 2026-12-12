"""The mobile network cells of OpenCellID (CC BY-SA 4.0), counted into squares of a tenth of a
degree and into countries.

  data/raw/manual/opencellid/cell_towers.csv.gz   the world file, downloaded by hand with an account
  -> cells.webp, cells5g.webp, cells4g.webp, cells3g.webp, cells2g.webp and cells.json
  -> sharp/cells*/: the same counts in sharper squares, in the tiles of build_sharp.py

Usage: python scripts/python/build_cells.py   (requires Pillow and numpy)
"""
import csv
import gzip
import json
import math
import time

import numpy as np

import build_layers as bl
import build_nc as nc
import build_sharp as sharp

SOURCE = bl.SRC.parent / "manual" / "opencellid" / "cell_towers.csv.gz"
CELL = 10  # squares to a degree
RADIOS = ["NR", "LTE", "UMTS", "GSM"]  # 5G, 4G, 3G, 2G; anything else counts in the total only
PICTURES = [("cells", None), ("cells5g", 0), ("cells4g", 1), ("cells3g", 2), ("cells2g", 3)]
# cells per 100 km2
EDGES = [0, 0.5, 1, 2, 3, 5, 8, 12, 18, 25, 40, 65, 100, 160, 250, 400, 650, 1000, 1600, 2500, 4000, 6500, 10000]
TOP = 1e12
bl.RAMPS["cells"] = ("log", [(0.25, "#2a2358"), (2, "#4b3f9e"), (10, "#8a52b5"), (50, "#c9568f"), (250, "#ee7c58"), (1500, "#f9bf52"), (10000, "#fff3c4")])


def read():
    lons, lats, radios = [], [], []
    updated = [None, None]
    with gzip.open(SOURCE, "rt", encoding="utf-8", newline="") as f:
        rows = csv.reader(f)
        at = {k: i for i, k in enumerate(next(rows))}
        radio_at, lon_at, lat_at, time_at = (at[k] for k in ("radio", "lon", "lat", "updated"))
        number = {r: i for i, r in enumerate(RADIOS)}
        for r in rows:
            lons.append(r[lon_at])
            lats.append(r[lat_at])
            radios.append(number.get(r[radio_at], len(RADIOS)))
            t = int(r[time_at])
            updated = [t if updated[0] is None else min(updated[0], t), t if updated[1] is None else max(updated[1], t)]
    lon, lat, radio = np.array(lons, float), np.array(lats, float), np.array(radios, np.int8)
    # the spot where both are zero is what a missing position looks like
    good = (np.abs(lon) <= 180) & (np.abs(lat) <= 90) & ~((np.abs(lon) < 0.01) & (np.abs(lat) < 0.01))
    return lon[good], lat[good], radio[good], updated


def tiles(lon, lat, radio, colors):
    """The sharper tiles of every network (build_sharp.py): cells per 100 km2 of each pixel."""
    keep = sharp.inside(lat)
    lon, lat, radio = lon[keep], lat[keep], radio[keep]
    x = (lon + 180) / 360
    y = 0.5 - np.log(np.tan(math.pi / 4 + np.radians(lat) / 2)) / (2 * math.pi)
    for name, only in PICTURES:
        pick = slice(None) if only is None else radio == only
        held = {}
        for z in sharp.LEVELS:
            n = 2 ** z * sharp.SIDE
            pixel, count = np.unique((y[pick] * n).astype(np.int64) * n + (x[pick] * n).astype(np.int64), return_counts=True)
            py, px = pixel // n, pixel % n
            # the ground a pixel covers shrinks away from the equator
            north = np.arctan(np.sinh(math.pi * (1 - 2 * (py + 0.5) / n)))
            km2 = (40075.0 / n * np.cos(north)) ** 2
            levels = bl.levels_of(count / km2 * 100, EDGES + [TOP]).astype(np.uint8)
            tile = (px // sharp.SIDE) * 2 ** z + py // sharp.SIDE
            order = np.argsort(tile, kind="stable")
            ids, first = np.unique(tile[order], return_index=True)
            held[z] = {int(i): (py[order][a:b] % sharp.SIDE, px[order][a:b] % sharp.SIDE, levels[order][a:b]) for i, a, b in zip(ids, first, np.r_[first[1:], len(order)])}

        def square(z, x, y, held=held):
            found = held[z].get(x * 2 ** z + y)
            if not found:
                return None
            out = np.zeros((sharp.SIDE, sharp.SIDE), np.uint8)
            out[found[0], found[1]] = found[2]
            return out

        sharp.cut(name, square, colors)


def main():
    lon, lat, radio, updated = read()
    if len(lon) < 1_000_000:
        raise ValueError(f"cells: only {len(lon)} read")
    row = np.clip(((lat + 90) * CELL).astype(int), 0, 180 * CELL - 1)
    col = np.clip(((lon + 180) * CELL).astype(int), 0, 360 * CELL - 1)
    south = (np.arange(180 * CELL) + 0.5) / CELL - 90
    km2 = (111.32 / CELL) ** 2 * np.cos(np.radians(south))[:, None]
    values = bl.mids(EDGES) + [EDGES[-1]]
    colors = bl.palette("cells", values)
    for name, only in PICTURES:
        pick = slice(None) if only is None else radio == only
        grid = np.zeros((180 * CELL, 360 * CELL))
        np.add.at(grid, (row[pick], col[pick]), 1)
        density = np.where(grid > 0, grid / km2 * 100, np.nan)
        levels = bl.levels_of(bl.from_latlon(density[::-1], 360 * CELL), EDGES + [TOP])
        nc.write(name, levels, "cells per 100 km2", values, colors)

    tiles(lon, lat, radio, colors)
    world = nc.Countries()
    country = world.of(lon, lat)
    kinds = len(RADIOS) + 1
    counts = np.bincount(country * kinds + radio, minlength=len(world.codes) * kinds).reshape(-1, kinds)
    # all, then 5G, 4G, 3G and 2G
    countries = {world.codes[i]: [int(counts[i].sum()), *map(int, counts[i, : len(RADIOS)])]
                 for i in range(1, len(world.codes)) if counts[i].sum() and world.codes[i] not in nc.TOO_SMALL}
    day = lambda t: time.strftime("%Y-%m-%d", time.gmtime(t))
    bl.meta["cells"].update({"countries": countries, "total": int(len(lon)), "seen": [day(updated[0]), day(updated[1])]})
    nc.finish("cells", {})
    by = {r: int((radio == i).sum()) for i, r in enumerate(RADIOS)}
    print(f"[worldshift] cells: {len(lon):,} cells, {by}, {len(countries)} countries, {int(counts[0].sum()):,} outside every outline, last seen {day(updated[0])} to {day(updated[1])}")


if __name__ == "__main__":
    main()
