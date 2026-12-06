(function (root, factory) {
  const network = typeof module === 'object' && module.exports
    ? require('./network.cjs')
    : root.GasPlan3D.network;
  const api = factory(network);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.sourceAssembly = api;
  }
})(globalThis, function (network) {
  'use strict';

  const MAX_CYLINDERS = 100;
  const MAX_ROUTE_LENGTH = 200;
  const CYLINDER_HEIGHT_M = 1.2;
  const CYLINDER_DIAMETER_M = .38;
  const CYLINDER_PAIR_SPACING_M = .42;
  const CYLINDER_FRONT_OFFSET_M = .45;
  const SIMPLE_BASTON_STEP_M = .10;
  const DEFAULT_REGULATOR_HEIGHT_M = 1.35;
  const regulatorCountForCylinders = count => Math.ceil(Math.max(0, Number(count) || 0) / 2);
  const defaultRoute = (length, dir) => [{id:'P1',length,dir}];

  function normalizeRoute(input, fallback, label) {
    const parts = Array.isArray(input) && input.length ? input : fallback;
    if (!Array.isArray(parts) || !parts.length || parts.length > network.MAX_SUBSEGMENTS
      || parts.some(part => !part || !Number.isFinite(Number(part.length)) || Number(part.length) < network.MIN_SUBSEGMENT_LENGTH
        || Number(part.length) > MAX_ROUTE_LENGTH || !network.directions[part.dir])) {
      throw Error(label + ': revisa la longitud y dirección de sus subtramos');
    }
    return network.withRoute({},parts).subsegments;
  }

  function normalize(input, fallbackCylinderCount = 0) {
    const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    const cylinderCount = Number(source.cylinderCount ?? fallbackCylinderCount);
    if (!Number.isInteger(cylinderCount) || cylinderCount < 0 || cylinderCount > MAX_CYLINDERS) {
      throw Error('La cantidad de cilindros de 45 kg debe ser un entero entre 0 y ' + MAX_CYLINDERS);
    }
    const count = regulatorCountForCylinders(cylinderCount);
    const simplePair = count === 1;
    const inputRegulators = Array.isArray(source.regulators) ? source.regulators : [];
    const regulators = Array.from({length:count},(_,index) => {
      const id = 'R' + (index + 1), raw = inputRegulators.find(item => item?.id === id) || inputRegulators[index] || {};
      const hasCustomRoute = Array.isArray(raw.subsegments);
      const subsegments = simplePair && (!hasCustomRoute || raw.subsegments.length === 0)
        ? []
        : normalizeRoute(raw.subsegments,defaultRoute(.45,'+Y'),'Recorrido del regulador ' + id);
      return {id,cylinderCount:Math.min(2,cylinderCount-index*2),subsegments};
    });
    const sourceCollector = source.collector && typeof source.collector === 'object' ? source.collector : {};
    const inputGaps = Array.isArray(sourceCollector.gaps) ? sourceCollector.gaps : [];
    const gaps = Array.from({length:Math.max(0,count-1)},(_,index) => {
      const id = 'G' + (index + 1), raw = inputGaps.find(item => item?.id === id) || inputGaps[index] || {};
      return {id,fromRegulator:'R'+(index+1),toRegulator:'R'+(index+2),subsegments:normalizeRoute(raw.subsegments,defaultRoute(1.4,'+X'),'Colector entre R'+(index+1)+' y R'+(index+2))};
    });
    const sourceOutlet = source.outlet && typeof source.outlet === 'object' ? source.outlet : {};
    const regulatorHeightM = source.regulatorHeightM === undefined
      ? (simplePair ? DEFAULT_REGULATOR_HEIGHT_M : null)
      : source.regulatorHeightM;
    if (regulatorHeightM !== null && (!Number.isFinite(regulatorHeightM) || regulatorHeightM < 0 || regulatorHeightM > MAX_ROUTE_LENGTH)) {
      throw Error('La altura de referencia del regulador debe estar entre 0 y '+MAX_ROUTE_LENGTH+' m');
    }
    return {
      cylinderCount,
      regulatorHeightM,
      regulators,
      collector:{gaps},
      outlet:{
        subsegments:normalizeRoute(sourceOutlet.subsegments,defaultRoute(simplePair ? SIMPLE_BASTON_STEP_M : 1.5,'+Y'),'Salida común'),
        shutoff:sourceOutlet.shutoff == null ? true : !!sourceOutlet.shutoff,
        testTee:sourceOutlet.testTee == null ? true : !!sourceOutlet.testTee
      }
    };
  }

  const createDefault = (cylinderCount=2) => normalize({cylinderCount},cylinderCount);
  const withCylinderCount = (assembly,cylinderCount) => normalize({...assembly,cylinderCount},cylinderCount);
  function addCylinderPair(assembly){
    const current=normalize(assembly);
    if(current.cylinderCount+2>MAX_CYLINDERS)throw Error('Se alcanzó el máximo de '+MAX_CYLINDERS+' cilindros');
    return withCylinderCount(current,current.cylinderCount+2);
  }
  function removeCylinderPair(assembly){
    const current=normalize(assembly);
    return current.cylinderCount>=2?withCylinderCount(current,current.cylinderCount-2):current;
  }
  const translated = (point,offset) => point.map((value,index) => value+offset[index]);

  function routeFrom(start,parts,ownerId,startKey=ownerId+':start',endKey=ownerId+':end') {
    let cursor=[...start];
    const legs=parts.map((part,index)=>{
      const end=network.directions[part.dir].map((value,axis)=>cursor[axis]+value*part.length);
      const leg={start:cursor,end,dir:part.dir,length:part.length,index,subsegmentId:part.id||'P'+(index+1),ownerId,
        startKey:index===0?startKey:ownerId+':'+(index-1),
        endKey:index===parts.length-1?endKey:ownerId+':'+index};
      cursor=end;
      return leg;
    });
    return {start:[...start],end:cursor,legs};
  }

  function sample(legs,fraction=.5) {
    if (!Array.isArray(legs) || !legs.length) return null;
    const total=legs.reduce((sum,leg)=>sum+leg.length,0);
    let remaining=Math.max(0,Math.min(1,fraction))*total;
    for (const leg of legs) {
      if (remaining<=leg.length || leg===legs.at(-1)) {
        const t=leg.length?Math.min(1,remaining/leg.length):0;
        return {point:leg.start.map((value,index)=>value+(leg.end[index]-value)*t),start:leg.start,end:leg.end,dir:leg.dir,index:leg.index};
      }
      remaining-=leg.length;
    }
    return null;
  }

  function sampleAtDistance(legs, distanceM = SIMPLE_BASTON_STEP_M) {
    if (!Array.isArray(legs) || !legs.length) return null;
    let remaining = Math.max(0, Number(distanceM) || 0);
    for (const leg of legs) {
      if (remaining <= leg.length + 1e-9 || leg === legs.at(-1)) {
        const t = leg.length ? Math.min(1, remaining / leg.length) : 0;
        return {point:leg.start.map((value,index)=>value+(leg.end[index]-value)*t),start:leg.start,end:leg.end,dir:leg.dir,index:leg.index};
      }
      remaining -= leg.length;
    }
    return null;
  }

  function floorLevel(supply) {
    const reference=supply.regulators[0];
    const height=supply.assembly.regulatorHeightM;
    return reference && height!==null ? reference.point[1]-height : 0;
  }

  function layout(input, rootRoute = null) {
    const assembly=normalize(input),outlet=routeFrom([0,0,0],assembly.outlet.subsegments,'OUTLET','node:A','source:center');
    if(!assembly.regulators.length)return {assembly,isSimplePair:false,outlet:{...assembly.outlet,...outlet,shutoffPoint:null,testTeePoint:null},collector:[],regulators:[],points:[],pointsWithoutCylinders:[],root:[0,0,0],collectorCenter:[0,0,0]};
    let rawCursor=[0,0,0],rawAnchors=[rawCursor],rawCollector=[];
    for (const gap of assembly.collector.gaps) {
      const route=routeFrom(rawCursor,gap.subsegments,gap.id,gap.fromRegulator+':anchor',gap.toRegulator+':anchor');
      rawCollector.push(...route.legs);rawCursor=route.end;rawAnchors.push(rawCursor);
    }
    const centerSample=sample(rawCollector,.5),rawCenter=centerSample?.point||rawAnchors[0],offset=outlet.end.map((value,index)=>value-rawCenter[index]);
    const collector=rawCollector.map(leg=>({...leg,start:translated(leg.start,offset),end:translated(leg.end,offset)}));
    const anchors=rawAnchors.map(point=>translated(point,offset));
    const isSimplePair=assembly.regulators.length===1;
    const refFloor=isSimplePair&&assembly.regulatorHeightM!==null ? (anchors[0][1]+(assembly.regulators[0].subsegments.reduce((s,p)=>s+(p.dir==='+Y'?p.length:p.dir==='-Y'?-p.length:0),0))-assembly.regulatorHeightM) : null;
    const regulators=assembly.regulators.map((item,index)=>{
      const route=item.subsegments.length?routeFrom(anchors[index],item.subsegments,item.id,item.id+':anchor'):{start:[...anchors[index]],end:[...anchors[index]],legs:[]};
      const previous=collector.filter(leg=>leg.index>=0&&leg.ownerId==='G'+index).at(-1),next=collector.find(leg=>leg.ownerId==='G'+(index+1));
      const tangent=next?.end.map((value,axis)=>value-next.start[axis])||previous?.end.map((value,axis)=>value-previous.start[axis])||[1,0,0];
      const horizontal=Math.hypot(tangent[0],tangent[2])>.001?[tangent[0],0,tangent[2]]:[1,0,0],unit=horizontal.map(value=>value/(Math.hypot(...horizontal)||1));
      let front=[-unit[2],0,unit[0]];
      if(front[2]<-.001||(Math.abs(front[2])<=.001&&front[0]<0))front=front.map(value=>-value);
      const cylinders=Array.from({length:item.cylinderCount},(_,cylinderIndex)=>{
        const offsetAlong=(cylinderIndex-(item.cylinderCount-1)/2)*CYLINDER_PAIR_SPACING_M,center=route.end.map((value,axis)=>value+unit[axis]*offsetAlong+front[axis]*CYLINDER_FRONT_OFFSET_M);
        center[1]=refFloor!==null ? refFloor + CYLINDER_HEIGHT_M/2 : center[1]-.88;
        return {id:'C'+(index*2+cylinderIndex+1),center,height:CYLINDER_HEIGHT_M,radius:CYLINDER_DIAMETER_M/2};
      });
      return {...item,anchor:anchors[index],route:route.legs,point:route.end,cylinders};
    });
    const firstOutletLeg=outlet.legs[0];
    let shutoffPoint,testTeePoint;
    if(isSimplePair){
      shutoffPoint={point:[0,0,0],start:firstOutletLeg.start,end:firstOutletLeg.end,dir:firstOutletLeg.dir,index:0};
      const rootTotal=Array.isArray(rootRoute)?rootRoute.reduce((sum,leg)=>sum+(Number(leg.length)||0),0):0;
      if(rootTotal>=SIMPLE_BASTON_STEP_M-1e-6){
        const tpSample=sampleAtDistance(rootRoute,SIMPLE_BASTON_STEP_M);
        testTeePoint={...tpSample,onRootSegment:true};
      }else{
        testTeePoint={point:[0,-SIMPLE_BASTON_STEP_M,0],start:[0,0,0],end:[0,-SIMPLE_BASTON_STEP_M,0],dir:'-Y',index:0,onRootSegment:false};
      }
    }else{
      shutoffPoint=sample(outlet.legs,.66);
      testTeePoint=sample(outlet.legs,.28);
    }
    const outletLayout={...assembly.outlet,...outlet,shutoffPoint,testTeePoint};
    const cylinderPoints=regulators.flatMap(regulator=>regulator.cylinders.flatMap(cylinder=>[
      [cylinder.center[0]-cylinder.radius,cylinder.center[1]-cylinder.height/2,cylinder.center[2]-cylinder.radius],
      [cylinder.center[0]+cylinder.radius,cylinder.center[1]+cylinder.height/2,cylinder.center[2]+cylinder.radius]
    ]));
    const extraTestPoints=isSimplePair&&assembly.outlet.testTee&&!testTeePoint.onRootSegment?[testTeePoint.point]:[];
    const pointsWithoutCylinders=[...outlet.legs.flatMap(leg=>[leg.start,leg.end]),...collector.flatMap(leg=>[leg.start,leg.end]),...regulators.flatMap(regulator=>[regulator.anchor,regulator.point,...regulator.route.flatMap(leg=>[leg.start,leg.end])]),...extraTestPoints];
    const points=[...pointsWithoutCylinders,...cylinderPoints];
    return {assembly,isSimplePair,outlet:outletLayout,collector,regulators,points,pointsWithoutCylinders,root:[0,0,0],collectorCenter:outlet.end,collectorCenterLeg:rawCollector.findIndex(leg=>leg.start===centerSample?.start)};
  }

  function geometryConflicts(input, networkLegs = []) {
    const supply=layout(input);
    const atCenter=point=>point.every((value,axis)=>Math.abs(value-supply.collectorCenter[axis])<1e-6);
    let centerKey=supply.regulators.length?'R1:anchor':'source:center';
    const centerLeg=supply.collector[supply.collectorCenterLeg];
    if(centerLeg) centerKey=atCenter(centerLeg.start)?centerLeg.startKey:atCenter(centerLeg.end)?centerLeg.endKey:'source:center';
    const outlet=supply.outlet.legs.map((leg,index,legs)=>index===legs.length-1?{...leg,endKey:centerKey}:leg);
    const collector=supply.collector.flatMap(leg=>leg===centerLeg&&centerKey==='source:center'
      ?[{...leg,end:supply.collectorCenter,endKey:centerKey},{...leg,start:supply.collectorCenter,startKey:centerKey}]
      :[leg]);
    const sourceLegs=[...outlet,...collector,...supply.regulators.flatMap(regulator=>regulator.route)];
    const others=[...sourceLegs,...(supply.regulators.length?networkLegs:[])];
    const label=leg=>leg.segment?.id??(leg.ownerId==='OUTLET'?'salida común':leg.ownerId.startsWith('G')?'colector '+leg.ownerId:'ramal del regulador '+leg.ownerId);
    const legKey=leg=>[leg.segment?.id??leg.ownerId,leg.subsegmentId,leg.dir,leg.length];
    const conflicts=new Map();
    for(let i=0;i<sourceLegs.length;i++)for(let j=i+1;j<others.length;j++){
      const a=sourceLegs[i],b=others[j];
      if(!network.collision(a,b))continue;
      const key=JSON.stringify([legKey(a),legKey(b)].sort());
      conflicts.set(key,{key,message:'Cruce o solapamiento entre '+label(a)+' y '+label(b)+'. Cambia la dirección o longitud.'});
    }
    return [...conflicts.values()];
  }

  function validateGeometry(input, networkLegs, previousInput, previousNetworkLegs) {
    const conflicts=geometryConflicts(input,networkLegs);
    if(!conflicts.length)return;
    const previous=new Set(previousInput?geometryConflicts(previousInput,previousNetworkLegs).map(conflict=>conflict.key):[]);
    const conflict=conflicts.find(item=>!previous.has(item.key));
    if(conflict)throw Error(conflict.message);
  }

  return {MAX_CYLINDERS,MAX_REGULATOR_HEIGHT_M:MAX_ROUTE_LENGTH,CYLINDER_HEIGHT_M,CYLINDER_DIAMETER_M,CYLINDER_PAIR_SPACING_M,CYLINDER_FRONT_OFFSET_M,SIMPLE_BASTON_STEP_M,DEFAULT_REGULATOR_HEIGHT_M,regulatorCountForCylinders,createDefault,normalize,withCylinderCount,addCylinderPair,removeCylinderPair,routeFrom,sample,sampleAtDistance,layout,floorLevel,geometryConflicts,validateGeometry};
});
