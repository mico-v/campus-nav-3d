#!/usr/bin/env python3
"""Refresh shapes for already-linked OSM buildings, preserving their schematic centers.
Input: map.json from the OSM API (GeoJSON is not this API's response format).
Run from the repository root: python scripts/refresh-shihu-footprints.py /path/to/map.json
"""
import json
import math
import re
import sys
from pathlib import Path

PACK = Path("packs/usts-tianping/campus.json")
# Approximate common rotation and scale of the legacy drawing, fitted against
# geographically distributed matching OSM building IDs. Not a GPS conversion.
SCALE = 0.556
ROTATION = math.radians(-3)
SOURCE = "https://www.openstreetmap.org/way/"
NORTH_METRES = 111195
# Registered shapes would intersect authored schematic access links. Keep the
# existing compatible footprint until the geometry and links can be surveyed.
HOLD_FOR_ROUTE_REVIEW = {
    "osm-building-356627207",
    "osm-building-920093715",
    "osm-building-1496902327",
    "osm-named-356627226",
    "osm-building-920093717",
    "osm-building-1017326420",
    "osm-building-1496902332",
}


def area(points):
    loop = zip(points, points[1:] + points[:1])
    return abs(sum(x1 * z2 - x2 * z1 for (x1, z1), (x2, z2) in loop)) / 2


def dims(points):
    xs, zs = zip(*points)
    return max(xs) - min(xs), max(zs) - min(zs)


def features(osm_file):
    elements = json.loads(Path(osm_file).read_text())["elements"]
    nodes = {item["id"]: item for item in elements if item["type"] == "node"}
    return nodes, {item["id"]: item for item in elements if item["type"] == "way"}


def refresh(building, nodes, ways):
    if building["id"] in HOLD_FOR_ROUTE_REVIEW:
        return False
    match = re.fullmatch(r"osm-(?:building|named)-(\d+)", building["id"])
    if not match or building.get("floors") or building.get("entrance"):
        return False
    way = ways.get(int(match[1]))
    if not way or way.get("tags", {}).get("building") in (None, "no"):
        return False
    refs = way["nodes"]
    if len(refs) < 4 or refs[0] != refs[-1] or not all(i in nodes for i in refs):
        return False
    refs = refs[:-1]
    if len(refs) != len(set(refs)):
        return False
    coords = [(nodes[i]["lon"], nodes[i]["lat"]) for i in refs]
    lon0 = (min(x for x, _ in coords) + max(x for x, _ in coords)) / 2
    lat0 = (min(z for _, z in coords) + max(z for _, z in coords)) / 2
    east = NORTH_METRES * math.cos(math.radians(lat0))
    rotation = complex(math.cos(ROTATION), math.sin(ROTATION))
    local = [complex((lon - lon0) * east, (lat0 - lat) * NORTH_METRES) / (rotation * SCALE)
             for lon, lat in coords]
    ox, oz = building["position"]
    ring = [[round(ox + p.real, 3), round(oz + p.imag, 3)] for p in local]
    original = building.get("footprint") or []
    if len(original) < 3 or area(original) <= 0 or area(ring) <= 0:
        return False
    new_w, new_d = dims(ring)
    old_w, old_d = dims(original)
    if min(old_w, old_d) < 1:
        return False
    if not (0.50 <= area(ring) / area(original) <= 1.65
            and 0.55 <= new_w / old_w <= 1.45 and 0.55 <= new_d / old_d <= 1.45):
        return False  # identity / building-change mismatch needs manual review
    building["footprint"] = ring
    building["size"] = [round(new_w, 3), round(new_d, 3)]
    building["footprintSource"] = SOURCE + str(way["id"])
    return True


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    nodes, ways = features(sys.argv[1])
    pack = json.loads(PACK.read_text())
    refreshed = [building["id"] for building in pack["buildings"] if refresh(building, nodes, ways)]
    # 'places' is a legacy mirror. Keep only existing mirrored entries in sync.
    by_id = {building["id"]: building for building in pack["buildings"] if building["id"] in refreshed}
    for place in pack.get("places", []):
        if place["id"] in by_id:
            for key in ("footprint", "size", "footprintSource"):
                place[key] = by_id[place["id"]][key]
    PACK.write_text(json.dumps(pack, ensure_ascii=False, indent=2) + "\n")
    print(f"Refreshed {len(refreshed)} linked building shapes: " + ", ".join(refreshed))


if __name__ == "__main__":
    main()
