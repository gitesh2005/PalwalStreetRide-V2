import {
 updateAudioMix,
} from './audio.js';
import {
 ACHIEVEMENTS, ECONOMY, EXTRAS, FEATURES, FESTIVAL, JUMPS, LIGHTING, PERSONAL, RACE,
 ROAD_NETWORK, SAVE_CONFIG, SETTINGS, SHOP, STUNT_PARK, VEHICLES, WEATHER, WORLD, settings,
 settingsLoad, settingsSave, tr,
} from './config.js';
import {
 p1,
} from './simulation.js';
import {
 renderAchievementsPanel, renderGaragePanel, showToast,
} from './ui.js';
import {
 worldVehicles,
} from './vehicles.js';
import {
 clamp, coins, fuelStates, poseHeight,
} from './world.js';
import { gameState } from './state.js';

let
 lastSaveAt, garageData, achievementsUnlocked;

function readRecord(){
 if(!FEATURES.bestTime&&!FEATURES.ghost)return;
 try{
  const r=settingsLoad(RACE.storageKey,null);
  if(r&&Number.isFinite(r.time)&&r.time>0){
   const valid=Array.isArray(r.samples)&&r.samples.length<=EXTRAS.maxSamples&&r.samples.every((a,i)=>Array.isArray(a)&&a.length===7&&a.every(Number.isFinite)&&(!i||a[0]>=r.samples[i-1][0]));
   gameState.record={time:r.time,samples:valid?r.samples:[]};
  }
 }catch{}
}
function stamp(){return [gameState.elapsed,gameState.posX,poseHeight()+.065,gameState.posZ,-gameState.heading-gameState.stunt.yaw,gameState.stunt.pitch,gameState.lean+gameState.stunt.roll];}
function saveFinish(){
 if(gameState.gameMode!=='race'||(!FEATURES.bestTime&&!FEATURES.ghost)||(gameState.record&&gameState.record.time<=gameState.elapsed))return;
 if(FEATURES.ghost&&gameState.runSamples.length<EXTRAS.maxSamples)gameState.runSamples.push(stamp());
 gameState.record={time:gameState.elapsed,samples:FEATURES.ghost&&gameState.runSamples.length<EXTRAS.maxSamples?gameState.runSamples:[]};
 try{localStorage.setItem(RACE.storageKey,JSON.stringify(gameState.record));}catch{
  settingsSave(RACE.storageKey,{...gameState.record,samples:[]});
 }
}
function formatTime(t){const cs=Math.round(t*100);return Math.floor(cs/6000)+':'+((cs%6000)/100).toFixed(2).padStart(5,'0');}
const progressState={
 collectibles:new Set(),
 jumps:new Set(),
 vehiclesTried:new Set(['motorcycle']),
 landmarks:new Set()
};
function setupProgress(){
 lastSaveAt=0;
 gameState.jumpReplayAutoTimer=0;
}
function completionStats(){
 const cCount=progressState.collectibles.size,cMax=coins.length||30;
 const jCount=progressState.jumps.size,jMax=JUMPS.length;
 const vCount=progressState.vehiclesTried.size,vMax=Object.keys(VEHICLES.types).length;
 const lCount=progressState.landmarks.size,lMax=SAVE_CONFIG.landmarks.length;
 const total=Math.max(1,cMax+jMax+vMax+lMax);
 const done=cCount+jCount+vCount+lCount;
 return {pct:Math.round(100*done/total),done,total,cCount,cMax,jCount,jMax,vCount,vMax,lCount,lMax};
}
function validateSaveData(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 if(raw.v!==SAVE_CONFIG.version)return null;
 if(!Array.isArray(raw.pos)||raw.pos.length!==3||!raw.pos.every(n=>typeof n==='number'&&Number.isFinite(n)))return null;
 const [px,pz,ph]=raw.pos;
 if(Math.hypot(px-WORLD.center[0],pz-WORLD.center[1])>WORLD.radius+40)return null;
 const veh=typeof raw.vehicle==='string'&&VEHICLES.types[raw.vehicle]?raw.vehicle:'motorcycle';
 const coinsNum=Math.max(0,Math.floor(Number(raw.coins)||0));
 const unlocked=Array.isArray(raw.unlocked)?raw.unlocked.filter(x=>typeof x==='string').slice(0,120):[];
 const collectibles=Array.isArray(raw.collectibles)?raw.collectibles.filter(n=>Number.isInteger(n)&&n>=0&&n<(coins.length||30)):[];
 const jumpIds=new Set(JUMPS.map(j=>j.id));
 const jumps=Array.isArray(raw.jumps)?raw.jumps.filter(id=>typeof id==='string'&&jumpIds.has(id)):[];
 const vehIds=new Set(Object.keys(VEHICLES.types));
 const vehiclesTried=Array.isArray(raw.vehiclesTried)?raw.vehiclesTried.filter(id=>typeof id==='string'&&vehIds.has(id)):['motorcycle'];
 const lmIds=new Set(SAVE_CONFIG.landmarks.map(l=>l.id));
 const landmarks=Array.isArray(raw.landmarks)?raw.landmarks.filter(id=>typeof id==='string'&&lmIds.has(id)):[];
 return {
  v:SAVE_CONFIG.version,pos:[px,pz,ph],vehicle:veh,
  fuel:Number.isFinite(Number(raw.fuel))?clamp(Number(raw.fuel),0,100):100,
  vehicleId:typeof raw.vehicleId==='string'?raw.vehicleId:null,
  fuelLevels:validateVehicleFuel(raw.fuelLevels),fuelFree:raw.fuelFree,
  vehicleColor:typeof raw.vehicleColor==='string'&&/^#[0-9a-f]{6}$/i.test(raw.vehicleColor)?raw.vehicleColor:null,
  coins:coinsNum,unlocked,selected:(raw.selected&&typeof raw.selected==='object'&&!Array.isArray(raw.selected))?raw.selected:null,
  collectibles,jumps,vehiclesTried:vehiclesTried.length?vehiclesTried:['motorcycle'],landmarks,
  bestScore:Math.max(0,Math.floor(Number(raw.bestScore)||0)),
  parkBest:Math.max(0,Math.floor(Number(raw.parkBest)||0)),
  dayIndex:Number.isInteger(raw.dayIndex)&&raw.dayIndex>=0&&raw.dayIndex<LIGHTING.presets.length?raw.dayIndex:0,
  weatherIndex:Number.isInteger(raw.weatherIndex)&&raw.weatherIndex>=0&&raw.weatherIndex<WEATHER.modes.length?raw.weatherIndex:0,
  festivalIndex:Number.isInteger(raw.festivalIndex)&&raw.festivalIndex>=0&&raw.festivalIndex<FESTIVAL.modes.length?raw.festivalIndex:0
 };
}
function loadSavedProgress(){
 if(!FEATURES.saveSystem)return null;
 try{
  const rawStr=localStorage.getItem(SAVE_CONFIG.key);
  if(!rawStr)return null;
  const raw=JSON.parse(rawStr);
  const validated=validateSaveData(raw);
  if(!validated){localStorage.removeItem(SAVE_CONFIG.key);return null;}
  const keys=Object.keys(raw);
  if(keys.some(key=>!Object.prototype.hasOwnProperty.call(validated,key))){
   settingsSave(SAVE_CONFIG.key,Object.fromEntries(keys.filter(key=>Object.prototype.hasOwnProperty.call(validated,key)).map(key=>[key,raw[key]])));
  }
  return validated;
 }catch{try{localStorage.removeItem(SAVE_CONFIG.key);}catch{}return null;}
}
function saveProgress(){
 if(!FEATURES.saveSystem||gameState.mode==='setup'||!Number.isFinite(gameState.posX)||!Number.isFinite(gameState.posZ))return;
 try{
  const payload={
   v:SAVE_CONFIG.version,
   pos:[Number(gameState.posX.toFixed(2)),Number(gameState.posZ.toFixed(2)),Number(gameState.heading.toFixed(4))],
   vehicle:p1.vehicleType||'motorcycle',
   fuel:Math.round(p1.activeVehicle?.fuel??100),
   vehicleId:p1.activeVehicle?.vehicleId||null,fuelLevels:snapshotVehicleFuel(),
   fuelFree:[fuelStates[1].freeUsed,fuelStates[2].freeUsed],
   vehicleColor:p1.activeVehicle?.baseColor||PERSONAL.bike,
   coins:garageData?.coins||0,
   unlocked:garageData?.unlocked||[],
   selected:garageData?.selected||{},
   collectibles:[...progressState.collectibles],
   jumps:[...progressState.jumps],
   vehiclesTried:[...progressState.vehiclesTried],
   landmarks:[...progressState.landmarks],
   bestScore:gameState.stunt?.best||0,
   parkBest:gameState.parkBestCombo||0,
   dayIndex: gameState.dayIndex,weatherIndex: gameState.weatherIndex,festivalIndex: gameState.festivalIndex
  };
  localStorage.setItem(SAVE_CONFIG.key,JSON.stringify(payload));
  lastSaveAt=performance.now();
 }catch{}
}
function clearSavedProgress(){
 progressState.collectibles.clear();progressState.jumps.clear();
 progressState.vehiclesTried.clear();progressState.vehiclesTried.add('motorcycle');
 progressState.landmarks.clear();
 try{localStorage.removeItem(SAVE_CONFIG.key);}catch{}
}
function snapshotVehicleFuel(){
 const levels={};
 for(const v of worldVehicles)levels[v.vehicleId]={fuel:v.fuel,deliveryAt:v.deliveryAt||0};
 return levels;
}
function validateVehicleFuel(raw){
 const levels={};
 if(raw&&typeof raw==='object')for(const v of worldVehicles){
  const data=raw[v.vehicleId];
  if(!data||!Number.isFinite(data.fuel))continue;
  levels[v.vehicleId]={fuel:clamp(data.fuel,0,100),deliveryAt:Number.isFinite(data.deliveryAt)?clamp(data.deliveryAt,0,Date.now()+ECONOMY.delivery.seconds*1000):0};
 }
 return levels;
}
function restoreVehicleFuel(levels,free){
 for(const v of worldVehicles){
  const data=levels?.[v.vehicleId];
  v.fuel=v.vehicleType==='bicycle'?100:data?.fuel??100;
  v.deliveryAt=v.vehicleType==='bicycle'?0:data?.deliveryAt||0;
 }
 for(let slot=1;slot<=2;slot++){
  const state=fuelStates[slot];
  state.freeUsed=free?.[slot-1]===true;
  state.held=state.phone=false;state.work=0;state.target=state.pump=null;state.panel.hidden=true;
 }
}
const garageDefaults={coins:0,unlocked:['col_red','stk_none','hlm_cream','exh_stock'],selected:{bike:'Commuter',colour:'col_red',sticker:'stk_none',helmet:'hlm_cream',exhaust:'exh_stock'}};
function loadGarage(){
 garageData=(()=>{
  try{
   const raw=JSON.parse(localStorage.getItem(SHOP.storageKey)||'null');
   if(raw&&typeof raw==='object'){
    return {
     coins:Math.max(0,Math.floor(Number(raw.coins)||0)),
     unlocked:Array.isArray(raw.unlocked)?[...new Set([...garageDefaults.unlocked,...raw.unlocked])]:garageDefaults.unlocked.slice(),
     selected:{...garageDefaults.selected,...(raw.selected||{})}
    };
   }
  }catch{}
  return {coins:0,unlocked:garageDefaults.unlocked.slice(),selected:{...garageDefaults.selected}};
 })();
}
function saveGarage(){try{localStorage.setItem(SHOP.storageKey,JSON.stringify(garageData));}catch{}}
function addCoins(n){garageData.coins=Math.max(0,garageData.coins+n);saveGarage();if(gameState.mode==='garage')renderGaragePanel();}
function loadAchievements(){
 gameState.wheelieHoldSec=0;
 gameState.parkBestCombo=(()=>{try{return Math.max(0,Math.floor(Number(localStorage.getItem(STUNT_PARK.storageKey))||0));}catch{return 0;}})();
 achievementsUnlocked=(()=>{
  try{
   const arr=JSON.parse(localStorage.getItem(ACHIEVEMENTS.storageKey)||'[]');
   return new Set(Array.isArray(arr)?arr:[]);
  }catch{return new Set();}
 })();
}
function inStuntPark(x,z){
 const {at,radius}=ROAD_NETWORK.stuntPark,dx=x-at[0],dz=z-at[1];
 return FEATURES.stuntPark&&((x>STUNT_PARK.minX&&x<STUNT_PARK.maxX&&z>=STUNT_PARK.minZ&&z<=STUNT_PARK.maxZ)||dx*dx+dz*dz<radius*radius);
}
function saveAchievements(){try{localStorage.setItem(ACHIEVEMENTS.storageKey,JSON.stringify([...achievementsUnlocked]));}catch{}}
function unlockAchievement(id){
 if(!FEATURES.achievements||achievementsUnlocked.has(id))return;
 const item=ACHIEVEMENTS.list.find(a=>a.id===id);if(!item)return;
 achievementsUnlocked.add(id);saveAchievements();
 showToast(tr('Badge: {0}',tr(item.title)),2.6,'success');
 if(gameState.mode==='badges')renderAchievementsPanel();
}
function storeSettings(){
 settingsSave(SETTINGS.key,settings);
 updateAudioMix();
}
export {
 achievementsUnlocked, addCoins, clearSavedProgress, completionStats, formatTime, garageData,
 garageDefaults, inStuntPark, lastSaveAt, loadAchievements, loadGarage, loadSavedProgress,
 progressState, readRecord, restoreVehicleFuel, saveAchievements, saveFinish, saveGarage,
 saveProgress, setupProgress, snapshotVehicleFuel, stamp, storeSettings, unlockAchievement,
};
