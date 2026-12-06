(()=>{'use strict';
 const $=id=>document.getElementById(id);
 const {network,sourceAssembly:sourceAssemblyApi,fittings,fittingCatalog,pipeCatalog,project:projectApi,draft,history:historyApi,hydraulics,view}=window.GasPlan3D;
 const {createScene}=view;
 const {cad:cadExport,sheetSvg,pdf:pdfExport}=window.GasPlan3D.exporters;
 const {exportIsoSvg:renderIsoSvg}=sheetSvg;
 const {directions,segmentId:segId,countDepartures,teeCount,validateNetwork,validateDiameterConnections,diameterConflicts,suggestedNode,splitSegmentForBranch}=network;
 const {diaOptions,applianceTypes,applianceName,createDefaultProject,createBlankProject,normalizeProject,exportProject,ventTotals,MAX_VENT_SECTORS}=projectApi;
 const {loadDraft,saveDraft,listProjects,loadSavedProject,saveProjectEntry,deleteProjectEntry,getActiveProjectId,setActiveProjectId}=draft;
 const {simulate,findOptimization,withOptimizedDiameters,demandForAppliance,lowerHeatingValue,pressureStatus}=hydraulics;
 const {regulatorCountForCylinders}=sourceAssemblyApi;
 const directionNames={'+X':'Derecha (+X)','-X':'Izquierda (−X)','+Z':'Fondo (+Z)','-Z':'Frente (−Z)','+Y':'Sube (+Y)','-Y':'Baja (−Y)'};
 const APPLIANCE_ROTATIONS=[[0,'0° · Frente (+Z)'],[90,'90° · Derecha (+X)'],[180,'180° · Atrás (−Z)'],[270,'270° · Izquierda (−X)']];
 const diaLabel=mm=>(diaOptions.find(x=>Math.abs(x[1]-Number(mm))<.001)?.[0]||'?')+'"';
 const localDemand=s=>demandForAppliance(s,data.gas,data);
 const pci=()=>lowerHeatingValue(data.gas,data);
 const defaults=createDefaultProject;
 let data=defaults(), activeProjectId=null, recoveredDraft=false, initializing=true, restoringHistory=false, selected='T-AB', selectedSubsegmentId=null, focusedApplianceSegmentId=null, page='modelo', cache={}, optimization=null;
 try{
  activeProjectId=getActiveProjectId();
  const saved=loadDraft();
  if(saved){
   data=saved.project;recoveredDraft=true;
   if(activeProjectId&&!loadSavedProject(activeProjectId)){activeProjectId=null;setActiveProjectId(null)}
  }else if(activeProjectId){
   const entry=loadSavedProject(activeProjectId);
   if(entry){data=entry.project;recoveredDraft=true}
   else{activeProjectId=null;setActiveProjectId(null)}
  }
 }catch(error){console.warn('No se pudo recuperar el borrador local:',error.message);const status=$('draftStatus');if(status)status.textContent='Borrador local inválido; abre una copia JSON'}
 selected=diameterConflicts(data.segments)[0]?.parentId??data.segments[0]?.id??null;
 const snapshotState=()=>({project:{...data,format:projectApi.FORMAT},selected,selectedSubsegmentId});
 const history=historyApi.createHistory(snapshotState());
 function syncHistoryButtons(){const undo=$('undoBtn'),redo=$('redoBtn');if(undo)undo.disabled=!history.canUndo();if(redo)redo.disabled=!history.canRedo()}
 function recordHistory(){if(initializing||restoringHistory)return;history.push(snapshotState());syncHistoryButtons()}
 function restoreSnapshot(entry,message){
  if(!entry)return;
  restoringHistory=true;
  try{
   const restored=normalizeProject({...entry.project,format:projectApi.FORMAT});
   data=restored;
   selected=restored.segments.some(s=>s.id===entry.selected)?entry.selected:(diameterConflicts(restored.segments)[0]?.parentId??restored.segments[0]?.id??null);
   const active=restored.segments.find(s=>s.id===selected);
   selectedSubsegmentId=active?.subsegments?.some(part=>part.id===entry.selectedSubsegmentId)?entry.selectedSubsegmentId:null;
   syncSettings();initVentFields();refresh();toast(message);
  }finally{restoringHistory=false;syncHistoryButtons()}
 }
 function exportIsoSvg(){return renderIsoSvg(data,diaLabel)}
 const safe=(v,min,max,def)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):def};
 const format=(n,k=1)=>Number(n).toLocaleString('es-CL',{minimumFractionDigits:k,maximumFractionDigits:k});
 const escapeHTML=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 function toast(msg){let t=$('toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove('show'),2500)}
 let draftErrorShown=false;
 function persistDraft(){if(initializing)return;try{saveDraft(data);draftErrorShown=false;const status=$('draftStatus');if(status)status.textContent='Borrador guardado en este navegador'}catch(error){const status=$('draftStatus');if(status)status.textContent='Guardado automático no disponible';if(!draftErrorShown){console.warn('No se pudo guardar el borrador local:',error.message);draftErrorShown=true}}}
 function pressureIncidents(result){
  const aboveLimit=result.terminals.filter(terminal=>terminal.exceedsDropLimit).length;
  const insufficient=result.terminals.filter(terminal=>terminal.insufficientPressure).length;
  const highVelocity=result.velocityAlerts?.length||0;
  return [aboveLimit&&aboveLimit+' con caída sobre el límite',insufficient&&insufficient+' con presión residual insuficiente',highVelocity&&highVelocity+' sobre velocidad máx.'].filter(Boolean).join(' · ');
 }
 function updateStats(){
  cache=simulate(data);
  $('metricSegments').textContent=data.segments.length;
  $('metricLength').textContent=format(data.segments.reduce((a,s)=>a+Number(s.length),0))+' m de tuberías';
  $('metricFlow').innerHTML=format(cache.totalFlow,2)+' <span class="unit">m³/h</span>';
  const flowFoot=$('metricFlowFoot');
  if(flowFoot)flowFoot.textContent=cache.engineering?.method==='renouard'?(cache.engineering.simultaneity<1?'Simultaneidad fs = '+format(cache.engineering.simultaneity,2):'Simultaneidad fs = 1,0'):'Sin simultaneidad';
  $('metricDrop').innerHTML=format(cache.worst,0)+' <span class="unit">Pa</span>';
  let r=$('metricResult'),status=cache.badCount?'red':cache.velocityAlerts?.length?'orange':pressureStatus(cache.worst,data.limitPa);
  r.className='statvalue color-'+status;
  r.textContent=cache.badCount?'Revisar':cache.velocityAlerts?.length?'Revisar vel.':!cache.terminals.length?'Sin datos':status==='orange'?'Cerca del límite':'Dentro';
  $('metricResultFoot').textContent=pressureIncidents(cache)||(cache.terminals.length?cache.terminals.length+' puntos dentro del límite':'Sin artefactos con potencia ingresada');
 }
 function hasFreeExit(segment){
  if(!segment)return countDepartures(data.segments,'A')<1;
  return countDepartures(data.segments,segment.endNode)<(segment.applianceConnected?1:2);
 }
 function canSplitSegment(segment){return Boolean(segment)&&Number(segment.length)>=2*network.MIN_SUBSEGMENT_LENGTH}
 function updateSegmentList(){
  const el=$('segmentList'),focusedId=el.contains(document.activeElement)?document.activeElement.dataset.segid:null;
  el.innerHTML=data.segments.map(s=>{
   const c=cache.byId[s.id],color='color-'+pressureStatus(c?.loss||0,data.limitPa),active=s.id===selected;
   return `<button class="segment ${active?'active':''}" aria-pressed="${active}" data-segid="${escapeHTML(s.id)}"><span class="seg-num">${escapeHTML(s.startNode)}→${escapeHTML(s.endNode)}</span><span class="seg-main"><span class="seg-name">${escapeHTML(s.id)} <span class="seg-device">· ${escapeHTML(s.device||'Derivación')}</span></span><span class="seg-detail">${format(s.length)} m · Ø ${diaLabel(s.diameter)} · ${format(c?.flow||0,2)} m³/h</span></span><span class="seg-right"><span class="seg-pressure ${color}">${format(c?.loss||0,1)} Pa</span></span></button>`;
  }).join('')||'<p class="note">Agrega un tramo para comenzar.</p>';
  const parent=data.segments.find(s=>s.id===selected)||null,node=parent?.endNode||'A',free=hasFreeExit(parent),splittable=!free&&canSplitSegment(parent),blocked=!free&&!splittable;
  const addBtn=$('addBtn');
  addBtn.setAttribute('aria-disabled',String(blocked));
  addBtn.classList.toggle('is-muted',blocked);
  $('connectionHint').innerHTML=free
   ?`<strong>Nodo ${escapeHTML(node)}</strong><span>El nuevo tramo se conectará en el extremo ${escapeHTML(node)}.</span>`
   :splittable
    ?`<strong>Derivación en ${escapeHTML(parent.id)}</strong><span>El nodo ${escapeHTML(node)} está completo: «+ Nuevo tramo» insertará una tee intermedia en ${escapeHTML(parent.id)}.</span>`
    :`<strong>Nodo ${escapeHTML(node)}</strong><span>Sin salidas libres y tramo demasiado corto para derivar. Selecciona otro tramo.</span>`;
  el.querySelectorAll('[data-segid]').forEach(button=>{
   button.addEventListener('click',()=>{
    const id=button.dataset.segid,wasSelected=id===selected;
    selectSegment(id);
    if(isCompactMobile()&&wasSelected)setMobileTab('editar');
   });
   if(button.dataset.segid===focusedId)button.focus({preventScroll:true});
  });
 }
  const field=(label,key,type='number',val='',extras='')=>`<div class="field"><label for="ed-${key}">${label}</label><input id="ed-${key}" data-edit="${key}" type="${type}" value="${escapeHTML(val)}" ${extras}></div>`;
  function supplyRoute(key){const [kind,indexText]=key.split(':'),index=Number(indexText);if(kind==='regulator')return data.sourceAssembly.regulators[index]?.subsegments;if(kind==='collector')return data.sourceAssembly.collector.gaps[index]?.subsegments;return data.sourceAssembly.outlet.subsegments}
  function supplyRouteEditor(key,title,parts){
   const safeKey=escapeHTML(key),rows=parts.map((part,index)=>`<div class="route-row"><span class="route-index">${index+1}</span><div class="field route-field"><label for="supply-${safeKey}-length-${index}">Longitud (m)</label><input id="supply-${safeKey}-length-${index}" data-supply-route="${safeKey}" data-supply-index="${index}" data-supply-key="length" type="number" inputmode="decimal" value="${escapeHTML(part.length)}" min="${network.MIN_SUBSEGMENT_LENGTH}" max="200" step="0.01"></div><div class="field route-field"><label for="supply-${safeKey}-dir-${index}">Dirección</label><select id="supply-${safeKey}-dir-${index}" data-supply-route="${safeKey}" data-supply-index="${index}" data-supply-key="dir">${Object.entries(directionNames).map(([value,label])=>`<option value="${value}" ${value===part.dir?'selected':''}>${escapeHTML(label)}</option>`).join('')}</select></div><button class="btn btn-small route-remove" type="button" data-supply-remove="${safeKey}" data-supply-index="${index}" aria-label="Eliminar subtramo ${index+1}" ${parts.length===1?'disabled':''}>×</button></div>`).join('');
   return `<div class="supply-route"><div class="supply-route-title"><strong>${escapeHTML(title)}</strong><span class="hint">Longitud: ${format(parts.reduce((sum,part)=>sum+part.length,0),2)} m</span></div><div class="route-list">${rows}<div class="route-footer"><button class="btn btn-small" type="button" data-supply-add="${safeKey}" ${parts.length>=network.MAX_SUBSEGMENTS?'disabled':''}>+ Agregar subtramo</button></div></div></div>`;
  }
  function setSourceAssembly(assembly){
   const {legs}=validateNetwork(data.segments);
   sourceAssemblyApi.validateGeometry(assembly,legs,data.sourceAssembly,legs);
   data.sourceAssembly=assembly;
   refresh();
  }
  function setSupplyRoute(key,parts){
   const [kind,indexText]=key.split(':'),index=Number(indexText);
   const assembly=sourceAssemblyApi.normalize(data.sourceAssembly);
   const target=kind==='regulator'?assembly.regulators[index]:kind==='collector'?assembly.collector.gaps[index]:assembly.outlet;
   target.subsegments=parts;
   setSourceAssembly(sourceAssemblyApi.normalize(assembly));
  }
  function renderSourceAssembly(){
   const assembly=data.sourceAssembly,regCount=regulatorCountForCylinders(assembly.cylinderCount),editor=$('sourceAssemblyEditor');
   const networkState=validateNetwork(data.segments);
   const rootSeg=data.segments.find(s=>s.startNode==='A'&&s.from==='ROOT');
   const supply=sourceAssemblyApi.layout(assembly,networkState.routes[rootSeg?.id]),floor=sourceAssemblyApi.floorLevel(supply);
   const simplePair=supply.isSimplePair;
   const regulators=supply.regulators.map((regulator,index)=>{
    const first=index*2+1,last=Math.min(first+1,assembly.cylinderCount);
    const cylinders=first===last?'Cilindro '+first:'Cilindros '+first+'–'+last;
    if(simplePair){
     const teeLabel=supply.outlet.testTee?(supply.outlet.testTeePoint?.onRootSegment?'sobre bastón de T-AB (10 cm bajo A)':'10 cm bajo el punto A'):'Desactivada';
     return `<div class="supply-card"><div class="supply-card-head"><strong>${regulator.id} · ${cylinders}</strong><span class="hint">Cota ${format(regulator.point[1]-floor,2)} m</span></div><div class="summary-list"><div><span>Punto A · Llave de paso general</span><strong>Cota ${format((supply.outlet.shutoffPoint?.[1]??0)-floor,2)} m · inicio T-AB</strong></div><div><span>Tee de prueba (TP)</span><strong>${supply.outlet.testTee?`Cota ${format((supply.outlet.testTeePoint?.[1]??-0.1)-floor,2)} m · ${teeLabel}`:teeLabel}</strong></div></div><p class="inline-note">Bastón vertical de 10 cm a eje: R1 arriba, llave de paso en el punto A (10 cm abajo) y tee de prueba 10 cm debajo de A sobre T-AB.</p></div>`;
    }
    return `<div class="supply-card"><div class="supply-card-head"><strong>${regulator.id} · ${cylinders}</strong><span class="hint">Cota ${format(regulator.point[1]-floor,2)} m</span></div>${supplyRouteEditor('regulator:'+index,'Ramal del regulador al colector',regulator.subsegments)}</div>`;
   }).join('');
   const gaps=simplePair?'':assembly.collector.gaps.map((gap,index)=>supplyRouteEditor('collector:'+index,'Colector entre '+gap.fromRegulator+' y '+gap.toRegulator,gap.subsegments)).join('');
   editor.innerHTML=`<div class="supply-intro"><div class="field"><label for="sourceCylinderCount">Cantidad de cilindros de 45 kg</label><input id="sourceCylinderCount" type="number" inputmode="numeric" min="0" max="${sourceAssemblyApi.MAX_CYLINDERS}" step="1" value="${assembly.cylinderCount}" aria-describedby="sourceRule"><div class="source-count-controls"><button class="btn btn-small" type="button" data-source-add-pair ${assembly.cylinderCount+2>sourceAssemblyApi.MAX_CYLINDERS?'disabled':''}>+ Agregar par</button><button class="btn btn-small" type="button" data-source-remove-pair ${assembly.cylinderCount<2?'disabled':''}>− Quitar par</button></div></div><div class="node-readout"><strong>${regCount} regulador${regCount===1?'':'es'}</strong><small id="sourceRule">Uno por cada dos cilindros; el último regulador puede quedar asociado a uno. Cada botón agrega o quita dos cilindros.</small></div><p class="inline-note">${simplePair?'Bastón simple de inicio con cilindros apoyados en el piso. Define la altura del regulador (por defecto 1,35 m) y desde el punto A inicia el primer tramo T-AB.':'Configura cada ramal y la distancia entre reguladores. Las longitudes se dibujan en el modelo y en el plano; esta geometría no añade tramos al cálculo hidráulico.'}</p></div>
   ${regulators?`<div class="field floor-reference">
     <label for="regulatorHeight">Altura del primer regulador (R1) sobre el piso (m)</label>
     <input id="regulatorHeight" type="number" inputmode="decimal" min="0" max="${sourceAssemblyApi.MAX_REGULATOR_HEIGHT_M}" step="any" value="${assembly.regulatorHeightM??''}" placeholder="${format(supply.regulators[0].point[1],2)}" aria-describedby="regulatorHeightHelp">
     <p class="hint" id="regulatorHeightHelp">Mide hasta la conexión del regulador. Esta altura ubica el piso para toda la red. Si dejas el campo vacío, el piso coincide con el punto A.</p>
   </div><div class="supply-grid">${regulators}</div>`:'<p class="inline-note">Indica la cantidad de cilindros para crear los reguladores del conjunto.</p>'}
   ${gaps?`<div class="supply-section"><div class="section-label">Colector común · separación entre reguladores</div><div class="supply-grid">${gaps}</div></div>`:(!simplePair&&regCount===1?'<div class="supply-section"><div class="section-label">Colector común</div><p class="inline-note">Con un regulador, la conexión llega directamente al centro del colector.</p></div>':'')}
   <div class="supply-section"><div class="section-label">${simplePair?'Accesorios del bastón (10 cm a eje)':'Salida común hacia la red'}</div>${simplePair?'':supplyRouteEditor('outlet','Recorrido desde el punto A hasta el colector',assembly.outlet.subsegments)}<div class="supply-flags"><label class="checkline"><input type="checkbox" data-supply-flag="shutoff" ${assembly.outlet.shutoff?'checked':''}><span>Agregar llave de paso en el punto A</span></label><label class="checkline"><input type="checkbox" data-supply-flag="testTee" ${assembly.outlet.testTee?'checked':''}><span>Agregar tee de prueba (${simplePair?'10 cm bajo A':'salida común'})</span></label></div></div>`;
   const sourceConflicts=sourceAssemblyApi.geometryConflicts(assembly,networkState.legs);
   const summary=$('sourceSummary');
   summary.textContent=sourceConflicts.length?'Revisar conexiones':assembly.cylinderCount+' '+(assembly.cylinderCount===1?'cilindro':'cilindros');
   summary.classList.toggle('color-red',!!sourceConflicts.length);
   if(sourceConflicts.length){
    const warning=document.createElement('p');warning.className='inline-note color-red';
    warning.textContent='Revisa el abastecimiento. '+sourceConflicts[0].message;
    editor.prepend(warning);
   }
   $('sourceCylinderCount').onchange=e=>{try{const count=Number(e.target.value);if(!Number.isInteger(count)||count<0)throw Error('ingresa una cantidad entera igual o mayor que cero');setSourceAssembly(sourceAssemblyApi.withCylinderCount(data.sourceAssembly,count))}catch(error){renderSourceAssembly();toast('Cantidad no válida: '+error.message)}};
   const regulatorHeight=$('regulatorHeight');
   if(regulatorHeight)regulatorHeight.onchange=()=>{
    if(!regulatorHeight.validity.valid){
     regulatorHeight.value=assembly.regulatorHeightM??'';
     toast('Ingresa una altura válida entre 0 y '+sourceAssemblyApi.MAX_REGULATOR_HEIGHT_M+' m');
     return;
    }
    const regulatorHeightM=regulatorHeight.value===''?null:regulatorHeight.valueAsNumber;
    data.sourceAssembly=sourceAssemblyApi.normalize({...assembly,regulatorHeightM});
    refresh();
   };
   editor.querySelectorAll('[data-source-add-pair]').forEach(button=>button.addEventListener('click',()=>{try{setSourceAssembly(sourceAssemblyApi.addCylinderPair(data.sourceAssembly))}catch(error){toast(error.message)}}));
   editor.querySelectorAll('[data-source-remove-pair]').forEach(button=>button.addEventListener('click',()=>{try{setSourceAssembly(sourceAssemblyApi.removeCylinderPair(data.sourceAssembly))}catch(error){toast(error.message)}}));
   editor.querySelectorAll('[data-supply-route]').forEach(input=>input.addEventListener('change',e=>{const key=e.target.dataset.supplyRoute,index=Number(e.target.dataset.supplyIndex),route=supplyRoute(key),parts=route?.map(part=>({...part}));if(!parts?.[index])return;if(e.target.dataset.supplyKey==='length'){const value=Number(e.target.value);if(!Number.isFinite(value)||value<network.MIN_SUBSEGMENT_LENGTH){renderSourceAssembly();toast('La longitud mínima por subtramo es 0,01 m');return}parts[index].length=safe(value,network.MIN_SUBSEGMENT_LENGTH,200,parts[index].length)}else parts[index].dir=e.target.value;try{setSupplyRoute(key,parts)}catch(error){renderSourceAssembly();toast('Recorrido rechazado: '+error.message)}}));
   editor.querySelectorAll('[data-supply-add]').forEach(button=>button.addEventListener('click',()=>{const parts=supplyRoute(button.dataset.supplyAdd);if(!parts?.length||parts.length>=network.MAX_SUBSEGMENTS)return;try{setSupplyRoute(button.dataset.supplyAdd,[...parts.map(part=>({...part})),{length:1,dir:parts.at(-1).dir}])}catch(error){toast('No se pudo agregar el subtramo: '+error.message)}}));
   editor.querySelectorAll('[data-supply-remove]').forEach(button=>button.addEventListener('click',()=>{const key=button.dataset.supplyRemove,index=Number(button.dataset.supplyIndex),parts=supplyRoute(key);if(!parts||parts.length<=1)return;try{setSupplyRoute(key,parts.filter((_,partIndex)=>partIndex!==index).map(part=>({...part})))}catch(error){toast('No se pudo eliminar el subtramo: '+error.message)}}));
   editor.querySelectorAll('[data-supply-flag]').forEach(input=>input.addEventListener('change',e=>{assembly.outlet[e.target.dataset.supplyFlag]=e.target.checked;refresh()}));
  }
  function validateRouteChange(segments){
   const {legs}=validateNetwork(segments);
   sourceAssemblyApi.validateGeometry(data.sourceAssembly,legs,data.sourceAssembly,validateNetwork(data.segments).legs);
  }
  function applyRoute(s,parts){
   let updated;
   try{
    updated=network.withRoute(s,parts);
    validateRouteChange(data.segments.map(segment=>segment===s?updated:segment));
   }catch(error){renderEditor();toast('Recorrido rechazado: '+error.message);return false}
   Object.assign(s,updated);
   if(selectedSubsegmentId&&!s.subsegments.some(part=>part.id===selectedSubsegmentId))selectedSubsegmentId=null;
   refresh();
   return true;
  }
 function renderEditor(){const s=data.segments.find(x=>x.id===selected),ed=$('editor');$('selectionTitle').textContent=s?.id||'Sin selección';if(!s){ed.innerHTML='<p class="inline-note">Selecciona un tramo o crea uno nuevo.</p>';return}
   const options=(list,value)=>list.map(([v,n])=>`<option value="${escapeHTML(v)}" ${String(v)===String(value)?'selected':''}>${escapeHTML(n)}</option>`).join('');
    const displayDevice=s.device||applianceName(s.deviceType),hasDevice=!!s.applianceConnected;
    const routeBends=network.routeBendCount(s);
    const routeStatus=pressureStatus(cache.byId[s.id]?.loss||0,data.limitPa);
    const routeRows=s.subsegments.map((part,index)=>{
     const selectedClass=selectedSubsegmentId===part.id?'selected-route-row route-selected-'+routeStatus:'';
     return `<div class="route-row ${selectedClass}"><span class="route-index">${index+1}</span><div class="field route-field"><label for="ed-route-length-${index}">Longitud (m)</label><input id="ed-route-length-${index}" data-route-index="${index}" data-route-key="length" type="number" inputmode="decimal" value="${escapeHTML(part.length)}" min="${network.MIN_SUBSEGMENT_LENGTH}" max="200" step="0.01"></div><div class="field route-field"><label for="ed-route-dir-${index}">Dirección</label><select id="ed-route-dir-${index}" data-route-index="${index}" data-route-key="dir">${options(Object.entries(directionNames),part.dir)}</select></div><button class="btn btn-small route-remove" type="button" data-remove-route="${index}" aria-label="Eliminar subtramo ${index+1}" title="Eliminar subtramo" ${s.subsegments.length===1?'disabled':''}>×</button></div>`;
    }).join('');
    const routeEditor=`<div class="route-list" id="routeList">${routeRows}<div class="route-footer"><button class="btn btn-small" id="addRouteBtn" type="button" ${s.subsegments.length>=network.MAX_SUBSEGMENTS?'disabled':''}>+ Agregar subtramo</button><span class="hint"><strong>${format(s.length,2)} m</strong> · ${routeBends} ${routeBends===1?'codo':'codos'}</span></div></div>`;
    const endAccessories=s.endAccessories||{shutoff:false,diameterTransition:null},transition=endAccessories.diameterTransition;
    const transitionTargets=transition?diaOptions.filter(([,diameter])=>transition.type==='reduction'?diameter<s.diameter:diameter>s.diameter):[];
    const targetValue=transitionTargets.some(([,diameter])=>diameter===transition?.toDiameter)?transition.toDiameter:transitionTargets[0]?.[1];
    const transitionTypeOptions=`<option value="" ${transition?'':'selected'}>Sin cambio de diámetro</option><option value="reduction" ${transition?.type==='reduction'?'selected':''} ${diaOptions.some(([,diameter])=>diameter<s.diameter)?'':'disabled'}>Reducción · desde Ø ${diaLabel(s.diameter)} a un diámetro menor</option><option value="expansion" ${transition?.type==='expansion'?'selected':''} ${diaOptions.some(([,diameter])=>diameter>s.diameter)?'':'disabled'}>Ampliación · desde Ø ${diaLabel(s.diameter)} a un diámetro mayor</option>`;
    const resolvedTee=network.resolveNodeTee(data.segments,s);
    const compatibleTees=fittingCatalog.teeTypesForDiameter(s.diameter);
    const currentManualTee=endAccessories.teeType?fittingCatalog.teeType(endAccessories.teeType):null;
    const availableTees=currentManualTee&&!compatibleTees.some(item=>item.id===currentManualTee.id)?[currentManualTee,...compatibleTees]:compatibleTees;
    const emptyTeeLabel=resolvedTee?.source==='auto'?'Automática · '+resolvedTee.tee.label.replace('Tee So/So/So · ',''):'Sin tee';
    const teeOptions=`<option value="" ${endAccessories.teeType?'':'selected'}>${escapeHTML(emptyTeeLabel)}</option>`+availableTees.map(type=>`<option value="${escapeHTML(type.id)}" ${type.id===endAccessories.teeType?'selected':''}>${escapeHTML(type.label)}</option>`).join('');
    const transitionEditor=`<details class="accessory-disclosure" ${endAccessories.shutoff||transition||endAccessories.teeType?'open':''}><summary>Accesorios</summary><div class="end-accessories"><div class="end-accessory-grid"><label class="checkline"><input type="checkbox" data-end-shutoff ${endAccessories.shutoff?'checked':''}><span>Llave de paso · Ø ${diaLabel(s.diameter)}</span></label><div class="field"><label for="ed-end-transition">Cambio desde Ø ${diaLabel(s.diameter)}</label><select id="ed-end-transition" data-end-transition>${transitionTypeOptions}</select></div>${transition?`<div class="node-readout"><strong>Ø ${diaLabel(s.diameter)} → Ø ${diaLabel(targetValue)}</strong><small>Entrada → salida</small></div><div class="field"><label for="ed-end-target">Diámetro de salida</label><select id="ed-end-target" data-end-target>${options(transitionTargets.map(([label,diameter])=>[diameter,label+'"']),targetValue)}</select></div>`:''}<div class="field"><label for="ed-end-tee">Tee So/So/So</label><select id="ed-end-tee" data-end-tee>${teeOptions}</select></div></div>${transition?'<p class="route-help">La simulación omite la pérdida local de esta transición.</p>':''}</div></details>`;
    const saveEndAccessories=()=>{
     const next={shutoff:!!ed.querySelector('[data-end-shutoff]').checked,diameterTransition:null,teeType:ed.querySelector('[data-end-tee]')?.value||null},type=ed.querySelector('[data-end-transition]').value;
     if(type){
      const candidates=diaOptions.filter(([,diameter])=>type==='reduction'?diameter<s.diameter:diameter>s.diameter);
      const selectedTarget=Number(ed.querySelector('[data-end-target]')?.value);
      const branchDiameter=data.segments.find(branch=>branch.from===s.id)?.diameter;
      const target=candidates.find(([,diameter])=>diameter===selectedTarget)?.[1]
       ??candidates.find(([,diameter])=>diameter===branchDiameter)?.[1]??candidates[0]?.[1];
      if(target==null){renderEditor();toast('No hay un diámetro nominal disponible para esa transición');return}
      next.diameterTransition={type,fromDiameter:s.diameter,toDiameter:target};
     }
     const segments=data.segments.map(segment=>segment===s?{...s,endAccessories:next}:segment);
     try{validateNetwork(segments);validateDiameterConnections(segments,data.segments)}
     catch(error){renderEditor();ed.querySelector('.accessory-disclosure').open=true;toast('Accesorio rechazado: '+error.message);return}
     s.endAccessories=next;
     refresh();
    };
   ed.innerHTML=`<div class="segment-steps">
   <fieldset class="segment-step"><legend>Cañería</legend><div class="field-grid">
   <div class="field"><label for="ed-diameter">Diámetro nominal</label><select id="ed-diameter" data-edit="diameter">${options(diaOptions.map(([label,mm])=>[mm,label+'\"']),s.diameter)}</select></div>
   <div class="field"><label for="ed-material">Materialidad</label><select id="ed-material" data-edit="material">${options([['cobre','Cobre'],['acero','Acero'],['multicapa','Multicapa']],s.material||'cobre')}</select></div>
   </div></fieldset>
   <fieldset class="segment-step"><legend>Recorrido</legend>${routeEditor}</fieldset>
   <fieldset class="segment-step"><legend>Extremo · Nodo ${escapeHTML(s.endNode)}</legend>${transitionEditor}<div class="field-grid endpoint-device">
   <div class="field wide"><label for="ed-applianceConnected">¿Hay un artefacto conectado a este tramo?</label><select id="ed-applianceConnected" data-edit="applianceConnected">${options([['no','No'],['si','Sí']],hasDevice?'si':'no')}</select></div>
   ${hasDevice?`<div class="field"><label for="ed-deviceType">Tipo de artefacto</label><select id="ed-deviceType" data-edit="deviceType">${options(applianceTypes,s.deviceType)}</select></div>
   ${field('Potencia del artefacto (kW)','powerKw','number',s.powerKw,'inputmode="decimal" min="0.1" max="5000" step="0.1" required aria-describedby="powerHelp"')}
   <small class="field wide route-help" id="powerHelp">${s.powerKw>0?'Potencia ingresada en kW.':'Ingresa la potencia del artefacto en kW.'}</small>
   <div class="field wide"><label for="ed-device">Nombre / etiqueta del artefacto</label><input id="ed-device" data-edit="device" type="text" maxlength="40" value="${escapeHTML(displayDevice)}"></div>
   <div class="field wide"><label for="ed-deviceRotation">Orientación horizontal en 3D</label><select id="ed-deviceRotation" data-edit="deviceRotation">${options(APPLIANCE_ROTATIONS,projectApi.normalizeDeviceRotation(s.deviceRotation))}</select></div>
   <div class="field wide"><div class="flow-preview"><strong>${data.engineering?.method==='renouard'?'Caudal de cálculo:':'Caudal de demostración:'}</strong> ${format(localDemand(s),3)} m³/h <small>Potencia ÷ ${data.engineering?.method==='renouard'?'PCS':'PCI supuesto'} (${format(pci(),1)} kWh/m³ para ${data.gas}); no incluye simultaneidad ni rendimiento del equipo.</small></div></div>`:
   `<div class="field wide"><p class="route-help">Sin artefacto en este extremo.</p></div>`}</div></fieldset>
   <details class="segment-details"><summary>Conexiones y datos adicionales</summary><div class="node-readout"><strong>${escapeHTML(s.id)} · ${escapeHTML(s.startNode)} → ${escapeHTML(s.endNode)}</strong><small>${s.from==='ROOT'?'Desde la salida común del conjunto':'Vinculado con '+escapeHTML(s.from)} · ${resolvedTee?(resolvedTee.source==='manual'?'Tee manual en ':'Tee automática en ')+escapeHTML(s.endNode):'Sin tee en este extremo'}</small></div>${Number(s.valves)>0?field('Llaves adicionales registradas','valves','number',s.valves,'min="0" max="30" step="1"'):''}</details></div>
   <div class="editor-actions">${hasFreeExit(s)?`<button class="btn btn-small btn-primary" id="addFromEditorBtn" type="button">+ Nuevo tramo desde ${escapeHTML(s.endNode)}</button>`:canSplitSegment(s)?`<button class="btn btn-small btn-primary" id="addFromEditorBtn" type="button">+ Derivar tramo en ${escapeHTML(s.id)}</button>`:''}<button class="btn btn-small btn-danger" id="removeBtn">Eliminar tramo</button><span class="hint">También elimina sus ramales descendientes</span></div>`;
    const conflicts=diameterConflicts(data.segments).filter(conflict=>conflict.parentId===s.id||conflict.branchId===s.id);
    if(conflicts.length){
     const warning=document.createElement('p');warning.className='inline-note color-red';
     warning.textContent=conflicts.map(conflict=>conflict.message).join('. ');
     ed.prepend(warning);
    }
    $('routeList').querySelectorAll('[data-route-index]').forEach(input=>input.addEventListener('change',e=>{const index=Number(e.target.dataset.routeIndex),key=e.target.dataset.routeKey,parts=s.subsegments.map(part=>({...part}));if(!parts[index])return;if(key==='length'){const value=Number(e.target.value);if(!Number.isFinite(value)||value<network.MIN_SUBSEGMENT_LENGTH){renderEditor();toast('La longitud mínima por subtramo es 0,01 m');return}parts[index].length=safe(value,network.MIN_SUBSEGMENT_LENGTH,200,parts[index].length)}else parts[index].dir=e.target.value;applyRoute(s,parts)}));
   $('addRouteBtn').addEventListener('click',()=>{if(s.subsegments.length>=network.MAX_SUBSEGMENTS)return;applyRoute(s,[...s.subsegments.map(part=>({...part})),{length:2,dir:s.subsegments.at(-1).dir}])});
   $('routeList').querySelectorAll('[data-remove-route]').forEach(button=>button.addEventListener('click',()=>{const index=Number(button.dataset.removeRoute);if(s.subsegments.length<=1)return;applyRoute(s,s.subsegments.filter((_,partIndex)=>partIndex!==index).map(part=>({...part})))}));
   ed.querySelector('[data-end-shutoff]').addEventListener('change',saveEndAccessories);
   ed.querySelector('[data-end-transition]').addEventListener('change',saveEndAccessories);
   ed.querySelector('[data-end-target]')?.addEventListener('change',saveEndAccessories);
    ed.querySelector('[data-end-tee]').addEventListener('change',saveEndAccessories);
   ed.querySelectorAll('[data-edit]').forEach(input=>input.addEventListener('change',e=>{const key=e.target.dataset.edit,previous={...s};
    if(key==='applianceConnected'){s.applianceConnected=e.target.value==='si';if(s.applianceConnected && (!s.device||s.device==='Distribuidor'||s.device==='Nuevo punto'))s.device=applianceName(s.deviceType);}
    else if(key==='diameter')Object.assign(s,network.withDiameter(s,Number(e.target.value)));
    else if(key==='deviceType'){const old=applianceName(s.deviceType);s.deviceType=e.target.value;if(!s.device||s.device===old||s.device==='Artefacto')s.device=applianceName(s.deviceType)}
    else if(key==='deviceRotation')s.deviceRotation=projectApi.normalizeDeviceRotation(e.target.value);
    else if(['tees','valves','powerKw'].includes(key)){const bounds={tees:[0,30],valves:[0,30],powerKw:[0,5000]};s[key]=safe(e.target.value,...bounds[key],s[key]);if(['tees','valves'].includes(key))s[key]=Math.round(s[key])}
    else s[key]=e.target.value;
    if(key==='diameter'||key==='applianceConnected'){
     try{
      validateNetwork(data.segments);
      validateDiameterConnections(data.segments,data.segments.map(segment=>segment===s?previous:segment));
     }catch(err){Object.assign(s,previous);renderEditor();toast('Cambio rechazado: '+err.message);return}
    }
    refresh();
    if((key==='deviceType'||key==='applianceConnected')&&s.applianceConnected){$('ed-powerKw')?.focus();$('ed-powerKw')?.select()}
   }));
   $('addFromEditorBtn')?.addEventListener('click',addSegment);
   $('removeBtn').addEventListener('click',()=>{
    const remove=new Set([selected]);let changed=true;
    while(changed){changed=false;for(const x of data.segments){if(remove.has(x.from)&&!remove.has(x.id)){remove.add(x.id);changed=true}}}
    const descendants=data.segments.filter(x=>remove.has(x.id)&&x.id!==selected).map(x=>x.id);
    if(remove.size>1&&!confirm('¿Eliminar '+selected+' y '+(remove.size-1)+' '+(remove.size===2?'ramal descendiente':'ramales descendientes')+' ('+descendants.join(', ')+')?'))return;
    if(focusedApplianceSegmentId&&remove.has(focusedApplianceSegmentId))focusedApplianceSegmentId=null;
    data.segments=data.segments.filter(x=>!remove.has(x.id));selected=data.segments[0]?.id||null;selectedSubsegmentId=null;renderEditor();refresh();toast(remove.size>1?'Tramo y ramales asociados eliminados':'Tramo eliminado');
   });
 }
 function selectSegment(id,subsegmentId=null){if(!data.segments.some(s=>s.id===id))return;selected=id;selectedSubsegmentId=subsegmentId;renderEditor();updateSegmentList();syncMobileTabLabel();drawScene()}
 function updateFittingsSummary(){
  const summary=fittings.summarize(data),target=$('fittingsSummary');
  const teeSpecNote=summary.byTeeType?.length?`<p class="route-help">Tees por especificación: ${summary.byTeeType.map(item=>`${item.count} × ${escapeHTML(item.label)}`).join(' · ')}</p>`:'';
  target.innerHTML=`<div class="tablewrap"><table class="data-table fittings-table"><thead><tr><th>Diámetro</th><th>Codos</th><th>Llaves</th><th>Terminales So/He</th><th data-tee-count>Tees</th></tr></thead><tbody>${summary.byDiameter.map(item=>`<tr><td>Ø ${diaLabel(item.diameter)}</td><td>${item.elbows}</td><td>${item.shutoffs}</td><td>${item.terminals}</td><td>${item.tees}</td></tr>`).join('')||'<tr><td colspan="5">No hay accesorios contabilizados.</td></tr>'}</tbody><tfoot><tr><th>Total</th><th>${summary.totals.elbows}</th><th>${summary.totals.shutoffs}</th><th>${summary.totals.terminals}</th><th>${summary.totals.tees}</th></tr></tfoot></table></div><p class="route-help">Codos por cambios de dirección (auto), incluidos los cambios entre tramos. Un terminal So/He por cada llave de paso, del mismo diámetro.</p>${summary.sourceDiameter?`<p class="route-help">El conjunto de abastecimiento se contabiliza con Ø ${diaLabel(summary.sourceDiameter)}, el diámetro del primer tramo.</p>`:''}${teeSpecNote}<p class="route-help">Las tees So/So/So incluyen las derivaciones automáticas de la red y las seleccionadas manualmente, agrupadas por diámetro de entrada sin duplicar.</p>`;
 }
 function renderApplianceRotateBar(){
  const bar=$('applianceRotateBar');
  if(!bar)return;
  const s=data.segments.find(x=>x.id===focusedApplianceSegmentId&&x.applianceConnected);
  if(!s){focusedApplianceSegmentId=null;bar.classList.add('hide');bar.innerHTML='';return}
  const rot=projectApi.normalizeDeviceRotation(s.deviceRotation);
  const title=s.device||applianceName(s.deviceType);
  bar.innerHTML=`<div class="appliance-rotate-head"><div class="appliance-rotate-title"><strong>${escapeHTML(title)}</strong><span class="appliance-rotate-meta">${escapeHTML(s.id)} · ${rot}°</span></div><button class="appliance-rotate-close" type="button" data-close-appliance-bar aria-label="Cerrar control de giro">×</button></div><div class="appliance-rotate-actions" role="group" aria-label="Girar artefacto en 4 direcciones">${APPLIANCE_ROTATIONS.map(([deg,label])=>`<button class="rot-btn ${deg===rot?'active':''}" type="button" data-appliance-rot="${deg}" aria-pressed="${deg===rot}">${escapeHTML(label)}</button>`).join('')}</div>`;
  bar.classList.remove('hide');
  bar.querySelector('[data-close-appliance-bar]')?.addEventListener('click',()=>{focusedApplianceSegmentId=null;renderApplianceRotateBar()});
  bar.querySelectorAll('[data-appliance-rot]').forEach(button=>button.addEventListener('click',()=>{
   s.deviceRotation=projectApi.normalizeDeviceRotation(button.dataset.applianceRot);
   refresh();
  }));
 }
 function refresh(editor=true){renderSourceAssembly();updateStats();updateSegmentList();if(editor)renderEditor();syncMobileTabLabel();renderApplianceRotateBar();updateFittingsSummary();optimization=findOptimization(data);updateAnalysis();updateVent();syncSourceCylinderButton();drawScene();persistDraft();recordHistory()}
 function addSegment(){
   if(data.sourceAssembly.cylinderCount<1){
    toast('Indica primero cuántos cilindros de 45 kg tendrá el conjunto');
    if(isCompactMobile())setMobileTab('mas');
    const count=$('sourceCylinderCount');
    count.closest('details').open=true;
    count.focus();
    return;
   }
   const origin=data.segments.find(s=>s.id===selected)||null;
   const start=origin?.endNode||'A';
   if(hasFreeExit(origin)){
   const end=suggestedNode(data.segments),id=segId(start,end);
   // Proponer bajada por el bastón vertical al iniciar una red nueva con 1 par de cilindros; en otros casos, continuación recta o rama perpendicular.
   const isSimpleStart=!origin&&data.segments.length===0&&regulatorCountForCylinders(data.sourceAssembly.cylinderCount)===1;
   const simpleFloor=isSimpleStart?sourceAssemblyApi.floorLevel(sourceAssemblyApi.layout(data.sourceAssembly)):0;
   const simpleDrop=Number((0-simpleFloor).toFixed(2));
   const preferSimpleDrop=isSimpleStart&&simpleDrop>=0.25;
   const dirs=origin?(countDepartures(data.segments,start)===0?[origin.dir,...Object.keys(directions)]:['+Z','-Z','+X','-X','+Y','-Y']):(preferSimpleDrop?['-Y','+X','+Z','-X','-Z','+Y']:['+X','+Z','-X','-Z','+Y','-Y']);
   for(const dir of [...new Set(dirs)])for(const length of (preferSimpleDrop&&dir==='-Y'?[simpleDrop,1,0.5,0.25]:[3,2,4,1.5,5])){
      const item={id,startNode:start,endNode:end,from:origin?.id||'ROOT',length,subsegments:[{id:'P1',length,dir}],accessories:[],endAccessories:{shutoff:false,diameterTransition:null,teeType:null},diameter:origin?.endAccessories?.diameterTransition?.toDiameter||origin?.diameter||9.525,dir,material:'cobre',elbows:0,tees:0,valves:0,device:'',applianceConnected:false,deviceType:'otro',deviceRotation:0,powerKw:0};
      try{validateRouteChange([...data.segments,item])}catch{continue}
      data.segments.push(item);selected=id;selectedSubsegmentId=null;refresh();setPage('modelo');if(isCompactMobile())setMobileTab('editar');$('ed-diameter').focus();toast('Tramo '+id+' conectado al nodo '+start);return;
   }
    toast('No se encontró espacio libre desde '+start+'; modifica la geometría de la red');
    return;
   }
   if(!canSplitSegment(origin)){
    toast('El tramo '+origin.id+' es demasiado corto (mínimo 0,02 m) para insertar una tee intermedia');
    return;
   }
   const splitBaseDir=origin.dir||'+X';
   const preferredDirs=directions[splitBaseDir]?.[0]!==0?['+Z','-Z','+Y','-Y','+X','-X']:directions[splitBaseDir]?.[2]!==0?['+X','-X','+Y','-Y','+Z','-Z']:['+Z','-Z','+X','-X','+Y','-Y'];
   for(const dir of preferredDirs)for(const length of [3,2,1.5,1,0.5,4]){
    let split;
    try{
     split=splitSegmentForBranch(data.segments,origin.id,{dir,length});
     validateRouteChange(split.segments);
    }catch{continue}
    data.segments=split.segments;selected=split.branch.id;selectedSubsegmentId=null;
    refresh();setPage('modelo');if(isCompactMobile())setMobileTab('editar');$('ed-diameter').focus();
    toast('Derivación creada en '+origin.id+' (nodo '+split.midNode+'): nuevo tramo '+split.branch.id);
    return;
   }
   toast('No se encontró espacio libre para derivar desde '+origin.id+'; ajusta longitudes o dirección');
 }
 function updateAnalysis(){let result=cache,eng=result.engineering||{},isRenouard=eng.method==='renouard';
   const basis=$('calcBasis');
   if(basis){
    const formulaLabel=isRenouard
     ?(eng.regime==='linear'?'Renouard lineal (baja presión <= 5 kPa)':'Renouard cuadrática (media presión > 5 kPa)')
     :'Modo Demo (Darcy-Weisbach con DI nominales heredados)';
    const paramsLabel=isRenouard
     ?`DI reales: ASTM B88 Tipo L (Cu) · ASTM A53 Sch 40 (Acero) · ISO 17484-1 (Multicapa ref.) · d=${format(eng.relativeDensity,2)} · PCS=${format(eng.pcsKwhM3,1)} kWh/m³ · fs=${format(eng.simultaneity,2)} · Le/L=${format(eng.fittingFactor,2)} · v máx=${format(eng.maxVelocityMs,0)} m/s. Sujeto a validación SEC.`
     :'Cálculo demostrativo heredado. Cambia a «Ingeniería · Renouard (DI real)» para usar diámetros interiores comerciales, simultaneidad y longitud equivalente.';
    basis.innerHTML=`<div class="calc-basis-info"><strong>Base de cálculo: ${escapeHTML(formulaLabel)}</strong><small>${escapeHTML(paramsLabel)}</small></div><div class="field calc-basis-switch"><label for="calcMethodAnalysis">Método activo</label><select id="calcMethodAnalysis"><option value="demo" ${!isRenouard?'selected':''}>Demo (Darcy-Weisbach legado)</option><option value="renouard" ${isRenouard?'selected':''}>Ingeniería · Renouard (DI real)</option></select></div>`;
    $('calcMethodAnalysis').onchange=e=>{data.engineering.method=e.target.value==='renouard'?'renouard':'demo';syncSettings();refresh()};
   }
   $('resultsTable').innerHTML=data.segments.map(t=>{const s=result.byId[t.id];if(!s)return '';const status=pressureStatus(s.loss,data.limitPa),innerInfo=isRenouard?` · DI ${format(s.innerDiameterMm,2)} mm`:'',lenInfo=isRenouard&&Math.abs(s.equivalentLength-s.length)>.01?`${format(s.length)} m (Le ${format(s.equivalentLength)} m)`:`${format(s.length)} m`,velClass=s.exceedsVelocityLimit?' class="color-red"':'';return `<tr><td><strong>${escapeHTML(s.id)}</strong><small>Ø ${diaLabel(s.diameter)}${innerInfo} · ${lenInfo}</small></td><td>${format(s.flow,2)} m³/h</td><td${velClass}>${format(s.velocity,2)} m/s${s.exceedsVelocityLimit?'<small>Excede máx.</small>':''}</td><td><strong class="color-${status}">${format(s.loss,1)} Pa</strong><small>Lineal ${format(s.friction,1)} + local ${format(s.localized,1)}</small></td><td>${format(s.pressure/1000,3)} kPa</td></tr>`}).join('');
   $('deviceTable').innerHTML=result.terminals.map(s=>{
    const dropStatus=pressureStatus(s.cumulative,data.limitPa);
    const status=s.insufficientPressure?'red':dropStatus;
    const dropMessage={yellow:'Dentro del límite',orange:'Cerca del límite',red:'Caída sobre el límite'}[dropStatus];
    const message=s.insufficientPressure?(s.exceedsDropLimit?dropMessage+' · Presión residual insuficiente':'Presión residual insuficiente'):dropMessage;
    return `<tr><td>${escapeHTML(s.device||s.id)}<small>${escapeHTML(s.id)}</small></td><td>${format(s.powerKw,1)} kW<small>${format(s.demand,3)} m³/h · ${data.gas}</small></td><td class="color-${dropStatus}">${format(s.cumulative,1)} Pa</td><td class="${s.insufficientPressure?'color-red':''}">${format(s.pressure/1000,3)} kPa</td><td><span class="pill ${status}">${message}</span></td></tr>`;
   }).join('')||'<tr><td colspan="5">Conecta un artefacto e ingresa su potencia en kW.</td></tr>';
   if(!optimization)return;let o=optimization;
   $('optimizerIntro').textContent=(o.original.badCount||o.original.velocityAlerts?.length)?pressureIncidents(o.original)+'. Se estudian incrementos de diámetro.':o.original.terminals.length?'Los artefactos evaluados tienen presión residual positiva y están dentro del límite de caída.':'Ingresa la potencia de un artefacto para evaluar la red.';
   const el=$('optimizationResults'),btn=$('applyOptimizer');
   if(!o.changes.length){el.innerHTML=`<div class="rec"><div class="rec-heading">Sin ajustes propuestos</div><div class="rec-foot">${o.original.badCount?'No se encontró una mejora con los diámetros explorados.':'Puedes modificar manualmente la red para explorar otros escenarios.'}</div></div>`;btn.disabled=true;return}
   btn.disabled=false;el.innerHTML=o.changes.map(c=>`<div class="rec"><div class="rec-heading">${escapeHTML(c.id)} · Cambio de tamaño nominal</div><div class="rec-diff">${diaLabel(c.from)} → ${diaLabel(c.to)}</div><div class="rec-foot">${isRenouard?`DI ${format(c.fromInnerMm,2)} → ${format(c.toInnerMm,2)} mm (${escapeHTML(pipeCatalog.STANDARDS[c.material]||c.material)}).`:'Equivalencia interior supuesta; confirmar el diámetro interno comercial real.'}</div></div>`).join('')+`<div class="rec"><div class="rec-heading">Resultado estimado de la propuesta</div><div class="rec-diff">${format(o.original.worst,1)} → ${format(o.result.worst,1)} Pa</div><div class="rec-foot">Reducción del peor recorrido: ${format(o.improved,1)} Pa · Puntos con alerta: ${o.original.badCount} → ${o.result.badCount}${o.result.badCount?' · '+pressureIncidents(o.result):''}</div></div>`;
 }
 function applyOptimization(){
  if(!optimization?.changes.length)return;
  const segments=withOptimizedDiameters(data.segments,optimization.overrides);
  try{
   validateNetwork(segments);
   validateDiameterConnections(segments,data.segments);
  }catch(error){toast('Propuesta rechazada: '+error.message);return}
  data.segments=segments;
  refresh();
  toast('Diámetros aplicados al proyecto de demostración');
 }
 function syncVentLegacyDims(){
  const first=data.vent.sectors?.[0];
  if(!first)return;
  data.vent.length=first.length;data.vent.width=first.width;data.vent.height=first.height;
 }
 function renderVentSectors(){
  if(!Array.isArray(data.vent.sectors)||!data.vent.sectors.length){
   data.vent.sectors=[{id:'S1',name:'Sector 1',length:safe(data.vent.length,0,1e7,0),width:safe(data.vent.width,0,1e7,0),height:safe(data.vent.height,0,1e7,0)}];
  }
  const list=$('ventSectorsList'),addSectorBtn=$('addVentSectorBtn');
  if(addSectorBtn){
   addSectorBtn.disabled=data.vent.sectors.length>=MAX_VENT_SECTORS;
   addSectorBtn.onclick=()=>{
    if(data.vent.sectors.length>=MAX_VENT_SECTORS){toast('Máximo '+MAX_VENT_SECTORS+' sectores por recinto');return}
    const nextIndex=data.vent.sectors.length+1;
    const refHeight=data.vent.sectors.at(-1)?.height??data.vent.height??2.4;
    data.vent.sectors.push({id:'S'+nextIndex,name:'Sector '+nextIndex,length:2,width:2,height:refHeight});
    syncVentLegacyDims();renderVentSectors();updateVent();persistDraft();recordHistory();
    toast('Sector '+nextIndex+' agregado al recinto');
   };
  }
  if(!list)return;
  const single=data.vent.sectors.length<=1;
  list.innerHTML=data.vent.sectors.map((sector,index)=>{
   const area=Number(sector.length||0)*Number(sector.width||0),vol=area*Number(sector.height||0);
   return `<div class="vent-sector-card" data-sector-index="${index}">
     <div class="vent-sector-top">
       <div class="field"><label for="sector-name-${index}">Sector ${index+1}</label><input id="sector-name-${index}" type="text" maxlength="40" value="${escapeHTML(sector.name||('Sector '+(index+1)))}" data-sector-idx="${index}" data-sector-key="name"></div>
       <button class="btn btn-small route-remove" type="button" data-sector-remove="${index}" aria-label="Eliminar sector ${index+1}" ${single?'disabled':''}>×</button>
     </div>
     <div class="vent-sector-dims">
       <div class="field"><label for="sector-len-${index}">Largo (m)</label><input id="sector-len-${index}" type="number" inputmode="decimal" min="0" step="0.1" value="${escapeHTML(sector.length)}" data-sector-idx="${index}" data-sector-key="length"></div>
       <div class="field"><label for="sector-wid-${index}">Ancho (m)</label><input id="sector-wid-${index}" type="number" inputmode="decimal" min="0" step="0.1" value="${escapeHTML(sector.width)}" data-sector-idx="${index}" data-sector-key="width"></div>
       <div class="field"><label for="sector-hei-${index}">Alto (m)</label><input id="sector-hei-${index}" type="number" inputmode="decimal" min="0" step="0.1" value="${escapeHTML(sector.height)}" data-sector-idx="${index}" data-sector-key="height"></div>
     </div>
     <div class="vent-sector-foot"><span>Área: <strong>${format(area,2)} m²</strong></span><span>Volumen: <strong>${format(vol,2)} m³</strong></span></div>
   </div>`;
  }).join('');
  list.querySelectorAll('[data-sector-key]').forEach(input=>{
   input.addEventListener('change',e=>{
    const idx=Number(e.target.dataset.sectorIdx),key=e.target.dataset.sectorKey,sector=data.vent.sectors[idx];
    if(!sector)return;
    sector[key]=key==='name'?(e.target.value.trim()||('Sector '+(idx+1))):safe(e.target.value,0,1e7,sector[key]);
    syncVentLegacyDims();renderVentSectors();updateVent();persistDraft();recordHistory();
   });
  });
  list.querySelectorAll('[data-sector-remove]').forEach(btn=>{
   btn.addEventListener('click',()=>{
    if(data.vent.sectors.length<=1)return;
    const idx=Number(btn.dataset.sectorRemove);
    data.vent.sectors.splice(idx,1);
    data.vent.sectors=data.vent.sectors.map((s,i)=>({...s,id:'S'+(i+1)}));
    syncVentLegacyDims();renderVentSectors();updateVent();persistDraft();recordHistory();
    toast('Sector eliminado del recinto');
   });
  });
 }
 function initVentFields(){const ids={roomName:'name',roomPower:'power',ventHigh:'high',ventLow:'low',refHigh:'refHigh',refLow:'refLow'};
  for(const [id,key] of Object.entries(ids)){$(id).value=data.vent[key];$(id).onchange=e=>{data.vent[key]=key==='name'?e.target.value:safe(e.target.value,0,1e7,data.vent[key]);updateVent();persistDraft();recordHistory()}}
  renderVentSectors();
  const cat=$('roomApplianceCategory');
  if(cat){cat.value=data.vent.applianceCategory||'manual';cat.onchange=e=>{data.vent.applianceCategory=e.target.value;updateVent();persistDraft();recordHistory()}}
  const applyBtn=$('applyVentReference');
  if(applyBtn){applyBtn.onclick=()=>{
   const ref=hydraulics.ventilationReference(data.vent.applianceCategory,data.vent.power);
   if(!ref){toast('Selecciona un tipo de artefacto distinto de referencia manual');cat?.focus();return}
   data.vent.refHigh=ref.highCm2;data.vent.refLow=ref.lowCm2;
   $('refHigh').value=ref.highCm2;$('refLow').value=ref.lowCm2;
   updateVent();persistDraft();recordHistory();
   toast('Referencias orientativas aplicadas ('+ref.highCm2+' / '+ref.lowCm2+' cm²)');
  }}
 }
 function updateVent(){const v=data.vent,totals=ventTotals(v),deficitHigh=Math.max(0,v.refHigh-v.high),deficitLow=Math.max(0,v.refLow-v.low);
  const sectorsSummary=$('ventSectorsSummary');
  if(sectorsSummary)sectorsSummary.textContent=`${totals.count} ${totals.count===1?'sector':'sectores'} · ${format(totals.areaM2,2)} m² · ${format(totals.volumeM3,2)} m³`;
  const dimsDesc=totals.count>1?`Suma de ${totals.count} sectores`:'Largo × ancho × alto';
  $('ventMetrics').innerHTML=`<div class="vent-row"><div><div class="vent-title">Superficie total del recinto</div><div class="vent-desc">${dimsDesc}</div></div><div class="vent-val">${format(totals.areaM2,2)} m²</div></div><div class="vent-row"><div><div class="vent-title">Volumen total del recinto</div><div class="vent-desc">${dimsDesc}</div></div><div class="vent-val">${format(totals.volumeM3,2)} m³</div></div><div class="vent-row"><div><div class="vent-title">Potencia declarada</div><div class="vent-desc">Solo dato informativo</div></div><div class="vent-val">${format(v.power)} kW</div></div><div class="vent-row"><div><div class="vent-title">Abertura superior</div><div class="vent-desc">Comparación con referencia</div></div><div class="vent-val ${deficitHigh?'color-red':'color-green'}">${deficitHigh?'Faltan '+format(deficitHigh,0):'Referencia cubierta'}<div style="font-size:10px;font-weight:500">${deficitHigh?'cm²':' '}</div></div></div><div class="vent-row"><div><div class="vent-title">Abertura inferior</div><div class="vent-desc">Comparación con referencia</div></div><div class="vent-val ${deficitLow?'color-red':'color-green'}">${deficitLow?'Faltan '+format(deficitLow,0):'Referencia cubierta'}<div style="font-size:10px;font-weight:500">${deficitLow?'cm²':' '}</div></div></div>`;
  $('ventBars').innerHTML=[['Superior',v.high,v.refHigh],['Inferior',v.low,v.refLow]].map(([label,a,b])=>`<div class="bar-block"><div class="bar-title"><span>${label} · ${format(a,0)} / ${format(b,0)} cm²</span><strong>${b?format(a/b*100,0):'—'}${b?' %':''}</strong></div><div class="bar-bg"><div class="bar-fill ${a<b?'fail':''}" style="width:${b?Math.min(100,100*a/b):100}%"></div></div></div>`).join('');
  const refNote=$('ventReferenceNote');
  if(refNote){
   const ref=hydraulics.ventilationReference(v.applianceCategory,v.power);
   refNote.className='route-help'+(ref?.exceeds70Kw?' color-red':'');
   refNote.textContent=ref?ref.note:'Modo manual: ingresa las áreas mínimas exigidas o elige una categoría para estimar valores referenciales D.S. 66.';
  }
 }
 function setPage(p){
  page=p;
  $('pageTitle').textContent={modelo:'Red de gas',calculo:'Cálculo de presión',ventilacion:'Ventilación'}[p];
  $('stats').classList.toggle('hide',p==='ventilacion');
  for(const section of ['modelo','calculo','ventilacion'])$('page-'+section).classList.toggle('hide',section!==p);
  document.querySelectorAll('.navbtn[data-page]').forEach(button=>{
   const active=button.dataset.page===p;
   button.classList.toggle('active',active);
   if(active)button.setAttribute('aria-current','page');
   else button.removeAttribute('aria-current');
  });
  if(p==='modelo')requestAnimationFrame(drawScene);
  window.scrollTo({top:0,behavior:'instant'});
 }
 const mobileQuery=window.matchMedia?.('(max-width: 760px)');
 const isCompactMobile=()=>Boolean(mobileQuery?.matches);
 const actionsMenu=$('mobileActionsMenu'),modeloWorkspace=$('modeloWorkspace'),mobileTabs=$('mobileWorkspaceTabs');
 let mobileTab='tramos';
 function syncActionsMenuForViewport(){if(actionsMenu)actionsMenu.open=!isCompactMobile()}
 function syncMobileTabLabel(){const editTab=$('mobileEditTab');if(editTab)editTab.textContent=selected?'Editar · '+selected:'Editar'}
 function setMobileTab(tab){
  mobileTab=['tramos','editar','mas'].includes(tab)?tab:'tramos';
  if(modeloWorkspace)modeloWorkspace.dataset.mobileTab=mobileTab;
  mobileTabs?.querySelectorAll('[data-mobile-tab]').forEach(button=>{
   const active=button.dataset.mobileTab===mobileTab;
   button.classList.toggle('active',active);
   button.setAttribute('aria-selected',String(active));
  });
 }
 mobileTabs?.querySelectorAll('[data-mobile-tab]').forEach(button=>button.addEventListener('click',()=>setMobileTab(button.dataset.mobileTab)));
 if(actionsMenu){
  syncActionsMenuForViewport();
  mobileQuery?.addEventListener?.('change',()=>{syncActionsMenuForViewport();syncViewerInteractionMode();drawScene()});
  actionsMenu.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>{if(isCompactMobile())actionsMenu.open=false}));
  document.addEventListener('click',e=>{if(isCompactMobile()&&actionsMenu.open&&!actionsMenu.contains(e.target))actionsMenu.open=false});
 }
 function handleSceneSelect(id,subsegmentId=null,kind=null){
  const seg=data.segments.find(x=>x.id===id);
  if(kind==='appliance'&&seg?.applianceConnected){focusedApplianceSegmentId=id;selectSegment(id,subsegmentId);renderApplianceRotateBar();return}
  if(focusedApplianceSegmentId){focusedApplianceSegmentId=null;renderApplianceRotateBar()}
  selectSegment(id,subsegmentId);
  if(isCompactMobile())setMobileTab('editar');
 }
 const modelPanel=document.querySelector('.model-panel'),expandBtn=$('toggleViewerExpand');
 const isMobileViewerLocked=()=>isCompactMobile()&&!modelPanel?.classList.contains('viewer-expanded');
 function syncViewerInteractionMode(){
  const help=$('viewerHelp');
  if(!help)return;
  help.textContent=isMobileViewerLocked()
   ?'Vista estática de toda la red. Toca una tubería para editarla o pulsa Expandir para mover y acercar el modelo 3D.'
   :'Arrastra desde cualquier punto para girar alrededor de ese lugar; pellizca o arrastra con dos dedos para acercar y desplazar, y toca una tubería para editarla. Doble clic o doble toque centra en ese punto.';
 }
 const sceneOptions={getProject:()=>data,getSimulation:()=>cache,getSelected:()=>selected,getSelectedSubsegment:()=>selectedSubsegmentId,getPage:()=>page,onSelect:handleSceneSelect,onBackgroundClick:()=>{if(focusedApplianceSegmentId){focusedApplianceSegmentId=null;renderApplianceRotateBar()}},pressureStatus,applianceName,diaLabel,isNavigationLocked:isMobileViewerLocked};
 let scene;
 if(window.THREE&&view.createThreeScene){
  try{scene=view.createThreeScene(sceneOptions)}catch(error){console.warn('Visor Three.js no disponible; usando respaldo Canvas 2D:',error.message)}
 }
 scene??=createScene(sceneOptions);
 const {drawScene}=scene;
 function syncSourceCylinderButton(){const button=$('toggleSourceCylinders');if(!button)return;const visible=scene.areSourceCylindersVisible(),hasCylinders=Number(data.sourceAssembly?.cylinderCount)>0;button.hidden=!hasCylinders;button.textContent=visible?'Ocultar cilindros':'Mostrar cilindros';button.setAttribute('aria-pressed',String(visible));button.title=visible?'Ocultar cilindros de gas en el visor 3D':'Mostrar cilindros de gas en el visor 3D'}
 $('toggleSourceCylinders').onclick=()=>{scene.setSourceCylindersVisible(!scene.areSourceCylindersVisible());syncSourceCylinderButton()};
 function downloadIso(name,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.download=name;a.href=url;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000)}
 function isoExportName(extension){const d=new Date(),date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');return 'gasplan-plano-a2-'+date+'.'+extension;}
 function downloadIsoSvg(){try{downloadIso(isoExportName('svg'),new Blob([exportIsoSvg()],{type:'image/svg+xml;charset=utf-8'}));
  toast('Plano SVG A2 completo generado en una hoja')
 }catch(err){toast('No se pudo generar el plano: '+err.message)}}
 async function downloadIsoPdf(){const button=$('exportPdfBtn');try{button.disabled=true;button.textContent='Generando PDF A2…';
  const pages=[exportIsoSvg()];
  const pdf=await pdfExport.createPdfFromSvgs(pages);
  downloadIso(isoExportName('pdf'),pdf);toast('Plano PDF A2 generado ('+pages.length+' lámina'+(pages.length>1?'s':'')+')');
  }catch(err){toast('No se pudo exportar el PDF: '+err.message)}finally{button.disabled=false;button.textContent='Descargar PDF'}}
 function downloadIsoDxf(){try{
  const pages=[exportIsoSvg()];
  const dxf=cadExport.svgA2ToDxf(pages);
  // El R12 declara ANSI_1252; no debe codificarse como UTF-8, o los textos aparecerán corruptos.
  const bytes=Uint8Array.from(dxf,c=>c.charCodeAt(0)&255);
  downloadIso(isoExportName('dxf'),new Blob([bytes],{type:'application/dxf'}));
  toast('DXF R12 editable descargado ('+pages.length+' lámina'+(pages.length>1?'s':'')+' A2 en espacio modelo)');
 }catch(err){toast('No se pudo exportar DXF: '+err.message);}}
 function openDwgInstructions(){
  alert('La demo NO descarga DWG nativo.\n\n1. Pulsa «DXF · texto editable (AutoCAD)».\n2. Abre el DXF en AutoCAD y selecciona la pestaña Modelo.\n3. Si parece vacío, ejecuta ZOOM + Enter + E + Enter (Extensión).\n4. Usa Guardar como (SAVEAS) y elige Dibujo de AutoCAD (*.DWG).\n\nEl DXF conserva geometría y textos en capas editables. La demo web todavía no convierte archivos directamente a DWG.');
 }

 function downloadTextDxf(){try{
  const pages=[exportIsoSvg()];
  const {content,textCount}=cadExport.svgA2ToEditableTextDxf(pages);
  // DXF AC1015 usa ANSI 1252. Los textos SVG ya normalizados son caracteres latinos.
  const bytes=Uint8Array.from(content,c=>c.charCodeAt(0)&255);
  downloadIso(isoExportName('dxf').replace('.dxf','-texto-editable.dxf'),new Blob([bytes],{type:'application/dxf'}));
  toast('DXF texto AutoCAD generado: '+textCount+' rótulos MTEXT editables');
 }catch(err){toast('Error al exportar DXF con texto editable: '+err.message);}}
 $('exportEditableTextDxfBtn').onclick=downloadTextDxf;

 $('exportDxfBtn').onclick=downloadIsoDxf;
 $('exportDwgBtn').onclick=openDwgInstructions;

 $('exportSvgBtn').onclick=downloadIsoSvg;
 $('exportPdfBtn').onclick=downloadIsoPdf;

 function formatSavedDate(iso){
  if(!iso)return '';
  const date=new Date(iso);
  if(Number.isNaN(date.getTime()))return '';
  return date.toLocaleString('es-CL',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
 }
 function closeProjectsModal(){$('projectsModal')?.classList.add('hide')}
 function loadProjectIntoWorkspace(nextProject,{projectId=null,resetView=true,message=''}={}){
  const restored=normalizeProject({...nextProject,format:projectApi.FORMAT});
  data=restored;
  activeProjectId=projectId||null;
  setActiveProjectId(activeProjectId);
  selected=diameterConflicts(data.segments)[0]?.parentId??data.segments[0]?.id??null;
  selectedSubsegmentId=null;
  focusedApplianceSegmentId=null;
  if(resetView)scene.resetCamera(false);
  syncSettings();initVentFields();refresh();
  history.reset(snapshotState());syncHistoryButtons();
  setPage('modelo');
  if(isCompactMobile())setMobileTab('tramos');
  if(message)toast(message);
 }
 function renderProjectsList(){
  const list=$('savedProjectsList'),subtitle=$('projectsModalSubtitle');
  if(!list)return;
  let items=[];
  try{items=listProjects()}catch(error){
   list.innerHTML=`<div class="saved-projects-empty"><strong>No se pudieron leer los proyectos guardados</strong><span>${escapeHTML(error.message)}</span></div>`;
   return;
  }
  if(subtitle){
   subtitle.textContent=items.length
    ?`${items.length} ${items.length===1?'proyecto guardado':'proyectos guardados'} por separado en este dispositivo.`
    :'Cada proyecto se guarda por separado en este dispositivo.';
  }
  if(!items.length){
   list.innerHTML='<div class="saved-projects-empty"><strong>No hay proyectos guardados todavía</strong><span>Pulsa «Guardar proyecto» para guardar el trabajo actual en esta lista, o importa un archivo JSON.</span></div>';
   return;
  }
  list.innerHTML=items.map(entry=>{
   const isCurrent=entry.id===activeProjectId;
   const details=[
    entry.address||null,
    entry.gas,
    entry.segmentCount+' '+(entry.segmentCount===1?'tramo':'tramos'),
    entry.powerKw>0?format(entry.powerKw,1)+' kW':null,
    formatSavedDate(entry.updatedAt)
   ].filter(Boolean).join(' · ');
   return `<div class="saved-project-card ${isCurrent?'is-active':''}" data-project-id="${escapeHTML(entry.id)}">
     <div class="saved-project-main">
       <div class="saved-project-title-row">
         <span class="saved-project-name">${escapeHTML(entry.name)}</span>
         ${isCurrent?'<span class="saved-project-badge">Abierto</span>':''}
       </div>
       <div class="saved-project-meta">${escapeHTML(details)}</div>
     </div>
     <div class="saved-project-actions">
       <button class="btn btn-small ${isCurrent?'':'btn-primary'}" type="button" data-open-project="${escapeHTML(entry.id)}">${isCurrent?'Recargar':'Abrir'}</button>
       <button class="btn btn-small btn-danger" type="button" data-delete-project="${escapeHTML(entry.id)}">Eliminar</button>
     </div>
   </div>`;
  }).join('');
  list.querySelectorAll('[data-open-project]').forEach(btn=>btn.addEventListener('click',()=>{
   const id=btn.dataset.openProject;
   try{
    const saved=loadSavedProject(id);
    if(!saved){toast('El proyecto seleccionado ya no existe');renderProjectsList();return}
    closeProjectsModal();
    loadProjectIntoWorkspace(saved.project,{projectId:saved.id,resetView:true,message:'Proyecto «'+saved.project.name+'» abierto'});
   }catch(error){toast('No se pudo abrir el proyecto: '+error.message)}
  }));
  list.querySelectorAll('[data-delete-project]').forEach(btn=>btn.addEventListener('click',()=>{
   const id=btn.dataset.deleteProject,target=items.find(item=>item.id===id);
   if(!confirm('¿Eliminar el proyecto «'+(target?.name||'sin nombre')+'»? Esta acción no afecta el archivo actual en pantalla hasta que abras otro.'))return;
   try{
    deleteProjectEntry(id);
    if(activeProjectId===id)activeProjectId=null;
    renderProjectsList();
    toast('Proyecto eliminado de la biblioteca local');
   }catch(error){toast('No se pudo eliminar: '+error.message)}
  }));
 }
 function openProjectsModal(){
  if(actionsMenu&&isCompactMobile())actionsMenu.open=false;
  renderProjectsList();
  $('projectsModal')?.classList.remove('hide');
  $('closeProjectsModal')?.focus({preventScroll:true});
 }
 function handleNewProject(){
  closeProjectsModal();
  if(actionsMenu&&isCompactMobile())actionsMenu.open=false;
  const rawName=prompt('Nombre del nuevo proyecto (se iniciará desde cero):','Nuevo proyecto');
  if(rawName===null)return;
  loadProjectIntoWorkspace(createBlankProject(rawName),{projectId:null,resetView:true,message:'Nuevo proyecto iniciado desde cero'});
 }
 function handleSaveProject(){
  if(actionsMenu&&isCompactMobile())actionsMenu.open=false;
  try{
   if(!activeProjectId){
    const suggested=(data.name&&data.name.trim())||'Nuevo proyecto';
    const rawName=prompt('Nombre para guardar este proyecto:',suggested);
    if(rawName===null)return;
    const cleanName=rawName.trim().slice(0,80)||suggested;
    data.name=cleanName;
    syncSheetFields();
   }
   const saved=saveProjectEntry(data,{id:activeProjectId});
   activeProjectId=saved.id;
   setActiveProjectId(saved.id);
   persistDraft();
   const status=$('draftStatus');
   if(status){
    const time=new Date(saved.updatedAt).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'});
    status.textContent='Guardado en proyectos · '+time;
   }
   if(!$('projectsModal')?.classList.contains('hide'))renderProjectsList();
   toast('Proyecto «'+saved.name+'» guardado');
  }catch(error){toast('No se pudo guardar el proyecto: '+error.message)}
 }
 $('addBtn').onclick=addSegment;$('applyOptimizer').onclick=applyOptimization;
 $('newProjectBtn').onclick=handleNewProject;
 $('modalNewProjectBtn').onclick=handleNewProject;
 $('openProjectsBtn').onclick=openProjectsModal;
 $('saveProjectBtn').onclick=handleSaveProject;
 $('closeProjectsModal').onclick=closeProjectsModal;
 $('projectsModal')?.addEventListener('click',e=>{if(e.target===$('projectsModal'))closeProjectsModal()});
 $('restartBtn').onclick=()=>{if(!confirm('¿Cargar el proyecto de ejemplo? Los cambios no guardados del proyecto en pantalla se reemplazarán.'))return;closeProjectsModal();loadProjectIntoWorkspace(defaults(),{projectId:null,resetView:true,message:'Ejemplo restaurado'})};
 document.querySelectorAll('.navbtn[data-page]').forEach(b=>b.onclick=()=>setPage(b.dataset.page));
 $('calcMethod').onchange=e=>{data.engineering.method=e.target.value==='renouard'?'renouard':'demo';syncSettings();refresh()};
 $('simultaneityFactor').onchange=e=>{data.engineering.simultaneity=safe(e.target.value,.1,1,data.engineering.simultaneity);e.target.value=data.engineering.simultaneity;refresh(false)};
 $('fittingFactor').onchange=e=>{data.engineering.fittingFactor=safe(e.target.value,1,2,data.engineering.fittingFactor);e.target.value=data.engineering.fittingFactor;refresh(false)};
 $('maxVelocity').onchange=e=>{data.engineering.maxVelocityMs=safe(e.target.value,1,40,data.engineering.maxVelocityMs);e.target.value=data.engineering.maxVelocityMs;refresh(false)};
 $('gasDensity').onchange=e=>{data.engineering.gasDensity=e.target.value===''?null:safe(e.target.value,.3,3.5,null);e.target.value=data.engineering.gasDensity??'';refresh(false)};
 $('gasPcs').onchange=e=>{data.engineering.gasPcsKwhM3=e.target.value===''?null:safe(e.target.value,3,50,null);e.target.value=data.engineering.gasPcsKwhM3??'';refresh()};
 $('gasType').onchange=e=>{data.gas=e.target.value;syncSettings();refresh()};$('supplyPressure').onchange=e=>{data.supplyKpa=safe(e.target.value,.1,500,data.supplyKpa);e.target.value=data.supplyKpa;syncSettings();refresh(false)};$('limitDrop').onchange=e=>{data.limitPa=safe(e.target.value,1,20000,data.limitPa);e.target.value=data.limitPa;refresh(false)};
 $('exportBtn').onclick=()=>{const slug=(data.name||'gasplan-proyecto').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'gasplan-proyecto';const blob=new Blob([exportProject(data)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=slug+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);toast('Archivo JSON generado')};
 $('importBtn').onclick=()=>$('fileInput').click();
 $('fileInput').onchange=async(e)=>{const f=e.target.files?.[0];if(!f)return;
   try{
     const obj=normalizeProject(JSON.parse(await f.text()));
     closeProjectsModal();
     loadProjectIntoWorkspace(obj,{projectId:null,resetView:true,message:'Proyecto importado. Revisa los avisos del modelo si aparecen.'});
   }catch(err){toast('Proyecto rechazado: '+err.message)}e.target.value='';
 };
 function syncSettings(){
  data.engineering??=projectApi.defaultEngineering();
  const eng=data.engineering,isRenouard=eng.method==='renouard',refGas=hydraulics.RENOUARD_GAS_REF[data.gas]||hydraulics.RENOUARD_GAS_REF.GLP;
  $('calcMethod').value=eng.method;
  $('gasType').value=data.gas;$('supplyPressure').value=data.supplyKpa;$('limitDrop').value=data.limitPa;
  $('engineeringParams').classList.toggle('hide',!isRenouard);
  $('simultaneityFactor').value=eng.simultaneity;
  $('fittingFactor').value=eng.fittingFactor;
  $('maxVelocity').value=eng.maxVelocityMs;
  $('gasDensity').value=eng.gasDensity??'';
  $('gasDensity').placeholder=format(refGas.relativeDensity,2);
  $('gasPcs').value=eng.gasPcsKwhM3??'';
  $('gasPcs').placeholder=format(refGas.pcsKwhM3,1);
  const warn=$('simulationWarn');
  if(warn){
   warn.textContent=isRenouard
    ?'Cálculo con Renouard ('+(data.supplyKpa<=5?'lineal <= 5 kPa':'cuadrática > 5 kPa')+'), diámetros interiores reales (ASTM B88 L / ASTM A53 Sch 40 / ISO 17484-1 ref.) y parámetros de gas configurables. Sujeto a validación técnica profesional antes de tramitación SEC.'
    :'Simulación demostrativa con diámetros interiores equivalentes, densidades constantes y coeficientes de accesorios supuestos. Para diseño real se requiere verificar los datos de la tubería y los requisitos aplicables.';
  }
  syncSheetFields();
 }
 function syncSheetFields(){data.sheet??={address:'',owner:'',installer:'',license:'',code:'GP-ISO-001'};
  const pairs={sheetTitle:['name'],sheetAddress:['sheet','address'],sheetOwner:['sheet','owner'],sheetInstaller:['sheet','installer'],sheetLicense:['sheet','license'],sheetCode:['sheet','code']};
   $('projectName').textContent=data.name.trim()||'Proyecto sin nombre';
   for(const [id,keys] of Object.entries(pairs)){
    $(id).value=keys.length===1?(data.name||''):(data.sheet[keys[1]]||'');
    $(id).oninput=e=>{
     if(keys.length===1){
      data.name=e.target.value;
      $('projectName').textContent=data.name.trim()||'Proyecto sin nombre';
     }else data.sheet[keys[1]]=e.target.value;
     persistDraft();
    };
    $(id).onchange=()=>recordHistory();
   }
 }

 function handleUndo(){restoreSnapshot(history.undo(),'Cambio deshecho')}
 function handleRedo(){restoreSnapshot(history.redo(),'Cambio rehecho')}
 $('undoBtn')?.addEventListener('click',handleUndo);
 $('redoBtn')?.addEventListener('click',handleRedo);

 function setViewerExpanded(expanded){
  if(!modelPanel||!expandBtn)return;
  modelPanel.classList.toggle('viewer-expanded',expanded);
  document.body.classList.toggle('viewer-lock',expanded);
  expandBtn.setAttribute('aria-pressed',String(expanded));
  expandBtn.textContent=expanded?'Salir':'Expandir';
  syncViewerInteractionMode();
  if(!expanded&&isCompactMobile())scene.resetCamera(false);
  requestAnimationFrame(drawScene);
 }
 expandBtn?.addEventListener('click',()=>setViewerExpanded(!modelPanel.classList.contains('viewer-expanded')));

 let swReady=false,deferredInstallPrompt=null;
 const isStandaloneApp=()=>window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone===true;
 const isIosSafari=()=>/iphone|ipad|ipod/i.test(navigator.userAgent)&&!/crios|fxios|edgios/i.test(navigator.userAgent);
 function updateNetworkStatus(){
  const el=$('networkStatus');
  if(!el)return;
  if(!navigator.onLine){
   el.textContent='Sin conexión · modo offline';
   el.classList.add('is-offline');
  }else{
   el.classList.remove('is-offline');
   el.textContent=swReady?'Listo sin conexión':'';
  }
 }
 window.addEventListener('online',updateNetworkStatus);
 window.addEventListener('offline',updateNetworkStatus);

 const installBtn=$('installAppBtn');
 if(installBtn&&!isStandaloneApp()&&isIosSafari())installBtn.hidden=false;
 window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault();
  deferredInstallPrompt=e;
  if(installBtn&&!isStandaloneApp())installBtn.hidden=false;
 });
 window.addEventListener('appinstalled',()=>{
  deferredInstallPrompt=null;
  if(installBtn)installBtn.hidden=true;
  toast('GasPlan 3D instalada en este dispositivo');
 });
 installBtn?.addEventListener('click',async()=>{
  if(deferredInstallPrompt){
   deferredInstallPrompt.prompt();
   const choice=await deferredInstallPrompt.userChoice.catch(()=>null);
   if(choice?.outcome==='accepted')installBtn.hidden=true;
   deferredInstallPrompt=null;
   return;
  }
  if(isIosSafari())toast('En Safari: toca Compartir y luego «Agregar a pantalla de inicio».');
 });

 if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost'||location.hostname==='127.0.0.1')){
  const hadController=Boolean(navigator.serviceWorker.controller);
  let reloadingForUpdate=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
   if(!hadController||reloadingForUpdate)return;
   reloadingForUpdate=true;
   window.location.reload();
  });
  window.addEventListener('load',()=>{
   navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
    if(reg.active){swReady=true;updateNetworkStatus()}
    navigator.serviceWorker.ready.then(()=>{swReady=true;updateNetworkStatus()}).catch(()=>{});
    reg.update().catch(()=>{});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')reg.update().catch(()=>{})});
    window.addEventListener('online',()=>{reg.update().catch(()=>{})});
   }).catch(err=>console.warn('Service Worker no registrado:',err.message));
  });
 }

 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('projectsModal')?.classList.contains('hide')){closeProjectsModal();return}
  if(e.key==='Escape'&&modelPanel?.classList.contains('viewer-expanded')){setViewerExpanded(false);return}
  const active=document.activeElement;
  if(active&&(active.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(active.tagName)))return;
  if(!(e.ctrlKey||e.metaKey)||e.altKey)return;
  const key=e.key.toLowerCase();
  if(key==='z'&&!e.shiftKey&&history.canUndo()){e.preventDefault();handleUndo()}
  else if(((key==='y'&&!e.shiftKey)||(key==='z'&&e.shiftKey))&&history.canRedo()){e.preventDefault();handleRedo()}
 });

 syncSettings();initVentFields();refresh();syncViewerInteractionMode();initializing=false;syncHistoryButtons();updateNetworkStatus();if(recoveredDraft)toast('Borrador local recuperado automáticamente');window.addEventListener('resize',()=>requestAnimationFrame(drawScene));
})();
