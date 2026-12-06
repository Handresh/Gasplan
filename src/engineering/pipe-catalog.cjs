(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.pipeCatalog = api;
  }
})(globalThis, function () {
  'use strict';

  const STANDARDS = {
    cobre: 'ASTM B88 Tipo L / NCh 951',
    acero: 'ASTM A53 Sch 40 / ASME B36.10M',
    multicapa: 'PE-AL-PE ISO 17484-1 (ref.)'
  };

  const SPECIFICATIONS = {
    cobre: [
      { nominalMm: 9.525, label: '3/8"', innerMm: 10.92, outerMm: 12.70, wallMm: 0.89, note: 'Cobre Tipo L 3/8" (OD 1/2")' },
      { nominalMm: 12.7, label: '1/2"', innerMm: 13.84, outerMm: 15.88, wallMm: 1.02, note: 'Cobre Tipo L 1/2" (OD 5/8")' },
      { nominalMm: 19.05, label: '3/4"', innerMm: 19.95, outerMm: 22.23, wallMm: 1.14, note: 'Cobre Tipo L 3/4" (OD 7/8")' },
      { nominalMm: 25.4, label: '1"', innerMm: 26.04, outerMm: 28.58, wallMm: 1.27, note: 'Cobre Tipo L 1" (OD 1-1/8")' },
      { nominalMm: 50.8, label: '2"', innerMm: 50.42, outerMm: 53.98, wallMm: 1.78, note: 'Cobre Tipo L 2" (OD 2-1/8")' },
      { nominalMm: 76.2, label: '3"', innerMm: 74.80, outerMm: 79.38, wallMm: 2.29, note: 'Cobre Tipo L 3" (OD 3-1/8")' }
    ],
    acero: [
      { nominalMm: 9.525, label: '3/8"', innerMm: 12.52, outerMm: 17.14, wallMm: 2.31, note: 'Acero Sch 40 NPS 3/8"' },
      { nominalMm: 12.7, label: '1/2"', innerMm: 15.76, outerMm: 21.34, wallMm: 2.77, note: 'Acero Sch 40 NPS 1/2"' },
      { nominalMm: 19.05, label: '3/4"', innerMm: 20.96, outerMm: 26.67, wallMm: 2.87, note: 'Acero Sch 40 NPS 3/4"' },
      { nominalMm: 25.4, label: '1"', innerMm: 26.64, outerMm: 33.40, wallMm: 3.38, note: 'Acero Sch 40 NPS 1"' },
      { nominalMm: 50.8, label: '2"', innerMm: 52.48, outerMm: 60.32, wallMm: 3.91, note: 'Acero Sch 40 NPS 2"' },
      { nominalMm: 76.2, label: '3"', innerMm: 77.92, outerMm: 88.90, wallMm: 5.49, note: 'Acero Sch 40 NPS 3"' }
    ],
    multicapa: [
      { nominalMm: 9.525, label: '3/8"', innerMm: 12.00, outerMm: 16.00, wallMm: 2.00, note: 'Ref. comercial PE-AL-PE 16×2,0 mm' },
      { nominalMm: 12.7, label: '1/2"', innerMm: 16.00, outerMm: 20.00, wallMm: 2.00, note: 'Ref. comercial PE-AL-PE 20×2,0 mm' },
      { nominalMm: 19.05, label: '3/4"', innerMm: 20.00, outerMm: 26.00, wallMm: 3.00, note: 'Ref. comercial PE-AL-PE 26×3,0 mm' },
      { nominalMm: 25.4, label: '1"', innerMm: 26.00, outerMm: 32.00, wallMm: 3.00, note: 'Ref. comercial PE-AL-PE 32×3,0 mm' },
      { nominalMm: 50.8, label: '2"', innerMm: 50.00, outerMm: 63.00, wallMm: 6.50, note: 'Ref. comercial PE-AL-PE 63×6,5 mm' },
      { nominalMm: 76.2, label: '3"', innerMm: 73.00, outerMm: 90.00, wallMm: 8.50, note: 'Ref. comercial PE-AL-PE 90×8,5 mm' }
    ]
  };

  function pipeSpec(nominalMm, material = 'cobre') {
    const list = SPECIFICATIONS[material] || SPECIFICATIONS.cobre;
    const target = Number(nominalMm);
    if (!Number.isFinite(target)) return null;
    return list.find(item => Math.abs(item.nominalMm - target) <= 0.01) || null;
  }

  function innerDiameterMm(nominalMm, material = 'cobre', mode = 'renouard') {
    const nominal = Number(nominalMm);
    if (mode === 'demo') return nominal;
    return pipeSpec(nominal, material)?.innerMm ?? nominal;
  }

  return { STANDARDS, SPECIFICATIONS, pipeSpec, innerDiameterMm };
});
