import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),fittings=require('../src/model/fittings.cjs'),fittingCatalog=require('../src/model/fitting-catalog.cjs'),network=require('../src/model/network.cjs'),source=require('../src/model/source-assembly.cjs'),project=require('../src/model/project.cjs');
function segment(start,end,from,diameter,parts){
  return network.withRoute({id:'T-'+start+end,startNode:start,endNode:end,from,diameter,material:'cobre',valves:0,accessories:[],endAccessories:{shutoff:false,diameterTransition:null,teeType:null},applianceConnected:false,powerKw:0},parts);
}
test('cuenta cambios de dirección internos y entre tramos, agrupados por diámetro',()=>{
  const input={sourceAssembly:source.createDefault(0),segments:[
    segment('A','B','ROOT',19.05,[{length:1,dir:'+X'},{length:1,dir:'+X'},{length:1,dir:'+Y'}]),
    segment('B','C','T-AB',12.7,[{length:1,dir:'+Y'}]),
    segment('C','D','T-BC',25.4,[{length:1,dir:'+Z'}])
  ]};
  input.segments[1].endAccessories={shutoff:true,diameterTransition:{type:'reduction',fromDiameter:12.7,toDiameter:9.525}};
  const result=fittings.summarize(input);
  assert.deepEqual(result.totals,{elbows:2,shutoffs:1,terminals:1,tees:0});
  assert.deepEqual(result.byDiameter,[{diameter:12.7,elbows:0,shutoffs:1,terminals:1,tees:0},{diameter:19.05,elbows:1,shutoffs:0,terminals:0,tees:0},{diameter:25.4,elbows:1,shutoffs:0,terminals:0,tees:0}]);
});
test('no confunde una derivación en tee con un codo',()=>{
  const input={sourceAssembly:source.createDefault(0),segments:[segment('A','B','ROOT',12.7,[{length:2,dir:'+X'}]),segment('B','C','T-AB',12.7,[{length:2,dir:'+X'}]),segment('B','D','T-AB',12.7,[{length:2,dir:'+Z'}])]};
  assert.equal(fittings.summarize(input).totals.elbows,0);
  input.segments.pop();input.segments[0].applianceConnected=true;input.segments[1]=segment('B','C','T-AB',12.7,[{length:2,dir:'+Z'}]);
  assert.equal(fittings.summarize(input).totals.elbows,0);
});
test('incluye la llave del conjunto y llaves heredadas con un terminal So/He por llave',()=>{
  const input=project.createDefaultProject(),result=fittings.summarize(input);
  assert.equal(result.totals.shutoffs,5);
  assert.equal(result.totals.terminals,5);
  assert.equal(result.byDiameter.find(row=>row.diameter===9.525).shutoffs,2);
  assert.equal(result.byDiameter.find(row=>row.diameter===12.7).terminals,3);
});
test('cuenta tees So/So/So elegidas por diámetro de entrada',()=>{
  const input={sourceAssembly:source.createDefault(0),segments:[segment('A','B','ROOT',50.8,[{length:2,dir:'+X'}])]};
  input.segments[0].endAccessories.teeType='tee-2-1-2';
  const result=fittings.summarize(input);
  assert.equal(result.totals.tees,1);
  assert.equal(result.byDiameter.find(row=>row.diameter===50.8).tees,1);
  input.segments[0].diameter=19.05;
  input.segments[0].endAccessories.teeType='tee-3-4-1-2-3-4';
  const threeQuarter=fittings.summarize(input);
  assert.equal(threeQuarter.byDiameter.find(row=>row.diameter===19.05).tees,1);
});
test('al cambiar diámetro mantiene la salida de la transición y ajusta su tipo sin mutar el original',()=>{
  const initial=segment('A','B','ROOT',12.7,[{length:2,dir:'+X'}]);
  initial.endAccessories={shutoff:true,diameterTransition:{type:'expansion',fromDiameter:12.7,toDiameter:19.05}};
  const enlarged=network.withDiameter(initial,25.4);
  assert.deepEqual(enlarged.endAccessories,{shutoff:true,diameterTransition:{type:'reduction',fromDiameter:25.4,toDiameter:19.05}});
  assert.equal(initial.endAccessories.diameterTransition.type,'expansion');
  assert.equal(network.withDiameter(initial,19.05).endAccessories.diameterTransition,null);
});
test('el catálogo de tees cubre todos los diámetros nominales e infiere tees iguales o reducidas',()=>{
  for(const [,mm] of project.diaOptions){
    assert.ok(fittingCatalog.teeTypesForDiameter(mm).length>=2,'deben existir variantes para Ø '+mm);
  }
  assert.equal(fittingCatalog.inferTeeType(25.4,[25.4,25.4]).id,'tee-1-1-1');
  assert.equal(fittingCatalog.inferTeeType(25.4,[25.4,19.05]).id,'tee-1-3-4-1');
  assert.equal(fittingCatalog.inferTeeType(76.2,[50.8]).id,'tee-3-2-3');
});
test('unifica derivaciones automáticas y tees manuales sin duplicar en el resumen',()=>{
  const input={sourceAssembly:source.createDefault(0),segments:[
    segment('A','B','ROOT',12.7,[{length:2,dir:'+X'}]),
    segment('B','C','T-AB',12.7,[{length:2,dir:'+X'}]),
    segment('B','D','T-AB',9.525,[{length:2,dir:'+Z'}])
  ]};
  const autoSummary=fittings.summarize(input);
  assert.equal(autoSummary.totals.elbows,0);
  assert.equal(autoSummary.totals.tees,1);
  assert.deepEqual(autoSummary.byTeeType,[{id:'tee-1-2-3-8-1-2',label:'Tee So/So/So · 1/2" / 3/8" / 1/2"',diameter:12.7,count:1,autoCount:1,manualCount:0}]);

  input.segments[0].endAccessories.teeType='tee-1-2-1-2-1-2';
  const manualSummary=fittings.summarize(input);
  assert.equal(manualSummary.totals.tees,1);
  assert.deepEqual(manualSummary.byTeeType,[{id:'tee-1-2-1-2-1-2',label:'Tee So/So/So · 1/2" / 1/2" / 1/2"',diameter:12.7,count:1,autoCount:0,manualCount:1}]);
});
test('el proyecto por defecto resume las 3 tees topológicas con su especificación',()=>{
  const summary=fittings.summarize(project.createDefaultProject());
  assert.equal(summary.totals.tees,3);
  assert.equal(summary.byDiameter.find(row=>row.diameter===9.525).tees,2);
  assert.equal(summary.byDiameter.find(row=>row.diameter===12.7).tees,1);
  assert.deepEqual(summary.byTeeType.map(item=>[item.id,item.count]),[
    ['tee-3-8-1-2-3-8',2],
    ['tee-1-2-1-2-1-2',1]
  ]);
});
