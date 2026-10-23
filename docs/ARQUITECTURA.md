# Arquitectura de GasPlan 3D v0.3.8

## Código fuente
El proyecto conserva la lógica de la demo original en `src/app.js` dentro de una función autoejecutable, sin dependencias de red. Para facilitar las mejoras se separó CSS/HTML/JS **sin refactorizar el motor**. No se promete una arquitectura de producción.

## Organización funcional dentro de `src/app.js`

| Área | Funciones / constantes que buscar | Uso |
|---|---|---|
| Catálogo | `diaOptions`, `applianceTypes`, `inferApplianceType` | Diámetros nominales y tipos de equipos. |
| Modelo de red | `topology`, `validateNetwork`, `collision`, `clearance`, `suggestedNode`, `convertLegacy` | Estructura por nodos, conexiones y validaciones geométricas. |
| Motor hidráulico | `simulate`, `localDemand`, `flow`, `findOptimization`, `applyOptimization` | Pérdida de presión y optimización **simplificadas**. |
| Formulario | `renderEditor`, `addSegment`, `updateSegmentList` | Edición de propiedades de tubería y artefacto. |
| Visor 3D | `project`, `drawScene`, `drawValve`, `drawAppliance`, `drawSegmentTag`, `hitSegment` | Proyección de geometría 3D sobre canvas 2D, interacción con puntero. |
| Plano A2 | `exportIsoSvg`, `exportAppendixSvg`, `isoAnnotations`, `isoSymbolValve` | Dibujo técnico y tablas. |
| PDF / SVG | `downloadIsoPdf`, `downloadIsoSvg` | Exportación de lámina. |
| CAD compatible | `svgA2ToDxf`, `downloadIsoDxf` | DXF R12 con entidades TEXT. |
| CAD texto editable | `svgA2ToEditableTextDxf`, `downloadTextDxf` | DXF AC1015/AutoCAD 2000 con entidades MTEXT. |
| Archivo de proyecto | eventos `exportBtn`, `importBtn`, `fileInput` | JSON local. |
| Ventilación | `initVentFields`, `updateVent` | Comparación con referencias ingresadas. |

## Modelo de datos (JSON)

- `segments[]`: `id`, `startNode`, `endNode`, `from`, `length` (m), `diameter` (equivalencia ficticia en mm), `dir` (`+X`, `-X`, `+Y`, `-Y`, `+Z`, `-Z`), `material`, `elbows`, `tees`, `valves`, `applianceConnected`, `deviceType`, `device`, `powerKw`.
- `gas`: `GLP` o `GN`.
- `supplyKpa` y `limitPa`: referencias demostrativas de simulación.
- `vent`: recinto y áreas libres/referencias.
- `sheet`: datos del cajetín A2.

## Limitaciones del modelo actual

- El visor usa proyección 3D sobre un `<canvas>` 2D, **no** un motor CAD/BIM 3D paramétrico.
- Solo admite una raíz A y hasta dos salidas desde un nodo, con restricciones adicionales si hay artefactos.
- La equivalencia de diámetro interior usada en cálculos no representa necesariamente las tuberías comerciales chilenas.
- Las sugerencias de diámetro no son aprobables para diseño real.
- El PDF A2 de referencia contiene elementos gráficos y texto de un ejemplo; la app reproduce la distribución de paneles y símbolos propios, no el PDF como plantilla vectorial editable.
- Se necesita validar simbología, espesores, tipos de artefacto y ventilaciones con normativa aplicable.

## Orden sugerido de refactorización

1. Agregar tests funcionales de los flujos de crear tramo, modificar diámetro, guardar/abrir JSON y exportar DXF.
2. Extraer topología y geometría a módulos con pruebas unitarias.
3. Separar datos de catálogo y sistema de unidades (diámetro nominal vs **diámetro interior según material/serie**).
4. Separar el calculador hidráulico e incorporar casos de verificación documentados.
5. Aislar el generador A2 como módulo y agregar pruebas visuales de exportación.
6. Diseñar una estrategia Android (PWA / envoltorio nativo) cuando la web sea estable.

Referencia de maquetación: `reference/A2-IIG-015-001-Formato A2.pdf`.
