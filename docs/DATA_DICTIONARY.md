# Data dictionary

All tables are produced by `python src/run_all.py` and contain **aggregates only**: no victim-level row is
published. Join key everywhere: `code`, the 4-digit canton code of INEC's División Político-Administrativa
(text, e.g. `"0901"`). Months are indexed `m = 0` for January 2014 (`m = 152` is September 2026).

## Processed tables (`data/processed/`)

| File | Grain | Columns |
|---|---|---|
| `cantons.csv` | 221 cantons | `code`, `name` (INEC; "Quito" for the Distrito Metropolitano), `prov_code`, `prov_name` |
| `population_canton_year.csv` | canton × year 2010–2035 | `code`, `year`, `pop` (INEC rev. 2024, 30 June) |
| `canton_month.csv` | canton × month, only months with ≥ 1 victim | `code`, `m`, `victims` |
| `person_years_month.csv` | 221 rows × 153 month columns | person-years per canton and month: population interpolated to mid-month ÷ 12 |
| `profile_month.csv` | canton × month × dimension × category | `code`, `m`, `dim` (`weapon`, `motive`, `sex`, `age`), `cat`, `n`. Each dimension aggregated on its own, never cross-tabulated |
| `density_cells.csv` | ~5.5 km cell (0.05°), whole period | `cx`, `cy` (cell centre), `n` (victims). Cells with < 5 victims suppressed (2,804 victims, 6 %) |
| `label_points.csv` | cantons with ≥ 20 geolocated events | `code`, `lon`, `lat`: median event location, used to place map labels on the urban core. Other cantons use a point inside their polygon |
| `cantons.geojson` | 221 polygons | `code`, `name`, `prov_code`, `prov_name`; undelimited zones merged (El Piedrero → La Troncal 0304, Las Golondrinas → Cotacachi 1003, Manga del Cura → El Carmen 1304) |
| `geo_simplified.topo.json` | topology | cantons simplified with mapshaper (shared borders kept) + provinces dissolved from cantons |
| `national_year.csv` | year 2014–2026 | `year`, `victims`, `rate`, `lo`, `hi` (95 % CI), `months` (12, or 9 for 2026) |
| `groups.csv` | 221 cantons | `code`, `group`, `eb_YYYY_YY` (smoothed rate per 100k for each two-year period), `victims_2014_2025`, `small_n` (< 20 victims: group mostly reflects the province) |
| `group_linkage.csv` | 220 merges | Ward linkage matrix (`left`, `right`, `distance`, `size`) |

## Definitions

- **Rate** of any period P = 100,000 × Σ victims ÷ Σ person-years. Annual-equivalent for any period length,
  including the 9 preliminary months of 2026 and any interval brushed in the app.
- **95 % CI**: Poisson count, Byar's approximation (Breslow & Day 1987), computed in the pipeline and in the app.
- **Small N**: fewer than 20 victims in the period → faded in V1, excluded from the V2 ranking.
- **Trajectory groups**: six two-year periods 2014–15 … 2024–25 (2026 not used); empirical-Bayes smoothing with
  the province rate as prior mean and the between-canton variance estimated from all 221 cantons; features
  `log(rate + 10)`; Ward clustering refined with k-means, k = 3 (most stable informative k, see `qa_groups.json`).

| Group | Cantons | Median smoothed rate 2014–15 → 2024–25 | Rate 2023–25 | Population | Victims |
|---|---|---|---|---|---|
| Severe escalation | 52 | 10.6 → 85.9 | 91.3 | 39.6 % | 79.3 % |
| Moderate escalation | 55 | 6.9 → 34.0 | 34.6 | 17.5 % | 13.3 % |
| Low and stable | 114 | 3.4 → 6.0 | 7.9 | 42.9 % | 7.4 % |

- **Category labels** (Spanish police label → English): *Arma de fuego* → Firearm, *arma blanca* → Bladed weapon,
  *arma contundente* → Blunt object, *constrictora* → Strangulation, *sustancias* → Substances, *otros* → Other;
  *delincuencia común* → Common crime, *violencia comunitaria* → Community violence, *violencia intrafamiliar* →
  Intra-family violence, *transnacional* → Transnational crime, *terrorismo* → Terrorism, *violencia sexual* →
  Sexual violence, *psicopatologías* → Psychopathology, *SIN_DATO* → Unknown; *hombre / mujer / no determinado* →
  Man / Woman / Undetermined; age 0–14, 15–29, 30–44, 45–64, 65+, Unknown. The full tables are in `src/common.py`;
  an unknown label stops the pipeline.

## QA files (`data/qa/`)

| File | What it checks |
|---|---|
| `qa_population.json` | 221 unique codes; cantons add up to the national total every year |
| `qa_events.json` | victims per year; no unknown canton code; conservation of canton-month and profile totals; 2023 = 8,247; label anchors from ≥ 20 events |
| `qa_geometry.json` | tie-breaks for Bolívar and Olmedo; zone merges (agreement before/after, majority canton inside each zone); 99.1 % of geolocated victims inside their canton |
| `qa_groups.json` | silhouette and bootstrap stability by k; group summary 2023–25; ARI vs unsmoothed rates; naming checks |
| `qa_app_data.json` | all 221 cantons in the topology; victims and profile conserved in the packed arrays |
| `qa_performance.json` | load, selection and period-change latency in Edge (from `tools/screenshots.mjs`) |
