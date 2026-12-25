"""People and fields since 10,000 BCE, for the history map (/map/history?show=people and =fields):

  HYDE 3.3 (Klein Goldewijk et al., CC BY 4.0), two files of its mirror for programs on Zenodo:
  people and km2 of cropland in every square of 5 minutes of arc
         -> people-YEAR.webp, fields-YEAR.webp and humanity.json (years, classes, totals of the world)

The pictures are drawn like those of build_layers.py: one colour for each class, Web Mercator, 80 N to 56 S.

Usage: python scripts/python/build_people.py   (requires Pillow, numpy and h5py)
"""
import json
import multiprocessing

import h5py
import numpy as np
from PIL import Image

import build_layers as bl

RAW = bl.SRC.parent / "hyde"
W = 2160
# the source has a picture every 1,000 years, then every century, every ten years since 1700 and every year since 1950
YEARS = [*range(-10000, 1, 1000), *range(100, 1700, 100), *range(1700, 2021, 10), 2023]
CLASSES = {
    # people per km2: the lower limit of each class and its colour
    "people": [(0.01, "#2f3a63"), (0.1, "#3a4a86"), (0.5, "#4a58a6"), (1, "#6256ad"), (2, "#7a4aa0"), (5, "#9c4597"), (10, "#bd4a88"), (25, "#d95a72"), (50, "#ec735c"), (100, "#f69454"), (250, "#fbb862"), (500, "#fddb87"), (1000, "#fffbd5")],
    # percent of the square under crops
    "fields": [(0.1, "#2f4a3b"), (1, "#355f43"), (5, "#3f7548"), (10, "#558a48"), (20, "#7da54a"), (30, "#a8bd50"), (45, "#d2cf5c"), (60, "#efd973"), (80, "#fff1b0")],
}


def pictures(kind):
    """The pictures of a kind, and the total of the world in each year (people, or km2 of fields)."""
    file, name = {"people": ("population.nc", "population"), "fields": ("cropland.nc", "cropland")}[kind]
    lut = np.array([[0, 0, 0, 0]] + [[*(int(c[i:i + 2], 16) for i in (1, 3, 5)), 255] for _, c in CLASSES[kind]], np.uint8)
    total = []
    with h5py.File(RAW / file) as nc:
        data = nc[name]
        lat = np.array(nc["lat" if "lat" in nc else "latitude"], float)
        when = years_of(nc["time"])
        cell = (180 / len(lat) * 111.32) ** 2 * np.cos(np.radians(lat))[:, None]  # km2
        pick = np.abs(lat[None, :] - bl.grid(W)[1][:, None]).argmin(1)
        for year in YEARS:
            a = np.array(data[when.index(year)], float)
            a[~np.isfinite(a) | (a < 0) | (a > 1e9)] = 0
            total.append(float(a.sum()))
            a = a / cell if kind == "people" else np.minimum(100, 100 * a / cell)
            levels = np.digitize(a.reshape(len(lat), W, -1).mean(2)[pick], [v for v, _ in CLASSES[kind]])
            Image.fromarray(lut[levels], "RGBA").save(bl.OUT / f"{kind}-{year}.webp", "WEBP", lossless=True, method=6, exact=True)
    return {"limits": [v for v, _ in CLASSES[kind]], "colors": [c for _, c in CLASSES[kind]], "total": [float(f"{v:.3g}") for v in total]}


def main():
    with multiprocessing.Pool(2) as pool:
        found = dict(zip(CLASSES, pool.map(pictures, CLASSES)))
    out = {"w": W, "h": len(bl.grid(W)[1]), "years": YEARS, **found}
    for kind in CLASSES:
        print(kind, dict(zip(YEARS, out[kind]["total"])))
    (bl.OUT / "humanity.json").write_text(json.dumps(out) + "\n", encoding="utf8")


def years_of(time):
    """The years of the time axis, in days of years of 365 days since the year 1; 0 stands for the year 1, negative ones are BCE."""
    if b"days since 1-" not in time.attrs["units"]:
        raise ValueError(f"time axis: unexpected unit {time.attrs['units']}")
    return [int(round(float(v) / 365 + 1)) for v in time]


if __name__ == "__main__":
    main()
