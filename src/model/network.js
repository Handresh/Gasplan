(function (root, factory) {
  const fittingCatalog = typeof module === 'object' && module.exports
    ? require('./fitting-catalog.cjs')
    : root.GasPlan3D.fittingCatalog;
  const api = factory(fittingCatalog);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.network = api;
  }
})(globalThis, function (fittingCatalog) {
  'use strict';

  const directions = {'+X':[1,0,0],'-X':[-1,0,0],'+Z':[0,0,1],'-Z':[0,0,-1],'+Y':[0,1,0],'-Y':[0,-1,0]};
  const MAX_SUBSEGMENTS = 100;
  const MIN_SUBSEGMENT_LENGTH = 0.01;
  const nodeName = i => {
    let result = '';
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result;
    return result;
  };
  const isNode = value => /^[A-Z]+$/.test(String(value || ''));
  const segmentId = (start, end) => 'T-' + start + end;
  const segmentForNode = (segments, node) => segments.find(segment => segment.endNode === node) || null;
  const countDepartures = (segments, node) => segments.filter(segment => segment.startNode === node).length;
  const teeCount = (segments, node) => {
    const outlets = countDepartures(segments, node);
    const hasAppliance = !!segmentForNode(segments, node)?.applianceConnected;
    return outlets + Number(hasAppliance) >= 2 ? 1 : 0;
  };
  function resolveNodeTee(segments, segment) {
    const manual = segment?.endAccessories?.teeType == null ? null : fittingCatalog.teeType(segment.endAccessories.teeType);
    if (manual) return { tee: manual, source: 'manual' };
    if (!segment || teeCount(segments, segment.endNode) <= 0) return null;
    const branchDiameters = segments.filter(item => item.startNode === segment.endNode).map(item => Number(item.diameter));
    const tee = fittingCatalog.inferTeeType(segment.diameter, branchDiameters);
    return tee ? { tee, source: 'auto' } : null;
  }
  const subsegmentsOf = segment => Array.isArray(segment?.subsegments) && segment.subsegments.length
    ? segment.subsegments
    : [{length:segment?.length,dir:segment?.dir}];
  const routeLength = segment => subsegmentsOf(segment).reduce((sum,part) => sum + Number(part.length || 0),0);
  const routeBendCount = segment => {
    const parts = subsegmentsOf(segment);
    return parts.slice(1).reduce((count,part,index) => count + Number(part.dir !== parts[index].dir),0);
  };
  const nextSubsegmentId = parts => {
    const used = new Set(parts.map(part => part?.id).filter(id => typeof id === 'string'));
    for (let index=1;index<=MAX_SUBSEGMENTS;index++) if (!used.has('P'+index)) return 'P'+index;
    throw Error('No quedan identificadores disponibles para subtramos');
  };
  const withRoute = (segment, parts) => {
    const explicitIds = parts.map(part => part?.id).filter(id => id != null);
    if (explicitIds.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) || new Set(explicitIds).size !== explicitIds.length) {
      throw Error('Identificador de subtramo inválido o repetido');
    }
    const occupiedIds = [...explicitIds], subsegments = parts.map(part => {
      const id = part.id || nextSubsegmentId(occupiedIds.map(value => ({id:value})));
      occupiedIds.push(id);
      return {id,length:Number(part.length),dir:part.dir};
    });
    const elbows = routeBendCount({subsegments});
    return {...segment,subsegments,length:subsegments.reduce((sum,part) => sum + part.length,0),dir:subsegments.at(-1)?.dir || segment.dir,elbows};
  };
  function withDiameter(segment,diameter){
    const current=segment.endAccessories||{shutoff:false,diameterTransition:null},transition=current.diameterTransition;
    const diameterTransition=transition&&Math.abs(transition.toDiameter-diameter)>.001
      ?{...transition,fromDiameter:diameter,type:transition.toDiameter<diameter?'reduction':'expansion'}:null;
    return {...segment,diameter,endAccessories:{...current,diameterTransition}};
  }
  function createAccessorySlot(segment, accessories=[]) {
    let parts = subsegmentsOf(segment).map(part => ({...part})), placed = accessories.map(item => ({...item}));
    for (let attempt=0;attempt<MAX_SUBSEGMENTS;attempt++) {
      const occupied = new Set(placed.map(item => item.afterSubsegmentId));
      const available = parts.slice(0,-1).find(part => !occupied.has(part.id));
      if (available) return {route:withRoute(segment,parts),accessories:placed,afterSubsegmentId:available.id};
      const lastPlacedIndex = Math.max(-1,...placed.map(item => parts.findIndex(part => part.id === item.afterSubsegmentId)));
      const splitable = parts.map((part,index) => ({part,index})).filter(item => item.part.length >= 2*MIN_SUBSEGMENT_LENGTH);
      const downstream = splitable.filter(item => item.index > lastPlacedIndex);
      const candidate = (downstream.length ? downstream : splitable).sort((a,b) => b.part.length - a.part.length)[0];
      if (!candidate || parts.length >= MAX_SUBSEGMENTS) throw Error('No hay longitud suficiente para crear otro punto entre subtramos');
      const {part,index} = candidate, firstLength = part.length / 2, secondLength = part.length - firstLength, newId = nextSubsegmentId(parts);
      parts.splice(index,1,{...part,length:firstLength},{id:newId,length:secondLength,dir:part.dir});
      placed = placed.map(item => item.afterSubsegmentId === part.id ? {...item,afterSubsegmentId:newId} : item);
    }
    throw Error('No se pudo crear un punto de instalación entre subtramos');
  }
  function sampleRoute(legs, fraction=.5) {
    if (!Array.isArray(legs) || !legs.length) return null;
    const total = legs.reduce((sum,leg) => sum + leg.length,0);
    let remaining = Math.max(0,Math.min(1,fraction))*total;
    for (const leg of legs) {
      if (remaining <= leg.length || leg === legs.at(-1)) {
        const t = leg.length ? Math.min(1,remaining/leg.length) : 0;
        return {point:leg.start.map((value,index) => value+(leg.end[index]-value)*t),start:leg.start,end:leg.end,dir:leg.dir,index:leg.index};
      }
      remaining -= leg.length;
    }
    return null;
  }
  function routeAccessorySample(segment, legs, afterSubsegmentId) {
    const parts = subsegmentsOf(segment), index = parts.findIndex(part => part.id === afterSubsegmentId);
    if (index < 0 || index >= parts.length - 1 || !legs?.[index] || !legs?.[index+1]) return null;
    const leg = legs[index], distance = legs.slice(0,index+1).reduce((sum,item) => sum + item.length,0);
    return {point:leg.end,start:leg.start,end:leg.end,nextStart:legs[index+1].start,nextEnd:legs[index+1].end,dir:leg.dir,index,fraction:distance/routeLength(segment)};
  }
  function routeStartSample(legs) {
    const leg=legs?.[0];
    return leg?{point:leg.start,start:leg.start,end:leg.end,dir:leg.dir,index:0,fraction:0}:null;
  }
  function routeEndSample(legs, inset=.18) {
    const leg=legs?.at(-1);
    if(!leg)return null;
    const direction=directions[leg.dir]||[1,0,0],distance=Math.min(Math.max(0,Number(inset)||0),leg.length*.45);
    const point=leg.end.map((value,axis)=>value-direction[axis]*distance);
    return {point,start:leg.start,end:leg.end,dir:leg.dir,index:leg.index,fraction:1};
  }
  const vectorPoint = (point, direction, length) => point.map((value, index) => value + directions[direction][index] * length);
  const close3 = (a, b, epsilon = 1e-6) => Math.max(...a.map((value, index) => Math.abs(value - b[index]))) < epsilon;
  const within = (value, a, b, epsilon = 1e-6) => value >= Math.min(a, b) - epsilon && value <= Math.max(a, b) + epsilon;

  function topology(segments) {
    const positions = {A:[0,0,0]}, edges = {}, paths = {}, routes = {}, allLegs = [], processed = new Set();
    function travel(node) {
      for (const segment of segments.filter(item => item.startNode === node)) {
        if (processed.has(segment.id)) throw Error('La red contiene un ciclo');
        processed.add(segment.id);
        const start = positions[node];
        if (!start) throw Error('Conexión desconectada: ' + segment.id);
        if (positions[segment.endNode]) throw Error('Un nodo tiene varias conexiones de entrada');
        let cursor = start;
        const parts = subsegmentsOf(segment), points = [start], legs = [];
        parts.forEach((part,index) => {
          const end = vectorPoint(cursor,part.dir,part.length);
          const leg = {
            start:cursor,end,dir:part.dir,length:Number(part.length),index,subsegmentId:part.id||'P'+(index+1),segment,
            startKey:index===0?'node:'+segment.startNode:'bend:'+segment.id+':'+(index-1),
            endKey:index===parts.length-1?'node:'+segment.endNode:'bend:'+segment.id+':'+index
          };
          legs.push(leg);allLegs.push(leg);points.push(end);cursor=end;
        });
        positions[segment.endNode] = cursor;
        paths[segment.id] = points;
        routes[segment.id] = legs;
        edges[segment.id] = {start, end:cursor, segment, legs};
        travel(segment.endNode);
      }
    }
    travel('A');
    if (processed.size !== segments.length) throw Error('Hay tramos desconectados del nodo A');
    return {pos:positions, edges, paths, routes, legs:allLegs};
  }

  function jointKey(edge, point) {
    if (close3(point,edge.start)) return edge.startKey;
    if (close3(point,edge.end)) return edge.endKey;
    return null;
  }

  function collision(a, b) {
    const epsilon = 1e-6;
    const axisA = directions[a.dir].findIndex(value => value !== 0);
    const axisB = directions[b.dir].findIndex(value => value !== 0);
    const {start:pa, end:qa} = a, {start:pb, end:qb} = b;
    if (axisA === axisB) {
      if ([0,1,2].some(index => index !== axisA && Math.abs(pa[index] - pb[index]) > epsilon)) return false;
      const low = Math.max(Math.min(pa[axisA], qa[axisA]), Math.min(pb[axisA], qb[axisA]));
      const high = Math.min(Math.max(pa[axisA], qa[axisA]), Math.max(pb[axisA], qb[axisA]));
      if (high - low > epsilon) return true;
      if (high < low - epsilon) return false;
      const point = [...pa];point[axisA] = low;
      return !(jointKey(a,point) && jointKey(a,point) === jointKey(b,point));
    }
    const fixedAxis = [0,1,2].find(index => index !== axisA && index !== axisB);
    if (Math.abs(pa[fixedAxis] - pb[fixedAxis]) > epsilon) return false;
    if (!within(pb[axisA], pa[axisA], qa[axisA]) || !within(pa[axisB], pb[axisB], qb[axisB])) return false;
    const point = [0,0,0];
    point[axisA] = pb[axisA]; point[axisB] = pa[axisB]; point[fixedAxis] = pa[fixedAxis];
    const keyA = jointKey(a,point), keyB = jointKey(b,point);
    return !(keyA && keyA === keyB);
  }

  function clearance(a, b) {
    const axisA = directions[a.dir].findIndex(value => value !== 0);
    const axisB = directions[b.dir].findIndex(value => value !== 0);
    const gap = (value, low, high) => Math.max(0, Math.min(low, high) - value, value - Math.max(low, high));
    const {start:a0, end:a1} = a, {start:b0, end:b1} = b;
    if (axisA === axisB) {
      let squared = 0;
      for (let index = 0; index < 3; index++) {
        const delta = index === axisA
          ? Math.max(0, Math.max(Math.min(a0[index],a1[index]),Math.min(b0[index],b1[index])) - Math.min(Math.max(a0[index],a1[index]),Math.max(b0[index],b1[index])))
          : a0[index] - b0[index];
        squared += delta * delta;
      }
      return Math.sqrt(squared);
    }
    const fixedAxis = [0,1,2].find(index => index !== axisA && index !== axisB);
    return Math.hypot(gap(b0[axisA], a0[axisA], a1[axisA]), gap(a0[axisB], b0[axisB], b1[axisB]), a0[fixedAxis] - b0[fixedAxis]);
  }

  function validateNetwork(segments) {
    if (!Array.isArray(segments)) throw Error('La lista de tramos no es válida');
    if (segments.length > 200) throw Error('La demo admite hasta 200 tramos');
    const ids = new Set(), endNodes = new Set();
    for (const segment of segments) {
      const parts = subsegmentsOf(segment);
      const validParts = parts.length > 0 && parts.length <= MAX_SUBSEGMENTS && parts.every(part => part && directions[part.dir] && Number.isFinite(part.length) && part.length >= MIN_SUBSEGMENT_LENGTH && part.length <= 200);
      const totalLength = routeLength(segment);
      if (!segment || !isNode(segment.startNode) || !isNode(segment.endNode) || segment.startNode === segment.endNode || !validParts || !(totalLength > 0 && totalLength <= 200) || !Number.isFinite(segment.length) || Math.abs(segment.length-totalLength)>1e-6 || segment.dir !== parts.at(-1).dir) {
        throw Error('Datos de nodo, dirección o longitud inválidos');
      }
      const accessories = segment.accessories ?? [];
      if (!Array.isArray(accessories)) throw Error('Los accesorios del tramo deben ser una lista');
      if (accessories.length && !(segment.startNode === 'A' && segment.from === 'ROOT')) throw Error('Regulador, llave de paso y tee de prueba solo pueden instalarse en el tramo inicial');
      const accessoryTypes = new Set(), accessoryPositions = new Set();
      for (const accessory of accessories) {
        if (!accessory || !['regulator','shutoff','testTee'].includes(accessory.type) || accessoryTypes.has(accessory.type)) throw Error('Accesorio inválido o repetido en el tramo inicial');
        if (accessory.type === 'regulator') {
          if (accessory.position !== 'start' || accessory.afterSubsegmentId != null) throw Error('El regulador debe ir al inicio del tramo');
          accessoryTypes.add(accessory.type);
          continue;
        }
        const partIndex = parts.findIndex(part => part.id === accessory.afterSubsegmentId);
        if (partIndex < 0 || partIndex >= parts.length - 1) throw Error('La ubicación del accesorio debe estar entre dos subtramos existentes');
        if (accessoryPositions.has(accessory.afterSubsegmentId)) throw Error('Cada accesorio debe ocupar un punto distinto entre subtramos');
        accessoryTypes.add(accessory.type); accessoryPositions.add(accessory.afterSubsegmentId);
      }
      const endAccessories=segment.endAccessories??{};
      if(!endAccessories||typeof endAccessories!=='object'||Array.isArray(endAccessories)
        ||(endAccessories.shutoff!=null&&typeof endAccessories.shutoff!=='boolean'))throw Error('Accesorios del extremo de tramo inválidos');
      const tee=endAccessories.teeType==null?null:fittingCatalog.teeType(endAccessories.teeType);
      if(endAccessories.teeType!=null&&!tee)throw Error('Tipo de tee del extremo no válido');
      if(tee&&Math.abs(tee.ports[0]-Number(segment.diameter))>.001)throw Error('El diámetro de paso de la tee debe coincidir con el diámetro del tramo');
      const transition=endAccessories.diameterTransition;
      if(transition!=null){
        const from=Number(transition.fromDiameter),to=Number(transition.toDiameter),diameter=Number(segment.diameter);
        if(!transition||typeof transition!=='object'||!['reduction','expansion'].includes(transition.type)
          ||!Number.isFinite(diameter)||!Number.isFinite(from)||!Number.isFinite(to)||Math.abs(from-diameter)>.001||to<=0
          ||(transition.type==='reduction'&&to>=from)||(transition.type==='expansion'&&to<=from)){
          throw Error('La transición del extremo debe indicar diámetros válidos y coherentes con el tramo');
        }
      }
      if (segment.id !== segmentId(segment.startNode, segment.endNode) || ids.has(segment.id) || endNodes.has(segment.endNode) || segment.endNode === 'A') {
        throw Error('Hay tramos o nodos repetidos');
      }
      ids.add(segment.id); endNodes.add(segment.endNode);
    }
    if (countDepartures(segments, 'A') > 1) throw Error('El nodo de alimentación A solo admite un tramo de salida');
    for (const segment of segments) {
      if (countDepartures(segments, segment.endNode) > 2) throw Error('El nodo ' + segment.endNode + ' admite como máximo una tee de tres vías');
      if (countDepartures(segments, segment.endNode) === 2 && segment.applianceConnected) throw Error('El nodo ' + segment.endNode + ' tiene tres salidas incluyendo el artefacto. Divide la conexión en dos tees');
      const incoming = segmentForNode(segments, segment.startNode);
      if (segment.startNode === 'A') {
        if (segment.from !== 'ROOT') throw Error('Origen raíz no válido');
      } else if (!incoming || incoming.id !== segment.from) {
        throw Error('Los tramos deben vincularse al nodo final del tramo de origen');
      }
    }
    const graph = topology(segments), edges = graph.legs;
    for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
      if (collision(edges[i], edges[j])) {
        const a=edges[i].segment.id,b=edges[j].segment.id;
        throw Error(a===b?'El recorrido de '+a+' se cruza o solapa consigo mismo. Cambia dirección o longitud.':'Cruce o solapamiento entre '+a+' y '+b+'. Cambia dirección o longitud.');
      }
      const a = edges[i].segment, b = edges[j].segment;
      const sharesNode = [a.startNode,a.endNode].some(node => node === b.startNode || node === b.endNode);
      const radiusSum = (Number(a.diameter) + Number(b.diameter)) / 2000;
      if (!sharesNode && clearance(edges[i], edges[j]) + 1e-6 < radiusSum) throw Error('Separación insuficiente entre ' + a.id + ' y ' + b.id + ' (diámetros ilustrativos).');
    }
    return graph;
  }

  function suggestedNode(segments) {
    const used = new Set(['A', ...segments.flatMap(segment => [segment.startNode, segment.endNode])]);
    for (let index = 1; index < 300; index++) if (!used.has(nodeName(index))) return nodeName(index);
    throw Error('No quedan identificadores disponibles');
  }

  function splitSegmentForBranch(segments, targetId, branchOptions = {}) {
    const targetIndex = segments.findIndex(segment => segment.id === targetId);
    if (targetIndex < 0) throw Error('No se encontró el tramo seleccionado para derivar');
    const target = segments[targetIndex];
    const parts = subsegmentsOf(target);
    const totalLength = routeLength(target);
    if (totalLength < 2 * MIN_SUBSEGMENT_LENGTH - 1e-9) {
      throw Error('El tramo es demasiado corto (mínimo 0,02 m) para insertar una derivación intermedia');
    }

    const targetHalf = totalLength / 2;
    const firstParts = [];
    const secondParts = [];
    let accumulated = 0;
    let splitDone = false;
    let splitDir = parts[0].dir;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const len = Number(part.length);
      if (splitDone) {
        secondParts.push({ length: len, dir: part.dir });
        continue;
      }
      const nextAcc = accumulated + len;
      if (nextAcc < targetHalf - 1e-6 && i < parts.length - 1) {
        firstParts.push({ length: len, dir: part.dir });
        accumulated = nextAcc;
        continue;
      }
      if (Math.abs(nextAcc - targetHalf) <= 1e-6 && i < parts.length - 1) {
        firstParts.push({ length: len, dir: part.dir });
        splitDir = part.dir;
        splitDone = true;
        accumulated = nextAcc;
        continue;
      }
      if (len >= 2 * MIN_SUBSEGMENT_LENGTH - 1e-9) {
        let lenA = Math.round((targetHalf - accumulated) * 100) / 100;
        lenA = Math.max(MIN_SUBSEGMENT_LENGTH, Math.min(len - MIN_SUBSEGMENT_LENGTH, lenA));
        let lenB = Math.round((len - lenA) * 1e6) / 1e6;
        if (lenB < MIN_SUBSEGMENT_LENGTH) {
          lenB = MIN_SUBSEGMENT_LENGTH;
          lenA = Math.round((len - lenB) * 1e6) / 1e6;
        }
        firstParts.push({ length: lenA, dir: part.dir });
        secondParts.push({ length: lenB, dir: part.dir });
        splitDir = part.dir;
        splitDone = true;
      } else if (firstParts.length > 0) {
        secondParts.push({ length: len, dir: part.dir });
        splitDir = part.dir;
        splitDone = true;
      } else {
        firstParts.push({ length: len, dir: part.dir });
        splitDir = part.dir;
        splitDone = true;
      }
      accumulated = nextAcc;
    }

    if (!firstParts.length || !secondParts.length) {
      throw Error('No se pudo dividir el recorrido de ' + target.id);
    }

    const midNode = suggestedNode(segments);
    const branchEndNode = suggestedNode([...segments, { startNode: midNode, endNode: midNode }]);
    const firstId = segmentId(target.startNode, midNode);
    const secondId = segmentId(midNode, target.endNode);
    const branchId = segmentId(midNode, branchEndNode);

    const firstPart = withRoute({
      id: firstId,
      startNode: target.startNode,
      endNode: midNode,
      from: target.from,
      diameter: Number(target.diameter),
      material: target.material || 'cobre',
      accessories: (target.startNode === 'A' && target.from === 'ROOT')
        ? (target.accessories || []).filter(item => item?.type === 'regulator' && item?.position === 'start').map(item => ({ ...item }))
        : [],
      endAccessories: { shutoff: false, diameterTransition: null, teeType: null },
      tees: 1,
      valves: 0,
      device: 'Derivación',
      applianceConnected: false,
      deviceType: 'otro',
      powerKw: 0
    }, firstParts);

    const targetEnd = target.endAccessories || {};
    const secondPart = withRoute({
      ...target,
      id: secondId,
      startNode: midNode,
      endNode: target.endNode,
      from: firstId,
      accessories: [],
      endAccessories: {
        shutoff: !!targetEnd.shutoff,
        diameterTransition: targetEnd.diameterTransition ? { ...targetEnd.diameterTransition } : null,
        teeType: targetEnd.teeType ?? null
      }
    }, secondParts);

    const branchDir = branchOptions.dir || (directions[splitDir][0] !== 0 ? '+Z' : '+X');
    const branchLength = Number(branchOptions.length) > 0 ? Number(branchOptions.length) : 2;
    const branch = withRoute({
      id: branchId,
      startNode: midNode,
      endNode: branchEndNode,
      from: firstId,
      diameter: Number(branchOptions.diameter ?? target.diameter),
      material: branchOptions.material || target.material || 'cobre',
      accessories: [],
      endAccessories: { shutoff: false, diameterTransition: null, teeType: null },
      tees: 0,
      valves: 0,
      device: '',
      applianceConnected: false,
      deviceType: 'otro',
      powerKw: 0
    }, [{ length: branchLength, dir: branchDir }]);

    const nextSegments = [];
    for (const item of segments) {
      if (item.id === target.id) {
        nextSegments.push(firstPart, secondPart);
      } else if (item.from === target.id) {
        nextSegments.push({ ...item, from: secondId });
      } else {
        nextSegments.push(item);
      }
    }
    nextSegments.push(branch);

    return { segments: nextSegments, firstPart, secondPart, branch, midNode, splitDir };
  }

  function diameterConflicts(segments) {
    const byId = new Map(segments.map(segment => [segment.id, segment]));
    return segments.flatMap(branch => {
      const parent = byId.get(branch.from);
      const transition = parent?.endAccessories?.diameterTransition;
      if (!transition || Math.abs(transition.toDiameter - branch.diameter) <= .001) return [];
      return [{
        parentId:parent.id,
        branchId:branch.id,
        key:JSON.stringify([parent.id, branch.id, transition.toDiameter, branch.diameter]),
        message:'La salida de la transición en ' + parent.id + ' debe coincidir con el diámetro de ' + branch.id
      }];
    });
  }

  function validateDiameterConnections(segments, previousSegments = []) {
    const previous = new Set(diameterConflicts(previousSegments).map(conflict => conflict.key));
    const conflict = diameterConflicts(segments).find(item => !previous.has(item.key));
    if (conflict) throw Error(conflict.message);
  }

  return {directions, MAX_SUBSEGMENTS, MIN_SUBSEGMENT_LENGTH, nodeName, segmentId, segmentForNode, countDepartures, teeCount, resolveNodeTee, subsegmentsOf, routeLength, routeBendCount, nextSubsegmentId, withRoute, withDiameter, createAccessorySlot, sampleRoute, routeAccessorySample, routeStartSample, routeEndSample, validateNetwork, validateDiameterConnections, diameterConflicts, collision, suggestedNode, splitSegmentForBranch};
});
