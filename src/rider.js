import * as THREE from 'three';
import {
 lastHornAt,
} from './audio.js';
import {
 FEATURES, QUALITY, RIDER, VEHICLES, WALK, WORLD, tr,
} from './config.js';
import {
 getSteerInput, idlePlayerInput, pressed,
} from './input.js';
import {
 p1, started,
} from './simulation.js';
import {
 finishEnterVehicle, riderPiece, riderSeat, updateWalkerRoot, walkSpotClear,
} from './vehicles.js';
import {
 actor, bike, box, byId, clamp, leaf, mix, updateExtras,
} from './world.js';
import { gameState } from './state.js';

let
 walkerPlayer, walkerHelmet;

function buildRiderModel(){
 riderPiece('hips',leaf,'#33403c',0,1.15,.37,.54,.35,.48);
 riderPiece('spine',leaf,'#b87536',0,1.39,.29,.56,.54,.41,'shirt');
 riderPiece('chest',leaf,'#cb8e4c',0,1.64,.2,.72,.51,.44,'shirt');
 riderPiece('flap',box,'#efd39a',0,1.56,.397,.47,.065,.035);
 riderPiece('head',leaf,'#ede3c7',0,2.04,.12,.57,.56,.58,'helmet');
 riderPiece('head',leaf,'#37433c',0,2.04,-.075,.55,.215,.32);
 riderPiece('head',box,'#9c5c39',0,2.1,.37,.09,.23,.035,'visor');
 for(const side of [-1,1]){
  for(const [name,color,y,z,w,h] of [
  ['arm','#b87536',1.5,.13,.23,.43],['forearm','#ad7958',1.38,-.3,.17,.45],['hand','#353b34',1.32,-.64,.18,.17],
  ['thigh','#3d4744',1,.2,.27,.48],['shin','#33403c',.72,.11,.23,.48],['boot','#4d4033',.53,.15,.24,.18]]){
  const part=riderPiece(name,leaf,color,side*.33,y,z,w,h,name==='boot'?.35:w,name==='arm'?'shirt':undefined);part.side=side;
  }
 }
 {const s1=box('#ffd479',0,1.22,-.26,.12,.025,.5,-.17);s1.paintSlot='sticker';s1.visible=false;}
}
function buildWalkerModel(){
 walkerPlayer=actor('walkerPlayer',bike.filter(p=>p.isRider).map(p=>({...p})));
 walkerPlayer.visible=false;
 walkerHelmet=walkerPlayer.parts.find(p=>p.paintSlot==='helmet');
}
const qualityPreset=QUALITY.presets[QUALITY.preset]||QUALITY.presets.High;
const quality={preset:QUALITY.preset,...qualityPreset,particles:FEATURES.particles&&qualityPreset.particles,shadows:FEATURES.shadows&&qualityPreset.shadows};
function setupWalking(){
 gameState.walking=false;
 gameState.walkX=0;
 gameState.walkZ=0;
 gameState.walkYaw=0;
 gameState.walkPhase=0;
}
const walkStick={active:false,x:0,y:0,pointerId:null};
function playerX(){return gameState.walking?gameState.walkX:gameState.posX;}
function playerZ(){return gameState.walking?gameState.walkZ:gameState.posZ;}
function playerYaw(){return gameState.walking?gameState.walkYaw:gameState.heading;}
function setWalkVisuals(){
 for(const p of bike)if(p.isRider&&p.mesh)p.mesh.visible=!gameState.walking&&(p.visible!==false);
 walkerPlayer.visible=gameState.walking;
 byId('walkStick').hidden=!gameState.walking;
 byId('touchLeft').hidden=gameState.walking;
 byId('touchRight').hidden=gameState.walking;
 byId('touchWalk').textContent=tr(gameState.walking?'Bike':'Walk');
}
let riderRig;
function makeRiderRig(){
 const vector=()=>new THREE.Vector3();
 const limbs=[-1,1].map(side=>{
  const shoulder=vector(),elbow=vector(),hand=vector(),hip=vector(),knee=vector(),boot=vector();
  return {side,shoulder,elbow,hand,hip,knee,boot,fallArm:'arm'+side,fallLeg:'thigh'+side,
   arm:[shoulder,elbow],forearm:[elbow,hand],thigh:[hip,knee],shin:[knee,boot]};
 });
 return {limbs,points:{hips:vector(),spine:vector(),chest:vector(),head:vector()},point:vector(),axis:vector(),pole:vector(),
  up:new THREE.Vector3(0,1,0),sideAxis:new THREE.Vector3(0,0,1),rot:new THREE.Euler(),torso:new THREE.Quaternion(),
  joint:new THREE.Quaternion(),fall:new THREE.Quaternion(),fallAnchor:vector()};
}
function solveRiderLimb(start,end,bend,len,rig){
 const {axis,pole}=rig,epsilon=RIDER.reachEpsilon;
 axis.subVectors(end,start);
 const distance=axis.length(),reach=clamp(distance,epsilon,2*len-epsilon);
 if(distance<epsilon)axis.set(0,-1,0);else axis.multiplyScalar(1/distance);
 end.copy(start).addScaledVector(axis,reach);
 pole.addScaledVector(axis,-pole.dot(axis));
 if(pole.lengthSq()<epsilon*epsilon)pole.crossVectors(axis,Math.abs(axis.y)<.9?rig.up:rig.sideAxis);
 bend.copy(start).lerp(end,.5).addScaledVector(pole.normalize(),Math.sqrt(len*len-reach*reach/4));
}
function withinSeatReach(point,seat){
 return (point.x-seat.x)**2+(point.y-seat.y)**2+(point.z-seat.z)**2<=RIDER.maxSeatDistance**2;
}
function mountedPoseValid(parts,seat){
 for(const p of parts)if(p.isRider&&!withinSeatReach(p,seat))return false;
 return true;
}
function updateMountedPose(s,parts,slot){
 const dt=s.riderPoseDt||0;
 s.riderPoseDt=0;
 if(FEATURES.riderPoseSafety&&!mountedPoseValid(parts,riderSeat(s))){
  poseRider(s,parts,idlePlayerInput,0,slot,true,true);
 }else if(dt>0)poseRider(s,parts,s.riderPoseInput,dt,slot);
}
function poseRider(s,parts,input,dt,slot,force=false,rest=false){
 if(!force&&!FEATURES.animatedRider&&s.pose)return;
 const rig=riderRig||(riderRig=makeRiderRig()),{limbs,points,point,axis,pole,up,rot,torso,joint,fall,fallAnchor}=rig;
 const {hips,spine,chest,head}=points,st=s.stunt,seat=riderSeat(s),scale=seat.scale;
 const a=s.pose||(s.pose={head:0,chest:0,hips:0,time:slot*2,air:false,landing:0});
 const speed=rest?0:clamp(Math.abs(s.velocity)/RIDER.speedForTuck,0,1),slide=rest?0:st.slide||0;
 const steer=rest?0:s.steer,target=steer+slide*.5;
 if(rest){a.head=a.chest=a.hips=a.landing=0;a.air=st.air;}
 a.head=mix(a.head,target,1-Math.exp(-RIDER.headRate*dt));
 a.chest=mix(a.chest,target,1-Math.exp(-RIDER.shoulderRate*dt));
 a.hips=mix(a.hips,target,1-Math.exp(-RIDER.hipRate*dt));
 a.time+=dt;if(a.air&&!st.air)a.landing=1;a.air=st.air;a.landing*=Math.exp(-RIDER.landingRate*dt);
 const stopped=rest||Math.abs(s.velocity)<RIDER.idleSpeed&&!st.air&&!st.crash,clock=a.time;
 const tuck=rest?0:speed*RIDER.tuck+(input.nitro&&s.nitro>0?RIDER.nitroTuck:0)+(input.brake?RIDER.brakePitch:0)-(input.gas?RIDER.gasPitch:0)-Math.sin(st.pitch)*RIDER.stuntTuck;
 const lift=rest||st.air?0:-a.landing*RIDER.landingDip+(stopped?RIDER.idleBob*Math.sin(clock*RIDER.idleHz):0);
 const isSeated=seat.pose==='seated',isUpright=seat.pose==='upright',isCar=s.vehicleType==='car',isTractor=s.vehicleType==='tractor',isAuto=s.vehicleType==='auto',isBicycle=s.vehicleType==='bicycle';
 hips.set(seat.x+(isSeated||st.air?0:a.hips*.08*scale),seat.y+lift*scale,seat.z);
 const bodyPitch=isSeated?0:-tuck,bodyRoll=isSeated?0:-a.chest*RIDER.lean*speed;
 torso.setFromEuler(rot.set(bodyPitch,0,bodyRoll));
 chest.set(0,isSeated?.46:isUpright?.52:.51,isSeated?-.04:isUpright?-.06:-.16).multiplyScalar(scale).applyQuaternion(torso).add(hips);
 head.set(0,.39,-.066).multiplyScalar(scale).applyQuaternion(torso).add(chest);
 spine.copy(hips).lerp(chest,.47);
 const headYaw=-a.head*.64+(!rest&&stopped?.4*Math.sin(clock)*Math.pow(Math.max(0,Math.sin(clock*.49)),3):0);
 const barYaw=-steer*.42;
 const falling=!rest&&st.crash&&st.fall&&!seat.enclosed;
 for(const {side,shoulder,elbow,hand,hip,knee,boot,fallArm,fallLeg} of limbs){
  shoulder.set(side*.27,.035,0).multiplyScalar(scale).applyQuaternion(torso).add(chest);
  if(isCar)hand.set(seat.x+side*.18,.98,-.34);
  else if(isTractor)hand.set(side*.2,1.46,-.02);
  else if(isAuto)hand.set(side*.28,1.02,-.54);
  else if(isBicycle)hand.set(side*.28,1.1,-.48);
  else if(isUpright)hand.set(side*.35,1.24,-.48).applyAxisAngle(up,barYaw);
  else hand.set(side*.39,0,0).applyAxisAngle(up,barYaw).add(point.set(0,1.32,-.66));
  if(!rest&&side===-1&&performance.now()/1000-lastHornAt[slot]<RIDER.hornTime)hand.copy(shoulder).addScaledVector(point.set(-.19,.35,-.12),scale);
  else if(!rest&&side===1&&stopped&&Math.sin(clock*.6)>.92)hand.set(seat.x+.12*scale,chest.y+(-.3+.055*Math.sin(clock*10))*scale,chest.z-.35*scale);
  pole.set(side*(!rest&&st.air?1.5:.45),-.9,.7+(falling?st.fall.joints[fallArm].bend:0));
  solveRiderLimb(shoulder,hand,elbow,RIDER.arm*scale,rig);
  hip.copy(hips);hip.x+=side*.19*scale;
  const pedalAngle=(rest?0:s.spin)+(side>0?Math.PI:0);
  if(isCar)boot.set(seat.x+side*.18,.36,-.38);
  else if(isTractor)boot.set(side*.24,.78,.1);
  else if(isAuto)boot.set(side*.22,.46,-.48);
  else if(isBicycle)boot.set(side*.18,.40+.13*Math.sin(pedalAngle),.08+.13*Math.cos(pedalAngle));
  else if(isUpright)boot.set(side*.16,.44,-.18);
  else boot.set(side*.34,.55,.18);
  if(!isSeated&&!isBicycle&&((stopped&&side===-1)||(Math.abs(slide)>.22&&side===Math.sign(steer))))boot.set(side*.55,stopped?.13:.24,.2);
  pole.set(side*(.25+Math.max(0,side*steer)*speed),falling?st.fall.joints[fallLeg].bend:0,-1);
  solveRiderLimb(hip,boot,knee,RIDER.leg*scale,rig);
 }
 if(falling){
  const t=st.fall.duration-st.crash,flight=Math.min(t,RIDER.throwTime),fallAmount=flight/RIDER.throwTime;
  const rise=clamp((t-RIDER.throwTime-RIDER.restTime)/RIDER.getUp,0,1);
  const back=1-clamp((t-RIDER.throwTime-RIDER.restTime-RIDER.getUp)/RIDER.returnTime,0,1);
  const mount=clamp((RIDER.mountTime-st.crash)/RIDER.mountTime,0,1);
  fall.setFromAxisAngle(rig.sideAxis,fallAmount*(1-rise)*1.43);
  fallAnchor.set(hips.x+RIDER.throwDistance*fallAmount*back,mix(hips.y,.34,fallAmount*(1-rise))+
   Math.max(0,flight*(RIDER.throwSpeed-.5*RIDER.throwGravity*flight))+.13*Math.sin(mount*Math.PI),hips.z);
 }
 for(const p of parts){
  if(p.joint==='bar'){p.ry=barYaw;continue;}
  if(!p.isRider)continue;
  rot.set(0,0,0);
  p.w=p.riderW*scale;p.h=p.riderH*scale;p.d=p.riderD*scale;
  if(p.side){
   const link=limbs[p.side===-1?0:1][p.joint];
   if(Array.isArray(link)){
    point.copy(link[0]).lerp(link[1],.5);
    const length=p.joint==='arm'||p.joint==='forearm'?RIDER.arm:RIDER.leg;
    p.h=length*scale*RIDER.limbOverlap;
    rot.setFromQuaternion(joint.setFromUnitVectors(up,axis.subVectors(link[1],link[0]).normalize()));
   }else point.copy(link);
  }else if(p.isHead){
   point.set(p.rest[0],p.rest[1]-2.04,p.rest[2]-.12).multiplyScalar(scale).applyAxisAngle(up,headYaw).add(head);
   rot.y=headYaw;
  }else if(p.joint==='flap'){
   point.set(0,-.08,.19+Math.sin(clock*25)*speed*.035).multiplyScalar(scale).add(chest);
   rot.y=-a.chest*.25;
  }else{
   point.copy(points[p.joint]);rot.set(bodyPitch,-a[p.joint==='hips'?'hips':'chest']*.27,bodyRoll);
  }
  if(falling){
   point.sub(hips).applyQuaternion(fall).add(fallAnchor);
   rot.setFromQuaternion(joint.setFromEuler(rot).premultiply(fall));
  }
  p.x=point.x;p.y=point.y;p.z=point.z;p.rx=rot.x;p.ry=rot.y;p.rz=rot.z;
 }
 if(!rest&&FEATURES.riderPoseSafety&&!mountedPoseValid(parts,seat))poseRider(s,parts,idlePlayerInput,0,slot,true,true);
}
function poseWalker(swing,turn,parts=walkerPlayer.parts){
 const bob=Math.abs(swing)*.065;
 for(const p of parts){
  const side=p.side||0,stride=swing*side,thigh=stride,shin=thigh-Math.max(0,-stride)*.65;
  let x=side*.15,y=.99+bob,z=0,pitch=0;
  if(side){
   const arm=p.joint==='arm'||p.joint==='forearm'||p.joint==='hand';x=side*(arm?.31:.15);
   const angle=arm?-stride:thigh,next=arm?angle+.24:shin,length=arm?.32:.45;
   const top=arm?1.51+bob:y,first=p.joint==='arm'||p.joint==='thigh',tip=p.joint==='hand'||p.joint==='boot';
   y=top-length*Math.cos(angle)*(first?.5:1);z=-length*Math.sin(angle)*(first?.5:1);
   if(!first){y-=length*Math.cos(next)*(tip?1:.5);z-=length*Math.sin(next)*(tip?1:.5);}
   pitch=tip?0:first?angle:next;p.h=tip?p.riderH:length*1.1;
   if(p.joint==='boot')y=swing===0?p.h*.52:Math.max(y,p.h*.52);
  }else if(p.isHead){x=p.rest[0];y=1.86+bob+p.rest[1]-2.04;z=p.rest[2]-.12;}
  else if(p.joint==='chest'||p.joint==='flap'){y=1.48+bob;z=p.joint==='flap'?.18:0;}
  else if(p.joint==='spine')y=1.25+bob;
  p.x=x;p.y=y;p.z=z;p.rx=pitch;p.ry=p.isHead?-turn*.48:p.joint==='chest'?-turn*.21:0;p.rz=0;
 }
}
function moveWalker(dt,clockRate){
 if(started)gameState.elapsed+=dt*clockRate;
 const mount=p1.mountAnim;
 if(mount){
  if(mount.target.occupied||!mount.target.visible){p1.mountAnim=null;poseWalker(0,0);return;}
  mount.elapsed+=dt;
  const u=clamp(mount.elapsed/VEHICLES.enterDuration,0,1);
  const x=mix(mount.fromX,mount.x,u),z=mix(mount.fromZ,mount.z,u);
  if(!walkSpotClear(x,z)){p1.mountAnim=null;poseWalker(0,0);return;}
  gameState.walkX=x;gameState.walkZ=z;gameState.walkYaw=Math.atan2(mount.target.x-x,z-mount.target.z);
  gameState.walkPhase+=dt*WALK.swingSpeed;
  poseWalker(Math.sin(gameState.walkPhase)*WALK.swingAmp,0);updateWalkerRoot();
  updateExtras(dt);
  if(u===1)finishEnterVehicle(mount.target);
  return;
 }
 const fwd=clamp((pressed('KeyW','ArrowUp')?1:0)-(pressed('KeyS','ArrowDown')?1:0)+(walkStick.active?-walkStick.y:0),-1,1);
 const turn=clamp(getSteerInput()+(walkStick.active?walkStick.x:0),-1,1);
 gameState.walkYaw+=turn*WALK.turnSpeed*dt;
 const run=pressed('ShiftLeft','ShiftRight')?RIDER.runScale:1;
 const moveSpeed=fwd*WALK.speed*run;
 gameState.velocity=moveSpeed;
 const dx=Math.sin(gameState.walkYaw)*moveSpeed*dt,dz=-Math.cos(gameState.walkYaw)*moveSpeed*dt;
 if(walkSpotClear(gameState.walkX+dx,gameState.walkZ+dz)){gameState.walkX+=dx;gameState.walkZ+=dz;}
 else{
  if(walkSpotClear(gameState.walkX+dx,gameState.walkZ))gameState.walkX+=dx;
  else if(walkSpotClear(gameState.walkX,gameState.walkZ+dz))gameState.walkZ+=dz;
 }
 if(FEATURES.softBoundary){
  const wdx=gameState.walkX-WORLD.center[0],wdz=gameState.walkZ-WORLD.center[1],wdist=Math.hypot(wdx,wdz);
  if(wdist>WORLD.softBoundaryStart){
   const t=clamp((wdist-WORLD.softBoundaryStart)/(WORLD.radius-WORLD.softBoundaryStart),0,1);
   gameState.edgeFactor=t;gameState.turnBackTimer=.3;
   if(wdist>WORLD.radius){gameState.walkX=WORLD.center[0]+wdx/wdist*WORLD.radius;gameState.walkZ=WORLD.center[1]+wdz/wdist*WORLD.radius;}
  }else{gameState.edgeFactor=0;gameState.turnBackTimer=Math.max(0,gameState.turnBackTimer-dt);}
 }
 if(Math.abs(fwd)>.05)gameState.walkPhase+=dt*WALK.swingSpeed*Math.abs(fwd)*run;
 else gameState.walkPhase=mix(gameState.walkPhase,Math.round(gameState.walkPhase/Math.PI)*Math.PI,1-Math.exp(-10*dt));
 const swing=Math.abs(fwd)>.05?Math.sin(gameState.walkPhase)*WALK.swingAmp*Math.sign(fwd)*run:0;
 poseWalker(swing,turn);updateWalkerRoot();updateExtras(dt);
}
export {
 buildRiderModel, buildWalkerModel, moveWalker, playerX, playerYaw, playerZ, poseRider,
 poseWalker, quality, setWalkVisuals, setupWalking, updateMountedPose, walkStick,
 walkerHelmet, walkerPlayer, withinSeatReach,
};
