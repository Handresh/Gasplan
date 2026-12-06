(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.regulatorModel = api;
  }
})(globalThis, function (root) {
  'use strict';
  const modelUrl=typeof document==='undefined'?null:document.currentScript?.src;

  const componentTypes = {
    5120: {bytes:1,read:(view,offset)=>view.getInt8(offset),normalized:true},
    5121: {bytes:1,read:(view,offset)=>view.getUint8(offset),normalized:true},
    5122: {bytes:2,read:(view,offset)=>view.getInt16(offset,true),normalized:true},
    5123: {bytes:2,read:(view,offset)=>view.getUint16(offset,true),normalized:true},
    5125: {bytes:4,read:(view,offset)=>view.getUint32(offset,true),normalized:true},
    5126: {bytes:4,read:(view,offset)=>view.getFloat32(offset,true),normalized:false}
  };
  const componentCounts = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16};

  function readGlb(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const header = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if (bytes.byteLength < 20 || header.getUint32(0,true) !== 0x46546c67) throw new Error('El archivo no tiene una cabecera GLB válida.');
    if (header.getUint32(4,true) !== 2) throw new Error('El modelo GLB debe usar glTF 2.0.');
    if (header.getUint32(8,true) > bytes.byteLength) throw new Error('El archivo GLB está incompleto.');

    let offset=12,json=null,binary=null;
    while(offset+8<=bytes.byteLength){
      const length=header.getUint32(offset,true),type=header.getUint32(offset+4,true),start=offset+8,end=start+length;
      if(end>bytes.byteLength)throw new Error('El archivo GLB contiene un bloque incompleto.');
      if(type===0x4e4f534a)json=JSON.parse(new TextDecoder().decode(bytes.subarray(start,end)).trim());
      else if(type===0x004e4942)binary=bytes.subarray(start,end);
      offset=end;
    }
    if(!json||!binary)throw new Error('El archivo GLB no incluye geometría binaria.');
    const binaryView=new DataView(binary.buffer,binary.byteOffset,binary.byteLength);

    function accessor(index) {
      const item=json.accessors?.[index],view=item&&json.bufferViews?.[item.bufferView],type=item&&componentTypes[item.componentType],width=item&&componentCounts[item.type];
      if(!item||!view||!type||!width||item.sparse)throw new Error('El modelo contiene un acceso de geometría no compatible.');
      const stride=view.byteStride||type.bytes*width,base=(view.byteOffset||0)+(item.byteOffset||0),values=new Float32Array(item.count*width);
      for(let row=0;row<item.count;row++)for(let column=0;column<width;column++){
        let value=type.read(binaryView,base+row*stride+column*type.bytes);
        if(item.normalized&&type.normalized){
          if(item.componentType===5120)value=Math.max(value/127,-1);
          else if(item.componentType===5122)value=Math.max(value/32767,-1);
          else if(item.componentType===5121)value/=255;
          else if(item.componentType===5123)value/=65535;
          else if(item.componentType===5125)value/=4294967295;
        }
        values[row*width+column]=value;
      }
      return {values,width,count:item.count};
    }

    const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
    function multiply(a,b){
      const result=new Array(16).fill(0);
      for(let column=0;column<4;column++)for(let row=0;row<4;row++)for(let k=0;k<4;k++)result[column*4+row]+=a[k*4+row]*b[column*4+k];
      return result;
    }
    function localMatrix(node){
      if(node.matrix)return node.matrix;
      const [x,y,z,w]=node.rotation||[0,0,0,1],[sx,sy,sz]=node.scale||[1,1,1],[tx,ty,tz]=node.translation||[0,0,0];
      return [
        (1-2*y*y-2*z*z)*sx,(2*x*y+2*w*z)*sx,(2*x*z-2*w*y)*sx,0,
        (2*x*y-2*w*z)*sy,(1-2*x*x-2*z*z)*sy,(2*y*z+2*w*x)*sy,0,
        (2*x*z+2*w*y)*sz,(2*y*z-2*w*x)*sz,(1-2*x*x-2*y*y)*sz,0,
        tx,ty,tz,1
      ];
    }
    function transform(matrix,x,y,z){
      const w=matrix[3]*x+matrix[7]*y+matrix[11]*z+matrix[15]||1;
      return [(matrix[0]*x+matrix[4]*y+matrix[8]*z+matrix[12])/w,(matrix[1]*x+matrix[5]*y+matrix[9]*z+matrix[13])/w,(matrix[2]*x+matrix[6]*y+matrix[10]*z+matrix[14])/w];
    }

    const scene=json.scenes?.[json.scene||0],roots=scene?.nodes||json.nodes?.map((_,index)=>index).filter(index=>!json.nodes.some(node=>node.children?.includes(index)))||[];
    let triangleCount=0;
    function countTriangles(nodeIndex,visited=new Set()){
      if(visited.has(nodeIndex))return 0;visited.add(nodeIndex);
      const node=json.nodes[nodeIndex];if(!node)return 0;
      let count=(json.meshes?.[node.mesh]?.primitives||[]).reduce((sum,primitive)=>sum+(primitive.mode==null||primitive.mode===4?(primitive.indices==null?json.accessors[primitive.attributes.POSITION].count:json.accessors[primitive.indices].count)/3:0),0);
      for(const child of node.children||[])count+=countTriangles(child,visited);
      return count;
    }
    const visited=new Set();for(const nodeIndex of roots)triangleCount+=countTriangles(nodeIndex,visited);
    const positions=new Float32Array(triangleCount*9),colors=new Float32Array(triangleCount*9),minimum=[Infinity,Infinity,Infinity],maximum=[-Infinity,-Infinity,-Infinity];
    let triangle=0;
    function renderNode(nodeIndex,parentMatrix,visitedNodes=new Set()){
      if(visitedNodes.has(nodeIndex))return;visitedNodes.add(nodeIndex);
      const node=json.nodes[nodeIndex];if(!node)return;
      const world=multiply(parentMatrix,localMatrix(node));
      if(node.mesh!=null){
        for(const primitive of json.meshes[node.mesh]?.primitives||[]){
          if(primitive.mode!=null&&primitive.mode!==4)continue;
          const vertexData=accessor(primitive.attributes.POSITION),colorData=primitive.attributes.COLOR_0==null?null:accessor(primitive.attributes.COLOR_0),indexData=primitive.indices==null?null:accessor(primitive.indices),count=indexData?indexData.count:vertexData.count,material=json.materials?.[primitive.material]?.pbrMetallicRoughness?.baseColorFactor||[.72,.75,.77,1];
          for(let index=0;index+2<count;index+=3){
            for(let corner=0;corner<3;corner++){
              const vertex=indexData?indexData.values[index+corner]:index+corner,source=vertex*vertexData.width,x=vertexData.values[source],y=vertexData.values[source+1],z=vertexData.values[source+2],point=transform(world,x,y,z),positionOffset=triangle*9+corner*3;
              for(let axis=0;axis<3;axis++){positions[positionOffset+axis]=point[axis];minimum[axis]=Math.min(minimum[axis],point[axis]);maximum[axis]=Math.max(maximum[axis],point[axis]);}
              const colorOffset=triangle*9+corner*3,colorBase=colorData?vertex*colorData.width:0;
              if(colorData){for(let channel=0;channel<3;channel++){let value=colorData.values[colorBase+channel]??1;if(value>1)value/=255;colors[colorOffset+channel]=value;}}
              else {for(let channel=0;channel<3;channel++)colors[colorOffset+channel]=material[channel]??1;}
            }
            triangle++;
          }
        }
      }
      for(const child of node.children||[])renderNode(child,world,visitedNodes);
    }
    const renderedNodes=new Set();for(const nodeIndex of roots)renderNode(nodeIndex,identity,renderedNodes);
    if(!triangle)throw new Error('El GLB no contiene triángulos para mostrar.');
    return {positions:triangle===triangleCount?positions:positions.slice(0,triangle*9),colors:triangle===triangleCount?colors:colors.slice(0,triangle*9),triangleCount:triangle,bounds:{min:minimum,max:maximum}};
  }

  function decodeBase64(value){
    const binary=atob(value),bytes=new Uint8Array(binary.length);
    for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
    return bytes;
  }
  let pending=null;
  function load(){
    if(pending)return pending;
    const embedded=root.GasPlan3D?.regulatorGlbBase64;
    const assetUrl=modelUrl?new URL('../assets/regulador-45kg.glb',modelUrl).href:'./src/assets/regulador-45kg.glb';
    const bytes=embedded?Promise.resolve(decodeBase64(embedded)):fetch(assetUrl).then(response=>{if(!response.ok)throw new Error(`No se pudo cargar el modelo 3D del regulador (${response.status}).`);return response.arrayBuffer()});
    pending=bytes.then(readGlb).catch(error=>{pending=null;throw error;});
    return pending;
  }
  return {readGlb,load};
});
