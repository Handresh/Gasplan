(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const api=factory(node?require('./network.cjs'):root.GasPlan3D.network,node?require('./source-assembly.cjs'):root.GasPlan3D.sourceAssembly);
  if(node)module.exports=api;else root.GasPlan3D.fittings=api;
})(globalThis,function(network,sourceAssembly){
  'use strict';
  function summarize(project){
    const segments=project.segments||[],graph=network.validateNetwork(segments),rows=new Map(),joints=new Map(),teeBreakdown=new Map();
    const root=segments.find(segment=>segment.from==='ROOT'),sourceDiameter=root?.diameter;
    const keyOf=point=>point.map(value=>value.toFixed(6)).join('|');
    const applianceJunctions=new Set(segments.filter(segment=>segment.applianceConnected&&network.countDepartures(segments,segment.endNode)>0).map(segment=>keyOf(graph.pos[segment.endNode])));
    const row=diameter=>{if(!rows.has(diameter))rows.set(diameter,{diameter,elbows:0,shutoffs:0,terminals:0,tees:0});return rows.get(diameter)};
    function addLeg(leg,diameter,main){
      if(!Number.isFinite(diameter))return;
      for(const [atStart,point,other] of [[true,leg.start,leg.end],[false,leg.end,leg.start]]){
        const key=keyOf(point),vector=other.map((value,index)=>value-point[index]),length=Math.hypot(...vector)||1;
        if(!joints.has(key))joints.set(key,[]);
        joints.get(key).push({direction:vector.map(value=>value/length),diameter,atStart,main});
      }
    }
    for(const segment of segments){
      for(const leg of graph.routes[segment.id])addLeg(leg,segment.diameter,true);
      const valves=Math.max(0,Math.round(Number(segment.valves)||0))+(segment.accessories||[]).filter(item=>item.type==='shutoff').length+Number(!!segment.endAccessories?.shutoff);
      if(valves){row(segment.diameter).shutoffs+=valves;row(segment.diameter).terminals+=valves}
      const resolvedTee=network.resolveNodeTee(segments,segment);
      if(resolvedTee){
        const {tee,source}=resolvedTee;
        row(tee.ports[0]).tees++;
        if(!teeBreakdown.has(tee.id)){
          teeBreakdown.set(tee.id,{id:tee.id,label:tee.label,diameter:tee.ports[0],count:0,autoCount:0,manualCount:0});
        }
        const entry=teeBreakdown.get(tee.id);
        entry.count++;
        if(source==='manual')entry.manualCount++;
        else entry.autoCount++;
      }
    }
    const supply=sourceAssembly.layout(project.sourceAssembly);
    if(supply.regulators.length&&Number.isFinite(sourceDiameter)){
      for(const leg of [...supply.outlet.legs,...supply.collector,...supply.regulators.flatMap(item=>item.route)])addLeg(leg,sourceDiameter,false);
      if(supply.outlet.shutoff){row(sourceDiameter).shutoffs++;row(sourceDiameter).terminals++}
    }
    for(const [key,edges] of joints){
      if(edges.length!==2||applianceJunctions.has(key))continue;
      const dot=edges[0].direction.reduce((sum,value,index)=>sum+value*edges[1].direction[index],0);
      if(Math.abs(dot+1)<1e-6)continue;
      const downstream=edges.find(edge=>edge.main&&edge.atStart)||edges[0];
      row(downstream.diameter).elbows++;
    }
    const byDiameter=[...rows.values()].sort((a,b)=>a.diameter-b.diameter);
    const byTeeType=[...teeBreakdown.values()].sort((a,b)=>a.diameter-b.diameter||a.label.localeCompare(b.label,'es'));
    const totals=byDiameter.reduce((sum,item)=>({elbows:sum.elbows+item.elbows,shutoffs:sum.shutoffs+item.shutoffs,terminals:sum.terminals+item.terminals,tees:sum.tees+item.tees}),{elbows:0,shutoffs:0,terminals:0,tees:0});
    return {byDiameter,byTeeType,totals,sourceDiameter:supply.regulators.length?sourceDiameter:null};
  }
  return {summarize};
});
