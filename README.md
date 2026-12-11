# Cortes Transparentes · Petrografía (PWA)

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.23196784.svg)](https://doi.org/10.5281/zenodo.23196784)

Editor petrográfico de cortes transparentes (secciones delgadas): imágenes PPL/XPL,
minerales con propiedades ópticas, alteración, metadatos con coordenadas UTM,
descripción asistida por IA, reporte de texto y exportación a **KMZ** y **Shapefile**.

App web progresiva (PWA): **instalable** en móvil y escritorio y con **uso offline**.

## Uso

Visítala en GitHub Pages y, en Chrome/Edge, pulsa **Instalar app**
(en Android/iOS: *Agregar a pantalla de inicio*).

- La función **Descripción con IA** requiere pegar tu propia API key de Gemini (gratis) o
  de Anthropic (pestaña *IA*); se guarda solo en tu navegador. Identifica minerales (con
  confianza, rasgos diagnósticos y alternativas), otros componentes (vidrio, masa
  fundamental, amígdalas, venillas…) y la alteración de la roca. Con «Identificar» en una
  anotación analiza un grano o zona puntual. En el plan gratuito de Gemini, Google puede
  usar las imágenes: no lo uses con cortes confidenciales.

## Modelo local (pestaña *Modelo local*)

Un clasificador que **aprende de tus propios cortes**, sin internet ni clave y sin que
las imágenes salgan del navegador:

1. En *Imágenes → Conteo de puntos* cuenta algunos puntos y pulsa **Enseñar al modelo
   local**. Cada punto queda como ejemplo (recorte PPL + XPL).
2. Un modelo base congelado (DINOv2-small, ~25 MB, se descarga una vez) convierte cada
   recorte en un vector y se entrena una regresión logística sobre esos vectores.
3. **Pre-etiquetar** sugiere la clase de los puntos sin asignar; **Siguiente duda** lleva a
   los puntos donde el modelo duda más (los que más enseñan).
4. **Evaluar** mide la exactitud dejando fuera un corte completo (el corte se identifica
   por el *ID de muestra*) y ajusta, para cada clase, la curva de aprendizaje
   `error(n) ≈ e∞ + a·n^(−b)`: el **n óptimo** es donde un ejemplo más mejora menos de
   1 punto porcentual cada 10 ejemplos, y `e∞` es el error mínimo alcanzable sólo con imagen.
5. Las clases que alcanzan buena exactitud pasan a resolverse localmente; las demás siguen
   usando la API («relevo»), y lo que ya contaste se entrega a la API como dato fijo.

La biblioteca vive en el navegador (IndexedDB): respáldala con **Respaldar biblioteca**
(.zip) e impórtala en otro equipo. Si existe `vendor/modelo-base/` (modelo preentrenado
con datos públicos), el clasificador parte de él.

### Modelo base preentrenado (`vendor/modelo-base/`)

Trae 23 clases y 20 vectores de referencia por clase, calculados con el mismo DINOv2-small
que usa la app. Se entrenó con dos conjuntos públicos:

- **LITHOS** (Ruiz Puentes et al., 2025, NeurIPS Datasets and Benchmarks; arXiv:2511.00328),
  licencia CC BY-NC-SA 4.0 — 105.802 granos de 580 láminas, casi todas sedimentarias.
- **Registered Angular Mineral Segmentation Dataset** (Zhu y Yang, 2026,
  doi:10.6084/m9.figshare.33122762), derivado del conjunto de láminas de la Universidad de
  Nanjing, licencia CC BY 4.0.

Por la cláusula «compartir igual» de LITHOS, los archivos de `vendor/modelo-base/` se
distribuyen bajo **CC BY-NC-SA 4.0**. Exactitud medida dejando fuera láminas completas:
~48 % en promedio por clase (detalle por clase en `vendor/modelo-base/MODELO.md`). Es un
punto de partida: la app no resuelve ninguna clase sólo con el modelo base hasta que agregues
ejemplos de tus propios cortes.

La estimación de alteración desde el conteo usa reglas de ensamble (revisadas por
petrografía) y excluye minerales que en rocas sedimentarias o metamórficas son primarios.
Las pruebas de la parte matemática se corren con `node tests/ia-local.test.js`.
- La exportación KMZ/SHP y los íconos requieren conexión la primera vez; luego
  quedan disponibles offline.

## Estructura

- `index.html` — la app completa (React + Babel embebidos).
- `manifest.webmanifest` — manifiesto de la PWA.
- `sw.js` — service worker (precache del shell + cache de dependencias CDN).
- `icons/` — íconos 192 / 512 / maskable.

> El código fuente (componente React + scripts de build PowerShell) se mantiene
> aparte; este repositorio contiene la app ya empaquetada para servir por HTTPS.

## Licencia y cómo citar

© 2026 SERNAGEOMIN / Carlos Venegas Benavides. El trabajo original de este repositorio se distribuye bajo
**[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/deed.es)**: se puede compartir y adaptar
**citando la fuente** y **sin fines comerciales**. Ver [`LICENSE`](LICENSE).

Las librerías de terceros incluidas (por ejemplo en `vendor/`) conservan sus propias licencias.

Cita sugerida:

> SERNAGEOMIN / Venegas Benavides, C. (2026). Cortes Transparentes: editor petrográfico [aplicación web]. https://cvenegas-sernageomin.github.io/cortes-transparentes/ · DOI: https://doi.org/10.5281/zenodo.23196784
