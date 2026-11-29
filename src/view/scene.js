(function (root, factory) {
  const network = typeof module === 'object' && module.exports
    ? require('../model/network.cjs')
    : root.GasPlan3D.network;
  const sourceAssembly = typeof module === 'object' && module.exports
    ? require('../model/source-assembly.cjs')
    : root.GasPlan3D.sourceAssembly;
  const fittingCatalog = typeof module === 'object' && module.exports
    ? require('../model/fitting-catalog.cjs')
    : root.GasPlan3D.fittingCatalog;
  const regulatorModel = typeof module === 'object' && module.exports ? null : root.GasPlan3D?.regulatorModel;
  const createScene = options => factory(network, sourceAssembly, options.regulatorModel || regulatorModel, options, fittingCatalog);
  if (typeof module === 'object' && module.exports) module.exports = createScene;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.view = {createScene};
  }
})(globalThis, function (network, sourceAssemblyApi, regulatorModel, options, fittingCatalog) {
  'use strict';
  const {getProject,getSimulation,getSelected,getSelectedSubsegment=()=>null,getPage,onSelect,pressureStatus=()=> 'yellow',isNavigationLocked=()=>false} = options;
  const {directions,teeCount} = network;
  const {applianceName,diaLabel} = options;
  const $ = id => document.getElementById(id);
  const format = (n,k=1) => Number(n).toLocaleString('es-CL',{minimumFractionDigits:k,maximumFractionDigits:k});
  const REGULATOR_HEIGHT_M=.15;
  const MAX_CAMERA_ZOOM=16;
  const DEFAULT_CAMERA={yaw:-.64,pitch:.68,zoom:1,target:null};
  let data,cache,selected,selectedSubsegment,page;
  let camera={...DEFAULT_CAMERA},sourceCylindersVisible=true;
  let modelLabelsVisible=true;
  function resetCamera(render=true){camera={...DEFAULT_CAMERA};if(render)drawScene()}
 // Lienzo 3D autocontenido: proyección geométrica de segmentos en el espacio, sin librerías externas.
 const canvas=$('scene'),ctx=canvas.getContext('2d');let cw=100,ch=100,scale=30,cen=[0,0,0],origin=[0,0];
 let pointMap=[],hitAccessories=[],regulatorGeometry=null,regulatorGeometryLoading=false,regulatorGeometryFailed=false;
 function project(point,focus=camera.target||cen){const dx=point[0]-focus[0],dy=point[1]-focus[1],dz=point[2]-focus[2],c=Math.cos(camera.yaw),s=Math.sin(camera.yaw),rx=dx*c-dz*s,rz=dx*s+dz*c;return {x:origin[0]+rx*scale,y:origin[1]+(rz*Math.sin(camera.pitch)-dy*Math.cos(camera.pitch))*scale,depth:rz*Math.cos(camera.pitch)+dy*Math.sin(camera.pitch)}}
 function viewBasis(){const c=Math.cos(camera.yaw),s=Math.sin(camera.yaw),sp=Math.sin(camera.pitch),cp=Math.cos(camera.pitch);return {right:[c,0,-s],down:[s*sp,-cp,c*sp]}}
 function screenPlanePoint(x,y){const focus=camera.target||cen,{right,down}=viewBasis(),horizontal=(x-origin[0])/scale,vertical=(y-origin[1])/scale;return focus.map((value,index)=>value+right[index]*horizontal+down[index]*vertical)}
 function pickWorldPoint(x,y){let nearest=null,best=25;for(const entry of pointMap){const dx=entry.b.x-entry.a.x,dy=entry.b.y-entry.a.y,length=dx*dx+dy*dy,t=length?Math.max(0,Math.min(1,((x-entry.a.x)*dx+(y-entry.a.y)*dy)/length)):0,px=entry.a.x+dx*t,py=entry.a.y+dy*t,distance=Math.hypot(x-px,y-py);if(distance<=best){best=distance;nearest=entry.start.map((value,index)=>value+(entry.end[index]-value)*t)}}return nearest}
 function zoomAt(x,y,factor){const nextZoom=Math.max(.35,Math.min(MAX_CAMERA_ZOOM,camera.zoom*factor));if(nextZoom===camera.zoom)return;const focus=camera.target||cen,anchor=pickWorldPoint(x,y)||screenPlanePoint(x,y),delta=anchor.map((value,index)=>value-focus[index]),{right,down}=viewBasis(),rightPart=delta.reduce((sum,value,index)=>sum+value*right[index],0),downPart=delta.reduce((sum,value,index)=>sum+value*down[index],0),ratio=camera.zoom/nextZoom,shift=right.map((value,index)=>(value*rightPart+down[index]*downPart)*(1-ratio));camera.target=focus.map((value,index)=>value+shift[index]);camera.zoom=nextZoom;drawScene()}
 function setOrbitCenter(x,y){camera.target=pickWorldPoint(x,y)||screenPlanePoint(x,y);drawScene()}
 function line(a,b,color,width=1,dash=[]){ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([])}
 function drawPipe(leg,floor,color,width,outline,highlight=false){
  const {start,end}=leg;
  const a=project(start),b=project(end);
  const startBelow=start[1]<floor-1e-6,endBelow=end[1]<floor-1e-6;
  const paint=(from,to,below)=>{
   const dash=below?[Math.max(5,width*2),Math.max(4,width*1.5)]:[];
   line(from,to,'#06141c',outline,dash);
   line(from,to,color,width,dash);
   if(highlight&&!below)line({x:from.x,y:from.y-1},{x:to.x,y:to.y-1},'#ffffff55',Math.max(.35,width*.16));
  };
  if(startBelow===endBelow)paint(a,b,startBelow);
  else{
   const t=(floor-start[1])/(end[1]-start[1]);
   const crossing=project(start.map((coordinate,axis)=>coordinate+(end[axis]-coordinate)*t));
   if(t>1e-6)paint(a,crossing,startBelow);
   if(t<1-1e-6)paint(crossing,b,endBelow);
  }
  return {a,b};
 }
 function label(text,x,y,opts={}){
  if(!modelLabelsVisible)return;
  ctx.font=`${opts.bold?750:600} ${opts.size||11}px system-ui,-apple-system,Segoe UI,sans-serif`;
  const width=ctx.measureText(text).width,padding=opts.pad??7;
  x=Math.max(width/2+padding+5,Math.min(cw-width/2-padding-5,x));
  ctx.fillStyle=opts.bg||'#0c1e2bd9';
  ctx.beginPath();
  if(ctx.roundRect)ctx.roundRect(x-width/2-padding,y-12,width+padding*2,19,6);
  else ctx.rect(x-width/2-padding,y-12,width+padding*2,19);
  ctx.fill();
  ctx.fillStyle=opts.color||'#b7ccd9';
  ctx.textBaseline='middle';
  ctx.textAlign='center';
  ctx.fillText(text,x,y-2);
 }
 // Símbolos tridimensionales esquemáticos, dibujados con caras proyectadas (sin librerías externas).
 function polygon(points,fill,stroke='#142c39',lineWidth=1){ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);for(const p of points.slice(1))ctx.lineTo(p.x,p.y);ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.lineWidth=lineWidth;ctx.strokeStyle=stroke;ctx.stroke()}
 function cuboid(center,dimensions,palette){const [x,y,z]=center,[wx,hy,dz]=dimensions,vertices=[];
  for(let xi of [-1,1])for(let yi of [-1,1])for(let zi of [-1,1])vertices.push(project([x+xi*wx/2,y+yi*hy/2,z+zi*dz/2]));
  const faces=[[[0,1,3,2],palette.side],[[4,6,7,5],palette.side],[[0,4,5,1],palette.bottom],[[2,3,7,6],palette.top],[[0,2,6,4],palette.front],[[1,5,7,3],palette.front]];
  faces.map(([indices,color])=>({pts:indices.map(i=>vertices[i]),color,depth:indices.reduce((sum,i)=>sum+vertices[i].depth,0)/4})).sort((a,b)=>a.depth-b.depth).forEach(f=>polygon(f.pts,f.color,'#0b2430',1.2));
 }
 const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit3=a=>{const size=Math.hypot(...a)||1;return a.map(value=>value/size)};
 function disc(x,y,r,fill,stroke='#273e4c',lineWidth=1.5){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=lineWidth;ctx.stroke()}
 function drawValveSample(s,sample,interactive=true){if(!sample)return;const p=sample.point,q=project(p),a=project(sample.start),b=project(sample.end),vx=b.x-a.x,vy=b.y-a.y,mag=Math.max(1,Math.hypot(vx,vy)),ux=vx/mag,uy=vy/mag,px=-uy,py=ux;
  const pos=(u,v)=>({x:q.x+ux*u+px*v,y:q.y+uy*u+py*v});
  const diameter=Number(s.diameter||data.segments.find(item=>item.from==='ROOT')?.diameter||12.7)/1000,halfLength=Math.max(2,diameter*2*scale),halfWidth=Math.max(1,diameter*.65*scale),handle=Math.max(2,diameter*1.8*scale);
  polygon([pos(-halfLength,-halfWidth),pos(0,0),pos(-halfLength,halfWidth)],'#dbac55','#4b4137',1);
  polygon([pos(halfLength,-halfWidth),pos(0,0),pos(halfLength,halfWidth)],'#f4ca7a','#4b4137',1);
  disc(q.x,q.y,Math.max(1,diameter*.45*scale),'#567788','#eed297',1);
  const yStem=project([p[0],p[1]+diameter*3,p[2]]);line(q,yStem,'#f7d18d',Math.max(1,diameter*.35*scale));
  line({x:yStem.x-handle,y:yStem.y},{x:yStem.x+handle,y:yStem.y},'#ffe6aa',Math.max(1,diameter*.45*scale));
  if(interactive)hitAccessories.push({id:s.id,x:q.x,y:q.y,r:19});
 }
 function drawValve(s,fraction){drawValveSample(s,network.sampleRoute(s.route,fraction))}
 function ensureRegulatorGeometry(){
  if(!regulatorModel?.load||regulatorGeometry||regulatorGeometryLoading||regulatorGeometryFailed)return;
  regulatorGeometryLoading=true;
  regulatorModel.load().then(model=>{regulatorGeometry=model;regulatorGeometryLoading=false;drawScene()}).catch(error=>{regulatorGeometryLoading=false;regulatorGeometryFailed=true;console.error('No se pudo cargar el modelo GLB del regulador.',error);drawScene()});
 }
 function drawRegulatorMesh(s,sample,model,interactive=true,labelText='REGULADOR · 45 kg'){
  const size=REGULATOR_HEIGHT_M/(model.bounds.max[1]-model.bounds.min[1]),p=sample.point,route=directions[sample.dir]||[1,0,0],horizontal=unit3([route[0],0,route[2]]),flow=Math.hypot(...horizontal)>.01?horizontal:[1,0,0],up=[0,1,0],side=unit3(cross3(flow,up)),focus=camera.target||cen;
  const cy=Math.cos(camera.yaw),sy=Math.sin(camera.yaw),cp=Math.cos(camera.pitch),sp=Math.sin(camera.pitch),minY=model.bounds.min[1];
  const mapPoint=(x,y,z)=>{const wx=p[0]+(flow[0]*x+side[0]*z)*size-focus[0],wy=p[1]+(y-minY)*size-focus[1],wz=p[2]+(flow[2]*x+side[2]*z)*size-focus[2],rx=wx*cy-wz*sy,rz=wx*sy+wz*cy;return {x:origin[0]+rx*scale,y:origin[1]+(rz*sp-wy*cp)*scale,depth:rz*cp+wy*sp}};
  const view=[sy*cp,sp,cy*cp],light=unit3([-.35,.75,.55]),faces=[],positions=model.positions,colors=model.colors;
  for(let triangle=0;triangle<model.triangleCount;triangle++){
   const offset=triangle*9,a=mapPoint(positions[offset],positions[offset+1],positions[offset+2]),b=mapPoint(positions[offset+3],positions[offset+4],positions[offset+5]),c=mapPoint(positions[offset+6],positions[offset+7],positions[offset+8]),area=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
   if(Math.abs(area)<.035)continue;
   const ax=(flow[0]*(positions[offset+3]-positions[offset])+side[0]*(positions[offset+5]-positions[offset+2]))*size,ay=(positions[offset+4]-positions[offset+1])*size,az=(flow[2]*(positions[offset+3]-positions[offset])+side[2]*(positions[offset+5]-positions[offset+2]))*size,bx=(flow[0]*(positions[offset+6]-positions[offset])+side[0]*(positions[offset+8]-positions[offset+2]))*size,by=(positions[offset+7]-positions[offset+1])*size,bz=(flow[2]*(positions[offset+6]-positions[offset])+side[2]*(positions[offset+8]-positions[offset+2]))*size,nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx,normalLength=Math.hypot(nx,ny,nz)||1,facing=nx*view[0]+ny*view[1]+nz*view[2];
   if(facing<=0)continue;
   const diffuse=Math.max(0,(nx*light[0]+ny*light[1]+nz*light[2])/normalLength),shade=.62+.38*diffuse,colorOffset=triangle*9,r=Math.max(0,Math.min(255,Math.round((colors[colorOffset]+colors[colorOffset+3]+colors[colorOffset+6])*85*shade))),g=Math.max(0,Math.min(255,Math.round((colors[colorOffset+1]+colors[colorOffset+4]+colors[colorOffset+7])*85*shade))),bl=Math.max(0,Math.min(255,Math.round((colors[colorOffset+2]+colors[colorOffset+5]+colors[colorOffset+8])*85*shade)));
   faces.push({a,b,c,depth:(a.depth+b.depth+c.depth)/3,color:`rgb(${r},${g},${bl})`});
  }
  faces.sort((a,b)=>a.depth-b.depth);
  for(const face of faces){ctx.beginPath();ctx.moveTo(face.a.x,face.a.y);ctx.lineTo(face.b.x,face.b.y);ctx.lineTo(face.c.x,face.c.y);ctx.closePath();ctx.fillStyle=face.color;ctx.fill()}
  const tag=mapPoint(0,model.bounds.max[1],.08);label(labelText,tag.x+16,tag.y-17,{size:8,color:'#e8f4f5',bg:'#243238f2',pad:5});
  if(interactive){const hit=mapPoint(0,-.35,.1);hitAccessories.push({id:s.id,x:hit.x,y:hit.y,r:24})}
 }
 function drawRegulator(s,sample){
  if(!sample)return;
  if(!regulatorModel?.load){const point=project(sample.point);label('MODELO GLB NO DISPONIBLE',point.x,point.y-23,{size:8,color:'#ffd0d0',bg:'#542d34f2',pad:6});return;}
  ensureRegulatorGeometry();
  if(regulatorGeometry){drawRegulatorMesh(s,sample,regulatorGeometry);return;}
  const point=project(sample.point),loading=regulatorGeometryLoading,status=loading?'CARGANDO REGULADOR 3D':'ERROR AL CARGAR MODELO GLB';
  label(status,point.x,point.y-23,{size:8,color:loading?'#e8f4f5':'#ffd0d0',bg:loading?'#243238f2':'#542d34f2',pad:6});
  hitAccessories.push({id:s.id,x:point.x,y:point.y,r:24});
 }
 // Los perfiles usan fracciones del radio y de la altura esquemática del cilindro.
 const CYLINDER_SIDES=24;
 const cylinderCircle=Array.from({length:CYLINDER_SIDES},(_,index)=>{
  const angle=2*Math.PI*index/CYLINDER_SIDES;
  return [Math.cos(angle),Math.sin(angle)];
 });
 const cylinderProfiles=[
  {color:[201,145,34],rings:[[0,.008],[.82,.008],[.88,.022],[.88,.085],[.78,.096],[0,.096]]},
  {color:[247,191,54],rings:[[0,.055],[.49,.055],[.71,.076],[.87,.114],[.96,.162],[.99,.217],[.99,.72],[.98,.762],[.91,.804],[.79,.841],[.62,.869],[.43,.887],[.25,.892],[0,.892]]},
  {color:[186,127,29],rings:[[.99,.447],[1,.450],[1,.457],[.99,.460]]},
  {color:[220,158,33],rings:[[.50,.965],[.54,.974],[.54,.989],[.50,1],[.38,1],[.35,.989],[.35,.974],[.38,.965],[.50,.965]]},
  {color:[232,177,55],rings:[[.38,.874],[.47,.874],[.50,.974],[.40,.974],[.38,.874]],supports:true},
  {color:[188,135,64],rings:[[0,.892],[.18,.892],[.18,.947],[.25,.947],[.25,.962],[.20,.968],[0,.968]]}
 ];
 const cylinderLight=unit3([-.5,.85,.7]);

 function drawSourceCylinder({center,height,radius},view){
  const base=center[1]-height/2;
  const faces=[];

  function addFace(points,normal,color){
   const diffuse=Math.max(0,normal.reduce((sum,value,axis)=>sum+value*cylinderLight[axis],0));
   const shade=.48+.52*diffuse;
   faces.push({
    points,
    depth:points.reduce((sum,point)=>sum+point.depth,0)/points.length,
    fill:'rgb('+color.map(value=>Math.round(value*shade)).join(',')+')'
   });
  }

  for(const profile of cylinderProfiles){
   const rings=profile.rings.map(([r,y])=>cylinderCircle.map(([x,z])=>project([center[0]+x*r*radius,base+y*height,center[2]+z*r*radius])));
   for(let ring=0;ring<rings.length-1;ring++){
    const [lowerRadius,lowerY]=profile.rings[ring];
    const [upperRadius,upperY]=profile.rings[ring+1];
    const rise=(upperY-lowerY)*height, taper=(lowerRadius-upperRadius)*radius;
    for(let side=0;side<CYLINDER_SIDES;side++){
     // Tres soportes separados dejan ver la válvula dentro del protector.
     if(profile.supports&&side%8>=2)continue;
     const next=(side+1)%CYLINDER_SIDES;
     const [x,z]=cylinderCircle[side], [nextX,nextZ]=cylinderCircle[next];
     const normal=unit3([(x+nextX)*rise/2,taper,(z+nextZ)*rise/2]);
     if(normal[0]*view[0]+normal[1]*view[1]+normal[2]*view[2]<=0)continue;
     addFace([rings[ring][side],rings[ring+1][side],rings[ring+1][next],rings[ring][next]],normal,profile.color);
    }
   }
   if(profile.supports){
    for(let side=0;side<CYLINDER_SIDES;side+=8){
     for(const [edge,sign] of [[side,-1],[side+2,1]]){
      const [x,z]=cylinderCircle[edge],normal=[-z*sign,0,x*sign];
      if(normal[0]*view[0]+normal[2]*view[2]>0)addFace(rings.slice(0,-1).map(ring=>ring[edge]),normal,profile.color);
     }
    }
   }
  }

  faces.sort((a,b)=>a.depth-b.depth);
  for(const face of faces)polygon(face.points,face.fill,face.fill,.55);
 }
 function drawSourceAssembly(layout,floor){
  if(!layout)return;
  if(layout.regulators.length)ensureRegulatorGeometry();
  const pipeLegs=[...layout.outlet.legs,...layout.collector,...layout.regulators.flatMap(item=>item.route)];
  for(const leg of pipeLegs)drawPipe(leg,floor,'#c6a85b',Math.max(2.2,scale*.042),Math.max(4,scale*.075));
  if(sourceCylindersVisible){
   const {yaw,pitch}=camera,cosPitch=Math.cos(pitch);
   const view=[Math.sin(yaw)*cosPitch,Math.sin(pitch),Math.cos(yaw)*cosPitch];
   const cylinders=layout.regulators.flatMap(regulator=>regulator.cylinders)
    .map(cylinder=>({cylinder,depth:project(cylinder.center).depth}))
    .sort((a,b)=>a.depth-b.depth);
   for(const {cylinder} of cylinders)drawSourceCylinder(cylinder,view);
  }
  for(const regulator of layout.regulators){
   if(regulatorGeometry){drawRegulatorMesh({id:regulator.id},{point:regulator.point,dir:regulator.subsegments.at(-1)?.dir||'+Y'},regulatorGeometry,false,regulator.id)}
   else {const point=project(regulator.point);disc(point.x,point.y,10,'#78858a','#c4b787',2);disc(point.x,point.y,6,'#3b4b50','#c4b787',1);label(regulator.id,point.x+20,point.y-15,{size:8,color:'#e8f4f5',bg:'#243238f2',pad:5})}
  }
  if(layout.outlet.shutoff)drawValveSample({id:'SOURCE'},layout.outlet.shutoffPoint,false);
  if(layout.outlet.testTee&&layout.outlet.testTeePoint){const sample=layout.outlet.testTeePoint,q=project(sample.point),a=project(sample.start),b=project(sample.end),vx=b.x-a.x,vy=b.y-a.y,mag=Math.hypot(vx,vy)||1,branch={x:q.x-vy/mag*17,y:q.y+vx/mag*17};line(q,branch,'#d2a5ff',3);disc(branch.x,branch.y,5,'#674a81','#ead7ff',1.5);label('TEE PRUEBA',branch.x,branch.y-13,{size:8,color:'#f0e0ff',bg:'#3d2e50ed',pad:4})}
  const center=project(layout.collectorCenter);label(layout.assembly.cylinderCount+' CIL. · '+layout.regulators.length+' REG.',center.x+57,center.y-42,{size:8,color:'#d5edf1',bg:'#16313bf2',pad:5});
 }
 function drawRouteAccessory(s,accessory,sample){if(!sample)return;const q=project(sample.point),a=project(sample.start),b=project(sample.end),vx=b.x-a.x,vy=b.y-a.y,mag=Math.max(1,Math.hypot(vx,vy)),ux=vx/mag,uy=vy/mag,px=-uy,py=ux;
  if(accessory.type==='testTee'){
   const end={x:q.x+px*18,y:q.y+py*18};line(q,end,'#d2a5ff',3);disc(end.x,end.y,5,'#674a81','#ead7ff',1.5);label('TEE PRUEBA',end.x,end.y-13,{size:8,color:'#f0e0ff',bg:'#3d2e50ed',pad:4});
  }
  hitAccessories.push({id:s.id,x:q.x,y:q.y,r:20});
 }
  function drawEndAccessories(s){
   const accessories=s.endAccessories,route=cache.byId[s.id]?.route;if(!accessories||!route?.length)return;
   if(accessories.shutoff)drawValveSample(s,network.routeEndSample(route,accessories.diameterTransition ? .42 : .18));
   const transition=accessories.diameterTransition;
   if(transition){
    const sample=network.routeEndSample(route,accessories.shutoff ? .1 : .18);
    if(sample){
     const q=project(sample.point),a=project(sample.start),b=project(sample.end),mag=Math.hypot(b.x-a.x,b.y-a.y)||1,ux=(b.x-a.x)/mag,uy=(b.y-a.y)/mag,px=-uy,py=ux,half=9;
     const narrowFirst=transition.type==='expansion',startWidth=narrowFirst?3:6,endWidth=narrowFirst?6:3;
     polygon([{x:q.x-ux*half+px*startWidth,y:q.y-uy*half+py*startWidth},{x:q.x+ux*half+px*endWidth,y:q.y+uy*half+py*endWidth},{x:q.x+ux*half-px*endWidth,y:q.y+uy*half-py*endWidth},{x:q.x-ux*half-px*startWidth,y:q.y-uy*half-py*startWidth}],'#e8bc68','#624d29',1.3);
     const abbreviation=transition.type==='reduction'?'RED.':'AMP.';
     label(abbreviation+' Ø '+diaLabel(transition.fromDiameter)+' → '+diaLabel(transition.toDiameter),q.x+px*17,q.y+py*17-11,{size:8,color:'#ffe7b4',bg:'#3d3326ee',pad:5});
     hitAccessories.push({id:s.id,x:q.x,y:q.y,r:20});
    }
   }
   const tee=fittingCatalog.teeType(accessories.teeType),last=route.at(-1);
   if(tee&&last){
    const q=project(last.end),a=project(last.start),mag=Math.hypot(q.x-a.x,q.y-a.y)||1,ux=(q.x-a.x)/mag,uy=(q.y-a.y)/mag,px=-uy,py=ux;
    const runA={x:q.x-ux*7,y:q.y-uy*7},runB={x:q.x+ux*8,y:q.y+uy*8},branch={x:q.x+px*17,y:q.y+py*17};
    line(runA,runB,'#382b14',6);line(runA,runB,'#d8b765',3.2);line(q,branch,'#382b14',6);line(q,branch,'#d8b765',3.2);disc(q.x,q.y,4,'#e4c878','#57451e',1);
    const labelText=tee.label.replace('Tee So/So/So · ','TEE · ');
    label(labelText,branch.x+px*4,branch.y+py*4-10,{size:7,color:'#ffedbd',bg:'#3d3326ee',pad:5});hitAccessories.push({id:s.id,x:q.x,y:q.y,r:22});
   }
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
  function drawSegmentTag(s,route,occupied){
   const sample=network.sampleRoute(route,.5);if(!sample)return;const a=project(sample.start),b=project(sample.end),mid=project(sample.point),vx=b.x-a.x,vy=b.y-a.y,mag=Math.max(1,Math.hypot(vx,vy));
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
 function drawScene(){data=getProject();cache=getSimulation();selected=getSelected();selectedSubsegment=getSelectedSubsegment();page=getPage();if(page!=='modelo')return;if(isNavigationLocked()){camera={...DEFAULT_CAMERA}}const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;const dpr=Math.min(2,window.devicePixelRatio||1);const w=Math.round(rect.width*dpr),h=Math.round(rect.height*dpr);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}cw=rect.width;ch=rect.height;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,cw,ch);
   const supplyLayout=sourceAssemblyApi.layout(data.sourceAssembly),floor=sourceAssemblyApi.floorLevel(supplyLayout);
   const floorAnchor=supplyLayout.regulators[0]?.point||[0,0,0];
   const assemblyPoints=sourceCylindersVisible?supplyLayout.points:supplyLayout.pointsWithoutCylinders;
   const pts=[[0,0,0],[floorAnchor[0],floor,floorAnchor[2]],...assemblyPoints,...Object.values(cache.points||{}),...Object.values(cache.byId||{}).flatMap(s=>s.path||[])];
   const min=[0,0,0],max=[0,0,0];for(let j=0;j<3;j++){min[j]=Math.min(...pts.map(p=>p[j]));max[j]=Math.max(...pts.map(p=>p[j]));cen[j]=(min[j]+max[j])/2}
  origin=[cw/2,ch*.51];scale=1;const trial=pts.map(p=>project(p,cen));const extX=Math.max(...trial.map(p=>Math.abs(p.x-origin[0])),2),extY=Math.max(...trial.map(p=>Math.abs(p.y-origin[1])),2);scale=Math.min((cw-95)/2/extX,(ch-106)/2/extY,46)*camera.zoom;scale=Math.max(5,scale);
  // El piso se dibuja primero para que los trazos bajo la cota 0 sigan visibles.
  const xMin=Math.min(min[0]-1,cen[0]-2),xMax=Math.max(max[0]+1,cen[0]+2);
  const zMin=Math.min(min[2]-1,cen[2]-2),zMax=Math.max(max[2]+1,cen[2]+2);
  polygon([[xMin,floor,zMin],[xMax,floor,zMin],[xMax,floor,zMax],[xMin,floor,zMax]].map(point=>project(point)),'#345253','#567475',1);
  // Ejes en la esquina inferior izquierda.
  const ax={x:47,y:ch-37};for(const [v,color,lbl] of [[ [1,0,0],'#fa8489','X' ],[[0,1,0],'#7ce7b8','Y'],[[0,0,1],'#8ea4fe','Z']]){let p=project([cen[0]+v[0],cen[1]+v[1],cen[2]+v[2]]),o=project(cen),dx=p.x-o.x,dy=p.y-o.y,mag=Math.hypot(dx,dy)||1,b={x:ax.x+dx/mag*25,y:ax.y+dy/mag*25};line(ax,b,color,2);ctx.font='700 10px system-ui';ctx.textAlign='center';ctx.fillStyle=color;ctx.fillText(lbl,b.x+(b.x-ax.x)/mag*7,b.y+(b.y-ax.y)/mag*7)}
   const depth=s=>(s.path||[s.start,s.end]).reduce((sum,p)=>sum+project(p).depth,0)/(s.path?.length||2);
   const segs=data.segments.map(s=>cache.byId[s.id]).filter(Boolean).sort((a,b)=>depth(a)-depth(b));pointMap=[];hitAccessories=[];
   for(const s of segs){const route=s.route||[{start:s.start,end:s.end}],isSelectedSegment=s.id===selected&&!selectedSubsegment,status=pressureStatus(s.loss,data.limitPa),color=({yellow:'#ffd700',orange:'#ff9800',red:'#ff5252'})[status]||'#ffd700',stroke=Math.max(1,(s.diameter/1000)*scale),outline=stroke+1.25;
    ctx.save();ctx.lineCap='round';
    for(const leg of route){const isSelected=isSelectedSegment||(s.id===selected&&leg.subsegmentId===selectedSubsegment);ctx.shadowBlur=isSelected?12:0;ctx.shadowColor=color;const {a,b}=drawPipe(leg,floor,color,stroke,outline,true);ctx.shadowBlur=0;pointMap.push({id:s.id,subsegmentId:leg.subsegmentId,a,b,start:leg.start,end:leg.end})}
    ctx.restore();
  }
  // Accesorios modelados sobre la trayectoria; la llave explícita cuenta dentro del total de válvulas.
   for(const s of segs){const genericCount=Math.max(0,Math.round(data.segments.find(item=>item.id===s.id)?.valves||0)),count=Math.min(5,genericCount);for(let i=0;i<count;i++)drawValve(s,(i+1)/(count+1));if(genericCount>5){const p=network.sampleRoute(s.route,.72)?.point;if(p){const q=project(p);label('+'+(genericCount-5)+' válvulas',q.x,q.y+21,{size:9,color:'#ffe1ab'})}}
    for(const accessory of s.accessories||[]){if(accessory.type==='regulator')continue;const sample=network.routeAccessorySample(s,s.route,accessory.afterSubsegmentId);if(accessory.type==='shutoff')drawValveSample(s,sample);else drawRouteAccessory(s,accessory,sample)}drawEndAccessories(s);
   }
  // Nodos y símbolos volumétricos de los artefactos conectados.
  drawSourceAssembly(supplyLayout,floor);
  let root=project([0,0,0]);disc(root.x,root.y,8,'#64e5f9','#174859',3);const rootSegment=data.segments.find(item=>item.startNode==='A'&&item.from==='ROOT'),legacyRegulator=rootSegment?.accessories?.find(item=>item.type==='regulator');if(legacyRegulator)drawRegulator(rootSegment,network.routeStartSample(cache.byId[rootSegment.id]?.route));label('A · SUMINISTRO',root.x+(legacyRegulator?-43:0),root.y+(legacyRegulator?36:-20),{color:'#7ceaf6',size:10,bg:'#0b2e3aee'});
  for(const s of segs){const p=project(s.end),n=s.endNode,hasManualTee=!!fittingCatalog.teeType(s.endAccessories?.teeType),isTee=teeCount(data.segments,n)>0&&!hasManualTee;
    if(isTee){disc(p.x,p.y,10,'#b7b0fa','#554e7e',2.5);disc(p.x,p.y,4,'#eae5ff','#4c4978',1);label(cw<580?n:'TEE · '+n,p.x,p.y+(cw<580?19:31),{color:'#e5dfff',bg:'#343052ec',size:10,bold:true})}
    else {disc(p.x,p.y,5.5,'#d3e5eb','#375b69',2);label(n,p.x+12,p.y+19,{color:'#d4e8f1',bg:'#0c1c2af0',size:10,bold:true,pad:5})}
    if(s.applianceConnected)drawAppliance(s)
  }
  if(modelLabelsVisible){
   const occupiedTags=[];
   for(const s of segs)drawSegmentTag(s,s.route,occupiedTags);
  }
  if(!segs.length){ctx.fillStyle='#82a2b5';ctx.textAlign='center';ctx.font='12px system-ui';ctx.fillText('Pulsa «Nuevo tramo» para comenzar tu red',cw/2,ch/2)}
 }
 function hitSegment(x,y,isTouch=false){const bonus=isTouch?8:0;for(const hit of [...hitAccessories].reverse())if(Math.hypot(hit.x-x,hit.y-y)<hit.r+bonus)return {id:hit.id,subsegmentId:null};let best=null,bestDist=isTouch?32:22;for(const entry of pointMap){let {a,b}=entry,dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy,t=l2?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/l2)):0,dd=Math.hypot(x-a.x-t*dx,y-a.y-t*dy);if(dd<bestDist){bestDist=dd;best=entry}}return best?{id:best.id,subsegmentId:best.subsegmentId}:null}
 function panScreen(dx,dy){const focus=camera.target||cen,{right,down}=viewBasis();camera.target=focus.map((value,index)=>value-right[index]*(dx/scale)-down[index]*(dy/scale))}
 let pointers=new Map(),lastPoint=null,downPoint=null,dragged=false,pinchDist=0,lastPinchCenter=null,multiTouchGesture=false;
 canvas.addEventListener('pointerdown',e=>{if(isNavigationLocked()){downPoint={x:e.clientX,y:e.clientY};dragged=false;multiTouchGesture=false;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});return}canvas.setPointerCapture?.(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});lastPoint={x:e.clientX,y:e.clientY};downPoint={x:e.clientX,y:e.clientY};if(pointers.size===1){dragged=false;multiTouchGesture=false}if(pointers.size===2){const p=[...pointers.values()];pinchDist=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);lastPinchCenter={x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2};multiTouchGesture=true;dragged=true}});
 canvas.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;if(isNavigationLocked()){if(downPoint&&Math.abs(e.clientX-downPoint.x)+Math.abs(e.clientY-downPoint.y)>7)dragged=true;return}const p=pointers.get(e.pointerId),dx=e.clientX-p.x,dy=e.clientY-p.y;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(downPoint&&Math.abs(e.clientX-downPoint.x)+Math.abs(e.clientY-downPoint.y)>7)dragged=true;if(pointers.size===2){const arr=[...pointers.values()],d=Math.hypot(arr[0].x-arr[1].x,arr[0].y-arr[1].y),rect=canvas.getBoundingClientRect(),center={x:(arr[0].x+arr[1].x)/2,y:(arr[0].y+arr[1].y)/2};multiTouchGesture=true;if(lastPinchCenter)panScreen(center.x-lastPinchCenter.x,center.y-lastPinchCenter.y);if(pinchDist>0&&d>0)zoomAt(center.x-rect.left,center.y-rect.top,d/pinchDist);else drawScene();pinchDist=d;lastPinchCenter=center}else if(pointers.size===1&&!multiTouchGesture){camera.yaw-=dx*.007;camera.pitch=Math.min(1.35,Math.max(.12,camera.pitch+dy*.005));drawScene()}});
 canvas.addEventListener('pointerup',e=>{const rect=canvas.getBoundingClientRect();if(pointers.size===1&&!dragged&&!multiTouchGesture){const hit=hitSegment(e.clientX-rect.left,e.clientY-rect.top,e.pointerType==='touch');if(hit)onSelect(hit.id,hit.subsegmentId)}pointers.delete(e.pointerId);if(pointers.size<2){pinchDist=0;lastPinchCenter=null}if(!pointers.size){multiTouchGesture=false;downPoint=null}});
 canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);if(pointers.size<2){pinchDist=0;lastPinchCenter=null}if(!pointers.size){multiTouchGesture=false;downPoint=null}});
 canvas.addEventListener('wheel',e=>{if(isNavigationLocked())return;e.preventDefault();const rect=canvas.getBoundingClientRect();zoomAt(e.clientX-rect.left,e.clientY-rect.top,e.deltaY>0?.9:1.1)},{passive:false});canvas.addEventListener('dblclick',e=>{if(isNavigationLocked())return;const rect=canvas.getBoundingClientRect();setOrbitCenter(e.clientX-rect.left,e.clientY-rect.top)});
 if(typeof window!=='undefined'&&typeof window.ResizeObserver==='function'){new window.ResizeObserver(()=>drawScene()).observe(canvas)}
 $('resetCamera').onclick=()=>{if(!isNavigationLocked())resetCamera()};$('zoomIn').onclick=()=>{if(!isNavigationLocked())zoomAt(origin[0],origin[1],1.2)};$('zoomOut').onclick=()=>{if(!isNavigationLocked())zoomAt(origin[0],origin[1],1/1.2)};
 const labelsButton=$('toggleModelLabels');
 labelsButton.onclick=()=>{
  modelLabelsVisible=!modelLabelsVisible;
  labelsButton.textContent=modelLabelsVisible?'Ocultar etiquetas':'Mostrar etiquetas';
  labelsButton.setAttribute?.('aria-pressed',String(modelLabelsVisible));
  drawScene();
 };

  return {drawScene,resetCamera,setSourceCylindersVisible(visible){sourceCylindersVisible=!!visible;drawScene();return sourceCylindersVisible},areSourceCylindersVisible:()=>sourceCylindersVisible,getCameraState:()=>({...camera,target:camera.target&&[...camera.target]})};
});
