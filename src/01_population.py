"""S2 - INEC population estimates and projections (rev. 2024), canton level.

Output: data/processed/cantons.csv            (221 cantons: code, name, province)
        data/processed/population_canton_year.csv (code, year, pop at 30 June)
"""
import pandas as pd

from common import INEC_FILE, INEC_SHEET, PROCESSED, write_qa

raw = pd.read_excel(INEC_FILE, sheet_name=INEC_SHEET, header=None, dtype=object)

# Header rows: row 13 holds the years (every third column), row 14 holds sex.
years_row, sex_row = raw.iloc[13], raw.iloc[14]
year_cols = {}
current_year = None
for col in range(6, raw.shape[1]):
    if pd.notna(years_row[col]):
        current_year = int(str(years_row[col]).strip())
    if current_year is not None and str(sex_row[col]).strip() == "Total":
        year_cols[current_year] = col

body = raw.iloc[15:]
body = body[(body[5] == "Total") & body[3].notna()]
cantons = pd.DataFrame({
    "code": body[3].astype(str).str.zfill(4),
    "name": body[4].astype(str).str.strip(),
    "prov_code": body[1].astype(str).str.zfill(2),
    "prov_name": body[2].astype(str).str.strip(),
})
# Same canton name used by INEC and the press
cantons.loc[cantons.name == "Distrito Metropolitano de Quito", "name"] = "Quito"

pop = pd.concat(
    [pd.DataFrame({"code": cantons.code.values, "year": y, "pop": body[c].astype(int).values}) for y, c in year_cols.items()]
)
national = raw[raw[1].astype(str).str.startswith("Total Nacional")]
nat_by_year = {y: int(national.iloc[0][c]) for y, c in year_cols.items()}
sum_by_year = pop.groupby("year")["pop"].sum().to_dict()

cantons.to_csv(PROCESSED / "cantons.csv", index=False)
pop.to_csv(PROCESSED / "population_canton_year.csv", index=False)

write_qa("population", {
    "n_cantons": len(cantons),
    "years": [min(year_cols), max(year_cols)],
    "national_2025": nat_by_year.get(2025),
    "checks": {
        "221_cantons": len(cantons) == 221,
        "unique_codes": cantons.code.is_unique,
        "cantons_sum_to_national_every_year": all(abs(sum_by_year[y] - nat_by_year[y]) <= 50 for y in year_cols),
    },
})
print(f"01 population: {len(cantons)} cantons, years {min(year_cols)}-{max(year_cols)}")
