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
| **V1 Dónde** (núcleo) | Coropleta de tasas anuales equivalentes con cortes fijos (5, 10, 25, 50, 100), en Oranges de ColorBrewer. Se puede cambiar a *grupo de trayectoria*. Bordes provinciales, etiquetas de las capitales y de los 12 cantones con más víctimas, y un recuadro para Galápagos. Capa opcional **Event density**: un punto por víctima geolocalizada del período, en su ubicación registrada (canvas, ~45 mil puntos) | **Clic en un cantón para seleccionarlo**; otro clic lo deselecciona. Al seleccionar, el mapa hace zoom al cantón, pinta el resto en gris claro y, con la capa de eventos activa, dibuja solo sus puntos. Clic en el mar limpia la selección. Rueda del ratón o botones +/− para hacer zoom; arrastrar para desplazar |
| **V3 Cuándo** (núcleo) | Tasa trimestral anualizada por grupo de trayectoria y la nacional (línea discontinua). Con un cantón seleccionado se muestra **solo su línea** (negro), con su propia escala; en modo comparación, una línea por cantón en su color. Anotaciones de 2021 y 2024; franja de 2026 preliminar | **Arrastrar en horizontal** fija el período de V1, V2 y V4. Botones de períodos predefinidos como alternativa accesible al brush. Al pasar el ratón, cruceta con el valor de cada línea |
| **V2 Ranking** | Los cantones con mayor tasa entre los que tienen ≥ 20 víctimas, tantos como quepan (17 a 1600×900), con IC 95 % (Byar) y color del grupo de trayectoria | Clic en una barra para seleccionar. Si el cantón seleccionado queda fuera de la lista aparece con su posición (p. ej. «86. Quito»); si tiene < 20 víctimas, aparece como «not ranked». Botón ⤢ para expandir a dos columnas. En modo comparación, pestaña **Comparison** (ver abajo) |
| **V4 Perfil** | Arma, motivación presunta, sexo y edad: perfil nacional (gris) frente al cantón seleccionado (negro) o un punto por cantón comparado | Tooltip con porcentajes y conteos. Botón ⤢ para expandir: una dimensión en grande (clic en un panel pequeño para cambiarla) con los porcentajes y conteos escritos |

Arriba hay indicadores del período, la tasa nacional y el cantón seleccionado (o los comparados), más un
**buscador de cantones** y los botones **Compare** y **Clear**. `Esc` limpia la selección o la comparación.

### Modo comparación

- Se activa con el botón **Compare** o con **Shift+clic** en un cantón (si había uno seleccionado, entra
  también a la comparación). Se comparan hasta **5 cantones**; cada uno conserva su color mientras está en la
  comparación. Se añaden o quitan con clic en el mapa, en el ranking o con el buscador; la `×` de V2 también
  los quita.
- **V2 → Comparison**: forest plot con la tasa (punto) y el IC 95 % (línea) de cada cantón y del país, en un eje
  común, con la tasa nacional como línea discontinua. A la derecha: tasa, razón frente a la nacional y cambio
  frente al período anterior de igual duración. Punto hueco = menos de 20 víctimas. Encima, una frase dice si
  la diferencia entre el cantón más alto y el más bajo supera el azar (los IC 95 % no se solapan).
- V1 encuadra y contornea los cantones comparados, V3 dibuja una línea por cantón y V4 un punto por cantón
  sobre el perfil nacional. Al salir del modo, el primer cantón comparado queda seleccionado.

### Colores y accesibilidad

- Rampa de tasas (Oranges) y colores de grupo con luminancia ordenada: se leen en escala de grises y con
  daltonismo. Todas las líneas y cantones comparados llevan etiqueta con su nombre.
- Los 5 colores de comparación (`#3b4cc0`, `#8c6d00`, `#882255`, `#00838f`, `#332288`) tienen contraste ≥ 4,5:1
  con el blanco y una diferencia CIEDE2000 mínima de 11,8 entre cualquier par, con visión normal y con
  protanopia, deuteranopia y tritanopia simuladas. Se verifica con `python tools/check_palette.py`
  (escribe `data/qa/qa_palette.json`).
- Teclado: buscador (Enter), botones de períodos, Compare/Clear, expandir y `Esc`. El mapa y el brush
  requieren puntero.

### Corrección del error de selección en el mapa

En el prototipo anterior (Altair/Vega-Lite), al hacer clic en el mapa no siempre se seleccionaba el cantón. Ahora el mapa
está hecho en D3 y se cambió lo siguiente:

- cada polígono lleva directamente su código DPA, así que la selección se identifica por código y no por un *lookup*;
- las capas superpuestas (etiquetas, contorno de selección, puntos de eventos, bordes provinciales) tienen `pointer-events: none`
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
| `src/02_events.py` | Registros del MDI → agregados cantón × mes, perfil (cada dimensión por separado), celdas de densidad (≥ 5 víctimas, `density_cells.csv`), anclas de etiquetas (solo cantones con ≥ 20 eventos) y la caché local de coordenadas (`data/raw/.cache_points.csv.gz`: cantón, lon, lat, mes) |
| `src/03_geometry.py` | Cruce entre geoBoundaries y los códigos DPA: alias, desempate espacial de Bolívar y Olmedo, fusión de las 3 zonas no delimitadas con control de que cada zona va al cantón de sus eventos |
| `src/04_rates_groups.py` | Persona-años mensuales, tasas con IC de Byar, Empirical Bayes hacia la provincia (varianza estimada con los 221 cantones), Ward + k-means con k = 3 y prueba de estabilidad por remuestreo |
| `src/05_build_app_data.py` | Simplificación topológica con mapshaper y empaquetado en `app/data/*.js`: arrays cantón × mes, perfil y los puntos de eventos (lon, lat, mes, cantón). Los puntos que caen fuera del polígono simplificado de su cantón se mueven al punto más cercano dentro de él (776; 5 a más de 1 km) |
| `src/06_figures.py` | Figuras estáticas del paper (`paper/figures/fig_national.png`, `fig_kchoice.png`) |
| `tools/screenshots.mjs` | Capturas de la app para el paper (`fig_app_default.png`, `fig_app_selection.png`, `fig_app_compare.png`) y tiempos de interacción en `data/qa/qa_performance.json` (`node tools/screenshots.mjs`, usa Edge; ejecutarlo desde PowerShell o cmd: desde Git Bash Edge puede no arrancar) |
| `tools/check_palette.py` | Contraste y distinción con daltonismo simulado de los 5 colores de comparación → `data/qa/qa_palette.json` |

Para reproducir una versión anterior de los datos, define `LAST_MONTH = "2026-08"` en `src/common.py`.

## Paper

`paper/main.tex` (inglés) con sus figuras en `paper/figures/`. Se compila con pdfLaTeX en Overleaf
(subir `main.tex` y la carpeta `figures/`) o en local con `pdflatex main.tex` dos veces. Todas las cifras salen de
`data/processed/` y `data/qa/`.

### Rendimiento medido (Edge 158, 1600×900, `qa_performance.json`)

| Interacción | Mediana | Máximo |
|---|---|---|
| Carga completa | 180 ms | – |
| Seleccionar un cantón | 29 ms | 34 ms |
| Cambiar el período | 30 ms | 31 ms |
| Cambiar el período con la capa de eventos | 34 ms | 79 ms |
| Cambiar el período con la capa de eventos y 4 cantones comparados | 32 ms | 32 ms |
| Añadir un cantón a la comparación | 32 ms | 88 ms |

Cada tiempo va del evento hasta que se han pintado dos fotogramas, así que ~33 ms (dos fotogramas a 60 Hz) es
el mínimo medible. Datos: `geo.js` 168 KB, `app_data.js` 1,9 MB.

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
