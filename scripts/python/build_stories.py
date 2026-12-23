"""The data behind the maps that move (src/js/moving): fields of wind and water, seasons of storms, shadows
of eclipses, the depth of the sea, the tide, journeys and long counts. Each command reads what fetch.mjs downloaded
into data/raw and writes a light file into data/raw/layers/out.

  flow        NOAA drifter climatology -> flow-sea.json; NCEP/NCAR reanalysis -> flow-wind.json (twelve months)
  seasons     IBTrACS -> seasons.json (the years there are) and seasons/YEAR.json (every storm, hour by hour)
  shadows     NASA's polynomial Besselian elements -> shadows.json
  depth       ETOPO 2022 -> seadepth.json (half a degree)
  aurora      GFZ's Kp index since 1932 and the IGRF field model -> kp.json (needs scipy for nothing: numpy alone)
  migration   UN International Migrant Stock 2024 -> migration.json and migration/COUNTRY.json
  cities      UN World Urbanization Prospects 2025 -> citygrowth.json
  nuclear     Wikidata's nuclear explosions -> nucleartests.json
  journeys    open tracking studies of the Movebank Data Repository -> journeys.json

The tides are in build_world.py (tides), with the other pictures.

Usage: python -I scripts/python/build_stories.py NAME...   (requires numpy and Pillow)
"""
import base64
import collections
import csv
import datetime as dt
import gzip
import io
import json
import math
import pathlib
import re
import sys

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
OUT = RAW / "layers" / "out"
RAD = math.pi / 180


def save(name, data):
    path = OUT / f"{name}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf8")
    print(f"[worldshift] {name}.json: {path.stat().st_size / 1024:,.0f} KB")


def pack(a, dtype):
    """Numbers as text: the bytes of the grid, row by row from the north, in base 64."""
    return base64.b64encode(np.ascontiguousarray(a).astype(dtype).tobytes()).decode("ascii")


def world_ids():
    """The ISO codes of the countries of the site, by three letters and by the UN's number."""
    entities = json.loads((RAW.parent / "processed" / "entities.json").read_text(encoding="utf8"))
    return {e["iso3"]: e["id"] for e in entities}


# ── Wind and water ──────────────────────────────────────────────────────────

def bilinear(grid, lat, lon, lats, lons):
    """A grid (lat rising, lon rising and going round) read at the places of another one; gaps stay gaps."""
    step = lons[1] - lons[0]
    fx = (lon - lons[0]) / step
    c = np.floor(fx).astype(int)
    tx = fx - c
    r = np.clip(np.searchsorted(lats, lat) - 1, 0, len(lats) - 2)
    ty = np.clip((lat - lats[r]) / (lats[r + 1] - lats[r]), 0, 1)
    n = len(lons)
    out = 0
    for rr, wy in ((r, 1 - ty), (r + 1, ty)):
        for cc, wx in ((c % n, 1 - tx), ((c + 1) % n, tx)):
            out = out + grid[np.ix_(rr, cc)] * wy[:, None] * wx[None, :]
    return out


def flow():
    # the sea: means of the quarter degrees that were measured, in squares of a degree
    table = np.genfromtxt(RAW / "currents" / "annual.csv", delimiter=",", skip_header=2, dtype=np.float32)
    good = np.isfinite(table[:, 2]) & np.isfinite(table[:, 3])
    t = table[good]
    i, j = np.floor(90 - t[:, 1]).astype(int), np.floor(t[:, 0] + 180).astype(int) % 360
    n = np.zeros((180, 360))
    u, v = np.zeros((180, 360)), np.zeros((180, 360))
    np.add.at(n, (i, j), 1)
    np.add.at(u, (i, j), t[:, 2])
    np.add.at(v, (i, j), t[:, 3])
    wet = n >= 3
    u, v = np.where(wet, u / np.maximum(n, 1), 0), np.where(wet, v / np.maximum(n, 1), 0)
    if wet.sum() < 32000:
        raise ValueError(f"only {wet.sum()} squares of sea")
    k = 100  # one step is a centimetre a second; −128 marks the land
    both = np.stack([np.where(wet, np.clip(np.round(u * k), -127, 127), -128), np.where(wet, np.clip(np.round(v * k), -127, 127), -128)])
    save("flow-sea", {"w": 360, "h": 180, "lat0": 89.5, "lon0": -179.5, "step": 1, "unit": 1 / k, "frames": [pack(both, np.int8)]})

    import h5py
    parts = {}
    for name in ("u", "v"):
        with h5py.File(RAW / "ncep" / f"{name}wnd.nc") as f:
            parts[name] = f[f"{name}wnd"][:].astype(float)
            lats, lons = f["lat"][:], f["lon"][:]
    lat, lon = np.linspace(90, -90, 49), np.arange(96) * 3.75 - 180
    k = 8  # one step is an eighth of a metre a second
    frames = []
    for m in range(12):
        both = np.stack([bilinear(parts[c][m][::-1], lat, lon, lats[::-1], lons) for c in "uv"])
        frames.append(pack(np.clip(np.round(both * k), -127, 127), np.int8))
    if len(frames) != 12 or not 5 < np.abs(parts["u"]).max() < 30:
        raise ValueError("the wind reads wrong")
    save("flow-wind", {"w": 96, "h": 49, "lat0": 90, "lon0": -180, "step": 3.75, "unit": 1 / k, "frames": frames})


# ── Tropical storms, season by season ───────────────────────────────────────

def seasons():
    epoch = lambda y: dt.datetime(y, 1, 1)
    storms = {}
    with open(RAW / "hazards" / "ibtracs.csv", encoding="utf8", newline="") as f:
        rows = csv.reader(f)
        head = {k: i for i, k in enumerate(next(rows))}
        next(rows)
        for r in rows:
            # the storms of the last two seasons are provisional; a spur is a second track of the same storm
            if r[head["TRACK_TYPE"]] not in ("main", "PROVISIONAL", "US-PROVISIONAL") or r[head["ISO_TIME"]][11:13] not in ("00", "06", "12", "18") or r[head["ISO_TIME"]][14:16] != "00":
                continue
            s = storms.setdefault(r[head["SID"]], {"basin": r[head["BASIN"]], "name": r[head["NAME"]], "pts": []})
            w = r[head["USA_WIND"]].strip() or r[head["WMO_WIND"]].strip()
            s["pts"].append((dt.datetime.strptime(r[head["ISO_TIME"]], "%Y-%m-%d %H:%M:%S"), float(r[head["LON"]]), float(r[head["LAT"]]), float(w) if w else 0))
    by = collections.defaultdict(list)
    for s in storms.values():
        s["pts"].sort()
        if len(s["pts"]) < 4 or max(p[3] for p in s["pts"]) < 34:  # a storm that never reached the strength that gives it a name
            continue
        year = s["pts"][0][0].year
        flat = []
        for t, lon, lat, wind in s["pts"]:
            flat += [round((t - epoch(year)).total_seconds() / 21600), round((lon + 180) % 360 - 180, 1), round(lat, 1), round(wind)]
        by[year].append([s["name"].title() if s["name"] not in ("NOT_NAMED", "UNNAMED") else "", s["basin"], flat])
    years = sorted(y for y in by if y >= 1980)
    if len(years) < 45 or not 60 < len(by[2005]) < 140:
        raise ValueError(f"{len(years)} seasons, {len(by[2005])} storms in 2005")
    for y in years:
        by[y].sort(key=lambda s: s[2][0])
        # the time of each point is told from the one before: most are one step of six hours
        save(f"seasons/{y}", {"year": y, "storms": by[y]})
    save("seasons", {"years": years, "counts": [len(by[y]) for y in years]})


# ── The shadow of the Moon ──────────────────────────────────────────────────

def shadows():
    rows = []
    for file in sorted((RAW / "eclipses" / "elements").glob("SE*.html")):
        text = re.sub(r"<[^>]*>", "", file.read_text(encoding="latin1"))
        part = text[text.index("Polynomial Besselian Elements"):]
        t0 = float(re.search(r"t0 =\s*([\d.]+)\s*TDT", part).group(1))
        dT = float(re.search(r"&Delta;T =\s*([\d.]+)", text).group(1))
        terms = {}
        for line in part.split("\n"):
            m = re.match(r"\s+([0-3])((?:\s+-?\d+\.\d+){2,6})\s*$", line)
            if m:
                terms[int(m.group(1))] = [float(x) for x in m.group(2).split()]
        f1, f2 = (float(x) for x in re.search(r"Tan &#402;1 = ([\d.]+)\s+Tan &#402;2 = ([\d.]+)", part).groups())
        x, y, d, l1, l2, mu = ([terms[n][c] for n in range(4) if n in terms and c < len(terms[n])] for c in range(6))
        y4, mon, day = re.match(r"SE(\d{4})([A-Z][a-z]{2})(\d{2})", file.name).groups()
        month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split().index(mon) + 1
        rows.append([f"{y4}-{month:02d}-{day}", t0, dT, x, y, d, l1, l2, mu, f1, f2])
    if len(rows) < 140 or any(len(r[3]) != 4 or len(r[8]) < 2 for r in rows):
        raise ValueError(f"{len(rows)} eclipses read")
    rows.sort()
    save("shadows", {"cols": ["date", "t0", "dT", "x", "y", "d", "l1", "l2", "mu", "f1", "f2"], "rows": rows})


# ── The depth of the sea ────────────────────────────────────────────────────

def depth():
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    side = 60  # squares of half a minute in half a degree
    im = Image.open(RAW / "etopo" / "surface30s.tif")
    w, h = im.width // side, im.height // side
    out = np.zeros((h, w))
    for r in range(h):
        a = np.asarray(im.crop((0, r * side, im.width, (r + 1) * side)), dtype=np.float32).reshape(side, w, side).transpose(1, 0, 2).reshape(w, -1)
        sea = a < 0
        share = sea.mean(1)
        # a tsunami runs as the square root of the depth: that is what is averaged. A strait counts as sea where a seventh is water
        root = np.where(sea, np.sqrt(np.maximum(-a, 0)), 0).sum(1) / np.maximum(sea.sum(1), 1)
        out[r] = np.where(share > 0.14, np.maximum(root, 2), 0)
    if not 0.6 < (out > 0).mean() < 0.75 or not 80 < out.max() < 105:
        raise ValueError(f"the sea covers {(out > 0).mean():.2f} of the grid, deepest {out.max() ** 2:.0f} m")
    save("seadepth", {"w": w, "h": h, "step": 0.5, "unit": 0.4, "grid": pack(np.where(out > 0, np.clip(np.round(out / 0.4), 1, 255), 0), np.uint8)})


# ── Magnetic storms since 1932 ──────────────────────────────────────────────

def igrf(year=2020):
    """The coefficients of the field model for a year, as tables g[n][m] and h[n][m]."""
    lines = [l.split() for l in (RAW / "kp" / "igrf14.txt").read_text().split("\n") if l and not l.startswith("#")]
    col = next(l for l in lines if l[0] == "g/h").index(f"{year}.0")
    g, h = np.zeros((14, 14)), np.zeros((14, 14))
    for l in lines:
        if l[0] in "gh" and len(l) > 20 and l[0] != "g/h":
            (g if l[0] == "g" else h)[int(l[1]), int(l[2])] = float(l[col])
    return g, h


def field(p, g, h):
    """The magnetic field (x, y, z) at places p (x, y, z in Earth radii)."""
    r = np.linalg.norm(p, axis=1)
    ct = p[:, 2] / r
    st = np.maximum(np.sqrt(1 - ct ** 2), 1e-9)
    ph = np.arctan2(p[:, 1], p[:, 0])
    P, D = {(0, 0): np.ones_like(r)}, {(0, 0): np.zeros_like(r)}
    br, bt, bp = np.zeros_like(r), np.zeros_like(r), np.zeros_like(r)
    for n in range(1, 14):
        for m in range(n + 1):
            if m == n:
                k = 1 if n == 1 else math.sqrt((2 * n - 1) / (2 * n))
                P[n, m] = k * st * P[n - 1, n - 1]
                D[n, m] = k * (ct * P[n - 1, n - 1] + st * D[n - 1, n - 1])
            else:
                a = (2 * n - 1) / math.sqrt(n * n - m * m)
                b = math.sqrt(((n - 1) ** 2 - m * m) / (n * n - m * m)) if n - 2 >= m else 0
                P[n, m] = a * ct * P[n - 1, m] - (b * P[n - 2, m] if b else 0)
                D[n, m] = a * (ct * D[n - 1, m] - st * P[n - 1, m]) - (b * D[n - 2, m] if b else 0)
            c, s = np.cos(m * ph), np.sin(m * ph)
            f = r ** -(n + 2.0)
            t = g[n, m] * c + h[n, m] * s
            br += (n + 1) * f * t * P[n, m]
            bt -= f * t * D[n, m]
            bp -= f * m * (-g[n, m] * s + h[n, m] * c) * P[n, m] / st
    sp, cp = np.sin(ph), np.cos(ph)
    return np.stack([br * st * cp + bt * ct * cp - bp * sp, br * st * sp + bt * ct * sp + bp * cp, br * ct - bt * st], 1)


def aurora():
    # the magnetic latitude of each place: how high the line of the field that passes over it (110 km up) rises
    g, h = igrf()
    lat, lon = np.arange(88, -89, -4.0), np.arange(-180, 180, 5.0)
    la, lo = (a.ravel() * RAD for a in np.meshgrid(lat, lon, indexing="ij"))
    start = 1 + 110 / 6371.2
    p = np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], 1) * start
    up = np.sign((field(p, g, h) * p).sum(1))[:, None]
    top, live, q = np.full(len(p), start), np.arange(len(p)), p.copy()
    for _ in range(6000):
        if not len(live):
            break
        x = q[live]
        r = np.linalg.norm(x, axis=1)
        step = np.minimum(0.02 * r, 0.6)[:, None] * up[live]
        unit = lambda a: (lambda b: b / np.linalg.norm(b, axis=1)[:, None])(field(a, g, h))
        k1 = unit(x)
        k2 = unit(x + step * k1 / 2)
        q[live] = x + step * k2
        r2 = np.linalg.norm(q[live], axis=1)
        top[live] = np.maximum(top[live], r2)
        live = live[(r2 >= top[live] - 1e-9) & (r2 < 60)]
    magnetic = np.degrees(np.arccos(np.sqrt(np.minimum(1, start / top)))) * np.where(up[:, 0] > 0, -1, 1)
    grid = magnetic.reshape(len(lat), len(lon))
    # known places: Tromsø lies near 66.6 degrees north, Hobart near 54 south, Fairbanks near 65 north
    for name, y, x, want in (("Tromsø", 69.6, 19, 66.6), ("Hobart", -42.9, 147.3, -54), ("Fairbanks", 64.8, -147.7, 65.4)):
        got = grid[np.abs(lat - y).argmin(), np.abs(lon - x).argmin()]
        print(f"  {name}: {got:.1f} (about {want})")
        if abs(got - want) > 4:
            raise ValueError("the magnetic latitudes are off")
    days, first = [], None
    for line in (RAW / "kp" / "Kp_ap_since_1932.txt").read_text().split("\n"):
        if not line or line.startswith("#"):
            continue
        c = line.split()
        first = first or f"{c[0]}-{c[1]}-{c[2]}"
        kp = [float(x) for x in c[7:15]]
        top3 = max(kp)
        days.append("." if top3 < 0 else chr(65 + round(top3 * 3)))  # A is 0, then a letter for each third up to 9
    if first != "1932-01-01" or len(days) < 34600:
        raise ValueError(f"{len(days)} days from {first}")
    save("kp", {"from": first, "days": "".join(days), "magnetic": {"lat0": 88, "lon0": -180, "dlat": 4, "dlon": 5, "rows": [[round(float(v), 1) for v in r] for r in grid]}})


# ── People who live in another country ──────────────────────────────────────

def migration():
    three = world_ids()
    # the UN writes countries by their ISO number, which CLDR gives for each code
    known = json.loads((RAW / "cldr" / "cldr-core__supplemental__codeMappings.json").read_text(encoding="utf8"))["supplemental"]["codeMappings"]
    code = {int(v["_numeric"]): k for k, v in known.items() if "_numeric" in v and k in three.values()}
    pairs, totals, years = collections.defaultdict(dict), collections.defaultdict(dict), set()
    with open(RAW / "migration" / "destination-origin.csv", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            y, n = int(r["year"]), r["migrants"]
            if not n:
                continue
            years.add(y)
            a, b = int(r["origin_code"]), int(r["destination_code"])
            if a == 900 and b == 900:
                totals["world"][y] = int(float(n))
            elif a == 900 and b in code:
                totals[code[b], "in"][y] = int(float(n))
            elif b == 900 and a in code:
                totals[code[a], "out"][y] = int(float(n))
            elif a in code and b in code:
                pairs[code[a], code[b]][y] = int(float(n))
    years = sorted(years)
    if years[0] != 1990 or years[-1] != 2024 or len(pairs) < 8000 or totals["world"][2024] < 3e8:
        raise ValueError(f"years {years}, {len(pairs)} pairs")
    series = lambda d: [d.get(y, 0) for y in years]
    # for each country, those born in it and living elsewhere, and those living in it and born elsewhere
    lists = collections.defaultdict(lambda: {"out": [], "in": []})
    for (a, b), d in pairs.items():
        s = series(d)
        if max(s) < 50:
            continue
        lists[a]["out"].append([b, s])
        lists[b]["in"].append([a, s])
    for c, two in lists.items():
        for k in two:
            two[k] = sorted(two[k], key=lambda p: -p[1][-1])[:60]
        save(f"migration/{c}", two)
    big = set()
    for i in range(len(years)):
        big |= {k for k, _ in sorted(((k, series(d)[i]) for k, d in pairs.items()), key=lambda p: -p[1])[:150]}
    # the same people by the region they were born in and the one they live in (those who moved within one included)
    part = {e["id"]: e["subregion"] for e in json.loads((RAW.parent / "processed" / "entities.json").read_text(encoding="utf8"))}
    regions = collections.defaultdict(lambda: [0] * len(years))
    for (a, b), d in pairs.items():
        if a in part and b in part:
            to = regions[part[a], part[b]]
            for i, v in enumerate(series(d)):
                to[i] += v
    regions = sorted(([a, b, s] for (a, b), s in regions.items() if max(s) >= 20000), key=lambda r: -r[2][-1])
    save("migration", {"years": years, "regions": regions, "world": series(totals["world"]), "in": {c: series(d) for (c, k), d in ((k, d) for k, d in totals.items() if k != "world") if k == "in"},
                       "out": {c: series(d) for (c, k), d in ((k, d) for k, d in totals.items() if k != "world") if k == "out"}, "pairs": [[a, b, series(pairs[a, b])] for a, b in sorted(big)]})


# ── The growth of cities ────────────────────────────────────────────────────

def cities():
    three = world_ids()
    every = list(range(1975, 2051, 5))
    found = {}
    with gzip.open(next((RAW / "wup").glob("*Cities*.gz")), "rt", encoding="utf-8-sig", newline="") as f:
        rows = csv.reader(f)
        at = {k: i for i, k in enumerate(next(rows))}
        year, pop, city, iso, name, lat, lon = (at[k] for k in ("Year", "Pop", "City_Code", "ISO3_Code", "City_Name", "PWCent_Latitude", "PWCent_Longitude"))
        for r in rows:
            y = int(r[year])
            if y % 5 or not 1975 <= y <= 2050 or not r[pop] or r[iso] not in three:
                continue
            c = found.setdefault(r[city], {"iso": three[r[iso]], "name": r[name], "pop": {}, "at": {}})
            c["pop"][y] = float(r[pop])
            if r[lat]:
                c["at"][y] = (float(r[lon]), float(r[lat]))
    rows = []
    for c in found.values():
        p = [round(c["pop"].get(y, 0)) for y in every]
        if max(p) < 500 or not c["at"]:
            continue
        lon, lat = c["at"].get(2025) or c["at"][max(c["at"])]
        rows.append([round(lon, 2), round(lat, 2), c["name"], c["iso"], p])
    rows.sort(key=lambda r: -max(r[4]))
    if not 1200 < len(rows) < 1700:
        raise ValueError(f"{len(rows)} cities")
    save("citygrowth", {"years": every, "cols": ["lon", "lat", "name", "country", "pop"], "rows": rows})


# ── Nuclear explosions ──────────────────────────────────────────────────────

KIND = {"Q98607365": "air", "Q3780403": "air", "Q3058675": "ground", "Q4367188": "water"}
YIELD = {"Q4992853": 1, "Q3332822": 1000, "Q98391507": 0.001, "Q10380431": 1 / 4.184}
POWERS = [("Soviet", "SU"), ("Russia", "SU"), ("France", "FR"), ("China", "CN"), ("India", "IN"), ("Pakistan", "PK"), ("North Korea", "KP"), ("United States", "US"), ("United Kingdom", "GB")]


def nuclear():
    read = lambda n: [{k: v["value"] for k, v in b.items()} for b in json.loads((RAW / "nuclear" / n).read_text(encoding="utf8"))["results"]["bindings"]]
    last = lambda u: u.split("/")[-1]
    point = lambda s: tuple(float(x) for x in re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", s).groups())
    places = collections.defaultdict(list)
    for r in read("places.json"):
        places[last(r["i"])].append((r.get("locLabel", ""), point(r["co"]) if r.get("co") else None))
    items = {}
    for r in read("explosions.json"):
        x = items.setdefault(last(r["i"]), {"name": r["iLabel"], "kinds": set(), "days": set(), "by": set(), "at": None, "kt": []})
        x["kinds"].add(last(r.get("p31", "")))
        if r.get("d"):
            x["days"].add(r["d"][:10])
        x["by"].add(r.get("opLabel") or r.get("cLabel") or "")
        if r.get("co"):
            x["at"] = max(filter(None, (x["at"], point(r["co"]))), key=lambda c: (len(f"{c[0]}{c[1]}"), c))
        if r.get("y") and last(r.get("u", "")) in YIELD:
            x["kt"].append(float(r["y"]) * YIELD[last(r["u"])])
    rows, seen, dropped = [], set(), collections.Counter()
    # places Wikidata names without saying where they are to the right degree, or only as a country
    wide = {"United States", "Soviet Union", "Pacific Ocean", "Nevada", "Kazakhstan", "Russia", "New Mexico", "Colorado", "Alaska"}
    for q, x in items.items():
        if x["kinds"] & {"Q98391050", "Q3918409", "Q170584"}:
            dropped["series or plan"] += 1
            continue
        by = next((c for text, c in POWERS if any(text in b for b in x["by"])), None)
        if any("Israel" in b for b in x["by"]) or not by or not x["days"]:
            dropped["no power or date"] += 1
            continue
        # the United Kingdom's tests in Nevada were made with the United States: they count as British, as they are listed
        if any("United Kingdom" in b for b in x["by"]):
            by = "GB"
        day = min(x["days"])
        named = [p for p in places[q] if p[1] and p[0] not in wide] or [p for p in places[q] if p[1]]
        # of several places, the one given most finely, so that the order Wikidata answers in changes nothing
        named.sort(key=lambda p: (-len(f"{p[1][0]}{p[1][1]}"), p[1], p[0]))
        at = x["at"] or (named[0][1] if named else None)
        name = "" if re.fullmatch(r"Q\d+", x["name"]) else x["name"]
        if not at:
            dropped["no place"] += 1
            continue
        if name and (name, day) in seen:
            dropped["twice"] += 1
            continue
        seen.add((name, day))
        kind = next((KIND[k] for k in ("Q3780403", "Q98607365", "Q4367188", "Q3058675") if k in x["kinds"]), "")
        # a place recorded far from the explosion is another one of the same name
        site = next((n for n, p in named if km(at, p) < 400), "")
        kt = max(x["kt"]) if x["kt"] else None
        rows.append([round(at[0], 3), round(at[1], 3), day, int(day[:4]), by, None if kt is None else float(f"{kt:.3g}"), kind, name, "" if re.fullmatch(r"Q\d+", site) else site])
    rows.sort(key=lambda r: r[2])
    count = collections.Counter(r[4] for r in rows)
    print("  ", dict(count), dict(dropped))
    print("  ", rows[0], max(rows, key=lambda r: r[5] or 0))
    if not 1100 > count["US"] - 60 > 950 or not 650 < count["SU"] < 760 or count["KP"] != 6:
        raise ValueError("the counts of nuclear explosions are not what is known")
    save("nucleartests", {"cols": ["lon", "lat", "date", "year", "by", "kt", "kind", "name", "site"], "rows": rows})


# ── Journeys of animals ─────────────────────────────────────────────────────

# the studies, each with its animal: "only" where a study holds a second species too
STUDIES = ROOT / "scripts" / "data" / "journeys.json"


def km(a, b):
    c = math.sin(a[1] * RAD) * math.sin(b[1] * RAD) + math.cos(a[1] * RAD) * math.cos(b[1] * RAD) * math.cos((a[0] - b[0]) * RAD)
    return 6371 * math.acos(max(-1, min(1, c)))


def daily(fixes, light):
    """One place a day: the middle one of the day's fixes, without those no animal could have reached. Places worked out from the light
    of the day (geolocators) are good to a couple of hundred kilometres, so those are the middle ones of a week."""
    days = collections.defaultdict(list)
    for t, lon, lat in fixes:
        days[t].append((lon, lat))
    out = []
    for t in sorted(days):
        x0 = days[t][0][0]
        xs = sorted(((x - x0 + 180) % 360) - 180 + x0 for x, _ in days[t])
        out.append([t, xs[len(xs) // 2], sorted(y for _, y in days[t])[len(xs) // 2]])
    for i in range(1, len(out)):  # no jump at the date line
        out[i][1] = out[i - 1][1] + ((out[i][1] - out[i - 1][1] + 180) % 360) - 180
    half = 4 if light else 1
    mid = []
    for i, p in enumerate(out):
        near = [q for q in out[max(0, i - 6 * half):i + 6 * half + 1] if abs(q[0] - p[0]) <= half]
        mid.append([p[0], sorted(q[1] for q in near)[len(near) // 2], sorted(q[2] for q in near)[len(near) // 2]])
    keep = mid[:1]
    for p in mid[1:]:
        if km(keep[-1][1:], p[1:]) <= 1500 * (p[0] - keep[-1][0]) + 300:
            keep.append(p)
    return keep


def thin(path, most, eps=15):
    """The places a line needs to keep its shape and its pace, as few as asked for (Douglas-Peucker, in kilometres)."""
    def run(a, b, e, out):
        worst, at = 0, None
        for i in range(a + 1, b):
            f = (path[i][0] - path[a][0]) / (path[b][0] - path[a][0])
            d = km((path[a][1] + (path[b][1] - path[a][1]) * f, path[a][2] + (path[b][2] - path[a][2]) * f), path[i][1:])
            if d > worst:
                worst, at = d, i
        if at is not None and worst > e:
            run(a, at, e, out)
            out.append(at)
            run(at, b, e, out)
    while True:
        idx = [0]
        run(0, len(path) - 1, eps, idx)
        idx.append(len(path) - 1)
        if len(idx) <= most:
            return [path[i] for i in idx]
        eps *= 1.3


def journeys(each=5, most=90):
    """A year at most of the animals that went farthest in each study."""
    csv.field_size_limit(1 << 26)
    epoch = dt.date(1970, 1, 1)
    species, tracks, credit = [], [], []
    for study in json.loads(STUDIES.read_text(encoding="utf8")):
        key, name, kind = study["key"], study["name"], study["kind"]
        path = RAW / "movebank" / key / "data.csv"
        fixes, latin, light = collections.defaultdict(list), study.get("only"), False
        for r in csv.DictReader(path.open(encoding="utf8", errors="replace")):
            taxon = r["individual-taxon-canonical-name"]
            if r.get("visible") == "false" or not r["location-long"] or not r["location-lat"] or not taxon or (latin and taxon != latin):
                continue
            latin = taxon
            lon, lat = float(r["location-long"]), float(r["location-lat"])
            if (not lon and not lat) or abs(lat) > 88:
                continue
            light = light or r["sensor-type"] == "solar-geolocator"
            who = r.get("individual-local-identifier") or r["tag-local-identifier"]
            fixes[who].append(((dt.date.fromisoformat(r["timestamp"][:10]) - epoch).days, lon, lat))
        found = []
        for who, list_ in fixes.items():
            path_ = daily(list_, light)
            # the year in which it went farthest, with no gap of more than three months
            best = None
            for i in range(0, len(path_), 5):
                j = i
                while j + 1 < len(path_) and path_[j + 1][0] - path_[i][0] <= 364 and path_[j + 1][0] - path_[j][0] <= 95:
                    j += 1
                if j - i < 6:
                    continue
                part = thin(path_[i:j + 1], most)
                far = sum(km(a[1:], b[1:]) for a, b in zip(part, part[1:]))
                reach = max(km(part[0][1:], p[1:]) for p in part)
                if best is None or reach + far / 4 > best[0]:
                    best = (reach + far / 4, reach, far, part)
            if best:
                found.append((who, *best))
        found.sort(key=lambda f: -f[1])
        if not found:
            raise ValueError(f"no journey in {key}")
        at = len(species)
        species.append({"name": name, "latin": latin, "kind": kind, "study": len(credit), "tracked": len(fixes)})
        credit.append({k: study[k] for k in ("title", "url", "licence")})
        for who, _, reach, far, part in found[:each]:
            d0 = epoch + dt.timedelta(days=part[0][0])
            flat = []
            for t, lon, lat in part:
                flat += [t - part[0][0], round(((lon + 180) % 360) - 180, 1), round(lat, 1)]
            tracks.append([at, d0.year, (d0 - dt.date(d0.year, 1, 1)).days, round(far, -2), round(reach, -2), flat])
        print(f"   {name}: {len(fixes)} followed, {[(round(f[2]), round(f[3]), len(f[4]), f[4][-1][0] - f[4][0][0]) for f in found[:each]]}")
    save("journeys", {"species": species, "studies": credit, "tracks": tracks})


if __name__ == "__main__":
    known = {"flow": flow, "seasons": seasons, "shadows": shadows, "depth": depth, "aurora": aurora, "migration": migration, "cities": cities, "nuclear": nuclear, "journeys": journeys}
    if len(sys.argv) < 2 or any(n not in known for n in sys.argv[1:]):
        sys.exit(__doc__)
    for n in sys.argv[1:]:
        known[n]()
