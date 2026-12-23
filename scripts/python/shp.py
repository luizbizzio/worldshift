"""The little of the shapefile format that the data scripts need: the polygons of a .shp file and the
rows of its .dbf table, read from streams, and lines simplified."""
import struct

import numpy as np


def exactly(stream, n):
    parts = []
    while n:
        block = stream.read(n)
        if not block:
            raise ValueError("the file ended early")
        parts.append(block)
        n -= len(block)
    return b"".join(parts)


def polygons(stream):
    """Yields the rings of each record of a polygon shapefile as (n, 2) arrays, in the file's units.
    A record without a shape gives an empty list."""
    head = exactly(stream, 100)
    left = struct.unpack(">I", head[24:28])[0] * 2 - 100
    while left > 0:
        size = struct.unpack(">II", exactly(stream, 8))[1] * 2
        body = exactly(stream, size)
        left -= 8 + size
        if struct.unpack_from("<i", body)[0] not in (5, 15, 25):
            yield []
            continue
        parts, count = struct.unpack_from("<ii", body, 36)
        starts = np.frombuffer(body, "<i4", parts, 44)
        points = np.frombuffer(body, "<f8", count * 2, 44 + parts * 4).reshape(count, 2)
        yield np.split(points, starts[1:])


def table(stream, encoding="utf8"):
    """Yields each row of a dBASE table as a dictionary of stripped strings."""
    head = exactly(stream, 32)
    count, header, length = struct.unpack("<IHH", head[4:12])
    described = exactly(stream, header - 32)
    fields, at = [], 1
    for i in range(0, len(described) - 1, 32):
        d = described[i:i + 32]
        if d[0] == 0x0D:
            break
        fields.append((d[:11].split(b"\0")[0].decode("ascii"), at, at + d[16]))
        at += d[16]
    for _ in range(count):
        row = exactly(stream, length)
        yield {name: row[a:b].decode(encoding, "replace").strip(" \0") for name, a, b in fields}


def area(ring):
    """The signed area of a ring: negative for the outer rings of a shapefile (clockwise), positive
    for its holes."""
    x, y = ring[:, 0] - ring[0, 0], ring[:, 1] - ring[0, 1]
    return float(np.dot(x[:-1], y[1:]) - np.dot(x[1:], y[:-1])) / 2


def inside(ring, x, y):
    """Is a point inside a closed ring?"""
    a, b = ring[:-1], ring[1:]
    cross = (a[:, 1] > y) != (b[:, 1] > y)
    a, b = a[cross], b[cross]
    return bool((x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0]).sum() % 2)


def simplify(line, tol):
    """Douglas–Peucker: the line with the points that change it by less than `tol` left out."""
    if len(line) < 3:
        return line
    keep = np.zeros(len(line), bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(line) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        d = line[b] - line[a]
        span = line[a + 1:b] - line[a]
        length = float(np.hypot(*d))
        far = np.abs(d[0] * span[:, 1] - d[1] * span[:, 0]) / length if length else np.hypot(span[:, 0], span[:, 1])
        i = int(far.argmax())
        if far[i] > tol:
            m = a + 1 + i
            keep[m] = True
            stack += [(a, m), (m, b)]
    return line[keep]


def simplify_ring(ring, tol):
    """A closed ring simplified in two halves (as one line it would collapse onto its first point).
    Points closer together than half the tolerance are first joined, which makes long coasts quick."""
    cell = np.round(ring / (tol / 2))
    ring = ring[np.r_[True, np.any(cell[1:] != cell[:-1], axis=1)]]
    if len(ring) < 4:
        return ring
    m = len(ring) // 2
    return np.vstack([simplify(ring[:m + 1], tol), simplify(ring[m:], tol)[1:]])
