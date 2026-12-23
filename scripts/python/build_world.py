"""Maps made from large published files of the whole world. Each command reads what fetch.mjs
downloaded into data/raw and writes the light layer the site draws into data/raw/layers/out.

  ecoregions  RESOLVE Ecoregions 2017 -> ecoregions.json (outlines by biome; for each country its biome shares and
              largest ecoregions)
  mining      mining areas drawn by Tang and Werner -> mining.json (their area in squares of a
              tenth of a degree)
  ships       World Bank and IMF shipping traffic density -> ships*.webp, their sharper tiles and
              shipdensity.json
  solar       Global Solar Atlas: sunlight on level ground -> solar.webp, tiles, solaratlas.json
  water       WRI Aqueduct 4.0 -> waterstress.webp, tiles, aqueduct.json (needs pyogrio)
  crops       CROPGRIDS: the main crop of each square -> crops.webp, and where nine large crops
              grow -> crop*.webp; tiles and cropgrids.json (needs h5py)
  landcover   NASA's MODIS land cover of one year -> landcover.webp, tiles, landcover.json
  forestage   GAMI: the age of the forests -> forestage.webp and gami.json (needs h5py and landcover's files)
  soils       SoilGrids: acidity, organic carbon, clay and sand of the topsoil -> soil*.webp, tiles,
              soilgrids.json
  currents    NOAA drifter climatology -> currents.json (lines that follow the mean current)
  malaria     Malaria Atlas Project: the share of children carrying the falciparum parasite, each
              year since 2000 -> malaria*.webp, tiles of the newest year and malaria.json
  healthaccess Malaria Atlas Project: the time to the nearest hospital or clinic -> health*.webp, tiles,
              healthaccess.json
  gaia        GAIA, monthly flights 2019 to 2021 -> aircraft-MONTH.webp and gaia.json
  hospitals   OpenStreetMap hospitals -> hospitals.json (gathered squares and country counts) and
              hospitals/*.json (each hospital, by squares of ten degrees)
  seafloor    GEBCO's grid of how each depth was found -> seafloor.webp, tiles and gebco.json
  waterchange JRC Global Surface Water, 1984 to 2024 -> waterchange.webp, tiles and gsw.json
  groundwater the coupled VIC-WUR and MODFLOW 6 model -> waterdepth.webp and recharge.webp; the aquifers of Jasechko et al.
              (2024) -> aquifers.webp and its tiles; groundwater.json (needs h5py and openpyxl)
  remoteness  the distance to the coast from Natural Earth -> remoteness.webp, tiles and remote.json (needs scipy)
  clocks      Timezone Boundary Builder and the tz database -> timezones.json (the zones and their countries),
              sunclock*.webp and their tiles: how far the clock runs ahead of the Sun (needs tzdata)
  livestock   FAO's Gridded Livestock of the World -> herd*.webp, tiles and glw.json
  permafrost  Obu et al.: the share of the ground that is frozen all year -> permafrost.webp, tiles and permafrost.json
              (needs tifffile)
  windfetch   asks the Global Wind Atlas file (14 GB) for its 2 km overview alone
  wind        its mean wind speed 100 m up -> windpower.webp, tiles, windatlas.json

Usage: python scripts/python/build_world.py NAME   (requires Pillow and numpy)
"""
import base64
import io
import json
import math
import re
import shutil
import sys
import zipfile
import zlib

import numpy as np
from PIL import Image, ImageDraw

import build_layers as bl
import build_nc as nc
import build_sharp as bs
import ranged
import shp

RAW = bl.SRC.parent
Image.MAX_IMAGE_PIXELS = None


def save_json(name, data):
    bl.OUT.mkdir(parents=True, exist_ok=True)
    (bl.OUT / f"{name}.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf8")


def flat(ring, digits=2):
    """A ring as [lon, lat, lon, lat, …], rounded, without the points that rounding made equal."""
    r = np.round(ring, digits)
    r = r[np.r_[True, np.any(r[1:] != r[:-1], axis=1)]]
    return [round(float(v), digits) for v in r.ravel()]


def country_grid(step):
    """Country numbers of the middle of each square of a latitude/longitude grid, north first, with
    the codes they stand for."""
    world = nc.Countries()
    cols, rows = round(360 / step), round(180 / step)
    lon = (np.arange(cols) + 0.5) * step - 180
    out = np.stack([world.of(lon, np.full(cols, 90 - (r + 0.5) * step)) for r in range(rows)])
    return world.codes, out


# ── Ecoregions and biomes ───────────────────────────────────────────────────

TOLERANCE = 0.04  # degrees a simplified outline may stray
SPECK = 0.012  # square degrees under which an island or a gap is left out (the largest ring stays)


def ecoregions():
    with zipfile.ZipFile(RAW / "ecoregions" / "Ecoregions2017.zip") as z:
        with z.open("Ecoregions2017.dbf") as f:
            about = list(shp.table(f, "cp1252"))
        biomes, realms, rows = [], [], []
        step = 0.1
        painted = []  # (area, biome number, record number, outer ring) for the country figures
        with z.open("Ecoregions2017.shp") as f:
            for record, rings in zip(about, shp.polygons(f)):
                biome = record["BIOME_NAME"]
                biome = "Rock and ice" if biome in ("N/A", "") else biome
                realm = "" if record["REALM"] == "N/A" else record["REALM"]
                for value, known in ((biome, biomes), (realm, realms)):
                    if value not in known:
                        known.append(value)
                if not rings:
                    continue
                sizes = [abs(shp.area(r)) for r in rings]
                largest = int(np.argmax(sizes))
                kept = [shp.simplify_ring(r, TOLERANCE) for i, r in enumerate(rings) if i == largest or sizes[i] >= SPECK]
                kept = [r for r in kept if len(r) >= 4]
                if not kept:
                    continue
                big = max(kept, key=len)
                lon, lat = (big.min(0) + big.max(0)) / 2
                name = "Rock and ice" if record["ECO_NAME"] == "Rock and Ice" else record["ECO_NAME"]
                for r, s in zip(rings, sizes):
                    if shp.area(r) < 0:
                        painted.append((s, biomes.index(biome) + 1, len(rows) + 1, r))
                rows.append([round(float(lon), 2), round(float(lat), 2), biome, realm, name, [flat(r) for r in kept]])
    codes, land = country_grid(step)
    drawn = [Image.new(mode, (land.shape[1], land.shape[0]), 0) for mode in ("L", "I")]
    pens = [ImageDraw.Draw(im) for im in drawn]
    for _, biome, number, ring in sorted(painted, key=lambda p: -p[0]):
        if len(ring) >= 3:
            outline = [((x + 180) / step, (90 - y) / step) for x, y in ring]
            for pen, value in zip(pens, (biome, number)):
                pen.polygon(outline, fill=value)
    biome_of, region_of = (np.array(im) for im in drawn)
    weight = np.repeat(np.cos(np.radians(90 - (np.arange(land.shape[0]) + 0.5) * step))[:, None], land.shape[1], 1)
    countries = {}
    table = np.zeros((len(codes), len(biomes) + 1))
    np.add.at(table, (land.ravel(), biome_of.ravel()), weight.ravel())
    regions = np.zeros((len(codes), len(rows) + 1))
    np.add.at(regions, (land.ravel(), region_of.ravel()), weight.ravel())
    for i, code in enumerate(codes):
        total = table[i, 1:].sum()
        if i and total > 0 and code not in nc.TOO_SMALL:
            shares = sorted(((biomes[k - 1], round(100 * table[i, k] / total, 1)) for k in range(1, len(biomes) + 1)), key=lambda s: -s[1])
            largest = [rows[k - 1][4] for k in np.argsort(-regions[i, 1:], kind="stable") + 1 if regions[i, k] > 0.005 * total and rows[k - 1][2] != "Rock and ice"]
            countries[code] = {"biomes": [s for s in shares if s[1] >= 0.5], "regions": list(dict.fromkeys(largest))[:6]}
    if len(rows) < 800:
        raise ValueError(f"only {len(rows)} ecoregions read")
    # large areas first, so that a small one inside another is drawn over it
    save_json("ecoregions", {"cols": ["lon", "lat", "biome", "realm", "name", "area"], "rows": rows, "countries": countries})
    points = sum(len(r) // 2 for row in rows for r in row[5])
    print(f"[worldshift] ecoregions: {len(rows)} areas, {len(biomes)} biomes ({'; '.join(biomes)}), {points:,} points, {len(countries)} countries")


# ── Mining areas ────────────────────────────────────────────────────────────

def from_equal_area(x, y):
    """Degrees from the metres of the EASE-Grid 2.0 projection (cylindrical equal-area on WGS 84
    with its true scale at 30°), which the mining polygons are drawn in."""
    a, e2, true = 6378137.0, 0.00669437999014, math.radians(30)
    e = math.sqrt(e2)
    k0 = math.cos(true) / math.sqrt(1 - e2 * math.sin(true) ** 2)
    top = (1 - e2) * (1 / (1 - e2) - math.log((1 - e) / (1 + e)) / (2 * e))
    beta = np.arcsin(np.clip(2 * y * k0 / a / top, -1, 1))
    lat = beta + (e2 / 3 + 31 * e2 ** 2 / 180 + 517 * e2 ** 3 / 5040) * np.sin(2 * beta) \
        + (23 * e2 ** 2 / 360 + 251 * e2 ** 3 / 3780) * np.sin(4 * beta) + 761 * e2 ** 3 / 45360 * np.sin(6 * beta)
    return np.degrees(x / (a * k0)), np.degrees(lat)


def mining():
    folder = RAW / "mining"
    if "Cylindrical_Equal_Area" not in (folder / "polygons.prj").read_text():
        raise ValueError("the mining polygons are in another projection now")
    with open(folder / "polygons.dbf", "rb") as f:
        sizes = [float(r["Shape_Area"]) / 1e6 for r in shp.table(f)]  # km²
    centres = []
    with open(folder / "polygons.shp", "rb") as f:
        for rings in shp.polygons(f):
            big = max(rings, key=lambda r: abs(shp.area(r))) if rings else np.full((1, 2), np.nan)
            centres.append((big.min(0) + big.max(0)) / 2)
    centres, sizes = np.array(centres), np.array(sizes)
    good = np.isfinite(centres[:, 0])
    lon, lat = from_equal_area(centres[good, 0], centres[good, 1])
    size = sizes[good]
    if len(size) < 70000 or np.abs(lat).max() > 85:
        raise ValueError(f"{len(size)} polygons, latitudes to {np.abs(lat).max():.1f}")
    world = nc.Countries()
    country = world.of(lon, lat)
    # one point for the polygons of a country that share a square of a tenth of a degree
    keys = np.stack([np.floor(lon * 10), np.floor(lat * 10), country]).astype(np.int64)
    cells, at = np.unique(keys, axis=1, return_inverse=True)
    n = cells.shape[1]
    total, count = np.bincount(at, size, n), np.bincount(at, minlength=n)
    x, y = np.bincount(at, lon * size, n) / total, np.bincount(at, lat * size, n) / total
    rows = [[round(float(x[i]), 3), round(float(y[i]), 3), round(float(total[i]), 3), int(count[i]), world.codes[cells[2, i]] or ""] for i in np.argsort(total, kind="stable")]
    save_json("mining", {"cols": ["lon", "lat", "km2", "n", "country"], "rows": rows})
    print(f"[worldshift] mining: {len(size):,} polygons, {total.sum():,.0f} km², {len(rows):,} points")


# ── Ship traffic ────────────────────────────────────────────────────────────

# AIS positions reported by ships from 2015 to February 2021, as the publisher adds them up in
# squares of 0.005 degrees. The levels are of the mean of those squares. The counts of most files are
# far larger than hourly positions would give (a single track over open sea reads about a million)
# and the files differ by orders of magnitude, so the site shows only more or less busy, never a
# number: the pictures hold ranks, and each kind of ship has the scale of its own file.
SHIPS = [("ships", "all"), ("shipscargo", "commercial"), ("shipsfishing", "fishing"), ("shipspassenger", "passenger"), ("shipsoil", "oilgas"), ("shipsleisure", "leisure")]
SHIP_EDGES = [1, 300, 3000, 15000, 50000, 120000, 300000, 700000, 1500000, 3000000, 7000000, 15000000, 30000000]
SHIP_TOP = 1e12
bl.RAMPS["ships"] = ("log", [(20, "#111c33"), (3000, "#162a4e"), (30000, "#1e4577"), (200000, "#2470a8"), (600000, "#2fa5a8"), (1800000, "#8fcd7a"), (5000000, "#f2cf55"), (15000000, "#f58a4b"), (45000000, "#fff3e4")])
FINE_STEP = 0.02  # degrees: the grid the sharper tiles are read from
SQUARE = 0.005  # degrees: the publisher's own squares


def ship_grid(name):
    """The counts of one file added up in squares of FINE_STEP degrees, north first, with the
    north edge. The GeoTIFF (10 GB unpacked) is read through its tiles, then deleted."""
    import tifffile
    held = RAW / "ships" / "unpacked.tif"
    data = tile = None
    with zipfile.ZipFile(RAW / "ships" / f"{name}.zip") as z:
        inner = next(n for n in z.namelist() if n.lower().endswith(".tif"))
        with z.open(inner) as f, open(held, "wb") as g:
            shutil.copyfileobj(f, g, 1 << 24)
    try:
        with tifffile.TiffFile(held) as tf:
            page = tf.pages[0]
            height, width = page.shape
            side_x, side_y = page.tilewidth, page.tilelength
            offsets, sizes = np.array(page.dataoffsets), np.array(page.databytecounts)
            kind = page.dtype
            if page.compression != 1 or page.predictor != 1 or not page.is_tiled:
                raise ValueError("unexpected layout of the ship grid")
            sx, sy = page.tags["ModelPixelScaleTag"].value[:2]
            tie = page.tags["ModelTiepointTag"].value
            west, north = tie[3] - tie[0] * sx, tie[4] + tie[1] * sy
        data = np.memmap(held, np.uint8, "r")
        across = -(-width // side_x)
        cols = round(360 / FINE_STEP)
        rows = math.ceil(height * sy / FINE_STEP - 1e-6)
        out = np.zeros((rows, cols), np.float32)
        column = np.floor(((west + (np.arange(width) + 0.5) * sx + 180) % 360) / FINE_STEP).astype(np.int64)
        for band in range(-(-height // side_y)):
            strip = np.zeros((side_y, across * side_x), np.int64)
            for i in range(across):
                at = band * across + i
                if sizes[at]:
                    tile = np.frombuffer(data, kind, side_x * side_y, offsets[at]).reshape(side_y, side_x)
                    strip[:, i * side_x:(i + 1) * side_x] = np.where((tile > 0) & (tile < 2147483647), tile, 0)
            strip = strip[:min(side_y, height - band * side_y), :width]
            row = np.floor((np.arange(len(strip)) + band * side_y + 0.5) * sy / FINE_STEP).astype(np.int64)
            for r in np.unique(row):
                line = strip[row == r].sum(0)
                if line.any():
                    out[r] += np.bincount(column, line, cols).astype(np.float32)
    finally:
        # the views into the file must go before Windows lets it be deleted
        data = tile = None
        held.unlink()
    return out, north


def mean_count(counts, step):
    """Sums over squares of `step` degrees turned into the mean of the publisher's squares in them;
    squares with nothing are blank."""
    return np.where(counts > 0, counts / round(step / SQUARE) ** 2, np.nan).astype(np.float32)


def blocks(counts, k):
    h, w = counts.shape[0] // k * k, counts.shape[1] // k * k
    return counts[:h, :w].reshape(h // k, k, w // k, k).sum((1, 3))


def ships():
    colors = bl.palette("ships", bl.mids(SHIP_EDGES) + [SHIP_EDGES[-1]])
    ranks = list(range(1, len(colors) + 1))
    for ident, name in SHIPS:
        counts, north = ship_grid(name)
        total = float(counts.sum(dtype=np.float64))
        coarse = mean_count(blocks(counts, 5), FINE_STEP * 5)  # a tenth of a degree
        if ident == "ships":
            edges = SHIP_EDGES + [SHIP_TOP]
        else:
            # from the faintest twentieth of the squares with ships to the busiest thousandth
            low, high = np.percentile(coarse[np.isfinite(coarse)], [3, 99.8])
            edges = [0, *np.geomspace(max(low, high / 1e5), high, len(colors) - 1)[0:], SHIP_TOP]
        low_edge = edges[0] if ident == "ships" else edges[1]  # fainter squares stay blank
        picture = bl.from_latlon(coarse, 3600, north, north - coarse.shape[0] * FINE_STEP * 5)
        nc.write(ident, bl.levels_of(np.where(picture < low_edge, np.nan, picture), edges), "level of traffic, 2015 to 2021", ranks, colors)
        # sharper tiles: the traffic of all ships at 2.4 km, the kinds at 4.9 km
        level, k = (4, 1) if ident == "ships" else (3, 2)
        fine = mean_count(counts if k == 1 else blocks(counts, k), FINE_STEP * k)
        del counts
        bs.cut(ident, bs.of_grid(lambda z, fine=fine, k=k: (fine, FINE_STEP * k), -180.0, north,
                                 lambda v, edges=edges, low=low_edge: bl.levels_of(np.where(v < low, np.nan, v), edges)), colors, levels=(level,))
        print(f"[worldshift] ships {name}: {total:,.0f} positions", flush=True)
    nc.finish("shipdensity", {})


# ── Aircraft: GAIA, month by month ──────────────────────────────────────────

AIR_LEVELS = 16
bl.RAMPS["aircraft"] = ("lin", [(1, "#171a33"), (4, "#3a2a6b"), (7, "#7b2f86"), (10, "#c8456f"), (13, "#f08a45"), (15.5, "#ffd45c"), (17, "#fffbe6")])
MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def gaia():
    """A picture for each month of GAIA (Teoh et al. 2024; flights seen by satellite and ground ADS-B), all on
    one scale: the distance flown in a month over 1,000 km2, from the 1 degree squares smoothed to a tenth."""
    import h5py
    from scipy.ndimage import zoom
    folder = RAW / "gaia"
    months = [f"{y}-{m:02d}" for y in (2019, 2020, 2021) for m in range(1, 13)]
    lat = np.arange(-89.5, 90, 1.0)
    grids = []
    for month in months:
        file = folder / f"{month}-monthly.nc"
        if not file.exists():  # one month sits only in the zip of the record
            with zipfile.ZipFile(folder / "Zenodo.zip") as z:
                member = next(n for n in z.namelist() if n.endswith(f"{month}-monthly.nc"))
                with z.open(member) as src, open(file, "wb") as out:
                    shutil.copyfileobj(src, out, 1 << 22)
        with h5py.File(file, "r") as h:
            km = np.nansum(h["seg_length_km"][...], axis=(2, 3)).T  # latitude, longitude
        # kilometres flown over 1,000 square kilometres: squares of a degree are smaller towards the poles
        density = km / (111.19 ** 2 * np.cos(np.radians(lat))[:, None]) * 1000
        north_first = density[30:175][::-1]  # 84.5 N to 59.5 S: the rows of the picture
        grids.append(zoom(north_first, 10, order=1))
    flown = np.concatenate([g[g > 0][::9] for g in grids])
    low, high = np.percentile(flown, [8, 99.9])
    edges = [*np.geomspace(low, high, AIR_LEVELS), 1e12]
    ranks = list(range(1, AIR_LEVELS + 1))
    colors = bl.palette("aircraft", ranks)
    for n, (month, g) in enumerate(zip(months, grids)):
        picture = bl.from_latlon(np.where(g > 0, g, np.nan), 3600, 85.0, -60.0)
        levels = bl.levels_of(np.where(picture < low, np.nan, picture), edges)
        if n == 0:
            nc.write("aircraft", levels, "distance flown in a month, over 1,000 square kilometres", ranks, colors)
            bl.write_picture("aircraft", levels)
        bl.write_picture(f"aircraft-{month}", levels)
    labels = [f"{MONTH[int(m[5:]) - 1]} {m[:4]}" for m in months]
    bl.meta["aircraft"].update({"frames": months, "labels": labels, "start": 0})
    nc.finish("gaia", {})
    print(f"[worldshift] aircraft: {len(months)} months, {months[0]} to {months[-1]}; scale from {low:,.0f} to {high:,.0f} km a month over 1,000 km2")


# ── Reading large GeoTIFF files ─────────────────────────────────────────────

def tiles_of(data, offsets, counts, shape, side, kind="<f4", fill=np.nan):
    """A tiled, deflated GeoTIFF page put together; `data` holds the file's bytes at the offsets."""
    height, width = shape
    across = -(-width // side)
    out = np.full((height, width), fill, np.dtype(kind).newbyteorder("="))
    for i, (at, size) in enumerate(zip(offsets, counts)):
        if not size:
            continue
        tile = np.frombuffer(zlib.decompress(bytes(data[at:at + size])), kind).reshape(side, side)
        y, x = divmod(i, across)
        part = out[y * side:(y + 1) * side, x * side:(x + 1) * side]
        part[:] = tile[:part.shape[0], :part.shape[1]]
    return out


def mean_blocks(arr, k):
    """The mean of each block of k × k squares that have a value."""
    h, w = arr.shape[0] // k * k, arr.shape[1] // k * k
    good = np.isfinite(arr[:h, :w])
    n = good.reshape(h // k, k, w // k, k).sum((1, 3))
    total = np.where(good, arr[:h, :w], 0).reshape(h // k, k, w // k, k).sum((1, 3), dtype=np.float64)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(n > 0, total / n, np.nan).astype(np.float32)


def country_means(arr, west, north, step):
    """The mean of a grid over the land of each country, weighted by true area."""
    world = nc.Countries()
    lon = west + (np.arange(arr.shape[1]) + 0.5) * step
    total, weight = np.zeros(len(world.codes)), np.zeros(len(world.codes))
    for r in range(arr.shape[0]):
        good = np.isfinite(arr[r])
        if not good.any():
            continue
        lat = north - (r + 0.5) * step
        c = world.of(lon[good], np.full(int(good.sum()), lat))
        w = np.full(len(c), math.cos(math.radians(lat)))
        weight += np.bincount(c, w, len(world.codes))
        total += np.bincount(c, w * arr[r][good], len(world.codes))
    return {code: round(float(total[i] / weight[i]), 2) for i, code in enumerate(world.codes) if i and weight[i] > 0 and code not in nc.TOO_SMALL}


def grid_picture(ident, arr, west, north, step, edges, unit, levels=(4,)):
    """The world picture (a tenth of a degree), the sharper tiles (about 2 km) and the country means
    of a grid of values."""
    k = max(1, round(0.1 / step))
    coarse = mean_blocks(arr, k)
    cstep = step * k
    # on a grid that spans all longitudes, from the north edge down
    full = np.full((coarse.shape[0], round(360 / cstep)), np.nan, np.float32)
    start = round((west + 180) / cstep)
    cols = (np.arange(coarse.shape[1]) + start) % full.shape[1]
    full[:, cols] = coarse
    values = bl.mids(edges)
    colors = bl.palette(ident, values)
    nc.write(ident, bl.levels_of(bl.from_latlon(full, 3600, north, north - full.shape[0] * cstep), edges), unit, values, colors)
    bl.meta[ident]["countries"] = country_means(coarse, west, north, cstep)
    bs.cut(ident, bs.of_grid(lambda z: (arr, step), west, north, lambda v: bl.levels_of(v, edges)), colors, levels=levels)
    print(f"[worldshift] {ident}: {int(np.isfinite(arr).sum()):,} squares, {len(bl.meta[ident]['countries'])} countries")


# ── Sunlight and wind ───────────────────────────────────────────────────────

SOLAR_EDGES = [0, 2, 2.4, 2.8, 3.2, 3.6, 4, 4.3, 4.6, 4.9, 5.2, 5.5, 5.8, 6.1, 6.4, 6.7, 9]
bl.RAMPS["solar"] = ("lin", [(1.5, "#241c4a"), (2.8, "#4b2d74"), (3.8, "#943f73"), (4.6, "#d05a4a"), (5.4, "#ec9638"), (6.2, "#f7cf4c"), (7.4, "#fff6bd")])
WIND_EDGES = [0, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 10, 11, 13, 60]
bl.RAMPS["windpower"] = ("lin", [(1, "#171c33"), (3.5, "#27406e"), (5, "#2b7d93"), (6.5, "#4fb286"), (8, "#c9d561"), (9.5, "#f0a541"), (11.5, "#dd5560"), (15, "#f6d7f2")])


def solar():
    import tifffile
    held = RAW / "solar" / "unpacked.tif"
    with zipfile.ZipFile(RAW / "solar" / "ghi.zip") as z:
        inner = next(n for n in z.namelist() if n.endswith("GHI.tif"))
        with z.open(inner) as f, open(held, "wb") as g:
            shutil.copyfileobj(f, g, 1 << 24)
    data = None
    try:
        with tifffile.TiffFile(held) as tf:
            full = tf.pages[0]
            sx = full.tags["ModelPixelScaleTag"].value[0]
            tie = full.tags["ModelTiepointTag"].value
            west, north = tie[3], tie[4]
            # the file's own overview of a hundredth of a degree
            page = next(p for p in tf.pages if abs(full.shape[1] / p.shape[1] * sx - 0.01) < 1e-6)
            if page.compression != 8 or page.predictor != 1:
                raise ValueError("unexpected layout of the solar grid")
            shape, side, offsets, counts = page.shape, page.tilewidth, list(page.dataoffsets), list(page.databytecounts)
        data = np.memmap(held, np.uint8, "r")
        arr = tiles_of(data, offsets, counts, shape, side)
    finally:
        data = None
        held.unlink()
    arr[~(arr > 0.1)] = np.nan
    arr = mean_blocks(arr, 2)  # two hundredths of a degree
    grid_picture("solar", arr, west, north, 0.02, SOLAR_EDGES, "kWh/m2 a day on level ground")
    nc.finish("solaratlas", {})


WIND_ARTICLE = "https://api.figshare.com/v2/articles/9420803"
WIND_FILE = "gwa3_250_wind-speed_100m.tif"


def windfetch():
    import tifffile
    import urllib.request
    with urllib.request.urlopen(urllib.request.Request(WIND_ARTICLE, headers={"User-Agent": ranged.AGENT}), timeout=90) as r:
        article = json.load(r)
    if article["license"]["name"] != "CC BY 4.0":
        raise ValueError(f"the wind atlas is now under {article['license']['name']}")
    entry = next(f for f in article["files"] if f["name"] == WIND_FILE)
    url, size = entry["download_url"], entry["size"]
    with tifffile.TiffFile(ranged.RangeFile(url, size)) as tf:
        full = tf.pages[0]
        sx = full.tags["ModelPixelScaleTag"].value[0]
        tie = full.tags["ModelTiepointTag"].value
        page = next(p for p in tf.pages if abs(full.shape[1] / p.shape[1] * sx - 0.02) < 1e-4)
        if page.compression != 8 or page.predictor != 1:
            raise ValueError("unexpected layout of the wind atlas")
        offsets, counts = list(page.dataoffsets), list(page.databytecounts)
        about = {"shape": list(page.shape), "side": page.tilewidth, "west": tie[3], "north": tie[4], "step": full.shape[1] / page.shape[1] * sx, "counts": counts}
    first, last = min(o for o, c in zip(offsets, counts) if c), max(o + c for o, c in zip(offsets, counts))
    about["offsets"] = [o - first if c else 0 for o, c in zip(offsets, counts)]
    folder = RAW / "wind"
    folder.mkdir(parents=True, exist_ok=True)
    piece = 8 << 20
    with open(folder / "overview.bin", "wb") as out:
        for at in range(first, last, piece):
            out.write(ranged.get(url, at, min(last, at + piece) - 1))
    (folder / "overview.json").write_text(json.dumps(about) + "\n", encoding="utf8")
    print(f"[worldshift] wind: {(last - first) / 1e6:.0f} MB of {size / 1e9:.1f} GB")


def wind():
    about = json.loads((RAW / "wind" / "overview.json").read_text(encoding="utf8"))
    data = np.memmap(RAW / "wind" / "overview.bin", np.uint8, "r")
    arr = tiles_of(data, about["offsets"], about["counts"], about["shape"], about["side"])
    arr[~((arr >= 0) & (arr < 100))] = np.nan
    # the grid reaches a little past 180 degrees: that strip repeats the other side of the world
    step, west = about["step"], about["west"]
    skip = max(0, round((-180 - west) / step))
    arr = arr[:, skip:skip + round(360 / step)]
    grid_picture("windpower", arr, west + skip * step, about["north"], step, WIND_EDGES, "m/s, mean wind speed 100 m up")
    nc.finish("windatlas", {})


# ── Named classes ───────────────────────────────────────────────────────────

def class_picture(ident, source, grid, west, north, step, colors, unit, levels=(4,)):
    """The world picture and the sharper tiles of a grid of class numbers (0 = nothing); the
    pictures' values are the class numbers."""
    lon, lat = bl.grid(3600)
    # the commonest way to shrink classes without inventing any: the square at the middle of the pixel
    col = np.clip(((lon - west) / step).astype(int), 0, grid.shape[1] - 1)
    row = np.floor((north - lat) / step).astype(int)
    small = grid[np.clip(row, 0, grid.shape[0] - 1)][:, col]
    small[(row < 0) | (row >= grid.shape[0])] = 0
    nc.write(ident, small, unit, list(range(1, len(colors) + 1)), colors)
    bs.cut(ident, bs.of_grid(lambda z: (grid, step), west, north, lambda v: v.astype(np.uint8)), colors, levels=levels)


def hexes(colors):
    return [[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in colors]


# ── Water stress ────────────────────────────────────────────────────────────

# the classes of Aqueduct's baseline water stress, in the order of the map's legend
WATER_COLORS = ["#2a68d8", "#45c4d0", "#f9f0a0", "#ef8f1f", "#ad1428", "#7c8188"]


def multipolygon(wkb):
    """The polygons of a well-known-binary polygon or multipolygon, each a list of rings."""
    def polygon(at):
        count = int.from_bytes(wkb[at + 5:at + 9], "little")
        at += 9
        rings = []
        for _ in range(count):
            n = int.from_bytes(wkb[at:at + 4], "little")
            rings.append(np.frombuffer(wkb, "<f8", n * 2, at + 4).reshape(n, 2))
            at += 4 + n * 16
        return rings, at
    if wkb[0] != 1:
        raise ValueError("unexpected byte order")
    kind = int.from_bytes(wkb[1:5], "little")
    if kind % 1000 == 3:
        return [polygon(0)[0]]
    if kind != 6:
        raise ValueError(f"geometry of kind {kind}")
    out, at = [], 9
    for _ in range(int.from_bytes(wkb[5:9], "little")):
        rings, at = polygon(at)
        out.append(rings)
    return out


def water():
    from pyogrio import raw
    folder = RAW / "water" / "unpacked"
    shutil.rmtree(folder, ignore_errors=True)
    with zipfile.ZipFile(RAW / "water" / "aqueduct.zip") as z:
        z.extractall(folder, [n for n in z.namelist() if ".gdb/" in n])
    try:
        gdb = next(folder.rglob("*.gdb"))
        meta, _, shapes, columns = raw.read(gdb, layer="baseline_annual", columns=["bws_cat"])
        category = columns[0]
        step = 0.02
        drawn = Image.new("L", (round(360 / step), round(180 / step)), 0)
        pen = ImageDraw.Draw(drawn)
        polys = []
        for wkb, cat in zip(shapes, category):
            if wkb is None or not np.isfinite(cat) or cat < -1:
                continue
            level = 6 if cat == -1 else int(cat) + 1
            for rings in multipolygon(bytes(wkb)):
                if rings and len(rings[0]) >= 3:
                    polys.append((abs(shp.area(rings[0])), level, rings))
        # large pieces first: a hole is cleared, then filled again by whatever lies in it
        for _, level, rings in sorted(polys, key=lambda p: -p[0]):
            for i, ring in enumerate(rings):
                pts = [((x + 180) / step, (90 - y) / step) for x, y in ring]
                if len(pts) >= 3:
                    pen.polygon(pts, fill=level if i == 0 else 0)
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    grid = np.array(drawn)
    class_picture("waterstress", "aqueduct", grid, -180.0, 90.0, step, hexes(WATER_COLORS), "class of baseline water stress")
    # the share of each country's mapped land in each class, from a grid of a tenth of a degree
    codes, land = country_grid(0.1)
    classes = grid[2::5, 2::5]
    weight = np.repeat(np.cos(np.radians(90 - (np.arange(land.shape[0]) + 0.5) * 0.1))[:, None], land.shape[1], 1)
    table = np.zeros((len(codes), 7))
    np.add.at(table, (land.ravel(), classes.ravel()), weight.ravel())
    bl.meta["waterstress"]["countries"] = {code: [round(float(100 * v / table[i, 1:].sum()), 1) for v in table[i, 1:]]
                                            for i, code in enumerate(codes) if i and table[i, 1:].sum() > 0 and code not in nc.TOO_SMALL}
    nc.finish("aqueduct", {})
    print(f"[worldshift] water: {len(polys):,} pieces, {len(bl.meta['waterstress']['countries'])} countries")


# ── Crops ───────────────────────────────────────────────────────────────────

# the crops with a colour of their own on the map of main crops, in the order of its legend
MAIN_CROPS = [("wheat", "#ffc83d"), ("maize", "#e5432f"), ("rice", "#2ca2f7"), ("soybean", "#60ca90"), ("barley", "#c8b9ff"), ("sorghum", "#802392"),
              ("millet", "#8d4b00"), ("cassava", "#8a5cf1"), ("potato", "#e680c5"), ("sugarcane", "#b5fcd4"), ("cotton", "#ffffff"), ("oilpalm", "#38a19d"),
              ("rapeseed", "#34faa6"), ("sunflower", "#c38b71"), ("groundnut", "#ffa8be"), ("bean", "#3a4cd1"), ("coffee", "#96223b"), ("cocoa", "#d2098e"), ("olive", "#5d831a")]
OTHER_CROP = "#5b6676"
# the crops with a map of where they grow
SHOWN_CROPS = ["wheat", "maize", "rice", "soybean", "sugarcane", "cotton", "oilpalm", "coffee", "cocoa"]
SHARE_EDGES = [0.2, 0.5, 1, 2, 4, 7, 10, 15, 20, 30, 45, 70, 1000]
bl.RAMPS["cropshare"] = ("log", [(0.3, "#1d3327"), (1.5, "#2f6a3c"), (5, "#69a244"), (12, "#c4c24a"), (25, "#eda23e"), (55, "#e2603f"), (150, "#fff0d8")])
# names of the files that are not plain words
CROP_NAMES = {"aniseetc": "anise and the like", "bambara": "bambara bean", "beetfor": "fodder beet", "berrynes": "other berries", "brazil": "Brazil nut", "broadbean": "broad bean",
              "cabbagefor": "fodder cabbage", "carrotfor": "fodder carrot", "cashewapple": "cashew apple", "cerealnes": "other cereals", "chickpea": "chickpea", "chilleetc": "chillies and peppers",
              "citrusnes": "other citrus", "cucumberetc": "cucumbers", "fibrenes": "other fibre crops", "fornes": "other fodder", "fruitnes": "other fruit", "grapefruitetc": "grapefruit and pomelo",
              "grassnes": "other grasses", "greenbean": "green beans", "greenbroadbean": "green broad beans", "greencorn": "green maize", "greenonion": "spring onions", "greenpea": "green peas",
              "jutelikefiber": "jute-like fibres", "kapokfiber": "kapok fibre", "kapokseed": "kapok seed", "karite": "shea nuts", "kolanut": "kola nuts", "legumenes": "other legumes",
              "lemonlime": "lemons and limes", "maizefor": "fodder maize", "melonetc": "melons", "melonseed": "melon seed", "mixedgrain": "mixed grain", "mixedgrass": "grass and legume mix",
              "nutnes": "other nuts", "oilpalm": "oil palm", "oilseedfor": "fodder oilseeds", "oilseednes": "other oilseeds", "peachetc": "peaches and nectarines", "pigeonpea": "pigeon pea",
              "pulsenes": "other pulses", "pumpkinetc": "pumpkins and squash", "rootnes": "other roots and tubers", "ryefor": "fodder rye", "sorghumfor": "fodder sorghum", "sourcherry": "sour cherry",
              "spicenes": "other spices", "stonefruitnes": "other stone fruit", "stringbean": "string beans", "sugarbeet": "sugar beet", "sugarnes": "other sugar crops", "swedefor": "fodder swede",
              "sweetpotato": "sweet potato", "tangetc": "tangerines and mandarins", "tropicalnes": "other tropical fruit", "turnipfor": "fodder turnip", "vegetablenes": "other vegetables",
              "vegfor": "fodder vegetables", "rasberry": "raspberry", "areca": "areca nut", "tung": "tung nuts", "yautia": "yautia", "mate": "maté"}


def crops():
    import h5py
    with zipfile.ZipFile(RAW / "crops" / "cropgrids.zip") as z:
        files = {n.rsplit("_", 1)[1][:-3]: n for n in z.namelist() if "CROPGRIDSv1.08_" in n.rsplit("/", 1)[-1] and n.endswith(".nc")}
        if len(files) != 173:
            raise ValueError(f"{len(files)} crops in the file")
        step = 0.05
        codes, land = country_grid(step)
        shape = land.shape
        biggest, which, total = np.zeros(shape, np.float32), np.zeros(shape, np.int16), np.zeros(shape, np.float32)
        names = sorted(files)
        by_country = np.zeros((len(codes), len(names)))
        shown = {}
        for i, name in enumerate(names):
            with h5py.File(io.BytesIO(z.read(files[name]))) as f:
                if f["lat"][0] > 0 or f["harvarea"].shape != shape:
                    raise ValueError(f"unexpected layout of {name}")
                area = f["harvarea"][:][::-1]  # hectares harvested, north first
            area = np.where(np.isfinite(area) & (area > 0), area, 0).astype(np.float32)
            total += area
            more = area > biggest
            biggest[more], which[more] = area[more], i + 1
            by_country[:, i] = np.bincount(land.ravel(), area.ravel(), len(codes))
            if name in SHOWN_CROPS:
                shown[name] = area
            if i % 40 == 0:
                print(f"[worldshift] crops: {i} of {len(names)}", flush=True)
    # hectares of each square
    cell = (step * 111.32) ** 2 * 100 * np.cos(np.radians(90 - (np.arange(shape[0]) + 0.5) * step))[:, None]
    # the main crop, where the harvested area of all crops is at least a hundredth of the square
    level_of = np.full(len(names) + 1, len(MAIN_CROPS) + 1, np.uint8)
    for k, (name, _) in enumerate(MAIN_CROPS):
        level_of[names.index(name) + 1] = k + 1
    main = np.where(total >= 0.01 * cell, level_of[which], 0).astype(np.uint8)
    class_picture("crops", "cropgrids", main, -180.0, 90.0, step, hexes([c for _, c in MAIN_CROPS] + [OTHER_CROP]), "main crop", levels=(3,))
    pretty = lambda n: CROP_NAMES.get(n, n)
    countries = {}
    for i, code in enumerate(codes):
        if i and code not in nc.TOO_SMALL and by_country[i].sum() >= 1000:
            order = np.argsort(-by_country[i], kind="stable")[:8]
            countries[code] = [round(float(by_country[i].sum() / 1000)), [[pretty(names[k]), round(float(by_country[i, k] / 1000), 1)] for k in order if by_country[i, k] >= 100]]
    bl.meta["crops"]["countries"] = countries
    values = bl.mids(SHARE_EDGES)
    colors = bl.palette("cropshare", values)
    for name in SHOWN_CROPS:
        ident = f"crop{name}"
        area = shown[name]
        share = np.where(area > 0, 100 * area / cell, np.nan)
        coarse = mean_blocks(np.nan_to_num(share).astype(np.float32), 2)
        coarse[coarse <= 0] = np.nan
        picture = bl.from_latlon(coarse, 3600)
        nc.write(ident, bl.levels_of(np.where(picture < SHARE_EDGES[0], np.nan, picture), SHARE_EDGES), "% of the square harvested", values, colors)
        k = names.index(name)
        bl.meta[ident]["countries"] = {code: round(float(by_country[i, k] / 1000), 1) for i, code in enumerate(codes) if i and code not in nc.TOO_SMALL and by_country[i, k] >= 100}
        bs.cut(ident, bs.of_grid(lambda z, a=share: (a, step), -180.0, 90.0,
                                 lambda v: bl.levels_of(np.where(v < SHARE_EDGES[0], np.nan, v), SHARE_EDGES)), colors, levels=(3,))
    nc.finish("cropgrids", {})
    print(f"[worldshift] crops: {total.sum() / 1e6:,.0f} million hectares harvested, {len(countries)} countries")


# ── Land cover ──────────────────────────────────────────────────────────────

# the classes of the International Geosphere-Biosphere Programme as NASA numbers them (1 to 16;
# water is left blank), in colours for a dark page
COVER_COLORS = ["#0a625d", "#178032", "#8c924c", "#8dc886", "#2fa89c", "#a03889", "#fbccae", "#8a3f12", "#ff9340", "#d6ec5a",
                "#2eb4f5", "#b069f2", "#d03934", "#6a5bc2", "#ffffff", "#75716f"]


def cover_classes(file):
    """The class of each pixel of one of NASA's pictures: the entry of its colour map nearest to
    the pixel's colour (0 for water and for nothing)."""
    xml = (RAW / "landcover" / "colormap.xml").read_text(encoding="utf8")
    colours, classes = [], []
    for rgb, source in re.findall(r'<ColorMapEntry rgb="([^"]+)"[^>]*sourceValue="([^"]+)"', xml):
        colours.append([int(v) for v in rgb.split(",")])
        value = int(source.split(",")[-1])
        classes.append(value if 1 <= value <= 16 else 0)
    if sorted(c for c in classes if c) != list(range(1, 17)):
        raise ValueError("the colour map of the land cover changed")
    im = np.array(Image.open(file).convert("RGBA")).astype(np.int32)
    key = (im[..., 0] << 16) | (im[..., 1] << 8) | im[..., 2]
    unique, at = np.unique(key, return_inverse=True)
    colours = np.array(colours)
    best = np.array([classes[int(((colours - (u >> 16, (u >> 8) & 255, u & 255)) ** 2).sum(1).argmin())] for u in unique], np.uint8)
    out = best[at].reshape(key.shape)
    out[im[..., 3] < 128] = 0
    return out


def landcover():
    colors = hexes(COVER_COLORS)
    world = cover_classes(RAW / "landcover" / "world.png")
    nc.write("landcover", world, "class of land cover", list(range(1, 17)), colors)
    folder = RAW / "landcover" / "4"

    def square(z, x, y):
        file = folder / f"{x}-{y}.png"
        if not file.exists():
            return None
        out = cover_classes(file)
        out[~bs.inside(bs.rows_of(z, y))] = 0
        return out

    bs.cut("landcover", square, colors, levels=(4,))
    # the shares of each country's land, from the world picture
    names = nc.Countries()
    lon, lat = bl.grid(world.shape[1])
    n = len(names.codes)
    table = np.zeros((n, 17))
    for r in range(world.shape[0]):
        c = names.of(lon, np.full(len(lon), lat[r]))
        np.add.at(table, (c, world[r]), math.cos(math.radians(lat[r])) ** 2)  # Mercator pixels shrink on the ground
    bl.meta["landcover"]["countries"] = {code: [round(float(100 * v / table[i, 1:].sum()), 1) for v in table[i, 1:]]
                                         for i, code in enumerate(names.codes) if i and table[i, 1:].sum() > 0 and code not in nc.TOO_SMALL}
    nc.finish("landcover", {})
    print(f"[worldshift] land cover: {len(bl.meta['landcover']['countries'])} countries")


# ── Age of the forests ──────────────────────────────────────────────────────

# GAMI's twelve classes of age, joined in nine: the number of its classes in each, and a colour, young to old
AGES = [(1, "#fbe983"), (1, "#c6d957"), (1, "#7fc866"), (1, "#36ae7c"), (1, "#0f8f8f"), (2, "#1f74b0"), (3, "#4a57c4"), (1, "#8245c9"), (1, "#d23fae")]
# the classes of land cover that are wooded: five forests, woody savanna and savanna
WOODED = [1, 2, 3, 4, 5, 8, 9]
# GAMI 2.1 has nothing for one block of ten degrees, the north-east of Brazil (rows and columns of its squares):
# version 2.0 has it, and gives nine squares in ten of the land around it the same class
AGE_GAP = np.s_[900:1000, 1300:1400]


def forest_shares(version, rows=slice(0, 1800), columns=slice(0, 3600)):
    """The share of each class of age in each square: the mean of the twenty runs of the model, in 2010 and 2020."""
    import h5py
    with h5py.File(RAW / "gami" / f"GAMIv{version}_2010-2020_class_fraction_0deg10.nc") as f:
        data = f["forest_age"]
        if data.shape != (20, 12, 1800, 3600, 2) or f["latitude"][0] < 0 or [int(v) for v in f["time"][:]] != [0, 3652]:
            raise ValueError("unexpected layout of GAMI")
        share = np.zeros((12, rows.stop - rows.start, columns.stop - columns.start, 2), np.float32)
        for m in range(0, 20, 4):
            for r in range(rows.start, rows.stop, 450):
                end = min(r + 450, rows.stop)
                part = data[m:m + 4, :, r:end, columns]
                share[:, r - rows.start:end - rows.start] += np.where(np.isfinite(part) & (part >= 0), part, 0).sum(0) / 20
    return share


def forestage():
    share, older = forest_shares("2-1"), forest_shares("2-0", *AGE_GAP)
    block = share[(slice(None), *AGE_GAP)]
    share[(slice(None), *AGE_GAP)] = np.where(block.sum(0) > 0.5, block, older)
    starts = np.cumsum([0] + [n for n, _ in AGES])[:-1]
    share = np.add.reduceat(share, starts, axis=0)
    total = share.sum(0)
    known = total > 0.5
    # the class half of the forest of the square has not outlived: the median age
    half = (np.cumsum(share[..., 1], 0) >= total[..., 1] / 2).argmax(0) + 1
    grid = np.where(known[..., 1], half, 0).astype(np.uint8)
    # squares with hardly any wood in the land cover of NASA (under a tenth of their points) are left blank
    fine = np.zeros((1800, 3600), np.float32)
    folder, side, points = RAW / "landcover" / "4", 1024, 4
    whole = np.zeros((16 * side, 16 * side), bool)
    for file in folder.glob("*.png"):
        x, y = (int(v) for v in file.stem.split("-"))
        whole[y * side:(y + 1) * side, x * side:(x + 1) * side] = np.isin(cover_classes(file), WOODED)
    size = 16 * side
    for i in range(points):
        lat = np.radians(90 - (np.arange(1800) + (i + 0.5) / points) * 0.1)
        row = np.clip(((1 - np.log(np.tan(np.pi / 4 + lat / 2)) / np.pi) / 2 * size).astype(int), 0, size - 1)
        for j in range(points):
            col = ((np.arange(3600) + (j + 0.5) / points) / 3600 * size).astype(int)
            fine += whole[row][:, col] / points ** 2
    grid[fine < 0.1] = 0
    aged = grid > 0
    lon, lat = bl.grid(3600)
    col = np.clip(((lon + 180) / 0.1).astype(int), 0, 3599)
    row = np.clip(((90 - lat) / 0.1).astype(int), 0, 1799)
    colors = hexes([c for _, c in AGES])
    nc.write("forestage", grid[row][:, col], "median age of the forest", list(range(1, len(AGES) + 1)), colors)
    # the wooded land of each country by age, each square by the wood in it and its true area
    codes, land = country_grid(0.1)
    area = fine * np.cos(np.radians(90 - (np.arange(1800) + 0.5) * 0.1))[:, None]
    countries = {}
    for year in (0, 1):
        weight = np.where(known[..., year] & aged, area, 0)
        table = np.stack([np.bincount(land.ravel(), (share[k, ..., year] * weight).ravel(), len(codes)) for k in range(len(AGES))], 1)
        for i, code in enumerate(codes):
            if i and code not in nc.TOO_SMALL and table[i].sum() > 0.1:
                countries.setdefault(code, []).append([round(float(100 * v / table[i].sum()), 1) for v in table[i]])
    bl.meta["forestage"]["countries"] = {code: v for code, v in countries.items() if len(v) == 2}
    nc.finish("gami", {})
    print(f"[worldshift] forest age: {int(aged.sum()):,} squares, {len(countries)} countries")


# ── Soils ───────────────────────────────────────────────────────────────────

# SoilGrids property: file, what a stored number divides by, levels, colours
SOILS = [("soilph", "phh2o", 10, [3, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 11], "pH of the topsoil",
          ("lin", [(3.8, "#b8304a"), (5, "#e2763c"), (6, "#e8c95a"), (6.8, "#cfe3b0"), (7.6, "#4fb2a6"), (8.4, "#3b6fc0"), (9.5, "#5a3f9e")])),
         ("soilcarbon", "soc", 10, [0, 5, 10, 15, 20, 30, 40, 55, 75, 100, 150, 1000], "g of organic carbon per kg of topsoil",
          ("log", [(3, "#e8dcb8"), (12, "#c2a25e"), (30, "#8f6a3a"), (60, "#4f7d4a"), (150, "#1f5f5a"), (500, "#10303f")])),
         ("soilclay", "clay", 10, [0, 5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 100], "% of clay in the topsoil",
          ("lin", [(2, "#f1e6c8"), (20, "#d59a5a"), (35, "#b0533f"), (50, "#7a2f55"), (75, "#3a1f4f")])),
         ("soilsand", "sand", 10, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], "% of sand in the topsoil",
          ("lin", [(5, "#23455f"), (30, "#4f8a78"), (50, "#a8ab6a"), (70, "#e2b85a"), (95, "#fbe9b5")]))]


def homolosine(lon, lat):
    """Metres in Goode's interrupted homolosine projection (on the sphere of WGS 84's radius), in
    which SoilGrids is published: sinusoidal near the equator, Mollweide towards the poles."""
    R, cut = 6378137.0, math.radians(40 + 44 / 60 + 11.8 / 3600)
    lam, phi = np.radians(lon), np.radians(lat)
    middle = np.radians(np.where(lat >= 0, np.where(lon < -40, -100, 30), np.select([lon < -100, lon < -20, lon < 80], [-160, -60, 20], 140)))
    theta = phi.copy()
    for _ in range(30):
        theta -= (2 * theta + np.sin(2 * theta) - math.pi * np.sin(phi)) / np.maximum(2 + 2 * np.cos(2 * theta), 1e-9)
    near = np.abs(phi) <= cut
    x = R * (middle + (lam - middle) * np.where(near, np.cos(phi), 2 * math.sqrt(2) / math.pi * np.cos(theta)))
    y = R * np.where(near, phi, math.sqrt(2) * np.sin(theta) - np.sign(phi) * 0.0528035274542)
    return x, y


def soil_grid(name, divide, step):
    """A SoilGrids property sampled onto a latitude/longitude grid, north first."""
    import tifffile
    with tifffile.TiffFile(RAW / "soil" / f"{name}.tif") as tf:
        page = tf.pages[0]
        (sx, sy), tie = page.tags["ModelPixelScaleTag"].value[:2], page.tags["ModelTiepointTag"].value
        data = page.asarray()
    cols, rows = round(360 / step), round(180 / step)
    lon = (np.arange(cols) + 0.5) * step - 180
    out = np.full((rows, cols), np.nan, np.float32)
    for r in range(rows):
        x, y = homolosine(lon, np.full(cols, 90 - (r + 0.5) * step))
        c = np.floor((x - tie[3]) / sx).astype(int)
        k = np.floor((tie[4] - y) / sy).astype(int)
        ok = (c >= 0) & (c < data.shape[1]) & (k >= 0) & (k < data.shape[0])
        v = data[k[ok], c[ok]]
        out[r, np.flatnonzero(ok)] = np.where(v > 0, v / divide, np.nan)
    return out


def soils():
    step = 0.05
    for ident, name, divide, edges, unit, ramp in SOILS:
        bl.RAMPS[ident] = ramp
        grid_picture(ident, soil_grid(name, divide, step), -180.0, 90.0, step, edges, unit, levels=(3,))
    nc.finish("soilgrids", {})


# ── Ocean currents ──────────────────────────────────────────────────────────

STRIDE = 0.35  # degrees a line moves at each step
APART = 0.9  # degrees of the squares that only one line may cross, so that lines keep apart
SLOW = 0.02  # metres a second under which a line ends: the water hardly moves there


def currents():
    table = np.genfromtxt(RAW / "currents" / "annual.csv", delimiter=",", skip_header=2, dtype=np.float32)
    lons, lats = np.unique(table[:, 0]), np.unique(table[:, 1])
    if len(lons) != 1440 or len(lats) < 600:
        raise ValueError(f"unexpected grid {len(lons)} x {len(lats)}")
    u, v = np.full((len(lats), len(lons)), np.nan, np.float32), np.full((len(lats), len(lons)), np.nan, np.float32)
    i = np.searchsorted(lats, table[:, 1])
    j = np.searchsorted(lons, table[:, 0])
    u[i, j], v[i, j] = table[:, 2], table[:, 3]
    step = float(lons[1] - lons[0])

    def at(x, y):
        """The current at a place, between the four nearest squares; None on land."""
        fx, fy = (x - lons[0]) / step, (y - lats[0]) / step
        if not 0 <= fy < len(lats) - 1:
            return None
        c, r = int(math.floor(fx)), int(math.floor(fy))
        tx, ty = fx - c, fy - r
        out = []
        for grid in (u, v):
            q = grid[[r, r, r + 1, r + 1], [c % 1440, (c + 1) % 1440, c % 1440, (c + 1) % 1440]]
            w = np.array([(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty])
            good = np.isfinite(q)
            if w[good].sum() < 0.5:
                return None
            out.append(float((q[good] * w[good]).sum() / w[good].sum()))
        return out

    def walk(x, y, way):
        """Follows the current from a place (way 1) or goes against it (way -1), by the midpoint rule."""
        path = []
        for _ in range(48):
            here = at(x, y)
            if here is None or math.hypot(*here) < SLOW:
                break
            k = way * STRIDE / math.hypot(*here)
            mid = at(x + here[0] * k / 2 / max(0.2, math.cos(math.radians(y))), y + here[1] * k / 2)
            if mid is None or not math.hypot(*mid):
                break
            k = way * STRIDE / math.hypot(*mid)
            x, y = x + mid[0] * k / max(0.2, math.cos(math.radians(y))), y + mid[1] * k
            path.append((x, y, math.hypot(*mid)))
        return path

    taken = {}
    square = lambda x, y: (int(((x + 180) % 360) / APART), int((y + 90) / APART))
    speed = np.hypot(u, v)
    seeds = [(float(lons[c]), float(lats[r]), float(speed[r, c])) for r in range(0, len(lats), 5) for c in range(0, 1440, 6) if speed[r, c] >= SLOW]
    rows = []
    for number, (x, y, s) in enumerate(sorted(seeds, key=lambda q: -q[2])):
        if square(x, y) in taken:
            continue
        line = []
        for way in (-1, 1):
            part = []
            for px, py, ps in walk(x, y, way):
                if taken.get(square(px, py), number) != number:
                    break
                taken[square(px, py)] = number
                part.append((px, py, ps))
            line = part[::-1] + [(x, y, s)] if way < 0 else line + part
        taken[square(x, y)] = number
        if len(line) < 5:
            continue
        mean = sum(p[2] for p in line) / len(line)
        # the head of an arrow where the line ends: two short strokes back from its last point
        (ax, ay, _), (bx, by, _) = line[-3], line[-1]
        k = max(0.2, math.cos(math.radians(by)))
        dx, dy = (bx - ax) * k, by - ay
        n = math.hypot(dx, dy) or 1
        wings = []
        for turn in (150, -150):
            c, d = math.cos(math.radians(turn)), math.sin(math.radians(turn))
            wings.append((bx + (c * dx - d * dy) / n * 0.55 / k, by + (d * dx + c * dy) / n * 0.55))
        pts = [(p[0], p[1]) for p in line] + [wings[0], (bx, by), wings[1]]
        middle = line[len(line) // 2]
        ahead = line[min(len(line) - 1, len(line) // 2 + 2)]
        heading = math.degrees(math.atan2((ahead[0] - middle[0]) * max(0.2, math.cos(math.radians(middle[1]))), ahead[1] - middle[1])) % 360
        wrap = lambda q: round(((q + 180) % 360) - 180, 2)
        flat_line = [value for px, py in pts for value in (wrap(px), round(py, 2))]
        rows.append([wrap(middle[0]), round(middle[1], 2), round(mean * 100, 1), round(heading), flat_line])
    if len(rows) < 1500:
        raise ValueError(f"only {len(rows)} lines")
    rows.sort(key=lambda r: r[2])
    save_json("currents", {"cols": ["lon", "lat", "speed", "heading", "line"], "rows": rows})
    print(f"[worldshift] currents: {len(rows):,} lines")


# ── Malaria ─────────────────────────────────────────────────────────────────

MALARIA_EDGES = [0.1, 0.5, 1, 2, 4, 7, 10, 15, 20, 30, 40, 55, 101]
bl.RAMPS["malaria"] = ("log", [(0.2, "#2b3550"), (1, "#3f5d8a"), (3, "#3f9a8a"), (8, "#b9c45a"), (17, "#ec9b3f"), (35, "#dc4a52"), (75, "#f4c6e4")])


def parasite_rate(file):
    """The parasite rate in per cent, north first, with the north edge and the step (degrees)."""
    import tifffile
    with tifffile.TiffFile(file) as tf:
        page = tf.pages[0]
        # the server places the grid by a transformation matrix
        matrix = page.tags["ModelTransformationTag"].value
        sx, west, north = matrix[0], matrix[3], matrix[7]
        if abs(west + 180) > 0.01:
            raise ValueError(f"unexpected west edge {west}")
        a = page.asarray()
    a = a[..., 0] if a.ndim == 3 else a
    return np.where((a >= 0) & (a <= 1), a * 100, np.nan).astype(np.float32), north, sx


def malaria():
    folder = RAW / "malaria"
    years = sorted(int(f.stem[3:]) for f in folder.glob("pf-2*.tif"))
    if len(years) < 20 or years != list(range(years[0], years[-1] + 1)):
        raise ValueError(f"years missing: {years}")
    values = bl.mids(MALARIA_EDGES)
    colors = bl.palette("malaria", values)
    land, world, table = None, nc.Countries(), {}
    for year in years:
        arr, north, step = parasite_rate(folder / f"pf-{year}.tif")
        picture = bl.from_latlon(arr, 3600, north, north - arr.shape[0] * step)
        levels = bl.levels_of(np.where(picture < MALARIA_EDGES[0], np.nan, picture), MALARIA_EDGES)
        if year == years[0]:
            # the map's own entry, whose pictures carry the year in their names
            nc.write("malaria", levels, "% of children carrying the parasite", values, colors)
            bl.meta["malaria"].update({"frames": [str(y) for y in years], "labels": [str(y) for y in years], "start": len(years) - 1})
        bl.write_picture(f"malaria-{year}", levels)
        if year == years[-1]:
            bl.write_picture("malaria", levels)
        if land is None:
            lon = -180 + (np.arange(arr.shape[1]) + 0.5) * step
            land = np.stack([world.of(lon, np.full(arr.shape[1], north - (r + 0.5) * step)) for r in range(arr.shape[0])])
            weight = np.repeat(np.cos(np.radians(north - (np.arange(arr.shape[0]) + 0.5) * step))[:, None], arr.shape[1], 1)
        good = np.isfinite(arr)
        n = len(world.codes)
        area = np.bincount(land[good], weight[good], n)
        total = np.bincount(land[good], weight[good] * arr[good], n)
        for i, code in enumerate(world.codes):
            if i and area[i] > 3 and code not in nc.TOO_SMALL:
                table.setdefault(code, {})[year] = round(float(total[i] / area[i]), 2)
    bl.meta["malaria"]["countries"] = {code: [t.get(y) for y in years] for code, t in table.items()}
    # sharper tiles of the newest year, from the grid at its full detail
    arr, north, step = parasite_rate(folder / "pf-newest.tif") if (folder / "pf-newest.tif").exists() else parasite_rate(folder / f"pf-{years[-1]}.tif")
    bs.cut("malaria", bs.of_grid(lambda z: (arr, step), -180.0, north, lambda v: bl.levels_of(np.where(v < MALARIA_EDGES[0], np.nan, v), MALARIA_EDGES)), colors, levels=(3,))
    nc.finish("malaria", {})
    print(f"[worldshift] malaria {years[0]} to {years[-1]}: {len(table)} countries")


# ── Reaching a hospital ─────────────────────────────────────────────────────

REACH = [60, 360, 1440]  # minutes: where the shares of a country's land are divided


def healthaccess():
    values = bl.mids(bl.TRAVEL_EDGES)
    colors = bl.palette("traveltime", values)
    world = nc.Countries()
    for ident, name in (("healthdrive", "motor"), ("healthwalk", "walk")):
        arr = np.array(Image.open(RAW / "healthaccess" / f"{name}.tif"), np.float32)
        if arr.shape != (8700, 21600):
            raise ValueError(f"{name}: unexpected size {arr.shape}")
        arr[~((arr >= 0) & (arr < 1e6))] = np.nan
        step = 360 / arr.shape[1]
        small = mean_blocks(arr, 6)  # a tenth of a degree
        nc.write(ident, bl.levels_of(bl.from_latlon(small, 3600, 85.0, -60.0), bl.TRAVEL_EDGES), "minutes", values, colors)
        # the share of each country's land in each class of time, weighted by true area
        n = len(world.codes)
        area = np.zeros((len(REACH) + 1, n))
        lon = -180 + (np.arange(arr.shape[1]) + 0.5) * step
        for r in range(arr.shape[0]):
            good = np.isfinite(arr[r])
            if not good.any():
                continue
            lat = 85.0 - (r + 0.5) * step
            code = world.of(lon[good], np.full(int(good.sum()), lat))
            kind = np.digitize(arr[r][good], REACH)
            for k in range(len(REACH) + 1):
                area[k] += np.bincount(code[kind == k], minlength=n) * math.cos(math.radians(lat))
        total = area.sum(0)
        bl.meta[ident]["countries"] = {code: [round(float(100 * area[k, i] / total[i]), 1) for k in range(len(REACH) + 1)]
                                      for i, code in enumerate(world.codes) if i and total[i] > 3 and code not in nc.TOO_SMALL}
        coarse = bs.halved(arr)
        bs.cut(ident, bs.of_grid(lambda z: (arr, step) if z >= 5 else (coarse, step * 2), -180.0, 85.0, lambda v: bl.levels_of(v, bl.TRAVEL_EDGES)), colors)
        print(f"[worldshift] {ident}: {len(bl.meta[ident]['countries'])} countries, median {np.nanmedian(arr[::4, ::4]):.0f} minutes over land")
    nc.finish("healthaccess", {})


# ── Hospitals ───────────────────────────────────────────────────────────────

GATHER = 0.35  # degrees of the squares of the world view
PART = 10  # degrees of the files of single hospitals


def hospitals():
    seen, lons, lats, rows = set(), [], [], []
    for file in sorted((RAW / "osm").glob("hospitals-*.tsv")):
        for line in file.read_text(encoding="utf8").split("\n"):
            cells = line.rstrip("\r").split("\t")
            if len(cells) < 6:
                continue
            try:
                lat, lon = float(cells[0]), float(cells[1])
            except ValueError:
                continue
            name = (cells[3] or cells[2]).strip()[:90]
            key = (round(lat, 4), round(lon, 4), name)
            if key in seen:
                continue
            seen.add(key)
            beds = int(cells[5]) if cells[5].strip().isdigit() and 0 < int(cells[5]) < 20000 else None
            lons.append(lon)
            lats.append(lat)
            rows.append((name, 1 if cells[4].strip() == "yes" else 0, beds))
    if len(rows) < 180000:
        raise ValueError(f"only {len(rows)} hospitals read")
    lon, lat = np.array(lons), np.array(lats)
    world = nc.Countries()
    country = world.of(lon, lat)
    # the world view: the hospitals of a country in one square, at the middle of where they are
    keys = np.stack([np.floor(lon / GATHER), np.floor(lat / GATHER), country]).astype(np.int64)
    cells, at = np.unique(keys, axis=1, return_inverse=True)
    n = cells.shape[1]
    count = np.bincount(at, minlength=n)
    x, y = np.bincount(at, lon, n) / count, np.bincount(at, lat, n) / count
    gathered = [[round(float(x[i]), 3), round(float(y[i]), 3), int(count[i]), world.codes[cells[2, i]] or ""] for i in np.argsort(count, kind="stable")]
    # the enlarged map: every hospital, in files of ten degrees
    parts = {}
    for i, (name, emergency, beds) in enumerate(rows):
        part = f"{int((lons[i] + 180) // PART)}_{int((lats[i] + 90) // PART)}"
        parts.setdefault(part, []).append([round(lons[i], 5), round(lats[i], 5), name, emergency, beds, world.codes[country[i]] or ""])
    folder = bl.OUT / "hospitals"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    for part, listed in parts.items():
        (folder / f"{part}.json").write_text(json.dumps({"cols": ["lon", "lat", "name", "emergency", "beds", "country"], "rows": listed}, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf8")
    countries = {}
    for i, code in enumerate(world.codes):
        mine = np.flatnonzero(country == i)
        if i and len(mine):
            countries[code] = [len(mine), sum(rows[k][1] for k in mine), sum(1 for k in mine if rows[k][2])]
    save_json("hospitals", {"cols": ["lon", "lat", "n", "country"], "rows": gathered, "countries": countries, "parts": sorted(parts), "total": len(rows)})
    print(f"[worldshift] hospitals: {len(rows):,} hospitals, {len(gathered):,} gathered squares, {len(parts)} files, {len(countries)} countries")


# ── Tides ───────────────────────────────────────────────────────────────────

# NASA's GOT5.5 on an eighth of a degree: amplitude (cm) and Greenwich phase lag (degrees) of each constituent
TIDE_EDGES = [0, 0.2, 0.4, 0.6, 0.8, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 25]
bl.RAMPS["tides"] = ("lin", [(0, "#14264a"), (0.5, "#1f4f8c"), (1, "#2487b5"), (2, "#35bfa9"), (3, "#9fdc62"), (5, "#ffd84a"), (7, "#ff8a3c"), (10, "#e5265f"), (14, "#f7b6dc")])
TIDE_PARTS = ["m2", "s2", "n2", "k2", "k1", "o1", "p1"]


def tides():
    """The range of the tide at its strongest in a normal fortnight, and its main constituents on 1 degree for the tide of any hour."""
    import h5py
    waves, size, lat = {}, {}, None
    for k in TIDE_PARTS:
        with h5py.File(RAW / "got" / "x" / "GOT5.5" / "ocean_tides" / f"{k}.nc") as f:
            a, g = f["amplitude"][:].astype(np.float64) / 100, np.radians(f["phase"][:].astype(np.float64))
            lat = f["latitude"][:]
        a[a > 100] = np.nan
        size[k], waves[k] = a, a * np.exp(-1j * g)
    # where the tide comes twice a day the springs add M2 and S2, where it comes once a day K1 and O1
    high = 2 * np.maximum(size["m2"] + size["s2"], size["k1"] + size["o1"])
    # nodes from -90 to 90 and from 0 to 359.875: as squares from the north and from -180
    grid = np.roll(high[1:][::-1], 1440, axis=1).astype(np.float32)
    grid_picture("tides", grid, -180 - 0.0625, 90 + 0.0625, 0.125, TIDE_EDGES, "m", levels=())
    tide_waves(waves, lat)
    bl.meta["tides"].pop("countries", None)  # a map of the sea has no figures by country
    bl.meta["tides"]["colors"] = ["#%02x%02x%02x" % tuple(c) for c in bl.meta["tides"]["colors"]]
    (bl.OUT / "got.json").write_text(json.dumps({"rasters": {"tides": bl.meta["tides"]}}, separators=(",", ":")) + "\n", encoding="utf8")


def tide_waves(waves, lat):
    """The main constituents on a grid of 1 degree, for the tide of any hour."""
    step, lats, lons = 1, np.arange(89.5, -90, -1), np.arange(-179.5, 180, 1)
    out = {}
    for k, z in waves.items():
        rows = []
        for y in lats:
            j = np.flatnonzero(np.abs(lat - y) <= step / 2)
            line = z[j]
            cells = [line[:, np.arange(round((x - step / 2) * 8), round((x + step / 2) * 8) + 1) % 2880] for x in lons]
            rows.append([np.nanmean(c) if np.isfinite(c).mean() > 0.12 else np.nan for c in cells])
        z = np.array(rows)
        # the square root keeps the small tides as well as the great ones
        unit = max(np.nanmax(np.abs(z.real)), np.nanmax(np.abs(z.imag))) / 127 ** 2
        parts = [np.where(np.isfinite(v), np.sign(v) * np.round(np.sqrt(np.abs(v) / unit)), -128) for v in (z.real, z.imag)]
        out[k] = {"unit": float(f"{unit:.6g}"), "grid": base64.b64encode(np.concatenate(parts).astype(np.int8).tobytes()).decode("ascii")}
    save_json("tides", {"w": len(lons), "h": len(lats), "lat0": lats[0], "lon0": lons[0], "step": step, "waves": out})


def block_shares(arr, k, kinds):
    """The share of the squares of `arr` that hold each of `kinds`, in blocks of k × k: (kinds, rows, columns)."""
    rows, cols = arr.shape[0] // k, arr.shape[1] // k
    out = np.zeros((len(kinds), rows, cols), np.float32)
    band = max(1, 480 // k)
    for r in range(0, rows, band):
        part = arr[r * k:(r + band) * k, :cols * k]
        part = part.reshape(part.shape[0] // k, k, cols, k)
        for i, kind in enumerate(kinds):
            out[i, r:r + band] = (part == kind).sum((1, 3), dtype=np.uint16) / (k * k)
    return out


# ── The floor of the sea already measured ───────────────────────────────────

FLOOR = ["#2fd3c0", "#f0b94a", "#8c7bd8", "#33425c"]


def seafloor():
    """GEBCO's Type Identifier grid (15 seconds of arc): how the depth of each square was found. Classes: 1 swept by a
    multibeam sonar or a lidar, 2 single soundings, 3 taken from charts or older grids, 4 not measured, only estimated."""
    import tifffile
    kinds = np.full(256, 4, np.uint8)
    kinds[[0, 255]] = 0  # land
    kinds[[11, 15, 16, 17]] = 1
    kinds[[10, 12, 13, 14]] = 2
    kinds[[42, 43, 70, 71, 72]] = 3
    whole = np.zeros((43200, 86400), np.uint8)
    with zipfile.ZipFile(RAW / "gebco" / "gebco_2026_tid_geotiff.zip") as z:
        for name in z.namelist():
            found = re.search(r"_n(-?[\d.]+)_s(-?[\d.]+)_w(-?[\d.]+)_e(-?[\d.]+)_geotiff\.tif$", name)
            if not found:
                continue
            north, _, west, _ = (float(v) for v in found.groups())
            part = tifffile.imread(io.BytesIO(z.read(name)))
            r, c = round((90 - north) * 240), round((west + 180) * 240)
            whole[r:r + part.shape[0], c:c + part.shape[1]] = kinds[part.astype(np.uint8)]
    cell = np.cos(np.radians(90 - (np.arange(43200) + 0.5) / 240))
    count = np.stack([np.bincount(row, minlength=5) for row in whole], 1)
    area = (count * cell).sum(1)
    share = [round(float(100 * v / area[1:].sum()), 1) for v in area[1:]]

    thirds = block_shares(whole, 3, (1, 2, 3, 4))

    def classes(k):
        """The class of blocks of 3k × 3k squares."""
        c, rows, cols = thirds.shape
        s = thirds.reshape(c, rows // k, k, cols // k, k).mean((2, 4)) if k > 1 else thirds
        sea = s.sum(0)
        # a ship's track is narrower than a square of the world map: a third of the square is enough to show it
        out = np.where(s[0] + s[1] > sea / 3, np.where(s[0] >= s[1], 1, 2), np.where(s[2] > s[3], 3, 4)).astype(np.uint8)
        out[sea < 0.5] = 0
        return out

    coarse, middle, fine = classes(8), classes(2), classes(1)
    lon, lat = bl.grid(3600)
    pick = lambda arr, a, b: arr[np.clip(((90 - a) / 180 * arr.shape[0]).astype(int), 0, arr.shape[0] - 1)][:, np.clip(((b + 180) / 360 * arr.shape[1]).astype(int), 0, arr.shape[1] - 1)]
    nc.write("seafloor", pick(coarse, lat, lon), "how the depth was found", list(range(1, 5)), hexes(FLOOR))

    def square(z, x, y):
        a = bs.rows_of(z, y)
        out = pick(middle if z == 4 else fine, a, bs.cols_of(z, x))
        out[~bs.inside(a)] = 0
        return out

    bs.cut("seafloor", square, FLOOR)
    bl.meta["seafloor"]["share"] = share
    nc.finish("gebco", {})
    print(f"[worldshift] sea floor: measured {share[0] + share[1]:.1f}% ({share})")


# ── Water that came and went ────────────────────────────────────────────────

# the classes of the map: water that stayed, new water, lost water, water of some seasons only
WATERS = ["#2f6fd0", "#35e08c", "#ff5a4a", "#7fc4e8"]
# the transitions of the Global Surface Water explorer by the colour of its tiles
TRANSITIONS = {"0000dd": 1, "22b14c": 2, "ff8b37": 2, "93073e": 3, "ffdd66": 3, "99d9ea": 4, "b5e61d": 5, "ebb4bb": 6}


def water_classes(whole, k):
    """The class shown for blocks of k × k points: what changed first, for it is small beside what did not."""
    same, new, gone, *seasons = block_shares(whole, k, (1, 2, 3, 4, 5, 6))
    some = sum(seasons)
    least = {1: 0.5, 2: 0.3, 4: 0.12}.get(k, 0.04)
    return np.where((np.maximum(new, gone) >= least) & (np.maximum(new, gone) > same * 0.25), np.where(new >= gone, 2, 3), np.where(same >= 0.3, 1, np.where(some >= 0.3, 4, 0))).astype(np.uint8)


WATER = {}  # what each process keeps: the grid of countries and the outlines of the land


def water_setup(codes, land):
    n, rings = 65536, []
    for name in ("ne_10m_land", "ne_10m_minor_islands"):
        for f in json.loads((RAW / "naturalearth" / f"{name}.geojson").read_text(encoding="utf8"))["features"]:
            g = f["geometry"]
            for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
                for i, r in enumerate(poly):
                    r = np.array(r, float)[:, :2]
                    if i and 46 < r[:, 0].mean() < 55 and 36 < r[:, 1].mean() < 48:
                        continue  # the Caspian Sea counts as a lake
                    y = (1 - np.arcsinh(np.tan(np.radians(np.clip(r[:, 1], -85, 85)))) / np.pi) / 2 * n
                    rings.append((i > 0, y.min(), y.max(), np.stack([(r[:, 0] + 180) / 360 * n, y], 1)))
    WATER.update(codes=codes, land=land, rings=sorted(rings, key=lambda r: r[0]))


def water_row(y):
    """One row of tiles: its classes in blocks of 2, 4 and 16 points, and the km² gained, lost and kept by country."""
    side, n = 256, 65536
    keys = np.array([int(k, 16) for k in TRANSITIONS])
    order = np.argsort(keys)
    kinds, keys = np.array(list(TRANSITIONS.values()), np.uint8)[order], keys[order]
    whole = np.zeros((side, n), np.uint8)
    for x in range(256):
        file = RAW / "gsw" / "8" / f"{x}-{y}.png"
        size = file.stat().st_size if file.exists() else 0
        if size < 10:
            whole[:, x * side:(x + 1) * side] = 1 if size == 3 else 0  # "sea": all water; empty: nothing there
            continue
        p = np.asarray(Image.open(file).convert("RGBA")).astype(np.uint32)
        code = (p[..., 0] << 16) | (p[..., 1] << 8) | p[..., 2]
        at = np.clip(np.searchsorted(keys, code), 0, len(keys) - 1)
        whole[:, x * side:(x + 1) * side] = np.where((keys[at] == code) & (p[..., 3] > 0), kinds[at], 0)
    # the sea is left to the map underneath: water that stayed outside the coasts of Natural Earth
    shore = Image.new("L", (n, side))
    pen = ImageDraw.Draw(shore)
    for hole, top, foot, ring in WATER["rings"]:
        if top < (y + 1) * side and foot > y * side:
            pen.polygon([(a, b - y * side) for a, b in ring], fill=0 if hole else 1)
    whole[(whole == 1) & (np.asarray(shore) == 0)] = 0
    codes, land = WATER["codes"], WATER["land"]
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (np.arange(y * side, (y + 1) * side) + 0.5) / n))))
    row, col = np.clip(((90 - lat) / 0.1).astype(int), 0, 1799), np.clip(((np.arange(n) + 0.5) / n * 3600).astype(int), 0, 3599)
    # km² of lasting water that each country gained and lost: a point stands for the ground around it
    ground = (40075.017 * np.cos(np.radians(lat)) / n) ** 2
    areas = np.zeros((6, len(codes)))
    for r in range(side):
        line = land[row[r]][col]
        if -60 < lat[r] < 80:
            for i, k in enumerate((2, 3, 1, 4, 5, 6)):
                areas[i] += np.bincount(line[whole[r] == k], minlength=len(codes)) * ground[r]
    return y, [water_classes(whole, k) for k in (2, 4, 16)], areas


def waterchange():
    """The JRC's Global Surface Water 1984 to 2024: its tiles of level 8 (a point every 600 m at the equator)."""
    from concurrent.futures import ProcessPoolExecutor
    codes, land = country_grid(0.1)
    n = 65536
    fine, middle, coarse = (np.zeros((n // k, n // k), np.uint8) for k in (2, 4, 16))
    areas = np.zeros((6, len(codes)))
    with ProcessPoolExecutor(8, initializer=water_setup, initargs=(codes, land)) as pool:
        for y, found, km2 in pool.map(water_row, range(28, 190)):
            for into, part in zip((fine, middle, coarse), found):
                into[y * len(part):(y + 1) * len(part)] = part
            areas += km2
    gained, lost, stayed = areas[:3]
    share = [float(areas[i].sum()) for i in ([2], [0], [1], [3, 4, 5])]
    levels = {4: middle, 5: fine}
    lon, lat = bl.grid(3600)
    r = ((1 - np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) / np.pi) / 2 * coarse.shape[0]).astype(int)
    nc.write("waterchange", coarse[r][:, ((lon + 180) / 360 * coarse.shape[1]).astype(int)], "what became of the water", list(range(1, 5)), hexes(WATERS))

    def square(z, x, y):
        out = levels[z][y * 1024:(y + 1) * 1024, x * 1024:(x + 1) * 1024].copy()
        out[~bs.inside(bs.rows_of(z, y))] = 0
        return out

    bs.cut("waterchange", square, WATERS)
    bl.meta["waterchange"]["countries"] = {code: [round(float(gained[i])), round(float(lost[i])), round(float(stayed[i]))] for i, code in enumerate(codes)
                                           if i and code not in nc.TOO_SMALL and gained[i] + lost[i] + stayed[i] >= 20}
    bl.meta["waterchange"]["share"] = [round(100 * v / sum(share), 1) for v in share]
    nc.finish("gsw", {})
    print(f"[worldshift] water: gained {gained[1:].sum():,.0f} km², lost {lost[1:].sum():,.0f} km²")


# ── Far from the coast ──────────────────────────────────────────────────────

REMOTE_EDGES = [0, 25, 50, 100, 200, 300, 450, 600, 800, 1000, 1250, 1500, 1750, 2000, 2300, 2800]
bl.RAMPS["remoteness"] = ("lin", [(0, "#16324a"), (100, "#1f5f7a"), (300, "#2f9a8f"), (600, "#8cc46a"), (1000, "#f0cf55"), (1500, "#ee8a42"), (2000, "#d1436a"), (2600, "#8a35b8")])


DEPTH_EDGES = [0, 1, 2.5, 5, 10, 20, 40, 80, 160, 320, 640, 5000]
bl.RAMPS["waterdepth"] = ("log", [(0.5, "#dff7ff"), (2, "#86d8f0"), (7, "#3aa0dc"), (15, "#2c6fc2"), (30, "#4a55a8"), (60, "#7b4b8f"), (120, "#a5566a"), (240, "#b8743f"), (480, "#8a6a35"), (2500, "#5b4a30")])
RECHARGE_EDGES = [0, 2, 10, 25, 50, 100, 200, 300, 500, 800, 7000]
bl.RAMPS["recharge"] = ("log", [(1, "#4b3b2c"), (6, "#8a6a3c"), (18, "#c9a552"), (40, "#e6dd8c"), (75, "#a9d58e"), (150, "#58b99a"), (250, "#2f93b0"), (400, "#2d67b5"), (650, "#3f459c"), (3000, "#62308a")])
# metres a year the water of an aquifer sinks (below zero it rises), and the colours of the classes between
SINK_EDGES = [-0.5, -0.1, 0.1, 0.5, 1]
SINK_COLORS = ["#1f6fd6", "#6fbdf0", "#8d97a5", "#f2c14e", "#ea7a2f", "#c81e3a"]


def groundwater():
    """How deep the water in the ground lies, how much rain and snow reach it in a year, and whether the water of the aquifers
    with wells rises or sinks."""
    import h5py
    import openpyxl
    folder = RAW / "groundwater"
    for ident, file, name, edges, unit in (("waterdepth", "water_table_depth.nc", "water_table_depth", DEPTH_EDGES, "m"), ("recharge", "recharge.nc", "annual_recharge", RECHARGE_EDGES, "mm a year")):
        with h5py.File(folder / file) as h:
            grid = h[name][:][::-1].astype(np.float32)
        if grid.shape != (1680, 4320) or np.isfinite(grid).sum() < 2e6:
            raise ValueError(f"{file} is not as expected")
        values = bl.mids(edges)
        nc.write(ident, bl.levels_of(bl.from_latlon(grid, 3600, 84, -56), edges), unit, values, bl.palette(ident, values))
        bl.meta[ident]["countries"] = country_means(grid, -180, 84, 1 / 12)
    # the aquifers: the median trend of the wells of each, from table 16 of the study
    with zipfile.ZipFile(folder / "tables.zip") as z:
        sheet = openpyxl.load_workbook(io.BytesIO(z.read("Supplementary_Table_16.xlsx")), read_only=True).active
        about = {r[0]: (r[4], r[2], r[1]) for r in sheet.iter_rows(min_row=2, values_only=True) if r[0]}
    step, shapes, spots, missed = 0.02, [], [], 0
    with zipfile.ZipFile(folder / "aq.zip") as z:
        with z.open("jasechko_et_al_2024_aquifers.dbf") as f:
            names = list(shp.table(f))
        with z.open("jasechko_et_al_2024_aquifers.shp") as f:
            for record, rings in zip(names, shp.polygons(f)):
                own, wider = record["Aquifer"], record["Broader"]
                found = about.get(own) or about.get(f"{own} ({wider})")
                if not found or not rings:
                    missed += 1
                    continue
                sinks, wells, size = found
                level = int(np.digitize(sinks, SINK_EDGES)) + 1
                shapes.append((sum(abs(shp.area(r)) for r in rings), level, rings))
                if wells >= 20 and size >= 1000:
                    big = max(rings, key=lambda r: abs(shp.area(r)))
                    lon, lat = (big.min(0) + big.max(0)) / 2
                    spots.append([own, round(float(lon), 2), round(float(lat), 2), round(float(sinks), 2)])
    if len(shapes) < 1600:
        raise ValueError(f"only {len(shapes)} aquifers, {missed} without a trend")
    drawn = Image.new("L", (round(360 / step), round(180 / step)), 0)
    pen = ImageDraw.Draw(drawn)
    for _, level, rings in sorted(shapes, key=lambda p: -p[0]):
        for ring in sorted(rings, key=lambda r: shp.area(r)):  # the outer rings, which count below zero, before the holes
            pts = [((x + 180) / step, (90 - y) / step) for x, y in ring]
            if len(pts) >= 3 and shp.area(ring) < 0:
                pen.polygon(pts, fill=level)
    class_picture("aquifers", "groundwater", np.array(drawn), -180.0, 90.0, step, hexes(SINK_COLORS), "class of the trend of the water level", levels=(4, 5))
    counts = np.bincount([s[1] for s in shapes], minlength=7)[1:]
    bl.meta["aquifers"]["share"] = [round(float(100 * c / counts.sum()), 1) for c in counts]
    bl.meta["aquifers"]["spots"] = sorted(spots, key=lambda s: -s[3])[:15]
    nc.finish("groundwater", {})
    print(f"[worldshift] groundwater: {len(shapes)} aquifers, {missed} without a trend; {counts.tolist()}")


def remoteness():
    """How far each point of the land is from the sea, and each point of the sea from any land, along the globe. The
    Caspian Sea counts as a lake."""
    from scipy.spatial import cKDTree
    step = 0.1
    ball = lambda lon, lat: np.stack([np.cos(np.radians(lat)) * np.cos(np.radians(lon)), np.cos(np.radians(lat)) * np.sin(np.radians(lon)), np.sin(np.radians(lat))], -1)
    rings = []
    for name in ("ne_10m_land", "ne_10m_minor_islands"):
        for f in json.loads((RAW / "naturalearth" / f"{name}.geojson").read_text(encoding="utf8"))["features"]:
            g = f["geometry"]
            for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
                rings += [(np.array(r, float)[:, :2], i > 0) for i, r in enumerate(poly)]
    k = 2
    picture = Image.new("1", (3600 * k, 1800 * k))
    pen = ImageDraw.Draw(picture)
    coast = []
    for hole in (False, True):
        for r, inner in rings:
            if inner != hole or (hole and 46 < r[:, 0].mean() < 55 and 36 < r[:, 1].mean() < 48):
                continue
            pen.polygon([((x + 180) / step * k, (90 - y) / step * k) for x, y in r], fill=0 if hole else 1)
            # points every 5 km along the coast; not along the edges of the sheet
            for (x0, y0), (x1, y1) in zip(r, r[1:]):
                if (abs(x0) > 179.99 and abs(x1) > 179.99) or (y0 < -89 or y1 < -89):
                    continue
                n = max(1, int(np.hypot((x1 - x0) * np.cos(np.radians(y0)), y1 - y0) * 111 / 5))
                t = np.arange(n) / n
                coast.append(np.stack([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t], -1))
    land = np.asarray(picture)[k // 2::k, k // 2::k]
    coast = np.concatenate(coast)
    tree = cKDTree(ball(coast[:, 0], coast[:, 1]))
    lon, lat = (np.arange(3600) + 0.5) * step - 180, 90 - (np.arange(1800) + 0.5) * step
    far = np.zeros((1800, 3600), np.float32)
    for r in range(0, 1800, 100):
        gap, _ = tree.query(ball(*np.meshgrid(lon, lat[r:r + 100])), workers=-1)
        far[r:r + 100] = 2 * 6371 * np.arcsin(gap / 2)
    grid_picture("remoteness", far, -180, 90, step, REMOTE_EDGES, "km from the coast")
    # the farthest point of each part of the world, found again on a grid of a kilometre or so
    spots = []
    boxes = {"sea": (-180, 180, -80, 80), "eurasia": (40, 120, 20, 65), "africa": (-18, 50, -30, 32), "northamerica": (-130, -65, 25, 70), "southamerica": (-75, -40, -35, 8), "australia": (113, 154, -39, -12), "antarctica": (-180, 180, -90, -65)}
    for name, (w, e, s, n) in boxes.items():
        where = (land if name != "sea" else ~land) & ((lon >= w) & (lon <= e))[None, :] & ((lat >= s) & (lat <= n))[:, None]
        r, c = np.unravel_index(np.where(where, far, 0).argmax(), far.shape)
        x, y = np.meshgrid(lon[c] + np.linspace(-0.3, 0.3, 61), np.clip(lat[r] + np.linspace(-0.3, 0.3, 61), -90, 90))
        gap, _ = tree.query(ball(x, y))
        i = np.unravel_index(gap.argmax(), gap.shape)
        spots.append([name, round(float(x[i]), 2), round(float(y[i]), 2), round(float(2 * 6371 * np.arcsin(gap[i] / 2)))])
    bl.meta["remoteness"]["spots"] = spots
    bl.meta["remoteness"]["colors"] = ["#%02x%02x%02x" % tuple(c) for c in bl.meta["remoteness"]["colors"]]
    (bl.OUT / "remote.json").write_text(json.dumps({"rasters": {"remoteness": bl.meta["remoteness"]}}, separators=(",", ":")) + "\n", encoding="utf8")
    print(spots)


# ── The clock and the Sun ───────────────────────────────────────────────────

CLOCK_VALUES = list(range(-60, 181, 10))  # minutes the clock is ahead of the Sun: the middle of each class
bl.RAMPS["sunclock"] = ("lin", [(-60, "#3f5fd8"), (-30, "#5aa6e8"), (-10, "#a9d6e6"), (0, "#f2f0e4"), (20, "#f8dc8a"), (45, "#f5a94a"), (75, "#e76a3c"), (105, "#c2335a"), (140, "#7d2a86"), (180, "#3d1f6b")])


def split(ring, over, x, y):
    """The side of a ring that holds a point, once the edge of another ring has cut it from side to side."""
    mine = {tuple(p): i for i, p in enumerate(ring[:-1].tolist())}
    edge = over[:-1].tolist()
    first = next(i for i, p in enumerate(edge) if tuple(p) in mine)
    edge = edge[first:] + edge[:first + 1]
    shared = [i for i, p in enumerate(edge) if tuple(p) in mine]
    # the stretch that runs through the ring: the longest one between two shared points that lies inside it
    a, b = max(((a, b) for a, b in zip(shared, shared[1:]) if b - a > 1 and shp.inside(ring, *edge[(a + b) // 2])), key=lambda p: p[1] - p[0])
    cut, i, j, n = edge[a:b + 1], mine[tuple(edge[a])], mine[tuple(edge[b])], len(ring) - 1
    around = lambda start, end: [ring[k % n].tolist() for k in range(start, end + (n if end < start else 0) + 1)]
    sides = [np.array(cut + around(j, i)[1:]), np.array(cut[::-1] + around(i, j)[1:])]
    return next(r for r in sides if shp.inside(r, x, y))


def clocks():
    """The time zones as they are now, with the countries of each (timezones.json), and how far the clock of each place on
    land runs ahead of the Sun, in standard and in summer time (sunclock.webp, sunclocksummer.webp)."""
    import datetime
    import zoneinfo
    zoneinfo.reset_tzpath(to=[])  # the rules of the tzdata package, the same edition as the boundaries
    with zipfile.ZipFile(RAW / "tzbb" / "timezones-with-oceans-now.geojson.zip") as z:
        features = json.loads(z.read(z.namelist()[0]))["features"]
    if len(features) < 55:
        raise ValueError(f"only {len(features)} time zones read")

    def minutes(name, month):
        at = datetime.datetime(CLOCK_YEAR, month, 15, 12, tzinfo=datetime.timezone.utc).astimezone(zoneinfo.ZoneInfo(name))
        return round(at.utcoffset().total_seconds() / 60)

    # Xinjiang is in two zones of the file: the time of Beijing, which is the legal one, and the one many people there keep
    rings_of = lambda name: next(f["geometry"]["coordinates"] for f in features if f["properties"]["tzid"] == name)
    holds = lambda polys, x, y: next(p for p in polys if shp.inside(np.array(p[0], float), x, y))
    local, legal = holds(rings_of("Asia/Dhaka"), 87.6, 43.8), holds(rings_of("Asia/Manila"), 87.6, 43.8)
    local[0] = split(np.array(local[0], float), np.array(legal[0], float), 74.6, 42.87).tolist()
    if shp.inside(np.array(local[0]), 87.6, 43.8):
        raise ValueError("Xinjiang could not be told from Kyrgyzstan")

    names = [line.split("\t")[2].strip() for line in (RAW / "tz" / "zone.tab").read_text(encoding="utf8").splitlines() if line and line[0] != "#"]
    save_json("offsets", {name: [minutes(name, 1), minutes(name, 7)] for name in names})  # for the pages of the countries

    step, size = 0.02, (18000, 9000)
    picture = Image.new("L", size, 0)
    pen = ImageDraw.Draw(picture)
    zones, painted = [], []
    for f in features:
        winter, summer = sorted((minutes(f["properties"]["tzid"], 1), minutes(f["properties"]["tzid"], 7)))
        g = f["geometry"]
        polys = [[np.array(r, float)[:, :2] for r in p] for p in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]])]
        zones.append((winter, summer, polys))
        painted += [(abs(shp.area(p[0])), len(zones), p[0]) for p in polys]
    # large areas first, so that a zone inside another one is drawn over it
    for _, number, ring in sorted(painted, key=lambda p: -p[0]):
        pen.polygon([((x + 180) / step, (90 - y) / step) for x, y in ring], fill=number)
    zone = np.asarray(picture)

    # the countries with towns in each zone, leaving out the towns by a border unless the country has no other
    towns = json.loads((RAW / "naturalearth" / "ne_10m_populated_places.geojson").read_text(encoding="utf8"))["features"]
    here = {}
    for t in towns:
        code, (x, y) = {"TKL": "TK", "NIU": "NU"}.get(t["properties"]["ADM0_A3"], t["properties"]["ISO_A2"]), t["geometry"]["coordinates"][:2]
        if re.fullmatch("[A-Z]{2}", code or "") and code != "AQ":
            r, c = int((90 - y) / step), int((x + 180) / step)
            around = zone[max(0, r - 5):r + 6, max(0, c - 5):c + 6]
            here.setdefault(code, []).append((int(zone[r, min(17999, c)]), bool((around == around[0, 0]).all())))
    share = {}
    for code, found in here.items():
        sure = [n for n, clear in found if clear] or [n for n, _ in found]
        for n in set(sure):
            share.setdefault(n, []).append([code, 0 if sure.count(n) / len(sure) >= 0.95 else 1])
    land = Image.new("1", size)
    pen = ImageDraw.Draw(land)
    for name in ("ne_10m_land", "ne_10m_minor_islands"):
        for f in json.loads((RAW / "naturalearth" / f"{name}.geojson").read_text(encoding="utf8"))["features"]:
            g = f["geometry"]
            for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
                for i, r in enumerate(poly):
                    pen.polygon([((p[0] + 180) / step, (90 - p[1]) / step) for p in r], fill=0 if i else 1)
    land = np.asarray(land) & (zone > 0)
    # a zone without a town on the list, such as that of Easter Island, goes by its land
    codes, country = country_grid(0.1)
    dry = np.where(land[2::5, 2::5], country, 0)
    for n in range(1, len(zones) + 1):
        if n not in share:
            at = dry[zone[2::5, 2::5] == n]
            share[n] = [[codes[i], int((at == i).sum() < 0.95 * (dry == i).sum())] for i in np.unique(at[at > 0]) if codes[i] != "AQ"]
    held = [c for found in share.values() for c, _ in found]
    share = {n: [[c, int(part or held.count(c) > 1)] for c, part in found] for n, found in share.items()}
    rows, own = [], {}
    for n, (winter, summer, polys) in enumerate(zones, 1):
        found = sorted(share.get(n, []))
        for c, _ in found:
            own.setdefault(c, set()).add(n)
        rings = []
        for p in polys:
            for i, r in enumerate(p):
                small = abs(shp.area(r)) < 0.02
                if small and (i or len(polys) > 12):
                    continue
                kept = shp.simplify_ring(r, 0.03)
                if len(kept) >= 4:
                    rings.append(kept if (shp.area(kept) < 0) == (i == 0) else kept[::-1])  # holes run the other way
        big = max(rings, key=len)
        lon, lat = (big.min(0) + big.max(0)) / 2
        rows.append([round(float(lon), 2), round(float(lat), 2), winter / 60, summer / 60, [flat(r) for r in rings], found])
    rows.sort(key=lambda r: r[2])
    save_json("timezones", {"cols": ["lon", "lat", "zone", "summer", "area", "countries"], "rows": rows})

    lon = ((np.arange(size[0]) + 0.5) * step - 180).astype(np.float32)
    edges = [-1000] + [v + 5 for v in CLOCK_VALUES[:-1]] + [1000]
    colors = bl.palette("sunclock", CLOCK_VALUES)
    weight = np.cos(np.radians(90 - (np.arange(1800) + 0.5) * 0.1))
    for ident, which in (("sunclock", 0), ("sunclocksummer", 1)):
        of = np.array([0] + [z[which] for z in zones], np.float32)
        ahead = of[zone] - lon * 4  # the Sun takes four minutes for a degree
        ahead = (ahead + 720) % 1440 - 720  # across the date line the day differs, the hour does not
        grid = bl.levels_of(np.where(land, ahead, np.nan), edges).astype(np.uint8)
        print(ident, "from", float(ahead[land].min()), "to", float(ahead[land].max()))
        class_picture(ident, "tzbb", grid, -180.0, 90.0, step, colors, "minutes the clock is ahead of the Sun")
        bl.meta[ident]["values"] = CLOCK_VALUES
        some, inside, countries = ahead[2::5, 2::5], zone[2::5, 2::5], {}
        for i, code in enumerate(codes):
            if not i or code == "AQ":
                continue
            r, c = np.nonzero(country == i)
            if code in own:
                good = np.isin(inside[r, c], list(own[code]))
                r, c = r[good], c[good]
            if len(r):
                v = some[r, c]
                countries[code] = [round(float(np.average(v, weights=weight[r]))), round(float(v.min())), round(float(v.max()))]
        bl.meta[ident]["countries"] = countries
    nc.finish("tzbb", {})


CLOCK_YEAR = 2027  # the rules that hold after the changes of 2026 (Canada, Cuba)


# ── Livestock ───────────────────────────────────────────────────────────────

ANIMALS = [("cattle", "CTL", 1), ("buffaloes", "BFL", 1), ("pigs", "PGS", 1), ("sheep", "SHP", 1), ("goats", "GTS", 1), ("chickens", "CHK", 20)]
HERD_EDGES = [0.5, 1, 2, 5, 10, 20, 40, 70, 100, 150, 250, 500, 100000]
HERD_VALUES = [0.75, 1.5, 3.5, 7.5, 15, 30, 55, 85, 125, 200, 350, 600]
bl.RAMPS["herd"] = ("log", [(0.7, "#2b2f3f"), (3, "#4a4470"), (10, "#7c4a8c"), (30, "#b9527f"), (80, "#e8735f"), (180, "#f7ae58"), (600, "#fff3b8")])


def livestock():
    step = 1 / 12
    codes, land = country_grid(step)
    cell = (step * 111.32) ** 2 * np.cos(np.radians(90 - (np.arange(2160) + 0.5) * step))[:, None]
    colors = bl.palette("herd", HERD_VALUES)
    for name, code, scale in ANIMALS:
        with Image.open(RAW / "glw" / f"{code}.tif") as im:  # packed in a way only Pillow reads
            heads = np.array(im)
        if heads.shape != land.shape:
            raise ValueError(f"unexpected layout of {code}")
        heads = np.where(np.isfinite(heads) & (heads > 0), heads, 0).astype(np.float32)  # animals per km2
        edges = [e * scale for e in HERD_EDGES]
        ident = f"herd{name}"
        levels = lambda v, e=edges: bl.levels_of(np.where(v < e[0], np.nan, v), e)
        nc.write(ident, levels(bl.from_latlon(heads, 3600)), "animals per km2", [v * scale for v in HERD_VALUES], colors)
        by_country = np.bincount(land.ravel(), (heads * cell).ravel(), len(codes))
        bl.meta[ident]["countries"] = {c: round(float(by_country[i] / 1000), 1) for i, c in enumerate(codes) if i and c not in nc.TOO_SMALL and by_country[i] >= 100}
        bs.cut(ident, bs.of_grid(lambda z, a=heads: (a, step), -180.0, 90.0, levels), colors, levels=(3,))
        print(f"[worldshift] {name}: {(heads * cell).sum() / 1e6:,.0f} million, {len(bl.meta[ident]['countries'])} countries")
    nc.finish("glw", {})


# ── Permafrost ──────────────────────────────────────────────────────────────

FROZEN = ["#6a4fd6", "#3f8fe8", "#5fd0dd", "#d9f3e4"]  # over 90% of the ground frozen, 50 to 90, 10 to 50, under 10
A, F = 6378137.0, 1 / 298.257223563
E2 = F * (2 - F)
E = math.sqrt(E2)
_t = lambda lat: np.tan(np.pi / 4 - lat / 2) / ((1 - E * np.sin(lat)) / (1 + E * np.sin(lat))) ** (E / 2)
_m = lambda lat: np.cos(lat) / np.sqrt(1 - E2 * np.sin(lat) ** 2)


def polar(sign):
    """Polar stereographic, true at 71 degrees (EPSG:3995 in the north, EPSG:3031 in the south)."""
    k = A * _m(math.radians(71)) / _t(math.radians(71))
    return lambda lon, lat: (k * _t(sign * lat) * np.sin(lon), -sign * k * _t(sign * lat) * np.cos(lon))


def conic(lon0, first, second, lat0):
    """Lambert's conformal conic with two standard parallels."""
    a, b, c = (math.radians(v) for v in (first, second, lat0))
    n = (math.log(_m(a)) - math.log(_m(b))) / (math.log(_t(a)) - math.log(_t(b)))
    f = _m(a) / (n * _t(a) ** n)
    r0 = A * f * _t(c) ** n
    return lambda lon, lat: (A * f * _t(lat) ** n * np.sin(n * (lon - math.radians(lon0))), r0 - A * f * _t(lat) ** n * np.cos(n * (lon - math.radians(lon0))))


def utm_south(lon0):
    """Universal Transverse Mercator, south of the equator."""
    ep = E2 / (1 - E2)

    def to(lon, lat):
        n = A / np.sqrt(1 - E2 * np.sin(lat) ** 2)
        t, c, a = np.tan(lat) ** 2, ep * np.cos(lat) ** 2, (lon - math.radians(lon0)) * np.cos(lat)
        m = A * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * lat - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * np.sin(2 * lat)
                 + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * np.sin(4 * lat) - 35 * E2 ** 3 / 3072 * np.sin(6 * lat))
        x = 0.9996 * n * (a + (1 - t + c) * a ** 3 / 6 + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep) * a ** 5 / 120) + 500000
        y = 0.9996 * (m + n * np.tan(lat) * (a ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * a ** 4 / 24)) + 10000000
        return x, y
    return to


# file, its projection, and the box it is read for: west, east, south, north
FROST_PARTS = [("NH", polar(1), (-180, 180, 24, 84)), ("ANT", polar(-1), (-180, 180, -62, -45)), ("AND", conic(-60, -5, -42, -32), (-82, -60, -56, 13)),
               ("AFR", conic(25, 20, -23, 0), (28, 42, -5, 15)), ("NZ", utm_south(171), (165, 179, -48, -34))]


def frost_share(name):
    """The share of each square of a kilometre that is frozen, in percent (0 = none, 255 = nothing said), and where the file starts."""
    import tifffile
    with zipfile.ZipFile(RAW / "permafrost" / f"{name}.zip") as z:
        inner = next(n for n in z.namelist() if n.endswith(".tif"))
        held = RAW / "permafrost" / "unpacked.tif"
        with z.open(inner) as f, open(held, "wb") as g:
            shutil.copyfileobj(f, g, 1 << 24)
    percent = lambda v: np.where(np.isfinite(v) & (v >= 0) & (v <= 1), np.ceil(np.clip(np.nan_to_num(v, nan=0, posinf=0, neginf=0), 0, 1) * 100), 255).astype(np.uint8)
    try:
        with tifffile.TiffFile(held) as tf:
            page = tf.pages[0]
            scale, tie = page.tags["ModelPixelScaleTag"].value[0], page.tags["ModelTiepointTag"].value
            if page.compression == 1:
                out = np.full(page.shape, 255, np.uint8)
                for data, (_, _, y, x, _), shape in page.segments():
                    if data is not None:
                        part = out[y:y + shape[1], x:x + shape[2]]
                        part[:] = percent(data[0, :part.shape[0], :part.shape[1], 0])
                return out, tie[3], tie[4], scale
        with Image.open(held) as im:
            return percent(np.array(im)), tie[3], tie[4], scale
    finally:
        held.unlink()


def permafrost():
    step = 0.02
    grid = np.zeros((9000, 18000), np.uint8)
    lons, lats = (np.arange(18000) + 0.5) * step - 180, 90 - (np.arange(9000) + 0.5) * step
    for name, to, (west, east, south, north) in FROST_PARTS:
        share, x0, y0, size = frost_share(name)
        cols = np.flatnonzero((lons > west) & (lons < east))
        for r in np.flatnonzero((lats > south) & (lats < north)):
            x, y = to(np.radians(lons[cols]), np.full(len(cols), math.radians(lats[r])))
            c, k = np.floor((x - x0) / size).astype(int), np.floor((y0 - y) / size).astype(int)
            ok = (c >= 0) & (c < share.shape[1]) & (k >= 0) & (k < share.shape[0])
            v = share[k[ok], c[ok]]
            grid[r, cols[ok]] = np.maximum(grid[r, cols[ok]], np.where(v == 255, 0, v))
        print(name, share.shape, "squares with some:", int(((share > 0) & (share < 255)).sum()), "km2 frozen, in thousands:", round(float(share[share < 255].sum() / 100 * (size / 1000) ** 2 / 1000)))
    kinds = np.select([grid > 90, grid > 50, grid > 10, grid > 0], [1, 2, 3, 4], 0).astype(np.uint8)
    class_picture("permafrost", "permafrost", kinds, -180.0, 90.0, step, hexes(FROZEN), "share of the ground that is frozen")
    # each class as a share of the land of a country, and the frozen ground itself in thousands of km2
    codes, land = country_grid(0.1)
    cell = (0.1 * 111.32) ** 2 * np.cos(np.radians(90 - (np.arange(1800) + 0.5) * 0.1))[:, None]
    small = np.stack([(kinds == k).reshape(1800, 5, 3600, 5).mean((1, 3)) for k in range(1, 5)])
    frozen = grid.reshape(1800, 5, 3600, 5).mean((1, 3)) / 100
    whole = np.bincount(land.ravel(), np.broadcast_to(cell, land.shape).ravel(), len(codes))
    table = np.stack([np.bincount(land.ravel(), (s * cell).ravel(), len(codes)) for s in small], 1)
    ground = np.bincount(land.ravel(), (frozen * cell).ravel(), len(codes))
    bl.meta["permafrost"]["countries"] = {code: [*(round(float(100 * v / whole[i]), 2) for v in table[i]), round(float(ground[i] / 1000), 1)]
                                          for i, code in enumerate(codes) if i and code not in nc.TOO_SMALL and table[i].sum() >= 100}
    nc.finish("permafrost", {})
    print({k: v for k, v in sorted(bl.meta["permafrost"]["countries"].items(), key=lambda p: -p[1][4])[:12]})


if __name__ == "__main__":
    {"tides": tides, "ecoregions": ecoregions, "mining": mining, "ships": ships, "solar": solar, "windfetch": windfetch, "wind": wind, "water": water, "crops": crops, "landcover": landcover, "forestage": forestage, "soils": soils, "currents": currents, "malaria": malaria, "healthaccess": healthaccess, "hospitals": hospitals, "gaia": gaia, "seafloor": seafloor, "waterchange": waterchange, "remoteness": remoteness, "groundwater": groundwater, "clocks": clocks, "livestock": livestock, "permafrost": permafrost}[sys.argv[1]](*sys.argv[2:])
