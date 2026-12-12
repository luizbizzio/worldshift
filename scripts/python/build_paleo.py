"""Pictures of the Earth in the geological past, from the PALEOMAP elevation models (Scotese & Wright 2018).

One picture every 5 million years, in plain longitude and latitude (data/raw/layers/out/paleo-540.webp).
Usage: python scripts/python/build_paleo.py   (requires Pillow, numpy and h5py)
"""
import io
import pathlib
import re
import zipfile

import h5py
import numpy as np
from PIL import Image

RAW = pathlib.Path(__file__).resolve().parents[2] / "data" / "raw"
OUT = RAW / "layers" / "out"
W, H = 1800, 900
# metres above the sea of that time → colour
SEA = [(-6000, "#0a1526"), (-3500, "#0f2038"), (-1500, "#163052"), (-200, "#21497a"), (-60, "#2f6396"), (0, "#3a76a8")]
LAND = [(0, "#4d6b4f"), (200, "#66804f"), (700, "#8f8f5a"), (1500, "#a88a5c"), (3000, "#b9a78c"), (5000, "#e4ddd3")]


def ramp(stops, v):
    xs = [x for x, _ in stops]
    cs = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for _, c in stops], float)
    return np.stack([np.interp(v, xs, cs[:, k]) for k in range(3)], -1)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    with zipfile.ZipFile(RAW / "paleo" / "dem6.zip") as z:
        for name in z.namelist():
            m = re.search(r"_(\d+)Ma\.nc$", name)
            if not m or "__MACOSX" in name:
                continue
            with h5py.File(io.BytesIO(z.read(name))) as nc:
                lat, lon = (np.array(nc[a if a in nc else b]) for a, b in (("lat", "latitude"), ("lon", "longitude")))
                dem = np.array(nc["z"], float)
            # grid nodes every 0.1 degrees: north first, averaged over the cells of the picture
            if lat[0] < lat[-1]:
                dem = dem[::-1]
            if lon[0] > -1:
                dem = np.roll(dem[:, :-1], dem.shape[1] // 2, 1)
            dem = np.array(Image.fromarray(dem[:1800, :3600].astype(np.float32)).resize((W, H), Image.Resampling.BOX))
            img = np.where((dem >= 0)[..., None], ramp(LAND, dem), ramp(SEA, dem))
            # a little relief, lit from the north-west
            gy, gx = np.gradient(dem)
            shade = np.clip(1 + np.where(dem >= 0, (gx + gy) / 1300, (gx + gy) / 4500), 0.75, 1.25)
            img = np.clip(img * shade[..., None], 0, 255).astype(np.uint8)
            f = OUT / f"paleo-{int(m.group(1)):03d}.webp"
            Image.fromarray(img).save(f, "WEBP", quality=76, method=6)
            total += f.stat().st_size
    print(f"paleo: {len(list(OUT.glob('paleo-*.webp')))} pictures, {total / 1024:.0f} KiB")


main()
