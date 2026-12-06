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
  const {getProject,getSimulation,getSelected,getSelectedSubsegment=()=>null,getPage,onSelect,onBackgroundClick=()=>{},pressureStatus=()=> 'yellow',isNavigationLocked=()=>false} = options;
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
 const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const add3=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
 const sub3=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
 const scale3=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
 const cameraView=()=>{const cy=Math.sin(camera.yaw),cp=Math.cos(camera.pitch);return [cy*cp,Math.sin(camera.pitch),Math.cos(camera.yaw)*cp]};
 const KEY_LIGHT=unit3([-.48,.84,.65]),FILL_LIGHT=unit3([.62,.25,-.55]);
 function shadeRgb(baseRgb,normal,view,mat={}){
  const n=unit3(normal),diff=Math.max(0,dot3(n,KEY_LIGHT)),fill=Math.max(0,dot3(n,FILL_LIGHT));
  const half=unit3(add3(KEY_LIGHT,view)),spec=Math.pow(Math.max(0,dot3(n,half)),mat.shininess||28)*(mat.specular??.28);
  const rim=Math.pow(1-Math.max(0,dot3(n,view)),2.4)*(mat.rim??.12);
  const intensity=(mat.ambient??.42)+(mat.diffuse??.56)*diff+.16*fill+rim;
  const highlight=255*spec;
  return 'rgb('+baseRgb.map(v=>Math.max(0,Math.min(255,Math.round(v*intensity+highlight)))).join(',')+')';
 }
 function basisForDirection(dirVec){
  const flow=unit3(dirVec),ref=Math.abs(flow[1])<.92?[0,1,0]:[1,0,0],side=unit3(cross3(flow,ref)),up=unit3(cross3(side,flow));
  return {flow,side,up};
 }
 function paintFaces(faces){
  faces.sort((a,b)=>a.depth-b.depth);
  for(const face of faces)polygon(face.points,face.fill,face.stroke||face.fill,face.strokeWidth??.55);
 }
 function pushFrustum(faces,center,axis,uAxis,vAxis,t0,t1,r0,r1,sides,rgb,view,mat={},cap0=false,cap1=false){
  const dt=t1-t0,dr=r1-r0,ring0=[],ring1=[],c0=add3(center,scale3(axis,t0)),c1=add3(center,scale3(axis,t1));
  for(let i=0;i<sides;i++){
   const ang=2*Math.PI*i/sides,rad=add3(scale3(uAxis,Math.cos(ang)),scale3(vAxis,Math.sin(ang)));
   ring0.push(project(add3(c0,scale3(rad,r0))));
   ring1.push(project(add3(c1,scale3(rad,r1))));
  }
  for(let i=0;i<sides;i++){
   const next=(i+1)%sides,mid=2*Math.PI*(i+.5)/sides;
   const rad=add3(scale3(uAxis,Math.cos(mid)),scale3(vAxis,Math.sin(mid)));
   const normal=unit3(sub3(scale3(rad,dt),scale3(axis,dr)));
   if(dot3(normal,view)<=0)continue;
   const pts=[ring0[i],ring1[i],ring1[next],ring0[next]];
   faces.push({points:pts,depth:pts.reduce((s,p)=>s+p.depth,0)/4,fill:shadeRgb(rgb,normal,view,mat),stroke:mat.stroke,strokeWidth:mat.strokeWidth});
  }
  if(cap0&&r0>1e-5){const n0=scale3(axis,-1);if(dot3(n0,view)>0)faces.push({points:[...ring0].reverse(),depth:ring0.reduce((s,p)=>s+p.depth,0)/sides,fill:shadeRgb(rgb,n0,view,mat),stroke:mat.stroke,strokeWidth:mat.strokeWidth})}
  if(cap1&&r1>1e-5){if(dot3(axis,view)>0)faces.push({points:ring1,depth:ring1.reduce((s,p)=>s+p.depth,0)/sides,fill:shadeRgb(rgb,axis,view,mat),stroke:mat.stroke,strokeWidth:mat.strokeWidth})}
 }
 function pushBox(faces,center,axis,uAxis,vAxis,ha,hu,hv,rgb,view,mat={}){
  const pts=[];
  for(const sa of [-1,1])for(const su of [-1,1])for(const sv of [-1,1]){
   pts.push(project(add3(center,add3(scale3(axis,sa*ha),add3(scale3(uAxis,su*hu),scale3(vAxis,sv*hv))))));
  }
  const quads=[
   [[0,1,3,2],scale3(axis,-1)],[[4,6,7,5],axis],
   [[0,4,5,1],scale3(uAxis,-1)],[[2,3,7,6],uAxis],
   [[0,2,6,4],scale3(vAxis,-1)],[[1,5,7,3],vAxis]
  ];
  for(const [idx,normal] of quads){
   if(dot3(normal,view)<=0)continue;
   const poly=idx.map(i=>pts[i]);
   faces.push({points:poly,depth:poly.reduce((s,p)=>s+p.depth,0)/4,fill:shadeRgb(rgb,normal,view,mat),stroke:mat.stroke,strokeWidth:mat.strokeWidth});
  }
 }
 function disc(x,y,r,fill,stroke='#273e4c',lineWidth=1.5){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=lineWidth;ctx.stroke()}
 function drawValveSample(s,sample,interactive=true){
  if(!sample)return;
  const p=sample.point,q=project(p),dir3=sub3(sample.end,sample.start),{flow,side,up}=basisForDirection(Math.hypot(...dir3)>1e-5?dir3:[1,0,0]),view=cameraView();
  const diameterM=Number(s.diameter||data.segments.find(item=>item.from==='ROOT')?.diameter||12.7)/1000;
  const pxPerM=Math.max(8,scale),bodyR=Math.max(diameterM*1.7,5/pxPerM),bodyHalf=Math.max(bodyR*1.9,10/pxPerM),nutR=bodyR*1.28;
  const stemAxis=Math.abs(flow[1])<.9?[0,1,0]:[0,0,1],stemSide=unit3(cross3(flow,stemAxis)),stemUp=unit3(cross3(stemSide,flow));
  const faces=[],brass={specular:.42,shininess:36},nutMat={specular:.45,shininess:38,stroke:'#473818',strokeWidth:.7};
  pushFrustum(faces,p,flow,side,up,-bodyHalf*.58,bodyHalf*.58,bodyR,bodyR,10,[204,162,64],view,brass,false,false);
  pushFrustum(faces,p,flow,side,up,-bodyHalf,-bodyHalf*.56,nutR,nutR,6,[226,184,84],view,nutMat,true,true);
  pushFrustum(faces,p,flow,side,up,bodyHalf*.56,bodyHalf,nutR,nutR,6,[226,184,84],view,nutMat,true,true);
  const stemBase=add3(p,scale3(stemUp,bodyR*.85)),stemH=bodyR*2.05;
  pushFrustum(faces,stemBase,stemUp,flow,stemSide,0,stemH*.65,bodyR*.48,bodyR*.42,8,[194,152,58],view,brass,false,true);
  pushFrustum(faces,stemBase,stemUp,flow,stemSide,stemH*.55,stemH*.95,bodyR*.56,bodyR*.56,6,[204,214,220],view,{specular:.5,shininess:42,stroke:'#35454d',strokeWidth:.6},true,true);
  const handleCenter=add3(stemBase,add3(scale3(stemUp,stemH*1.08),scale3(flow,bodyHalf*.42)));
  pushBox(faces,handleCenter,flow,stemSide,stemUp,bodyHalf*.92,bodyR*.36,bodyR*.20,[245,196,38],view,{specular:.38,shininess:32,stroke:'#4f3d0b',strokeWidth:.8});
  const screwCenter=add3(stemBase,scale3(stemUp,stemH*1.24));
  pushFrustum(faces,screwCenter,stemUp,flow,stemSide,0,bodyR*.18,bodyR*.28,bodyR*.28,6,[218,226,232],view,{specular:.55,shininess:48},false,true);
  paintFaces(faces);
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
  const view=[sy*cp,sp,cy*cp],faces=[],positions=model.positions,colors=model.colors;
  for(let triangle=0;triangle<model.triangleCount;triangle++){
   const offset=triangle*9,a=mapPoint(positions[offset],positions[offset+1],positions[offset+2]),b=mapPoint(positions[offset+3],positions[offset+4],positions[offset+5]),c=mapPoint(positions[offset+6],positions[offset+7],positions[offset+8]),area=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
   if(Math.abs(area)<.035)continue;
   const ax=(flow[0]*(positions[offset+3]-positions[offset])+side[0]*(positions[offset+5]-positions[offset+2]))*size,ay=(positions[offset+4]-positions[offset+1])*size,az=(flow[2]*(positions[offset+3]-positions[offset])+side[2]*(positions[offset+5]-positions[offset+2]))*size,bx=(flow[0]*(positions[offset+6]-positions[offset])+side[0]*(positions[offset+8]-positions[offset+2]))*size,by=(positions[offset+7]-positions[offset+1])*size,bz=(flow[2]*(positions[offset+6]-positions[offset])+side[2]*(positions[offset+8]-positions[offset+2]))*size,nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx,facing=nx*view[0]+ny*view[1]+nz*view[2];
   if(facing<=0)continue;
   const colorOffset=triangle*9;
   const baseRgb=[(colors[colorOffset]+colors[colorOffset+3]+colors[colorOffset+6])*85,(colors[colorOffset+1]+colors[colorOffset+4]+colors[colorOffset+7])*85,(colors[colorOffset+2]+colors[colorOffset+5]+colors[colorOffset+8])*85];
   faces.push({a,b,c,depth:(a.depth+b.depth+c.depth)/3,color:shadeRgb(baseRgb,[nx,ny,nz],view,{ambient:.48,diffuse:.54,specular:.25,shininess:22,rim:.14})});
  }
  faces.sort((a,b)=>a.depth-b.depth);
  for(const face of faces){ctx.beginPath();ctx.moveTo(face.a.x,face.a.y);ctx.lineTo(face.b.x,face.b.y);ctx.lineTo(face.c.x,face.c.y);ctx.closePath();ctx.fillStyle=face.color;ctx.fill();ctx.strokeStyle=face.color;ctx.lineWidth=.35;ctx.stroke()}
  const tag=mapPoint(0,model.bounds.max[1],.08);label(labelText,tag.x+16,tag.y-17,{size:8,color:'#e8f4f5',bg:'#243238f2',pad:5});
  if(interactive){const hit=mapPoint(0,-.35,.1);hitAccessories.push({id:s.id,x:hit.x,y:hit.y,r:24})}
 }
 function drawRegulatorFallback(regulator,view){
  const point=regulator.point,dir=directions[regulator.subsegments.at(-1)?.dir||'+Y']||[0,1,0];
  const horizontal=unit3([dir[0],0,dir[2]]),flow=Math.hypot(...horizontal)>.01?horizontal:[1,0,0],up=[0,1,0],side=unit3(cross3(flow,up));
  const rMain=Math.max(.065,4.6/Math.max(8,scale)),faces=[];
  const center=add3(point,scale3(up,rMain*.75));
  pushFrustum(faces,center,side,flow,up,-rMain*.55,rMain*.55,rMain*.95,rMain*.82,12,[164,176,184],view,{specular:.46,shininess:36,stroke:'#2b3840',strokeWidth:.6},true,true);
  pushFrustum(faces,center,side,flow,up,rMain*.52,rMain*.78,rMain*.62,rMain*.45,10,[198,208,214],view,{specular:.5,shininess:42},true,true);
  pushFrustum(faces,center,up,flow,side,rMain*.7,rMain*1.15,rMain*.28,rMain*.28,6,[214,174,78],view,{specular:.42,shininess:34},false,true);
  pushFrustum(faces,center,flow,side,up,-rMain*1.35,rMain*1.35,rMain*.24,rMain*.24,6,[210,168,68],view,{specular:.42,shininess:34},true,true);
  paintFaces(faces);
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
 // Perfiles detallados de revolución para cilindros de 45 kg.
 const CYLINDER_SIDES=30;
 const cylinderCircle=Array.from({length:CYLINDER_SIDES},(_,index)=>{
  const angle=2*Math.PI*index/CYLINDER_SIDES;
  return [Math.cos(angle),Math.sin(angle)];
 });
 const cylinderProfiles=[
  {color:[72,80,86],mat:{specular:.24,shininess:18,stroke:'#2b3338',strokeWidth:.4},rings:[[0,.004],[.84,.004],[.90,.020],[.90,.082],[.79,.094],[0,.094]]},
  {color:[238,182,48],mat:{specular:.44,shininess:34,rim:.15},rings:[[0,.054],[.50,.054],[.72,.075],[.88,.114],[.96,.162],[.99,.218],[.99,.725],[.98,.768],[.91,.808],[.79,.843],[.62,.870],[.43,.888],[.25,.893],[0,.893]]},
  {color:[174,126,30],mat:{specular:.32,shininess:22},rings:[[.99,.445],[1.01,.449],[1.01,.458],[.99,.462]]},
  {color:[224,168,42],mat:{specular:.42,shininess:32},rings:[[.49,.963],[.55,.973],[.55,.990],[.49,1],[.37,1],[.34,.990],[.34,.973],[.37,.963],[.49,.963]]},
  {color:[228,174,50],mat:{specular:.38,shininess:28},rings:[[.38,.874],[.47,.874],[.49,.974],[.39,.974],[.38,.874]],supports:true},
  {color:[212,168,66],mat:{specular:.52,shininess:42},rings:[[0,.892],[.17,.892],[.17,.942],[.25,.942],[.25,.958],[.14,.964],[0,.964]]},
  {color:[48,58,64],mat:{specular:.36,shininess:28,stroke:'#1f272b',strokeWidth:.45},rings:[[0,.964],[.24,.964],[.27,.974],[.27,.986],[.19,.992],[0,.992]]}
 ];

 function drawCylinderFloorShadow({center,radius},floor){
  const pts=[];
  for(let i=0;i<14;i++){
   const ang=2*Math.PI*i/14;
   pts.push(project([center[0]+Math.cos(ang)*radius*1.04,floor+.002,center[2]+Math.sin(ang)*radius*1.04]));
  }
  polygon(pts,'#0d1e206e','#0d1e2040',.8);
 }
 function drawSourceCylinder({center,height,radius},view,targetPoint){
  const base=center[1]-height/2;
  const faces=[];

  function addFace(points,normal,color,mat){
   faces.push({
    points,
    depth:points.reduce((sum,point)=>sum+point.depth,0)/points.length,
    fill:shadeRgb(color,normal,view,mat),
    stroke:mat?.stroke,
    strokeWidth:mat?.strokeWidth
   });
  }

  for(const profile of cylinderProfiles){
   const rings=profile.rings.map(([r,y])=>cylinderCircle.map(([x,z])=>project([center[0]+x*r*radius,base+y*height,center[2]+z*r*radius])));
   for(let ring=0;ring<rings.length-1;ring++){
    const [lowerRadius,lowerY]=profile.rings[ring];
    const [upperRadius,upperY]=profile.rings[ring+1];
    const rise=(upperY-lowerY)*height, taper=(lowerRadius-upperRadius)*radius;
    for(let side=0;side<CYLINDER_SIDES;side++){
     // Tres soportes simétricos cada 120° dejan ver la válvula interior.
     if(profile.supports&&side%10>=2)continue;
     const next=(side+1)%CYLINDER_SIDES;
     const [x,z]=cylinderCircle[side], [nextX,nextZ]=cylinderCircle[next];
     const normal=unit3([(x+nextX)*rise/2,taper,(z+nextZ)*rise/2]);
     if(dot3(normal,view)<=0)continue;
     addFace([rings[ring][side],rings[ring+1][side],rings[ring+1][next],rings[ring][next]],normal,profile.color,profile.mat);
    }
   }
   if(profile.supports){
    for(let side=0;side<CYLINDER_SIDES;side+=10){
     for(const [edge,sign] of [[side,-1],[side+2,1]]){
      const [x,z]=cylinderCircle[edge],normal=[-z*sign,0,x*sign];
      if(dot3(normal,view)>0)addFace(rings.slice(0,-1).map(ring=>ring[edge]),normal,profile.color,profile.mat);
     }
    }
   }
  }
  if(targetPoint){
   const valveCenter=[center[0],base+height*.935,center[2]];
   const toReg=sub3(targetPoint,valveCenter),{flow,side,up}=basisForDirection([toReg[0],0,toReg[2]]);
   pushFrustum(faces,valveCenter,flow,side,up,radius*.10,radius*.30,radius*.09,radius*.09,6,[218,176,74],view,{specular:.5,shininess:40},false,true);
  }

  paintFaces(faces);
 }
 function drawSourcePigtail(cylinder,regulatorPoint,view){
  const start=[cylinder.center[0],cylinder.center[1]+cylinder.height*.435,cylinder.center[2]];
  const dirToCyl=sub3(start,regulatorPoint);
  const sideOffset=unit3([dirToCyl[0],0,dirToCyl[2]]);
  const end=add3(regulatorPoint,scale3(sideOffset,.055));
  const mid=scale3(add3(start,end),.5);
  const ctrl=[mid[0]+sideOffset[0]*.06,Math.max(start[1],end[1])+.14,mid[2]+sideOffset[2]*.06];
  const steps=9,pts=[];
  for(let i=0;i<=steps;i++){
   const t=i/steps,mt=1-t;
   pts.push(project([
    mt*mt*start[0]+2*mt*t*ctrl[0]+t*t*end[0],
    mt*mt*start[1]+2*mt*t*ctrl[1]+t*t*end[1],
    mt*mt*start[2]+2*mt*t*ctrl[2]+t*t*end[2]
   ]));
  }
  const outerW=Math.max(2.6,scale*.030),innerW=Math.max(1.5,scale*.017),hiW=Math.max(.7,scale*.006);
  for(let i=0;i<steps;i++)line(pts[i],pts[i+1],'#261e12',outerW);
  for(let i=0;i<steps;i++)line(pts[i],pts[i+1],'#b49458',innerW);
  for(let i=0;i<steps;i++)line({x:pts[i].x,y:pts[i].y-.5},{x:pts[i+1].x,y:pts[i+1].y-.5},'#e4cc96',hiW);
  const faces=[],{flow,side,up}=basisForDirection(sub3(end,ctrl));
  const nutR=Math.max(.016,2.2/Math.max(8,scale));
  pushFrustum(faces,end,flow,side,up,-nutR*1.6,0,nutR,nutR,6,[218,176,72],view,{specular:.48,shininess:40},true,true);
  paintFaces(faces);
 }
 function drawSourceAssembly(layout,floor){
  if(!layout)return;
  if(layout.regulators.length)ensureRegulatorGeometry();
  const pipeLegs=[...layout.outlet.legs,...layout.collector,...layout.regulators.flatMap(item=>item.route)];
  if(layout.isSimplePair&&layout.outlet.testTee&&layout.outlet.testTeePoint&&!layout.outlet.testTeePoint.onRootSegment){
   pipeLegs.push({id:'TP-STUB',start:[0,0,0],end:layout.outlet.testTeePoint.point,dir:'-Y',length:sourceAssemblyApi.SIMPLE_BASTON_STEP_M});
  }
  for(const leg of pipeLegs)drawPipe(leg,floor,'#c6a85b',Math.max(2.2,scale*.042),Math.max(4,scale*.075));
  const view=cameraView();
  if(sourceCylindersVisible){
   const cylinders=layout.regulators.flatMap(regulator=>regulator.cylinders.map(cylinder=>({cylinder,regulatorPoint:regulator.point})))
    .map(item=>({...item,depth:project(item.cylinder.center).depth}))
    .sort((a,b)=>a.depth-b.depth);
   for(const {cylinder} of cylinders)drawCylinderFloorShadow(cylinder,floor);
   for(const {cylinder,regulatorPoint} of cylinders){
    drawSourceCylinder(cylinder,view,regulatorPoint);
    drawSourcePigtail(cylinder,regulatorPoint,view);
   }
  }
  for(const regulator of layout.regulators){
   const regDir=regulator.subsegments.at(-1)?.dir||layout.outlet.subsegments?.at(-1)?.dir||'+Y';
   if(regulatorGeometry){drawRegulatorMesh({id:regulator.id},{point:regulator.point,dir:regDir},regulatorGeometry,false,regulator.id)}
   else {
    drawRegulatorFallback(regulator,view);
    const point=project(regulator.point);
    label(regulator.id,point.x+20,point.y-15,{size:8,color:'#e8f4f5',bg:'#243238f2',pad:5});
   }
  }
  if(layout.outlet.shutoff)drawValveSample({id:'SOURCE'},layout.outlet.shutoffPoint,false);
  if(layout.outlet.testTee&&layout.outlet.testTeePoint)drawTestTee3D({id:'SOURCE'},layout.outlet.testTeePoint,false);
  const center=project(layout.collectorCenter);label(layout.assembly.cylinderCount+' CIL. · '+layout.regulators.length+' REG.',center.x+57,center.y-42,{size:8,color:'#d5edf1',bg:'#16313bf2',pad:5});
 }
 function drawTestTee3D(s,sample,interactive=true){
  const p=sample.point,dir3=sub3(sample.end,sample.start),{flow,side,up}=basisForDirection(Math.hypot(...dir3)>1e-5?dir3:[1,0,0]),view=cameraView();
  const pxPerM=Math.max(8,scale),r=Math.max(.020,3.6/pxPerM),faces=[];
  const branchDir=Math.abs(up[1])>.3?up:side,u2=flow,v2=unit3(cross3(branchDir,u2));
  pushFrustum(faces,p,flow,side,up,-r*1.8,r*1.8,r*1.25,r*1.25,8,[206,164,66],view,{specular:.4,shininess:32},true,true);
  pushFrustum(faces,p,branchDir,u2,v2,0,r*3.0,r*.88,r*.88,8,[214,174,76],view,{specular:.42,shininess:34},false,false);
  pushFrustum(faces,p,branchDir,u2,v2,r*2.8,r*4.1,r*1.12,r*1.12,6,[146,108,194],view,{specular:.45,shininess:36,stroke:'#3d2856',strokeWidth:.7},true,true);
  paintFaces(faces);
  const tip=project(add3(p,scale3(branchDir,r*4.1)));
  label('TEE PRUEBA',tip.x,tip.y-14,{size:8,color:'#f0e0ff',bg:'#3d2e50ed',pad:4});
  if(interactive)hitAccessories.push({id:s.id,x:project(p).x,y:project(p).y,r:20});
 }
 function drawRouteAccessory(s,accessory,sample){
  if(!sample)return;
  if(accessory.type==='testTee'){drawTestTee3D(s,sample,true);return}
  const q=project(sample.point);
  hitAccessories.push({id:s.id,x:q.x,y:q.y,r:20});
 }
  function drawEndAccessories(s){
   const accessories=s.endAccessories,route=cache.byId[s.id]?.route;if(!accessories||!route?.length)return;
   if(accessories.shutoff)drawValveSample(s,network.routeEndSample(route,accessories.diameterTransition ? .42 : .18));
   const transition=accessories.diameterTransition;
   if(transition){
    const sample=network.routeEndSample(route,accessories.shutoff ? .1 : .18);
    if(sample){
     const p=sample.point,dir3=sub3(sample.end,sample.start),{flow,side,up}=basisForDirection(Math.hypot(...dir3)>1e-5?dir3:[1,0,0]),view=cameraView();
     const pxPerM=Math.max(8,scale),narrowFirst=transition.type==='expansion';
     const rSmall=Math.max((Number(transition.fromDiameter<transition.toDiameter?transition.fromDiameter:transition.toDiameter)||9.5)/2000*1.45,3.4/pxPerM);
     const rLarge=Math.max(rSmall*1.55,5.8/pxPerM),r0=narrowFirst?rSmall:rLarge,r1=narrowFirst?rLarge:rSmall,halfLen=Math.max(rLarge*2.2,9/pxPerM);
     const faces=[],copper=[216,154,68],collar=[232,174,88],mat={specular:.44,shininess:36,stroke:'#4e3616',strokeWidth:.55};
     pushFrustum(faces,p,flow,side,up,-halfLen,-halfLen*.55,r0*1.12,r0*1.12,10,collar,view,mat,true,false);
     pushFrustum(faces,p,flow,side,up,-halfLen*.55,halfLen*.55,r0,r1,10,copper,view,mat,false,false);
     pushFrustum(faces,p,flow,side,up,halfLen*.55,halfLen,r1*1.12,r1*1.12,10,collar,view,mat,false,true);
     paintFaces(faces);
     const q=project(p),a=project(sample.start),b=project(sample.end),mag=Math.hypot(b.x-a.x,b.y-a.y)||1,px=-(b.y-a.y)/mag,py=(b.x-a.x)/mag;
     const abbreviation=transition.type==='reduction'?'RED.':'AMP.';
     label(abbreviation+' Ø '+diaLabel(transition.fromDiameter)+' → '+diaLabel(transition.toDiameter),q.x+px*17,q.y+py*17-11,{size:8,color:'#ffe7b4',bg:'#3d3326ee',pad:5});
     hitAccessories.push({id:s.id,x:q.x,y:q.y,r:20});
    }
   }
   const tee=fittingCatalog.teeType(accessories.teeType),last=route.at(-1);
   if(tee&&last){
    const p=last.end,dir3=sub3(last.end,last.start),{flow,side,up}=basisForDirection(Math.hypot(...dir3)>1e-5?dir3:[1,0,0]),view=cameraView();
    const pxPerM=Math.max(8,scale),r=Math.max((Number(s.diameter)||12.7)/2000*1.55,3.8/pxPerM),faces=[],brass=[214,162,72],mat={specular:.42,shininess:34,stroke:'#463414',strokeWidth:.55};
    pushFrustum(faces,p,flow,side,up,-r*2.4,r*2.4,r,r,8,brass,view,mat,true,true);
    pushFrustum(faces,p,side,flow,up,0,r*3.0,r*.92,r*.92,8,brass,view,mat,false,true);
    pushFrustum(faces,p,flow,side,up,-r*2.6,-r*1.8,r*1.18,r*1.18,8,[230,180,88],view,mat,true,true);
    pushFrustum(faces,p,flow,side,up,r*1.8,r*2.6,r*1.18,r*1.18,8,[230,180,88],view,mat,true,true);
    paintFaces(faces);
    const q=project(p),branch=project(add3(p,scale3(side,r*3.0))),dx=branch.x-q.x,dy=branch.y-q.y,mag=Math.hypot(dx,dy)||1;
    const labelText=tee.label.replace('Tee So/So/So · ','TEE · ');
    label(labelText,branch.x+(dx/mag)*8,branch.y+(dy/mag)*8-10,{size:7,color:'#ffedbd',bg:'#3d3326ee',pad:5});hitAccessories.push({id:s.id,x:q.x,y:q.y,r:22});
   }
  }
 function drawAppliance(s){const at=s.end,dir=directions[s.dir]||[1,0,0],offset=Math.abs(dir[0])>.01?[0,0,1]:[1,0,0];
  const type=s.deviceType||'otro',isCocina=type==='cocina',isCalefon=type==='calefon',isCaldera=type==='caldera',isDryer=type==='secadora',isHeater=type==='calefactor',isBanoMaria=type==='banomaria',isAnafre=type==='anafre';
  const rotDeg=((((Math.round((Number(s.deviceRotation)||0)/90)%4)+4)%4)*90),rad=(rotDeg*Math.PI)/180,cos=Math.cos(rad),sin=Math.sin(rad);
  const rightVec=[cos,0,-sin],frontVec=[sin,0,cos];
  const dims=isCalefon?[.40,.65,.19]:isCocina?[1.12,.76,.73]:isCaldera?[.85,1.25,.43]:isBanoMaria?[1.00,.88,.72]:isAnafre?[.78,.40,.78]:[.90,.93,.65];
  const [w,h,d]=dims,boxDims=(rotDeg===90||rotDeg===270)?[d,h,w]:[w,h,d];
  const center=isCalefon?[at[0],at[1]+.43,at[2]]:[at[0]+offset[0]*.9,at[1],at[2]+offset[2]*.9];
  const cp=project(center),pt=project(at);
  if(isCalefon){
   line(pt,project([at[0],at[1]+.12,at[2]]),'#eab308',Math.max(2.6,scale*.045));
   line(project([center[0],center[1]+h/2,center[2]]),project([center[0],center[1]+h/2+.55,center[2]]),'#b8c2cc',Math.max(4,scale*.09));
  } else {
   line(pt,cp,'#83a8b5',3);disc(pt.x,pt.y,4,'#b8d9e0');
  }
  cuboid(center,boxDims,{front:isCocina?'#98adb6':isCalefon?'#eef5f7':isCaldera?'#c9d9de':isDryer?'#8eabb9':isBanoMaria?'#9fb7bf':isAnafre?'#6f8791':'#abc3cc',top:isAnafre?'#2b3941':'#e1edf0',side:isAnafre?'#4b6570':'#496876',bottom:'#3d5664'});
  const [cx,cy,cz]=center;
  const frontPoint=(rx,ry)=>project([cx+rightVec[0]*(rx*w)+frontVec[0]*(d/2+.01),cy+ry*h,cz+rightVec[2]*(rx*w)+frontVec[2]*(d/2+.01)]);
  if(isCocina){for(const bx of [-.27,.27])for(const bz of [-.25,.25]){const p=project([cx+rightVec[0]*(bx*w)+frontVec[0]*(bz*d),cy+h/2+.015,cz+rightVec[2]*(bx*w)+frontVec[2]*(bz*d)]);disc(p.x,p.y,3.1,'#263946','#dce9ee',1)}for(const bx of [-.3,0,.3]){const p=frontPoint(bx,-.32);disc(p.x,p.y,2.2,'#435f6c')}}
  else if(isDryer){const p=frontPoint(0,-.04);disc(p.x,p.y,Math.max(8,scale*.19),'#273a49','#cde9f0',2.8);disc(p.x,p.y,Math.max(5,scale*.11),'#456578','#638c9e',1.2);let k=frontPoint(.3,.32);disc(k.x,k.y,2.5,'#266078')}
  else if(isCalefon){const p=frontPoint(0,-.14);disc(p.x,p.y,3.2,'#0b1220','#e14b4b',1.2);const v=frontPoint(0,.04);disc(v.x,v.y,2.2,'#0284c7','#dcecf0',1)}
  else if(isCaldera){for(let k=0;k<4;k++){const l=frontPoint(-.30,-.29+k*.09),r=frontPoint(.30,-.29+k*.09);line(l,r,'#3c6370',1.8)}let p=frontPoint(0,.32);disc(p.x,p.y,4,'#356f82','#2b4a5c',1)}
  else if(isHeater){for(let k=-3;k<=3;k++){const a=frontPoint(k*.09,-.29),b=frontPoint(k*.09,.22);line(a,b,'#385767',2)} }
  else if(isBanoMaria){
    const topRim=[project([cx-rightVec[0]*(w*.36)+frontVec[0]*(d/2),cy+h*.16,cz-rightVec[2]*(w*.36)+frontVec[2]*(d/2)]),project([cx+rightVec[0]*(w*.36)+frontVec[0]*(d/2),cy+h*.16,cz+rightVec[2]*(w*.36)+frontVec[2]*(d/2)])];
    line(topRim[0],topRim[1],'#355665',2.2);
    for(const bx of [-.22,.22]){const burner=project([cx+rightVec[0]*(bx*w),cy+h/2+.02,cz+rightVec[2]*(bx*w)]);disc(burner.x,burner.y,Math.max(4,scale*.07),'#263946','#dce9ee',1)}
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
  const tag=project([center[0],center[1]+h/2+(isCalefon?.62:.40),center[2]]);
  const narrow=cw<580,shifts={calefon:[0,-18],cocina:[-5,23],secadora:[-30,8],calefactor:[9,15],horno:[0,18],caldera:[0,-18],banomaria:[0,18],anafre:[0,16],otro:[0,-13]};
  const [dx,dy]=narrow?(shifts[type]||shifts.otro):[0,0];
  const title=s.device||applianceName(type),text=title+(narrow?'':' · '+format(s.powerKw||0,1)+' kW');
  label(text,Math.max(43,Math.min(cw-48,tag.x+dx)),tag.y-3+dy,{color:'#eafcff',bg:s.id===selected?'#17596cee':'#183644f3',size:10});
  hitAccessories.push({id:s.id,x:cp.x,y:cp.y,r:Math.max(17,Math.min(42,scale*.52)),kind:'appliance'});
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
   const rootSeg=data.segments.find(s=>s.startNode==='A'&&s.from==='ROOT');
   const supplyLayout=sourceAssemblyApi.layout(data.sourceAssembly,cache.byId[rootSeg?.id]?.route),floor=sourceAssemblyApi.floorLevel(supplyLayout);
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
 function hitSegment(x,y,isTouch=false){const bonus=isTouch?8:0;for(const hit of [...hitAccessories].reverse())if(Math.hypot(hit.x-x,hit.y-y)<hit.r+bonus)return {id:hit.id,subsegmentId:null,kind:hit.kind||null};let best=null,bestDist=isTouch?32:22;for(const entry of pointMap){let {a,b}=entry,dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy,t=l2?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/l2)):0,dd=Math.hypot(x-a.x-t*dx,y-a.y-t*dy);if(dd<bestDist){bestDist=dd;best=entry}}return best?{id:best.id,subsegmentId:best.subsegmentId,kind:null}:null}
 function panScreen(dx,dy){const focus=camera.target||cen,{right,down}=viewBasis();camera.target=focus.map((value,index)=>value-right[index]*(dx/scale)-down[index]*(dy/scale))}
 let pointers=new Map(),lastPoint=null,downPoint=null,dragged=false,pinchDist=0,lastPinchCenter=null,multiTouchGesture=false;
 canvas.addEventListener('pointerdown',e=>{if(isNavigationLocked()){downPoint={x:e.clientX,y:e.clientY};dragged=false;multiTouchGesture=false;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});return}canvas.setPointerCapture?.(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});lastPoint={x:e.clientX,y:e.clientY};downPoint={x:e.clientX,y:e.clientY};if(pointers.size===1){dragged=false;multiTouchGesture=false}if(pointers.size===2){const p=[...pointers.values()];pinchDist=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);lastPinchCenter={x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2};multiTouchGesture=true;dragged=true}});
 canvas.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;if(isNavigationLocked()){if(downPoint&&Math.abs(e.clientX-downPoint.x)+Math.abs(e.clientY-downPoint.y)>7)dragged=true;return}const p=pointers.get(e.pointerId),dx=e.clientX-p.x,dy=e.clientY-p.y;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(downPoint&&Math.abs(e.clientX-downPoint.x)+Math.abs(e.clientY-downPoint.y)>7)dragged=true;if(pointers.size===2){const arr=[...pointers.values()],d=Math.hypot(arr[0].x-arr[1].x,arr[0].y-arr[1].y),rect=canvas.getBoundingClientRect(),center={x:(arr[0].x+arr[1].x)/2,y:(arr[0].y+arr[1].y)/2};multiTouchGesture=true;if(lastPinchCenter)panScreen(center.x-lastPinchCenter.x,center.y-lastPinchCenter.y);if(pinchDist>0&&d>0)zoomAt(center.x-rect.left,center.y-rect.top,d/pinchDist);else drawScene();pinchDist=d;lastPinchCenter=center}else if(pointers.size===1&&!multiTouchGesture){camera.yaw-=dx*.007;camera.pitch=Math.min(1.35,Math.max(.12,camera.pitch+dy*.005));drawScene()}});
 canvas.addEventListener('pointerup',e=>{const rect=canvas.getBoundingClientRect();if(pointers.size===1&&!dragged&&!multiTouchGesture){const hit=hitSegment(e.clientX-rect.left,e.clientY-rect.top,e.pointerType==='touch');if(hit)onSelect(hit.id,hit.subsegmentId,hit.kind||null);else onBackgroundClick()}pointers.delete(e.pointerId);if(pointers.size<2){pinchDist=0;lastPinchCenter=null}if(!pointers.size){multiTouchGesture=false;downPoint=null}});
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
