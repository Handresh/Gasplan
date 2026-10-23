(function (root, factory) {
  const network = typeof module === 'object' && module.exports
    ? require('./network.cjs')
    : root.GasPlan3D.network;
  const api = factory(network);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.project = api;
  }
})(globalThis, function (network) {
  'use strict';

  const FORMAT = 'GasPlan3D-demo';
  const VERSION = 3;
  const diaOptions = [['3/8',9.525],['1/2',12.7],['3/4',19.05],['1',25.4],['2',50.8],['3',76.2]];
  const diameters = diaOptions.map(option => option[1]);
  const applianceTypes = [['calefon','Calefón'],['cocina','Cocina'],['calefactor','Calefactor'],['secadora','Secadora'],['horno','Horno'],['caldera','Caldera'],['banomaria','Baño maría'],['anafre','Anafre'],['otro','Otro artefacto']];
  const applianceName = type => applianceTypes.find(option => option[0] === type)?.[1] || 'Artefacto';
  const inferApplianceType = name => {
    const value = String(name || '').toLowerCase();
    if (value.includes('calef') && !value.includes('factor')) return 'calefon';
    if (value.includes('cocina')) return 'cocina';
    if (value.includes('calefactor')) return 'calefactor';
    if (value.includes('secadora')) return 'secadora';
    if (value.includes('horno')) return 'horno';
    if (value.includes('caldera')) return 'caldera';
    if (['baño maría','bano maria','baño maria','banomaria'].some(match => value.includes(match))) return 'banomaria';
    return value.includes('anafre') ? 'anafre' : 'otro';
  };

  const createDefaultProject = () => ({
    name:'Instalación demostrativa',
    sheet:{address:'',owner:'',installer:'',license:'',code:'GP-ISO-001'},
    gas:'GLP', supplyKpa:2.8, limitPa:150,
    vent:{name:'Cocina',length:4.5,width:3.4,height:2.4,power:24,high:120,low:220,refHigh:150,refLow:150},
    segments:[
      {id:'T-AB',startNode:'A',endNode:'B',from:'ROOT',length:8,diameter:9.525,dir:'+X',material:'cobre',elbows:2,tees:1,valves:1,device:'Distribuidor',applianceConnected:false,deviceType:'otro',powerKw:0},
      {id:'T-BC',startNode:'B',endNode:'C',from:'T-AB',length:5,diameter:9.525,dir:'+X',material:'cobre',elbows:2,tees:0,valves:1,device:'Calefón',applianceConnected:true,deviceType:'calefon',powerKw:20},
      {id:'T-BD',startNode:'B',endNode:'D',from:'T-AB',length:4,diameter:12.7,dir:'+Z',material:'cobre',elbows:3,tees:0,valves:1,device:'Cocina',applianceConnected:true,deviceType:'cocina',powerKw:14},
      {id:'T-CE',startNode:'C',endNode:'E',from:'T-BC',length:4,diameter:12.7,dir:'+Z',material:'cobre',elbows:1,tees:0,valves:1,device:'Calefactor',applianceConnected:true,deviceType:'calefactor',powerKw:10},
      {id:'T-DF',startNode:'D',endNode:'F',from:'T-BD',length:2,diameter:12.7,dir:'+Y',material:'cobre',elbows:1,tees:0,valves:1,device:'Secadora',applianceConnected:true,deviceType:'secadora',powerKw:6}
    ]
  });

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  function finiteField(source, key, fallback, min, max) {
    const raw = source[key] ?? fallback;
    const value = Number(raw);
    if (!Number.isFinite(value)) throw Error('El campo ' + key + ' debe ser numérico');
    return clamp(value, min, max);
  }

  function migrateLegacySegments(segments) {
    const idMap = new Map(segments.map(segment => [segment.id, segment]));
    const connected = new Map([['ROOT',{node:'A',id:'ROOT'}]]);
    const remaining = new Set(idMap.keys());
    let nodeIndex = 1;
    while (remaining.size) {
      let progressed = false;
      for (const [oldId, segment] of idMap) {
        if (!remaining.has(oldId) || !connected.has(segment.from)) continue;
        const parent = connected.get(segment.from);
        const end = network.nodeName(nodeIndex++);
        segment.startNode = parent.node;
        segment.endNode = end;
        segment.id = network.segmentId(parent.node, end);
        segment.from = parent.id;
        connected.set(oldId,{node:end,id:segment.id});
        remaining.delete(oldId);
        progressed = true;
      }
      if (!progressed) throw Error('La red anterior tiene un ciclo o un vínculo inexistente');
    }
    return segments;
  }

  function normalizeProject(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('El archivo no contiene un proyecto JSON válido');
    if (input.format !== FORMAT || !Array.isArray(input.segments) || input.segments.length > 200) throw Error('Formato no reconocido o más de 200 tramos');
    const defaults = createDefaultProject();
    const seen = new Set();
    const segments = input.segments.map(source => {
      if (!source || typeof source !== 'object' || Array.isArray(source)) throw Error('Tramo inválido');
      if (typeof source.id !== 'string' || !source.id || seen.has(source.id)) throw Error('Identificador de tramo inválido o repetido');
      seen.add(source.id);
      if (!network.directions[source.dir] || typeof source.length !== 'number' || !Number.isFinite(source.length) || typeof source.diameter !== 'number' || !Number.isFinite(source.diameter)) throw Error('Tramos inválidos: revisa dirección, longitud y diámetro');
      return {...source};
    });

    if (!segments.every(segment => segment.startNode && segment.endNode)) migrateLegacySegments(segments);

    const gas = input.gas === 'GN' ? 'GN' : 'GLP';
    const pci = gas === 'GN' ? 9.5 : 25.3;
    const normalizedSegments = segments.map(segment => {
      const oldDemand = finiteField(segment, 'demand', 0, 0, 500);
      const numericDiameter = Number(segment.diameter);
      const diameter = Math.abs(numericDiameter - 15.875) < .001
        ? diameters[0]
        : (diameters.find(option => option >= numericDiameter - .001) ?? diameters.at(-1));
      const applianceConnected = typeof segment.applianceConnected === 'boolean' ? segment.applianceConnected : oldDemand > 0;
      const device = String(segment.device || '').slice(0,40);
      const powerKw = finiteField(segment, 'powerKw', oldDemand * pci, 0, 5000);
      const material = ['cobre','acero','multicapa'].includes(segment.material) ? segment.material : 'cobre';
      return {
        id:segment.id, startNode:segment.startNode, endNode:segment.endNode, from:segment.from,
        length:segment.length, diameter, dir:segment.dir, material,
        elbows:Math.round(finiteField(segment,'elbows',0,0,30)),
        tees:Math.round(finiteField(segment,'tees',0,0,30)),
        valves:Math.round(finiteField(segment,'valves',0,0,30)),
        device, applianceConnected,
        deviceType:applianceTypes.some(option => option[0] === segment.deviceType) ? segment.deviceType : inferApplianceType(device),
        powerKw
      };
    });
    network.validateNetwork(normalizedSegments);

    const sourceVent = input.vent && typeof input.vent === 'object' && !Array.isArray(input.vent) ? input.vent : defaults.vent;
    const vent = {
      name:String(sourceVent.name ?? defaults.vent.name).slice(0,60),
      length:finiteField(sourceVent,'length',defaults.vent.length,0,1e7),
      width:finiteField(sourceVent,'width',defaults.vent.width,0,1e7),
      height:finiteField(sourceVent,'height',defaults.vent.height,0,1e7),
      power:finiteField(sourceVent,'power',defaults.vent.power,0,5000),
      high:finiteField(sourceVent,'high',defaults.vent.high,0,1e7),
      low:finiteField(sourceVent,'low',defaults.vent.low,0,1e7),
      refHigh:finiteField(sourceVent,'refHigh',defaults.vent.refHigh,0,1e7),
      refLow:finiteField(sourceVent,'refLow',defaults.vent.refLow,0,1e7)
    };
    const sourceSheet = input.sheet && typeof input.sheet === 'object' && !Array.isArray(input.sheet) ? input.sheet : {};
    const sheet = {
      address:String(sourceSheet.address ?? '').slice(0,95),
      owner:String(sourceSheet.owner ?? '').slice(0,75),
      installer:String(sourceSheet.installer ?? '').slice(0,75),
      license:String(sourceSheet.license ?? '').slice(0,45),
      code:String(sourceSheet.code ?? defaults.sheet.code).slice(0,40)
    };

    return {
      format:FORMAT, version:VERSION,
      name:String(input.name ?? defaults.name).slice(0,80),
      sheet, gas,
      supplyKpa:finiteField(input,'supplyKpa',defaults.supplyKpa,.1,500),
      limitPa:finiteField(input,'limitPa',defaults.limitPa,1,20000),
      vent, segments:normalizedSegments
    };
  }

  function exportProject(project) {
    const normalized = normalizeProject({...project,format:FORMAT});
    return JSON.stringify(normalized, null, 2);
  }

  return {FORMAT, VERSION, diaOptions, applianceTypes, applianceName, inferApplianceType, createDefaultProject, normalizeProject, exportProject};
});
