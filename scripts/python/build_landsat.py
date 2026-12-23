"""Places whose water changed, as Landsat saw them every few years (/maps/waterchange).

The pictures are made by Microsoft's Planetary Computer from the scenes of the USGS (Landsat Collection 2, public domain): the least
cloudy ones of the dry months of a year, in natural colours.
    python build_landsat.py <raw folder> <out folder>            all places, by way of <raw folder>/<id>-<year>.png
    python build_landsat.py <raw folder> <out folder> aral,mead  only these
"""
import io
import json
import math
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageEnhance, ImageStat

API = "https://planetarycomputer.microsoft.com/api/data/v1"
LOOK = ("collection=landsat-c2-l2&assets=red&assets=green&assets=blue&nodata=0"
        "&color_formula=gamma%20RGB%202.7,%20saturation%201.5,%20sigmoidal%20RGB%2015%200.55")
W, H = 960, 640
FIVE = [1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025]
# id: (longitude, latitude, degrees of longitude across, first and last month, years)
PLACES = {
    "aral": (59.9, 45.0, 6.4, (6, 9), FIVE),
    "urmia": (45.4, 37.7, 2.5, (7, 9), FIVE),
    "poopo": (-67.05, -18.75, 1.6, (6, 10), FIVE),
    "deadsea": (35.47, 31.25, 0.95, (5, 9), FIVE),
    "saltlake": (-112.45, 41.2, 2.3, (7, 9), [*FIVE[:-1], 2024]),
    "mead": (-114.45, 36.25, 1.1, (5, 9), FIVE),
    "aculeo": (-70.92, -33.84, 0.2, (11, 12), FIVE),
    "toshka": (30.65, 23.2, 1.9, (1, 12), FIVE),
    "gerd": (35.15, 10.95, 1.2, (10, 12), [2000, 2010, 2015, 2019, 2020, 2021, 2022, 2023, 2024]),
    "siling": (88.95, 31.8, 1.7, (8, 10), [y for y in FIVE if y not in (1985, 2000)]),
    "serra": (-48.35, -14.0, 1.35, (6, 9), FIVE),
    "ataturk": (38.6, 37.55, 1.5, (6, 9), FIVE),
    "dubai": (55.1, 25.1, 0.55, (1, 12), [y for y in FIVE if y != 2005]),
    "caofeidian": (118.5, 39.03, 0.8, (3, 11), FIVE),
    "hamoun": (61.3, 31.2, 1.9, (3, 6), [1985, 1990, 1995, 2000, 2010, 2015, 2020, 2025]),
    "marshes": (47.2, 31.0, 2.0, (3, 6), [1985, 1990, 1995, 2000, 2015, 2020, 2025]),
    "razazah": (43.7, 32.7, 1.1, (5, 9), FIVE),
    "caspian": (52.8, 45.5, 3.0, (6, 9), FIVE),
    "karabogaz": (53.4, 41.35, 3.0, (5, 9), [1985, 1990, 1995, 2000, 2010, 2015, 2020, 2025]),
    "kakhovka": (34.1, 47.25, 2.2, (6, 9), [1990, 1995, 2000, 2010, 2015, 2020, 2025]),
    "devils": (-98.9, 48.05, 1.1, (5, 9), FIVE),
    "burdur": (30.18, 37.74, 0.55, (6, 10), FIVE),
    "ilisu": (41.6, 37.65, 1.0, (4, 9), [1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025]),
    "incheon": (126.5, 37.43, 0.5, (3, 11), [1985, 2000, 2005, 2010, 2015, 2020, 2025]),
    "maasvlakte": (4.05, 51.95, 0.25, (4, 9), [1985, 1990, 1995, 2005, 2010, 2015, 2020, 2025]),
    "yellowriver": (119.1, 37.7, 0.8, (3, 11), FIVE),
}


def ask(url, data=None):
    for n in range(6):
        try:
            req = urllib.request.Request(url, json.dumps(data).encode() if data else None, {"content-type": "application/json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (204, 404):
                return b""
            if n == 5:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if n == 5:
                raise
        time.sleep(2 ** n)


def picture(lon, lat, wide, months, year, slack=0):
    """The picture of a place in a year, or None where no clear scene was taken."""
    world = W * 360 / wide  # pixels round the Earth
    z = min(12, math.ceil(math.log2(world / 256) - 0.35))
    k = 256 * 2 ** z / world  # pixels of the tiles to one of the picture
    cx = (lon + 180) / 360 * 256 * 2 ** z
    cy = (1 - math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi) / 2 * 256 * 2 ** z
    x0, y0, x1, y1 = cx - W * k / 2, cy - H * k / 2, cx + W * k / 2, cy + H * k / 2
    up = lambda y: math.degrees(2 * math.atan(math.exp(math.pi * (1 - 2 * y / (256 * 2 ** z)))) - math.pi / 2)
    box = [x0 / (256 * 2 ** z) * 360 - 180, up(y1), x1 / (256 * 2 ** z) * 360 - 180, up(y0)]
    when = [{"op": ">=", "args": [{"property": "datetime"}, f"{year - slack}-{months[0]:02d}-01T00:00:00Z"]},
            {"op": "<=", "args": [{"property": "datetime"}, f"{year + slack}-{months[1]:02d}-28T23:59:59Z"]}]
    few = [{"op": "<=", "args": [{"property": "eo:cloud_cover"}, 20]}]
    # Landsat 7 is too bright over deserts, and lost a mirror in 2003: its later scenes have black stripes
    whole = [{"op": "<>", "args": [{"property": "platform"}, "landsat-7"]}]
    found = json.loads(ask(API + "/mosaic/register", {
        "collections": ["landsat-c2-l2"], "bbox": box, "filter-lang": "cql2-json",
        "filter": {"op": "and", "args": [*when, *few, *whole]}, "sortby": [{"field": "eo:cloud_cover", "direction": "asc"}]}))
    sid = found.get("searchid") or found["id"]
    tiles = [(x, y) for x in range(int(x0 // 256), int(x1 // 256) + 1) for y in range(int(y0 // 256), int(y1 // 256) + 1)]
    sheet = Image.new("RGBA", (math.ceil(x1 - x0), math.ceil(y1 - y0)))

    def one(at):
        return at, ask(f"{API}/mosaic/{sid}/tiles/WebMercatorQuad/{z}/{at[0]}/{at[1]}?{LOOK}")

    with ThreadPoolExecutor(6) as pool:
        for (x, y), data in pool.map(one, tiles):
            if data:
                part = Image.open(io.BytesIO(data)).convert("RGBA")
                sheet.paste(part, (round(x * 256 - x0), round(y * 256 - y0)))
    empty = 1 - ImageStat.Stat(sheet.getchannel("A")).mean[0] / 255
    return sheet.resize((W, H), Image.LANCZOS), empty


def make(job):
    folder, name, year = job
    lon, lat, wide, months, _ = PLACES[name]
    file = folder / f"{name}-{year}.png"
    if not file.exists():
        best = None
        for slack in (0, 1, 2):  # a year without a clear scene takes those beside it
            pic, empty = picture(lon, lat, wide, months, year, slack)
            if best is None or empty < best[1] - 0.004:
                best = (pic, empty, slack)
            if empty < 0.004:
                break
        flat = Image.new("RGB", (W, H), "#141a22")
        flat.paste(best[0], mask=best[0].getchannel("A"))
        flat.save(file)
        print(f"{name} {year}: within {best[2]} years, {best[1]:.1%} empty", flush=True)


def finish(raw, out, name):
    """The pictures of a place with their contrast spread, all alike, so that forests are not black, and saved for the site."""
    pics = {y: Image.open(raw / f"{name}-{y}.png") for y in PLACES[name][4]}
    count = [sum(v) for v in zip(*(p.convert("L").histogram() for p in pics.values()))]
    all_, run, at = sum(count), 0, []
    for i, n in enumerate(count):
        run += n
        for k, part in enumerate((0.004, 0.5, 0.985)):
            if len(at) == k and run >= part * all_:
                at.append(i)
    low, mid, high = at
    high = max(high, low + 60)
    spread = lambda i: min(1, max(0, (i - low) / (high - low))) * 0.88 + 0.06
    power = max(0.6, min(1.1, math.log(0.44) / math.log(spread(mid))))
    table = [round(255 * spread(i) ** power) for i in range(256)] * 3
    for y, p in pics.items():
        ImageEnhance.Color(p.point(table)).enhance(0.82).save(out / f"{name}-{y}.webp", "WEBP", quality=72, method=6)


if __name__ == "__main__":
    raw, out = Path(sys.argv[1]), Path(sys.argv[2])
    raw.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    names = sys.argv[3].split(",") if len(sys.argv) > 3 else list(PLACES)
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(make, [(raw, n, y) for n in names for y in PLACES[n][4]]))
    for n in names:
        finish(raw, out, n)
