import {
 prepareSamples, soundHorn, syncBikeSound, toggleRadioPanel, unlockEngine, updateEngine,
} from './audio.js';
import {
 ACHIEVEMENTS, ACTIVITIES, BIKES, BIKE_MODS, COLONY, EASTER_EGGS, ECONOMY, FEATURES, JUMPS,
 PERSONAL, PHONE_CONTROLLER, PHONE_UI, QUALITY, RACE, ROAD_NETWORK, SCORE_CARD, SETTINGS, SHOP,
 STUNT_PARK, TEXT, TOUCH, TUTORIAL, VEHICLES, WALK, WORLD, settings, settingsLoad,
 settingsSave, tr,
} from './config.js';
import {
 clearInput,
} from './input.js';
import {
 closeOnlinePanel, closePhonePanel, closeRacePanel, isTwoPlayer, onlineSlots, opponentActor,
 phoneSlots, raceColor, raceNames, raceState, showPhonePanel, showRacePanel,
 syncRaceNameEditor, syncSplitHud, updatePhoneHud,
} from './multiplayer.js';
import {
 applyQualityPreset,
} from './perf.js';
import {
 resize,
} from './render.js';
import {
 dismissReplayPrompt, replaySlot, saveClip, startClipRecording, stopClipSlot,
} from './replay.js';
import {
 playerX, playerYaw, playerZ, walkStick, walkerPlayer,
} from './rider.js';
import {
 achievementsUnlocked, clearSavedProgress, completionStats, formatTime, garageData,
 inStuntPark, loadSavedProgress, progressState, saveFinish, saveGarage, storeSettings,
} from './save.js';
import {
 cameraState, dest, driftBank, driftPending, nitroCharge, p1, p2, raceAi, raceProgress, reset,
 spawn, syncRaceGates,
} from './simulation.js';
import {
 applyGarageLoadout, nearestParkedVehicle, paintParts, toggleWalk,
} from './vehicles.js';
import {
 OPEN_WORLD, TAU, activeActivity, activityTargetRing, bike, byId, clamp, closeStationShop,
 coins, cycleFestival, cycleView, cycleWeather, enterPhoto, exitPhoto, fuelKeyDown, fuelPumps, fuelStates,
 junctionPatches, networkRoads, secretFound, sky, updateAmbientLabels, updateViewLabel, worldStations,
} from './world.js';
import { gameState } from './state.js';
import { phonePointer } from './phone.js';
import { isPhoneLayout, updatePhoneHudLayout, updatePhoneLayout } from './phone-ui.js';
import { calibrateTilt, canTilt, canVibrate, syncTouchSettings } from './touch.js';
import { notify, refreshNotifications } from './notifications.js';
import { syncTeleportControl } from './teleport.js';
import { syncGlitchControl } from './glitch-reporter.js';

let
 mini, mapPaths, mapPatches, mapBuildings, waypointUI, settingsReturn, settingsFocus;

const debugEntries=[];
let lastDebugKey='',debugHiddenOnClear=true;
function renderDebugBox(){
 const el=byId('debugLog');if(!el)return;
 el.textContent=debugEntries.length?debugEntries.map(e=>e.text+(e.count>1?' (x'+e.count+')':'')).join('\n'):'No errors logged.';
}
function logDebugError(source,err){
 const msg=err&&err.message?err.message:String(err);
 const key=source+': '+msg;
 const ts=new Date().toTimeString().slice(0,8);
 if(debugEntries.length&&lastDebugKey===key){
  debugEntries[debugEntries.length-1].count++;
 }else{
  lastDebugKey=key;
  debugEntries.push({text:`[${ts}] ${key}`,count:1});
  if(debugEntries.length>25)debugEntries.shift();
 }
 console.error('[Debug]',source,err);
 if(!byId('debugBox').hidden)renderDebugBox();
}
function toggleDebugBox(){
 const box=byId('debugBox');if(!box)return;
 renderDebugBox();box.hidden=!box.hidden;
}
function setupDebugPanel(){
 {const clr=byId('debugClear');if(clr)clr.onclick=()=>{debugEntries.length=0;lastDebugKey='';renderDebugBox();};}
}
let toastTimer=null;
function showToast(msg,sec=2.2,kind='info',id=msg){
 if(FEATURES.notifications){notify(id,tr(msg),kind);return;}
 const el=byId('hudToast');if(!el)return;
 el.textContent=tr(msg);el.hidden=false;
 if(toastTimer)clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>{el.hidden=true;},sec*1000);
}
function showHelp(){
 if(!['ride','pause','help'].includes(gameState.mode))return;
 if(gameState.mode==='help'){closeHelp();return;}
 gameState.helpReturn=gameState.mode;dialog('help');byId('title').textContent='Controls';byId('helpText').hidden=false;byId('garageBtn').hidden=true;byId('badgesBtn').hidden=true;byId('connectPhone').hidden=true;byId('onlineRoamBtn').hidden=true;byId('onlinePanel').hidden=true;byId('time').textContent='';byId('action').textContent='Back';
}
function closeHelp(){
 byId('helpText').hidden=true;if(gameState.helpReturn==='pause')dialog('pause');else resume();
}
function setupRideControls(){
 const raceMenu=byId('raceMenu');
 document.addEventListener('click',event=>{if(raceMenu.open&&!raceMenu.contains(event.target))raceMenu.open=false;});
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!raceMenu.open||!raceMenu.contains(document.activeElement))return;
  event.preventDefault();event.stopPropagation();raceMenu.open=false;raceMenu.firstElementChild.focus();
 },true);
 byId('viewMode').hidden=!FEATURES.cameraModes;
 byId('photoButton').hidden=!FEATURES.photoMode;
 byId('radioBtn').hidden=!FEATURES.radio;
 byId('weatherBtn').hidden=!FEATURES.weather;
 byId('festivalBtn').hidden=!FEATURES.festival;
 byId('clipBtn').hidden=!FEATURES.clipRecording;
 byId('touchHorn').hidden=!FEATURES.horn;
 byId('touchWalk').hidden=!FEATURES.walkMode;
 byId('viewMode').onclick=cycleView;
 byId('photoButton').onclick=enterPhoto;
 byId('exitPhoto').onclick=exitPhoto;
 byId('radioBtn').onclick=toggleRadioPanel;
 byId('helpButton').onclick=showHelp;
 byId('restart').onclick=setupRide;
 byId('connectPhone').onclick=showPhonePanel;
 byId('raceBtn').onclick=showRacePanel;
 byId('weatherBtn').onclick=cycleWeather;
 byId('festivalBtn').onclick=cycleFestival;
 byId('clipBtn').onclick=()=>saveClip();
 byId('touchHorn').addEventListener('pointerdown',e=>{e.preventDefault();soundHorn();});
 const walkButton=byId('touchWalk');
 let fuelPointer=-1;
 walkButton.addEventListener('pointerdown',e=>{
  e.preventDefault();
  if(gameState.mode!=='ride'||fuelPointer>=0)return;
  if(fuelKeyDown(e,'KeyE')){fuelPointer=e.pointerId;walkButton.setPointerCapture(e.pointerId);}
  else toggleWalk();
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])walkButton.addEventListener(type,e=>{
  if(e.pointerId===fuelPointer){fuelPointer=-1;fuelStates[1].held=false;}
 });
 {
  const stick=byId('walkStick'),knob=byId('walkKnob');
  function updateStick(e){
   const rect=stick.getBoundingClientRect();
   const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2,maxR=rect.width*.38;
   let dx=e.clientX-cx,dy=e.clientY-cy;
   const dist=Math.hypot(dx,dy);if(dist>maxR){dx*=maxR/dist;dy*=maxR/dist;}
   walkStick.x=dx/maxR;walkStick.y=dy/maxR;
   knob.style.transform=`translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }
  stick.addEventListener('pointerdown',e=>{e.preventDefault();if(gameState.mode!=='ride'||!gameState.walking)return;stick.setPointerCapture(e.pointerId);walkStick.active=true;walkStick.pointerId=e.pointerId;updateStick(e);});
  stick.addEventListener('pointermove',e=>{if(!walkStick.active||e.pointerId!==walkStick.pointerId)return;updateStick(e);});
  const endStick=e=>{if(!walkStick.active||e.pointerId!==walkStick.pointerId)return;walkStick.active=false;walkStick.x=walkStick.y=0;walkStick.pointerId=null;knob.style.transform='translate(-50%,-50%)';};
  for(const t of ['pointerup','pointercancel','lostpointercapture'])stick.addEventListener(t,endStick);
 }
}
let player=PERSONAL.name;
function setupRideOptions(){
 for(const p of bike)p.paintSlot=p.paintSlot||paintParts.get(p.color);
 for(const [id,value] of Object.entries({riderName:PERSONAL.name,paint:PERSONAL.bike,helmet:PERSONAL.helmet,shirt:PERSONAL.shirt}))byId(id).value=value;
 for(const name of Object.keys(BIKES)){const option=document.createElement('option');option.textContent=option.value=name;byId('bikeType').appendChild(option);}
 byId('qualitySelect').add(new Option(tr('Auto'),''));
 for(const name of Object.keys(QUALITY.presets)){if(name===QUALITY.phonePreset&&!FEATURES.phoneQuality)continue;const option=document.createElement('option');option.textContent=option.value=name;byId('qualitySelect').appendChild(option);}
 byId('qualitySelect').value=QUALITY.presets[settings.quality]?settings.quality:'';
 byId('qualitySelect').onchange=()=>{
  settings.quality=byId('qualitySelect').value;storeSettings();applyQualityPreset(settings.quality);resize();
 };
 byId('bikeChoice').hidden=!FEATURES.bikeSelection;
}
function renderAchievementsPanel(){
 byId('badgeCount').textContent=achievementsUnlocked.size+' / '+ACHIEVEMENTS.list.length;
 const grid=byId('badgeGrid');grid.innerHTML='';
 for(const a of ACHIEVEMENTS.list){
  const got=achievementsUnlocked.has(a.id);
  const card=document.createElement('div');card.className='shop-item badge-item '+(got?'unlocked':'locked');
  const top=document.createElement('div');top.className='item-top';
  const title=document.createElement('span');title.textContent=a.title;
  const pill=document.createElement('span');pill.className='badge-pill';pill.textContent=got?'UNLOCKED':'LOCKED';
  top.appendChild(title);top.appendChild(pill);
  const desc=document.createElement('span');desc.style.fontSize='11px';desc.style.color='#cfe2d9';desc.textContent=a.desc;
  card.appendChild(top);card.appendChild(desc);
  grid.appendChild(card);
 }
}
let badgesReturn='setup';
function showAchievementsPanel(){
 if(!FEATURES.achievements||!['setup','pause'].includes(gameState.mode))return;
 badgesReturn=gameState.mode;gameState.mode='badges';syncRaceNameEditor();byId('pauseSettings').hidden=true;byId('pauseRadio').hidden=true;clearInput();updateEngine();
 byId('setup').hidden=true;byId('helpText').hidden=true;byId('garagePanel').hidden=true;byId('phonePanel').hidden=true;byId('racePanel').hidden=true;byId('onlinePanel').hidden=true;
 byId('restart').hidden=true;byId('garageBtn').hidden=true;byId('badgesBtn').hidden=true;byId('connectPhone').hidden=true;byId('raceBtn').hidden=true;byId('onlineRoamBtn').hidden=true;byId('rematchBtn').hidden=true;
 byId('achievementsPanel').hidden=false;byId('overlay').hidden=false;byId('pause').disabled=true;
 byId('title').textContent='Achievements';byId('time').textContent='';byId('action').textContent='Back';
 renderAchievementsPanel();
}
function closeAchievementsPanel(){
 byId('achievementsPanel').hidden=true;
 if(badgesReturn==='setup')setupRide();else if(badgesReturn==='pause')dialog('pause');else resume();
}
function setupGarageAndAchievements(){
 byId('badgesBtn').onclick=showAchievementsPanel;
 byId('garageBtn').onclick=showGaragePanel;
 applySelectedBike(garageData.selected.bike||'Commuter');
 applyGarageLoadout(true);
}
let garageTab='colours',garageReturn='setup';
function showGaragePanel(){
 if(!FEATURES.garage||!['setup','pause'].includes(gameState.mode))return;
 garageReturn=gameState.mode;gameState.mode='garage';syncRaceNameEditor();byId('pauseSettings').hidden=true;byId('pauseRadio').hidden=true;clearInput();updateEngine();
 byId('setup').hidden=true;byId('helpText').hidden=true;byId('achievementsPanel').hidden=true;byId('phonePanel').hidden=true;byId('racePanel').hidden=true;byId('onlinePanel').hidden=true;
 byId('restart').hidden=true;byId('garageBtn').hidden=true;byId('badgesBtn').hidden=true;byId('connectPhone').hidden=true;byId('raceBtn').hidden=true;byId('onlineRoamBtn').hidden=true;byId('rematchBtn').hidden=true;
 byId('garagePanel').hidden=false;byId('overlay').hidden=false;byId('pause').disabled=true;
 byId('title').textContent='Garage';byId('time').textContent='';byId('action').textContent='Back';
 renderGaragePanel();
}
function closeGaragePanel(){
 byId('garagePanel').hidden=true;
 if(garageReturn==='setup')setupRide();else if(garageReturn==='pause')dialog('pause');else resume();
}
function applySelectedBike(name){
 const nextName=BIKES[name]?name:'Commuter';
 if(FEATURES.bikeSelection&&byId('bikeType'))byId('bikeType').value=nextName;
 gameState.selectedBike=BIKES[nextName];
 for(const p of bike){
  if(p.variant){p.visible=BIKES[p.variant]===gameState.selectedBike;if(p.mesh)p.mesh.visible=p.visible;}
  if(p.baseW===undefined){p.baseW=p.w;p.baseD=p.d;}
  if(p.paintSlot==='paint')p.w=p.baseW*gameState.selectedBike.tankWidth;
  if(p.color==='#252e2b')p.d=p.baseD*gameState.selectedBike.seatLength;
  if(p.mesh)p.mesh.scale.set(p.w,p.h,p.d);
 }
}
function renderGaragePanel(){
 byId('garageCoins').textContent=String(garageData.coins);
 const cats=[['bikes','Bikes'],['colours','Colours'],['stickers','Stickers'],['helmets','Helmets'],['exhausts','Exhausts']];
 const tabsEl=byId('shopTabs');tabsEl.innerHTML='';
 for(const [key,label] of cats){
  const b=document.createElement('button');b.type='button';b.textContent=label;
  if(garageTab===key)b.classList.add('active');
  b.onclick=()=>{garageTab=key;renderGaragePanel();};
  tabsEl.appendChild(b);
 }
 const grid=byId('shopGrid');grid.innerHTML='';
 if(garageTab==='bikes'){
  const curBike=(byId('bikeType')&&byId('bikeType').value)||garageData.selected.bike||'Commuter';
  for(const [name,prof] of Object.entries(BIKES)){
   const equipped=curBike===name;
   const card=document.createElement('div');card.className='shop-item'+(equipped?' selected':'');
   const top=document.createElement('div');top.className='item-top';
   const lbl=document.createElement('span');lbl.textContent=name;top.appendChild(lbl);
   const stat=document.createElement('span');stat.style.fontSize='10px';stat.style.color='#cfe2d9';
   stat.textContent=tr('Speed')+' '+Math.round(prof.speed*100)+'%';top.appendChild(stat);
   card.appendChild(top);
   const btn=document.createElement('button');btn.type='button';
   if(equipped){btn.textContent='Selected';btn.className='eq';btn.disabled=true;}
   else{btn.textContent='Select';btn.onclick=()=>{garageData.selected.bike=name;saveGarage();applySelectedBike(name);applyGarageLoadout(true);renderGaragePanel();gameState.renderWorld();};}
   card.appendChild(btn);grid.appendChild(card);
  }
  return;
 }
 const selKey={colours:'colour',stickers:'sticker',helmets:'helmet',exhausts:'exhaust'}[garageTab];
 for(const item of SHOP[garageTab]){
  if(item===EASTER_EGGS.item&&!secretFound)continue;
  const unlocked=garageData.unlocked.includes(item.id)||item.price===0;
  const equipped=garageData.selected[selKey]===item.id;
  const card=document.createElement('div');card.className='shop-item'+(equipped?' selected':'');
  const top=document.createElement('div');top.className='item-top';
  const name=document.createElement('span');name.textContent=item.name;
  top.appendChild(name);
  const swatchCol=item.value||item.color||item.helmet;
  if(swatchCol){const sw=document.createElement('span');sw.className='swatch';sw.style.background=swatchCol;top.appendChild(sw);}
  card.appendChild(top);
  const btn=document.createElement('button');btn.type='button';
  if(equipped){btn.textContent='Selected';btn.className='eq';btn.disabled=true;}
  else if(unlocked){btn.textContent='Equip';btn.onclick=()=>{garageData.selected[selKey]=item.id;saveGarage();applyGarageLoadout(true);renderGaragePanel();gameState.renderWorld();};}
  else{
   btn.textContent=item.price+' '+tr('Coins');btn.className='buy';
   btn.disabled=garageData.coins<item.price;
   btn.onclick=()=>{
    if(garageData.coins<item.price)return;
    garageData.coins-=item.price;garageData.unlocked.push(item.id);garageData.selected[selKey]=item.id;
    saveGarage();applyGarageLoadout(true);renderGaragePanel();gameState.renderWorld();showToast(tr('Unlocked {0}!',tr(item.name)));
   };
  }
  card.appendChild(btn);grid.appendChild(card);
 }
}
let pendingLoadedSave=null;
function setupRide(){
 byId('action').hidden=false;
 byId('startRaceBtn').hidden=!FEATURES.race;
 byId('shareScore').hidden=true;
 byId('pauseSettings').hidden=true;byId('pauseRadio').hidden=!FEATURES.radio;byId('tutorialTip').hidden=true;
 byId('restart').hidden=true;byId('helpText').hidden=true;byId('garagePanel').hidden=true;byId('achievementsPanel').hidden=true;byId('phonePanel').hidden=true;byId('racePanel').hidden=true;byId('onlinePanel').hidden=true;if(byId('stationShopPanel'))byId('stationShopPanel').hidden=true;byId('rematchBtn').hidden=true;
 gameState.mode='setup';syncRaceNameEditor();byId('raceStandings').hidden=true;clearInput();updateEngine();byId('setup').hidden=false;byId('colours').hidden=!FEATURES.personalisation;
 byId('garageBtn').hidden=!FEATURES.garage;byId('badgesBtn').hidden=!FEATURES.achievements;
 byId('connectPhone').hidden=!(FEATURES.phoneController&&PHONE_CONTROLLER.enabled);
 byId('raceBtn').hidden=!FEATURES.race;
 byId('onlineRoamBtn').hidden=!FEATURES.onlineFreeRoam;
 pendingLoadedSave=loadSavedProgress();
 const hasSave=Boolean(pendingLoadedSave);
 if(hasSave){
  const st=byId('progressStats');
  const cs=completionStats();
  if(st){
   const jDone=pendingLoadedSave.jumps.length,cDone=pendingLoadedSave.collectibles.length,vDone=pendingLoadedSave.vehiclesTried.length,lDone=pendingLoadedSave.landmarks.length;
   const tot=Math.max(1,cs.total),pct=Math.round(100*(jDone+cDone+vDone+lDone)/tot);
   st.hidden=false;st.textContent=tr('Saved game')+' · '+pct+'% · '+tr('Jumps')+' '+jDone+'/'+JUMPS.length+' · '+tr('Coins')+' '+cDone+'/'+coins.length;
  }
 }else if(byId('progressStats'))byId('progressStats').hidden=true;
 byId('newGameBtn').hidden=!hasSave||!FEATURES.saveSystem;
 byId('overlay').hidden=false;byId('pause').disabled=true;byId('title').textContent='Palwal Street Ride';byId('time').textContent='';
 byId('action').textContent=hasSave?'Continue':'Start ride';
}
function setupStartAndPause(){
 byId('newGameBtn').onclick=()=>{clearSavedProgress();pendingLoadedSave=null;startRide('freeRoam',false);};
 byId('raceModeBtn').onclick=startRaceMode;
 byId('startRaceBtn').onclick=()=>startRide('race');
 byId('setup').onsubmit=e=>{e.preventDefault();startRide();};
}
function startRide(targetGameMode='freeRoam',useLoadedSave=(targetGameMode==='freeRoam'&&pendingLoadedSave)){
 const saveToUse=useLoadedSave||null;
 pendingLoadedSave=null;
 if(byId('progressStats'))byId('progressStats').hidden=true;
 byId('newGameBtn').hidden=true;
 applyQualityPreset(byId('qualitySelect').value);
 applySelectedBike(FEATURES.bikeSelection?byId('bikeType').value:'Commuter');
 garageData.selected.bike=byId('bikeType').value||'Commuter';
 saveGarage();
 if(FEATURES.personalisation){
  player=byId('riderName').value.trim()||PERSONAL.name;
  for(const p of bike)if(p.paintSlot&&byId(p.paintSlot)){p.color=byId(p.paintSlot).value;if(p.mesh)p.mesh.material.color.set(p.color);}
  for(const p of walkerPlayer.parts)if(p.paintSlot&&byId(p.paintSlot)){p.color=byId(p.paintSlot).value;if(p.actorMesh)p.actorMesh.material.color.set(p.color);}
 }
 applyGarageLoadout(false);
 byId('setup').hidden=true;byId('garagePanel').hidden=true;byId('achievementsPanel').hidden=true;byId('phonePanel').hidden=true;byId('racePanel').hidden=true;byId('onlinePanel').hidden=true;if(byId('stationShopPanel'))byId('stationShopPanel').hidden=true;byId('startRaceBtn').hidden=true;
 gameState.raceWinner=null;unlockEngine();reset(targetGameMode,saveToUse);startClipRecording();gameState.renderWorld();
 if(FEATURES.tutorial&&(tutorialRequested||!settingsLoad(SETTINGS.tutorialKey,false))){tutorialIndex=FEATURES.howToPlay?-2:0;tutorialRequested=false;renderTutorial();}
}
function startRaceMode(){
 if(!FEATURES.race)return;
 if(gameState.mode==='setup'||gameState.mode==='pause'||gameState.mode==='done'){startRide('race');return;}
 if(gameState.mode!=='ride')return;
 if(gameState.gameMode==='race'){endRaceMode();return;}
 gameState.raceWinner=null;reset('race');gameState.renderWorld();showToast('Race: A to B!');
}
function endRaceMode(){
 gameState.gameMode='freeRoam';raceAi.active=false;
 if(opponentActor&&!raceState.connected)opponentActor.visible=false;
 gameState.countdown=0;gameState.p1FinishTime=null;p2.finishTime=null;gameState.localWinner=null;
 syncRaceGates();syncSplitHud();updateHud();
}
let scoreCardFile=null;
function makeScoreCard(){
 const canvas=document.createElement('canvas'),c=canvas.getContext('2d');
 const {width,height,photoHeight,margin,ink,paper,accent}=SCORE_CARD;
 canvas.width=width;canvas.height=height;
 const view=byId('view')||byId('fallback');
 gameState.renderWorld();
 c.fillStyle=paper;c.fillRect(0,0,width,height);
 const sourceHeight=Math.min(view.height,view.width*photoHeight/width);
 const sourceWidth=Math.min(view.width,view.height*width/photoHeight);
 c.drawImage(sky,(sky.width-sourceWidth*sky.width/view.width)/2,(sky.height-sourceHeight*sky.height/view.height)/2,
  sourceWidth*sky.width/view.width,sourceHeight*sky.height/view.height,0,0,width,photoHeight);
 c.drawImage(view,(view.width-sourceWidth)/2,(view.height-sourceHeight)/2,sourceWidth,sourceHeight,0,0,width,photoHeight);
 c.fillStyle=accent;c.fillRect(0,photoHeight,width,5);
 const font='"Nirmala UI", Mangal, "Noto Sans Devanagari", system-ui, sans-serif';
 c.fillStyle=accent;c.font='700 25px '+font;c.fillText(tr('Palwal Street Ride'),margin,photoHeight+45);
 c.fillStyle=ink;c.font='800 49px '+font;
 const playerTwo=gameState.localWinner===2;
 c.fillText(gameState.localWinner?raceNames[gameState.localWinner]:player,margin,photoHeight+115,width-2*margin);
 const raceTime=playerTwo?p2.finishTime:(gameState.localWinner?gameState.p1FinishTime:gameState.elapsed);
 const metrics=[
  ['Time',raceTime===null?'—':formatTime(raceTime)],['Best time',gameState.record?formatTime(gameState.record.time):'—'],
  ['Trick score',playerTwo?p2.stunt.total:gameState.stunt.total],['Coins',playerTwo?p2.coins:gameState.pickups]
 ];
 const col=(width-2*margin)/metrics.length;
 for(let i=0;i<metrics.length;i++){
  const [label,value]=metrics[i],x=margin+i*col;
  c.fillStyle=accent;c.font='700 21px '+font;c.fillText(tr(label),x,photoHeight+205,col-12);
  c.fillStyle=ink;c.font='800 38px '+font;c.fillText(String(value),x,photoHeight+258,col-12);
 }
 return new Promise(resolve=>canvas.toBlob(blob=>resolve(blob?new File([blob],'palwal-score-card.png',{type:'image/png'}):null)));
}
async function shareScoreCard(){
 const file=await (gameState.localWinner?makeScoreCard():scoreCardFile);
 if(!file){showToast('Could not create score card');return;}
 const data={title:tr('Palwal Street Ride'),files:[file]};
 if(matchMedia('(pointer:coarse)').matches&&navigator.share&&navigator.canShare?.(data)){
  try{await navigator.share(data);return;}catch(error){if(error.name==='AbortError')return;}
 }
 const a=document.createElement('a'),url=URL.createObjectURL(file);
 a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function setupResults(){
 byId('shareScore').onclick=shareScoreCard;
 byId('action').onclick=()=>{if(gameState.mode==='help')closeHelp();else if(gameState.mode==='garage')closeGaragePanel();else if(gameState.mode==='badges')closeAchievementsPanel();else if(gameState.mode==='phone')closePhonePanel();else if(gameState.mode==='race')closeRacePanel();else if(gameState.mode==='online')closeOnlinePanel();else if(gameState.mode==='shop')closeStationShop();else if(gameState.mode==='setup')startRide('freeRoam');else if(gameState.mode==='done'){endRaceMode();resume();}else resume();};
 byId('pause').onclick=()=>{if(gameState.mode==='ride')dialog('pause');};
}
function showLocalResults(){
 byId('title').textContent=raceNames[gameState.localWinner]+' '+tr('wins!');
 byId('time').textContent='';
 const board=byId('raceStandings');
 const times={1:gameState.p1FinishTime,2:p2.finishTime};
 [gameState.localWinner,3-gameState.localWinner].forEach((slot,i)=>{
  board.children[i].textContent=raceNames[slot]+' \u2014 '+formatTime(times[slot]);
 });
 board.hidden=false;
}
function dialog(next,winnerText=''){
 dismissReplayPrompt();
 byId('startRaceBtn').hidden=next!=='pause'||!FEATURES.race;
 byId('pauseSettings').hidden=next!=='pause'||!FEATURES.settings;byId('pauseRadio').hidden=next!=='pause'||!FEATURES.radio;byId('tutorialTip').hidden=true;
 byId('restart').hidden=next!=='pause';byId('helpText').hidden=true;byId('garagePanel').hidden=true;byId('achievementsPanel').hidden=true;byId('phonePanel').hidden=true;byId('racePanel').hidden=true;byId('onlinePanel').hidden=true;if(byId('stationShopPanel'))byId('stationShopPanel').hidden=true;
 if(byId('newGameBtn'))byId('newGameBtn').hidden=true;
 const pStatsEl=byId('progressStats');
 if(pStatsEl){
  if(next==='pause'&&FEATURES.saveSystem){
   const cs=completionStats();
   pStatsEl.hidden=false;
   pStatsEl.textContent=tr('Completion')+' '+cs.pct+'% · '+tr('Jumps')+' '+cs.jCount+'/'+cs.jMax+' · '+tr('Coins')+' '+cs.cCount+'/'+cs.cMax+' · '+tr('Vehicles')+' '+cs.vCount+'/'+cs.vMax+' · '+tr('Landmarks')+' '+cs.lCount+'/'+cs.lMax;
  }else pStatsEl.hidden=true;
 }
 byId('garageBtn').hidden=next!=='pause'||!FEATURES.garage;
 byId('badgesBtn').hidden=next!=='pause'||!FEATURES.achievements;
 byId('connectPhone').hidden=next!=='pause'||!(FEATURES.phoneController&&PHONE_CONTROLLER.enabled);
 byId('raceBtn').hidden=next!=='pause'||!FEATURES.race;
 byId('onlineRoamBtn').hidden=next!=='pause'||!FEATURES.onlineFreeRoam;
 byId('rematchBtn').hidden=next!=='done'||(!raceState.connected&&!isTwoPlayer()&&gameState.gameMode!=='race');
 if(next==='done'&&!winnerText&&!gameState.localWinner)saveFinish();
 if(gameState.mode==='replay'){stopClipSlot(replaySlot);byId('replayControls').hidden=true;document.body.classList.remove('is-replaying');}
 gameState.mode=next;syncRaceNameEditor();byId('raceStandings').hidden=true;clearInput();updateEngine();byId('overlay').hidden=false;byId('pause').disabled=true;
 byId('shareScore').hidden=next!=='done'||!FEATURES.scoreCard;
 scoreCardFile=null;
 if(next==='done'&&FEATURES.scoreCard&&!gameState.localWinner){
  try{scoreCardFile=makeScoreCard();}catch{showToast('Could not create score card');}
 }
 byId('title').textContent=winnerText||(next==='done'?player+' '+tr('reached the end'):'Ride paused');
 byId('time').textContent=tr('Ride time')+'   '+Math.floor(gameState.elapsed/60)+':'+String(Math.floor(gameState.elapsed%60)).padStart(2,'0');
 if(next==='done'&&gameState.localWinner)showLocalResults();
 else if(next==='done'&&!winnerText){
  byId('time').textContent=tr('Ride')+' '+formatTime(gameState.elapsed)+(FEATURES.bestTime&&gameState.record?' / '+tr('Best')+' '+formatTime(gameState.record.time):'');
 }
 byId('action').textContent=next==='done'?'Free roam':'Resume ride';
 byId('action').hidden=false;
 byId('action').focus();
}
function resume(){gameState.previous=performance.now();gameState.accumulator=0;unlockEngine();gameState.mode='ride';byId('overlay').hidden=true;byId('pause').disabled=false;byId('action').blur();renderTutorial();}
function setupMinimap(){
 mini=byId('map').getContext('2d');
 mapPaths=new Map();
 mapPatches=new Path2D();
 mapBuildings=new Path2D();
 rebuildMinimapPaths();
 waypointUI=[null,byId('waypoint1'),byId('waypoint2')];
}
const mapBounds={minX:Infinity,minZ:Infinity,maxX:-Infinity,maxZ:-Infinity};
function expandMap(x,z,width=0){
 mapBounds.minX=Math.min(mapBounds.minX,x-width);mapBounds.maxX=Math.max(mapBounds.maxX,x+width);
 mapBounds.minZ=Math.min(mapBounds.minZ,z-width);mapBounds.maxZ=Math.max(mapBounds.maxZ,z+width);
}
let mapCenterX=0,mapCenterZ=0,mapWidth=100,mapHeight=100;
const mapDash=[7,5],noDash=[];
function rebuildMinimapPaths(){
 mapPaths.clear();mapPatches=new Path2D();mapBuildings=new Path2D();
 mapBounds.minX=mapBounds.minZ=Infinity;mapBounds.maxX=mapBounds.maxZ=-Infinity;
 for(const road of networkRoads.values()){
  let path=mapPaths.get(road.width);
  if(!path)mapPaths.set(road.width,path=new Path2D());
  path.moveTo(road.start[0],road.start[1]);
  for(const p of road.nodes){path.lineTo(p.x,p.z);expandMap(p.x,p.z,road.width/2);}
 }
 for(const patch of junctionPatches){
  mapPatches.moveTo(patch[0][0],patch[0][2]);
  for(const [x,,z] of patch){mapPatches.lineTo(x,z);expandMap(x,z);}
  mapPatches.closePath();
 }
 for(const b of COLONY.buildings){
  const hw=(b.endFacing?b.depth:b.width)/2,hd=(b.endFacing?b.width:b.depth)/2;
  const ang=b.endFacing?-Math.PI/2:(b.angle||0),c=Math.cos(ang),s=Math.sin(ang);
  const x0=b.x-hw*c-hd*s,z0=b.z+hw*s-hd*c;
  mapBuildings.moveTo(x0,z0);
  mapBuildings.lineTo(b.x+hw*c-hd*s,b.z-hw*s-hd*c);
  mapBuildings.lineTo(b.x+hw*c+hd*s,b.z-hw*s+hd*c);
  mapBuildings.lineTo(b.x-hw*c+hd*s,b.z+hw*s+hd*c);
  mapBuildings.closePath();
  expandMap(b.x,b.z,Math.max(hw,hd));
 }
 if(!Number.isFinite(mapBounds.minX)){mapBounds.minX=-200;mapBounds.maxX=200;mapBounds.minZ=-200;mapBounds.maxZ=200;}
 mapCenterX=(mapBounds.minX+mapBounds.maxX)/2;mapCenterZ=(mapBounds.minZ+mapBounds.maxZ)/2;
 mapWidth=Math.max(40,mapBounds.maxX-mapBounds.minX);mapHeight=Math.max(40,mapBounds.maxZ-mapBounds.minZ);
}
let minimapZoomIndex=0;
function changeMinimapZoom(dir){
 if(!FEATURES.minimapZoom)return;
 minimapZoomIndex=clamp(minimapZoomIndex+dir,0,WORLD.minimapZoomLevels.length-1);
 updateMinimap(playerX(),playerZ(),playerYaw(),isTwoPlayer());
 showToast('Map zoom '+WORLD.minimapZoomLevels[minimapZoomIndex]+'x',1.1);
}
function updateWaypoint(slot,x,z,yaw,visible){
 const el=waypointUI[slot];
 el.hidden=gameState.gameMode!=='race'||!FEATURES.waypoints||!visible||gameState.mode!=='ride'||(slot===1?gameState.p1FinishTime!==null:p2.finishTime!==null);
 if(el.hidden)return;
 const [tx,tz]=dest;
 const angle=Math.atan2(tx-x,z-tz)-yaw;
 el.firstElementChild.style.transform='rotate('+angle+'rad)';
 const distance=Math.round(Math.hypot(tx-x,tz-z));
 el.lastElementChild.textContent=tr('Finish gate')+' · '+distance+' m';
}
let lastTurnBack=false,lastCareful=false,lastVehicleHint='';
function updateHud(drawMap=true){
 const points=driftBank+Math.floor(driftPending);
 if(FEATURES.drift&&gameState.driftDisplay!==points){
  gameState.driftDisplay=points;const score=byId('driftScore');score.hidden=!points;score.textContent=' · '+tr('Drift')+' '+points;
 }
 const px=playerX(),pz=playerZ(),pyaw=playerYaw(),twoP=isTwoPlayer(),inRace=gameState.gameMode==='race';
 byId('bestTime').textContent=inRace&&FEATURES.bestTime?tr('Best')+' '+(gameState.record?formatTime(gameState.record.time):'--'):'';
 byId('pickups').textContent=(FEATURES.collectibles?tr('Coins')+' '+gameState.pickups+'/'+coins.length:'')+(FEATURES.uniqueJumps?' · '+tr('Jumps')+' '+progressState.jumps.size+'/'+JUMPS.length:'');
 byId('parkBest').textContent=FEATURES.stuntPark?(inStuntPark(px,pz)?tr('Stunt Park')+' · '+tr('Best')+' '+gameState.parkBestCombo:(gameState.parkBestCombo?tr('Park Best')+' '+gameState.parkBestCombo:'')):'';
 const nearSwitch=FEATURES.vehicles&&!isTwoPlayer()?nearestParkedVehicle(px,pz,gameState.walking?Math.max(WALK.boardDistance,VEHICLES.switchDistance):VEHICLES.switchDistance):null;
 if(isPhoneLayout()){
  const stoppedOnVehicle=p1.activeVehicle&&Math.abs(p1.velocity)<=PHONE_UI.stoppedSpeed;
  const walkAvailable=gameState.walking||(!p1.stunt.air&&Boolean(nearSwitch||stoppedOnVehicle));
  updatePhoneHudLayout(p1.stunt.air,walkAvailable,raceState.connected);
 }
 const nearbyVehicle=isPhoneLayout()?'':(nearSwitch?tr('Press {0} for {1}',currentKey('KeyE'),tr(nearSwitch.spec.label)):(gameState.walking&&Math.hypot(gameState.walkX-gameState.posX,gameState.walkZ-gameState.posZ)<=WALK.boardDistance?tr('Press {0} to ride',currentKey('KeyE')):''));
 if(FEATURES.notifications){
  const turnBack=gameState.turnBackTimer>0,careful=gameState.notice>0;
  if(turnBack&&!lastTurnBack)notify('turnBack',tr('Turn back'),'warning');
  if(careful&&!lastCareful)notify('careful',tr('Careful!'),'warning');
  if(nearbyVehicle&&nearbyVehicle!==lastVehicleHint)notify('vehicleHint',nearbyVehicle);
  lastTurnBack=turnBack;lastCareful=careful;lastVehicleHint=nearbyVehicle;
 }else byId('careful').textContent=gameState.turnBackTimer>0?tr('Turn back'):gameState.notice>0?tr('Careful!'):nearbyVehicle;
 byId('nitro').value=nitroCharge;
 const fw=byId('fuelWrap'),fb=byId('fuelBar'),fp=byId('fuelPct');
 if(fw&&fb&&fp){
  const showFuel=FEATURES.economy&&p1.vehicleType!=='bicycle';
  fw.hidden=!showFuel;
  if(showFuel){
   const fVal=Math.round(clamp(p1.activeVehicle?.fuel??100,0,100));
   fb.value=fVal;fp.textContent=fVal+'%';
   fw.classList.toggle('low',fVal<=ECONOMY.lowFuelPct);
  }
 }
 byId('score').textContent=gameState.stunt.total+' '+tr('PTS');byId('best').textContent=gameState.stunt.best;
 if(FEATURES.notifications){
  const flash=byId('crashFlash');flash.hidden=!gameState.stunt.crash;
  if(!flash.hidden&&!flash.textContent)flash.textContent=tr('CRASH');
 }else{
  const combo=[...gameState.stunt.tricks].map(([name,n])=>tr(name)+(n>1?' x'+n:'')).join(' + ');
  byId('trick').textContent=gameState.stunt.crash?tr('CRASH'):combo||((gameState.stunt.messageTime>0&&gameState.stunt.message)||'');
 }
 const progress=inRace?raceProgress(px,pz):0;
 const pct=gameState.mode==='done'&&gameState.stunt.finish?100:Math.floor(100*progress);
 const camHeading=Math.atan2(cameraState.tx-cameraState.x,cameraState.z-cameraState.tz);
 updateWaypoint(1,px,pz,camHeading,inRace);
 updateWaypoint(2,p2.x,p2.z,Math.atan2(p2.cam.tx-p2.cam.x,p2.cam.z-p2.cam.tz),inRace&&twoP);
 const p1SpdStr=String(Math.round(Math.abs(gameState.velocity)*3.6)).padStart(2,'0');
 byId('speed').textContent=p1SpdStr;
 byId('pct').textContent=pct+'%';byId('fill').style.width=pct+'%';
 syncSplitHud();
 if(twoP){
  const progressBySlot=[gameState.p1FinishTime!==null?1:progress,p2.finishTime!==null?1:raceProgress(p2.x,p2.z)];
  const leader=gameState.localWinner||(inRace&&progressBySlot[1]>progressBySlot[0]?2:1);
  for(const [slot,riderState] of [[1,p1],[2,p2]]){
   const prefix='p'+slot,color=raceColor(slot),place=inRace?(slot===leader?'1st':'2nd'):'P'+slot;
   byId(prefix+'Hud').style.setProperty('--bike',color);
   byId(prefix+'Place').textContent=place;
   byId(prefix+'Speed').textContent=String(Math.round(Math.abs(riderState.velocity)*3.6)).padStart(2,'0');
   byId(prefix+'Nitro').value=riderState.nitro;
   const pFuelEl=byId(prefix+'Fuel'),pFuelBar=byId(prefix+'FuelBar');
   if(pFuelEl&&pFuelBar){
    const sf=FEATURES.economy&&riderState.vehicleType!=='bicycle';
    pFuelEl.hidden=!sf;
    if(sf){
     const fv=Math.round(clamp(riderState.activeVehicle?.fuel??100,0,100));
     pFuelBar.value=fv;pFuelEl.classList.toggle('low',fv<=ECONOMY.lowFuelPct);
    }
   }
   byId(prefix+'RaceScore').textContent=(riderState.stunt.total+(riderState.stunt.driftBank||0))+' '+tr('PTS');
   byId(prefix+'Coins').textContent=tr('Coins')+' '+(slot===1?gameState.pickups:p2.coins);
   const marker=byId('routeP'+slot);
   marker.style.setProperty('--bike',color);
   marker.style.left=(100*progressBySlot[slot-1])+'%';
   byId('mapName'+slot).style.setProperty('--bike',color);
  }
 }else if(inRace&&raceAi.active){
  const m2=byId('routeP2'),m1=byId('routeP1');
  m1.hidden=false;m1.style.setProperty('--bike',raceColor(1));m1.style.left=(100*progress)+'%';
  m2.hidden=false;m2.style.setProperty('--bike',RACE.aiColor);m2.style.left=(100*raceProgress(raceAi.x,raceAi.z))+'%';
 }
 if(drawMap)updateMinimap(px,pz,pyaw,twoP);
}
function drawMapBike(c,x,z,yaw,color,scale){
 c.save();c.translate(x,z);c.rotate(yaw);c.scale(1/scale,1/scale);
 c.fillStyle=color;c.strokeStyle='#202b28';c.lineWidth=2.4;c.beginPath();
 c.moveTo(0,-9);c.lineTo(6,6);c.lineTo(0,3);c.lineTo(-6,6);c.closePath();c.fill();c.stroke();c.restore();
}
function updateMinimap(px,pz,pyaw,twoP){
 const c=mini,w=c.canvas.width,h=c.canvas.height,rotation=settings.mapHeading?-pyaw:0;
 const cos=Math.abs(Math.cos(rotation)),sin=Math.abs(Math.sin(rotation));
 const zoom=FEATURES.minimapZoom?WORLD.minimapZoomLevels[minimapZoomIndex]:1;
 const baseS=Math.min((w-32)/(mapWidth*cos+mapHeight*sin),(h-32)/(mapWidth*sin+mapHeight*cos));
 const s=baseS*zoom;
 const cx=(zoom>1||settings.mapHeading)?px:mapCenterX,cz=(zoom>1||settings.mapHeading)?pz:mapCenterZ;
 c.fillStyle='#394a3c';c.fillRect(0,0,w,h);
 c.save();c.translate(w/2,h/2);c.rotate(rotation);c.scale(s,s);c.translate(-cx,-cz);
 // Park, play field, and stunt park highlights
 if(FEATURES.chunkScenery){
  const pk=OPEN_WORLD.park,fl=OPEN_WORLD.field;
  c.fillStyle='#4b6d45';c.fillRect(pk.x-pk.w/2,pk.z-pk.d/2,pk.w,pk.d);
  c.fillStyle='#567847';c.fillRect(fl.x-fl.w/2,fl.z-fl.d/2,fl.w,fl.d);
 }
 if(FEATURES.stuntPark){
  c.fillStyle='#4f7c72';c.fillRect(STUNT_PARK.minX,STUNT_PARK.minZ,STUNT_PARK.maxX-STUNT_PARK.minX,STUNT_PARK.maxZ-STUNT_PARK.minZ);
  c.beginPath();c.arc(ROAD_NETWORK.stuntPark.at[0],ROAD_NETWORK.stuntPark.at[1],ROAD_NETWORK.stuntPark.radius,0,TAU);c.fill();
 }
 c.fillStyle='#b7b6a1';c.fill(mapPatches);
 c.strokeStyle='#b7b6a1';c.lineJoin='round';c.lineCap='round';
 for(const [width,path] of mapPaths){c.lineWidth=width;c.stroke(path);}
 c.fillStyle='#6c746a';c.fill(mapBuildings);
 if(gameState.gameMode==='race'){
  c.strokeStyle='#ddac55';c.lineWidth=2/s;c.setLineDash(mapDash);
  c.beginPath();c.moveTo(spawn[0],spawn[1]);c.lineTo(dest[0],dest[1]);c.stroke();c.setLineDash(noDash);
  c.fillStyle='#fff4d7';c.fillRect(dest[0]-5/s,dest[1]-4/s,10/s,8/s);
  c.fillStyle='#423b2c';c.fillRect(dest[0],dest[1]-4/s,5/s,4/s);c.fillRect(dest[0]-5/s,dest[1],5/s,4/s);
 }
 if(FEATURES.economy){
  const ms=4.5/s;
  for(const st of worldStations()){
   c.fillStyle=st.color;c.fillRect(st.x-ms/2,st.z-ms/2,ms,ms);
  }
  c.save();c.textAlign='center';c.textBaseline='middle';c.font=(17/s)+'px system-ui';
  for(const p of fuelPumps){c.fillStyle='#ffcc42';c.fillText('⛽',p.x,p.z);}
  c.restore();
 }
 if(FEATURES.activities){
  const as=4/s;
  for(const key of ['delivery','driftZone','longJump','wheelieChallenge']){
   const act=ACTIVITIES[key];c.fillStyle=act.color;
   c.beginPath();c.moveTo(act.x,act.z-as);c.lineTo(act.x+as,act.z);c.lineTo(act.x,act.z+as);c.lineTo(act.x-as,act.z);c.closePath();c.fill();
  }
  if(activeActivity&&activityTargetRing?.visible){
   c.strokeStyle='#ffd479';c.lineWidth=2/s;c.beginPath();c.arc(activityTargetRing.x,activityTargetRing.z,6/s,0,TAU);c.stroke();
  }
 }
 if((raceState.connected||raceAi.active)&&opponentActor?.visible)drawMapBike(c,opponentActor.x,opponentActor.z,-opponentActor.yaw,'#5cc4ff',s);
 if(FEATURES.onlineFreeRoam)for(const os of onlineSlots)if(os.active&&os.actor.visible)drawMapBike(c,os.actor.x,os.actor.z,-os.actor.yaw,os.color||os.slotColor,s);
 if(twoP)drawMapBike(c,p2.x,p2.z,p2.heading,raceColor(2),s);
 drawMapBike(c,px,pz,pyaw,twoP?raceColor(1):'#ffda78',s);
 c.restore();
 byId('mapNorth').style.transform='rotate('+rotation+'rad)';
}
function keyboardAction(code){
 for(const key in settings.keys)if(settings.keys[key]===code)return key;
 const primary=SETTINGS.alternatives[code]||code;
 return settings.keys[primary]?null:code;
}
function setupSettings(){
 gameState.rebindKey='';
 settingsReturn='';
 settingsFocus=null;
 if(FEATURES.phoneUI){
  const phoneHelp=document.createElement('p');
  phoneHelp.className='phone-ui-only';
  phoneHelp.textContent='Steer with the arrows and hold Gas or Brake. Tap Jump, then use the stunt buttons in the air. '+
   (FEATURES.phoneContextAction?'Tap Exit to get off or Enter to get on a nearby vehicle.':'Tap Walk to get off when stopped or to get on a nearby vehicle.');
  byId('helpText').append(phoneHelp);
 }
 for(const id of ['hud','overlay','settingsScreen','loadingScreen','tutorialTip','exitPhoto','replayControls','replayOffer']){
  const walker=document.createTreeWalker(byId(id),NodeFilter.SHOW_TEXT);let node;
  while((node=walker.nextNode()))if(node.nodeValue.trim().replace(/\s+/g,' ') in TEXT.hi)staticText.set(node,node.nodeValue);
 }
 for(const element of document.querySelectorAll('[aria-label],[placeholder],[title]')){
  for(const attribute of ['aria-label','placeholder','title']){
   const source=element.getAttribute(attribute);
   if(source&&source in TEXT.hi)translatedAttributes.push([element,attribute,source]);
  }
 }
 new MutationObserver(()=>translateMenu(byId('overlay'))).observe(byId('overlay'),{childList:true,subtree:true});
 byId('hudSettings').hidden=!FEATURES.settings;
 byId('hudSettings').onclick=byId('pauseSettings').onclick=openSettings;
 byId('closeSettings').onclick=closeSettings;
 byId('resetKeys').onclick=()=>{settings.keys={};gameState.rebindKey='';clearInput();storeSettings();renderKeySettings();updateControlHints();};
 byId('replayTutorial').hidden=!FEATURES.tutorial;
 byId('replayTutorial').onclick=()=>{tutorialRequested=true;closeSettings();if(gameState.mode==='pause')resume();if(gameState.mode==='ride'){tutorialIndex=FEATURES.howToPlay?-2:0;renderTutorial();}};
 byId('skipTutorial').onclick=finishTutorial;
 byId('tutorialContinue').onclick=()=>{tutorialIndex=0;renderTutorial();};
}
const keyNames={ShiftLeft:'Shift',ShiftRight:'Right Shift',ControlLeft:'Ctrl',ControlRight:'Right Ctrl',
 ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→'};
function keyName(code){return keyNames[code]||code.replace(/^Key/,'').replace(/^Digit/,'');}
function renderKeySettings(){
 const panel=byId('keySettings');panel.replaceChildren();
 for(const [code,label] of Object.entries(SETTINGS.keys)){
  const row=document.createElement('label'),button=document.createElement('button');
  button.textContent=gameState.rebindKey===code?tr('Press a key…'):keyName(settings.keys[code]||code);
  if(gameState.rebindKey===code)button.dataset.capture='';
  button.onclick=()=>{gameState.rebindKey=code;renderKeySettings();};
  row.append(tr(label),button);panel.append(row);
 }
}
function captureBinding(code){
 const owner=SETTINGS.alternatives[code]||code;
 if(SETTINGS.reserved.includes(code)||(SETTINGS.keys[owner]&&owner!==gameState.rebindKey&&!settings.keys[owner])||
  Object.entries(settings.keys).some(([key,value])=>key!==gameState.rebindKey&&value===code)){
  byId('keySettings').querySelector('button[data-capture]').textContent=tr('That key is already in use');return;
 }
 if(code===gameState.rebindKey)delete settings.keys[gameState.rebindKey];else settings.keys[gameState.rebindKey]=code;
 gameState.rebindKey='';storeSettings();renderKeySettings();updateControlHints();
}
const settingFields=[
 ['uiLayout','UI layout',[['auto','Auto'],['phone','Phone'],['desktop','Desktop']]],
 ['showTouchButtons','Show touch buttons','checkbox'],['leftHanded','Left-handed controls','checkbox'],
 ['touchSize','Touch button size','range',TOUCH.buttonSize,TOUCH.maxButtonSize],['touchSensitivity','Steering sensitivity','range',TOUCH.steerMin,TOUCH.steerMax],
 ['phoneMinimap','Show minimap','checkbox'],['phoneOpacity','Control opacity','range',PHONE_UI.minOpacity,PHONE_UI.maxOpacity],
 ['tiltSteering','Tilt steering','checkbox'],['haptics','Haptics','checkbox'],['replayPrompts','Replay prompts','checkbox'],
 ['notifications','Notifications',[['all','All'],['important','Important only'],['off','Off']]],
 ['master','Master volume','range',0,1],['engine','Engine volume','range',0,1],
 ['effects','Effects volume','range',0,1],['radioVolume','Radio volume','range',0,1],
 ['engineMode','Engine sound',[['synth',FEATURES.supraEngineAudio?'Default':'Synth'],['samples','Samples']]],
 ['tilt','Tilt sensitivity','range',SETTINGS.tiltMin,SETTINGS.tiltMax],['invert','Invert tilt','checkbox'],
 ['quality','Quality',[['','Auto'],...(FEATURES.phoneQuality?['Phone']:[]),'Low','Medium','High']],['autoQuality','Adaptive quality','checkbox'],['shake','Camera shake','checkbox'],['mapHeading','Heading-up minimap','checkbox'],
 ['mapSource','Map source',[['procedural','Procedural (Default)'],['osm','OpenStreetMap (colony.json)']]],
 ['language','Language',[['en','English'],['hi','हिन्दी']]],
 ['neon','Neon underglow',BIKE_MODS.neonColours],['led','LED headlight',BIKE_MODS.ledColours],
 ['developerTeleport','District teleport','checkbox'],
 ['developerGlitchReport','Glitch reporter','checkbox']
];
function renderSettings(){
 const panel=byId('settingsFields');panel.replaceChildren();
 let devHeading=false;
 for(const [key,label,type,min,max] of settingFields){
  if(key==='developerTeleport'&&(!FEATURES.districtTeleport||!FEATURES.districts))continue;
  if(key==='developerGlitchReport'&&!FEATURES.glitchReporter)continue;
  if((key==='developerTeleport'||key==='developerGlitchReport')&&!devHeading){
   devHeading=true;
   const heading=document.createElement('h2');heading.textContent=tr('Developer');panel.append(heading);
  }
  if(!FEATURES.phoneUI&&(key==='uiLayout'||key==='phoneMinimap'||key==='phoneOpacity'))continue;
  if((key==='tiltSteering'&&!canTilt())||(key==='haptics'&&!canVibrate()))continue;
  if(key==='replayPrompts'&&(!FEATURES.instantReplay||!FEATURES.replayPrompts))continue;
  if(key==='notifications'&&!FEATURES.notifications)continue;
  if(key==='language'&&!FEATURES.language)continue;
  if(key==='engineMode'&&(!FEATURES.sound||!FEATURES.engineSamples))continue;
  if((key==='neon'||key==='led')&&!FEATURES.bikeMods)continue;
  const row=document.createElement('label'),input=document.createElement(Array.isArray(type)?'select':'input');
  if(key==='phoneMinimap'||key==='phoneOpacity')row.classList.add('phone-ui-only');
  input.id='setting-'+key;
  if(Array.isArray(type)){
   for(const option of type){const [value,name]=Array.isArray(option)?option:[option,option];input.add(new Option(tr(name),value));}
  }else{input.type=type;if(type==='range'){input.min=min;input.max=max;input.step=key==='touchSize'?1:.05;}}
  input.value=settings[key]??'';
  input.checked=settings[key]===true;
  input.oninput=()=>{
   settings[key]=type==='range'?Number(input.value):type==='checkbox'?input.checked:input.value;
   storeSettings();
   if(key==='replayPrompts'&&!settings.replayPrompts)dismissReplayPrompt();
   if(key==='notifications')refreshNotifications();
   if(key==='developerTeleport')syncTeleportControl();
   if(key==='developerGlitchReport')syncGlitchControl();
   if(key==='language'){refreshLanguage();sendTiltSettings();renderSettings();byId('setting-language').focus();}
   if(key==='autoQuality'){applyQualityPreset(settings.quality);resize();}
   if(key==='quality'){byId('qualitySelect').value=input.value;applyQualityPreset(input.value);resize();}
   if(key==='engineMode')prepareSamples();
   if(key==='tiltSteering'&&settings.tiltSteering)calibrateTilt();
   if(key==='leftHanded'||key==='touchSize'||key==='showTouchButtons')syncTouchSettings();
   if(key==='uiLayout'||key==='phoneMinimap'||key==='phoneOpacity'){updatePhoneLayout();renderTutorial();}
   if(key==='mapHeading')updateMinimap(playerX(),playerZ(),playerYaw(),isTwoPlayer());
   if(key==='mapSource')showToast('Reload page to switch map source',2.6);
   if(key==='tilt'||key==='invert')sendTiltSettings();
   if(key==='neon'||key==='led'){gameState.updateBikeMods();gameState.renderWorld();}
  };
  row.append(tr(label),input);panel.append(row);
 }
 if(canTilt()){
  const button=document.createElement('button');button.type='button';button.textContent='Calibrate tilt';
  button.onclick=calibrateTilt;panel.append(button);
 }
 renderKeySettings();
}
function openSettings(){
 if(!FEATURES.settings||!['ride','pause','setup'].includes(gameState.mode))return;
 toggleRadioPanel(false);
 settingsReturn=gameState.mode;settingsFocus=document.activeElement;
 if(isPhoneLayout()&&byId('phoneMenuPanel').contains(settingsFocus))settingsFocus=byId('phoneMenu');
 gameState.mode='settings';clearInput();updateEngine();
 byId('tutorialTip').hidden=true;byId('overlay').inert=byId('hud').inert=true;byId('settingsScreen').hidden=false;renderSettings();
 const title=byId('settingsTitle');title.parentElement.scrollTop=0;title.focus({preventScroll:true});
}
function closeSettings(){
 byId('settingsScreen').hidden=true;byId('overlay').inert=byId('hud').inert=false;gameState.rebindKey='';gameState.mode=settingsReturn;
 if(gameState.mode==='ride'){resume();renderTutorial();}
 if(settingsFocus)settingsFocus.focus();
}
function sendTiltSettings(){
 for(const num of [1,2]){
  const conn=phoneSlots[num].conn;
  if(conn&&conn.open)try{conn.send({type:'tiltSettings',tiltSensitivity:settings.tilt,invertTilt:settings.invert,language:settings.language});}catch{}
 }
}
const tutorialTouchLabels={KeyW:'Gas',KeyS:'Brake',KeyA:'Left',KeyD:'Right',Space:'Jump',KeyN:'Nitro',KeyH:'Horn'};
const tutorialSteps=[
 ['Ride forward','KeyW'],['Steer left or right','KeyA','KeyD'],['Jump into the air','Space'],
 ['Try a flip in the air','KeyW','KeyS'],['Use nitro','KeyN'],['Sound the horn','KeyH']
];
let tutorialIndex=-1,tutorialRequested=false;
function renderTutorial(){
 const tip=byId('tutorialTip');
 tip.hidden=tutorialIndex===-1||gameState.mode!=='ride';
 const introducing=tutorialIndex===-2,touch=(isPhoneLayout()||phonePointer.matches)&&settings.showTouchButtons;
 byId('tutorialContinue').hidden=byId('tutorialIntro').hidden=!introducing;
 if(!tip.hidden&&introducing){
  byId('tutorialStep').textContent='How to play';
  byId('tutorialIntro').textContent=FEATURES.notifications?(touch?TUTORIAL.touchBrief:TUTORIAL.keyboardBrief):(touch?TUTORIAL.touchIntro:TUTORIAL.keyboardIntro);
 }else if(!tip.hidden){
  const [label,...codes]=tutorialSteps[tutorialIndex];
  byId('tutorialStep').textContent=tr('Tutorial')+' · '+tr(label)+' ('+codes.map(code=>touch?(tutorialTouchLabels[code]||code):keyName(settings.keys[code]||code)).join(' / ')+')';
 }
}
function finishTutorial(){
 tutorialIndex=-1;tutorialRequested=false;settingsSave(SETTINGS.tutorialKey,true);renderTutorial();
}
function advanceTutorial(inp){
 let advanced=false;
 switch(tutorialIndex){
  case 0: advanced=inp.gas;break;
  case 1: advanced=Math.abs(inp.steer)>TUTORIAL.steerThreshold;break;
  case 2: advanced=gameState.stunt.air;break;
  case 3: advanced=gameState.stunt.air&&Math.abs(gameState.stunt.remaining[0])>TUTORIAL.flipThreshold;break;
  case 4: advanced=inp.nitro&&!gameState.stunt.air;break;
 }
 if(advanced){
  tutorialIndex++;
  if(tutorialIndex===5&&!FEATURES.horn){finishTutorial();showToast('Tutorial complete');}
  else renderTutorial();
 }
}
function currentKey(code){return keyName(settings.keys[code]||code);}
const helpBindings=[
 ['KeyW','KeyS','KeyA','KeyD'],['ShiftLeft','ControlLeft','KeyC'],['Space','KeyB','KeyN','KeyH'],['KeyE'],
 ['KeyW','KeyS','KeyQ','KeyE','KeyA','KeyD'],['KeyC'],[],[]
];
function updateControlHints(){
 const help=byId('helpText');
 for(let i=0;i<helpBindings.length;i++)help.children[i].textContent=tr('race_help_'+(i+1),...helpBindings[i].map(currentKey));
 const defaults=['KeyW','KeyS','KeyA','KeyD','Space','KeyH','KeyE','KeyV','KeyF','KeyR'];
 document.querySelectorAll('.controls kbd').forEach((node,i)=>{node.textContent=keyName(settings.keys[defaults[i]]||defaults[i]);});
 document.querySelector('.nitro').firstChild.textContent=keyName(settings.keys.KeyN||'KeyN')+' · '+tr('NITRO')+' ';
}
const staticText=new Map(),translatedAttributes=[];
const originalMenuText=new WeakMap();
function translateMenu(root){
 if(!FEATURES.language)return;
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 let node;
 while((node=walker.nextNode())){
  const raw=node.nodeValue,trim=raw.trim();
  if(!trim)continue;
  const previous=originalMenuText.get(node);
  const original=previous&&raw===previous.translated?previous.original:raw;
  const value=original.replace(original.trim(),tr(original.trim().replace(/\s+/g,' ')));
  if(value!==raw){originalMenuText.set(node,{original,translated:value});node.nodeValue=value;}
 }
}
function refreshLanguage(){
 document.documentElement.lang=FEATURES.language?settings.language:'en';
 for(const [node,original] of staticText)node.nodeValue=original.replace(original.trim(),tr(original.trim().replace(/\s+/g,' ')));
 for(const id of ['overlay','settingsScreen'])translateMenu(byId(id));
 for(const [element,attribute,source] of translatedAttributes)element.setAttribute(attribute,tr(source));
 document.title=tr('Palwal Street Ride');
 for(const id of ['qualitySelect','bikeType'])for(const option of byId(id).options)option.textContent=tr(option.value||'Auto');
 syncBikeSound();updateAmbientLabels();updatePhoneHud();
 updateControlHints();renderTutorial();updateViewLabel();gameState.driftDisplay=-1;
 if(Number.isFinite(gameState.posX))updateHud();
}
export {
 advanceTutorial, badgesReturn, captureBinding, changeMinimapZoom, closeAchievementsPanel,
 closeGaragePanel, closeHelp, closeSettings, currentKey, debugEntries, dialog, finishTutorial,
 garageReturn, keyboardAction, logDebugError, player, rebuildMinimapPaths, refreshLanguage,
 renderAchievementsPanel, renderGaragePanel, renderKeySettings, renderTutorial, resume,
 setupDebugPanel, setupGarageAndAchievements, setupMinimap, setupResults, setupRide,
 setupRideControls, setupRideOptions, setupSettings, setupStartAndPause, showHelp,
 showLocalResults, showToast, startRide, toggleDebugBox, tutorialIndex, updateHud,
 updateMinimap,
};
