#!/usr/bin/env python3
"""PNG app icons (install to a phone or desktop) drawn from the same shapes as the logo.
Usage: python scripts/python/icons.py   (run again only when the logo changes)"""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'src', 'assets', 'icons')
BG, TOP, BOTTOM = '#0b1220', '#e9ecf0', '#4d9bff'


def icon(size, scale, radius):
    """`scale`: share of the square the 32-unit logo box takes; `radius`: corner radius share."""
    n = size * 4  # drawn four times larger, then reduced, for smooth edges
    img = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * radius), fill=BG)
    k, off = n * scale / 32, n * (1 - scale) / 2
    box = lambda cx, cy, r: [off + (cx - r) * k, off + (cy - r) * k, off + (cx + r) * k, off + (cy + r) * k]
    d.pieslice(box(19.5, 14.5, 11), 180, 360, fill=TOP)     # upper half, shifted right
    d.pieslice(box(12.5, 17.5, 11), 0, 180, fill=BOTTOM)    # lower half, shifted left
    return img.resize((size, size), Image.LANCZOS)


os.makedirs(OUT, exist_ok=True)
for name, size, scale, radius in [
    ('icon-192.png', 192, 0.8, 0.22), ('icon-512.png', 512, 0.8, 0.22),
    ('maskable-512.png', 512, 0.64, 0),      # the system cuts its own shape out of this one
    ('apple-touch-icon.png', 180, 0.74, 0),  # iOS rounds the corners itself
]:
    icon(size, scale, radius).save(os.path.join(OUT, name), optimize=True)
    print('[worldshift] wrote src/assets/icons/' + name)
