import {
 effect, syncRadioUI, updateEngine,
} from './audio.js';
import {
 obstacleAt, rebuildObstacleGrid,
} from './collision.js';
import {
 ACTIVITIES, CAMERA, COLONY, DISTRICTS, DISTRICT_ENABLED, DRIFT, EASTER_EGGS, ECONOMY, EXTRAS, FEATURES, FESTIVAL, FX,
 HELMET_CAM, HORN, JUMPS, LANDMARKS, LANE_HALF, LANE_LIFE, LANE_WIDTH, LIFE, LIGHTING,
 LIVING_WORLD, MAP_SOURCE, PALWAL_PARK, PERSONAL, QUALITY, RAILWAY, ROAD_NETWORK, SAFETY_RULES, SAVE_CONFIG,
 SHOP, SPEED_CONFIG, STUNT_PARK, SURFACES, TRAFFIC, WALK, WEATHER, WORLD, settings,
 settingsLoad, settingsSave, tr,
} from './config.js';
import {
 cameraNudge, clearInput, pressed,
} from './input.js';
import {
 ghost, isTwoPlayer, sendPhoneEvent,
} from './multiplayer.js';
import {
 angleMix, dismissReplayPrompt,
} from './replay.js';
import {
 playerX, playerZ, quality, walkerHelmet, walkerPlayer,
} from './rider.js';
import {
 achievementsUnlocked, addCoins, garageData, progressState, readRecord, saveAchievements,
 saveGarage, saveProgress, stamp, unlockAchievement,
} from './save.js';
import {
 cameraState, cfg, dest, driftActive, driftMotion, p1, p2, p2SpeedFraction, pivotY,
 poseHeightFor, spawn, speedFraction, started,
} from './simulation.js';
import {
 currentKey, dialog, rebuildMinimapPaths, renderTutorial, resume, setupRide, showToast,
} from './ui.js';
import {
 applyGarageLoadout, phoneVehicleAction, toggleWalk, trafficActors, walkCameraBlocked, worldVehicles,
} from './vehicles.js';
import { gameState } from './state.js';
import { isPhoneLayout, phoneContextEnabled, setupPhoneContextAction, updatePhoneContextAction } from './phone-ui.js';
import { refuelHint } from './fuel-copy.js';
import { notify, setSchoolNotification } from './notifications.js';
import { districtRoads, makeDistrictCell } from './districts.js';
import { buildRailwayShuttle, nearestOnRailway, railwayCrossingHeight } from './railway.js';

let
 coins, dust, grassPool, mudPool, smoke, marks, rainPool, splashPool, smokeWait, dustCursor,
 grassCursor, mudCursor, splashCursor, dustWait, markWait, trailPools, effectPools,
 secretFound, sky, skyCtx, fade, light, fromLight, rainAmount, fogAmount, cameraMode,
 returnMode, fuelStates;

function extendColony(){
 // Build the editable extension once. The same footprints feed both renderers, collisions and the map.
 {
  const e=COLONY.extension,l=COLONY.landmarks;
 if(FEATURES.easterEggs)COLONY.ramps.push(EASTER_EGGS.ramp);
 if(FEATURES.uniqueJumps)for(const j of JUMPS)if(j.ramp)COLONY.ramps.push({...j.ramp});
  let seed=e.seed;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  const pick=list=>list[Math.floor(random()*list.length)];
  for(const side of [-1,1]){
   let edge=e.start;
   while(edge<e.end){
    const depth=pick(e.frontages),width=6+random()*2;
    const type=Math.floor(random()*5),setback=.16+random()*(type===3?1.4:.55);
    const openForPark=FEATURES.stuntPark&&side===1&&(edge+depth>STUNT_PARK.minZ-1.5&&edge<STUNT_PARK.maxZ+1.5);
    if(!openForPark){
     COLONY.buildings.push({x:side*(LANE_HALF+setback+width/2),z:edge+depth/2,width,depth,
      height:(random()<.32?8.8:5.9)+random()*.65,wall:pick(e.walls),
      gate:['black','purple','iron','white','black'][type],cladding:type===1?'tiles':type===3?'stripes':null,
      doorway:type===0?'peachEntry':null,tank:random()<.56,balcony:.48+random()*.46,pipe:random()<.76});
    }
    edge+=depth+.12+random()*.45;
   }
  }
  if(FEATURES.stuntPark){
   for(const r of STUNT_PARK.ramps)COLONY.ramps.push({...r});
  }
  e.trees.forEach((z,i)=>{
   const side=(i%5<3?-1:1);
   if(FEATURES.stuntPark&&side===1&&z>=STUNT_PARK.minZ-2&&z<=STUNT_PARK.maxZ+2)return;
   l.trees.push([side*(LANE_HALF-.04+random()*.25),z]);
  });
  e.cars.forEach((z,i)=>l.cars.push({x:-(LANE_HALF-1.1),z,color:pick(['#e1ded6','#65716d','#a7a5a0','#8e7771']),reverse:i%3===0}));
  l.poles=e.poles.map(z=>[-(LANE_HALF+.06),z]);
  l.poles.forEach(([x,z],i)=>{
   if(i)for(const offset of [-.18,.15])l.wires.push([[x+offset,6.5,e.poles[i-1]],[x+offset,6.5,z]]);
   if(i%2===0&&!(FEATURES.stuntPark&&z>=STUNT_PARK.minZ-2&&z<=STUNT_PARK.maxZ+2))l.wires.push([[x,6.35,z],[LANE_HALF+.5,5.25,z+2]]);
  });
 }
}
const byId=id=>document.getElementById(id), L=COLONY.landmarks, TAU=Math.PI*2;
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)), mix=(a,b,t)=>a+(b-a)*t;
const world=[], bike=[], clouds=[], wheels=[];
function buildStreet(){
 gameState.group=world;
 buildNetwork();
 {
  let wSeed=WORLD.seed>>>0;
  function wRand(){wSeed=(Math.imul(wSeed,1664525)+1013904223)>>>0;return wSeed/4294967296;}
  // Named dirt/mud/park areas outside the roads
  const fixedZones=[
   ['dirt',-85,120,26,20,0.2],['dirt',185,140,28,22,-0.15],['dirt',-145,410,24,18,0.1],
   ['dirt',355,460,26,22,0],['dirt',95,470,22,18,0.25],['dirt',-315,240,28,20,0],
   ['mud',-92,126,7,5,0.3],['mud',192,468,8,6,-0.2],['mud',-318,246,6.5,5,0.1],
   ['mud',72,340,6,5,0],['mud',362,135,7,5.5,0.2]
  ];
  for(const [k,x,z,rx,rz,a] of fixedZones)addSurfaceZone(k,x,z,rx,rz,a);
  for(let i=0;i<36;i++){
   const ang=wRand()*TAU,dist=45+wRand()*(WORLD.originalRadius-140);
   const x=WORLD.center[0]+Math.cos(ang)*dist,z=WORLD.center[1]+Math.sin(ang)*dist;
   if(onNetwork(x,z,-14))continue;
   const isMud=i%4===0;
   addSurfaceZone(isMud?'mud':'dirt',x,z,isMud?5+wRand()*4:14+wRand()*14,isMud?4+wRand()*3.5:11+wRand()*12,wRand()*Math.PI);
  }
 }
 populateNetwork();
 if(FEATURES.districts)for(const spec of districtRoads()){
  const road=buildRoad(spec);road.from=0;road.to=road.length;
 }
 const canalAccess=networkRoads.get('district-access-canal');
 if(FEATURES.glitchGuards&&canalAccess){
  const [,exitZ]=canalAccess.end;
  COLONY.buildings=COLONY.buildings.filter(b=>b.z+b.depth/2+SAFETY_RULES.roadMargin<exitZ||
   footprintClear(b.x,b.z,b.width,b.depth,b.angle||0,SAFETY_RULES.roadMargin));
 }
 const railAccess=networkRoads.get('district-access-rail');
 if(FEATURES.glitchGuards&&railAccess){
  const [joinX,joinZ]=railAccess.end;
  const clearance=railAccess.width/2+SAFETY_RULES.roadMargin;
  L.trees=L.trees.filter(([x,z])=>z<joinZ||z>joinZ+railAccess.width||Math.abs(x-joinX)>clearance);
  for(const building of COLONY.buildings){
   const cos=Math.abs(Math.cos(building.angle||0)),sin=Math.abs(Math.sin(building.angle||0));
   const halfZ=(sin*building.width+cos*building.depth)/2;
   if(building.z+halfZ<joinZ||building.z-halfZ>joinZ+railAccess.width)continue;
   const halfX=(cos*building.width+sin*building.depth)/2;
   const fromJoin=building.x-joinX;
   if(Math.abs(fromJoin)<clearance+halfX)building.x=joinX+(Math.sign(fromJoin)||1)*(clearance+halfX);
  }
 }
 if(FEATURES.districts&&FEATURES.stuntPark)for(const ramp of DISTRICTS.stuntRamps)COLONY.ramps.push({...ramp});
 if(FEATURES.landmarkBoards)for(const b of LANDMARKS.boards){
  box('#4f382c',b.x,b.y,b.z,b.width+.1,b.height+.1,.05,0,b.angle);
  const face=label(b.name,b.x+Math.sin(b.angle)*.03,b.y,b.z,b.width,b.height,b.angle);face.houseBoard=true;
 }
 for(const r of COLONY.ramps){
  r.yaw=r.yaw||0;r.sin=Math.sin(r.yaw);r.cos=Math.cos(r.yaw);
  if(r.park){buildParkRamp(r);continue;}
  const first=world.length;
  if(r.quarter){
   const segs=8,hMax=r.length*Math.tan(radians(r.angle))*.62;
   for(let i=0;i<segs;i++){
    const u0=i/segs,u1=(i+1)/segs,y0=hMax*u0*u0,y1=hMax*u1*u1;
    const um=(u0+u1)/2,ym=(y0+y1)/2,dz=r.length/segs,dy=y1-y0;
    box(['#a5744b','#ae8157','#986b46'][i%3],r.x,.056+ym,r.z+r.direction*r.length*um,
     r.width,.09,Math.hypot(dz,dy)+.02,-r.direction*Math.atan2(dy,dz));
   }
   cyl('#73848a',r.x,hMax+.08,r.z+r.direction*r.length,.12,r.width,.12,0,0,Math.PI/2);
   box('#73523d',r.x,hMax/2,r.z+r.direction*(r.length+.22),r.width,hMax,.4);
   turnParts(first,r.x,r.z,r.yaw,r.y||0);continue;
  }
  const slope=Math.tan(radians(r.angle)),boards=Math.ceil(r.length/.24);
  for(let i=0;i<boards;i++){
   const along=(i+.5)*r.length/boards;
   box(['#a5744b','#ae8157','#986b46'][i%3],r.x,.056+along*slope,r.z+r.direction*along,
    r.width,.075,r.length/boards/Math.cos(radians(r.angle))-.009,-r.direction*radians(r.angle));
  }
  for(const side of [-1,1]){
   const x=r.x+side*(r.width/2-.12);
   for(const fraction of [.48,.97]){
    const along=r.length*fraction;
    box('#73523d',x,along*slope/2,r.z+r.direction*along,.13,along*slope,.15);
   }
  }
  turnParts(first,r.x,r.z,r.yaw,r.y||0);
 }
 if(FEATURES.stuntPark){
  const pSpanX=STUNT_PARK.maxX-STUNT_PARK.minX,pSpanZ=STUNT_PARK.maxZ-STUNT_PARK.minZ;
  const pMidX=(STUNT_PARK.minX+STUNT_PARK.maxX)/2,pMidZ=(STUNT_PARK.minZ+STUNT_PARK.maxZ)/2;
  box('#bfb5a2',STUNT_PARK.maxX+.15,1.1,pMidZ,.3,2.2,pSpanZ+.4);
  box('#bfb5a2',pMidX,1.1,STUNT_PARK.minZ-.15,pSpanX,.22,.3);
  box('#bfb5a2',pMidX,.75,STUNT_PARK.minZ-.15,pSpanX,1.5,.28);
  box('#bfb5a2',pMidX,1.1,STUNT_PARK.maxZ+.15,pSpanX,2.2,.3);
  box('#354e41',STUNT_PARK.minX+.15,3.25,STUNT_PARK.minZ-.15,3.2,.5,.1,0,0);
  label('STUNT PARK',STUNT_PARK.minX+.15,3.25,STUNT_PARK.minZ-.22,2.9,.34,Math.PI);
  box('#57594f',STUNT_PARK.minX+.15,1.6,STUNT_PARK.minZ-.15,.16,3.2,.16);
 }
 if(!FEATURES.streamedWorld)COLONY.buildings.forEach(house);
 for(const {x,z,length,height,texture,color,network,angle,y} of L.boundary){
  const first=world.length;
  box(color,x+(network?0:.08),height/2,z,network?.26:.16,height,length);
  if(texture)surface(texture,color,x-.01,height/2,z,length,height,-1);
  for(const end of [-1,1])box('#817d74',x,height/2,z+end*length/2,.23,height+.12,.19);
  if(network)turnParts(first,x,z,angle,y);
 }
 box('#7596a9',awning.x,awning.height,awning.z,awning.width,.09,awning.depth);
 for(let i=0;i<=20;i++)box('#98b4c3',awning.x,awning.height+.055,awning.z+awning.depth*(i/20-.5),awning.width,.045,.045);
 for(const dx of [-1,1])for(const dz of [-1,1])
  cyl('#5f605b',awning.x+dx*(awning.width/2-.1),awning.height/2,awning.z+dz*(awning.depth/2-.1),.09,awning.height,.09);
 L.trees.forEach(([x,z,y=0,compact=false],i)=>{
  const first=world.length;
  const scale=.85+(i%4)*.09;
  cyl('#766550',x,1.8,z,.27,3.6,.29);
  for(let j=0;j<(compact?4:9);j++){
   const a=j*2.4+i,r=j<6?1.18:.56;
   const dx=Math.cos(a)*r,dz=Math.sin(a)*r;
   if(j<3)cyl('#766550',x+dx*.4,2.95,z+dz*.4,.15,1.65,.16,dz*.55,0,-dx*.55);
   if(j<(compact?2:6)){
    const spray=box('#637c41',x+dx*1.28,scale*(4.02+j*.16),z+dz*1.28,2.55*scale,2.65*scale,.015,0,a);
    spray.surface='foliage';
   }
   leaf(['#526b40','#748649','#637c41','#809458'][(i+j)%4],x+dx,scale*(3.95+j*.16),z+dz,2.15*scale,1.85*scale,2.4*scale,0,a);
  }
  for(let j=first;j<world.length;j++)world[j].y+=y;
 });
 for(const {x,z,color,reverse,angle,y} of L.cars){
  const first=world.length;
  box(color,x,.68,z,carWidth,.72,carLength);
  box('#455454',x,1.24,z+.1,1.48,.67,2.36);
  box(color,x,1.58,z+.1,1.5,.12,2.26);
  box('#48616a',x,1.29,z-1.09,1.44,.68,.11,-.46);
  box('#50656a',x,1.28,z+1.32,1.44,.66,.11,.26);
  box(color,x,1.025,z-1.53,1.65,.09,.72);
  box('#4b4b46',x,.49,z+1.98,1.52,.14,.065);
  box('#353e40',x,.72,z-1.98,.72,.18,.045);
  for(const side of [-1,1]){
   box(color,x+side*.75,1.26,z+.18,.055,.67,.12);
   for(const end of [-1,1]){
    cyl('#302f2d',x+side*.76,.37,z+end*1.19,.66,.22,.66,0,0,Math.PI/2);
    box(end===1?'#9f4439':'#e8dbb6',x+side*.62,.79,z+end*1.98,.38,.14,.045);
   }
  }
  box('#e8e2ca',x,.57,z+1.98,.5,.15,.035);
  for(let i=first;i<world.length;i++){
   const p=world[i];p.parkedCar=true;
   if(reverse){p.x=2*x-p.x;p.z=2*z-p.z;p.rx=-p.rx;}
  }
  if(angle||y)turnParts(first,x,z,angle||0,y||0);
 }
 for(const [x,z,y=0,angle=0,side=1,compact=false] of L.poles){
  const first=world.length;
  cyl('#a69b88',x,3.26,z,.18,6.52,.18);
  box('#736f66',x,6.38,z,.7,.08,.08);
  for(const dx of [-.18,.15])cyl('#665e52',x+dx,6.49,z,.07,.18,.07);
  if(compact){
   box('#63675a',x-side*.45,6.3,z,.85,.10,.09);
   box('#f4d9a3',x-side*.85,6.24,z,.27,.10,.24).lit=true;
   turnParts(first,x,z,angle,y);
  }
 }
 L.wires.forEach(([a,b])=>wire(a,b));
 for(const [id,along] of WORLD.speedBreakers){
  const r=networkRoads.get(id);if(!r)continue;
  const p=roadPoint(r,along,{}),w=r.width-.6;
  box('#333633',p.x,.045,p.z,w,.075,.55,0,p.angle);
  for(let k=-2;k<=2;k+=2)box('#e8bd42',p.x+Math.cos(p.angle)*k*(w*.18),.052,p.z-Math.sin(p.angle)*k*(w*.18),w*.16,.07,.57,0,p.angle);
  speedBreakerList.push({x:p.x,z:p.z,cos:Math.cos(p.angle),sin:Math.sin(p.angle),halfW:w/2,halfD:.38});
 }
 if(FEATURES.districts)for(const [id,along,ratio] of DISTRICTS.speedBreakers){
  const road=networkRoads.get(id),p=roadPoint(road,along,{});
  speedBreakerList.push({x:p.x,z:p.z,cos:Math.cos(p.angle),sin:Math.sin(p.angle),halfW:road.width*ratio/2,halfD:.43,expanded:true});
 }
 if(FEATURES.stuntPark){
  const [x,z]=ROAD_NETWORK.stuntPark.at;
  gate({at:[x+6,z],angle:Math.PI/2,span:5,label:'STUNT PARK'});
 }
 if(FEATURES.signs)for(const sign of PERSONAL.signs){
  const a=radians(sign.angle);
  if(sign.arch)for(const side of [-1,1])box('#57594f',side*(LANE_HALF-.05),sign.y/2,sign.z,.16,sign.y,.16);
  box('#354e41',sign.x,sign.y,sign.z,sign.arch?LANE_WIDTH+.05:sign.width+.16,.42,.09,0,a);
  label(sign.text,sign.x+.06*Math.sin(a),sign.y,sign.z+.06*Math.cos(a),sign.width,.32,a);
 }
 if(FEATURES.timeOfDay)for(const [x,z,,,,compact] of L.poles){
  if(compact)continue;
  box('#676966',x+.36,LIGHTING.lampHeight,z,.78,.09,.12);
  box('#e3d9ad',x+.72,LIGHTING.lampHeight-.07,z,.38,.12,.27).lit=true;
 }
}
// Shared primitive descriptions drive WebGL and the built-in canvas renderer.
function part(shape,color,x,y,z,w,h,d,rx=0,ry=0,rz=0){
 const p={shape,color,x,y,z,w,h,d,rx,ry,rz};gameState.group.push(p);return p;
}
const box=(...a)=>part('box',...a), cyl=(...a)=>part('cyl',...a), cone=(...a)=>part('cone',...a), leaf=(...a)=>part('leaf',...a);
function label(txt,x,y,z,w,h,angle=0){
 const p=box('#f8e7b9',x,y,z,w,h,.025,0,angle);p.label=txt;return p;
}
let cellSize=FEATURES.streamedWorld?WORLD.stream.cellSize:ROAD_NETWORK.cellSize;
const emptyCell=[];
const cellKey=(x,z)=>x*65536+z;
const cellX=x=>Math.floor((x+cellSize/2)/cellSize);
const cellAt=(x,z)=>cellKey(cellX(x),Math.floor(z/cellSize));
const cellColumn=key=>Math.floor((key+32768)/65536);
const cellRow=key=>key-cellColumn(key)*65536;
function addToCell(grid,key,item){
 let cell=grid.get(key);if(!cell)grid.set(key,cell=[]);
 cell.push(item);
}
function indexArea(grid,item,minX,minZ,maxX,maxZ){
 for(let x=cellX(minX);x<=cellX(maxX);x++)
  for(let z=Math.floor(minZ/cellSize);z<=Math.floor(maxZ/cellSize);z++)addToCell(grid,cellKey(x,z),item);
}
const roadIndex=new Map(),gradeIndex=new Map(),districtRoadIndex=new Map(),patchIndex=new Map(),roadFaces=new Map();
const networkRoads=new Map(),junctionByPosition=new Map();
const pavingY=.03;
function gradeHeight(road,along){
 if((!FEATURES.slopes&&!road.expanded)||!road.grade)return 0;
 if(road.area&&DISTRICT_ENABLED?.[road.area.id]==='safe')return 0;
 const [start,up,flat,down,rise]=road.grade;
 const offset=along-start;
 return rise*clamp(Math.min(offset/up,(up+flat+down-offset)/down),0,1);
}
function buildRoad(road){
 const [sx,sz]=road.start,[ex,ez]=road.end,control=road.curve;
 const length=control?Math.hypot(control[0]-sx,control[1]-sz)+Math.hypot(ex-control[0],ez-control[1]):Math.hypot(ex-sx,ez-sz);
 const count=Math.max(1,Math.ceil(length/ROAD_NETWORK.sampleSpacing));
 const nodes=[];let along=0;
 for(let i=0;i<=count;i++){
  const t=i/count,u=1-t;
  const x=control?u*u*sx+2*u*t*control[0]+t*t*ex:mix(sx,ex,t);
  const z=control?u*u*sz+2*u*t*control[1]+t*t*ez:mix(sz,ez,t);
  const dx=control?u*(control[0]-sx)+t*(ex-control[0]):ex-sx;
  const dz=control?u*(control[1]-sz)+t*(ez-control[1]):ez-sz;
  if(i)along+=Math.hypot(x-nodes[i-1].x,z-nodes[i-1].z);
  nodes.push({x,z,along,y:gradeHeight(road,along),angle:Math.atan2(dx,dz)});
 }
 const compiled={...road,nodes,length:along};
 networkRoads.set(road.id,compiled);
 for(let i=1;i<nodes.length;i++){
  const a=nodes[i-1],b=nodes[i],half=road.width/2,dx=b.x-a.x,dz=b.z-a.z;
  const piece={road:compiled,a,b,dx,dz,lengthSq:dx*dx+dz*dz,half};
  const minX=Math.min(a.x,b.x)-half,minZ=Math.min(a.z,b.z)-half,maxX=Math.max(a.x,b.x)+half,maxZ=Math.max(a.z,b.z)+half;
  indexArea(roadIndex,piece,minX,minZ,maxX,maxZ);
  if(road.expanded){
   indexArea(districtRoadIndex,piece,minX,minZ,maxX,maxZ);
   if(a.y||b.y)indexArea(gradeIndex,piece,minX-1.5,minZ-1.5,maxX+1.5,maxZ+1.5);
  }
 }
 return compiled;
}
function roadPoint(road,along,out){
 along=clamp(along,0,road.length);
 const a=road.nodes;
 let lo=0,hi=a.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(a[mid].along<=along)lo=mid;else hi=mid;}
 const t=(along-a[lo].along)/(a[hi].along-a[lo].along);
 out.x=mix(a[lo].x,a[hi].x,t);out.z=mix(a[lo].z,a[hi].z,t);
 out.angle=a[lo].angle+Math.atan2(Math.sin(a[hi].angle-a[lo].angle),Math.cos(a[hi].angle-a[lo].angle))*t;
 out.y=gradeHeight(road,along);
 return out;
}
function roadMouth(node,width){
 const dx=Math.cos(node.angle)*width/2,dz=-Math.sin(node.angle)*width/2;
 return [[node.x+dx,pavingY+node.y,node.z+dz],[node.x-dx,pavingY+node.y,node.z-dz]];
}
function addPaving(vertices,uv){
 let x=0,z=0;
 for(const p of vertices){x+=p[0];z+=p[2];}
 addToCell(roadFaces,cellAt(x/vertices.length,z/vertices.length),{vertices,uv});
}
function stripMouth(road,node){
 const span=road.width/2.25,v=node.along/2.5;
 return {points:roadMouth(node,road.width),uv:[[span,v],[0,v]]};
}
function nearestOnPiece(piece,x,z){
 return clamp(((x-piece.a.x)*piece.dx+(z-piece.a.z)*piece.dz)/piece.lengthSq,0,1);
}
function pieceDistanceSq(piece,x,z,t){
 const dx=x-piece.a.x-piece.dx*t,dz=z-piece.a.z-piece.dz*t;
 return dx*dx+dz*dz;
}
function roadHeight(x,z){
 const crossing=districtsAvailable()?railwayCrossingHeight(x,z):0;
 const key=cellAt(x,z);
 const pieces=FEATURES.slopes?roadIndex.get(key):gradeIndex.get(key);
 if(!pieces)return crossing;
 let best=Infinity,height=0;
 for(const piece of pieces){
  const t=nearestOnPiece(piece,x,z),distance=pieceDistanceSq(piece,x,z,t);
  if(piece.road.expanded&&distance>(piece.half+1.5)**2)continue;
  if(distance<best){
   best=distance;height=gradeHeight(piece.road,mix(piece.a.along,piece.b.along,t));
   if(piece.road.expanded&&distance>piece.half**2)height*=clamp((piece.half+1.5-Math.sqrt(distance))/1.5,0,1);
  }
 }
 return Math.max(height,crossing);
}
const junctionPatches=[];
function addPatch(points,visual=points,center=null){
 const edges=[];
 let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
 for(let i=0;i<points.length;i++){
  const [x,,z]=points[i],[ex,,ez]=points[(i+1)%points.length],dx=ex-x,dz=ez-z;
  edges.push({x,z,dx,dz,lenSq:dx*dx+dz*dz});
  minX=Math.min(minX,x);minZ=Math.min(minZ,z);maxX=Math.max(maxX,x);maxZ=Math.max(maxZ,z);
 }
 junctionPatches.push(points);
 indexArea(patchIndex,edges,minX,minZ,maxX,maxZ);
 const uv=p=>[p[0]/2.25,p[2]/2.5];
 if(center){
  const uvCenter=uv(center);
  for(let i=0;i<visual.length;i++){
   const a=visual[i],b=visual[(i+1)%visual.length];
   addPaving([center,a,b],[uvCenter,uv(a),uv(b)]);
  }
 }else addPaving(visual,visual.map(uv));
}
function buildNetwork(){
 for(const junction of ROAD_NETWORK.junctions)junctionByPosition.set(junction.at.join(','),{...junction,mouths:[]});
 for(const spec of COLONY.roads){
  const road=buildRoad(spec);
  const start=junctionByPosition.get(road.start.join(',')),end=junctionByPosition.get(road.end.join(','));
  const a=start?Math.min(start.radius,road.length*.4):0,b=end?road.length-Math.min(end.radius,road.length*.4):road.length;
  road.from=a;road.to=b;
  const first={...roadPoint(road,a,{}),along:a},last={...roadPoint(road,b,{}),along:b};
  const sections=[first,...road.nodes.filter(p=>p.along>a&&p.along<b),last];
  if(FEATURES.slopes&&road.grade){
   const [offset,up,flat,down]=road.grade;
   for(const along of [offset,offset+up,offset+up+flat,offset+up+flat+down])
    if(along>a&&along<b&&!sections.some(p=>Math.abs(p.along-along)<1e-5))sections.push({...roadPoint(road,along,{}),along});
   sections.sort((x,y)=>x.along-y.along);
  }
  let previous=stripMouth(road,first);
  if(start)start.mouths.push({node:first,points:previous.points});
  for(let i=1;i<sections.length;i++){
   const next=stripMouth(road,sections[i]);
   addPaving([previous.points[0],next.points[0],next.points[1],previous.points[1]],
    [previous.uv[0],next.uv[0],next.uv[1],previous.uv[1]]);
   previous=next;
  }
  if(end)end.mouths.push({node:last,points:previous.points});
 }
 for(const junction of junctionByPosition.values()){
  const [x,z]=junction.at,points=[],wedges=[];
  for(const {node,points:mouth} of junction.mouths){
   points.push(...mouth);
   const a=Math.atan2(node.z-z,node.x-x);
   const a0=Math.atan2(Math.sin(Math.atan2(mouth[0][2]-z,mouth[0][0]-x)-a),Math.cos(Math.atan2(mouth[0][2]-z,mouth[0][0]-x)-a));
   const a1=Math.atan2(Math.sin(Math.atan2(mouth[1][2]-z,mouth[1][0]-x)-a),Math.cos(Math.atan2(mouth[1][2]-z,mouth[1][0]-x)-a));
   wedges.push({a,min:Math.min(a0,a1),max:Math.max(a0,a1)});
  }
  const radius=junction.radius*(junction.plaza?1:.71);
  for(let i=0;i<16;i++){
   const angle=i*Math.PI/8,px=x+Math.cos(angle)*radius,pz=z+Math.sin(angle)*radius;
   if(wedges.some(w=>{
    const relative=Math.atan2(Math.sin(angle-w.a),Math.cos(angle-w.a));
    return relative>=w.min&&relative<=w.max;
   }))continue;
   // Keep the patch behind each opening, with both road edges as shared vertices.
   if(junction.mouths.every(({node})=>(px-node.x)*(node.x-x)+(pz-node.z)*(node.z-z)<0))
    points.push([px,pavingY,pz]);
  }
  points.sort((a,b)=>Math.atan2(a[2]-z,a[0]-x)-Math.atan2(b[2]-z,b[0]-x));
  if(points.length>=3)addPatch(points,points,[x,pavingY,z]);
 }
 if(FEATURES.stuntPark){
  const patch=x=>[[x,pavingY,STUNT_PARK.minZ],[STUNT_PARK.maxX,pavingY,STUNT_PARK.minZ],
   [STUNT_PARK.maxX,pavingY,STUNT_PARK.maxZ],[x,pavingY,STUNT_PARK.maxZ]];
  addPatch(patch(LANE_HALF-1.25),patch(LANE_HALF));
 }
}
function onNetwork(x,z,margin){
 const key=cellAt(x,z);
 for(const p of roadIndex.get(key)||emptyCell){
  const radius=p.half-margin,t=nearestOnPiece(p,x,z);
  if(radius>=0&&pieceDistanceSq(p,x,z,t)<=radius*radius)return true;
 }
 for(const edges of patchIndex.get(key)||emptyCell){
  let inside=false,clear=true;
  for(const e of edges){
   if((e.z>z)!==(e.z+e.dz>z)&&x<e.x+(z-e.z)*e.dx/e.dz)inside=!inside;
   if(margin>0){
    const t=clamp(((x-e.x)*e.dx+(z-e.z)*e.dz)/e.lenSq,0,1);
    const dx=x-e.x-e.dx*t,dz=z-e.z-e.dz*t;
    if(dx*dx+dz*dz<margin*margin)clear=false;
   }
  }
  if(inside&&clear)return true;
 }
 return false;
}
const zoneIndex=new Map();
const WORLD_ZONES=[];
function addSurfaceZone(kind,x,z,rx,rz,angle=0){
 const cos=Math.cos(angle),sin=Math.sin(angle),surf=SURFACES[kind];
 const zone={kind,surf,x,z,rx,rz,cos,sin};
 WORLD_ZONES.push(zone);
 const ex=Math.abs(cos)*rx+Math.abs(sin)*rz,ez=Math.abs(sin)*rx+Math.abs(cos)*rz;
 indexArea(zoneIndex,zone,x-ex,z-ez,x+ex,z+ez);
}
function surfaceAt(x,z){
 if(FEATURES.stuntPark&&((x>STUNT_PARK.minX&&x<STUNT_PARK.maxX&&z>=STUNT_PARK.minZ&&z<=STUNT_PARK.maxZ)||((x-ROAD_NETWORK.stuntPark.at[0])**2+(z-ROAD_NETWORK.stuntPark.at[1])**2)<ROAD_NETWORK.stuntPark.radius**2))return SURFACES.paver;
 if(FEATURES.districts&&!osmLoaded){
  if(FEATURES.railway){
   const rHit=nearestOnRailway(x,z);
   if(rHit&&!rHit.inCrossing&&rHit.dist<=RAILWAY.ballastBaseWidth/2)return SURFACES.dirt;
  }
  let nearest=null,best=Infinity;
  for(const piece of districtRoadIndex.get(cellAt(x,z))||emptyCell){
   const distance=pieceDistanceSq(piece,x,z,nearestOnPiece(piece,x,z));
   if(distance<=piece.half**2&&distance<best){nearest=piece;best=distance;}
  }
  if(nearest)return SURFACES[nearest.road.surface]||SURFACES.road;
 }
 if(onNetwork(x,z,0))return SURFACES.road;
 if(onNetwork(x,z,-2))return SURFACES.paver;
 if(parkBuilt&&inPalwalPark(x,z))return SURFACES.grass;
 let hit=null;
 for(const z0 of zoneIndex.get(cellAt(x,z))||emptyCell){
  const dx=x-z0.x,dz=z-z0.z;
  const u=dx*z0.cos-dz*z0.sin,v=dx*z0.sin+dz*z0.cos;
  if((u*u)/(z0.rx*z0.rx)+(v*v)/(z0.rz*z0.rz)<=1){
   if(z0.kind==='mud')return z0.surf;
   hit=z0.surf;
  }
 }
 return hit||SURFACES.grass;
}
function roadPlacement(id,along,offset){
 const p=roadPoint(networkRoads.get(id),along,{});
 p.x+=Math.cos(p.angle)*offset;p.z-=Math.sin(p.angle)*offset;
 return p;
}
function turnParts(first,x,z,angle,y=0,parts=world){
 const c=Math.cos(angle),s=Math.sin(angle);
 for(let i=first;i<parts.length;i++){
  const p=parts[i],dx=p.x-x,dz=p.z-z;
  p.x=x+dx*c+dz*s;p.z=z-dx*s+dz*c;p.y+=y;p.ry+=angle;
 }
}
function footprintClear(x,z,w,d,angle,margin=0){
 const c=Math.cos(angle),s=Math.sin(angle);
 const su=Math.max(1,Math.ceil(w/3)),sv=Math.max(1,Math.ceil(d/3));
 for(let iu=-su;iu<=su;iu++){
  const u=iu/su;
  for(let iv=-sv;iv<=sv;iv++){
   const v=iv/sv;
   if(onNetwork(x+u*w*c/2+v*d*s/2,z-u*w*s/2+v*d*c/2,-margin))return false;
  }
 }
 return true;
}
function populateNetwork(){
 const mainJunctions=ROAD_NETWORK.junctions.filter(j=>j.at[0]===0);
 const nearOpening=(x,z)=>mainJunctions.some(j=>Math.hypot(x-j.at[0],z-j.at[1])<j.radius+6);
 const openMainAccess=FEATURES.oldColonyThroughRoad&&FEATURES.districts&&DISTRICT_ENABLED.main!==false;
 COLONY.buildings=COLONY.buildings.filter(b=>!(openMainAccess&&b.blocksMainAccess)&&!nearOpening(b.x,b.z)&&
  (b.z<8||footprintClear(b.x,b.z,b.width,b.depth,0)));
 L.cars=L.cars.filter(p=>!nearOpening(p.x,p.z));
 L.trees=L.trees.filter(p=>!nearOpening(p[0],p[1]));
 L.poles=L.poles.filter(p=>!nearOpening(p[0],p[1]));
 const walls=COLONY.extension.walls,gates=['black','purple','iron','white','black'];
 let number=0;
 for(const road of networkRoads.values()){
  if(road.id.startsWith('main-'))continue;
  for(let i=0,d=road.from+9;d<road.to-9;i++,d+=ROAD_NETWORK.frontageSpacing){
   for(const side of [-1,1]){
    const n=number++,w=6.4+n%3*.35,depth=7.4+n%4*.45;
    const p=roadPlacement(road.id,d+(side===1?2:0),side*(road.width/2+w/2+1.5));
    if(i%5!==3&&footprintClear(p.x,p.z,w+1.9,depth+.7,p.angle)){
     COLONY.buildings.push({x:p.x,z:p.z,y:p.y,angle:p.angle,front:-side,width:w,depth,height:n%5===0?8.4:5.8+n%3*.45,
      wall:walls[n%walls.length],gate:gates[n%gates.length],cladding:n%7===0?'tiles':null,
      tank:n%7===0,balcony:.65,pipe:n%5===0,compact:true});
    }
    const edge=roadPlacement(road.id,d+4,side*(road.width/2+.7));
    if(!onNetwork(edge.x,edge.z,0)){
     if(i%2===0)L.trees.push([edge.x,edge.z,edge.y,true]);
     else L.poles.push([edge.x,edge.z,edge.y,edge.angle,side,true]);
    }
    if(i%3===1&&side===1&&road.width>=7){
     const car=roadPlacement(road.id,d-4,side*(road.width/2-.98));
     L.cars.push({...car,color:['#65716d','#a7a5a0','#8e7771'][i%3],compact:true});
    }
    if(i%5===3){
     const wall=roadPlacement(road.id,d+3,side*(road.width/2+.85));
     if(footprintClear(wall.x,wall.z,.26,5.5,wall.angle))
      L.boundary.push({...wall,length:5.5,height:1.25,color:'#b6a69a',network:true});
    }
   }
  }
 }
 for(const [id,along,offset,width,length,angle] of ROAD_NETWORK.ramps){
  const p=roadPlacement(id,along,offset);
  COLONY.ramps.push({x:p.x,z:p.z,y:p.y,yaw:p.angle,width,length,angle,direction:1});
 }
 if(FEATURES.stuntPark)for(const [x,z,width,length,angle,direction] of ROAD_NETWORK.stuntPark.ramps)
  COLONY.ramps.push({x,z,yaw:Math.PI/2,width,length,angle,direction});
}
// Photo planes face the street. The canvas renderer uses their base colours.
function surface(key,color,x,y,z,w,h,side){
 const p=box(color,x,y,z,w,h,.015,0,side*Math.PI/2);
 p.surface=key;
}
const radians=degrees=>degrees*Math.PI/180;
const parkRampMesh={vertices:[],faces:[],tints:[]},parkSolids=[],parkGroundWarnings=[];
let parkBuilt=false;
function inPalwalPark(x,z){
 return Math.abs(x-PALWAL_PARK.x)<=PALWAL_PARK.w/2&&Math.abs(z-PALWAL_PARK.z)<=PALWAL_PARK.d/2;
}
function parkGroundY(x,z){
 const park=PALWAL_PARK,dx=Math.abs(x-park.x),dz=Math.abs(z-park.z);
 const layer=dx<=park.pathWidth/2&&dz<=park.d/2-2?park.crossPathY:
  dz<=park.pathWidth/2&&dx<=park.w/2-2?park.pathY:park.grassY;
 return roadHeight(x,z)+layer;
}
function parkedVehicleGround(x,z){
 return parkBuilt&&inPalwalPark(x,z)?parkGroundY(x,z):roadHeight(x,z);
}
function snapParkProp(name,first,x,z,oldBottom){
 let bottom=Infinity;
 for(let i=first;i<world.length;i++){
  const p=world[i];
  const halfHeight=p.shape==='parkRamp'?0:p.shape==='leaf'?p.h*.53*(1+Math.sqrt(5))/Math.sqrt(10+2*Math.sqrt(5)):p.h/2;
  bottom=Math.min(bottom,p.y-halfHeight);
 }
 const ground=parkGroundY(x,z),offset=ground-bottom,gap=(oldBottom??bottom)-ground;
 if(Math.abs(gap)>PALWAL_PARK.snapWarning)parkGroundWarnings.push(name+' at ('+x.toFixed(2)+', '+z.toFixed(2)+') was '+Math.abs(gap).toFixed(3)+' m '+(gap>0?'above':'below')+' the ground.');
 for(let i=first;i<world.length;i++)world[i].y+=offset;
 return ground;
}
function parkRampProfile(r,along,side){
 const rise=along<r.length?along*r.slope:(r.length+PALWAL_PARK.rampRunout-along)*r.rise/PALWAL_PARK.rampRunout;
 const flank=(r.width/2+PALWAL_PARK.rampFlank-Math.abs(side))*r.rise/PALWAL_PARK.rampFlank;
 return Math.max(0,Math.min(rise,flank));
}
function buildParkRamp(r){
 r.slope=Math.tan(radians(r.angle));r.rise=r.slope*r.length;
 const {vertices,faces,tints}=parkRampMesh,half=r.width/2,outer=half+PALWAL_PARK.rampFlank,end=r.length+PALWAL_PARK.rampRunout;
 function panel(left,right,start,finish,reverse=false,tint=1){
  const i=vertices.length;
  vertices.push([left,parkRampProfile(r,start,left),start],[left,parkRampProfile(r,finish,left),finish],
   [right,parkRampProfile(r,finish,right),finish],[right,parkRampProfile(r,start,right),start]);
  if(reverse)faces.push([i,i+1,i+3],[i+1,i+2,i+3]);
  else faces.push([i,i+1,i+2],[i,i+2,i+3]);
  tints.push(tint,tint);
 }
 for(const [start,finish] of [[0,r.length],[r.length,end]]){
  const count=Math.ceil((finish-start)/PALWAL_PARK.boardWidth);
  for(let i=0;i<count;i++)panel(-half,half,mix(start,finish,i/count),mix(start,finish,(i+1)/count),false,i%PALWAL_PARK.boardTints.length);
 }
 panel(-outer,-half,0,r.length);panel(-outer,-half,r.length,end,true);
 panel(half,outer,0,r.length,true);panel(half,outer,r.length,end);
 const first=world.length;
 const surface=part('parkRamp','#a5744b',r.x,r.y||0,r.z,1,1,1,0,r.yaw);
 surface.parkRampReach=Math.hypot(end,outer);
 r.y=snapParkProp('Ramp',first,r.x,r.z);
}
function house(building){
 const {x,z,height:h,wall,gate,cladding,whiteBase,endFacing}=building;
 const w=endFacing?building.depth:building.width,d=endFacing?building.width:building.depth;
 const parts=gameState.group,first=parts.length,side=building.front??(endFacing?1:-Math.sign(x)),face=x+side*w/2;
 const trim='#eee3cf',metal='#454242';
 box(wall,x,h/2,z,w,h,d);
 box(trim,x,h,z,w+.16,.25,d+.18);
 box(wall,x+side*(w/2-.12),h+.33,z,.24,.66,d);
 const gateZ=z+side*d*.18;
 const entry=building.doorway||(building.name==='Balcony at start'?'peachEntry':gate);
 if(cladding)surface(cladding,'#a78b74',face+side*.02,1.48,z,d,2.96,side);
 if(whiteBase)box('#e5e0d6',face+side*.015,1.53,z,.055,3.05,d);
 if(gate){
  surface(entry,gate==='purple'?'#795977':'#332f30',face+side*.06,1.42,gateZ,entry==='peachEntry'?4.6:3.55,2.8,side);
  box(trim,face+side*.14,.1,gateZ,.45,.2,3.85);
 }
 function windowAt(y,wz){
  box('#594d45',face+side*.04,y,wz,.12,1.53,1.48);
  box('#45514f',face+side*.12,y,wz,.08,1.3,1.28).lit=true;
  if(cladding==='tiles')surface('grilledWindow',metal,face+side*.17,y,wz,1.32,1.36,side);
  for(const offset of [-.43,0,.43])
   box(metal,face+side*.18,y,wz+offset,.045,1.32,.034);
  box(trim,face+side*.12,y-.76,wz,.32,.095,1.63);
 }
 if(!whiteBase)windowAt(1.62,z-side*d*.29);
 for(let y=4.5;y<h;y+=3){
  windowAt(y,gateZ);if(!building.compact)windowAt(y,z-side*d*.29);
 }
 const bw=d*(building.balcony??.72),front=face+side*.85;
 box(trim,face+side*.4,3.08,z,1,.23,bw+.15);
 for(const y of building.compact?[3.48,4.08]:[3.43,3.75,4.08]){
  box(metal,front,y,z,.05,.045,bw);
  for(const end of [-1,1])box(metal,face+side*.45,y,z+end*bw/2,.8,.045,.05);
 }
 const bars=building.compact?4:6;
 for(let i=0;i<=bars;i++)box(metal,front,3.63,z+bw*(i/bars-.5),.055,.94,.055);
 if(building.tank){
  const tx=x-side*w*.19,tz=z+d*.24;
  cyl('#535450',tx,h+.78,tz,1.3,1.45,1.3);
  for(const y of [.3,.64,1,1.44])cyl('#666762',tx,h+y,tz,1.34,.065,1.34);
  cyl('#42453f',tx,h+1.55,tz,.8,.1,.8);
 }
 if(building.pipe){
  const pz=z+d*.46;
  cyl('#a89e8e',face+side*.14,h*.5,pz,.085,h,.085);
  box('#a69e8e',face+side*.1,1.67,pz-.43,.22,.48,.33);
  box('#687474',face+side*.23,1.72,pz-.43,.025,.16,.21);
 }
 if(endFacing||building.angle||building.y)turnParts(first,x,z,endFacing?-Math.PI/2:building.angle||0,building.y||0,parts);
}
function addHouseParts(building,parts){
 const previous=gameState.group;gameState.group=parts;
 try{house(building);}finally{gameState.group=previous;}
}
const awning=L.canopy;
const carWidth=1.73,carLength=3.95;
function wire(a,b){
 for(let j=0;j<6;j++){
  function point(t){return [mix(a[0],b[0],t),mix(a[1],b[1],t)-1.7*t*(1-t),mix(a[2],b[2],t)];}
  const u=point(j/6),v=point((j+1)/6);
  const dx=v[0]-u[0],dy=v[1]-u[1],dz=v[2]-u[2];
  box('#484640',(u[0]+v[0])/2,(u[1]+v[1])/2,(u[2]+v[2])/2,.027,Math.hypot(dx,dy,dz),.027,Math.atan2(dz,dy),0,-Math.atan2(dx,Math.hypot(dy,dz)));
 }
}
function gate(g,targetActor=null){
 const [x,z]=g.at, cs=Math.cos(g.angle),sn=Math.sin(g.angle);
 const prevGroup=gameState.group;if(targetActor)gameState.group=targetActor.parts;
 function beam(c,u,y,v,w,h,d){return box(c,x+u*cs+v*sn,y,z-u*sn+v*cs,w,h,d,0,g.angle);}
 const s=g.span;
 for(const sign of [-1,1])beam('#505a55',sign*s/2,2.18,0,.12,4.36,.14);
 beam('#384e44',0,4.23,0,s+.12,.36,.15);
 if(targetActor){
  for(let i=-3;i<=3;i++)beam(i%2?'#fff4d7':'#2a312e',i*.55,4.23,0,.48,.22,.19);
  gameState.group=prevGroup;
 }else label(g.label,x+sn*.09,4.23,z+cs*.09,1.5,.27,g.angle);
}
const speedBreakerList=[];
const raceGates=[];
// Moving models share the same primitive descriptions in both renderers.
const sceneryCells=new Map(),houseCells=new Map();
const districtCells=new Map(),emptyDistrictCell={props:emptyCell,solids:emptyCell,railway:null};
export function districtCell(key){
 if(!FEATURES.districts||osmLoaded)return emptyDistrictCell;
 let cell=districtCells.get(key);
 if(cell)return cell;
 cell=makeDistrictCell(cellColumn(key),cellRow(key),cellSize,districtRoadIndex.get(key)||emptyCell,footprintClear);
 districtCells.set(key,cell);
 if(districtCells.size>WORLD.stream.recipeCells)districtCells.delete(districtCells.keys().next().value);
 return cell;
}
const OPEN_WORLD={
 park:PALWAL_PARK,
 field:{x:150,z:465,w:64,d:54},
 lots:[[-85,380,26,22],[90,150,24,20],[195,300,26,24],[-315,235,28,22],[355,145,26,22],[-110,520,24,20],[85,340,22,18],[360,460,26,24]],
 trees:[]
};
function spotClear(x,z,r){
 if(onNetwork(x,z,-(r+1.5)))return false;
 if(FEATURES.stuntPark&&x>STUNT_PARK.minX-r-2&&x<STUNT_PARK.maxX+r+2&&z>STUNT_PARK.minZ-r-2&&z<STUNT_PARK.maxZ+r+2)return false;
 for(const b of COLONY.buildings){
  const dx=x-b.x,dz=z-b.z,c=Math.cos(b.angle||0),s=Math.sin(b.angle||0);
  const w=(b.endFacing?b.depth:b.width)/2+r+1.5,d=(b.endFacing?b.width:b.depth)/2+r+1.5;
  if(Math.abs(dx*c-dz*s)<w&&Math.abs(dx*s+dz*c)<d)return false;
 }
 return true;
}
function addWorldPart(p){world.push(p);}
function populateOpenWorld(){
 if(!FEATURES.chunkScenery)return;
 let s=(WORLD.seed+77)>>>0;
 const rand=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
 const prev=gameState.group;gameState.group=world;
 const addTree=(x,z,idx,park=false)=>{
  const sc=.85+(idx%4)*.11;
  cyl('#735f4a',x,1.7*sc,z,.3*sc,3.4*sc,.32*sc);
  const col=['#526b40','#6d8247','#637c41','#7c9154'][idx%4];
  leaf(col,x,3.8*sc,z,2.8*sc,2.4*sc,2.8*sc,0,idx*.9);
  const tree=[x,z,0];if(park)tree.push(true);OPEN_WORLD.trees.push(tree);
 };
 const addBush=(x,z,idx)=>{
  const sc=.7+rand()*.65;
  leaf(['#4e6e3a','#618146','#6f8f4e'][idx%3],x,.42*sc,z,1.35*sc,.9*sc,1.35*sc,0,rand()*TAU);
 };
 // 1. Palwal Park
 const pk=OPEN_WORLD.park;
 if(spotClear(pk.x,pk.z,2)){
  parkBuilt=FEATURES.parkTerrainFixes;
  if(parkBuilt){
   const layer=(color,top,w,d)=>{const p=box(color,pk.x,top-pk.layerDepth/2,pk.z,w,pk.layerDepth,d);p.parkGround=true;};
   layer('#78944f',pk.grassY,pk.w,pk.d);
   layer('#cbbb9f',pk.pathY,pk.w-4,pk.pathWidth);
   layer('#cbbb9f',pk.crossPathY,pk.pathWidth,pk.d-4);
  }else{
   box('#78944f',pk.x,.012,pk.z,pk.w,.018,pk.d);
   box('#cbbb9f',pk.x,.018,pk.z,pk.w-4,.016,3.4);
   box('#cbbb9f',pk.x,.018,pk.z,3.4,.016,pk.d-4);
  }
  // Park gazebo
  for(const sx of [-2.4,2.4])for(const sz of [-2.4,2.4]){
   const first=world.length,post=cyl('#d8ccb8',pk.x+sx,1.45,pk.z+sz,.18,2.9,.18);
   if(parkBuilt){snapParkProp('Gazebo post',first,post.x,post.z);parkSolids.push(post);}
  }
  part('roof','#a65341',pk.x,3.45+(parkBuilt?parkGroundY(pk.x+2.4,pk.z+2.4):0),pk.z,6.2,1.5,6.2);
  // Park benches
  for(const [bx,bz] of [[-11,-7],[11,-7],[-11,7],[11,7]]){
   const first=world.length,x=pk.x+bx,z=pk.z+bz,b=box('#7c5a3f',x,.42,z,2.1,.18,.65);
   if(parkBuilt){
    for(const side of [-1,1])box('#5d4737',x+side*.76,.17,z,.16,.34,.55);
    snapParkProp('Bench',first,x,z,b.y-b.h/2);
    parkSolids.push(b);
   }
  }
  // Low park perimeter walls with wide 12m openings
  for(const side of [-1,1]){
   const segW=(pk.w-12)/2,segD=(pk.d-12)/2;
   for(const end of [-1,1]){
    L.boundary.push({x:pk.x+end*(6+segW/2),z:pk.z+side*pk.d/2,length:segW,height:1.05,color:'#b9ae9c',network:true,angle:Math.PI/2,y:0});
    L.boundary.push({x:pk.x+side*pk.w/2,z:pk.z+end*(6+segD/2),length:segD,height:1.05,color:'#b9ae9c',network:true,angle:0,y:0});
    const first=world.length,a=box('#b9ae9c',pk.x+end*(6+segW/2),.52,pk.z+side*pk.d/2,segW,1.05,.28);
    if(parkBuilt)L.boundary[L.boundary.length-2].y=snapParkProp('Perimeter wall',first,a.x,a.z);
    const second=world.length,b=box('#b9ae9c',pk.x+side*pk.w/2,.52,pk.z+end*(6+segD/2),.28,1.05,segD);
    if(parkBuilt)L.boundary[L.boundary.length-1].y=snapParkProp('Perimeter wall',second,b.x,b.z);
   }
  }
  for(let i=0;i<8;i++){
   const a=i*TAU/8,tx=pk.x+Math.cos(a)*(pk.w*.36),tz=pk.z+Math.sin(a)*(pk.d*.36);
   const first=world.length;
   addTree(tx,tz,i,parkBuilt);
   if(parkBuilt){
    snapParkProp('Tree',first,tx,tz);
    parkSolids.push(world[first]);
   }
   const bush=world.length;
   addBush(tx+2.2,tz-1.5,i);
   if(parkBuilt)snapParkProp('Bush',bush,tx+2.2,tz-1.5);
  }
 }
 // 2. Small Play Field
 const fl=OPEN_WORLD.field;
 if(spotClear(fl.x,fl.z,2)){
  box('#7f9b54',fl.x,.012,fl.z,fl.w,.018,fl.d);
  box('#bfa67a',fl.x,.016,fl.z,5.5,.018,22);
  addSurfaceZone('dirt',fl.x,fl.z,4.5,12,0);
  for(const sx of [-1,1])for(const sz of [-1,1]){
   addTree(fl.x+sx*(fl.w/2-3),fl.z+sz*(fl.d/2-3),sx+sz+4);
   addBush(fl.x+sx*(fl.w/2-6),fl.z+sz*(fl.d/2-2),sx+sz+7);
  }
 }
 // 3. Empty Lots & Open Plots
 OPEN_WORLD.lots.forEach(([lx,lz,lw,ld],li)=>{
  if(!spotClear(lx,lz,3))return;
  box('#bfa67a',lx,.013,lz,lw,.016,ld);
  addSurfaceZone('dirt',lx,lz,lw*.48,ld*.48,0);
  // Two partial L-shaped boundary walls leaving wide access
  L.boundary.push({x:lx,z:lz-ld/2,length:lw*.65,height:1.3,color:'#b5a495',network:true,angle:Math.PI/2,y:0});
  box('#b5a495',lx,.65,lz-ld/2,lw*.65,1.3,.28);
  L.boundary.push({x:lx-lw/2,z:lz,length:ld*.55,height:1.3,color:'#b5a495',network:true,angle:0,y:0});
  box('#b5a495',lx-lw/2,.65,lz,.28,1.3,ld*.55);
  // Small brick stack in corner of lot
  box('#a85942',lx-lw*.32,.45,lz-ld*.32,2.2,.9,1.4);
  addBush(lx+lw*.34,lz-ld*.3,li);
 });
 // 4. Seeded trees & bushes across open terrain
 let tCount=0,bCount=0;
 for(let i=0;i<620;i++){
  const ang=rand()*TAU,dist=36+rand()*(WORLD.originalRadius-112);
  const x=WORLD.center[0]+Math.cos(ang)*dist,z=WORLD.center[1]+Math.sin(ang)*dist;
  if(!spotClear(x,z,3.4))continue;
  if(Math.abs(x-pk.x)<pk.w/2+4&&Math.abs(z-pk.z)<pk.d/2+4)continue;
  if(Math.abs(x-fl.x)<fl.w/2+4&&Math.abs(z-fl.z)<fl.d/2+4)continue;
  if(i%5<2&&tCount<190){
   if(OPEN_WORLD.trees.some(([tx,tz])=>(tx-x)**2+(tz-z)**2<144))continue;
   addTree(x,z,tCount++);
  }else if(bCount<260){
   addBush(x,z,bCount++);
  }
 }
 gameState.group=prev;
}
function buildWorldActors(){
 populateOpenWorld();
 rebuildSceneryCells();
 const networkResidents=ROAD_NETWORK.residents.map(([kind,id,along,offset,range,period])=>{
  const p=roadPlacement(id,along,offset);return [kind,p.x,p.z,range,period,p.angle];
 });
 if(FEATURES.npcs)for(const spec of [...LIFE.actors.slice(0,LIFE.max),...networkResidents]){
  const [kind,x,z]=spec,a=actor(kind);a.spec=spec;a.x=x;a.z=z;a.cooldown=0;residents.push(a);gameState.group=a.parts;
  const kid=kind==='kid',cycle=kind==='cycle',scale=kid?.7:1,base=cycle?.45:0;
  if(kind==='dog'){
   box('#926b45',0,.46,0,.33,.36,.7);box('#a17b51',0,.68,-.32,.28,.31,.3);
   box('#634a34',0,.62,-.53,.18,.11,.14);box('#8e6d48',0,.62,.39,.08,.34,.09,.55);
   for(const dx of [-.12,.12])for(const dz of [-.23,.23])box('#795c43',dx,.2,dz,.075,.38,.08).stride=dx*dz>0?1:-1;
  }else{
   const shirt=cycle?'#648496':kid?(residents.length%2?'#b77445':'#719c83'):'#a48185';
   box(shirt,0,base+1.13*scale,0,.44*scale,.65*scale,.27*scale);
   leaf('#b38968',0,base+1.61*scale,0,.32*scale,.4*scale,.32*scale);
   for(const side of [-1,1]){
    box('#4a5254',side*.12*scale,base+.44*scale,0,.15*scale,.83*scale,.17*scale).stride=side;
    box(shirt,side*.26*scale,base+1.13*scale,cycle?-.1:0,.13*scale,.53*scale,.14*scale,cycle?-.7:0).stride=-side;
   }
   if(cycle){
    for(const dz of [-.51,.51]){
     cyl('#343b38',0,.32,dz,.63,.075,.63,0,0,Math.PI/2);
     cyl('#adb6aa',0,.32,dz,.47,.082,.47,0,0,Math.PI/2);
    }
    box('#54796d',0,.53,0,.09,.09,.89,-.3);box('#655344',0,.81,.18,.24,.07,.28);
    box('#828980',0,.74,-.44,.07,.82,.07,-.15);box('#535959',0,1.12,-.48,.48,.06,.08);
   }
  }
  for(const p of a.parts)p.restPitch=p.rx;
 }
 const networkCoins=ROAD_NETWORK.coins.map(([id,along,offset])=>{const p=roadPlacement(id,along,offset);return [p.x,p.z];});
 const allCoinSpots=[...EXTRAS.coins,...networkCoins,...(EXTRAS.extraCoins||[])];
 coins=FEATURES.collectibles?allCoinSpots.map(([x,z],idx)=>{
  const a=actor('coin');a.coinIndex=idx;a.x=x;a.z=z;a.baseY=roadHeight(x,z);a.y=a.baseY+1;gameState.group=a.parts;
  cyl('#e9ac37',0,0,0,.48,.085,.48,Math.PI/2);
  cyl('#ffd876',0,0,0,.33,.094,.33,Math.PI/2);return a;
 }):[];
 if(FEATURES.uniqueJumps){
  gameState.group=world;
  for(const j of JUMPS){
   const r=j.ramp;
   const yaw=r?r.yaw:Math.atan2(j.landing[0]-j.start[0],j.start[1]-j.landing[1]);
   const [sx,sz]=j.start;
   for(const side of [-1.7,1.7]){
    const cx=sx+Math.cos(yaw)*side,cz=sz-Math.sin(yaw)*side;
    const first=world.length;
    cone('#f09d38',cx,roadHeight(cx,cz)+.36,cz,.34,.72,.34);
    if(j.ramp?.park&&parkBuilt)snapParkProp('Ramp marker',first,cx,cz);
   }
  }
 }
}
function rebuildSceneryCells(){
 sceneryCells.clear();houseCells.clear();
 if(FEATURES.streamedWorld)for(const building of COLONY.buildings)addToCell(houseCells,cellAt(building.x,building.z),building);
 for(const p of world)addToCell(sceneryCells,cellAt(p.x,p.z),p);
 for(const z0 of WORLD_ZONES){
  if(onNetwork(z0.x,z0.z,-2))continue;
  const p={shape:'box',color:z0.surf.color,x:z0.x,y:.012,z:z0.z,w:z0.rx*1.55,h:.018,d:z0.rz*1.55,rx:0,ry:z0.sin?Math.atan2(z0.sin,z0.cos):0,rz:0};
  addToCell(sceneryCells,cellAt(p.x,p.z),p);
 }
}
const actors=[];
let updateRailwayShuttle;
function actor(kind,parts=[],opacity=1){
 const a={kind,parts,opacity,x:0,y:0,z:0,yaw:0,pitch:0,roll:0,pivot:0,visible:true};
 actors.push(a);return a;
}
const residents=[];
function makePool(kind,count,color,shape,w,h,d,opacity=1){
 return Array.from({length:count},()=>{
  const a=actor(kind,[],opacity);gameState.group=a.parts;part(shape,color,0,0,0,w,h,d);a.visible=false;a.size=1;return a;
 });
}
function buildEffectsAndResidents(){
 if(DISTRICT_ENABLED.rail!==false){
  updateRailwayShuttle=buildRailwayShuttle(kind=>{
   const car=actor('railway-'+kind);gameState.group=car.parts;return car;
  },box,part);
  updateRailwayShuttle?.(0,districtsAvailable());
 }
 dust=makePool('dust',FEATURES.particles?FX.maxDust:0,'#b2a58d','leaf',.22,.14,.21);
 grassPool=makePool('grassPart',FEATURES.particles?12:0,'#6d9142','leaf',.2,.13,.2);
 mudPool=makePool('mudPart',FEATURES.particles?10:0,'#5a4834','leaf',.24,.15,.24,.85);
 smoke=makePool('smoke',FEATURES.drift&&FEATURES.particles?FX.maxDust:0,'#d6d1c8','leaf',.35,.21,.35,.48);
 marks=makePool('mark',FEATURES.skidMarks?FX.maxSkids:0,'#736d62','box',.135,.008,.5);
 rainPool=FEATURES.weather?makePool('rain',QUALITY.presets.High.rainCount,'#cbe5f6','box',.022,.74,.022,.62):[];
 for(const r of rainPool){r.ox=(Math.random()-.5)*WEATHER.rain.areaX*2;r.oz=(Math.random()-.5)*WEATHER.rain.areaZ*2;r.oy=Math.random()*WEATHER.rain.topY;}
 splashPool=FEATURES.weather?makePool('splash',QUALITY.presets.High.splashCount,'#d8eef8','box',.24,.022,.24,.55):[];
 gameState.smokeCursor=0;
 smokeWait=0;
 dustCursor=0;
 grassCursor=0;
 mudCursor=0;
 gameState.markCursor=0;
 splashCursor=0;
 dustWait=0;
 markWait=0;
 trailPools=[dust,grassPool,mudPool,marks,smoke];
 effectPools=[dust,grassPool,mudPool,marks,smoke,rainPool,splashPool];
 secretFound=FEATURES.easterEggs&&settingsLoad(EASTER_EGGS.key,false);
 if(FEATURES.laneLifeV2){
  LANE_LIFE.kites.forEach(([x,y,z],i)=>{
   const a=lifeActor('kite',x,y,z,LANE_LIFE.densityTiers[i%3]);
   box(['#e45b45','#f0bc4e','#9065bc'][i%3],0,0,0,.53,.53,.025,0,0,Math.PI/4);
   box('#fff1ce',0,-.53,0,.028,.58,.025,0,0,.22);
   a.yaw=.28+i*.4;
  });
  LANE_LIFE.wireIndices.forEach((wire,i)=>{
   const segment=L.wires[wire];if(!segment)return;
   const [a,b]=segment,t=.35+(i%3)*.14;
   const bird=lifeActor('perchedBird',mix(a[0],b[0],t),mix(a[1],b[1],t)+.12,mix(a[2],b[2],t),LANE_LIFE.densityTiers[i%3]);
   leaf('#384650',0,.08,0,.2,.22,.37);
   leaf('#555e68',0,.18,-.15,.15,.16,.16);
   cone('#d3a557',0,.17,-.25,.07,.12,.07,-Math.PI/2);
   bird.leftWing=box('#59636a',-.14,.08,.01,.25,.035,.16);
   bird.rightWing=box('#59636a',.14,.08,.01,.25,.035,.16);
  });
  LANE_LIFE.clothes.forEach(([x,y,z],i)=>{
   lifeActor('clothes',x,y,z,LANE_LIFE.densityTiers[i%3]);
   box('#624945',0,0,0,.023,.023,2);
   box('#d27365',0,-.3,-.5,.035,.57,.58);
   box('#e4d8ad',0,-.24,.18,.035,.46,.53);
   box('#7395ae',0,-.27,.69,.035,.52,.32);
  });
  lifeActor('cat',...LANE_LIFE.cat);
  leaf('#c88753',0,.16,0,.26,.28,.51);
  leaf('#cb905f',0,.31,-.21,.23,.24,.23);
  for(const dx of [-.07,.07])cone('#87553d',dx,.46,-.21,.09,.15,.09);
  box('#a96c49',0,.23,.31,.065,.07,.36,-.44);
  lifeActor('tanker',...LANE_LIFE.tanker);
  box('#364c4b',0,.55,0,1.76,.3,4.22);
  box('#4e9493',0,1.13,1.53,1.72,1.25,1.1);
  box('#a5cbd2',0,1.43,2.09,1.42,.4,.025);
  cyl('#b6bec0',0,1.39,-.58,1.6,2.72,1.6,Math.PI/2);
  for(const dx of [-.79,.79])for(const dz of [-1.35,1.25])cyl('#303837',dx,.42,dz,.73,.23,.73,0,0,Math.PI/2);
  for(let i=0;i<2;i++){
   const kid=lifeActor('cricketer',3.5,.05,LANE_LIFE.cricketZ+i*5);
   kid.yaw=i?0:Math.PI;
   const shirt=i?'#6b9aac':'#cf9857';
   box(shirt,0,.82,0,.33,.44,.22);leaf('#ad7c58',0,1.17,0,.25,.26,.24);
   for(const side of [-1,1])box('#41525a',side*.1,.3,0,.13,.58,.14);
   kid.arm=box(shirt,.25,.82,-.1,.12,.37,.12,-.38);
   if(i)kid.bat=box('#b98a5b',.29,.48,-.23,.1,.55,.08,-.4);
   for(const dx of [-.12,0,.12])box('#d4b788',dx-.48,.22,.34,.038,.44,.038);
  }
  cricketBall=lifeActor('cricketBall',3.4,.065+LANE_LIFE.ballRadius,LANE_LIFE.cricketZ);
  leaf('#a63831',0,0,0,LANE_LIFE.ballRadius*2,LANE_LIFE.ballRadius*2,LANE_LIFE.ballRadius*2);
  box('#eacda2',0,0,0,.025,LANE_LIFE.ballRadius*1.9,LANE_LIFE.ballRadius*1.9);
 }
 if(FEATURES.easterEggs){
  const c=EASTER_EGGS.coin;
  secretCoin=lifeActor('secretCoin',c.x,c.height,c.z);
  cyl('#ffca35',0,0,0,.45,.07,.45,Math.PI/2);cyl('#ffeaa2',0,0,.041,.29,.023,.29,Math.PI/2);
 }
 gameState.group=world;
}
function emitTrail(pool,item,life,s=p1){
 const a=pool[item%Math.max(1,Math.ceil(pool.length*(quality.particleScale??1)))];a.visible=true;a.life=life;a.age=0;a.size=1;
 a.x=s.x-Math.sin(s.heading)*.88;a.z=s.z+Math.cos(s.heading)*.88;a.y=roadHeight(a.x,a.z)+.061;a.yaw=-s.heading;
}
function advanceTrails(dt){
 for(const pool of trailPools)for(const a of pool)if(a.visible){
  a.age+=dt;if(a.age>=a.life){a.visible=false;continue;}
  if(a.kind==='dust'||a.kind==='grassPart'||a.kind==='mudPart'){a.y+=dt*FX.drift;a.size=1-a.age/a.life;}
  if(a.kind==='smoke'){a.visible=quality.particles;a.y+=dt*FX.drift;a.size=.55+2*a.age/a.life;}
 }
 dustWait-=dt;markWait-=dt;smokeWait-=dt;
 if(gameState.walking||gameState.stunt.air||gameState.stunt.height>.1||gameState.stunt.crash)return;
 const surf=surfaceAt(p1.x,p1.z),kmh=Math.abs(gameState.velocity)*3.6,aboveSkid=Math.abs(gameState.stunt.slipAngle||0)>=DRIFT.skidThreshold;
 if(driftActive&&aboveSkid&&quality.particles&&smoke.length&&smokeWait<=0){
  emitTrail(smoke,gameState.smokeCursor++,DRIFT.smokeLife);smokeWait=DRIFT.smokeInterval;
 }
 if(!driftActive&&quality.particles&&dustWait<=0){
  if(surf.particles==='mud'&&mudPool.length&&kmh>8){emitTrail(mudPool,mudCursor++,FX.dustLife);dustWait=FX.dustInterval*.85;}
  else if(surf.particles==='grass'&&grassPool.length&&kmh>10){emitTrail(grassPool,grassCursor++,FX.dustLife);dustWait=FX.dustInterval*.95;}
  else if(dust.length&&kmh>(surf.particles==='dirt'?10:FX.dustMinKmh)){emitTrail(dust,dustCursor++,FX.dustLife);dustWait=FX.dustInterval;}
 }
 if(marks.length&&markWait<=0&&((driftActive&&aboveSkid)||(kmh>FX.skidMinKmh&&pressed('KeyB')&&aboveSkid))){
  emitTrail(marks,gameState.markCursor++,FX.skidLife);markWait=FX.skidInterval;
 }
}
const lifeActors=[];
function lifeActor(kind,x,y,z,minQuality=0){
 const a=actor(kind);a.laneLife=true;a.x=a.baseX=x;a.y=a.baseY=y;a.z=a.baseZ=z;
 a.minQuality=minQuality;a.flight=0;a.visible=false;gameState.group=a.parts;lifeActors.push(a);return a;
}
let cricketBall=null,secretCoin=null,ballCooldown=0;
function buildLandmarkGates(){
 for(const spec of [L.finish,{at:L.spawn,angle:Math.PI,span:LANE_WIDTH-.2,label:'START'}]){
  const ga=actor('raceGate');ga.visible=false;gate(spec,ga);raceGates.push(ga);
 }
}
const stationRings=[],activityStartRings=[],powerCutLanterns=[];
const fuelPumps=[],fuelPumpSolids=[];
const districtStation={...DISTRICTS.station,expanded:true};
const proceduralStations=[...ECONOMY.stations,districtStation];
const proceduralPumps=[...ECONOMY.pumps,DISTRICTS.pump];
const districtSchool=DISTRICTS.areas.find(area=>area.id==='school');
export const districtsAvailable=()=>FEATURES.districts&&!osmLoaded;
export const worldStations=()=>districtsAvailable()?proceduralStations:ECONOMY.stations;
let activityTargetRing=null;
function buildServiceMarkers(){
 {
  gameState.group=world;
  if(FEATURES.economy){
   for(const st of worldStations()){
    const gy=roadHeight(st.x,st.z);
     {
     const col=st.kind==='repair'?'#3b729c':'#437a57';
     box('#e9dec6',st.x,gy+1.4,st.z,3.6,2.8,3.8);
     box(col,st.x,gy+2.95,st.z,4.1,.34,4.2);
     box('#fff2cf',st.x,gy+1.25,st.z,3.66,.35,3.86);
    }
    const r=actor('stationRing_'+st.id);r.x=st.x;r.y=gy+.07;r.z=st.z;r.visible=true;gameState.group=r.parts;
    cyl(st.color,0,0,0,ECONOMY.shopTriggerRadius*.45,.04,ECONOMY.shopTriggerRadius*.45);
    stationRings.push({st,actor:r});gameState.group=world;
   }
  }
  if(FEATURES.activities){
   for(const key of ['delivery','driftZone','longJump','wheelieChallenge']){
    const act=ACTIVITIES[key];
    const r=actor('actRing_'+key);r.x=act.x;r.y=roadHeight(act.x,act.z)+.08;r.z=act.z;r.visible=true;gameState.group=r.parts;
    cyl(act.color,0,0,0,2.8,.05,2.8);cone(act.color,0,1.45,0,.6,1.2,.6,Math.PI);
    activityStartRings.push({key,spec:act,actor:r});gameState.group=world;
   }
   activityTargetRing=actor('actTarget');activityTargetRing.visible=false;gameState.group=activityTargetRing.parts;
   cyl('#ffd479',0,.09,0,3.2,.06,3.2);box('#ff7b3b',0,1.1,0,.75,.75,.75);
   gameState.group=world;
  }
  if(FEATURES.livingWorld){
   for(const dz of [LIVING_WORLD.schoolZone.minZ,LIVING_WORLD.schoolZone.maxZ]){
    for(let x=-3.6;x<=3.6;x+=1.2)box('#f3c63f',x,roadHeight(x,dz)+.05,dz,.58,.03,1.8);
   }
   const szZ=LIVING_WORLD.schoolZone.minZ;
   cyl('#525b58',-LANE_HALF-.25,1.4,szZ,.09,2.8,.09);
   box('#f3c63f',-LANE_HALF-.25,2.6,szZ,.88,.88,.08);
   for(let b=0;b<LIVING_WORLD.powerCut.blockCount;b++){
    for(const dz of [36,88]){
     const lz=b*LIVING_WORLD.powerCut.blockLength+dz,lx=b%2?-LANE_HALF+.5:LANE_HALF-.5;
     const lan=actor('diya_'+b+'_'+dz);lan.blockId=b;lan.x=lx;lan.z=lz;lan.y=roadHeight(lx,lz)+.28;lan.visible=false;gameState.group=lan.parts;
     cyl('#ffd05b',0,0,0,.38,.36,.38);box('#fff3bd',0,.26,0,.22,.22,.22);
     powerCutLanterns.push(lan);gameState.group=world;
    }
   }
  }
 }
 gameState.group=world;
}
function setupSky(){
 // The sky is painted behind both renderers. Deterministic cloud shapes keep the
 // horizon calm while the camera turns.
 sky=document.createElement('canvas');
 sky.className='world';
 document.body.insertBefore(sky,byId('view'));
 skyCtx=sky.getContext('2d');
 gameState.dayIndex=0;
 fade=1;
 light=LIGHTING.presets[0].slice();
 fromLight=light.slice();
 gameState.weatherIndex=0;
 rainAmount=0;
 fogAmount=0;
 gameState.festivalIndex=0;
}
function blendColor(a,b,t){
 return [16,8,0].reduce((v,shift)=>v+(Math.round(mix((a>>shift)&255,(b>>shift)&255,t))<<shift),0);
}
function cssColor(n){return '#'+n.toString(16).padStart(6,'0');}
function updateAmbientLabels(){
 byId('day').textContent=tr(['Day','Sunset','Night'][gameState.dayIndex]);
 byId('weatherBtn').textContent=tr(WEATHER.modes[gameState.weatherIndex]);
 byId('festivalBtn').textContent=tr(gameState.festivalIndex?FESTIVAL.modes[gameState.festivalIndex]:'Festival');
 syncRadioUI();
 byId('touchWalk').textContent=tr(gameState.walking?'Bike':'Walk');
}
function cycleDay(){
 if(!FEATURES.timeOfDay)return;
 fromLight=light.slice();fade=0;gameState.dayIndex=(gameState.dayIndex+1)%LIGHTING.presets.length;
 byId('day').textContent=tr(['Day','Sunset','Night'][gameState.dayIndex]);
}
function effectiveLight(out){
 const base=LIGHTING.presets[gameState.dayIndex];
 for(let i=0;i<7;i++){
  let val=fade<1?(i<4?blendColor(fromLight[i],base[i],fade):mix(fromLight[i],base[i],fade)):base[i];
  if(FEATURES.weather&&rainAmount>0){
   const rs=WEATHER.rain.sky;
   if(i<4)val=blendColor(val,rs[i],rainAmount*.78);
   else if(i<6)val=mix(val,rs[i],rainAmount*.75);
  }
  if(FEATURES.weather&&fogAmount>0){
   const fs=WEATHER.fog.sky;
   if(i<4)val=blendColor(val,fs[i],fogAmount*.72);
   else if(i<6)val=mix(val,fs[i],fogAmount*.6);
  }
  out[i]=val;
 }
}
function advanceLight(dt){
 const prevFade=fade,prevRain=rainAmount,prevFog=fogAmount;
 if(fade<1)fade=Math.min(1,fade+dt/LIGHTING.transition);
 const targetRain=FEATURES.weather&&gameState.weatherIndex===1?1:0;
 const targetFog=FEATURES.weather&&gameState.weatherIndex===2?1:0;
 const wRate=dt/WEATHER.transition;
 rainAmount=rainAmount<targetRain?Math.min(targetRain,rainAmount+wRate):Math.max(targetRain,rainAmount-wRate);
 fogAmount=fogAmount<targetFog?Math.min(targetFog,fogAmount+wRate):Math.max(targetFog,fogAmount-wRate);
 const changed=prevFade!==fade||prevRain!==rainAmount||prevFog!==fogAmount;
 if(changed){effectiveLight(light);gameState.skyDirty=true;paintSky(innerWidth,innerHeight);}
 return changed;
}
function setupLighting(){
 gameState.skyDirty=true;
}
function paintSky(w,h){
 gameState.skyDirty=false;
 if(sky.width!==w||sky.height!==h){sky.width=w;sky.height=h;}
 const c=skyCtx,g=c.createLinearGradient(0,0,0,h*.7);
 g.addColorStop(0,cssColor(light[0]));g.addColorStop(.62,cssColor(light[1]));g.addColorStop(1,cssColor(light[2]));
 c.fillStyle=g;c.fillRect(0,0,w,h);
}
function resetExtras(preserveSave=false){
 gameState.runGhost=gameState.record?.samples;gameState.runSamples=[];gameState.lastSample=-Infinity;gameState.nextGhost=0;gameState.notice=gameState.laneTime=0;
 if(!preserveSave)gameState.pickups=0;
 for(const a of coins)a.visible=!preserveSave||!progressState.collectibles.has(a.coinIndex);
 gameState.pickups=progressState.collectibles.size;
 for(const a of lifeActors)a.flight=0;ballCooldown=0;
 for(const a of residents){a.cooldown=0;a.scaredTimer=0;a.scaredSide=0;}
 for(const t of trafficActors){t.x=t.baseX;t.z=t.startZ;t.along=t.alongStart;t.cooldown=0;t.dodgeTimer=0;t.visible=false;}
 for(const r of rainPool)r.visible=false;
 for(const s of splashPool)s.visible=false;
 if(ghost)ghost.visible=false;
 updateExtras(0);
 if(ghost){gameState.runSamples.push(stamp());gameState.lastSample=0;}
}
function laneNear(x,z,s,r){const dx=x-s.x,dz=z-s.z;return dx*dx+dz*dz<r*r;}
function advanceLaneLife(dt){
 if(!lifeActors.length)return;
 const twoP=isTwoPlayer(),scale=quality.laneLifeScale;
 ballCooldown=Math.max(0,ballCooldown-dt);
 const wind=Math.sin(gameState.laneTime*LANE_LIFE.wind),batting=Math.sin(gameState.laneTime*TAU/LANE_LIFE.ballPeriod);
 const px=playerX(),pz=playerZ(),distance=LANE_LIFE.distance,limit=distance**2;
 for(const a of lifeActors){
  const dx=a.baseX-px,dz=a.baseZ-pz;
  const showDetail=scale>=a.minQuality;
  a.visible=showDetail&&(dx*dx+dz*dz<limit||(twoP&&laneNear(a.baseX,a.baseZ,p2,distance)));
  if(a===secretCoin&&secretFound)a.visible=false;
  if(!a.visible){a.flight=0;continue;}
  switch(a.kind){
   case 'kite':
    a.x=a.baseX+LANE_LIFE.kiteSway*Math.sin(gameState.laneTime*LANE_LIFE.wind+a.baseZ);
    a.y=a.baseY+.7*wind;a.roll=.3*wind;break;
   case 'perchedBird':{
    const near=(!gameState.walking&&laneNear(a.baseX,a.baseZ,p1,LANE_LIFE.perchRadius))||(twoP&&laneNear(a.baseX,a.baseZ,p2,LANE_LIFE.perchRadius));
    if(dt&&near&&!a.flight)a.flight=dt;
    else if(a.flight)a.flight+=dt;
    if(a.flight>=LANE_LIFE.flightSeconds)a.flight=0;
    const t=a.flight,f=t/LANE_LIFE.flightSeconds;
    a.x=a.baseX+Math.sin(f*Math.PI)*t*1.1;
    a.z=a.baseZ+Math.sin(f*Math.PI)*t*LANE_LIFE.flightSpeed;
    a.y=a.baseY+Math.sin(f*Math.PI)*3.3;
    const flap=t?Math.sin(t*26)*.85:0;a.leftWing.rz=-flap;a.rightWing.rz=flap;
    break;
   }
   case 'clothes': a.roll=wind*LANE_LIFE.clothesSway;break;
   case 'cat': a.yaw=wind*.18;break;
   case 'cricketer':
    a.arm.rx=-.38+batting*.65;if(a.bat)a.bat.rx=a.arm.rx;break;
   case 'cricketBall':
    a.x=a.baseX-2.4*Math.abs(batting);a.z=a.baseZ+2.5+2.4*batting;
    a.pitch=gameState.laneTime*9;break;
   case 'secretCoin':
    a.yaw=gameState.laneTime*EXTRAS.coinSpin;a.y=a.baseY+EXTRAS.coinBob*Math.sin(gameState.laneTime*3);break;
  }
 }
 if(!dt||!started)return;
 checkLaneContact(p1,!gameState.walking);
 if(twoP)checkLaneContact(p2,true);
}
function checkLaneContact(s,riding){
 if(!riding||s.stunt.crash)return;
 if(cricketBall?.visible&&!ballCooldown&&s.stunt.height<.3&&Math.abs(s.velocity)>1&&laneNear(cricketBall.x,cricketBall.z,s,LANE_LIFE.ballContact)){
  s.velocity*=LANE_LIFE.ballSlow;ballCooldown=LANE_LIFE.ballCooldown;gameState.notice=LIFE.notice;
  showToast('Careful!',undefined,'warning','careful');
 }
 if(secretCoin?.visible&&laneNear(secretCoin.x,secretCoin.z,s,EASTER_EGGS.coin.radius)&&Math.abs(.95+s.stunt.height-secretCoin.y)<EASTER_EGGS.coin.radius){
  secretFound=true;secretCoin.visible=false;settingsSave(EASTER_EGGS.key,true);
  if(FEATURES.garage){
   if(!garageData.unlocked.includes(EASTER_EGGS.item.id))garageData.unlocked.push(EASTER_EGGS.item.id);
   saveGarage();showToast('Hidden Gold unlocked in Garage',undefined,'success');
  }else{
   achievementsUnlocked.add(EASTER_EGGS.badge.id);saveAchievements();showToast('Hidden Gold badge unlocked',undefined,'success');
  }
  effect('pickup');sendPhoneEvent('coin',s===p1?1:2);
 }
}
function trafficContact(t,x,z){
 const dx=x-t.x,dz=z-t.z,cos=Math.cos(t.yaw),sin=Math.sin(t.yaw);
 return Math.abs(dx*cos-dz*sin)<t.spec.width/2+.38&&Math.abs(dx*sin+dz*cos)<t.spec.length/2+.65;
}
function updateTraffic(dt){
 if(!FEATURES.traffic||!trafficActors.length)return;
 const count=trafficActors.length,activeLimit=Math.round(count*quality.trafficScale);
 const pz=playerZ(),px=playerX(),split=isTwoPlayer();
 for(let i=0;i<count;i++){
  const t=trafficActors[i],spec=t.spec;
  const active=i<activeLimit;
  if(!active){t.visible=false;continue;}
  if(t.road){
   if(FEATURES.livingWorld&&(t.trafficType==='milkman'||t.trafficType==='cart')){
    const road=t.road,span=road.to-road.from;
    if(t.vendorStopTimer>0){
     t.vendorStopTimer=Math.max(0,t.vendorStopTimer-dt);
     t.yaw=t.roadPose.angle+Math.PI/2;
    }else{
     const step=spec.speed*dt;
     t.along=road.from+((t.along-road.from+step)%span+span)%span;
     t.vendorDist=(t.vendorDist||0)+step;
     if(t.vendorDist>=LIVING_WORLD.vendors.stopEveryDist){
      t.vendorDist=0;t.vendorStopTimer=LIVING_WORLD.vendors.stopSeconds;
      if(Math.hypot(t.x-px,t.z-pz)<=LIVING_WORLD.vendors.bellRadius)effect('bell');
     }
     const p=roadPoint(road,t.along,t.roadPose);
     t.x=p.x+Math.cos(p.angle)*t.offset;t.z=p.z-Math.sin(p.angle)*t.offset;t.y=p.y;
     t.yaw=p.angle+Math.PI;
    }
   }else{
    const road=t.road,span=road.to-road.from,step=spec.speed*dt;
    t.along=road.from+((t.along-road.from+step)%span+span)%span;
    const p=roadPoint(road,t.along,t.roadPose);
    t.x=p.x+Math.cos(p.angle)*t.offset;t.z=p.z-Math.sin(p.angle)*t.offset;t.y=p.y;
    t.yaw=p.angle+(t.trafficType==='cow'?.48:Math.PI);
   }
  }else if(spec.speed>0){
   if(FEATURES.livingWorld&&(t.trafficType==='milkman'||t.trafficType==='cart')){
    if(t.vendorStopTimer>0){t.vendorStopTimer=Math.max(0,t.vendorStopTimer-dt);t.yaw=Math.PI/2;}
    else{
     const step=spec.speed*dt;t.z+=step;t.vendorDist=(t.vendorDist||0)+step;
     if(t.vendorDist>=LIVING_WORLD.vendors.stopEveryDist){
      t.vendorDist=0;t.vendorStopTimer=LIVING_WORLD.vendors.stopSeconds;
      if(Math.hypot(t.x-px,t.z-pz)<=LIVING_WORLD.vendors.bellRadius)effect('bell');
     }
     if(t.z>TRAFFIC.maxZ)t.z=TRAFFIC.minZ;
     t.yaw=Math.PI;
    }
   }else{
    t.z+=spec.speed*dt;
    if(t.z>TRAFFIC.maxZ)t.z=TRAFFIC.minZ;
   }
  }
  t.cooldown=Math.max(0,t.cooldown-dt);
  t.visible=nearRiders(t.x,t.z,ROAD_NETWORK.drawDistance,px,pz,split);
  if(!t.visible){t.dodgeTimer=Math.max(0,t.dodgeTimer-dt);continue;}
  if(t.trafficType==='cow'){
   if(dt&&Math.abs(gameState.velocity)>4&&Math.hypot(t.x-px,t.z-pz)<5){t.dodgeTimer=Math.max(t.dodgeTimer,1.6);t.dodgeDir=t.x>=px?1:-1;}
   if(t.road){
    t.dodgeTimer=Math.max(0,t.dodgeTimer-dt);
    if(t.dodgeTimer){t.x+=Math.cos(t.roadPose.angle)*t.dodgeDir*.65;t.z-=Math.sin(t.roadPose.angle)*t.dodgeDir*.65;}
   }else if(t.dodgeTimer>0){
    t.dodgeTimer=Math.max(0,t.dodgeTimer-dt);
    const targetX=clamp(t.baseX+t.dodgeDir*spec.dodgeOffset,-(LANE_HALF-.45),LANE_HALF-.45);
    t.x=mix(t.x,targetX,1-Math.exp(-HORN.dodgeSpeed*dt));
    t.yaw=t.dodgeDir>0?-Math.PI/2:Math.PI/2;
   }else{
    t.x=mix(t.x,t.baseX,1-Math.exp(-1.5*dt));
    t.yaw=Math.PI*.15;
   }
  }else if(t.trafficType==='milkman'||t.trafficType==='cart'){
   for(const p of t.parts)if(p.stride)p.rx=p.restPitch+p.stride*Math.sin(gameState.laneTime*6)*LIFE.walkSwing;
  }
  if(dt&&!gameState.walking&&started&&!gameState.stunt.crash&&!t.cooldown&&gameState.stunt.height<TRAFFIC.contactHeight){
   if(trafficContact(t,px,pz)){
    gameState.velocity*=TRAFFIC.slowFactor;t.cooldown=TRAFFIC.cooldown;gameState.notice=TRAFFIC.noticeSeconds;
   }
  }
  if(dt&&split&&started&&!p2.stunt.crash&&!t.cooldown&&p2.stunt.height<TRAFFIC.contactHeight){
   if(trafficContact(t,p2.x,p2.z)){
    p2.velocity*=TRAFFIC.slowFactor;t.cooldown=TRAFFIC.cooldown;
   }
  }
 }
}
function advanceWeather(dt){
 if(!FEATURES.weather)return;
 const px=playerX(),pz=playerZ();
 const showRain=rainAmount>.05,split=isTwoPlayer();
 const activeRain=Math.min(rainPool.length,quality.rainCount||rainPool.length);
 for(let i=0;i<rainPool.length;i++){
  const r=rainPool[i];
  if(!showRain||i>=activeRain){r.visible=false;continue;}
  r.visible=true;
  const x=split&&i%2?p2.x:px,z=split&&i%2?p2.z:pz;
  r.oy-=WEATHER.rain.speed*dt;
  if(r.oy<0){
   if(splashPool.length&&quality.particles&&Math.abs(r.ox)<9&&Math.abs(r.oz)<14){
    const s=splashPool[splashCursor++%Math.min(splashPool.length,quality.splashCount||splashPool.length)];
    s.visible=true;s.x=x+r.ox;s.z=z+r.oz;s.y=.065;s.age=0;s.life=.24;s.size=1;
   }
   r.oy=WEATHER.rain.topY+Math.random()*2;
  }
  r.x=x+r.ox;r.y=r.oy+roadHeight(r.x,z+r.oz);r.z=z+r.oz;
 }
 for(const s of splashPool)if(s.visible){
  s.age+=dt;if(s.age>=s.life){s.visible=false;continue;}
  s.size=.5+1.8*(s.age/s.life);
 }
}
function nearRiders(x,z,radius,px=playerX(),pz=playerZ(),split=isTwoPlayer()){
 const dx=x-px,dz=z-pz,sq=radius*radius;
 return dx*dx+dz*dz<=sq||(split&&laneNear(x,z,p2,radius));
}
function updateExtras(dt){
 gameState.laneTime+=dt;gameState.notice=Math.max(0,gameState.notice-dt);
 updateRailwayShuttle?.(gameState.laneTime,districtsAvailable());
 advanceLaneLife(dt);
 const px=playerX(),pz=playerZ(),split=isTwoPlayer(),activationRange=ROAD_NETWORK.drawDistance;
 let visibleResidents=0;
 const residentLimit=Math.ceil(residents.length*(quality.residentScale??1));
 for(const a of residents){
  a.visible=visibleResidents<residentLimit&&nearRiders(a.spec[1],a.spec[2],activationRange,px,pz,split);
  if(!a.visible)continue;
  visibleResidents++;
  const [kind,x,z,range,period]=a.spec,phase=gameState.laneTime*TAU/period;
  const direction=Math.cos(phase);
  a.scaredTimer=Math.max(0,(a.scaredTimer||0)-dt);
  if(dt&&Math.abs(gameState.velocity)>3&&Math.hypot(a.x-px,a.z-pz)<4.5){a.scaredTimer=Math.max(a.scaredTimer,1.5);a.scaredSide=a.x>=px?1:-1;}
  if(kind==='dog'){
   const distToBike=Math.hypot(a.x-px,a.z-pz),distFromHome=Math.hypot(a.x-x,a.z-z);
   if(FEATURES.livingWorld){
    a.dogRest=Math.max(0,(a.dogRest||0)-dt);a.barkCd=Math.max(0,(a.barkCd||0)-dt);
    if(!a.dogChase&&!a.dogRest&&distToBike<=LIVING_WORLD.dogs.alertRadius&&distFromHome<LIVING_WORLD.dogs.maxChaseDist){
     a.dogChase=3.8;
     if(a.barkCd<=0){effect('bark');a.barkCd=LIVING_WORLD.dogs.barkCooldown;}
    }
    if(a.dogChase>0){
     a.dogChase=Math.max(0,a.dogChase-dt);
     const dx=px-a.x,dz=pz-a.z,d=Math.hypot(dx,dz)||1;
     if(d>2.4&&distFromHome<LIVING_WORLD.dogs.maxChaseDist){
      a.x+=dx/d*LIVING_WORLD.dogs.chaseSpeed*dt;a.z+=dz/d*LIVING_WORLD.dogs.chaseSpeed*dt;
      a.yaw=Math.atan2(dx,-dz)+Math.PI;
      if(a.barkCd<=0){effect('bark');a.barkCd=LIVING_WORLD.dogs.barkCooldown;}
     }else if(distFromHome>=LIVING_WORLD.dogs.maxChaseDist){a.dogChase=0;a.dogRest=LIVING_WORLD.dogs.restSeconds;}
     if(a.dogChase===0)a.dogRest=LIVING_WORLD.dogs.restSeconds;
    }else{
     const baseDogX=x+range*clamp(LIFE.dogCrossingSpeed*Math.sin(phase+.9),-1,1);
     a.x=mix(a.x,baseDogX,1-Math.exp(-4*dt));a.z=mix(a.z,z,1-Math.exp(-4*dt));
     a.yaw=Math.cos(phase+.9)>0?-Math.PI/2:Math.PI/2;
    }
   }else{
    const baseDogX=x+range*clamp(LIFE.dogCrossingSpeed*Math.sin(phase+.9),-1,1);
    a.x=a.scaredTimer>0?mix(a.x,a.scaredSide*(LANE_HALF-.55),1-Math.exp(-HORN.dodgeSpeed*dt)):baseDogX;
    a.z=z;a.yaw=a.scaredTimer>0?(a.scaredSide>0?-Math.PI/2:Math.PI/2):(Math.cos(phase+.9)>0?-Math.PI/2:Math.PI/2);
   }
  }else{
   a.x=a.scaredTimer>0?mix(a.x,a.scaredSide*(LANE_HALF-.4),1-Math.exp(-HORN.dodgeSpeed*dt)):x;
   a.z=z+range*Math.sin(phase);a.yaw=direction>0?Math.PI:0;
  }
  if(a.spec[5]!==undefined){
   const angle=a.spec[5],travel=a.z-z;
   a.x=x+Math.sin(angle)*travel;a.z=z+Math.cos(angle)*travel;a.yaw+=angle;
  }
  a.y=roadHeight(a.x,a.z)+(kind==='kid'?LIFE.kidBounce*Math.abs(Math.sin(phase*3)):0);
  for(const p of a.parts)if(p.stride)p.rx=p.restPitch+p.stride*Math.sin(phase*6)*LIFE.walkSwing;
  a.cooldown=Math.max(0,a.cooldown-dt);
  if(dt&&!gameState.walking&&started&&!gameState.stunt.crash&&!a.cooldown&&gameState.stunt.height<LIFE.contactHeight&&Math.hypot(gameState.posX-a.x,gameState.posZ-a.z)<LIFE.contact){
   gameState.velocity*=LIFE.slowFactor;a.cooldown=LIFE.cooldown;gameState.notice=LIFE.notice;
  }else if(dt&&isTwoPlayer()&&started&&!p2.stunt.crash&&!a.cooldown&&p2.stunt.height<LIFE.contactHeight&&Math.hypot(p2.x-a.x,p2.z-a.z)<LIFE.contact){
   p2.velocity*=LIFE.slowFactor;a.cooldown=LIFE.cooldown;
  }
 }
 updateTraffic(dt);
 advanceWeather(dt);
 for(const a of coins)if(a.visible&&nearRiders(a.x,a.z,activationRange,px,pz,split)){
  a.yaw=gameState.laneTime*EXTRAS.coinSpin;a.y=a.baseY+EXTRAS.coinHeight+EXTRAS.coinBob*Math.sin(gameState.laneTime*3+a.z);
  const hCheck=roadHeight(px,pz)+(gameState.walking?.85:gameState.stunt.height+.85);
  if((started||gameState.walking)&&(!isTwoPlayer()||gameState.p1FinishTime===null)&&!gameState.stunt.crash&&Math.hypot(px-a.x,pz-a.z,hCheck-a.y)<EXTRAS.pickupRadius){
   a.visible=false;
   if(a.coinIndex!==undefined)progressState.collectibles.add(a.coinIndex);
   gameState.pickups=progressState.collectibles.size||gameState.pickups+1;
   if(typeof addCoins==='function')addCoins(1);
   if(coins.length&&gameState.pickups+(isTwoPlayer()?p2.coins:0)>=coins.length&&typeof unlockAchievement==='function')unlockAchievement('coin_sweep');
   effect('pickup');sendPhoneEvent('coin',1);
   if(FEATURES.notifications)notify('coin',tr('+1 coin'),'success');
  }
  else if(isTwoPlayer()&&started&&p2.finishTime===null&&!p2.stunt.crash&&Math.hypot(p2.x-a.x,p2.z-a.z,roadHeight(p2.x,p2.z)+p2.stunt.height+.85-a.y)<EXTRAS.pickupRadius){
   a.visible=false;
   if(a.coinIndex!==undefined)progressState.collectibles.add(a.coinIndex);
   gameState.pickups=progressState.collectibles.size;
   p2.coins++;if(typeof addCoins==='function')addCoins(1);
   if(coins.length&&p2.coins+gameState.pickups>=coins.length&&typeof unlockAchievement==='function')unlockAchievement('coin_sweep');
   effect('pickup');sendPhoneEvent('coin',2);
   if(FEATURES.notifications)notify('coinP2',tr('P2 · +1 coin'),'success');
  }
 }
 if(FEATURES.saveSystem&&dt>0){
  for(const lm of SAVE_CONFIG.landmarks){
   if(!progressState.landmarks.has(lm.id)&&Math.hypot(px-lm.x,pz-lm.z)<=lm.radius){
    progressState.landmarks.add(lm.id);
    if(started)showToast(tr('Landmark discovered: {0}',tr(lm.name)),2.2,'success');
   }
  }
 }
 if(!ghost)return;
 if(started&&gameState.elapsed-gameState.lastSample>=EXTRAS.sampleSeconds&&gameState.runSamples.length<EXTRAS.maxSamples){gameState.runSamples.push(stamp());gameState.lastSample=gameState.elapsed;}
 ghost.visible=!!gameState.runGhost?.length&&started&&gameState.elapsed<=gameState.runGhost[gameState.runGhost.length-1][0];
 if(ghost.visible){
  while(gameState.nextGhost+1<gameState.runGhost.length&&gameState.runGhost[gameState.nextGhost+1][0]<=gameState.elapsed)gameState.nextGhost++;
  const a=gameState.runGhost[gameState.nextGhost],b=gameState.runGhost[Math.min(gameState.nextGhost+1,gameState.runGhost.length-1)],t=clamp((gameState.elapsed-a[0])/(b[0]-a[0]||1),0,1);
  ghost.x=mix(a[1],b[1],t);ghost.y=mix(a[2],b[2],t);ghost.z=mix(a[3],b[3],t);
  ghost.yaw=angleMix(a[4],b[4],t);ghost.pitch=angleMix(a[5],b[5],t);ghost.roll=angleMix(a[6],b[6],t);
 }
}
function setupWorldEffects(){
 readRecord();
}
function poseHeight(){return poseHeightFor(p1);}
function cameraClearFraction(x,y,z,dx,dy,dz,walkView=false){
 const distance=Math.hypot(dx,dy,dz);
 const count=Math.max(1,Math.ceil(distance/.25));
 for(let i=1;i<=count;i++){
  const t=i/count,px=x+dx*t,py=y+dy*t,pz=z+dz*t;
  if(walkView?walkCameraBlocked(px,py,pz):obstacleAt(px,pz,py,.32,.3,.35))return Math.max(.05,(i-1.45)/count);
 }
 return 1;
}
function keepCameraClear(c,x,y,z){
 const dx=c.x-x,dy=c.y-y,dz=c.z-z,clear=cameraClearFraction(x,y,z,dx,dy,dz);
 if(clear<1){c.x=x+dx*clear;c.y=y+dy*clear;c.z=z+dz*clear;}
 c.y=Math.max(roadHeight(c.x,c.z)+.45,c.y);
}
const walkCameraBlend={active:false,time:0,x:0,y:0,z:0,tx:0,ty:0,tz:0};
const walkCameraGoal={x:0,y:0,z:0,tx:0,ty:0,tz:0};
const walkCameraTurns=[0,Math.PI/4,-Math.PI/4,Math.PI/2,-Math.PI/2,3*Math.PI/4,-3*Math.PI/4,Math.PI];
function beginWalkCameraBlend(){
 const c=cameraState,b=walkCameraBlend;
 b.active=true;b.time=0;b.x=c.x;b.y=c.y;b.z=c.z;b.tx=c.tx;b.ty=c.ty;b.tz=c.tz;
 follow(0,0);
}
function walkBlendWeight(dt){
 const b=walkCameraBlend;
 b.time+=dt;
 const t=clamp(b.time/WALK.camBlend,0,1);
 if(t===1)b.active=false;
 return t*t*(3-2*t);
}
function clearWalkCamera(c,x,y,z){
 const dx=c.x-x,dz=c.z-z,dy=Math.max(c.y,roadHeight(c.x,c.z)+.45)-y;
 const ratio=cameraClearFraction(x,y,z,dx,dy,dz,true);
 if(ratio*Math.hypot(dx,dy,dz)<WALK.camMin)return false;
 const px=x+dx*ratio,py=y+dy*ratio,pz=z+dz*ratio;
 if(walkCameraBlocked(px,py,pz))return false;
 c.x=px;c.y=py;c.z=pz;return true;
}
function followWalker(c,t,dt){
 const yaw=gameState.walkYaw,sin=Math.sin(yaw),cos=Math.cos(yaw),ground=walkerPlayer.y;
 const x=gameState.walkX+walkerHelmet.x*cos-walkerHelmet.z*sin,y=ground+walkerHelmet.y;
 const z=gameState.walkZ+walkerHelmet.x*sin+walkerHelmet.z*cos;
 const goal=walkCameraGoal,b=walkCameraBlend;
 let found=false,best=0,bestX=x,bestY=ground+WALK.camHeight,bestZ=z;
 for(const turn of walkCameraTurns){
  const angle=yaw+turn;
  goal.x=gameState.walkX-Math.sin(angle)*WALK.camBack;goal.y=ground+WALK.camHeight;goal.z=gameState.walkZ+Math.cos(angle)*WALK.camBack;
  if(!clearWalkCamera(goal,x,y,z))continue;
  const distance=Math.hypot(goal.x-x,goal.y-y,goal.z-z);
  if(distance>best){best=distance;bestX=goal.x;bestY=goal.y;bestZ=goal.z;}
  if(distance>=WALK.camBack-.2){found=true;break;}
 }
 if(!found&&best===0){
  // A raised viewpoint clears narrow gaps between parked vehicles and walls.
  goal.x=x;goal.y=y+WALK.camBack;goal.z=z+.005;
  if(clearWalkCamera(goal,x,y,z)){bestX=goal.x;bestY=goal.y;bestZ=goal.z;}
  else{bestX=c.x;bestY=c.y;bestZ=c.z;}
 }
 const blend=b.active,weight=blend?walkBlendWeight(dt):t,from=blend?b:c;
 c.x=mix(from.x,bestX,weight);c.y=mix(from.y,bestY,weight);c.z=mix(from.z,bestZ,weight);
 if(!clearWalkCamera(c,x,y,z)){c.x=bestX;c.y=bestY;c.z=bestZ;}
 c.tx=x;c.ty=y;c.tz=z;
}
const cameraBackDistances=[CAMERA.chaseBack,CAMERA.closeBack,CAMERA.sideBack];
function followBikeCam(c,bx,bz,bh,vel,st,frac,t,view=cameraMode,nudge=0){
 const dx=Math.sin(bh+nudge),dz=-Math.cos(bh+nudge),back=cameraBackDistances[view]+(st.air?cfg.cameraBack:0)+frac*SPEED_CONFIG.CAMERA_PULLBACK;
 const side=view===0?0:view===2?CAMERA.sideOffset:.26;
 c.x=mix(c.x,bx-dx*back-dz*side,t);c.z=mix(c.z,bz-dz*back+dx*side,t);
 const ground=roadHeight(bx,bz);
 c.y=Math.max(2.1+ground,mix(c.y,2.52+ground+st.height+(st.air?cfg.cameraUp:0)+Math.abs(vel)*.018,t));
 const ahead=view===0?0:view===2?CAMERA.lookAhead:6;
 c.tx=mix(c.tx,bx+dx*ahead,t);c.tz=mix(c.tz,bz+dz*ahead,t);
 c.ty=mix(c.ty,ground+st.height+(view===0?CAMERA.chaseLookHeight:1.42),t);
 if(settings.shake&&st.shake>0)c.y+=Math.sin(st.shake*cfg.shakeHz*TAU)*cfg.shakeSize*st.shake/cfg.shakeSeconds;
 c.y+=Math.sin(gameState.elapsed*DRIFT.shakeHz)*driftMotion(st)*DRIFT.shake*Math.min(1,t*5);
 // Start the chase clearance ray above parked vehicles alongside the rider.
 keepCameraClear(c,bx,ground+st.height+(view===0?CAMERA.chaseClearHeight:1.43),bz);
}
function helmetView(){
 return FEATURES.helmetCam&&!isTwoPlayer()&&!gameState.walking&&gameState.mode==='ride'&&cameraMode===HELMET_CAM.mode;
}
function followHelmet(c,s){
 const st=s.stunt,yaw=s.heading+st.yaw,pitch=st.pitch;
 const dx=Math.sin(yaw),dz=-Math.cos(yaw),height=HELMET_CAM.height-pivotY;
 const bob=settings.shake?Math.sin(gameState.elapsed*HELMET_CAM.bobHz*TAU)*HELMET_CAM.bob*clamp(Math.abs(s.velocity)/12,0,1):0;
 const shift=HELMET_CAM.forward+Math.sin(pitch)*height;
 c.x=s.x+dx*shift;c.z=s.z+dz*shift;c.y=.065+poseHeightFor(s)+height*Math.cos(pitch)+bob;
 c.tx=c.x+dx*HELMET_CAM.look*Math.cos(pitch);c.tz=c.z+dz*HELMET_CAM.look*Math.cos(pitch);
 c.ty=c.y+HELMET_CAM.look*Math.sin(pitch);c.roll=-s.steer*HELMET_CAM.lean+st.roll*.3;
}
function follow(t,p2T=t,dt=0){
 const c=cameraState,twoP=isTwoPlayer();
 c.roll=p2.cam.roll=0;
 if(twoP)followBikeCam(p2.cam,p2.x,p2.z,p2.heading,p2.velocity,p2.stunt,p2SpeedFraction(),p2T,0);
 if(gameState.walking){followWalker(c,t,dt);return;}
 if(walkCameraBlend.active){
  const b=walkCameraBlend,goal=walkCameraGoal;
  if(helmetView())followHelmet(goal,p1);
  else{goal.roll=0;followBikeCam(goal,gameState.posX,gameState.posZ,gameState.heading,gameState.velocity,gameState.stunt,speedFraction(),1,twoP?0:cameraMode);}
  const u=walkBlendWeight(dt);
  c.x=mix(b.x,goal.x,u);c.y=mix(b.y,goal.y,u);c.z=mix(b.z,goal.z,u);
  c.tx=mix(b.tx,goal.tx,u);c.ty=mix(b.ty,goal.ty,u);c.tz=mix(b.tz,goal.tz,u);c.roll=goal.roll||0;
  if(walkCameraBlocked(c.x,c.y,c.z)){c.x=goal.x;c.y=goal.y;c.z=goal.z;}
  return;
 }
 if(helmetView()){followHelmet(c,p1);return;}
 followBikeCam(c,gameState.posX,gameState.posZ,gameState.heading,gameState.velocity,gameState.stunt,speedFraction(),t,twoP?0:cameraMode, cameraNudge(dt));
}
function cycleWeather(){
 if(!FEATURES.weather)return;
 gameState.weatherIndex=(gameState.weatherIndex+1)%WEATHER.modes.length;
 byId('weatherBtn').textContent=tr(WEATHER.modes[gameState.weatherIndex]);
 showToast(tr('Weather')+': '+tr(WEATHER.modes[gameState.weatherIndex]));
}
function cycleFestival(){
 if(!FEATURES.festival)return;
 gameState.festivalIndex=(gameState.festivalIndex+1)%FESTIVAL.modes.length;
 byId('festivalBtn').textContent=tr(gameState.festivalIndex?FESTIVAL.modes[gameState.festivalIndex]:'Festival');
 showToast(tr('Festival')+': '+tr(FESTIVAL.modes[gameState.festivalIndex]));
 if(gameState.renderWorld)gameState.renderWorld();
}
function setupCameraModes(){
 cameraMode=0;
 returnMode='ride';
 gameState.helpReturn='ride';
 gameState.cStoppie=false;
 gameState.orbitAngle=0;
 gameState.orbitElevation=CAMERA.orbitElevation;
 gameState.orbitDistance=CAMERA.orbitRadius;
 gameState.drag=null;
 gameState.slowLeft=0;
 gameState.slowUsed=false;
}
function orbitCamera(){
 cameraState.roll=0;
 const c=cameraState,r=gameState.orbitDistance*Math.cos(gameState.orbitElevation);
 c.tx=gameState.posX;c.ty=1.15+roadHeight(gameState.posX,gameState.posZ)+gameState.stunt.height;c.tz=gameState.posZ;
 c.x=gameState.posX+Math.sin(gameState.orbitAngle)*r;c.y=Math.max(roadHeight(gameState.posX+Math.sin(gameState.orbitAngle)*r,gameState.posZ+Math.cos(gameState.orbitAngle)*r)+.35,c.ty+gameState.orbitDistance*Math.sin(gameState.orbitElevation));c.z=gameState.posZ+Math.cos(gameState.orbitAngle)*r;
 gameState.renderWorld();
}
function enterPhoto(){
 if(isTwoPlayer()||!FEATURES.photoMode||!['ride','pause'].includes(gameState.mode))return;
 byId('tutorialTip').hidden=true;
 returnMode=gameState.mode;gameState.mode='photo';clearInput();updateEngine();gameState.orbitAngle=Math.atan2(cameraState.x-gameState.posX,cameraState.z-gameState.posZ);
 byId('hud').hidden=true;byId('overlay').hidden=true;byId('exitPhoto').hidden=false;orbitCamera();
}
function exitPhoto(){
 if(gameState.mode!=='photo')return;
 byId('exitPhoto').hidden=true;byId('hud').hidden=false;gameState.drag=null;gameState.mode=returnMode;
 if(gameState.mode==='pause')dialog('pause');else renderTutorial();follow(1);gameState.renderWorld();
}
function cycleView(){
 if(isTwoPlayer()||!FEATURES.cameraModes||gameState.mode!=='ride')return;
 cameraMode=(cameraMode+1)%(FEATURES.helmetCam?4:3);
 if(cameraMode===0)dismissReplayPrompt();
 updateViewLabel();follow(1);gameState.renderWorld();
}
function updateViewLabel(){byId('viewMode').textContent=tr(['Chase','Close','Side','Helmet cam'][cameraMode]);}
function setHelmetCam(enabled){
 if(isTwoPlayer()||!FEATURES.helmetCam||gameState.mode!=='ride')return;
 if(!enabled&&cameraMode!==0)dismissReplayPrompt();
 cameraMode=enabled?HELMET_CAM.mode:0;updateViewLabel();
 follow(1);gameState.renderWorld();
}
let osmLoaded=false;
function applyOsmWorld(osm){
 if(!osm||!Array.isArray(osm.roads)||!osm.roads.length)return false;
 osmLoaded=true;parkBuilt=false;
 districtCells.clear();
 for(const {st,actor} of stationRings)if(st.expanded)actor.visible=false;
 for(let i=COLONY.ramps.length-1;i>=0;i--)if(DISTRICTS.stuntRamps.some(r=>r.x===COLONY.ramps[i].x&&r.z===COLONY.ramps[i].z))COLONY.ramps.splice(i,1);
 for(let i=speedBreakerList.length-1;i>=0;i--)if(speedBreakerList[i].expanded)speedBreakerList.splice(i,1);
 cellSize=MAP_SOURCE.cellSize;
 roadIndex.clear();gradeIndex.clear();districtRoadIndex.clear();patchIndex.clear();roadFaces.clear();junctionPatches.length=0;
 networkRoads.clear();junctionByPosition.clear();
 world.length=0;sceneryCells.clear();zoneIndex.clear();WORLD_ZONES.length=0;
 COLONY.buildings.length=0;L.trees.length=0;OPEN_WORLD.trees.length=0;L.boundary.length=0;L.cars.length=0;L.poles.length=0;
 WORLD.center[0]=0;WORLD.center[1]=0;
 WORLD.radius=Math.max(450,(Number(osm.meta?.radiusM)||400)+140);
 WORLD.softBoundaryStart=WORLD.radius-60;
 ROAD_NETWORK.drawDistance=110;
 const prevGroup=gameState.group;gameState.group=world;
 const walls=COLONY.extension.walls,gates=['black','purple','iron','white','black'];
 const widths=MAP_SOURCE.roadWidths;
 const compiledRoads=[];
 for(let rIdx=0;rIdx<osm.roads.length;rIdx++){
  const r=osm.roads[rIdx],pts=r.points;
  if(!Array.isArray(pts)||pts.length<2)continue;
  const w=Number(r.width)||widths[r.kind]||widths.default;
  for(let si=0;si<pts.length-1;si++){
   const a=pts[si],b=pts[si+1];
   if(Math.hypot(b[0]-a[0],b[1]-a[1])<.8)continue;
   const seg={id:'osm_'+rIdx+'_'+si,start:[a[0],a[1]],end:[b[0],b[1]],width:w};
   const road=buildRoad(seg);
   road.from=0;road.to=road.length;
   compiledRoads.push(road);
   let prev=stripMouth(road,road.nodes[0]);
   for(let k=1;k<road.nodes.length;k++){
    const next=stripMouth(road,road.nodes[k]);
    addPaving([prev.points[0],next.points[0],next.points[1],prev.points[1]],[prev.uv[0],next.uv[0],next.uv[1],prev.uv[1]]);
    prev=next;
   }
  }
 }
 for(const j of osm.junctions||[]){
  if(!Array.isArray(j.at)||j.at.length<2)continue;
  const [jx,jz]=j.at,jr=Number(j.radius)||4.5,pts=[];
  for(let k=0;k<10;k++){const a=k*TAU/10;pts.push([jx+Math.cos(a)*jr,pavingY,jz+Math.sin(a)*jr]);}
  addPatch(pts,pts,[jx,pavingY,jz]);
 }
 let bNum=0;
 for(const b of osm.buildings||[]){
  if(!Number.isFinite(b.x)||!Number.isFinite(b.z))continue;
  const n=bNum++;
  const spec={
   x:b.x,z:b.z,y:0,angle:Number(b.angle)||0,front:1,
   width:clamp(Number(b.width)||7,3.5,38),depth:clamp(Number(b.depth)||8,3.5,38),
   height:clamp(Number(b.height)||6.2,4.5,24),
   wall:walls[n%walls.length],gate:gates[n%gates.length],
   cladding:n%7===0?'tiles':n%9===0?'stripes':null,compact:true,balcony:.55
  };
  COLONY.buildings.push(spec);
  if(!FEATURES.streamedWorld)house(spec);
  if(n%3===0){
   const wx=spec.x+Math.cos(spec.angle)*(spec.width/2+1.1),wz=spec.z-Math.sin(spec.angle)*(spec.width/2+1.1);
   if(!onNetwork(wx,wz,0))L.boundary.push({x:wx,z:wz,length:Math.min(8,spec.depth*.7),height:1.4,color:'#b5a495',network:true,angle:spec.angle,y:0});
  }
 }
 for(const bw of L.boundary){
  const first=world.length;
  box(bw.color,bw.x,bw.height/2,bw.z,.26,bw.height,bw.length);
  turnParts(first,bw.x,bw.z,bw.angle,0);
 }
 let tIdx=0;
 for(const road of compiledRoads){
  for(let d=8;d<road.length-6;d+=MAP_SOURCE.treeSpacing){
   const side=(tIdx%2?1:-1),p=roadPlacement(road.id,d,side*(road.width/2+1.2));
   if(spotClear(p.x,p.z,1.2)&&L.trees.length<320){
    const sc=.85+(tIdx%4)*.1;
    cyl('#735f4a',p.x,1.7*sc,p.z,.28*sc,3.4*sc,.28*sc);
    leaf(['#526b40','#6d8247','#637c41'][tIdx%3],p.x,3.8*sc,p.z,2.5*sc,2.2*sc,2.5*sc,0,tIdx);
    L.trees.push([p.x,p.z,0]);
   }
   tIdx++;
  }
 }
 gameState.group=prevGroup;
 let bestD=Infinity,sx=0,sz=0,ndAngle=0;
 for(const road of networkRoads.values()){
  for(let i=0;i<road.nodes.length;i++){
   const nd=road.nodes[i],d=nd.x*nd.x+nd.z*nd.z;
   if(d<bestD){bestD=d;sx=nd.x;sz=nd.z;ndAngle=nd.angle;}
  }
 }
 const hSpawn=Math.PI-ndAngle;
 spawn[0]=sx;spawn[1]=sz;dest[0]=sx+Math.sin(hSpawn)*140;dest[1]=sz-Math.cos(hSpawn)*140;
 rebuildSceneryCells();rebuildObstacleGrid();rebuildMinimapPaths();
 const locEl=document.querySelector('.location');
 if(locEl)locEl.lastChild.replaceWith(document.createTextNode(' OPENSTREETMAP COLONY'));
 return true;
}
function fuelServiceEnabled(){return FEATURES.economy&&FEATURES.fuelService;}
function pumpLocationClear(x,z,bayX,bayZ){
 if(Math.hypot(x-WORLD.center[0],z-WORLD.center[1])>WORLD.radius-10)return false;
 if(onNetwork(x,z,-2.7)||obstacleAt(x,z,null,2.5,2.5,2.5))return false;
 if(obstacleAt(bayX,bayZ,null,1.45,1.45,1.45))return false;
 const dx=bayX-x,dz=bayZ-z,length=Math.hypot(dx,dz)||1;
 for(let step=1;step<=5;step++)if(obstacleAt(bayX+dx*step/length,bayZ+dz*step/length,null,.95,.95,.95))return false;
 for(const pump of fuelPumps)if(Math.hypot(x-pump.x,z-pump.z)<16)return false;
 return true;
}
function osmFuelSite(spec){
 let best=Infinity,site=null;
 const goalX=spec.free?spawn[0]:spec.x,goalZ=spec.free?spawn[1]:spec.z,point={};
 for(const road of networkRoads.values())for(let along=8;along<road.length-5;along+=16){
  roadPoint(road,along,point);
  for(const side of [-1,1]){
   const edge=road.width/2+8,dx=Math.cos(point.angle)*side,dz=-Math.sin(point.angle)*side;
   const x=point.x+dx*edge,z=point.z+dz*edge,bayX=x-5*dx,bayZ=z-5*dz;
   const distance=(x-goalX)**2+(z-goalZ)**2;
   if(distance<best&&pumpLocationClear(x,z,bayX,bayZ)){best=distance;site={x,z,bayX,bayZ};}
  }
 }
 return site;
}
function buildFuelPumps(){
 if(!fuelServiceEnabled()||fuelPumps.length)return;
 const oldGroup=gameState.group;gameState.group=world;
 for(const spec of districtsAvailable()?proceduralPumps:ECONOMY.pumps){
  const anchor=osmLoaded?osmFuelSite(spec):spec;
  if(!anchor)continue;
  const dx=anchor.bayX-anchor.x,dz=anchor.bayZ-anchor.z;
  let x=anchor.x,z=anchor.z,ok=false;
  for(let ring=0;ring<=12&&!ok;ring++)for(let i=0;i<(ring?16:1);i++){
   const angle=i*TAU/16;
   x=anchor.x+Math.sin(angle)*ring*3;z=anchor.z+Math.cos(angle)*ring*3;
   if(pumpLocationClear(x,z,x+dx,z+dz)){ok=true;break;}
  }
  if(!ok)continue;
  const y=roadHeight(x,z),p={...spec,x,z,bayX:x+dx,bayZ:z+dz,y,markers:[]};
  fuelPumps.push(p);
  const red='#cb3227',yellow='#ffd04d';
  const solid=(color,px,py,pz,w,h,d,yaw=0)=>fuelPumpSolids.push(box(color,px,py,pz,w,h,d,0,yaw));
  const yaw=Math.atan2(dx,dz),sx=Math.sin(yaw),sz=Math.cos(yaw);
  box('#9f8e70',p.bayX,roadHeight(p.bayX,p.bayZ)+.026,p.bayZ,5.2,.026,5.2);
  box(red,x,y+3.45,z,4.4,.32,4.4);
  box(yellow,x,y+3.25,z,4.5,.13,4.5);
  for(const sx of [-1,1])for(const sz of [-1,1])solid(red,x+sx*1.65,y+1.6,z+sz*1.65,.19,3.2,.19);
  for(const side of [-1,1]){
   const px=x+sz*side*.72,pz=z-sx*side*.72;
   solid(red,px,y+.79,pz,.72,1.58,.82,yaw);
   box(yellow,px,y+1.25,pz,.75,.42,.86,0,yaw);
   box('#303431',px+sx*.45,y+1.28,pz+sz*.45,.48,.22,.04,0,yaw);
  }
  solid('#803a29',x,y+4.4,z,.24,2,.24);
  box(yellow,x,y+5.65,z,4.6,1.05,.24,0,yaw);
  for(const side of [-1,1]){
   const sign=label('PETROL',x+sx*side*.13,y+5.65,z+sz*side*.13,4.3,.95,yaw+(side<0?Math.PI:0));
   sign.fuelBoard=true;
  }
  for(let slot=1;slot<=2;slot++){
   const el=document.createElement('span');el.className='fuel-marker';el.hidden=true;
   el.textContent='⛽ PETROL';byId('hud').append(el);p.markers[slot]=el;
  }
 }
 gameState.group=oldGroup;rebuildSceneryCells();rebuildObstacleGrid();
}
const _markerPool=[],_markerObs=[];
let _markerObsCount=0,_markerObsDirty=true,_lastMarkerMode='';
function refreshMarkerBlockers(){
 _markerObsCount=0;_markerObsDirty=false;_lastMarkerMode=gameState.mode;
 const hud=byId('hud');if(!hud||hud.hidden)return;
 const nodes=hud.querySelectorAll('button,summary,.speed,.mapbox,.stunts,.top-left,.controls,.route');
 for(let i=0;i<nodes.length;i++){
  const el=nodes[i];
  if(!el.getClientRects().length)continue;
  const r=el.getBoundingClientRect();
  let slot=_markerPool[_markerObsCount];
  if(!slot){slot={left:0,top:0,right:0,bottom:0};_markerPool.push(slot);}
  slot.left=r.left;slot.top=r.top;slot.right=r.right;slot.bottom=r.bottom;
  _markerObs[_markerObsCount++]=slot;
 }
}
function markerBlocked(screenX,screenY,absX,width,height){
 const hw=42,hh=12;
 if(screenX<hw||screenX>width-hw||screenY<18||screenY>height-hh)return true;
 const ml=absX-hw,mr=absX+hw,mt=screenY-hh,mb=screenY+hh;
 const kl=width*.3,kr=width*.7,kt=height*.275,kb=height*.725;
 if(screenX+hw>kl&&screenX-hw<kr&&mb>kt&&mt<kb)return true;
 if(_markerObsDirty||_lastMarkerMode!==gameState.mode)refreshMarkerBlockers();
 for(let i=0;i<_markerObsCount;i++){
  const b=_markerObs[i];
  if(ml<b.right&&mr>b.left&&mt<b.bottom&&mb>b.top)return true;
 }
 return false;
}
function positionFuelMarkers(c,fov,x,width,height,slot){
 if(!fuelPumps.length)return;
 const dx=c.tx-c.x,dz=c.tz-c.z,planar=Math.hypot(dx,dz)||1;
 const sx=dx/planar,sz=dz/planar,pitch=Math.atan2(c.ty-c.y,planar),sp=Math.sin(pitch),cp=Math.cos(pitch);
 const roll=c.roll||0,cr=Math.cos(roll),sr=Math.sin(roll),focal=height/(2*Math.tan(radians(fov)/2));
 for(const p of fuelPumps){
  const el=p.markers[slot],a=p.x-c.x,b=p.y+ECONOMY.markerHeight-c.y,d=p.z-c.z;
  const forward=a*sx+d*sz,depth=forward*cp+b*sp;
  const u=-a*sz+d*sx,v=b*cp-forward*sp;
  const screenX=width/2+(u*cr+v*sr)*focal/depth,screenY=height/2-(v*cr-u*sr)*focal/depth;
  const absX=x+screenX;
  el.hidden=depth<.1||Math.hypot(a,d)>ECONOMY.markerRange||markerBlocked(screenX,screenY,absX,width,height);
  if(!el.hidden){el.style.left=absX+'px';el.style.top=screenY+'px';}
  if(slot===1&&!isTwoPlayer())p.markers[2].hidden=true;
 }
}
// Phase D: Economy (fuel + shops), Side Activities, and Living World
let activeStation=null,nearbyStation=null,nearbyActivity=null,activeActivity=null;
let shopReturnMode='ride',currentShopKind='',schoolInside=false,nextSchoolWhistle=0,activePowerCutBlock=-1;
function playerBlockId(){
 const b=Math.floor(Math.max(0,playerZ())/LIVING_WORLD.powerCut.blockLength);
 return b%LIVING_WORLD.powerCut.blockCount;
}
function inPowerCutNow(){
 return FEATURES.livingWorld&&activePowerCutBlock>=0&&playerBlockId()===activePowerCutBlock;
}
 let lastDistrictId='old',districtBannerTimer=0;
export function showDistrictBanner(area){
 if(!FEATURES.districtBanner||!area||!districtsAvailable())return;
 const el=byId('districtBanner');if(!el)return;
 lastDistrictId=area.id;
 el.textContent=tr(area.name);
 el.hidden=false;
 if(districtBannerTimer)clearTimeout(districtBannerTimer);
 districtBannerTimer=setTimeout(()=>{el.hidden=true;districtBannerTimer=0;},2400);
}
function updateDistrictBanner(){
 if(!FEATURES.districtBanner||!districtsAvailable()){
  const el=byId('districtBanner');if(el)el.hidden=true;
  return;
 }
 const px=playerX(),pz=playerZ(),maxR=DISTRICTS.street.span+14;
 let hit=null,best=Infinity;
 for(const area of DISTRICTS.areas){
  const d=Math.hypot(px-area.at[0],pz-area.at[1]);
  if(d<=maxR&&d<best){best=d;hit=area;}
 }
 if(hit&&hit.id!==lastDistrictId)showDistrictBanner(hit);
}
function setupFuelAndActivities(){
 _markerObsDirty=true;
 window.addEventListener('resize',()=>{_markerObsDirty=true;});
 fuelStates=[null,...[1,2].map(slot=>{
  const panel=byId('fuelService'+slot);
  return {panel,arrow:panel.querySelector('b'),text:panel.querySelector('span'),bar:panel.querySelector('progress'),
   delivery:panel.querySelector('button'),guide:true,freeUsed:false,held:false,phone:false,touchHeld:false,
   canRefuel:false,refuelShortfall:false,filling:false,work:0,target:null,pump:null,lowKind:''};
 })];
 for(let slot=1;slot<=2;slot++)fuelStates[slot].delivery.onclick=()=>callFuelDelivery(slot);
 window.addEventListener('blur',()=>{fuelStates[1].held=false;});
 {const cb=byId('cancelActivityBtn');if(cb)cb.onclick=()=>cancelActivity(true);}
 {const pb=byId('contextPromptBtn');if(pb)pb.onclick=handleContextAction;}
 const localFuel=fuelStates[1];
 setupPhoneContextAction(()=>{localFuel.touchHeld=true;},()=>{localFuel.touchHeld=false;},action=>{
  if(gameState.mode!=='ride')return;
  if(action==='shop')handleContextAction();
  else if(action===phoneVehicleAction())toggleWalk();
 });
 window.__phaseDTest={
  openStationShop,closeStationShop,startActivity,cancelActivity,updateEconomy,updateActivities,updateLivingWorld,
  getState:()=>({nearbyStation,nearbyActivity,activeActivity,activePowerCutBlock,schoolZoneWarnCd:Math.max(0,(nextSchoolWhistle-performance.now())/1000)})
 };
}
function fuelVehicle(slot){
 const s=slot===2?p2:p1;
 return s.vehicleType==='bicycle'?null:s.activeVehicle;
}
function nearestFuelPump(x,z,inBay=false){
 let nearest=null,best=inBay?ECONOMY.bayRadius**2:Infinity;
 for(const pump of fuelPumps){
  const distance=(pump.bayX-x)**2+(pump.bayZ-z)**2;
  if(distance<=best){nearest=pump;best=distance;}
 }
 return nearest;
}
function setFuel(v,amount){
 v.fuel=clamp(amount,0,100);
}
function storeFuelChange(){
 saveGarage();
 saveProgress();
}
function fuelKeyDown(e,code){
 if(!fuelServiceEnabled()||gameState.mode!=='ride'||gameState.walking||!fuelVehicle(1))return false;
 const state=fuelStates[1];
 if(code!=='KeyE'||(!state.held&&!nearestFuelPump(gameState.posX,gameState.posZ,true)))return false;
 e.preventDefault();state.held=true;
 return true;
}
function callFuelDelivery(slot){
 if(!fuelServiceEnabled()||gameState.mode!=='ride')return;
 const v=fuelVehicle(slot),d=ECONOMY.delivery;
 if(!v||v.deliveryAt||v.fuel>=100)return;
 if(garageData.coins<d.cost){showToast('Fuel delivery costs '+d.cost+' coins');return;}
 garageData.coins-=d.cost;v.deliveryAt=Date.now()+d.seconds*1000;
 storeFuelChange();
}
function updateFuelService(dt){
 if(!fuelServiceEnabled())return;
 const now=Date.now(),d=ECONOMY.delivery;
 for(const v of worldVehicles)if(v.deliveryAt&&v.deliveryAt<=now){
  v.deliveryAt=0;setFuel(v,v.fuel+d.fuel);storeFuelChange();
  showToast('Fuel delivery arrived · +'+d.fuel+'%',undefined,'success');
 }
 for(let slot=1;slot<=2;slot++){
  const state=fuelStates[slot],s=slot===1?p1:p2,v=fuelVehicle(slot);
  if(!v||(slot===2&&!isTwoPlayer())){
   state.panel.hidden=true;state.phone=false;state.canRefuel=state.refuelShortfall=state.filling=false;state.work=0;state.lowKind='';
   continue;
  }
  const x=slot===1?playerX():s.x,z=slot===1?playerZ():s.z;
  const pump=(slot===2||!gameState.walking)?nearestFuelPump(x,z,true):null;
  const nearest=nearestFuelPump(x,z),stopped=Math.abs(s.velocity)*3.6<=ECONOMY.stopKmh&&!s.stunt.air&&!s.stunt.crash;
  const free=pump?.free&&!state.freeUsed&&v.fuel<=100-ECONOMY.freeRefill;
  const amount=Math.min(100-v.fuel,free?ECONOMY.freeRefill:ECONOMY.fuelPerCoin);
  const armed=state.held||state.phone||state.touchHeld;
  if(state.target!==v||state.pump!==pump){state.work=0;state.target=v;state.pump=pump;}
  const filling=armed&&pump&&stopped&&amount>0&&(free||garageData.coins>0);
  if(filling){
   state.work+=dt*ECONOMY.refuelRate;
   if(state.work+1e-7>=amount){
    if(free)state.freeUsed=true;else garageData.coins--;
    setFuel(v,v.fuel+amount);state.work=0;storeFuelChange();
    if(slot===1)effect('pickup');
   }
  }else{state.work=0;state.phone=false;}
  const ready=Boolean(pump&&stopped&&v.fuel<100);
  const freeRemaining=pump?.free&&!state.freeUsed&&v.fuel<=100-ECONOMY.freeRefill?ECONOMY.freeRefill:0;
  state.canRefuel=ready&&(garageData.coins>0||freeRemaining>0);
  state.refuelShortfall=ready&&100-v.fuel-freeRemaining>garageData.coins*ECONOMY.fuelPerCoin;
  state.filling=Boolean(filling);
  state.panel.classList.toggle('at-fuel-pump',Boolean(pump));
  const low=v.fuel<=ECONOMY.lowFuelPct,guiding=state.guide&&low&&nearest;
  if(FEATURES.notifications){
   const kind=!low||pump?'':v.fuel<=0?'outOfFuel':'lowFuel';
   if(kind&&state.lowKind!==kind){
    const message=kind==='outOfFuel'?'Out of fuel - walk or limp to a pump':'Low fuel · '+Math.floor(v.fuel)+'%';
    const id=slot===1?kind:kind+'P2';
    notify(id,slot===1?message:'P2 · '+message,kind==='outOfFuel'?'danger':'warning');
   }
   state.lowKind=kind;
  }
  state.panel.hidden=!(low||pump||v.deliveryAt);
  if(state.panel.hidden)continue;
  const distance=nearest?Math.round(Math.hypot(x-nearest.bayX,z-nearest.bayZ)):0;
  const destination=nearest?' · '+nearest.name+' '+distance+' m':'';
  let text='';
  if(pump){
   text=pump.name+' · '+Math.floor(v.fuel)+'% · '+ECONOMY.fuelPerCoin+'% / coin';
   if(garageData.coins>0)text+=' · '+garageData.coins+' coins available';
   if(v.fuel>=100)text+=' · Full';
   else if(!stopped)text+=' · Stop to refuel';
   else if(!free&&garageData.coins===0)text+=' · '+(slot===1&&isPhoneLayout()&&FEATURES.phoneContextAction?refuelHint.shortfall:'No coins');
   else{
    const hint=slot===2||(isPhoneLayout()&&FEATURES.phoneContextAction)?refuelHint.touch:refuelHint.keyboard(currentKey('KeyE'));
    text+=' · '+hint+(free?' · Free '+ECONOMY.freeRefill+'% available':'');
   }
  }else if(low&&!FEATURES.notifications)text=(v.fuel<=0?'Out of fuel - walk or limp to the nearest pump, or switch to the bicycle':'Low fuel · '+Math.floor(v.fuel)+'%')+destination;
  if(v.deliveryAt)text+=(text?' · ':'')+'Delivery in '+Math.ceil((v.deliveryAt-now)/1000)+' s';
  if(state.text.textContent!==text)state.text.textContent=text;
  state.arrow.hidden=!guiding;
  if(guiding){
   const cam=slot===1?cameraState:p2.cam;
   const angle=Math.atan2(nearest.bayX-x,z-nearest.bayZ)-Math.atan2(cam.tx-cam.x,cam.z-cam.tz);
   state.arrow.style.transform='rotate('+angle+'rad)';
   state.arrow.title=nearest.name+' '+distance+' m';
  }
  state.bar.hidden=!filling;state.bar.value=amount>0?Math.min(1,state.work/amount):0;
  state.delivery.hidden=!(low&&!v.deliveryAt&&!pump);
  state.delivery.disabled=garageData.coins<d.cost;
  const label='Call fuel delivery ('+d.cost+' coins)';
  if(state.delivery.textContent!==label)state.delivery.textContent=label;
 }
}
function closeStationShop(){
 byId('stationShopPanel').hidden=true;
 if(shopReturnMode==='ride')resume();
 else setupRide();
}
function renderStationShop(kind){
 const grid=byId('stationShopGrid'),titleEl=byId('stationShopTitle'),coinsEl=byId('stationShopCoins');
 if(!grid||!titleEl||!coinsEl)return;
 coinsEl.textContent=String(garageData.coins);
 grid.textContent='';
 if(kind==='repair'){
  titleEl.textContent='VERMA PAINT & REPAIR';
  const repCard=document.createElement('div');repCard.className='shop-item';
  const top=document.createElement('div');top.className='item-top';top.textContent='Full Tune & Top-Up';
  const btn=document.createElement('button');btn.type='button';btn.className='buy';
  btn.textContent='Tune-up (Free)';
  btn.onclick=()=>{if(p1.activeVehicle)p1.activeVehicle.hp=100;effect('pickup');showToast('Bike tuned!');renderStationShop(kind);};
  repCard.append(top,btn);grid.appendChild(repCard);
  for(const col of SHOP.colours){
   const owned=garageData.unlocked.includes(col.id)||col.price===0;
   const selected=garageData.selected.colour===col.id;
   const item=document.createElement('div');item.className='shop-item'+(selected?' selected':'');
   const itTop=document.createElement('div');itTop.className='item-top';
   const sw=document.createElement('span');sw.className='swatch';sw.style.background=col.value;
   const nm=document.createElement('span');nm.textContent=col.name;
   itTop.append(nm,sw);
   const b=document.createElement('button');b.type='button';
   if(selected){b.className='eq';b.textContent='Painted';b.disabled=true;}
   else if(owned){b.textContent='Apply';b.onclick=()=>{garageData.selected.colour=col.id;saveGarage();applyGarageLoadout(false);if(p1.activeVehicle)p1.activeVehicle.baseColor=col.value;renderStationShop(kind);};}
   else{
    b.className='buy';b.textContent=col.price+' Coins';b.disabled=garageData.coins<col.price;
    b.onclick=()=>{if(garageData.coins<col.price)return;garageData.coins-=col.price;garageData.unlocked.push(col.id);garageData.selected.colour=col.id;saveGarage();applyGarageLoadout(false);if(p1.activeVehicle)p1.activeVehicle.baseColor=col.value;effect('pickup');renderStationShop(kind);};
   }
   item.append(itTop,b);grid.appendChild(item);
  }
 }else if(kind==='clothes'){
  titleEl.textContent='BAZAAR HELMET & JACKETS';
  for(const itemSpec of ECONOMY.clothing){
   const owned=garageData.unlocked.includes(itemSpec.id);
   const equipped=(itemSpec.slot==='shirt'?byId('shirt')?.value:byId('helmet')?.value)?.toLowerCase()===itemSpec.value.toLowerCase();
   const card=document.createElement('div');card.className='shop-item'+(equipped?' selected':'');
   const top=document.createElement('div');top.className='item-top';
   const nm=document.createElement('span');nm.textContent=itemSpec.name;
   const sw=document.createElement('span');sw.className='swatch';sw.style.background=itemSpec.value;
   top.append(nm,sw);
   const b=document.createElement('button');b.type='button';
   if(equipped){b.className='eq';b.textContent='Wearing';b.disabled=true;}
   else if(owned){
    b.textContent='Wear';
    b.onclick=()=>{
     if(itemSpec.slot==='shirt'&&byId('shirt'))byId('shirt').value=itemSpec.value;
     if(itemSpec.slot==='helmet'&&byId('helmet'))byId('helmet').value=itemSpec.value;
     for(const p of bike)if(p.paintSlot===itemSpec.slot){p.color=itemSpec.value;if(p.mesh)p.mesh.material.color.set(itemSpec.value);}
     for(const p of walkerPlayer.parts)if(p.paintSlot===itemSpec.slot){p.color=itemSpec.value;if(p.actorMesh)p.actorMesh.material.color.set(itemSpec.value);}
     renderStationShop(kind);
    };
   }else{
    b.className='buy';b.textContent=itemSpec.price+' Coins';b.disabled=garageData.coins<itemSpec.price;
    b.onclick=()=>{
     if(garageData.coins<itemSpec.price)return;
     garageData.coins-=itemSpec.price;garageData.unlocked.push(itemSpec.id);saveGarage();
     if(itemSpec.slot==='shirt'&&byId('shirt'))byId('shirt').value=itemSpec.value;
     if(itemSpec.slot==='helmet'&&byId('helmet'))byId('helmet').value=itemSpec.value;
     for(const p of bike)if(p.paintSlot===itemSpec.slot){p.color=itemSpec.value;if(p.mesh)p.mesh.material.color.set(itemSpec.value);}
     for(const p of walkerPlayer.parts)if(p.paintSlot===itemSpec.slot){p.color=itemSpec.value;if(p.actorMesh)p.actorMesh.material.color.set(itemSpec.value);}
     effect('pickup');renderStationShop(kind);
    };
   }
   card.append(top,b);grid.appendChild(card);
  }
 }
}
function openStationShop(st){
 if(!FEATURES.economy||!st||gameState.mode!=='ride')return;
 dismissReplayPrompt();
 shopReturnMode=gameState.mode;gameState.mode='shop';currentShopKind=st.kind;clearInput();updateEngine();
 byId('setup').hidden=true;byId('helpText').hidden=true;byId('garagePanel').hidden=true;byId('achievementsPanel').hidden=true;
 byId('phonePanel').hidden=true;byId('racePanel').hidden=true;byId('onlinePanel').hidden=true;
 byId('restart').hidden=true;byId('garageBtn').hidden=true;byId('badgesBtn').hidden=true;byId('connectPhone').hidden=true;
 byId('raceBtn').hidden=true;byId('onlineRoamBtn').hidden=true;byId('rematchBtn').hidden=true;
 byId('newGameBtn').hidden=true;byId('startRaceBtn').hidden=true;byId('pauseSettings').hidden=true;byId('pauseRadio').hidden=true;
 byId('stationShopPanel').hidden=false;byId('overlay').hidden=false;byId('pause').disabled=true;
 byId('title').textContent=st.name;byId('time').textContent='';byId('action').textContent='Back';
 renderStationShop(st.kind);
}
function startActivity(kind){
 if(!FEATURES.activities||gameState.gameMode==='race'||gameState.mode!=='ride')return false;
 const spec=ACTIVITIES[kind];if(!spec)return false;
 activeActivity={kind,label:spec.label,timeLeft:spec.seconds,stopIndex:0,score:0,bestDist:0,reward:spec.reward};
 if(kind==='delivery'&&activityTargetRing){
  const pt=spec.stops[0];
  activityTargetRing.x=pt.x;activityTargetRing.z=pt.z;activityTargetRing.y=roadHeight(pt.x,pt.z)+.08;
  activityTargetRing.visible=true;
 }else if(activityTargetRing)activityTargetRing.visible=false;
 showToast(spec.label+' started!',2.2);
 updateActivities(0);
 return true;
}
function cancelActivity(notify=true){
 if(!activeActivity)return;
 activeActivity=null;
 if(activityTargetRing)activityTargetRing.visible=false;
 if(byId('activityHud'))byId('activityHud').hidden=true;
 if(notify)showToast('Activity cancelled',1.6);
}
function finishActivity(success,summary){
 const reward=success?(activeActivity?.reward||15):0;
 activeActivity=null;
 if(activityTargetRing)activityTargetRing.visible=false;
 if(byId('activityHud'))byId('activityHud').hidden=true;
 if(reward>0&&typeof addCoins==='function')addCoins(reward);
 if(success)effect('pickup');
 showToast(summary+(reward?' (+'+reward+' Coins)':''),3.2);
}
function handleContextAction(){
 if(gameState.mode!=='ride')return;
 if(nearbyStation){openStationShop(nearbyStation);return;}
 if(nearbyActivity&&!activeActivity){startActivity(nearbyActivity.key);return;}
}
function updateEconomy(dt){
 if(!FEATURES.economy){nearbyStation=null;return;}
 const px=playerX(),pz=playerZ();
 nearbyStation=null;
 for(let i=0;i<stationRings.length;i++){
  const {st,actor:a}=stationRings[i];
  if(st.expanded&&!districtsAvailable())continue;
  const d=Math.hypot(px-st.x,pz-st.z);
  a.yaw+=dt*1.2;
  if(d<=ECONOMY.shopTriggerRadius)nearbyStation=st;
 }
 updateFuelService(dt);
}
function updateActivities(dt){
 const hud=byId('activityHud'),txt=byId('activityText');
 if(!FEATURES.activities||gameState.gameMode==='race'){
  nearbyActivity=null;
  if(hud)hud.hidden=true;
  if(activityTargetRing)activityTargetRing.visible=false;
  return;
 }
 const px=playerX(),pz=playerZ();
 nearbyActivity=null;
 for(let i=0;i<activityStartRings.length;i++){
  const entry=activityStartRings[i];
  entry.actor.visible=!activeActivity;
  entry.actor.yaw+=dt*1.8;
  if(!activeActivity&&Math.hypot(px-entry.spec.x,pz-entry.spec.z)<=ACTIVITIES.triggerRadius)nearbyActivity=entry;
 }
 if(!activeActivity){
  if(hud)hud.hidden=true;
  if(activityTargetRing)activityTargetRing.visible=false;
  return;
 }
 activeActivity.timeLeft=Math.max(0,activeActivity.timeLeft-dt);
 const act=activeActivity,spec=ACTIVITIES[act.kind];
 if(act.kind==='delivery'){
  const targets=spec.stops,isDrop=act.stopIndex>=targets.length;
  const target=isDrop?spec.dropoff:targets[act.stopIndex];
  if(activityTargetRing){
   activityTargetRing.x=target.x;activityTargetRing.z=target.z;activityTargetRing.y=roadHeight(target.x,target.z)+.08;
   activityTargetRing.visible=true;activityTargetRing.yaw+=dt*2.4;
  }
  if(Math.hypot(px-target.x,pz-target.z)<=spec.pickupRadius){
   effect('pickup');
   if(isDrop){finishActivity(true,'Delivery complete!');return;}
   act.stopIndex++;
   showToast(act.stopIndex>=targets.length?'Deliver to customer!':'Picked up '+act.stopIndex+'/'+targets.length,1.8);
  }
  if(txt)txt.textContent='Delivery '+(isDrop?'Dropoff':act.stopIndex+'/'+targets.length)+' · '+Math.ceil(act.timeLeft)+'s';
 }else if(act.kind==='driftZone'){
  const inside=Math.hypot(px-spec.x,pz-spec.z)<=spec.radius;
  if(inside&&driftActive)act.score+=Math.abs(gameState.steer*gameState.velocity)*dt*DRIFT.pointsPerSecond;
  if(txt)txt.textContent='Drift Zone · '+Math.round(act.score)+'/'+spec.minPoints+' pts · '+Math.ceil(act.timeLeft)+'s';
 }else if(act.kind==='longJump'){
  if(txt)txt.textContent='Long Jump · Best '+Math.round(act.bestDist)+'m · '+Math.ceil(act.timeLeft)+'s';
 }else if(act.kind==='wheelieChallenge'){
  if(pressed('ShiftLeft','ShiftRight')&&!gameState.stunt.air&&gameState.velocity>2)act.bestDist+=gameState.velocity*dt;
  if(txt)txt.textContent='Wheelie · '+Math.round(act.bestDist)+'/'+spec.targetDist+'m · '+Math.ceil(act.timeLeft)+'s';
 }
 if(hud)hud.hidden=false;
 if(act.timeLeft<=0){
  if(act.kind==='delivery')finishActivity(false,"Time's up! Try again anytime");
  else if(act.kind==='driftZone')finishActivity(act.score>=spec.minPoints,'Drift Zone: '+Math.round(act.score)+' pts');
  else if(act.kind==='longJump')finishActivity(act.bestDist>=spec.targetDist,'Long Jump: '+Math.round(act.bestDist)+'m');
  else if(act.kind==='wheelieChallenge')finishActivity(act.bestDist>=spec.targetDist,'Wheelie: '+Math.round(act.bestDist)+'m');
 }
}
function syncContextPrompt(){
 const wrap=byId('contextPrompt'),btn=byId('contextPromptBtn');
 if(!wrap||!btn)return;
 const riding=gameState.mode==='ride',shop=riding&&gameState.gameMode!=='race'&&nearbyStation;
 const phoneContext=riding&&phoneContextEnabled();
 let action=null;
 if(phoneContext){
  const fuel=fuelStates[1];
  action=fuel.canRefuel?'refuel':shop?'shop':isTwoPlayer()?null:phoneVehicleAction();
  if(!action&&fuel.refuelShortfall)action='refuelUnavailable';
  updatePhoneContextAction(action,fuel.filling,fuel.bar.value,fuel.refuelShortfall);
 }else updatePhoneContextAction(null);
 if(gameState.mode!=='ride'||gameState.gameMode==='race'){wrap.hidden=true;return;}
 if(nearbyStation){
  wrap.hidden=phoneContext;
  if(!phoneContext)btn.textContent=isPhoneLayout()?nearbyStation.name:'Press G · '+nearbyStation.name;
 }else if(nearbyActivity&&!activeActivity){
  wrap.hidden=false;
  btn.textContent=(isPhoneLayout()?'Start ':'Press G · Start ')+nearbyActivity.spec.label;
 }else wrap.hidden=true;
}
function updateLivingWorld(dt){
 const lHud=byId('livingHud');
 if(!FEATURES.livingWorld){
  activePowerCutBlock=-1;
  for(const lan of powerCutLanterns)lan.visible=false;
  if(lHud)lHud.hidden=true;
  return;
 }
 // 1. Night block power cuts
 const isNight=light[6]>.5;
 activePowerCutBlock=isNight?Math.floor(gameState.laneTime/LIVING_WORLD.powerCut.cycleSeconds)%LIVING_WORLD.powerCut.blockCount:-1;
 for(const lan of powerCutLanterns)lan.visible=isNight&&lan.blockId===activePowerCutBlock;
 if(lHud){
  const inCut=inPowerCutNow();
  if(inCut){lHud.textContent='Night power cut · Block '+(activePowerCutBlock+1)+' (generators active)';lHud.hidden=false;}
  else lHud.hidden=true;
 }
 const zone=LIVING_WORLD.schoolZone,px=playerX(),pz=playerZ(),kmh=gameState.walking?0:Math.abs(gameState.velocity)*3.6;
 const inside=(Math.abs(px)<=zone.legacyHalfWidth&&pz>=zone.minZ&&pz<=zone.maxZ)||
  (districtsAvailable()&&Math.abs(px-districtSchool.at[0])<=zone.districtHalfWidth&&Math.abs(pz-districtSchool.at[1])<=zone.districtHalfLength);
 if(FEATURES.notifications){
  if(inside&&!schoolInside)notify('schoolEntry','School zone - please slow down','warning');
  setSchoolNotification(inside,zone.limitKmh,kmh>=zone.dangerKmh?'danger':kmh>zone.limitKmh?'warning':'info');
 }
 schoolInside=inside;
 if(inside&&kmh>zone.warnKmh&&performance.now()>=nextSchoolWhistle){
  nextSchoolWhistle=performance.now()+zone.whistleCooldown*1000;
  effect('whistle');
  if(!FEATURES.notifications)showToast('School Zone! Slow down ('+zone.limitKmh+' km/h)',2.2);
 }
 updateDistrictBanner();
}
export {
 L, OPEN_WORLD, TAU, activeActivity, activityTargetRing, actor, actors, addHouseParts, addToCell,
 advanceLaneLife, advanceLight, advanceTrails, advanceWeather, applyOsmWorld,
 beginWalkCameraBlend, bike, blendColor, box, buildEffectsAndResidents, buildFuelPumps,
 buildLandmarkGates, buildServiceMarkers, buildStreet, buildWorldActors, byId,
 callFuelDelivery, cameraMode, cancelActivity, carLength, carWidth, cellAt, cellKey, cellSize,
 cellColumn, cellRow, cellX, clamp, closeStationShop, coins, cycleDay, cycleFestival, cycleView, cycleWeather, cyl,
 dust, effectPools, effectiveLight, emitTrail, emptyCell, enterPhoto, exitPhoto, extendColony,
 fogAmount, follow, fuelKeyDown, fuelPumpSolids, fuelPumps, fuelServiceEnabled, fuelStates,
 handleContextAction, helmetView, houseCells, inPalwalPark, inPowerCutNow, indexArea, junctionPatches,
 keepCameraClear, leaf, lifeActors, light, marks, mix, nearRiders, networkRoads, orbitCamera,
 paintSky, parkBuilt, parkGroundWarnings, parkGroundY, parkRampMesh, parkRampProfile,
 parkSolids, parkedVehicleGround, pavingY, poseHeight, positionFuelMarkers, powerCutLanterns,
 raceGates, radians, rainAmount, resetExtras, residents, roadFaces, roadHeight, roadPlacement,
 sceneryCells, secretFound, setHelmetCam, setupCameraModes, setupFuelAndActivities,
 setupLighting, setupSky, setupWorldEffects, sky, smoke, speedBreakerList, surfaceAt,
 syncContextPrompt, trailPools, updateActivities, updateAmbientLabels, updateEconomy,
 updateExtras, updateLivingWorld, updateTraffic, updateViewLabel, walkCameraBlend, wheels,
 world,
};
