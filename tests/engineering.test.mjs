import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pipeCatalog = require('../src/engineering/pipe-catalog.cjs');
const hydraulics = require('../src/engineering/hydraulics.cjs');
const project = require('../src/model/project.cjs');
const network = require('../src/model/network.cjs');
const source = require('../src/model/source-assembly.cjs');
const sheetSvg = require('../src/export/sheet-svg.cjs');

function straightSingleSegment(opts = {}) {
  return {
    format: project.FORMAT,
    gas: opts.gas || 'GLP',
    supplyKpa: opts.supplyKpa ?? 2.8,
    limitPa: opts.limitPa ?? 150,
    engineering: {
      method: 'renouard',
      simultaneity: opts.simultaneity ?? 1,
      fittingFactor: opts.fittingFactor ?? 1.2,
      maxVelocityMs: opts.maxVelocityMs ?? 20,
      gasDensity: opts.gasDensity ?? null,
      gasPcsKwhM3: opts.gasPcsKwhM3 ?? null
    },
    sourceAssembly: source.createDefault(0),
    segments: [
      network.withRoute({
        id: 'T-AB',
        startNode: 'A',
        endNode: 'B',
        from: 'ROOT',
        diameter: opts.diameter ?? 12.7,
        material: opts.material || 'cobre',
        valves: 0,
        accessories: [],
        endAccessories: { shutoff: false, diameterTransition: null, teeType: null },
        applianceConnected: true,
        device: 'Artefacto ensayo',
        deviceType: 'calefon',
        powerKw: opts.powerKw ?? 26.8
      }, [{ id: 'P1', length: opts.length ?? 10, dir: '+X' }])
    ]
  };
}

test('catálogo de tuberías entrega diámetros interiores reales ASTM B88 L, ASTM A53 Sch 40 e ISO 17484-1', () => {
  assert.equal(pipeCatalog.innerDiameterMm(9.525, 'cobre', 'renouard'), 10.92);
  assert.equal(pipeCatalog.innerDiameterMm(12.7, 'cobre', 'renouard'), 13.84);
  assert.equal(pipeCatalog.innerDiameterMm(19.05, 'cobre', 'renouard'), 19.95);
  assert.equal(pipeCatalog.innerDiameterMm(25.4, 'cobre', 'renouard'), 26.04);
  assert.equal(pipeCatalog.innerDiameterMm(12.7, 'acero', 'renouard'), 15.76);
  assert.equal(pipeCatalog.innerDiameterMm(25.4, 'acero', 'renouard'), 26.64);
  assert.equal(pipeCatalog.innerDiameterMm(12.7, 'multicapa', 'renouard'), 16.00);
  // En modo demo mantiene equivalencia nominal heredada
  assert.equal(pipeCatalog.innerDiameterMm(12.7, 'cobre', 'demo'), 12.7);
});

test('caso de ensayo Renouard lineal en baja presión (GLP, Cobre L 1/2", Q=1.0 m3/h, Le=12 m)', () => {
  const input = straightSingleSegment({
    gas: 'GLP',
    supplyKpa: 2.8,
    diameter: 12.7,
    material: 'cobre',
    length: 10,
    fittingFactor: 1.2,
    powerKw: 26.8 // 26.8 / 26.8 = 1.0 m3/h
  });
  const result = hydraulics.simulate(input);
  const seg = result.byId['T-AB'];
  const expectedMbar = 23200 * 1.52 * 12 * Math.pow(1.0, 1.82) * Math.pow(13.84, -4.82);
  const expectedPa = expectedMbar * 100;
  assert.equal(result.engineering.regime, 'linear');
  assert.equal(seg.innerDiameterMm, 13.84);
  assert.equal(seg.equivalentLength, 12);
  assert.ok(Math.abs(seg.flow - 1.0) < 1e-12);
  assert.ok(Math.abs(seg.loss - expectedPa) < 1e-6);
  assert.ok(seg.loss > 132 && seg.loss < 135, `pérdida esperada ~133.4 Pa, obtenida ${seg.loss}`);
});

test('caso de ensayo Renouard cuadrática en media presión (GN, 100 kPa, Acero Sch 40 1")', () => {
  const input = straightSingleSegment({
    gas: 'GN',
    supplyKpa: 100,
    diameter: 25.4,
    material: 'acero',
    length: 20,
    fittingFactor: 1.0,
    powerKw: 106 // 106 / 10.6 = 10.0 m3/h
  });
  const result = hydraulics.simulate(input);
  const seg = result.byId['T-AB'];
  const p1AbsBar = (101.325 + 100) / 100;
  const deltaP2 = 48.6 * 0.62 * 20 * Math.pow(10, 1.82) * Math.pow(26.64, -4.82);
  const expectedLossPa = (p1AbsBar - Math.sqrt(p1AbsBar * p1AbsBar - deltaP2)) * 1e5;
  assert.equal(result.engineering.regime, 'quadratic');
  assert.equal(seg.innerDiameterMm, 26.64);
  assert.ok(Math.abs(seg.flow - 10) < 1e-12);
  assert.ok(Math.abs(seg.loss - expectedLossPa) < 1e-6);
});

test('simultaneidad aplica solo en tramos con dos o más artefactos aguas abajo', () => {
  const input = project.createDefaultProject();
  input.engineering = { method: 'renouard', simultaneity: 0.6, fittingFactor: 1.2, maxVelocityMs: 20, gasDensity: null, gasPcsKwhM3: null };
  const result = hydraulics.simulate(input);
  // T-AB alimenta 4 artefactos -> aplica fs=0.6
  assert.equal(result.byId['T-AB'].downstreamAppliances, 4);
  assert.ok(Math.abs(result.byId['T-AB'].flow - result.byId['T-AB'].rawFlow * 0.6) < 1e-12);
  // T-CE alimenta 1 artefacto -> mantiene 100% de demanda
  assert.equal(result.byId['T-CE'].downstreamAppliances, 1);
  assert.ok(Math.abs(result.byId['T-CE'].flow - result.byId['T-CE'].rawFlow) < 1e-12);
});

test('alerta velocidad excesiva y el optimizador resuelve con diámetros reales en modo Renouard', () => {
  const input = straightSingleSegment({
    gas: 'GN',
    supplyKpa: 2.0,
    limitPa: 500,
    diameter: 9.525, // DI 10.92 mm
    material: 'cobre',
    length: 5,
    fittingFactor: 1.2,
    maxVelocityMs: 5,
    powerKw: 21.2 // Q = 2.0 m3/h -> v ~ 5.93 m/s > 5 m/s
  });
  const sim = hydraulics.simulate(input);
  assert.equal(sim.velocityAlerts.length, 1);
  assert.equal(sim.byId['T-AB'].exceedsVelocityLimit, true);
  const opt = hydraulics.findOptimization(input);
  assert.ok(opt.changes.length >= 1);
  assert.equal(opt.result.velocityAlerts.length, 0);
  assert.equal(opt.changes[0].fromInnerMm, 10.92);
  assert.ok(opt.changes[0].toInnerMm > 10.92);
});

test('referencias orientativas de ventilación D.S. 66 por categoría y alerta > 70 kW', () => {
  assert.equal(hydraulics.ventilationReference('manual', 24), null);
  assert.deepEqual(
    { high: hydraulics.ventilationReference('tipoA', 20).highCm2, low: hydraulics.ventilationReference('tipoA', 20).lowCm2 },
    { high: 50, low: 50 }
  );
  assert.deepEqual(
    { high: hydraulics.ventilationReference('tipoB', 24).highCm2, low: hydraulics.ventilationReference('tipoB', 24).lowCm2 },
    { high: 100, low: 100 }
  );
  const highPower = hydraulics.ventilationReference('tipoB', 80);
  assert.equal(highPower.highCm2, 320);
  assert.equal(highPower.exceeds70Kw, true);
  assert.match(highPower.note, /Art\. 78 D\.S\. 66/);
  const sealed = hydraulics.ventilationReference('tipoC', 30);
  assert.equal(sealed.highCm2, 0);
  assert.equal(sealed.lowCm2, 0);
});

test('compatibilidad JSON preserva parámetros de ingeniería y migra proyectos previos sin ellos', () => {
  const legacy = project.createDefaultProject();
  delete legacy.engineering;
  delete legacy.vent.applianceCategory;
  legacy.format = project.FORMAT;
  const normalized = project.normalizeProject(legacy);
  assert.equal(normalized.engineering.method, 'demo');
  assert.equal(normalized.vent.applianceCategory, 'manual');

  normalized.engineering = { method: 'renouard', simultaneity: 0.75, fittingFactor: 1.25, maxVelocityMs: 15, gasDensity: 1.55, gasPcsKwhM3: 27.1 };
  normalized.vent.applianceCategory = 'tipoB';
  const roundTrip = project.normalizeProject(JSON.parse(project.exportProject(normalized)));
  assert.deepEqual(roundTrip.engineering, normalized.engineering);
  assert.equal(roundTrip.vent.applianceCategory, 'tipoB');
});

test('suma múltiples sectores de un mismo recinto en ventilación y migra proyectos legados sin sectores', () => {
  const legacy = project.createDefaultProject();
  delete legacy.vent.sectors;
  legacy.vent.length = 5;
  legacy.vent.width = 4;
  legacy.vent.height = 2.5;
  legacy.format = project.FORMAT;

  const migrated = project.normalizeProject(legacy);
  assert.equal(migrated.vent.sectors.length, 1);
  assert.deepEqual(migrated.vent.sectors[0], { id: 'S1', name: 'Sector 1', length: 5, width: 4, height: 2.5 });
  const migratedSum = project.ventTotals(migrated.vent);
  assert.equal(migratedSum.areaM2, 20);
  assert.equal(migratedSum.volumeM3, 50);

  migrated.vent.sectors = [
    { id: 'S1', name: 'Zona cocina', length: 4, width: 3, height: 2.4 },
    { id: 'S2', name: 'Nicho lateral', length: 2, width: 1.5, height: 2.4 },
    { id: 'S3', name: 'Logia anexa', length: 1.5, width: 1, height: 2.1 }
  ];
  const roundTrip = project.normalizeProject(JSON.parse(project.exportProject(migrated)));
  const total = project.ventTotals(roundTrip.vent);
  assert.equal(total.count, 3);
  assert.ok(Math.abs(total.areaM2 - 16.5) < 1e-9);
  assert.ok(Math.abs(total.volumeM3 - 39.15) < 1e-9);
  assert.equal(roundTrip.vent.length, 4);

  const svg = sheetSvg.exportIsoSvg(roundTrip, mm => String(mm));
  assert.match(svg, /SUP\.: 16,5 m²/);
  assert.match(svg, /VOL\.: 39,2 m³/);
  assert.match(svg, /Suma de 3 sectores/);
});
