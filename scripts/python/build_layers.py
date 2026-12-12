"""Turns the downloaded world rasters (data/raw/layers) into small images for the world map.

Every output pixel holds a level: transparent = no data, otherwise the n-th colour of `colors` in
rasters.json stands for the n-th entry of `values`. No two levels share a colour and the images are
lossless, so the app reads the value under the pointer back from the picture. All images cover the
site's map: Web Mercator, 80°N to 56°S.

Usage: python scripts/python/build_layers.py   (requires Pillow and numpy)
"""
import json
import math
import pathlib
import re
import shutil
import warnings
import zipfile

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
SRC = pathlib.Path(__file__).resolve().parents[2] / "data" / "raw" / "layers"
OUT = SRC / "out"
OUT.mkdir(parents=True, exist_ok=True)
LAT_N, LAT_S = 80, -56
MONTHS = [f"{m:02d}" for m in range(1, 13)]
meta = {}


pictures = {}


def save(name, levels):
    pictures[name] = levels.astype(np.uint8)


# Colour ramps: (value, colour) stops, mixed on a linear or logarithmic value axis
RAMPS = {
    "airtemp": ("lin", [(-45, "#2b1559"), (-25, "#3b55b8"), (-8, "#5aa6e0"), (2, "#a9dceb"), (10, "#cfe3a8"), (18, "#efd469"), (25, "#ec9a45"), (31, "#d9503a"), (40, "#7d1230")]),
    "seatemp": ("lin", [(-2, "#20285e"), (4, "#2c5aa8"), (11, "#3a9fc0"), (17, "#63c9a0"), (22, "#d6d873"), (27, "#ee9a48"), (32, "#c93a3a")]),
    "rain": ("lin", [(0, "#6b5636"), (0.6, "#a08a4f"), (1.6, "#9fb866"), (3.5, "#46a07f"), (7, "#2f78c8"), (14, "#6350c9"), (30, "#d08be8")]),
    "snow": ("log", [(2, "#243a57"), (10, "#35608f"), (30, "#5b93c4"), (80, "#a7d0ee"), (200, "#ffffff")]),
    "vegetation": ("lin", [(0, "#6f5f45"), (0.15, "#a4905c"), (0.3, "#c2bd63"), (0.5, "#7dbb52"), (0.7, "#35933f"), (0.9, "#0f6130")]),
    "wind": ("lin", [(0, "#1a2340"), (3, "#2b5d9e"), (5, "#38a0a8"), (7, "#86c96f"), (9, "#ecd35c"), (12, "#e2703c"), (16, "#a3244d")]),
    "lightning": ("log", [(0.1, "#1d1b3a"), (1, "#45296f"), (6, "#93357f"), (20, "#dd5563"), (50, "#f7a552"), (140, "#fff6c0")]),
    "popdensity": ("log", [(0.5, "#1c2740"), (4, "#31407e"), (25, "#6d3f98"), (90, "#b8458e"), (250, "#ee6f5b"), (600, "#f8ae5c"), (1200, "#fff2b3")]),
    "nightlights": ("lin", [(1, "#26231f"), (8, "#6b5024"), (20, "#c98f35"), (34, "#f6cf74"), (48, "#fffbe8")]),
    "traveltime": ("log", [(5, "#fdf3b0"), (30, "#f3c65c"), (90, "#e58a4a"), (240, "#c2506a"), (720, "#7a3a86"), (2160, "#38306d"), (10000, "#171c38")]),
    "topo": ("lin", [(0, "#2f6a46"), (200, "#5e9752"), (500, "#a3b366"), (1000, "#d9c47c"), (1600, "#c99a5c"), (2500, "#a6714b"), (3500, "#8a6457"), (4500, "#b3a5a0"), (6000, "#ffffff")]),
    "aerosol": ("lin", [(0, "#1d3a4a"), (0.1, "#2f6f7a"), (0.2, "#7fae6a"), (0.35, "#e2c25a"), (0.6, "#e0803f"), (1.0, "#b8304a"), (1.6, "#6e1a3a")]),
    "methane": ("lin", [(1650, "#1d3a5c"), (1750, "#2f7aa0"), (1800, "#79c4a0"), (1850, "#e2d070"), (1900, "#e0803f"), (1950, "#b8304a")]),
    "plankton": ("log", [(0.01, "#1c2b5a"), (0.05, "#2a5aa0"), (0.15, "#2fa0a0"), (0.5, "#7fcf6a"), (1.5, "#e8e060"), (5, "#f2a24a"), (20, "#e04a4a")]),
    "landtemp": ("lin", [(-40, "#2b1559"), (-20, "#3b55b8"), (0, "#7fb8e0"), (15, "#cfe3a8"), (30, "#efd469"), (42, "#e0803f"), (55, "#c5304a"), (70, "#6e1a3a")]),
    "soilmoisture": ("lin", [(0, "#8a6a3c"), (8, "#c2a35a"), (18, "#a9c46a"), (30, "#3f9e7a"), (42, "#2f6fb8"), (50, "#243a8f")]),
    "salinity": ("lin", [(0, "#1d3a8f"), (30, "#2f6fb8"), (33, "#4fa8c9"), (35, "#7fcf9a"), (37, "#e2d070"), (39, "#e0803f"), (40, "#b8304a")]),
    "carbonmonoxide": ("lin", [(40, "#1d3a5c"), (80, "#2f7aa0"), (110, "#79c4a0"), (140, "#e2d070"), (180, "#e0803f"), (220, "#b8304a")]),
    "watervapour": ("lin", [(0, "#8a6a3c"), (8, "#c2a35a"), (20, "#8fc78a"), (35, "#3fa6b0"), (50, "#2f6fb8"), (70, "#4b2f8f")]),
    "albedo": ("lin", [(0, "#14202e"), (0.08, "#2c4a3a"), (0.18, "#7a8a4a"), (0.3, "#d6c27a"), (0.5, "#e8e4d6"), (0.8, "#ffffff")]),
    "footprint": ("lin", [(0, "#12343b"), (3, "#256b5f"), (8, "#8fae5a"), (15, "#e6c45a"), (25, "#e0803f"), (40, "#c5304a")]),
}
# the colours of Beck et al., the ones climate zones are usually drawn in, a touch darker
KOPPEN = ["0000ff", "0078ff", "46aafa", "ff0000", "ff9696", "f5a500", "ffdc64", "ffff00", "c8c800", "969600", "96ff96", "64c864", "329632", "c8ff50", "64ff50", "32c800", "ff00ff", "c800c8", "963296", "966496", "aaafff", "5a78dc", "4b50b4", "320087", "00ffff", "37c8ff", "007d7d", "00465f", "b2b2b2", "666666"]


def rgb(c):
    return np.array([int(c.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)], float)


def palette(ident, values):
    """One colour per level, all different."""
    if ident == "koppen":
        cols = [rgb(c) * 0.84 + rgb("#1b222c") * 0.16 for c in KOPPEN]
    else:
        scale, stops = RAMPS[ident]
        f = (lambda v: math.log10(max(v, 1e-3))) if scale == "log" else (lambda v: v)
        xs = [f(v) for v, _ in stops]
        cs = np.array([rgb(c) for _, c in stops])
        cols = [rgb("#d9c8f2") if ident == "snow" and v >= ICE else np.array([np.interp(f(v), xs, cs[:, k]) for k in range(3)]) for v in values]
    out, seen = [], set()
    for c in cols:
        c = [int(round(x)) for x in c]
        while tuple(c) in seen:
            c[2] = c[2] + 1 if c[2] < 255 else 0
        seen.add(tuple(c))
        out.append(c)
    return out


def write_picture(name, levels, method=6):
    cols = meta[name.split("-")[0]]["colors"]
    lut = np.array([[0, 0, 0, 0]] + [[*c, 255] for c in cols], np.uint8)
    Image.fromarray(lut[levels.astype(np.uint8)], "RGBA").save(OUT / f"{name}.webp", "WEBP", lossless=True, method=method, exact=True)


def write_pictures():
    for name, levels in pictures.items():
        write_picture(name, levels)


def register(ident, shape, values, unit, frames, labels=None, start=None):
    """`frames` are months ("01"…"12") or, with `labels`, years or periods; `start` is the frame a
    map opens on. A map with years also keeps its usual picture (no frame) for the country pages."""
    meta[ident] = {"w": shape[1], "h": shape[0], "unit": unit, "frames": frames, "values": [float(f"{v:.6g}") for v in values], "colors": palette(ident, values)}
    if labels:
        meta[ident]["labels"] = labels
        meta[ident]["start"] = len(frames) - 1 if start is None else start


def levels_of(data, edges):
    """Level of each value (1-based) for ascending edges; NaN gives 0."""
    out = np.clip(np.digitize(np.nan_to_num(data, nan=edges[0]), edges), 1, len(edges) - 1)
    out[~np.isfinite(data)] = 0
    return out


def mids(edges):
    return [(a + b) / 2 for a, b in zip(edges, edges[1:])]


def colormap(ident):
    """(rgb array, value array) of a GIBS colour map; each colour stands for a range of values."""
    xml = (SRC / f"{ident}.colormap.xml").read_text(encoding="utf8")
    rgb, val = [], []
    for e in re.findall(r"<ColorMapEntry [^>]+>", xml):
        if 'nodata="true"' in e or 'transparent="true"' in e:
            continue
        v = re.search(r' value="([^"]+)"', e)
        if not v:
            continue
        nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?", v.group(1).replace("-INF", "").replace("+INF", "").replace("INF", ""))]
        if not nums:
            continue
        rgb.append([int(x) for x in re.search(r'rgb="([^"]+)"', e).group(1).split(",")])
        val.append(sum(nums) / len(nums))
    return np.array(rgb), np.array(val)


def decode(ident, file):
    """Values of a GIBS picture (NaN where transparent)."""
    rgb, val = colormap(ident)
    im = np.array(Image.open(SRC / file).convert("RGBA")).astype(np.int32)
    key = (im[..., 0] << 16) | (im[..., 1] << 8) | im[..., 2]
    uniq, inv = np.unique(key, return_inverse=True)
    cols = np.stack([uniq >> 16, (uniq >> 8) & 255, uniq & 255], 1)
    # the server may blend neighbouring colours: take the closest entry of the colour map
    best = np.array([int(((rgb - c) ** 2).sum(1).argmin()) for c in cols])
    out = val[best][inv].reshape(key.shape)
    out[im[..., 3] < 128] = np.nan
    return out


def gibs(ident, unit, edges, frames=None, fix=lambda v: v, year=None):
    year = year or YEAR
    shape = None
    for f in frames or [""]:
        name = f"{ident}-{f}" if f else ident
        lv = levels_of(fix(decode(ident, f"{name}.png")), edges)
        shape = lv.shape
        save(name, lv)
    register(ident, shape, mids(edges), unit, frames or [])
    if frames:
        history(ident, lambda files: levels_of(fix(decode(ident, files[0])), edges), year)


# ── the other years of the monthly maps ──
YEAR = 2024  # the year of the pictures without a year in their name (GIBS_YEAR of fetch.mjs)
YEARS = range(2000, 2026)
PAST = SRC.parent / "history"
BUILT = SRC.parent.parent / "processed" / "layers"


def history(ident, levels, year=YEAR, own=None):
    """Writes `{ident}-{year}-{month}.webp` for every month there is a download of (or a picture
    already built from one), and records the months of each year. `levels(files)` turns the files of
    one month into the levels of its picture. `year` is the one whose pictures carry no year in their
    name, with the months `own` (all twelve when not given)."""
    found = {}
    for y in YEARS:
        if y == year:
            found[str(y)] = list(own or MONTHS)
            continue
        for m in MONTHS:
            name = f"{ident}-{y}-{m}"
            raw = sorted(PAST.glob(f"{name}*.png"))
            old = BUILT / f"{name}.webp"
            if old.exists():
                shutil.copyfile(old, OUT / old.name)
            elif raw and (ident not in ("snow", "plankton") or len(raw) >= 2):
                try:
                    write_picture(name, levels([f"../history/{p.name}" for p in raw]), method=4)
                except Exception as error:  # a broken download: the month is left out
                    print(f"[worldshift] layers: {name} left out ({error})")
                    continue
            else:
                continue
            found.setdefault(str(y), []).append(m)
    meta[ident]["year"] = str(year)
    meta[ident]["history"] = found


def grid(w):
    """Longitude and latitude of each pixel of an output image `w` pixels wide."""
    h = round(w * 2305 / 4000)
    y = lambda lat: math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
    top, bottom = y(LAT_N), y(LAT_S)
    lon = (np.arange(w) + 0.5) / w * 360 - 180
    lat = np.degrees(2 * np.arctan(np.exp(top - (np.arange(h) + 0.5) / h * (top - bottom))) - math.pi / 2)
    return lon, lat


def from_latlon(arr, w, north=90.0, south=-90.0):
    """Nearest-neighbour sampling of a latitude/longitude grid that spans all longitudes."""
    lon, lat = grid(w)
    H, W = arr.shape
    col = np.clip(((lon + 180) / 360 * W).astype(int), 0, W - 1)
    row = np.floor((north - lat) / (north - south) * H).astype(int)
    ok = (row >= 0) & (row < H)
    out = arr[np.clip(row, 0, H - 1)][:, col].astype(float)
    out[~ok] = np.nan
    return out


ICE = 1000  # the level of the snow map that stands for an ice cap


KOPPEN_PERIODS = [("1901", "1901_1930", "1901–1930"), ("1931", "1931_1960", "1931–1960"), ("1961", "1961_1990", "1961–1990"), ("1991", "1991_2020", "1991–2020"),
                  ("2041", "2041_2070/ssp245", "2041–2070, projected"), ("2071", "2071_2099/ssp245", "2071–2099, projected")]


def koppen_grid(period="1991_2020"):
    """Köppen–Geiger classes (1–30) of a period on a latitude/longitude grid. Future periods follow
    the middle-of-the-road emissions scenario (SSP2-4.5)."""
    with zipfile.ZipFile(SRC / "koppen_geiger_tif.zip") as z:
        name = next(n for n in z.namelist() if n.startswith(period + "/") and n.endswith("koppen_geiger_0p1.tif"))
        with z.open(name) as f:
            return np.array(Image.open(f))


def snow():
    """Snow water equivalent by month: the mean of up to four days of the SMAP Level 4 model. The
    model leaves out ice sheets, so the land the Köppen map calls ice cap (class 30) gets a level of
    its own."""
    edges = [1, 5, 10, 20, 30, 40, 50, 60, 80, 100, 120, 160, 201]
    cap = None

    def month(files):
        nonlocal cap
        v = None
        days = [decode("snow", f) for f in files]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)  # sea and no data on all the days
            v = np.nanmean(np.stack(days), 0)
        if cap is None:
            cap = np.nan_to_num(from_latlon(koppen_grid(), v.shape[1])) == 30
        lv = levels_of(np.where(v < 1, np.nan, v), edges)
        lv[cap] = len(edges)
        return lv

    shape = None
    for f in MONTHS:
        lv = month([f"snow-{f}-{d}.png" for d in ("01", "08", "15", "22")])
        shape = lv.shape
        save(f"snow-{f}", lv)
    register("snow", shape, [*mids(edges), ICE], "mm of water", MONTHS)
    history("snow", month)


def plankton():
    """Chlorophyll in the sea by month: the mean, in logarithms, of up to eight days of the PACE
    satellite (clouds and swath gaps hide a different part of the sea each day). The satellite flies
    since February 2024, so 2025 is the year without a year in its picture names and the months
    before March 2024 have no picture."""
    edges = [float(round(x, 5)) for x in np.geomspace(0.01, 20, 48)]
    days = ("01", "05", "09", "13", "17", "21", "25", "28")

    def month(files):
        stack = []
        for f in files:
            d = decode("plankton", f)
            stack.append(np.where(d > 0, d, np.nan))
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)  # sea no day saw
            mean = np.nanmean(np.log10(np.stack(stack)), 0)
        return levels_of(10 ** mean, edges)

    have, shape = [], None
    for f in MONTHS:
        files = [f"plankton-{f}-{d}.png" for d in days if (SRC / f"plankton-{f}-{d}.png").exists()]
        if not files:
            continue
        lv = month(files)
        shape = lv.shape
        save(f"plankton-{f}", lv)
        have.append(f)
    register("plankton", shape, mids(edges), "mg/m³", MONTHS)
    history("plankton", month, 2025, have)


# the levels of the pictures that sharper tiles are cut for too (build_sharp.py)
POP_EDGES = [0, 1, 2, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000, 1500]
TOPO_EDGES = [0, *range(50, 1000, 50), *range(1000, 3000, 100), *range(3000, 6000, 200), 6000, 6500, 7000, 8500]
TRAVEL_EDGES = [0, 10, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1080, 1440, 2160, 2880, 4320, 7200, 14400]
WIDE = 3600  # width of the pictures made from grids: a tenth of a degree to a pixel


def lights(file):
    """The Black Marble picture is blue land plus warm lights, so the lights are what its red channel
    shows above the moonlit ground."""
    im = np.array(Image.open(SRC / file).convert("RGB")).astype(float)
    return np.clip(im[..., 0] - 0.55 * im[..., 2] - 4, 0, None)


def main():
    # ── NASA GIBS ──
    gibs("airtemp", "°C", list(np.arange(-50, 46, 1.0)), MONTHS, lambda v: v - 273.15)
    snow()
    gibs("vegetation", "NDVI", list(np.round(np.arange(0, 1.001, 0.02), 3)), MONTHS, lambda v: np.where(v < 0, 0, v))
    gibs("seatemp", "°C", list(np.arange(-2, 35, 0.5)), MONTHS)
    gibs("wind", "m/s", list(np.arange(0, 20.1, 0.25)), MONTHS)
    gibs("rain", "mm/day", [0.864 * i for i in range(52)], MONTHS, lambda v: v * 86400)
    gibs("aerosol", "", [round(x, 3) for x in np.arange(0, 2.001, 0.025)], MONTHS)
    gibs("methane", "ppb", [float(x) for x in np.arange(1650, 1951, 5.0)], MONTHS)
    plankton()
    gibs("landtemp", "°C", [float(x) for x in np.arange(-40, 71, 1.0)], MONTHS, lambda v: v - 273.15)
    # the model marks ice sheets with the top value of its colour map: they are not soil, so they are left empty
    gibs("soilmoisture", "mm", [float(x) for x in np.arange(0, 51, 1.0)], MONTHS, lambda v: np.where(v >= 50, np.nan, v))
    gibs("salinity", "PSU", [0.0, 30.0] + [round(float(x), 2) for x in np.arange(30.25, 40.01, 0.25)], MONTHS, year=2025)
    gibs("carbonmonoxide", "ppb", [float(x) for x in np.arange(40, 221, 3.0)], MONTHS)
    gibs("watervapour", "mm", [float(x) for x in np.arange(0, 71, 1.0)], MONTHS)
    gibs("albedo", "", [round(float(x), 3) for x in np.arange(0, 0.801, 0.01)], MONTHS)
    gibs("lightning", "flashes/km²/year", [0.1, *range(1, 20), *range(20, 80, 2), *range(80, 151, 5)])
    # population density: the five editions of the grid, 2000 to 2020
    edges = POP_EDGES
    years = [y for y in ("2000", "2005", "2010", "2015") if (SRC / f"popdensity-{y}.png").exists()] + ["2020"]
    for y in years:
        lv = levels_of(decode("popdensity", "popdensity.png" if y == "2020" else f"popdensity-{y}.png"), edges)
        save(f"popdensity-{y}", lv)
    save("popdensity", lv)
    register("popdensity", lv.shape, mids(edges), "people/km²", years, years)
    # height of the land (the sea and land below it are transparent in NASA's picture)
    if (SRC / "topo.png").exists():
        gibs("topo", "m", TOPO_EDGES)
    # night lights, both years on the scale of 2016
    l16 = lights("nightlights.png")
    top = np.percentile(l16[l16 > 8], 99)
    years = (["2012"] if (SRC / "nightlights-2012.png").exists() else []) + ["2016"]
    for y in years:
        lv = np.clip(np.round(np.sqrt((l16 if y == "2016" else lights(f"nightlights-{y}.png")) / top) * 48), 0, 48)
        save(f"nightlights-{y}", lv)
    save("nightlights", lv)
    register("nightlights", lv.shape, list(range(1, 49)), "", years, years)

    # ── Köppen-Geiger climate zones, 1991–2020 ──
    for key, period, _ in KOPPEN_PERIODS:
        lv = np.nan_to_num(from_latlon(koppen_grid(period), WIDE))
        save(f"koppen-{key}", lv)
        if key == "1991":
            save("koppen", lv)
    register("koppen", lv.shape, list(range(1, 31)), "", [k for k, _, _ in KOPPEN_PERIODS], [l for _, _, l in KOPPEN_PERIODS], 3)

    # ── Travel time to the nearest city (minutes) ──
    if (SRC / "travel_time.tif").exists():
        t = np.array(Image.open(SRC / "travel_time.tif")).astype(float)
        t[t < 0] = np.nan
        edges = TRAVEL_EDGES
        lv = levels_of(from_latlon(t, WIDE, 85.0, -60.0), edges)
        save("traveltime", lv)
        register("traveltime", lv.shape, mids(edges), "minutes", [])

    # ── Human footprint 2000, 2005, 2010 and 2013 (Mollweide, 1 km) ──
    years = ["2000", "2005", "2010", "2013"]
    for year in years:
        footprint(year)
    register("footprint", pictures["footprint"].shape, mids(FOOT_EDGES), "0–50", years, years)

    write_pictures()
    for m in meta.values():
        m["colors"] = ["#%02x%02x%02x" % tuple(c) for c in m["colors"]]
    (OUT / "rasters.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n", encoding="utf8")
    total = sum(f.stat().st_size for f in OUT.iterdir())
    print(f"[worldshift] layers: {len(meta)} rasters, {total / 1e6:.1f} MB")


FOOT_EDGES = [0, 0.5, *range(1, 51)]


def footprint(year):
    """One year of the human footprint, on the site's map."""
    with zipfile.ZipFile(SRC / "human_footprint.zip") as z:
        name = next(n for n in z.namelist() if n.endswith(".tif") and year in n)
        with z.open(name) as f:
            src = Image.open(f)
            tags = src.tag_v2
            sx, sy = tags[33550][0], tags[33550][1]
            x0, y0 = tags[33922][3], tags[33922][4]
            hfp = np.array(src).astype(np.float32)
    lon, lat = grid(WIDE)
    phi = np.radians(lat)
    th = phi.copy()
    for _ in range(60):
        th -= (2 * th + np.sin(2 * th) - math.pi * np.sin(phi)) / np.maximum(2 + 2 * np.cos(2 * th), 1e-9)
    R = 6378137.0
    x = (2 * math.sqrt(2) / math.pi) * R * np.outer(np.cos(th), np.radians(lon))
    y = math.sqrt(2) * R * np.sin(th)
    col = np.floor((x - x0) / sx).astype(int)
    row = np.broadcast_to(np.floor((y0 - y) / sy).astype(int)[:, None], col.shape)
    ok = (row >= 0) & (row < hfp.shape[0]) & (col >= 0) & (col < hfp.shape[1])
    v = np.where(ok, hfp[np.clip(row, 0, hfp.shape[0] - 1), np.clip(col, 0, hfp.shape[1] - 1)], np.nan)
    v[(v < 0) | (v > 50)] = np.nan  # 255 = no data
    lv = levels_of(v, FOOT_EDGES)
    save(f"footprint-{year}", lv)
    if year == "2013":
        save("footprint", lv)


if __name__ == "__main__":
    main()
