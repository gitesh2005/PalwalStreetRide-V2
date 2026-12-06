import {
 applyExhaustProfile,
} from './audio.js';
import {
 legalWalk, obstacleAt, parkWalkHeight,
} from './collision.js';
import {
 BIKES, FEATURES, LANE_HALF, PERSONAL, PHONE_CONTROLLER, ROAD_NETWORK, SHOP, TRAFFIC,
 VEHICLES, WALK, tr,
} from './config.js';
import {
 clearInput, idlePlayerInput,
} from './input.js';
import {
 isTwoPlayer, raceNames,
} from './multiplayer.js';
import { resetReplay } from './replay.js';
import {
 poseRider, poseWalker, setWalkVisuals, walkerPlayer,
} from './rider.js';
import {
 garageData, progressState,
} from './save.js';
import {
 freshStuntAt, p1, p2,
} from './simulation.js';
import {
 currentKey, showToast,
} from './ui.js';
import {
 actor, beginWalkCameraBlend, bike, box, byId, cyl, inPalwalPark, leaf, mix, networkRoads,
 parkBuilt, parkGroundY, parkedVehicleGround, roadHeight, roadPlacement, wheels, world,
} from './world.js';
import { gameState } from './state.js';
import { isPhoneLayout } from './phone-ui.js';

let
 headlightLens, p2Actor;

function buildBikeModels(){
 // A small, layered red road bike, with spoked wheels and a helmeted rider.
 gameState.group=bike;
 for(const z of [-.86,.88]){
  cyl('#292c29',0,.42,z,.83,.27,.83,0,0,Math.PI/2);
  cyl('#8b998e',0,.42,z,.59,.285,.59,0,0,Math.PI/2);
  cyl('#333d38',0,.42,z,.47,.30,.47,0,0,Math.PI/2);
  for(let i=0;i<3;i++)wheels.push(box('#afb3a0',0,.42,z,.315,.049,.45,i*Math.PI/3));
 }
 box('#343d36',0,.66,.03,.45,.45,1.15);
 box('#aa392d',0,.94,-.12,.52,.38,.86,-.13);
 box('#dd5840',0,1.11,-.26,.49,.2,.56,-.17);
 box('#252e2b',0,1.04,.5,.54,.16,.68);
 box('#bb4330',0,.91,.82,.48,.19,.54,.13);
 box('#fa7354',0,.92,1.103,.35,.14,.04);
 box('#ead9ae',0,.74,1.09,.34,.16,.035);
 for(const s of [-1,1]){
  box('#a4aaa0',s*.19,.77,-.79,.085,.8,.09,-.23);
  box('#48514b',s*.18,.54,.55,.085,.09,.73,-.19);
  }
 cyl('#a6a99a',.32,.49,.67,.16,.9,.16,Math.PI/2);
 const handlebar=box('#4a5049',0,1.3,-.66,.87,.076,.09);
 handlebar.joint='bar';
 for(const side of [-1,1])box('#48514b',side*.32,.48,.18,.21,.06,.1);
 headlightLens=box('#f9e3a6',0,1.13,-.86,.26,.22,.12);
}
function riderPiece(joint,make,color,x,y,z,w,h,d,paintSlot){
  const part=make(color,x,y,z,w,h,d);Object.assign(part,{joint,isRider:true,isHead:joint==='head',paintSlot,rest:[x,y,z],riderW:w,riderH:h,riderD:d});return part;
}
function buildVehicleModels(){
 {const s2=box('#ffd479',0,.95,.83,.11,.025,.48,.13);s2.paintSlot='sticker';s2.visible=false;}
 // Variant trim uses the same local coordinates as the existing bike.
 for(const p of bike)if(!p.isRider)p.vehicleBody='motorcycle';
 for(const w of wheels)w.vehicleWheel='motorcycle';
 if(FEATURES.bikeSelection)for(const [name,profile] of Object.entries(BIKES))for(const [finish,...dimensions] of profile.trim){
  const p=box(finish==='paint'?PERSONAL.bike:finish,...dimensions);p.variant=name;p.vehicleBody='motorcycle';p.visible=false;
  if(finish==='paint')p.paintSlot='paint';
 }
 if(FEATURES.vehicles){
  const prevGroup=gameState.group;gameState.group=bike;
  for(const vType of ['scooter','auto','car','tractor','bicycle']){
   const startLen=bike.length,wheelStart=wheels.length;
   addVehicleModelParts(vType,PERSONAL.bike,wheels);
   for(let i=startLen;i<bike.length;i++){bike[i].vehicleBody=vType;bike[i].visible=false;}
   for(let i=wheelStart;i<wheels.length;i++)wheels[i].vehicleWheel=vType;
  }
  gameState.group=prevGroup;
 }
 gameState.group=world;
}
function addVehicleModelParts(typeId,color,wheelSink=null){
 const col=color||PERSONAL.bike;
 if(typeId==='motorcycle'){
  for(const p of bike)if(!p.variant&&p.vehicleBody==='motorcycle'){
   const clone={...p,visible:true};
   if(clone.paintSlot==='paint')clone.color=col;
   if(wheelSink&&wheels.includes(p))wheelSink.push(clone);
   gameState.group.push(clone);
  }
  return;
 }
 const wheel=(x,y,z,dia,thick)=>{
  cyl('#262926',x,y,z,dia,thick,dia,0,0,Math.PI/2);
  cyl('#8c968e',x,y,z,dia*.66,thick+.015,dia*.66,0,0,Math.PI/2);
  for(let i=0;i<2;i++){
   const sp=box('#b3b7a6',x,y,z,thick+.02,dia*.75,.045,i*Math.PI/2);
   sp.isWheel=true;
   if(wheelSink)wheelSink.push(sp);
  }
 };
 if(typeId==='scooter'){
  const p0=box(col,0,.55,.06,.44,.32,1.25);p0.paintSlot='paint';
  const p1=box(col,0,.84,-.48,.42,.56,.26,-.18);p1.paintSlot='paint';
  box('#2b312f',0,.82,.26,.38,.14,.74);
  box('#484d46',0,1.24,-.48,.76,.07,.09).joint='bar';
  box('#f9e3a6',0,1.12,-.62,.2,.16,.1);
  wheel(0,.28,-.64,.56,.16);wheel(0,.28,.64,.56,.16);
 }else if(typeId==='auto'){
  const tub=box(col,0,.58,.15,1.22,.64,2.15);tub.paintSlot='paint';
  const nose=box(col,0,.64,-.9,.96,.58,.46);nose.paintSlot='paint';
  box('#f2c641',0,1.62,.2,1.22,.16,2.08);
  box('#f2c641',0,1.12,1.08,1.2,.84,.26);
  box('#2a312e',0,.72,-.22,.82,.16,.52);
  box('#42565c',0,1.18,-.78,1.04,.58,.08,-.2);
  for(const sx of [-1,1]){box('#2a312e',sx*.58,1.12,-.7,.08,.96,.08);box('#2a312e',sx*.58,1.12,.92,.08,.96,.08);}
  box('#f9e3a6',0,.62,-1.14,.26,.2,.08);
  box('#2a2d2b',0,1.02,-.56,.62,.07,.08).joint='bar';
  wheel(0,.28,-.92,.56,.18);
  for(const sx of [-1,1])wheel(sx*.56,.28,.72,.56,.18);
 }else if(typeId==='car'){
  const chassis=box(col,0,.54,0,1.64,.58,3.45);chassis.paintSlot='paint';
  const roof=box(col,0,1.38,.12,1.4,.12,1.88);roof.paintSlot='paint';
  const hood=box(col,0,.84,-1.05,1.56,.12,1.25);hood.paintSlot='paint';
  box('#455860',0,1.08,.12,1.36,.52,1.94);
  box('#323a3d',0,.34,-1.74,1.58,.18,.14);box('#323a3d',0,.34,1.74,1.58,.18,.14);
  for(const sx of [-1,1]){
   box('#fff0b3',sx*.58,.62,-1.74,.32,.16,.06);box('#e04b3b',sx*.58,.62,1.74,.32,.16,.06);
   for(const dz of [-1.06,1.06])wheel(sx*.78,.34,dz,.68,.24);
  }
 }else if(typeId==='tractor'){
  const hood=box(col,0,1.08,-.56,.92,.72,1.65);hood.paintSlot='paint';
  for(const sx of [-1,1]){const fn=box(col,sx*.76,.96,.72,.46,.22,1.28);fn.paintSlot='paint';}
  box('#2c302e',0,.62,0,.76,.48,2.55);
  cyl('#3a3d3b',.38,1.55,-.65,.12,.85,.12);
  box('#f9e3a6',0,.96,-1.4,.3,.22,.08);
  box('#242926',0,1.16,.72,.64,.16,.56);box('#242926',0,1.42,.95,.64,.42,.14);
  cyl('#2b302d',0,1.32,-.02,.44,.07,.44);
  for(const sx of [-1,1]){
   wheel(sx*.78,.56,.82,1.12,.38);
   wheel(sx*.66,.32,-1.05,.64,.22);
  }
 }else if(typeId==='bicycle'){
  const barCol=col;
  const f1=box(barCol,0,.72,-.04,.07,.07,.98,-.22);f1.paintSlot='paint';
  const f2=box(barCol,0,.64,.2,.07,.62,.07,.24);f2.paintSlot='paint';
  box('#655344',0,.96,.24,.24,.08,.28);
  box('#828980',0,.78,-.46,.07,.66,.07,-.15);
  box('#464d4b',0,1.1,-.48,.58,.06,.07).joint='bar';
  wheel(0,.33,-.56,.66,.09);wheel(0,.33,.56,.66,.09);
 }
}
const trafficActors=[];
function buildTrafficModels(){
 if(FEATURES.traffic){
  const tSpawns=[
   ['auto',LANE_HALF*.42,38],['scooter',-LANE_HALF*.28,98],['cow',.9,122],['milkman',LANE_HALF*.62,165],
   ['cart',-LANE_HALF*.45,260],['auto',LANE_HALF*.42,320],['scooter',-LANE_HALF*.28,410],['cow',-.8,465]
  ];
  for(const [kind,id,along,offset] of ROAD_NETWORK.traffic){
   const p=roadPlacement(id,along,offset);tSpawns.push([kind,p.x,p.z,id,along,offset]);
  }
  const typeCounts={};
  for(const [tType,lx,lz,roadId,along,offset] of tSpawns){
   const spec=TRAFFIC.types[tType];if(!spec)continue;
   typeCounts[tType]=(typeCounts[tType]||0)+1;
   if(!roadId&&typeCounts[tType]>spec.count)continue;
   const a=actor('traffic_'+tType);
   a.trafficType=tType;a.spec=spec;a.baseX=lx;a.startZ=lz;a.x=lx;a.z=lz;a.yaw=tType==='cow'?Math.PI*.15:Math.PI;
   a.cooldown=0;a.dodgeTimer=0;a.dodgeDir=1;a.visible=false;
   if(roadId){a.road=networkRoads.get(roadId);a.along=along;a.offset=offset;a.roadPose={};a.alongStart=along;}
   trafficActors.push(a);gameState.group=a.parts;
   if(tType==='auto'){
    box('#2f6f44',0,.62,.15,1.18,.68,1.95);
    box('#f2c641',0,1.42,.15,1.14,.14,1.9);
    box('#f2c641',0,1.08,.96,1.12,.68,.26);
    box('#42565c',0,1.08,-.72,.92,.48,.08,-.2);
    for(const s of [-1,1])for(const y of [1.05])box('#2a312e',s*.54,y,-.65,.07,.68,.07);
    cyl('#282b29',0,.3,-.82,.56,.18,.56,0,0,Math.PI/2);
    for(const s of [-1,1])cyl('#282b29',s*.55,.3,.72,.56,.18,.56,0,0,Math.PI/2);
    box('#f7e6a8',0,.62,-.85,.22,.18,.08);
   }else if(tType==='scooter'){
    for(const dz of [-.62,.62]){cyl('#2a2d2b',0,.28,dz,.54,.16,.54,0,0,Math.PI/2);cyl('#9ba69c',0,.28,dz,.34,.18,.34,0,0,Math.PI/2);}
    box('#4a8da8',0,.56,.08,.38,.36,1.18);
    box('#4a8da8',0,.84,-.46,.32,.56,.22,-.2);
    box('#2b312f',0,.83,.25,.36,.13,.62);
    box('#4a5049',0,1.15,-.48,.68,.06,.08);
    box('#b97c52',0,1.34,.12,.44,.6,.28,-.1);
    box('#485156',0,.92,.14,.36,.42,.42);
    leaf('#d9cfba',0,1.82,.04,.4,.4,.42);
   }else if(tType==='milkman'){
    for(const dz of [-.52,.52]){cyl('#313835',0,.32,dz,.62,.08,.62,0,0,Math.PI/2);cyl('#aeb8ac',0,.32,dz,.45,.09,.45,0,0,Math.PI/2);}
    box('#54796d',0,.54,0,.09,.09,.9,-.3);
    box('#635345',0,.82,.18,.24,.07,.28);
    box('#535959',0,1.12,-.48,.48,.06,.08);
    box('#c9d4cc',0,1.3,.05,.4,.62,.25,-.15);
    leaf('#a97d5d',0,1.76,-.02,.32,.36,.32);
    for(const s of [-1,1]){
     box('#485255',s*.13,.66,.08,.14,.62,.16).stride=s;
     cyl('#cfd7d3',s*.23,.9,.44,.22,.4,.22);
    }
   }else if(tType==='cart'){
    box('#7c5636',0,.78,0,.98,.24,1.65);
    box('#68462a',0,.92,0,.94,.08,1.58);
    for(const s of [-1,1])for(const dz of [-.56,.56])cyl('#46382c',s*.48,.32,dz,.58,.11,.58,0,0,Math.PI/2);
    leaf('#5fa34c',-.2,1.06,-.3,.42,.26,.44);leaf('#d9583b',.22,1.06,-.2,.38,.26,.42);
    leaf('#e8b842',-.18,1.06,.28,.4,.26,.44);leaf('#73a84a',.2,1.06,.3,.38,.24,.4);
    box('#7c5636',0,.95,.96,.72,.07,.34);
    box('#a87e5b',0,1.2,1.22,.4,.58,.24);
    leaf('#b38968',0,1.64,1.22,.3,.36,.3);
   }else if(tType==='cow'){
    box('#ece5d4',0,.86,0,.58,.58,1.25);
    box('#78563c',.12,.92,.1,.4,.42,.5);
    box('#ece5d4',0,1.06,-.76,.36,.36,.38);
    for(const s of [-1,1]){
     box('#cfc6b0',s*.18,1.26,-.72,.08,.18,.08,0,0,s*.45);
     for(const dz of [-.44,.44])box('#dfd6c4',s*.18,.34,dz,.14,.62,.14).stride=s*dz>0?1:-1;
    }
    box('#cfc6b0',0,.8,.66,.07,.46,.07,.3);
   }
   for(const p of a.parts)p.restPitch=p.rx;
  }
 }
}
const paintParts=new Map([['#aa392d','paint'],['#dd5840','paint'],['#bb4330','paint'],['#ede3c7','helmet'],['#b87536','shirt'],['#cb8e4c','shirt'],['#ba7a3c','shirt']]);
function buildParkedVehicles(){
 p2Actor=actor('p2bike',bike.filter(p=>!p.variant).map(p=>{
  const paintSlot=p.paintSlot||paintParts.get(p.color);
  return {...p,paintSlot,color:paintSlot==='paint'||paintSlot==='shirt'?PHONE_CONTROLLER.p2Color:p.color,isWheel:wheels.includes(p)};
 }));
 p2Actor.visible=false;
 p2Actor.pivot=.94;
 if(FEATURES.vehicles){
  const makeWorldVehicle=(id,typeId,x,z,heading,color,occupied)=>{
   const spec=VEHICLES.types[typeId]||VEHICLES.types.motorcycle;
   const a=actor('parked_'+typeId);a.vehicleId=id;a.vehicleType=typeId;a.spec=spec;
   a.baseColor=color||PERSONAL.bike;a.x=x;a.z=z;a.y=parkedVehicleGround(x,z);a.yaw=-heading;a.heading=heading;
   a.occupied=occupied;a.visible=!occupied;a.fuel=100;a.hp=100;a.pivot=0;
   gameState.group=a.parts;addVehicleModelParts(typeId,a.baseColor);
   for(const p of a.parts)if(p.paintSlot==='paint')p.color=a.baseColor;
   worldVehicles.push(a);return a;
  };
  makeWorldVehicle('starter_1','motorcycle',0,-16,Math.PI,PERSONAL.bike,1);
  makeWorldVehicle('starter_2','motorcycle',PHONE_CONTROLLER.laneOffsets[1],-16,Math.PI,PHONE_CONTROLLER.p2Color,2);
  VEHICLES.spawns.forEach(([typeId,x,z,h,col],i)=>makeWorldVehicle('spawn_'+i,typeId,x,z,h,col,0));
 }
}
const worldVehicles=[];
function activeVehicleSpec(s){
 return VEHICLES.types[s?.vehicleType||'motorcycle']||VEHICLES.types.motorcycle;
}
function riderSeat(s){return VEHICLES.SEAT[s.vehicleType]||VEHICLES.SEAT.motorcycle;}
function setupVehicleState(){
 gameState.seatDebugActive=false;
}
function setPlayerVehicle(s,targetV,slot=1,leaveOldParked=true){
 if(!FEATURES.vehicles||!targetV)return;
 const prevV=s.activeVehicle;
 if(prevV&&prevV!==targetV){
  if(leaveOldParked){
   prevV.occupied=0;prevV.x=s.x;prevV.z=s.z;prevV.y=parkedVehicleGround(s.x,s.z);
   prevV.heading=s.heading;prevV.yaw=-s.heading;prevV.hp=s.hp??100;
   prevV.visible=true;
  }else{
   prevV.occupied=0;prevV.visible=true;
  }
 }
 targetV.occupied=slot;targetV.visible=false;
 s.activeVehicle=targetV;s.vehicleType=targetV.vehicleType;
 s.fuel=targetV.fuel??100;s.hp=targetV.hp??100;
 progressState.vehiclesTried.add(targetV.vehicleType);
 const parts=s===p1?bike:p2Actor.parts;
 const pColor=slot===1?(targetV.vehicleType==='motorcycle'?(byId('paint')?.value||targetV.baseColor):targetV.baseColor):targetV.baseColor;
 for(const p of parts){
  if(!p.vehicleBody)continue;
  let show=p.vehicleBody===targetV.vehicleType;
  if(p.variant)show=show&&(BIKES[p.variant]===gameState.selectedBike);
  p.visible=show;
  if(p.paintSlot==='paint'&&pColor){
   p.color=pColor;
   if(p.mesh)p.mesh.material.color.set(pColor);
   else if(p.actorMesh)p.actorMesh.material.color.set(pColor);
  }
  if(p.mesh)p.mesh.visible=show;
  if(p.actorMesh)p.actorMesh.visible=show;
 }
 s.pose=null;s.riderPoseDt=0;
 gameState.worldNeedsPaint=true;
}
function nearestParkedVehicle(x,z,maxDist=VEHICLES.switchDistance){
 if(!FEATURES.vehicles)return null;
 let best=null,bestD=maxDist*maxDist;
 for(const v of worldVehicles){
  if(!v.visible||v.occupied)continue;
  const dSq=(v.x-x)*(v.x-x)+(v.z-z)*(v.z-z);
  if(dSq<bestD){bestD=dSq;best=v;}
 }
 return best;
}
function leaveCurrentVehicleParked(){
 if(FEATURES.vehicles&&p1.activeVehicle){
  const v=p1.activeVehicle;
 v.occupied=0;v.x=gameState.posX;v.z=gameState.posZ;v.y=parkedVehicleGround(gameState.posX,gameState.posZ);v.heading=gameState.heading;v.yaw=-gameState.heading;
  v.hp=p1.hp;v.visible=true;
 }
}
function walkerGround(x,z){
 const y=parkWalkHeight(x,z);
 return parkBuilt&&inPalwalPark(x,z)?y+parkGroundY(x,z)-roadHeight(x,z):y;
}
function updateWalkerRoot(){
 walkerPlayer.x=gameState.walkX;walkerPlayer.y=walkerGround(gameState.walkX,gameState.walkZ);walkerPlayer.z=gameState.walkZ;walkerPlayer.yaw=-gameState.walkYaw;
}
function vehicleFootprint(x,z,vx,vz,yaw,spec,margin){
 const dx=x-vx,dz=z-vz,cos=Math.cos(yaw),sin=Math.sin(yaw);
 return Math.abs(dx*cos-dz*sin)<spec.halfW+margin&&Math.abs(dx*sin+dz*cos)<spec.halfD+margin;
}
function walkSpotClear(x,z){
 return legalWalk(x,z,gameState.walking?gameState.walkZ:undefined)&&(!isTwoPlayer()||!vehicleFootprint(x,z,p2.x,p2.z,p2.heading,activeVehicleSpec(p2),WALK.clearance));
}
function walkCameraBlocked(x,y,z){
 if(obstacleAt(x,z,y,.32,.3,.35))return true;
 if(isTwoPlayer()&&Math.abs(y-roadHeight(p2.x,p2.z)-p2.stunt.height-.85)<=1.05&&
  vehicleFootprint(x,z,p2.x,p2.z,p2.heading,activeVehicleSpec(p2),.3))return true;
 return !gameState.walking&&y<roadHeight(gameState.posX,gameState.posZ)+1.8&&vehicleFootprint(x,z,gameState.posX,gameState.posZ,gameState.heading,activeVehicleSpec(p1),.3);
}
function walkPathClear(fromX,fromZ,x,z){
 const count=Math.max(1,Math.ceil(Math.hypot(x-fromX,z-fromZ)/.25));
 for(let i=1;i<=count;i++)if(!walkSpotClear(mix(fromX,x,i/count),mix(fromZ,z,i/count)))return false;
 return true;
}
function dismountSpot(){
 const spec=activeVehicleSpec(p1),sin=Math.sin(gameState.heading),cos=Math.cos(gameState.heading);
 const dirs=[[-cos,-sin],[cos,sin],[-sin,cos],[sin,-cos]];
 const clearStart=walkSpotClear(gameState.posX,gameState.posZ);
 for(let distance=WALK.exitDistance;distance<=WALK.exitLimit+.001;distance+=WALK.exitStep){
  for(const [dx,dz] of dirs){
   const x=gameState.posX+dx*distance,z=gameState.posZ+dz*distance;
   if(!walkSpotClear(x,z)||vehicleFootprint(x,z,gameState.posX,gameState.posZ,gameState.heading,spec,WALK.clearance))continue;
   if(!clearStart||walkPathClear(gameState.posX,gameState.posZ,x,z))return {x,z};
  }
 }
 return null;
}
function beginEnterVehicle(target){
 const dx=gameState.walkX-target.x,dz=gameState.walkZ-target.z,distance=Math.hypot(dx,dz);
 const cos=Math.cos(target.heading||0),sin=Math.sin(target.heading||0);
 const side=Math.abs(dx*cos-dz*sin),along=Math.abs(dx*sin+dz*cos);
 const reach=Math.min(1,(target.spec.halfW+WALK.clearance+.02)/Math.max(side,.0001),
  (target.spec.halfD+WALK.clearance+.02)/Math.max(along,.0001));
 const x=target.x+dx*reach,z=target.z+dz*reach;
 if(distance&&(!walkSpotClear(x,z)||!walkPathClear(gameState.walkX,gameState.walkZ,x,z))){
  showToast('Move to a clear side of the vehicle');return;
 }
 resetReplay();clearInput();gameState.velocity=0;gameState.walkPhase=0;
 p1.mountAnim={target,fromX:gameState.walkX,fromZ:gameState.walkZ,x,z,elapsed:0};
}
function finishEnterVehicle(targetV){
 if(!targetV)return;
 gameState.posX=targetV.x;gameState.posZ=targetV.z;gameState.heading=targetV.heading||0;gameState.velocity=gameState.steer=gameState.lean=0;
 const {total,best,driftBank:bank}=gameState.stunt;
 gameState.stunt=freshStuntAt(gameState.posX,gameState.posZ,gameState.heading);gameState.stunt.total=total;gameState.stunt.best=best;gameState.stunt.driftBank=bank;
 gameState.walking=false;p1.mountAnim=null;
 setPlayerVehicle(p1,targetV,1,false);
 poseRider(p1,bike,idlePlayerInput,0,1,true,true);
 setWalkVisuals();
 showToast(tr('Entered {0}',tr(activeVehicleSpec(p1).label)));
 beginWalkCameraBlend();
}
function handleVehicleToggle(slot=1){
 if(gameState.mode!=='ride')return;
 if(slot===2){
  if(!isTwoPlayer()||!FEATURES.vehicles||p2.stunt.air||p2.stunt.crash)return;
  const near=nearestParkedVehicle(p2.x,p2.z,VEHICLES.switchDistance);
  if(!near)return;
  const oldX=p2.x,oldZ=p2.z,oldH=p2.heading;
  p2.x=near.x;p2.z=near.z;p2.heading=near.heading||0;p2.velocity=0;
  const prevV=p2.activeVehicle;
  if(prevV&&prevV!==near){
   prevV.occupied=0;prevV.x=oldX;prevV.z=oldZ;prevV.y=parkedVehicleGround(oldX,oldZ);
   prevV.heading=oldH;prevV.yaw=-oldH;prevV.visible=true;
  }
  setPlayerVehicle(p2,near,2,false);
  poseRider(p2,p2Actor.parts,idlePlayerInput,0,2);
  showToast(raceNames[2]+': '+tr(activeVehicleSpec(p2).label),1.6);
  return;
 }
 toggleWalk();
}
function vehicleToBoard(){
 const own=p1.activeVehicle,x=gameState.walkX,z=gameState.walkZ;
 return nearestParkedVehicle(x,z)||
  (own?.visible&&!own.occupied&&Math.hypot(x-own.x,z-own.z)<=WALK.exitLimit?own:null);
}
function canBoardWithoutParkedVehicle(){
 return !FEATURES.vehicles&&Math.hypot(gameState.walkX-gameState.posX,gameState.walkZ-gameState.posZ)<=WALK.boardDistance;
}
export function phoneVehicleAction(){
 if(!FEATURES.walkMode||p1.mountAnim||gameState.stunt.air||gameState.stunt.crash)return null;
 if(!gameState.walking)return 'exit';
 return vehicleToBoard()||canBoardWithoutParkedVehicle()?'enter':null;
}
function toggleWalk(){
 if(!FEATURES.walkMode||gameState.mode!=='ride'||p1.mountAnim||gameState.stunt.air||gameState.stunt.crash)return;
 if(gameState.walking){
  const near=vehicleToBoard();
  if(near)beginEnterVehicle(near);
  else if(canBoardWithoutParkedVehicle()){
   resetReplay();
   gameState.walking=false;poseRider(p1,bike,idlePlayerInput,0,1,true,true);setWalkVisuals();beginWalkCameraBlend();
  }else showToast('Move closer to your vehicle to board');
  return;
 }
 const spot=dismountSpot();
 if(!spot){showToast('No clear space to get off');return;}
 resetReplay();
 clearInput();gameState.velocity=gameState.steer=gameState.lean=gameState.driftSlip=0;gameState.stunt.pitch=gameState.stunt.roll=gameState.stunt.yaw=0;gameState.p1Boosting=false;
 leaveCurrentVehicleParked();
 p1.pose=null;p1.riderPoseDt=0;
 gameState.walking=true;gameState.walkX=spot.x;gameState.walkZ=spot.z;gameState.walkYaw=gameState.heading;gameState.walkPhase=0;
 poseWalker(0,0);updateWalkerRoot();setWalkVisuals();
 beginWalkCameraBlend();
 showToast(isPhoneLayout()?(FEATURES.phoneContextAction?'Walking · tap Enter near a vehicle to ride':'Walking · tap Walk near a vehicle to ride'):tr('Walking — press {0} near vehicle to ride',currentKey('KeyE')));
}
function applyGarageLoadout(syncPickers=true){
 const col=SHOP.colours.find(x=>x.id===garageData.selected.colour)||SHOP.colours[0];
 const stk=SHOP.stickers.find(x=>x.id===garageData.selected.sticker)||SHOP.stickers[0];
 const hlm=SHOP.helmets.find(x=>x.id===garageData.selected.helmet)||SHOP.helmets[0];
 if(syncPickers){byId('paint').value=col.value;byId('helmet').value=hlm.helmet;}
 const paintHex=syncPickers?col.value:(byId('paint').value||col.value);
 const helmHex=syncPickers?hlm.helmet:(byId('helmet').value||hlm.helmet);
 for(const p of bike){
  if(p.paintSlot==='paint'){p.color=paintHex;if(p.mesh)p.mesh.material.color.set(paintHex);}
  else if(p.paintSlot==='helmet'){p.color=helmHex;if(p.mesh)p.mesh.material.color.set(helmHex);}
  else if(p.paintSlot==='visor'){p.color=hlm.visor;if(p.mesh)p.mesh.material.color.set(hlm.visor);}
  else if(p.paintSlot==='sticker'){
   p.visible=Boolean(stk.color);
   if(stk.color)p.color=stk.color;
   if(p.mesh){p.mesh.visible=p.visible;if(stk.color)p.mesh.material.color.set(stk.color);}
  }
 }
 applyExhaustProfile();
}
export {
 activeVehicleSpec, applyGarageLoadout, buildBikeModels, buildParkedVehicles,
 buildTrafficModels, buildVehicleModels, finishEnterVehicle, handleVehicleToggle,
 headlightLens, nearestParkedVehicle, p2Actor, paintParts, riderPiece, riderSeat,
 setPlayerVehicle, setupVehicleState, toggleWalk, trafficActors, updateWalkerRoot,
 walkCameraBlocked, walkSpotClear, worldVehicles,
};
