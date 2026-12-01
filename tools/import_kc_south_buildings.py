#!/usr/bin/env python3
"""Import southern Kansas City OSM building footprints into the Godot map (ODbL)."""
import json
import math
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

DATA_PATH = Path(__file__).resolve().parents[1] / "godot/data/kc_downtown.json"
MAP_URL = "https://api.openstreetmap.org/api/0.6/map?bbox=-94.600,39.077,-94.560,39.089"
USER_AGENT = "HeartlandKCMap/1.0 (OSM southern building import)"
MIN_SOUTH_Z = 650.0


def project(lat: float, lon: float) -> tuple[float, float]:
    return ((lon + 94.5825) * 111320.0 * math.cos(math.radians(39.0997)),
            -(lat - 39.0939) * 111132.0)


def polygon_center(points: list[tuple[float, float]]) -> tuple[float, float]:
    area2 = 0.0
    cx = 0.0
    cz = 0.0
    for a, b in zip(points, points[1:] + points[:1]):
        cross = a[0] * b[1] - b[0] * a[1]
        area2 += cross
        cx += (a[0] + b[0]) * cross
        cz += (a[1] + b[1]) * cross
    if abs(area2) < 0.01:
        return (sum(p[0] for p in points) / len(points),
                sum(p[1] for p in points) / len(points))
    return (cx / (3.0 * area2), cz / (3.0 * area2))


def footprint_box(points: list[tuple[float, float]]) -> tuple[float, float, float, float, float]:
    mx = sum(p[0] for p in points) / len(points)
    mz = sum(p[1] for p in points) / len(points)
    xx = sum((p[0] - mx) ** 2 for p in points) / len(points)
    zz = sum((p[1] - mz) ** 2 for p in points) / len(points)
    xz = sum((p[0] - mx) * (p[1] - mz) for p in points) / len(points)
    theta = 0.5 * math.atan2(2.0 * xz, xx - zz)
    co = math.cos(theta)
    si = math.sin(theta)
    along = [(p[0] - mx) * co + (p[1] - mz) * si for p in points]
    across = [-(p[0] - mx) * si + (p[1] - mz) * co for p in points]
    amin, amax = min(along), max(along)
    bmin, bmax = min(across), max(across)
    local_a = (amin + amax) * 0.5
    local_b = (bmin + bmax) * 0.5
    center_x = mx + local_a * co - local_b * si
    center_z = mz + local_a * si + local_b * co
    return center_x, center_z, amax - amin, bmax - bmin, -math.degrees(theta)


def sample_terrain(data: dict, x: float, z: float) -> float:
    bounds = data["meta"]["bounds"]
    xmin, xmax = sorted(map(float, bounds["x"]))
    zmin, zmax = sorted(map(float, bounds["z"]))
    grid = list(reversed(data["terrain"]["h"]))
    n = int(data["terrain"]["n"])
    segments = n - 1
    fx = (x - xmin) / (xmax - xmin) * segments
    fz = (z - zmin) / (zmax - zmin) * segments
    ix = max(0, min(segments - 1, int(fx)))
    iz = max(0, min(segments - 1, int(fz)))
    tx = fx - ix
    tz = fz - iz
    h00, h10 = float(grid[iz][ix]), float(grid[iz][ix + 1])
    h01, h11 = float(grid[iz + 1][ix]), float(grid[iz + 1][ix + 1])
    return (1.0 - tz) * ((1.0 - tx) * h00 + tx * h10) + tz * ((1.0 - tx) * h01 + tx * h11)


def height_from_tags(tags: dict[str, str]) -> float:
    for key in ("height", "building:height"):
        raw = tags.get(key, "").strip().lower().replace("meters", "").replace("meter", "").replace("m", "").strip()
        try:
            return max(3.0, float(raw.split(";")[0]))
        except (ValueError, IndexError):
            pass
    try:
        levels = float(tags.get("building:levels", "").split(";")[0])
        if levels > 0.0:
            return max(3.0, levels * 3.2)
    except (ValueError, IndexError):
        pass
    kind = tags.get("building", "")
    return 9.0 if kind in ("commercial", "office", "industrial", "retail", "hospital", "train_station") else 6.5


def main() -> None:
    data = json.loads(DATA_PATH.read_text())
    request = urllib.request.Request(MAP_URL, headers={"User-Agent": USER_AGENT})
    root = ET.fromstring(urllib.request.urlopen(request, timeout=120).read())
    nodes = {node.attrib["id"]: (float(node.attrib["lat"]), float(node.attrib["lon"]))
             for node in root.findall("node")}
    bounds = data["meta"]["bounds"]
    xmin, xmax = sorted(map(float, bounds["x"]))
    zmin, zmax = sorted(map(float, bounds["z"]))
    existing = [(float(b.get("x", 0.0)), float(b.get("z", 0.0))) for b in data["buildings"]]
    imported = []
    seen_ids = {str(b.get("osm", "")) for b in data["buildings"]}
    for way in root.findall("way"):
        tags = {tag.attrib["k"]: tag.attrib["v"] for tag in way.findall("tag")}
        if "building" not in tags or tags["building"] == "no":
            continue
        refs = [nd.attrib["ref"] for nd in way.findall("nd")]
        if len(refs) < 4 or refs[0] != refs[-1] or any(ref not in nodes for ref in refs):
            continue
        osm_id = "way/" + way.attrib["id"]
        if osm_id in seen_ids:
            continue
        polygon = [project(*nodes[ref]) for ref in refs[:-1]]
        if len(polygon) < 3:
            continue
        center_x, center_z = polygon_center(polygon)
        if center_z < MIN_SOUTH_Z or not (xmin <= center_x <= xmax and zmin <= center_z <= zmax):
            continue
        x, z, width, depth, rotation = footprint_box(polygon)
        if min(width, depth) < 2.0 or max(width, depth) > 400.0:
            continue
        if any(math.hypot(center_x - old_x, center_z - old_z) < 3.0 for old_x, old_z in existing):
            continue
        record = {
            "x": round(x, 1), "z": round(z, 1),
            "w": round(width, 1), "d": round(depth, 1),
            "h": round(height_from_tags(tags), 1), "r": round(rotation, 1),
            "f": round(sample_terrain(data, x, z), 2),
            "k": tags["building"], "osm": osm_id,
        }
        if tags.get("name"):
            record["n"] = tags["name"][:60]
        imported.append(record)
        existing.append((center_x, center_z))
        seen_ids.add(osm_id)
    data["buildings"].extend(imported)
    data["meta"]["counts"]["buildings"] = len(data["buildings"])
    data["meta"]["south_buildings_source"] = (
        "OpenStreetMap API map endpoint, bbox -94.600,39.077,-94.560,39.089; "
        "closed building ways with centroids south of z=650m, terrain-seated low-poly boxes; ODbL"
    )
    DATA_PATH.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    print("Imported", len(imported), "south OSM buildings; total", len(data["buildings"]))
    print("South centroids", sum(float(b.get("z", 0.0)) >= MIN_SOUTH_Z for b in data["buildings"]))


if __name__ == "__main__":
    main()
