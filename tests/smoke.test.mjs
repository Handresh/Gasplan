import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const read = async name => readFile(new URL(name, root), 'utf8');
const require = createRequire(import.meta.url);
const network = require('../src/model/network.cjs');
const sourceAssembly = require('../src/model/source-assembly.cjs');
const fittings = require('../src/model/fittings.cjs');
const project = require('../src/model/project.cjs');
const draft = require('../src/model/draft.cjs');
const history = require('../src/model/history.cjs');
const hydraulics = require('../src/engineering/hydraulics.cjs');
const regulatorModel = require('../src/view/regulator-model.cjs');
const sheetSvg = require('../src/export/sheet-svg.cjs');
const cadExport = require('../src/export/cad-dxf.cjs');
const pdfExport = require('../src/export/pdf.cjs');
const createScene = require('../src/view/scene.cjs');

test('la interfaz referencia los archivos editables', async () => {
  const html = await read('index.html');
  const app = await read('src/app.js');
  const sourceModel = await read('src/model/source-assembly.cjs');
  assert.match(html, /src\/styles\.css/);
  assert.match(html, /src\/app\.js/);
  const scripts = [
    'src/model/fitting-catalog.cjs', 'src/model/network.cjs', 'src/model/source-assembly.cjs', 'src/model/fittings.cjs', 'src/model/project.cjs', 'src/model/draft.cjs', 'src/model/history.cjs',
    'src/engineering/pipe-catalog.cjs', 'src/engineering/hydraulics.cjs', 'src/assets/regulador-45kg-data.js', 'src/view/regulator-model.cjs', 'src/view/scene.cjs', 'src/export/sheet-svg.cjs', 'src/export/cad-dxf.cjs', 'src/export/pdf.cjs',
    'src/app.js'
  ];
  let previous = -1;
  for (const source of scripts) {
    const position = html.indexOf(`src="./${source}"`);
    assert.ok(position > previous, `Referencia ausente o fuera de orden: ${source}`);
    previous = position;
  }
  const builder = await read('scripts/build-standalone.mjs');
  assert.ok(builder.includes("'src/export/sheet-svg.cjs'"), 'El empaquetador debe incluir el generador A2');
  assert.ok(builder.includes("'src/export/cad-dxf.cjs'"), 'El empaquetador debe incluir el convertidor CAD');
  assert.ok(builder.includes("'src/export/pdf.cjs'"), 'El empaquetador debe incluir el generador PDF');
  assert.match(app, /Codos por cambios de dirección \(auto\)/);
  assert.doesNotMatch(app, /data-edit="elbows"/);
  for (const label of [/regulador/i,/llave de paso/i,/tee de prueba/i]) assert.match(app,label);
  assert.match(app,/data-supply-route/);
  assert.match(sourceModel,/regulatorCountForCylinders/);
  assert.match(app,/data-source-add-pair/);
  assert.match(app,/data-source-remove-pair/);
  assert.match(app,/data-end-transition/);
  assert.match(app,/<option value="reduction"[^\n]+a un diámetro menor/);
  assert.match(app,/<option value="expansion"[^\n]+a un diámetro mayor/);
  assert.match(app,/data-end-shutoff/);
  assert.match(app,/data-end-tee/);
  assert.match(app,/min="\$\{network\.MIN_SUBSEGMENT_LENGTH\}" max="200" step="0\.01"/);
  assert.match(app,/<details class="accessory-disclosure"/);
  assert.match(app,/<summary>Accesorios<\/summary>/);
  assert.match(app,/Tee So\/So\/So/);
  assert.match(html,/src\/model\/fitting-catalog\.cjs/);
  assert.match(html,/id="sourceAssemblyEditor"/);
  assert.match(html,/id="toggleSourceCylinders"/);
  assert.match(html,/id="toggleModelLabels"/);
  assert.match(app,/getSelectedSubsegment/);
  for (const id of ['scene', 'exportPdfBtn', 'editor', 'segmentList', 'undoBtn', 'redoBtn']) {
    // El contrato concreto se verifica por presencia de ID o por el evento implementado.
    assert.ok(html.includes(id), `Falta identificador o control ${id}`);
  }
  assert.doesNotMatch(app, /function decorateFittingsSummary/);
  assert.match(app, /confirm\(/);
});

test('el modelo GLB del regulador se carga con geometría, color y escala válidos', async () => {
  const binary = await readFile(new URL('src/assets/regulador-45kg.glb', root));
  const model = regulatorModel.readGlb(binary);
  assert.ok(binary.byteLength < 150000);
  assert.ok(model.triangleCount >= 800 && model.triangleCount <= 5000);
  assert.equal(model.positions.length, model.triangleCount * 9);
  assert.equal(model.colors.length, model.triangleCount * 9);
  assert.ok(Math.abs(model.bounds.min[1] + 1.325) < 1e-4);
  assert.ok(model.bounds.max[1] > 1.78);
  const scene = await read('src/view/scene.cjs');
  const targetHeight = Number(scene.match(/const REGULATOR_HEIGHT_M=(0?\.\d+)/)?.[1]);
  assert.equal(targetHeight, .15);
  assert.match(scene,/size=REGULATOR_HEIGHT_M\/\(model\.bounds\.max\[1\]-model\.bounds\.min\[1\]\)/);
  assert.ok(Math.abs((model.bounds.max[1]-model.bounds.min[1])*(targetHeight/(model.bounds.max[1]-model.bounds.min[1]))-0.15)<1e-12);
});

test('el modelo del regulador integrado permite abrir la interfaz con file://', async () => {
  const source = await read('src/assets/regulador-45kg-data.js');
  const encoded = source.match(/regulatorGlbBase64='([A-Za-z0-9+/=]+)'/)?.[1];
  assert.ok(encoded, 'el recurso local debe contener el modelo GLB embebido');
  const previousModelData = globalThis.GasPlan3D;
  const previousFetch = globalThis.fetch;
  globalThis.GasPlan3D = {regulatorGlbBase64:encoded};
  globalThis.fetch = () => {throw new Error('file:// no debe intentar usar fetch');};
  let model;
  try {
    model = await regulatorModel.load();
  } finally {
    if (previousModelData === undefined) delete globalThis.GasPlan3D;
    else globalThis.GasPlan3D = previousModelData;
    globalThis.fetch = previousFetch;
  }
  assert.ok(model.triangleCount > 0);
  assert.ok(model.bounds.max[1] > model.bounds.min[1]);
});

test('diámetros nominales en orden y artefactos adicionales', async () => {
  const model = await read('src/model/project.cjs');
  assert.match(model, /\['3\/8',9\.525\],\['1\/2',12\.7\],\['3\/4',19\.05\],\['1',25\.4\],\['2',50\.8\],\['3',76\.2\]/);
  assert.match(model, /'Baño maría'/);
  assert.match(model, /'Anafre'/);
});

test('existen las rutas para PDF, SVG y los dos exportadores DXF', async () => {
  const js = await read('src/app.js');
  const cad = await read('src/export/cad-dxf.cjs');
  const pdf = await read('src/export/pdf.cjs');
  for (const name of ['downloadIsoPdf', 'downloadIsoSvg', 'downloadIsoDxf', 'downloadTextDxf']) {
    assert.ok(js.includes('function '+name+'('), `Falta ${name}`);
  }
  assert.match(cad, /function svgA2ToDxf/);
  assert.match(cad, /function svgA2ToEditableTextDxf/);
  assert.match(pdf, /function createPdfFromSvgs/);
  assert.doesNotMatch(js, /function makePdfFromJpegs|function jpegFromSvg/);
  assert.match(js, /NO descarga DWG nativo/);
});

test('ejemplo JSON contiene red ramificada válida a nivel de esquema', async () => {
  const data = JSON.parse(await read('examples/proyecto-demostrativo.json'));
  assert.equal(data.format, 'GasPlan3D-demo');
  assert.deepEqual(data.segments.filter(s => s.startNode === 'B').map(s => s.id), ['T-BC','T-BD']);
  assert.ok(data.segments.every(s => s.id === `T-${s.startNode}${s.endNode}`));
});

test('normaliza el proyecto de ejemplo sin perder ramales y conserva sus datos', async () => {
  const original = JSON.parse(await read('examples/proyecto-demostrativo.json'));
  const normalized = project.normalizeProject(original);
  assert.deepEqual(normalized.segments.map(s => s.id), ['T-AB','T-BC','T-BD','T-CE','T-DF']);
  assert.equal(normalized.sheet.code, 'GP-ISO-001');
  assert.equal(normalized.vent.name, 'Cocina');
  network.validateNetwork(normalized.segments);
  assert.deepEqual(JSON.parse(project.exportProject(normalized)), normalized);
  assert.deepEqual(original.segments.map(s => s.id), ['T-AB','T-BC','T-BD','T-CE','T-DF']);
});

test('rechaza cruces y archivos inválidos sin mutar el proyecto recibido', async () => {
  const original = JSON.parse(await read('examples/proyecto-demostrativo.json'));
  const snapshot = structuredClone(original);
  original.segments.find(s => s.id === 'T-BD').dir = '+X';
  const invalidSnapshot = structuredClone(original);
  assert.throws(() => project.normalizeProject(original), /Cruce o solapamiento/);
  assert.deepEqual(original, invalidSnapshot);
  assert.throws(() => project.normalizeProject({...snapshot,vent:{...snapshot.vent,width:'ancho'}}), /numérico/);
  assert.throws(() => project.normalizeProject({...snapshot,format:'otro'}), /Formato no reconocido/);
});

test('migración conserva una cadena de un proyecto anterior sin nodos explícitos', () => {
  const base = project.createDefaultProject();
  const legacy = {
    format:'GasPlan3D-demo', gas:'GN',
    segments:base.segments.slice(0,2).map(({startNode,endNode,subsegments,...segment}) => segment)
  };
  const normalized = project.normalizeProject(legacy);
  assert.deepEqual(normalized.segments.map(s => [s.id,s.startNode,s.endNode,s.from]), [
    ['T-AB','A','B','ROOT'],['T-BC','B','C','T-AB']
  ]);
  assert.equal(normalized.gas, 'GN');
  assert.ok(normalized.segments.every(segment => segment.subsegments.length === 1));
  assert.ok(normalized.segments.every(segment => segment.subsegments[0].id === 'P1' && Array.isArray(segment.accessories)));
});

test('los subtramos forman una ruta única y conservan las conexiones entre nodos', () => {
  const input = project.createDefaultProject();
  const trunk = input.segments.find(segment => segment.id === 'T-AB');
  Object.assign(trunk,network.withRoute(trunk,[
    {length:2,dir:'+X'},{length:2,dir:'+Y'},{length:4,dir:'+X'}
  ]));
  const result = hydraulics.simulate(input);
  assert.equal(result.byId['T-AB'].length,8);
  assert.equal(result.byId['T-AB'].routeElbows,2);
  assert.equal(result.byId['T-AB'].elbows,2);
  assert.equal(result.byId['T-AB'].route[0].subsegmentId,'P1');
  assert.deepEqual(result.byId['T-AB'].path,[[0,0,0],[2,0,0],[2,2,0],[6,2,0]]);
  assert.deepEqual(result.nodes.B,[6,2,0]);
  assert.equal(result.byId['T-BC'].start[0],6);
  const straight = project.createDefaultProject();
  straight.segments = [network.withRoute(straight.segments[0],[{id:'P1',length:8,dir:'+X'}])];
  straight.segments[0].applianceConnected = true;
  straight.segments[0].powerKw = 20;
  straight.segments[0].elbows = 8;
  const routed = structuredClone(straight);
  Object.assign(routed.segments[0],network.withRoute(routed.segments[0],[
    {length:2,dir:'+X'},{length:2,dir:'+Y'},{length:4,dir:'+X'}
  ]));
  assert.equal(hydraulics.simulate(straight).byId['T-AB'].elbows,0);
  assert.ok(hydraulics.simulate(routed).byId['T-AB'].localized > hydraulics.simulate(straight).byId['T-AB'].localized);
});

test('acepta distancias mínimas de 0,01 m en la red y en los recorridos del conjunto', () => {
  const base=project.createDefaultProject(),tiny=structuredClone(base);
  tiny.segments=[network.withRoute(tiny.segments[0],[{id:'P1',length:.01,dir:'+X'}])];
  tiny.format=project.FORMAT;
  const normalized=project.normalizeProject(tiny);
  assert.equal(normalized.segments[0].length,.01);
  assert.equal(hydraulics.simulate(normalized).byId['T-AB'].length,.01);
  const split=network.createAccessorySlot(network.withRoute(base.segments[0],[{id:'P1',length:.02,dir:'+X'}]),[]);
  assert.deepEqual(split.route.subsegments.map(part=>part.length),[.01,.01]);
  const tooShort=structuredClone(tiny);tooShort.segments[0]=network.withRoute(tooShort.segments[0],[{id:'P1',length:.009,dir:'+X'}]);
  assert.throws(()=>project.normalizeProject(tooShort),/Recorrido inválido/);

  const assembly=sourceAssembly.createDefault(2);
  assembly.outlet.subsegments=[{id:'P1',length:.01,dir:'+Y'}];
  assert.equal(sourceAssembly.normalize(assembly).outlet.subsegments[0].length,.01);
  assembly.outlet.subsegments[0].length=.009;
  assert.throws(()=>sourceAssembly.normalize(assembly),/longitud y dirección/);
});

test('el número de codos se deriva del recorrido y migra los valores manuales antiguos', () => {
  const input = project.createDefaultProject();
  input.format = project.FORMAT;
  input.segments = [{
    ...input.segments[0], elbows:17,
    subsegments:[{length:2,dir:'+X'},{length:2,dir:'+Y'},{length:4,dir:'+X'}]
  }];
  const normalized = project.normalizeProject(input);
  assert.equal(normalized.version,10);
  assert.equal(normalized.segments[0].elbows,2);
  assert.equal(JSON.parse(project.exportProject(normalized)).segments[0].elbows,2);
});

test('migra los accesorios antiguos al conjunto de abastecimiento sin perder la válvula de referencia', () => {
  const base=project.createDefaultProject();
  const segment={...base.segments[0],from:'ROOT',startNode:'A',endNode:'B',valves:0,tees:0,
    subsegments:[1,2,3,4].map(index=>({id:'P'+index,length:2,dir:'+X'})),
    accessories:[
      {type:'regulator',position:'start'},
      {type:'shutoff',afterSubsegmentId:'P2'},
      {type:'testTee',afterSubsegmentId:'P3'}
    ]
  };
  const routed=project.normalizeProject({...base,format:project.FORMAT,segments:[segment]});
  const result=hydraulics.simulate(routed).byId['T-AB'];
  assert.deepEqual(routed.segments[0].accessories,[]);
  assert.equal(routed.sourceAssembly.cylinderCount,2);
  assert.equal(routed.sourceAssembly.regulators.length,1);
  assert.equal(routed.sourceAssembly.outlet.shutoff,true);
  assert.equal(routed.sourceAssembly.outlet.testTee,true);
  assert.equal(result.valves,1);
  assert.equal(result.tees,0);
  const manualValve=structuredClone(routed);manualValve.segments[0].valves=1;manualValve.segments[0].accessories=manualValve.segments[0].accessories.filter(item=>item.type!=='shutoff');
  manualValve.sourceAssembly.outlet.shutoff=false;
  assert.equal(result.localized,hydraulics.simulate(manualValve).byId['T-AB'].localized);
  const svg=sheetSvg.exportIsoSvg(routed,mm=>String(mm));
  assert.ok((svg.match(/data-cad-layer="ACCESORIOS"/g)||[]).length>=6);
  assert.match(svg,/TP/);
});

test('el conjunto crea un regulador por cada pareja y centra los ramales en el colector', () => {
  assert.deepEqual([1,2,3,4,5,6].map(sourceAssembly.regulatorCountForCylinders),[1,1,2,2,3,3]);
  const assembly=sourceAssembly.createDefault(5),layout=sourceAssembly.layout(assembly);
  assert.deepEqual(assembly.regulators.map(item=>item.cylinderCount),[2,2,1]);
  assert.equal(assembly.collector.gaps.length,2);
  assert.deepEqual(layout.collectorCenter,[0,1.5,0]);
  assert.deepEqual(layout.regulators.map(item=>item.point),[[-1.4,1.95,0],[0,1.95,0],[1.4,1.95,0]]);
  assert.equal(layout.regulators.flatMap(item=>item.cylinders).length,5);
  const firstPair=layout.regulators[0].cylinders;
  assert.equal(firstPair[0].height,1.2);
  assert.equal(firstPair[0].radius,.19);
  assert.equal(firstPair[0].center[2],firstPair[1].center[2]);
  assert.equal(firstPair[0].center[2]-layout.regulators[0].point[2],.45);
  assert.ok(Math.abs(Math.abs(firstPair[1].center[0]-firstPair[0].center[0])-.42)<1e-9);
  const reversedCollector=sourceAssembly.createDefault(4);
  reversedCollector.collector.gaps[0].subsegments[0].dir='-X';
  const reversedLayout=sourceAssembly.layout(reversedCollector);
  assert.ok(reversedLayout.regulators.every(regulator=>regulator.cylinders.every(cylinder=>cylinder.center[2]>regulator.point[2])));
  const added=sourceAssembly.addCylinderPair(assembly);
  assert.equal(added.cylinderCount,7);
  assert.equal(added.regulators.length,4);
  const removed=sourceAssembly.removeCylinderPair(added);
  assert.equal(removed.cylinderCount,5);
  assert.equal(removed.regulators.length,3);
  assert.equal(sourceAssembly.removeCylinderPair(sourceAssembly.createDefault(2)).cylinderCount,0);
  assert.ok(layout.outlet.shutoffPoint && layout.outlet.testTeePoint);
  assert.deepEqual(sourceAssembly.layout(sourceAssembly.createDefault(0)).points,[]);
  const projectData=project.createDefaultProject();projectData.sourceAssembly=assembly;
  const svg=sheetSvg.exportIsoSvg(projectData,mm=>String(mm));
  assert.match(svg,/R3/);
  assert.match(svg,/CILINDROS/);
  assert.match(svg,/1 × 45 kg/);
});

test('la altura de R1 fija la cota 0 y se conserva al guardar y recuperar el proyecto', () => {
  const input=project.createDefaultProject();
  const rootRoute=network.validateNetwork(input.segments).routes['T-AB'];
  const original=sourceAssembly.layout(input.sourceAssembly,rootRoute);
  assert.equal(input.sourceAssembly.regulatorHeightM,1.35);
  assert.equal(sourceAssembly.floorLevel(original),-1.25);
  assert.ok(Math.abs((original.regulators[0].point[1]-sourceAssembly.floorLevel(original))-1.35)<1e-6);
  assert.deepEqual(original.outlet.shutoffPoint.point,[0,0,0]);
  assert.deepEqual(original.outlet.testTeePoint.point,[0,-0.1,0]);
  assert.equal(original.outlet.testTeePoint.onRootSegment,true);
  for(const cyl of original.regulators[0].cylinders){
    assert.ok(Math.abs((cyl.center[1]-cyl.height/2)-sourceAssembly.floorLevel(original))<1e-6);
  }

  input.sourceAssembly.regulatorHeightM=1.2;
  const restored=project.normalizeProject(JSON.parse(project.exportProject(input)));
  const supply=sourceAssembly.layout(restored.sourceAssembly,rootRoute);
  assert.equal(restored.sourceAssembly.regulatorHeightM,1.2);
  assert.ok(Math.abs((supply.regulators[0].point[1]-sourceAssembly.floorLevel(supply))-1.2)<1e-6);
  assert.deepEqual(supply.regulators[0].route,original.regulators[0].route);
  assert.deepEqual(supply.outlet.legs,original.outlet.legs);
  for(const cyl of supply.regulators[0].cylinders){
    assert.ok(Math.abs((cyl.center[1]-cyl.height/2)-sourceAssembly.floorLevel(supply))<1e-6);
  }

  const nullFloor=sourceAssembly.layout({...restored.sourceAssembly,regulatorHeightM:null});
  assert.equal(sourceAssembly.floorLevel(nullFloor),0);

  const blankSupply=sourceAssembly.layout(project.createBlankProject().sourceAssembly);
  assert.equal(blankSupply.isSimplePair,true);
  assert.deepEqual(blankSupply.outlet.testTeePoint.point,[0,-0.1,0]);
  assert.equal(blankSupply.outlet.testTeePoint.onRootSegment,false);

  const atFloor=sourceAssembly.layout({...restored.sourceAssembly,regulatorHeightM:0});
  assert.equal(sourceAssembly.floorLevel(atFloor),atFloor.regulators[0].point[1]);
  assert.throws(()=>sourceAssembly.normalize({...input.sourceAssembly,regulatorHeightM:-.1}),/altura de referencia/);
});

test('crea fronteras para accesorios sin alterar longitud, dirección ni codos', () => {
  const initial=network.withRoute(project.createDefaultProject().segments[0],[{id:'P1',length:8,dir:'+X'}]);
  const first=network.createAccessorySlot(initial,[]);
  assert.equal(first.route.length,8);
  assert.equal(first.route.subsegments.length,2);
  assert.equal(network.routeBendCount(first.route),0);
  const placed=[...first.accessories,{type:'shutoff',afterSubsegmentId:first.afterSubsegmentId}];
  const second=network.createAccessorySlot(first.route,placed);
  assert.equal(second.route.length,8);
  assert.equal(second.route.subsegments.length,3);
  assert.equal(network.routeBendCount(second.route),0);
  assert.notEqual(second.afterSubsegmentId,second.accessories[0].afterSubsegmentId);
  assert.equal(network.routeAccessorySample(second.route,network.validateNetwork([second.route]).routes[second.route.id],second.accessories[0].afterSubsegmentId).fraction,.5);
  const third=network.createAccessorySlot(second.route,[...second.accessories,{type:'testTee',afterSubsegmentId:second.afterSubsegmentId}]);
  assert.equal(third.route.subsegments.length,4);
  assert.equal(third.route.length,8);
  assert.equal(new Set([...third.accessories.map(item=>item.afterSubsegmentId),third.afterSubsegmentId]).size,3);
  const route=network.validateNetwork([third.route]).routes[third.route.id],fractions=[...third.accessories.map(item=>network.routeAccessorySample(third.route,route,item.afterSubsegmentId).fraction),network.routeAccessorySample(third.route,route,third.afterSubsegmentId).fraction];
  assert.deepEqual(fractions,[.5,.75,.875]);
});

test('valida que los accesorios solo estén en el tramo inicial y en una frontera existente', () => {
  const base=project.createDefaultProject();
  const invalidRoot={...base,format:project.FORMAT,segments:[{
    ...base.segments[0],accessories:[{type:'regulator',position:'between'}]
  }]};
  assert.throws(()=>project.normalizeProject(invalidRoot),/El regulador debe ir al inicio del tramo/);
  const straightTrunk=network.withRoute(base.segments[0],[{id:'P1',length:8,dir:'+X'}]);
  const legacy={...base,sourceAssembly:undefined,format:project.FORMAT,version:6,segments:[{...straightTrunk,accessories:[{type:'regulator',afterSubsegmentId:'P1'}]}]};
  const migrated=project.normalizeProject(legacy);
  assert.deepEqual(migrated.segments[0].accessories,[]);
  assert.equal(migrated.sourceAssembly.regulators.length,1);
  assert.equal(migrated.sourceAssembly.cylinderCount,2);
  assert.equal(migrated.segments[0].subsegments.length,1);
  const invalidBranch={...base,format:project.FORMAT,segments:base.segments.map(segment=>segment.id==='T-BC'
    ?{...segment,subsegments:[{id:'P1',length:2,dir:'+X'},{id:'P2',length:3,dir:'+X'}],accessories:[{type:'testTee',afterSubsegmentId:'P1'}]}
    :segment)};
  assert.throws(()=>project.normalizeProject(invalidBranch),/solo pueden instalarse en el tramo inicial/);
});

test('normaliza accesorios al final de cada tramo y exige diámetros coherentes', () => {
  const base=project.createDefaultProject(),segments=base.segments.map(segment=>segment.id==='T-BD'
    ?{...segment,endAccessories:{shutoff:true,diameterTransition:{type:'reduction',fromDiameter:segment.diameter,toDiameter:9.525}}}
    :segment);
  const normalized=project.normalizeProject({...base,format:project.FORMAT,segments});
  assert.deepEqual(normalized.segments.find(segment=>segment.id==='T-BD').endAccessories,{shutoff:true,diameterTransition:{type:'reduction',fromDiameter:12.7,toDiameter:9.525},teeType:null});
  assert.deepEqual(normalized.segments.find(segment=>segment.id==='T-BC').endAccessories,{shutoff:false,diameterTransition:null,teeType:null});
  const svg=sheetSvg.exportIsoSvg(normalized,mm=>project.diaOptions.find(([,value])=>value===Number(mm))?.[0]||'?');
  assert.match(svg,/RED\. Ø 1\/2 → 3\/8/);
  assert.match(svg,/data-cad-layer="ACCESORIOS"/);
  const roundTrip=project.normalizeProject(JSON.parse(project.exportProject(normalized)));
  assert.deepEqual(roundTrip.segments.find(segment=>segment.id==='T-BD').endAccessories,normalized.segments.find(segment=>segment.id==='T-BD').endAccessories);
  const legacySegments=base.segments.map(({endAccessories,...segment})=>segment),legacy=project.normalizeProject({...base,format:project.FORMAT,version:8,segments:legacySegments});
  assert.ok(legacy.segments.every(segment=>segment.endAccessories.shutoff===false&&segment.endAccessories.diameterTransition===null));
  assert.throws(()=>project.normalizeProject({...base,format:project.FORMAT,segments:segments.map(segment=>segment.id==='T-BD'
    ?{...segment,endAccessories:{shutoff:false,diameterTransition:{type:'reduction',toDiameter:25.4}}}:segment)}),/diámetro de salida válido/);
  assert.throws(()=>project.normalizeProject({...base,format:project.FORMAT,segments:segments.map(segment=>segment.id==='T-BD'
    ?{...segment,endAccessories:{shutoff:false,diameterTransition:{type:'expansion',toDiameter:9.525}}}:segment)}),/diámetro de salida válido/);
  const withTee=project.normalizeProject({...base,format:project.FORMAT,segments:base.segments.map(segment=>segment.id==='T-BD'
    ?{...segment,diameter:9.525,endAccessories:{shutoff:false,diameterTransition:null,teeType:'tee-3-8-1-2-3-8'}}:segment)});
  assert.equal(withTee.segments.find(segment=>segment.id==='T-BD').endAccessories.teeType,'tee-3-8-1-2-3-8');
  assert.equal(project.normalizeProject(JSON.parse(project.exportProject(withTee))).segments.find(segment=>segment.id==='T-BD').endAccessories.teeType,'tee-3-8-1-2-3-8');
  assert.match(sheetSvg.exportIsoSvg(withTee,mm=>project.diaOptions.find(([,value])=>value===Number(mm))?.[0]||'?'),/TEE · 3\/8&quot; \/ 1\/2&quot; \/ 3\/8&quot;/);
  const threeQuarterTee=project.normalizeProject({...base,format:project.FORMAT,segments:base.segments.map(segment=>segment.id==='T-DF'
    ?{...segment,diameter:19.05,endAccessories:{shutoff:false,diameterTransition:null,teeType:'tee-3-4-1-2-3-4'}}:segment)});
  assert.equal(threeQuarterTee.segments.find(segment=>segment.id==='T-DF').endAccessories.teeType,'tee-3-4-1-2-3-4');
  assert.match(sheetSvg.exportIsoSvg(threeQuarterTee,mm=>project.diaOptions.find(([,value])=>value===Number(mm))?.[0]||'?'),/TEE · 3\/4&quot; \/ 1\/2&quot; \/ 3\/4&quot;/);
  const tdfExpansion=project.normalizeProject({...base,format:project.FORMAT,segments:base.segments.map(segment=>segment.id==='T-DF'
    ?{...segment,diameter:9.525,endAccessories:{shutoff:false,diameterTransition:{type:'expansion',fromDiameter:9.525,toDiameter:12.7}}}:segment)});
  assert.deepEqual(tdfExpansion.segments.find(segment=>segment.id==='T-DF').endAccessories.diameterTransition,{type:'expansion',fromDiameter:9.525,toDiameter:12.7});
  assert.match(sheetSvg.exportIsoSvg(tdfExpansion,mm=>project.diaOptions.find(([,value])=>value===Number(mm))?.[0]||'?'),/AMP\. Ø 3\/8 → 1\/2/);
  assert.throws(()=>project.normalizeProject({...base,format:project.FORMAT,segments:base.segments.map(segment=>segment.id==='T-BD'
    ?{...segment,endAccessories:{shutoff:false,diameterTransition:null,teeType:'tee-fuera-catalogo'}}:segment)}),/tipo de tee So\/So\/So válido/);
  assert.throws(()=>project.normalizeProject({...base,format:project.FORMAT,segments:base.segments.map(segment=>segment.id==='T-BD'
    ?{...segment,endAccessories:{shutoff:false,diameterTransition:null,teeType:'tee-2-1-2'}}:segment)}),/diámetro de paso de la tee/);
});

test('la llave de paso terminal se incluye en el conteo de válvulas hidráulico', () => {
  const input=project.createDefaultProject(),segment=input.segments.find(item=>item.id==='T-BC');
  segment.endAccessories={shutoff:true,diameterTransition:null};
  const result=hydraulics.simulate(input).byId['T-BC'];
  assert.equal(result.valves,2);
  assert.ok(result.loss>0);
});

test('rechaza recorridos que vuelven a cruzarse y exporta cada subtramo', () => {
  const base = project.createDefaultProject();
  const crossing = {...base,format:project.FORMAT,segments:[{
    ...base.segments[0],subsegments:[
      {length:4,dir:'+X'},{length:4,dir:'+Z'},{length:2,dir:'-X'},{length:6,dir:'-Z'}
    ]
  }]};
  assert.throws(() => project.normalizeProject(crossing),/El recorrido de T-AB se cruza o solapa/);

  const routed = project.normalizeProject({...base,format:project.FORMAT,segments:[{
    ...base.segments[0],subsegments:[{length:2,dir:'+X'},{length:1,dir:'+Y'},{length:3,dir:'+Z'}]
  }]});
  const svg = sheetSvg.exportIsoSvg(routed,mm=>String(mm));
  const plan=svg.match(/<g id="plan-network">([\s\S]*?)<\/g>/)[1];
  assert.equal((plan.match(/<line[^>]*stroke-width="1.8" data-cad-layer="RED_PLANTA"/g)||[]).length,2,'la planta conserva los dos recorridos horizontales sin convertir la subida en una línea');
  assert.match(plan,/SUBE/,'el cambio de altura se identifica en el rótulo');
  assert.equal((svg.match(/<line[^>]*data-cad-layer="RED_ISOMETRICA"/g)||[]).length,4,'incluye tres subtramos de red más la salida del bastón simple');
  assert.equal(JSON.parse(project.exportProject(routed)).segments[0].subsegments.length,3);
});

test('borrador local se guarda y restaura con una marca temporal', () => {
  const values = new Map();
  const storage = {getItem:key => values.get(key) ?? null, setItem:(key,value) => values.set(key,value)};
  const input = project.createDefaultProject();
  input.name = 'Proyecto recuperable';
  const savedAt = '2026-10-23T10:00:00.000Z';
  assert.equal(draft.saveDraft(input, storage, savedAt), savedAt);
  const restored = draft.loadDraft(storage);
  assert.equal(restored.savedAt, savedAt);
  assert.equal(restored.project.name, 'Proyecto recuperable');
  assert.equal(restored.project.segments.length, input.segments.length);
});

test('el módulo de cálculo conserva los resultados de referencia de la demo con codos derivados', () => {
  const input = project.createDefaultProject();
  Object.assign(input.segments[0], network.withRoute(input.segments[0], [{ id:'P1', length:8, dir:'+X' }]));
  const result = hydraulics.simulate(input);
  assert.ok(Math.abs(result.totalFlow - 1.9762845849802373) < 1e-12);
  assert.ok(Math.abs(result.worst - 1865.9116282753746) < 1e-9);
  assert.deepEqual(hydraulics.findOptimization(input).changes, [
    {id:'T-AB',from:9.525,to:19.05},
    {id:'T-BC',from:9.525,to:19.05}
  ]);
  assert.ok(Math.abs(hydraulics.demandForAppliance(input.segments[1],'GLP') - 20/25.3) < 1e-12);
});

test('clasifica las pérdidas en normal, próximo al límite y sobre el límite', () => {
  assert.equal(hydraulics.pressureStatus(64,100),'yellow');
  assert.equal(hydraulics.pressureStatus(65,100),'orange');
  assert.equal(hydraulics.pressureStatus(100,100),'orange');
  assert.equal(hydraulics.pressureStatus(100.01,100),'red');
});

test('el optimizador conserva la tee y entrega una propuesta que se puede guardar', () => {
  const input=project.createDefaultProject();
  const root=input.segments[0];
  root.endAccessories.teeType='tee-3-8-1-2-3-8';
  const proposal=hydraulics.findOptimization(input);
  assert.ok(proposal.changes.length);
  assert.ok(!proposal.changes.some(change=>change.id===root.id));
  assert.equal(root.diameter,9.525);
  const segments=hydraulics.withOptimizedDiameters(input.segments,proposal.overrides);
  assert.doesNotThrow(()=>project.exportProject({...input,segments}));
  assert.equal(segments[0].endAccessories.teeType,root.endAccessories.teeType);
});

test('el abastecimiento rechaza cruces y solapamientos y conserva sus uniones previstas', () => {
  const input=project.createDefaultProject(),{legs}=network.validateNetwork(input.segments);
  for(const count of [0,2,4,6]) {
    assert.doesNotThrow(()=>sourceAssembly.validateGeometry(sourceAssembly.createDefault(count),legs));
  }
  const assembly=sourceAssembly.createDefault(2);
  assembly.outlet.subsegments=[{length:1,dir:'+X'},{length:1,dir:'-X'}];
  assert.throws(()=>sourceAssembly.validateGeometry(assembly,legs),/solapamiento.*salida común/);
  const restored=project.normalizeProject(JSON.parse(project.exportProject({...input,sourceAssembly:assembly})));
  assert.ok(sourceAssembly.geometryConflicts(restored.sourceAssembly,legs).some(conflict=>/salida común y salida común/.test(conflict.message)));
  assert.doesNotThrow(()=>sourceAssembly.validateGeometry(input.sourceAssembly,legs,restored.sourceAssembly,legs));

  const overlapsNetwork=sourceAssembly.createDefault(2);
  overlapsNetwork.outlet.subsegments=[{length:1,dir:'-Y'}];
  assert.throws(()=>sourceAssembly.validateGeometry(overlapsNetwork,legs),/salida común y T-AB/);
  const overlapsCollector=sourceAssembly.createDefault(4);
  overlapsCollector.regulators[0].subsegments=[{length:.4,dir:'+X'}];
  assert.throws(()=>sourceAssembly.validateGeometry(overlapsCollector,legs),/colector G1 y ramal del regulador R1/);
});

test('valida el diámetro de ramales nuevos y permite corregir transiciones de proyectos anteriores', () => {
  const input=project.createDefaultProject();
  const segments=input.segments.map(segment=>segment.id==='T-BD'
    ?{...segment,endAccessories:{...segment.endAccessories,diameterTransition:{type:'reduction',fromDiameter:12.7,toDiameter:9.525}}}
    :segment);
  assert.throws(()=>network.validateDiameterConnections(segments,input.segments),/transición en T-BD.*T-DF/);
  const restored=project.normalizeProject(JSON.parse(project.exportProject({...input,segments})));
  assert.equal(network.diameterConflicts(restored.segments).length,1);
  const fixed=restored.segments.map(segment=>segment.id==='T-DF'?network.withDiameter(segment,9.525):segment);
  assert.doesNotThrow(()=>network.validateDiameterConnections(fixed));
});

test('distingue presión residual insuficiente de caída sobre el límite', () => {
  const input=project.createDefaultProject();
  const pressureOnly=hydraulics.simulate({...input,supplyKpa:.1,limitPa:20000});
  assert.equal(pressureOnly.badCount,4);
  assert.ok(pressureOnly.bad.every(terminal=>terminal.insufficientPressure&&!terminal.exceedsDropLimit));
  assert.ok(hydraulics.simulate(input).bad.every(terminal=>!terminal.insufficientPressure&&terminal.exceedsDropLimit));
  const both=hydraulics.simulate({...input,supplyKpa:.1});
  assert.ok(both.bad.every(terminal=>terminal.insufficientPressure&&terminal.exceedsDropLimit));
  const proposal=hydraulics.findOptimization({...input,supplyKpa:.1,limitPa:20000});
  assert.ok(proposal.result.badCount<pressureOnly.badCount);
});

test('el visor 3D dibuja el primer cuadro y acerca/gira alrededor de un punto elegido', () => {
  const projectData = project.createDefaultProject();
  const calls = {stroke:0,fill:0,fillText:0},labels=[],events=new Map(),selectedPipeWidths=[],paint=[];
  Object.assign(projectData.segments[0],network.withRoute(projectData.segments[0],[
    {id:'P1',length:2,dir:'+X'},{id:'P2',length:2,dir:'+X'},{id:'P3',length:2,dir:'+X'},{id:'P4',length:2,dir:'+X'}
  ]));
  projectData.segments[0].accessories=[
    {type:'regulator',position:'start'},
    {type:'shutoff',afterSubsegmentId:'P2'},
    {type:'testTee',afterSubsegmentId:'P3'}
  ];
  projectData.segments[0].endAccessories={shutoff:true,diameterTransition:{type:'expansion',fromDiameter:9.525,toDiameter:12.7},teeType:'tee-3-8-1-2-3-8'};
  const loss=hydraulics.simulate(projectData).byId[projectData.segments[0].id].loss;
  const selectedPipeColor=({yellow:'#ffd700',orange:'#ff9800',red:'#ff5252'})[hydraulics.pressureStatus(loss,projectData.limitPa)];
  const context = {
    measureText: text => ({width:String(text).length*6}),
    roundRect(){}
  };
  for (const method of ['arc','beginPath','clearRect','closePath','ellipse','fill','fillRect','fillText','lineTo','moveTo','rect','restore','save','setLineDash','setTransform','stroke']) {
    context[method] = (...args) => {
      if (method in calls) calls[method]++;
      if (method==='fillText') labels.push(String(args[0]));
      if (method==='fill'&&context.fillStyle==='#345253') paint.push('floor');
      if (method==='setLineDash') context.dashed=args[0].length>0;
      if (method==='stroke'&&context.strokeStyle==='#c6a85b') paint.push(context.dashed?'below':'above');
      if (method==='stroke'&&context.strokeStyle===selectedPipeColor) selectedPipeWidths.push(context.lineWidth);
    };
  }
  const canvas = {
    width:0,height:0,
    getBoundingClientRect:() => ({width:640,height:420,left:0,top:0}),
    getContext:() => context,
    addEventListener(name,handler){events.set(name,handler)},
    setPointerCapture(){}
  };
  const elements = new Map([
    ['scene',canvas],['toggleSourceCylinders',{}],['toggleModelLabels',{}],['resetCamera',{}],['zoomIn',{}],['zoomOut',{}]
  ]);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {getElementById:id => elements.get(id)};
  globalThis.window = {devicePixelRatio:1};
  try {
    const scene = createScene({
      getProject:() => projectData,
      getSimulation:() => hydraulics.simulate(projectData),
      getSelected:() => projectData.segments[0].id,
      getSelectedSubsegment:() => null,
      getPage:() => 'modelo',
      onSelect(){},
      pressureStatus:hydraulics.pressureStatus,
      applianceName:project.applianceName,
      diaLabel:mm => project.diaOptions.find(([,value]) => value === Number(mm))?.[0] || '?'
    });
    scene.drawScene();
    assert.equal(canvas.width,640);
    assert.ok(calls.stroke>0);
    assert.ok(calls.fillText>0);
    assert.ok(labels.includes('MODELO GLB NO DISPONIBLE'),'el visor debe avisar si falta el cargador, sin mostrar el modelo anterior');
    assert.ok(labels.includes('TEE PRUEBA'));
    assert.ok(labels.includes('2 CIL. · 1 REG.'));
    assert.ok(labels.includes('R1'));
    assert.ok(labels.includes('AMP. Ø 3/8 → 1/2'));
    assert.ok(labels.includes('TEE · 3/8" / 1/2" / 3/8"'));
    assert.ok(!labels.includes('TEE · B'),'no debe duplicar etiqueta automática cuando hay tee manual');
    assert.ok(labels.includes('T-AB'));
    assert.equal(paint[0],'floor');
    assert.ok(!paint.includes('below'),'una cañería en cota 0 se dibuja continua');
    const labelsButton=elements.get('toggleModelLabels');
    const cameraBeforeToggle=scene.getCameraState();
    const strokesBeforeToggle=calls.stroke;
    labels.length=0;
    labelsButton.onclick();
    assert.equal(labelsButton.textContent,'Mostrar etiquetas');
    assert.deepEqual(labels,['X','Y','Z']);
    assert.ok(calls.stroke>strokesBeforeToggle);
    assert.deepEqual(scene.getCameraState(),cameraBeforeToggle);
    assert.equal(scene.areSourceCylindersVisible(),true);
    labelsButton.onclick();
    assert.equal(labelsButton.textContent,'Ocultar etiquetas');
    assert.ok(labels.includes('T-AB')&&labels.includes('TEE PRUEBA'));
    projectData.sourceAssembly.regulatorHeightM=0.04;
    paint.length=0;
    scene.drawScene();
    assert.deepEqual(paint,['floor','below','above'],'la salida vertical se divide al cruzar el piso');
    projectData.sourceAssembly.regulatorHeightM=null;
    assert.equal(scene.areSourceCylindersVisible(),true);
    const beforeHide=calls.fill;
    scene.setSourceCylindersVisible(false);
    assert.equal(scene.areSourceCylindersVisible(),false);
    const hiddenDrawCalls=calls.fill-beforeHide,beforeShow=calls.fill;
    scene.setSourceCylindersVisible(true);
    assert.equal(scene.areSourceCylindersVisible(),true);
    assert.ok(hiddenDrawCalls<calls.fill-beforeShow,'el visor debe dejar de dibujar las geometrías de los cilindros al ocultarlos');
    events.get('wheel')({preventDefault(){},clientX:500,clientY:85,deltaY:-100});
    const zoomed=scene.getCameraState();assert.ok(zoomed.zoom>1);assert.ok(zoomed.target);
    for(let step=0;step<40;step++)events.get('wheel')({preventDefault(){},clientX:500,clientY:85,deltaY:-100});
    assert.equal(scene.getCameraState().zoom,16,'el visor debe permitir ampliar hasta 16×');
    const closePipeWidth=selectedPipeWidths.at(-1);
    for(let step=0;step<80;step++)events.get('wheel')({preventDefault(){},clientX:500,clientY:85,deltaY:100});
    const farPipeWidth=selectedPipeWidths.at(-1);
    assert.ok(farPipeWidth<closePipeWidth,'el diámetro renderizado debe reducirse al alejar el zoom');
    events.get('wheel')({preventDefault(){},clientX:500,clientY:85,deltaY:-100});
    assert.ok(scene.getCameraState().zoom<=16,'el zoom debe respetar el límite máximo');
    events.get('dblclick')({clientX:80,clientY:75});
    const focused=scene.getCameraState();assert.notDeepEqual(focused.target,zoomed.target);
    events.get('pointerdown')({pointerId:1,clientX:300,clientY:170});
    events.get('pointermove')({pointerId:1,clientX:320,clientY:180});
    const rotated=scene.getCameraState();assert.ok(rotated.yaw<focused.yaw,'arrastrar a la derecha debe girar la cámara en el sentido opuesto al anterior');assert.deepEqual(rotated.target,focused.target);
    events.get('pointerup')({pointerId:1,clientX:320,clientY:180});
    scene.resetCamera();assert.equal(scene.getCameraState().target,null);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('el visor sustituye el regulador esquemático por la geometría 3D cargada', async () => {
  const projectData = project.createDefaultProject(),events=new Map(),labels=[];
  projectData.segments[0].accessories=[{type:'regulator',position:'start'}];
  const calls={fill:0},context={measureText:text=>({width:String(text).length*6}),roundRect(){}};
  for(const method of ['arc','beginPath','clearRect','closePath','ellipse','fill','fillRect','fillText','lineTo','moveTo','rect','restore','save','setLineDash','setTransform','stroke'])context[method]=(...args)=>{if(method in calls)calls[method]++;if(method==='fillText')labels.push(String(args[0]))};
  const canvas={width:0,height:0,getBoundingClientRect:()=>({width:640,height:420,left:0,top:0}),getContext:()=>context,addEventListener(name,handler){events.set(name,handler)},setPointerCapture(){}};
  const elements=new Map([['scene',canvas],['toggleSourceCylinders',{}],['toggleModelLabels',{}],['resetCamera',{}],['zoomIn',{}],['zoomOut',{}]]),previousDocument=globalThis.document,previousWindow=globalThis.window;
  globalThis.document={getElementById:id=>elements.get(id)};globalThis.window={devicePixelRatio:1};
  try{
    const model={triangleCount:1,positions:new Float32Array([0,0,0,1,0,0,0,1,0]),colors:new Float32Array(9).fill(.7),bounds:{min:[0,0,0],max:[1,1,0]}};
    const scene=createScene({regulatorModel:{load:()=>Promise.resolve(model)},getProject:()=>projectData,getSimulation:()=>hydraulics.simulate(projectData),getSelected:()=>projectData.segments[0].id,getSelectedSubsegment:()=>null,getPage:()=>'modelo',onSelect(){},pressureStatus:hydraulics.pressureStatus,applianceName:project.applianceName,diaLabel:mm=>project.diaOptions.find(([,value])=>value===Number(mm))?.[0]||'?'});
    scene.drawScene();const fallbackFills=calls.fill;
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(calls.fill>fallbackFills,'el triángulo del modelo cargado debe dibujarse');
    assert.ok(labels.includes('REGULADOR · 45 kg'));
  }finally{
    if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;
    if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;
  }
});

test('los convertidores CAD preservan TEXT R12 y MTEXT AutoCAD 2000', () => {
  const makeElement = (localName, attributes, textContent='', children=[]) => ({
    localName,
    textContent,
    children,
    getAttribute: name => attributes[name] ?? null,
    closest: selector => selector === '[data-cad-layer]' && attributes['data-cad-layer']
      ? { getAttribute: name => attributes[name] ?? null }
      : null
  });
  const parseSvg = () => ({
    querySelector: () => null,
    documentElement: {
      querySelectorAll: () => [
        makeElement('line', { x1:'10', y1:'10', x2:'20', y2:'20', 'data-cad-layer':'ACCESORIOS' }),
        makeElement('circle', { cx:'50', cy:'50', r:'10', 'data-cad-layer':'CILINDROS' }),
        ...Array.from({length:120}, (_,i) => makeElement('line', {
          x1:String(i), y1:'10', x2:String(i+1), y2:'20'
        })),
        ...Array.from({length:40}, (_,i) => makeElement('text', {
          x:String(i), y:'30', 'font-size':'12', 'text-anchor':'middle', 'data-cad-angle':String([30,-30,90][i%3])
        }, i===0?'Etiqueta 1 Ø 1/2L: 0.8 m':`Etiqueta ${i+1}`,i===0?[
          makeElement('tspan',{x:'0'},'Etiqueta 1 Ø 1/2'),
          makeElement('tspan',{x:'0',dy:'13'},'L: 0.8 m')
        ]:[]))
      ]
    }
  });
  const r12 = cadExport.svgA2ToDxf('<svg/>', {parseSvg});
  assert.match(r12, /\$ACADVER\r\n\s*1\r\nAC1009/);
  assert.match(r12, /\r\nTEXT\r\n/);
  assert.doesNotMatch(r12, /\r\nMTEXT\r\n/);
  assert.match(r12, /\r\nACCESORIOS\r\n/);
  assert.match(r12, /\r\nCILINDROS\r\n/);
  assert.match(r12, /\r\n8\r\nACCESORIOS\r\n/);
  assert.match(r12, /\r\n8\r\nCILINDROS\r\n/);

  const editable = cadExport.svgA2ToEditableTextDxf('<svg/>', {parseSvg});
  assert.match(editable.content, /\$ACADVER\r\n\s*1\r\nAC1015/);
  assert.match(editable.content, /\r\nMTEXT\r\n/);
  assert.doesNotMatch(editable.content, /\r\nTEXT\r\n/);
  assert.equal(editable.textCount, 40);
  assert.match(editable.content, /\$INSUNITS\r\n\s*70\r\n4\r\n/);
  assert.match(editable.content, /\$LIMMAX\r\n\s*10\r\n594\r\n\s*20\r\n420\.0\r\n/);
  assert.match(editable.content, /\$EXTMAX\r\n\s*10\r\n594\r\n\s*20\r\n420\.0\r\n\s*30\r\n0\.0\r\n/);
  assert.match(editable.content, /\r\n\s*4\r\nA2\r\n/);
  assert.doesNotMatch(editable.content, /\r\n\s*4\r\nA3\r\n/);
  const tablesSection = editable.content.split('SECTION\r\n  2\r\nTABLES\r\n')[1].split('ENDSEC\r\n')[0];
  assert.match(tablesSection, /\r\nACCESORIOS\r\n/);
  assert.match(tablesSection, /\r\nCILINDROS\r\n/);
  const entitiesSection = editable.content.split('SECTION\r\n  2\r\nENTITIES\r\n')[1].split('0\r\nENDSEC\r\n')[0];
  assert.match(entitiesSection, /\r\n\s*8\r\nACCESORIOS\r\n/);
  assert.match(entitiesSection, /\r\n\s*8\r\nCILINDROS\r\n/);
  const handseedHex = editable.content.match(/\$HANDSEED\r\n\s*5\r\n([0-9A-F]+)/i)?.[1];
  assert.ok(handseedHex, 'debe incluir $HANDSEED');
  const entityHandles = Array.from(entitiesSection.matchAll(/\r\n\s*5\r\n([0-9A-F]+)/gi), match => parseInt(match[1], 16));
  assert.ok(entityHandles.length > 0);
  assert.ok(parseInt(handseedHex, 16) > Math.max(...entityHandles), '$HANDSEED debe superar el último handle de ENTITIES');
  const textRecords = (content,type) => {
    const values=content.split('\r\n'),records=[];let current=null;
    for(let i=0;i+1<values.length;i+=2){
      const key=values[i].trim(),value=values[i+1];
      if(key==='0'){current=value===type?{}:null;if(current)records.push(current)}
      else if(current)current[key]=value;
    }
    return records;
  };
  const texts=textRecords(r12,'TEXT'),mtexts=textRecords(editable.content,'MTEXT');
  const lineTwo=texts.find(record=>record['1']==='L: 0.8 m');
  assert.ok(lineTwo&&Number(lineTwo['50'])===30);
  const firstLine=texts.find(record=>record['1']==='Etiqueta 1 Ø 1/2');
  assert.ok(firstLine);
  const expectedDy=13*420/1191,angle=30*Math.PI/180;
  assert.ok(Math.abs(Number(lineTwo['10'])-Number(firstLine['10'])-Math.sin(angle)*expectedDy)<.002);
  assert.ok(Math.abs(Number(lineTwo['20'])-Number(firstLine['20'])+Math.cos(angle)*expectedDy)<.002);
  assert.ok(mtexts.some(record=>record['1']==='Etiqueta 1 Ø 1/2\\PL: 0.8 m'));
  for(let i=0;i<40;i++){
    const degrees=[30,-30,90][i%3],radians=degrees*Math.PI/180;
    const multi=mtexts.find(record=>record['1'].startsWith(`Etiqueta ${i+1}`));
    assert.ok(multi);
    assert.ok(Math.abs(Number(multi['11'])-Math.cos(radians))<1e-8);
    assert.ok(Math.abs(Number(multi['21'])-Math.sin(radians))<1e-8);
    const first=texts.find(record=>record['1'].startsWith(`Etiqueta ${i+1}`));
    assert.ok(first);assert.equal(Number(first['50']),degrees);
  }
});

test('el generador de láminas A2 consume el proyecto y no depende del DOM', () => {
  const input = project.createDefaultProject();
  const diaLabel = mm => project.diaOptions.find(([,value]) => value === Number(mm))?.[0] || '?';
  const svg = sheetSvg.exportIsoSvg(input, diaLabel);
  const appendix = sheetSvg.exportAppendixSvg(input, diaLabel, 0);
  assert.match(svg, /<svg[^>]+width="594mm" height="420mm"/);
  assert.match(svg, /ISOMÉTRICO/);
  assert.match(svg, /SIMBOLOGÍA/);
  assert.match(svg, /MEMORIA DE TRAMOS/);
  assert.match(svg, /PLANTA ESQUEMÁTICA/);
  assert.match(svg, /ESPECIFICACIONES Y NOTAS/);
  assert.match(svg, /DETALLE DE VENTILACIONES SUPERIOR E INFERIOR/);
  assert.match(svg, /DETALLE PASADA DE MURO CON PLANZA/);
  assert.match(svg, /POTENCIA INSTALADA/);
  assert.match(svg, /PROPIETARIO/);
  assert.match(svg, /INSTALADOR/);
  assert.match(svg, /UBICACIÓN/);
  assert.doesNotMatch(svg, /BERNARDO|MENDOZA|ERICK|MUNICIPALIDAD/);
  assert.match(appendix, /ANEXO DE TRAMOS · CONTINUACIÓN/);
  assert.match(appendix, /T-AB/);
});

test('una lámina incluye todos los tramos y artefactos aunque superen los antiguos límites', () => {
  const input=project.createDefaultProject(),base=input.segments[0];
  input.segments=Array.from({length:24},(_,index)=>{const startNode=network.nodeName(index),endNode=network.nodeName(index+1);return network.withRoute({...base,id:network.segmentId(startNode,endNode),startNode,endNode,from:index?network.segmentId(network.nodeName(index-1),startNode):'ROOT',accessories:[],endAccessories:{shutoff:false,diameterTransition:null,teeType:null},applianceConnected:true,device:'Equipo_'+(index+1),deviceType:'otro',powerKw:index+1},[{id:'P1',length:1,dir:'+X'}])});
  const before=JSON.stringify(input),svg=sheetSvg.exportIsoSvg(input,String),table=svg.split('MEMORIA DE TRAMOS')[1].split('PLANTA ESQUEMÁTICA')[0],equipment=svg.split('POTENCIA INSTALADA')[1].split('PROPIETARIO')[0];
  for(const segment of input.segments){assert.ok(table.includes('>'+segment.id+'<'),'falta el tramo '+segment.id);assert.ok(equipment.includes(segment.device),'falta el artefacto '+segment.device)}
  assert.equal((svg.match(/<svg\b/g)||[]).length,1);
  assert.doesNotMatch(svg,/VER ANEXO|artefactos adicionales/);
  assert.equal(JSON.stringify(input),before,'la composición de la hoja no modifica los datos');
});

test('la planta distingue montantes coincidentes sin perder tramos ni alterar geometría real', () => {
  const input=project.createDefaultProject(),base=input.segments[0];
  input.sourceAssembly=sourceAssembly.createDefault(0);
  input.segments=Array.from({length:16},(_,i)=>{const startNode=network.nodeName(i),endNode=network.nodeName(i+1);return network.withRoute({...base,id:network.segmentId(startNode,endNode),startNode,endNode,from:i?network.segmentId(network.nodeName(i-1),startNode):'ROOT'},[{id:'P1',length:.01+i*.01,dir:'+Y'}])});
  const before=JSON.stringify(input),svg=sheetSvg.exportIsoSvg(input,String),plan=svg.match(/<g id="plan-network">([\s\S]*?)<\/g>/)[1];
  for(const segment of input.segments)assert.equal(plan.split(`${segment.id} · Ø`).length-1,1,'cada tramo vertical conserva un rótulo independiente');
  assert.equal((plan.match(/SUBE/g)||[]).length,16);
  assert.equal((plan.match(/<circle[^>]*r="4"/g)||[]).length,1,'las montantes coincidentes comparten un solo marcador en planta');
  assert.equal((plan.match(/<polyline/g)||[]).length,16,'cada rótulo tiene su línea de referencia');
  assert.doesNotMatch(plan,/<line[^>]*stroke-width="1.8" data-cad-layer="RED_PLANTA"/,'no inventa tuberías horizontales para representar la altura');
  assert.equal(JSON.stringify(input),before);
});

test('el isométrico rotula solo tramos, diámetros y accesorios siguiendo los ejes de la red', () => {
  const input=project.createDefaultProject();
  const diaLabel=mm=>project.diaOptions.find(([,value])=>value===Number(mm))?.[0]+'"';
  const iso=sheetSvg.exportIsoSvg(input,diaLabel).match(/<g id="isometric-network">([\s\S]*?)<\/g>/)[1];
  const texts=Array.from(iso.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)).map(match=>({...match,flatText:match[2].replace(/<[^>]+>/g,'')}));
  const segments=texts.filter(match=>match[1].includes('data-cad-layer="ROTULOS_TRAMOS"'));
  assert.equal(segments.length,input.segments.length);
  assert.equal(texts.length,segments.length,'solo quedan rótulos de tramo dentro del isométrico');
  assert.doesNotMatch(iso,/SUMINISTRO|REG |TP|TEE ·|AMP\.|RED\.|kg|data-cad-layer="ARTEFACTOS"|data-cad-skip/);
  for(const match of texts){const attrs=match[1],text=match.flatText;
    assert.match(attrs,/transform="rotate\(/);
    assert.match(attrs,/data-cad-layer="ROTULOS_TRAMOS"/);
    assert.match(text,/^T-/);
    assert.match(text,/L: /);
  }
  const angles=new Set(segments.map(match=>Number(match[1].match(/data-cad-angle="([^"]+)"/)[1])));
  for(const expected of [30,-30,90])assert.ok(angles.has(expected));

  input.segments=[network.withRoute(input.segments[0],[{id:'P1',length:.01,dir:'+X'},{id:'P2',length:.01,dir:'+Y'},{id:'P3',length:2,dir:'+Z'},{id:'P4',length:.01,dir:'+X'}])];
  input.segments[0].endAccessories={teeType:'tee-3-8-1-2-3-8',shutoff:true,diameterTransition:{type:'expansion',fromDiameter:9.525,toDiameter:12.7}};
  const shortRoute=sheetSvg.exportIsoSvg(input,diaLabel).match(/<g id="isometric-network">([\s\S]*?)<\/g>/)[1];
  const main=Array.from(shortRoute.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)).filter(match=>match[1].includes('data-cad-layer="ROTULOS_TRAMOS"'));
  assert.equal(main.length,1);
  assert.match(main[0][1],/data-cad-angle="30.000"/,'el rótulo usa la parte recta más larga, no una vuelta de 1 cm');
  assert.match(main[0][2],/>L: 2.0 m</);
  assert.doesNotMatch(shortRoute,/AMP\.|TEE ·|TP|REG /);
  assert.ok((shortRoute.match(/<polygon\b/g)||[]).length>0,'se conserva la simbología de accesorios');
  assert.match(shortRoute,/fill="white" stroke="#111" stroke-width="0\.744" data-cad-layer="ACCESORIOS"/,'la transición conserva el contorno sin relleno amarillo');
  assert.doesNotMatch(shortRoute,/fill="#f4d56a" stroke="#111" stroke-width="0\.744"/);
  input.sourceAssembly={...input.sourceAssembly,cylinderCount:0,regulators:[]};
  const shortOnly=sheetSvg.exportIsoSvg(input,diaLabel).match(/<g id="isometric-network">([\s\S]*?)<\/g>/)[1];
  const routeLines=Array.from(shortOnly.matchAll(/<line\b[^>]*data-cad-layer="RED_ISOMETRICA"\/>/g));
  assert.equal(routeLines.length,4);
  for(const index of [0,1,3]){
    const [,x1,y1,x2,y2]=routeLines[index][0].match(/x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/);
    assert.ok(Math.hypot(Number(x2)-Number(x1),Number(y2)-Number(y1))>=14,'el tramo corto debe tener longitud gráfica legible aunque mida 0,01 m');
  }
  const labelAttrs=shortOnly.match(/<text\b([^>]*data-cad-layer="ROTULOS_TRAMOS"[^>]*)>/)[1],labelX=Number(labelAttrs.match(/\bx="([^"]+)"/)[1]),labelY=Number(labelAttrs.match(/\by="([^"]+)"/)[1]);
  const [,ax,ay,bx,by]=routeLines[2][0].match(/x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/).map(Number),dx=bx-ax,dy=by-ay,length=Math.hypot(dx,dy),along=((labelX-ax)*dx+(labelY-ay)*dy)/(length*length),distance=Math.abs((labelX-ax)*dy-(labelY-ay)*dx)/length;
  assert.ok(along>=0&&along<=1,'el rótulo debe permanecer dentro del recorrido que identifica');
  assert.ok(distance<=20,'el texto debe quedar junto a su tramo y no desplazarse a otra zona del plano');
});

test('las tees generan un SVG sin atributos duplicados para rasterizar el PDF', () => {
  const {teeTypes} = require('../src/model/fitting-catalog.cjs');
  for (const tee of teeTypes) {
    const input = project.createDefaultProject();
    input.segments[0].diameter = tee.ports[0];
    input.segments[0].endAccessories = {teeType:tee.id};
    const svg = sheetSvg.exportIsoSvg(input, String);
    const iso = svg.match(/<g id="isometric-network">([\s\S]*?)<\/g>/)[1];
    assert.match(svg, /<g data-cad-layer="SIMBOLOGIA">[\s\S]*x1="950\.7" y1="320\.0" x2="977\.3" y2="320\.0" stroke="#111" stroke-width="1\.805" data-cad-layer="SIMBOLOGIA"/);
    const teeLines=Array.from(iso.matchAll(/<line\b[^>]*stroke-width="1\.178" data-cad-layer="ACCESORIOS"\/>/g));
    assert.equal(teeLines.length,2,'la tee conserva el trazo del símbolo y proyecta cada rama sobre ejes isométricos');
    const teeAngles=teeLines.map(match=>{const [,x1,y1,x2,y2]=match[0].match(/x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/);return Math.round(Math.atan2(Number(y2)-Number(y1),Number(x2)-Number(x1))*180/Math.PI)}).sort((a,b)=>a-b);
    assert.deepEqual(teeAngles,[-90,30],'la tee usa los ejes +Y y +X proyectados del isométrico');
    assert.doesNotMatch(iso,/stroke="#302714"|stroke="#d8b765"|fill="#e4c878"/,'la tee no debe dibujarse como pieza dorada con un punto');
    for (const tag of svg.matchAll(/<[a-zA-Z][^>]*>/g)) {
      const names = Array.from(tag[0].matchAll(/\s([\w:-]+)="[^"]*"/g), match => match[1]);
      assert.equal(new Set(names).size, names.length, `${tee.id}: atributo duplicado en ${tag[0]}`);
    }
  }
});

test('el módulo PDF arma páginas y una tabla de referencias con offsets válidos', async () => {
  const rendered = [];
  const jpeg = Uint8Array.from([0xff,0xd8,0x01,0xff,0xd9]);
  const blob = await pdfExport.createPdfFromSvgs(['página uno','página dos'], {
    rasterizeSvg: async svg => {
      rendered.push(svg);
      return {bytes:jpeg,W:3200,H:2263};
    }
  });
  assert.equal(blob.type, 'application/pdf');
  assert.deepEqual(rendered, ['página uno','página dos']);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const binary = Array.from(bytes, value => String.fromCharCode(value)).join('');
  assert.ok(binary.startsWith('%PDF-1.4'));
  assert.match(binary, /\/Count 2/);
  assert.equal((binary.match(/\/Subtype \/Image/g) || []).length, 2);
  const xrefOffset = Number(binary.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.equal(binary.slice(xrefOffset,xrefOffset+5), 'xref\n');
  assert.ok(binary.includes('0000000000 65535 f'));
});

test('el historial soporta deshacer, rehacer, deduplicación y límite de entradas', () => {
  const h = history.createHistory({ step: 0 }, { maxEntries: 3 });
  assert.equal(h.canUndo(), false);
  assert.equal(h.canRedo(), false);
  assert.equal(h.push({ step: 0 }), false);
  assert.equal(h.push({ step: 1 }), true);
  assert.equal(h.push({ step: 2 }), true);
  assert.equal(h.canUndo(), true);
  assert.deepEqual(h.undo(), { step: 1 });
  assert.equal(h.canRedo(), true);
  assert.deepEqual(h.redo(), { step: 2 });
  assert.deepEqual(h.undo(), { step: 1 });
  assert.equal(h.push({ step: 3 }), true);
  assert.equal(h.canRedo(), false);
  assert.equal(h.push({ step: 4 }), true);
  assert.equal(h.size(), 3);
  assert.deepEqual(h.undo(), { step: 3 });
  assert.deepEqual(h.undo(), { step: 1 });
  assert.equal(h.undo(), null);
  h.reset({ step: 9 });
  assert.equal(h.canUndo(), false);
  assert.equal(h.canRedo(), false);
  assert.equal(h.size(), 1);

  const initialProject = project.createDefaultProject();
  const projectHistory = history.createHistory({ project: { ...initialProject, format: project.FORMAT }, selected: 'T-AB', selectedSubsegmentId: null });
  const modifiedProject = structuredClone(initialProject);
  modifiedProject.segments[0] = network.withDiameter(modifiedProject.segments[0], 12.7);
  assert.equal(projectHistory.push({ project: { ...modifiedProject, format: project.FORMAT }, selected: 'T-AB', selectedSubsegmentId: null }), true);
  const undone = projectHistory.undo();
  assert.ok(undone);
  const restored = project.normalizeProject({ ...undone.project, format: project.FORMAT });
  assert.equal(restored.segments[0].diameter, 9.525);
});

test('el módulo PDF genera una lámina A2 vectorial nativa cuando no se inyecta rasterizador', async () => {
  const input = project.createDefaultProject();
  const diaLabel = mm => project.diaOptions.find(([, value]) => value === Number(mm))?.[0] || '?';
  const svg = sheetSvg.exportIsoSvg(input, diaLabel);
  const blob = await pdfExport.createPdfFromSvgs([svg]);
  assert.equal(blob.type, 'application/pdf');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.ok(bytes.byteLength > 3000 && bytes.byteLength < 100000, `tamaño inesperado: ${bytes.byteLength}`);
  const binary = Array.from(bytes, value => String.fromCharCode(value)).join('');
  assert.ok(binary.startsWith('%PDF-1.4'));
  assert.match(binary, /\/Count 1/);
  assert.match(binary, /\/Helvetica\b/);
  assert.match(binary, /\/Helvetica-Bold\b/);
  assert.match(binary, /\/WinAnsiEncoding\b/);
  assert.doesNotMatch(binary, /\/Subtype \/Image/);
  assert.match(binary, /\bre\b/);
  assert.match(binary, /\bm\b[\s\S]*\bl\b/);
  assert.match(binary, /\bBT\b[\s\S]*\bTj\b[\s\S]*\bET\b/);
  assert.match(binary, /PLANTA ESQUEM/);
  assert.match(binary, /ISOM/);
  assert.match(binary, /T-AB/);
  assert.match(binary, /POTENCIA INSTALADA/);
  const xrefOffset = Number(binary.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.equal(binary.slice(xrefOffset, xrefOffset + 5), 'xref\n');
  assert.ok(binary.includes('0000000000 65535 f'));
});

test('inserta una tee intermedia y conecta un nuevo ramal al derivar desde un tramo con extremo ocupado', () => {
  const input = project.createDefaultProject();
  const split = network.splitSegmentForBranch(input.segments, 'T-AB', { dir: '-Z', length: 2 });
  assert.equal(split.midNode, 'G');
  assert.equal(split.firstPart.id, 'T-AG');
  assert.equal(split.firstPart.length, 4.63);
  assert.equal(split.secondPart.id, 'T-GB');
  assert.equal(split.secondPart.length, 4.62);
  assert.equal(split.secondPart.from, 'T-AG');
  assert.equal(split.branch.id, 'T-GH');
  assert.equal(split.branch.from, 'T-AG');
  assert.equal(split.branch.length, 2);
  assert.equal(split.branch.dir, '-Z');

  assert.equal(split.segments.find(s => s.id === 'T-BC').from, 'T-GB');
  assert.equal(split.segments.find(s => s.id === 'T-BD').from, 'T-GB');
  assert.doesNotThrow(() => network.validateNetwork(split.segments));

  const updated = { ...input, format: project.FORMAT, segments: split.segments };
  const sim = hydraulics.simulate(updated);
  assert.ok(sim.worst > 0);
  const fit = fittings.summarize(updated);
  assert.equal(fit.totals.tees, 4);
  const roundTrip = project.normalizeProject(JSON.parse(project.exportProject(updated)));
  assert.equal(roundTrip.segments.length, 7);

  const tiny = [network.withRoute(input.segments[0], [{ id: 'P1', length: 0.01, dir: '+X' }])];
  assert.throws(() => network.splitSegmentForBranch(tiny, 'T-AB', { dir: '+Z', length: 2 }), /demasiado corto/);
});

test('createBlankProject y biblioteca local guardan y recuperan múltiples proyectos por separado', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };

  const blank = project.createBlankProject('Casa Norte');
  assert.equal(blank.name, 'Casa Norte');
  assert.deepEqual(blank.segments, []);
  assert.equal(blank.sourceAssembly.cylinderCount, 2);
  const normBlank = project.normalizeProject({ ...blank, format: project.FORMAT });
  assert.equal(normBlank.segments.length, 0);

  const demo = project.createDefaultProject();
  demo.name = 'Edificio Sur';
  demo.sheet.address = 'Av. Central 450';

  const savedA = draft.saveProjectEntry(blank, { storage, now: '2026-11-28T10:00:00.000Z' });
  const savedB = draft.saveProjectEntry(demo, { storage, now: '2026-11-28T11:00:00.000Z' });
  assert.notEqual(savedA.id, savedB.id);

  const list = draft.listProjects(storage);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, savedB.id);
  assert.equal(list[0].name, 'Edificio Sur');
  assert.equal(list[0].segmentCount, 5);
  assert.equal(list[1].id, savedA.id);
  assert.equal(list[1].name, 'Casa Norte');
  assert.equal(list[1].segmentCount, 0);

  const updatedBlank = project.createBlankProject('Casa Norte');
  updatedBlank.segments.push({
    id: 'T-AB', startNode: 'A', endNode: 'B', from: 'ROOT',
    length: 4, subsegments: [{ id: 'P1', length: 4, dir: '+X' }],
    accessories: [], endAccessories: { shutoff: false, diameterTransition: null, teeType: null },
    diameter: 12.7, dir: '+X', material: 'cobre', elbows: 0, tees: 0, valves: 1,
    device: 'Cocina', applianceConnected: true, deviceType: 'cocina', powerKw: 12
  });
  draft.saveProjectEntry(updatedBlank, { id: savedA.id, storage, now: '2026-11-28T12:00:00.000Z' });

  const reloadedA = draft.loadSavedProject(savedA.id, storage);
  const reloadedB = draft.loadSavedProject(savedB.id, storage);
  assert.equal(reloadedA.project.segments.length, 1);
  assert.equal(reloadedA.project.segments[0].powerKw, 12);
  assert.equal(reloadedB.project.segments.length, 5);

  draft.setActiveProjectId(savedA.id, storage);
  assert.equal(draft.getActiveProjectId(storage), savedA.id);
  assert.equal(draft.deleteProjectEntry(savedA.id, storage), true);
  assert.equal(draft.getActiveProjectId(storage), null);
  assert.equal(draft.listProjects(storage).length, 1);
});

test('deviceRotation persiste en 4 direcciones y migra proyectos previos sin orientación', () => {
  assert.equal(project.normalizeDeviceRotation(undefined), 0);
  assert.equal(project.normalizeDeviceRotation(-90), 270);
  assert.equal(project.normalizeDeviceRotation(450), 90);
  assert.equal(project.normalizeDeviceRotation(180), 180);

  const legacy = project.createDefaultProject();
  for (const s of legacy.segments) delete s.deviceRotation;
  const migrated = project.normalizeProject({ ...legacy, format: project.FORMAT });
  assert.ok(migrated.segments.every(s => s.deviceRotation === 0));

  migrated.segments.find(s => s.id === 'T-BC').deviceRotation = 90;
  migrated.segments.find(s => s.id === 'T-BD').deviceRotation = 270;
  const roundTrip = project.normalizeProject(JSON.parse(project.exportProject(migrated)));
  assert.equal(roundTrip.segments.find(s => s.id === 'T-BC').deviceRotation, 90);
  assert.equal(roundTrip.segments.find(s => s.id === 'T-BD').deviceRotation, 270);
});

test('hacer clic sobre un artefacto notifica kind appliance y la vista incluye la barra de rotación', async () => {
  const html = await read('index.html');
  assert.match(html, /id="applianceRotateBar"/);

  const data = project.createBlankProject('Prueba Calefón');
  data.segments.push({
    id: 'T-AB', startNode: 'A', endNode: 'B', from: 'ROOT',
    length: 4, subsegments: [{ id: 'P1', length: 4, dir: '+X' }],
    accessories: [], endAccessories: { shutoff: false, diameterTransition: null, teeType: null },
    diameter: 12.7, dir: '+X', material: 'cobre', elbows: 0, tees: 0, valves: 0,
    device: 'Calefón', applianceConnected: true, deviceType: 'calefon', deviceRotation: 90, powerKw: 20
  });

  const events = new Map();
  let stemScreenPoint = null;
  let lastMoveTo = null;
  const context = { measureText: t => ({ width: String(t).length * 6 }), roundRect() {} };
  for (const m of ['arc','beginPath','clearRect','closePath','ellipse','fill','fillRect','fillText','lineTo','moveTo','rect','restore','save','setLineDash','setTransform','stroke']) {
    context[m] = (...args) => {
      if (m === 'moveTo') lastMoveTo = { x: args[0], y: args[1] };
      if (m === 'lineTo') context._lastLineEnd = { x: args[0], y: args[1] };
      if (m === 'stroke' && context.strokeStyle === '#eab308' && lastMoveTo && context._lastLineEnd) {
        stemScreenPoint = { x: context._lastLineEnd.x, y: context._lastLineEnd.y - 12 };
      }
    };
  }
  const canvas = {
    width: 0, height: 0,
    getBoundingClientRect: () => ({ width: 640, height: 420, left: 0, top: 0 }),
    getContext: () => context,
    addEventListener(name, handler) { events.set(name, handler); },
    setPointerCapture() {}
  };
  const elements = new Map([['scene', canvas], ['toggleSourceCylinders', {}], ['toggleModelLabels', {}], ['resetCamera', {}], ['zoomIn', {}], ['zoomOut', {}]]);
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  globalThis.document = { getElementById: id => elements.get(id) };
  globalThis.window = { devicePixelRatio: 1 };
  const selectedCalls = [];
  let bgClicks = 0;
  try {
    const scene = createScene({
      getProject: () => data,
      getSimulation: () => hydraulics.simulate(data),
      getSelected: () => 'T-AB',
      getSelectedSubsegment: () => null,
      getPage: () => 'modelo',
      onSelect: (id, sub, kind) => selectedCalls.push([id, sub, kind]),
      onBackgroundClick: () => { bgClicks++; },
      pressureStatus: hydraulics.pressureStatus,
      applianceName: project.applianceName,
      diaLabel: mm => project.diaOptions.find(([, v]) => v === Number(mm))?.[0] || '?'
    });
    scene.drawScene();
    assert.ok(stemScreenPoint, 'el calefón debe proyectar su vástago sobre el extremo del ramal');
    events.get('pointerdown')({ pointerId: 1, clientX: stemScreenPoint.x, clientY: stemScreenPoint.y });
    events.get('pointerup')({ pointerId: 1, clientX: stemScreenPoint.x, clientY: stemScreenPoint.y, pointerType: 'mouse' });
    assert.deepEqual(selectedCalls.at(-1), ['T-AB', null, 'appliance']);
    events.get('pointerdown')({ pointerId: 2, clientX: 5, clientY: 5 });
    events.get('pointerup')({ pointerId: 2, clientX: 5, clientY: 5, pointerType: 'mouse' });
    assert.equal(bgClicks, 1);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});
