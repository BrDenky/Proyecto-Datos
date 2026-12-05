# Data sources and retrieval

All files go to `data/raw/` (local only, never distributed). Retrieved 2026-11-06.

| ID | Source | File in `data/raw/` | URL |
|---|---|---|---|
| S1 | Ministerio del Interior, *Homicidios intencionales*, 2014–2025 | `mdi_homicidios_2014_2025.xlsx` | https://www.datosabiertos.gob.ec/dataset/homicidios-intencionales (resource `mdi_homicidios_intencionales_pm_2014-2025.xlsx`) |
| S1 | Ministerio del Interior, *Homicidios intencionales*, 2026 (Jan–Sep, preliminary) | `mdi_homicidios_2026.xlsx` | same dataset, resource `mdi_homicidios_intencionales_pm_2026_enero_septiembre.xlsx` |
| S2 | INEC, *Estimaciones y proyecciones de población*, rev. 2024 (Census 2022 base) | `inec_proyecciones.xlsx` | https://www.ecuadorencifras.gob.ec/documentos/web-inec/Poblacion_y_Demografia/Proyecciones_Poblacionales/censo_2022/revision_2024_areas/Tabulados_Estimacion_Proyeccion_v2.xlsx |
| S3 | geoBoundaries ECU ADM2 (gbOpen, simplified), CC BY 3.0 IGO | `gb_ecu_adm2_simplified.geojson` | https://github.com/wmgeolab/geoBoundaries/raw/9469f09/releaseData/gbOpen/ECU/ADM2/geoBoundaries-ECU-ADM2_simplified.geojson |

The MDI resource list can be queried through CKAN:

```bash
curl "https://www.datosabiertos.gob.ec/api/3/action/package_show?id=homicidios-intencionales"
```

## Privacy

Victim-level rows are read in memory only and raw files stay in `data/raw/`. Published outputs contain:

- `data/processed/`: counts by canton × month; profile counts by canton × month for each dimension separately
  (weapon, motive, sex, age, never cross-tabulated); event density in ~5.5 km cells with at least 5 victims over
  the whole period; label anchors only for cantons with ≥ 20 geolocated events.
- `app/data/app_data.js`: the same canton × month and profile aggregates, plus the map's event layer: for each
  geolocated victim, its recorded coordinates (rounded to 1e-4°, ~11 m), month and canton, and **no other
  attribute**, so a point cannot be linked to weapon, motive, sex or age. Points outside the simplified polygon
  of their canton are moved just inside it (see `qa_app_data.json`).

Ethnicity, education and occupation are not used.
