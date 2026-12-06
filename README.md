# GasPlan 3D · Código completo de la demo v0.3.8

Esta carpeta contiene **todo el código disponible de la versión 0.3.8** para continuar el desarrollo con **Codex**. Se incluyen una estructura editable por archivos, la versión HTML original autocontenida, una plantilla A2 y DXF de muestra.

## Iniciar

**Opción rápida para probar las mejoras:** abre `dist/GasPlan_3D.html` en Chrome o Edge después de ejecutar `npm run build`. Este archivo incluye el modelo GLB y funciona sin servidor. `standalone/GasPlan_3D_v0.3.8_original.html` se conserva como referencia congelada de la demo original.

**Opción para desarrollar con Codex (recomendada):** abre esta carpeta completa en VS Code / Codex y ejecuta en una terminal:

```bash
npm run dev
```

Abre **http://127.0.0.1:5173** en Chrome o Edge. Requiere **Node.js**; no requiere instalar paquetes adicionales con npm.

Validar y generar el HTML independiente:

```bash
npm run check
npm run build
```

La compilación crea `dist/GasPlan_3D.html` que puedes abrir sin servidor. El HTML independiente y `index.html` integran el modelo GLB mediante un recurso JavaScript generado, así el navegador también puede cargarlo cuando la interfaz se abre desde `file://`. `npm run dev` y `npm run build` regeneran ese recurso desde el archivo GLB fuente. No se usan frameworks ni servicios externos.

## Estructura

- `index.html`: interfaz web con enlaces a CSS y JS separados.
- `src/styles.css`: estilos responsivos.
- `src/app.js`: interfaz, formularios y coordinación de descargas.
- `src/model/network.cjs`: topología, geometría y validación de la red.
- `src/model/project.cjs`: formato JSON, migración y validación antes de importar.
- `src/model/draft.cjs`: recuperación automática local en el navegador.
- `src/engineering/hydraulics.cjs`: simulación orientativa y propuestas de diámetro, separadas de la interfaz.
- `src/view/regulator-model.cjs` y `src/assets/regulador-45kg.glb`: lectura y geometría del regulador 3D; `src/assets/regulador-45kg-data.js` es el recurso generado que habilita la carga sin servidor.
- `src/view/scene.cjs`: visor canvas, cámara, interacción y selección de tramos.
- `src/export/sheet-svg.cjs`: generación de una única lámina A2 completa en SVG desde el proyecto.
- `src/export/cad-dxf.cjs`: conversión SVG a DXF R12 (`TEXT`) y AutoCAD 2000 (`MTEXT`), probada sin depender de la interfaz.
- `src/export/pdf.cjs`: rasterización SVG y composición PDF multipágina, separadas de la interfaz.
- `standalone/GasPlan_3D_v0.3.8_original.html`: archivo autocontenido de la demo, sin modificaciones de lógica.
- `scripts/`: servidor de desarrollo y empaquetador HTML sin dependencias.
- `tests/`: verificaciones automatizadas básicas mediante Node.js.
- `examples/`: proyecto JSON de ejemplo y DXF R12/MTEXT exportados anteriormente.
- `reference/`: PDF A2 original facilitado como referencia de maquetación (contiene información del plano original; no redistribuir públicamente sin revisarlo).
- `AGENTS.md`: contexto y restricciones para Codex.
- `docs/ARQUITECTURA.md`: mapa funcional del código y tareas pendientes.
- `docs/PRIMER_PROMPT_CODEX.md`: propuesta de instrucción para el primer paso en Codex.

## Funcionalidades existentes

1. Red ramificada por nodos con recorridos de subtramos (longitud y dirección), detección geométrica simplificada de cruces y ramales conectados al extremo de cada tramo. El conjunto de abastecimiento permite indicar cilindros de 45 kg, calcula un regulador por cada dos cilindros y deja editar ramales, distancias del colector y salida común con llave y tee de prueba.
2. Diámetros nominales seleccionables: **3/8" · 1/2" · 3/4" · 1" · 2" · 3"**.
3. Válvulas, uniones tipo tee, identificaciones, artefactos y potencias, con vista 3D esquemática.
4. Pérdidas de presión y propuestas de cambios de diámetro **solo orientativas**.
5. Ventilación con áreas mínimas **introducidas manualmente**, sin cálculo normativo automático.
6. Lámina isométrica A2, PDF y SVG; exportación DXF R12 (`TEXT`) y DXF AutoCAD 2000 (`MTEXT`).
7. Exportación e importación de proyectos JSON.

## Limitaciones importantes

- **No es una aplicación Android nativa ni un APK**; es una app web adaptable a móviles. Para crear APK será necesario envolverla, por ejemplo con una solución Android apropiada y un proceso de compilación.
- **No exporta DWG nativo**. Para obtener DWG se debe abrir el DXF con AutoCAD y ejecutar Guardar como DWG, o integrar posteriormente un conversor CAD real.
- **No está validada para cálculo ni tramitación SEC**. El modelo usa simplificaciones (por ejemplo, equivalencias de diámetro interior ficticias) y la simbología chilena es referencial. Requiere implementación normativa, pruebas y revisión profesional.
- Los DXF son ilustrativos y los ejemplos contienen modelos de prueba, no documentación técnica aprobada.

## Cómo seguir en Codex

1. Abre **esta carpeta raíz**, no solamente `index.html`.
2. Lee `AGENTS.md` y `docs/ARQUITECTURA.md`.
3. Pide a Codex una mejora acotada; solicita pruebas (`npm run check`, `npm run build`) en cada cambio.
4. Antes de cambiar cálculos de ingeniería, define bases normativas y ensayos de validación independientes.

No se requiere `npm install` para el código actual.
