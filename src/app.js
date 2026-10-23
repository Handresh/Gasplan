(()=>{'use strict';
 const $=id=>document.getElementById(id);
 const directions={'+X':[1,0,0],'-X':[-1,0,0],'+Z':[0,0,1],'-Z':[0,0,-1],'+Y':[0,1,0],'-Y':[0,-1,0]};
 const directionNames={'+X':'Horizontal · Derecha','-X':'Horizontal · Izquierda','+Z':'Horizontal · Fondo','-Z':'Horizontal · Frente','+Y':'Vertical · Sube','-Y':'Vertical · Baja'};
 // Tamaños nominales solicitados. Los mm son un equivalente ficticio para la DEMO, NO dimensiones comerciales interiores.
 const diaOptions=[['3/8',9.525],['1/2',12.7],['3/4',19.05],['1',25.4],['2',50.8],['3',76.2]];
 const diameters=diaOptions.map(x=>x[1]);
 const diaLabel=mm=>(diaOptions.find(x=>Math.abs(x[1]-Number(mm))<.001)?.[0]||'?')+'"';
 const normalizeDiameter=mm=>Math.abs(Number(mm)-15.875)<.001?9.525:(diameters.find(x=>x>=Number(mm)-.001)??diameters.at(-1));
 const applianceTypes=[['calefon','Calefón'],['cocina','Cocina'],['calefactor','Calefactor'],['secadora','Secadora'],['horno','Horno'],['caldera','Caldera'],['banomaria','Baño maría'],['anafre','Anafre'],['otro','Otro artefacto']];
 const applianceName=type=>applianceTypes.find(x=>x[0]===type)?.[1]||'Artefacto';
 const inferApplianceType=name=>{const n=String(name||'').toLowerCase();return n.includes('calef')&&!n.includes('factor')?'calefon':n.includes('cocina')?'cocina':n.includes('calefactor')?'calefactor':n.includes('secadora')?'secadora':n.includes('horno')?'horno':n.includes('caldera')?'caldera':(n.includes('baño maría')||n.includes('bano maria')||n.includes('baño maria')||n.includes('banomaria'))?'banomaria':n.includes('anafre')?'anafre':'otro'};
 const pci=()=>data.gas==='GN'?9.5:25.3; // PCI supuesto (kWh/m³), no válido para especificar medidores ni dimensionar proyectos reales.
 const localDemand=s=>s.applianceConnected?safe(s.powerKw,0,5000,0)/pci():0;
 // Topología: una sola raíz A, tramos dirigidos entre nodos y hasta 2 salidas por nodo.
 // La etiqueta T-AB significa inicio A, fin B; sus ramales deben tener startNode B.
 const nodeName=i=>{let r='';for(let n=i+1;n>0;n=Math.floor((n-1)/26))r=String.fromCharCode(65+(n-1)%26)+r;return r};
 const nodeNumber=name=>{let n=0;for(const c of name)n=n*26+c.charCodeAt(0)-64;return n-1};
 const isNode=x=>/^[A-Z]+$/.test(String(x||''));
 const segId=(a,b)=>'T-'+a+b;
 const endMap=segments=>Object.fromEntries(segments.map(s=>[s.endNode,s]));
 const segmentForNode=(segments,n)=>segments.find(s=>s.endNode===n)||null;
 const countDepartures=(segments,n)=>segments.filter(s=>s.startNode===n).length;
 const teeCount=(segments,n)=>{const outs=countDepartures(segments,n),hasAppliance=!!segmentForNode(segments,n)?.applianceConnected;return outs+Number(hasAppliance)>=2?1:0};
 const vectorPoint=(p,dir,L)=>p.map((v,i)=>v+directions[dir][i]*L);
 const close3=(a,b,eps=1e-6)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))<eps;
 const within=(n,a,b,eps=1e-6)=>n>=Math.min(a,b)-eps && n<=Math.max(a,b)+eps;
 // Extremos globales se calculan una sola vez en función de los nodos, no de dibujos independientes.
 function topology(segments){
   const pos={A:[0,0,0]},edges={},processed=new Set();
   function travel(n){for(const t of segments.filter(s=>s.startNode===n)){
     if(processed.has(t.id))throw Error('La red contiene un ciclo');
     processed.add(t.id);const a=pos[n];if(!a)throw Error('Conexión desconectada: '+t.id);
     if(pos[t.endNode])throw Error('Un nodo tiene varias conexiones de entrada');
     pos[t.endNode]=vectorPoint(a,t.dir,t.length);
     edges[t.id]={start:a,end:pos[t.endNode],segment:t};travel(t.endNode);
   }}
   travel('A');if(processed.size!==segments.length)throw Error('Hay tramos desconectados del nodo A');
   return {pos,edges};
 }
 // Las tuberías de la demo son ortogonales X,Y,Z. Se detectan solapes colineales,
 // cruces 3D y puntos coincidentes sin nodo compartido. Solo es válida la unión en extremos con igual letra.
 function collision(a,b){const eps=1e-6;const aa=directions[a.segment.dir].findIndex(v=>v!==0),bb=directions[b.segment.dir].findIndex(v=>v!==0);
   const pa=a.start,qa=a.end,pb=b.start,qb=b.end;
   if(aa===bb){
     if([0,1,2].some(i=>i!==aa&&Math.abs(pa[i]-pb[i])>eps))return false;
     const lo=Math.max(Math.min(pa[aa],qa[aa]),Math.min(pb[aa],qb[aa]));
     const hi=Math.min(Math.max(pa[aa],qa[aa]),Math.max(pb[aa],qb[aa]));
     if(hi-lo>eps)return true;
     if(hi<lo-eps)return false;
     const pts=[['startNode',pa],['endNode',qa]],qts=[['startNode',pb],['endNode',qb]];
     return !pts.some(([ak,p])=>qts.some(([bk,q])=>close3(p,q)&&a.segment[ak]===b.segment[bk]));
   }
   const fixed=[0,1,2].find(i=>i!==aa&&i!==bb);
   if(Math.abs(pa[fixed]-pb[fixed])>eps)return false;
   if(!within(pb[aa],pa[aa],qa[aa])||!within(pa[bb],pb[bb],qb[bb]))return false;
   const at=[0,0,0];at[aa]=pb[aa];at[bb]=pa[bb];at[fixed]=pa[fixed];
   const aNode=close3(at,pa)?a.segment.startNode:close3(at,qa)?a.segment.endNode:null;
   const bNode=close3(at,pb)?b.segment.startNode:close3(at,qb)?b.segment.endNode:null;
   return !(aNode&&bNode&&aNode===bNode);
 }
 function clearance(a,b){
   const ax=directions[a.segment.dir].findIndex(v=>v!==0),bx=directions[b.segment.dir].findIndex(v=>v!==0);
   const gap=(v,x,y)=>Math.max(0,Math.min(x,y)-v,v-Math.max(x,y));
   const a0=a.start,a1=a.end,b0=b.start,b1=b.end;
   if(ax===bx){let sum=0;for(let k=0;k<3;k++){
     const d=k===ax?Math.max(0,Math.max(Math.min(a0[k],a1[k]),Math.min(b0[k],b1[k]))-Math.min(Math.max(a0[k],a1[k]),Math.max(b0[k],b1[k]))):a0[k]-b0[k];sum+=d*d}
     return Math.sqrt(sum);
   }
   const k=[0,1,2].find(i=>i!==ax&&i!==bx);
   return Math.hypot(gap(b0[ax],a0[ax],a1[ax]),gap(a0[bx],b0[bx],b1[bx]),a0[k]-b0[k]);
 }
 function validateNetwork(segments){
   if(segments.length>200)throw Error('La demo admite hasta 200 tramos');
   const ids=new Set(),endNodes=new Set();
   for(const t of segments){
     if(!isNode(t.startNode)||!isNode(t.endNode)||t.startNode===t.endNode||!directions[t.dir]||!(t.length>0&&t.length<=200))throw Error('Datos de nodo, dirección o longitud inválidos');
     if(t.id!==segId(t.startNode,t.endNode)||ids.has(t.id)||endNodes.has(t.endNode)||t.endNode==='A')throw Error('Hay tramos o nodos repetidos');
     ids.add(t.id);endNodes.add(t.endNode);
   }
   if(countDepartures(segments,'A')>1)throw Error('El nodo de alimentación A solo admite un tramo de salida');
   for(const t of segments){
     if(countDepartures(segments,t.endNode)>2)throw Error('El nodo '+t.endNode+' admite como máximo una tee de tres vías');
     if(countDepartures(segments,t.endNode)===2&&t.applianceConnected)throw Error('El nodo '+t.endNode+' tiene tres salidas incluyendo el artefacto. Divide la conexión en dos tees');
     const incoming=segmentForNode(segments,t.startNode);
     if(t.startNode==='A'){if(t.from!=='ROOT')throw Error('Origen raíz no válido')}
     else if(!incoming||incoming.id!==t.from)throw Error('Los tramos deben vincularse al nodo final del tramo de origen');
   }
   const topo=topology(segments),edges=Object.values(topo.edges);
   for(let i=0;i<edges.length;i++)for(let j=i+1;j<edges.length;j++){
     if(collision(edges[i],edges[j]))throw Error('Cruce o solapamiento entre '+edges[i].segment.id+' y '+edges[j].segment.id+'. Cambia dirección o longitud.');
     const u=edges[i].segment,v=edges[j].segment,shareNode=[u.startNode,u.endNode].some(n=>n===v.startNode||n===v.endNode);
     const radiusSum=(Number(u.diameter)+Number(v.diameter))/2000;
     if(!shareNode&&clearance(edges[i],edges[j])+1e-6<radiusSum)throw Error('Separación insuficiente entre '+u.id+' y '+v.id+' (diámetros ilustrativos).');
   }
   return topo;
 }
 function suggestedNode(segments){const used=new Set(['A',...segments.flatMap(s=>[s.startNode,s.endNode])]);for(let i=1;i<300;i++)if(!used.has(nodeName(i)))return nodeName(i);throw Error('No quedan identificadores disponibles')}
 function convertLegacy(obj){
   const edges=obj.segments,ids=new Map(edges.map(t=>[t.id,t])),connected=new Map([['ROOT',{node:'A',id:'ROOT'}]]);
   const remaining=new Set(ids.keys());let nodeIdx=1;
   while(remaining.size){let progress=false;
     for(const [oldId,t] of ids){if(!remaining.has(oldId)||!connected.has(t.from))continue;
       const parent=connected.get(t.from),start=parent.node,end=nodeName(nodeIdx++);
       t.startNode=start;t.endNode=end;t.id=segId(start,end);t.from=parent.id;
       connected.set(oldId,{node:end,id:t.id});remaining.delete(oldId);progress=true;
     }
     if(!progress)throw Error('La red anterior tiene un ciclo o un vínculo inexistente');
   }
   return obj;
 }
 const defaults=()=>({name:'Instalación demostrativa',sheet:{address:'',owner:'',installer:'',license:'',code:'GP-ISO-001'},gas:'GLP',supplyKpa:2.8,limitPa:150,vent:{name:'Cocina',length:4.5,width:3.4,height:2.4,power:24,high:120,low:220,refHigh:150,refLow:150},segments:[
 {id:'T-AB',startNode:'A',endNode:'B',from:'ROOT',length:8,diameter:9.525,dir:'+X',material:'cobre',elbows:2,tees:1,valves:1,device:'Distribuidor',applianceConnected:false,deviceType:'otro',powerKw:0},
 {id:'T-BC',startNode:'B',endNode:'C',from:'T-AB',length:5,diameter:9.525,dir:'+X',material:'cobre',elbows:2,tees:0,valves:1,device:'Calefón',applianceConnected:true,deviceType:'calefon',powerKw:20},
 {id:'T-BD',startNode:'B',endNode:'D',from:'T-AB',length:4,diameter:12.7,dir:'+Z',material:'cobre',elbows:3,tees:0,valves:1,device:'Cocina',applianceConnected:true,deviceType:'cocina',powerKw:14},
 {id:'T-CE',startNode:'C',endNode:'E',from:'T-BC',length:4,diameter:12.7,dir:'+Z',material:'cobre',elbows:1,tees:0,valves:1,device:'Calefactor',applianceConnected:true,deviceType:'calefactor',powerKw:10},
 {id:'T-DF',startNode:'D',endNode:'F',from:'T-BD',length:2,diameter:12.7,dir:'+Y',material:'cobre',elbows:1,tees:0,valves:1,device:'Secadora',applianceConnected:true,deviceType:'secadora',powerKw:6}
 ]});
 let data=defaults(), selected='T-AB', page='modelo', camera={yaw:-.64,pitch:.68,zoom:1}, cache={}, pointMap=[],hitAccessories=[], optimization=null;
 const safe=(v,min,max,def)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):def};
 const format=(n,k=1)=>Number(n).toLocaleString('es-CL',{minimumFractionDigits:k,maximumFractionDigits:k});
 const escapeHTML=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const gasProp=()=> data.gas==='GN'?{rho:.76,mu:1.1e-5}:{rho:2.0,mu:8.5e-6}; // aprox a 20°C, presión cercana a la atmosférica
 const roughness={cobre:1.5e-6,acero:1.5e-4,multicapa:1.5e-6};
 function simulate(overrides={}){
  const s=data.segments, byId=Object.fromEntries(s.map(x=>[x.id,x])),children={ROOT:[]};
  for(const x of s) { (children[x.from]??=[]).push(x.id); if(!children[x.id])children[x.id]=[]; }
  const g=gasProp(),q={},topo=validateNetwork(s),points={ROOT:[0,0,0]},out={},visiting=new Set();
  function flow(id){if(q[id]!==undefined)return q[id];if(visiting.has(id))return 0;visiting.add(id);let t=byId[id];let total=t?localDemand(t):0;for(const child of (children[id]||[]))total+=flow(child);visiting.delete(id);return q[id]=total;}
  for(const x of s)flow(x.id);
  function visit(id,dp){const t=byId[id];if(!t)return;const base=topo.pos[t.startNode],end=topo.pos[t.endNode];const L=safe(t.length,.1,200,1);points[id]=end;
   const D=safe(overrides[id]??t.diameter,2,100,12)/1000,A=Math.PI*D*D/4,Q=(q[id]||0)/3600,velocity=Q/A,Re=g.rho*velocity*D/g.mu,k=safe(t.elbows,0,30,0)*.9+teeCount(s,t.endNode)*1.8+safe(t.valves,0,30,0)*.25;
   const f=Re>0?(Re<2300?64/Re:Math.pow(-1.8*Math.log10(Math.pow((roughness[t.material]||1.5e-6)/D/3.7,1.11)+6.9/Re),-2)):0;
   const friction=f*(L/D)*g.rho*velocity*velocity/2,localized=k*g.rho*velocity*velocity/2,loss=friction+localized;
   out[id]={...t,tees:teeCount(s,t.endNode),demand:localDemand(t),diameter:(overrides[id]??t.diameter),start:base,end,flow:q[id]||0,velocity,reynolds:Re,loss,friction,localized,cumulative:dp+loss,pressure:data.supplyKpa*1000-dp-loss};
   for(const child of (children[id]||[]))visit(child,dp+loss);
  }
  for(const id of children.ROOT||[])visit(id,0);
  const terminals=s.filter(t=>t.applianceConnected && t.powerKw>0).map(t=>out[t.id]).filter(Boolean);
  const worst=Math.max(0,...terminals.map(t=>t.cumulative)),bad=terminals.filter(t=>t.cumulative>data.limitPa || t.pressure<=0);
  return {byId:out,terminals,worst,bad,badCount:bad.length,nodes:topo.pos,totalFlow:(children.ROOT||[]).reduce((a,id)=>a+(q[id]||0),0),points};
 }
 function modelScore(res){return res.terminals.reduce((sum,t)=>sum+Math.max(0,t.cumulative-data.limitPa),0)+res.worst*.002;}
 function findOptimization(){
  const original=simulate(),overrides={},steps=[];let current=original;
  for(let iter=0;iter<14 && current.badCount>0;iter++){
   const before=modelScore(current);let winner=null;
   for(const s of data.segments){const oldD=overrides[s.id]||s.diameter;const next=diameters.find(d=>d>oldD+1e-7);if(!next)continue;const candidate=simulate({...overrides,[s.id]:next});const impact=before-modelScore(candidate);if(impact<=.01)continue;
    // Asequibilidad ilustrativa: premiar resolver incidencias con pocos cambios.
    const value=impact/(1+0.15*(next-oldD));if(!winner||value>winner.value)winner={id:s.id,old:oldD,to:next,value,result:candidate};
   }
   if(!winner)break;overrides[winner.id]=winner.to;steps.push(winner);current=winner.result;
  }
  const changes=data.segments.filter(t=>overrides[t.id]!=null).map(t=>({id:t.id,from:t.diameter,to:overrides[t.id]}));
  return {original,result:current,changes,overrides,improved:original.worst-current.worst};
 }
 function toast(msg){let t=$('toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove('show'),2500)}
 function updateStats(){cache=simulate();$('metricSegments').textContent=data.segments.length;$('metricLength').textContent=format(data.segments.reduce((a,s)=>a+Number(s.length),0))+' m de tuberías';$('metricFlow').innerHTML=format(cache.totalFlow,2)+' <span class="unit">m³/h</span>';$('metricDrop').innerHTML=format(cache.worst,0)+' <span class="unit">Pa</span>';let r=$('metricResult');r.className='statvalue '+(cache.badCount?'color-red':'color-green');r.textContent=cache.badCount?'Revisar':'Dentro';$('metricResultFoot').textContent=cache.badCount?cache.badCount+' de '+cache.terminals.length+' puntos superan el umbral':cache.terminals.length+' puntos bajo el umbral';}
 function updateSegmentList(){const el=$('segmentList');el.innerHTML=data.segments.map((s,index)=>{const c=cache.byId[s.id],color=c?.loss>data.limitPa*.65?'color-red':c?.loss>data.limitPa*.18?'color-amber':'color-green';return `<button class="segment ${s.id===selected?'active':''}" data-segid="${escapeHTML(s.id)}"><span class="seg-num">${escapeHTML(s.startNode)}→${escapeHTML(s.endNode)}</span><span class="seg-main"><div class="seg-name">${escapeHTML(s.id)} <span style="color:#7393a6;font-weight:500">· ${escapeHTML(s.device||'Derivación')}</span></div><div class="seg-detail">${format(s.length)} m · Ø ${diaLabel(s.diameter)} · ${format(c?.flow||0,2)} m³/h</div></span><span class="seg-right"><div class="seg-pressure ${color}">${format(c?.loss||0,1)} Pa</div><div class="seg-cap">en el tramo</div></span></button>`}).join('')||'<p class="note">Agrega un tramo para comenzar.</p>';
  const parent=data.segments.find(s=>s.id===selected);const n=parent?.endNode||'A',depart=countDepartures(data.segments,n);$('connectionHint').innerHTML=parent?`<strong>Conexión desde nodo ${escapeHTML(n)}</strong> · ${depart===0?(parent?.applianceConnected?'Conexión a artefacto; admite una salida adicional':'Extremo libre'):depart===1?(parent?.applianceConnected?'Tee completa (artefacto + salida)':'Una salida; puedes crear una tee'):'Tee completa (dos salidas)'}<br><span>Nuevo tramo desde este extremo: T-${escapeHTML(n)}…. Para derivar desde otro nodo, selecciona el tramo que termina allí.</span>`:'<strong>Inicio en nodo A</strong> · Alimentación de la red';$('addBtn').disabled=depart>=(parent?(parent.applianceConnected?1:2):1);
  el.querySelectorAll('[data-segid]').forEach(b=>b.addEventListener('click',()=>selectSegment(b.dataset.segid)));
 }
 const field=(label,key,type='number',val='',extras='')=>`<div class="field"><label for="ed-${key}">${label}</label><input id="ed-${key}" data-edit="${key}" type="${type}" value="${escapeHTML(val)}" ${extras}></div>`;
 function renderEditor(){const s=data.segments.find(x=>x.id===selected),ed=$('editor');$('selectionTitle').textContent=s?.id||'Sin selección';if(!s){ed.innerHTML='<p class="inline-note">Selecciona un tramo o crea uno nuevo.</p>';return}
   const options=(list,value)=>list.map(([v,n])=>`<option value="${escapeHTML(v)}" ${String(v)===String(value)?'selected':''}>${escapeHTML(n)}</option>`).join('');
   const displayDevice=s.device||applianceName(s.deviceType),hasDevice=!!s.applianceConnected;
   ed.innerHTML=`<div class="field-grid">
   <div class="field wide"><label>Conectividad del tramo · origen → destino</label><div class="node-readout"><strong>${escapeHTML(s.id)}</strong> &nbsp; Nodo ${escapeHTML(s.startNode)} → Nodo ${escapeHTML(s.endNode)} <small>${s.from==='ROOT'?'Desde regulador de entrada':'Vinculado con '+escapeHTML(s.from)} · ${teeCount(data.segments,s.endNode)?'Tee automática en '+escapeHTML(s.endNode):countDepartures(data.segments,s.endNode)===1?'Continuación en '+escapeHTML(s.endNode):'Extremo libre '+escapeHTML(s.endNode)}</small></div></div>
   ${field('Longitud (m)','length','number',s.length,'min="0.1" max="200" step="0.1"')}
   <div class="field"><label for="ed-diameter">Diámetro nominal</label><select id="ed-diameter" data-edit="diameter">${options(diaOptions.map(([label,mm])=>[mm,label+'\"']),s.diameter)}</select></div>
   <div class="field"><label for="ed-dir">Dirección de trazado</label><select id="ed-dir" data-edit="dir">${options(Object.entries(directionNames),s.dir)}</select></div>
   <div class="field"><label for="ed-material">Material (rugosidad ilustrativa)</label><select id="ed-material" data-edit="material">${options([['cobre','Cobre'],['acero','Acero'],['multicapa','Multicapa']],s.material)}</select></div>
   ${field('Codos adicionales 90° (cant.)','elbows','number',s.elbows,'min="0" max="30" step="1"')}
   <div class="field"><label>Tees al final del tramo (auto)</label><div class="node-readout">${teeCount(data.segments,s.endNode)} · ${teeCount(data.segments,s.endNode)?'Derivación en nodo '+escapeHTML(s.endNode):'Sin derivación'}</div></div>
   ${field('Válvulas (cant.)','valves','number',s.valves,'min="0" max="30" step="1"')}
   <div class="field wide"><label for="ed-applianceConnected">¿Hay un artefacto conectado a este tramo?</label><select id="ed-applianceConnected" data-edit="applianceConnected">${options([['no','No'],['si','Sí']],hasDevice?'si':'no')}</select></div>
   ${hasDevice?`<div class="field"><label for="ed-deviceType">Tipo de artefacto</label><select id="ed-deviceType" data-edit="deviceType">${options(applianceTypes,s.deviceType)}</select></div>
   ${field('Potencia del artefacto (kW)','powerKw','number',s.powerKw,'min="0" max="5000" step="0.1" required')}
   <div class="field wide"><label for="ed-device">Nombre / etiqueta del artefacto</label><input id="ed-device" data-edit="device" type="text" maxlength="40" value="${escapeHTML(displayDevice)}"></div>
   <div class="field wide"><div class="flow-preview"><strong>Caudal de demostración:</strong> ${format(localDemand(s),3)} m³/h <small>Potencia ÷ PCI supuesto (${format(pci(),1)} kWh/m³ para ${data.gas}); no incluye simultaneidad ni rendimiento del equipo.</small></div></div>`:
   `<div class="field wide"><div class="flow-preview">Este tramo no tiene un artefacto conectado. Su caudal depende de los artefactos situados aguas abajo.</div></div>`}</div>
   <div class="editor-actions"><button class="btn btn-small btn-danger" id="removeBtn">Eliminar tramo</button><span class="hint" style="align-self:center">También elimina sus ramales descendientes</span></div>`;
   ed.querySelectorAll('[data-edit]').forEach(input=>input.addEventListener('change',e=>{const key=e.target.dataset.edit,previous=s[key];
    if(key==='applianceConnected'){s.applianceConnected=e.target.value==='si';if(s.applianceConnected && (!s.device||s.device==='Distribuidor'||s.device==='Nuevo punto'))s.device=applianceName(s.deviceType);}
    else if(key==='diameter')s.diameter=Number(e.target.value);
    else if(key==='deviceType'){const old=applianceName(s.deviceType);s.deviceType=e.target.value;if(!s.device||s.device===old||s.device==='Artefacto')s.device=applianceName(s.deviceType)}
    else if(['length','elbows','tees','valves','powerKw'].includes(key)){const bounds={length:[.1,200],elbows:[0,30],tees:[0,30],valves:[0,30],powerKw:[0,5000]};s[key]=safe(e.target.value,...bounds[key],s[key]);if(['elbows','tees','valves'].includes(key))s[key]=Math.round(s[key])}
    else s[key]=e.target.value;
    if(key==='dir'||key==='length'||key==='diameter'||key==='applianceConnected'){try{validateNetwork(data.segments)}catch(err){s[key]=previous;refresh();toast('Cambio rechazado: '+err.message);return}}
    refresh();
   }));
   $('removeBtn').addEventListener('click',()=>{const remove=new Set([selected]);let changed=true;while(changed){changed=false;for(const x of data.segments){if(remove.has(x.from)&&!remove.has(x.id)){remove.add(x.id);changed=true}}}data.segments=data.segments.filter(x=>!remove.has(x.id));selected=data.segments[0]?.id||null;renderEditor();refresh();toast('Tramo y ramales asociados eliminados')});
 }
 function selectSegment(id){if(!data.segments.some(s=>s.id===id))return;selected=id;renderEditor();updateSegmentList();drawScene()}
 function refresh(editor=true){updateStats();updateSegmentList();if(editor)renderEditor();optimization=findOptimization();updateAnalysis();updateVent();drawScene()}
 function addSegment(){
   const origin=data.segments.find(s=>s.id===selected)||null;
   const start=origin?.endNode||'A';const limit=origin?(origin.applianceConnected?1:2):1;
   if(countDepartures(data.segments,start)>=limit){toast('El nodo '+start+' ya tiene todas sus salidas; selecciona otro extremo');return}
   const end=suggestedNode(data.segments),id=segId(start,end);
   // Proponer la continuación recta para la primera salida, y una rama perpendicular para la segunda.
   const dirs=origin?(countDepartures(data.segments,start)===0?[origin.dir,...Object.keys(directions)]:['+Z','-Z','+X','-X','+Y','-Y']):['+X','+Z','-X','-Z','+Y','-Y'];
   for(const dir of [...new Set(dirs)])for(const length of [3,2,4,1.5,5]){
     const item={id,startNode:start,endNode:end,from:origin?.id||'ROOT',length,diameter:9.525,dir,material:'cobre',elbows:0,tees:0,valves:0,device:'',applianceConnected:false,deviceType:'otro',powerKw:0};
     try{validateNetwork([...data.segments,item]);data.segments.push(item);selected=id;refresh();setPage('modelo');toast('Tramo '+id+' conectado al nodo '+start);return}catch(err){}
   }
   toast('No se encontró espacio libre desde '+start+'; modifica la geometría de la red');
 }
 function updateAnalysis(){let result=cache;
   $('resultsTable').innerHTML=data.segments.map(t=>{const s=result.byId[t.id];if(!s)return '';return `<tr><td><strong>${escapeHTML(s.id)}</strong><small>Ø ${diaLabel(s.diameter)} · ${format(s.length)} m</small></td><td>${format(s.flow,2)} m³/h</td><td>${format(s.velocity,2)} m/s</td><td><strong>${format(s.loss,1)} Pa</strong><small>Lineal ${format(s.friction,1)} + local ${format(s.localized,1)}</small></td><td>${format(s.pressure/1000,3)} kPa</td></tr>`}).join('');
   $('deviceTable').innerHTML=result.terminals.map(s=>{const fail=s.cumulative>data.limitPa||s.pressure<=0;return `<tr><td>${escapeHTML(s.device||s.id)}<small>${escapeHTML(s.id)}</small></td><td>${format(s.powerKw,1)} kW<small>${format(s.demand,3)} m³/h · ${data.gas}</small></td><td>${format(s.cumulative,1)} Pa</td><td>${format(s.pressure/1000,3)} kPa</td><td><span class="pill ${fail?'red':'green'}">${fail?'Supera referencia':'Bajo referencia'}</span></td></tr>`}).join('')||'<tr><td colspan="5">Conecta un artefacto e ingresa su potencia en kW.</td></tr>';
   if(!optimization)return;let o=optimization;
   $('optimizerIntro').innerHTML=o.original.badCount?`La red tiene <strong>${o.original.badCount} punto(s)</strong> sobre el umbral de caída configurado. Se estudian incrementos de diámetro interior mediante búsqueda iterativa.`:'Todos los artefactos están por debajo del límite de caída configurado; no es necesario proponer cambios para este criterio.';
   const el=$('optimizationResults'),btn=$('applyOptimizer');
   if(!o.changes.length){el.innerHTML=`<div class="rec"><div class="rec-heading">Sin ajustes propuestos</div><div class="rec-foot">${o.original.badCount?'No se encontró una mejora con los diámetros explorados.':'Puedes modificar manualmente la red para explorar otros escenarios.'}</div></div>`;btn.disabled=true;return}
   btn.disabled=false;el.innerHTML=o.changes.map(c=>`<div class="rec"><div class="rec-heading">${escapeHTML(c.id)} · Cambio de tamaño nominal</div><div class="rec-diff">${diaLabel(c.from)} → ${diaLabel(c.to)}</div><div class="rec-foot">Equivalencia interior supuesta; confirmar el diámetro interno comercial real.</div></div>`).join('')+`<div class="rec"><div class="rec-heading">Resultado estimado de la propuesta</div><div class="rec-diff">${format(o.original.worst,1)} → ${format(o.result.worst,1)} Pa</div><div class="rec-foot">Reducción del peor recorrido: ${format(o.improved,1)} Pa · Puntos sobre referencia: ${o.original.badCount} → ${o.result.badCount}</div></div>`;
 }
 function applyOptimization(){if(!optimization||!optimization.changes.length)return;for(const c of optimization.changes){let x=data.segments.find(x=>x.id===c.id);if(x)x.diameter=c.to}refresh();toast('Diámetros aplicados al proyecto de demostración')}
 function initVentFields(){const ids={roomName:'name',roomLength:'length',roomWidth:'width',roomHeight:'height',roomPower:'power',ventHigh:'high',ventLow:'low',refHigh:'refHigh',refLow:'refLow'};
  for(const [id,key] of Object.entries(ids)){$(id).value=data.vent[key];$(id).onchange=e=>{data.vent[key]=key==='name'?e.target.value:safe(e.target.value,0,1e7,data.vent[key]);updateVent()}}}
 function updateVent(){let v=data.vent,vol=v.length*v.width*v.height;const deficitHigh=Math.max(0,v.refHigh-v.high),deficitLow=Math.max(0,v.refLow-v.low);
  $('ventMetrics').innerHTML=`<div class="vent-row"><div><div class="vent-title">Volumen del recinto</div><div class="vent-desc">Largo × ancho × alto</div></div><div class="vent-val">${format(vol,2)} m³</div></div><div class="vent-row"><div><div class="vent-title">Potencia declarada</div><div class="vent-desc">Solo dato informativo</div></div><div class="vent-val">${format(v.power)} kW</div></div><div class="vent-row"><div><div class="vent-title">Abertura superior</div><div class="vent-desc">Comparación con referencia manual</div></div><div class="vent-val ${deficitHigh?'color-red':'color-green'}">${deficitHigh?'Faltan '+format(deficitHigh,0):'Referencia cubierta'}<div style="font-size:10px;font-weight:500">${deficitHigh?'cm²':' '}</div></div></div><div class="vent-row"><div><div class="vent-title">Abertura inferior</div><div class="vent-desc">Comparación con referencia manual</div></div><div class="vent-val ${deficitLow?'color-red':'color-green'}">${deficitLow?'Faltan '+format(deficitLow,0):'Referencia cubierta'}<div style="font-size:10px;font-weight:500">${deficitLow?'cm²':' '}</div></div></div>`;
  $('ventBars').innerHTML=[['Superior',v.high,v.refHigh],['Inferior',v.low,v.refLow]].map(([label,a,b])=>`<div class="bar-block"><div class="bar-title"><span>${label} · ${format(a,0)} / ${format(b,0)} cm²</span><strong>${b?format(a/b*100,0):'—'}${b?' %':''}</strong></div><div class="bar-bg"><div class="bar-fill ${a<b?'fail':''}" style="width:${b?Math.min(100,100*a/b):100}%"></div></div></div>`).join('');
 }
 function setPage(p){page=p;for(const x of ['modelo','calculo','ventilacion']){$('page-'+x).classList.toggle('hide',x!==p)}document.querySelectorAll('.navbtn[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===p));if(p==='modelo')requestAnimationFrame(drawScene);window.scrollTo({top:0,behavior:'instant'})}
 // Lienzo 3D autocontenido: proyección geométrica de segmentos en el espacio, sin librerías externas.
 const canvas=$('scene'),ctx=canvas.getContext('2d');let cw=100,ch=100,scale=30,cen=[0,0,0],origin=[0,0];
 function project(point){const dx=point[0]-cen[0],dy=point[1]-cen[1],dz=point[2]-cen[2],c=Math.cos(camera.yaw),s=Math.sin(camera.yaw),rx=dx*c-dz*s,rz=dx*s+dz*c;return {x:origin[0]+rx*scale,y:origin[1]+(rz*Math.sin(camera.pitch)-dy*Math.cos(camera.pitch))*scale,depth:rz*Math.cos(camera.pitch)+dy*Math.sin(camera.pitch)}}
 function line(a,b,color,width=1,dash=[]){ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([])}
 function label(text,x,y,opts={}){ctx.font=`${opts.bold?750:600} ${opts.size||11}px system-ui,-apple-system,Segoe UI,sans-serif`;let w=ctx.measureText(text).width,pad=opts.pad??7;x=Math.max(w/2+pad+5,Math.min(cw-w/2-pad-5,x));ctx.fillStyle=opts.bg||'#0c1e2bd9';ctx.beginPath();if(ctx.roundRect)ctx.roundRect(x-w/2-pad,y-12,w+pad*2,19,6);else ctx.rect(x-w/2-pad,y-12,w+pad*2,19);ctx.fill();ctx.fillStyle=opts.color||'#b7ccd9';ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillText(text,x,y-2)}
 // Símbolos tridimensionales esquemáticos, dibujados con caras proyectadas (sin librerías externas).
 function polygon(points,fill,stroke='#142c39',lineWidth=1){ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);for(const p of points.slice(1))ctx.lineTo(p.x,p.y);ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.lineWidth=lineWidth;ctx.strokeStyle=stroke;ctx.stroke()}
 function cuboid(center,dimensions,palette){const [x,y,z]=center,[wx,hy,dz]=dimensions,vertices=[];
  for(let xi of [-1,1])for(let yi of [-1,1])for(let zi of [-1,1])vertices.push(project([x+xi*wx/2,y+yi*hy/2,z+zi*dz/2]));
  const faces=[[[0,1,3,2],palette.side],[[4,6,7,5],palette.side],[[0,4,5,1],palette.bottom],[[2,3,7,6],palette.top],[[0,2,6,4],palette.front],[[1,5,7,3],palette.front]];
  faces.map(([indices,color])=>({pts:indices.map(i=>vertices[i]),color,depth:indices.reduce((sum,i)=>sum+vertices[i].depth,0)/4})).sort((a,b)=>a.depth-b.depth).forEach(f=>polygon(f.pts,f.color,'#0b2430',1.2));
 }
 function disc(x,y,r,fill,stroke='#273e4c',lineWidth=1.5){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=lineWidth;ctx.stroke()}
 function drawValve(s,fraction){const p=s.start.map((v,i)=>v+(s.end[i]-v)*fraction),q=project(p);const a=project(s.start),b=project(s.end),vx=b.x-a.x,vy=b.y-a.y,mag=Math.max(1,Math.hypot(vx,vy)),ux=vx/mag,uy=vy/mag,px=-uy,py=ux;
  const pos=(u,v)=>({x:q.x+ux*u+px*v,y:q.y+uy*u+py*v});
  polygon([pos(-10,-8),pos(0,0),pos(-10,8)],'#dbac55','#4b4137',1.4);
  polygon([pos(10,-8),pos(0,0),pos(10,8)],'#f4ca7a','#4b4137',1.4);
  disc(q.x,q.y,4,'#567788','#eed297',1.3);
  const yStem=project([p[0],p[1]+.43,p[2]]);line(q,yStem,'#f7d18d',3);disc(yStem.x,yStem.y,5.8,'#b0783f','#ffdd8a',2);
  line({x:yStem.x-4,y:yStem.y},{x:yStem.x+4,y:yStem.y},'#ffe6aa',1.2);
  hitAccessories.push({id:s.id,x:q.x,y:q.y,r:19});
 }
 function drawAppliance(s){const at=s.end,dir=directions[s.dir]||[1,0,0],offset=Math.abs(dir[0])>.01?[0,0,1]:[1,0,0];
  const center=[at[0]+offset[0]*.9,at[1],at[2]+offset[2]*.9];
  const type=s.deviceType||'otro',isCocina=type==='cocina',isCalefon=type==='calefon'||type==='caldera',isDryer=type==='secadora',isHeater=type==='calefactor',isBanoMaria=type==='banomaria',isAnafre=type==='anafre';
  const dims=isCocina?[1.12,.76,.73]:isCalefon?[.85,1.25,.43]:isBanoMaria?[1.00,.88,.72]:isAnafre?[.78,.40,.78]:[.90,.93,.65];
  const cp=project(center),pt=project(at);line(pt,cp,'#83a8b5',3);disc(pt.x,pt.y,4,'#b8d9e0');
  cuboid(center,dims,{front:isCocina?'#98adb6':isCalefon?'#c9d9de':isDryer?'#8eabb9':isBanoMaria?'#9fb7bf':isAnafre?'#6f8791':'#abc3cc',top:isAnafre?'#2b3941':'#e1edf0',side:isAnafre?'#4b6570':'#496876',bottom:'#3d5664'});
  const [cx,cy,cz]=center,[w,h,d]=dims;
  // Controles de frente: proyección anclada a un costado geométrico visible.
  const frontPoint=(rx,ry)=>project([cx+rx*w,cy+ry*h,cz+d/2+.01]);
  if(isCocina){for(const bx of [-.27,.27])for(const bz of [-.25,.25]){const p=project([cx+bx*w,cy+h/2+.015,cz+bz*d]);disc(p.x,p.y,3.1,'#263946','#dce9ee',1)}for(const bx of [-.3,0,.3]){const p=frontPoint(bx,-.32);disc(p.x,p.y,2.2,'#435f6c')}}
  else if(isDryer){const p=frontPoint(0,-.04);disc(p.x,p.y,Math.max(8,scale*.19),'#273a49','#cde9f0',2.8);disc(p.x,p.y,Math.max(5,scale*.11),'#456578','#638c9e',1.2);let k=frontPoint(.3,.32);disc(k.x,k.y,2.5,'#266078')}
  else if(isCalefon){for(let k=0;k<4;k++){const l=frontPoint(-.30,-.29+k*.09),r=frontPoint(.30,-.29+k*.09);line(l,r,'#3c6370',1.8)}let p=frontPoint(0,.32);disc(p.x,p.y,4,'#356f82','#2b4a5c',1)}
  else if(isHeater){for(let k=-3;k<=3;k++){const a=frontPoint(k*.09,-.29),b=frontPoint(k*.09,.22);line(a,b,'#385767',2)} }
  else if(isBanoMaria){
    const topRim=[project([cx-w*.36,cy+h*.16,cz+d/2]),project([cx+w*.36,cy+h*.16,cz+d/2])];
    line(topRim[0],topRim[1],'#355665',2.2);
    for(const bx of [-.22,.22]){const burner=project([cx+bx*w,cy+h/2+.02,cz]);disc(burner.x,burner.y,Math.max(4,scale*.07),'#263946','#dce9ee',1)}
    for(const bx of [-.28,.28]){const knob=frontPoint(bx,-.30);disc(knob.x,knob.y,2.3,'#486877','#dcecf0',1)}
    const steamBase=project([cx,cy+h/2+.05,cz]);
    line({x:steamBase.x-6,y:steamBase.y-2},{x:steamBase.x-4,y:steamBase.y-11},'#dff8ff',1.4);line({x:steamBase.x,y:steamBase.y-1},{x:steamBase.x+2,y:steamBase.y-12},'#dff8ff',1.4);line({x:steamBase.x+6,y:steamBase.y-2},{x:steamBase.x+8,y:steamBase.y-11},'#dff8ff',1.4)
  }
  else if(isAnafre){
    const ring=project([cx,cy+h/2+.02,cz]);disc(ring.x,ring.y,Math.max(6,scale*.10),'#22323b','#dfeef3',1.6);disc(ring.x,ring.y,Math.max(3.4,scale*.055),'#46606a','#9bc6d0',1.1);
    const footL=project([cx-w*.30,cy-h/2,cz-d*.18]),footR=project([cx+w*.30,cy-h/2,cz+d*.18]);line(footL,{x:footL.x-4,y:footL.y+7},'#2f4954',2);line(footR,{x:footR.x+4,y:footR.y+7},'#2f4954',2);
    const knob=frontPoint(0,-.18);disc(knob.x,knob.y,2.4,'#597783','#dcecf0',1)
  }
  else {const p=frontPoint(0,0);ctx.fillStyle='#456c81';ctx.fillRect(p.x-9,p.y-7,18,14);disc(p.x,p.y,2.5,'#85c4d1')}
  const tag=project([center[0],center[1]+h/2+.40,center[2]]);
  const narrow=cw<580,shifts={calefon:[0,-18],cocina:[-5,23],secadora:[-30,8],calefactor:[9,15],horno:[0,18],caldera:[0,-18],banomaria:[0,18],anafre:[0,16],otro:[0,-13]};
  const [dx,dy]=narrow?(shifts[type]||shifts.otro):[0,0];
  const title=s.device||applianceName(type),text=title+(narrow?'':' · '+format(s.powerKw||0,1)+' kW');
  label(text,Math.max(43,Math.min(cw-48,tag.x+dx)),tag.y-3+dy,{color:'#eafcff',bg:s.id===selected?'#17596cee':'#183644f3',size:10});
  hitAccessories.push({id:s.id,x:cp.x,y:cp.y,r:Math.max(17,Math.min(42,scale*.52))});
 }
 // Etiquetas dinámicas del modelo: identificación + diámetro nominal en cada tubería.
 // El texto se proyecta desde el punto medio del tramo y se separa del eje para no tapar la cañería.
 function drawSegmentTag(s,a,b,occupied){
  const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2},vx=b.x-a.x,vy=b.y-a.y,mag=Math.max(1,Math.hypot(vx,vy));
  let nx=-vy/mag,ny=vx/mag;
  if(ny>0){nx=-nx;ny=-ny}
  const id=s.id,diam='Ø '+diaLabel(s.diameter),isSelected=s.id===selected;
  ctx.font='750 10px system-ui,-apple-system,Segoe UI,sans-serif';const idW=ctx.measureText(id).width;
  ctx.font='700 11px system-ui,-apple-system,Segoe UI,sans-serif';const diamW=ctx.measureText(diam).width;
  const w=Math.max(idW,diamW)+19,h=37,margin=6;
  const clampX=x=>Math.min(cw-w/2-margin,Math.max(w/2+margin,x));
  const clampY=y=>Math.min(ch-h/2-margin,Math.max(h/2+margin,y));
  const candidates=[
   [mid.x+nx*35,mid.y+ny*35],
   [mid.x-nx*36,mid.y-ny*36],
   [mid.x+nx*55,mid.y+ny*55],
   [mid.x-nx*55,mid.y-ny*55],
   [mid.x+vx*.18+nx*36,mid.y+vy*.18+ny*36],
   [mid.x-vx*.18+nx*36,mid.y-vy*.18+ny*36]
  ];
  let best=null,bestCost=Infinity;
  for(const [cx,cy] of candidates){const x=clampX(cx),y=clampY(cy),rect={l:x-w/2-3,r:x+w/2+3,t:y-h/2-3,b:y+h/2+3};
   let overlaps=0;
   for(const box of occupied)overlaps+=Math.max(0,Math.min(rect.r,box.r)-Math.max(rect.l,box.l))*Math.max(0,Math.min(rect.b,box.b)-Math.max(rect.t,box.t));
   const cost=overlaps*4+Math.hypot(cx-x,cy-y)*3+Math.hypot(x-mid.x,y-mid.y)*.03;
   if(cost<bestCost){bestCost=cost;best={x,y,rect}}
  }
  const {x,y,rect}=best;occupied.push(rect);
  ctx.save();ctx.fillStyle=isSelected?'#155266f5':'#0b2131f2';ctx.strokeStyle=isSelected?'#67e8f5':'#3a6376';ctx.lineWidth=1;
  ctx.beginPath();if(ctx.roundRect)ctx.roundRect(x-w/2,y-h/2,w,h,7);else ctx.rect(x-w/2,y-h/2,w,h);ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.moveTo(x-w/2+6,y-.8);ctx.lineTo(x+w/2-6,y-.8);ctx.strokeStyle='#42677988';ctx.lineWidth=.8;ctx.stroke();
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='750 10px system-ui,-apple-system,Segoe UI,sans-serif';ctx.fillStyle=isSelected?'#f0feff':'#b8d9e7';ctx.fillText(id,x,y-9);
  ctx.font='700 11px system-ui,-apple-system,Segoe UI,sans-serif';ctx.fillStyle=isSelected?'#9af7fd':'#72deee';ctx.fillText(diam,x,y+9);ctx.restore();
 }
 function drawScene(){if(page!=='modelo')return;const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;const dpr=Math.min(2,window.devicePixelRatio||1);const w=Math.round(rect.width*dpr),h=Math.round(rect.height*dpr);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}cw=rect.width;ch=rect.height;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,cw,ch);
  const pts=[[0,0,0],...Object.values(cache.points||{})];const min=[0,0,0],max=[0,0,0];for(let j=0;j<3;j++){min[j]=Math.min(...pts.map(p=>p[j]));max[j]=Math.max(...pts.map(p=>p[j]));cen[j]=(min[j]+max[j])/2}
  origin=[cw/2,ch*.51];scale=1;const trial=pts.map(p=>project(p));const extX=Math.max(...trial.map(p=>Math.abs(p.x-origin[0])),2),extY=Math.max(...trial.map(p=>Math.abs(p.y-origin[1])),2);scale=Math.min((cw-95)/2/extX,(ch-106)/2/extY,46)*camera.zoom;scale=Math.max(5,scale);
  const ground=Math.min(-.8,min[1]-0.6);let bound=Math.max(8,max[0]-min[0]+5,max[2]-min[2]+5);bound=Math.min(60,Math.ceil(bound/2)*2);const gc=[cen[0],ground,cen[2]];
  // Rejilla horizontal basada en X/Z.
  const gridStep=bound>28?4:2;for(let z=Math.floor(cen[2]-bound/2);z<=cen[2]+bound/2;z+=gridStep){const a=project([cen[0]-bound/2,ground,z]),b=project([cen[0]+bound/2,ground,z]);line(a,b,'#37506448',1)}for(let x=Math.floor(cen[0]-bound/2);x<=cen[0]+bound/2;x+=gridStep){const a=project([x,ground,cen[2]-bound/2]),b=project([x,ground,cen[2]+bound/2]);line(a,b,'#37506448',1)}
  // Ejes en la esquina inferior izquierda.
  const ax={x:47,y:ch-37};for(const [v,color,lbl] of [[ [1,0,0],'#fa8489','X' ],[[0,1,0],'#7ce7b8','Y'],[[0,0,1],'#8ea4fe','Z']]){let p=project([cen[0]+v[0],cen[1]+v[1],cen[2]+v[2]]),o=project(cen),dx=p.x-o.x,dy=p.y-o.y,mag=Math.hypot(dx,dy)||1,b={x:ax.x+dx/mag*25,y:ax.y+dy/mag*25};line(ax,b,color,2);ctx.font='700 10px system-ui';ctx.textAlign='center';ctx.fillStyle=color;ctx.fillText(lbl,b.x+(b.x-ax.x)/mag*7,b.y+(b.y-ax.y)/mag*7)}
  const segs=data.segments.map(s=>cache.byId[s.id]).filter(Boolean).sort((a,b)=>((project(a.start).depth+project(a.end).depth)/2)-((project(b.start).depth+project(b.end).depth)/2));pointMap=[];hitAccessories=[];
  for(const s of segs){let a=project(s.start),b=project(s.end),isSelected=s.id===selected;let color=isSelected?'#46d5e9':s.loss>data.limitPa*.65?'#fa7c83':s.loss>data.limitPa*.18?'#f3b765':'#57d8a7';let stroke=(isSelected?4:0)+Math.max(5,Math.min(13,5+s.diameter/76.2*8));
   ctx.save();ctx.lineCap='round';ctx.shadowBlur=isSelected?18:7;ctx.shadowColor=color+'99';line(a,b,'#06141c',stroke+5);line(a,b,color,stroke);ctx.shadowBlur=0;line({x:a.x,y:a.y-2},{x:b.x,y:b.y-2},'#ffffff55',Math.max(1,stroke*.2));ctx.restore();
   pointMap.push({id:s.id,a,b});
  }
  // Accesorios modelados sobre la trayectoria: hasta 5 símbolos por tramo para evitar superposiciones.
  for(const s of segs){const count=Math.min(5,Math.round(s.valves||0));for(let i=0;i<count;i++)drawValve(s,(i+1)/(count+1));if((s.valves||0)>5){const p=project(s.start.map((v,k)=>v+(s.end[k]-v)*.72));label('+'+(s.valves-5)+' válvulas',p.x,p.y+21,{size:9,color:'#ffe1ab'})}}
  // Nodos y símbolos volumétricos de los artefactos conectados.
  let root=project([0,0,0]);disc(root.x,root.y,8,'#64e5f9','#174859',3);label('A · REGULADOR',root.x,root.y-20,{color:'#7ceaf6',size:10,bg:'#0b2e3aee'});
  for(const s of segs){const p=project(s.end),n=s.endNode,isTee=teeCount(data.segments,n)>0;
    if(isTee){disc(p.x,p.y,10,'#b7b0fa','#554e7e',2.5);disc(p.x,p.y,4,'#eae5ff','#4c4978',1);label(cw<580?n:'TEE · '+n,p.x,p.y+(cw<580?19:31),{color:'#e5dfff',bg:'#343052ec',size:10,bold:true})}
    else {disc(p.x,p.y,5.5,'#d3e5eb','#375b69',2);label(n,p.x+12,p.y+19,{color:'#d4e8f1',bg:'#0c1c2af0',size:10,bold:true,pad:5})}
    if(s.applianceConnected)drawAppliance(s)
  }
  // Rótulos siempre sincronizados con el diámetro seleccionado; evitar superposición entre rótulos vecinos.
  const occupiedTags=[];
  for(const s of segs){drawSegmentTag(s,project(s.start),project(s.end),occupiedTags)}
  if(!segs.length){ctx.fillStyle='#82a2b5';ctx.textAlign='center';ctx.font='12px system-ui';ctx.fillText('Pulsa «Nuevo tramo» para comenzar tu red',cw/2,ch/2)}
 }
 function hitSegment(x,y){for(const hit of [...hitAccessories].reverse())if(Math.hypot(hit.x-x,hit.y-y)<hit.r)return hit.id;let best=null,bestDist=22;for(const entry of pointMap){let {a,b}=entry,dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy,t=l2?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/l2)):0,dd=Math.hypot(x-a.x-t*dx,y-a.y-t*dy);if(dd<bestDist){bestDist=dd;best=entry.id}}return best}
 let pointers=new Map(),lastPoint=null,downPoint=null,dragged=false,pinchDist=0;
 canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});lastPoint={x:e.clientX,y:e.clientY};downPoint={x:e.clientX,y:e.clientY};dragged=false;if(pointers.size===2){let p=[...pointers.values()];pinchDist=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y)}});
 canvas.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;const p=pointers.get(e.pointerId),dx=e.clientX-p.x,dy=e.clientY-p.y;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(Math.abs(e.clientX-downPoint.x)+Math.abs(e.clientY-downPoint.y)>7)dragged=true;if(pointers.size===2){let arr=[...pointers.values()],d=Math.hypot(arr[0].x-arr[1].x,arr[0].y-arr[1].y);if(pinchDist>0){camera.zoom=Math.min(4.5,Math.max(.35,camera.zoom*d/pinchDist));drawScene()}pinchDist=d}else if(pointers.size===1){camera.yaw+=dx*.007;camera.pitch=Math.min(1.35,Math.max(.12,camera.pitch+dy*.005));drawScene()}});
 canvas.addEventListener('pointerup',e=>{let rect=canvas.getBoundingClientRect();if(pointers.size===1&&!dragged){let hit=hitSegment(e.clientX-rect.left,e.clientY-rect.top);if(hit)selectSegment(hit)}pointers.delete(e.pointerId);if(!pointers.size)pinchDist=0});canvas.addEventListener('pointercancel',e=>pointers.delete(e.pointerId));
 canvas.addEventListener('wheel',e=>{e.preventDefault();camera.zoom=Math.max(.35,Math.min(4.5,camera.zoom*(e.deltaY>0?.9:1.1)));drawScene()},{passive:false});canvas.addEventListener('dblclick',()=>{camera={yaw:-.64,pitch:.68,zoom:1};drawScene()});
 $('resetCamera').onclick=()=>{camera={yaw:-.64,pitch:.68,zoom:1};drawScene()};$('zoomIn').onclick=()=>{camera.zoom=Math.min(4.5,camera.zoom*1.2);drawScene()};$('zoomOut').onclick=()=>{camera.zoom=Math.max(.35,camera.zoom/1.2);drawScene()};
 // Plano A2. La estructura de lámina se inspira en la plantilla A2 suministrada por el usuario.
 // Contenido dinámico: NO reutilizar datos, firmas ni dibujos de la instalación de ejemplo de esa plantilla.
 const ISO_W=1684,ISO_H=1191,ISO_MAX_TABLE=10;
 function svgEsc(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[ch]));}
 const one=n=>Number(n||0).toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1});
 const short=(s,n=40)=>{const v=String(s||'').trim();return v.length>n?v.slice(0,n-1)+'…':v};
 function isoTools(){const out=[],push=t=>out.push(t);
  const T=(x,y,s,sz=13,other='')=>`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${sz}" ${other}>${svgEsc(s)}</text>`;
  const L=(x,y,X,Y,w=1,other='')=>`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${X.toFixed(1)}" y2="${Y.toFixed(1)}" stroke="#111" stroke-width="${w}" ${other}/>`;
  const R=(x,y,w,h,other='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${other}/>`;
  const C=(x,y,r,other='')=>`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" ${other}/>`;
  const P=(pts,other='')=>`<polyline points="${pts.map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ')}" ${other}/>`;
  const head=()=>{
   push(`<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="594mm" height="420mm" viewBox="0 0 ${ISO_W} ${ISO_H}" role="img" aria-label="Plano A2 isométrico de gas">`);
   push('<style>text{font-family:Arial,Helvetica,sans-serif;fill:#111} .b{font-weight:bold} .sm{fill:#4b4b4b} .no{fill:#777} .line{stroke:#111;fill:none} .m{stroke:#666;fill:none}</style>');
   push(R(0,0,ISO_W,ISO_H,'fill="white"'));push(R(78,28,1569,1136,'fill="none" stroke="#000" stroke-width="1.5"'));
  };
  return {out,push,T,L,R,C,P,head};
 }
 function isoTransform(points,region,mode='iso'){
  const pr=p=>mode==='plan'?[p[0],p[2]]:[(p[0]-p[2])*.8660254,(p[0]+p[2])*.5-p[1]];
  const entries=Object.entries(points),loc=Object.fromEntries(entries.map(([n,p])=>[n,pr(p)]));
  const xy=Object.values(loc),minX=Math.min(0,...xy.map(v=>v[0])),maxX=Math.max(0,...xy.map(v=>v[0])),minY=Math.min(0,...xy.map(v=>v[1])),maxY=Math.max(0,...xy.map(v=>v[1]));
  const f=Math.min((region.w-2*region.pad)/Math.max(1,maxX-minX),(region.h-2*region.pad)/Math.max(1,maxY-minY),mode==='plan'?45:48);
  const xx=region.x+region.w/2-(minX+maxX)/2*f,yy=region.y+region.h/2-(minY+maxY)/2*f;
  return n=>({x:xx+loc[n][0]*f,y:yy+loc[n][1]*f});
 }
 const isoTags={calefon:'CF',cocina:'CO',calefactor:'CA',secadora:'SE',horno:'HO',caldera:'CD',banomaria:'BM',anafre:'AN',otro:'AR'};
 function isoSymbolValve(push,L,x,y,ux,uy,layer='VALVULAS'){const nx=-uy,ny=ux,p=(a,b)=>[x+ux*a+nx*b,y+uy*a+ny*b];
  const poly=trip=>'<polygon points="'+trip.map(q=>q.map(v=>v.toFixed(1)).join(',')).join(' ')+'" fill="white" stroke="#111" stroke-width="1.8" data-cad-layer="'+layer+'"/>';
  push(poly([p(-10,-6),p(0,0),p(-10,6)]));push(poly([p(10,-6),p(0,0),p(10,6)]));
  let a=p(0,0),b=p(0,15),l=p(-5,15),r=p(5,15);push(L(...a,...b,1.7,'data-cad-layer="'+layer+'"'));push(L(...l,...r,1.7,'data-cad-layer="'+layer+'"'));
 }
 function isoAnnotations(tools,pos,region,fontsize=12){const {push,T,R,L}=tools;
  const boxes=[],clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
  for(const s of data.segments){const a=pos(s.startNode),b=pos(s.endNode),dx=b.x-a.x,dy=b.y-a.y,d=Math.max(1,Math.hypot(dx,dy)),nx=-dy/d,ny=dx/d;
   const m={x:(a.x+b.x)/2,y:(a.y+b.y)/2},ww=Math.min(region.w*.42,142),hh=31;
   const candidates=[[nx*31,ny*31],[-nx*33,-ny*33],[nx*59,ny*59],[-nx*61,-ny*61],[dx*.28+nx*40,dy*.28+ny*40],[-dx*.28+nx*40,-dy*.28+ny*40]];
   let best=null,cost=Infinity;
   for(const [u,v] of candidates){const x=clamp(m.x+u,region.x+ww/2+5,region.x+region.w-ww/2-5),y=clamp(m.y+v,region.y+hh/2+4,region.y+region.h-hh/2-4);
    const rr={x:x-ww/2,y:y-hh/2,w:ww,h:hh};const overlaps=boxes.reduce((sum,r)=>sum+Math.max(0,Math.min(rr.x+rr.w,r.x+r.w)-Math.max(rr.x,r.x))*Math.max(0,Math.min(rr.y+rr.h,r.y+r.h)-Math.max(rr.y,r.y)),0);
    const c=overlaps*4+Math.hypot(x-m.x-u,y-m.y-v)*5+Math.hypot(u,v)*.07;
    if(c<cost){best={x,y,rr};cost=c;}
   }
   boxes.push(best.rr);push(R(best.rr.x.toFixed(1),best.rr.y.toFixed(1),ww,hh,'fill="white" stroke="#999" stroke-width="0.5" data-cad-skip="true"'));
   push(T(best.x,best.y-2,`${s.id}   Ø ${diaLabel(s.diameter)}`,fontsize-1,'class="b" text-anchor="middle" data-cad-layer="ROTULOS_TRAMOS"'));
   push(T(best.x,best.y+10,`L: ${one(s.length)} m`,fontsize-2,'text-anchor="middle" data-cad-layer="ROTULOS_TRAMOS"'));
  }
 }
 function exportIsoSvg(){
  const topologyData=validateNetwork(data.segments),pts=topologyData.pos,tk=isoTools(),{push,T,L,R,C,P,head}=tk;
  head();const sheet=data.sheet||{},upper=v=>String(v||'').toUpperCase();
  const sumPower=data.segments.reduce((a,s)=>a+(s.applianceConnected?Number(s.powerKw||0):0),0);
  const totalLength=data.segments.reduce((a,s)=>a+Number(s.length||0),0),date=new Date().toLocaleDateString('es-CL');
  const projectName=upper(short(data.name||'INSTALACIÓN INTERIOR DE GAS',43));
  const projectLoc=upper(short(sheet.address||'UBICACIÓN NO INFORMADA',44));
  // Superior izquierda: planta esquemática propia (no reproduce la planta arquitectónica del PDF ajeno).
  push(T(103,67,'PLANTA ESQUEMÁTICA DE LA RED',16,'class="b"'));
  push(T(103,86,'PROYECCIÓN EN PLANTA · SIN RECINTOS ARQUITECTÓNICOS · SIN ESCALA',10,'class="sm"'));
  const planArea={x:110,y:104,w:790,h:280,pad:43},pXY=isoTransform(pts,planArea,'plan');
  for(const s of data.segments){const a=pXY(s.startNode),b=pXY(s.endNode);push(L(a.x,a.y,b.x,b.y,2,'data-cad-layer="RED_PLANTA"'));}
  for(const s of data.segments){const a=pXY(s.startNode),b=pXY(s.endNode),mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
   push(R((mx-27).toFixed(1),(my-18).toFixed(1),56,17,'fill="white" data-cad-skip="true"'));
   push(T(mx,my-6,s.id,10,'class="b" text-anchor="middle"'));
  }
  const planNodes=new Map();for(const [n] of Object.entries(pts)){const p=pXY(n),key=`${p.x.toFixed(1)}|${p.y.toFixed(1)}`;if(!planNodes.has(key))planNodes.set(key,{x:p.x,y:p.y,names:[]});planNodes.get(key).names.push(n)}
  for(const p of planNodes.values()){push(C(p.x,p.y,3,'fill="white" stroke="black" stroke-width="1.4"'));push(T(p.x+8,p.y+13,p.names.join('/'),10,'class="b"'))}
  push(T(108,415,'PLANTA ESQUEMÁTICA: NODOS SUPERPUESTOS EN ALTURA SE INDICAN CON /.',10,'class="sm"'));
  push(T(108,433,'NO SUSTITUYE EL PLANO DE ARQUITECTURA.',10,'class="sm"'));
  // Simbología: tabla superior derecha con lenguaje gráfico referencial como la referencia A2.
  const lx=1300,ly=42,lw=343,row=27;push(R(lx,ly,lw,27+row*8,'fill="white" stroke="black" stroke-width="1"'));
  push(L(lx,ly+27,lx+lw,ly+27,1));push(T(lx+lw/2,ly+19,'SIMBOLOGÍA',19,'text-anchor="middle" class="b"'));
  const sym=['TUBERÍA A LA VISTA','VÁLVULA (LLAVE)','TEE / DERIVACIÓN','REGULADOR (REFERENCIA)','ARTEFACTO CONECTADO','REJILLA DE VENTILACIÓN','VENTILACIÓN EN PUERTA/MURO','IDENTIFICADOR DE TRAMO'];
  for(let i=0;i<8;i++){const y=ly+27+i*row;push(L(lx,y+row,lx+lw,y+row,.8));push(L(lx+57,y,lx+57,y+row,.8));push(T(lx+68,y+17,sym[i],11.8));const cx=lx+28,cy=y+row/2;
   if(i===0)push(L(cx-16,cy,cx+16,cy,2));
   if(i===1)isoSymbolValve(push,L,cx,cy,1,0,'SIMBOLOGIA');
   if(i===2){push(L(cx-14,cy,cx+14,cy,1.9));push(L(cx,cy,cx,cy-12,1.9))}
   if(i===3){push(C(cx,cy,5,'fill="white" stroke="black" stroke-width="1.5"'));push(L(cx,cy-12,cx,cy-5,1))}
   if(i===4){push(R(cx-12,cy-9,24,18,'fill="white" stroke="black"'));push(T(cx,cy+4,'CF',10,'text-anchor="middle" class="b"'))}
   if(i===5){push(R(cx-13,cy-9,26,18,'fill="white" stroke="black"'));for(let k=-10;k<=10;k+=5)push(L(cx+k,cy-8,cx+k,cy+8,.8))}
   if(i===6){push(R(cx-15,cy-8,30,16,'fill="white" stroke="black"'));for(let k=-12;k<=12;k+=6)push(L(cx+k,cy-8,cx+k+5,cy+8,.8))}
   if(i===7)push(T(cx,cy+4,'T-AB',11,'class="b" text-anchor="middle"'));
  }
  push(T(1301,300,'Símbolos esquemáticos; cotejar con Cuadro I, D.S. 66.',10,'class="sm"'));
  // Isométrico central, el punto focal de la lámina original.
  const isoArea={x:885,y:345,w:735,h:561,pad:67},xy=isoTransform(pts,isoArea,'iso');
  push(T(930,332,'ISOMÉTRICO DE LA RED DE GAS',15,'class="b"'));
  push(T(930,351,'LONGITUDES EN METROS · DIÁMETROS NOMINALES',10,'class="sm"'));
  for(const s of data.segments){const a=xy(s.startNode),b=xy(s.endNode);push(L(a.x,a.y,b.x,b.y,2.3,'stroke-linecap="round" data-cad-layer="RED_ISOMETRICA"'))}
  for(const s of data.segments){const a=xy(s.startNode),b=xy(s.endNode),d=Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),ux=(b.x-a.x)/d,uy=(b.y-a.y)/d;
   for(let j=0;j<Math.min(3,s.valves||0);j++){const t=(j+1)/(Math.min(3,s.valves||0)+1);isoSymbolValve(push,L,a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,ux,uy)}
   if((s.valves||0)>3)push(T(b.x+8,b.y-16,'+'+(s.valves-3)+' VÁLV.',10));
  }
  // Puntos topológicos y consumidores con indicación de potencia.
  for(const [n] of Object.entries(pts)){const p=xy(n),incoming=segmentForNode(data.segments,n),branch=countDepartures(data.segments,n)+(incoming?.applianceConnected?1:0);
   push(C(p.x,p.y,branch>1?5:3,'fill="white" stroke="black" stroke-width="1.6" data-cad-layer="'+(branch>1?'FITTINGS':'RED_ISOMETRICA')+'"'));
   push(T(p.x+8,p.y-10,n,13,'class="b"'));
  }
  const root=xy('A');push(L(root.x,root.y,root.x-15,root.y-25,1));push(R(root.x-114,root.y-59,115,28,'fill="white" stroke="black" stroke-width="1"'));push(T(root.x-108,root.y-40,'SUMINISTRO',12,'class="b"'));
  let artifactNo=0;
  for(const s of data.segments){if(!s.applianceConnected)continue;const p=xy(s.endNode),ix=artifactNo++,bx=Math.max(isoArea.x+35,Math.min(isoArea.x+isoArea.w-170,p.x+(ix%2?53:-76))),by=Math.max(isoArea.y+50,Math.min(isoArea.y+isoArea.h-70,p.y+(ix%2?46:-48)));
   push(L(p.x,p.y,bx,by,1.2,'data-cad-layer="ARTEFACTOS"'));push(R(bx-17,by-9,37,26,'fill="white" stroke="black" stroke-width="1.6" data-cad-layer="ARTEFACTOS"'));
   push(T(bx+1,by+9,isoTags[s.deviceType]||'AR',12,'class="b" text-anchor="middle" data-cad-layer="ARTEFACTOS"'));
   // El nombre y la potencia están en el cuadro inferior. En la red basta el código
   // del artefacto para evitar solapamientos en ramificaciones pequeñas.
  }
  isoAnnotations(tk,xy,isoArea,11);
  push(T(930,890,'ESQUEMA NO A ESCALA',10,'class="sm"'));
  // Izquierda: módulo de ventilación fiel a la ubicación/jerarquía de la referencia.
  push(R(92,457,333,647,'fill="white" stroke="#333" stroke-width=".9"'));
  push(T(108,486,'DETALLE DE VENTILACIÓN',17,'class="b"'));
  push(T(108,510,'RECINTO: '+upper(short(data.vent?.name||'SIN INFORMAR',26)),12));
  // Ventanas / aberturas esquemáticas. No se dibuja una campana calculada inexistente.
  push(R(145,547,205,190,'fill="none" stroke="#666" stroke-width=".7"'));
  push(L(158,587,336,587,2));push(L(159,689,338,689,2));
  for(let i=0;i<8;i++){push(L(191,597+i*10,295,597+i*10,1.4))}
  push(T(168,564,'VENTILACIÓN SUPERIOR',11,'class="b"'));
  push(T(174,719,'REJILLA INFERIOR',11,'class="b"'));
  push(T(113,767,'Aberturas disponibles declaradas:',12,'class="b"'));
  push(T(118,790,'Superior: '+one(data.vent?.high)+' cm²',13));
  push(T(118,811,'Inferior: '+one(data.vent?.low)+' cm²',13));
  push(T(118,832,'Total: '+one((data.vent?.high||0)+(data.vent?.low||0))+' cm²',13));
  push(L(110,849,406,849,.6));
  push(T(113,870,'Referencias ingresadas por el usuario:',11,'class="b"'));
  push(T(118,891,'Sup. '+one(data.vent?.refHigh)+' cm²  |  Inf. '+one(data.vent?.refLow)+' cm²',11));
  push(T(113,932,'DIAGRAMA ESQUEMÁTICO',12,'class="b"'));
  push(T(113,951,'Sin verificación de exigencias normativas.',11));
  push(T(113,985,'Las ventilaciones reales dependen del',11));
  push(T(113,1005,'tipo de artefacto, recinto, ubicación',11));
  push(T(113,1025,'y condiciones del D.S. 66.',11));
  push(T(105,1090,'Detalle Ventilación',19));push(L(104,1096,398,1096,1.3));
  // Notas: ventana comparable al recuadro del ejemplo, sin copiar las notas propias de ese proyecto.
  push(R(518,571,357,273,'fill="white" stroke="#333" stroke-width=".9"'));
  push(T(536,597,'NOTAS:',15,'class="b"'));
  const notes=[
   '1. ESQUEMA DE INSTALACIÓN INTERIOR GENERADO',
   '   A PARTIR DE TRAMOS Y NODOS DECLARADOS.',
   '2. LA PLANTA SUPERIOR ES UNA PROYECCIÓN',
   '   DE LA RED; NO INCLUYE OBRA CIVIL.',
   '3. DIÁMETROS NOMINALES Y LONGITUDES',
   '   SEGÚN LOS DATOS DE LA APLICACIÓN.',
   '4. SIMBOLOGÍA REFERENCIAL, PENDIENTE',
   '   DE CONTRASTE CON CUADRO I, D.S. 66.',
   '5. NO APTO PARA EJECUCIÓN, RECEPCIÓN',
   '   NI TRAMITACIÓN SIN REVISIÓN TÉCNICA.'
  ];notes.forEach((v,i)=>push(T(537,627+i*19,v,10)));
  push(L(552,818,655,818,1));push(L(718,818,846,818,1));push(T(600,833,'FIRMA PROPIETARIO',8,'text-anchor="middle"'));push(T(783,833,'FIRMA INSTALADOR',8,'text-anchor="middle"'));
  // Cuadro de tramos, posición y subdivisión al estilo de referencia original.
  const tx=463,ty=879,tw=412,bottom=1164,headH=33,colH=27,rowsH=(bottom-ty-headH-colH)/ISO_MAX_TABLE;
  push(R(tx,ty,tw,bottom-ty,'fill="white" stroke="black" stroke-width="1"'));
  push(L(tx,ty+headH,tx+tw,ty+headH,1));push(L(tx,ty+headH+colH,tx+tw,ty+headH+colH,1));
  push(T(tx+tw/2,ty+24,'TRAMOS DE CAÑERÍA PARA CÁLCULO',16,'class="b" text-anchor="middle"'));
  const boundaries=[tx,tx+116,tx+213,tx+310,tx+tw];for(let j=1;j<boundaries.length-1;j++)push(L(boundaries[j],ty+headH,boundaries[j],bottom,.8));
  ['TRAMO','MATERIAL','LARGO (m)','DIÁMETRO'].forEach((label,i)=>push(T((boundaries[i]+boundaries[i+1])/2,ty+headH+18,label,i===1?10:11,'class="b" text-anchor="middle"')));
  for(let i=0;i<ISO_MAX_TABLE;i++){const y=ty+headH+colH+i*rowsH;push(L(tx,y+rowsH,tx+tw,y+rowsH,.5));const s=data.segments[i];if(!s)continue;
   const vals=[s.id,upper(s.material||'—'),one(s.length),diaLabel(s.diameter)];vals.forEach((v,j)=>push(T((boundaries[j]+boundaries[j+1])/2,y+rowsH*.72,v,j===1?10.5:12,'text-anchor="middle"')));
  }
  if(data.segments.length>ISO_MAX_TABLE)push(T(536,810,`RED DE ${data.segments.length} TRAMOS · VER ANEXO DE TABLAS PDF`,10,'class="b"'));
  // Potencia instalada / listado de artefactos.
  const px=875,py=935,pw=226,ph=229;
  push(R(px,py,pw,ph,'fill="white" stroke="black" stroke-width="1"'));
  push(L(px,py+31,px+pw,py+31,1));push(T(px+pw/2,py+21,'POTENCIA INSTALADA',14,'class="b" text-anchor="middle"'));
  push(L(px+149,py+31,px+149,py+ph,1));push(T(px+73,py+49,'ARTEFACTO',11,'class="b" text-anchor="middle"'));push(T(px+187,py+49,'kW',11,'class="b" text-anchor="middle"'));
  const equipments=data.segments.filter(s=>s.applianceConnected),show=equipments.slice(0,6);
  push(L(px,py+61,px+pw,py+61,.8));
  show.forEach((s,i)=>{const y=py+83+i*20;push(L(px,y+7,px+pw,y+7,.5));push(T(px+8,y,short(s.device||applianceName(s.deviceType),20),11));push(T(px+pw-7,y,one(s.powerKw),11,'text-anchor="end"'))});
  if(equipments.length>6)push(T(px+8,py+210,`+${equipments.length-6} artefactos adicionales`,10,'class="sm"'));
  push(L(px,py+ph-26,px+pw,py+ph-26,1));push(T(px+8,py+ph-9,'TOTAL',12,'class="b"'));push(T(px+pw-7,py+ph-9,one(sumPower)+' kW',12,'class="b" text-anchor="end"'));
  // Cajetín principal propietario / instalador y firmantes, en la misma ubicación de la referencia.
  const bx=1101,by=935,bw=329,bh=229;
  push(R(bx,by,bw,bh,'fill="white" stroke="black" stroke-width="1"'));
  push(T(bx+bw/2,by+33,`INSTALACIÓN INTERIOR DE ${data.gas}`,17,'class="b" text-anchor="middle"'));
  push(T(bx+bw/2,by+57,projectName,14,'text-anchor="middle"'));
  push(T(bx+bw/2,by+78,projectLoc,11,'text-anchor="middle"'));
  push(T(bx+8,by+103,'CÓDIGO: '+upper(short(sheet.code||'SIN CÓDIGO',23)),10,'class="sm"'));
  push(T(bx+bw-6,by+103,'A2 / S/E',10,'class="sm" text-anchor="end"'));
  push(L(bx,by+111,bx+bw,by+111,1));push(L(bx+bw/2,by+111,bx+bw/2,by+bh,1));
  push(T(bx+bw/4,by+129,'PROPIETARIO',11,'class="b" text-anchor="middle"'));
  push(T(bx+bw*3/4,by+129,'INSTALADOR',11,'class="b" text-anchor="middle"'));
  push(T(bx+bw/4,by+158,upper(short(sheet.owner||'SIN INFORMAR',18)),11,'text-anchor="middle"'));
  push(T(bx+bw*3/4,by+158,upper(short(sheet.installer||'SIN INFORMAR',18)),11,'text-anchor="middle"'));
  push(T(bx+bw*3/4,by+177,upper(short(sheet.license||'REGISTRO SIN INFORMAR',22)),9,'text-anchor="middle"'));
  push(L(bx+28,by+208,bx+bw/2-27,by+208,.8));push(L(bx+bw/2+28,by+208,bx+bw-28,by+208,.8));
  push(T(bx+bw/4,by+221,'FIRMA',9,'text-anchor="middle"'));push(T(bx+bw*3/4,by+221,'FIRMA',9,'text-anchor="middle"'));
  // Croquis de ubicación: estructura del original; sin inventar calles/mapa ni ubicación.
  const ux=1430,uy=935,uw=217,uh=229;
  push(R(ux,uy,uw,uh,'fill="white" stroke="black" stroke-width="1"'));
  push(T(ux+9,uy+18,'UBICACIÓN',12,'class="b"'));
  push(R(ux+9,uy+27,uw-18,147,'fill="white" stroke="black" stroke-width=".7"'));
  push(T(ux+uw/2,uy+89,'CROQUIS NO',13,'class="b" text-anchor="middle"'));
  push(T(ux+uw/2,uy+108,'INCORPORADO',13,'class="b" text-anchor="middle"'));
  push(T(ux+uw/2,uy+126,'(sin georreferenciación)',10,'text-anchor="middle"'));
  // Rosa simple de orientación gráfica, no localiza la obra.
  const nx=ux+uw-29,ny=uy+45;push(L(nx,ny+14,nx,ny-14,1));push(L(nx-14,ny,nx+14,ny,1));push(T(nx,ny-20,'N',10,'class="b" text-anchor="middle"'));
  push(L(ux,uy+182,ux+uw,uy+182,.8));push(T(ux+8,uy+196,'REFERENCIA:',10,'class="b"'));
  push(T(ux+8,uy+216,upper(short(sheet.address||'UBICACIÓN PENDIENTE',31)),10));
  // Advertencia editorial sin alterar identificación ni símbolos.
  push(T(930,916,'DOCUMENTO DEMOSTRATIVO · NO APTO PARA TRAMITACIÓN SEC',10,'class="sm"'));
  push(T(bx+bw-8,by+91,date,10,'text-anchor="end" class="sm"'));
  push('</svg>');return tk.out.join('\n');
 }
 function exportAppendixSvg(start=ISO_MAX_TABLE){const tk=isoTools(),{push,T,L,R,head}=tk;head();
  push(T(102,80,'ANEXO DE TRAMOS · CONTINUACIÓN',25,'class="b"'));
  push(T(104,109,short(data.name,80),15));push(T(1600,105,'FORMATO A2  /  SIN ESCALA',13,'text-anchor="end"'));
  push(R(102,155,1475,935,'fill="white" stroke="black" stroke-width="1"'));
  const w=[200,330,295,300,350],xx=[102];for(const x of w)xx.push(xx.at(-1)+x);
  for(let i=1;i<xx.length-1;i++)push(L(xx[i],155,xx[i],1090,.7));
  ['TRAMO','MATERIAL','LONGITUD (m)','DIÁMETRO NOMINAL','VÁLVULAS / ARTEFACTO'].forEach((t,i)=>push(T((xx[i]+xx[i+1])/2,192,t,16,'class="b" text-anchor="middle"')));
  push(L(102,210,1577,210,1.4));
  const subset=data.segments.slice(start,start+27);subset.forEach((s,i)=>{const y=210+i*32;push(L(102,y+32,1577,y+32,.5));const vals=[s.id,(s.material||'').toUpperCase(),one(s.length),diaLabel(s.diameter),`${s.valves||0} / ${s.applianceConnected?short(s.device||applianceName(s.deviceType),25):'—'}`];vals.forEach((v,j)=>push(T((xx[j]+xx[j+1])/2,y+22,v,j===4?12:14,'text-anchor="middle"')))});
  push(T(106,1130,`TRAMOS ${start+1}-${start+subset.length} DE ${data.segments.length} · DATOS DEMOSTRATIVOS.`,12));push('</svg>');return tk.out.join('\n');
 }
 function downloadIso(name,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.download=name;a.href=url;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000)}
 function isoExportName(extension){const d=new Date(),date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');return 'gasplan-plano-a2-'+date+'.'+extension;}
 function downloadIsoSvg(){try{downloadIso(isoExportName('svg'),new Blob([exportIsoSvg()],{type:'image/svg+xml;charset=utf-8'}));
  toast(data.segments.length>ISO_MAX_TABLE?'SVG principal descargado; para tablas completas usa PDF con anexos':'Plano SVG A2 generado')
 }catch(err){toast('No se pudo generar el plano: '+err.message)}}
 // PDF A2 autocontenido. Cada SVG se rasteriza a JPEG y se agrega como una página independiente.
 function makePdfFromJpegs(jpegs){const enc=new TextEncoder(),parts=[],offsets=[],pageW=1683.78,pageH=1190.55;let length=0;
  const add=x=>{const b=typeof x==='string'?enc.encode(x):x;parts.push(b);length+=b.byteLength};
  add('%PDF-1.4\n%GASPLAN\n');const N=jpegs.length,ids=[],obj=(n,txt)=>{offsets[n]=length;add(`${n} 0 obj\n${txt}\nendobj\n`)};
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  for(let i=0;i<N;i++)ids.push(3+i*3);
  obj(2,`<< /Type /Pages /Kids [${ids.map(i=>i+' 0 R').join(' ')}] /Count ${N} >>`);
  jpegs.forEach((im,i)=>{const p=3+i*3,c=p+1,n=p+2;
   obj(p,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 ${n} 0 R >> >> /Contents ${c} 0 R >>`);
   const commands=`q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
   offsets[c]=length;add(`${c} 0 obj\n<< /Length ${enc.encode(commands).length} >>\nstream\n${commands}endstream\nendobj\n`);
   offsets[n]=length;add(`${n} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${im.W} /Height ${im.H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.byteLength} >>\nstream\n`);add(im.bytes);add('\nendstream\nendobj\n');
  });
  const xref=length,total=3+3*N;add(`xref\n0 ${total}\n0000000000 65535 f \n`);for(let i=1;i<total;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  add(`trailer\n<< /Root 1 0 R /Size ${total} >>\nstartxref\n${xref}\n%%EOF`);return new Blob(parts,{type:'application/pdf'});
 }
 async function jpegFromSvg(svg){const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));try{
   const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Falló renderización SVG'));img.src=url});
   const c=document.createElement('canvas');c.width=3200;c.height=2263;const cx=c.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,c.width,c.height);cx.drawImage(img,0,0,c.width,c.height);
   const b64=c.toDataURL('image/jpeg',.95).split(',')[1],raw=atob(b64),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return {bytes,W:c.width,H:c.height};
  }finally{URL.revokeObjectURL(url)}
 }
 async function downloadIsoPdf(){const button=$('exportPdfBtn');try{button.disabled=true;button.textContent='Generando PDF A2…';
  const images=[await jpegFromSvg(exportIsoSvg())];for(let i=ISO_MAX_TABLE;i<data.segments.length;i+=27)images.push(await jpegFromSvg(exportAppendixSvg(i)));
  downloadIso(isoExportName('pdf'),makePdfFromJpegs(images));toast(`Plano PDF A2 generado (${images.length} lámina${images.length>1?'s':''})`);
 }catch(err){toast('No se pudo exportar el PDF: '+err.message)}finally{button.disabled=false;button.textContent='↓ Descargar plano PDF (A2)'}}

 // Exportación DXF AutoCAD R12 (AC1009), A2 en espacio modelo, unidades reales de papel en mm.
 // Sin dependencias externas: conversión de primitivas vectoriales del propio plano SVG.
 // Los elementos CAD generados NO son una captura de pantalla: se editan por separado.
 const CAD_LAYERS={
  MARCO_A2:7,RED_PLANTA:4,PLANTA:8,SIMBOLOGIA:7,RED_ISOMETRICA:3,
  VALVULAS:2,FITTINGS:5,ARTEFACTOS:6,ROTULOS_TRAMOS:4,ANOTACIONES:7,
  VENTILACION:5,NOTAS:8,CUADRO_TRAMOS:7,POTENCIA:7,CAJETIN:7,UBICACION:8
 };
 const cadSvgToMmX=x=>Number(x)*594/ISO_W;
 const cadSvgToMmY=y=>(ISO_H-Number(y))*420/ISO_H;
 // Precisión 0,001 mm en coordenadas de lámina para evitar DXF innecesariamente grandes.
 const cadFmt=n=>Number(n).toFixed(3).replace(/0+$/,'').replace(/\.$/,'')||'0';
 // AutoCAD interpreta escapes Unicode incluso en archivos DXF sin fuente UTF-8.
 const cadText=v=>String(v??'').replace(/[Ā-￿]/g,c=>({
  '–':'-','—':'-','‘':"'",'’':"'",'“':'"','”':'"','≥':'>=','≤':'<=','→':'->','×':'x','≈':'~','•':'·','−':'-'
 }[c]||'?'));
 function cadLayer(el){
  const explicit=el.closest('[data-cad-layer]')?.getAttribute('data-cad-layer');if(explicit&&CAD_LAYERS[explicit]!==undefined)return explicit;
  const k=el.localName,x=Number(el.getAttribute(k==='rect'?'x':k==='circle'?'cx':k==='line'?'x1':'x'))||0,y=Number(el.getAttribute(k==='rect'?'y':k==='circle'?'cy':k==='line'?'y1':'y'))||0;
  if(k==='rect'&&Number(el.getAttribute('width'))>=1560)return 'MARCO_A2';
  if(x>=1290&&y<=310)return 'SIMBOLOGIA';
  if(x<445&&y>=455)return 'VENTILACION';
  if(x>=455&&x<880&&y>=873)return 'CUADRO_TRAMOS';
  if(x>=510&&x<880&&y>=564&&y<856)return 'NOTAS';
  if(x>=870&&x<1105&&y>=930)return 'POTENCIA';
  if(x>=1100&&x<1430&&y>=920)return 'CAJETIN';
  if(x>=1430&&y>=910)return 'UBICACION';
  if(x>=885&&y>=316&&y<930)return k==='text'?'ROTULOS_TRAMOS':'RED_ISOMETRICA';
  if(x<940&&y<=450)return 'PLANTA';
  return 'ANOTACIONES';
 }
 function svgA2ToDxf(svgs){
  // DXF AutoCAD R12/AC1009: perfiles de entidad tradicionales, sin códigos de subclase.
  // Espacio modelo con viewport *ACTIVE precargado para que el plano A2 no aparezca fuera de pantalla.
  // Compatible con CAD moderno y lectores de DXF que no admiten cabeceras R2007 parciales.
  const pages=(Array.isArray(svgs)?svgs:[svgs]).map(svg=>new DOMParser().parseFromString(svg,'image/svg+xml'));
  if(pages.some(doc=>doc.querySelector('parsererror')))throw Error('No se pueden interpretar las láminas SVG');
  const lines=[],w=(...pairs)=>{for(let i=0;i<pairs.length;i+=2)lines.push(String(pairs[i])+'\r\n'+String(pairs[i+1])+'\r\n')};
  let pageOffset=0,count=0;
  const extentX=594+(pages.length-1)*610;
  const point=(x,y)=>[cadFmt(cadSvgToMmX(x)+pageOffset),cadFmt(cadSvgToMmY(y))];
  const line=(x1,y1,x2,y2,layer)=>{const [a,b]=point(x1,y1),[c,d]=point(x2,y2);
    if(a===c&&b===d)return;
    w(0,'LINE',8,layer,10,a,20,b,30,0,11,c,21,d,31,0);count++;
  };
  const poly=(points,layer,closed=false)=>{
   if(points.length<2)return;
   for(let i=1;i<points.length;i++)line(...points[i-1],...points[i],layer);
   if(closed)line(...points[points.length-1],...points[0],layer);
  };
  w(0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1009',9,'$DWGCODEPAGE',3,'ANSI_1252',
    9,'$LUNITS',70,2,9,'$LUPREC',70,3,9,'$MEASUREMENT',70,1,
    9,'$LIMMIN',10,0,20,0,9,'$LIMMAX',10,extentX,20,420,
    9,'$EXTMIN',10,0,20,0,30,0,9,'$EXTMAX',10,extentX,20,420,30,0,0,'ENDSEC');
  w(0,'SECTION',2,'TABLES');
  // Encuadre inicial: permite abrir directamente el dibujo sin perderlo fuera de pantalla.
  const vHeight=Math.max(470,extentX/1.30);
  w(0,'TABLE',2,'VPORT',70,1,0,'VPORT',2,'*Active',70,0,
    10,0,20,0,11,1,21,1,12,cadFmt(extentX/2),22,210,
    13,0,23,0,14,.5,24,.5,15,.5,25,.5,16,0,26,0,36,1,
    17,0,27,0,37,0,40,cadFmt(vHeight),41,1.4,42,50,43,0,44,0,50,0,51,0,
    71,0,72,1000,73,1,74,3,75,0,76,0,77,0,78,0,
    0,'ENDTAB');
  w(0,'TABLE',2,'LTYPE',70,1,0,'LTYPE',2,'CONTINUOUS',70,0,3,'Solid line',72,65,73,0,40,0,0,'ENDTAB');
  w(0,'TABLE',2,'LAYER',70,Object.keys(CAD_LAYERS).length);
  for(const [name,color] of Object.entries(CAD_LAYERS))w(0,'LAYER',2,name,70,0,62,color,6,'CONTINUOUS');
  w(0,'ENDTAB');
  w(0,'TABLE',2,'STYLE',70,1,0,'STYLE',2,'STANDARD',70,0,40,0,41,1,50,0,71,0,42,2.5,3,'txt.shx',4,'',0,'ENDTAB');
  w(0,'ENDSEC',0,'SECTION',2,'ENTITIES');
  for(const [pi,root] of pages.entries()){pageOffset=pi*610;
   for(const el of root.documentElement.querySelectorAll('line,rect,circle,polyline,polygon,text')){
    if(el.closest('[data-cad-skip="true"]'))continue;
    const type=el.localName,layer=cadLayer(el),v=n=>Number(el.getAttribute(n)||0);
    if(type==='line')line(v('x1'),v('y1'),v('x2'),v('y2'),layer);
    else if(type==='rect'){
     const x=v('x'),y=v('y'),width=v('width'),height=v('height');if(width<1||height<1)continue;
     if(x===0&&y===0&&width===ISO_W&&height===ISO_H)continue;
     poly([[x,y],[x+width,y],[x+width,y+height],[x,y+height]],layer,true);
    }else if(type==='circle'){
     const [x,y]=point(v('cx'),v('cy')),r=cadFmt(v('r')*594/ISO_W);
     if(Number(r)<=0)continue;
     w(0,'CIRCLE',8,layer,10,x,20,y,30,0,40,r);count++;
    }else if(type==='polyline'||type==='polygon'){
     const nums=(el.getAttribute('points')||'').match(/[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/g)||[];
     const p=[];for(let i=0;i+1<nums.length;i+=2)p.push([Number(nums[i]),Number(nums[i+1])]);
     poly(p,layer,type==='polygon');
    }else if(type==='text'){
     const str=el.textContent||'';if(!str.trim())continue;
     const [x,y]=point(v('x'),v('y'));
     const height=cadFmt(Math.max(1,(Number(el.getAttribute('font-size'))||12)*420/ISO_H*.9));
     const anch=el.getAttribute('text-anchor'),justify=anch==='middle'?1:anch==='end'?2:0;
     w(0,'TEXT',8,layer,10,x,20,y,30,0,40,height,1,cadText(str),7,'STANDARD',50,0);
     if(justify)w(72,justify,11,x,21,y,31,0);
     count++;
    }
   }
  }
  w(0,'ENDSEC',0,'EOF');
  if(count<100)throw Error('La red no produjo un plano CAD válido; exportación cancelada');
  const content=lines.join('');
  if(content.length<10000||!content.endsWith('0\r\nEOF\r\n'))throw Error('Archivo DXF incompleto');
  return content;
 }
 function downloadIsoDxf(){try{
  const pages=[exportIsoSvg()];for(let i=ISO_MAX_TABLE;i<data.segments.length;i+=27)pages.push(exportAppendixSvg(i));
  const dxf=svgA2ToDxf(pages);
  // El R12 declara ANSI_1252; no debe codificarse como UTF-8, o los textos aparecerán corruptos.
  const bytes=Uint8Array.from(dxf,c=>c.charCodeAt(0)&255);
  downloadIso(isoExportName('dxf'),new Blob([bytes],{type:'application/dxf'}));
  toast('DXF R12 editable descargado ('+pages.length+' lámina'+(pages.length>1?'s':'')+' A2 en espacio modelo)');
 }catch(err){toast('No se pudo exportar DXF: '+err.message);}}
 function openDwgInstructions(){
  alert('La demo NO descarga DWG nativo.\n\n1. Pulsa «DXF · texto editable (AutoCAD)».\n2. Abre el DXF en AutoCAD y selecciona la pestaña Modelo.\n3. Si parece vacío, ejecuta ZOOM + Enter + E + Enter (Extensión).\n4. Usa Guardar como (SAVEAS) y elige Dibujo de AutoCAD (*.DWG).\n\nEl DXF conserva geometría y textos en capas editables. La demo web todavía no convierte archivos directamente a DWG.');
 }

 // DXF AutoCAD 2000: todas las anotaciones se exportan como entidades MTEXT reales,
 // SIN geometría de contorno, SIN objetos INSERT/bloque, con fuente Arial.
 // Encabezado estándar generado con ezdxf; la aplicación sigue funcionando 100% sin conexión.
 const AUTOCAD_TEXT_DXF_HEADER="  0\nSECTION\n  2\nHEADER\n  9\n$ACADVER\n  1\nAC1015\n  9\n$ACADMAINTVER\n 70\n6\n  9\n$DWGCODEPAGE\n  3\nANSI_1252\n  9\n$INSBASE\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$EXTMIN\n 10\n1e+20\n 20\n1e+20\n 30\n1e+20\n  9\n$EXTMAX\n 10\n-1e+20\n 20\n-1e+20\n 30\n-1e+20\n  9\n$LIMMIN\n 10\n0.0\n 20\n0.0\n  9\n$LIMMAX\n 10\n420.0\n 20\n297.0\n  9\n$ORTHOMODE\n 70\n0\n  9\n$REGENMODE\n 70\n1\n  9\n$FILLMODE\n 70\n1\n  9\n$QTEXTMODE\n 70\n0\n  9\n$MIRRTEXT\n 70\n1\n  9\n$LTSCALE\n 40\n1.0\n  9\n$ATTMODE\n 70\n1\n  9\n$TEXTSIZE\n 40\n2.5\n  9\n$TRACEWID\n 40\n1.0\n  9\n$TEXTSTYLE\n  7\nStandard\n  9\n$CLAYER\n  8\n0\n  9\n$CELTYPE\n  6\nByLayer\n  9\n$CECOLOR\n 62\n256\n  9\n$CELTSCALE\n 40\n1.0\n  9\n$DISPSILH\n 70\n0\n  9\n$DIMSCALE\n 40\n1.0\n  9\n$DIMASZ\n 40\n2.5\n  9\n$DIMEXO\n 40\n0.625\n  9\n$DIMDLI\n 40\n3.75\n  9\n$DIMRND\n 40\n0.0\n  9\n$DIMDLE\n 40\n0.0\n  9\n$DIMEXE\n 40\n1.25\n  9\n$DIMTP\n 40\n0.0\n  9\n$DIMTM\n 40\n0.0\n  9\n$DIMTXT\n 40\n2.5\n  9\n$DIMCEN\n 40\n2.5\n  9\n$DIMTSZ\n 40\n0.0\n  9\n$DIMTOL\n 70\n0\n  9\n$DIMLIM\n 70\n0\n  9\n$DIMTIH\n 70\n0\n  9\n$DIMTOH\n 70\n0\n  9\n$DIMSE1\n 70\n0\n  9\n$DIMSE2\n 70\n0\n  9\n$DIMTAD\n 70\n1\n  9\n$DIMZIN\n 70\n8\n  9\n$DIMBLK\n  1\n\n  9\n$DIMASO\n 70\n1\n  9\n$DIMSHO\n 70\n1\n  9\n$DIMPOST\n  1\n\n  9\n$DIMAPOST\n  1\n\n  9\n$DIMALT\n 70\n0\n  9\n$DIMALTD\n 70\n3\n  9\n$DIMALTF\n 40\n0.03937007874\n  9\n$DIMLFAC\n 40\n1.0\n  9\n$DIMTOFL\n 70\n1\n  9\n$DIMTVP\n 40\n0.0\n  9\n$DIMTIX\n 70\n0\n  9\n$DIMSOXD\n 70\n0\n  9\n$DIMSAH\n 70\n0\n  9\n$DIMBLK1\n  1\n\n  9\n$DIMBLK2\n  1\n\n  9\n$DIMSTYLE\n  2\nISO-25\n  9\n$DIMCLRD\n 70\n0\n  9\n$DIMCLRE\n 70\n0\n  9\n$DIMCLRT\n 70\n0\n  9\n$DIMTFAC\n 40\n1.0\n  9\n$DIMGAP\n 40\n0.625\n  9\n$DIMJUST\n 70\n0\n  9\n$DIMSD1\n 70\n0\n  9\n$DIMSD2\n 70\n0\n  9\n$DIMTOLJ\n 70\n0\n  9\n$DIMTZIN\n 70\n8\n  9\n$DIMALTZ\n 70\n0\n  9\n$DIMALTTZ\n 70\n0\n  9\n$DIMUPT\n 70\n0\n  9\n$DIMDEC\n 70\n2\n  9\n$DIMTDEC\n 70\n2\n  9\n$DIMALTU\n 70\n2\n  9\n$DIMALTTD\n 70\n3\n  9\n$DIMTXSTY\n  7\nStandard\n  9\n$DIMAUNIT\n 70\n0\n  9\n$DIMADEC\n 70\n0\n  9\n$DIMALTRND\n 40\n0.0\n  9\n$DIMAZIN\n 70\n0\n  9\n$DIMDSEP\n 70\n44\n  9\n$DIMATFIT\n 70\n3\n  9\n$DIMFRAC\n 70\n0\n  9\n$DIMLDRBLK\n  1\n\n  9\n$DIMLUNIT\n 70\n2\n  9\n$DIMLWD\n 70\n-2\n  9\n$DIMLWE\n 70\n-2\n  9\n$DIMTMOVE\n 70\n0\n  9\n$LUNITS\n 70\n2\n  9\n$LUPREC\n 70\n3\n  9\n$SKETCHINC\n 40\n1.0\n  9\n$FILLETRAD\n 40\n10.0\n  9\n$AUNITS\n 70\n0\n  9\n$AUPREC\n 70\n2\n  9\n$MENU\n  1\n.\n  9\n$ELEVATION\n 40\n0.0\n  9\n$PELEVATION\n 40\n0.0\n  9\n$THICKNESS\n 40\n0.0\n  9\n$LIMCHECK\n 70\n0\n  9\n$CHAMFERA\n 40\n0.0\n  9\n$CHAMFERB\n 40\n0.0\n  9\n$CHAMFERC\n 40\n0.0\n  9\n$CHAMFERD\n 40\n0.0\n  9\n$SKPOLY\n 70\n0\n  9\n$TDCREATE\n 40\n2461336.901261574\n  9\n$TDUCREATE\n 40\n2458532.153996898\n  9\n$TDUPDATE\n 40\n2461336.901261574\n  9\n$TDUUPDATE\n 40\n2458532.1544311\n  9\n$TDINDWG\n 40\n0.0\n  9\n$TDUSRTIMER\n 40\n0.0\n  9\n$USRTIMER\n 70\n1\n  9\n$ANGBASE\n 50\n0.0\n  9\n$ANGDIR\n 70\n0\n  9\n$PDMODE\n 70\n0\n  9\n$PDSIZE\n 40\n0.0\n  9\n$PLINEWID\n 40\n0.0\n  9\n$SPLFRAME\n 70\n0\n  9\n$SPLINETYPE\n 70\n6\n  9\n$SPLINESEGS\n 70\n8\n  9\n$HANDSEED\n  5\n43\n  9\n$SURFTAB1\n 70\n6\n  9\n$SURFTAB2\n 70\n6\n  9\n$SURFTYPE\n 70\n6\n  9\n$SURFU\n 70\n6\n  9\n$SURFV\n 70\n6\n  9\n$UCSBASE\n  2\n\n  9\n$UCSNAME\n  2\n\n  9\n$UCSORG\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSXDIR\n 10\n1.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSYDIR\n 10\n0.0\n 20\n1.0\n 30\n0.0\n  9\n$UCSORTHOREF\n  2\n\n  9\n$UCSORTHOVIEW\n 70\n0\n  9\n$UCSORGTOP\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGBOTTOM\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGLEFT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGRIGHT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGFRONT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGBACK\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSBASE\n  2\n\n  9\n$PUCSNAME\n  2\n\n  9\n$PUCSORG\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSXDIR\n 10\n1.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSYDIR\n 10\n0.0\n 20\n1.0\n 30\n0.0\n  9\n$PUCSORTHOREF\n  2\n\n  9\n$PUCSORTHOVIEW\n 70\n0\n  9\n$PUCSORGTOP\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGBOTTOM\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGLEFT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGRIGHT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGFRONT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGBACK\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$USERI1\n 70\n0\n  9\n$USERI2\n 70\n0\n  9\n$USERI3\n 70\n0\n  9\n$USERI4\n 70\n0\n  9\n$USERI5\n 70\n0\n  9\n$USERR1\n 40\n0.0\n  9\n$USERR2\n 40\n0.0\n  9\n$USERR3\n 40\n0.0\n  9\n$USERR4\n 40\n0.0\n  9\n$USERR5\n 40\n0.0\n  9\n$WORLDVIEW\n 70\n1\n  9\n$SHADEDGE\n 70\n3\n  9\n$SHADEDIF\n 70\n70\n  9\n$TILEMODE\n 70\n1\n  9\n$MAXACTVP\n 70\n64\n  9\n$PINSBASE\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PLIMCHECK\n 70\n0\n  9\n$PEXTMIN\n 10\n1e+20\n 20\n1e+20\n 30\n1e+20\n  9\n$PEXTMAX\n 10\n-1e+20\n 20\n-1e+20\n 30\n-1e+20\n  9\n$PLIMMIN\n 10\n0.0\n 20\n0.0\n  9\n$PLIMMAX\n 10\n420.0\n 20\n297.0\n  9\n$UNITMODE\n 70\n0\n  9\n$VISRETAIN\n 70\n1\n  9\n$PLINEGEN\n 70\n0\n  9\n$PSLTSCALE\n 70\n1\n  9\n$TREEDEPTH\n 70\n3020\n  9\n$CMLSTYLE\n  2\nStandard\n  9\n$CMLJUST\n 70\n0\n  9\n$CMLSCALE\n 40\n20.0\n  9\n$PROXYGRAPHICS\n 70\n1\n  9\n$MEASUREMENT\n 70\n1\n  9\n$CELWEIGHT\n370\n-1\n  9\n$ENDCAPS\n280\n0\n  9\n$JOINSTYLE\n280\n0\n  9\n$LWDISPLAY\n290\n0\n  9\n$INSUNITS\n 70\n6\n  9\n$HYPERLINKBASE\n  1\n\n  9\n$STYLESHEET\n  1\n\n  9\n$XEDIT\n290\n1\n  9\n$CEPSNTYPE\n380\n0\n  9\n$PSTYLEMODE\n290\n1\n  9\n$FINGERPRINTGUID\n  2\n{DB2DFDF1-E46D-4238-A13C-1108FF4A8FEE}\n  9\n$VERSIONGUID\n  2\n{49766D8A-1582-48AE-A71D-B67D29BCEC85}\n  9\n$EXTNAMES\n290\n1\n  9\n$PSVPSCALE\n 40\n0.0\n  9\n$OLESTARTUP\n290\n0\n  0\nENDSEC\n  0\nSECTION\n  2\nCLASSES\n  0\nCLASS\n  1\nACDBDICTIONARYWDFLT\n  2\nAcDbDictionaryWithDefault\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nSUN\n  2\nAcDbSun\n  3\nSCENEOE\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nVISUALSTYLE\n  2\nAcDbVisualStyle\n  3\nObjectDBX Classes\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nMATERIAL\n  2\nAcDbMaterial\n  3\nObjectDBX Classes\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nSCALE\n  2\nAcDbScale\n  3\nObjectDBX Classes\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nTABLESTYLE\n  2\nAcDbTableStyle\n  3\nObjectDBX Classes\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nMLEADERSTYLE\n  2\nAcDbMLeaderStyle\n  3\nACDB_MLEADERSTYLE_CLASS\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nDICTIONARYVAR\n  2\nAcDbDictionaryVar\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nCELLSTYLEMAP\n  2\nAcDbCellStyleMap\n  3\nObjectDBX Classes\n 90\n1152\n280\n0\n281\n0\n  0\nCLASS\n  1\nMENTALRAYRENDERSETTINGS\n  2\nAcDbMentalRayRenderSettings\n  3\nSCENEOE\n 90\n1024\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBDETAILVIEWSTYLE\n  2\nAcDbDetailViewStyle\n  3\nObjectDBX Classes\n 90\n1025\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBSECTIONVIEWSTYLE\n  2\nAcDbSectionViewStyle\n  3\nObjectDBX Classes\n 90\n1025\n280\n0\n281\n0\n  0\nCLASS\n  1\nRASTERVARIABLES\n  2\nAcDbRasterVariables\n  3\nISM\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBPLACEHOLDER\n  2\nAcDbPlaceHolder\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nLAYOUT\n  2\nAcDbLayout\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nENDSEC\n  0\nSECTION\n  2\nTABLES\n  0\nTABLE\n  2\nVPORT\n  5\n8\n330\n0\n100\nAcDbSymbolTable\n 70\n1\n  0\nVPORT\n  5\n23\n330\n8\n100\nAcDbSymbolTableRecord\n100\nAcDbViewportTableRecord\n  2\n*Active\n 70\n0\n 10\n0.0\n 20\n0.0\n 11\n1.0\n 21\n1.0\n 12\n297.0\n 22\n210.0\n 13\n0.0\n 23\n0.0\n 14\n0.5\n 24\n0.5\n 15\n0.5\n 25\n0.5\n 16\n0.0\n 26\n0.0\n 36\n1.0\n 17\n0.0\n 27\n0.0\n 37\n0.0\n 40\n480.0\n 41\n1.34\n 42\n50.0\n 43\n0.0\n 44\n0.0\n 50\n0.0\n 51\n0.0\n 71\n0\n 72\n1000\n 73\n1\n 74\n3\n 75\n0\n 76\n0\n 77\n0\n 78\n0\n281\n0\n 65\n0\n146\n0.0\n  0\nENDTAB\n  0\nTABLE\n  2\nLTYPE\n  5\n2\n330\n0\n100\nAcDbSymbolTable\n 70\n3\n  0\nLTYPE\n  5\n24\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nByBlock\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nLTYPE\n  5\n25\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nByLayer\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nLTYPE\n  5\n26\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nContinuous\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nENDTAB\n  0\nTABLE\n  2\nLAYER\n  5\n1\n330\n0\n100\nAcDbSymbolTable\n 70\n18\n  0\nLAYER\n  5\n27\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\n0\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n28\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nDefpoints\n 70\n0\n 62\n7\n  6\nContinuous\n290\n0\n370\n-3\n390\n13\n  0\nLAYER\n  5\n30\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nMARCO_A2\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n31\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nRED_PLANTA\n 70\n0\n 62\n4\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n32\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nPLANTA\n 70\n0\n 62\n8\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n33\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nSIMBOLOGIA\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n34\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nRED_ISOMETRICA\n 70\n0\n 62\n3\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n35\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nVALVULAS\n 70\n0\n 62\n2\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n36\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nFITTINGS\n 70\n0\n 62\n5\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n37\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nARTEFACTOS\n 70\n0\n 62\n6\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n38\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nROTULOS_TRAMOS\n 70\n0\n 62\n4\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n39\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nANOTACIONES\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3A\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nVENTILACION\n 70\n0\n 62\n5\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3B\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nNOTAS\n 70\n0\n 62\n8\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3C\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nCUADRO_TRAMOS\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3D\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nPOTENCIA\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3E\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nCAJETIN\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3F\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nUBICACION\n 70\n0\n 62\n8\n  6\nContinuous\n370\n-3\n390\n13\n  0\nENDTAB\n  0\nTABLE\n  2\nSTYLE\n  5\n5\n330\n0\n100\nAcDbSymbolTable\n 70\n2\n  0\nSTYLE\n  5\n29\n330\n5\n100\nAcDbSymbolTableRecord\n100\nAcDbTextStyleTableRecord\n  2\nStandard\n 70\n0\n 40\n0.0\n 41\n1.0\n 50\n0.0\n 71\n0\n 42\n2.5\n  3\ntxt\n  4\n\n  0\nSTYLE\n  5\n2F\n330\n5\n100\nAcDbSymbolTableRecord\n100\nAcDbTextStyleTableRecord\n  2\nGASPLAN\n 70\n0\n 40\n0.0\n 41\n1.0\n 50\n0.0\n 71\n0\n 42\n2.5\n  3\narial.ttf\n  4\n\n  0\nENDTAB\n  0\nTABLE\n  2\nVIEW\n  5\n7\n330\n0\n100\nAcDbSymbolTable\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nUCS\n  5\n6\n330\n0\n100\nAcDbSymbolTable\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nAPPID\n  5\n3\n330\n0\n100\nAcDbSymbolTable\n 70\n3\n  0\nAPPID\n  5\n2A\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nACAD\n 70\n0\n  0\nAPPID\n  5\n40\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nHATCHBACKGROUNDCOLOR\n 70\n0\n  0\nAPPID\n  5\n41\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nEZDXF\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nDIMSTYLE\n  5\n4\n330\n0\n100\nAcDbSymbolTable\n 70\n1\n100\nAcDbDimStyleTable\n  0\nDIMSTYLE\n105\n2B\n330\n4\n100\nAcDbSymbolTableRecord\n100\nAcDbDimStyleTableRecord\n  2\nStandard\n 70\n0\n  3\n\n  4\n\n 40\n1.0\n 41\n2.5\n 42\n0.625\n 43\n3.75\n 44\n1.25\n 45\n0.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n140\n2.5\n141\n2.5\n142\n0.0\n143\n0.03937007874\n144\n1.0\n145\n0.0\n146\n1.0\n147\n0.625\n148\n0.0\n 71\n0\n 72\n0\n 73\n0\n 74\n0\n 75\n0\n 76\n0\n 77\n1\n 78\n8\n 79\n3\n170\n0\n171\n3\n172\n1\n173\n0\n174\n0\n175\n0\n176\n0\n177\n0\n178\n0\n179\n2\n271\n2\n272\n2\n273\n2\n274\n3\n275\n0\n276\n0\n277\n2\n278\n44\n279\n0\n280\n0\n281\n0\n282\n0\n283\n0\n284\n8\n285\n0\n286\n0\n288\n0\n289\n3\n371\n-2\n372\n-2\n  0\nENDTAB\n  0\nTABLE\n  2\nBLOCK_RECORD\n  5\n9\n330\n0\n100\nAcDbSymbolTable\n 70\n2\n  0\nBLOCK_RECORD\n  5\n17\n330\n9\n100\nAcDbSymbolTableRecord\n100\nAcDbBlockTableRecord\n  2\n*Model_Space\n340\n1A\n  0\nBLOCK_RECORD\n  5\n1B\n330\n9\n100\nAcDbSymbolTableRecord\n100\nAcDbBlockTableRecord\n  2\n*Paper_Space\n340\n1E\n  0\nENDTAB\n  0\nENDSEC\n  0\nSECTION\n  2\nBLOCKS\n  0\nBLOCK\n  5\n18\n330\n17\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockBegin\n  2\n*Model_Space\n 70\n0\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  3\n*Model_Space\n  1\n\n  0\nENDBLK\n  5\n19\n330\n17\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockEnd\n  0\nBLOCK\n  5\n1C\n330\n1B\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockBegin\n  2\n*Paper_Space\n 70\n0\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  3\n*Paper_Space\n  1\n\n  0\nENDBLK\n  5\n1D\n330\n1B\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockEnd\n  0\nENDSEC\n";
 const AUTOCAD_TEXT_DXF_TRAILER="  0\nSECTION\n  2\nOBJECTS\n  0\nDICTIONARY\n  5\nA\n330\n0\n100\nAcDbDictionary\n281\n1\n  3\nACAD_COLOR\n350\nB\n  3\nACAD_GROUP\n350\nC\n  3\nACAD_LAYOUT\n350\nD\n  3\nACAD_MATERIAL\n350\nE\n  3\nACAD_MLEADERSTYLE\n350\nF\n  3\nACAD_MLINESTYLE\n350\n10\n  3\nACAD_PLOTSETTINGS\n350\n11\n  3\nACAD_PLOTSTYLENAME\n350\n12\n  3\nACAD_SCALELIST\n350\n14\n  3\nACAD_TABLESTYLE\n350\n15\n  3\nACAD_VISUALSTYLE\n350\n16\n  3\nEZDXF_META\n350\n2D\n  0\nDICTIONARY\n  5\nB\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\nC\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\nD\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nModel\n350\n1A\n  3\nLayout1\n350\n1E\n  0\nDICTIONARY\n  5\nE\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nByBlock\n350\n1F\n  3\nByLayer\n350\n20\n  3\nGlobal\n350\n21\n  0\nDICTIONARY\n  5\nF\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nStandard\n350\n2C\n  0\nDICTIONARY\n  5\n10\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nStandard\n350\n22\n  0\nDICTIONARY\n  5\n11\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nACDBDICTIONARYWDFLT\n  5\n12\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nNormal\n350\n13\n100\nAcDbDictionaryWithDefault\n340\n13\n  0\nACDBPLACEHOLDER\n  5\n13\n330\n12\n  0\nDICTIONARY\n  5\n14\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\n15\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\n16\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nLAYOUT\n  5\n1A\n330\nD\n100\nAcDbPlotSettings\n  1\n\n  4\nA3\n  6\n\n 40\n7.5\n 41\n20.0\n 42\n7.5\n 43\n20.0\n 44\n420.0\n 45\n297.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n 49\n0.0\n140\n0.0\n141\n0.0\n142\n1.0\n143\n1.0\n 70\n1024\n 72\n1\n 73\n0\n 74\n5\n  7\n\n 75\n16\n 76\n0\n 77\n2\n 78\n300\n147\n1.0\n148\n0.0\n149\n0.0\n100\nAcDbLayout\n  1\nModel\n 70\n1\n 71\n0\n 10\n0.0\n 20\n0.0\n 11\n420.0\n 21\n297.0\n 12\n0.0\n 22\n0.0\n 32\n0.0\n 14\n1e+20\n 24\n1e+20\n 34\n1e+20\n 15\n-1e+20\n 25\n-1e+20\n 35\n-1e+20\n146\n0.0\n 13\n0.0\n 23\n0.0\n 33\n0.0\n 16\n1.0\n 26\n0.0\n 36\n0.0\n 17\n0.0\n 27\n1.0\n 37\n0.0\n 76\n1\n330\n17\n  0\nLAYOUT\n  5\n1E\n330\nD\n100\nAcDbPlotSettings\n  1\n\n  4\nA3\n  6\n\n 40\n7.5\n 41\n20.0\n 42\n7.5\n 43\n20.0\n 44\n420.0\n 45\n297.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n 49\n0.0\n140\n0.0\n141\n0.0\n142\n1.0\n143\n1.0\n 70\n0\n 72\n1\n 73\n0\n 74\n5\n  7\n\n 75\n16\n 76\n0\n 77\n2\n 78\n300\n147\n1.0\n148\n0.0\n149\n0.0\n100\nAcDbLayout\n  1\nLayout1\n 70\n1\n 71\n1\n 10\n0.0\n 20\n0.0\n 11\n420.0\n 21\n297.0\n 12\n0.0\n 22\n0.0\n 32\n0.0\n 14\n1e+20\n 24\n1e+20\n 34\n1e+20\n 15\n-1e+20\n 25\n-1e+20\n 35\n-1e+20\n146\n0.0\n 13\n0.0\n 23\n0.0\n 33\n0.0\n 16\n1.0\n 26\n0.0\n 36\n0.0\n 17\n0.0\n 27\n1.0\n 37\n0.0\n 76\n1\n330\n1B\n  0\nMATERIAL\n  5\n1F\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nByBlock\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMATERIAL\n  5\n20\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nByLayer\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMATERIAL\n  5\n21\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nGlobal\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMLINESTYLE\n  5\n22\n102\n{ACAD_REACTORS\n330\n10\n102\n}\n330\n10\n100\nAcDbMlineStyle\n  2\nStandard\n 70\n0\n  3\n\n 62\n256\n 51\n90.0\n 52\n90.0\n 71\n2\n 49\n0.5\n 62\n256\n  6\nBYLAYER\n 49\n-0.5\n 62\n256\n  6\nBYLAYER\n  0\nMLEADERSTYLE\n  5\n2C\n102\n{ACAD_REACTORS\n330\nF\n102\n}\n330\nF\n100\nAcDbMLeaderStyle\n179\n2\n170\n2\n171\n1\n172\n0\n 90\n2\n 40\n0.0\n 41\n0.0\n173\n1\n 91\n-1056964608\n 92\n-2\n290\n1\n 42\n2.0\n291\n1\n 43\n8.0\n  3\nStandard\n 44\n4.0\n300\n\n342\n29\n174\n1\n175\n1\n176\n0\n178\n1\n 93\n-1056964608\n 45\n4.0\n292\n0\n297\n0\n 46\n4.0\n 94\n-1056964608\n 47\n1.0\n 49\n1.0\n140\n1.0\n294\n1\n141\n0.0\n177\n0\n142\n1.0\n295\n0\n296\n0\n143\n3.75\n271\n0\n272\n9\n273\n9\n  0\nDICTIONARY\n  5\n2D\n330\nA\n100\nAcDbDictionary\n280\n1\n281\n1\n  3\nCREATED_BY_EZDXF\n350\n2E\n  3\nWRITTEN_BY_EZDXF\n350\n42\n  0\nDICTIONARYVAR\n  5\n2E\n330\n2D\n100\nDictionaryVariables\n280\n0\n  1\n1.4.4 @ 2026-10-22T21:37:49.982914+00:00\n  0\nDICTIONARYVAR\n  5\n42\n330\n2D\n100\nDictionaryVariables\n280\n0\n  1\n1.4.4 @ 2026-10-22T21:37:49.984583+00:00\n  0\nENDSEC\n  0\nEOF\n";
 function svgA2ToEditableTextDxf(svgs){
  // Reciclamos las mismas coordenadas y geometría de la exportación compatible R12.
  // Solo cambia la clasificación CAD de los textos: MTEXT nativo + fuente Arial.
  const oldDxf=svgA2ToDxf(svgs);
  const marker='0\r\nSECTION\r\n2\r\nENTITIES\r\n';
  const begin=oldDxf.indexOf(marker);if(begin<0)throw Error('No se encontró la sección ENTITIES');
  const end=oldDxf.indexOf('0\r\nENDSEC\r\n',begin+marker.length);
  if(end<0)throw Error('Archivo CAD incompleto');
  const values=oldDxf.slice(begin+marker.length,end).split('\r\n');
  const records=[];let current=null;
  for(let i=0;i+1<values.length;i+=2){
   const key=values[i].trim(),val=values[i+1];
   if(key==='0'){if(current)records.push(current);current={type:val,attrs:{}};}
   else if(current)current.attrs[key]=val;
  }
  if(current)records.push(current);
  const out=[],add=(k,v)=>{out.push(String(k),String(v));};
  const addBase=(type,attrs,subclass)=>{
   const handle=(0xA000+entityCount++).toString(16).toUpperCase();
   add(0,type);add(5,handle);add(330,'17');add(100,'AcDbEntity');
   add(8,attrs['8']||'ANOTACIONES');add(100,subclass);
  };
  let entityCount=0,mtCount=0;
  for(const record of records){
   const a=record.attrs,t=record.type;
   if(t==='LINE'){
    addBase('LINE',a,'AcDbLine');
    for(const key of ['10','20','30','11','21','31'])add(key,a[key]??'0');
   }else if(t==='CIRCLE'){
    addBase('CIRCLE',a,'AcDbCircle');
    for(const key of ['10','20','30','40'])add(key,a[key]??'0');
   }else if(t==='TEXT'){
    addBase('MTEXT',a,'AcDbMText');
    // AutoCAD clasifica este elemento como "Texto de líneas múltiples" (no como bloque).
    const just=Number(a['72']||0);
    const x=(just&&a['11'])?a['11']:(a['10']||'0');
    const y=(just&&a['21'])?a['21']:(a['20']||'0');
    add(10,x);add(20,y);add(30,0);add(40,a['40']||'2.5');
    add(41,300);add(71,just===1?8:just===2?9:7);
    add(72,1);add(7,'GASPLAN');add(50,0);
    const content=String(a['1']||'').replace(/\\/g,'\\\\').replace(/\{/g,'\\{').replace(/\}/g,'\\}').replace(/\r?\n/g,'\\P');
    add(1,content);mtCount++;
   }
  }
  if(entityCount<100||mtCount<30)throw Error('No se generaron suficientes entidades CAD');
  // DXF 2000, bloques solamente de definición de espacios, sin referencias INSERT.
  const content=AUTOCAD_TEXT_DXF_HEADER+'  0\nSECTION\n  2\nENTITIES\n'+out.map((v,i)=>(i%2===0?String(v).padStart(3,' '):v)).join('\n')+'\n  0\nENDSEC\n'+AUTOCAD_TEXT_DXF_TRAILER;
  return {content:content.replace(/\r?\n/g,'\r\n'),textCount:mtCount,entityCount};
 }
 function downloadTextDxf(){try{
  const pages=[exportIsoSvg()];for(let i=ISO_MAX_TABLE;i<data.segments.length;i+=27)pages.push(exportAppendixSvg(i));
  const {content,textCount}=svgA2ToEditableTextDxf(pages);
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

 $('addBtn').onclick=addSegment;$('applyOptimizer').onclick=applyOptimization;$('restartBtn').onclick=()=>{if(!confirm('¿Restablecer el ejemplo? Se perderán los cambios que no hayas guardado en JSON.'))return;data=defaults();selected='T-AB';camera={yaw:-.64,pitch:.68,zoom:1};syncSettings();initVentFields();refresh();setPage('modelo');toast('Ejemplo restaurado')};document.querySelectorAll('.navbtn[data-page]').forEach(b=>b.onclick=()=>setPage(b.dataset.page));
 $('gasType').onchange=e=>{data.gas=e.target.value;refresh()};$('supplyPressure').onchange=e=>{data.supplyKpa=safe(e.target.value,.1,500,data.supplyKpa);e.target.value=data.supplyKpa;refresh(false)};$('limitDrop').onchange=e=>{data.limitPa=safe(e.target.value,1,20000,data.limitPa);e.target.value=data.limitPa;refresh(false)};
 $('exportBtn').onclick=()=>{const str=JSON.stringify({...data,format:'GasPlan3D-demo',version:3},null,2),blob=new Blob([str],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='gasplan-proyecto.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);toast('Archivo JSON generado')};
 $('importBtn').onclick=()=>$('fileInput').click();
 $('fileInput').onchange=async(e)=>{const f=e.target.files?.[0];if(!f)return;
   try{
     let obj=JSON.parse(await f.text());if(obj.format!=='GasPlan3D-demo'||!Array.isArray(obj.segments)||obj.segments.length>200)throw Error('Formato no reconocido');
     const ids=new Set();for(const t of obj.segments){if(!t.id||ids.has(t.id)||!directions[t.dir]||typeof t.length!=='number'||typeof t.diameter!=='number')throw Error('Tramos inválidos');ids.add(t.id)}
     if(!obj.segments.every(t=>t.startNode&&t.endNode))convertLegacy(obj);
     for(const t of obj.segments){const oldDemand=safe(t.demand,0,500,0);t.diameter=normalizeDiameter(t.diameter);if(typeof t.applianceConnected!=='boolean')t.applianceConnected=oldDemand>0;t.deviceType=applianceTypes.some(x=>x[0]===t.deviceType)?t.deviceType:inferApplianceType(t.device);t.powerKw=safe(t.powerKw??oldDemand*(obj.gas==='GN'?9.5:25.3),0,5000,0);t.valves=Math.round(safe(t.valves,0,30,0));t.elbows=Math.round(safe(t.elbows,0,30,0));t.device=String(t.device||'').slice(0,40)}
     if(!obj.vent)throw Error('Datos de ventilación incompletos');
     validateNetwork(obj.segments);data=obj;data.gas=data.gas==='GN'?'GN':'GLP';data.supplyKpa=safe(data.supplyKpa,.1,500,2.8);data.limitPa=safe(data.limitPa,1,20000,150);
     selected=data.segments[0]?.id||null;syncSettings();initVentFields();refresh();setPage('modelo');toast('Red conectada importada correctamente');
   }catch(err){toast('Proyecto rechazado: '+err.message)}e.target.value='';
 };
 function syncSettings(){$('gasType').value=data.gas;$('supplyPressure').value=data.supplyKpa;$('limitDrop').value=data.limitPa;syncSheetFields()}
 function syncSheetFields(){data.sheet??={address:'',owner:'',installer:'',license:'',code:'GP-ISO-001'};
  const pairs={sheetTitle:['name'],sheetAddress:['sheet','address'],sheetOwner:['sheet','owner'],sheetInstaller:['sheet','installer'],sheetLicense:['sheet','license'],sheetCode:['sheet','code']};
  for(const [id,keys] of Object.entries(pairs)){$(id).value=keys.length===1?(data.name||''):(data.sheet[keys[1]]||'');$(id).oninput=e=>{if(keys.length===1)data.name=e.target.value;else data.sheet[keys[1]]=e.target.value}}}

 syncSettings();initVentFields();refresh();window.addEventListener('resize',()=>requestAnimationFrame(drawScene));
})();
