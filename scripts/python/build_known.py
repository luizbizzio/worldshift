"""The world as it entered the written records of Europe, the Islamic world and China, for /map/knownworld:

  data/curated/known-world.json (voyages, books and maps with their years and the lands they described)
  and the outlines of Natural Earth (countries, and the regions of the largest ones)
         -> known-europe.webp, known-islam.webp, known-china.webp, known-all.webp (the three together: the
            first of any of them) and knownworld.json, with the source of each record

A pixel holds the number of the first record that has it (red + 256 x green; 1 = the first of the list,
65535 = land in none of them); 0 is far from land. The land is spread some pixels into the sea, as the site cuts the picture at the coast.
Web Mercator, 80 N to 56 S, like the pictures of build_layers.py.

Usage: python scripts/python/build_known.py   (requires Pillow, numpy and scipy)
"""
import json
import math
import re

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree

import build_layers as bl

RAW = bl.SRC.parent / "naturalearth"
CURATED = bl.SRC.parents[1] / "curated" / "known-world.json"
W = 2160
LON, LAT = bl.grid(W)
H = len(LAT)
KM = 6371.0
NONE = 65535  # land without a record
COAST = 150  # km from the sea when nothing else is said
NAMES = {"N. Cyprus": "CY", "Somaliland": "SO", "Siachen Glacier": "IN"}


def mercator(ring):
    a = np.array(ring, float)[:, :2]
    y = lambda lat: np.log(np.tan(math.pi / 4 + np.radians(np.clip(lat, -85, 85)) / 2))
    top, bottom = y(bl.LAT_N), y(bl.LAT_S)
    return [tuple(p) for p in np.c_[(a[:, 0] + 180) / 360 * W - 0.5, (top - y(a[:, 1])) / (top - bottom) * H - 0.5]]


def draw(file, code):
    """Number of the shape in each pixel (0 = none), and the code of each number."""
    out, codes = np.zeros((H, W), np.int16), [""]
    for f in json.loads((RAW / file).read_text(encoding="utf8"))["features"]:
        c, g = code(f["properties"]), f["geometry"]
        img = Image.new("1", (W, H))
        d = ImageDraw.Draw(img)
        for poly in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
            d.polygon(mercator(poly[0]), fill=1, outline=1)
            for hole in poly[1:]:
                d.polygon(mercator(hole), fill=0)
        if c not in codes:
            codes.append(c)
        out[np.array(img)] = codes.index(c)
    return out, codes


def points(lon, lat):
    lon, lat = np.radians(lon), np.radians(lat)
    return np.c_[np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)]


class World:
    def __init__(self):
        self.country, self.countries = draw("ne_50m_admin_0_countries.geojson", lambda p: NAMES.get(p["NAME"], p["ISO_A2_EH"]))
        self.region, self.regions = draw("ne_50m_admin_1_states_provinces.geojson", lambda p: p["iso_3166_2"])
        self.land = self.country > 0
        # regions are drawn a little differently from the countries: each pixel takes the closest of its own country
        for c in sorted({r[:2] for r in self.regions if r}):
            home = self.country == self.countries.index("RU" if c == "UA" else c)
            own = np.isin(self.region, [i for i, r in enumerate(self.regions) if r[:2] == c])
            if c == "UA":
                continue  # Crimea stays where the regions draw it
            crimea = np.isin(self.region, [i for i, r in enumerate(self.regions) if r[:2] == "UA"])
            near = ndimage.distance_transform_edt(~own, return_distances=False, return_indices=True)
            fill = home & ~crimea
            self.region[fill] = self.region[tuple(near)][fill]
        self.lon, self.lat = np.meshgrid(LON, LAT)
        self.at = np.flatnonzero(self.land)
        self.xyz = points(self.lon.flat[self.at], self.lat.flat[self.at])
        # the sea is what is joined to the ocean, so that lakes have no coast
        water, _ = ndimage.label(~self.land)
        sizes = np.bincount(water.ravel())
        sizes[0] = 0
        sea = water == sizes.argmax()
        edge = sea & ndimage.binary_dilation(self.land)
        self.coast = np.full((H, W), np.inf)
        self.coast.flat[self.at] = cKDTree(points(self.lon[edge], self.lat[edge])).query(self.xyz)[0] * KM
        # ruler-straight limits would look like borders: on the continents they wander by a degree or two
        big, _ = ndimage.label(self.land)
        size = np.bincount(big.ravel())
        size[0] = 0
        wide = size[big] > 4000
        rng = np.random.default_rng(1492)
        def noise(spread, height):
            n = ndimage.gaussian_filter(rng.standard_normal((H, W)), spread, mode=("nearest", "wrap"))
            return n / n.std() * height * wide
        self.x = self.lon + noise(14, 0.9) + noise(4, 0.25)
        self.y = self.lat + noise(14, 0.6) + noise(4, 0.2)
        self.stretch = np.exp(noise(12, 0.22) + noise(3, 0.06))  # of the distances to the coast and to a route
        self.weight = np.cos(np.radians(self.lat)) ** 2 * self.land

    def limits(self, mask, mods):
        for m in mods:
            k, v = m[0], float(m[1:] or COAST)
            mask = mask & {"c": lambda: self.coast * self.stretch <= v, "n": lambda: self.y >= v, "s": lambda: self.y <= v, "e": lambda: self.x >= v, "w": lambda: self.x <= v}[k]()
        return mask

    def area(self, code):
        if code in self.countries:
            return self.country == self.countries.index(code)
        if code in self.regions:
            return self.region == self.regions.index(code)
        if code in ("GP", "MQ", "RE", "YT", "GF", "AX", "IN-NC"):
            return np.zeros((H, W), bool)  # inside another shape or too small to draw
        raise ValueError(f"known world: unknown place {code}")

    def line(self, km, path):
        spots = np.array([[float(v) for v in p.split(",")] for p in path.split(";")])
        dense = np.vstack([np.linspace(a, b, 60) for a, b in zip(spots, spots[1:])])
        out = np.zeros((H, W), bool)
        out.flat[self.at] = cKDTree(points(dense[:, 0], dense[:, 1])).query(self.xyz)[0] * KM * self.stretch.flat[self.at] <= float(km)
        return out


def events(world, first, rows, sources):
    """[year, who, countries with new land, % of the land on record from then on, source, name in that source]"""
    n = len(world.countries)
    total = world.weight.sum()
    size = np.bincount(world.country.ravel(), weights=world.weight.ravel(), minlength=n)
    both = first.ravel().astype(np.int64) * n + world.country.ravel()
    table = np.bincount(both, weights=world.weight.ravel(), minlength=(len(rows) + 1) * n).reshape(-1, n)
    share, out = 0, []
    for r, here in zip(rows, table[1:]):
        share += here.sum() / total
        # the countries it adds, those with the most new land first; slivers along a border are left out
        order = [i for i in np.argsort(-here) if here[i] > 0 and (here[i] > 0.04 * size[i] or here[i] > 0.0004 * total)]
        if not order and here[1:].any():  # a small island or a stretch of coast still belongs to a country
            order = [int(np.argmax(here[1:])) + 1]
        if r["src"] not in sources:
            raise ValueError(f"known world: {r['year']} {r['who']} has no source")
        out.append([r["year"], r["who"], [world.countries[i] for i in order if world.countries[i] != "-99"], round(100 * share, 1), r["src"], r.get("find", "")])
    return out


def main():
    world = World()
    curated = json.loads(CURATED.read_text(encoding="utf8"))
    years, grids, rows_of, out = {}, {}, {}, {}
    regions = list(curated["views"])
    for view, rows in curated["views"].items():
        if [r["year"] for r in rows] != sorted(r["year"] for r in rows):
            raise ValueError(f"known world: the records of {view} are not in order")
        first, year = np.zeros((H, W), np.uint16), np.full((H, W), 9999)
        listed, total = [], world.weight.sum()
        for r in rows:
            found = np.zeros((H, W), bool)
            for token in r["where"].split():
                name, *mods = token.split(":")
                if name == "line":
                    found |= world.line(*mods)
                elif name == "as":
                    found |= world.limits(years[mods[0]] <= int(mods[1]), mods[2:])
                else:
                    codes = curated["groups"][name[1:]].split() if name[0] == "@" else [name]
                    for code in codes:
                        base, *own = code.split(":")
                        found |= world.limits(world.area(base), own + mods)
            new = found & world.land & (first == 0)
            if not new.any() and not re.search(r"\b(MU|IO|BB|BM|PW|SH|SC|TF|HM|NR|AU:w)", r["where"]):
                print(f"{view}: {r['year']} {r['who']} adds nothing")
            listed.append(r)
            first[new], year[new] = len(listed), r["year"]
        left = world.land & (first == 0)
        years[view] = year
        if view == "europe" and left.any():
            for name, grid, codes in (("region", world.region, world.regions), ("country", world.country, world.countries)):
                n = np.bincount(grid[left], minlength=len(codes))
                print("left", name, [(codes[i], int(n[i])) for i in np.argsort(-n) if n[i]][:40])
        grids[view], rows_of[view] = first, listed
        out[view] = {"events": events(world, first, listed, curated["sources"])}

    # the three together: the records of all in order of year, and each pixel goes to the first that has it
    merged = sorted(((r["year"], k, i, r) for k, v in enumerate(regions) for i, r in enumerate(rows_of[v])), key=lambda m: m[:3])
    first = np.full((H, W), NONE, np.uint16)
    for k, v in enumerate(regions):
        place = np.full(65536, NONE, np.uint16)
        for n, m in enumerate(merged):
            if m[1] == k:
                place[m[2] + 1] = n + 1
        first = np.minimum(first, np.where(grids[v] > 0, place[grids[v]], NONE))
    first[~world.land | (first == NONE)] = 0
    listed = events(world, first, [m[3] for m in merged], curated["sources"])
    # what another of the three already had is left out, and the numbers close up
    kept = [n for n, e in enumerate(listed) if e[2]]
    number = np.zeros(65536, np.uint16)
    number[[n + 1 for n in kept]] = np.arange(1, len(kept) + 1)
    pixels = np.bincount(first.ravel(), minlength=65536)
    for n in np.flatnonzero(pixels[1:len(listed) + 1]):  # a few pixels along a border go to the record before
        if not number[n + 1]:
            number[n + 1] = max(1, sum(k < n for k in kept))
    grids["all"] = number[first]
    out["all"] = {"events": [[*listed[n], merged[n][1]] for n in kept]}

    for view, first in grids.items():
        listed = out[view]["events"]
        print(view, len(listed), "records;", " ".join(f"{e[0]}:{e[3]}" for e in listed[:: max(1, len(listed) // 25)]), listed[-1][3])
        far, near = ndimage.distance_transform_edt(~world.land, return_indices=True)
        first = np.where(world.land & (first == 0), NONE, first)
        first = np.where(far <= 4, first[tuple(near)], 0)
        Image.fromarray(np.dstack([first & 255, first >> 8, first * 0]).astype(np.uint8), "RGB").save(bl.OUT / f"known-{view}.webp", "WEBP", lossless=True, method=6, exact=True)
    (bl.OUT / "knownworld.json").write_text(json.dumps({"w": W, "h": H, "regions": regions, "sources": curated["sources"], "views": out}, ensure_ascii=False) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
