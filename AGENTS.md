# Instrucciones para Codex — GasPlan 3D

## Estado inicial
- Versión funcional heredada: **0.3.8**, aplicación web HTML/CSS/JS sin dependencias externas.
- Entrada de desarrollo: `index.html` + `src/styles.css` + `src/app.js`.
- La copia en `standalone/` es una **referencia congelada**; no editarla al hacer cambios de desarrollo.
- Comandos: `npm run dev`, `npm run check`, `npm run build`.

## Reglas de mantenimiento
1. Preservar importación/exportación JSON y compatibilidad con los proyectos de versiones previas.
2. Mantener el modelo de nodos (por ejemplo T-AB y ramales T-BC/T-BD). Prevenir solapamientos y enlaces inválidos.
3. No romper las exportaciones PDF, SVG, DXF R12 (`TEXT`) ni DXF AutoCAD 2000 (`MTEXT`); comprobarlos con un lector CAD siempre que sea posible.
4. No etiquetar un DXF como DWG: la exportación DWG requiere un conversor real.
5. No presentar cálculos de presión, ventilación o simbología como conformes al DS 66/SEC sin requisitos comprobados y casos de prueba trazables.
6. No copiar nombres, identificadores personales o direcciones del PDF A2 de referencia a un proyecto nuevo.
7. Priorizar cambios pequeños, pruebas reproducibles y mensajes de error claros en móvil y escritorio.

## Antes de considerar una mejora terminada
- Ejecutar `npm run check` y `npm run build`.
- Comprobar apertura en navegador (o explicar por qué no se pudo).
- En cambios CAD, abrir el DXF en AutoCAD/lector CAD y confirmar que los textos sean `MTEXT` o `TEXT`, no trazos ni bloques, según la opción.
- En cambios normativos/hidráulicos, usar fórmulas, unidades, fuentes y casos de ensayo verificables; no modificar constantes sin justificación.
