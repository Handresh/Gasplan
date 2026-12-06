(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const network = isNode ? require('../model/network.cjs') : root.GasPlan3D.network;
  const sourceAssembly = isNode ? require('../model/source-assembly.cjs') : root.GasPlan3D.sourceAssembly;
  const project = isNode ? require('../model/project.cjs') : root.GasPlan3D.project;
  const fittingCatalog = isNode ? require('../model/fitting-catalog.cjs') : root.GasPlan3D.fittingCatalog;
  const api = factory(network, project, sourceAssembly, fittingCatalog);
  if (isNode) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.exporters ??= {};
    root.GasPlan3D.exporters.sheetSvg = api;
  }
})(globalThis, function (network, project, sourceAssemblyApi, fittingCatalog) {
  'use strict';
  const {validateNetwork}=network;
  const {applianceName}=project;
 // Plano A2. La estructura de lámina se inspira en la plantilla A2 suministrada por el usuario.
 // Contenido dinámico: NO reutilizar datos, firmas ni dibujos de la instalación de ejemplo de esa plantilla.
 const ISO_W=1684,ISO_H=1191,ISO_MAX_TABLE=10;
 function svgEsc(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[ch]));}
 const one=n=>Number(n||0).toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1});
 const short=(s,n=40)=>{const v=String(s||'').trim();return v.length>n?v.slice(0,n-1)+'…':v};
 function isoTools(){const out=[],push=t=>out.push(t);
  const T=(x,y,s,sz=13,other='')=>`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${sz}" ${other}>${Array.isArray(s)?s.map((line,index)=>`<tspan x="${x.toFixed(1)}"${index?` dy="${(sz*1.1).toFixed(1)}"`:''}>${svgEsc(line)}</tspan>`).join(''):svgEsc(s)}</text>`;
  const L=(x,y,X,Y,w=1,other='',stroke='#111')=>`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${X.toFixed(1)}" y2="${Y.toFixed(1)}" stroke="${stroke}" stroke-width="${w}" ${other}/>`;
  const R=(x,y,w,h,other='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${other}/>`;
  const C=(x,y,r,other='')=>`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" ${other}/>`;
  const P=(pts,other='')=>`<polyline points="${pts.map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ')}" ${other}/>`;
  const head=()=>{
   push(`<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="594mm" height="420mm" viewBox="0 0 ${ISO_W} ${ISO_H}" role="img" aria-label="Plano A2 isométrico de gas">`);
   push('<style>text{font-family:Arial,Helvetica,sans-serif;fill:#111} .b{font-weight:bold} .sm{fill:#4b4b4b} .no{fill:#777} .line{stroke:#111;fill:none} .m{stroke:#666;fill:none}</style>');
   push('<defs><linearGradient id="gas-cylinder-body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b99428"/><stop offset=".28" stop-color="#f5d14f"/><stop offset=".48" stop-color="#ffeb91"/><stop offset=".7" stop-color="#f5d14f"/><stop offset="1" stop-color="#c29b2e"/></linearGradient></defs>');
   push(R(0,0,ISO_W,ISO_H,'fill="white"'));push(R(24,24,1636,1143,'fill="none" stroke="#111" stroke-width="1.2" data-cad-layer="MARCO_A2"'));
  };
  return {out,push,T,L,R,C,P,head};
 }
 function isoTransform(points,region,mode='iso',extraPoints=[]){
  const pr=p=>mode==='plan'?[p[0],p[2]]:[(p[0]-p[2])*.8660254,(p[0]+p[2])*.5-p[1]];
  const xy=[...Object.values(points),...extraPoints].map(pr),minX=Math.min(0,...xy.map(v=>v[0])),maxX=Math.max(0,...xy.map(v=>v[0])),minY=Math.min(0,...xy.map(v=>v[1])),maxY=Math.max(0,...xy.map(v=>v[1]));
  const f=Math.min((region.w-2*region.pad)/Math.max(1,maxX-minX),(region.h-2*region.pad)/Math.max(1,maxY-minY),mode==='plan'?45:48);
  const xx=region.x+region.w/2-(minX+maxX)/2*f,yy=region.y+region.h/2-(minY+maxY)/2*f;
  return value=>{const p=Array.isArray(value)?value:points[value],loc=pr(p);return {x:xx+loc[0]*f,y:yy+loc[1]*f}};
 }
 // Solo para el dibujo: los recorridos cortos se amplían y los largos se comprimen.
 // Las longitudes originales siguen intactas en cálculos, planos y rótulos.
 function schematicIsoTopology(segments,topologyData){
  const positions={A:[0,0,0]},paths={},routes={},pending=new Set(segments.map(segment=>segment.id));
  while(pending.size){
   let progressed=false;
   for(const segment of segments){
    if(!pending.has(segment.id)||!positions[segment.startNode])continue;
    let cursor=[...positions[segment.startNode]];const points=[cursor],legs=[],sourceLegs=topologyData.routes[segment.id]||[],lengths=sourceLegs.map(leg=>Math.max(.35,Math.sqrt(Math.max(0,Number(leg.length)||0)))),runs=[];
    sourceLegs.forEach((leg,index)=>{const previous=runs.at(-1);if(previous?.dir===leg.dir){previous.indices.push(index);previous.length+=lengths[index]}else runs.push({dir:leg.dir,indices:[index],length:lengths[index]})});
    const labelRun=runs.sort((a,b)=>b.length-a.length)[0];
    if(labelRun&&labelRun.length<1.8)for(const index of labelRun.indices)lengths[index]*=1.8/labelRun.length;
    for(const [index,leg] of sourceLegs.entries()){
     const length=lengths[index],direction=network.directions[leg.dir],end=cursor.map((value,axis)=>value+direction[axis]*length);
     legs.push({...leg,start:cursor,end,length});cursor=end;points.push(cursor);
    }
    positions[segment.endNode]=cursor;paths[segment.id]=points;routes[segment.id]=legs;pending.delete(segment.id);progressed=true;
   }
   if(!progressed)throw Error('No se pudo ordenar la red para el isométrico esquemático');
  }
  return {pos:positions,paths,routes};
 }
 function isoDirectionVector(dir){const [x,y,z]=network.directions[dir]||network.directions['+X'];return {x:(x-z)*.8660254,y:(x+z)*.5-y}}
 function isoDirectionAxis(dir){return (network.directions[dir]||network.directions['+X']).findIndex(value=>value!==0)}
 function isoCrossDirection(dir){return isoDirectionAxis(dir)===1?'+X':'+Y'}
 function teeBranchDirection(mainDir,preferred){
  const main=network.directions[mainDir]||network.directions['+X'],branch=network.directions[preferred];
  return branch&&main.reduce((sum,value,index)=>sum+value*branch[index],0)===0?preferred:isoCrossDirection(mainDir);
 }
 function isoCirclePoints(x,y,r,normalDir){
  const axis=isoDirectionAxis(normalDir),across=axis===0?['+Y','+Z']:axis===1?['+X','+Z']:['+X','+Y'],a=isoDirectionVector(across[0]),b=isoDirectionVector(across[1]);
  return Array.from({length:12},(_,index)=>{const angle=index*Math.PI/6;return [x+r*(a.x*Math.cos(angle)+b.x*Math.sin(angle)),y+r*(a.y*Math.cos(angle)+b.y*Math.sin(angle))]});
 }
 function isoPolygon(push,points,fill,layer='ACCESORIOS',strokeWidth=1.2){push('<polygon points="'+points.map(point=>point.map(value=>value.toFixed(1)).join(',')).join(' ')+'" fill="'+fill+'" stroke="#111" stroke-width="'+strokeWidth+'" data-cad-layer="'+layer+'"/>')}
 function teeSymbolGeometry(push,L,x,y,main,branch,layer='ACCESORIOS',scale=1){
  push(L(x-main.x*14*scale,y-main.y*14*scale,x+main.x*14*scale,y+main.y*14*scale,1.9*scale,'data-cad-layer="'+layer+'"'));
  push(L(x,y,x+branch.x*12*scale,y+branch.y*12*scale,1.9*scale,'data-cad-layer="'+layer+'"'));
 }
 function isoCylinderSymbol(push,L,cx,topY,bottomY,width,layer='CILINDROS'){
  const rx=width/2,ry=rx*.48,height=bottomY-topY,neckY=topY+height*.16,neckR=rx*.43,shoulderY=topY+height*.3,baseY=bottomY-ry*1.6;
  // Curvas muestreadas: suaves en SVG/PDF y conservadas como contornos editables en DXF R12.
  const arc=(x,y,a,b,start=0,end=Math.PI*2,steps=48)=>Array.from({length:steps+1},(_,index)=>{const angle=start+(end-start)*index/steps;return [x+a*Math.cos(angle),y+b*Math.sin(angle)]});
  const curve=(a,b,c,d)=>Array.from({length:17},(_,index)=>{const t=index/16,s=1-t;return [s*s*s*a[0]+3*s*s*t*b[0]+3*s*t*t*c[0]+t*t*t*d[0],s*s*s*a[1]+3*s*s*t*b[1]+3*s*t*t*c[1]+t*t*t*d[1]]});
  const right=curve([cx+neckR,neckY],[cx+rx*.95,neckY],[cx+rx,shoulderY-height*.05],[cx+rx,shoulderY]),left=right.map(([x,y])=>[2*cx-x,y]).reverse();
  isoPolygon(push,arc(cx,bottomY-ry*.55,rx*.96,ry*.55),'#c29b2e',layer,.9);
  isoPolygon(push,[...right,[cx+rx,baseY],...arc(cx,baseY,rx,ry,0,Math.PI,24),[cx-rx,shoulderY],...left,...arc(cx,neckY,neckR,neckR*.48,Math.PI,Math.PI*2,24)],'url(#gas-cylinder-body)',layer,.95);
  const collarR=rx*.5,collarRy=collarR*.48,collarTop=topY+collarRy,collarBottom=neckY;
  isoPolygon(push,[...arc(cx,collarTop,collarR,collarRy,Math.PI,Math.PI*2,24),[cx+collarR,collarBottom],...arc(cx,collarBottom,collarR,collarRy,0,Math.PI,24)],'#e8c34e',layer,.8);
  isoPolygon(push,arc(cx,collarTop,collarR,collarRy),'#ffe791',layer,.8);
  isoPolygon(push,arc(cx,collarTop,collarR*.65,collarRy*.65),'#8b762f',layer,.5);
  push(L(cx,collarTop+collarRy*.2,cx,collarBottom-collarRy*.3,.85,'stroke-linecap="round" data-cad-layer="'+layer+'"','#80601d'));
 }
 // Una anotación por tramo, paralela a su recorrido y sin tapar la tubería.
 // La rotación CAD se guarda aparte porque el eje Y de DXF crece hacia arriba.
 function isoLabeler(tools,region,pipes){
  const boxes=[],symbols=[],pending=[],overlap=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
  const place=(text,anchors,size=10,layer='ACCESORIOS')=>{
   const lines=(Array.isArray(text)?text:[text]).map(String),characters=Math.max(...lines.map(line=>line.length));let best=null;
   for(const [rank,anchor] of anchors.entries()){
    const legLength=Math.hypot(anchor.end.x-anchor.start.x,anchor.end.y-anchor.start.y),fontSize=Math.max(7.5,Math.min(size,(legLength-10)/(characters*.6))),width=characters*fontSize*.6+6,top=-fontSize*.85,bottom=(lines.length-1)*fontSize*1.1+fontSize*.25;
    let angle=Math.atan2(anchor.end.y-anchor.start.y,anchor.end.x-anchor.start.x)*180/Math.PI;
    if(angle>90)angle-=180;if(angle<-90)angle+=180;
    const rad=angle*Math.PI/180,ux=Math.cos(rad),uy=Math.sin(rad),nx=uy,ny=-ux;
    const mid={x:(anchor.start.x+anchor.end.x)/2,y:(anchor.start.y+anchor.end.y)/2},limit=Math.max(0,(legLength-width-8)/2),preferred=Math.max(-limit,Math.min(limit,(anchor.point.x-mid.x)*ux+(anchor.point.y-mid.y)*uy));
    for(const offset of [bottom+4,top-4,bottom+7,top-7])for(const slide of new Set([preferred,0,-limit,limit])){
     const x=mid.x+nx*offset+ux*slide,y=mid.y+ny*offset+uy*slide;
     const corners=[[-width/2,top],[width/2,top],[width/2,bottom],[-width/2,bottom]].map(([u,v])=>({x:x+ux*u-uy*v,y:y+uy*u+ux*v}));
     const box={left:Math.min(...corners.map(p=>p.x)),right:Math.max(...corners.map(p=>p.x)),top:Math.min(...corners.map(p=>p.y)),bottom:Math.max(...corners.map(p=>p.y))};
     let crossings=0;
     for(const pipe of pipes){
      const local=p=>[(p.x-x)*ux+(p.y-y)*uy,-(p.x-x)*uy+(p.y-y)*ux],a=local(pipe.start),b=local(pipe.end);
      let low=0,high=1;
      for(const [axis,min,max] of [[0,-width/2-2,width/2+2],[1,top-2,bottom+2]]){
       const delta=b[axis]-a[axis];
       if(Math.abs(delta)<1e-8){if(a[axis]<min||a[axis]>max){high=-1;break}}
       else {const t1=(min-a[axis])/delta,t2=(max-a[axis])/delta;low=Math.max(low,Math.min(t1,t2));high=Math.min(high,Math.max(t1,t2))}
      }
      if(low<=high)crossings++;
     }
     const outside=Math.max(0,region.x-box.left)+Math.max(0,box.right-region.x-region.w)+Math.max(0,region.y-box.top)+Math.max(0,box.bottom-region.y-region.h);
     const cost=boxes.reduce((sum,existing)=>sum+overlap(box,existing),0)*12+symbols.reduce((sum,symbol)=>sum+overlap(box,symbol),0)*12+crossings*1000+outside*200+Math.abs(offset)*.5+Math.abs(slide)*.25+rank*8;
     if(!best||cost<best.cost)best={x,y,angle,box,cost,fontSize};
    }
   }
   if(!best)return;
   boxes.push(best.box);
   tools.push(tools.T(best.x,best.y,text,best.fontSize,`text-anchor="middle" font-style="italic" transform="rotate(${best.angle.toFixed(3)} ${best.x.toFixed(1)} ${best.y.toFixed(1)})" data-cad-angle="${(-best.angle).toFixed(3)}" data-cad-layer="${layer}"`));
  };
  const label=(...args)=>pending.push(args);
  label.reserve=(point,rx=12,ry=rx)=>symbols.push({left:point.x-rx,right:point.x+rx,top:point.y-ry,bottom:point.y+ry});
  label.flush=()=>{for(const args of pending)place(...args);pending.length=0};
  return label;
 }
 function isoSymbolValve(push,L,x,y,ux,uy,layer='VALVULAS',label=null,scale=1,crossVector=null){const nx=crossVector?.x??-uy,ny=crossVector?.y??ux,p=(a,b)=>[x+ux*a*scale+nx*b*scale,y+uy*a*scale+ny*b*scale];
  label?.reserve({x,y},17*scale);
  const poly=trip=>'<polygon points="'+trip.map(q=>q.map(v=>v.toFixed(1)).join(',')).join(' ')+'" fill="white" stroke="#111" stroke-width="'+(1.8*scale)+'" data-cad-layer="'+layer+'"/>';
  push(poly([p(-10,-6),p(0,0),p(-10,6)]));push(poly([p(10,-6),p(0,0),p(10,6)]));
  let a=p(0,0),b=p(0,15),l=p(-5,15),r=p(5,15);push(L(...a,...b,1.7*scale,'data-cad-layer="'+layer+'"'));push(L(...l,...r,1.7*scale,'data-cad-layer="'+layer+'"'));
 }
 function isoSymbolTee(push,L,x,y,mainDir,branchDir,layer='ACCESORIOS',scale=1){teeSymbolGeometry(push,L,x,y,isoDirectionVector(mainDir),isoDirectionVector(teeBranchDirection(mainDir,branchDir)),layer,scale)}
 function routeAccessorySymbol(push,L,C,T,xy,segment,route,accessory,layer='ACCESORIOS',label=null,scale=1,isometric=false){
  const sample=accessory.type==='regulator'?network.routeStartSample(route):network.routeAccessorySample(segment,route,accessory.afterSubsegmentId);if(!sample)return;
  const regulatorOffset=accessory.type==='regulator'?Math.min(.25,(route[0]?.length||.5)*.45):0,point=xy(sample.point.map((value,index)=>value+network.directions[sample.dir][index]*regulatorOffset)),start=xy(sample.start),end=xy(sample.end),dx=end.x-start.x,dy=end.y-start.y,mag=Math.max(1,Math.hypot(dx,dy)),ux=dx/mag,uy=dy/mag,px=-uy,py=ux;
  const crossDir=isoCrossDirection(sample.dir),cross=isometric?isoDirectionVector(crossDir):{x:px,y:py};
  if(accessory.type==='shutoff')isoSymbolValve(push,L,point.x,point.y,ux,uy,layer,label,scale,isometric?cross:null);
  else if(accessory.type==='regulator'){
   if(isometric)isoPolygon(push,isoCirclePoints(point.x,point.y,7*scale,sample.dir),'white',layer,1.8*scale);
   else push(C(point.x,point.y,7*scale,'fill="white" stroke="#111" stroke-width="'+(1.8*scale)+'" data-cad-layer="'+layer+'"'));
   push(L(point.x,point.y,point.x+cross.x*15*scale,point.y+cross.y*15*scale,1.5*scale,'data-cad-layer="'+layer+'"'));
   if(label?.showAccessoryText){label.reserve(point,12*scale);label('REG',[{point,start,end}],8,layer)}else if(!label)push(T(point.x+10,point.y-10,'REG',9,'class="b" data-cad-layer="'+layer+'"'));
  }else if(accessory.type==='testTee'){
   const branch={x:point.x+cross.x*14*scale,y:point.y+cross.y*14*scale};push(L(point.x,point.y,branch.x,branch.y,1.8*scale,'data-cad-layer="'+layer+'"'));
   if(isometric)isoPolygon(push,isoCirclePoints(branch.x,branch.y,3.5*scale,crossDir),'white',layer,1.4*scale);
   else push(C(branch.x,branch.y,3.5*scale,'fill="white" stroke="#111" stroke-width="'+(1.4*scale)+'" data-cad-layer="'+layer+'"'));
   if(label?.showAccessoryText){label.reserve(branch,7*scale);label('TP',[{point:branch,start,end}],8,layer)}else if(!label)push(T(branch.x+7,branch.y-7,'TP',9,'class="b" data-cad-layer="'+layer+'"'));
  }
 }
 function routeEndAccessorySymbol(push,L,C,T,P,xy,segment,route,diaLabel,label=null,scale=1,isometric=false,teeBranchDir=null){
  const accessories=segment.endAccessories;if(!accessories||!route?.length)return;
  const transition=accessories.diameterTransition;
  if(accessories.shutoff){const sample=network.routeEndSample(route,transition ? .42 : .18);if(sample){const point=xy(sample.point),start=xy(sample.start),end=xy(sample.end),mag=Math.hypot(end.x-start.x,end.y-start.y)||1,cross=isometric?isoDirectionVector(isoCrossDirection(sample.dir)):null;isoSymbolValve(push,L,point.x,point.y,(end.x-start.x)/mag,(end.y-start.y)/mag,'ACCESORIOS',label,scale,cross)}}
  if(transition){
   const sample=network.routeEndSample(route,accessories.shutoff ? .1 : .18);if(sample){
    const point=xy(sample.point),start=xy(sample.start),end=xy(sample.end),mag=Math.hypot(end.x-start.x,end.y-start.y)||1,ux=(end.x-start.x)/mag,uy=(end.y-start.y)/mag,normal=isometric?isoDirectionVector(isoCrossDirection(sample.dir)):{x:-uy,y:ux},px=normal.x,py=normal.y,half=8*scale,narrowFirst=transition.type==='expansion',startWidth=(narrowFirst?2.8:5.5)*scale,endWidth=(narrowFirst?5.5:2.8)*scale;
    const shape=[{x:point.x-ux*half+px*startWidth,y:point.y-uy*half+py*startWidth},{x:point.x+ux*half+px*endWidth,y:point.y+uy*half+py*endWidth},{x:point.x+ux*half-px*endWidth,y:point.y+uy*half-py*endWidth},{x:point.x-ux*half-px*startWidth,y:point.y-uy*half-py*startWidth}];
    push(P([...shape,shape[0]].map(item=>[item.x,item.y]),'fill="white" stroke="#111" stroke-width="'+(1.2*scale)+'" data-cad-layer="ACCESORIOS"'));
    const text=(transition.type==='reduction'?'RED.':'AMP.')+' Ø '+diaLabel(transition.fromDiameter)+' → '+diaLabel(transition.toDiameter);
    if(label?.showAccessoryText){label.reserve(point,12*scale);label(text,[{point,start,end}],8)}else if(!label)push(T(point.x+px*11,point.y+py*11-10,text,8,'class="b" data-cad-layer="ACCESORIOS"'));
   }
  }
  const tee=fittingCatalog.teeType(accessories.teeType),last=route.at(-1);
  if(tee&&last){
   const point=xy(last.end),start=xy(last.start),mag=Math.hypot(point.x-start.x,point.y-start.y)||1,ux=(point.x-start.x)/mag,uy=(point.y-start.y)/mag,branchDir=teeBranchDirection(last.dir,teeBranchDir),branchVector=isometric?isoDirectionVector(branchDir):{x:uy,y:-ux},branch={x:point.x+branchVector.x*12*scale,y:point.y+branchVector.y*12*scale},layer='data-cad-layer="ACCESORIOS"';
   if(isometric)isoSymbolTee(push,L,point.x,point.y,last.dir,branchDir,'ACCESORIOS',scale);
   else teeSymbolGeometry(push,L,point.x,point.y,{x:ux,y:uy},branchVector,'ACCESORIOS',scale);
   const text=tee.label.replace('Tee So/So/So · ','TEE · ');
   if(label?.showAccessoryText){label.reserve(point,16*scale,14*scale);label(text,[{point:branch,start,end:point}],8)}else if(!label)push(T(branch.x+branchVector.x*4,branch.y+branchVector.y*4-9,text,8,'class="b" '+layer));
  }
 }
 function sourceAssemblySymbols(push,L,C,T,R,xy,layout,mode='iso',label=null,scale=1){
  if(!layout?.regulators?.length)return;
  const sourceSymbolScale=scale;
  const lineStyle=mode==='plan'?'data-cad-layer="RED_PLANTA"':'data-cad-layer="RED_ISOMETRICA"';
  const legs=[...layout.outlet.legs,...layout.collector,...layout.regulators.flatMap(item=>item.route)];
  if(layout.isSimplePair&&layout.outlet.testTee&&layout.outlet.testTeePoint&&!layout.outlet.testTeePoint.onRootSegment){
   legs.push({id:'TP-STUB',start:[0,0,0],end:layout.outlet.testTeePoint.point,dir:'-Y',length:sourceAssemblyApi.SIMPLE_BASTON_STEP_M});
  }
  for(const leg of legs){const a=xy(leg.start),b=xy(leg.end);if(mode==='plan'&&Math.hypot(a.x-b.x,a.y-b.y)<.01)continue;push(L(a.x,a.y,b.x,b.y,mode==='plan'?2:2.3,'stroke-linecap="round" '+lineStyle))}
  for(const regulator of layout.regulators){
   const p=xy(regulator.point),layer='data-cad-layer="ACCESORIOS"';
   const regulatorLeg=regulator.route.at(-1)||layout.outlet.legs.at(-1);
   const regulatorDir=regulatorLeg?.dir||'+Y';
   if(mode==='iso')isoPolygon(push,isoCirclePoints(p.x,p.y,7*scale,regulatorDir),'white','ACCESORIOS',1.8*scale);
   else push(C(p.x,p.y,7*scale,'fill="white" stroke="#111" stroke-width="'+(1.8*scale)+'" '+layer));
   const regulatorStem=mode==='iso'?isoDirectionVector(isoCrossDirection(regulatorDir)):{x:0,y:-1};push(L(p.x,p.y,p.x+regulatorStem.x*15*scale,p.y+regulatorStem.y*15*scale,1.5*scale,layer));
   if(label?.showAccessoryText){if(regulatorLeg){label.reserve(p,12*scale);label('REG '+regulator.id,[{point:p,start:xy(regulatorLeg.start),end:xy(regulatorLeg.end)}],8)}}else if(!label)push(T(p.x+10,p.y-10,regulator.id,9,'class="b" '+layer));
   for(const cylinder of regulator.cylinders){
    const c=xy(cylinder.center);
    if(mode==='plan'){const edge=xy([cylinder.center[0]+cylinder.radius,cylinder.center[1],cylinder.center[2]]),radius=Math.max(2,Math.hypot(edge.x-c.x,edge.y-c.y));push(C(c.x,c.y,radius,'fill="#f4d56a" stroke="#111" stroke-width="1.2" data-cad-layer="CILINDROS"'))}
    else {const top=xy([cylinder.center[0],cylinder.center[1]+cylinder.height/2,cylinder.center[2]]),bottom=xy([cylinder.center[0],cylinder.center[1]-cylinder.height/2,cylinder.center[2]]),edge=xy([cylinder.center[0]+cylinder.radius,cylinder.center[1],cylinder.center[2]]),width=Math.max(7,Math.abs(edge.x-c.x)*2);
     isoCylinderSymbol(push,L,c.x,top.y,bottom.y,width,'CILINDROS');
    }
   }
   if(mode==='plan'&&!label)push(T(p.x,p.y+26,regulator.cylinderCount+' × 45 kg',8,'text-anchor="middle" data-cad-layer="CILINDROS"'));
  }
  const sampleSymbol=(sample,type)=>{if(!sample)return;const q=xy(sample.point),a=xy(sample.start),b=xy(sample.end),dx=b.x-a.x,dy=b.y-a.y,mag=Math.hypot(dx,dy),collapsed=mode==='plan'&&mag<.01,shift=type==='shutoff'?14:-14;if(collapsed){q.x+=shift;push(L(q.x-shift,q.y,q.x,q.y,.8,'data-cad-layer="ACCESORIOS"'))}const ux=mag>.01?dx/mag:1,uy=mag>.01?dy/mag:0,isometric=mode==='iso',scale=isometric?label?.symbolScale||1:sourceSymbolScale,crossDir=isoCrossDirection(sample.dir),cross=isometric?isoDirectionVector(crossDir):{x:-uy,y:ux};
   if(type==='shutoff')isoSymbolValve(push,L,q.x,q.y,ux,uy,'ACCESORIOS',label,scale,isometric?cross:null);
   else {const branch={x:q.x+cross.x*14*scale,y:q.y+cross.y*14*scale};push(L(q.x,q.y,branch.x,branch.y,1.8*scale,'data-cad-layer="ACCESORIOS"'));if(isometric)isoPolygon(push,isoCirclePoints(branch.x,branch.y,3.5*scale,crossDir),'white','ACCESORIOS',1.4*scale);else push(C(branch.x,branch.y,3.5*scale,'fill="white" stroke="#111" stroke-width="'+(1.4*scale)+'" data-cad-layer="ACCESORIOS"'));if(label?.showAccessoryText){label.reserve(branch,7*scale);label('TP',[{point:branch,start:a,end:b}],8)}else if(!label)push(T(branch.x+7,branch.y-7,'TP',9,'class="b" data-cad-layer="ACCESORIOS"'))}
  };
  if(layout.outlet.shutoff)sampleSymbol(layout.outlet.shutoffPoint,'shutoff');
  if(layout.outlet.testTee)sampleSymbol(layout.outlet.testTeePoint,'testTee');
 }
 function isoAnnotations(data,diaLabel,pos,routes,label){
  for(const s of data.segments){
   const runs=[];
   for(const leg of routes[s.id]){const previous=runs.at(-1);if(previous?.dir===leg.dir)previous.end=leg.end;else runs.push({start:leg.start,end:leg.end,dir:leg.dir})}
   const projected=runs.map(leg=>({start:pos(leg.start),end:pos(leg.end)})).sort((a,b)=>Math.hypot(b.end.x-b.start.x,b.end.y-b.start.y)-Math.hypot(a.end.x-a.start.x,a.end.y-a.start.y));
   const text=[`${s.id} · Ø ${diaLabel(s.diameter)}`,`L: ${one(s.length)} m`],minimumWidth=Math.max(...text.map(line=>line.length))*7.5*.6+14,fitting=projected.filter(leg=>Math.hypot(leg.end.x-leg.start.x,leg.end.y-leg.start.y)>=minimumWidth);
   const anchors=(fitting.length?fitting.slice(0,3):projected.slice(0,1)).flatMap(leg=>[.5,.35,.65].map(t=>({...leg,point:{x:leg.start.x+(leg.end.x-leg.start.x)*t,y:leg.start.y+(leg.end.y-leg.start.y)*t}})));
   label(text,anchors,9,'ROTULOS_TRAMOS');
  }
 }
 function planDrawing(tools,data,topology,supply,diaLabel){
  const {push,T,L,R,C,P}=tools,region={x:58,y:562,w:944,h:266},drawing={x:288,y:572,w:484,h:244,pad:24};
  const points=[...Object.values(topology.paths).flat(),...supply.points],xy=isoTransform(topology.pos,drawing,'plan',points),quiet=()=>{};
  quiet.reserve=()=>{};
  // La altura no se transforma en distancia horizontal: una montante sigue siendo un punto en planta.
  push('<g id="plan-network">');
  sourceAssemblySymbols(push,L,C,T,R,xy,supply,'plan',quiet,.55);
  const annotations=[],verticalPoints=new Map();
  for(const segment of data.segments){
   const route=topology.routes[segment.id],visible=route.filter(leg=>leg.dir!=='-Y'&&leg.dir!=='+Y');
   for(const leg of visible){const a=xy(leg.start),b=xy(leg.end);push(L(a.x,a.y,b.x,b.y,1.8,'data-cad-layer="RED_PLANTA"'))}
   for(const leg of route.filter(leg=>leg.dir==='-Y'||leg.dir==='+Y')){const p=xy(leg.start);verticalPoints.set(`${p.x.toFixed(1)}|${p.y.toFixed(1)}`,p)}
   const longest=[...visible].sort((a,b)=>b.length-a.length)[0],anchor=xy(longest?longest.start.map((v,i)=>(v+longest.end[i])/2):route[0].start);
   const rising=route.some(leg=>leg.dir==='+Y'),falling=route.some(leg=>leg.dir==='-Y'),heightNote=rising&&falling?'SUBE / BAJA':rising?'SUBE':falling?'BAJA':'';
   const details=[],transition=segment.endAccessories?.diameterTransition,tee=fittingCatalog.teeType(segment.endAccessories?.teeType);
   if(transition)details.push(`${transition.type==='reduction'?'RED.':'AMP.'} Ø ${diaLabel(transition.fromDiameter)} → ${diaLabel(transition.toDiameter)}`);
   if(tee)details.push(tee.label.replace('Tee So/So/So · ','TEE · '));
   annotations.push({segment,anchor,heightNote,details});
   // Los accesorios de una montante se muestran junto a su rótulo, evitando apilarlos en un punto.
   for(const accessory of segment.accessories||[]){const sample=accessory.type==='regulator'?network.routeStartSample(route):network.routeAccessorySample(segment,route,accessory.afterSubsegmentId);if(sample&&Math.abs(network.directions[sample.dir][1])<.5)routeAccessorySymbol(push,L,C,T,xy,segment,route,accessory,'ACCESORIOS',quiet,.55)}
   if(visible.length&&Math.abs(network.directions[route.at(-1).dir][1])<.5)routeEndAccessorySymbol(push,L,C,T,P,xy,segment,route,diaLabel,quiet,.55);
  }
  for(const p of verticalPoints.values()){push(C(p.x,p.y,4,'fill="white" stroke="#111" stroke-width="1.2" data-cad-layer="RED_PLANTA"'));push(L(p.x-3,p.y+3,p.x+3,p.y-3,1,'data-cad-layer="RED_PLANTA"'))}
  const columns=[[],[]],capacity=Math.ceil(annotations.length/2);
  for(const item of annotations.sort((a,b)=>a.anchor.x-b.anchor.x))columns[columns[0].length<capacity?0:1].push(item);
  columns.forEach((items,side)=>{
   items.sort((a,b)=>a.anchor.y-b.anchor.y||a.anchor.x-b.anchor.x);
   const step=Math.min(44,region.h/Math.max(1,items.length)),lineCount=Math.max(2,...items.map(item=>2+item.details.length)),font=Math.min(10,(step-4)/(lineCount*1.15)),startY=region.y+(region.h-step*items.length)/2;
   items.forEach((item,index)=>{
    const {segment,anchor,heightNote}=item,x=side?794:266,y=startY+index*step+font,edge=side?786:276,elbow=side?778:284,textAnchor=side?'start':'end';
    push(P([[anchor.x,anchor.y],[elbow,anchor.y],[edge,y+2]],'fill="none" stroke="#888" stroke-width=".65" data-cad-layer="ROTULOS_TRAMOS"'));
    push(C(anchor.x,anchor.y,1.8,'fill="#111" data-cad-layer="RED_PLANTA"'));
    push(T(x,y,`${segment.id} · Ø ${diaLabel(segment.diameter)}`,font,`class="b" text-anchor="${textAnchor}" data-cad-layer="ROTULOS_TRAMOS"`));
    push(T(x,y+font*1.15,`L: ${one(segment.length)} m${heightNote?' · '+heightNote:''}`,font*.9,`text-anchor="${textAnchor}" data-cad-layer="ROTULOS_TRAMOS"`));
    item.details.forEach((text,i)=>push(T(x,y+font*1.15*(i+2),text,Math.min(font*.9,175/(text.length*.6)),`text-anchor="${textAnchor}" data-cad-layer="ACCESORIOS"`)));
    // Símbolos de accesorios sobre tramos verticales: referencia horizontal junto al texto.
    const route=topology.routes[segment.id],verticalAccessories=(segment.accessories||[]).filter(accessory=>{const sample=accessory.type==='regulator'?network.routeStartSample(route):network.routeAccessorySample(segment,route,accessory.afterSubsegmentId);return sample&&Math.abs(network.directions[sample.dir][1])>.5});
    let iconX=side?x+145:76;const iconY=y+4;
    for(const accessory of verticalAccessories){const sample=accessory.type==='regulator'?network.routeStartSample(route):network.routeAccessorySample(segment,route,accessory.afterSubsegmentId),symbolXY=p=>({x:iconX+(p[1]-sample.point[1])*8,y:iconY});routeAccessorySymbol(push,L,C,T,symbolXY,segment,route,accessory,'ACCESORIOS',quiet,.5);iconX+=18}
    if(Math.abs(network.directions[route.at(-1).dir][1])>.5){const end=route.at(-1).end,symbolXY=p=>({x:iconX+(p[1]-end[1])*24,y:iconY});routeEndAccessorySymbol(push,L,C,T,P,symbolXY,segment,route,diaLabel,quiet,.5)}
   });
  });
  const sourceNote=supply.regulators.map(regulator=>`${regulator.id}: ${regulator.cylinderCount} × 45 kg`).join(' · ')+(supply.outlet.testTee?' · TP: TEE DE PRUEBA':'');
  if(sourceNote)push(T(62,842,sourceNote,Math.min(9,930/(sourceNote.length*.6)),'class="sm" data-cad-layer="CILINDROS"'));
  push('</g>');
 }
 function clippedWallHatch(push,L,x0,y0,w,h,step=14){
  const x1=x0+w,y1=y0+h;
  for(let k=x0-h;k<x1;k+=step){
   const tMin=Math.max(0,(x0-k)/h),tMax=Math.min(1,(x1-k)/h);
   if(tMin<tMax){
    const ax=k+tMin*h,ay=y1-tMin*h,bx=k+tMax*h,by=y1-tMax*h;
    if(Math.hypot(bx-ax,by-ay)>=3)push(L(ax,ay,bx,by,.6,'data-cad-layer="ANOTACIONES"','#555'));
   }
  }
 }
 function exportIsoSvg(data,diaLabel){
  const topologyData=validateNetwork(data.segments),rootSeg=data.segments.find(s=>s.startNode==='A'&&s.from==='ROOT');
  const supplyLayout=sourceAssemblyApi.layout(data.sourceAssembly,topologyData.routes[rootSeg?.id]),tk=isoTools(),{push,T,L,R,C,P,head}=tk;
  head();const sheet=data.sheet||{},upper=v=>String(v||'').toUpperCase();
  const sumPower=data.segments.reduce((a,s)=>a+(s.applianceConnected?Number(s.powerKw||0):0),0);
  const totalLength=data.segments.reduce((a,s)=>a+Number(s.length||0),0),date=new Date().toLocaleDateString('es-CL');
  const projectName=upper(short(data.name||'INSTALACIÓN INTERIOR DE GAS',43));
  const projectLoc=upper(short(sheet.address||'UBICACIÓN NO INFORMADA',44));

  // FRANJA SUPERIOR: 1) ISOMÉTRICO (izq) | 2) SIMBOLOGÍA (centro-der) | 3) MEMORIA DE TRAMOS (der)
  push(R(44,44,840,488,'fill="white" stroke="#111" stroke-width="1.4"'));
  const isoTopology=schematicIsoTopology(data.segments,topologyData),isoSupplyLayout=sourceAssemblyApi.layout(data.sourceAssembly,isoTopology.routes[rootSeg?.id]),isoArea={x:58,y:56,w:812,h:422,pad:48},isoPoints=[...Object.values(isoTopology.paths).flat(),...isoSupplyLayout.points],xy=isoTransform(isoTopology.pos,isoArea,'iso',isoPoints);
  const isoLegs=[...Object.values(isoTopology.routes).flat(),...isoSupplyLayout.outlet.legs,...isoSupplyLayout.collector,...isoSupplyLayout.regulators.flatMap(item=>item.route)];
  const label=isoLabeler(tk,{x:54,y:54,w:820,h:428},isoLegs.map(leg=>({start:xy(leg.start),end:xy(leg.end)})));
  label.symbolScale=.62;
  push('<g id="isometric-network">');
  sourceAssemblySymbols(push,L,C,T,R,xy,isoSupplyLayout,'iso',label,label.symbolScale);
  for(const s of data.segments)for(const leg of isoTopology.routes[s.id]){const a=xy(leg.start),b=xy(leg.end);push(L(a.x,a.y,b.x,b.y,2.3,'stroke-linecap="round" data-cad-layer="RED_ISOMETRICA"'))}
  for(const s of data.segments){
   const genericCount=Math.max(0,Math.round(s.valves||0));
   for(let j=0;j<Math.min(3,genericCount);j++){const sample=network.sampleRoute(isoTopology.routes[s.id],(j+1)/(Math.min(3,genericCount)+1)),a=xy(sample.start),b=xy(sample.end),p=xy(sample.point),d=Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),ux=(b.x-a.x)/d,uy=(b.y-a.y)/d;isoSymbolValve(push,L,p.x,p.y,ux,uy,'VALVULAS',label,label.symbolScale,isoDirectionVector(isoCrossDirection(sample.dir)))}
   for(const accessory of s.accessories||[])routeAccessorySymbol(push,L,C,T,xy,s,isoTopology.routes[s.id],accessory,'ACCESORIOS',label,label.symbolScale,true);
   const childDirection=data.segments.find(child=>child.startNode===s.endNode)?.subsegments?.[0]?.dir;
   routeEndAccessorySymbol(push,L,C,T,P,xy,s,isoTopology.routes[s.id],diaLabel,label,label.symbolScale,true,childDirection);
  }
  isoAnnotations(data,diaLabel,xy,isoTopology.routes,label);
  label.flush();
  push('</g>');
  const isoTitle='ISOMÉTRICO · '+short(projectName,40),isoTitleW=Math.min(790,Math.max(210,isoTitle.length*8.6));
  push(T(62,505,isoTitle,15,'class="b"'));
  push(L(62,510,62+isoTitleW,510,1.3));
  push(T(62,524,'ESCALA S/E · TRAZADO ESQUEMÁTICO · LONGITUDES SIN ESCALA',9.5,'class="sm"'));

  // 2) SIMBOLOGÍA
  push('<g data-cad-layer="SIMBOLOGIA">');
  push(R(902,44,356,488,'fill="white" stroke="#000" stroke-width="2.2"'));
  push(T(1080,74,'SIMBOLOGÍA',18,'text-anchor="middle" class="b"'));
  push(L(902,88,1258,88,1.2));
  const sym=[
   'CAÑERÍA EN TUBO / PROTEGIDA',
   'CAMBIO DE DIÁMETRO',
   'CAÑERÍA A LA VISTA',
   'LLAVE DE PASO',
   'TEE / DERIVACIÓN',
   'TEE DE PRUEBAS',
   'SENTIDO DE FLUJO DE GAS',
   'REGULADOR DE SIMPLE ETAPA'
  ];
  for(let i=0;i<sym.length;i++){
   const cy=102+i*49+22,cx=964;
   push(T(1022,cy+4,sym[i],11.2));
   if(i===0){for(let k=0;k<5;k++)push(L(cx-32+k*14,cy,cx-22+k*14,cy,1.8))}
   if(i===1){push(L(cx-30,cy,cx-10,cy,1.8));push(P([[cx-10,cy-4],[cx+10,cy-2],[cx+10,cy+2],[cx-10,cy+4],[cx-10,cy-4]],'fill="white" stroke="#111" stroke-width="1.3"'));push(L(cx+10,cy,cx+30,cy,1.4))}
   if(i===2)push(L(cx-32,cy,cx+32,cy,2));
   if(i===3){push(L(cx-28,cy,cx-9,cy,1.6));isoSymbolValve(push,L,cx,cy,1,0,'SIMBOLOGIA',null,.9);push(L(cx+9,cy,cx+28,cy,1.6))}
   if(i===4){push(L(cx-28,cy,cx+28,cy,1.6));teeSymbolGeometry(push,L,cx,cy,{x:1,y:0},{x:0,y:-1},'SIMBOLOGIA',.95)}
   if(i===5){push(L(cx-26,cy+5,cx+26,cy+5,1.4));push(L(cx,cy+5,cx,cy-8,1.6));push(C(cx,cy-11,3.5,'fill="white" stroke="#111" stroke-width="1.4"'))}
   if(i===6){push(L(cx-28,cy,cx+14,cy,1.8));isoPolygon(push,[[cx+12,cy-5],[cx+26,cy],[cx+12,cy+5]],'#111','SIMBOLOGIA',1)}
   if(i===7){push(C(cx,cy-5,6.5,'fill="white" stroke="#111" stroke-width="1.6"'));push(L(cx,cy+1.5,cx,cy+15,1.4))}
  }
  push(T(916,518,'Símbolos esquemáticos; cotejar con Cuadro I, D.S. 66.',9.2,'class="sm"'));
  push('</g>');

  // 3) MEMORIA DE TRAMOS
  push('<g data-cad-layer="CUADRO_TRAMOS">');
  const mx=1274,my=44,mw=366,mh=488,mHead=44,mCol=46,mRowCount=Math.max(ISO_MAX_TABLE,data.segments.length);
  const mBodyY=my+mHead+mCol,mRowsH=(my+mh-mBodyY)/mRowCount,mFont=Math.min(12.5,mRowsH*.62);
  push(R(mx,my,mw,mh,'fill="white" stroke="#000" stroke-width="2.2"'));
  push(T(mx+mw/2,my+30,'MEMORIA DE TRAMOS',17,'text-anchor="middle" class="b"'));
  push(L(mx,my+mHead,mx+mw,my+mHead,1.2));
  push(L(mx,mBodyY,mx+mw,mBodyY,1.1));
  const mCols=[mx,1396,1518,mx+mw];
  for(let j=1;j<mCols.length-1;j++)push(L(mCols[j],my+mHead,mCols[j],my+mh,.9));
  ['TRAMOS','LARGO (m)','Ø CAÑERÍA'].forEach((labelText,i)=>push(T((mCols[i]+mCols[i+1])/2,my+mHead+27,labelText,11,'text-anchor="middle" class="b"')));
  const matShort={cobre:'CU',acero:'AC',multicapa:'MC'};
  for(let i=0;i<mRowCount;i++){
   const y=mBodyY+i*mRowsH;
   push(L(mx,y+mRowsH,mx+mw,y+mRowsH,.55));
   const s=data.segments[i];if(!s)continue;
   const diaMat=`${diaLabel(s.diameter)}${matShort[s.material]?' '+matShort[s.material]:''}`;
   [s.id,one(s.length),diaMat].forEach((val,j)=>push(T((mCols[j]+mCols[j+1])/2,y+mRowsH*.68,val,mFont,'text-anchor="middle"')));
  }
  push('</g>');

  // FRANJA MEDIA: 4) PLANTA ESQUEMÁTICA (izq-centro) | 5) ESPECIFICACIONES Y NOTAS (der)
  push('<g data-cad-layer="PLANTA">');
  push(R(44,550,1214,342,'fill="white" stroke="#111" stroke-width="1.4"'));
  planDrawing(tk,data,topologyData,supplyLayout,diaLabel);
  const rx=1018,ry=570,rw=224,rh=256;
  push(R(rx,ry,rw,rh,'fill="white" stroke="#888" stroke-width=".9"'));
  push(T(rx+rw/2,ry+24,upper(short(data.vent?.name||'RECINTO',20)),12,'text-anchor="middle" class="b"'));
  push(L(rx+12,ry+34,rx+rw-12,ry+34,.7));
  const ventSum=project.ventTotals(data.vent);
  const roomRows=[
   `SUP.: ${ventSum.areaM2>0?one(ventSum.areaM2)+' m²':'SIN INFORMAR'}`,
   `VOL.: ${ventSum.volumeM3>0?one(ventSum.volumeM3)+' m³':'SIN INFORMAR'}`,
   `POT. RECINTO: ${one(data.vent?.power)} kW`,
   `VENT. SUP.: ${one(data.vent?.high)} cm²`,
   `VENT. INF.: ${one(data.vent?.low)} cm²`,
   `REF. SUP/INF: ${one(data.vent?.refHigh)} / ${one(data.vent?.refLow)}`
  ];
  roomRows.forEach((lineText,idx)=>push(T(rx+14,ry+60+idx*24,lineText,10.2)));
  push(T(rx+14,ry+232,ventSum.count>1?`Suma de ${ventSum.count} sectores · Sin obra civil.`:'Datos declarados · Sin obra civil.',8.5,'class="sm"'));
  const planTitle='PLANTA ESQUEMÁTICA · '+short(projectName,48),planTitleW=Math.min(920,Math.max(240,planTitle.length*8.4));
  push(T(62,865,planTitle,14.5,'class="b"'));
  push(L(62,870,62+planTitleW,870,1.3));
  push(T(62,884,'ESCALA S/E · PROYECCIÓN SIN ARQUITECTURA · CÍRCULO CON DIAGONAL: SUBIDA O BAJADA',9.2,'class="sm"'));
  push('</g>');

  // 5) ESPECIFICACIONES Y NOTAS
  push('<g data-cad-layer="NOTAS">');
  push(R(1274,550,366,342,'fill="white" stroke="#000" stroke-width="2.2"'));
  push(T(1457,576,'ESPECIFICACIONES Y NOTAS',14.5,'text-anchor="middle" class="b"'));
  push(L(1274,588,1640,588,1.1));
  const specs=[
   `GAS: ${data.gas} · PRESIÓN ENT.: ${one(data.supplyKpa)} kPa`,
   `MÉTODO: ${data.engineering?.method==='renouard'?'RENOUARD (DI REAL)':'DEMO ORIENTATIVO'}`,
   `TRAMOS: ${data.segments.length} · LONGITUD TOTAL: ${one(totalLength)} m`,
   `ABASTECIMIENTO: ${data.sourceAssembly?.cylinderCount||0} CIL. · ${supplyLayout.regulators.length} REG.`,
   `POTENCIA CONECTADA: ${one(sumPower)} kW`
  ];
  specs.forEach((lineText,idx)=>push(T(1288,610+idx*18.5,lineText,9.8)));
  push(L(1284,704,1630,704,.8));
  push(T(1288,723,'NOTAS:',10.5,'class="b"'));
  const notes=[
   '1. Esquema generado desde tramos y nodos declarados.',
   '2. Planta superior sin arquitectura ni obra civil.',
   '3. Diámetros y largos según memoria de tramos.',
   '4. Simbología referencial; cotejar con Cuadro I,',
   '   del D.S. 66.',
   '5. Documento demostrativo; no apto para tramitación',
   '   SEC ni ejecución sin validación profesional.'
  ];
  notes.forEach((lineText,idx)=>push(T(1288,741+idx*17,lineText,8.8)));
  push('</g>');

  // FRANJA INFERIOR: 6) VENTILACIONES (izq) | 7) PASADA DE MURO (centro) | 8) VIÑETA COMPUESTA (der)
  // 6) DETALLE DE VENTILACIONES SUPERIOR E INFERIOR
  push('<g data-cad-layer="VENTILACION">');
  push(R(44,910,448,244,'fill="white" stroke="#000" stroke-width="2.2"'));
  push(R(70,932,104,172,'fill="white" stroke="#111" stroke-width="1.2"'));
  push(R(76,938,92,166,'fill="none" stroke="#111" stroke-width="1"'));
  push(R(86,948,72,28,'fill="white" stroke="#111" stroke-width="1"'));
  for(let k=1;k<=4;k++)push(L(90,948+k*5.6,154,948+k*5.6,.8));
  push(L(155,1020,164,1020,1.5));push(C(154,1020,2,'fill="#111"'));
  push(R(86,1060,72,28,'fill="white" stroke="#111" stroke-width="1"'));
  for(let k=1;k<=4;k++)push(L(90,1060+k*5.6,154,1060+k*5.6,.8));
  push(L(58,1104,188,1104,1.3));push(T(192,1107,'N.P.T.',8,'class="b"'));
  push(P([[158,962],[182,950],[188,950]],'fill="none" stroke="#111" stroke-width=".9"'));
  push(T(191,949,'CELOSÍA EN PUERTA',8.2,'class="b"'));
  push(T(191,960,'VENTILACIÓN SUPERIOR',8.2));
  push(T(191,972,'PASO LIBRE: '+one(data.vent?.high)+' cm²',8.2,'class="b"'));
  push(P([[158,1074],[182,1062],[188,1062]],'fill="none" stroke="#111" stroke-width=".9"'));
  push(T(191,1059,'CELOSÍA EN PUERTA',8.2,'class="b"'));
  push(T(191,1070,'VENTILACIÓN INFERIOR',8.2));
  push(T(191,1082,'PASO LIBRE: '+one(data.vent?.low)+' cm²',8.2,'class="b"'));
  push(T(411,945,'ADVERTENCIA DE SEGURIDAD',8.2,'text-anchor="middle" class="b"'));
  push(R(342,952,138,130,'fill="white" stroke="#111" stroke-width="1"'));
  push(T(411,971,'POR SU PROTECCIÓN',7.5,'text-anchor="middle" class="b"'));
  push(T(411,988,'NO TAPAR ESTA VENTILACIÓN',7.4,'text-anchor="middle" class="b"'));
  push(T(411,1007,'EL INCUMPLIMIENTO DE ESTA',7.2,'text-anchor="middle"'));
  push(T(411,1020,'DISPOSICIÓN COMPROMETE LA',7.2,'text-anchor="middle"'));
  push(T(411,1033,'SALUD Y SEGURIDAD DE LOS',7.2,'text-anchor="middle"'));
  push(T(411,1046,'CONSUMIDORES.',7.2,'text-anchor="middle"'));
  push(T(411,1070,'(ESQUEMA REFERENCIAL)',7.2,'text-anchor="middle" class="sm"'));
  push(T(268,1132,'DETALLE DE VENTILACIONES SUPERIOR E INFERIOR',11.5,'text-anchor="middle" class="b"'));
  push(L(68,1136,468,1136,1.1));
  push(T(468,1148,'S/E',8.5,'text-anchor="end" class="sm"'));
  push('</g>');

  // 7) DETALLE PASADA DE MURO CON PLANZA
  push('<g data-cad-layer="ANOTACIONES">');
  push(R(506,910,340,244,'fill="white" stroke="#000" stroke-width="2.2"'));
  push(R(558,936,86,54,'fill="white" stroke="#111" stroke-width="1"'));
  push(R(558,1024,86,58,'fill="white" stroke="#111" stroke-width="1"'));
  clippedWallHatch(push,L,558,936,86,54,14);
  clippedWallHatch(push,L,558,1024,86,58,14);
  push(R(542,990,118,34,'fill="white" stroke="#111" stroke-width="1.5"'));
  push(R(522,1001,158,12,'fill="white" stroke="#111" stroke-width="1.8"'));
  push(R(542,992,10,9,'fill="#bbb" stroke="#111" stroke-width=".6"'));
  push(R(542,1013,10,9,'fill="#bbb" stroke="#111" stroke-width=".6"'));
  push(R(650,992,10,9,'fill="#bbb" stroke="#111" stroke-width=".6"'));
  push(R(650,1013,10,9,'fill="#bbb" stroke="#111" stroke-width=".6"'));
  push(P([[628,990],[680,950],[690,950]],'fill="none" stroke="#111" stroke-width=".85"'));
  push(T(694,948,'PLANZA PROTECTORA',8.2,'class="b"'));
  push(T(694,959,'(e ≥ 1,5 mm ref.)',7.8));
  push(P([[672,1007],[690,987]],'fill="none" stroke="#111" stroke-width=".85"'));
  push(T(694,990,'TUBERÍA DE GAS',8.2,'class="b"'));
  push(P([[655,1017],[680,1024],[690,1024]],'fill="none" stroke="#111" stroke-width=".85"'));
  push(T(694,1027,'SELLO SILICONA',8.2,'class="b"'));
  push(P([[644,1060],[690,1060]],'fill="none" stroke="#111" stroke-width=".85"'));
  push(T(694,1058,'MURO, LOSA O',8.2,'class="b"'));
  push(T(694,1069,'TABIQUE DIVISORIO',8.2));
  push(T(676,1132,'DETALLE PASADA DE MURO CON PLANZA',11.5,'text-anchor="middle" class="b"'));
  push(L(528,1136,824,1136,1.1));
  push(T(824,1148,'S/E',8.5,'text-anchor="end" class="sm"'));
  push('</g>');

  // 8) VIÑETA COMPUESTA (POTENCIA | CAJETÍN | UBICACIÓN)
  push(R(860,910,780,244,'fill="white" stroke="#000" stroke-width="2.2" data-cad-layer="CAJETIN"'));
  push(L(1086,910,1086,1154,1.2,'data-cad-layer="CAJETIN"'));
  push(L(1412,910,1412,1154,1.2,'data-cad-layer="CAJETIN"'));

  // 8A) POTENCIA INSTALADA
  push('<g data-cad-layer="POTENCIA">');
  const px=860,py=910,pw=226,ph=244,pFootTop=1106;
  push(L(px,py+28,px+pw,py+28,1));
  push(T(px+pw/2,py+20,'POTENCIA INSTALADA',13,'text-anchor="middle" class="b"'));
  push(L(1022,py+28,1022,pFootTop,1));
  push(L(px,py+51,px+pw,py+51,.8));
  push(T(941,py+44,'ARTEFACTO',10,'text-anchor="middle" class="b"'));
  push(T(1054,py+44,'kW',10,'text-anchor="middle" class="b"'));
  const equipments=data.segments.filter(s=>s.applianceConnected),equipmentRows=equipments.map(s=>{
   const words=(s.id+' · '+(s.device||applianceName(s.deviceType))).split(/\s+/),lines=[];let line='';
   for(const word of words){
    if(line&&line.length+word.length+1>20){lines.push(line);line=''}
    for(let offset=0;offset<word.length;offset+=20){
     const part=word.slice(offset,offset+20);
     if(line&&offset===0)line+=' '+part;else line=part;
     if(offset+20<word.length){lines.push(line);line=''}
    }
   }
   if(line)lines.push(line);
   return {segment:s,lines};
  }),equipmentFont=Math.min(10,(pFootTop-(py+51))/Math.max(1,equipmentRows.reduce((sum,row)=>sum+row.lines.length*1.2+.45,0)));
  let equipmentY=py+51;
  for(const {segment:s,lines} of equipmentRows){
   lines.forEach((lineText,index)=>push(T(px+6,equipmentY+equipmentFont*(1+index*1.2),lineText,equipmentFont)));
   push(T(px+pw-8,equipmentY+equipmentFont,one(s.powerKw),equipmentFont,'text-anchor="end"'));
   equipmentY+=equipmentFont*(lines.length*1.2+.45);
   push(L(px,equipmentY,px+pw,equipmentY,.5));
  }
  push(L(px,pFootTop,px+pw,pFootTop,1));
  push(T(px+8,1125,'POTENCIA TOTAL',10.5,'class="b"'));
  push(T(px+pw-8,1125,one(sumPower)+' kW',10.5,'text-anchor="end" class="b"'));
  push(L(px,1133,px+pw,1133,.7));
  push(T(px+8,1147,'INSTALACIONES: 1',8.5));
  push(T(px+pw-8,1147,'TOTAL: '+one(sumPower)+' kW',8.5,'text-anchor="end"'));
  push('</g>');

  // 8B) CAJETÍN PROYECTO + PROPIETARIO / INSTALADOR
  push('<g data-cad-layer="CAJETIN">');
  const bx=1086,by=910,bw=326,bh=244;
  push(T(bx+bw/2,by+34,short(projectName,32),14,'text-anchor="middle" class="b"'));
  push(T(bx+bw/2,by+56,short(projectLoc,38),10.5,'text-anchor="middle"'));
  push(T(bx+bw/2,by+78,`INSTALACIÓN INTERIOR DE ${data.gas}`,10.5,'text-anchor="middle"'));
  push(T(bx+8,by+101,'CÓD: '+upper(short(sheet.code||'SIN CÓDIGO',18)),8.8,'class="sm"'));
  push(T(bx+bw-8,by+101,date+' · A2 / S/E',8.8,'text-anchor="end" class="sm"'));
  push(L(bx,by+110,bx+bw,by+110,1.1));
  push(L(bx+bw/2,by+110,bx+bw/2,by+bh,1.1));
  push(T(bx+bw/4,by+127,'PROPIETARIO',10.5,'text-anchor="middle" class="b"'));
  push(T(bx+bw*3/4,by+127,'INSTALADOR',10.5,'text-anchor="middle" class="b"'));
  push(T(bx+bw/4,by+158,upper(short(sheet.owner||'SIN INFORMAR',19)),10,'text-anchor="middle"'));
  push(T(bx+bw*3/4,by+156,upper(short(sheet.installer||'SIN INFORMAR',19)),10,'text-anchor="middle"'));
  push(T(bx+bw*3/4,by+175,upper(short(sheet.license||'REGISTRO SIN INFORMAR',22)),8.5,'text-anchor="middle"'));
  push(L(bx+24,by+224,bx+bw/2-24,by+224,.8));
  push(L(bx+bw/2+24,by+224,bx+bw-24,by+224,.8));
  push(T(bx+bw/4,by+237,'FIRMA',8.5,'text-anchor="middle"'));
  push(T(bx+bw*3/4,by+237,'FIRMA',8.5,'text-anchor="middle"'));
  push('</g>');

  // 8C) UBICACIÓN
  push('<g data-cad-layer="UBICACION">');
  const ux=1412,uy=910,uw=228;
  push(T(ux+uw/2,uy+20,'UBICACIÓN',12.5,'text-anchor="middle" class="b"'));
  push(L(ux,uy+28,ux+uw,uy+28,1));
  push(R(ux+10,uy+36,uw-20,160,'fill="white" stroke="#111" stroke-width=".8"'));
  push(T(ux+uw/2,uy+108,'CROQUIS NO',12,'text-anchor="middle" class="b"'));
  push(T(ux+uw/2,uy+125,'INCORPORADO',12,'text-anchor="middle" class="b"'));
  push(T(ux+uw/2,uy+142,'(sin georreferenciación)',9.2,'text-anchor="middle"'));
  const nx=ux+uw-38,ny=uy+65;
  push(L(nx,ny-13,nx,ny+13,.9));push(L(nx-13,ny,nx+13,ny,.9));
  push(T(nx,ny-16,'N',8.2,'text-anchor="middle" class="b"'));
  push(T(nx,ny+22,'S',7.5,'text-anchor="middle"'));
  push(T(nx+18,ny+3,'E',7.5,'text-anchor="middle"'));
  push(T(nx-18,ny+3,'O',7.5,'text-anchor="middle"'));
  push(L(ux,uy+204,ux+uw,uy+204,.8));
  push(T(ux+8,uy+228,'REF.: '+upper(short(sheet.address||'UBICACIÓN PENDIENTE',29)),8.8));
  push('</g>');

  push(T(44,1163,'DOCUMENTO DEMOSTRATIVO · NO APTO PARA TRAMITACIÓN SEC SIN REVISIÓN TÉCNICA',8,'class="sm" data-cad-layer="ANOTACIONES"'));
  push('</svg>');return tk.out.join('\n');
 }
 function exportAppendixSvg(data,diaLabel,start=ISO_MAX_TABLE){const tk=isoTools(),{push,T,L,R,head}=tk;head();
  push(T(102,80,'ANEXO DE TRAMOS · CONTINUACIÓN',25,'class="b"'));
  push(T(104,109,short(data.name,80),15));push(T(1600,105,'FORMATO A2  /  SIN ESCALA',13,'text-anchor="end"'));
  push(R(102,155,1475,935,'fill="white" stroke="black" stroke-width="1"'));
  const w=[200,330,295,300,350],xx=[102];for(const x of w)xx.push(xx.at(-1)+x);
  for(let i=1;i<xx.length-1;i++)push(L(xx[i],155,xx[i],1090,.7));
  ['TRAMO','MATERIAL','LONGITUD (m)','DIÁMETRO NOMINAL','VÁLVULAS / ARTEFACTO'].forEach((t,i)=>push(T((xx[i]+xx[i+1])/2,192,t,16,'class="b" text-anchor="middle"')));
  push(L(102,210,1577,210,1.4));
  const subset=data.segments.slice(start,start+27);subset.forEach((s,i)=>{const y=210+i*32;push(L(102,y+32,1577,y+32,.5));const valveTotal=(s.valves||0)+Number((s.accessories||[]).some(item=>item.type==='shutoff'))+Number(s.endAccessories?.shutoff),vals=[s.id,(s.material||'').toUpperCase(),one(s.length),diaLabel(s.diameter),`${valveTotal} / ${s.applianceConnected?short(s.device||applianceName(s.deviceType),25):'—'}`];vals.forEach((v,j)=>push(T((xx[j]+xx[j+1])/2,y+22,v,j===4?12:14,'text-anchor="middle"')))});
  push(T(106,1130,`TRAMOS ${start+1}-${start+subset.length} DE ${data.segments.length} · DATOS DEMOSTRATIVOS.`,12));push('</svg>');return tk.out.join('\n');
 }

  return {ISO_MAX_TABLE,exportIsoSvg,exportAppendixSvg};
});
