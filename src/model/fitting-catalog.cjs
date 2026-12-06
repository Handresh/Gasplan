(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else {root.GasPlan3D??={};root.GasPlan3D.fittingCatalog=api}
})(globalThis,function(){
  'use strict';
  const teeTypes=[
    {id:'tee-3-8-3-8-3-8',label:'Tee So/So/So · 3/8" / 3/8" / 3/8"',ports:[9.525,9.525,9.525]},
    {id:'tee-3-8-1-2-3-8',label:'Tee So/So/So · 3/8" / 1/2" / 3/8"',ports:[9.525,12.7,9.525]},
    {id:'tee-1-2-1-2-1-2',label:'Tee So/So/So · 1/2" / 1/2" / 1/2"',ports:[12.7,12.7,12.7]},
    {id:'tee-1-2-3-8-1-2',label:'Tee So/So/So · 1/2" / 3/8" / 1/2"',ports:[12.7,9.525,12.7]},
    {id:'tee-3-4-3-4-3-4',label:'Tee So/So/So · 3/4" / 3/4" / 3/4"',ports:[19.05,19.05,19.05]},
    {id:'tee-3-4-1-2-3-4',label:'Tee So/So/So · 3/4" / 1/2" / 3/4"',ports:[19.05,12.7,19.05]},
    {id:'tee-3-4-3-8-3-4',label:'Tee So/So/So · 3/4" / 3/8" / 3/4"',ports:[19.05,9.525,19.05]},
    {id:'tee-1-1-1',label:'Tee So/So/So · 1" / 1" / 1"',ports:[25.4,25.4,25.4]},
    {id:'tee-1-3-4-1',label:'Tee So/So/So · 1" / 3/4" / 1"',ports:[25.4,19.05,25.4]},
    {id:'tee-1-1-2-1',label:'Tee So/So/So · 1" / 1/2" / 1"',ports:[25.4,12.7,25.4]},
    {id:'tee-2-2-2',label:'Tee So/So/So · 2" / 2" / 2"',ports:[50.8,50.8,50.8]},
    {id:'tee-2-1-2',label:'Tee So/So/So · 2" / 1" / 2"',ports:[50.8,25.4,50.8]},
    {id:'tee-3-3-3',label:'Tee So/So/So · 3" / 3" / 3"',ports:[76.2,76.2,76.2]},
    {id:'tee-3-2-3',label:'Tee So/So/So · 3" / 2" / 3"',ports:[76.2,50.8,76.2]}
  ];
  const sameSize=(a,b)=>Math.abs(Number(a)-Number(b))<=.001;
  const teeType=id=>teeTypes.find(item=>item.id===id)||null;
  const teeTypesForDiameter=diameter=>teeTypes.filter(item=>sameSize(item.ports[0],diameter));
  function inferTeeType(entryDiameter,branchDiameters=[]){
    const candidates=teeTypesForDiameter(entryDiameter);
    if(!candidates.length)return null;
    const entry=Number(entryDiameter);
    const diffBranch=(Array.isArray(branchDiameters)?branchDiameters:[]).map(Number).find(dia=>Number.isFinite(dia)&&!sameSize(dia,entry));
    if(diffBranch!=null){
      const match=candidates.find(item=>sameSize(item.ports[1],diffBranch));
      if(match)return match;
    }
    return candidates.find(item=>sameSize(item.ports[1],entry)&&sameSize(item.ports[2],entry))||candidates[0];
  }
  return {teeTypes,teeType,teeTypesForDiameter,inferTeeType};
});
