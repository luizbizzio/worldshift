"""Heights, pictures and names of the Moon and of Mars for their 3D maps:

- Moon: LRO LOLA elevation model, 16 pixels per degree (NASA, public domain): metres from a sphere
  of 1,737.4 km;
- Mars: MGS MOLA topography, 16 pixels per degree (NASA, public domain): metres from the areoid;
- photographs: the colour map of NASA's CGI Moon Kit (LRO camera) and the Viking colour mosaic of
  Mars (NASA Ames, USGS), both public domain;
- names: the Gazetteer of Planetary Nomenclature (IAU and USGS, public domain).

Writes in data/raw/layers/out, for each body: grid-{body}.webp (heights at nodes every 0.25
degrees from 90 N and 180 W, as build_grids.py does), {body}-height.webp (4096 x 2048, coloured by
height and shaded from the finer model), {body}-photo.webp and {body}-names.json; and planets.json.

Usage: python scripts/python/build_planets.py   (requires Pillow and numpy)
"""
import json
import struct
import zipfile

import numpy as np
from PIL import Image

from build_grids import OUT, RAW, save

SRC = RAW / "planets"
# per body: number type of the model, metres per step, smallest crater and other feature named (km),
# radius (km) and the colours of the heights (metres, colour)
BODIES = {
    "moon": ("<i2", 0.5, 60, 200, 1737.4, [(-8500, "#232038"), (-5000, "#46435c"), (-2000, "#6c6a72"), (0, "#8f8d8a"), (3000, "#b6b1a8"), (6000, "#ded8ca"), (9500, "#ffffff")]),
    "mars": (">i2", 1.0, 60, 40, 3389.5, [(-8000, "#2a1a3c"), (-5000, "#43386a"), (-3000, "#74453c"), (-1000, "#a35736"), (1000, "#c4743f"), (4000, "#d99b5d"), (10000, "#ebc590"), (21000, "#ffffff")]),
}
RAW_H, RAW_W = 2880, 5760  # the models: 16 pixels per degree from 90 N and 0 E
PICTURE = (4096, 2048)  # the pictures laid over the 3D surfaces, from 90 N and 180 W
ALWAYS = {"Statio", "Mare, maria", "Oceanus, oceani"}  # landing sites and the seas of the Moon
NEVER = {"Satellite Feature", "Albedo Feature", "Astronaut-named features"}
ALSO = {"Jezero"}  # small, but where a rover works


def model(body):
    """The elevation model in metres, rolled to start at 180 W."""
    kind, step = BODIES[body][:2]
    a = np.fromfile(SRC / f"{body}.img", kind)
    if a.size != RAW_H * RAW_W:
        raise ValueError(f"{body}: unexpected size of the elevation model")
    return np.roll(a.reshape(RAW_H, RAW_W).astype(np.float32) * step, RAW_W // 2, 1)


def heights(a):
    """Nodes every 0.25 degrees from 90 N and 180 W: the mean of the pixels around each."""
    # shifted by half a node so that each block of 4 x 4 pixels is centred on a node
    b = np.roll(a, 2, 1)
    b = np.vstack([b[:1], b[:1], b, b[-1:], b[-1:]])
    return b.reshape(721, 4, 1440, 4).mean((1, 3))


def shaded(body, a):
    """The picture of the heights: the colour of each height, lit from the north-west."""
    radius, stops = BODIES[body][4:6]
    w, h = PICTURE
    m = np.array(Image.fromarray(a).resize((w, h), Image.Resampling.BOX))
    xs = [v for v, _ in stops]
    colours = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for _, c in stops], np.float32)
    rgb = np.stack([np.interp(m, xs, colours[:, k]) for k in range(3)], -1)
    metres = radius * 1000 * np.pi / h  # height of a pixel on the ground
    lat = np.radians(90 - (np.arange(h) + 0.5) * 180 / h)
    east = (np.roll(m, -1, 1) - np.roll(m, 1, 1)) / (2 * metres * np.maximum(np.cos(lat), 0.15))[:, None]
    north = -np.gradient(m, axis=0) / metres
    rise = 5.0  # slopes drawn steeper than they are, so that small craters can be read
    nx, ny, nz = -east * rise, -north * rise, np.ones_like(m)
    light = np.array([-0.55, 0.55, 0.63])
    lit = (nx * light[0] + ny * light[1] + nz * light[2]) / np.sqrt(nx * nx + ny * ny + nz * nz)
    shade = np.clip(1 + (lit - light[2]) * 0.75, 0.45, 1.4)
    return Image.fromarray(np.clip(rgb * shade[..., None], 0, 255).astype(np.uint8))


def photo(body):
    if body == "moon":
        return Image.open(SRC / "moon-photo.tif").convert("RGB").resize(PICTURE, Image.Resampling.LANCZOS)
    sheet = Image.new("RGB", PICTURE)
    for row in range(8):
        for col in range(16):
            sheet.paste(Image.open(SRC / "mars-photo" / f"{row}-{col}.jpg").convert("RGB"), (col * 256, row * 256))
    return sheet


def table(path):
    """The rows of the dBASE table inside a zipped shapefile."""
    with zipfile.ZipFile(path) as z:
        d = z.read(next(x for x in z.namelist() if x.endswith(".dbf")))
    count, header, length = struct.unpack("<IHH", d[4:12])
    fields, at = [], 1
    for i in range(32, header - 1, 32):
        if d[i] == 13:
            break
        fields.append((d[i:i + 11].split(b"\0")[0].decode(), at, d[i + 16]))
        at += d[i + 16]
    for k in range(count):
        record = d[header + k * length:header + (k + 1) * length]
        yield {name: record[a:a + n].decode("utf8", "replace").strip() for name, a, n in fields}


def names(body):
    crater, other = BODIES[body][2:4]
    rows = []
    for r in table(SRC / f"{body}-names.zip"):
        kind, km = r["type"], float(r["diameter"] or 0)
        if kind in NEVER or not (kind in ALWAYS or r["name"] in ALSO or km >= (crater if kind.startswith("Crater") else other)):
            continue
        lon = float(r["center_lon"])
        rows.append([r["name"], round(float(r["center_lat"]), 2), round(lon - 360 if lon > 180 else lon, 2), round(km), kind.split(",")[0]])
    rows.sort(key=lambda r: (-r[3], r[0]))
    return {"cols": ["name", "lat", "lon", "km", "kind"], "rows": rows}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    meta = {}
    for body in BODIES:
        a = model(body)
        save(body, heights(a), 1.0, meta)
        meta[body]["ramp"] = BODIES[body][5]
        shaded(body, a).save(OUT / f"{body}-height.webp", "WEBP", quality=86, method=6)
        photo(body).save(OUT / f"{body}-photo.webp", "WEBP", quality=86, method=6)
        found = names(body)
        (OUT / f"{body}-names.json").write_text(json.dumps(found, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
        print(f"{body}: {meta[body]['min']} to {meta[body]['max']} m, {len(found['rows'])} names")
    (OUT / "planets.json").write_text(json.dumps(meta, indent=1) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
