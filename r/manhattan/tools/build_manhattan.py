"""Phase 2-5 Builder: Converts real NYC Open Data (buildings, CSCL streets, parks, hydrography,
2015 street trees) + AWS Terrarium DEM + landmark exclusions into:
  - assets/city/chunks/tile_{cx}_{cz}.glb  (500m x 500m Manhattan chunks, walls/roofs/roads/parks)
  - assets/city/manhattan_land.glb         (accurate Manhattan island + shoreline landmass w/ seawalls)
  - assets/city/manifest.json              (chunk list, bounds, landmark list, origin)
  - assets/data/colliders.json             (2D building footprint colliders for 60 FPS driving)
  - assets/data/traffic_lanes.json         (real CSCL street segments for NYC taxi/police traffic!)
  - assets/data/props_placements.json      (streetlights, trees, traffic lights, hydrants, carts, subways)
  - assets/data/minimap.png                (crisp real Manhattan minimap raster!)

Run with --colliders-only to rewrite just colliders.json.
"""
import json
import math
import os
import sys
import time
import numpy as np
from PIL import Image, ImageDraw
import trimesh
from shapely.geometry import shape, LineString, MultiLineString, Polygon, MultiPolygon
from shapely.ops import unary_union
import mapbox_earcut as earcut

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "assets", "raw")
CITY_OUT = os.path.join(ROOT, "assets", "city")
CHUNKS_OUT = os.path.join(CITY_OUT, "chunks")
DATA_OUT = os.path.join(ROOT, "assets", "data")
os.makedirs(CHUNKS_OUT, exist_ok=True)
os.makedirs(DATA_OUT, exist_ok=True)

# Coordinate anchor: Times Square (matches src/config.js EXACTLY!)
ORIGIN_LAT = 40.7580
ORIGIN_LON = -73.9855
M_PER_LAT = 111132.92
M_PER_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))
FT_TO_M = 0.3048
CHUNK = 500.0

# Playable core crop in local meters (covers Battery Park -> 86th St, Hudson -> East River!)
MIN_X, MAX_X = -3200.0, 4200.0
MIN_Z, MAX_Z = -3200.0, 6600.0


def ll_to_xz(lon, lat):
    return (lon - ORIGIN_LON) * M_PER_LON, -(lat - ORIGIN_LAT) * M_PER_LAT


def load_landmark_exclusions():
    mpath = os.path.join(CITY_OUT, "landmarks", "nyc_landmarks_manifest.json")
    excls = []
    if not os.path.exists(mpath):
        return excls
    data = json.load(open(mpath, encoding="utf-8"))
    for item in data:
        meta = item.get("meta", {})
        lat, lng = meta.get("lat"), meta.get("lng")
        if lat is None or lng is None:
            continue
        x, z = ll_to_xz(lng, lat)
        slug = item["slug"]
        # Generous footprint radius for major hero skyscrapers (skip bridges & tiny signs)
        if "bridge" in slug or "liberty" in slug or "sign" in slug or "screen" in slug or "ticker" in slug or "marquee" in slug or "little-island" in slug or "tkts" in slug:
            continue
        rad = 48.0
        if "empire-state" in slug or "world-trade" in slug or "madison-square" in slug or "met-museum" in slug or "grand-central" in slug:
            rad = 68.0
        elif "chrysler" in slug or "rockefeller" in slug or "metlife" in slug or "nypl" in slug or "united-nations" in slug or "oculus" in slug or "plaza-hotel" in slug:
            rad = 52.0
        elif "one-times-square" in slug or "flatiron" in slug or "trinity" in slug or "steinway" in slug:
            rad = 26.0
        excls.append((x, z, rad, slug))
    return excls


def inside_exclusion(x, z, excls):
    for ex, ez, er, _ in excls:
        dx = x - ex
        dz = z - ez
        if dx * dx + dz * dz < er * er:
            return True
    return False


def collider_record(poly_xz, h):
    """[minX, minZ, maxX, maxZ, height, x0, z0, x1, z1, ...] for src/collision.js.

    The street grid is rotated ~29 degrees, so a bounding box alone sticks out into the road.
    The box is only the quick reject; the outline after it is the real wall.
    """
    simple = poly_xz.simplify(FOOTPRINT_TOLERANCE, preserve_topology=True)
    minx, minz, maxx, maxz = poly_xz.bounds
    rec = [round(minx, 1), round(minz, 1), round(maxx, 1), round(maxz, 1), round(h, 1)]
    for x, z in list(simple.exterior.coords)[:-1]:
        rec += [round(x, 1), round(z, 1)]
    return rec


def write_colliders(colliders):
    with open(os.path.join(DATA_OUT, "colliders.json"), "w", encoding="utf-8") as f:
        json.dump({"cellSize": 200.0, "cells": colliders}, f, separators=(",", ":"))


def district_wall_color(x, z, h):
    lat = ORIGIN_LAT - z / M_PER_LAT
    if lat > 40.764:
        # Upper East / West pre-war warm limestone & brick
        return (205, 194, 178) if h < 90 else (184, 206, 224)
    if lat > 40.745:
        # Midtown / Times Square sleek blue-silver glass & steel
        return (176, 198, 228) if h > 70 else (196, 192, 204)
    if lat > 40.720:
        # Chelsea / Village / SoHo warm terracotta & stone
        return (204, 176, 158) if h < 55 else (184, 196, 218)
    # Financial District dark steel & glass + historic granite
    return (168, 194, 224) if h > 85 else (194, 186, 174)


class MeshAccum:
    def __init__(self):
        self.v = []
        self.n = []
        self.uv = []
        self.c = []
        self.idx = []
        self.count = 0

    def add_quad(self, p0, p1, p2, p3, nrm, uv0, uv1, uv2, uv3, col):
        b = self.count
        self.v.extend((p0, p1, p2, p3))
        self.n.extend((nrm, nrm, nrm, nrm))
        self.uv.extend((uv0, uv1, uv2, uv3))
        self.c.extend((col, col, col, col))
        self.idx.extend(((b, b + 1, b + 2), (b, b + 2, b + 3)))
        self.count += 4

    def add_tris(self, verts, tris, nrm, uvs, col):
        b = self.count
        self.v.extend(verts)
        self.n.extend([nrm] * len(verts))
        self.uv.extend(uvs)
        self.c.extend([col] * len(verts))
        for t in tris:
            self.idx.append((b + int(t[0]), b + int(t[1]), b + int(t[2])))
        self.count += len(verts)

    def to_trimesh(self, mat_name, metallic=0.1, roughness=0.75, base_color=(255, 255, 255, 255)):
        if self.count == 0:
            return None
        V = np.asarray(self.v, dtype=np.float32)
        F = np.asarray(self.idx, dtype=np.int32)
        UV = np.asarray(self.uv, dtype=np.float32)
        C = np.asarray(self.c, dtype=np.uint8)
        if C.shape[1] == 3:
            C = np.hstack([C, np.full((len(C), 1), 255, dtype=np.uint8)])
        mat = trimesh.visual.material.PBRMaterial(
            name=mat_name,
            baseColorFactor=base_color,
            metallicFactor=metallic,
            roughnessFactor=roughness,
        )
        vis = trimesh.visual.TextureVisuals(uv=UV, material=mat)
        m = trimesh.Trimesh(vertices=V, faces=F, visual=vis, process=False)
        m.vertex_normals = np.asarray(self.n, dtype=np.float32)
        # Keep vertex colors accessible if shader uses them
        m.visual.vertex_colors = C
        return m


MIN_BUILDING_AREA = 12.0  # m2; smaller footprints are not drawn, so they must not collide either
FOOTPRINT_TOLERANCE = 0.45  # m; shared by the mesh and the collider so walls stop you where you see them


def extrude_building_to_accums(poly_xz, h, wall_acc, roof_acc, wcol):
    """Extrude 2D shapely Polygon in (x, z) meters to y=[0..h] with world-space UVs in meters!"""
    if poly_xz.is_empty or poly_xz.area < MIN_BUILDING_AREA or h < 3.0:
        return
    # Simplify gently to cut redundant colinear vertices (massive FPS win!)
    poly_xz = poly_xz.simplify(FOOTPRINT_TOLERANCE, preserve_topology=True)
    if poly_xz.is_empty or not isinstance(poly_xz, Polygon):
        return
    ext = list(poly_xz.exterior.coords)
    if len(ext) < 4:
        return
    # Ensure CCW in (x, -z) == right-handed Y-up outward walls!
    # In XZ plane: if signed area in (x, z) > 0, going (p_i -> p_{i+1}) puts outward normal right-hand rotated
    area2 = sum((ext[i][0] * ext[i + 1][1] - ext[i + 1][0] * ext[i][1]) for i in range(len(ext) - 1))
    if area2 > 0:
        ext = ext[::-1]

    # Walls with meter-scaled UVs (u = run_m / 24, v = height_m / 30)
    run_u = 0.0
    r, g, b = wcol
    col_rgba = (r, g, b, 255)
    for i in range(len(ext) - 1):
        x0, z0 = ext[i]
        x1, z1 = ext[i + 1]
        dx, dz = x1 - x0, z1 - z0
        seg_l = math.hypot(dx, dz)
        if seg_l < 0.2:
            continue
        # Outward normal for clockwise XZ (CCW in math XY where Y=-Z): (-dz, 0, dx) normalized
        nx, nz = dz / seg_l, -dx / seg_l
        # Verify outward normal points away from centroid
        cx_s, cz_s = (x0 + x1) * 0.5, (z0 + z1) * 0.5
        if (nx * (cx_s - poly_xz.centroid.x) + nz * (cz_s - poly_xz.centroid.y)) < 0:
            nx, nz = -nx, -nz
        u0, u1 = run_u / 18.0, (run_u + seg_l) / 18.0
        v1 = h / 22.0
        # Slight vertical brightness variation for richer skyline look
        wall_acc.add_quad(
            (x0, 0.0, z0), (x1, 0.0, z1), (x1, h, z1), (x0, h, z0),
            (nx, 0.0, nz),
            (u0, 0.0), (u1, 0.0), (u1, v1), (u0, v1),
            col_rgba,
        )
        run_u += seg_l

    # Roof cap via mapbox-earcut (fast, exact with holes!)
    verts_2d = np.array(ext[:-1], dtype=np.float64)
    rings_end = np.array([len(verts_2d)], dtype=np.uint32)
    tris = earcut.triangulate_float64(verts_2d, rings_end).reshape(-1, 3)
    if len(tris) > 0:
        # Check winding for +Y upward normal in Three.js Y-up
        rv = [(float(vx), h, float(vz)) for vx, vz in verts_2d]
        ruvs = [(float(vx) / 20.0, float(vz) / 20.0) for vx, vz in verts_2d]
        # Ensure normal points +Y: (p1-p0) x (p2-p0) y-component > 0
        t0 = tris[0]
        ax, _, az = rv[t0[0]]
        bx, _, bz = rv[t0[1]]
        cx, _, cz = rv[t0[2]]
        # cross.y = (bz-az)*(cx-ax) - (bx-ax)*(cz-az)
        if (bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0:
            tris = tris[:, [0, 2, 1]]
        roof_col = (44, 48, 64, 255)
        roof_acc.add_tris(rv, tris, (0.0, 1.0, 0.0), ruvs, roof_col)


def add_ribbon(acc, pts_xz, half_w, y, col_rgba, v_scale=16.0):
    run = 0.0
    for i in range(len(pts_xz) - 1):
        x0, z0 = pts_xz[i]
        x1, z1 = pts_xz[i + 1]
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        if L < 0.3:
            continue
        nx, nz = -dz / L * half_w, dx / L * half_w
        p0 = (x0 - nx, y, z0 - nz)
        p1 = (x0 + nx, y, z0 + nz)
        p2 = (x1 + nx, y, z1 + nz)
        p3 = (x1 - nx, y, z1 - nz)
        # Ensure +Y normal
        v0, v1 = run / v_scale, (run + L) / v_scale
        cross_y = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2])
        if cross_y >= 0:
            acc.add_quad(p0, p1, p2, p3, (0.0, 1.0, 0.0), (0.0, v0), (1.0, v0), (1.0, v1), (0.0, v1), col_rgba)
        else:
            acc.add_quad(p0, p3, p2, p1, (0.0, 1.0, 0.0), (0.0, v0), (0.0, v1), (1.0, v1), (1.0, v0), col_rgba)
        run += L


def add_flat_poly(acc, poly_xz, y, col_rgba, uv_scale=30.0):
    if poly_xz.is_empty or poly_xz.area < 8.0:
        return
    poly_xz = poly_xz.simplify(0.8, preserve_topology=True)
    if poly_xz.is_empty or not isinstance(poly_xz, Polygon):
        return
    ext = list(poly_xz.exterior.coords)[:-1]
    if len(ext) < 3:
        return
    verts_2d = np.array(ext, dtype=np.float64)
    tris = earcut.triangulate_float64(verts_2d, np.array([len(verts_2d)], dtype=np.uint32)).reshape(-1, 3)
    if len(tris) == 0:
        return
    rv = [(float(vx), y, float(vz)) for vx, vz in verts_2d]
    ruvs = [(float(vx) / uv_scale, float(vz) / uv_scale) for vx, vz in verts_2d]
    t0 = tris[0]
    ax, _, az = rv[t0[0]]
    bx, _, bz = rv[t0[1]]
    cx, _, cz = rv[t0[2]]
    if (bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0:
        tris = tris[:, [0, 2, 1]]
    acc.add_tris(rv, tris, (0.0, 1.0, 0.0), ruvs, col_rgba)


def main(colliders_only=False):
    t0 = time.time()
    print("=== BUILDING REAL MANHATTAN CHUNKED 3D CITY ===")
    excls = load_landmark_exclusions()
    print(f"Loaded {len(excls)} hero landmark exclusion zones")

    # Prepare raster mask for exact Manhattan Island landmass (16m grid -> fast & hole-free!)
    GRID = 18.0
    gw = int((MAX_X - MIN_X) / GRID) + 1
    gh = int((MAX_Z - MIN_Z) / GRID) + 1
    land_img = Image.new("L", (gw, gh), 0)
    land_draw = ImageDraw.Draw(land_img)

    # Also build crisp minimap raster (1024x1024 covering playable core)
    MM = 1024
    mm_img = Image.new("RGB", (MM, MM), (10, 22, 42))  # deep Hudson/East River blue!
    mm_draw = ImageDraw.Draw(mm_img)
    def to_mm(x, z):
        u = (x - MIN_X) / (MAX_X - MIN_X) * (MM - 1)
        v = (z - MIN_Z) / (MAX_Z - MIN_Z) * (MM - 1)
        return (u, v)
    def to_land(x, z):
        u = (x - MIN_X) / GRID
        v = (z - MIN_Z) / GRID
        return (u, v)

    chunk_walls = {}
    chunk_roofs = {}
    chunk_roads = {}
    chunk_parks = {}

    def get_acc(d, key):
        a = d.get(key)
        if a is None:
            a = MeshAccum()
            d[key] = a
        return a

    # --- 1. BUILDINGS (5zhs-2jue) ---
    print("1. Processing buildings.geojson...")
    bdata = json.load(open(os.path.join(RAW, "buildings.geojson"), encoding="utf-8"))
    colliders = {}  # cell "gx_gz" (200m) -> [collider_record, ...]
    b_count = 0
    b_skipped_excl = 0

    for feat in bdata["features"]:
        geom = feat.get("geometry")
        if not geom:
            continue
        props = feat.get("properties") or {}
        h_ft = props.get("height_roof")
        try:
            h_m = float(h_ft) * FT_TO_M if h_ft else 18.0
        except Exception:
            h_m = 18.0
        h_m = max(4.5, min(h_m, 460.0))

        sh = shape(geom)
        polys = [sh] if isinstance(sh, Polygon) else (list(sh.geoms) if isinstance(sh, MultiPolygon) else [])
        for poly in polys:
            if poly.is_empty:
                continue
            coords = [ll_to_xz(c[0], c[1]) for c in poly.exterior.coords]
            if len(coords) < 4:
                continue
            pxz = Polygon(coords)
            if not pxz.is_valid:
                pxz = pxz.buffer(0)
            if pxz.is_empty or not isinstance(pxz, Polygon):
                continue
            c = pxz.centroid
            p_minx, p_minz, p_maxx, p_maxz = pxz.bounds
            if p_maxx < MIN_X or p_minx > MAX_X or p_maxz < MIN_Z or p_minz > MAX_Z:
                continue
            # Clip oversized parks (like Central Park extending north past 90th St) to world bounds!
            world_rect = Polygon([(MIN_X, MIN_Z), (MAX_X, MIN_Z), (MAX_X, MAX_Z), (MIN_X, MAX_Z)])
            if p_minx < MIN_X or p_maxx > MAX_X or p_minz < MIN_Z or p_maxz > MAX_Z:
                pxz = pxz.intersection(world_rect)
                if pxz.is_empty:
                    continue
                if isinstance(pxz, MultiPolygon):
                    pxz = max(pxz.geoms, key=lambda g: g.area)
                if not isinstance(pxz, Polygon):
                    continue
                coords = list(pxz.exterior.coords)
            # Stamp landmass generously around every real building
            mm_pts = [to_mm(x, z) for x, z in coords]
            lp_pts = [to_land(x, z) for x, z in coords]
            land_draw.polygon(lp_pts, fill=255)
            if inside_exclusion(c.x, c.y, excls):
                b_skipped_excl += 1
                continue

            ck = (int(math.floor(c.x / CHUNK)), int(math.floor(c.y / CHUNK)))
            wcol = district_wall_color(c.x, c.y, h_m)
            extrude_building_to_accums(pxz, h_m, get_acc(chunk_walls, ck), get_acc(chunk_roofs, ck), wcol)
            # Minimap building shade by height
            shade = min(140, 48 + int(h_m * 0.45))
            mm_draw.polygon(mm_pts, fill=(shade, shade + 10, shade + 28))

            # 2D footprint collider (200m spatial hash)
            gx, gz = int(math.floor(c.x / 200.0)), int(math.floor(c.y / 200.0))
            if pxz.area >= MIN_BUILDING_AREA:
                colliders.setdefault(f"{gx}_{gz}", []).append(collider_record(pxz, h_m))
            b_count += 1
    print(f"  Built {b_count} buildings (skipped {b_skipped_excl} overlapping hero landmarks)")
    if colliders_only:
        write_colliders(colliders)
        return

    # --- 2. PARKS (enfh-gkve) ---
    print("2. Processing parks.geojson...")
    pdata = json.load(open(os.path.join(RAW, "parks.geojson"), encoding="utf-8"))
    park_count = 0
    park_polys_xz = []
    for feat in pdata["features"]:
        geom = feat.get("geometry")
        if not geom:
            continue
        sh = shape(geom)
        polys = [sh] if isinstance(sh, Polygon) else (list(sh.geoms) if isinstance(sh, MultiPolygon) else [])
        for poly in polys:
            coords = [ll_to_xz(c[0], c[1]) for c in poly.exterior.coords]
            if len(coords) < 4:
                continue
            pxz = Polygon(coords)
            if not pxz.is_valid:
                pxz = pxz.buffer(0)
            if pxz.is_empty or not isinstance(pxz, Polygon):
                continue
            c = pxz.centroid
            p_minx, p_minz, p_maxx, p_maxz = pxz.bounds
            if p_maxx < MIN_X or p_minx > MAX_X or p_maxz < MIN_Z or p_minz > MAX_Z:
                continue
            # Clip oversized parks (like Central Park extending north past 90th St) to world bounds!
            world_rect = Polygon([(MIN_X, MIN_Z), (MAX_X, MIN_Z), (MAX_X, MAX_Z), (MIN_X, MAX_Z)])
            if p_minx < MIN_X or p_maxx > MAX_X or p_minz < MIN_Z or p_maxz > MAX_Z:
                pxz = pxz.intersection(world_rect)
                if pxz.is_empty:
                    continue
                if isinstance(pxz, MultiPolygon):
                    pxz = max(pxz.geoms, key=lambda g: g.area)
                if not isinstance(pxz, Polygon):
                    continue
                coords = list(pxz.exterior.coords)
            land_draw.polygon([to_land(x, z) for x, z in coords], fill=255)
            mm_draw.polygon([to_mm(x, z) for x, z in coords], fill=(24, 92, 68))
            park_polys_xz.append(pxz)
            # Assign large parks like Central Park to EVERY overlapping chunk!
            minx, minz, maxx, maxz = pxz.bounds
            cx0, cx1 = int(math.floor(minx / CHUNK)), int(math.floor(maxx / CHUNK))
            cz0, cz1 = int(math.floor(minz / CHUNK)), int(math.floor(maxz / CHUNK))
            if (cx1 - cx0 + 1) * (cz1 - cz0 + 1) == 1:
                add_flat_poly(get_acc(chunk_parks, (cx0, cz0)), pxz, 0.14, (36, 108, 66, 255), 32.0)
            else:
                for cxx in range(cx0, cx1 + 1):
                    for czz in range(cz0, cz1 + 1):
                        tile = Polygon([
                            (cxx * CHUNK, czz * CHUNK),
                            ((cxx + 1) * CHUNK, czz * CHUNK),
                            ((cxx + 1) * CHUNK, (czz + 1) * CHUNK),
                            (cxx * CHUNK, (czz + 1) * CHUNK),
                        ])
                        clipped = pxz.intersection(tile)
                        cps = [clipped] if isinstance(clipped, Polygon) else (list(clipped.geoms) if isinstance(clipped, MultiPolygon) else [])
                        for cp in cps:
                            add_flat_poly(get_acc(chunk_parks, (cxx, czz)), cp, 0.14, (36, 108, 66, 255), 32.0)
            park_count += 1
    print(f"  Built {park_count} park polygons")

    # --- 3. STREETS (inkn-q76z) + TRAFFIC LANES + STREETLIGHTS + TRAFFIC SIGNALS ---
    print("3. Processing streets.geojson...")
    sdata = json.load(open(os.path.join(RAW, "streets.geojson"), encoding="utf-8"))
    traffic_lanes = []
    street_lamps = []
    inter_counts = {}  # rounded (x, z) -> count for traffic lights
    st_count = 0

    for feat in sdata["features"]:
        geom = feat.get("geometry")
        if not geom:
            continue
        props = feat.get("properties") or {}
        rw = str(props.get("rw_type") or "1")
        if rw in ("6", "10", "13", "14"):  # skip tiny alleys/rail/ferries/stairways
            continue
        name = props.get("full_street_name") or props.get("stname_label") or ""
        sw_ft = props.get("streetwidth")
        try:
            w_m = float(sw_ft) * FT_TO_M if sw_ft else 0.0
        except Exception:
            w_m = 0.0
        if w_m < 4.0:
            w_m = 20.0 if rw in ("2", "3", "4") else (16.0 if "AVE" in name.upper() or "BROADWAY" in name.upper() else 11.0)
        w_m = max(7.5, min(w_m, 30.0))
        half_w = w_m * 0.5
        y_road = 0.22 if rw == "4" else 0.08  # lift bridges slightly

        sh = shape(geom)
        lines = [sh] if isinstance(sh, LineString) else (list(sh.geoms) if isinstance(sh, MultiLineString) else [])
        for ln in lines:
            pts = [ll_to_xz(c[0], c[1]) for c in ln.coords]
            if len(pts) < 2:
                continue
            mid = pts[len(pts) // 2]
            if not (MIN_X <= mid[0] <= MAX_X and MIN_Z <= mid[1] <= MAX_Z):
                continue
            # Draw road into land mask (skip river bridges so East/Hudson stay open blue!)
            if rw != "4":
                land_draw.line([to_land(x, z) for x, z in pts], fill=255, width=max(2, int(w_m / GRID) + 2))
            mm_draw.line([to_mm(x, z) for x, z in pts], fill=(38, 46, 66), width=max(1, int(w_m / 12)))

            ck = (int(math.floor(mid[0] / CHUNK)), int(math.floor(mid[1] / CHUNK)))
            col_r = (36, 40, 50, 255) if rw != "2" else (46, 48, 56, 255)
            add_ribbon(get_acc(chunk_roads, ck), pts, half_w, y_road, col_r, 20.0)
            st_count += 1

            # Collect drivable lanes (prioritize core Manhattan streets)
            seg_len = sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))
            if seg_len > 28.0 and rw in ("1", "2") and abs(mid[0]) < 2400 and -2000 < mid[1] < 5800:
                if len(traffic_lanes) < 4200:
                    traffic_lanes.append({
                        "pts": [[round(x, 1), round(z, 1)] for x, z in pts],
                        "w": round(w_m, 1),
                        "dir": props.get("trafdir") or "T",
                        "name": name,
                    })

            # Place Cobra-head streetlight anchors along curbs (focus Manhattan core!)
            if rw == "1" and abs(mid[0]) < 2100 and -1600 < mid[1] < 5400:
                for p_end in (pts[0], pts[-1]):
                    ik = (round(p_end[0] / 12) * 12, round(p_end[1] / 12) * 12)
                    inter_counts[ik] = inter_counts.get(ik, 0) + 1
                dist_acc = 0.0
                for i in range(len(pts) - 1):
                    x0, z0 = pts[i]
                    x1, z1 = pts[i + 1]
                    dx, dz = x1 - x0, z1 - z0
                    L = math.hypot(dx, dz)
                    if L < 1.0:
                        continue
                    nx, nz = -dz / L, dx / L
                    if dist_acc + L >= 46.0:
                        mx, mz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
                        side = 1.0 if len(street_lamps) % 2 == 0 else -1.0
                        lx = mx + nx * side * (half_w + 1.0)
                        lz = mz + nz * side * (half_w + 1.0)
                        yaw = math.atan2(-nx * side, -nz * side)
                        street_lamps.append([round(lx, 1), round(lz, 1), round(yaw, 2)])
                        dist_acc = 0.0
                    else:
                        dist_acc += L

    # Cap streetlights for crisp 60 FPS instancing (even spread across Midtown/FiDi/SoHo)
    if len(street_lamps) > 2200:
        step = max(1, len(street_lamps) // 2200)
        street_lamps = street_lamps[::step][:2200]
    traffic_lights = [[k[0], k[1]] for k, cnt in inter_counts.items() if cnt >= 4][:900]
    print(f"  Built {st_count} road segments, {len(traffic_lanes)} traffic lanes, {len(street_lamps)} lamps, {len(traffic_lights)} signals")

    # --- 4. STREET TREES (2015 NYC Census) ---
    print("4. Processing trees_manhattan.json...")
    trees_out = []
    tpath = os.path.join(RAW, "trees_manhattan.json")
    if os.path.exists(tpath):
        rows = json.load(open(tpath, encoding="utf-8"))
        # Filter cleanly inside playable core + thin slightly to ~2800 crisp instanced trees
        cands = []
        for row in rows:
            try:
                lat, lon = float(row["latitude"]), float(row["longitude"])
            except Exception:
                continue
            x, z = ll_to_xz(lon, lat)
            if -2000 < x < 2200 and -1800 < z < 5600:
                cands.append([round(x, 1), round(z, 1), round(min(1.6, max(0.7, float(row.get("tree_dbh") or 10) / 14.0)), 2)])
        step = max(1, len(cands) // 2800)
        trees_out = cands[::step][:2800]
    print(f"  Placed {len(trees_out)} real Manhattan street trees")

    # Street props (hydrants, hot dog carts, trash cans, benches near lamps & corners)
    hydrants = [[round(l[0] + 1.8, 1), round(l[1] + 1.8, 1)] for l in street_lamps[::4]][:450]
    hotdog_carts = [[round(l[0] - 2.4, 1), round(l[1] + 2.4, 1)] for l in street_lamps[::28]][:80]
    trash_cans = [[round(l[0] + 2.6, 1), round(l[1] - 1.6, 1)] for l in street_lamps[::5]][:380]

    # --- 5. BUILD ACCURATE MANHATTAN ISLAND LANDMASS (from rasterized buildings+parks+streets!) ---
    print("5. Building hole-free Manhattan Island landmass mesh + seawalls...")
    from scipy.ndimage import binary_closing, binary_dilation
    mask = np.array(land_img) > 127
    # Close tiny 1-2 cell gaps inside city blocks while keeping Hudson/East Rivers wide open!
    mask = binary_closing(mask, iterations=2)
    mask = binary_dilation(mask, iterations=1)
    # Build top land quads (y = 0.0) & shoreline seawall drop edges (y = 0.0 -> -2.5)
    land_acc = MeshAccum()
    sidewalk_col = (56, 60, 74, 255)
    seawall_col = (40, 44, 58, 255)
    # Greedy horizontal run merging for tiny fast landmass mesh!
    for gz in range(gh):
        z0 = MIN_Z + gz * GRID
        z1 = z0 + GRID
        gx = 0
        while gx < gw:
            if not mask[gz, gx]:
                gx += 1
                continue
            sx = gx
            while gx < gw and mask[gz, gx]:
                gx += 1
            x0 = MIN_X + sx * GRID
            x1 = MIN_X + gx * GRID
            land_acc.add_quad(
                (x0, 0.0, z1), (x1, 0.0, z1), (x1, 0.0, z0), (x0, 0.0, z0),
                (0.0, 1.0, 0.0),
                (x0 / 40.0, z1 / 40.0), (x1 / 40.0, z1 / 40.0), (x1 / 40.0, z0 / 40.0), (x0 / 40.0, z0 / 40.0),
                sidewalk_col,
            )
    # Shoreline seawall drop edges (compact!)
    for gz in range(1, gh - 1):
        z0 = MIN_Z + gz * GRID
        z1 = z0 + GRID
        for gx in range(1, gw - 1):
            if not mask[gz, gx]:
                continue
            x0 = MIN_X + gx * GRID
            x1 = x0 + GRID
            if not mask[gz - 1, gx]:
                land_acc.add_quad((x0, 0.0, z0), (x1, 0.0, z0), (x1, -2.5, z0), (x0, -2.5, z0), (0, 0, -1), (0, 0), (1, 0), (1, 1), (0, 1), seawall_col)
            if not mask[gz + 1, gx]:
                land_acc.add_quad((x1, 0.0, z1), (x0, 0.0, z1), (x0, -2.5, z1), (x1, -2.5, z1), (0, 0, 1), (0, 0), (1, 0), (1, 1), (0, 1), seawall_col)
            if not mask[gz, gx - 1]:
                land_acc.add_quad((x0, 0.0, z1), (x0, 0.0, z0), (x0, -2.5, z0), (x0, -2.5, z1), (-1, 0, 0), (0, 0), (1, 0), (1, 1), (0, 1), seawall_col)
            if not mask[gz, gx + 1]:
                land_acc.add_quad((x1, 0.0, z0), (x1, 0.0, z1), (x1, -2.5, z1), (x1, -2.5, z0), (1, 0, 0), (0, 0), (1, 0), (1, 1), (0, 1), seawall_col)

    land_mesh = land_acc.to_trimesh("manhattan_land", metallic=0.0, roughness=0.92, base_color=(62, 66, 80, 255))
    land_scene = trimesh.Scene({"land": land_mesh})
    land_path = os.path.join(CITY_OUT, "manhattan_land.glb")
    land_scene.export(land_path, file_type="glb")
    print(f"  Exported manhattan_land.glb ({os.path.getsize(land_path):,} B)")

    # --- 6. EXPORT 500m CHUNK GLBs ---
    print("6. Exporting chunked GLB tiles...")
    all_keys = sorted(set(chunk_walls) | set(chunk_roads) | set(chunk_parks))
    chunk_meta = []
    for ck in all_keys:
        cx, cz = ck
        geoms = {}
        mw = chunk_walls.get(ck)
        if mw:
            tw = mw.to_trimesh("walls", metallic=0.35, roughness=0.45, base_color=(255, 255, 255, 255))
            if tw is not None:
                geoms["walls"] = tw
        mr = chunk_roofs.get(ck)
        if mr:
            trf = mr.to_trimesh("roofs", metallic=0.08, roughness=0.88, base_color=(56, 62, 78, 255))
            if trf is not None:
                geoms["roofs"] = trf
        mrd = chunk_roads.get(ck)
        if mrd:
            trd = mrd.to_trimesh("roads", metallic=0.18, roughness=0.32, base_color=(42, 46, 58, 255))
            if trd is not None:
                geoms["roads"] = trd
        mpk = chunk_parks.get(ck)
        if mpk:
            tpk = mpk.to_trimesh("parks", metallic=0.0, roughness=0.95, base_color=(46, 118, 72, 255))
            if tpk is not None:
                geoms["parks"] = tpk
        if not geoms:
            continue
        sc = trimesh.Scene(geoms)
        fname = f"tile_{cx}_{cz}.glb"
        outp = os.path.join(CHUNKS_OUT, fname)
        sc.export(outp, file_type="glb")
        chunk_meta.append({
            "cx": cx, "cz": cz,
            "x": cx * CHUNK + CHUNK * 0.5,
            "z": cz * CHUNK + CHUNK * 0.5,
            "file": f"./assets/city/chunks/{fname}",
            "bytes": os.path.getsize(outp),
        })

    # Save manifest, colliders, lanes, props & minimap!
    with open(os.path.join(CITY_OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump({
            "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
            "bounds": {"minX": MIN_X, "maxX": MAX_X, "minZ": MIN_Z, "maxZ": MAX_Z},
            "chunkSize": CHUNK,
            "waterY": -1.45,
            "landFile": "./assets/city/manhattan_land.glb",
            "chunks": chunk_meta,
            "excludedLandmarks": len(excls),
        }, f)
    write_colliders(colliders)
    with open(os.path.join(DATA_OUT, "traffic_lanes.json"), "w", encoding="utf-8") as f:
        json.dump(traffic_lanes, f)
    with open(os.path.join(DATA_OUT, "props_placements.json"), "w", encoding="utf-8") as f:
        json.dump({
            "streetlights": street_lamps,
            "trafficLights": traffic_lights,
            "trees": trees_out,
            "hydrants": hydrants,
            "hotdogCarts": hotdog_carts,
            "trashCans": trash_cans,
        }, f)

    mm_path = os.path.join(DATA_OUT, "minimap.png")
    mm_img.save(mm_path)
    total_mb = sum(c["bytes"] for c in chunk_meta) / (1024 * 1024)
    print(f"\n=== DONE in {time.time() - t0:.1f}s! ===")
    print(f"  {len(chunk_meta)} chunk GLBs ({total_mb:.1f} MB total)")
    print(f"  Minimap: {mm_path}")


if __name__ == "__main__":
    main(colliders_only="--colliders-only" in sys.argv[1:])
