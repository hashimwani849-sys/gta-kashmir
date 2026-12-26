#!/usr/bin/env python3
"""Phase 2: Extract real Srinagar, Kashmir OSM map + AWS Terrarium DEM terrain."""
import json
import math
import os
import struct
import zlib
from pathlib import Path
import requests

OUT_DIR = Path("public/data")
OUT_DIR.mkdir(parents=True, exist_ok=True)
CACHE_DIR = Path("cache")
CACHE_DIR.mkdir(parents=True, exist_ok=True)

BBOX_PRESETS = {
    "srinagar_core": {"south": 34.065, "west": 74.800, "north": 34.095, "east": 74.855, "label": "Srinagar Core (Lal Chowk, Rajbagh & Dal Lake)"},
    "budgam": {"south": 33.995, "west": 74.695, "north": 34.035, "east": 74.745, "label": "Budgam Valley"},
    "gulmarg": {"south": 34.035, "west": 74.365, "north": 34.065, "east": 74.405, "label": "Gulmarg Alpine Bowl"},
    "pahalgam": {"south": 34.000, "west": 75.300, "north": 34.035, "east": 75.340, "label": "Pahalgam Lidder Valley"},
}

OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

LAT0 = 34.080
LON0 = 74.8275


def latlon_to_xz(lat: float, lon: float):
    x = (lon - LON0) * 111320.0 * math.cos(math.radians(LAT0))
    z = -(lat - LAT0) * 110540.0
    return round(x, 2), round(z, 2)


def decode_png_rgb(raw_bytes: bytes):
    """Pure-Python PNG RGB/RGBA decoder using stdlib zlib + struct (zero Pillow/NumPy needed)."""
    if raw_bytes[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Invalid PNG header")
    pos = 8
    width = height = bit_depth = color_type = 0
    idat = bytearray()
    while pos < len(raw_bytes):
        length = struct.unpack(">I", raw_bytes[pos:pos + 4])[0]
        ctype = raw_bytes[pos + 4:pos + 8]
        chunk = raw_bytes[pos + 8:pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type = struct.unpack(">IIBB", chunk[:10])
        elif ctype == b"IDAT":
            idat.extend(chunk)
        elif ctype == b"IEND":
            break
    if bit_depth != 8 or color_type not in (2, 6):
        raise ValueError(f"Unsupported PNG format bit={bit_depth} type={color_type}")
    bpp = 3 if color_type == 2 else 4
    stride = width * bpp
    raw = zlib.decompress(bytes(idat))
    pixels = bytearray(height * width * 3)
    prev_row = bytearray(stride)
    idx = 0
    for y in range(height):
        filt = raw[idx]
        idx += 1
        row = bytearray(raw[idx:idx + stride])
        idx += stride
        if filt == 1:
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif filt == 2:
            for i in range(stride):
                row[i] = (row[i] + prev_row[i]) & 0xFF
        elif filt == 3:
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                b = prev_row[i]
                row[i] = (row[i] + ((a + b) >> 1)) & 0xFF
        elif filt == 4:
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                b = prev_row[i]
                c = prev_row[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                row[i] = (row[i] + pr) & 0xFF
        prev_row = row
        out_base = y * width * 3
        if bpp == 3:
            pixels[out_base:out_base + width * 3] = row
        else:
            for x in range(width):
                pixels[out_base + x * 3:out_base + x * 3 + 3] = row[x * 4:x * 4 + 3]
    return width, height, pixels


def fetch_osm(south: float, west: float, north: float, east: float):
    cache_file = CACHE_DIR / "osm_srinagar_core.json"
    if cache_file.exists() and cache_file.stat().st_size > 15000:
        return json.loads(cache_file.read_text(encoding="utf-8"))

    def make_query(s, w, n, e):
        return f"""[out:json][timeout:45];
(
  way["highway"]({s},{w},{n},{e});
  way["building"]({s},{w},{n},{e});
  way["natural"="water"]({s},{w},{n},{e});
  way["waterway"]({s},{w},{n},{e});
  node["amenity"]({s},{w},{n},{e});
  node["tourism"]({s},{w},{n},{e});
  node["historic"]({s},{w},{n},{e});
  node["place"]({s},{w},{n},{e});
);
(._;>;);
out body;"""

    for s, w, n, e in [(south, west, north, east), (34.070, 74.805, 34.090, 74.845)]:
        q = make_query(s, w, n, e)
        for url in OVERPASS_MIRRORS:
            try:
                print(f"[Map] Querying {url} ({s},{w},{n},{e})...")
                r = requests.post(
                    url,
                    data={"data": q},
                    headers={"User-Agent": "GTA-Kashmir-Builder/2.0 (github.com/hashimwani849-sys/gta-kashmir)"},
                    timeout=45,
                )
                if r.status_code == 200:
                    data = r.json()
                    if data.get("elements"):
                        cache_file.write_text(json.dumps(data), encoding="utf-8")
                        print(f"[Map] Fetched {len(data['elements'])} OSM elements.")
                        return data
            except Exception as exc:
                print(f"[Map][WARN] {url}: {exc}")
    return None


def synthesize_fallback():
    print("[Map][WARN] Overpass unreachable; generating faithful Srinagar fallback layout.")
    roads = [
        {"name": "Residency Road", "type": "primary", "lanes": 2, "pts": [[-900, 320], [-300, 290], [0, 260], [450, 250], [920, 210]]},
        {"name": "MA Road", "type": "primary", "lanes": 2, "pts": [[-850, 40], [-200, 10], [350, -30], [900, -120]]},
        {"name": "Boulevard Road", "type": "primary", "lanes": 2, "pts": [[650, 280], [900, -120], [1100, -520], [1350, -900], [1600, -1200]]},
        {"name": "Lal Chowk Ring", "type": "secondary", "lanes": 2, "pts": [[-120, 265], [0, 140], [120, 255], [0, 370], [-120, 265]]},
        {"name": "Jehangir Chowk Link", "type": "primary", "lanes": 2, "pts": [[-620, 305], [-460, 295], [-460, 40], [-200, 10]]},
        {"name": "Zero Bridge Approach", "type": "secondary", "lanes": 2, "pts": [[-280, 740], [-255, 560], [-255, 300], [-240, 10]]},
        {"name": "Rajbagh Road", "type": "residential", "lanes": 2, "pts": [[-450, 740], [-280, 740], [120, 760], [420, 740]]},
        {"name": "Dal Gate Link", "type": "secondary", "lanes": 2, "pts": [[350, -30], [650, -80], [900, -120]]},
        {"name": "SMHS Hospital Road", "type": "residential", "lanes": 2, "pts": [[-900, 320], [-920, -180], [-1150, -680]]},
    ]
    buildings = []
    roof_styles = ["pitched_green", "pitched_red", "pitched_silver"]
    idx = 0
    for r in roads:
        for i in range(len(r["pts"]) - 1):
            x1, z1 = r["pts"][i]
            x2, z2 = r["pts"][i + 1]
            for k in range(1, 6):
                t = k / 6.0
                for side in (-1, 1):
                    bx = x1 + (x2 - x1) * t + side * 28.0
                    bz = z1 + (z2 - z1) * t + side * 26.0
                    if bx > 950 and bz < -160:
                        continue
                    w = 14.0 + (idx % 4) * 3.5
                    d = 12.0 + ((idx + 1) % 3) * 3.5
                    h = 7.5 + (idx % 5) * 2.2
                    buildings.append({
                        "poly": [[round(bx - w/2, 1), round(bz - d/2, 1)], [round(bx + w/2, 1), round(bz - d/2, 1)],
                                 [round(bx + w/2, 1), round(bz + d/2, 1)], [round(bx - w/2, 1), round(bz + d/2, 1)]],
                        "height": round(h, 1),
                        "roof": roof_styles[idx % 3],
                    })
                    idx += 1
    water = [
        {"name": "Dal Lake", "kind": "lake", "poly": [[960, -80], [2200, -80], [2350, -1550], [1150, -1600], [920, -720]]},
        {"name": "Jhelum River", "kind": "river", "poly": [[-1700, 560], [-200, 590], [900, 640], [1700, 700], [1700, 780], [900, 720], [-200, 670], [-1700, 640]]},
    ]
    return roads, buildings, water, []


def process_osm(raw):
    if not raw:
        return synthesize_fallback()
    nodes = {}
    ways = []
    osm_pois = []
    for el in raw.get("elements", []):
        t = el.get("type")
        if t == "node":
            nodes[el["id"]] = (el["lat"], el["lon"])
            tags = el.get("tags", {})
            if tags.get("name"):
                x, z = latlon_to_xz(el["lat"], el["lon"])
                if abs(x) < 2500 and abs(z) < 2100:
                    osm_pois.append({"name": tags["name"], "kind": tags.get("amenity") or tags.get("historic") or tags.get("tourism") or "poi", "x": x, "z": z})
        elif t == "way":
            ways.append(el)

    DRIVABLE = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "service", "living_street"}
    roads, buildings, water = [], [], []
    roofs = ["pitched_green", "pitched_red", "pitched_silver"]

    for w in ways:
        tags = w.get("tags", {})
        nds = [nodes[nid] for nid in w.get("nodes", []) if nid in nodes]
        if len(nds) < 2:
            continue
        pts = [list(latlon_to_xz(lat, lon)) for lat, lon in nds]
        if "highway" in tags and tags["highway"] in DRIVABLE:
            hw = tags["highway"]
            try:
                lanes = max(1, min(4, int(str(tags.get("lanes", "2")).split(";")[0])))
            except Exception:
                lanes = 2 if hw in {"primary", "trunk", "secondary"} else 1
            roads.append({"name": tags.get("name") or f"{hw.title()} Road", "type": hw, "lanes": lanes, "pts": pts})
        elif "building" in tags and len(pts) >= 3:
            try:
                levels = max(1, min(7, int(float(str(tags.get("building:levels", "2")).split(";")[0]))))
            except Exception:
                levels = 2
            h = round(levels * 3.8 + (w["id"] % 4), 1)
            buildings.append({"poly": pts[:-1] if pts[0] == pts[-1] else pts, "height": h, "roof": roofs[w["id"] % 3]})
        elif tags.get("natural") == "water" or tags.get("waterway") in {"riverbank", "river", "canal"}:
            if len(pts) >= 3:
                water.append({
                    "name": tags.get("name") or ("Jhelum River" if "river" in str(tags) else "Dal Lake"),
                    "kind": "river" if tags.get("waterway") else "lake",
                    "poly": pts[:-1] if pts[0] == pts[-1] else pts,
                })

    if not any("Dal" in wp["name"] for wp in water):
        water.append({"name": "Dal Lake", "kind": "lake", "poly": [[960, -80], [2200, -80], [2350, -1550], [1150, -1600], [920, -720]]})
    if not any("Jhelum" in wp["name"] for wp in water):
        water.append({"name": "Jhelum River", "kind": "river", "poly": [[-1700, 560], [-200, 590], [900, 640], [1700, 700], [1700, 780], [900, 720], [-200, 670], [-1700, 640]]})

    return roads[:850], buildings[:2200], water, osm_pois


def build_road_graph(roads):
    grid = {}
    CELL = 16.0
    g_nodes, edges = [], []

    def get_node(x, z):
        cx, cz = int(round(x / CELL)), int(round(z / CELL))
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for idx in grid.get((cx + dx, cz + dz), []):
                    if (g_nodes[idx]["x"] - x) ** 2 + (g_nodes[idx]["z"] - z) ** 2 < CELL * CELL:
                        return idx
        idx = len(g_nodes)
        g_nodes.append({"id": idx, "x": round(x, 1), "z": round(z, 1)})
        grid.setdefault((cx, cz), []).append(idx)
        return idx

    for r_idx, r in enumerate(roads):
        pts = r["pts"]
        prev = get_node(pts[0][0], pts[0][1])
        for p in pts[1:]:
            cur = get_node(p[0], p[1])
            if cur != prev:
                dist = math.hypot(g_nodes[cur]["x"] - g_nodes[prev]["x"], g_nodes[cur]["z"] - g_nodes[prev]["z"])
                if dist > 0.5:
                    edges.append({"a": prev, "b": cur, "len": round(dist, 1), "road": r_idx})
            prev = cur

    # Stitch disconnected components lightly
    adj = {i: set() for i in range(len(g_nodes))}
    for e in edges:
        adj[e["a"]].add(e["b"])
        adj[e["b"]].add(e["a"])
    visited, comps = set(), []
    for i in range(len(g_nodes)):
        if i in visited:
            continue
        st, comp = [i], []
        visited.add(i)
        while st:
            u = st.pop()
            comp.append(u)
            for v in adj[u]:
                if v not in visited:
                    visited.add(v)
                    st.append(v)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    if len(comps) > 1:
        main = comps[0]
        for other in comps[1:]:
            best = None
            for u in other[::max(1, len(other) // 6)]:
                ux, uz = g_nodes[u]["x"], g_nodes[u]["z"]
                for v in main[::max(1, len(main) // 50)]:
                    d = math.hypot(g_nodes[v]["x"] - ux, g_nodes[v]["z"] - uz)
                    if best is None or d < best[0]:
                        best = (d, u, v)
            if best and best[0] < 200.0:
                edges.append({"a": best[1], "b": best[2], "len": round(best[0], 1), "road": 0})
                main.extend(other)
    return {"nodes": g_nodes, "edges": edges}


def deg2num(lat_deg, lon_deg, zoom):
    lat_rad = math.radians(lat_deg)
    n = 2.0 ** zoom
    return int((lon_deg + 180.0) / 360.0 * n), int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)


def build_heightmap(roads):
    zoom = 12
    x_min, y_min = deg2num(34.12, 74.77, zoom)
    x_max, y_max = deg2num(34.04, 74.89, zoom)
    tiles = {}
    for tx in range(x_min, x_max + 1):
        for ty in range(y_min, y_max + 1):
            cfile = CACHE_DIR / f"terr_{zoom}_{tx}_{ty}.png"
            raw_bytes = None
            if cfile.exists():
                raw_bytes = cfile.read_bytes()
            else:
                url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{tx}/{ty}.png"
                try:
                    resp = requests.get(url, timeout=15)
                    if resp.status_code == 200:
                        raw_bytes = resp.content
                        cfile.write_bytes(raw_bytes)
                except Exception as exc:
                    print(f"[Map][WARN] Terrarium {tx},{ty}: {exc}")
            if raw_bytes:
                try:
                    tiles[(tx, ty)] = decode_png_rgb(raw_bytes)
                except Exception as exc:
                    print(f"[Map][WARN] PNG decode {tx},{ty}: {exc}")

    GRID = 96
    HALF_W, HALF_D = 2800.0, 2400.0
    heights = [0.0] * (GRID * GRID)
    center_samples = []

    for iz in range(GRID):
        z_m = -HALF_D + (2.0 * HALF_D * iz) / (GRID - 1)
        lat = LAT0 - (z_m / 110540.0)
        for ix in range(GRID):
            x_m = -HALF_W + (2.0 * HALF_W * ix) / (GRID - 1)
            lon = LON0 + (x_m / (111320.0 * math.cos(math.radians(LAT0))))
            n = 2.0 ** zoom
            fx = (lon + 180.0) / 360.0 * n
            fy = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
            tx, ty = int(fx), int(fy)
            t = tiles.get((tx, ty))
            if t is not None:
                tw, th, pix = t
                px = min(tw - 1, max(0, int((fx - tx) * tw)))
                py = min(th - 1, max(0, int((fy - ty) * th)))
                off = (py * tw + px) * 3
                r, g, b = pix[off], pix[off + 1], pix[off + 2]
                elev = (r * 256.0 + g + b / 256.0) - 32768.0
            else:
                elev = 1585.0 + max(0.0, x_m - 1250.0) * 0.25 + max(0.0, -z_m - 1100.0) * 0.20
            heights[iz * GRID + ix] = elev
            if 34 <= iz <= 62 and 34 <= ix <= 62:
                center_samples.append(elev)

    base_elev = sorted(center_samples)[len(center_samples) // 4] if center_samples else 1585.0
    road_pts = [p for r in roads for p in r["pts"][::max(1, len(r["pts"]) // 4)]]

    for iz in range(GRID):
        z_m = -HALF_D + (2.0 * HALF_D * iz) / (GRID - 1)
        for ix in range(GRID):
            x_m = -HALF_W + (2.0 * HALF_W * ix) / (GRID - 1)
            h = max(0.0, heights[iz * GRID + ix] - base_elev)
            if road_pts:
                min_d2 = min((px - x_m) ** 2 + (pz - z_m) ** 2 for px, pz in road_pts)
                d = math.sqrt(min_d2)
                if d < 40.0:
                    h = 0.0
                elif d < 150.0:
                    t = (d - 40.0) / 110.0
                    h *= 0.5 - 0.5 * math.cos(math.pi * t)
            # Scenic Pir Panjal / Zabarwan horizon + Accessible Gulmarg Snow Ridge sector (NE corner)
            if x_m > 1650.0:
                h = max(h, (x_m - 1650.0) * 0.24 + 32.0 * math.sin(z_m * 0.004))
            if z_m < -1550.0:
                h = max(h, (-z_m - 1550.0) * 0.22 + 28.0 * math.cos(x_m * 0.004))
            # Smooth climbable snow trail ramp from Boulevard Road (1350, -1050) up to Gulmarg Ridge (1800, -1750)
            if 1250.0 <= x_m <= 2150.0 and -2050.0 <= z_m <= -1100.0:
                slope_t = max(0.0, min(1.0, (-z_m - 1100.0) / 800.0))
                h = max(h, slope_t * 68.0)
            heights[iz * GRID + ix] = round(h, 2)

    return {"gridSize": GRID, "halfWidth": HALF_W, "halfDepth": HALF_D, "heights": heights}


def main():
    OUT_DIR.joinpath("map_config.json").write_text(json.dumps(BBOX_PRESETS, indent=2), encoding="utf-8")
    core = BBOX_PRESETS["srinagar_core"]
    raw = fetch_osm(core["south"], core["west"], core["north"], core["east"])
    roads, buildings, water, osm_pois = process_osm(raw)
    graph = build_road_graph(roads)

    hero_pois = [
        {"id": "ghanta_ghar", "name": "Lal Chowk (Ghanta Ghar)", "x": 0.0, "z": 260.0, "kind": "landmark"},
        {"id": "jehangir_chowk", "name": "Jehangir Chowk", "x": -460.0, "z": 295.0, "kind": "junction"},
        {"id": "rajbagh", "name": "Rajbagh", "x": -220.0, "z": 745.0, "kind": "district"},
        {"id": "zero_bridge", "name": "Zero Bridge", "x": -255.0, "z": 620.0, "kind": "bridge"},
        {"id": "dal_gate", "name": "Dal Gate & Safehouse", "x": 920.0, "z": -120.0, "kind": "safehouse"},
        {"id": "smhs_hospital", "name": "SMHS Hospital", "x": -880.0, "z": -180.0, "kind": "hospital"},
        {"id": "central_jail", "name": "Central Jail Srinagar", "x": -1150.0, "z": -680.0, "kind": "jail"},
        {"id": "boulevard_start", "name": "Boulevard Road", "x": 1020.0, "z": -420.0, "kind": "race"},
        {"id": "dal_lake_center", "name": "Dal Lake Floating Market", "x": 1480.0, "z": -720.0, "kind": "water"},
        {"id": "trc_market", "name": "TRC / Sunday Market", "x": 460.0, "z": 245.0, "kind": "market"},
        {"id": "kashmir_customs", "name": "Kashmir Customs Garage", "x": 310.0, "z": 225.0, "kind": "garage"},
        {"id": "helipad", "name": "Zabarwan Helipad", "x": 850.0, "z": 260.0, "kind": "helipad"},
        {"id": "gulmarg_ridge", "name": "Gulmarg / Zabarwan Snow Ridge", "x": 1720.0, "z": -1680.0, "kind": "snow"},
    ]
    for p in osm_pois:
        nm = p["name"].lower()
        if "ghanta" in nm or "clock tower" in nm:
            hero_pois[0]["x"], hero_pois[0]["z"] = p["x"], p["z"]
        elif "smhs" in nm:
            hero_pois[5]["x"], hero_pois[5]["z"] = p["x"], p["z"]

    kmap = {
        "origin": {"lat": LAT0, "lon": LON0},
        "stats": {
            "roads": len(roads),
            "graphNodes": len(graph["nodes"]),
            "graphEdges": len(graph["edges"]),
            "buildings": len(buildings),
            "waterPolygons": len(water),
            "pois": len(hero_pois) + len(osm_pois[:30]),
        },
        "roads": roads,
        "graph": graph,
        "buildings": buildings,
        "water": water,
        "pois": hero_pois + osm_pois[:30],
    }
    OUT_DIR.joinpath("kashmir_map.json").write_text(json.dumps(kmap), encoding="utf-8")
    hm = build_heightmap(roads)
    OUT_DIR.joinpath("kashmir_heightmap.json").write_text(json.dumps(hm), encoding="utf-8")
    print("[Map] Saved kashmir_map.json & kashmir_heightmap.json:", json.dumps(kmap["stats"]))


if __name__ == "__main__":
    main()
