"""Shared paths, recoding tables and statistical helpers for the pipeline.

Every script in src/ imports from here so that labels, thresholds and the
rate definition are defined exactly once.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"
QA = ROOT / "data" / "qa"
APP = ROOT / "app"
APP_DATA = APP / "data"
for _d in (PROCESSED, QA, APP_DATA):
    _d.mkdir(parents=True, exist_ok=True)

# --- Source files (see docs/DATA_SOURCES.md for retrieval instructions) -----
MDI_FILES = [RAW / "mdi_homicidios_2014_2025.xlsx", RAW / "mdi_homicidios_2026.xlsx"]
MDI_SHEET = "1. Homicidios Intencionales"
INEC_FILE = RAW / "inec_proyecciones.xlsx"
INEC_SHEET = "3.3"  # Etapas de vida por sexo - nivel cantonal 2010-2035 (30 June)
GB_FILE = RAW / "gb_ecu_adm2_simplified.geojson"

FIRST_YEAR = 2014
# Last complete calendar year; later months are preliminary and flagged.
LAST_COMPLETE_YEAR = 2025
# Optional cut-off ("YYYY-MM") to reproduce an earlier data release, e.g. "2026-08".
LAST_MONTH: str | None = None

# Thresholds used by the views (R5)
SMALL_N = 20          # rates based on fewer victims are flagged as unreliable
DENSITY_MIN = 5       # minimum victims per density cell (geoprivacy)
DENSITY_CELL_DEG = 0.05  # ~5.5 km at the equator

# --- Recoding: Spanish police labels -> English view labels -------------------
# Any label not listed here stops the pipeline (no silent miscoding).
WEAPON = {
    "ARMA DE FUEGO": "Firearm",
    "ARMA BLANCA": "Bladed weapon",
    "ARMA CONTUNDENTE": "Blunt object",
    "CONSTRICTORA": "Strangulation",
    "SUSTANCIAS": "Substances",
    "OTROS": "Other",
}
MOTIVE = {
    "DELINCUENCIA COMÚN": "Common crime",
    "VIOLENCIA COMUNITARIA": "Community violence",
    "VIOLENCIA INTRAFAMILIAR": "Intra-family violence",
    "TRANSNACIONAL": "Transnational crime",
    "TERRORISMO": "Terrorism",
    "VIOLENCIA SEXUAL": "Sexual violence",
    "PSICOPATOLOGÍAS": "Psychopathology",
    "SIN_DATO": "Unknown",
}
SEX = {"HOMBRE": "Man", "MUJER": "Woman", "NO DETERMINADO": "Undetermined"}
AGE_BINS = [(0, 14, "0–14"), (15, 29, "15–29"), (30, 44, "30–44"), (45, 64, "45–64"), (65, 200, "65+")]
AGE_LABELS = [b[2] for b in AGE_BINS] + ["Unknown"]

PROFILE_DIMS = {
    "weapon": {"title": "Weapon", "cats": list(WEAPON.values())},
    "motive": {"title": "Presumed motive (police)", "cats": list(MOTIVE.values())},
    "sex": {"title": "Victim sex", "cats": list(SEX.values())},
    "age": {"title": "Victim age", "cats": AGE_LABELS},
}

# Trajectory groups (k = len(GROUP_NAMES)), most to least severe. k = 3 is the largest
# number of groups that stays stable under Poisson resampling and data revisions
# (see qa_groups.json: stability_by_k).
GROUP_NAMES = ["Severe escalation", "Moderate escalation", "Low and stable"]
GROUP_COLORS = ["#b2182b", "#ef8a62", "#c4c4c4"]   # map fills: RdBu red pole, light red, grey
GROUP_LINES = ["#b2182b", "#e07b52", "#9c9c9c"]    # slightly darker for 2 px lines
GROUP_BOOTSTRAP_REPS = 200


def norm_name(s: str) -> str:
    """Upper-case ASCII name without punctuation, for joining by name."""
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().upper()
    return " ".join(re.sub(r"[^A-Z0-9 ]", " ", s).split())


def recode(series: pd.Series, table: dict, what: str) -> pd.Series:
    unknown = sorted(set(series.dropna().unique()) - set(table))
    if unknown:
        raise ValueError(f"Unknown {what} labels in source: {unknown}. Update common.py.")
    return series.map(table)


def month_index(period: pd.Series) -> pd.Series:
    """Months since January of FIRST_YEAR (0-based)."""
    return (period.dt.year - FIRST_YEAR) * 12 + period.dt.month - 1


def month_label(i: int) -> str:
    return f"{FIRST_YEAR + i // 12}-{i % 12 + 1:02d}"


def byar_ci(x, z: float = 1.959964):
    """95% CI for a Poisson count (Byar's approximation; Breslow & Day 1987)."""
    x = np.asarray(x, dtype=float)
    lo = np.where(x > 0, x * (1 - 1 / (9 * np.maximum(x, 1)) - z / (3 * np.sqrt(np.maximum(x, 1)))) ** 3, 0.0)
    x1 = x + 1
    hi = x1 * (1 - 1 / (9 * x1) + z / (3 * np.sqrt(x1))) ** 3
    return lo, hi


def write_qa(name: str, payload: dict) -> None:
    path = QA / f"qa_{name}.json"
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    failed = [k for k, v in payload.get("checks", {}).items() if v is False]
    status = "FAILED: " + ", ".join(failed) if failed else "all checks passed"
    print(f"  QA {path.name}: {status}")
    if failed:
        raise SystemExit(f"QA checks failed in {name}: {failed}")


def silhouette(X: np.ndarray, labels: np.ndarray) -> float:
    from scipy.spatial.distance import cdist

    D = cdist(X, X)
    s = np.zeros(len(X))
    ks = np.unique(labels)
    for i in range(len(X)):
        own = labels == labels[i]
        if own.sum() <= 1:
            continue
        a = D[i, own].sum() / (own.sum() - 1)
        b = min(D[i, labels == k].mean() for k in ks if k != labels[i])
        s[i] = (b - a) / max(a, b)
    return float(s.mean())


def adjusted_rand(a, b) -> float:
    ct = pd.crosstab(pd.Series(a), pd.Series(b)).values
    comb = lambda n: n * (n - 1) / 2  # noqa: E731
    sum_ij = comb(ct).sum()
    sa, sb = comb(ct.sum(1)).sum(), comb(ct.sum(0)).sum()
    expected = sa * sb / comb(ct.sum())
    return float((sum_ij - expected) / ((sa + sb) / 2 - expected))


def is_finite(x) -> bool:
    return x is not None and not (isinstance(x, float) and math.isnan(x))
