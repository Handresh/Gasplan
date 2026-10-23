(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.network = api;
  }
})(globalThis, function () {
  'use strict';

  const directions = {'+X':[1,0,0],'-X':[-1,0,0],'+Z':[0,0,1],'-Z':[0,0,-1],'+Y':[0,1,0],'-Y':[0,-1,0]};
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
  const vectorPoint = (point, direction, length) => point.map((value, index) => value + directions[direction][index] * length);
  const close3 = (a, b, epsilon = 1e-6) => Math.max(...a.map((value, index) => Math.abs(value - b[index]))) < epsilon;
  const within = (value, a, b, epsilon = 1e-6) => value >= Math.min(a, b) - epsilon && value <= Math.max(a, b) + epsilon;

  function topology(segments) {
    const positions = {A:[0,0,0]}, edges = {}, processed = new Set();
    function travel(node) {
      for (const segment of segments.filter(item => item.startNode === node)) {
        if (processed.has(segment.id)) throw Error('La red contiene un ciclo');
        processed.add(segment.id);
        const start = positions[node];
        if (!start) throw Error('Conexión desconectada: ' + segment.id);
        if (positions[segment.endNode]) throw Error('Un nodo tiene varias conexiones de entrada');
        positions[segment.endNode] = vectorPoint(start, segment.dir, segment.length);
        edges[segment.id] = {start, end:positions[segment.endNode], segment};
        travel(segment.endNode);
      }
    }
    travel('A');
    if (processed.size !== segments.length) throw Error('Hay tramos desconectados del nodo A');
    return {pos:positions, edges};
  }

  function collision(a, b) {
    const epsilon = 1e-6;
    const axisA = directions[a.segment.dir].findIndex(value => value !== 0);
    const axisB = directions[b.segment.dir].findIndex(value => value !== 0);
    const {start:pa, end:qa} = a, {start:pb, end:qb} = b;
    if (axisA === axisB) {
      if ([0,1,2].some(index => index !== axisA && Math.abs(pa[index] - pb[index]) > epsilon)) return false;
      const low = Math.max(Math.min(pa[axisA], qa[axisA]), Math.min(pb[axisA], qb[axisA]));
      const high = Math.min(Math.max(pa[axisA], qa[axisA]), Math.max(pb[axisA], qb[axisA]));
      if (high - low > epsilon) return true;
      if (high < low - epsilon) return false;
      const pointsA = [['startNode',pa],['endNode',qa]], pointsB = [['startNode',pb],['endNode',qb]];
      return !pointsA.some(([keyA, pointA]) => pointsB.some(([keyB, pointB]) => close3(pointA, pointB) && a.segment[keyA] === b.segment[keyB]));
    }
    const fixedAxis = [0,1,2].find(index => index !== axisA && index !== axisB);
    if (Math.abs(pa[fixedAxis] - pb[fixedAxis]) > epsilon) return false;
    if (!within(pb[axisA], pa[axisA], qa[axisA]) || !within(pa[axisB], pb[axisB], qb[axisB])) return false;
    const point = [0,0,0];
    point[axisA] = pb[axisA]; point[axisB] = pa[axisB]; point[fixedAxis] = pa[fixedAxis];
    const nodeA = close3(point, pa) ? a.segment.startNode : close3(point, qa) ? a.segment.endNode : null;
    const nodeB = close3(point, pb) ? b.segment.startNode : close3(point, qb) ? b.segment.endNode : null;
    return !(nodeA && nodeB && nodeA === nodeB);
  }

  function clearance(a, b) {
    const axisA = directions[a.segment.dir].findIndex(value => value !== 0);
    const axisB = directions[b.segment.dir].findIndex(value => value !== 0);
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
      if (!segment || !isNode(segment.startNode) || !isNode(segment.endNode) || segment.startNode === segment.endNode || !directions[segment.dir] || !(segment.length > 0 && segment.length <= 200)) {
        throw Error('Datos de nodo, dirección o longitud inválidos');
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
    const graph = topology(segments), edges = Object.values(graph.edges);
    for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
      if (collision(edges[i], edges[j])) throw Error('Cruce o solapamiento entre ' + edges[i].segment.id + ' y ' + edges[j].segment.id + '. Cambia dirección o longitud.');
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

  return {directions, nodeName, segmentId, segmentForNode, countDepartures, teeCount, validateNetwork, suggestedNode};
});
