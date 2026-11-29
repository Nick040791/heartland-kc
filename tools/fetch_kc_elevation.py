#!/usr/bin/env python3
"""Fetch a terrain elevation grid for downtown Kansas City.

Uses the public AWS "Terrarium" elevation tiles (Mapzen/Tilezen terrain tiles):
no API key, no rate limit. Each PNG pixel packs a height in metres as
    height = (R * 256 + G + B / 256) - 32768

Writes {meta:{n,bounds}, values:[...]} consumed by tools/build_gtb_map.py.

Usage:
    python3 tools/fetch_kc_elevation.py --n 48
"""
import argparse
import json
import math
import os
import urllib.request

SOUTH, NORTH = 39.0770, 39.1215
WEST, EAST = -94.6010, -94.5590
TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
CACHE = '/tmp/kc-terrarium-tiles'


def lonlat_to_pixel(lon, lat, zoom):
    n = 2.0 ** zoom
    px = (lon + 180.0) / 360.0 * n * 256.0
    lat_rad = math.radians(lat)
    py = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n * 256.0
    return px, py


def fetch_tile(z, x, y):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f'{z}_{x}_{y}.png')
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return path
    url = TILE_URL.format(z=z, x=x, y=y)
    with urllib.request.urlopen(url, timeout=60) as response:
        data = response.read()
    if not data:
        raise RuntimeError(f'empty tile {z}/{x}/{y}')
    with open(path, 'wb') as fh:
        fh.write(data)
    return path


def load_mosaic(zoom):
    from PIL import Image
    import numpy as np

    x0, y0 = lonlat_to_pixel(WEST, NORTH, zoom)
    x1, y1 = lonlat_to_pixel(EAST, SOUTH, zoom)
    tx0, ty0 = int(x0 // 256), int(y0 // 256)
    tx1, ty1 = int(x1 // 256), int(y1 // 256)
    cols, rows = tx1 - tx0 + 1, ty1 - ty0 + 1
    mosaic = np.zeros((rows * 256, cols * 256), dtype=np.float32)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            arr = np.asarray(Image.open(fetch_tile(zoom, tx, ty)).convert('RGB')).astype(np.float32)
            elev = (arr[:, :, 0] * 256.0 + arr[:, :, 1] + arr[:, :, 2] / 256.0) - 32768.0
            oy, ox = (ty - ty0) * 256, (tx - tx0) * 256
            mosaic[oy:oy + 256, ox:ox + 256] = elev
    return mosaic, tx0, ty0, cols, rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--n', type=int, default=48, help='grid resolution (n x n samples)')
    parser.add_argument('--zoom', type=int, default=15)
    parser.add_argument('--out', default='/tmp/kc-elev-grid.json')
    args = parser.parse_args()

    mosaic, tx0, ty0, cols, rows = load_mosaic(args.zoom)
    print(f'stitched {cols}x{rows} tiles at zoom {args.zoom}')

    values = []
    for i in range(args.n):
        lat = SOUTH + (NORTH - SOUTH) * i / (args.n - 1)
        for j in range(args.n):
            lon = WEST + (EAST - WEST) * j / (args.n - 1)
            px, py = lonlat_to_pixel(lon, lat, args.zoom)
            sx = max(0, min(mosaic.shape[1] - 1, int(round(px - tx0 * 256))))
            sy = max(0, min(mosaic.shape[0] - 1, int(round(py - ty0 * 256))))
            values.append(round(float(mosaic[sy, sx]), 2))

    payload = {'meta': {'n': args.n, 'bounds': [SOUTH, NORTH, WEST, EAST]}, 'values': values}
    with open(args.out, 'w') as fh:
        json.dump(payload, fh)
    print(f'wrote {args.out}: {args.n}x{args.n} = {len(values)} samples, '
          f'{min(values):.1f}-{max(values):.1f} m (relief {max(values)-min(values):.1f} m)')


if __name__ == '__main__':
    main()
