"""S3 - geoBoundaries ECU ADM2 polygons -> 221 canton polygons keyed by DPA code.

geoBoundaries carries names only (no code, no province), so we:
  1. match names to the INEC canton list (normalised, with aliases);
  2. break the two duplicated names (Bolívar, Olmedo) spatially, using the
     coordinates of each canton's victims;
  3. merge the three undelimited zones into the canton MDI assigns their events to;
  4. measure the spatial agreement between victims' coordinates and their canton.
Output: data/processed/cantons.geojson
"""
import json

import numpy as np
import pandas as pd
from shapely import contains_xy
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

from common import GB_FILE, PROCESSED, RAW, norm_name, write_qa

ALIASES = {  # geoBoundaries name -> INEC name (normalised)
    "ALFREDO BAQUERIZO MORENO": "ALFREDO BAQUERIZO MORENO JUJAN",
    "CRNEL MARCELINO MARIDUENA": "CORONEL MARCELINO MARIDUENA",
    "EMPALME": "EL EMPALME",
    "GNRAL ANTONIO ELIZALDE": "GENERAL ANTONIO ELIZALDE",
    "ORELLANA": "FRANCISCO DE ORELLANA",
}
UNDELIMITED = {  # zone -> canton code that MDI assigns its events to
    "EL PIEDRERO": "0304",      # La Troncal (Cañar)
    "LAS GOLONDRINAS": "1003",  # Cotacachi (Imbabura)
    "MANGA DEL CURA": "1304",   # El Carmen (Manabí)
}

cantons = pd.read_csv(PROCESSED / "cantons.csv", dtype=str)
cantons["key"] = cantons.name.map(norm_name)
cantons.loc[cantons.code == "1701", "key"] = "QUITO"
pts = pd.read_csv(RAW / ".cache_points.csv.gz", dtype={"code": str})

gb = json.loads(GB_FILE.read_text(encoding="utf-8"))
feats = [(norm_name(f["properties"]["shapeName"]), shape(f["geometry"]).buffer(0)) for f in gb["features"]]

geom_by_code: dict[str, list] = {}
zones = {}
ties = {}
for key, geom in feats:
    key = ALIASES.get(key, key)
    if key in UNDELIMITED:
        zones[key] = geom
        continue
    codes = cantons.loc[cantons.key == key, "code"].tolist()
    if len(codes) == 1:
        geom_by_code.setdefault(codes[0], []).append(geom)
    elif len(codes) > 1:
        ties.setdefault(key, []).append(geom)
    else:
        raise SystemExit(f"geoBoundaries name without INEC match: {key}")

tie_report = {}
for key, geoms in ties.items():
    codes = cantons.loc[cantons.key == key, "code"].tolist()
    # score[i][j] = victims of canton codes[i] inside polygon j
    score = np.array([[int(contains_xy(g, *pts.loc[pts.code == c, ["lon", "lat"]].values.T).sum()) for g in geoms]
                      for c in codes])
    best = max([(0, 1), (1, 0)], key=lambda p: score[0, p[0]] + score[1, p[1]])
    for ci, gi in enumerate(best):
        geom_by_code.setdefault(codes[ci], []).append(geoms[gi])
    tie_report[key] = {codes[i]: int(score[i, best[i]]) for i in range(2)}

zone_report = {}
for zone, code in UNDELIMITED.items():
    p = pts.loc[pts.code == code, ["lon", "lat"]].values.T
    own_before = unary_union(geom_by_code[code])
    before = contains_xy(own_before, *p).mean() if p.size else np.nan
    geom_by_code[code].append(zones[zone])
    after = contains_xy(unary_union(geom_by_code[code]), *p).mean() if p.size else np.nan
    # Which canton does MDI assign the events that fall inside the zone to? It must be `code`.
    in_zone = pts[contains_xy(zones[zone], pts.lon.values, pts.lat.values)]
    majority = in_zone.code.mode().iloc[0] if len(in_zone) else None
    zone_report[zone] = {"canton": code, "agreement_before": round(float(before), 3),
                         "agreement_after": round(float(after), 3),
                         "victims_inside_zone": int(len(in_zone)), "majority_code_inside_zone": majority}

features, inside = [], 0
geoms = {}
for _, c in cantons.iterrows():
    g = unary_union(geom_by_code[c.code]).buffer(0)
    geoms[c.code] = g
    features.append({"type": "Feature", "properties": {"code": c.code, "name": c["name"], "prov_code": c.prov_code,
                                                        "prov_name": c.prov_name}, "geometry": mapping(g)})
for code, grp in pts.groupby("code"):
    inside += int(contains_xy(geoms[code], grp.lon.values, grp.lat.values).sum())

(PROCESSED / "cantons.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": features}), encoding="utf-8")

agreement = inside / len(pts)
write_qa("geometry", {
    "polygons_in_source": len(feats),
    "duplicated_names_resolved": tie_report,
    "undelimited_zones_merged": zone_report,
    "victims_with_valid_coordinates": len(pts),
    "share_inside_assigned_canton": round(agreement, 4),
    "checks": {
        "every_canton_has_a_polygon": all(c in geom_by_code for c in cantons.code),
        "no_polygon_used_twice": sum(len(v) for v in geom_by_code.values()) == len(feats),
        "all_geometries_valid": all(g.is_valid for g in geoms.values()),
        "spatial_agreement_above_98pct": agreement > 0.98,
        "zones_merged_into_canton_of_their_events": all(
            z["majority_code_inside_zone"] in (None, z["canton"]) for z in zone_report.values()),
    },
})
print(f"03 geometry: {len(features)} cantons, {agreement:.1%} of geolocated victims inside their canton")
