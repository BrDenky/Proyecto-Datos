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

Victim-level rows are read in memory only. Published outputs (`data/processed/`, `app/data/`) contain only:
counts by canton × month; profile counts by canton × month for each dimension separately (weapon, motive, sex, age,
never cross-tabulated); and event density in ~5.5 km cells with at least 5 victims over the whole period.
Ethnicity, education and occupation are not used.
