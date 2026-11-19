"""Package the aggregated tables for the browser prototype.

* Geometry: topology-aware simplification with mapshaper (shared borders stay shared,
  no slivers), province borders by dissolving cantons -> app/data/geo.js
* Data: dense canton x month arrays of victims and person-years, sparse profile counts,
  exact event locations, canton metadata and trajectory groups -> app/data/app_data.js
* Event layer: every geolocated victim at its recorded coordinates (~11 m precision).
  A point that falls outside the *drawn* polygon of its canton (geocoding error or
  boundary simplification) is moved to the nearest location just inside that canton,
  so that no dot is drawn outside the map or in the wrong canton.
Both are plain <script> files (window.GEO / window.APP_DATA) so that app/index.html
works offline straight from disk (file://), with no server.
"""
import json
import subprocess
from datetime import date

import numpy as np
import pandas as pd
from shapely import contains_xy
from shapely.geometry import Point, shape
from shapely.ops import nearest_points

from common import (APP_DATA, RAW, FIRST_YEAR, GROUP_COLORS, GROUP_LINES, GROUP_NAMES, LAST_COMPLETE_YEAR, PROCESSED, PROFILE_DIMS, ROOT, SMALL_N,
                    month_label, write_qa)

SIMPLIFY = "30%"

# --- geometry -------------------------------------------------------------------
tmp = PROCESSED / "geo_simplified.topo.json"
tmp_gj = PROCESSED / "geo_simplified_cantons.geojson"
cmd = (f'npx --no-install mapshaper -i "{PROCESSED / "cantons.geojson"}" name=cantons '
       f"-simplify {SIMPLIFY} keep-shapes -clean "
       f"-dissolve prov_code copy-fields=prov_name + name=provinces "
       f'-o "{tmp}" format=topojson target=cantons,provinces quantization=100000 '
       f'-o "{tmp_gj}" format=geojson target=cantons precision=0.00001')
subprocess.run(cmd, shell=True, check=True, cwd=ROOT, capture_output=True)
topo = json.loads(tmp.read_text(encoding="utf-8"))
(APP_DATA / "geo.js").write_text("window.GEO=" + json.dumps(topo, separators=(",", ":")) + ";", encoding="utf-8")

# --- tables ---------------------------------------------------------------------
cantons = pd.read_csv(PROCESSED / "cantons.csv", dtype=str)
groups = pd.read_csv(PROCESSED / "groups.csv", dtype={"code": str}).set_index("code")
py = pd.read_csv(PROCESSED / "person_years_month.csv", index_col=0, dtype={0: str})
py.index = py.index.astype(str).str.zfill(4)
cm = pd.read_csv(PROCESSED / "canton_month.csv", dtype={"code": str})
prof = pd.read_csv(PROCESSED / "profile_month.csv", dtype={"code": str})
labels = pd.read_csv(PROCESSED / "label_points.csv", dtype={"code": str}).set_index("code")
pts = pd.read_csv(RAW / ".cache_points.csv.gz", dtype={"code": str})
drawn = {f["properties"]["code"]: shape(f["geometry"]).buffer(0)
         for f in json.loads(tmp_gj.read_text(encoding="utf-8"))["features"]}
geo = json.loads((PROCESSED / "cantons.geojson").read_text(encoding="utf-8"))
rep_pt = {f["properties"]["code"]: shape(f["geometry"]).representative_point() for f in geo["features"]}

codes = cantons.code.tolist()
idx = {c: i for i, c in enumerate(codes)}
n_months = py.shape[1]
V = np.zeros((len(codes), n_months), dtype=int)
for r in cm.itertuples():
    V[idx[r.code], r.m] = r.victims

# --- exact event locations, kept inside the drawn polygon of their canton -------------
INSET = 0.0004  # ~45 m: snapped points land clearly inside the polygon
ev_lon, ev_lat = pts.lon.to_numpy().copy(), pts.lat.to_numpy().copy()
snapped = far = 0
for code, grp in pts.groupby("code"):
    poly = drawn[code]
    ix = grp.index.to_numpy()
    out = ix[~contains_xy(poly, ev_lon[ix], ev_lat[ix])]
    if not len(out):
        continue
    inner = poly.buffer(-INSET)
    target = inner if not inner.is_empty else poly
    for k in out:
        p = Point(ev_lon[k], ev_lat[k])
        q = nearest_points(target, p)[0]
        far += p.distance(q) > 0.01  # > ~1 km: a geocoding error rather than a border effect
        ev_lon[k], ev_lat[k] = q.x, q.y
        snapped += 1
inside_after = sum(int(contains_xy(drawn[c], ev_lon[g.index], ev_lat[g.index]).sum()) for c, g in pts.groupby("code"))
events_flat = np.column_stack([
    np.round(ev_lon * 1e4).astype(int), np.round(ev_lat * 1e4).astype(int),
    pts.m.astype(int).to_numpy(), pts.code.map(idx).astype(int).to_numpy(),
]).ravel().tolist()

top12 = set(pd.Series(V.sum(1), index=codes).nlargest(12).index)
canton_rows = []
for c in cantons.itertuples():
    lp = labels.loc[c.code] if c.code in labels.index else None
    x, y = (float(lp.lon), float(lp.lat)) if lp is not None else (rep_pt[c.code].x, rep_pt[c.code].y)
    canton_rows.append({
        "code": c.code, "name": c.name, "prov": c.prov_code, "provName": c.prov_name,
        "group": GROUP_NAMES.index(groups.loc[c.code, "group"]),
        "unreliableGroup": bool(groups.loc[c.code, "small_n"]),
        "lx": round(x, 4), "ly": round(y, 4),
        "capital": c.code.endswith("01"), "top": c.code in top12,
    })

dims = list(PROFILE_DIMS)
cat_idx = {d: {k: i for i, k in enumerate(PROFILE_DIMS[d]["cats"])} for d in dims}
flat = []
for r in prof.itertuples():
    flat += [idx[r.code], int(r.m), dims.index(r.dim), cat_idx[r.dim][r.cat], int(r.n)]

data = {
    "meta": {
        "firstYear": FIRST_YEAR, "nMonths": n_months,
        "firstMonth": month_label(0), "lastMonth": month_label(n_months - 1),
        "preliminaryFrom": (LAST_COMPLETE_YEAR + 1 - FIRST_YEAR) * 12,
        "smallN": SMALL_N, "built": date.today().isoformat(),
        "victims": int(V.sum()),
    },
    "groups": GROUP_NAMES,
    "groupColors": GROUP_COLORS,
    "groupLines": GROUP_LINES,
    "cantons": canton_rows,
    "victims": V.tolist(),
    "personYears": np.round(py.loc[codes].values, 1).tolist(),
    "profile": {"dims": [{"key": d, "title": PROFILE_DIMS[d]["title"], "cats": PROFILE_DIMS[d]["cats"]} for d in dims],
                "rows": flat},
    # flat [lon*1e4, lat*1e4, month, canton index] per geolocated victim
    "points": events_flat,
    "events": [
        {"m": (2021 - FIRST_YEAR) * 12 + 1, "label": "2021 prison massacres"},
        {"m": (2024 - FIRST_YEAR) * 12 + 0, "label": "2024 internal-armed-conflict decree"},
    ],
}
js = "window.APP_DATA=" + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";"
(APP_DATA / "app_data.js").write_text(js, encoding="utf-8")

topo_codes = sorted(g["properties"]["code"] for g in topo["objects"]["cantons"]["geometries"])
write_qa("app_data", {
    "geo_kb": round((APP_DATA / "geo.js").stat().st_size / 1024),
    "data_kb": round((APP_DATA / "app_data.js").stat().st_size / 1024),
    "profile_rows": len(prof),
    "event_points": len(pts),
    "event_points_snapped_into_canton": snapped,
    "event_points_snapped_more_than_1km": int(far),
    "checks": {
        "all_221_cantons_in_topology": topo_codes == sorted(codes),
        "victims_conserved": int(V.sum()) == int(cm.victims.sum()),
        "profile_conserved": sum(flat[4::5]) == int(prof.n.sum()),
        "all_event_points_inside_drawn_canton": inside_after == len(pts),
    },
})
print(f"05 app data: geo.js + app_data.js written to {APP_DATA}")
