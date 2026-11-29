#!/usr/bin/env python3
"""Convert real downtown Kansas City map data into a compact game data file.

Inputs are OpenStreetMap extracts (ODbL) fetched with Overpass and an
Open-Elevation terrain grid. Everything is projected onto the game's flat
X/Z plane with north = -Z, then simplified and quantised so the browser can
load it cheaply.

Usage:
    python3 tools/build_gtb_map.py --osm /tmp/kc-full.json --elev /tmp/kc-elev.json
"""
import argparse
import json
import math
import os
from collections import Counter

# Reference point: the middle of the playable downtown core.
# Reference point is overridden automatically by recentring on the downtown
# core inside build(); these defaults are only a fallback.
ORIGIN_LAT = 39.09970
ORIGIN_LON = -94.57830
M_PER_DEG_LAT = 111132.0
M_PER_DEG_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))

WATER_MAX_Y = 0.35      # river surface height in world units
GROUND_BASE = 0.0       # lowest land height in world units
WATER_Z = -300.0        # river reaches the north edge of the world

# Playable half-extent in game units.
WORLD_HALF = 0.0   # 0 => auto-size from the landmark spread
# Trim geometry a little past the playable edge so the horizon stays filled.
CLIP_PAD = 30.0
# Stylised compression. A truthful 1:1 map of downtown plus the Missouri
# riverfront would be ~2.6 km across, far beyond the engine's draw budget, so the
# real world is compressed uniformly. Everything stays internally consistent:
# relative positions, street angles, proportions and elevation relief all scale
# together. 0.34 keeps a 2.6 km window inside ~900 units.
WORLD_SCALE = 1.0


def project(lat, lon, origin=None):
    """Latitude/longitude -> game coordinates, north = -Z."""
    lat0, lon0 = origin or (ORIGIN_LAT, ORIGIN_LON)
    x = (lon - lon0) * M_PER_DEG_LON
    z = -(lat - lat0) * M_PER_DEG_LAT
    return x, z


def close_ring(points, tolerance=0.6):
    """Drop duplicate vertices and close the ring (first vertex repeated last)."""
    out = []
    for p in points:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > tolerance:
            out.append(p)
    if out and len(out) > 1 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) > tolerance:
        out.append(out[0])
    return out


def simplify(points, tolerance):
    """Douglas-Peucker simplification on a closed ring or open polyline."""
    if len(points) < 4:
        return points
    closed = math.hypot(points[0][0] - points[-1][0], points[0][1] - points[-1][1]) < 0.01
    body = points[:-1] if closed else points
    if len(body) < 4:
        return points

    keep = [False] * len(body)
    keep[0] = keep[-1] = True
    stack = [(0, len(body) - 1)]
    while stack:
        start, end = stack.pop()
        ax, ay = body[start]
        bx, by = body[end]
        dx, dy = bx - ax, by - ay
        seg_len = math.hypot(dx, dy) or 1e-9
        worst, worst_i = 0.0, -1
        for i in range(start + 1, end):
            px, py = body[i]
            dist = abs(dy * (px - ax) - dx * (py - ay)) / seg_len
            if dist > worst:
                worst, worst_i = dist, i
        if worst > tolerance and worst_i >= 0:
            keep[worst_i] = True
            stack.append((start, worst_i))
            stack.append((worst_i, end))
    simplified = [p for p, k in zip(body, keep) if k]
    if closed and len(simplified) >= 3:
        simplified.append(simplified[0])
    return simplified


def area(points):
    total = 0.0
    for (x1, z1), (x2, z2) in zip(points, points[1:]):
        total += x1 * z2 - x2 * z1
    return abs(total) * 0.5


def centroid(points):
    xs = [p[0] for p in points[:-1]] or [p[0] for p in points]
    zs = [p[1] for p in points[:-1]] or [p[1] for p in points]
    return sum(xs) / len(xs), sum(zs) / len(zs)


def rect_metrics(points):
    """Best axis-aligned rectangle: centre, size and the rotation that fits it."""
    body = points[:-1] if len(points) > 3 else points
    best = None
    for deg in range(0, 90, 3):
        a = math.radians(deg)
        ca, sa = math.cos(a), math.sin(a)
        xs = [p[0] * ca - p[1] * sa for p in body]
        zs = [p[0] * sa + p[1] * ca for p in body]
        w = max(xs) - min(xs)
        d = max(zs) - min(zs)
        waste = w * d - area(points)
        if best is None or waste < best[0]:
            cx = (max(xs) + min(xs)) / 2
            cz = (max(zs) + min(zs)) / 2
            # rotate the centre back into world space
            wx = cx * ca + cz * sa
            wz = -cx * sa + cz * ca
            best = (waste, wx, wz, w, d, deg)
    return best[1], best[2], best[3], best[4], best[5]


def parse_elevation(raw):
    """Accept either the plain elevation list or a {results:[...]} payload."""
    if isinstance(raw, dict) and 'results' in raw:
        values = [r['elevation'] for r in raw['results']]
    else:
        values = raw
    return [float(v) for v in values]


def build(args):
    osm = json.load(open(args.osm))
    elev_raw = json.load(open(args.elev))
    if not (isinstance(elev_raw, dict) and 'meta' in elev_raw and 'values' in elev_raw):
        raise SystemExit('elevation file needs {meta:{n,bounds}, values:[...]}')
    elev_meta = elev_raw['meta']
    elev_values = parse_elevation(elev_raw['values'])
    elev_n = elev_meta['n']

    # ---- choose the projection origin -------------------------------
    # Recentre on the downtown core (centroid of the tallest buildings) so world
    # coordinates straddle the origin instead of drifting off to one corner.
    tall = []
    for element in osm['elements']:
        tags = element.get('tags') or {}
        if 'building' not in tags or not element.get('geometry'):
            continue
        try:
            h = float(str(tags.get('height', '0')).lower().replace('m', '').strip()) if tags.get('height') else 0.0
        except ValueError:
            h = 0.0
        if h >= 40:
            lat = sum(p['lat'] for p in element['geometry']) / len(element['geometry'])
            lon = sum(p['lon'] for p in element['geometry']) / len(element['geometry'])
            tall.append((lat, lon, h))
    # ---- landmark coordinates (needed to centre and size the world) ---
    LANDMARK_LATLON = {
        'Power & Light': (39.0975, -94.5825),
        'T-Mobile Center': (39.0975, -94.5790),
        'Bartle Hall': (39.0950, -94.5880),
        'Municipal Auditorium': (39.0946, -94.5853),
        'Kauffman Center': (39.0885, -94.5878),
        'Union Station': (39.0845, -94.5856),
        'Liberty Memorial': (39.0808, -94.5862),
        'Crown Center': (39.0825, -94.5805),
        'City Hall': (39.0997, -94.5785),
        'River Market': (39.1035, -94.5810),
        'Columbus Park': (39.1070, -94.5700),
        '18th & Vine': (39.0915, -94.5690),
        'East Crossroads': (39.0930, -94.5760),
        'West Bottoms': (39.0930, -94.5960),
        'Crossroads Arts': (39.0910, -94.5830),
        'Ilus Davis Park': (39.0985, -94.5770),
        'Washington Square Park': (39.0985, -94.5745)
    }

    # Centre on the printed "Downtown Kansas City, Missouri" map footprint: the
    # midpoint of the landmark bounding box, north to south and east to west.
    lats = [v[0] for v in LANDMARK_LATLON.values()]
    lons = [v[1] for v in LANDMARK_LATLON.values()]
    origin_lat = (min(lats) + max(lats)) / 2
    origin_lon = (min(lons) + max(lons)) / 2

    m_lon = 111320.0 * math.cos(math.radians(origin_lat))
    scale = WORLD_SCALE

    # Size the world from the landmark spread so every icon is reachable, adding
    # a margin for the districts beyond them.
    reach = 0.0
    for lat, lon in LANDMARK_LATLON.values():
        reach = max(reach,
                    abs((lon - origin_lon) * m_lon * scale),
                    abs(-(lat - origin_lat) * M_PER_DEG_LAT * scale))
    half = WORLD_HALF if WORLD_HALF else float(math.ceil((reach + 150.0) / 10.0) * 10)
    clip = half + CLIP_PAD

    def proj(lat, lon):
        return ((lon - origin_lon) * m_lon * scale,
                -(lat - origin_lat) * M_PER_DEG_LAT * scale)

    def in_window(x, z, pad=0.0):
        return abs(x) <= clip + pad and abs(z) <= clip + pad

    # ---- terrain -----------------------------------------------------
    south, north, west, east = elev_meta['bounds']
    lo, hi = min(elev_values), max(elev_values)
    relief_real = hi - lo
    relief = relief_real * scale
    heights = [[0.0] * elev_n for _ in range(elev_n)]
    for i in range(elev_n):
        lat = south + (north - south) * i / (elev_n - 1)
        for j in range(elev_n):
            lon = west + (east - west) * j / (elev_n - 1)
            heights[i][j] = round((elev_values[i * elev_n + j] - lo) * scale, 2)

    x0, z0 = proj(south, west)
    x1, z1 = proj(north, east)

    def terrain_height(x, z):
        u = (x - x0) / (x1 - x0) if x1 != x0 else 0.0
        v = (z - z0) / (z1 - z0) if z1 != z0 else 0.0
        u = min(1.0, max(0.0, u))
        v = min(1.0, max(0.0, v))
        fx, fz = u * (elev_n - 1), v * (elev_n - 1)
        ix = min(int(fx), elev_n - 2)
        iz = min(int(fz), elev_n - 2)
        tx, tz = fx - ix, fz - iz
        h00 = elev_values[iz * elev_n + ix]
        h10 = elev_values[iz * elev_n + ix + 1]
        h01 = elev_values[(iz + 1) * elev_n + ix]
        h11 = elev_values[(iz + 1) * elev_n + ix + 1]
        raw = (h00 * (1 - tx) * (1 - tz) + h10 * tx * (1 - tz) +
               h01 * (1 - tx) * tz + h11 * tx * tz)
        return (raw - lo) * scale

    # ---- classify ----------------------------------------------------
    roads, buildings, greens, rails, waters = [], [], [], [], []
    for element in osm['elements']:
        tags = element.get('tags') or {}
        geom = element.get('geometry') or []
        if len(geom) < 2:
            continue
        pts = [proj(p['lat'], p['lon']) for p in geom]
        if not any(in_window(x, z, 60) for x, z in pts):
            continue
        if 'building' in tags:
            buildings.append((pts, tags))
        elif 'highway' in tags:
            roads.append((pts, tags))
        elif 'railway' in tags:
            rails.append((pts, tags))
        elif 'natural' in tags or 'waterway' in tags:
            waters.append((pts, tags))
        elif 'leisure' in tags or 'landuse' in tags:
            greens.append((pts, tags))

    # ---- buildings ---------------------------------------------------
    out_buildings = []
    dropped = 0
    for pts, tags in buildings:
        if len(pts) < 3:
            dropped += 1
            continue
        ring = simplify(close_ring(pts, 0.35), 0.35)
        if len(ring) < 3 or area(ring) < 5:
            dropped += 1
            continue
        cx, cz, w, d, rot = rect_metrics(ring)
        if w < 1.6 or d < 1.6:
            dropped += 1
            continue
        # Height tags are often missing, and occasionally wildly wrong (a tagged
        # "height" of 654 m on a 190 m tower). Levels are more trustworthy, so
        # cross-check the two and drop any value that disagrees badly.
        by_height = by_levels = None
        try:
            if tags.get('height'):
                by_height = float(str(tags['height']).lower().replace('m', '').split(';')[0].strip())
        except ValueError:
            by_height = None
        try:
            if tags.get('building:levels'):
                by_levels = float(str(tags['building:levels']).split(';')[0]) * 3.1
        except ValueError:
            by_levels = None
        height = by_height
        if by_height is not None and by_levels is not None:
            if by_height > by_levels * 1.7 or by_height < by_levels * 0.45:
                height = by_levels
        elif by_height is None:
            height = by_levels
        if height is None:
            kind = tags.get('building', 'yes')
            height = {'yes': 9.0, 'house': 6.0, 'detached': 6.5, 'garage': 3.2, 'roof': 4.0,
                      'shed': 3.0, 'apartments': 16.0, 'commercial': 12.0, 'retail': 7.0,
                      'office': 22.0, 'hotel': 26.0, 'industrial': 10.0, 'warehouse': 9.0,
                      'church': 12.0, 'school': 9.0, 'hospital': 18.0, 'parking': 8.0,
                      'civic': 14.0, 'government': 16.0, 'university': 12.0}.get(kind, 8.0)
        out_buildings.append({
            'x': round(cx, 1), 'z': round(cz, 1),
            'w': round(w, 1), 'd': round(d, 1),
            'h': round(max(2.4, height * scale), 1),
            'r': rot,
            'f': round(terrain_height(cx, cz), 2),
            'k': tags.get('building'),
            'n': (tags.get('name') or '')[:34] or None,
            'p': [[round(x, 1), round(z, 1)] for x, z in ring],
        })

    out_buildings.sort(key=lambda b: (-b['w'] * b['d'], b['x']))
    out_buildings = out_buildings[:args.max_buildings]

    # ---- roads -------------------------------------------------------
    out_roads = []
    for pts, tags in roads:
        line = simplify(pts, 0.5)
        if len(line) < 2:
            continue
        kind = tags['highway']
        width = {'motorway': 17.0, 'trunk': 15.0, 'primary': 13.0, 'secondary': 11.0,
                 'tertiary': 9.5, 'residential': 8.0, 'unclassified': 7.5,
                 'living_street': 7.0, 'pedestrian': 6.0, 'service': 5.0}.get(kind, 7.0)
        out_roads.append({
            'w': round(width * scale, 1), 'k': kind,
            'n': (tags.get('name') or '')[:34],
            'p': [[round(x, 1), round(z, 1)] for x, z in line],
        })

    # ---- greens / rails / water --------------------------------------
    out_greens = []
    for pts, tags in greens:
        ring = simplify(close_ring(pts, 0.5), 0.7)
        if len(ring) < 3 or area(ring) < 12:
            continue
        kind = tags.get('leisure') or tags.get('landuse') or 'grass'
        if kind not in ('park', 'garden', 'pitch', 'playground', 'grass', 'forest',
                        'recreation_ground', 'cemetery'):
            kind = 'grass'
        out_greens.append({
            'k': kind, 'n': (tags.get('name') or '')[:34],
            'p': [[round(x, 1), round(z, 1)] for x, z in ring],
        })
    out_greens.sort(key=lambda g: -area(g['p']))
    out_greens = out_greens[:args.max_greens]

    out_rails = []
    for pts, tags in rails:
        line = simplify(pts, 0.8)
        if len(line) >= 2:
            out_rails.append([[round(x, 1), round(z, 1)] for x, z in line])

    out_waters = []
    for pts, tags in waters:
        if not any(in_window(x, z, 200) for x, z in pts):
            continue
        ring = simplify(close_ring(pts, 0.5), 1.0)
        if len(ring) >= 3 and area(ring) > 40:
            out_waters.append([[round(x, 1), round(z, 1)] for x, z in ring])

    # ---- landmark anchors ---------------------------------------------
    # Each detailed landmark model is anchored on its real block.
    anchors = {}
    for name, (lat, lon) in LANDMARK_LATLON.items():
        x, z = proj(lat, lon)
        anchors[name] = {'x': round(x, 1), 'z': round(z, 1), 'lat': lat, 'lon': lon}
    named = sorted(b['n'] for b in out_buildings if b['n'])

    data = {
        'meta': {
            'origin': [round(origin_lat, 6), round(origin_lon, 6)],
            'scale': scale,
            'worldHalf': half,
            'bounds': {'x': [round(x0, 1), round(x1, 1)], 'z': [round(z0, 1), round(z1, 1)]},
            'reliefRealM': round(relief_real, 1),
            'relief': round(relief, 2),
            'source': 'OpenStreetMap contributors (ODbL) + Open-Elevation',
            'counts': {'buildings': len(out_buildings), 'roads': len(out_roads),
                       'greens': len(out_greens), 'rails': len(out_rails),
                       'waters': len(out_waters), 'droppedBuildings': dropped},
            'named': named,
            'anchors': anchors,
        },
        'terrain': {'n': elev_n, 'h': heights},
        'buildings': out_buildings,
        'roads': out_roads,
        'greens': out_greens,
        'rails': out_rails,
        'waters': out_waters,
    }
    os.makedirs(os.path.dirname(args.out) or '.', exist_ok=True)
    with open(args.out, 'w') as fh:
        fh.write('/* Generated by tools/build_gtb_map.py — do not edit by hand.\n'
                 '   Source: ' + data['meta']['source'] + ' */\n')
        fh.write('window.KC_DOWNTOWN_DATA = ')
        json.dump(data, fh, separators=(',', ':'))
        fh.write(';\n')
    size = os.path.getsize(args.out)
    print(f'wrote {args.out} ({size/1024:.0f} KB)')
    print(f"  origin {origin_lat:.5f}, {origin_lon:.5f}  scale {scale}")
    print(f"  buildings {len(out_buildings)} (dropped {dropped})")
    print(f"  roads {len(out_roads)} greens {len(out_greens)} rails {len(out_rails)} waters {len(out_waters)}")
    print(f"  terrain {elev_n}x{elev_n} relief {relief:.1f}u (real {relief_real:.0f} m)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--osm', default='/tmp/kc-full.json')
    parser.add_argument('--elev', default='/tmp/kc-elev-grid.json')
    parser.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'js', 'kc-downtown-data.js'))
    parser.add_argument('--max-buildings', type=int, default=2200)
    parser.add_argument('--max-greens', type=int, default=180)
    args = parser.parse_args()
    build(args)


if __name__ == '__main__':
    main()
