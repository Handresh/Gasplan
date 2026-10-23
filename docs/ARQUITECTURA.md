# Arquitectura de GasPlan 3D

## Estado actual

El prototipo funciona sin dependencias externas y conserva el HTML congelado de `standalone/`. La interfaz y varias áreas grandes (cálculo, canvas, plano y CAD) aún viven juntas en `src/app.js`; por eso la estructura actual sirve para mejoras pequeñas, pero no es una arquitectura objetivo adecuada para crecer durante mucho tiempo.

Las reglas que ya se extrajeron tienen límites claros y ejecutables desde Node:

| Archivo | Responsabilidad |
|---|---|
| `src/model/network.cjs` | Modelo geométrico, topología, detección de cruces y reglas de conexión. No accede al DOM. |
| `src/model/project.cjs` | Catálogo, valores iniciales, normalización, migración, validación e importación/exportación del formato JSON. |
| `src/model/draft.cjs` | Guardado y recuperación local; acepta el almacenamiento como parámetro para poder probarlo sin navegador. |
| `src/app.js` | Interfaz, eventos, canvas, cálculo, documentos y CAD. En esta etapa aún es el principal punto de acoplamiento. |
| `scripts/` | Servidor local y empaquetador de un solo HTML para distribución offline. |

Los módulos de modelo publican una API pequeña bajo `GasPlan3D` al ejecutarse en navegador y exportan la misma API en Node. El empaquetador los incluye en orden explícito; no los sustituye ni los modifica en `standalone/`.

## Organización funcional dentro de `src/app.js`

| Área | Funciones / constantes que buscar | Uso |
|---|---|---|
| Catálogo | `src/model/project.cjs`: `diaOptions`, `applianceTypes`, `inferApplianceType` | Diámetros nominales y tipos de equipos. |
| Modelo de red | `src/model/network.cjs`: `topology`, `validateNetwork`, `collision`, `clearance`, `suggestedNode` | Estructura por nodos, conexiones y validaciones geométricas. |
| Motor hidráulico | `simulate`, `localDemand`, `flow` (interna), `findOptimization`, `applyOptimization` | Pérdida de presión y optimización **simplificadas**. |
| Formulario | `renderEditor`, `addSegment`, `updateSegmentList` | Edición de propiedades de tubería y artefacto. |
| Visor 3D | `project`, `drawScene`, `drawValve`, `drawAppliance`, `drawSegmentTag`, `hitSegment` | Proyección de geometría 3D sobre canvas 2D, interacción con puntero. |
| Plano A2 | `exportIsoSvg`, `exportAppendixSvg`, `isoAnnotations`, `isoSymbolValve` | Dibujo técnico y tablas. |
| PDF / SVG | `downloadIsoPdf`, `downloadIsoSvg` | Exportación de lámina. |
| CAD compatible | `svgA2ToDxf`, `downloadIsoDxf` | DXF R12 con entidades TEXT. |
| CAD texto editable | `svgA2ToEditableTextDxf`, `downloadTextDxf` | DXF AC1015/AutoCAD 2000 con entidades MTEXT. |
| Archivo de proyecto | `src/model/project.cjs`, eventos `exportBtn`, `importBtn`, `fileInput` | JSON local, validado y migrado antes de reemplazar el proyecto abierto. |
| Recuperación | `src/model/draft.cjs`, `persistDraft` | Copia local automática en el navegador, recuperada al iniciar. |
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

1. Mantener el modelo de datos y la migración fuera de la interfaz. Agregar migraciones con ejemplos JSON versionados antes de modificar el esquema.
2. Extraer el cálculo a `src/engineering/` con unidades nombradas, supuestos visibles y casos de ensayo aprobados por un especialista; hasta entonces, conservar su etiqueta demostrativa.
3. Separar el canvas interactivo de la generación de láminas; la interfaz y el generador A2 deben consumir el mismo modelo validado.
4. Aislar los exportadores PDF/SVG/DXF y probar sus contratos y archivos resultantes sin acoplarlos a eventos del DOM.
5. Añadir pruebas de interacción de navegador para crear/editar/eliminar ramales y comprobar la recuperación tras recarga.
6. Decidir PWA o envoltorio Android después de estabilizar la web.

Conviene mantener JavaScript sin framework por ahora: la aplicación es pequeña, local y no tiene dependencias. Si crece, usar módulos ES nativos para la fuente y un empaquetador explícito para el HTML offline; no sumar una plataforma de interfaz solo para ordenar los archivos.

Referencia de maquetación: `reference/A2-IIG-015-001-Formato A2.pdf`.
