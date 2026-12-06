import {
 effect,
} from './audio.js';
import {
 COLLISION, COLONY, FEATURES, LANE_HALF, MAP_SOURCE, PALWAL_PARK, PERSONAL, PHONE_CONTROLLER, RAILWAY,
 STUNT_PARK, WORLD, settings,
} from './config.js';
import {
 clearInput,
} from './input.js';
import {
 isTwoPlayer,
} from './multiplayer.js';
import { resetReplay } from './replay.js';
import {
 playerX, playerYaw, playerZ, walkerPlayer,
} from './rider.js';
import {
 cfg, freshStuntAt, p1, p2, syncP2Pose,
} from './simulation.js';
import {
 updateHud,
} from './ui.js';
import {
 activeVehicleSpec, worldVehicles,
} from './vehicles.js';
import {
 L, OPEN_WORLD, TAU, byId, carLength, carWidth, cellAt, cellColumn, cellKey, cellRow, cellSize, cellX, clamp, districtCell,
 emptyCell, follow, fuelPumpSolids, inPalwalPark, indexArea, mix, networkRoads, parkBuilt,
 parkGroundY, parkRampProfile, parkSolids, radians, roadHeight,
} from './world.js';
import { gameState } from './state.js';
import { railwayCrossingClosed, railwayGatesEnabled } from './railway.js';

let
 activeMapSource, _hitNorms;

const obstacleSource=new Map(),obstacleIndex=new Map();
let obsQueryStamp=0;
const _colRes={nx:0,nz:0,pen:0};
function makeObstacle(x,z,w,d,angle,bottom,top,kind,radius=0){
 const cos=Math.cos(angle||0),sin=Math.sin(angle||0),isCircle=radius>0;
 return {x,z,halfW:w/2,halfD:d/2,cos,sin,bottom,top,kind,radius,isCircle,_stamp:0,
  extentX:(isCircle?radius:(Math.abs(cos)*w+Math.abs(sin)*d)/2)+.65,
  extentZ:(isCircle?radius:(Math.abs(sin)*w+Math.abs(cos)*d)/2)+.65};
}
function indexObstacle(x,z,w,d,angle,bottom,top,kind,radius=0){
 const obstacle=makeObstacle(x,z,w,d,angle,bottom,top,kind,radius);
 const {extentX,extentZ}=obstacle;
 indexArea(obstacleSource,obstacle,x-extentX,z-extentZ,x+extentX,z+extentZ);
 return obstacle;
}
function rebuildObstacleGrid(){
 obstacleSource.clear();obstacleIndex.clear();
 for(const b of COLONY.buildings)indexObstacle(b.x,b.z,b.width,b.depth,b.angle,b.y||0,(b.y||0)+b.height,'house');
 for(const p of L.cars)indexObstacle(p.x,p.z,carWidth,carLength,p.angle,p.y||0,(p.y||0)+1.7,'car');
 for(const p of L.boundary)indexObstacle(p.x+(p.network?0:.08),p.z,p.network?.26:.16,p.length,p.angle,p.y||0,(p.y||0)+p.height,'wall');
 for(const [x,z,y=0] of L.trees)indexObstacle(x,z,0,0,0,y,y+3.6,'tree',.42);
 for(const [x,z,y=0,parkTree] of OPEN_WORLD.trees)if(!parkTree)indexObstacle(x,z,0,0,0,y,y+3.6,'tree',.42);
 if(parkBuilt)for(const prop of parkSolids){
  const ground=parkGroundY(prop.x,prop.z),radius=prop.shape==='cyl'?Math.max(prop.w,prop.d)/2:0;
  indexObstacle(prop.x,prop.z,prop.w,prop.d,prop.ry,ground,prop.y+prop.h/2,'parkProp',radius);
 }
 for(const p of fuelPumpSolids)indexObstacle(p.x,p.z,p.w,p.d,p.ry,p.y-p.h/2,p.y+p.h/2,'pump');
 for(const [x,z,y=0] of L.poles)indexObstacle(x,z,0,0,0,y,y+6.5,'pole',.18);
 if(FEATURES.signs)for(const sign of PERSONAL.signs){
  if(sign.arch)for(const side of [-1,1])indexObstacle(side*(LANE_HALF-.05),sign.z,0,0,0,0,sign.y,'gate',.14);
 }
 if(railwayGatesEnabled()){
  const {crossingX,crossingZ,crossingHalfWidth,crossingHalfDepth,gate}=RAILWAY;
  for(const side of [-1,1]){
   const z=crossingZ+side*(crossingHalfDepth+gate.approachInset);
   indexObstacle(crossingX,z,2*(crossingHalfWidth+gate.postInset),gate.colliderDepth,0,0,
    gate.height+gate.armThickness/2,'gate').crossingSide=side;
  }
 }
 if(FEATURES.stuntPark&&activeMapSource==='procedural'){
  const x=(STUNT_PARK.minX+STUNT_PARK.maxX)/2,w=STUNT_PARK.maxX-STUNT_PARK.minX,z=(STUNT_PARK.minZ+STUNT_PARK.maxZ)/2;
  indexObstacle(x,STUNT_PARK.minZ-.15,w,.28,0,0,1.5,'wall');
  indexObstacle(x,STUNT_PARK.maxZ+.15,w,.3,0,0,2.2,'wall');
  indexObstacle(STUNT_PARK.maxX+.15,z,.3,STUNT_PARK.maxZ-STUNT_PARK.minZ,0,0,2.2,'wall');
 }
}
function obstaclesInCell(key){
 if(!FEATURES.streamedWorld)return obstacleSource.get(key)||emptyCell;
 let obstacles=obstacleIndex.get(key);
 if(obstacles)return obstacles;
 const legacy=obstacleSource.get(key)||emptyCell;
 obstacles=legacy;
 if(FEATURES.districts){
  const cx=cellColumn(key),cz=cellRow(key),left=(cx-.5)*cellSize,top=cz*cellSize;
  for(let x=cx-1;x<=cx+1;x++)for(let z=cz-1;z<=cz+1;z++){
   for(const spec of districtCell(cellKey(x,z)).solids){
    const radius=Math.hypot(spec.w,spec.d)/2+.65;
    if(spec.x+radius<left||spec.x-radius>left+cellSize||spec.z+radius<top||spec.z-radius>top+cellSize)continue;
    const obstacle=spec.collider??(spec.collider=makeObstacle(spec.x,spec.z,spec.w,spec.d,spec.angle,spec.bottom,spec.top,'district'));
    if(obstacle.x+obstacle.extentX<left||obstacle.x-obstacle.extentX>left+cellSize||obstacle.z+obstacle.extentZ<top||obstacle.z-obstacle.extentZ>top+cellSize)continue;
    if(obstacles===legacy)obstacles=legacy.slice();
    obstacles.push(obstacle);
   }
  }
 }
 obstacleIndex.set(key,obstacles);
 if(obstacleIndex.size>WORLD.stream.collisionCells)obstacleIndex.delete(obstacleIndex.keys().next().value);
 return obstacles;
}
export function prepareVehicleCells(x,z){
 if(!FEATURES.streamedWorld||!Number.isFinite(x)||!Number.isFinite(z))return;
 const r=WORLD.stream.vehicleRadius;
 for(let cx=cellX(x-r);cx<=cellX(x+r);cx++)for(let cz=Math.floor((z-r)/cellSize);cz<=Math.floor((z+r)/cellSize);cz++)
  obstaclesInCell(cellKey(cx,cz));
}
function setupCollision(){
 activeMapSource=(()=>{
  if(!FEATURES.osmMap)return 'procedural';
  const q=new URLSearchParams(location.search).get('map');
  if(q==='osm'||q==='procedural')return q;
  return settings.mapSource==='osm'?'osm':MAP_SOURCE.mode;
 })();
 rebuildObstacleGrid();
}
const _vehObs={x:0,z:0,halfW:0,halfD:0,cos:1,sin:0,isCircle:false,kind:'car'};
const _vehColOffsets=[0,0,0];
function crossingGatePassable(obstacle,fromZ,toZ){
 const side=obstacle.crossingSide;
 return side&&(!railwayCrossingClosed||(fromZ-obstacle.z)*side<0||(toZ-fromZ)*side>0);
}
function obstacleAt(x,z,y,margin,carMargin=margin,treeRadius=.43,fromZ){
 for(const o of obstaclesInCell(cellAt(x,z))){
  if(o.top-o.bottom<=.25||crossingGatePassable(o,fromZ,z))continue;
  if(y!==null&&(y<o.bottom-.2||y>o.top+.2))continue;
  const dx=x-o.x,dz=z-o.z;
  if(o.isCircle){const r=o.kind==='tree'?treeRadius:o.radius+margin*.5;if(dx*dx+dz*dz<r*r)return true;continue;}
  const m=o.kind==='car'?carMargin:margin;
  if(Math.abs(dx*o.cos-dz*o.sin)<o.halfW+m&&Math.abs(dx*o.sin+dz*o.cos)<o.halfD+m)return true;
 }
 if(FEATURES.vehicles)for(let i=0;i<worldVehicles.length;i++){
  const v=worldVehicles[i];
  if(!v.visible||v.occupied)continue;
  if(y!==null&&(y<v.y-.2||y>v.y+1.8))continue;
  const dx=x-v.x,dz=z-v.z,cos=Math.cos(v.heading||0),sin=Math.sin(v.heading||0);
  if(Math.abs(dx*cos-dz*sin)<v.spec.halfW+carMargin&&Math.abs(dx*sin+dz*cos)<v.spec.halfD+carMargin)return true;
 }
 return false;
}
function resolveCircleObstacle(cx,cz,cr,o,out,refX=cx,refZ=cz){
 const dx=cx-o.x,dz=cz-o.z;
 if(o.isCircle){
  const sumR=cr+o.radius,dSq=dx*dx+dz*dz;
  if(dSq>=sumR*sumR)return false;
  if(dSq>1e-8){const d=Math.sqrt(dSq);out.nx=dx/d;out.nz=dz/d;out.pen=sumR-d;}
  else{out.nx=1;out.nz=0;out.pen=sumR;}
  return true;
 }
 const u=dx*o.cos-dz*o.sin,v=dx*o.sin+dz*o.cos;
 const cu=clamp(u,-o.halfW,o.halfW),cv=clamp(v,-o.halfD,o.halfD);
 const du=u-cu,dv=v-cv,dSq=du*du+dv*dv;
 if(dSq>=cr*cr)return false;
 const rdx=refX-o.x,rdz=refZ-o.z;
 const ru=rdx*o.cos-rdz*o.sin,rv=rdx*o.sin+rdz*o.cos;
 let nu,nv,pen;
 if(Math.abs(rv)<o.halfD&&Math.abs(ru)>.01&&u*ru<0){
  nu=ru>=0?1:-1;nv=0;pen=o.halfW+cr-u*nu;
 }else if(Math.abs(ru)<o.halfW&&Math.abs(rv)>.01&&v*rv<0){
  nu=0;nv=rv>=0?1:-1;pen=o.halfD+cr-v*nv;
 }else if(dSq>1e-8){const d=Math.sqrt(dSq);pen=cr-d;nu=du/d;nv=dv/d;}
 else{
  const pw=o.halfW-Math.abs(u),pd=o.halfD-Math.abs(v);
  if(pw<pd){nu=u>=0?1:-1;nv=0;pen=pw+cr;}
  else{nu=0;nv=v>=0?1:-1;pen=pd+cr;}
 }
 out.nx=nu*o.cos+nv*o.sin;out.nz=-nu*o.sin+nv*o.cos;out.pen=pen;
 return true;
}
function clearRoadPosition(x,z,roadMargin,carMargin,treeRadius,buildingMargin,fromZ){
 const ground=FEATURES.districts?roadHeight(x,z):0;
 return !obstacleAt(x,z,ground>.35?ground+.45:null,buildingMargin,carMargin,treeRadius,fromZ);
}
function legalWalk(x,z,fromZ){return clearRoadPosition(x,z,.45,.32,.42,.35,fromZ);}
const bikeCollisionOffsets=[-.72,0,.72];
function legal(x,z,angle){
 const sin=Math.sin(angle),cos=Math.cos(angle);
 for(const offset of bikeCollisionOffsets)
  if(!clearRoadPosition(x+sin*offset,z-cos*offset,.35,.36,.51,.4))return false;
 return true;
}
function triggerUnstuckFlash(){
 const hud=byId('hud');if(!hud)return;
 hud.classList.add('unstuck-flash');setTimeout(()=>hud.classList.remove('unstuck-flash'),240);
}
function clearSegment(x1,z1,x2,z2){
 const steps=Math.max(4,Math.ceil(Math.hypot(x2-x1,z2-z1)/.45));
 for(let i=1;i<steps;i++){
  const t=i/steps;
  if(!clearRoadPosition(x1+(x2-x1)*t,z1+(z2-z1)*t,.35,.36,.51,.4))return false;
 }
 return true;
}
function findNearestFreeSpot(x,z,angle,minR,maxR,stepR,requireClear=false){
 for(let r=minR;r<=maxR;r+=stepR){
  for(let k=0;k<12;k++){
   const a=k*TAU/12,tx=x+Math.cos(a)*r,tz=z+Math.sin(a)*r;
   if(legal(tx,tz,angle)&&(!requireClear||clearSegment(x,z,tx,tz)))return [tx,tz];
  }
 }
 return null;
}
function resetToRoad(slot=1){
 const isP2=slot===2,s=isP2?p2:p1;
 const x=isP2?p2.x:playerX(),z=isP2?p2.z:playerZ(),yaw=isP2?p2.heading:playerYaw();
 let best=Infinity,bx=x,bz=z,headingOnRoad=yaw;
 for(const road of networkRoads.values())for(let i=1;i<road.nodes.length;i++){
  const a=road.nodes[i-1],b=road.nodes[i],dx=b.x-a.x,dz=b.z-a.z;
  const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
  const h=Math.atan2(dx,-dz),h2=Math.cos(h-yaw)>=0?h:h+Math.PI;
  const px=a.x+dx*t,pz=a.z+dz*t,distance=(x-px)**2+(z-pz)**2;
  if(distance>=best)continue;
  let rx=px,rz=pz;
  if(!legal(rx,rz,h2)){
   const free=findNearestFreeSpot(px,pz,h2,1,6,1);
   if(!free)continue;
   rx=free[0];rz=free[1];
  }
  best=distance;bx=rx;bz=rz;headingOnRoad=h2;
 }
 if(!Number.isFinite(best))return;
 if(!isP2)resetReplay();
 if(!isP2&&gameState.walking){gameState.walkX=bx;gameState.walkZ=bz;gameState.walkYaw=headingOnRoad;}
 else{
  const {total,best:bestTrick,driftBank:bank}=s.stunt;
  s.x=bx;s.z=bz;s.heading=headingOnRoad;s.stunt=freshStuntAt(bx,bz,headingOnRoad);
  s.stunt.total=total;s.stunt.best=bestTrick;s.stunt.driftBank=bank||0;
  s.velocity=s.steer=s.lean=0;s.stuckTime=0;s.flipTimer=0;
  if(isP2){gameState.p2Boosting=false;syncP2Pose();}else{gameState.p1Boosting=false;clearInput();}
 }
 if(!isP2&&gameState.walking){walkerPlayer.x=gameState.walkX;walkerPlayer.y=roadHeight(gameState.walkX,gameState.walkZ);walkerPlayer.z=gameState.walkZ;walkerPlayer.yaw=-gameState.walkYaw;}
 follow(1);gameState.renderWorld();updateHud();
}
function rampDistance(r,x,z){return ((x-r.x)*r.sin+(z-r.z)*r.cos)*r.direction;}
function rampSide(r,x,z){return (x-r.x)*r.cos-(z-r.z)*r.sin;}
function rampAt(x,z){
 for(const r of COLONY.ramps){
  const along=rampDistance(r,x,z);
  if(r.park){
   if(parkBuilt&&along>=0&&along<=r.length+PALWAL_PARK.rampRunout&&Math.abs(rampSide(r,x,z))<=r.width/2+PALWAL_PARK.rampFlank)return r;
  }else if(along>=0&&along<=r.length&&Math.abs(rampSide(r,x,z))<=r.width/2)return r;
 }
}
function rampHeight(r,distance){
 if(!r)return 0;
 const rise=Math.tan(radians(r.angle));
 if(r.quarter){const u=clamp(distance/r.length,0,1);return r.length*rise*.62*u*u;}
 return distance*rise;
}
function rampHeightAt(r,x,z){
 const along=rampDistance(r,x,z);
 return r.park?parkRampProfile(r,along,rampSide(r,x,z)):rampHeight(r,along);
}
function parkWalkHeight(x,z){
 const ground=roadHeight(x,z);
 if(!parkBuilt||!inPalwalPark(x,z))return ground;
 const ramp=rampAt(x,z);
 return ramp?.park?ground+rampHeightAt(ramp,x,z):ground;
}
function groundPitch(s){
 if(!FEATURES.slopes&&!FEATURES.districts)return 0;
 const dx=Math.sin(s.heading),dz=-Math.cos(s.heading);
 return Math.atan2(roadHeight(s.x+dx,s.z+dz)-roadHeight(s.x-dx,s.z-dz),2);
}
function setupRampCollision(){
 _hitNorms=Array.from({length:8},()=>({nx:0,nz:0}));
}
function resolveBikeObstacles(s,angle,travel,bikeY,dt=.016,refX=s.x,refZ=s.z){
 const sinH=Math.sin(angle),cosH=Math.cos(angle);
 const bikeBot=bikeY-.15,bikeTop=bikeY+1.45;
 const vSpec=activeVehicleSpec(s),span=vSpec.halfD*.72,baseRad=vSpec.colRad||.40;
 _vehColOffsets[0]=-span;_vehColOffsets[1]=0;_vehColOffsets[2]=span;
 let hitCount=0,normCount=0,bestNx=0,bestNz=0,bestPen=0;
 for(let iter=0;iter<COLLISION.iterations;iter++){
  let any=false;
  for(let oi=0;oi<3;oi++){
   const off=_vehColOffsets[oi],px=s.x+sinH*off,pz=s.z-cosH*off;
   const cMinX=cellX(px-baseRad-.35),cMaxX=cellX(px+baseRad+.35),cMinZ=Math.floor((pz-baseRad-.35)/cellSize),cMaxZ=Math.floor((pz+baseRad+.35)/cellSize);
   obsQueryStamp++;
   for(let cx=cMinX;cx<=cMaxX;cx++)for(let cz=cMinZ;cz<=cMaxZ;cz++){
    const list=obstaclesInCell(cellKey(cx,cz));
    for(let li=0;li<list.length;li++){
     const o=list[li];
     if(o._stamp===obsQueryStamp)continue;
     o._stamp=obsQueryStamp;
     if(o.top-o.bottom<=.25||bikeTop<o.bottom||bikeBot>o.top||crossingGatePassable(o,refZ,s.z))continue;
     const rad=Math.max(baseRad,o.kind==='car'?.36:o.kind==='pole'?.32:.40);
     if(!resolveCircleObstacle(px,pz,rad,o,_colRes,refX,refZ))continue;
     const push=_colRes.pen+.006;
     s.x+=_colRes.nx*push;s.z+=_colRes.nz*push;
     any=true;hitCount++;
     if(_colRes.pen>bestPen){bestPen=_colRes.pen;bestNx=_colRes.nx;bestNz=_colRes.nz;}
     let dup=false;
     for(let ni=0;ni<normCount;ni++)if(_hitNorms[ni].nx*_colRes.nx+_hitNorms[ni].nz*_colRes.nz>.92){dup=true;break;}
     if(!dup&&normCount<_hitNorms.length){_hitNorms[normCount].nx=_colRes.nx;_hitNorms[normCount].nz=_colRes.nz;normCount++;}
    }
   }
   if(FEATURES.vehicles)for(let vi=0;vi<worldVehicles.length;vi++){
    const v=worldVehicles[vi];
    if(!v.visible||v.occupied)continue;
    _vehObs.x=v.x;_vehObs.z=v.z;_vehObs.halfW=v.spec.halfW;_vehObs.halfD=v.spec.halfD;
    _vehObs.cos=Math.cos(v.heading||0);_vehObs.sin=Math.sin(v.heading||0);
    if(!resolveCircleObstacle(px,pz,baseRad,_vehObs,_colRes,refX,refZ))continue;
    const push=_colRes.pen+.006;
    s.x+=_colRes.nx*push;s.z+=_colRes.nz*push;
    any=true;hitCount++;
    if(_colRes.pen>bestPen){bestPen=_colRes.pen;bestNx=_colRes.nx;bestNz=_colRes.nz;}
    let dup=false;
    for(let ni=0;ni<normCount;ni++)if(_hitNorms[ni].nx*_colRes.nx+_hitNorms[ni].nz*_colRes.nz>.92){dup=true;break;}
    if(!dup&&normCount<_hitNorms.length){_hitNorms[normCount].nx=_colRes.nx;_hitNorms[normCount].nz=_colRes.nz;normCount++;}
   }
  }
  if(!any)break;
 }
 if(hitCount>0){
  const speedBefore=Math.abs(s.velocity);
  let vx=Math.sin(travel)*s.velocity,vz=-Math.cos(travel)*s.velocity;
  let maxImpact=0,inwardAny=false;
  for(let ni=0;ni<normCount;ni++){
   const nx=_hitNorms[ni].nx,nz=_hitNorms[ni].nz,vn=vx*nx+vz*nz;
   if(vn<0){
    inwardAny=true;
    if(-vn>maxImpact)maxImpact=-vn;
    // Remove inward component and apply outward restitution bounce (0.2-0.3)
    const bounce=COLLISION.restitution;
    vx-=(1+bounce)*vn*nx;
    vz-=(1+bounce)*vn*nz;
   }
  }
  if(inwardAny){
   const initialHit=(s.impactCooldown||0)<=0;
   const headOn=clamp(maxImpact/(speedBefore||1),0,1);
   const fx=Math.sin(angle),fz=-Math.cos(angle);
   if(initialHit){
    s.impactCooldown=.18;
    const speedLoss=mix(COLLISION.glanceSpeedLoss,COLLISION.headOnSpeedLoss,headOn*headOn);
    const vMag=Math.hypot(vx,vz);
    const targetSpeed=Math.max(COLLISION.minBounceSpeed,Math.min(vMag,speedBefore*(1-speedLoss)));
    if(vMag>1e-4){vx*=targetSpeed/vMag;vz*=targetSpeed/vMag;}
    const proj=vx*fx+vz*fz;
    if(headOn>.85){
     const bounceSign=proj!==0?Math.sign(proj):-Math.sign(s.velocity||1);
     s.velocity=bounceSign*Math.max(COLLISION.minBounceSpeed,speedBefore*COLLISION.restitution);
     s.x+=bestNx*.06;s.z+=bestNz*.06;
     if(bounceSign<0){s.bounceLock=COLLISION.bounceLockSeconds;s.bounceNx=bestNx;s.bounceNz=bestNz;}
    }else{
     const slideSign=proj>=0?1:-1;
     const hitMag=Math.hypot(vx,vz);
     s.velocity=slideSign*Math.max(COLLISION.minBounceSpeed,hitMag*(1-COLLISION.slideFriction));
     if(hitMag>.5&&s.velocity>0){
      const tanYaw=Math.atan2(vx,-vz);
      const dYaw=Math.atan2(Math.sin(tanYaw-s.heading),Math.cos(tanYaw-s.heading));
      s.heading+=clamp(dYaw*.72,-.65,.65);
     }
    }
    if(maxImpact>5&&(s.hitFxCooldown||0)<=0){
     s.hitFxCooldown=.28;
     s.stunt.shake=Math.max(s.stunt.shake,Math.min(cfg.shakeSeconds,maxImpact*.012));
     if(s===p1)effect('impact');
    }
   }else{
    // Continuous wall scrape: align gently and preserve tangent velocity over dt
    let svx=Math.sin(travel)*s.velocity,svz=-Math.cos(travel)*s.velocity;
    for(let ni=0;ni<normCount;ni++){
     const nx=_hitNorms[ni].nx,nz=_hitNorms[ni].nz,svn=svx*nx+svz*nz;
     if(svn<0){svx-=svn*nx;svz-=svn*nz;}
    }
    const sTan=Math.hypot(svx,svz),sProj=svx*fx+svz*fz;
    if(sTan>.5&&s.velocity>0){
     const tanYaw=Math.atan2(svx,-svz);
     const dYaw=Math.atan2(Math.sin(tanYaw-s.heading),Math.cos(tanYaw-s.heading));
     s.heading+=dYaw*(1-Math.exp(-18*dt));
    }
    if(sTan>=COLLISION.minBounceSpeed){
     const sSign=Math.abs(sProj)>.05?Math.sign(sProj):Math.sign(s.velocity||1);
     s.velocity=sSign*sTan*Math.max(.5,1-COLLISION.slideFriction*dt*2);
    }else if(headOn<=.85)s.velocity=Math.sign(s.velocity||1)*COLLISION.minBounceSpeed;
   }
  }
 }
 return {hitCount,nx:bestNx,nz:bestNz};
}
function resolveBikeCollision(dt){
 if(!isTwoPlayer()||gameState.walking||p1.stunt.crash||p2.stunt.crash||Math.abs(p1.stunt.height-p2.stunt.height)>1.2)return;
 gameState.bumpCooldown=Math.max(0,gameState.bumpCooldown-dt);
 const dx=p2.x-gameState.posX,dz=p2.z-gameState.posZ,dist=Math.hypot(dx,dz);
 const minDist=PHONE_CONTROLLER.bikeCollisionRadius*2;
 if(dist<minDist){
  const nx=dist>.001?dx/dist:1,nz=dist>.001?dz/dist:0;
  const push=(minDist-dist)*.52;
  gameState.posX-=nx*push;gameState.posZ-=nz*push;p2.x+=nx*push;p2.z+=nz*push;
  if(gameState.bumpCooldown<=0){
   gameState.velocity*=PHONE_CONTROLLER.bikeBumpSlow;p2.velocity*=PHONE_CONTROLLER.bikeBumpSlow;
   gameState.bumpCooldown=.22;
  }
 }
}
export {
 activeMapSource, findNearestFreeSpot, groundPitch, legal, legalWalk, obstacleAt,
 parkWalkHeight, rampAt, rampDistance, rampHeight, rampHeightAt, rampSide,
 rebuildObstacleGrid, resetToRoad, resolveBikeCollision, resolveBikeObstacles, setupCollision,
 setupRampCollision, triggerUnstuckFlash,
};
