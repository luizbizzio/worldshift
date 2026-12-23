"""Sharper tiles of the picture maps: Web Mercator squares of 1024 pixels that a map asks for as it
is enlarged, flat or as a globe. Level 5 has pixels of about 1.2 km at the equator, level 4 of
2.4 km. Squares with nothing in them are not written.

  -> data/raw/layers/out/sharp/<picture>/<level>/<column>-<row>.webp
     data/raw/layers/out/sharp/<picture>.json   {level: [column × 2^level + row]}

The site may hold 20,000 files (Cloudflare Pages), so the pictures of WIDE have level 5 in squares of
2048 pixels: four squares in one, numbered as those of level 4, and "wide": 5 in their index.

Usage: python scripts/python/build_sharp.py NAME...   (requires Pillow and numpy)
Names: skyglow footprint koppen traveltime net seismic popdensity nightlights topo
(the mobile network cells are cut by build_cells.py, with the same functions)
"""
import json
import math
import shutil
import struct
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

import build_layers as bl

Image.MAX_IMAGE_PIXELS = None
SIDE = 1024
LEVELS = (4, 5)
OUT = bl.OUT / "sharp"
# pictures whose finest squares are light, so that four of them in one file are still quick to load
WIDE = {"koppen", "traveltime", "healthwalk", "healthdrive", "popdensity", "seafloor", "waterchange", "cells", "cells2g", "cells3g", "cells4g", "cells5g"}
RAW = bl.SRC.parent


def rows_of(z, y, side=SIDE):
    """Latitudes of the middle of the pixel rows of tile row y."""
    n = 2 ** z
    return np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (y + (np.arange(side) + 0.5) / side) / n))))


def cols_of(z, x, side=SIDE):
    n = 2 ** z
    return (x + (np.arange(side) + 0.5) / side) / n * 360 - 180


def inside(lat):
    """The rows the pictures cover, so that the sharper map ends where they end."""
    return (lat <= bl.LAT_N) & (lat >= bl.LAT_S)


def cut(name, square, colors, levels=LEVELS):
    """Writes the tiles of a picture. `square(z, x, y)` gives its levels (SIDE × SIDE, 0 = nothing)
    or None; colours are the picture's, one per level."""
    folder = OUT / name
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    lut = np.array([[0, 0, 0, 0]] + [[*(bytes.fromhex(c[1:]) if isinstance(c, str) else c), 255] for c in colors], np.uint8)
    index = {}
    for z in levels:
        wide = z == 5 and name in WIDE
        n = 2 ** (z - wide)
        top, bottom = (int((1 - math.log(math.tan(math.pi / 4 + math.radians(v) / 2)) / math.pi) / 2 * n) for v in (bl.LAT_N, bl.LAT_S))
        wanted = [(x, y) for x in range(n) for y in range(top, min(n - 1, bottom) + 1)]
        (folder / str(z)).mkdir()

        def one(at):
            x, y = at
            found = joined(square, z, x, y) if wide else square(z, x, y)
            if found is None or not found.any():
                return None
            Image.fromarray(lut[found.astype(np.uint8)], "RGBA").save(folder / str(z) / f"{x}-{y}.webp", "WEBP", lossless=True, method=4, exact=True)
            return x * n + y

        with ThreadPoolExecutor(6) as pool:
            index[str(z)] = sorted(i for i in pool.map(one, wanted) if i is not None)
    made = sum(map(len, index.values()))
    if 5 in levels and name in WIDE:
        index["wide"] = 5
    (OUT / f"{name}.json").write_text(json.dumps(index, separators=(",", ":")) + "\n", encoding="utf8")
    size = sum(f.stat().st_size for f in folder.rglob("*.webp"))
    print(f"[worldshift] sharp {name}: {made} tiles, {size / 1e6:.1f} MB", flush=True)


def joined(square, z, x, y):
    """Four squares of level z as one: that of column x and row y of the level above."""
    found = [[square(z, 2 * x + i, 2 * y + j) for i in (0, 1)] for j in (0, 1)]
    none = np.zeros((SIDE, SIDE), np.uint8)
    return np.block([[none if v is None else v.astype(np.uint8) for v in row] for row in found])


def of_grid(arrays, west, north, to_levels):
    """A `square` function over a latitude/longitude grid: `arrays` gives for each level (array,
    step in degrees); the nearest cell of each pixel is read."""
    def square(z, x, y):
        arr, step = arrays(z)
        lat, lon = rows_of(z, y), cols_of(z, x)
        r = np.floor((north - lat) / step).astype(int)
        c = np.floor((lon - west) / step).astype(int)
        okr = (r >= 0) & (r < arr.shape[0]) & inside(lat)
        okc = (c >= 0) & (c < arr.shape[1])
        if not okr.any() or not okc.any():
            return None
        v = arr[np.clip(r, 0, arr.shape[0] - 1)][:, np.clip(c, 0, arr.shape[1] - 1)]
        out = to_levels(v)
        out[~okr] = 0
        out[:, ~okc] = 0
        return out
    return square


def halved(arr):
    """The grid at half the detail: the mean of each block of four that has a value."""
    h, w = arr.shape[0] // 2 * 2, arr.shape[1] // 2 * 2
    blocks = arr[:h, :w].reshape(h // 2, 2, w // 2, 2)
    good = np.isfinite(blocks)
    n = good.sum((1, 3))
    total = np.where(good, blocks, 0).sum((1, 3), dtype=np.float32)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(n > 0, total / n, np.nan).astype(np.float32)


def meta(file, name):
    return json.loads((bl.OUT / file).read_text(encoding="utf8"))["rasters" if file != "rasters.json" else name]


def colors_of(name, file="rasters.json"):
    m = json.loads((bl.OUT / file).read_text(encoding="utf8"))
    return (m[name] if file == "rasters.json" else m["rasters"][name])["colors"]


# ── the sources ─────────────────────────────────────────────────────────────

def skyglow():
    import build_nc as nc
    with zipfile.ZipFile(RAW / "light" / "World_Atlas_2015.zip") as z:
        data = z.read("World_Atlas_2015.tif")
    first = struct.unpack_from("<I", data, 4)[0]
    tags = {}
    for i in range(struct.unpack_from("<H", data, first)[0]):
        tag, kind, count, raw = struct.unpack_from("<HHI4s", data, first + 2 + 12 * i)
        code = {3: "H", 4: "I", 12: "d"}.get(kind)
        if code:
            size = struct.calcsize(code) * count
            body = raw[:size] if size <= 4 else data[struct.unpack("<I", raw)[0]:][:size]
            tags[tag] = struct.unpack(f"<{count}{code}", body)
    w, h, side = tags[256][0], tags[257][0], tags[322][0]
    across, down = -(-w // side), -(-h // side)
    arr = np.frombuffer(data, "<f4", across * down * side * side, tags[324][0]).reshape(down, across, side, side).transpose(0, 2, 1, 3).reshape(down * side, across * side)[:h, :w].copy()
    del data
    arr[~(arr >= 0)] = np.nan
    step, north = tags[33550][0], tags[33922][4]
    coarse = halved(arr)
    edges = nc.GLOW_EDGES + [nc.GLOW_TOP]

    def levels(v):
        return bl.levels_of(np.where(v < nc.GLOW_EDGES[0], np.nan, v), edges)

    cut("skyglow", of_grid(lambda z: (arr, step) if z >= 5 else (coarse, step * 2), -180.0, north, levels), colors_of("skyglow", "light.json"))


def koppen():
    with zipfile.ZipFile(bl.SRC / "koppen_geiger_tif.zip") as z:
        with z.open("1991_2020/koppen_geiger_0p00833333.tif") as f:
            arr = np.array(Image.open(f))
    cut("koppen", of_grid(lambda z: (arr, 360 / arr.shape[1]), -180.0, 90.0, lambda v: v.astype(np.uint8).copy()), colors_of("koppen"))


def traveltime():
    arr = np.array(Image.open(bl.SRC / "travel_time_fine.tif"), np.float32)
    arr[~(arr >= 0)] = np.nan
    coarse = halved(arr)
    step = 360 / arr.shape[1]
    cut("traveltime", of_grid(lambda z: (arr, step) if z >= 5 else (coarse, step * 2), -180.0, 85.0, lambda v: bl.levels_of(v, bl.TRAVEL_EDGES)), colors_of("traveltime"))


def footprint():
    year = "2013"
    with zipfile.ZipFile(bl.SRC / "human_footprint.zip") as z:
        name = next(n for n in z.namelist() if n.endswith(".tif") and year in n)
        with z.open(name) as f:
            src = Image.open(f)
            tags = src.tag_v2
            sx, sy = tags[33550][0], tags[33550][1]
            x0, y0 = tags[33922][3], tags[33922][4]
            hfp = np.array(src).astype(np.float32)
    R = 6378137.0

    def square(z, x, y):
        lat, lon = rows_of(z, y), cols_of(z, x)
        phi = np.radians(lat)
        th = phi.copy()
        for _ in range(40):
            th -= (2 * th + np.sin(2 * th) - math.pi * np.sin(phi)) / np.maximum(2 + 2 * np.cos(2 * th), 1e-9)
        px = (2 * math.sqrt(2) / math.pi) * R * np.outer(np.cos(th), np.radians(lon))
        py = math.sqrt(2) * R * np.sin(th)
        c = np.floor((px - x0) / sx).astype(int)
        r = np.floor((y0 - py) / sy).astype(int)
        ok = (c >= 0) & (c < hfp.shape[1]) & ((r >= 0) & (r < hfp.shape[0]) & inside(lat))[:, None]
        v = hfp[np.clip(r, 0, hfp.shape[0] - 1)[:, None], np.clip(c, 0, hfp.shape[1] - 1)]
        v = np.where(ok & (v >= 0) & (v <= 50), v, np.nan)
        return bl.levels_of(v, bl.FOOT_EDGES)

    cut("footprint", square, colors_of("footprint"))


def seismic():
    import build_nc as nc
    with zipfile.ZipFile(RAW / "gem" / "pga475.zip") as z:
        arr, west, north, dx, dy = nc.tiff_grid(z.read(next(x for x in z.namelist() if x.endswith(".tif"))))
    arr = np.where((arr < 0) | (arr > 20), np.nan, arr)
    # the model's squares are 0.05 degrees: one level of tiles is as fine as it is
    cut("seismic", of_grid(lambda z: (arr, dx), west, north, lambda v: bl.levels_of(v, nc.PGA_EDGES)), colors_of("seismic", "gem.json"), levels=(3,))


def net():
    """Ookla's tiles (about 600 m) counted into the pixels of each level."""
    import build_nc as nc
    for kind in ("fixed", "mobile"):
        lon, lat, tests, down = [], [], [], []
        with zipfile.ZipFile(RAW / "ookla" / f"{kind}.zip") as z:
            name = next(x for x in z.namelist() if x.endswith(".dbf"))
            with z.open(name) as stream:
                for fields, rows in nc.dbf_records(stream):
                    t, d = nc.column(rows, fields["tests"]), nc.column(rows, fields["avg_d_kbps"]) / 1000
                    x, y = nc.column(rows, fields["tile_x"]), nc.column(rows, fields["tile_y"])
                    good = np.isfinite(t) & np.isfinite(d) & (t > 0) & (np.abs(x) <= 180) & inside(y)
                    lon.append(x[good].astype(np.float32)), lat.append(y[good].astype(np.float32)), tests.append(t[good].astype(np.float32)), down.append((t * d)[good].astype(np.float32))
        lon, lat, tests, down = (np.concatenate(a).astype(float) for a in (lon, lat, tests, down))
        wx = (lon + 180) / 360
        wy = 0.5 - np.log(np.tan(math.pi / 4 + np.radians(lat) / 2)) / (2 * math.pi)
        pictures = {}
        for z in LEVELS:
            n = 2 ** z * SIDE
            flat = (wy * n).astype(np.int64) * n + (wx * n).astype(np.int64)
            pixel, back = np.unique(flat, return_inverse=True)
            mean = np.bincount(back, down) / np.bincount(back, tests)
            level = bl.levels_of(mean, nc.SPEED_EDGES).astype(np.uint8)
            py, px = pixel // n, pixel % n
            tile = (px // SIDE) * 2 ** z + py // SIDE
            order = np.argsort(tile, kind="stable")
            ids, first = np.unique(tile[order], return_index=True)
            pictures[z] = {int(i): (py[order][a:b] % SIDE, px[order][a:b] % SIDE, level[order][a:b]) for i, a, b in zip(ids, first, np.r_[first[1:], len(order)])}

        def square(z, x, y, held=pictures):
            found = held[z].get(x * 2 ** z + y)
            if not found:
                return None
            out = np.zeros((SIDE, SIDE), np.uint8)
            out[found[0], found[1]] = found[2]
            return out

        cut(f"net{kind}", square, colors_of(f"net{kind}", "ookla.json"))


def of_gibs(ident, to_levels):
    """Tiles from NASA's own pictures of the same squares, fetched into data/raw/sharp/<ident>/."""
    folder = RAW / "sharp" / ident

    def square(z, x, y):
        file = folder / str(z) / f"{x}-{y}.png"
        if not file.exists():
            return None
        out = to_levels(file)
        out[~inside(rows_of(z, y))] = 0
        return out

    cut(ident, square, colors_of(ident))


def decode_at(ident, path):
    rgb, val = bl.colormap(ident)
    im = np.array(Image.open(path).convert("RGBA")).astype(np.int32)
    key = (im[..., 0] << 16) | (im[..., 1] << 8) | im[..., 2]
    uniq, back = np.unique(key, return_inverse=True)
    cols = np.stack([uniq >> 16, (uniq >> 8) & 255, uniq & 255], 1)
    best = np.concatenate([((rgb[None] - part[:, None]) ** 2).sum(2).argmin(1) for part in np.array_split(cols, len(cols) // 4000 + 1)])
    out = val[best][back].reshape(key.shape)
    out[im[..., 3] < 128] = np.nan
    return out


def popdensity():
    of_gibs("popdensity", lambda f: bl.levels_of(decode_at("popdensity", f), bl.POP_EDGES))


def topo():
    of_gibs("topo", lambda f: bl.levels_of(decode_at("topo", f), bl.TOPO_EDGES))


def nightlights():
    base = bl.lights(bl.SRC / "nightlights.png")
    top = np.percentile(base[base > 8], 99)
    of_gibs("nightlights", lambda f: np.clip(np.round(np.sqrt(bl.lights(f) / top) * 48), 0, 48).astype(np.uint8))


ALL = {f.__name__: f for f in (skyglow, koppen, traveltime, footprint, seismic, net, popdensity, topo, nightlights)}

if __name__ == "__main__":
    for wanted in sys.argv[1:]:
        ALL[wanted]()
