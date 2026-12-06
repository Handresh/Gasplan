(function (root, factory) {
  const network = typeof module === 'object' && module.exports
    ? require('./network.cjs')
    : root.GasPlan3D.network;
  const sourceAssembly = typeof module === 'object' && module.exports
    ? require('./source-assembly.cjs')
    : root.GasPlan3D.sourceAssembly;
  const fittingCatalog = typeof module === 'object' && module.exports
    ? require('./fitting-catalog.cjs')
    : root.GasPlan3D.fittingCatalog;
  const api = factory(network,sourceAssembly,fittingCatalog);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.project = api;
  }
})(globalThis, function (network, sourceAssemblyApi, fittingCatalog) {
  'use strict';

  const FORMAT = 'GasPlan3D-demo';
  const VERSION = 10;
  const diaOptions = [['3/8',9.525],['1/2',12.7],['3/4',19.05],['1',25.4],['2',50.8],['3',76.2]];
  const diameters = diaOptions.map(option => option[1]);
  const applianceTypes = [['calefon','Calefón'],['cocina','Cocina'],['calefactor','Calefactor'],['secadora','Secadora'],['horno','Horno'],['caldera','Caldera'],['banomaria','Baño maría'],['anafre','Anafre'],['otro','Otro artefacto']];
  const applianceName = type => applianceTypes.find(option => option[0] === type)?.[1] || 'Artefacto';
  const normalizeDeviceRotation = value => {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return ((((Math.round(n / 90) % 4) + 4) % 4) * 90);
  };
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

  const defaultEngineering = () => ({
    method: 'demo',
    simultaneity: 1,
    fittingFactor: 1.2,
    maxVelocityMs: 20,
    gasDensity: null,
    gasPcsKwhM3: null
  });

  const MAX_VENT_SECTORS = 20;
  function normalizeVentSectors(sourceVent, fallback) {
    const rawList = Array.isArray(sourceVent?.sectors) && sourceVent.sectors.length
      ? sourceVent.sectors
      : [{
          id: 'S1',
          name: 'Sector 1',
          length: sourceVent?.length ?? fallback.length,
          width: sourceVent?.width ?? fallback.width,
          height: sourceVent?.height ?? fallback.height
        }];
    if (rawList.length > MAX_VENT_SECTORS) throw Error('Se admiten hasta ' + MAX_VENT_SECTORS + ' sectores por recinto');
    return rawList.map((sector, index) => {
      if (!sector || typeof sector !== 'object' || Array.isArray(sector)) throw Error('Sector de recinto inválido');
      const id = typeof sector.id === 'string' && sector.id ? sector.id.slice(0, 20) : 'S' + (index + 1);
      const name = String(sector.name ?? ('Sector ' + (index + 1))).slice(0, 40);
      return {
        id,
        name,
        length: finiteField(sector, 'length', fallback.length, 0, 1e7),
        width: finiteField(sector, 'width', fallback.width, 0, 1e7),
        height: finiteField(sector, 'height', fallback.height, 0, 1e7)
      };
    });
  }
  function ventTotals(vent) {
    const fallback = { length: 0, width: 0, height: 0 };
    const list = Array.isArray(vent?.sectors) && vent.sectors.length
      ? vent.sectors
      : [vent || fallback];
    let areaM2 = 0, volumeM3 = 0;
    const sectors = list.map((sector, index) => {
      const length = Math.max(0, Number(sector?.length) || 0);
      const width = Math.max(0, Number(sector?.width) || 0);
      const height = Math.max(0, Number(sector?.height) || 0);
      const sectorArea = length * width;
      const sectorVol = sectorArea * height;
      areaM2 += sectorArea;
      volumeM3 += sectorVol;
      return {
        id: sector?.id || ('S' + (index + 1)),
        name: sector?.name || ('Sector ' + (index + 1)),
        length,
        width,
        height,
        areaM2: sectorArea,
        volumeM3: sectorVol
      };
    });
    return { sectors, count: sectors.length, areaM2, volumeM3 };
  }

  const createDefaultProject = () => ({
    name:'Instalación demostrativa',
    sheet:{address:'',owner:'',installer:'',license:'',code:'GP-ISO-001'},
    gas:'GLP', supplyKpa:2.8, limitPa:150,
    engineering:defaultEngineering(),
    sourceAssembly:sourceAssemblyApi.createDefault(2),
    vent:{name:'Cocina',applianceCategory:'manual',length:4.5,width:3.4,height:2.4,sectors:[{id:'S1',name:'Sector 1',length:4.5,width:3.4,height:2.4}],power:24,high:120,low:220,refHigh:150,refLow:150},
    segments:[
      {id:'T-AB',startNode:'A',endNode:'B',from:'ROOT',length:9.25,subsegments:[{id:'P1',length:1.25,dir:'-Y'},{id:'P2',length:8,dir:'+X'}],accessories:[],endAccessories:{shutoff:false,diameterTransition:null,teeType:null},diameter:9.525,dir:'+X',material:'cobre',elbows:1,tees:1,valves:0,device:'Distribuidor',applianceConnected:false,deviceType:'otro',deviceRotation:0,powerKw:0},
      {id:'T-BC',startNode:'B',endNode:'C',from:'T-AB',length:5,subsegments:[{id:'P1',length:5,dir:'+X'}],accessories:[],endAccessories:{shutoff:false,diameterTransition:null,teeType:null},diameter:9.525,dir:'+X',material:'cobre',elbows:0,tees:0,valves:1,device:'Calefón',applianceConnected:true,deviceType:'calefon',deviceRotation:0,powerKw:20},
      {id:'T-BD',startNode:'B',endNode:'D',from:'T-AB',length:4,subsegments:[{id:'P1',length:4,dir:'+Z'}],accessories:[],endAccessories:{shutoff:false,diameterTransition:null,teeType:null},diameter:12.7,dir:'+Z',material:'cobre',elbows:0,tees:0,valves:1,device:'Cocina',applianceConnected:true,deviceType:'cocina',deviceRotation:0,powerKw:14},
      {id:'T-CE',startNode:'C',endNode:'E',from:'T-BC',length:4,subsegments:[{id:'P1',length:4,dir:'+Z'}],accessories:[],endAccessories:{shutoff:false,diameterTransition:null,teeType:null},diameter:12.7,dir:'+Z',material:'cobre',elbows:0,tees:0,valves:1,device:'Calefactor',applianceConnected:true,deviceType:'calefactor',deviceRotation:0,powerKw:10},
      {id:'T-DF',startNode:'D',endNode:'F',from:'T-BD',length:2,subsegments:[{id:'P1',length:2,dir:'+Y'}],accessories:[],endAccessories:{shutoff:false,diameterTransition:null,teeType:null},diameter:12.7,dir:'+Y',material:'cobre',elbows:0,tees:0,valves:1,device:'Secadora',applianceConnected:true,deviceType:'secadora',deviceRotation:0,powerKw:6}
    ]
  });

  const createBlankProject = (name = 'Nuevo proyecto') => {
    const cleanName = String(name || 'Nuevo proyecto').trim().slice(0, 80) || 'Nuevo proyecto';
    return {
      name:cleanName,
      sheet:{address:'',owner:'',installer:'',license:'',code:'GP-ISO-001'},
      gas:'GLP', supplyKpa:2.8, limitPa:150,
      engineering:defaultEngineering(),
      sourceAssembly:sourceAssemblyApi.createDefault(2),
      vent:{name:'Recinto principal',applianceCategory:'manual',length:3,width:3,height:2.4,sectors:[{id:'S1',name:'Sector 1',length:3,width:3,height:2.4}],power:0,high:0,low:0,refHigh:150,refLow:150},
      segments:[]
    };
  };

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  function finiteField(source, key, fallback, min, max) {
    const raw = source[key] ?? fallback;
    const value = Number(raw);
    if (!Number.isFinite(value)) throw Error('El campo ' + key + ' debe ser numérico');
    return clamp(value, min, max);
  }

  function normalizeEndAccessories(input, diameter) {
    const source=input?.endAccessories??{};
    if(!source||typeof source!=='object'||Array.isArray(source))throw Error('Los accesorios del extremo deben ser un objeto válido');
    if(source.shutoff!=null&&typeof source.shutoff!=='boolean')throw Error('La llave de paso del extremo debe ser Sí o No');
    let diameterTransition=null;
    if(source.diameterTransition!=null){
      const transition=source.diameterTransition,type=transition?.type,to=Number(transition?.toDiameter);
      const target=diameters.find(value=>Math.abs(value-to)<.001);
      if(!transition||typeof transition!=='object'||!['reduction','expansion'].includes(type)||target==null
        ||(type==='reduction'&&target>=diameter)||(type==='expansion'&&target<=diameter)){
        throw Error('Selecciona una reducción o ampliación con un diámetro de salida válido');
      }
      diameterTransition={type,fromDiameter:diameter,toDiameter:target};
    }
    const teeType=source.teeType??null;
    const tee=teeType==null?null:fittingCatalog.teeType(teeType);
    if(teeType!=null&&!tee)throw Error('Selecciona un tipo de tee So/So/So válido');
    if(tee&&Math.abs(tee.ports[0]-diameter)>.001)throw Error('El diámetro de paso de la tee debe coincidir con el diámetro del tramo');
    return {shutoff:source.shutoff??false,diameterTransition,teeType};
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
      if (typeof source.diameter !== 'number' || !Number.isFinite(source.diameter)) throw Error('Tramos inválidos: revisa diámetro');
      const parts = Array.isArray(source.subsegments) ? source.subsegments : [{length:source.length,dir:source.dir}];
      if (!parts.length || parts.length > network.MAX_SUBSEGMENTS || parts.some(part => !part || typeof part.length !== 'number' || !Number.isFinite(part.length) || part.length < network.MIN_SUBSEGMENT_LENGTH || part.length > 200 || !network.directions[part.dir])) {
        throw Error('Recorrido inválido: revisa la longitud y dirección de cada subtramo');
      }
      const route=network.withRoute(source,parts);
      return {...source,subsegments:route.subsegments,length:route.length,dir:route.dir};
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
      const subsegments = (Array.isArray(segment.subsegments) ? segment.subsegments : [{length:segment.length,dir:segment.dir}])
        .map(part => ({id:part.id,length:part.length,dir:part.dir}));
      const length = subsegments.reduce((sum,part) => sum + part.length,0);
      return {
        id:segment.id, startNode:segment.startNode, endNode:segment.endNode, from:segment.from,
        length, subsegments, diameter, dir:subsegments.at(-1).dir, material,
        elbows:network.routeBendCount({subsegments}),
        endAccessories:normalizeEndAccessories(segment,diameter),
        accessories:Array.isArray(segment.accessories)?segment.accessories.filter(accessory=>!(segment.startNode==='A'&&segment.from==='ROOT'&&['regulator','shutoff','testTee'].includes(accessory?.type))).map(accessory=>{
          if(!accessory||typeof accessory!=='object')return accessory;
          return accessory.type==='regulator'?(accessory.position==null?{type:'regulator',position:'start'}:{type:'regulator',position:accessory.position,...(accessory.afterSubsegmentId==null?{}:{afterSubsegmentId:accessory.afterSubsegmentId})}):{type:accessory.type,afterSubsegmentId:accessory.afterSubsegmentId};
        }):segment.accessories??[],
        tees:Math.round(finiteField(segment,'tees',0,0,30)),
        valves:Math.round(finiteField(segment,'valves',0,0,30)),
        device, applianceConnected,
        deviceType:applianceTypes.some(option => option[0] === segment.deviceType) ? segment.deviceType : inferApplianceType(device),
        deviceRotation:normalizeDeviceRotation(segment.deviceRotation),
        powerKw
      };
    });
    const rootSegment = segments.find(segment=>segment.startNode==='A'&&segment.from==='ROOT');
    const oldSourceAccessories = Array.isArray(rootSegment?.accessories)?rootSegment.accessories:[];
    const oldRegulator = oldSourceAccessories.find(accessory=>accessory?.type==='regulator');
    if(oldRegulator?.position!=null&&oldRegulator.position!=='start')throw Error('El regulador debe ir al inicio del tramo');
    const hasLegacySource = oldSourceAccessories.some(accessory=>['regulator','shutoff','testTee'].includes(accessory?.type));
    const sourceAssembly = sourceAssemblyApi.normalize(input.sourceAssembly,hasLegacySource?2:0);
    if(!input.sourceAssembly){
      sourceAssembly.outlet.shutoff=oldSourceAccessories.some(accessory=>accessory?.type==='shutoff');
      sourceAssembly.outlet.testTee=oldSourceAccessories.some(accessory=>accessory?.type==='testTee');
    }
    network.validateNetwork(normalizedSegments);

    const sourceVent = input.vent && typeof input.vent === 'object' && !Array.isArray(input.vent) ? input.vent : defaults.vent;
    const ventSectors = normalizeVentSectors(sourceVent, defaults.vent);
    const vent = {
      name:String(sourceVent.name ?? defaults.vent.name).slice(0,60),
      applianceCategory:['manual','tipoA','tipoAB','tipoB','tipoC'].includes(sourceVent.applianceCategory) ? sourceVent.applianceCategory : 'manual',
      length:ventSectors[0].length,
      width:ventSectors[0].width,
      height:ventSectors[0].height,
      sectors:ventSectors,
      power:finiteField(sourceVent,'power',defaults.vent.power,0,5000),
      high:finiteField(sourceVent,'high',defaults.vent.high,0,1e7),
      low:finiteField(sourceVent,'low',defaults.vent.low,0,1e7),
      refHigh:finiteField(sourceVent,'refHigh',defaults.vent.refHigh,0,1e7),
      refLow:finiteField(sourceVent,'refLow',defaults.vent.refLow,0,1e7)
    };
    const sourceEngineering = input.engineering && typeof input.engineering === 'object' && !Array.isArray(input.engineering) ? input.engineering : {};
    const engineering = {
      method: sourceEngineering.method === 'renouard' ? 'renouard' : 'demo',
      simultaneity: finiteField(sourceEngineering, 'simultaneity', 1, 0.1, 1),
      fittingFactor: finiteField(sourceEngineering, 'fittingFactor', 1.2, 1, 2),
      maxVelocityMs: finiteField(sourceEngineering, 'maxVelocityMs', 20, 1, 40),
      gasDensity: (sourceEngineering.gasDensity == null || sourceEngineering.gasDensity === '') ? null : finiteField(sourceEngineering, 'gasDensity', gas === 'GN' ? 0.62 : 1.52, 0.3, 3.5),
      gasPcsKwhM3: (sourceEngineering.gasPcsKwhM3 == null || sourceEngineering.gasPcsKwhM3 === '') ? null : finiteField(sourceEngineering, 'gasPcsKwhM3', gas === 'GN' ? 10.6 : 26.8, 3, 50)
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
      engineering, vent, sourceAssembly, segments:normalizedSegments
    };
  }

  function exportProject(project) {
    const normalized = normalizeProject({...project,format:FORMAT});
    return JSON.stringify(normalized, null, 2);
  }

  return {FORMAT, VERSION, MAX_VENT_SECTORS, diaOptions, teeTypes:fittingCatalog.teeTypes, applianceTypes, applianceName, inferApplianceType, normalizeDeviceRotation, defaultEngineering, ventTotals, createDefaultProject, createBlankProject, normalizeProject, exportProject};
});
