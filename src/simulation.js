import {
 effect, updateEngine,
} from './audio.js';
import {
 findNearestFreeSpot, groundPitch, legal, prepareVehicleCells, rampAt, rampDistance, rampHeight, rampHeightAt,
 rampSide, resetToRoad, resolveBikeCollision, resolveBikeObstacles, triggerUnstuckFlash,
} from './collision.js';
import {
 ACHIEVEMENTS, BIKES, CAMERA, COLLISION, DRIFT, ECONOMY, FEATURES, FX, JUMPS, PALWAL_PARK,
 PERFORMANCE, PERSONAL, PHONE_CONTROLLER, RACE, RAILWAY, REPLAY, RIDER, SAVE_CONFIG, SPEED_CONFIG,
 STUNT_CONFIG, STUNT_PARK, TOUCH, VEHICLES, WEATHER, WORLD, settings, tr,
} from './config.js';
import {
 clearInput, gamepadState, getPlayerInput, idlePlayerInput, keys, pollGamepad, touchKeys,
} from './input.js';
import {
 checkPhoneHealth, isTwoPlayer, onlineSlots, onlineState, opponentActor, phoneInputActive, raceState,
 sendPhoneEvent, sendPhoneTelemetry, sendRaceWin, syncSplitHud, updateOnlineRoam, updateRace,
} from './multiplayer.js';
import {
 monitorFps, paintFrame, physicsStep, samplePerf,
} from './perf.js';
import {
 endReplay, hasReplayHighlight, replayCapacity, replayCount, replayRing, replayTake, replayWidth,
 replayWrite, requestReplay, resetReplay, sampleReplay, startReplay, updateReplayPrompt,
} from './replay.js';
import {
 moveWalker, playerX, playerYaw, playerZ, poseRider, quality, setWalkVisuals,
} from './rider.js';
import {
 addCoins, garageData, garageDefaults, inStuntPark, lastSaveAt, progressState,
 restoreVehicleFuel, saveFinish, saveGarage, saveProgress, unlockAchievement,
} from './save.js';
import {
 advanceTutorial, dialog, logDebugError, player, showToast, tutorialIndex,
 updateHud, updateMinimap,
} from './ui.js';
import {
 activeVehicleSpec, p2Actor, riderSeat, setPlayerVehicle, worldVehicles,
} from './vehicles.js';
import {
 L, TAU, activeActivity, advanceLight, advanceTrails, bike, byId, cameraMode, cancelActivity,
 clamp, districtsAvailable, effectiveLight, emitTrail, follow, fuelServiceEnabled, light, marks, mix,
 parkedVehicleGround, powerCutLanterns, raceGates, radians, rainAmount, resetExtras,
 roadHeight, smoke, speedBreakerList, surfaceAt, syncContextPrompt, trailPools,
 updateActivities, updateAmbientLabels, updateEconomy, updateExtras, updateLivingWorld,
 walkCameraBlend,
} from './world.js';
import { nearestOnRailway } from './railway.js';
import { gameState } from './state.js';
import { vibrateGame } from './touch.js';

let
 spin, started, cameraState, driftActive, driftPending, driftBank, nitroCharge, p2, p1,
 finishCos, finishSin, reducedDriftMotion;

const spawn=RACE.start, dest=RACE.finish;
function setupRideState(){
 gameState.gameMode='freeRoam';
 cameraState={x:0,y:0,z:0,tx:0,ty:0,tz:0};
 gameState.worldNeedsPaint=false;
}
const raceAi={active:false,x:spawn[0]+1.8,z:spawn[1],heading:Math.PI,velocity:0,wpIndex:1,finishTime:null,spin:0};
function raceDistanceSq(x,z,tx,tz){const dx=x-tx,dz=z-tz;return dx*dx+dz*dz;}
function raceProgress(x,z){
 const total=Math.hypot(dest[0]-spawn[0],dest[1]-spawn[1])||1;
 const dx=dest[0]-spawn[0],dz=dest[1]-spawn[1];
 return clamp(((x-spawn[0])*dx+(z-spawn[1])*dz)/(total*total),0,.999);
}
function syncRaceGates(){
 const show=gameState.gameMode==='race';
 for(const ga of raceGates)ga.visible=show;
}
function setupStunts(){
 gameState.jumpQueued=false;
 gameState.selectedBike=BIKES.Commuter;
 gameState.record=null;
 gameState.runSamples=[];
 gameState.lastSample=-Infinity;
 gameState.nextGhost=0;
 gameState.runGhost=null;
 gameState.pickups=0;
 gameState.notice=0;
 gameState.laneTime=0;
 gameState.edgeFactor=0;
 gameState.turnBackTimer=0;
}
const cfg=STUNT_CONFIG;
function freshStunt(){
 return {air:false,height:0,vy:0,pitch:0,roll:0,yaw:0,safe:[gameState.posX,gameState.posZ,gameState.heading],ramp:null,
  pending:0,total:0,best:0,tricks:new Map(),remaining:[0,0,0],crash:0,shake:0,
  message:'',messageTime:0,finish:false,gasLatch:false,brakeLatch:false};
}
// The rider and both wheels rotate around a common pivot near the bike's centre.
const pivotY=.94;
function freshStuntAt(x,z,h){
 return {air:false,height:0,vy:0,pitch:0,roll:0,yaw:0,safe:[x,z,h],ramp:null,
  pending:0,total:0,best:0,tricks:new Map(),remaining:[0,0,0],crash:0,shake:0,
  message:'',messageTime:0,finish:false,gasLatch:false,brakeLatch:false};
}
function setupSplitRide(){
 driftActive=false;
 driftPending=0;
 driftBank=0;
 gameState.driftSlip=0;
 gameState.driftDisplay=-1;
 gameState.p1Boosting=false;
 gameState.p2Boosting=false;
 gameState.updateBikeMods=()=>{};
 nitroCharge=1;
 gameState.p1FinishTime=null;
 gameState.localWinner=null;
 gameState.bumpCooldown=0;
 gameState.countdown=0;
 gameState.splitShadowsOff=false;
}
function setupPlayerState(){
 p2={
  x:PHONE_CONTROLLER.laneOffsets[1],z:spawn[1],heading:Math.PI,velocity:0,steer:0,lean:0,spin:0,nitro:1,
  vehicleType:'motorcycle',activeVehicle:worldVehicles[1]||null,fuel:100,hp:100,
  stunt:freshStuntAt(PHONE_CONTROLLER.laneOffsets[1],spawn[1],Math.PI),jumpQueued:false,finishTime:null,
  cam:{x:0,y:0,z:0,tx:0,ty:0,tz:0},coins:0
 };
 p1={
  get x(){return gameState.posX;},set x(v){gameState.posX=v;},
  get z(){return gameState.posZ;},set z(v){gameState.posZ=v;},
  get heading(){return gameState.heading;},set heading(v){gameState.heading=v;},
  get velocity(){return gameState.velocity;},set velocity(v){gameState.velocity=v;},
  get steer(){return gameState.steer;},set steer(v){gameState.steer=v;},
  get lean(){return gameState.lean;},set lean(v){gameState.lean=v;},
  get spin(){return spin;},set spin(v){spin=v;},
  get nitro(){return nitroCharge;},set nitro(v){nitroCharge=v;},
  get stunt(){return gameState.stunt;},set stunt(v){gameState.stunt=v;},
  get jumpQueued(){return gameState.jumpQueued;},set jumpQueued(v){gameState.jumpQueued=v;},
  vehicleType:'motorcycle',activeVehicle:worldVehicles[0]||null,fuel:100,hp:100,mountAnim:null
 };
}
function poseHeightFor(s){
 const base=roadHeight(s.x,s.z)+s.stunt.height;
 if(s.stunt.air||s.stunt.crash)return pivotY+base;
 return base+pivotY*Math.cos(s.stunt.pitch)+Math.abs(Math.sin(s.stunt.pitch))*.87;
}
function speedFraction(){return clamp(Math.abs(gameState.velocity)*3.6/SPEED_CONFIG.NITRO_SPEED,0,1);}
function p2SpeedFraction(){return clamp(Math.abs(p2.velocity)*3.6/SPEED_CONFIG.NITRO_SPEED,0,1);}
function speedFov(){
 const chase=!gameState.walking&&gameState.mode!=='photo'&&gameState.mode!=='replay'&&(isTwoPlayer()||cameraMode===0);
 return (chase?CAMERA.chaseFov:SPEED_CONFIG.FOV_BASE)+driftMotion(gameState.stunt)*DRIFT.fov+(FEATURES.speedFov&&!gameState.walking?speedFraction()*SPEED_CONFIG.FOV_BOOST:0);
}
function p2SpeedFov(){return CAMERA.chaseFov+driftMotion(p2.stunt)*DRIFT.fov+(FEATURES.speedFov?p2SpeedFraction()*SPEED_CONFIG.FOV_BOOST:0);}
function reset(targetGameMode='freeRoam',loadedSave=null){
 gameState.gameMode=targetGameMode==='race'&&FEATURES.race?'race':'freeRoam';
 p1.pose=null;p2.pose=null;p1.mountAnim=null;walkCameraBlend.active=false;gameState.jumpReplayAutoTimer=0;
 gameState.slowLeft=0;gameState.slowUsed=false;gameState.wheelieHoldSec=0;gameState.edgeFactor=0;gameState.turnBackTimer=0;for(const pool of trailPools)for(const a of pool)a.visible=false;
 driftActive=false;driftPending=driftBank=gameState.driftSlip=0;gameState.p1Boosting=gameState.p2Boosting=false;resetReplay();nitroCharge=1;
 gameState.walking=false;gameState.walkX=spawn[0];gameState.walkZ=spawn[1];gameState.walkYaw=0;gameState.walkPhase=0;
 if(FEATURES.vehicles){
  VEHICLES.spawns.forEach(([typeId,x,z,h,col],i)=>{
   const v=worldVehicles[i+2];if(!v)return;
   v.x=x;v.z=z;v.y=parkedVehicleGround(x,z);v.heading=h;v.yaw=-h;v.baseColor=col;v.occupied=0;v.visible=true;v.fuel=100;v.hp=100;
  });
  if(worldVehicles[0]){worldVehicles[0].occupied=1;worldVehicles[0].visible=false;worldVehicles[0].fuel=100;worldVehicles[0].baseColor=byId('paint')?.value||PERSONAL.bike;setPlayerVehicle(p1,worldVehicles[0],1,false);}
  if(worldVehicles[1]){worldVehicles[1].occupied=2;worldVehicles[1].visible=false;worldVehicles[1].fuel=100;worldVehicles[1].baseColor=PHONE_CONTROLLER.p2Color;setPlayerVehicle(p2,worldVehicles[1],2,false);}
 }
 if(typeof cancelActivity==='function')cancelActivity(false);
 for(const lan of powerCutLanterns)lan.visible=false;
 if(byId('livingHud'))byId('livingHud').hidden=true;
 if(byId('contextPrompt'))byId('contextPrompt').hidden=true;
 const twoP=isTwoPlayer(),inRace=gameState.gameMode==='race';
 if(loadedSave&&!inRace){
  gameState.posX=loadedSave.pos[0];gameState.posZ=loadedSave.pos[1];gameState.heading=loadedSave.pos[2];gameState.walkYaw=gameState.heading;
  if(FEATURES.vehicles&&loadedSave.vehicle!=='motorcycle'){
   const match=worldVehicles.find(v=>!v.occupied&&v.vehicleId===loadedSave.vehicleId&&v.vehicleType===loadedSave.vehicle)||
    worldVehicles.find(v=>!v.occupied&&v.vehicleType===loadedSave.vehicle);
   if(match){
    if(worldVehicles[0]){
     worldVehicles[0].x=spawn[0]-2.2;worldVehicles[0].z=spawn[1];
     worldVehicles[0].y=roadHeight(worldVehicles[0].x,worldVehicles[0].z);
     worldVehicles[0].heading=Math.PI;worldVehicles[0].yaw=-Math.PI;
    }
    setPlayerVehicle(p1,match,1,false);
   }
  }
  progressState.collectibles.clear();loadedSave.collectibles.forEach(i=>progressState.collectibles.add(i));
  progressState.jumps.clear();loadedSave.jumps.forEach(id=>progressState.jumps.add(id));
  progressState.vehiclesTried.clear();loadedSave.vehiclesTried.forEach(v=>progressState.vehiclesTried.add(v));
  progressState.landmarks.clear();loadedSave.landmarks.forEach(l=>progressState.landmarks.add(l));
  gameState.dayIndex=loadedSave.dayIndex;gameState.weatherIndex=loadedSave.weatherIndex;gameState.festivalIndex=loadedSave.festivalIndex;
  effectiveLight(light);gameState.skyDirty=true;updateAmbientLabels();
  if(FEATURES.garage){
   garageData.coins=loadedSave.coins;
   if(loadedSave.unlocked?.length)garageData.unlocked=[...new Set([...garageDefaults.unlocked,...loadedSave.unlocked])];
   if(loadedSave.selected)garageData.selected={...garageDefaults.selected,...loadedSave.selected};
   saveGarage();
  }
  if(loadedSave.parkBest>gameState.parkBestCombo)gameState.parkBestCombo=loadedSave.parkBest;
 }else{
  gameState.posX=spawn[0]+(twoP||inRace?PHONE_CONTROLLER.laneOffsets[0]:0);gameState.posZ=spawn[1];
  gameState.heading=Math.atan2(dest[0]-spawn[0],spawn[1]-dest[1]);gameState.walkYaw=gameState.heading;
 }
 restoreVehicleFuel(loadedSave?.fuelLevels,loadedSave?.fuelFree);
 if(p1.activeVehicle&&p1.vehicleType!=='bicycle'&&Number.isFinite(loadedSave?.fuel)&&
  !loadedSave.fuelLevels?.[p1.activeVehicle.vehicleId])p1.activeVehicle.fuel=loadedSave.fuel;
 gameState.velocity=gameState.steer=gameState.lean=spin=gameState.elapsed=0;started=false;gameState.mode='ride';
 gameState.p1FinishTime=null;gameState.localWinner=null;gameState.bumpCooldown=0;gameState.countdown=inRace?RACE.countdownSeconds:0;
 p2.x=spawn[0]+PHONE_CONTROLLER.laneOffsets[1];p2.z=spawn[1];p2.heading=gameState.heading;
 p2.velocity=p2.steer=p2.lean=p2.spin=0;p2.nitro=1;p2.jumpQueued=false;p2.finishTime=null;p2.coins=0;
 p2.stunt=freshStuntAt(p2.x,p2.z,p2.heading);
 p2Actor.visible=twoP;
 syncP2Pose();
 raceAi.active=inRace&&!twoP&&!raceState.connected;
 raceAi.x=spawn[0]+PHONE_CONTROLLER.laneOffsets[1];raceAi.z=spawn[1];raceAi.heading=gameState.heading;
 raceAi.velocity=0;raceAi.wpIndex=1;raceAi.finishTime=null;raceAi.spin=0;
 if(opponentActor&&!raceState.connected){
  opponentActor.visible=raceAi.active;
  opponentActor.x=raceAi.x;opponentActor.y=pivotY+.065;opponentActor.z=raceAi.z;
  opponentActor.yaw=-raceAi.heading;opponentActor.pitch=opponentActor.roll=0;
  if(raceAi.active&&window.__updateOppVisuals)window.__updateOppVisuals(RACE.aiName,RACE.aiColor);
 }
 syncRaceGates();
 byId('raceStandings').hidden=true;
 syncSplitHud();
 keys.clear();touchKeys.clear();byId('overlay').hidden=true;byId('pause').disabled=false;
 gameState.stunt=freshStunt();if(loadedSave?.bestScore)gameState.stunt.best=loadedSave.bestScore;gameState.jumpQueued=false;
 poseRider(p1,bike,idlePlayerInput,0,1);
 if(twoP)poseRider(p2,p2Actor.parts,idlePlayerInput,0,2);
 setWalkVisuals();resetExtras(Boolean(loadedSave&&!inRace));follow(1);updateHud();
}
function setupFinish(){
 finishCos=Math.cos(L.finish.angle);
 finishSin=Math.sin(L.finish.angle);
}
function finishDepth(x,z){return (x-L.finish.at[0])*finishSin+(z-L.finish.at[1])*finishCos;}
function finishAcross(x,z){return (x-L.finish.at[0])*finishCos-(z-L.finish.at[1])*finishSin;}
function bankTrickFor(s){
 const points=Math.floor(s.stunt.pending);
 if(points){
  s.stunt.total+=points;s.stunt.best=Math.max(s.stunt.best,points);
  s.stunt.message=[...s.stunt.tricks].map(([name,n])=>tr(name)+(n>1?' x'+n:'')).join(' + ')+' +'+points;
  s.stunt.messageTime=cfg.messageSeconds;
  if(s===p1){
   if(FEATURES.notifications)showToast(s.stunt.message,undefined,'success','stunt');
   if(inStuntPark(s.x,s.z)&&points>gameState.parkBestCombo){
    gameState.parkBestCombo=points;
    try{localStorage.setItem(STUNT_PARK.storageKey,String(gameState.parkBestCombo));}catch{}
   }
   if(s.stunt.tricks.has('FRONT FLIP')||s.stunt.tricks.has('BACK FLIP'))unlockAchievement('first_flip');
   let jumpCount=0;
   for(const [k,n] of s.stunt.tricks)if(k.includes('FLIP')||k.includes('ROLL')||k.includes('SPIN'))jumpCount+=n;
   if((s.stunt.tricks.get('FRONT FLIP')||0)+(s.stunt.tricks.get('BACK FLIP')||0)>=REPLAY.minFlips)requestReplay();
   if(jumpCount>=3)unlockAchievement('triple_flip');
   if(points>=500)unlockAchievement('combo_500');
  }
 }
 s.stunt.pending=0;s.stunt.tricks.clear();s.stunt.remaining.fill(0);
}
function bankTrick(){bankTrickFor(p1);}
function findJumpAtStart(x,z){
 if(!FEATURES.uniqueJumps)return null;
 for(const j of JUMPS){
  const r=j.radius+(j.ramp?j.ramp.length*.6:1);
  if((x-j.start[0])*(x-j.start[0])+(z-j.start[1])*(z-j.start[1])<=r*r)return j;
 }
 return null;
}
function triggerJumpSlowReplay(){
 if(isTwoPlayer()||!FEATURES.instantReplay||!FEATURES.uniqueJumps||gameState.mode!=='ride'||gameState.walking||hasReplayHighlight())return;
 const want=Math.min(replayCount,Math.ceil(3.0/REPLAY.interval));
 if(want<4)return;
 gameState.takeCount=want;
 const first=(replayWrite-want+replayCapacity)%replayCapacity;
 for(let i=0;i<gameState.takeCount;i++){
  const from=((first+i)%replayCapacity)*replayWidth;
  for(let j=0;j<replayWidth;j++)replayTake[i*replayWidth+j]=replayRing[from+j];
 }
 startReplay();
 if(gameState.mode==='replay')gameState.jumpReplayAutoTimer=SAVE_CONFIG.jumpReplaySeconds;
}
function launchFor(s,vy,inp,fromRamp=false){
 if(s===p1)gameState.slowUsed=false;
 bankDrift(s);s.stunt.slipAngle=0;
 s.stunt.air=true;s.stunt.vy=vy;s.stunt.ramp=null;started=true;
 s.jumpTrack={startX:s.x,startZ:s.z,jumpSpec:findJumpAtStart(s.x,s.z),fromRamp};
 // Holding gas into a ramp keeps the ride neutral until a fresh flip input.
 s.stunt.gasLatch=inp.gas;s.stunt.brakeLatch=inp.brake;
}
function launch(vy){launchFor(p1,vy,getPlayerInput(1));}
function crashFor(s,slot=1){
 s.jumpTrack=null;
 s.stunt.slide=0;s.stunt.sliding=false;s.stunt.driftPoints=0;effect('crash');sendPhoneEvent('crash',slot);
 if(FEATURES.animatedRider){
  const rawDur=RIDER.throwTime+RIDER.restTime+RIDER.getUp+RIDER.returnTime+RIDER.mountTime;
  const duration=FEATURES.autoRight?Math.min(rawDur,WORLD.autoRightSeconds):rawDur;
  const joints={};for(const side of [-1,1])for(const [joint,impulse] of [['arm',8],['forearm',-9],['thigh',4],['shin',-6]])joints[joint+side]={bend:0,rate:side*impulse};
  s.stunt.fall={duration,rawDur,joints};s.stunt.crash=duration;s.stunt.pitch=s.stunt.roll=s.stunt.yaw=0;
 }
 else s.stunt.crash=FEATURES.autoRight?Math.min(cfg.crashSeconds,WORLD.autoRightSeconds):cfg.crashSeconds;
 s.stunt.air=false;s.velocity=0;s.flipTimer=0;
 if(s===p1)gameState.p1Boosting=false;else gameState.p2Boosting=false;
 s.stunt.pending=0;s.stunt.finish=false;s.stunt.tricks.clear();s.stunt.remaining.fill(0);
 if(s===p1){driftPending=gameState.driftSlip=0;driftActive=false;requestReplay(cfg.crashSeconds*.65);clearInput();}
}
function crash(){crashFor(p1,1);}
function airTurnFor(s,axis,direction,dt,positive,negative){
 const vSpec=activeVehicleSpec(s);
 if(!vSpec.canFlip)return 0;
 const stunMul=s.vehicleType==='motorcycle'?gameState.selectedBike.stunts:vSpec.stunts;
 const delta=direction*stunMul*radians(cfg.rotationSpeed)*dt;
 s.stunt.remaining[axis]+=delta;
 if(Math.abs(s.stunt.remaining[axis])>=TAU-1e-9){
  const sign=Math.sign(s.stunt.remaining[axis]),name=sign>0?positive:negative;
  s.stunt.remaining[axis]-=sign*TAU;
  s.stunt.tricks.set(name,(s.stunt.tricks.get(name)||0)+1);s.stunt.pending+=cfg.rotationPoints;
 }
 return delta;
}
function steppedAirFor(s,inp,dt,slot=1){
 if(!inp.gas)s.stunt.gasLatch=false;
 if(!inp.brake)s.stunt.brakeLatch=false;
 const front=inp.flipFront||(!s.stunt.gasLatch&&inp.gas);
 const back=inp.flipBack||(!s.stunt.brakeLatch&&inp.brake);
 if(s===p1&&FEATURES.slowMotion&&!gameState.slowUsed&&(front||back)){gameState.slowUsed=true;gameState.slowLeft=CAMERA.slowSeconds;}
 s.stunt.pitch+=airTurnFor(s,0,Number(back)-Number(front),dt,'BACK FLIP','FRONT FLIP');
 s.stunt.roll+=airTurnFor(s,1,Number(inp.rollL)-Number(inp.rollR),dt,'LEFT ROLL','RIGHT ROLL');
 s.stunt.yaw+=airTurnFor(s,2,inp.steer,dt,'RIGHT SPIN','LEFT SPIN');
 const angle=s.heading+s.stunt.yaw;
 const subSteps=Math.max(1,Math.ceil(Math.abs(s.velocity)*dt/COLLISION.maxStepDistance));
 const subDt=dt/subSteps;
 for(let si=0;si<subSteps;si++){
  const refX=s.x,refZ=s.z;
  s.x+=Math.sin(s.heading)*s.velocity*subDt;s.z-=Math.cos(s.heading)*s.velocity*subDt;
  resolveBikeObstacles(s,angle,s.heading,roadHeight(s.x,s.z)+s.stunt.height,subDt,refX,refZ);
 }
 s.stunt.height+=s.stunt.vy*dt-cfg.gravity*dt*dt/2;s.stunt.vy-=cfg.gravity*dt;
 const r=rampAt(s.x,s.z),floor=r?rampHeightAt(r,s.x,s.z):0;
 const wheelBottom=s.stunt.height+pivotY+(.42-pivotY)*Math.cos(s.stunt.pitch)*Math.cos(s.stunt.roll)
  -.87*Math.abs(Math.sin(s.stunt.pitch))-.42;
 if(s.stunt.vy>0||wheelBottom>floor)return;
 const limit=radians(cfg.landingTolerance),wrapped=a=>Math.atan2(Math.sin(a),Math.cos(a));
 if(Math.abs(wrapped(s.stunt.pitch))>limit||Math.abs(wrapped(s.stunt.roll))>limit){s.jumpTrack=null;crashFor(s,slot);return;}
 if(s===p1&&-s.stunt.vy>=TOUCH.hardLandingSpeed)vibrateGame('hardLanding');
 s.heading=angle;s.stunt.air=false;s.stunt.height=floor;s.stunt.ramp=r;s.stunt.vy=0;
 s.stunt.pitch=s.stunt.roll=s.stunt.yaw=0;s.stunt.shake=cfg.shakeSeconds;effect('landing');bankTrickFor(s);sendPhoneEvent('landing',slot);
 if(s===p1&&FEATURES.replayHighlights&&s.jumpTrack?.fromRamp){
  const distance=Math.hypot(s.x-s.jumpTrack.startX,s.z-s.jumpTrack.startZ);
  if(distance>=REPLAY.minJumpDistance)requestReplay(REPLAY.highlightTail,distance/REPLAY.minJumpDistance);
 }
 if(s===p1&&FEATURES.uniqueJumps&&s.jumpTrack){
  const jumpDist=Math.hypot(s.x-s.jumpTrack.startX,s.z-s.jumpTrack.startZ);
  if(FEATURES.activities&&activeActivity?.kind==='longJump'){
   activeActivity.bestDist=Math.max(activeActivity.bestDist||0,jumpDist);
  }
  if(s.jumpTrack.jumpSpec){
   const j=s.jumpTrack.jumpSpec;
   const toLand=Math.hypot(s.x-j.landing[0],s.z-j.landing[1]);
   if(jumpDist>=j.minDist&&toLand<=j.landRadius){
    const firstTime=!progressState.jumps.has(j.id);
    if(firstTime){
     progressState.jumps.add(j.id);
     if(typeof addCoins==='function')addCoins(SAVE_CONFIG.jumpBonusCoins);
     showToast(tr('Unique Stunt Jump {0}/{1}',progressState.jumps.size,JUMPS.length)+' (+'+SAVE_CONFIG.jumpBonusCoins+' '+tr('Coins')+')',3.0,'success','uniqueJump');
     saveProgress();
    }else showToast(tr(j.name)+' · '+Math.round(jumpDist)+'m',1.8,'success','jump');
    if(firstTime&&gameState.mode==='ride')triggerJumpSlowReplay();
   }
  }
 }
 s.jumpTrack=null;
}
function groundStuntFor(s,inp,dt,fromX,fromZ){
 let r=rampAt(s.x,s.z),previous=s.stunt.ramp;
 let height=r?rampHeightAt(r,s.x,s.z):0;
 if(r?.park&&previous===r&&rampDistance(r,fromX,fromZ)<r.length&&rampDistance(r,s.x,s.z)>=r.length&&Math.abs(rampSide(r,s.x,s.z))<=r.width/2){
  const forward=-Math.cos(s.heading+r.yaw)*s.velocity*r.direction;
  if(forward>=cfg.minRampSpeed){
   s.stunt.height=r.rise;launchFor(s,forward*Math.sin(radians(r.angle)),inp,true);return;
  }
 }
 if(r&&!r.park&&!previous&&height>.35&&s.stunt.height+.35<height){
  // Approached tall side/back of ramp from ground: bounce back gently instead of snapping up
  const dx=s.x-r.x,dz=s.z-r.z,d=Math.hypot(dx,dz)||1;
  s.x+=dx/d*.22;s.z+=dz/d*.22;s.velocity*=.85;r=null;height=0;
 }
 if(previous&&!previous.park&&previous!==r){
  const forward=-Math.cos(s.heading+previous.yaw)*s.velocity*previous.direction;
  const overLip=rampDistance(previous,s.x,s.z)>=previous.length;
  if(overLip&&forward>=cfg.minRampSpeed){
   s.stunt.height=rampHeight(previous,previous.length);
   launchFor(s,forward*Math.sin(radians(previous.angle)),inp,true);return;
  }
  if(s.stunt.height>height+.05){launchFor(s,0,inp);return;}
 }
 s.stunt.ramp=r;s.stunt.height=height;
 if(!r&&!s.stunt.air){
  let onBreaker=false;
  for(let i=0;i<speedBreakerList.length;i++){
   const sb=speedBreakerList[i],dx=s.x-sb.x,dz=s.z-sb.z;
   if(Math.abs(dx*sb.cos-dz*sb.sin)<sb.halfW&&Math.abs(dx*sb.sin+dz*sb.cos)<sb.halfD+.35){onBreaker=true;break;}
  }
  if(onBreaker&&!s.stunt.onBreaker&&Math.abs(s.velocity)>3){
   s.stunt.shake=Math.max(s.stunt.shake,.08);
   s.stunt.vy=Math.min(1.5,Math.abs(s.velocity)*.07);
   s.stunt.height=Math.max(s.stunt.height,.06);
  }
  s.stunt.onBreaker=onBreaker;
 }
 if(!r&&!s.stunt.air&&FEATURES.railway&&districtsAvailable()){
  const railHit=nearestOnRailway(s.x,s.z);
  const onRail=Boolean(railHit&&!railHit.inCrossing&&railHit.dist<=RAILWAY.sleeperLength/2);
  s.railBumpCd=Math.max(0,(s.railBumpCd||0)-dt);
  const speed=Math.abs(s.velocity);
  const halfG=RAILWAY.gauge/2;
  const crossedRail=railHit&&!railHit.inCrossing&&speed>RAILWAY.bumpMinSpeed&&
   ((onRail&&!s.stunt.onRail)||(s.railLastLat!==undefined&&
    (Math.sign(s.railLastLat-halfG)!==Math.sign(railHit.lateral-halfG)||
     Math.sign(s.railLastLat+halfG)!==Math.sign(railHit.lateral+halfG))));
  if(crossedRail&&s.railBumpCd<=0){
   s.stunt.shake=Math.max(s.stunt.shake,RAILWAY.bumpShake);
   s.stunt.vy=Math.max(s.stunt.vy||0,Math.min(RAILWAY.bumpVy,speed*.05));
   s.stunt.height=Math.max(s.stunt.height,RAILWAY.bumpHeight);
   s.railBumpCd=RAILWAY.bumpCooldown;
   if(s===p1)effect('railBump');
  }
  s.stunt.onRail=onRail;
  s.railLastLat=onRail?railHit.lateral:undefined;
 }
 const vSpec=activeVehicleSpec(s);
 const fast=s.velocity*3.6>cfg.minBalanceKmh;
 const wheelie=vSpec.canWheelie&&fast&&inp.gas&&!inp.brake&&inp.wheelie;
 const stoppie=vSpec.canWheelie&&fast&&inp.brake&&inp.stoppie;
 const balance=wheelie?cfg.wheelieAngle:stoppie?-cfg.stoppieAngle:0;
 let slope=groundPitch(s);
 if(r?.park){
  const probe=PALWAL_PARK.rampPitchProbe,dx=Math.sin(s.heading)*probe,dz=-Math.cos(s.heading)*probe;
  slope+=Math.atan2(rampHeightAt(r,s.x+dx,s.z+dz)-rampHeightAt(r,s.x-dx,s.z-dz),2*probe);
 }else if(r)slope+=Math.atan(-Math.cos(s.heading+r.yaw)*r.direction*Math.tan(radians(r.angle)));
 s.stunt.pitch=mix(s.stunt.pitch,slope+radians(balance),1-Math.exp(-cfg.balanceResponse*dt));
 if(balance){
  s.stunt.pending+=cfg.balancePointsPerSecond*dt;s.stunt.tricks.set(wheelie?'WHEELIE':'STOPPIE',1);
  if(s===p1&&wheelie){gameState.wheelieHoldSec+=dt;if(gameState.wheelieHoldSec>=5)unlockAchievement('wheelie_5s');}
  else if(s===p1)gameState.wheelieHoldSec=0;
 }else{
  if(s===p1)gameState.wheelieHoldSec=0;
  if(Math.abs(s.stunt.pitch-slope)<radians(cfg.settleAngle)){
   s.stunt.pitch=slope;
   if(!r){
    if(s.stunt.tricks.size)bankTrickFor(s);
    const safe=s.stunt.safe;safe[0]=s.x;safe[1]=s.z;safe[2]=s.heading;
   }
  }
 }
}
function syncP2Pose(){
 p2Actor.x=p2.x;p2Actor.y=.065+poseHeightFor(p2);p2Actor.z=p2.z;
 p2Actor.pitch=p2.stunt.pitch;p2Actor.yaw=-p2.heading-p2.stunt.yaw;p2Actor.roll=p2.lean+p2.stunt.roll;
}
function stepRaceAi(dt){
 if(!raceAi.active||!opponentActor||raceState.connected)return;
 const wp=RACE.waypoints[Math.min(raceAi.wpIndex,RACE.waypoints.length-1)];
 const tx=wp[0]+1.6,tz=wp[1],dx=tx-raceAi.x,dz=tz-raceAi.z,dist=Math.hypot(dx,dz);
 if(dist<12&&raceAi.wpIndex<RACE.waypoints.length-1)raceAi.wpIndex++;
 const targetYaw=Math.atan2(dx,-dz);
 const diff=Math.atan2(Math.sin(targetYaw-raceAi.heading),Math.cos(targetYaw-raceAi.heading));
 raceAi.heading+=clamp(diff*4,-2.4,2.4)*dt;
 raceAi.velocity=Math.min(RACE.aiMaxSpeed,raceAi.velocity+RACE.aiAccel*dt);
 raceAi.x+=Math.sin(raceAi.heading)*raceAi.velocity*dt;
 raceAi.z-=Math.cos(raceAi.heading)*raceAi.velocity*dt;
 raceAi.spin-=raceAi.velocity*dt/.415;
 opponentActor.visible=true;
 opponentActor.x=raceAi.x;opponentActor.y=roadHeight(raceAi.x,raceAi.z)+pivotY+.065;opponentActor.z=raceAi.z;
 opponentActor.yaw=-raceAi.heading;opponentActor.pitch=0;opponentActor.roll=clamp(-diff*.25,-.22,.22);
 if(finishDepth(raceAi.x,raceAi.z)<=0&&Math.abs(finishAcross(raceAi.x,raceAi.z))<L.finish.span/2){
  raceAi.finishTime=gameState.elapsed;raceAi.active=false;
  if(!gameState.raceWinner){gameState.raceWinner=RACE.aiName;dialog('done',RACE.aiName+' '+tr('wins!'));}
 }
}
function step(dt,clockRate=1){
 const twoP=isTwoPlayer(),inRace=gameState.gameMode==='race';
 if(inRace||twoP){
  if(inRace&&gameState.countdown>0){gameState.jumpQueued=p2.jumpQueued=false;return;}
  if(inRace||twoP){started=true;gameState.elapsed+=dt*clockRate;}
 }
 const inp1=getPlayerInput(1),inp2=twoP?getPlayerInput(2):null;
 if(gameState.walking){moveWalker(dt,clockRate);}
 else if(!twoP||gameState.p1FinishTime===null){
  const speedMul=p1.vehicleType==='motorcycle'?gameState.selectedBike.speed:activeVehicleSpec(p1).speed;
  const peak1=Math.abs(gameState.velocity)+Math.max(SPEED_CONFIG.NITRO_ACCELERATION,SPEED_CONFIG.ACCELERATION)*gameState.selectedBike.acceleration*dt;
  const count1=Math.max(1,Math.ceil(peak1*dt/SPEED_CONFIG.MAX_STEP_DISTANCE));
  for(let i=0;i<count1&&gameState.mode==='ride'&&(!twoP||gameState.p1FinishTime===null);i++)moveBikeFor(p1,inp1,dt/count1,clockRate,1);
 }
 if(twoP&&gameState.mode==='ride'){
  const peak2=Math.abs(p2.velocity)+Math.max(SPEED_CONFIG.NITRO_ACCELERATION,SPEED_CONFIG.ACCELERATION)*gameState.selectedBike.acceleration*dt;
  const count2=Math.max(1,Math.ceil(peak2*dt/SPEED_CONFIG.MAX_STEP_DISTANCE));
  for(let i=0;i<count2&&p2.finishTime===null;i++)moveBikeFor(p2,inp2,dt/count2,clockRate,2);
  if(gameState.p1FinishTime===null&&p2.finishTime===null)resolveBikeCollision(dt);
  else if(gameState.p1FinishTime!==null&&p2.finishTime===null)updateExtras(dt);
  syncP2Pose();
 }else if(!twoP&&p2Actor)p2Actor.visible=false;
 follow(1-Math.exp(-(5.2+speedFraction()*SPEED_CONFIG.CAMERA_RESPONSE_BOOST)*dt),
  1-Math.exp(-(5.2+p2SpeedFraction()*SPEED_CONFIG.CAMERA_RESPONSE_BOOST)*dt),dt);
 if(!gameState.walking){p1.riderPoseInput=inp1;p1.riderPoseDt=(p1.riderPoseDt||0)+dt;}
 if(twoP){p2.riderPoseInput=inp2;p2.riderPoseDt=(p2.riderPoseDt||0)+dt;}
 if(inRace&&raceAi.active&&gameState.mode==='ride')stepRaceAi(dt);
 if(twoP&&inRace&&gameState.p1FinishTime!==null&&p2.finishTime!==null){gameState.renderWorld();updateHud();dialog('done');}
}
function setupDrift(){
 reducedDriftMotion=matchMedia('(prefers-reduced-motion: reduce)');
}
function driftMotion(st){return settings.shake&&!reducedDriftMotion.matches?Math.abs(st.slide||0):0;}
function applySoftBoundary(s,dt,isP1){
 if(!FEATURES.softBoundary){if(isP1)gameState.edgeFactor=0;return;}
 const dx=s.x-WORLD.center[0],dz=s.z-WORLD.center[1],dist=Math.hypot(dx,dz);
 if(dist<=WORLD.softBoundaryStart){
  if(isP1){gameState.edgeFactor=0;gameState.turnBackTimer=Math.max(0,gameState.turnBackTimer-dt);}
  return;
 }
 const t=clamp((dist-WORLD.softBoundaryStart)/(WORLD.radius-WORLD.softBoundaryStart),0,1);
 const nx=dx/dist,nz=dz/dist;
 const push=WORLD.softBoundaryPush*t*t*dt;
 s.x-=nx*push;s.z-=nz*push;
 s.velocity*=Math.exp(-WORLD.softBoundaryDrag*t*dt);
 if(dist>WORLD.radius){
  s.x=WORLD.center[0]+nx*WORLD.radius;s.z=WORLD.center[1]+nz*WORLD.radius;
  const vx=Math.sin(s.heading)*s.velocity,vz=-Math.cos(s.heading)*s.velocity;
  const vn=vx*nx+vz*nz;
  if(vn>0){
   const tx=vx-vn*nx,tz=vz-vn*nz;
   s.velocity=Math.hypot(tx,tz)*Math.sign(s.velocity||1);
  }
 }
 if(isP1){gameState.edgeFactor=t;gameState.turnBackTimer=.3;}
}
function bankDrift(s=p1){const st=s.stunt,points=Math.floor(st.driftPoints||0);st.driftBank=(st.driftBank||0)+points;
 if(s===p1&&FEATURES.replayHighlights&&points>=REPLAY.minDriftPoints)requestReplay(REPLAY.highlightTail,points/REPLAY.minDriftPoints);
 st.driftPoints=0;st.sliding=false;st.slide=0;
 if(s===p1){driftActive=false;gameState.driftSlip=driftPending=0;driftBank=st.driftBank;}
}
function moveBikeFor(s,inp,dt,clockRate,slot=1){
 if(s===p1&&tutorialIndex>=0)advanceTutorial(inp);
 const oldDepth=finishDepth(s.x,s.z);
 s.stunt.messageTime=Math.max(0,s.stunt.messageTime-dt);s.stunt.shake=Math.max(0,s.stunt.shake-dt);
 if(s.stunt.crash>0){
  if(s===p1)gameState.p1Boosting=false;else gameState.p2Boosting=false;
  if(s===p1&&!isTwoPlayer())gameState.elapsed+=dt*clockRate;
  s.stunt.crash=Math.max(0,s.stunt.crash-dt);
  if(s.stunt.fall){const f=s.stunt.fall,tScale=f.rawDur?f.rawDur/f.duration:1;
   for(const side of [-1,1])for(const joint of ['arm','forearm','thigh','shin']){
    const link=f.joints[joint+side],parent=joint==='forearm'?f.joints['arm'+side]:joint==='shin'?f.joints['thigh'+side]:null;
    link.rate+=((.35*(parent?.bend||0)-link.bend)*RIDER.jointSpring-RIDER.jointDamping*link.rate)*dt*tScale;link.bend+=link.rate*dt*tScale;
   }}
  else{s.stunt.pitch+=radians(cfg.tumbleSpeed)*dt;s.stunt.roll+=radians(cfg.tumbleSpeed)*dt;}
  s.stunt.height=Math.max(0,s.stunt.height-cfg.gravity*dt);
  if(!s.stunt.crash){
   if(!legal(s.x,s.z,s.heading)){
    if(s===p1)resetReplay();
    const free=findNearestFreeSpot(s.x,s.z,s.heading,1,10,1);
    if(free){s.x=free[0];s.z=free[1];}
    else{[s.x,s.z,s.heading]=s.stunt.safe;}
   }
   const {total,best,driftBank:bank}=s.stunt;s.stunt=freshStuntAt(s.x,s.z,s.heading);Object.assign(s.stunt,{total,best,driftBank:bank});
   s.steer=s.lean=0;s.stuckTime=0;s.flipTimer=0;if(s===p1)clearInput();
  }
  if(s===p1)updateExtras(dt);
  return;
 }
 if(s.jumpQueued&&!s.stunt.air){
  const vSpec=activeVehicleSpec(s),hopForce=vSpec.canBunnyHop?vSpec.bunnyHopForce:cfg.jumpForce*(s.vehicleType==='motorcycle'?gameState.selectedBike.stunts:vSpec.stunts);
  launchFor(s,hopForce,inp);
  if(vSpec.canBunnyHop){s.stunt.tricks.set('BUNNY HOP',1);s.stunt.pending+=25;}
 }
 s.jumpQueued=false;
 const vSpec=activeVehicleSpec(s),isMoto=s.vehicleType==='motorcycle';
 const vSpd=isMoto?gameState.selectedBike.speed:vSpec.speed,vAcc=isMoto?gameState.selectedBike.acceleration:vSpec.accel;
 const vStr=isMoto?gameState.selectedBike.steering:vSpec.turnRate,vDrf=(isMoto?gameState.selectedBike.drift:vSpec.drift)??1;
 const av=s.activeVehicle,usesFuel=fuelServiceEnabled()&&vSpec.id!=='bicycle'&&av;
 if(usesFuel&&av.fuel>0&&(inp.gas||inp.nitro||Math.abs(s.velocity)>.6)){
  const drain=(ECONOMY.drainPerSecBase*(inp.gas?1:.25)+Math.abs(s.velocity)*ECONOMY.drainPerSpeed)*(inp.nitro&&s.nitro>0?ECONOMY.nitroDrainMul:1)*(vSpec.fuelScale||1);
  const previousFuel=av.fuel;av.fuel=Math.max(0,av.fuel-drain*dt);
  if(s===p1&&previousFuel>TOUCH.lowFuel&&av.fuel<=TOUCH.lowFuel)vibrateGame('lowFuel');
 }
 const outOfFuel=usesFuel&&av.fuel<=0;
 const boosting=!outOfFuel&&inp.nitro&&s.nitro>0&&!inp.brake&&!inp.hand&&!s.stunt.air;
 if(s===p1&&boosting&&!gameState.p1Boosting)vibrateGame('nitro');
 if(s===p1)gameState.p1Boosting=boosting;else gameState.p2Boosting=boosting;
 if(boosting)s.nitro=Math.max(0,s.nitro-dt/SPEED_CONFIG.NITRO_SECONDS);
 else if(!inp.nitro)s.nitro=Math.min(1,s.nitro+dt/SPEED_CONFIG.REFILL_SECONDS);
 if(inp.gas||inp.brake||boosting)started=true;
 if(s===p1&&started&&!isTwoPlayer())gameState.elapsed+=dt*clockRate;
 if(s.stunt.air){steppedAirFor(s,inp,dt,slot);s.lean=0;}
 else {
  const turn=inp.steer;
  const wet=FEATURES.weather?rainAmount:0;
  const surf=surfaceAt(s.x,s.z);
  const vClass=(isMoto&&gameState.selectedBike.vehicleClass)||vSpec.vehicleClass||'bike';
  const vClassScale=DRIFT.vehicleScale[vClass]??1;
  const driftScale=vDrf*vClassScale;
  const brakeDecel=mix(12,12*WEATHER.rain.brakeScale,wet)*mix(.75,1,surf.grip);
  const st=s.stunt,previousX=s.x,previousZ=s.z;
  const fast=FEATURES.drift&&driftScale>0&&s.velocity>=DRIFT.minSpeed&&Math.abs(turn)>=DRIFT.minSteer;
  const hardCorner=s.velocity>=DRIFT.cornerSpeed&&Math.abs(turn)>=.85&&Math.abs(st.slipAngle||0)>=DRIFT.breakAngle;
  const sliding=fast&&(inp.hand||hardCorner);
  const wasSliding=st.sliding;st.sliding=sliding;
  if(sliding)st.driftPoints=(st.driftPoints||0)+Math.abs(turn*s.velocity)*dt*DRIFT.pointsPerSecond;
  if(!sliding&&wasSliding)bankDrift(s);
  if(s===p1){driftActive=sliding;driftPending=st.driftPoints||0;driftBank=st.driftBank||0;}
  const handDecel=(sliding?DRIFT.decel:18)*mix(1,WEATHER.rain.brakeScale,wet)*mix(.75,1,surf.grip);
  const gripScale=mix(1,WEATHER.rain.gripScale,wet)*surf.grip*(vSpec.grip||1);
  const maxNormal=outOfFuel?ECONOMY.limpKmh/3.6:SPEED_CONFIG.MAX_SPEED*vSpd/3.6*surf.maxSpeed;
  const maxNitro=SPEED_CONFIG.NITRO_SPEED*vSpd/3.6*mix(1,surf.maxSpeed,.5);
  s.bounceLock=Math.max(0,(s.bounceLock||0)-dt);
  s.impactCooldown=Math.max(0,(s.impactCooldown||0)-dt);
  const fxH=Math.sin(s.heading),fzH=-Math.cos(s.heading);
  const throttleIntoWall=s.bounceLock>0&&(fxH*(s.bounceNx||0)+fzH*(s.bounceNz||0))<-.3;
  if(inp.hand&&!inp.brake)s.velocity=Math.sign(s.velocity)*Math.max(0,Math.abs(s.velocity)-handDecel*dt);
  else if(inp.brake)s.velocity=Math.max(outOfFuel?-maxNormal:-5.2,s.velocity-(s.velocity>0?brakeDecel:3.8)*dt);
  else if(boosting&&!throttleIntoWall)s.velocity=Math.min(maxNitro,s.velocity+SPEED_CONFIG.NITRO_ACCELERATION*vAcc*surf.accel*dt);
  else if(s.velocity>maxNormal)s.velocity=Math.max(maxNormal,s.velocity-SPEED_CONFIG.BOOST_COAST_DOWN*dt);
  else if(inp.gas&&!throttleIntoWall)s.velocity=Math.min(maxNormal,s.velocity+(outOfFuel?ECONOMY.limpAccel:s.velocity<0?10:SPEED_CONFIG.ACCELERATION*vAcc*surf.accel)*dt);
  else s.velocity=Math.sign(s.velocity)*Math.max(0,Math.abs(s.velocity)-(1.5+surf.drag+.055*Math.abs(s.velocity)+(outOfFuel?1.4:0))*dt);
  if(surf.drag>0&&Math.abs(s.velocity)>2)s.velocity-=Math.sign(s.velocity)*surf.drag*.35*dt;
  const bikeSteering=!sliding&&vClass==='bike'?DRIFT.bikeRoadSteering:null;
  const response=bikeSteering||DRIFT.steeringResponse;
  s.steer=mix(s.steer,turn,1-Math.exp(-mix(response.dry,response.wet,wet)*dt));
  const steerHigh=bikeSteering?.highSpeedAuthority??DRIFT.highSpeedSteer;
  const strength=clamp(Math.abs(s.velocity)/response.fullSpeed,0,1)/(1+(1/steerHigh-1)*clamp(Math.abs(s.velocity)*3.6/SPEED_CONFIG.MAX_SPEED,0,1.2));
  const steerDir=s.velocity>=0?1:-1;
  const steerRate=inp.hand&&sliding?DRIFT.handbrakeSteer:bikeSteering?.rate??DRIFT.steerRate;
  const angle=s.heading+s.steer*steerDir*strength*gripScale*vStr*steerRate*dt;
  if(sliding&&!inp.hand)s.velocity*=Math.exp(-DRIFT.coastLoss*dt);
  const slipCap=DRIFT.maxAngle*driftScale;
  const lag=(st.slipAngle||0)-(angle-s.heading);
  const desired=sliding?-turn*slipCap:0;
  const latRate=(sliding?DRIFT.looseGrip:(wasSliding||Math.abs(lag)>.04?DRIFT.recovery:DRIFT.grip))*(1-wet*DRIFT.wetGripLoss)*surf.grip;
  const lateral=FEATURES.drift&&driftScale>0?mix(lag,desired,1-Math.exp(-latRate*dt)):0;
  s.hitFxCooldown=Math.max(0,(s.hitFxCooldown||0)-dt);
  const travel=angle+clamp(lateral,-slipCap,slipCap);
  const subSteps=Math.max(1,Math.ceil(Math.abs(s.velocity)*dt/COLLISION.maxStepDistance));
  const subDt=dt/subSteps,slipOff=travel-angle;
  s.heading=angle;
  let totalHits=0,hitNx=0,hitNz=0;
  for(let si=0;si<subSteps;si++){
   const refX=s.x,refZ=s.z,subTravel=s.heading+slipOff;
   s.x+=Math.sin(subTravel)*s.velocity*subDt;s.z-=Math.cos(subTravel)*s.velocity*subDt;
   const subCol=resolveBikeObstacles(s,s.heading,subTravel,roadHeight(s.x,s.z)+st.height,subDt,refX,refZ);
   if(subCol.hitCount>0){totalHits+=subCol.hitCount;hitNx=subCol.nx;hitNz=subCol.nz;}
  }
  const clear=totalHits===0;
  const vx=s.x-previousX,vz=s.z-previousZ,moved=Math.hypot(vx,vz);
  if((inp.gas||inp.brake)&&totalHits>0&&moved<COLLISION.stuckMoveThreshold*dt){
   s.stuckTime=(s.stuckTime||0)+dt;
   if(s.stuckTime>=COLLISION.stuckTeleportSeconds){
    const free=findNearestFreeSpot(s.x,s.z,s.heading,2,24,2,true)||(!legal(s.x,s.z,s.heading)?findNearestFreeSpot(s.x,s.z,s.heading,2,24,2,false):null);
    if(free){if(s===p1)resetReplay();s.x=free[0];s.z=free[1];}
    else resetToRoad(slot);
    s.stuckTime=0;s.nudgedThisStuck=false;
    if(s===p1){triggerUnstuckFlash();showToast('Unstuck!');}
   }else if(s.stuckTime>=COLLISION.stuckNudgeSeconds&&!s.nudgedThisStuck){
    const free=findNearestFreeSpot(s.x,s.z,s.heading,.8,3.6,.7,true);
    if(free){s.x=free[0];s.z=free[1];}
    else{
     s.x+=hitNx*COLLISION.stuckBackwardNudge-fxH*(COLLISION.stuckBackwardNudge*.5);
     s.z+=hitNz*COLLISION.stuckBackwardNudge-fzH*(COLLISION.stuckBackwardNudge*.5);
    }
    if(inp.gas)s.velocity=-Math.max(COLLISION.minBounceSpeed,2.4);
    s.nudgedThisStuck=true;
   }
  }else if(moved>1.5*dt||(!inp.gas&&!inp.brake)){
   s.stuckTime=Math.max(0,(s.stuckTime||0)-dt*3);
   if(s.stuckTime<.3)s.nudgedThisStuck=false;
  }
  const rawSlip=clear&&driftScale>0&&s.velocity>1&&moved>.00001?Math.atan2(vx*Math.cos(angle)+vz*Math.sin(angle),vx*Math.sin(angle)-vz*Math.cos(angle)):0;
  st.slipAngle=clamp(rawSlip,-slipCap,slipCap);
  st.slide=st.sliding&&slipCap>0?clamp(st.slipAngle/slipCap,-1,1):0;
  if(slot===1)gameState.driftSlip=st.slide;
  else if(st.sliding&&quality.particles){
   st.trailWait=(st.trailWait||0)-dt;
   if(st.trailWait<=0){if(smoke.length)emitTrail(smoke,gameState.smokeCursor++,DRIFT.smokeLife,s);if(marks.length)emitTrail(marks,gameState.markCursor++,FX.skidLife,s);st.trailWait=DRIFT.smokeInterval;}
  }
   groundStuntFor(s,inp,dt,previousX,previousZ);
  if(FEATURES.autoRight){
   const flipLim=radians(WORLD.flipAngleDeg);
   const wp=Math.abs(Math.atan2(Math.sin(st.pitch),Math.cos(st.pitch))),wr=Math.abs(Math.atan2(Math.sin(st.roll),Math.cos(st.roll)));
   if(wp>flipLim||wr>flipLim){
    s.flipTimer=(s.flipTimer||0)+dt;
    if(s.flipTimer>=WORLD.autoRightSeconds){st.pitch=st.roll=st.yaw=0;s.lean=0;s.flipTimer=0;if(s===p1)showToast('Bike righted');}
   }else s.flipTimer=0;
  }
  s.lean=mix(s.lean,riderSeat(s).pose==='seated'?0:-s.steer*clamp(s.velocity/20,-.3,1)*.22,1-Math.exp(-7*dt));
 }
 s.spin-=s.velocity*dt/(vSpec.wheelRadius||.415);
 applySoftBoundary(s,dt,s===p1);
 if(s===p1){
  if(Math.abs(s.velocity)*3.6>=120)unlockAchievement('speed_120');
  if(inStuntPark(s.x,s.z))unlockAchievement('stunt_park');
  advanceTrails(dt);updateExtras(dt);
 }
 if(gameState.gameMode==='race'){
  const depth=finishDepth(s.x,s.z);
  if(!s.stunt.crash&&oldDepth!==depth&&oldDepth*depth<=0&&Math.abs(finishAcross(s.x,s.z))<L.finish.span/2-.7)s.stunt.finish=true;
  if(s.stunt.finish&&!s.stunt.air&&!s.stunt.crash){
   bankTrickFor(s);s.velocity=0;
   if(s===p1&&gameState.elapsed>0&&gameState.elapsed<=ACHIEVEMENTS.speedrunSeconds)unlockAchievement('fast_lane');
   if(isTwoPlayer()){
    if(slot===1&&gameState.p1FinishTime===null)gameState.p1FinishTime=gameState.elapsed;
    if(slot===2&&p2.finishTime===null)p2.finishTime=gameState.elapsed;
    if(!gameState.localWinner)gameState.localWinner=slot;
    if(slot===1){gameState.p1Boosting=false;gameState.driftSlip=0;}else gameState.p2Boosting=false;
   }else if(raceState.connected&&!gameState.raceWinner){
    gameState.raceWinner=player;sendRaceWin(player,gameState.elapsed);dialog('done',player+' '+tr('wins!'));
   }else if(raceAi.active&&!gameState.raceWinner){
    gameState.raceWinner=player;raceAi.active=false;saveFinish();dialog('done',player+' '+tr('wins!'));
   }else{
    dialog('done');
   }
  }
 }
}
function frame(now){
 if(FEATURES.backgroundPause&&document.hidden){requestAnimationFrame(frame);return;}
 try{
  const raw=Math.max(0,(now-gameState.previous)/1000),delta=Math.min(raw,.12);gameState.previous=now;monitorFps(raw);samplePerf(raw);
  pollGamepad();checkPhoneHealth(now);sendPhoneTelemetry(false,now);updateRace(delta,now);updateOnlineRoam(delta,now);
  if(FEATURES.streamedWorld&&gameState.mode==='ride'){
   prepareVehicleCells(playerX(),playerZ());
   if(isTwoPlayer())prepareVehicleCells(p2.x,p2.z);
   if(onlineState.connected)for(const slot of onlineSlots)if(slot.active&&slot.actor.visible)prepareVehicleCells(slot.actor.x,slot.actor.z);
  }
  if(gameState.mode==='ride'){updateEconomy(delta);updateActivities(delta);updateLivingWorld(delta);}
  syncContextPrompt();
  if(FEATURES.saveSystem&&gameState.mode==='ride'&&started&&now-lastSaveAt>=SAVE_CONFIG.intervalSeconds*1000)saveProgress();
  if(gameState.mode==='replay'&&gameState.jumpReplayAutoTimer>0){
   gameState.jumpReplayAutoTimer=Math.max(0,gameState.jumpReplayAutoTimer-raw);
   if(gameState.jumpReplayAutoTimer===0)endReplay();
  }
  const lightingChanged=advanceLight(delta);
  if(gameState.mode==='ride'){
    const split=isTwoPlayer(),inRace=gameState.gameMode==='race',locked=inRace&&gameState.countdown>0;
    if(inRace&&gameState.countdown>-.7)gameState.countdown=locked?Math.max(0,gameState.countdown-raw):gameState.countdown-raw;
    if(locked){gameState.jumpQueued=p2.jumpQueued=false;gameState.accumulator=0;}
    const slowed=Math.min(delta,gameState.slowLeft);
   gameState.slowLeft=Math.max(0,gameState.slowLeft-raw);
    const simDelta=locked?0:delta-slowed*(1-CAMERA.slowScale);
   gameState.accumulator+=simDelta;
   try{
    while(gameState.accumulator>=physicsStep&&gameState.mode==='ride'){step(physicsStep,simDelta>0?raw/simDelta:1);gameState.accumulator-=physicsStep;}
   }catch(stepErr){gameState.accumulator=0;logDebugError('step',stepErr);}
   try{
    if(gameState.mode==='ride')sampleReplay(delta);
    updateEngine();
    if(lightingChanged||FEATURES.npcs||FEATURES.traffic||rainAmount>.01||gameState.walking||isTwoPlayer()||raceState.connected||onlineState.connected||started||keys.size||touchKeys.size||phoneInputActive()||gamepadState.connected){
      if(paintFrame(now,false))updateHud(false);
      if(now>=gameState.nextMap){gameState.nextMap=now+1000/PERFORMANCE.mapHz;updateMinimap(playerX(),playerZ(),playerYaw(),split);}
    }
   }catch(renderErr){logDebugError('render',renderErr);}
  }else{
    gameState.accumulator=0;
    updateEngine();
    if(gameState.mode==='replay'&&gameState.replayPosition<gameState.takeCount-1)paintFrame(now,true);
    else{
     gameState.lastReplayFrame=0;
     if(gameState.worldNeedsPaint||gameState.skyDirty)paintFrame(now,false);
    }
   }
  updateReplayPrompt(now);
 }catch(frameErr){logDebugError('frame',frameErr);}
 requestAnimationFrame(frame);
}
function scheduleFrames(){
 requestAnimationFrame(frame);
}
export {
 cameraState, cfg, dest, driftActive, driftBank, driftMotion, driftPending, freshStuntAt,
 nitroCharge, p1, p2, p2SpeedFov, p2SpeedFraction, pivotY, poseHeightFor, raceAi,
 raceProgress, reset, scheduleFrames, setupDrift, setupFinish, setupPlayerState,
 setupRideState, setupSplitRide, setupStunts, spawn, speedFov, speedFraction, spin, started,
 syncP2Pose, syncRaceGates,
};
