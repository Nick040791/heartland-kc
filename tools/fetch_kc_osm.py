#!/usr/bin/env python3
"""Fetch the OpenStreetMap extract used to build the Downtown KC map.

Grabs every building footprint, street, park, railway and water polygon inside
the downtown bounding box with Overpass (data (c) OpenStreetMap contributors,
ODbL). The result feeds tools/build_gtb_map.py.

Usage:
    python3 tools/fetch_kc_osm.py --out /tmp/kc-full.json
"""
import argparse
import json
import urllib.parse
import urllib.request

# Slightly wider than the playable square so the horizon is filled.
BBOX = (39.0880, -94.6000, 39.1120, -94.5600)  # south, west, north, east
OVERPASS = 'https://overpass-api.de/api/interpreter'
QUERY = (
    '[out:json][timeout:200];'
    '('
    'way["building"]({s},{w},{n},{e});'
    'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|pedestrian|living_street|service)$"]({s},{w},{n},{e});'
    'way["leisure"~"^(park|garden|pitch|playground)$"]({s},{w},{n},{e});'
    'way["landuse"~"^(grass|forest|recreation_ground|cemetery|railway)$"]({s},{w},{n},{e});'
    'way["railway"="rail"]({s},{w},{n},{e});'
    'way["natural"="water"]({s},{w},{n},{e});'
    'way["waterway"="river"]({s},{w},{n},{e});'
    ');out geom;'
)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', default='/tmp/kc-full.json')
    parser.add_argument('--timeout', type=int, default=240)
    args = parser.parse_args()

    south, west, north, east = BBOX
    query = QUERY.format(s=south, w=west, n=north, e=east)
    body = urllib.parse.urlencode({'data': query}).encode()
    req = urllib.request.Request(
        OVERPASS,
        data=body,
        headers={'User-Agent': 'heartland-kc-map/1.0 (game map build)'},
    )
    with urllib.request.urlopen(req, timeout=args.timeout) as response:
        payload = response.read()
    parsed = json.loads(payload)
    with open(args.out, 'wb') as fh:
        fh.write(payload)
    counts = {}
    for element in parsed['elements']:
        tags = element.get('tags') or {}
        for key in ('building', 'highway', 'leisure', 'landuse', 'railway', 'natural', 'waterway'):
            if key in tags:
                counts[key] = counts.get(key, 0) + 1
                break
    print(f'wrote {args.out} ({len(payload)/1024:.0f} KB)')
    for key, count in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f'  {key}: {count}')


if __name__ == '__main__':
    main()
