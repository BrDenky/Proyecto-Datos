"""Colour-vision check of the comparison palette (COMPARE_COLORS in app/js/app.js).

    python tools/check_palette.py

For normal vision and simulated protanopia, deuteranopia and tritanopia (Machado, Oliveira & Fernandes 2009,
severity 1.0) it prints the smallest CIEDE2000 difference between any two comparison colours, and the
contrast ratio of each colour against white (WCAG 2). Writes data/qa/qa_palette.json.
"""
import itertools
import json
import re
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
src = (ROOT / "app" / "js" / "app.js").read_text(encoding="utf-8")
COLORS = re.findall(r"#[0-9a-fA-F]{6}", re.search(r"const COMPARE_COLORS = \[(.*?)\]", src).group(1))

SIM = {
    "normal": np.eye(3),
    "protanopia": np.array([[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]),
    "deuteranopia": np.array([[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]]),
    "tritanopia": np.array([[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]),
}


def linear(hex_):
    c = np.array([int(hex_[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lab(rgb):
    xyz = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]) @ np.clip(rgb, 0, 1)
    xyz = xyz / np.array([0.95047, 1, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def ciede2000(p, q):
    (L1, a1, b1), (L2, a2, b2) = p, q
    cb = (np.hypot(a1, b1) + np.hypot(a2, b2)) / 2
    g = 0.5 * (1 - np.sqrt(cb ** 7 / (cb ** 7 + 25 ** 7)))
    a1p, a2p = (1 + g) * a1, (1 + g) * a2
    c1, c2 = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1, h2 = np.degrees(np.arctan2(b1, a1p)) % 360, np.degrees(np.arctan2(b2, a2p)) % 360
    dh = 0 if c1 * c2 == 0 else (h2 - h1 - 360 if h2 - h1 > 180 else h2 - h1 + 360 if h2 - h1 < -180 else h2 - h1)
    dL, dC, dH = L2 - L1, c2 - c1, 2 * np.sqrt(c1 * c2) * np.sin(np.radians(dh / 2))
    lb, cbp = (L1 + L2) / 2, (c1 + c2) / 2
    hb = h1 + h2 if c1 * c2 == 0 else ((h1 + h2) / 2 if abs(h1 - h2) <= 180 else (h1 + h2 + 360) / 2)
    t = (1 - 0.17 * np.cos(np.radians(hb - 30)) + 0.24 * np.cos(np.radians(2 * hb))
         + 0.32 * np.cos(np.radians(3 * hb + 6)) - 0.20 * np.cos(np.radians(4 * hb - 63)))
    sl = 1 + 0.015 * (lb - 50) ** 2 / np.sqrt(20 + (lb - 50) ** 2)
    sc, sh = 1 + 0.045 * cbp, 1 + 0.015 * cbp * t
    rt = -2 * np.sqrt(cbp ** 7 / (cbp ** 7 + 25 ** 7)) * np.sin(np.radians(60 * np.exp(-((hb - 275) / 25) ** 2)))
    return float(np.sqrt((dL / sl) ** 2 + (dC / sc) ** 2 + (dH / sh) ** 2 + rt * (dC / sc) * (dH / sh)))


def contrast_white(hex_):
    y = float(np.array([0.2126, 0.7152, 0.0722]) @ linear(hex_))
    return 1.05 / (y + 0.05)


result = {"colors": COLORS, "min_ciede2000": {}, "contrast_vs_white": {c: round(contrast_white(c), 1) for c in COLORS}}
for name, m in SIM.items():
    labs = [lab(m @ linear(c)) for c in COLORS]
    d, i, j = min((ciede2000(labs[i], labs[j]), i, j) for i, j in itertools.combinations(range(len(COLORS)), 2))
    result["min_ciede2000"][name] = {"value": round(d, 1), "pair": [COLORS[i], COLORS[j]]}
result["checks"] = {
    "all_pairs_ciede2000_at_least_10": all(v["value"] >= 10 for v in result["min_ciede2000"].values()),
    "all_contrast_at_least_4_5": all(v >= 4.5 for v in result["contrast_vs_white"].values()),
}
(ROOT / "data" / "qa" / "qa_palette.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
print(json.dumps(result, indent=2))
