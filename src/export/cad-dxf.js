(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.exporters ??= {};
    root.GasPlan3D.exporters.cad = api;
  }
})(globalThis, function () {
  'use strict';
  const ISO_W=1684, ISO_H=1191;
 // Exportación DXF AutoCAD R12 (AC1009), A2 en espacio modelo, unidades reales de papel en mm.
 // Sin dependencias externas: conversión de primitivas vectoriales del propio plano SVG.
 // Los elementos CAD generados NO son una captura de pantalla: se editan por separado.
 const CAD_LAYERS={
  MARCO_A2:7,RED_PLANTA:4,PLANTA:8,SIMBOLOGIA:7,RED_ISOMETRICA:3,
  VALVULAS:2,FITTINGS:5,ACCESORIOS:5,CILINDROS:2,ARTEFACTOS:6,ROTULOS_TRAMOS:4,ANOTACIONES:7,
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
  if(x>=898&&x<=1262&&y<=536)return 'SIMBOLOGIA';
  if(x>=1270&&y<=536)return 'CUADRO_TRAMOS';
  if(x<890&&y<=536)return k==='text'?'ROTULOS_TRAMOS':'RED_ISOMETRICA';
  if(x<=1262&&y>=546&&y<=896)return 'PLANTA';
  if(x>=1270&&y>=546&&y<=896)return 'NOTAS';
  if(x<=496&&y>=905)return 'VENTILACION';
  if(x>=856&&x<1086&&y>=905)return 'POTENCIA';
  if(x>=1086&&x<1412&&y>=905)return 'CAJETIN';
  if(x>=1412&&y>=905)return 'UBICACION';
  return 'ANOTACIONES';
 }
 function svgA2ToDxf(svgs, options={}){
   const parseSvg=options.parseSvg||((svg)=>new DOMParser().parseFromString(svg,'image/svg+xml'));
  // DXF AutoCAD R12/AC1009: perfiles de entidad tradicionales, sin códigos de subclase.
  // Espacio modelo con viewport *ACTIVE precargado para que el plano A2 no aparezca fuera de pantalla.
  // Compatible con CAD moderno y lectores de DXF que no admiten cabeceras R2007 parciales.
  const pages=(Array.isArray(svgs)?svgs:[svgs]).map(svg=>parseSvg(svg));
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
     const height=cadFmt(Math.max(1,(Number(el.getAttribute('font-size'))||12)*420/ISO_H*.9));
     const anch=el.getAttribute('text-anchor'),justify=anch==='middle'?1:anch==='end'?2:0;
     const spans=Array.from(el.children||[]).filter(child=>child.localName==='tspan');let lineY=v('y');
     const lines=spans.length?spans.map(child=>{
      const ownY=child.getAttribute('y'),dy=Number(child.getAttribute('dy')||0);lineY=ownY==null?lineY+dy:Number(ownY);
      return {text:child.textContent||'',x:Number(child.getAttribute('x')??v('x')),y:lineY};
     }):[{text:str,x:v('x'),y:v('y')}];
     const baseX=v('x'),baseY=v('y'),rotation=-v('data-cad-angle')*Math.PI/180;
     for(const lineText of lines){if(!lineText.text.trim())continue;
      const dx=lineText.x-baseX,dy=lineText.y-baseY,svgX=baseX+Math.cos(rotation)*dx-Math.sin(rotation)*dy,svgY=baseY+Math.sin(rotation)*dx+Math.cos(rotation)*dy,[x,y]=point(svgX,svgY);
      w(0,'TEXT',8,layer,10,x,20,y,30,0,40,height,1,cadText(lineText.text),7,'STANDARD',50,cadFmt(v('data-cad-angle')));
      if(justify)w(72,justify,11,x,21,y,31,0);
      count++;
     }
    }
   }
  }
  w(0,'ENDSEC',0,'EOF');
  if(count<100)throw Error('La red no produjo un plano CAD válido; exportación cancelada');
  const content=lines.join('');
  if(content.length<10000||!content.endsWith('0\r\nEOF\r\n'))throw Error('Archivo DXF incompleto');
  return content;
 }

 // DXF AutoCAD 2000: todas las anotaciones se exportan como entidades MTEXT reales,
 // SIN geometría de contorno, SIN objetos INSERT/bloque, con fuente Arial.
 // Encabezado estándar generado con ezdxf; la aplicación sigue funcionando 100% sin conexión.
 const AUTOCAD_TEXT_DXF_HEADER="  0\nSECTION\n  2\nHEADER\n  9\n$ACADVER\n  1\nAC1015\n  9\n$ACADMAINTVER\n 70\n6\n  9\n$DWGCODEPAGE\n  3\nANSI_1252\n  9\n$INSBASE\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$EXTMIN\n 10\n1e+20\n 20\n1e+20\n 30\n1e+20\n  9\n$EXTMAX\n 10\n-1e+20\n 20\n-1e+20\n 30\n-1e+20\n  9\n$LIMMIN\n 10\n0.0\n 20\n0.0\n  9\n$LIMMAX\n 10\n594.0\n 20\n420.0\n  9\n$ORTHOMODE\n 70\n0\n  9\n$REGENMODE\n 70\n1\n  9\n$FILLMODE\n 70\n1\n  9\n$QTEXTMODE\n 70\n0\n  9\n$MIRRTEXT\n 70\n1\n  9\n$LTSCALE\n 40\n1.0\n  9\n$ATTMODE\n 70\n1\n  9\n$TEXTSIZE\n 40\n2.5\n  9\n$TRACEWID\n 40\n1.0\n  9\n$TEXTSTYLE\n  7\nStandard\n  9\n$CLAYER\n  8\n0\n  9\n$CELTYPE\n  6\nByLayer\n  9\n$CECOLOR\n 62\n256\n  9\n$CELTSCALE\n 40\n1.0\n  9\n$DISPSILH\n 70\n0\n  9\n$DIMSCALE\n 40\n1.0\n  9\n$DIMASZ\n 40\n2.5\n  9\n$DIMEXO\n 40\n0.625\n  9\n$DIMDLI\n 40\n3.75\n  9\n$DIMRND\n 40\n0.0\n  9\n$DIMDLE\n 40\n0.0\n  9\n$DIMEXE\n 40\n1.25\n  9\n$DIMTP\n 40\n0.0\n  9\n$DIMTM\n 40\n0.0\n  9\n$DIMTXT\n 40\n2.5\n  9\n$DIMCEN\n 40\n2.5\n  9\n$DIMTSZ\n 40\n0.0\n  9\n$DIMTOL\n 70\n0\n  9\n$DIMLIM\n 70\n0\n  9\n$DIMTIH\n 70\n0\n  9\n$DIMTOH\n 70\n0\n  9\n$DIMSE1\n 70\n0\n  9\n$DIMSE2\n 70\n0\n  9\n$DIMTAD\n 70\n1\n  9\n$DIMZIN\n 70\n8\n  9\n$DIMBLK\n  1\n\n  9\n$DIMASO\n 70\n1\n  9\n$DIMSHO\n 70\n1\n  9\n$DIMPOST\n  1\n\n  9\n$DIMAPOST\n  1\n\n  9\n$DIMALT\n 70\n0\n  9\n$DIMALTD\n 70\n3\n  9\n$DIMALTF\n 40\n0.03937007874\n  9\n$DIMLFAC\n 40\n1.0\n  9\n$DIMTOFL\n 70\n1\n  9\n$DIMTVP\n 40\n0.0\n  9\n$DIMTIX\n 70\n0\n  9\n$DIMSOXD\n 70\n0\n  9\n$DIMSAH\n 70\n0\n  9\n$DIMBLK1\n  1\n\n  9\n$DIMBLK2\n  1\n\n  9\n$DIMSTYLE\n  2\nISO-25\n  9\n$DIMCLRD\n 70\n0\n  9\n$DIMCLRE\n 70\n0\n  9\n$DIMCLRT\n 70\n0\n  9\n$DIMTFAC\n 40\n1.0\n  9\n$DIMGAP\n 40\n0.625\n  9\n$DIMJUST\n 70\n0\n  9\n$DIMSD1\n 70\n0\n  9\n$DIMSD2\n 70\n0\n  9\n$DIMTOLJ\n 70\n0\n  9\n$DIMTZIN\n 70\n8\n  9\n$DIMALTZ\n 70\n0\n  9\n$DIMALTTZ\n 70\n0\n  9\n$DIMUPT\n 70\n0\n  9\n$DIMDEC\n 70\n2\n  9\n$DIMTDEC\n 70\n2\n  9\n$DIMALTU\n 70\n2\n  9\n$DIMALTTD\n 70\n3\n  9\n$DIMTXSTY\n  7\nStandard\n  9\n$DIMAUNIT\n 70\n0\n  9\n$DIMADEC\n 70\n0\n  9\n$DIMALTRND\n 40\n0.0\n  9\n$DIMAZIN\n 70\n0\n  9\n$DIMDSEP\n 70\n44\n  9\n$DIMATFIT\n 70\n3\n  9\n$DIMFRAC\n 70\n0\n  9\n$DIMLDRBLK\n  1\n\n  9\n$DIMLUNIT\n 70\n2\n  9\n$DIMLWD\n 70\n-2\n  9\n$DIMLWE\n 70\n-2\n  9\n$DIMTMOVE\n 70\n0\n  9\n$LUNITS\n 70\n2\n  9\n$LUPREC\n 70\n3\n  9\n$SKETCHINC\n 40\n1.0\n  9\n$FILLETRAD\n 40\n10.0\n  9\n$AUNITS\n 70\n0\n  9\n$AUPREC\n 70\n2\n  9\n$MENU\n  1\n.\n  9\n$ELEVATION\n 40\n0.0\n  9\n$PELEVATION\n 40\n0.0\n  9\n$THICKNESS\n 40\n0.0\n  9\n$LIMCHECK\n 70\n0\n  9\n$CHAMFERA\n 40\n0.0\n  9\n$CHAMFERB\n 40\n0.0\n  9\n$CHAMFERC\n 40\n0.0\n  9\n$CHAMFERD\n 40\n0.0\n  9\n$SKPOLY\n 70\n0\n  9\n$TDCREATE\n 40\n2461336.901261574\n  9\n$TDUCREATE\n 40\n2458532.153996898\n  9\n$TDUPDATE\n 40\n2461336.901261574\n  9\n$TDUUPDATE\n 40\n2458532.1544311\n  9\n$TDINDWG\n 40\n0.0\n  9\n$TDUSRTIMER\n 40\n0.0\n  9\n$USRTIMER\n 70\n1\n  9\n$ANGBASE\n 50\n0.0\n  9\n$ANGDIR\n 70\n0\n  9\n$PDMODE\n 70\n0\n  9\n$PDSIZE\n 40\n0.0\n  9\n$PLINEWID\n 40\n0.0\n  9\n$SPLFRAME\n 70\n0\n  9\n$SPLINETYPE\n 70\n6\n  9\n$SPLINESEGS\n 70\n8\n  9\n$HANDSEED\n  5\n43\n  9\n$SURFTAB1\n 70\n6\n  9\n$SURFTAB2\n 70\n6\n  9\n$SURFTYPE\n 70\n6\n  9\n$SURFU\n 70\n6\n  9\n$SURFV\n 70\n6\n  9\n$UCSBASE\n  2\n\n  9\n$UCSNAME\n  2\n\n  9\n$UCSORG\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSXDIR\n 10\n1.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSYDIR\n 10\n0.0\n 20\n1.0\n 30\n0.0\n  9\n$UCSORTHOREF\n  2\n\n  9\n$UCSORTHOVIEW\n 70\n0\n  9\n$UCSORGTOP\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGBOTTOM\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGLEFT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGRIGHT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGFRONT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGBACK\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSBASE\n  2\n\n  9\n$PUCSNAME\n  2\n\n  9\n$PUCSORG\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSXDIR\n 10\n1.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSYDIR\n 10\n0.0\n 20\n1.0\n 30\n0.0\n  9\n$PUCSORTHOREF\n  2\n\n  9\n$PUCSORTHOVIEW\n 70\n0\n  9\n$PUCSORGTOP\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGBOTTOM\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGLEFT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGRIGHT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGFRONT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGBACK\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$USERI1\n 70\n0\n  9\n$USERI2\n 70\n0\n  9\n$USERI3\n 70\n0\n  9\n$USERI4\n 70\n0\n  9\n$USERI5\n 70\n0\n  9\n$USERR1\n 40\n0.0\n  9\n$USERR2\n 40\n0.0\n  9\n$USERR3\n 40\n0.0\n  9\n$USERR4\n 40\n0.0\n  9\n$USERR5\n 40\n0.0\n  9\n$WORLDVIEW\n 70\n1\n  9\n$SHADEDGE\n 70\n3\n  9\n$SHADEDIF\n 70\n70\n  9\n$TILEMODE\n 70\n1\n  9\n$MAXACTVP\n 70\n64\n  9\n$PINSBASE\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PLIMCHECK\n 70\n0\n  9\n$PEXTMIN\n 10\n1e+20\n 20\n1e+20\n 30\n1e+20\n  9\n$PEXTMAX\n 10\n-1e+20\n 20\n-1e+20\n 30\n-1e+20\n  9\n$PLIMMIN\n 10\n0.0\n 20\n0.0\n  9\n$PLIMMAX\n 10\n594.0\n 20\n420.0\n  9\n$UNITMODE\n 70\n0\n  9\n$VISRETAIN\n 70\n1\n  9\n$PLINEGEN\n 70\n0\n  9\n$PSLTSCALE\n 70\n1\n  9\n$TREEDEPTH\n 70\n3020\n  9\n$CMLSTYLE\n  2\nStandard\n  9\n$CMLJUST\n 70\n0\n  9\n$CMLSCALE\n 40\n20.0\n  9\n$PROXYGRAPHICS\n 70\n1\n  9\n$MEASUREMENT\n 70\n1\n  9\n$CELWEIGHT\n370\n-1\n  9\n$ENDCAPS\n280\n0\n  9\n$JOINSTYLE\n280\n0\n  9\n$LWDISPLAY\n290\n0\n  9\n$INSUNITS\n 70\n4\n  9\n$HYPERLINKBASE\n  1\n\n  9\n$STYLESHEET\n  1\n\n  9\n$XEDIT\n290\n1\n  9\n$CEPSNTYPE\n380\n0\n  9\n$PSTYLEMODE\n290\n1\n  9\n$FINGERPRINTGUID\n  2\n{DB2DFDF1-E46D-4238-A13C-1108FF4A8FEE}\n  9\n$VERSIONGUID\n  2\n{49766D8A-1582-48AE-A71D-B67D29BCEC85}\n  9\n$EXTNAMES\n290\n1\n  9\n$PSVPSCALE\n 40\n0.0\n  9\n$OLESTARTUP\n290\n0\n  0\nENDSEC\n  0\nSECTION\n  2\nCLASSES\n  0\nCLASS\n  1\nACDBDICTIONARYWDFLT\n  2\nAcDbDictionaryWithDefault\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nSUN\n  2\nAcDbSun\n  3\nSCENEOE\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nVISUALSTYLE\n  2\nAcDbVisualStyle\n  3\nObjectDBX Classes\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nMATERIAL\n  2\nAcDbMaterial\n  3\nObjectDBX Classes\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nSCALE\n  2\nAcDbScale\n  3\nObjectDBX Classes\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nTABLESTYLE\n  2\nAcDbTableStyle\n  3\nObjectDBX Classes\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nMLEADERSTYLE\n  2\nAcDbMLeaderStyle\n  3\nACDB_MLEADERSTYLE_CLASS\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nDICTIONARYVAR\n  2\nAcDbDictionaryVar\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nCELLSTYLEMAP\n  2\nAcDbCellStyleMap\n  3\nObjectDBX Classes\n 90\n1152\n280\n0\n281\n0\n  0\nCLASS\n  1\nMENTALRAYRENDERSETTINGS\n  2\nAcDbMentalRayRenderSettings\n  3\nSCENEOE\n 90\n1024\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBDETAILVIEWSTYLE\n  2\nAcDbDetailViewStyle\n  3\nObjectDBX Classes\n 90\n1025\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBSECTIONVIEWSTYLE\n  2\nAcDbSectionViewStyle\n  3\nObjectDBX Classes\n 90\n1025\n280\n0\n281\n0\n  0\nCLASS\n  1\nRASTERVARIABLES\n  2\nAcDbRasterVariables\n  3\nISM\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBPLACEHOLDER\n  2\nAcDbPlaceHolder\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nLAYOUT\n  2\nAcDbLayout\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nENDSEC\n  0\nSECTION\n  2\nTABLES\n  0\nTABLE\n  2\nVPORT\n  5\n8\n330\n0\n100\nAcDbSymbolTable\n 70\n1\n  0\nVPORT\n  5\n23\n330\n8\n100\nAcDbSymbolTableRecord\n100\nAcDbViewportTableRecord\n  2\n*Active\n 70\n0\n 10\n0.0\n 20\n0.0\n 11\n1.0\n 21\n1.0\n 12\n297.0\n 22\n210.0\n 13\n0.0\n 23\n0.0\n 14\n0.5\n 24\n0.5\n 15\n0.5\n 25\n0.5\n 16\n0.0\n 26\n0.0\n 36\n1.0\n 17\n0.0\n 27\n0.0\n 37\n0.0\n 40\n480.0\n 41\n1.34\n 42\n50.0\n 43\n0.0\n 44\n0.0\n 50\n0.0\n 51\n0.0\n 71\n0\n 72\n1000\n 73\n1\n 74\n3\n 75\n0\n 76\n0\n 77\n0\n 78\n0\n281\n0\n 65\n0\n146\n0.0\n  0\nENDTAB\n  0\nTABLE\n  2\nLTYPE\n  5\n2\n330\n0\n100\nAcDbSymbolTable\n 70\n3\n  0\nLTYPE\n  5\n24\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nByBlock\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nLTYPE\n  5\n25\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nByLayer\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nLTYPE\n  5\n26\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nContinuous\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nENDTAB\n  0\nTABLE\n  2\nLAYER\n  5\n1\n330\n0\n100\nAcDbSymbolTable\n 70\n20\n  0\nLAYER\n  5\n27\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\n0\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n28\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nDefpoints\n 70\n0\n 62\n7\n  6\nContinuous\n290\n0\n370\n-3\n390\n13\n  0\nLAYER\n  5\n30\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nMARCO_A2\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n31\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nRED_PLANTA\n 70\n0\n 62\n4\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n32\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nPLANTA\n 70\n0\n 62\n8\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n33\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nSIMBOLOGIA\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n34\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nRED_ISOMETRICA\n 70\n0\n 62\n3\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n35\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nVALVULAS\n 70\n0\n 62\n2\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n36\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nFITTINGS\n 70\n0\n 62\n5\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n37\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nARTEFACTOS\n 70\n0\n 62\n6\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n38\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nROTULOS_TRAMOS\n 70\n0\n 62\n4\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n39\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nANOTACIONES\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3A\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nVENTILACION\n 70\n0\n 62\n5\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3B\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nNOTAS\n 70\n0\n 62\n8\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3C\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nCUADRO_TRAMOS\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3D\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nPOTENCIA\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3E\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nCAJETIN\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n3F\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nUBICACION\n 70\n0\n 62\n8\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n43\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nACCESORIOS\n 70\n0\n 62\n5\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n44\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nCILINDROS\n 70\n0\n 62\n2\n  6\nContinuous\n370\n-3\n390\n13\n  0\nENDTAB\n  0\nTABLE\n  2\nSTYLE\n  5\n5\n330\n0\n100\nAcDbSymbolTable\n 70\n2\n  0\nSTYLE\n  5\n29\n330\n5\n100\nAcDbSymbolTableRecord\n100\nAcDbTextStyleTableRecord\n  2\nStandard\n 70\n0\n 40\n0.0\n 41\n1.0\n 50\n0.0\n 71\n0\n 42\n2.5\n  3\ntxt\n  4\n\n  0\nSTYLE\n  5\n2F\n330\n5\n100\nAcDbSymbolTableRecord\n100\nAcDbTextStyleTableRecord\n  2\nGASPLAN\n 70\n0\n 40\n0.0\n 41\n1.0\n 50\n0.0\n 71\n0\n 42\n2.5\n  3\narial.ttf\n  4\n\n  0\nENDTAB\n  0\nTABLE\n  2\nVIEW\n  5\n7\n330\n0\n100\nAcDbSymbolTable\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nUCS\n  5\n6\n330\n0\n100\nAcDbSymbolTable\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nAPPID\n  5\n3\n330\n0\n100\nAcDbSymbolTable\n 70\n3\n  0\nAPPID\n  5\n2A\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nACAD\n 70\n0\n  0\nAPPID\n  5\n40\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nHATCHBACKGROUNDCOLOR\n 70\n0\n  0\nAPPID\n  5\n41\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nEZDXF\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nDIMSTYLE\n  5\n4\n330\n0\n100\nAcDbSymbolTable\n 70\n1\n100\nAcDbDimStyleTable\n  0\nDIMSTYLE\n105\n2B\n330\n4\n100\nAcDbSymbolTableRecord\n100\nAcDbDimStyleTableRecord\n  2\nStandard\n 70\n0\n  3\n\n  4\n\n 40\n1.0\n 41\n2.5\n 42\n0.625\n 43\n3.75\n 44\n1.25\n 45\n0.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n140\n2.5\n141\n2.5\n142\n0.0\n143\n0.03937007874\n144\n1.0\n145\n0.0\n146\n1.0\n147\n0.625\n148\n0.0\n 71\n0\n 72\n0\n 73\n0\n 74\n0\n 75\n0\n 76\n0\n 77\n1\n 78\n8\n 79\n3\n170\n0\n171\n3\n172\n1\n173\n0\n174\n0\n175\n0\n176\n0\n177\n0\n178\n0\n179\n2\n271\n2\n272\n2\n273\n2\n274\n3\n275\n0\n276\n0\n277\n2\n278\n44\n279\n0\n280\n0\n281\n0\n282\n0\n283\n0\n284\n8\n285\n0\n286\n0\n288\n0\n289\n3\n371\n-2\n372\n-2\n  0\nENDTAB\n  0\nTABLE\n  2\nBLOCK_RECORD\n  5\n9\n330\n0\n100\nAcDbSymbolTable\n 70\n2\n  0\nBLOCK_RECORD\n  5\n17\n330\n9\n100\nAcDbSymbolTableRecord\n100\nAcDbBlockTableRecord\n  2\n*Model_Space\n340\n1A\n  0\nBLOCK_RECORD\n  5\n1B\n330\n9\n100\nAcDbSymbolTableRecord\n100\nAcDbBlockTableRecord\n  2\n*Paper_Space\n340\n1E\n  0\nENDTAB\n  0\nENDSEC\n  0\nSECTION\n  2\nBLOCKS\n  0\nBLOCK\n  5\n18\n330\n17\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockBegin\n  2\n*Model_Space\n 70\n0\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  3\n*Model_Space\n  1\n\n  0\nENDBLK\n  5\n19\n330\n17\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockEnd\n  0\nBLOCK\n  5\n1C\n330\n1B\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockBegin\n  2\n*Paper_Space\n 70\n0\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  3\n*Paper_Space\n  1\n\n  0\nENDBLK\n  5\n1D\n330\n1B\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockEnd\n  0\nENDSEC\n";
 const AUTOCAD_TEXT_DXF_TRAILER="  0\nSECTION\n  2\nOBJECTS\n  0\nDICTIONARY\n  5\nA\n330\n0\n100\nAcDbDictionary\n281\n1\n  3\nACAD_COLOR\n350\nB\n  3\nACAD_GROUP\n350\nC\n  3\nACAD_LAYOUT\n350\nD\n  3\nACAD_MATERIAL\n350\nE\n  3\nACAD_MLEADERSTYLE\n350\nF\n  3\nACAD_MLINESTYLE\n350\n10\n  3\nACAD_PLOTSETTINGS\n350\n11\n  3\nACAD_PLOTSTYLENAME\n350\n12\n  3\nACAD_SCALELIST\n350\n14\n  3\nACAD_TABLESTYLE\n350\n15\n  3\nACAD_VISUALSTYLE\n350\n16\n  3\nEZDXF_META\n350\n2D\n  0\nDICTIONARY\n  5\nB\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\nC\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\nD\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nModel\n350\n1A\n  3\nLayout1\n350\n1E\n  0\nDICTIONARY\n  5\nE\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nByBlock\n350\n1F\n  3\nByLayer\n350\n20\n  3\nGlobal\n350\n21\n  0\nDICTIONARY\n  5\nF\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nStandard\n350\n2C\n  0\nDICTIONARY\n  5\n10\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nStandard\n350\n22\n  0\nDICTIONARY\n  5\n11\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nACDBDICTIONARYWDFLT\n  5\n12\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nNormal\n350\n13\n100\nAcDbDictionaryWithDefault\n340\n13\n  0\nACDBPLACEHOLDER\n  5\n13\n330\n12\n  0\nDICTIONARY\n  5\n14\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\n15\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\n16\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nLAYOUT\n  5\n1A\n330\nD\n100\nAcDbPlotSettings\n  1\n\n  4\nA2\n  6\n\n 40\n7.5\n 41\n20.0\n 42\n7.5\n 43\n20.0\n 44\n594.0\n 45\n420.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n 49\n0.0\n140\n0.0\n141\n0.0\n142\n1.0\n143\n1.0\n 70\n1024\n 72\n1\n 73\n0\n 74\n5\n  7\n\n 75\n16\n 76\n0\n 77\n2\n 78\n300\n147\n1.0\n148\n0.0\n149\n0.0\n100\nAcDbLayout\n  1\nModel\n 70\n1\n 71\n0\n 10\n0.0\n 20\n0.0\n 11\n594.0\n 21\n420.0\n 12\n0.0\n 22\n0.0\n 32\n0.0\n 14\n1e+20\n 24\n1e+20\n 34\n1e+20\n 15\n-1e+20\n 25\n-1e+20\n 35\n-1e+20\n146\n0.0\n 13\n0.0\n 23\n0.0\n 33\n0.0\n 16\n1.0\n 26\n0.0\n 36\n0.0\n 17\n0.0\n 27\n1.0\n 37\n0.0\n 76\n1\n330\n17\n  0\nLAYOUT\n  5\n1E\n330\nD\n100\nAcDbPlotSettings\n  1\n\n  4\nA2\n  6\n\n 40\n7.5\n 41\n20.0\n 42\n7.5\n 43\n20.0\n 44\n594.0\n 45\n420.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n 49\n0.0\n140\n0.0\n141\n0.0\n142\n1.0\n143\n1.0\n 70\n0\n 72\n1\n 73\n0\n 74\n5\n  7\n\n 75\n16\n 76\n0\n 77\n2\n 78\n300\n147\n1.0\n148\n0.0\n149\n0.0\n100\nAcDbLayout\n  1\nLayout1\n 70\n1\n 71\n1\n 10\n0.0\n 20\n0.0\n 11\n594.0\n 21\n420.0\n 12\n0.0\n 22\n0.0\n 32\n0.0\n 14\n1e+20\n 24\n1e+20\n 34\n1e+20\n 15\n-1e+20\n 25\n-1e+20\n 35\n-1e+20\n146\n0.0\n 13\n0.0\n 23\n0.0\n 33\n0.0\n 16\n1.0\n 26\n0.0\n 36\n0.0\n 17\n0.0\n 27\n1.0\n 37\n0.0\n 76\n1\n330\n1B\n  0\nMATERIAL\n  5\n1F\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nByBlock\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMATERIAL\n  5\n20\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nByLayer\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMATERIAL\n  5\n21\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nGlobal\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMLINESTYLE\n  5\n22\n102\n{ACAD_REACTORS\n330\n10\n102\n}\n330\n10\n100\nAcDbMlineStyle\n  2\nStandard\n 70\n0\n  3\n\n 62\n256\n 51\n90.0\n 52\n90.0\n 71\n2\n 49\n0.5\n 62\n256\n  6\nBYLAYER\n 49\n-0.5\n 62\n256\n  6\nBYLAYER\n  0\nMLEADERSTYLE\n  5\n2C\n102\n{ACAD_REACTORS\n330\nF\n102\n}\n330\nF\n100\nAcDbMLeaderStyle\n179\n2\n170\n2\n171\n1\n172\n0\n 90\n2\n 40\n0.0\n 41\n0.0\n173\n1\n 91\n-1056964608\n 92\n-2\n290\n1\n 42\n2.0\n291\n1\n 43\n8.0\n  3\nStandard\n 44\n4.0\n300\n\n342\n29\n174\n1\n175\n1\n176\n0\n178\n1\n 93\n-1056964608\n 45\n4.0\n292\n0\n297\n0\n 46\n4.0\n 94\n-1056964608\n 47\n1.0\n 49\n1.0\n140\n1.0\n294\n1\n141\n0.0\n177\n0\n142\n1.0\n295\n0\n296\n0\n143\n3.75\n271\n0\n272\n9\n273\n9\n  0\nDICTIONARY\n  5\n2D\n330\nA\n100\nAcDbDictionary\n280\n1\n281\n1\n  3\nCREATED_BY_EZDXF\n350\n2E\n  3\nWRITTEN_BY_EZDXF\n350\n42\n  0\nDICTIONARYVAR\n  5\n2E\n330\n2D\n100\nDictionaryVariables\n280\n0\n  1\n1.4.4 @ 2026-10-22T21:37:49.982914+00:00\n  0\nDICTIONARYVAR\n  5\n42\n330\n2D\n100\nDictionaryVariables\n280\n0\n  1\n1.4.4 @ 2026-10-22T21:37:49.984583+00:00\n  0\nENDSEC\n  0\nEOF\n";
 function svgA2ToEditableTextDxf(svgs, options={}){
  // Reciclamos las mismas coordenadas y geometría de la exportación compatible R12.
  // Solo cambia la clasificación CAD de los textos: MTEXT nativo + fuente Arial.
  const pageList=Array.isArray(svgs)?svgs:[svgs],pageCount=pageList.length,extentX=594+(pageCount-1)*610;
  const oldDxf=svgA2ToDxf(pageList,options);
  const parseSvg=options.parseSvg||((svg)=>new DOMParser().parseFromString(svg,'image/svg+xml'));
  const multilineByFirstLine=new Map();
  for(const svg of pageList){
   const doc=parseSvg(svg);
   for(const el of doc.documentElement.querySelectorAll('text')){
    const spans=Array.from(el.children||[]).filter(child=>child.localName==='tspan');
    if(spans.length>1)multilineByFirstLine.set(cadText(spans[0].textContent),spans.map(child=>cadText(child.textContent)));
   }
  }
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
  const multilineContinuation=new Set();
  for(let i=1;i<records.length;i++){
   const previous=records[i-1],current=records[i],lines=previous.type==='TEXT'?multilineByFirstLine.get(previous.attrs['1']):null;
   if(current.type==='TEXT'&&lines?.includes(current.attrs['1'])&&current.attrs['8']===previous.attrs['8']&&current.attrs['50']===previous.attrs['50'])multilineContinuation.add(i);
  }
  let entityCount=0,mtCount=0;
  for(const [recordIndex,record] of records.entries()){
   const a=record.attrs,t=record.type;
   if(t==='LINE'){
    addBase('LINE',a,'AcDbLine');
    for(const key of ['10','20','30','11','21','31'])add(key,a[key]??'0');
   }else if(t==='CIRCLE'){
    addBase('CIRCLE',a,'AcDbCircle');
    for(const key of ['10','20','30','40'])add(key,a[key]??'0');
   }else if(t==='TEXT'){
    if(multilineContinuation.has(recordIndex))continue;
    addBase('MTEXT',a,'AcDbMText');
    // AutoCAD clasifica este elemento como "Texto de líneas múltiples" (no como bloque).
    const just=Number(a['72']||0);
    const x=(just&&a['11'])?a['11']:(a['10']||'0');
    const y=(just&&a['21'])?a['21']:(a['20']||'0');
    add(10,x);add(20,y);add(30,0);add(40,a['40']||'2.5');
    add(41,300);add(71,just===1?8:just===2?9:7);
    add(72,1);add(7,'GASPLAN');
    // MTEXT conserva la orientación mediante su vector X en coordenadas CAD.
    const rotation=Number(a['50']||0)*Math.PI/180;
    add(11,Math.cos(rotation).toFixed(9));add(21,Math.sin(rotation).toFixed(9));add(31,0);
    const textValue=(multilineByFirstLine.get(String(a['1']||''))||[String(a['1']||'')]).join('\n');
    const content=textValue.replace(/\\/g,'\\\\').replace(/\{/g,'\\{').replace(/\}/g,'\\}').replace(/\r?\n/g,'\\P');
    add(1,content);mtCount++;
   }
  }
  if(entityCount<100||mtCount<30)throw Error('No se generaron suficientes entidades CAD');
  const nextHandle=(0xA000+entityCount+1).toString(16).toUpperCase();
  const header=AUTOCAD_TEXT_DXF_HEADER
   .replace('$EXTMIN\n 10\n1e+20\n 20\n1e+20\n 30\n1e+20','$EXTMIN\n 10\n0.0\n 20\n0.0\n 30\n0.0')
   .replace('$EXTMAX\n 10\n-1e+20\n 20\n-1e+20\n 30\n-1e+20',`$EXTMAX\n 10\n${cadFmt(extentX)}\n 20\n420.0\n 30\n0.0`)
   .replace('$LIMMAX\n 10\n594.0\n 20\n420.0',`$LIMMAX\n 10\n${cadFmt(extentX)}\n 20\n420.0`)
   .replace('$HANDSEED\n  5\n43',`$HANDSEED\n  5\n${nextHandle}`);
  // DXF 2000, bloques solamente de definición de espacios, sin referencias INSERT.
  const content=header+'  0\nSECTION\n  2\nENTITIES\n'+out.map((v,i)=>(i%2===0?String(v).padStart(3,' '):v)).join('\n')+'\n  0\nENDSEC\n'+AUTOCAD_TEXT_DXF_TRAILER;
  return {content:content.replace(/\r?\n/g,'\r\n'),textCount:mtCount,entityCount};
 }

  return {svgA2ToDxf,svgA2ToEditableTextDxf};
});
