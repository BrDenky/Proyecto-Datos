"""Rates, person-years and trajectory groups.

* Person-years: population linearly interpolated from the 30-June estimates to the
  middle of each month, divided by 12. rate(P) = 1e5 * sum(victims) / sum(person-years)
  is therefore annual-equivalent for any period P (eq. 1 of the report).
* Trajectory groups: complete years pooled into six two-year periods; each canton's
  rate is smoothed with an empirical-Bayes estimator (Marshall 1991) that shrinks it
  toward its province's rate; features log(rate + 10); Ward clustering refined with
  k-means, k = len(GROUP_NAMES) = 3; stability checked by Poisson resampling.
Outputs: data/processed/person_years_month.csv, data/processed/groups.csv,
         data/processed/national_year.csv, data/processed/group_linkage.csv
"""
import numpy as np
import pandas as pd
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.cluster.vq import kmeans2

from common import (FIRST_YEAR, GROUP_BOOTSTRAP_REPS, GROUP_NAMES, LAST_COMPLETE_YEAR, PROCESSED, SMALL_N,
                    adjusted_rand, byar_ci, silhouette, write_qa)

cantons = pd.read_csv(PROCESSED / "cantons.csv", dtype=str)
pop = pd.read_csv(PROCESSED / "population_canton_year.csv", dtype={"code": str})
cm = pd.read_csv(PROCESSED / "canton_month.csv", dtype={"code": str})
n_months = int(cm.m.max()) + 1
codes = cantons.code.tolist()

# --- person-years per canton-month ----------------------------------------------
P = pop.pivot(index="code", columns="year", values="pop").loc[codes]
yrs = P.columns.values.astype(float) + 0.5          # 30 June ~ mid-year
t = FIRST_YEAR + (np.arange(n_months) + 0.5) / 12   # middle of each month
py = np.vstack([np.interp(t, yrs, P.loc[c].values.astype(float)) for c in codes]) / 12.0
V = np.zeros((len(codes), n_months))
idx = {c: i for i, c in enumerate(codes)}
for r in cm.itertuples():
    V[idx[r.code], r.m] = r.victims

pd.DataFrame(py.round(2), index=codes).to_csv(PROCESSED / "person_years_month.csv")

# National rate by year with Poisson CI (Figure 1 of the report)
years = np.arange(FIRST_YEAR, FIRST_YEAR + (n_months + 11) // 12)
nat = []
for y in years:
    sl = slice((y - FIRST_YEAR) * 12, min((y - FIRST_YEAR + 1) * 12, n_months))
    v, p = V[:, sl].sum(), py[:, sl].sum()
    lo, hi = byar_ci(v)
    nat.append({"year": int(y), "victims": int(v), "rate": round(1e5 * v / p, 2),
                "lo": round(1e5 * float(lo) / p, 2), "hi": round(1e5 * float(hi) / p, 2),
                "months": sl.stop - sl.start})
nat = pd.DataFrame(nat)
nat.to_csv(PROCESSED / "national_year.csv", index=False)

# --- trajectory features ----------------------------------------------------------
periods = [(y, y + 1) for y in range(FIRST_YEAR, LAST_COMPLETE_YEAR, 2)]  # 2014-15 ... 2024-25
pv = np.column_stack([V[:, (a - FIRST_YEAR) * 12:(b - FIRST_YEAR + 1) * 12].sum(1) for a, b in periods])
pp = np.column_stack([py[:, (a - FIRST_YEAR) * 12:(b - FIRST_YEAR + 1) * 12].sum(1) for a, b in periods])
raw_rate = pv / pp

def eb_features(pv: np.ndarray) -> np.ndarray:
    """log(EB-smoothed rate per 100k + 10) for each canton and period.

    Prior mean = the canton's province rate; prior (between-canton) variance estimated
    once per period from all 221 cantons. Estimating the variance inside each province
    is unstable (five provinces have <= 4 cantons): it often comes out <= 0 and then
    shrinks every canton of the province, large ones included, to the province rate.
    """
    eb = np.zeros_like(pp)
    for j in range(pp.shape[1]):
        y, n = pv[:, j], pp[:, j]
        prior = np.zeros_like(n)
        for p_code in np.unique(prov):
            mask = prov == p_code
            prior[mask] = y[mask].sum() / n[mask].sum()
        r = y / n
        s2 = max((n * (r - prior) ** 2).sum() / n.sum() - prior.mean() / n.mean(), 0.0)
        w = s2 / (s2 + prior / n)                                   # shrinkage weight per canton
        eb[:, j] = prior + w * (r - prior)
    return np.log(1e5 * eb + 10)


def cluster(X: np.ndarray, k: int) -> np.ndarray:
    """Ward hierarchical clustering refined with k-means (Ward centroids as seeds).

    Plain Ward cuts proved fragile: a revision of the source in Oct 2026 that moved
    rates in 14 cantons reshuffled the k = 4 cut completely. The k-means refinement
    optimises the partition globally and is markedly more stable (qa: stability_by_k).
    """
    lab = fcluster(linkage(X, method="ward"), k, criterion="maxclust")
    seeds = np.vstack([X[lab == c].mean(0) for c in range(1, k + 1)])
    _, refined = kmeans2(X, seeds, minit="matrix", iter=100)
    return refined + 1


prov = cantons.prov_code.values
K = len(GROUP_NAMES)
X = eb_features(pv)
eb = (np.exp(X) - 10) / 1e5
Z = linkage(X, method="ward")
pd.DataFrame(Z, columns=["left", "right", "distance", "size"]).to_csv(PROCESSED / "group_linkage.csv", index=False)
lab = cluster(X, K)
sil = {k: round(silhouette(X, cluster(X, k)), 3) for k in range(2, 7)}
lab_raw = cluster(np.log(1e5 * raw_rate + 10), K)

# Stability: re-draw every canton-period count from a Poisson with the observed mean,
# recompute features and groups, and compare with the original partition (ARI).
rng = np.random.default_rng(2026)
boot_X = [eb_features(rng.poisson(pv).astype(float)) for _ in range(GROUP_BOOTSTRAP_REPS)]
stability = {}
for k in range(2, 7):
    base = cluster(X, k)
    ari = np.array([adjusted_rand(base, cluster(Xb, k)) for Xb in boot_X])
    stability[k] = {"median_ari": round(float(np.median(ari)), 2), "p10_ari": round(float(np.percentile(ari, 10)), 2)}

# Name groups from their median smoothed trajectories (checked below on every run)
med = {k: np.median(1e5 * eb[lab == k], axis=0) for k in np.unique(lab)}
order = sorted(med, key=lambda k: -med[k][-1])
name_of = {k: GROUP_NAMES[i] for i, k in enumerate(order)}
groups = pd.DataFrame({"code": codes, "group": [name_of[k] for k in lab]})
for j, (a, b) in enumerate(periods):
    groups[f"eb_{a}_{str(b)[2:]}"] = (1e5 * eb[:, j]).round(2)
v1425 = V[:, : (LAST_COMPLETE_YEAR - FIRST_YEAR + 1) * 12].sum(1)
groups["victims_2014_2025"] = v1425.astype(int)
groups["small_n"] = v1425 < SMALL_N
groups.to_csv(PROCESSED / "groups.csv", index=False)

# Table 2 of the report: group summary for 2023-2025
s23 = slice((2023 - FIRST_YEAR) * 12, (2026 - FIRST_YEAR) * 12)
summary = []
for g in GROUP_NAMES:
    mk = groups.group.values == g
    k = [kk for kk in name_of if name_of[kk] == g][0]
    summary.append({
        "group": g, "cantons": int(mk.sum()),
        "median_2014_15": round(float(med[k][0]), 1), "median_2024_25": round(float(med[k][-1]), 1),
        "rate_2023_25": round(1e5 * V[mk, s23].sum() / py[mk, s23].sum(), 1),
        "population_share": round(float(py[mk, s23].sum() / py[:, s23].sum()), 3),
        "victims_share": round(float(V[mk, s23].sum() / V[:, s23].sum()), 3),
    })

rates = [s["median_2024_25"] for s in summary]
write_qa("groups", {
    "periods": [f"{a}-{b}" for a, b in periods],
    "method": "log(EB rate + 10), province prior, global variance; Ward + k-means refinement",
    "k": K,
    "silhouette_by_k": sil,
    "stability_by_k": stability,
    "adjusted_rand_vs_unsmoothed": round(adjusted_rand(lab, lab_raw), 3),
    "cantons_flagged_small_n_2014_2025": int(groups.small_n.sum()),
    "summary_2023_2025": summary,
    "national_rate_by_year": nat.set_index("year")["rate"].to_dict(),
    "checks": {
        "k_groups": len(np.unique(lab)) == K,
        "chosen_k_stable": stability[K]["median_ari"] >= 0.75,
        "names_ordered_by_2024_25_level": rates == sorted(rates, reverse=True),
        "low_and_stable_below_10": summary[-1]["median_2024_25"] < 10 and summary[-1]["median_2014_15"] < 10,
        "escalation_groups_rise": all(s["median_2024_25"] > 2 * s["median_2014_15"] for s in summary[:-1]),
    },
})
print("04 groups:", {s["group"]: s["cantons"] for s in summary}, "| silhouette", sil,
      "| stability", {k: v["median_ari"] for k, v in stability.items()})
