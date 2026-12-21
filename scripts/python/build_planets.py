"""Heights, pictures and names of the Moon, Mars, Mercury and Venus for their 3D maps:

- Moon: LRO LOLA elevation model, 16 pixels per degree (NASA, public domain): metres from a sphere
  of 1,737.4 km;
- Mars: MGS MOLA topography, 16 pixels per degree (NASA, public domain): metres from the areoid;
- Mercury: the MESSENGER global elevation model of the USGS (NASA, public domain), 665 m: metres
  from a sphere of 2,439.4 km, averaged to 16 pixels per degree; the enhanced colour mosaic of MESSENGER;
- Venus: the Magellan global topography of the USGS (NASA, public domain): metres from a sphere of
  6,051 km, with its gaps filled by the middle height; the picture is the Magellan radar mosaic;
- photographs: the colour map of NASA's CGI Moon Kit (LRO camera) and the Viking colour mosaic of
  Mars (NASA Ames, USGS), both public domain;
- names: the Gazetteer of Planetary Nomenclature (IAU and USGS, public domain).

Writes in data/raw/layers/out, for each body: grid-{body}.webp (heights at nodes every 0.25
degrees from 90 N and 180 W, as build_grids.py does), {body}-height.webp (4096 x 2048, coloured by
height and shaded from the finer model), {body}-photo.webp and {body}-names.json; and planets.json.

Usage: python scripts/python/build_planets.py [body ...]   (requires Pillow and numpy)
"""
import json
import struct
import sys
import zipfile

import numpy as np
from PIL import Image, ImageFilter

from build_grids import OUT, RAW, save

SRC = RAW / "planets"
# per body: number type of the model, metres per step, smallest crater and other feature named (km),
# radius (km) and the colours of the heights (metres, colour)
BODIES = {
    "moon": ("<i2", 0.5, 60, 200, 1737.4, [(-8500, "#232038"), (-5000, "#46435c"), (-2000, "#6c6a72"), (0, "#8f8d8a"), (3000, "#b6b1a8"), (6000, "#ded8ca"), (9500, "#ffffff")]),
    "mars": (">i2", 1.0, 60, 40, 3389.5, [(-8000, "#2a1a3c"), (-5000, "#43386a"), (-3000, "#74453c"), (-1000, "#a35736"), (1000, "#c4743f"), (4000, "#d99b5d"), (10000, "#ebc590"), (21000, "#ffffff")]),
    "mercury": ("<i2", 0.5, 150, 300, 2439.4, [(-5500, "#1f1d24"), (-3000, "#423e42"), (-1500, "#605a57"), (0, "#817a72"), (1500, "#a59d92"), (3000, "#cfc7b9"), (4500, "#ffffff")]),
    "venus": ("<i2", 1.0, 100, 1000, 6051.8, [(-2500, "#2b1a1f"), (-1000, "#5a2f27"), (0, "#8a4a2c"), (1000, "#b4682f"), (3000, "#d69245"), (6000, "#eac186"), (11000, "#ffffff")]),
}
RAW_H, RAW_W = 2880, 5760  # the models: 16 pixels per degree from 90 N and 0 E
PICTURE = (4096, 2048)  # the pictures laid over the 3D surfaces, from 90 N and 180 W
ALWAYS = {"Statio", "Mare, maria", "Oceanus, oceani"}  # landing sites and the seas of the Moon
NEVER = {"Satellite Feature", "Albedo Feature", "Astronaut-named features"}
ALSO = {"Jezero", "Kuiper", "Rachmaninoff"}  # small, but where a rover works, or well known on Mercury


def model(body):
    """The elevation model in metres, rolled to start at 180 W."""
    kind, step = BODIES[body][:2]
    if body == "venus":
        # a GeoTIFF of 8192 x 4096 16-bit pixels from 90 N and 180 W, with gaps the radar did not see
        with Image.open(SRC / "venus-dem.tif") as tif:
            start = tif.tag_v2[273][0]
        full = np.memmap(SRC / "venus-dem.tif", kind, "r", offset=start, shape=(4096, 8192)).astype(np.float32)
        full[full == -32768] = np.median(full[full != -32768])
        return np.array(Image.fromarray(full * step).resize((RAW_W, RAW_H), Image.Resampling.BILINEAR))
    if body == "mercury":
        # a GeoTIFF of 23040 x 11520 16-bit pixels from 90 N and 0 E, its rows one after the other
        with Image.open(SRC / "mercury-dem.tif") as tif:
            start = tif.tag_v2[273][0]
        full = np.memmap(SRC / "mercury-dem.tif", kind, "r", offset=start, shape=(4 * RAW_H, 4 * RAW_W))
        a = np.empty((RAW_H, RAW_W), np.float32)
        for j in range(RAW_H):
            a[j] = full[4 * j:4 * j + 4].astype(np.float32).reshape(4, RAW_W, 4).mean((0, 2))
        return np.roll(a * step, RAW_W // 2, 1)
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


def mosaic(folder, rows, kind="jpg"):
    """The tiles of NASA's Solar System Treks, 256 pixels, joined into one picture twice as wide as high."""
    sheet = Image.new("RGB", (rows * 512, rows * 256))
    for row in range(rows):
        for col in range(rows * 2):
            sheet.paste(Image.open(SRC / folder / f"{row}-{col}.{kind}").convert("RGB"), (col * 256, row * 256))
    return sheet


def fill_gaps(img):
    """The black the radar mosaic has where nothing was seen, painted with the middle grey."""
    grey = np.array(img.convert("L"))
    # opened first, so a single dark pixel of the ground is left alone, then grown over the soft edge
    mask = Image.fromarray(((grey < 8) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(7))
    gaps = np.array(mask) > 0
    grey[gaps] = int(np.median(grey[~gaps]))
    return Image.fromarray(grey).convert("RGB")


def pictures(body):
    """The photographs of a body: {body}-photo.webp (4096 wide), the sharper one the page takes when
    the visitor comes close (-sharp, 8192 wide) and, for Mercury, the enhanced colours of its rocks."""
    def keep(img, name):
        img.save(OUT / f"{body}-{name}.webp", "WEBP", quality=84, method=6)

    if body == "moon":
        for name, file, size in (("photo", "moon-photo.tif", PICTURE), ("photo-sharp", "moon-photo-8k.tif", (8192, 4096))):
            keep(Image.open(SRC / file).convert("RGB").resize(size, Image.Resampling.LANCZOS), name)
    elif body == "mars":
        keep(mosaic("mars-photo", 8), "photo")
        keep(mosaic("mars-photo-sharp", 16), "photo-sharp")
    elif body == "venus":
        keep(fill_gaps(mosaic("venus-radar", 8, "png")), "photo")
        keep(fill_gaps(mosaic("venus-radar-sharp", 16, "png")), "photo-sharp")
    else:
        keep(mosaic("mercury-grey", 8), "photo")
        keep(mosaic("mercury-grey-sharp", 16), "photo-sharp")
        keep(mosaic("mercury-photo", 8), "rocks")
        keep(mosaic("mercury-photo-sharp", 16), "rocks-sharp")


def saturn():
    """saturn.json: how dense the rings are along their radius (Cassini's radio occultation of 3 May 2005,
    PDS), their colours and those of the planet by latitude (read off Cassini's natural colour portrait
    of 6 October 2004, PIA06193). The portrait is seen from 14 degrees south of the rings, so the colours
    are those of the southern half."""
    start, end, bins = 72770.0, 141000.0, 1024
    total, many = np.zeros(bins), np.zeros(bins)
    for line in (SRC / "saturn" / "rings-e.tab").read_text().splitlines():
        cells = line.split(",")
        r, tau = float(cells[0]), float(cells[6])
        k = int((r - start) / (end - start) * bins)
        if 0 <= k < bins:
            total[k] += 1 - np.exp(-max(0.0, min(tau, 6.0)))
            many[k] += 1
    opacity = total / np.maximum(many, 1)
    photo = np.asarray(Image.open(SRC / "saturn" / "portrait.jpg").convert("RGB")).astype(np.float64)
    height, width = photo.shape[:2]
    scale = width / 1920  # the places below were measured on the picture 1920 pixels wide
    cx, cy, per_km = 940 * scale, 475 * scale, 787 * scale / 136780  # centre and scale of the rings
    radii = start + (np.arange(bins) + 0.5) / bins * (end - start)
    colours = []
    for r in radii:
        x = int(min(width - 1, cx + r * per_km))
        y = int(cy)
        colours.append(photo[y - 3:y + 4, x].mean(axis=0))
    eq = 60268 * per_km
    bands = []
    tilt = np.radians(14)
    for n in range(64):
        lat = -np.radians((n + 0.5) / 64 * 86)
        got = []
        for dx in (0.3, 0.4, 0.5):
            side = min(0.95, dx / np.cos(lat))
            lon = np.arcsin(side)
            up = 0.902 * np.sin(lat) * np.cos(tilt) + np.cos(lat) * np.cos(lon) * np.sin(tilt)
            x, y = int(cx + dx * eq), int(cy - up * eq)
            got.append(photo[y - 2:y + 3, x - 2:x + 3].reshape(-1, 3).mean(axis=0))
        bands.append(np.median(got, axis=0))
    bands = np.array(bands)
    lum = bands.mean(axis=1)
    bands *= ((np.median(lum) / np.maximum(lum, 1)) ** 0.75)[:, None]  # the light of that day taken out
    hexa = lambda c: "%02x%02x%02x" % tuple(int(v) for v in np.clip(c, 0, 255))
    (OUT / "saturn.json").write_text(json.dumps({"from": start, "to": end, "opacity": [int(round(v * 255)) for v in opacity],
                                                 "colours": "".join(hexa(c) for c in colours), "bands": "".join(hexa(c) for c in bands)},
                                                separators=(",", ":")), encoding="utf-8")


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
    if not sys.argv[1:] or "saturn" in sys.argv[1:]:
        saturn()
    if sys.argv[1:] == ["saturn"]:
        return
    OUT.mkdir(parents=True, exist_ok=True)
    made = OUT / "planets.json"
    meta = json.loads(made.read_text(encoding="utf8")) if made.exists() else {}
    for body in sys.argv[1:] or BODIES:
        a = model(body)
        save(body, heights(a), 1.0, meta)
        meta[body]["ramp"] = BODIES[body][5]
        shaded(body, a).save(OUT / f"{body}-height.webp", "WEBP", quality=86, method=6)
        pictures(body)
        found = names(body)
        (OUT / f"{body}-names.json").write_text(json.dumps(found, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
        print(f"{body}: {meta[body]['min']} to {meta[body]['max']} m, {len(found['rows'])} names")
    (OUT / "planets.json").write_text(json.dumps(meta, indent=1) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
