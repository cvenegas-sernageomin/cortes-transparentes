# Modelo base de Cortes Transparentes — versión 2026.12.11

Cabeza logística sobre DINOv2-small (Xenova/dinov2-small, ONNX q8) para clasificar granos en láminas delgadas a partir de un recorte cuadrado centrado en el punto, en luz paralela (PPL) y nícoles cruzados (XPL).

## Licencia

**CC BY-NC-SA 4.0.** Los ejemplos y la cabeza derivan de LITHOS, que se publica con CC BY-NC-SA 4.0; la cláusula «compartir igual» obliga a distribuir esta carpeta con la misma licencia. El resto de la app mantiene su licencia CC BY-NC 4.0.

## Fuentes

- **LITHOS (Large-scale Imaging and Thin-section Optical-polarization Set)** — CC BY-NC-SA 4.0. Ruiz Puentes, P. et al. (2025). Towards Automated Petrography. NeurIPS 2025 Datasets and Benchmarks. arXiv:2511.00328. Código: github.com/BCV-Uniandes/LITHOS (MIT). <https://www.kaggle.com/datasets/paolaruizpuentes/lithos-dataset>
- **Registered Angular Mineral Segmentation Dataset (derivado de Nanjing University Rock Thin Section Image Dataset)** — CC BY 4.0. Zhu, J. y Yang, J. (2026). Registered Angular Mineral Segmentation Dataset. figshare, doi:10.6084/m9.figshare.33122762.v2; IEEE DataPort, doi:10.21227/sa8g-wr95. Imágenes originales: Nanjing University Rock Thin Section Image Dataset. <https://doi.org/10.6084/m9.figshare.33122762>

## Contrato del vector

- Recorte: cuadrado centrado en el punto, lado = 10 % del lado corto de la imagen, llevado a 224 px.
- Preprocesamiento de `preprocessor_config.json` (lado corto a 256, centro 224, normalización ImageNet).
- Vista: token CLS `last_hidden_state[0,0,:]` (384), normalizado L2.
- Ejemplo: concat [PPL, XPL] = 768; la vista que falte va en ceros.
- Cabeza: `logits = W·x + b` (sin el factor de escala del clasificador local), luego softmax.

## Evaluación

5 pliegues agrupados por lámina (LITHOS) o por roca (RAMSD), C=0.0005. Nunca entran granos de la misma lámina en entrenamiento y prueba. Exactitud global 40.0%; balanceada (promedio por clase) 48.0%.

n óptimo = ejemplos por clase a partir de los cuales un ejemplo más mejora menos de 1 punto % cada 10 ejemplos, según el ajuste error(n) = e_inf + a·n^(−b) (mismo criterio que `nOptimo` de ia-local.js).

| Clase | Tipo | Exactitud | Solo PPL | Solo XPL | Ejemplos | Láminas | e_inf | n óptimo | Se confunde con |
|---|---|---|---|---|---|---|---|---|---|
| Cuarzo monocristalino | primario | 36.2% | 31.1% | 27.8% | 29879 | 390 | 72.8% | 2 | Cuarzo policristalino (19%), Minerales pesados (9%) |
| Fragmento lítico | componente | 34.4% | 23.2% | 29.8% | 23131 | 382 | 27.4% | 29 | Feldespato (12%), Minerales pesados (10%) |
| Cuarzo policristalino | primario | 36.4% | 27.4% | 32.2% | 17702 | 391 | 73.7% | 19 | Cuarzo monocristalino (16%), Cuarzo (13%) |
| Feldespato | primario | 21.4% | 9.6% | 17.6% | 10198 | 407 | 67.4% | 14 | Fragmento lítico (12%), Cuarzo monocristalino (9%) |
| Cuarzo | primario | 41.6% | 24.3% | 37.3% | 8100 | 118 | 77.6% | 32 | Cuarzo policristalino (10%), Cuarzo monocristalino (8%) |
| Bioclasto | componente | 85.5% | 76.0% | 85.6% | 7000 | 128 | 26.7% | 32 | Intraclasto (4%), Calcita (3%) |
| Plagioclasa | primario | 43.8% | 21.5% | 37.3% | 4553 | 77 | 19.5% | 35 | Feldespato alcalino (11%), Sanidina (6%) |
| Feldespato alcalino | primario | 79.3% | 75.0% | 78.8% | 2013 | 27 | 8.2% | 18 | Plagioclasa (7%), Cuarzo (3%) |
| Piroxeno | primario | 44.2% | 41.8% | 27.3% | 1390 | 31 | 40.3% | 20 | Olivino (11%), Anfíbol (10%) |
| Anfíbol | primario | 51.0% | 34.5% | 41.8% | 1160 | 22 | 4.0% | 97 | Hornblenda (11%), Biotita (5%) |
| Mica | primario | 42.7% | 38.5% | 38.7% | 793 | 154 | 29.7% | 48 | Fragmento lítico (9%), Minerales pesados (7%) |
| Hornblenda | primario | 40.7% | 38.6% | 28.4% | 722 | 10 | 61.5% | 30 | Piroxeno (17%), Biotita (10%) |
| Calcita | alteracion | 52.9% | 25.6% | 31.0% | 667 | 25 | 0.0% | 41 | Bioclasto (16%), Plagioclasa (11%) |
| Olivino | primario | 50.0% | 40.5% | 57.9% | 598 | 8 | 24.3% | 14 | Piroxeno (29%), Mica (4%) |
| Minerales pesados | primario | 30.9% | 33.4% | 15.3% | 563 | 154 | 24.6% | 29 | Cuarzo monocristalino (15%), Fragmento lítico (12%) |
| Moscovita | primario | 50.2% | 35.8% | 42.3% | 544 | 15 | 4.9% | 81 | Cuarzo (12%), Mica (8%) |
| Dolomita | primario | 88.8% | 82.2% | 87.2% | 376 | 10 | 4.3% | 16 | Calcita (3%), Bioclasto (2%) |
| Biotita | primario | 52.9% | 51.1% | 31.0% | 348 | 22 | 17.5% | 74 | Anfíbol (13%), Hornblenda (12%) |
| Microclina | primario | 58.0% | 19.6% | 54.8% | 219 | 20 | 0.0% | 77 | Sanidina (13%), Ortoclasa (8%) |
| Opacos | componente | 42.6% | 44.4% | 18.5% | 216 | 36 | 18.2% | 72 | Anfíbol (9%), Minerales pesados (8%) |
| Sanidina | primario | 63.1% | 54.9% | 54.4% | 206 | 22 | 14.8% | 38 | Microclina (12%), Plagioclasa (6%) |
| Ortoclasa | primario | 20.2% | 13.8% | 17.7% | 203 | 18 | 57.7% | 12 | Sanidina (19%), Plagioclasa (14%) |
| Intraclasto | componente | 36.5% | 27.6% | 25.6% | 156 | 22 | 8.0% | 87 | Fragmento lítico (15%), Minerales pesados (14%) |

## Limitaciones

- LITHOS es sobre todo petrografía sedimentaria (areniscas y carbonatos); RAMSD aporta ígneas y metamórficas, pero con solo 8 minerales. Clases con pocas láminas (Olivino, Hornblenda, Dolomita) tienen métricas inestables.
- Las clases genéricas (Feldespato, Mica, Anfíbol, Piroxeno, Minerales pesados) y las subclases de cuarzo siguen las recomendaciones del agente geólogo; ver «Decisiones abiertas del mapeo» en el README del repositorio de entrenamiento.
- Se excluyen «Mosaico cristalino» y «Otro» por heterogéneos.
- La curva de aprendizaje se mide con n ≤ 320 por clase sobre una submuestra balanceada de prueba; e_inf y n óptimo son orientativos y en algunas clases e_inf supera el error del modelo completo, que se entrena con muchos más ejemplos.
- La exactitud global (dominada por las clases abundantes) es menor que la balanceada; ambas son por grano aislado, sin contexto de la roca.
