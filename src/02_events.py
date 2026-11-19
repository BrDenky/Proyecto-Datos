"""S1 - Ministry of the Interior victim-level records -> privacy-preserving aggregates.

Victim-level rows are read in memory only. Published outputs are aggregates:
  data/processed/canton_month.csv      victims per canton and month
  data/processed/profile_month.csv     victims per canton, month, dimension, category
                                       (each dimension aggregated separately, never crossed)
  data/processed/density_cells.csv     victims per ~5.5 km cell, whole period (cells with >= 5 only)
  data/processed/label_points.csv      median event location (label anchor), cantons with >= 20 events only
A coordinate cache (data/raw/.cache_points.csv.gz: canton, lon, lat, month) is written for the
spatial checks of 03_geometry.py and for the exact-location event layer that
05_build_app_data.py packages for the map.
"""
import numpy as np
import pandas as pd

from common import (AGE_BINS, DENSITY_CELL_DEG, DENSITY_MIN, FIRST_YEAR, LAST_MONTH, MDI_FILES, MDI_SHEET, MOTIVE,
                    PROCESSED, RAW, SEX, WEAPON, month_index, month_label, recode, write_qa)

frames = [pd.read_excel(f, sheet_name=MDI_SHEET, dtype=str) for f in MDI_FILES]
raw_rows = [len(f) for f in frames]
df = pd.concat(frames, ignore_index=True)
df = df[df["fecha_infraccion"].notna() & df["codigo_canton"].notna()].copy()

df["date"] = pd.to_datetime(df["fecha_infraccion"], errors="raise")
df = df[df.date.dt.year >= FIRST_YEAR]
if LAST_MONTH:
    df = df[df.date.dt.to_period("M") <= pd.Period(LAST_MONTH, "M")]
df["m"] = month_index(df.date)
df["code"] = df["codigo_canton"].str.zfill(4)

df["weapon"] = recode(df["arma"], WEAPON, "weapon")
df["motive"] = recode(df["presunta_motivacion"].fillna("SIN_DATO"), MOTIVE, "motive")
df["sex"] = recode(df["sexo"], SEX, "sex")
age = pd.to_numeric(df["edad"], errors="coerce").where(df["medida_edad"] == "A")
df["age"] = "Unknown"
for lo, hi, lab in AGE_BINS:
    df.loc[(age >= lo) & (age <= hi), "age"] = lab

cantons = pd.read_csv(PROCESSED / "cantons.csv", dtype=str)
missing = sorted(set(df.code) - set(cantons.code))
n_months = int(df.m.max()) + 1

# --- canton x month -----------------------------------------------------------
cm = df.groupby(["code", "m"]).size().rename("victims").reset_index()
cm.to_csv(PROCESSED / "canton_month.csv", index=False)

# --- profile: each dimension separately ----------------------------------------
prof = pd.concat(
    [df.groupby(["code", "m", d]).size().rename("n").reset_index().rename(columns={d: "cat"}).assign(dim=d)
     for d in ("weapon", "motive", "sex", "age")]
)[["code", "m", "dim", "cat", "n"]]
prof.to_csv(PROCESSED / "profile_month.csv", index=False)

# --- coordinates ----------------------------------------------------------------
lat = pd.to_numeric(df["coordenada_y"].str.replace(",", ".", regex=False), errors="coerce")
lon = pd.to_numeric(df["coordenada_x"].str.replace(",", ".", regex=False), errors="coerce")
valid = lat.between(-5.1, 1.7) & lon.between(-92.1, -75.1)
pts = pd.DataFrame({"code": df.code, "lon": lon, "lat": lat, "year": df.date.dt.year, "m": df.m})[valid]
pts[["code", "lon", "lat", "m"]].to_csv(RAW / ".cache_points.csv.gz", index=False)

# Median event location as label anchor, only where it cannot point at one event:
# with few victims the median *is* a victim's location. Other cantons get a point
# inside their polygon in 05_build_app_data.py.
LABEL_MIN = 20
n_pts = pts.groupby("code").size()
labels = pts[pts.code.isin(n_pts[n_pts >= LABEL_MIN].index)].groupby("code")[["lon", "lat"]].median()
labels = labels.round(4).reset_index()
labels.to_csv(PROCESSED / "label_points.csv", index=False)

# Density cells over the whole period, suppressing sparse cells (geoprivacy).
# Cells are not split by year: yearly cells would expose many more small counts.
cell = DENSITY_CELL_DEG
pts["cx"] = (np.floor(pts.lon / cell) + 0.5) * cell
pts["cy"] = (np.floor(pts.lat / cell) + 0.5) * cell
dens = pts.groupby(["cx", "cy"]).size().rename("n").reset_index()
kept = dens[dens.n >= DENSITY_MIN].copy()
kept[["cx", "cy"]] = kept[["cx", "cy"]].round(3)
kept.to_csv(PROCESSED / "density_cells.csv", index=False)

by_year = df.groupby(df.date.dt.year).size().to_dict()
write_qa("events", {
    "raw_rows_per_file": raw_rows,
    "victims": int(len(df)),
    "victims_by_year": {int(k): int(v) for k, v in by_year.items()},
    "first_month": month_label(0),
    "last_month": month_label(n_months - 1),
    "cantons_with_victims": int(df.code.nunique()),
    "victims_without_age": int((df.age == "Unknown").sum()),
    "exact_duplicate_rows_kept": int(df.drop(columns=["date", "m"]).duplicated().sum()),
    "valid_coordinates": int(valid.sum()),
    "density_victims_published": int(kept.n.sum()),
    "density_victims_suppressed": int(len(pts) - kept.n.sum()),
    "checks": {
        "no_unknown_canton_codes": not missing,
        "canton_month_conserves_victims": int(cm.victims.sum()) == len(df),
        "profile_conserves_victims_x4": int(prof.n.sum()) == 4 * len(df),
        "official_2023_total_8247": by_year.get(2023) == 8247,
        "label_anchors_from_at_least_20_events": bool(n_pts.reindex(labels.code).min() >= LABEL_MIN),
    },
})
print(f"02 events: {len(df)} victims, {month_label(0)}..{month_label(n_months - 1)}, {df.code.nunique()} cantons")
