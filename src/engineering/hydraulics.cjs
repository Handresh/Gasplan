(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const network = isNode ? require('../model/network.cjs') : root.GasPlan3D.network;
  const pipeCatalog = isNode ? require('./pipe-catalog.cjs') : root.GasPlan3D.pipeCatalog;
  const api = factory(network, pipeCatalog);
  if (isNode) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.hydraulics = api;
  }
})(globalThis, function (network, pipeCatalog) {
  'use strict';

  // Parámetros del modo demostración heredado (conservados para compatibilidad).
  const gasProperties = gas => gas === 'GN' ? { rho: .76, mu: 1.1e-5 } : { rho: 2.0, mu: 8.5e-6 };
  const roughness = { cobre: 1.5e-6, acero: 1.5e-4, multicapa: 1.5e-6 };
  const diameters = [9.525, 12.7, 19.05, 25.4, 50.8, 76.2];

  // Referencias para modo ingeniería (Renouard + D.S. 66 / D.S. 20; requiere validar valores del distribuidor).
  const RENOUARD_GAS_REF = {
    GLP: { relativeDensity: 1.52, pcsKwhM3: 26.8 },
    GN: { relativeDensity: 0.62, pcsKwhM3: 10.6 }
  };
  const ATMOSPHERIC_KPA = 101.325;
  const RENOUARD_LOW_PRESSURE_LIMIT_KPA = 5;
  const RENOUARD_LINEAR_K = 23200;
  const RENOUARD_QUADRATIC_K = 48.6;

  const bounded = (value, min, max, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  };

  function resolveEngineering(project) {
    const source = project?.engineering || {};
    const method = source.method === 'renouard' ? 'renouard' : 'demo';
    const gas = project?.gas === 'GN' ? 'GN' : 'GLP';
    const ref = RENOUARD_GAS_REF[gas];
    const supplyKpa = bounded(project?.supplyKpa, 0.1, 500, 2.8);
    const customDensity = source.gasDensity == null || source.gasDensity === '' ? null : bounded(source.gasDensity, 0.3, 3.5, ref.relativeDensity);
    const customPcs = source.gasPcsKwhM3 == null || source.gasPcsKwhM3 === '' ? null : bounded(source.gasPcsKwhM3, 3, 50, ref.pcsKwhM3);
    const simultaneity = method === 'renouard' ? bounded(source.simultaneity, 0.1, 1, 1) : 1;
    const fittingFactor = method === 'renouard' ? bounded(source.fittingFactor, 1, 2, 1.2) : 1;
    const maxVelocityMs = bounded(source.maxVelocityMs, 1, 40, 20);
    const relativeDensity = customDensity ?? ref.relativeDensity;
    const pcsKwhM3 = method === 'renouard' ? (customPcs ?? ref.pcsKwhM3) : (gas === 'GN' ? 9.5 : 25.3);
    const regime = method === 'renouard'
      ? (supplyKpa <= RENOUARD_LOW_PRESSURE_LIMIT_KPA ? 'linear' : 'quadratic')
      : 'darcy';
    return {
      method,
      simultaneity,
      fittingFactor,
      maxVelocityMs,
      relativeDensity,
      pcsKwhM3,
      regime,
      customDensity: customDensity !== null,
      customPcs: customPcs !== null
    };
  }

  const lowerHeatingValue = (gas, project = null) => {
    if (project?.engineering?.method === 'renouard') {
      return resolveEngineering({ ...project, gas }).pcsKwhM3;
    }
    return gas === 'GN' ? 9.5 : 25.3;
  };

  const demandForAppliance = (segment, gas, project = null) => segment.applianceConnected
    ? bounded(segment.powerKw, 0, 5000, 0) / lowerHeatingValue(gas, project)
    : 0;

  const pressureStatus = (loss, limit) => {
    const value = Number(loss), threshold = Number(limit);
    if (!Number.isFinite(value) || !Number.isFinite(threshold) || threshold <= 0 || value > threshold) return 'red';
    return value >= threshold * .65 ? 'orange' : 'yellow';
  };

  function simulate(project, overrides = {}) {
    const segments = project.segments;
    const eng = resolveEngineering(project);
    const byId = Object.fromEntries(segments.map(segment => [segment.id, segment]));
    const children = { ROOT: [] };
    for (const segment of segments) {
      (children[segment.from] ??= []).push(segment.id);
      if (!children[segment.id]) children[segment.id] = [];
    }
    const gas = gasProperties(project.gas), rawFlows = {}, applianceCounts = {}, graph = network.validateNetwork(segments);
    const points = { ROOT: [0, 0, 0] }, output = {}, visiting = new Set();

    function flow(id) {
      if (rawFlows[id] !== undefined) return rawFlows[id];
      if (visiting.has(id)) return 0;
      visiting.add(id);
      const segment = byId[id];
      let total = segment ? demandForAppliance(segment, project.gas, project) : 0;
      let appliances = segment && segment.applianceConnected && Number(segment.powerKw) > 0 ? 1 : 0;
      for (const child of children[id] || []) {
        total += flow(child);
        appliances += applianceCounts[child] || 0;
      }
      visiting.delete(id);
      applianceCounts[id] = appliances;
      return rawFlows[id] = total;
    }
    for (const segment of segments) flow(segment.id);

    function visit(id, upstreamLoss) {
      const segment = byId[id];
      if (!segment) return;
      const start = graph.pos[segment.startNode], end = graph.pos[segment.endNode];
      const length = bounded(network.routeLength(segment), network.MIN_SUBSEGMENT_LENGTH, 200, 1);
      points[id] = end;
      const routeElbows = network.routeBendCount(segment);
      const explicitShutoffs = (segment.accessories || []).filter(accessory => accessory.type === 'shutoff').length + Number(!!segment.endAccessories?.shutoff);
      const sourceShutoff = segment.startNode === 'A' && (project.sourceAssembly?.regulators?.length || 0) > 0 && !!project.sourceAssembly?.outlet?.shutoff;
      const valveCount = bounded(segment.valves, 0, 30, 0) + explicitShutoffs + Number(sourceShutoff);

      const nominalDiameter = overrides[id] ?? segment.diameter;
      const innerMm = bounded(pipeCatalog.innerDiameterMm(nominalDiameter, segment.material, eng.method), 2, 150, 12);
      const diameter = innerMm / 1000;
      const area = Math.PI * diameter * diameter / 4;

      const rawFlow = rawFlows[id] || 0;
      const downstreamAppliances = applianceCounts[id] || 0;
      const designFlow = eng.method === 'renouard' && downstreamAppliances >= 2
        ? rawFlow * eng.simultaneity
        : rawFlow;

      let velocity = 0, reynolds = 0, friction = 0, localized = 0, loss = 0, equivalentLength = length;

      if (eng.method === 'renouard') {
        equivalentLength = length * eng.fittingFactor;
        const inletGaugeKpa = Math.max(0, project.supplyKpa - upstreamLoss / 1000);
        const p1AbsBar = (ATMOSPHERIC_KPA + inletGaugeKpa) / 100;
        const pressureFactor = Math.max(1, p1AbsBar / (ATMOSPHERIC_KPA / 100));
        velocity = (designFlow / 3600) / (area * pressureFactor);
        reynolds = gas.rho * pressureFactor * velocity * diameter / gas.mu;

        if (designFlow > 0) {
          if (eng.regime === 'linear') {
            const lossMbar = RENOUARD_LINEAR_K * eng.relativeDensity * equivalentLength * Math.pow(designFlow, 1.82) * Math.pow(innerMm, -4.82);
            loss = lossMbar * 100;
          } else {
            const deltaP2 = RENOUARD_QUADRATIC_K * eng.relativeDensity * equivalentLength * Math.pow(designFlow, 1.82) * Math.pow(innerMm, -4.82);
            const p2AbsBar = Math.sqrt(Math.max(0, p1AbsBar * p1AbsBar - deltaP2));
            loss = (p1AbsBar - p2AbsBar) * 1e5;
          }
          friction = loss / eng.fittingFactor;
          localized = loss - friction;
        }
      } else {
        const volumetricFlow = designFlow / 3600;
        velocity = volumetricFlow / area;
        reynolds = gas.rho * velocity * diameter / gas.mu;
        const localCoefficient = routeElbows * .9
          + network.teeCount(segments, segment.endNode) * 1.8
          + valveCount * .25;
        const frictionFactor = reynolds > 0
          ? (reynolds < 2300
            ? 64 / reynolds
            : Math.pow(-1.8 * Math.log10(Math.pow((roughness[segment.material] || 1.5e-6) / diameter / 3.7, 1.11) + 6.9 / reynolds), -2))
          : 0;
        friction = frictionFactor * (length / diameter) * gas.rho * velocity * velocity / 2;
        localized = localCoefficient * gas.rho * velocity * velocity / 2;
        loss = friction + localized;
      }

      const exceedsVelocityLimit = eng.method === 'renouard' && velocity > eng.maxVelocityMs;
      output[id] = {
        ...segment,
        subsegments: network.subsegmentsOf(segment),
        route: graph.routes[segment.id],
        path: graph.paths[segment.id],
        routeElbows,
        elbows: routeElbows,
        valves: valveCount,
        length,
        equivalentLength,
        innerDiameterMm: innerMm,
        pipeStandard: pipeCatalog.STANDARDS[segment.material] || pipeCatalog.STANDARDS.cobre,
        tees: network.teeCount(segments, segment.endNode),
        demand: demandForAppliance(segment, project.gas, project),
        diameter: nominalDiameter,
        start, end,
        rawFlow,
        flow: designFlow,
        downstreamAppliances,
        velocity,
        exceedsVelocityLimit,
        reynolds,
        loss,
        friction,
        localized,
        cumulative: upstreamLoss + loss,
        pressure: project.supplyKpa * 1000 - upstreamLoss - loss
      };
      for (const child of children[id] || []) visit(child, upstreamLoss + loss);
    }
    for (const id of children.ROOT || []) visit(id, 0);

    const terminals = segments
      .filter(segment => segment.applianceConnected && segment.powerKw > 0)
      .map(segment => output[segment.id]).filter(Boolean)
      .map(terminal => ({
        ...terminal,
        exceedsDropLimit: terminal.cumulative > project.limitPa,
        insufficientPressure: terminal.pressure <= 0
      }));
    const worst = Math.max(0, ...terminals.map(terminal => terminal.cumulative));
    const bad = terminals.filter(terminal => terminal.exceedsDropLimit || terminal.insufficientPressure);
    const velocityAlerts = Object.values(output).filter(segment => segment.exceedsVelocityLimit);
    const rawTotalFlow = (children.ROOT || []).reduce((total, id) => total + (rawFlows[id] || 0), 0);
    const totalFlow = (children.ROOT || []).reduce((total, id) => total + (output[id]?.flow || 0), 0);
    return {
      byId: output,
      terminals,
      worst,
      bad,
      badCount: bad.length,
      velocityAlerts,
      engineering: eng,
      nodes: graph.pos,
      rawTotalFlow,
      totalFlow,
      points
    };
  }

  function modelScore(result, project, eng) {
    const threshold = Math.min(project.limitPa, project.supplyKpa * 1000);
    const pressurePenalty = result.terminals.reduce((sum, terminal) => sum + Math.max(0, terminal.cumulative - threshold), 0);
    const velocityPenalty = eng.method === 'renouard'
      ? result.velocityAlerts.reduce((sum, segment) => sum + Math.max(0, segment.velocity - eng.maxVelocityMs) * 250, 0)
      : 0;
    return pressurePenalty + velocityPenalty + result.worst * .002;
  }

  function withOptimizedDiameters(segments, overrides) {
    return segments.map(segment => overrides[segment.id] == null
      ? segment
      : network.withDiameter(segment, overrides[segment.id]));
  }

  function findOptimization(project) {
    const original = simulate(project), overrides = {}, eng = original.engineering;
    let current = original;
    for (let iteration = 0; iteration < 14 && (current.badCount > 0 || (eng.method === 'renouard' && current.velocityAlerts.length > 0)); iteration++) {
      const before = modelScore(current, project, eng);
      let winner = null;
      for (const segment of project.segments) {
        const oldDiameter = overrides[segment.id] || segment.diameter;
        const next = diameters.find(diameter => diameter > oldDiameter + 1e-7);
        if (!next) continue;
        const segments = withOptimizedDiameters(project.segments, { ...overrides, [segment.id]: next });
        let candidate;
        try {
          network.validateDiameterConnections(segments, project.segments);
          candidate = simulate({ ...project, segments });
        } catch {
          continue;
        }
        const impact = before - modelScore(candidate, project, eng);
        if (impact <= .01) continue;
        const value = impact / (1 + .15 * (next - oldDiameter));
        if (!winner || value > winner.value) winner = { id: segment.id, old: oldDiameter, to: next, value, result: candidate };
      }
      if (!winner) break;
      overrides[winner.id] = winner.to;
      current = winner.result;
    }
    const changes = project.segments
      .filter(segment => overrides[segment.id] != null)
      .map(segment => eng.method === 'renouard'
        ? {
            id: segment.id,
            material: segment.material || 'cobre',
            from: segment.diameter,
            to: overrides[segment.id],
            fromInnerMm: pipeCatalog.innerDiameterMm(segment.diameter, segment.material, eng.method),
            toInnerMm: pipeCatalog.innerDiameterMm(overrides[segment.id], segment.material, eng.method)
          }
        : { id: segment.id, from: segment.diameter, to: overrides[segment.id] });
    return { original, result: current, changes, overrides, improved: original.worst - current.worst };
  }

  function ventilationReference(category, powerKw) {
    const power = Number(powerKw);
    if (!category || category === 'manual' || !Number.isFinite(power) || power < 0) return null;
    const exceeds70Kw = power > 70;
    if (category === 'tipoC') {
      return {
        highCm2: 0,
        lowCm2: 0,
        exceeds70Kw,
        note: 'Artefactos de cámara estanca (Tipo C): toman y evacúan hacia el exterior; no requieren aberturas ambientales en el recinto.'
      };
    }
    if (power === 0) return { highCm2: 0, lowCm2: 0, exceeds70Kw: false, note: 'Ingresa una potencia mayor a 0 kW para calcular la referencia.' };
    let highCm2 = 50, lowCm2 = 50, rule = '';
    if (category === 'tipoA') {
      highCm2 = power <= 25 ? 50 : Math.ceil(power * 2);
      lowCm2 = highCm2;
      rule = 'Solo Tipo A (ej. cocina): 50 cm² hasta 25 kW; la superior puede sustituirse por campana al exterior según D.S. 66.';
    } else if (category === 'tipoAB') {
      highCm2 = power <= 25 ? 50 : Math.ceil(power * 4);
      lowCm2 = highCm2;
      rule = 'Combinado Tipo A + Tipo B: referencia orientativa según potencia total del recinto (D.S. 66, Cap. IX).';
    } else if (category === 'tipoB') {
      highCm2 = power <= 25 ? 100 : Math.ceil(power * 4);
      lowCm2 = highCm2;
      rule = 'Solo Tipo B (tiro natural): mínimo 100 cm² por abertura hasta 25 kW y proporcional sobre 25 kW.';
    } else {
      return null;
    }
    const note = exceeds70Kw
      ? rule + ' Atención: supera 70 kW; aplica régimen especial (Art. 78 D.S. 66, sala de calderas).'
      : rule;
    return { highCm2, lowCm2, exceeds70Kw, note };
  }

  return {
    RENOUARD_GAS_REF,
    resolveEngineering,
    lowerHeatingValue,
    demandForAppliance,
    pressureStatus,
    simulate,
    findOptimization,
    withOptimizedDiameters,
    ventilationReference
  };
});
