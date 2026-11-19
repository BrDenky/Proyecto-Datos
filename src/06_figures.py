"""Static figures for the paper (paper/figures/), from data/processed and data/qa.

  fig_national.png   national annual-equivalent rate with 95% CI (motivation)
  fig_kchoice.png    silhouette and bootstrap stability by number of groups (choice of k)
Screenshots of the prototype come from tools/screenshots.mjs (node).
Run: python src/06_figures.py
"""
import json

import matplotlib
import pandas as pd

from common import GROUP_NAMES, PROCESSED, QA, ROOT

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

FIG = ROOT / "paper" / "figures"
FIG.mkdir(parents=True, exist_ok=True)
INK, MUTED = "#1F2933", "#6B7280"
plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False})

# --- national rate ------------------------------------------------------------------
nat = pd.read_csv(PROCESSED / "national_year.csv")
prelim = nat.months < 12
fig, ax = plt.subplots(figsize=(7, 2.8))
ax.bar(nat.year.astype(str) + prelim.map({True: "*", False: ""}), nat.rate,
       color=["#FDAE6B" if p else "#E6550D" for p in prelim], width=0.7)
ax.errorbar(range(len(nat)), nat.rate, yerr=[nat.rate - nat.lo, nat.hi - nat.rate], fmt="none", ecolor=INK, lw=0.8)
for k, r in enumerate(nat.rate):
    ax.text(k, nat.hi.iloc[k] + 1, f"{r:.1f}", ha="center", va="bottom", fontsize=8)
ax.set_ylabel("Intentional homicides per 100k")
ax.grid(axis="y", color="#E5E7EB", lw=0.6)
ax.set_axisbelow(True)
fig.tight_layout()
fig.savefig(FIG / "fig_national.png", dpi=220)

# --- choice of k ----------------------------------------------------------------------
q = json.loads((QA / "qa_groups.json").read_text(encoding="utf-8"))
ks = [int(k) for k in q["silhouette_by_k"]]
sil = [q["silhouette_by_k"][str(k)] for k in ks]
med = [q["stability_by_k"][str(k)]["median_ari"] for k in ks]
p10 = [q["stability_by_k"][str(k)]["p10_ari"] for k in ks]
fig, ax = plt.subplots(figsize=(5.2, 2.6))
ax.plot(ks, med, "o-", color="#B2182B", label="Stability: median ARI over 200 Poisson resamples")
ax.fill_between(ks, p10, med, color="#B2182B", alpha=0.12, label="10th percentile to median")
ax.plot(ks, sil, "s--", color=INK, label="Silhouette")
ax.axvline(len(GROUP_NAMES), color=MUTED, lw=0.8, ls=":")
ax.text(len(GROUP_NAMES) + 0.05, 0.98, f"chosen k = {len(GROUP_NAMES)}", color=MUTED, va="top", fontsize=8)
ax.set_xticks(ks)
ax.set_xlabel("Number of trajectory groups k")
ax.set_ylim(0, 1)
ax.legend(frameon=False, fontsize=7, loc="lower left")
fig.tight_layout()
fig.savefig(FIG / "fig_kchoice.png", dpi=220)
print("06 figures written to", FIG)
