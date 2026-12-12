"""Height grids for the 3D maps, in plain longitude and latitude:

- geoid: the EGM96 geoid of the U.S. National Geospatial-Intelligence Agency (public domain),
  as converted by the PROJ project: metres between the geoid and the WGS 84 ellipsoid;
- relief: today's heights of the land and the sea floor from the PALEOMAP elevation model
  (Scotese & Wright 2018, CC BY 4.0), the same one the continents through time start from.

Each grid has its nodes from 90 N to 90 S and from 180 W eastwards, every `step` degrees. A node
is kept in a pixel of a lossless picture: red * 256 + green - 32768, times `scale`, is its height.

Usage: python scripts/python/build_grids.py   (requires Pillow, numpy and h5py)
"""
import io
import json
import pathlib
import re
import zipfile

import h5py
import numpy as np
from PIL import Image

RAW = pathlib.Path(__file__).resolve().parents[2] / "data" / "raw"
OUT = RAW / "layers" / "out"
Image.MAX_IMAGE_PIXELS = None


def save(name, grid, scale, meta):
    v = np.clip(np.round(grid / scale) + 32768, 0, 65535).astype(np.uint32)
    rgb = np.stack([v >> 8, v & 255, np.zeros_like(v)], -1).astype(np.uint8)
    Image.fromarray(rgb, "RGB").save(OUT / f"grid-{name}.webp", "WEBP", lossless=True, method=6, exact=True)
    meta[name] = {"w": grid.shape[1], "h": grid.shape[0], "scale": scale, "min": round(float(grid.min()), 2), "max": round(float(grid.max()), 2)}


def geoid():
    # 1440 x 721 nodes every 0.25 degrees, north first, from 180 W
    a = np.array(Image.open(RAW / "geoid" / "us_nga_egm96_15.tif"), dtype=float)
    if a.shape != (721, 1440):
        raise ValueError(f"geoid grid: unexpected shape {a.shape}")
    return a[::2, ::2]  # every 0.5 degrees is more than the shape needs


def relief():
    with zipfile.ZipFile(RAW / "paleo" / "dem6.zip") as z:
        name = next(n for n in z.namelist() if re.search(r"_0+Ma\.nc$", n) and "__MACOSX" not in n)
        with h5py.File(io.BytesIO(z.read(name))) as nc:
            lat, lon = (np.array(nc[a if a in nc else b]) for a, b in (("lat", "latitude"), ("lon", "longitude")))
            dem = np.array(nc["z"], float)
    if lat[0] < lat[-1]:
        dem = dem[::-1]
    if lon[0] > -1:
        dem = np.roll(dem[:, :-1], dem.shape[1] // 2, 1)
    # the model's own nodes, every 0.1 degrees
    if dem.shape[0] != 1801 or dem.shape[1] < 3600:
        raise ValueError(f"relief grid: unexpected shape {dem.shape}")
    return dem[:, :3600]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    meta = {}
    save("geoid", geoid(), 0.01, meta)
    save("relief", relief(), 1.0, meta)
    (OUT / "grids.json").write_text(json.dumps(meta, indent=1) + "\n", encoding="utf8")
    print("grids:", ", ".join(f"{k} {m['w']}x{m['h']} ({m['min']} to {m['max']} m)" for k, m in meta.items()))


if __name__ == "__main__":
    main()
