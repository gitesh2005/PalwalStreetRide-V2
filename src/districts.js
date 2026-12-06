import { DISTRICTS, DISTRICT_ENABLED, FEATURES, RAILWAY, SAFETY_RULES, WORLD } from './config.js';
import { addRailwayProps, buildRailwayCellData, nearestOnRailway } from './railway.js';

const { areas, canal, flyover, school, street, surfaces, workshop }=DISTRICTS;
const byId=new Map(areas.map(area=>[area.id,area]));
const cream='#e8d9bd',iron='#474c49',asphalt='#565957',glass='#476469';
const shopSigns=['Gupta Kirana','Palwal Textiles','Tea and Snacks','Cycle Service','Fresh Produce','Grain Store'];

export function districtRoads(){
 const roads=[];
 const road=(id,start,end,width,surface,area=null,grade=null,curve=null)=>roads.push({id,start,end,width,surface,area,grade,curve,expanded:true});
 const northEnd=({id,at:[x,z]})=>{
  const length=FEATURES.trimDistrictRoadStubs?(id==='workshop'?workshop.northApproachLength:id==='fields'?0:street.span):street.span;
  return [x,z-length];
 };
 const junction=area=>{
  const [x,z]=area.at;
  if(area.props==='flyover')return [x,z-street.span];
  if(area.props==='canal'&&FEATURES.canalBridge)return [x,z+canal.southJunctionOffset];
  if(area.props==='canal'||area.props==='railway')return [x,z+street.sideSpan];
  return area.at;
 };
 for(const area of areas){
  if(area.legacy)continue;
  const mode=DISTRICT_ENABLED?.[area.id]??'full';
  if(mode===false)continue;
  const [x,z]=area.at,s=street.span;
  const grade=mode==='safe'?null:(area.props==='flyover'?[24,street.bridgeRamp,street.bridgeDeck,street.bridgeRamp,street.bridgeHeight]:
   area.props==='canal'?canal.grade:null);
  const end=area.props==='canal'&&FEATURES.canalBridge?junction(area):[x,z+s];
  road('district-'+area.id,northEnd(area),end,area.width,area.surface,area,grade);
  if(!['flyover','canal','railway'].includes(area.props)){
   road('district-'+area.id+'-cross',[x-street.sideSpan,z],[x+street.sideSpan,z],Math.min(area.width,8),area.surface);
   if(mode!=='safe'&&(area.props==='gardens'||area.props==='market')){
    road('district-'+area.id+'-shortcut',[x-street.sideSpan,z],[x,z+street.span*.68],5.5,area.surface);
    road('district-'+area.id+'-close',[x,z-54],[x+street.sideSpan*.79,z-54],5.2,area.surface);
   }
  }
 }
 for(const [idx,[from,to]] of DISTRICTS.links.entries()){
  if(DISTRICT_ENABLED?.[from]===false||DISTRICT_ENABLED?.[to]===false)continue;
  const a=byId.get(from),b=byId.get(to);
  const schoolNorth=FEATURES.schoolThroughRoad&&from==='temple'&&to==='school';
  const schoolSouth=FEATURES.schoolThroughRoad&&from==='school'&&to==='workshop';
  const workshopNorth=FEATURES.trimDistrictRoadStubs&&from==='school'&&to==='workshop';
  const southApproach=FEATURES.westFlyoverConnection&&from==='rail'&&to==='flyover';
  const start=schoolSouth?[a.at[0],a.at[1]+street.span]:junction(a);
  const end=schoolNorth||workshopNorth?northEnd(b):southApproach?[b.at[0],b.at[1]+street.span]:junction(b);
  const curve=schoolNorth?school.northApproachCurve:schoolSouth?(workshopNorth?workshop.schoolApproachCurve:school.southApproachCurve):southApproach?flyover.southApproachCurve:null;
  const canalLink=FEATURES.canalBridge&&(from==='canal'||to==='canal');
  const width=canalLink?canal.southLinkWidth:schoolNorth?b.width:schoolSouth?a.width:8;
  const slot=idx===DISTRICTS.links.length-1?2:idx%2;
  roads.push({id:'district-link-'+from+'-'+to,start,end,width,surface:'asphalt',area:null,grade:null,curve,expanded:true,layerSlot:slot});
 }
 for(const [id,to] of DISTRICTS.connections){
  if(DISTRICT_ENABLED?.[id]===false)continue;
  if(id==='rail'&&(!FEATURES.railwayColonyLink||!FEATURES.railway))continue;
  const area=byId.get(id);
  const canalNorth=id==='canal'&&FEATURES.canalBridge;
  const start=canalNorth||id==='rail'?northEnd(area):junction(area);
  const curve=id==='canal'?(canalNorth?canal.accessCurve:canal.legacyAccessCurve):null;
  road('district-access-'+id,start,to,id==='rail'?area.width:8,'asphalt',null,null,curve);
 }
 return FEATURES.trimDistrictRoadStubs?roads.filter(road=>!DISTRICTS.redundantRoads.includes(road.id)):roads;
}

export function teleportLocation(area){
 const approach=area.approach??(area.legacy?0:37);
 return {x:area.at[0],z:area.at[1]-approach,heading:Math.PI};
}

function randomForCell(cx,cz){
 let seed=(WORLD.seed^Math.imul(cx,73856093)^Math.imul(cz,19349663))>>>0;
 return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
}

export function makeDistrictCell(cx,cz,size,pieces,clearFootprint){
 const props=[],solids=[],random=randomForCell(cx,cz);
 const minX=(cx-.5)*size,maxX=minX+size,minZ=cz*size,maxZ=minZ+size;
 const owns=(x,z)=>x>=minX&&x<maxX&&z>=minZ&&z<maxZ;
 const pick=list=>list[Math.floor(random()*list.length)];
 const margin=FEATURES.glitchGuards?SAFETY_RULES.roadMargin:0;
 const safePlace=(x,z,w,d,ry=0)=>!FEATURES.glitchGuards||clearFootprint(x,z,w,d,ry,margin);
 let activeDistrict='outskirts';
 const part=(shape,color,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>{
  const item={shape,color,x,y,z,w,h,d,rx,ry,rz,id:`d:${cx},${cz}#${props.length}`,district:activeDistrict};
  props.push(item);return item;
 };
 const box=(...args)=>part('box',...args);
 const cylinder=(...args)=>part('cyl',...args);
 const solid=(color,x,y,z,w,h,d,angle=0)=>{
  box(color,x,y,z,w,h,d,0,angle);
  solids.push({x,z,w,d,angle,bottom:y-h/2,top:y+h/2});
 };
 const sign=(text,x,y,z,w,h,angle=0)=>{
  const p=box(cream,x,y,z,w,h,.025,0,angle);p.label=text;p.houseBoard=true;p.kind='sign';
 };
 function tree(x,z,palette='#6c864c',scale=1){
  const trunk=cylinder('#796044',x,1.5*scale,z,.32*scale,3*scale,.32*scale);trunk.groundBase=true;
  const canopy=part('leaf',palette,x,3.5*scale,z,3.9*scale,3.4*scale,3.6*scale);canopy.kind='tree';
 }
 function roadStrip(piece){
  const {a,b,road}=piece,dx=b.x-a.x,dz=b.z-a.z,dy=b.y-a.y,x=(a.x+b.x)/2,z=(a.z+b.z)/2;
  if(!road.expanded||!owns(x,z))return;
  const areaMatch=road.area||byId.get(road.id.split('-')[1]);
  const mode=areaMatch?(DISTRICT_ENABLED?.[areaMatch.id]??'full'):'full';
  if(mode===false)return;
  activeDistrict=areaMatch?.id||'link';
  const length=Math.hypot(dx,dz),height=(a.y+b.y)/2,angle=Math.atan2(dx,dz),pitch=-Math.atan2(dy,length);
  const ux=dz/length,uz=-dx/length,w=road.width,t=Math.hypot(length,dy);
  const curvedApproach=road.curve&&road.id.includes('-link-');
  const segOverlap=curvedApproach?w*Math.max(Math.abs(Math.tan(angle-a.angle)),Math.abs(Math.tan(angle-b.angle)))+.002:
   Math.abs(pitch)<.0005?.0004:.05;
  const linkBias=[.033,.042,.049][road.layerSlot||0];
  const layerBias=road.area?0:road.id.endsWith('-cross')?.009:road.id.includes('-access-')?.027:road.id.includes('-link-')?linkBias:.018;
  const roadIdx=road.nodes?road.nodes.indexOf(a):Math.round(a.along/(length||7));
  const roadHash=(road.id.charCodeAt(road.id.length-1)+road.id.length)%3;
  const parity=(((Math.max(0,roadIdx)+roadHash)%2)*.0012);
  const inset=layerBias+parity;
  const isSlope=Math.abs(pitch)>.0005;
  const place=(color,side,y,width,thickness,depth,tag='marking')=>{
   const p=box(color,x+ux*side,height+y-inset,z+uz*side,width,thickness,depth,pitch,angle);
   if(tag==='road'){p.isRoadStrip=true;p.kind='road';}
   else if(tag==='marking'){p.isMarking=true;p.kind='marking';}
   if(isSlope)p.isRamp=true;
   return p;
  };
  place(surfaces[road.surface],0,street.plinth,w,.07,t+segOverlap,'road');
  const clippedOnMain=!road.area&&(areas.some(ar=>!ar.legacy&&Math.abs(x-ar.at[0])<=ar.width/2+.65&&Math.abs(z-ar.at[1])<=street.span)||(a.along<(road.from||0)+4||b.along>(road.to||road.length)-4));
  if(road.surface==='paver'&&!clippedOnMain){
   for(const side of [-1,1])place('#817962',side*w*.35,street.plinth+.042,.085,.015,t*.96,'marking');
   place('#9c9079',0,street.plinth+.040,w,.01,.06,'marking');
  }
  if(road.surface==='dirt'&&!clippedOnMain){
   for(const side of [-1,1])place('#795e3d',side*w*.21,street.plinth+.041,.48,.012,t*.96,'marking');
  }
  if(road.surface==='asphalt'){
   const inCrossing=FEATURES.railway&&road.area?.props==='railway'&&Math.abs(z-RAILWAY.crossingZ)<=RAILWAY.crossingHalfDepth+RAILWAY.crossingRampDepth+.4;
   if(road.area?.props==='arterial'&&Math.abs(z-road.area.at[1])>11){
    place('#d5c6a9',0,.22,.88,.37,t,'median');
    solids.push({x,z,w:.88,d:length,angle,bottom:height,top:height+.44,isMedian:true});
    for(const side of [-1,1])place('#d3d0bc',side*w*.28,.076,.09,.016,t*.58,'marking');
   }else if(!inCrossing&&!clippedOnMain)place('#e3d3a2',0,.075,.095,.014,t*.53,'marking');
   if(!clippedOnMain){
    for(const side of [-1,1])place('#a7a69b',side*(w/2-.21),.077,.075,.017,t*.96,'marking');
    if(!inCrossing&&Math.floor(a.along)%19<5)place('#484b49',w*.19,.075,w*.15,.015,t*.72,'marking');
   }
  }
  if(road.area&&mode!=='safe'&&road.surface!=='dirt'&&Math.abs(z-road.area.at[1])>7){
   for(const side of [-1,1]){
    const curbX=x+ux*side*(w/2+.27),curbZ=z+uz*side*(w/2+.27);
    if(clearFootprint(curbX,curbZ,.42,Math.max(.5,t-.2),angle,0))place('#bbb4a1',side*(w/2+.27),.13,.48,.22,t*.96,'curb');
   }
  }
  if(road.grade&&mode!=='safe'&&height>.35){
   place('#85867b',0,-.12,w-.05,.29,t+segOverlap,'curb');
   for(const side of [-1,1]){
    const edge=side*(w/2-.21);
    place(road.area.props==='canal'?'#549185':'#b6b0a0',edge,.54,.32,.83,t+segOverlap,'curb');
    solids.push({x:x+ux*edge,z:z+uz*edge,w:.32,d:length+.12,angle,bottom:Math.min(a.y,b.y)-.1,top:Math.max(a.y,b.y)+.96});
   }
   if(!isSlope&&height>3.5&&Math.floor(a.along)%19<7){
    const pierH=Math.max(.2,height-.35);
    solid('#90948a',x,pierH/2,z,w*.56,pierH,1.65,angle);
   }
  }
  const nearCrossing=FEATURES.railway&&road.area?.props==='railway'&&Math.abs(z-RAILWAY.crossingZ)<=RAILWAY.crossingHalfDepth+RAILWAY.crossingRampDepth+1;
  if(road.area&&mode!=='safe'&&!nearCrossing&&Math.floor(a.along)%28<6&&road.surface!=='dirt'){
   part('cyl','#444743',x+ux*w*.24,.082,z+uz*w*.24,.53,.035,.53);
   if(road.surface==='asphalt')place('#373b38',-w*.22,.076,.32,.018,.43,'marking');
  }
 }

 function building(area,x,z,side,type,floors,w,d,safeMode=false){
  const level=street.floor,wall=pick(area.palette),h=floors*level,front=x-side*(w/2+.04),facing=side===1?-Math.PI/2:Math.PI/2;
  if(safeMode){
   solid(wall,x,h/2,z,w,h,d);
   box(cream,x,h+.02,z,w+.22,.23,d+.2);
   box('#514743',front,1.31,z,.13,2.5,1.25);
   for(let i=0;i<floors;i++){
    const y=i*level+1.72;
    for(const end of [-1,1]){
     const wz=z+end*d*.27;
     box(cream,front-side*.105,y,wz,.16,1.19,1.48);
     box(glass,front-side*.20,y,wz,.08,.93,1.21);
    }
   }
   return;
  }
  const arcade=type==='shop',unfinished=type==='construction',institution=type==='school'||type==='hospital';
  if(unfinished){
   for(let i=0;i<floors;i++){
    box('#a98765',x,i*level+.19,z,w,.35,d);
    for(const a of [-1,1])for(const b of [-1,1]){
     box('#b3997b',x+a*(w*.44),i*level+level/2,z+b*(d*.43),.5,level,.5);
     if(i===floors-1)box('#584538',x+a*w*.44,h+.37,z+b*d*.43,.075,.85,.075);
    }
   }
   box('#a56649',x+side*(w*.41),h*.32,z,w*.12,h*.64,d*.8);
   solids.push({x,z,w,d,angle:0,bottom:0,top:h});
   return;
  }
  solid(wall,x,h/2,z,w,h,d);
  box('#a3947b',x,h*.17,z-.34,w+.04,h*.29,d*.38);
  box(cream,x,h+.02,z,w+.22,.23,d+.2);
  if(type==='temple'){
   const tower=h*.73;
   part('cone','#dd9e4f',x,h+tower*.48,z,w*.72,tower,d*.64);
   part('cyl','#b77046',x,h+tower,z,.3,1,.3);
   box('#b85c42',x+.31,h+tower+.38,z,.67,.37,.07);
  }else if(type==='warehouse'||type==='villa'||random()<.25){
   const rf=part('roof',type==='warehouse'?'#6c7570':'#ab614c',x,h+.62,z,w+.46,1.27,d+.41);
   rf.isRoof=true;rf.kind='building';
  }else{
   box(wall,x-side*w*.47,h+.43,z,.22,.76,d);
   if(random()<.62)cylinder('#55564c',x+side*w*.26,h+.68,z+d*.23,1.35,1.2,1.35);
  }
  const doorW=arcade?d*.70:institution?d*.48:1.25;
  box(arcade?'#666d68':'#514743',front,1.31,z,.13,2.5,doorW);
  if(arcade){
   for(let i=0;i<6;i++)box('#98988c',front-side*.11,.36+i*.37,z,.07,.05,doorW);
   box(pick(['#9c3942','#46777c','#ad6538','#667348']),front-side*.14,2.92,z,.17,.65,d*.86);
   sign(pick(shopSigns),front-side*.24,2.94,z,d*.8,.49,facing);
   for(let i=0;i<6;i++){
    const aw=box(i%2?cream:wall,front-side*.72,2.52,z+d*.83*(i/5-.5),1.46,.12,d*.14,0,0,-side*.12);
    aw.isRoof=true;aw.kind='building';
   }
  }else if(type==='villa'||type==='house'||type==='row'){
   const facade=box('#514743',front-side*.083,1.38,z,1.73,2.66,.022,0,facing);
   facade.surface=pick(['black','purple','white','peachEntry']);
  }
  const rows=type==='warehouse'?1:floors;
  for(let i=arcade?1:0;i<rows;i++){
   const y=i*level+1.72;
   for(const end of [-1,1]){
    const wz=z+end*d*.27;
    box(cream,front-side*.105,y,wz,.16,1.19,institution?2.45:1.48);
    box(glass,front-side*.20,y,wz,.08,.93,institution?2.2:1.21);
    box(iron,front-side*.25,y,wz,.05,.95,.065);
    if(i>0&&(!institution&&random()<.55)){
     box(cream,front-side*.49,y-.65,wz,.91,.18,2.01);
     box(type==='apartment'?'#747e70':iron,front-side*.89,y-.16,wz,.06,.58,2.02);
     if(random()<.5)box(pick(['#bd704a','#d8b68b','#719195']),front-side*.91,y-.05,wz+.37,.07,.40,.45);
     else{
      cylinder('#90674d',front-side*.70,y-.37,wz+.62,.29,.33,.29);
      part('leaf','#55824b',front-side*.70,y-.06,wz+.62,.54,.63,.54);
     }
    }else if(i>0&&random()<.39)box('#ddd9c7',front-side*.24,y-.68,wz+.54,.42,.39,.57);
   }
  }
  if(type==='villa'){
   for(const offset of [-1,1]){
    box('#e2d8b2',front-side*2.2,.58,z+offset*d*.35,.2,1.16,d*.29);
    tree(front-side*1.4,z+offset*d*.39,'#77914d',.63);
   }
   box('#536b58',front-side*2.2,.66,z,.16,1.32,d*.28);
  }
  if(type==='warehouse'){
   box('#868b81',front-side*.21,2,z,.18,3.7,d*.60);
   box(cream,front-side*.17,h*.79,z,.19,.35,d*.67);
  }
  if(type==='school'||type==='hospital'||type==='temple'){
   box(type==='hospital'?'#4a726e':'#86503e',front-side*.13,3.16,z,.17,.66,d*.9);
   sign(type==='school'?'PALWAL SCHOOL':type==='hospital'?'CIVIL HOSPITAL':'MANDIR',front-side*.24,3.18,z,Math.min(d*.85,11.5),.62,facing);
   if(type==='hospital'){
    box('#bc4d49',front-side*.25,h*.73,z,.14,1.45,.32);
    box('#bc4d49',front-side*.25,h*.73,z,.14,.32,1.45);
   }
  }else if(floors>2&&random()<.3){
   part('cyl','#a4aaa4',x-side*w*.24,h+.66,z-d*.29,.9,.10,.9);
   box('#6a6d65',x-side*w*.24,h+.31,z-d*.29,.08,.61,.08);
  }
 }

 function propsFor(area,safeMode=false){
  const [x,z]=area.at, edge=area.width/2;
  if(area.props==='canal'&&FEATURES.canalBridge&&
    (DISTRICT_ENABLED.fields!==false||DISTRICT_ENABLED.rail!==false)){
   const southZ=z+canal.southJunctionOffset;
   if(owns(x,southZ)){
    const {width,depth,thickness,top}=canal.junctionPaving;
    const paving=box(surfaces.asphalt,x,top-thickness/2,southZ,width,thickness,depth);
    paving.isRoadStrip=true;paving.kind='road';
   }
  }
  if(safeMode){
   for(const side of [-1,1])for(let i=-3;i<=3;i++){
    const pz=z+i*23+9,px=x+side*(edge+3);
    if(!owns(px,pz)||!safePlace(px,pz,1.8,1.8))continue;
    if(area.props==='arterial'||area.props==='service'){
     const pole=cylinder('#6b7370',px,2.84,pz,.17,5.68,.17);pole.groundBase=true;pole.roadClear=true;
    }else if(area.props==='park'||area.props==='gardens'||area.props==='farm'){
     tree(px+side*2.4,pz,pick(['#668745','#84974f','#4f7946']));
    }
   }
   return;
  }
  if(area.props==='canal'){
   if(FEATURES.canalBridge){
    const {bankOffset,depth,deckInset,deckClearance,color}=canal.abutment;
    const height=canal.grade[4]-deckClearance;
    for(const side of [-1,1]){
     const bankZ=z+side*bankOffset;
     if(owns(x,bankZ))solid(color,x,height/2,bankZ,area.width-2*deckInset,height,depth);
    }
   }
   for(let i=-5;i<=5;i++){
    const cx=x+i*22;
    if(owns(cx,z)){
     box('#507b81',cx,.014,z,22,.020,22);
     box('#668c91',cx,.018,z-6,21.7,.020,2.1);
    }
    for(const sub of [-1.5,-.5,.5,1.5]){
     const sx=cx+sub*5.5;
     if(!owns(sx,z))continue;
     if(i)for(const side of [-1,1]){
      const wz=z+side*11.4;
      if(safePlace(sx,wz,5.4,.8))solid('#7c8771',sx,.53,wz,5.4,1.07,.6);
     }
     for(const side of [-1,1]){
      const sz=z+side*12.4;
      if(safePlace(sx,sz,5.4,1.4))box('#b5ae87',sx,.060,sz,5.4,.03,1.35);
     }
    }
   }
  }
  for(const side of [-1,1])for(let i=-3;i<=3;i++){
   const pz=z+i*23+9,px=x+side*(edge+3);
   if(!owns(px,pz))continue;
   if(area.props==='market'){
    if(safePlace(px,pz,2.4,2.8)){
     const cart=pick(area.palette);
     const cBase=box('#70563d',px,.70,pz,1.45,1.14,2.13);cBase.roadClear=true;
     box(cart,px,2.14,pz,2.02,.15,2.44);
     for(const end of [-1,1]){
      box(cream,px,.99,pz+end*.82,.55,1.96,.07);
      const cw=part('wheel','#44423a',px,.265,pz+end*.84,.15,.53,.53);cw.groundBase=true;
     }
     const pole=cylinder('#766d56',px,2.43,pz,.16,4.85,.16);pole.groundBase=true;pole.roadClear=true;
    }
    const bikeX=px+side*1.6;
    if(safePlace(bikeX,pz,1.2,1.8)){
     const cart=pick(area.palette);
     for(const dz of [-.51,.51]){
      const bw=part('wheel',iron,bikeX,.24,pz+dz,.12,.47,.47);bw.groundBase=true;
      part('wheel','#a3a195',bikeX,.24,pz+dz,.13,.22,.22);
     }
     box(cart,bikeX,.54,pz,.31,.34,.87);box(iron,bikeX,.71,pz+.12,.31,.12,.51);
     box(iron,bikeX,.77,pz-.48,.16,.68,.16);
    }
    if(side===1){
     box(iron,x,4.62,pz,2*(edge+3),.035,.035);
     box(iron,x,4.50,pz-.24,2*(edge+3),.035,.035);
    }
   }else if(area.props==='campus'){
    if(Math.abs(pz-z)>17){
     for(let k=-1;k<=1;k++){
      const wz=pz+k*7.5;
      if(safePlace(px+side*1.7,wz,.6,7.4)){
       solid('#c7aa87',px+side*1.7,.82,wz,.27,1.61,7.35);
       box('#a56e58',px+side*1.7,1.67,wz,.39,.18,7.35);
      }
     }
    }else{
     if(safePlace(px+side*1.7,pz,.9,.9))solid('#ac7654',px+side*1.7,1.46,pz,.68,2.92,.68);
     if(safePlace(px-side*1.55,pz+.9,.9,2.8))box('#696a50',px-side*1.55,.47,pz+.9,.62,.10,2.6);
    }
   }else if(area.props==='park'||area.props==='gardens'){
    if(safePlace(px+side*2.4,pz,2.2,2.2))tree(px+side*2.4,pz,pick(['#668745','#84974f','#4f7946']));
    if(safePlace(px,pz,.9,2.5)){
     box('#a18b63',px,.53,pz,.56,.13,2.38);
     if(area.props==='park')for(const end of [-1,1])box('#546746',px,.34,pz+end*.78,.47,.48,.13);
    }
    if(area.props==='park'){
     for(const sub of [-5.7,5.7]){
      if(safePlace(px+side*7,pz+sub,1.6,11.2))box('#caaf8b',px+side*7,.029,pz+sub,1.5,.03,11.2);
     }
    }
   }else if(area.props==='arterial'||area.props==='service'){
    if(safePlace(px,pz,.9,.9)){
     cylinder('#6b7370',px,2.84,pz,.17,5.68,.17);
     box('#777b72',px-side*.83,5.58,pz,1.8,.11,.14);
     box('#fff0c9',px-side*1.59,5.47,pz,.49,.13,.22);
    }
    if(area.props==='service'&&safePlace(px+side*2,pz,1,1))for(let n=0;n<3;n++)cylinder('#414447',px+side*2,.22+n*.24,pz,.74,.25,.74);
   }
  }
  if(area.props==='farm'){
   for(const side of [-1,1])for(let i=-3;i<=3;i++){
    const px=x+side*27,pz=z+i*22;
    if(!owns(px,pz))continue;
    for(const sub of [-5.4,5.4]){
     const sz=pz+sub;
     for(let k=0;k<5;k++){
      const sx=px+side*k*5;
      if(safePlace(sx,sz,2.5,10.2))box(k%2?'#72934d':'#806647',sx,.079,sz,2.45,.08,10.1);
     }
    }
    if(i===-1&&safePlace(px,pz-1,6.6,6.6)){
     cylinder('#ae654a',px,.77,pz-1,6.5,1.52,6.5);
     if(safePlace(px+side*3,pz-2,2.2,2.2)){
      cylinder('#956047',px+side*3,4.9,pz-2,1.58,9.8,1.58);
      cylinder('#c7845e',px+side*3,9.62,pz-2,1.77,.43,1.77);
     }
    }
    if(i===1&&safePlace(px,pz+.4,2.4,3.0)){
     cylinder('#a5aaa0',px,.85,pz,.34,1.68,.34);
     box('#72939a',px,.4,pz+1,2,.25,1.45);
     box('#3a8177',px,.9,pz+.27,.18,.17,.65);
    }
   }
  }
  if(area.props==='construction'){
   const sx=x+25,sz=z-20;
   if(owns(sx,sz)&&safePlace(sx,sz,27,29)){
    const pad=box('#c2a77c',sx,.052,sz,27,.055,29);pad.roadClear=true;pad.groundBase=true;
    const ramp=box('#928575',sx+6,.44,sz,3,.72,8,-.09);ramp.isRamp=true;
    for(const offset of [-8,0,8]){
     box('#d1a052',sx+offset,.48,sz+8,4,.91,.43);
     box('#e9d187',sx+offset,1,sz+8,4.05,.12,.47);
    }
   }
   const tower=x-22;
   if(owns(tower,z-24)&&safePlace(tower,z-24,2.5,2.5)){
    box('#c9933f',tower,6.1,z-24,.46,12.2,.46);
    box('#c9933f',tower+4.7,12,z-24,12,.29,.33);
    box('#514d40',tower+8.8,9,z-24,.06,6,.06);
    box('#9f8d68',tower+8.8,5.94,z-24,.63,.4,.45);
   }
  }
  if(area.props==='park'&&owns(x+19,z-7)&&safePlace(x+19,z-7,23,21)){
   const px=x+19,pz=z-7;
   const plaza=box('#c7ab87',px,.052,pz,23,.066,21);plaza.roadClear=true;plaza.groundBase=true;
   box('#dcc6a3',px,.092,pz,19,.019,17);
   for(const offset of [-7,-3,1,5,9])box('#ad997c',px,.108,pz+offset,20,.013,.08);
   for(const offset of [-8,8]){
    box('#b08d67',px+offset,.41,pz-7,2.7,.79,2.4);
    tree(px+offset,pz-7,'#657d46',.76);
   }
   cylinder('#bba38c',px,.40,pz,3.6,.78,3.6);
   cylinder('#728b83',px,.81,pz,3.33,.07,3.33);
  }
  if(area.props==='campus'&&owns(x+edge+4,z)&&safePlace(x+edge+5,z,1.2,7.6)){
   const px=x+edge+5;
   for(const side of [-1,1])solid('#b68565',px,.93,z+side*3.35,.59,1.86,.68);
   box('#9e775c',px,2.08,z,.59,.28,7.25);
  }
  if(owns(x,z-10)){
   if(area.props==='arterial'){
    for(const side of [-1,1]){
     const ix=x+side*(edge+.75);
     if(safePlace(ix,z-7,.7,.7)){
      cylinder(iron,ix,2.1,z-7,.19,4.2,.19);
      box(iron,ix,3.68,z-7,.52,1.35,.44);
      for(const [j,color] of ['#d94d45','#b58d41','#4b9b65'].entries()){
       const lamp=box(color,ix,4.08-j*.38,z-7.24,.27,.22,.065);if(j===0)lamp.lit=true;
      }
     }
    }
    for(let i=-5;i<=5;i++){
     const cw=box('#ded8c4',x+i*1.43,.078,z-4.4,.61,.026,2.3);cw.isMarking=true;cw.kind='marking';
    }
    for(const side of [-1,1]){
     const sb=box('#d3a552',x+side*edge*.54,.15,z+18,edge*.88,.22,.61);sb.kind='road';
    }
   }
  }
 }

 for(const piece of pieces)roadStrip(piece);
 for(const area of areas){
  if(area.legacy)continue;
  const mode=DISTRICT_ENABLED?.[area.id]??'full';
  if(mode===false)continue;
  activeDistrict=area.id;
  const safeMode=mode==='safe';
  const [x,z]=area.at,span=street.span+13;
  const left=Math.max(minX,x-span),right=Math.min(maxX,x+span),top=Math.max(minZ,z-span),bottom=Math.min(maxZ,z+span);
  if(!FEATURES.chunkedGround&&right-left>.05&&bottom-top>.05){
   const pad=box(area.ground,(left+right)/2,.011,(top+bottom)/2,right-left,.018,bottom-top);pad.groundPad=true;
  }
  if(right<=left||bottom<=top)continue;
  const far=area.props==='farm'||area.props==='canal'||area.props==='railway';
  for(const side of [-1,1])for(let row=0;row<(far||safeMode?1:2);row++)for(let i=-3;i<=3;i++){
   const pz=z+i*street.frontage+4+(row?8:0),px=x+side*(area.width/2+(area.props==='market'?8.5:11)+row*street.depth);
   if(!owns(px,pz)||Math.abs(pz-z)<(area.props==='campus'?21:17)||
    (area.props==='canal'||area.props==='railway')&&Math.abs(pz-z)<24)continue;
   if((area.props==='park'||area.props==='farm')&&(side>0||i%2===0))continue;
   if(area.props==='construction'&&side>0&&i<1)continue;
   if(area.props==='service'&&side>0&&Math.abs(pz-577)<25)continue;
   const type=area.props==='park'?'temple':area.props==='campus'&&!row?(side===1?'hospital':'school'):pick(area.buildings);
   const w=(row?10:9)+random()*3,d=(type==='school'||type==='hospital'?17:10)+random()*3;
   const railHit=FEATURES.railway?nearestOnRailway(px,pz):null;
   if(railHit&&railHit.dist<Math.hypot(w,d)/2+RAILWAY.ballastBaseWidth/2+2)continue;
   if(!clearFootprint(px,pz,w+2,d+1,0,margin))continue;
   const floors=area.floors[0]+Math.floor(random()*(area.floors[1]-area.floors[0]+1));
   building(area,px,pz,side,type,floors,w,d,safeMode);
  }
  propsFor(area,safeMode);
 }
 if(FEATURES.railway&&DISTRICT_ENABLED?.rail!==false){
  activeDistrict='rail';
  addRailwayProps(owns,box,cylinder,solid,part);
 }
 return {props,solids,railway:FEATURES.railway&&DISTRICT_ENABLED?.rail!==false?buildRailwayCellData(cx,cz,size):null};
}
