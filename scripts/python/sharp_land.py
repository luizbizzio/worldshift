"""Prints the Web Mercator squares of levels 4 and 5 that hold land, as JSON {level: [[x, y]]}: the
squares NASA is asked for (fetch.mjs, sharp)."""
import json
import math

import numpy as np

import build_layers as bl
import build_nc as nc

world = nc.Countries()
out = {}
for z in (4, 5):
    n = 2 ** z
    squares = []
    for x in range(n):
        lon = (x + (np.arange(96) + 0.5) / 96) / n * 360 - 180
        for y in range(n):
            lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (y + (np.arange(96) + 0.5) / 96) / n))))
            lat = lat[(lat <= bl.LAT_N) & (lat >= bl.LAT_S)]
            if len(lat) and world.of(np.tile(lon, len(lat)), np.repeat(lat, len(lon))).any():
                squares.append([x, y])
    out[z] = squares
print(json.dumps(out))
