# Where Did the Violence Concentrate?

Vistas coordinadas para explorar los homicidios intencionales en Ecuador por cantón, 2014–2026.
Prototipo, pipeline de datos y paper del informe *Where Did the Violence Concentrate? A Nested-Model
Design of Coordinated Views…* (Mateo Pilaquinga, ECMC-COM-1128, 2026SEM02).

## Cómo abrir la aplicación

- **Sin instalar nada:** abre `app/index.html` con doble clic (Chrome, Edge o Firefox). Funciona sin conexión.
- **Con servidor local** (opcional):

  ```bash
  python -m http.server 8765 --directory app
  ```

  y luego abre http://localhost:8765.

La app ocupa una sola pantalla, sin scroll. Se probó a 1280×720, 1366×768, 1440×810 y 1920×1080. Por debajo de unos
1100 px de ancho cambia a un diseño apilado con scroll.

## Vistas e interacción

| Vista | Rol | Interacción |
|---|---|---|
| **V1 Dónde** (núcleo) | Coropleta de tasas anuales equivalentes con cortes fijos (5, 10, 25, 50, 100), en Oranges de ColorBrewer. Se puede cambiar a *grupo de trayectoria*. Bordes provinciales, etiquetas de las capitales y de los 12 cantones con más víctimas, y un recuadro para Galápagos | **Clic en un cantón para seleccionarlo**; otro clic lo deselecciona. Clic en el mar limpia la selección. Rueda del ratón o botones +/− para hacer zoom; arrastrar para desplazar. Capa opcional de densidad de eventos |
| **V3 Cuándo** (núcleo) | Tasa trimestral anualizada por grupo de trayectoria, la nacional (línea discontinua) y la del cantón seleccionado (negro). Anotaciones de 2021 y 2024; franja de 2026 preliminar | **Arrastrar en horizontal** fija el período de V1, V2 y V4. Botones de períodos predefinidos como alternativa accesible al brush |
| **V2 Ranking** | Los 15 cantones con mayor tasa entre los que tienen ≥ 20 víctimas, con IC 95 % (Byar) | Clic en una barra para seleccionar. Si el cantón seleccionado queda fuera del top, aparece con su posición (p. ej. «#86 Quito») |
| **V4 Perfil** | Arma, motivación presunta, sexo y edad: perfil nacional (gris) frente al cantón seleccionado (negro) | Tooltip con porcentajes y conteos |

Arriba hay indicadores del período, la tasa nacional y el cantón seleccionado, más un **buscador de cantones**.
`Esc` limpia la selección.

### Corrección del error de selección en el mapa

En el prototipo anterior (Altair/Vega-Lite), al hacer clic en el mapa no siempre se seleccionaba el cantón. Ahora el mapa
está hecho en D3 y se cambió lo siguiente:

- cada polígono lleva directamente su código DPA, así que la selección se identifica por código y no por un *lookup*;
- las capas superpuestas (etiquetas, contorno de selección, densidad, bordes provinciales) tienen `pointer-events: none`
  y no tapan los clics;
- los cantones con < 20 víctimas solo se atenúan con `fill-opacity`, así que siguen siendo clicables;
- un arrastre para desplazar el mapa no cuenta como clic;
- el zoom y el buscador ayudan a llegar a cantones pequeños como Durán o Samborondón, y Galápagos también es seleccionable.

## Reproducir los datos

Requisitos: Python 3.10+ (`pip install pandas openpyxl shapely scipy numpy matplotlib`) y Node 18+.

```bash
npm install
```

```bash
python src/run_all.py
```

El pipeline completo tarda unos 30 s. Cada paso escribe sus controles automáticos en `data/qa/qa_*.json` y el
pipeline se detiene si alguno falla. El diccionario de datos está en [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md)
y las fuentes, con sus enlaces de descarga, en [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md). Los archivos crudos
(`data/raw/`) contienen datos personales de víctimas: se quedan en local y no se distribuyen.

| Script | Qué hace |
|---|---|
| `src/01_population.py` | Proyecciones INEC rev. 2024 (hoja 3.3): población al 30 de junio de los 221 cantones, 2010–2035, con códigos DPA |
| `src/02_events.py` | Registros del MDI → agregados cantón × mes, perfil (cada dimensión por separado), celdas de densidad (≥ 5 víctimas) y anclas de etiquetas (solo cantones con ≥ 20 eventos) |
| `src/03_geometry.py` | Cruce entre geoBoundaries y los códigos DPA: alias, desempate espacial de Bolívar y Olmedo, fusión de las 3 zonas no delimitadas con control de que cada zona va al cantón de sus eventos |
| `src/04_rates_groups.py` | Persona-años mensuales, tasas con IC de Byar, Empirical Bayes hacia la provincia (varianza estimada con los 221 cantones), Ward + k-means con k = 3 y prueba de estabilidad por remuestreo |
| `src/05_build_app_data.py` | Simplificación topológica con mapshaper y empaquetado en `app/data/*.js` |
| `src/06_figures.py` | Figuras estáticas del paper (`paper/figures/fig_national.png`, `fig_kchoice.png`) |
| `tools/screenshots.mjs` | Capturas de la app para el paper y tiempos de interacción (`node tools/screenshots.mjs`, usa Edge) |

Para reproducir una versión anterior de los datos, define `LAST_MONTH = "2026-08"` en `src/common.py`.

## Paper

`paper/main.tex` (inglés) con sus figuras en `paper/figures/`. Se compila con pdfLaTeX en Overleaf
(subir `main.tex` y la carpeta `figures/`) o en local con `pdflatex main.tex` dos veces. Todas las cifras salen de
`data/processed/` y `data/qa/`. Las líneas marcadas `% VERIFY` citan contexto externo (InSight Crime, Decreto 111,
mapshaper) que hay que confirmar con la fuente original antes de entregar.

## Cambios al integrar esta versión con el proyecto anterior (nov-2026)

Esta carpeta reúne la app en D3 y el pipeline nuevo con la investigación del proyecto anterior (paper, diccionario de
datos). Al integrarlos se corrigió lo siguiente:

1. **El Piedrero** se fusionaba con el cantón Cañar (0303) en lugar de La Troncal (0304). Ahora el 99,1 % de las
   víctimas geolocalizadas cae dentro de su cantón, y un control nuevo verifica que cada zona se asigne al cantón de
   sus eventos.
2. **Empirical Bayes.** La varianza entre cantones se estimaba dentro de cada provincia; con provincias de 2 a 4
   cantones salía cero y todos sus cantones, incluso los grandes, quedaban iguales a la tasa provincial (19 % de los
   casos). Ahora la varianza se estima con los 221 cantones y la media sigue siendo la provincial.
3. **Grupos de trayectoria: k = 3 con Ward + k-means.** La revisión de la fuente de octubre cambió apenas unos pocos
   registros y, aun así, reorganizó por completo el corte de Ward con k = 4. La prueba de estabilidad (200 remuestreos
   de Poisson) muestra que k = 3 refinado con k-means es estable (ARI mediano 0,83; con k = 4 baja a 0,70) y da la misma
   partición con los datos de septiembre y de octubre. Grupos: *Severe escalation* (52 cantones, 40 % de la
   población, 79 % de las víctimas de 2023–2025), *Moderate escalation* (55) y *Low and stable* (114).
4. **Privacidad de las etiquetas.** `label_points.csv` publicaba la mediana de las coordenadas también en cantones
   con una sola víctima, es decir, su ubicación exacta. Ahora solo se usa con ≥ 20 eventos.
5. **Datos hasta septiembre de 2026** (46.107 víctimas). Las tasas nacionales 2014–2025 no cambian
   (5,8 · 14,2 · 27,6 · 46,2 · 39,3 · 51,3); 2026 (ene–sep, anualizada) es 46,0.
