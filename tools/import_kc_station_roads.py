#!/usr/bin/env python3
"""Import OSM southern streets and Washington Square Park (ODbL)."""
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

PATH = Path(__file__).resolve().parents[1] / "godot/data/kc_downtown.json"
QUERY = "[out:json][timeout:90];way[highway](39.080,-94.590,39.088,-94.575);out geom;"
WIDTHS = {"motorway": 17., "trunk": 15., "primary": 13., "secondary": 11.,
          "tertiary": 9.5, "residential": 8., "unclassified": 7.5,
          "living_street": 7., "pedestrian": 6., "service": 5.}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "HeartlandKCMap/1.0"})
    with urllib.request.urlopen(req, timeout=120) as response:
        return json.load(response)


def project(node):
    return ((node["lon"] + 94.5825) * 111320 * math.cos(math.radians(39.0997)),
            -(node["lat"] - 39.0939) * 111132)


def distance(p, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dz * dz
    t = max(0., min(1., ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length)) if length else 0.
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz)


def main():
    data = json.loads(PATH.read_text())
    ways = get("https://overpass-api.de/api/interpreter?" + urllib.parse.urlencode({"data": QUERY}))["elements"]
    park = get("https://api.openstreetmap.org/api/0.6/way/132573664/full.json")["elements"]
    nodes = {e["id"]: e for e in park if e["type"] == "node"}
    park_way = next(e for e in park if e["type"] == "way")
    polygon = [[round(v, 1) for v in project(nodes[n])] for n in park_way["nodes"]]
    fountain = get("https://api.openstreetmap.org/api/0.6/way/50902100/full.json")["elements"]
    fountain_nodes = {e["id"]: e for e in fountain if e["type"] == "node"}
    fountain_way = next(e for e in fountain if e["type"] == "way")
    fountain_polygon = [[round(v, 1) for v in project(fountain_nodes[n])] for n in fountain_way["nodes"]]
    data["named_waters"] = [{"name": "Crown Center Square Fountain", "osm": "way/50902100", "p": fountain_polygon}]
    lat, lon = 39.0826681, -94.581329
    x, z = project({"lat": lat, "lon": lon})
    places = data["meta"]["map_places"]
    places[:] = [place for place in places if place.get("osm") != "relation/15011532"]
    places.append({"name": "Crown Center Square", "lat": lat, "lon": lon, "x": round(x, 1), "z": round(z, 1), "osm": "relation/15011532"})
    data["greens"] = [g for g in data["greens"] if g.get("osm") != "way/132573664"]
    data["greens"].append({"k": "park", "n": "Washington Square Park", "osm": "way/132573664", "p": polygon})
    by_name = {}
    for r in data["roads"]:
        for a, b in zip(r["p"], r["p"][1:]):
            if max(a[1], b[1]) >= 640 and min(a[1], b[1]) <= 840:
                by_name.setdefault(r.get("n", ""), []).append((a, b))
    additions = []
    for way in ways:
        tags = way.get("tags", {})
        kind = tags.get("highway")
        if kind not in WIDTHS:
            continue
        name = tags.get("name", "")[:34]
        pts = [project(p) for p in way.get("geometry", [])]
        current = []
        def finish():
            nonlocal current
            if len(current) > 1:
                record = {"w": WIDTHS[kind], "k": kind, "n": name, "p": current,
                          "osm": "way/" + str(way["id"])}
                if tags.get("bridge") and tags["bridge"] != "no":
                    record["bridge"] = True
                additions.append(record)
            current = []
        for a, b in zip(pts, pts[1:]):
            steps = max(1, math.ceil(math.dist(a, b) / 10))
            for i in range(steps):
                p = (a[0] + (b[0]-a[0])*i/steps, a[1] + (b[1]-a[1])*i/steps)
                q = (a[0] + (b[0]-a[0])*(i+1)/steps, a[1] + (b[1]-a[1])*(i+1)/steps)
                mid = ((p[0]+q[0])/2, (p[1]+q[1])/2)
                duplicate = mid[1] < 640 or any(distance(mid, x, y) < 3 for x, y in by_name.get(name, []))
                if duplicate:
                    finish()
                    continue
                start = [round(v, 1) for v in p]
                end = [round(v, 1) for v in q]
                if not current:
                    current.append(start)
                if end != current[-1]:
                    current.append(end)
        finish()
    data["station_roads"] = additions
    data["meta"]["station_roads_source"] = "OSM highway ways south of the original extract; overlap filtered, ODbL"
    data["meta"]["counts"]["station_roads"] = len(additions)
    data["meta"]["counts"]["greens"] = len(data["greens"])
    PATH.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    print("Imported", len(additions), "station road fragments and Washington Square Park")


if __name__ == "__main__":
    main()
