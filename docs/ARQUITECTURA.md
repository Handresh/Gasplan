# Arquitectura de GasPlan 3D

## Estado actual

El prototipo funciona sin dependencias externas y conserva el HTML congelado de `standalone/`. El cálculo hidráulico, la interacción del canvas y la generación de láminas SVG, DXF y PDF tienen módulos separados y comprobables. El regulador se carga desde un modelo GLB local y el empaquetador lo incorpora al HTML independiente. `src/app.js` coordina la interfaz, los formularios y los controles de descarga.

Las reglas que ya se extrajeron tienen límites claros y ejecutables desde Node:

| Archivo | Responsabilidad |
|---|---|
| `src/model/network.cjs` | Modelo geométrico, topología, detección de cruces y reglas de conexión. No accede al DOM. |
| `src/model/fitting-catalog.cjs` | Catálogo único de tees So/So/So, sus identificadores estables y diámetros de puerto. |
| `src/model/source-assembly.cjs` | Conjunto de cilindros: deriva un regulador por cada dos cilindros, normaliza sus ramales y colector, y calcula la geometría previa a la red. No altera la topología hidráulica de los tramos. |
| `src/model/fittings.cjs` | Recuento geométrico de codos, llaves, terminales So/He y tees seleccionadas por diámetro. Consume el proyecto sin mutarlo ni acceder al DOM. |
| `src/model/project.cjs` | Catálogo, valores iniciales, normalización, migración, validación e importación/exportación del formato JSON. |
| `src/model/draft.cjs` | Guardado y recuperación local; acepta el almacenamiento como parámetro para poder probarlo sin navegador. |
| `src/engineering/hydraulics.cjs` | Caudales, pérdidas, propuestas demostrativas y clasificación visual compartida: amarillo bajo 65% del límite, naranjo desde 65% hasta el límite y rojo sobre el límite. Recibe el proyecto por parámetro y no accede al DOM. |
| `src/view/regulator-model.cjs` | Lectura local del GLB, colores y geometría triangular; no requiere biblioteca 3D externa. |
| `src/assets/regulador-45kg.glb` | Modelo 3D fuente; `scripts/embed-regulator-model.mjs` genera el recurso JavaScript local para abrir el visor también con `file://`. |
| `src/view/scene.cjs` | Canvas interactivo, proyección, modelo del regulador, símbolos, cámara y selección de tramos; consume estado por funciones inyectadas. |
| `src/export/sheet-svg.cjs` | Composición de una única lámina A2 con todos los tramos y artefactos; recibe el proyecto y la etiqueta de diámetro, y devuelve SVG sin acceder al DOM. La tabla se adapta a la cantidad de registros. |
| `src/export/cad-dxf.cjs` | Convierte SVG a DXF R12 (`TEXT`) y AutoCAD 2000 (`MTEXT`); expone el analizador SVG como dependencia opcional para pruebas. |
| `src/export/pdf.cjs` | Rasteriza cada SVG y arma el PDF multipágina; permite inyectar el rasterizador y las APIs del navegador. |
| `src/app.js` | Interfaz, formularios, coordinación de estado y eventos de descarga. |
| `scripts/` | Servidor local y empaquetador de un solo HTML para distribución offline. |

Los módulos de modelo publican una API pequeña bajo `GasPlan3D` al ejecutarse en navegador y exportan la misma API en Node. El empaquetador los incluye en orden explícito; no los sustituye ni los modifica en `standalone/`.

## Organización funcional dentro de `src/app.js`

| Área | Funciones / constantes que buscar | Uso |
|---|---|---|
| Catálogo | `src/model/project.cjs`: `diaOptions`, `applianceTypes`, `inferApplianceType` | Diámetros nominales y tipos de equipos. |
| Modelo de red | `src/model/network.cjs`: `topology`, `validateNetwork`, `collision`, `clearance`, `suggestedNode` | Estructura por nodos, conexiones y validaciones geométricas. |
| Conjunto de abastecimiento | `src/model/source-assembly.cjs`: `normalize`, `withCylinderCount`, `layout` | Ramales por regulador, distancias editables entre reguladores en el colector y salida común con llave y tee de prueba. Su representación geométrica permanece separada de `segments[]`. |
| Motor hidráulico | `src/engineering/hydraulics.cjs`: `simulate`, `demandForAppliance`, `findOptimization` | Pérdida de presión y optimización **simplificadas**. |
| Formulario | `renderEditor`, `addSegment`, `updateSegmentList` | Edición de propiedades de tubería y artefacto. |
| Visor 3D | `src/view/scene.cjs`: `project`, `drawScene`, `drawRegulatorMesh`, `drawValve`, `drawAppliance`, `drawSegmentTag`, `hitSegment` | Proyección del GLB y otras geometrías sobre canvas 2D; aplica el estado de presión compartido, permite seleccionar un subtramo individual y lo resalta en su color; escala el regulador a 15 cm y acerca de 0,35× a 16×. |
| Plano A2 | `src/export/sheet-svg.cjs`: `exportIsoSvg`, `exportAppendixSvg`, `isoAnnotations`, `isoLabeler`, `isoSymbolValve` | Dibujo técnico y tablas desde un proyecto entregado como entrada. El isométrico muestra nombre y diámetro con la longitud real debajo, sin recuadros ni rótulos de accesorios. Su geometría es esquemática y no proporcional: amplía recorridos cortos y comprime los largos para facilitar la lectura; el plano en planta y los cálculos conservan la geometría/datos originales. Tees, válvulas, transiciones y conjunto de cilindros usan ejes proyectados isométricos. Los símbolos se dibujan a escala menor que la tubería y los textos de tramo se alinean al recorrido. La orientación y las líneas de texto se conservan en SVG/PDF y en `TEXT`/`MTEXT` de los DXF. |
| PDF / SVG | `src/export/pdf.cjs`: `createPdfFromSvgs`; `downloadIsoPdf`, `downloadIsoSvg` | Generación PDF desacoplada de los botones; `app.js` actualiza el estado y descarga el resultado. El SVG se genera en `src/export/sheet-svg.cjs`. |
| CAD compatible | `src/export/cad-dxf.cjs`: `svgA2ToDxf`; `downloadIsoDxf` | DXF R12 con entidades TEXT. |
| CAD texto editable | `src/export/cad-dxf.cjs`: `svgA2ToEditableTextDxf`; `downloadTextDxf` | DXF AC1015/AutoCAD 2000 con entidades MTEXT. |
| Archivo de proyecto | `src/model/project.cjs`, eventos `exportBtn`, `importBtn`, `fileInput` | JSON local, validado y migrado antes de reemplazar el proyecto abierto. |
| Recuperación | `src/model/draft.cjs`, `persistDraft` | Copia local automática en el navegador, recuperada al iniciar. |
| Ventilación | `initVentFields`, `updateVent` | Comparación con referencias ingresadas. |

## Modelo de datos (JSON)

- `sourceAssembly` almacena `cylinderCount`, reguladores asociados de hasta dos cilindros cada uno, `subsegments[]` por ramal, los subtramos que forman cada distancia entre reguladores y `outlet.subsegments[]` hasta el centro del colector. Sus recorridos aceptan longitudes desde 0,01 m. La llave y la tee de prueba pertenecen a la salida común. El punto A de la red se une al comienzo de esa salida. Los recorridos del conjunto se dibujan en 3D y en la lámina, separados de los tramos usados en la simulación; la llave se incluye en la pérdida demostrativa del primer tramo.
- `segments[]` conserva la conectividad `id`, `startNode`, `endNode` y `from`. Cada tramo contiene `subsegments[]`, una lista ordenada de `{id, length, dir}`; admite subtramos desde 0,01 m, hasta 100 subtramos y 200 m acumulados. El identificador estable de cada subtramo mantiene anclados los accesorios al editar el recorrido. El extremo de cada subtramo se calcula sumando su longitud sobre uno de los seis ejes (`+X`, `-X`, `+Y`, `-Y`, `+Z`, `-Z`). `length` es el total derivado y `dir` conserva la última dirección para compatibilidad. Los ramales se conectan al nodo final del tramo, no a un codo intermedio.
- `endAccessories` guarda accesorios finales independientes: `shutoff`, `diameterTransition` y `teeType`. Las tees usan identificadores del catálogo (`fitting-catalog.cjs`), preservan los tres diámetros nominales de sus bocas y se dibujan en el visor 3D y las exportaciones SVG, PDF y DXF. Los proyectos anteriores se normalizan con `teeType:null`.
- La geometría de ruta se valida contra cruces, solapamientos y separaciones entre tuberías, y es compartida por el visor 3D y la lámina SVG/DXF/PDF. Los JSON anteriores sin `subsegments` se importan como una ruta de un solo subtramo.
- `elbows` se deriva del número de cambios de dirección entre subtramos y se recalcula al importar JSON; la interfaz lo muestra como solo lectura y el cálculo ilustrativo usa ese mismo conteo. Los coeficientes hidráulicos siguen siendo supuestos de demostración, no una verificación normativa.
- Los JSON anteriores que tenían regulador, llave o tee de prueba en el tramo inicial migran esos datos al conjunto de abastecimiento. Si el regulador antiguo no incluía cantidad de cilindros, se interpreta como una pareja (dos cilindros y un regulador). Los accesorios de otros tramos conservan la validación anterior.
- `diameter` (equivalencia ficticia en mm), `material`, `tees`, `valves`, `applianceConnected`, `deviceType`, `device` y `powerKw` conservan sus funciones actuales.
- `gas`: `GLP` o `GN`.
- `supplyKpa` y `limitPa`: referencias demostrativas de simulación.
- `vent`: recinto y áreas libres/referencias.
- `sheet`: datos del cajetín A2.

## Construcción de tramos y recuento de accesorios

El editor presenta primero diámetro y materialidad (Cobre en tramos nuevos), después el recorrido y finalmente los accesorios y el artefacto del último subtramo. Los accesorios finales pertenecen al extremo del tramo; al agregar o quitar subtramos siguen asociados a ese extremo. Al elegir un artefacto se solicita su potencia en kW. Las llaves finales toman el diámetro del tramo. `network.withDiameter` conserva la salida de una transición al cambiar el diámetro de entrada, ajusta su tipo y elimina la transición si ambos diámetros coinciden. El selector de tee usa las cinco variantes So/So/So del catálogo y el resumen cuenta la tee por el diámetro de su primera boca.

`fittings.summarize` agrupa las conexiones geométricas de las tuberías: dos conexiones que cambian de dirección forman un codo; la continuidad recta y las derivaciones en tee no. Incluye cambios dentro de un tramo y entre tramos consecutivos. En un codo de unión entre tramos, el diámetro corresponde al tramo de salida. El conjunto de abastecimiento usa el diámetro del primer tramo, ya que aún no tiene un diámetro independiente configurable. El recuento general de materiales incluye ese conjunto y se mantiene separado de los coeficientes del cálculo hidráulico demostrativo.

Cada llave produce exactamente un terminal So/He del mismo diámetro. Se suman las llaves finales, las llaves explícitas heredadas, las cantidades adicionales guardadas en proyectos previos y la llave de la salida común. Estas cantidades adicionales se conservan en los detalles del editor para permitir su corrección sin perder datos importados.

## Limitaciones del modelo actual

- El visor proyecta el GLB sobre un `<canvas>` 2D, **no** un motor CAD/BIM 3D paramétrico. La geometría del regulador se aproxima como caras triangulares y no conserva texturas ni iluminación PBR del archivo original.
- Los cilindros son cuerpos esquemáticos y sus dimensiones visuales no representan una ficha técnica; las distancias editadas sí gobiernan su posición relativa y la del colector.
- Solo admite una raíz A y hasta dos salidas desde un nodo, con restricciones adicionales si hay artefactos.
- La equivalencia de diámetro interior usada en cálculos no representa necesariamente las tuberías comerciales chilenas.
- Las sugerencias de diámetro no son aprobables para diseño real.
- El PDF A2 de referencia contiene elementos gráficos y texto de un ejemplo; la app reproduce la distribución de paneles y símbolos propios, no el PDF como plantilla vectorial editable.
- Se necesita validar simbología, espesores, tipos de artefacto y ventilaciones con normativa aplicable.

## Orden sugerido de refactorización

1. Añadir pruebas de interacción de navegador para crear, editar y eliminar subtramos, e importar/exportar proyectos y recuperar un borrador tras recargar.
2. Verificar visualmente el PDF de una sola página con redes extensas en un lector PDF, además de la comprobación estructural automatizada.
3. Definir unidades y supuestos de ingeniería con fuentes y casos aprobados por un especialista antes de cambiar el motor demostrativo.
4. Decidir PWA o envoltorio Android después de estabilizar la web.

Conviene mantener JavaScript sin framework por ahora: la aplicación es pequeña, local y no tiene dependencias. Si crece, usar módulos ES nativos para la fuente y un empaquetador explícito para el HTML offline; no sumar una plataforma de interfaz solo para ordenar los archivos.

Referencia de maquetación: `reference/A2-IIG-015-001-Formato A2.pdf`.
