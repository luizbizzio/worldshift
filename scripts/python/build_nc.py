"""Pictures and country figures from sources under non-commercial licences (CC BY-NC-SA 4.0). They
are shown on the website, marked as non-commercial, and never served by the API (build-api.mjs).

  ookla  Speedtest by Ookla open data: one quarter of zoom-16 tiles, fixed and mobile
         -> netfixed.webp, netmobile.webp and ookla.json (rasters and country figures)
  gem    GEM Global Seismic Hazard Map v2023.1
         -> seismic.webp and gem.json (raster)
  gfw    Global Fishing Watch apparent fishing effort, one year by month on a 0.1 degree grid
         -> fishing.webp and one picture a month, fishing-flags-*.json (the flags fishing in each
         half-degree square) and gfw.json (raster and hours by flag)

  light  World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016, CC BY-NC 4.0)
         -> skyglow.webp and light.json (raster and shares of each country's area)

Usage: python scripts/python/build_nc.py ookla YEAR QUARTER | gem | gfw YEAR | light   (requires Pillow and numpy)
"""
import collections
import csv
import io
import json
import math
import struct
import sys
import zipfile

import numpy as np
from PIL import Image, ImageDraw

import build_layers as bl

RAW = bl.SRC.parent
W = 3600  # width of the pictures
MIN_TESTS = 1000  # a country with fewer tests in the quarter gets no figure
MIN_PIXEL = 3  # a square of the picture with fewer tests stays blank


def write(ident, levels, unit, values, colors):
    bl.meta[ident] = {"w": levels.shape[1], "h": levels.shape[0], "unit": unit, "frames": [], "values": [float(f"{v:.6g}") for v in values], "colors": colors}
    bl.write_picture(ident, levels)


def finish(name, extra):
    rasters = {k: {**m, "colors": ["#%02x%02x%02x" % tuple(c) for c in m["colors"]]} for k, m in bl.meta.items()}
    (bl.OUT / f"{name}.json").write_text(json.dumps({**extra, "rasters": rasters}, indent=1, ensure_ascii=False) + "\n", encoding="utf8")


# ── Ookla ───────────────────────────────────────────────────────────────────

STEP = 0.05  # degrees of the grid that says which country a tile is in
FINE = 0.002  # and of the finer grids around small countries, whose neighbours are close
SMALL = 4  # degrees: a country narrower and lower than this gets a finer grid of its own
TOO_SMALL = {"VA", "MC", "GI"}  # smaller than the outlines can tell apart from the neighbours


class Countries:
    """Says which country a point is in: a coarse grid of the world, with finer ones around small
    countries."""

    def __init__(self):
        self.codes, rings = outlines()
        self.world = draw(rings, -180, 90, 360, 180, STEP, 3)
        self.local = []
        for n, code in enumerate(self.codes):
            own = [r for r in rings if r["n"] == n]
            if not own:
                continue
            west, south = min(r["box"][0] for r in own), min(r["box"][1] for r in own)
            east, north = max(r["box"][2] for r in own), max(r["box"][3] for r in own)
            if east - west >= SMALL or north - south >= SMALL:
                continue
            west, south, east, north = west - 0.1, south - 0.1, east + 0.1, north + 0.1
            near = [r for r in rings if r["box"][0] < east and r["box"][2] > west and r["box"][1] < north and r["box"][3] > south]
            self.local.append((west, south, east, north, draw(near, west, north, east - west, north - south, FINE, 50)))

    def of(self, lon, lat):
        """Country numbers (0 = none) of the points."""
        def look(grid, west, north, step, x, y):
            return grid[np.clip(((north - y) / step).astype(int), 0, grid.shape[0] - 1), np.clip(((x - west) / step).astype(int), 0, grid.shape[1] - 1)]
        out = look(self.world, -180, 90, STEP, lon, lat)
        for west, south, east, north, grid in self.local:
            here = np.flatnonzero((lon >= west) & (lon < east) & (lat > south) & (lat <= north))
            if len(here):
                out[here] = look(grid, west, north, FINE, lon[here], lat[here])
        return out


def outlines():
    """The country codes and every polygon of the Natural Earth outlines."""
    features = json.loads((RAW / "naturalearth" / "ne_50m_admin_0_countries.geojson").read_text(encoding="utf8"))["features"]
    rings = []
    codes = [None]
    for f in features:
        code = f["properties"].get("ISO_A2_EH")
        if not code or len(code) != 2 or not code.isalpha():
            continue
        if code not in codes:
            codes.append(code)
        g = f["geometry"]
        for poly in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
            xs, ys = zip(*poly[0])
            rings.append({"n": codes.index(code), "poly": poly, "box": (min(xs), min(ys), max(xs), max(ys))})
    return codes, rings


def draw(rings, west, north, width, height, step, spread):
    """A grid of country numbers over a box of degrees, grown `spread` cells beyond the outlines
    (they are generalised: a tile just off a coast belongs to the nearest country)."""
    im = Image.new("I", (math.ceil(width / step - 1e-9), math.ceil(height / step - 1e-9)), 0)
    pen = ImageDraw.Draw(im)
    area = lambda r: (r["box"][2] - r["box"][0]) * (r["box"][3] - r["box"][1])
    # large outlines first, so that a country inside another one is drawn over it
    for r in sorted(rings, key=lambda r: -area(r)):
        pts = [[((x - west) / step, (north - y) / step) for x, y in ring] for ring in r["poly"]]
        pen.polygon(pts[0], fill=r["n"])
        for hole in pts[1:]:
            pen.polygon(hole, fill=0)
    grid = np.array(im, dtype=np.int32)
    for _ in range(spread):
        for axis, shift in ((0, 1), (0, -1), (1, 1), (1, -1)):
            near = np.roll(grid, shift, axis)
            grid = np.where(grid == 0, near, grid)
    return grid


def dbf_records(stream, chunk=200_000):
    """Yields (fields, rows) of a dBASE table read from a stream: rows is a (n, record length) array
    of bytes and fields maps a column name to its slice."""
    head = stream.read(32)
    count, header, length = struct.unpack("<IHH", head[4:12])
    described = stream.read(header - 32)
    fields, at = {}, 1  # the first byte of a record is its deletion mark
    for i in range(0, len(described) - 1, 32):
        d = described[i:i + 32]
        if d[0] == 0x0D:
            break
        name = d[:11].split(b"\0")[0].decode("ascii")
        fields[name] = slice(at, at + d[16])
        at += d[16]
    left = count
    while left:
        n = min(chunk, left)
        need = n * length
        parts = []
        while need:
            block = stream.read(need)
            if not block:
                raise ValueError("the table ended early")
            parts.append(block)
            need -= len(block)
        yield fields, np.frombuffer(b"".join(parts), np.uint8).reshape(n, length)
        left -= n


def column(rows, where):
    """A numeric column as floats; blank cells become NaN."""
    text = np.ascontiguousarray(rows[:, where]).view(f"S{where.stop - where.start}").ravel()
    text = np.char.strip(text)
    text[(text == b"") | np.char.startswith(text, b"*")] = b"nan"
    return text.astype(np.float64)


SPEED_EDGES = [0, 1, 2, 4, 6, 8, 10, 15, 20, 25, 30, 40, 50, 60, 75, 90, 110, 130, 160, 200, 250, 300, 400, 500, 700, 1000, 2000]
bl.RAMPS["speed"] = ("log", [(0.5, "#3b1c32"), (4, "#7a2e4a"), (12, "#c4543f"), (30, "#e8a03c"), (65, "#d9d36a"), (140, "#6cc38a"), (300, "#3aa6d0"), (900, "#cbe9ff")])


def ookla(year, quarter):
    world = Countries()
    codes = world.codes
    lon_px, lat_px = bl.grid(W)
    H = len(lat_px)
    y = lambda lat: np.log(np.tan(math.pi / 4 + np.radians(lat) / 2))
    top, bottom = y(bl.LAT_N), y(bl.LAT_S)
    values = bl.mids(SPEED_EDGES)
    colors = None
    countries = {}
    for kind in ("fixed", "mobile"):
        n = len(codes)
        sums = np.zeros((4, n))  # tests, tests × download, tests × upload, tests × latency
        pixels = np.zeros((2, W * H))  # tests, tests × download
        with zipfile.ZipFile(RAW / "ookla" / f"{kind}.zip") as z:
            name = next(x for x in z.namelist() if x.endswith(".dbf"))
            with z.open(name) as stream:
                for fields, rows in dbf_records(stream):
                    tests = column(rows, fields["tests"])
                    down = column(rows, fields["avg_d_kbps"]) / 1000
                    up = column(rows, fields["avg_u_kbps"]) / 1000
                    lat_ms = column(rows, fields["avg_lat_ms"])
                    lon, lat = column(rows, fields["tile_x"]), column(rows, fields["tile_y"])  # the tile's centre
                    good = np.isfinite(tests) & np.isfinite(down) & np.isfinite(up) & np.isfinite(lat_ms) & (tests > 0)
                    good &= (np.abs(lon) <= 180) & (np.abs(lat) <= 90)
                    tests, down, up, lat_ms, lon, lat = (a[good] for a in (tests, down, up, lat_ms, lon, lat))
                    c = world.of(lon, lat)
                    for k, v in enumerate((tests, tests * down, tests * up, tests * lat_ms)):
                        sums[k] += np.bincount(c, v, n)
                    col = np.clip(((lon + 180) / 360 * W).astype(int), 0, W - 1)
                    row = np.floor((top - y(lat)) / (top - bottom) * H).astype(int)
                    on = (row >= 0) & (row < H)
                    flat = row[on] * W + col[on]
                    pixels[0] += np.bincount(flat, tests[on], W * H)
                    pixels[1] += np.bincount(flat, (tests * down)[on], W * H)
        with np.errstate(invalid="ignore", divide="ignore"):
            mean = np.where(pixels[0] >= MIN_PIXEL, pixels[1] / pixels[0], np.nan).reshape(H, W)
        colors = colors or bl.palette("speed", values)
        write(f"net{kind}", bl.levels_of(mean, SPEED_EDGES), "Mbit/s", values, colors)
        countries[kind] = {
            codes[i]: [round(float(sums[1, i] / sums[0, i]), 2), round(float(sums[2, i] / sums[0, i]), 2), round(float(sums[3, i] / sums[0, i]), 1), int(sums[0, i])]
            for i in range(1, n) if sums[0, i] >= MIN_TESTS and codes[i] not in TOO_SMALL
        }
        print(f"[worldshift] ookla {kind}: {int(sums[0].sum()):,} tests, {len(countries[kind])} countries, {int(sums[0, 0]):,} tests outside every outline")
    finish("ookla", {"quarter": f"{year} Q{quarter}", "year": int(year), "columns": ["download", "upload", "latency", "tests"], "countries": countries})


# ── GEM seismic hazard ──────────────────────────────────────────────────────

# peak ground acceleration (g) with a 10% chance of being passed in 50 years, and the colours of
# the foundation's own poster, a touch darker for the dark page
PGA_EDGES = [0, 0.01, 0.02, 0.03, 0.05, 0.08, 0.13, 0.2, 0.35, 0.55, 0.9, 1.5]
PGA_COLORS = [(255, 255, 255), (215, 227, 238), (181, 202, 255), (143, 179, 255), (127, 151, 255), (171, 207, 99), (232, 245, 158), (255, 250, 20), (255, 209, 33), (255, 163, 10), (255, 76, 0)]


def tiff_grid(data):
    """An uncompressed single-band float64 GeoTIFF stored row by row: (array, west, north, dx, dy)."""
    if data[:4] != b"II*\0":
        raise ValueError("not a little-endian TIFF")
    at = struct.unpack_from("<I", data, 4)[0]
    codes = {3: "H", 4: "I", 12: "d"}  # the number types the tags read here use
    tags = {}
    for i in range(struct.unpack_from("<H", data, at)[0]):
        tag, kind, count, raw = struct.unpack_from("<HHI4s", data, at + 2 + 12 * i)
        if kind not in codes:
            continue
        size = struct.calcsize(codes[kind]) * count
        body = raw[:size] if size <= 4 else data[struct.unpack("<I", raw)[0]:][:size]
        tags[tag] = struct.unpack(f"<{count}" + codes[kind], body)
    w, h = tags[256][0], tags[257][0]
    offsets = tags[273]
    if tags[258][0] != 64 or tags[259][0] != 1 or tags[339][0] != 3 or any(b - a != w * 8 for a, b in zip(offsets, offsets[1:])):
        raise ValueError("unexpected layout of the hazard raster")
    arr = np.frombuffer(data, "<f8", w * h, offsets[0]).reshape(h, w)
    return arr, tags[33922][3], tags[33922][4], tags[33550][0], tags[33550][1]


def gem():
    with zipfile.ZipFile(RAW / "gem" / "pga475.zip") as z:
        arr, west, north, dx, dy = tiff_grid(z.read(next(x for x in z.namelist() if x.endswith(".tif"))))
    arr = np.where((arr < 0) | (arr > 20), np.nan, arr)
    lon, lat = bl.grid(W)
    col = np.clip(((lon - west) / dx).astype(int), 0, arr.shape[1] - 1)
    row = np.floor((north - lat) / dy).astype(int)
    inside = (row >= 0) & (row < arr.shape[0])
    out = arr[np.clip(row, 0, arr.shape[0] - 1)][:, col]
    out[~inside] = np.nan
    # the calmest classes are darkened most: on the dark page their near-white would shout loudest
    dark = np.array([27, 34, 44])
    shade = [0.72, 0.6, 0.42, 0.3, 0.22] + [0.16] * 6
    colors = [[int(round(x)) for x in np.array(c) * (1 - k) + dark * k] for c, k in zip(PGA_COLORS, shade)]
    write("seismic", bl.levels_of(out, PGA_EDGES), "g", bl.mids(PGA_EDGES), colors)
    finish("gem", {})
    print(f"[worldshift] gem: {np.isfinite(out).sum():,} squares with a value, highest {np.nanmax(out):.2f} g")


# ── Global Fishing Watch apparent fishing effort ────────────────────────────

# fishing hours in the year per 100 km2
FISH_EDGES = [0, 0.5, 1, 2, 3, 5, 8, 12, 18, 25, 40, 65, 100, 160, 250, 400, 650, 1000, 1600, 2500, 4000, 6500, 10000]
FISH_TOP = 1e12  # the last level holds everything above the last edge
bl.RAMPS["fishing"] = ("log", [(0.25, "#17364f"), (2, "#1f5f7e"), (10, "#2a948c"), (50, "#8cc56f"), (250, "#efc64f"), (1500, "#ee7a40"), (10000, "#ffe3d0")])
CELL = 10  # squares to a degree
AREA = 2  # the squares that say whose flags fish there: halves of a degree
MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]


def flag_codes():
    """ISO 3166 alpha-3 to alpha-2, as the Natural Earth outlines pair them."""
    features = json.loads((RAW / "naturalearth" / "ne_50m_admin_0_countries.geojson").read_text(encoding="utf8"))["features"]
    pairs = {}
    for ft in features:
        p = ft["properties"]
        two = p.get("ISO_A2_EH")
        if two and len(two) == 2 and two.isalpha():
            for key in ("ISO_A3_EH", "ISO_A3", "ADM0_A3"):
                pairs.setdefault(p.get(key), two)
    # parts of a country that fishing fleets are listed under, which the outlines do not set apart
    for three, two in (("BES", "BQ"), ("CCK", "CC"), ("CXR", "CX"), ("GIB", "GI"), ("GLP", "GP"), ("GUF", "GF"), ("MTQ", "MQ"), ("REU", "RE")):
        pairs.setdefault(three, two)
    return pairs


def fishing_density(grid):
    """Fishing hours per 100 km2 of each square of a tenth of a degree, as levels of the picture."""
    south = (np.arange(grid.shape[0]) + 0.5) / CELL - 90
    km2 = (111.32 / CELL) ** 2 * np.cos(np.radians(south))[:, None]
    density = np.where(grid > 0, grid / km2 * 100, np.nan)
    # a picture as fine as the data: a tenth of a degree to a pixel at the equator
    return bl.levels_of(bl.from_latlon(density[::-1], 360 * CELL), FISH_EDGES + [FISH_TOP])


def whose(square, flag, hours, names):
    """For every half-degree square, the three flags with most fishing hours and their shares in
    percent: a flat list of (square, flag, share, flag, share, flag, share), -1 where there is none."""
    key, back = np.unique(square.astype(np.int64) * 1000 + flag, return_inverse=True)
    summed = np.bincount(back, hours)
    cell, who = key // 1000, key % 1000
    order = np.lexsort((who, -summed, cell))
    cell, who, summed = cell[order], who[order], summed[order]
    first = np.flatnonzero(np.r_[True, cell[1:] != cell[:-1]])
    total = np.add.reduceat(summed, first)
    ends = np.r_[first[1:], len(cell)]
    used, out = {}, []
    for start, end, all_hours in zip(first, ends, total):
        if all_hours < 1:  # less than an hour in the square: nothing to say
            continue
        row = [int(cell[start])]
        for k in range(3):
            share = round(100 * summed[start + k] / all_hours) if start + k < end else 0
            if share < 1:
                row += [-1, 0]
                continue
            code = names[who[start + k]]
            row += [used.setdefault(code, len(used)), int(share)]
        out += row
    return {"per": AREA, "flags": list(used), "cells": out}


def gfw(year):
    two = flag_codes()
    codes, number = [], {}  # a number for every flag code of the file
    flags = collections.Counter()
    months = {}
    with zipfile.ZipFile(RAW / "gfw" / f"fleet-monthly-{year}.zip") as z:
        for name in sorted(n for n in z.namelist() if n.endswith(".csv")):
            with z.open(name) as stream:
                rows = csv.reader(io.TextIOWrapper(stream, "utf-8"))
                at = {k: i for i, k in enumerate(next(rows))}
                y_at, m_at, lat_at, lon_at, flag_at, hours_at = (at[k] for k in ("year", "month", "cell_ll_lat", "cell_ll_lon", "flag", "fishing_hours"))
                lats, lons, hours, who, month = [], [], [], [], set()
                for r in rows:
                    v = float(r[hours_at] or 0)
                    if v <= 0:
                        continue
                    if r[y_at] != year:
                        raise ValueError(f"{name}: a row of {r[y_at]}")
                    month.add(int(r[m_at]))
                    code = r[flag_at]
                    if code not in number:
                        number[code] = len(codes)
                        codes.append(code)
                    lats.append(r[lat_at])
                    lons.append(r[lon_at])
                    hours.append(v)
                    who.append(number[code])
                    flags[code] += v
            if len(month) != 1:
                raise ValueError(f"{name}: the months {sorted(month)}")
            row = np.clip(np.round((np.array(lats, float) + 90) * CELL).astype(int), 0, 180 * CELL - 1)
            col = np.clip(np.round((np.array(lons, float) + 180) * CELL).astype(int), 0, 360 * CELL - 1)
            months[month.pop()] = (row, col, np.array(hours), np.array(who))
    if sorted(months) != list(range(1, 13)):
        raise ValueError(f"gfw: only the months {sorted(months)}")
    # a flag nobody can name (guessed from the waters, or not a country code) is shown as unknown
    names = [two.get(c, "?") for c in codes]
    known = sorted(set(names))
    merged = np.array([known.index(n) for n in names])
    values = bl.mids(FISH_EDGES) + [FISH_EDGES[-1]]
    colors = bl.palette("fishing", values)
    whole = np.zeros((180 * CELL, 360 * CELL))
    for old in bl.OUT.glob("fishing-flags-*.json"):
        old.unlink()

    def squares(row, col):
        return (row // (CELL // AREA)) * (360 * AREA) + col // (CELL // AREA)

    def save(part, data):
        (bl.OUT / f"fishing-flags-{part}.json").write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf8")

    for m in range(1, 13):
        row, col, hours, who = months[m]
        grid = np.zeros_like(whole)
        np.add.at(grid, (row, col), hours)
        whole += grid
        if m == 1:
            bl.meta["fishing"] = {"w": 360 * CELL, "h": len(bl.grid(360 * CELL)[1]), "unit": "fishing hours per 100 km2", "frames": [""] + bl.MONTHS,
                                  "labels": ["Whole year"] + MONTH_NAMES, "start": 0, "values": [float(f"{v:.6g}") for v in values], "colors": colors}
        bl.write_picture(f"fishing-{m:02d}", fishing_density(grid))
        save(f"{m:02d}", whose(squares(row, col), merged[who], hours, known))
    bl.write_picture("fishing", fishing_density(whole))
    row, col, hours, who = (np.concatenate([months[m][k] for m in months]) for k in range(4))
    save("year", whose(squares(row, col), merged[who], hours, known))
    total = float(whole.sum())
    # a flag is a state only where the vessel's number or a registry says so: the guesses from where
    # a vessel spends its time (UNKNOWN-xxx) are counted apart
    stated = {k: round(v) for k, v in sorted(flags.items()) if len(k) == 3}
    finish("gfw", {"year": int(year), "total": round(total), "unflagged": round(total - sum(stated.values())), "flags": stated})
    south = (np.arange(whole.shape[0]) + 0.5) / CELL - 90
    below = float(whole[south < bl.LAT_S].sum()) / total
    unnamed = sorted(c for c in codes if len(c) == 3 and c not in two)
    print(f"[worldshift] gfw {year}: {total:,.0f} fishing hours, {len(stated)} flags, {(total - sum(stated.values())) / total:.1%} without a flag, {below:.2%} south of the picture; codes without a two-letter pair: {unnamed}")


# ── The World Atlas of Artificial Night Sky Brightness ──────────────────────

NATURAL = 0.174  # mcd/m2: the brightness of a night sky without artificial light, as the atlas takes it
POLLUTED = 0.08 * NATURAL  # above this the sky counts as light-polluted
NO_MILKY_WAY = 0.688  # mcd/m2: above this the Milky Way is no longer seen (Falchi et al. 2016)
# artificial brightness in mcd/m2: 1%, 2%, 4%, 8% and 16% of the natural sky, then the lines the
# atlas's authors draw (8%; 0.087, where the winter Milky Way is gone; 0.688, where all of it is;
# 3, where the eye no longer adapts to the dark) and steps between them
GLOW_EDGES = [NATURAL * 0.01, NATURAL * 0.02, NATURAL * 0.04, POLLUTED, NATURAL * 0.16, NATURAL * 0.32, 0.087, 0.174, 0.348, NO_MILKY_WAY, 1.4, 3.0, 7.0]
GLOW_TOP = 1e12
bl.RAMPS["skyglow"] = ("log", [(0.0025, "#232a3d"), (0.01, "#28407a"), (0.03, "#2b6f9e"), (0.08, "#2f8f6a"), (0.2, "#8fae4a"), (0.5, "#e2c344"), (1.2, "#e9803c"), (3, "#d6425a"), (7, "#e58ad0"), (15, "#fff1f8")])


def light():
    shrink = 12  # squares of the atlas (30 arc seconds) to a tenth of a degree
    with zipfile.ZipFile(RAW / "light" / "World_Atlas_2015.zip") as z:
        with z.open("World_Atlas_2015.tif") as f:
            head = f.read(1 << 20)
            first = struct.unpack_from("<I", head, 4)[0]
            tags = {}
            for i in range(struct.unpack_from("<H", head, first)[0]):
                tag, kind, count, raw = struct.unpack_from("<HHI4s", head, first + 2 + 12 * i)
                code = {3: "H", 4: "I", 12: "d"}.get(kind)
                if not code:
                    continue
                size = struct.calcsize(code) * count
                body = raw[:size] if size <= 4 else head[struct.unpack("<I", raw)[0]:][:size]
                tags[tag] = struct.unpack(f"<{count}{code}", body)
            width, height, side = tags[256][0], tags[257][0], tags[322][0]
            offsets = tags[324]
            across, down = -(-width // side), -(-height // side)
            if tags[258][0] != 32 or tags[259][0] != 1 or tags[339][0] != 3 or width % shrink or len(offsets) != across * down \
                    or any(b - a != side * side * 4 for a, b in zip(offsets, offsets[1:])):
                raise ValueError("unexpected layout of the atlas")
            dx, dy, north = tags[33550][0], tags[33550][1], tags[33922][4]
            if offsets[0] <= len(head):
                head = head[offsets[0]:]
            else:
                f.read(offsets[0] - len(head))
                head = b""
            rows_out, cols_out = 180 * CELL, 360 * CELL
            total, seen, polluted, lost = (np.zeros((rows_out, cols_out)) for _ in range(4))
            for band in range(down):
                need = across * side * side * 4 - len(head)
                parts = [head]
                while need:
                    block = f.read(need)
                    if not block:
                        raise ValueError("the atlas ended early")
                    parts.append(block)
                    need -= len(block)
                data = b"".join(parts)
                head = data[across * side * side * 4:]
                cube = np.frombuffer(data, "<f4", across * side * side).reshape(across, side, side)
                strip = cube.transpose(1, 0, 2).reshape(side, across * side)[:, :width]
                for r in range(min(side, height - band * side)):
                    lat = north - (band * side + r + 0.5) * dy
                    out = int((lat + 90) * CELL)
                    line = strip[r]
                    good = np.isfinite(line) & (line >= 0)
                    line = np.where(good, line, 0)
                    for target, v in ((total, line), (seen, good), (polluted, good & (line > POLLUTED)), (lost, good & (line > NO_MILKY_WAY))):
                        target[out] += v.reshape(cols_out, shrink).sum(1)
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = np.where(seen > 0, total / seen, np.nan)
    # a sky within 1% of the natural one is left uncoloured
    mean[mean < GLOW_EDGES[0]] = np.nan
    values = bl.mids(GLOW_EDGES) + [GLOW_EDGES[-1]]
    levels = bl.levels_of(bl.from_latlon(mean[::-1], cols_out), GLOW_EDGES + [GLOW_TOP])
    write("skyglow", levels, "mcd/m2 of artificial light", values, bl.palette("skyglow", values))
    # the shares of each country's area, from the squares whose centre lies in it
    world = Countries()
    lon = (np.arange(cols_out) + 0.5) / CELL - 180
    south = (np.arange(rows_out) + 0.5) / CELL - 90
    n = len(world.codes)
    area, bad, gone = np.zeros(n), np.zeros(n), np.zeros(n)
    for r in np.flatnonzero(seen.any(1)):
        c = world.of(lon, np.full(cols_out, south[r]))
        w = math.cos(math.radians(south[r]))
        have = seen[r] > 0
        for target, v in ((area, seen[r]), (bad, polluted[r]), (gone, lost[r])):
            target += np.bincount(c[have], w * v[have], n)
    countries = {world.codes[i]: [round(100 * bad[i] / area[i], 1), round(100 * gone[i] / area[i], 1)] for i in range(1, n) if area[i] > 100 and world.codes[i] not in TOO_SMALL}
    bl.meta["skyglow"]["countries"] = countries
    finish("light", {})
    print(f"[worldshift] light: {int(np.isfinite(mean).sum()):,} squares with artificial light, {len(countries)} countries, north edge {north:.3f}, step {dx:.6f}")


if __name__ == "__main__":
    {"light": light, "ookla": ookla, "gem": gem, "gfw": gfw}[sys.argv[1]](*sys.argv[2:])
