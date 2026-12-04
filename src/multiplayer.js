import {
 cycleRadio, engine, playHorn, setRadioPower, soundHorn, unlockEngine, updateEngine,
} from './audio.js';
import {
 resetToRoad,
} from './collision.js';
import {
 EXTRAS, FEATURES, ONLINE_ROAM, PERSONAL, PHONE_CONTROLLER, RACE, SETTINGS, VEHICLES, WORLD, settings,
 settingsLoad, settingsSave, tr,
} from './config.js';
import {
 clearInput, localPressed,
} from './input.js';
import {
 endReplay,
} from './replay.js';
import {
 restoreVehicleFuel, snapshotVehicleFuel, unlockAchievement,
} from './save.js';
import {
 nitroCharge, p1, p2, pivotY, raceAi, reset, syncP2Pose,
} from './simulation.js';
import {
 badgesReturn, dialog, garageReturn, player, resume, setupRide, showLocalResults, showToast,
 startRide, updateHud,
} from './ui.js';
import {
 handleVehicleToggle, p2Actor, paintParts,
} from './vehicles.js';
import {
 actor, bike, byId, callFuelDelivery, clamp, cycleDay, cycleView, exitPhoto, follow,
 fuelServiceEnabled, fuelStates, helmetView, mix, poseHeight, roadHeight, setHelmetCam,
} from './world.js';
import { gameState } from './state.js';
import { vibrateGame } from './touch.js';
import { phonePointer } from './phone.js';
import { playerX, playerYaw, playerZ } from './rider.js';

let
 ghost, opponentActor, phoneSlots, raceNames, phonePeer, phoneConn, roomCode, lastTelemetryAt,
 phonePeerState, lastRenderedQrUrl, laptopIp, raceCode, racePeer, raceConn, lastRaceSend,
 onlineCode, onlinePeer, onlineHostConn, lastOnlineSend, onlineIdSeq;

function buildOtherRiders(){
 const baseMotoParts=bike.filter(p=>!p.variant&&(!p.vehicleBody||p.vehicleBody==='motorcycle'));
 ghost=FEATURES.ghost?actor('ghost',baseMotoParts.map(p=>({...p,visible:true,color:'#99cfce'})),EXTRAS.ghostOpacity):null;
 if(ghost){ghost.visible=false;ghost.pivot=.94;}
 opponentActor=FEATURES.race?actor('opponent',baseMotoParts.map(p=>({...p,visible:true,color:p.paintSlot==='paint'?RACE.defaultOpponentColor:p.color}))):null;
 if(opponentActor){opponentActor.visible=false;opponentActor.pivot=.94;}
 if(FEATURES.onlineFreeRoam){
  for(let i=0;i<ONLINE_ROAM.maxPlayers-1;i++){
   const slotColor=ONLINE_ROAM.tagColors[i%ONLINE_ROAM.tagColors.length];
   const parts=FEATURES.phoneOnlineRooms?bike.filter(p=>!p.variant&&p.paintSlot!=='sticker'):baseMotoParts;
   const a=actor('online'+i,parts.map(p=>{
    const paintSlot=p.paintSlot||paintParts.get(p.color);
    return {...p,paintSlot,visible:!p.vehicleBody||p.vehicleBody==='motorcycle',color:paintSlot==='paint'?slotColor:p.color};
   }));
   a.uniqueColor=true;a.visible=false;a.pivot=.94;
   onlineSlots.push({index:i,actor:a,slotColor,active:false,peerId:'',name:'',color:slotColor,hasPose:false,vehicle:'motorcycle',
    tx:0,ty:.94,tz:0,tyaw:0,tpitch:0,troll:0,lastSeen:0,emoteId:'',emoteUntil:0,chatText:'',chatUntil:0});
  }
 }
}
const onlineSlots=[];
function makePhoneSlot(num){
 return {num,conn:null,connected:false,everConnected:false,reconnecting:false,steer:0,gas:0,brake:0,nitro:0,jump:0,wheelie:0,flipFront:0,flipBack:0,rollL:0,rollR:0,prevJump:false,lastAt:0};
}
function setupPhoneSlots(){
 phoneSlots={1:makePhoneSlot(1),2:makePhoneSlot(2)};
 const phoneState=phoneSlots[1];
}
function resetPhoneSlotInputs(slot){
 slot.steer=slot.gas=slot.brake=slot.nitro=slot.jump=slot.wheelie=slot.flipFront=slot.flipBack=slot.rollL=slot.rollR=0;
 slot.prevJump=false;
}
function resetPhoneInputs(){resetPhoneSlotInputs(phoneSlots[1]);resetPhoneSlotInputs(phoneSlots[2]);}
function phoneSlotActive(slotNum){return FEATURES.phoneController&&PHONE_CONTROLLER.enabled&&phoneSlots[slotNum].connected;}
function phoneInputActive(){return phoneSlotActive(1)||phoneSlotActive(2);}
const handheldPhone=/iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent);
function canSplitScreen(){
 return FEATURES.splitScreen&&(!phonePointer.matches||(!handheldPhone&&innerWidth>PHONE_CONTROLLER.splitTabletWidth));
}
function isTwoPlayer(){
 return canSplitScreen()&&phoneSlotActive(2)&&!(FEATURES.phoneOnlineRooms&&(onlineState.connected||onlineState.joining));
}
const raceNamesKey='palwal.localRaceNames';
function cleanRaceName(value,slot){
 return (typeof value==='string'?value.replace(/[<>&"'\x00-\x1f\x7f]/g,'').trim().slice(0,12).trim():'')||'Player '+slot;
}
function setupRaceNames(){
 const savedRaceNames=settingsLoad(raceNamesKey,{})||{};
 raceNames={1:cleanRaceName(savedRaceNames[1],1),2:cleanRaceName(savedRaceNames[2],2)};
}
function raceColor(slot){
 const paint=byId('paint').value||PERSONAL.bike;
 return slot===1?paint:(paint.toLowerCase()===PHONE_CONTROLLER.p2Color.toLowerCase()?'#e8a535':PHONE_CONTROLLER.p2Color);
}
function syncRaceNames(){
 for(const slot of [1,2]){
  const name=raceNames[slot];
  const input=byId('raceName'+slot);
  if(input.value!==name)input.value=name;
  byId('p'+slot+'Name').textContent=name;
  byId('mapName'+slot).textContent=name;
 }
 if(gameState.mode==='done'&&gameState.localWinner)showLocalResults();
}
function setRaceName(slot,value){
 raceNames[slot]=cleanRaceName(value,slot);
 settingsSave(raceNamesKey,raceNames);
 syncRaceNames();
 const conn=phoneSlots[slot].conn;
 if(conn?.open)try{conn.send({type:'name',player:slot,name:raceNames[slot]});}catch{}
 if(isTwoPlayer()){gameState.renderWorld();updateHud();}
}
function syncRaceNameEditor(){
 byId('raceNames').hidden=!(gameState.mode==='setup'||gameState.mode==='phone'||(gameState.mode==='pause'&&isTwoPlayer())||(gameState.mode==='done'&&gameState.localWinner));
}
function syncSplitHud(){
 const split=isTwoPlayer(),inRace=gameState.gameMode==='race';
 byId('hud').classList.toggle('is-split',split);
 for(const id of ['viewMode','photoButton'])byId(id).disabled=split;
 if(split)byId('replayOffer').hidden=true;
 for(const id of ['splitDivider','p1Hud','p2Hud','mapLegend'])byId(id).hidden=!split;
 byId('routeBox').hidden=!inRace;
 byId('routeP1').hidden=!inRace||!split;
 byId('routeP2').hidden=!inRace||(!split&&!raceAi.active);
 const label=gameState.countdown>0?String(Math.ceil(gameState.countdown)):'GO';
 const showCount=inRace&&gameState.mode==='ride'&&gameState.countdown>-.7;
 const c1=byId('raceCount1'),c2=byId('raceCount2');
 c1.hidden=!showCount;c1.style.width=split?'50%':'100%';if(c1.textContent!==label)c1.textContent=label;
 c2.hidden=!showCount||!split;if(c2.textContent!==label)c2.textContent=label;
 const rBtn=byId('raceModeBtn');if(rBtn){rBtn.hidden=!FEATURES.race;rBtn.textContent=tr(inRace?'End Race':'Race');}
 syncRaceNameEditor();
}
let phoneReturn='setup';
function showPhonePanel(){
 if(!['setup','pause'].includes(gameState.mode))return;
 phoneReturn=gameState.mode;gameState.mode='phone';byId('pauseSettings').hidden=true;byId('pauseRadio').hidden=true;clearInput();updateEngine();
 byId('setup').hidden=true;byId('helpText').hidden=true;byId('garagePanel').hidden=true;byId('achievementsPanel').hidden=true;byId('racePanel').hidden=true;byId('onlinePanel').hidden=true;byId('restart').hidden=true;byId('garageBtn').hidden=true;byId('badgesBtn').hidden=true;byId('connectPhone').hidden=true;byId('raceBtn').hidden=true;byId('onlineRoamBtn').hidden=true;byId('rematchBtn').hidden=true;
 byId('phonePanel').hidden=false;byId('overlay').hidden=false;byId('pause').disabled=true;
 byId('title').textContent='Connect Phone';byId('time').textContent='';byId('action').textContent='Back';
 syncRaceNameEditor();ensurePhonePeer();renderPhonePanel();
}
function closePhonePanel(){
 byId('phonePanel').hidden=true;
 if(phoneReturn==='setup')setupRide();
 else if(phoneReturn==='pause')dialog('pause');
 else resume();
}
let raceReturn='setup';
function showRacePanel(){
 if(!['setup','pause'].includes(gameState.mode))return;
 raceReturn=gameState.mode;gameState.mode='race';syncRaceNameEditor();byId('pauseSettings').hidden=true;byId('pauseRadio').hidden=true;clearInput();updateEngine();
 byId('setup').hidden=true;byId('helpText').hidden=true;byId('garagePanel').hidden=true;byId('achievementsPanel').hidden=true;byId('phonePanel').hidden=true;byId('onlinePanel').hidden=true;byId('restart').hidden=true;byId('garageBtn').hidden=true;byId('badgesBtn').hidden=true;byId('connectPhone').hidden=true;byId('raceBtn').hidden=true;byId('onlineRoamBtn').hidden=true;byId('rematchBtn').hidden=true;
 byId('racePanel').hidden=false;byId('overlay').hidden=false;byId('pause').disabled=true;
 byId('title').textContent='Race a Friend';byId('time').textContent='';byId('action').textContent='Back';
 ensureRaceHostPeer();renderRacePanel();
}
function closeRacePanel(){
 byId('racePanel').hidden=true;
 if(raceReturn==='setup')setupRide();
 else if(raceReturn==='pause')dialog('pause');
 else resume();
}
let onlineReturn='setup';
function showOnlinePanel(){
 if(!FEATURES.onlineFreeRoam||!['setup','pause'].includes(gameState.mode))return;
 onlineReturn=gameState.mode;gameState.mode='online';syncRaceNameEditor();byId('pauseSettings').hidden=true;byId('pauseRadio').hidden=true;clearInput();updateEngine();
 byId('setup').hidden=true;byId('helpText').hidden=true;byId('garagePanel').hidden=true;byId('achievementsPanel').hidden=true;byId('phonePanel').hidden=true;byId('racePanel').hidden=true;byId('restart').hidden=true;byId('garageBtn').hidden=true;byId('badgesBtn').hidden=true;byId('connectPhone').hidden=true;byId('raceBtn').hidden=true;byId('onlineRoamBtn').hidden=true;byId('rematchBtn').hidden=true;if(byId('newGameBtn'))byId('newGameBtn').hidden=true;if(byId('startRaceBtn'))byId('startRaceBtn').hidden=true;
 byId('onlinePanel').hidden=false;byId('overlay').hidden=false;byId('pause').disabled=true;
 byId('title').textContent='Online Free Roam';byId('time').textContent='';byId('action').textContent='Back';
 if(!onlineState.joining&&!onlinePeer)ensureOnlineHostPeer();
 renderOnlinePanel();
}
function closeOnlinePanel(){
 byId('onlinePanel').hidden=true;
 if(onlineReturn==='setup')setupRide();
 else if(onlineReturn==='pause')dialog('pause');
 else resume();
}
function setupNetworkPanels(){
 byId('onlineRoamBtn').onclick=showOnlinePanel;
}
const PHONE_CDN={
 qr:'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js'
};
const loadedScripts=new Map();
function loadPeer(){
 return typeof RTCPeerConnection==='function'?import('peerjs'):Promise.reject(new Error('WebRTC unavailable'));
}
function loadExternalScript(src){
 if(loadedScripts.has(src))return loadedScripts.get(src);
 const p=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=src;s.async=true;
  const timer=setTimeout(()=>reject(new Error('Script load timeout')),6000);
  s.onload=()=>{clearTimeout(timer);resolve();};
  s.onerror=()=>{clearTimeout(timer);reject(new Error('Script load failed'));};
  document.head.appendChild(s);
 });
 loadedScripts.set(src,p);return p;
}
function makeRoomCode(){
 const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
 let code='';for(let i=0;i<4;i++)code+=chars[Math.floor(Math.random()*chars.length)];
 return code;
}
function setupMultiplayer(){
 phonePeer=null;
 phoneConn=null;
 roomCode=makeRoomCode();
 lastTelemetryAt=0;
 phonePeerState='idle';
 lastRenderedQrUrl='';
 laptopIp=(()=>{try{return cleanLaptopIp(localStorage.getItem(LAPTOP_IP_KEY)||'');}catch{return '';}})();
 byId('phoneIpInput').addEventListener('input',e=>onLaptopIpEdit(e.target.value));
 byId('raceIpInput').addEventListener('input',e=>onLaptopIpEdit(e.target.value));
 if(byId('onlineIpInput'))byId('onlineIpInput').addEventListener('input',e=>onLaptopIpEdit(e.target.value));
 wireCopyBtn('copyPhoneUrl1',()=>controllerUrlFor(1),'Copy P1');
 wireCopyBtn('copyPhoneUrl2',()=>controllerUrlFor(2),'Copy P2');
 // 2-Player Race (PeerJS)
 raceCode=makeRoomCode();
 racePeer=null;
 raceConn=null;
 gameState.raceWinner=null;
 lastRaceSend=0;
 byId('copyRaceUrl').onclick=()=>{
  const url=raceShareUrl(),btn=byId('copyRaceUrl');
  if(url&&navigator.clipboard&&navigator.clipboard.writeText){
   navigator.clipboard.writeText(url).then(()=>{btn.textContent='Copied!';setTimeout(()=>{btn.textContent='Copy Race Link';},1500);}).catch(()=>{});
  }
 };
 byId('raceJoinBtn').onclick=()=>joinRaceRoom(byId('raceJoinInput').value);
 byId('rematchBtn').onclick=()=>{
  if(!isTwoPlayer()&&raceConn&&raceConn.open)try{raceConn.send({type:'rematch'});}catch{}
  gameState.raceWinner=null;gameState.localWinner=null;startRide('race');
 };
 // Online Free Roam (PeerJS star topology, up to 4 players)
 onlineCode=makeRoomCode();
 onlinePeer=null;
 onlineHostConn=null;
 lastOnlineSend=0;
 onlineIdSeq=1;
 {
  const cBtn=byId('copyOnlineUrl');
  if(cBtn)cBtn.onclick=()=>{
   const url=onlineShareUrl();
   if(url&&navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(url).then(()=>{cBtn.textContent='Copied!';setTimeout(()=>{cBtn.textContent='Copy Room Link';},1500);}).catch(()=>{});
   }
  };
 }
 {
  const jBtn=byId('onlineJoinBtn'),lBtn=byId('leaveOnlineBtn'),name=byId('onlineName');
  if(name){
   name.maxLength=ONLINE_ROAM.maxNameLength;
   name.closest('label').hidden=!FEATURES.phoneOnlineRooms;
   name.onchange=()=>{
    settings.onlineName=cleanOnlineName(name.value,player||PERSONAL.name);
    name.value=settings.onlineName;
    settingsSave(SETTINGS.key,settings);
    broadcastOnlineMessage({type:'hello',id:onlineState.myId||'host',name:onlineName(),color:cleanOnlineColor(byId('paint').value)});
    renderOnlineRoster();
   };
  }
  if(jBtn)jBtn.onclick=()=>joinOnlineRoom(byId('onlineJoinInput').value);
  if(lBtn)lBtn.onclick=()=>leaveOnlineRoom(true);
 }
 window.__onlineTest={validateOnlineMessage,handleValidatedOnlineMessage,joinOnlineRoom,ensureOnlineHostPeer,leaveOnlineRoom,sendOnlineEmote,sendOnlineChat,state:onlineState,slots:onlineSlots};
}
const LAPTOP_IP_KEY='palwal-laptop-ip';
function isLocalhostOrigin(){return ['localhost','127.0.0.1','::1','[::1]'].includes(location.hostname);}
function cleanLaptopIp(raw){return String(raw||'').trim().replace(/^https?:\/\//i,'').split('/')[0].replace(/:\d+$/,'').trim();}
function buildShareUrl(relativeTarget){
 if(isLocalhostOrigin()){
  const ip=cleanLaptopIp(laptopIp);
  if(!ip)return '';
  const portPart=location.port?':'+location.port:'';
  return new URL(relativeTarget,'http://'+ip+portPart+location.pathname).href;
 }
 return new URL(relativeTarget,location.href).href;
}
function controllerPage(slotNum){
 return 'controller.html?'+(fuelServiceEnabled()?'fuelPhone=1&':'')+'room='+roomCode+'&player='+slotNum;
}
function controllerUrlFor(slotNum){return buildShareUrl(controllerPage(slotNum));}
function updateSlotBadge(badgeId,textId,slot){
 const b=byId(badgeId),t=byId(textId);
 if(!b||!t)return;
 b.classList.remove('on','wait');
 if(slot.connected){b.classList.add('on');t.textContent='P'+slot.num+': '+tr('connected');}
 else if(slot.reconnecting){b.classList.add('wait');t.textContent='P'+slot.num+': '+tr('Reconnecting...');}
 else{t.textContent='P'+slot.num+': '+tr('disconnected');}
}
function updatePhoneHud(){
 const enabled=FEATURES.phoneController&&PHONE_CONTROLLER.enabled;
 const el=byId('phoneStatus');
 el.hidden=!enabled;
 if(!enabled)return;
 updateSlotBadge('p1SlotBadge','p1StatusText',phoneSlots[1]);
 updateSlotBadge('p2SlotBadge','p2StatusText',phoneSlots[2]);
 if(gameState.mode==='phone')renderPhonePanelStatus();
}
function renderPhonePanelStatus(){
 const el=byId('phonePanelStatus');
 if(!el)return;
 const c1=phoneSlots[1].connected,c2=phoneSlots[2].connected;
 if(c1&&c2)el.textContent='Both phones connected! Tap Back to ride.';
 else if(c1||c2)el.textContent=tr('{0} connected — waiting for other phone or tap Back.',raceNames[c1?1:2]);
 else if(location.protocol==='file:')el.textContent='Opened via file:// — run an HTTP/HTTPS server so your phone can open controller.html.';
 else if(phonePeerState==='offline')el.textContent='Signalling unavailable (offline or PeerJS blocked). Keyboard still works.';
 else if(phonePeerState==='ready')el.textContent=fuelServiceEnabled()?'Scan a player QR to open the controller with fuel controls.':'Scan Player 1 / Player 2 QR or enter room code on controller.html.';
 else el.textContent='Connecting to PeerJS signalling...';
}
const qrCache=new Map();
function renderQrInto(qrId,url){
 const qrBox=byId(qrId);
 if(!url){qrCache.delete(qrId);qrBox.textContent='Enter your laptop IP above';return;}
 if(qrCache.get(qrId)===url&&qrBox.querySelector('canvas,img'))return;
 qrBox.textContent='Loading QR...';
 loadExternalScript(PHONE_CDN.qr).then(()=>{
  if(qrBox.hidden)return;
  if(typeof QRCode==='undefined'){qrBox.textContent='QR unavailable';return;}
  qrBox.innerHTML='';
  new QRCode(qrBox,{text:url,width:142,height:142,colorDark:'#19231f',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});
  qrCache.set(qrId,url);
 }).catch(()=>{qrBox.textContent='QR unavailable offline';});
}
function renderShareQrAndText(ids,url,placeholderUrl,code){
 const local=isLocalhostOrigin();
 byId(ids.warn).hidden=!local;
 byId(ids.ipRow).hidden=!local;
 const ipInput=byId(ids.ipInput);
 if(local&&ipInput.value!==laptopIp)ipInput.value=laptopIp;
 byId(ids.code).textContent=code;
 byId(ids.url).textContent=url||placeholderUrl;
 byId(ids.copy).disabled=!url;
 renderQrInto(ids.qr,url);
}
function renderPhonePanel(){
 const local=isLocalhostOrigin();
 byId('phoneLocalWarn').hidden=!local;
 byId('phoneIpRow').hidden=!local;
 const ipInput=byId('phoneIpInput');
 if(local&&ipInput.value!==laptopIp)ipInput.value=laptopIp;
 byId('phoneCode').textContent=roomCode;
 const portPart=location.port?':'+location.port:'';
 const u1=controllerUrlFor(1),u2=controllerUrlFor(2);
 byId('phoneUrl1').textContent=u1||('http://<laptop-ip>'+portPart+'/'+controllerPage(1));
 byId('phoneUrl2').textContent=u2||('http://<laptop-ip>'+portPart+'/'+controllerPage(2));
 byId('copyPhoneUrl1').disabled=!u1;byId('copyPhoneUrl2').disabled=!u2;
 renderQrInto('phoneQr1',u1);
 renderQrInto('phoneQr2',u2);
 renderPhonePanelStatus();
}
function onLaptopIpEdit(val){
 laptopIp=cleanLaptopIp(val);
 try{localStorage.setItem(LAPTOP_IP_KEY,laptopIp);}catch{}
 if(gameState.mode==='phone')renderPhonePanel();
 if(gameState.mode==='race')renderRacePanel();
 if(gameState.mode==='online')renderOnlinePanel();
}
function wireCopyBtn(btnId,getUrl,label){
 byId(btnId).onclick=()=>{
  const url=getUrl(),btn=byId(btnId);
  if(url&&navigator.clipboard&&navigator.clipboard.writeText){
   navigator.clipboard.writeText(url).then(()=>{btn.textContent='Copied!';setTimeout(()=>{btn.textContent=label;},1500);}).catch(()=>{});
  }
 };
}
function handlePhoneAction(act,slotNum=1){
 if(fuelServiceEnabled()&&gameState.mode==='ride'){
  const state=fuelStates[slotNum];
  if(act==='refuel'){state.phone=!state.phone;return;}
  if(act==='fuelGuide'){state.guide=!state.guide;return;}
  if(act==='fuelDelivery'){callFuelDelivery(slotNum);return;}
 }
 if(act==='radioNext'){if(FEATURES.radio)cycleRadio(1);return;}
 if(act==='radioOff'){if(FEATURES.radio)setRadioPower(false);return;}
 if(slotNum===1){
  if(act==='helmet'){setHelmetCam(!helmetView());}
  else if(act==='camera'){if(gameState.mode==='ride')cycleView();}
  else if(act==='time'){if(gameState.mode==='ride'&&FEATURES.timeOfDay)cycleDay();}
  else if(act==='horn'){soundHorn();}
  else if(act==='emoteWave'){if(FEATURES.onlineFreeRoam)sendOnlineEmote('wave');}
  else if(act==='walk'||act==='enterVehicle'){handleVehicleToggle(1);}
  else if(act==='resetRoad'){if(gameState.mode==='ride'&&FEATURES.resetToRoad)resetToRoad(1);}
  else if(act==='pause'){if(gameState.mode==='ride')dialog('pause');else if(gameState.mode==='pause')resume();}
  else if(act==='restart'){if(['ride','pause','done','setup'].includes(gameState.mode))startRide();}
 }else{
  if(act==='horn'){soundHorn(2);}
  else if(act==='enterVehicle'||act==='walk'){handleVehicleToggle(2);}
  else if(act==='resetRoad'){if(gameState.mode==='ride'&&FEATURES.resetToRoad)resetToRoad(2);}
  else if(act==='pause'){if(gameState.mode==='ride')dialog('pause');else if(gameState.mode==='pause')resume();}
  else if(act==='restart'){if(['ride','pause','done','setup'].includes(gameState.mode))startRide();}
 }
}
function sendPhoneEvent(eventName,slotNum=1){
 if(slotNum===1)vibrateGame(eventName);
 const slot=phoneSlots[slotNum];
 if(!FEATURES.phoneController||!PHONE_CONTROLLER.enabled||!slot||!slot.connected||!slot.conn||!slot.conn.open)return;
 try{slot.conn.send({type:'event',event:eventName});}catch{}
}
function sendPhoneTelemetry(force=false,now=performance.now()){
 if(!FEATURES.phoneController||!PHONE_CONTROLLER.enabled)return;
 const interval=1000/Math.max(1,PHONE_CONTROLLER.telemetryRate||5);
 if(!force&&now-lastTelemetryAt<interval)return;
 lastTelemetryAt=now;
 for(const num of [1,2]){
  const slot=phoneSlots[num];
  if(!slot.connected||!slot.conn||!slot.conn.open)continue;
  const spd=num===1?Math.round(Math.abs(gameState.velocity)*3.6):Math.round(Math.abs(p2.velocity)*3.6);
  const nit=num===1?nitroCharge:p2.nitro;
  const playerStunt=num===1?gameState.stunt:p2.stunt;
  const scr=playerStunt.total+(playerStunt.driftBank||0);
  const crsh=num===1?(gameState.stunt.crash>0):(p2.stunt.crash>0);
  try{
   slot.conn.send({
    type:'telemetry',player:num,color:raceColor(num),
    speed:spd,nitro:Number(nit.toFixed(3)),score:scr,mode: gameState.mode,walking:num===1?gameState.walking:false,crashed:crsh
   });
  }catch{}
 }
}
function disconnectPhoneSlot(slot,targetConn){
 if(!slot||(targetConn&&slot.conn!==targetConn))return;
 slot.conn=null;slot.connected=false;slot.reconnecting=slot.everConnected;
 resetPhoneSlotInputs(slot);
 if(slot.num===2){
  p2.velocity=0;gameState.p2Boosting=false;gameState.countdown=0;gameState.splitShadowsOff=false;
  if(gameState.mode!=='done'){
   if(gameState.p1FinishTime!==null)gameState.stunt.finish=false;
   gameState.p1FinishTime=null;p2.finishTime=null;gameState.localWinner=null;
  }else if(gameState.localWinner){byId('action').hidden=false;byId('rematchBtn').hidden=!raceState.connected;}
  follow(1);gameState.renderWorld();updateHud();
 }
 else if(!localPressed('KeyW','ArrowUp','KeyS','ArrowDown')){gameState.velocity=0;}
 updatePhoneHud();
}
function checkPhoneHealth(now){
 for(const num of [1,2]){
  const slot=phoneSlots[num];
  if(slot.connected&&(now-slot.lastAt>4000||!slot.conn?.open)){
   const stale=slot.conn;
   disconnectPhoneSlot(slot,stale);
   if(stale?.open)try{stale.close();}catch{}
  }
 }
}
function assignConnToSlot(conn,slotNum){
 const slot=phoneSlots[slotNum];
 if(!slot)return;
 const wasTwoPlayer=isTwoPlayer(),oldConn=slot.conn;
 slot.conn=conn;slot.connected=true;slot.everConnected=true;slot.reconnecting=false;slot.lastAt=performance.now();
 if(oldConn&&oldConn!==conn)try{oldConn.close();}catch{}
 resetPhoneSlotInputs(slot);
 if(slotNum===2&&!wasTwoPlayer){
  if(gameState.mode==='photo')exitPhoto();
  if(gameState.mode==='replay')endReplay();
  const activeMode=gameState.mode;
  if(['ride','pause','settings','help'].includes(activeMode)||
   (activeMode==='phone'&&phoneReturn==='pause')||
   (activeMode==='garage'&&garageReturn==='pause')||
   (activeMode==='badges'&&badgesReturn==='pause')||
   (activeMode==='race'&&raceReturn==='pause')){
   const overlayWasHidden=byId('overlay').hidden,pauseWasDisabled=byId('pause').disabled;
   const levels=snapshotVehicleFuel(),free=[fuelStates[1].freeUsed,fuelStates[2].freeUsed];
   reset();
   restoreVehicleFuel(levels,free);
   gameState.mode=activeMode;byId('overlay').hidden=overlayWasHidden;byId('pause').disabled=pauseWasDisabled;
  }
  p2Actor.visible=true;syncP2Pose();
  unlockAchievement('two_player');
  if(gameState.mode==='done'&&gameState.localWinner){byId('action').hidden=true;byId('rematchBtn').hidden=false;}
  follow(1);gameState.renderWorld();updateHud();
 }
 updatePhoneHud();
 try{
  conn.send({
   type:'config',player:slotNum,color:raceColor(slotNum),name:raceNames[slotNum],
   steerSensitivity:PHONE_CONTROLLER.steerSensitivity,deadZone:PHONE_CONTROLLER.deadZone,
   tiltDeadZoneDeg:PHONE_CONTROLLER.tiltDeadZoneDeg,tiltMaxDeg:PHONE_CONTROLLER.tiltMaxDeg,sendRate:PHONE_CONTROLLER.sendRate,
   tiltSensitivity:settings.tilt,invertTilt:settings.invert,language:settings.language
  });
 }catch{}
 sendPhoneTelemetry(true);
}
function ensurePhonePeer(){
 if(!FEATURES.phoneController||!PHONE_CONTROLLER.enabled)return;
 if(phonePeer&&!phonePeer.destroyed)return;
 if(navigator.onLine===false){phonePeerState='offline';updatePhoneHud();return;}
 phonePeerState='loading';
 loadPeer().then(({Peer})=>{
  if(phonePeer&&!phonePeer.destroyed)return;
  const peer=new Peer(PHONE_CONTROLLER.roomPrefix+roomCode,PHONE_CONTROLLER.peerOptions);
  phonePeer=peer;
  peer.on('open',()=>{phonePeerState='ready';updatePhoneHud();});
  peer.on('connection',conn=>{
   let assignedSlot=0;
   conn.on('data',msg=>{
    if(!msg||typeof msg!=='object')return;
    if(!assignedSlot){
     if(msg.type!=='hello'&&msg.type!=='input')return;
     const slot=msg.player===2?2:msg.player===1?1:(phoneSlots[1].connected?2:1);
     if(slot===2&&!canSplitScreen()){conn.close();return;}
     assignedSlot=slot;
     if(msg.type==='hello'&&typeof msg.name==='string'){
      raceNames[assignedSlot]=cleanRaceName(msg.name,assignedSlot);
      settingsSave(raceNamesKey,raceNames);syncRaceNames();
     }
     assignConnToSlot(conn,assignedSlot);
    }
    const slot=phoneSlots[assignedSlot||1];
    if(slot.conn!==conn)return;
    slot.lastAt=performance.now();
    if(msg.type==='name'&&typeof msg.name==='string')setRaceName(slot.num,msg.name);
    if(msg.type==='input'){
     slot.steer=clamp(Number(msg.steer)||0,-1,1);
     slot.gas=msg.gas?1:0;slot.brake=msg.brake?1:0;slot.nitro=msg.nitro?1:0;slot.jump=msg.jump?1:0;
     slot.wheelie=msg.wheelie?1:0;slot.flipFront=msg.flipFront?1:0;slot.flipBack=msg.flipBack?1:0;
     slot.rollL=msg.rollL?1:0;slot.rollR=msg.rollR?1:0;
     if(slot.jump&&!slot.prevJump&&gameState.mode==='ride'&&(!isTwoPlayer()||gameState.countdown<=0)){
      if(slot.num===1&&!gameState.walking){unlockEngine();gameState.jumpQueued=true;}
      else if(slot.num===2){unlockEngine();p2.jumpQueued=true;}
     }
     slot.prevJump=Boolean(slot.jump);
     if(gameState.mode==='ride'&&(slot.gas||slot.brake||slot.nitro||slot.wheelie))unlockEngine();
     if(Array.isArray(msg.actions))for(const act of msg.actions)handlePhoneAction(act,slot.num);
    }
   });
   const onEnd=()=>{if(assignedSlot)disconnectPhoneSlot(phoneSlots[assignedSlot],conn);};
   conn.on('close',onEnd);conn.on('error',onEnd);
  });
  peer.on('disconnected',()=>{
   if(!peer.destroyed)setTimeout(()=>{if(!peer.destroyed&&peer.disconnected)try{peer.reconnect();}catch{}},1500);
  });
  peer.on('error',err=>{
   if(err&&err.type==='unavailable-id'){
    roomCode=makeRoomCode();qrCache.clear();
    try{peer.destroy();}catch{}
    phonePeer=null;ensurePhonePeer();
    if(gameState.mode==='phone')renderPhonePanel();
   }else{
    phonePeerState='offline';updatePhoneHud();
   }
  });
 }).catch(()=>{phonePeerState='offline';updatePhoneHud();});
}
const raceState={connected:false,status:'Share link or enter a friend\'s code.',tx:0,ty:.94,tz:0,tyaw:0,tpitch:0,troll:0,oppName:'Friend',oppColor:RACE.defaultOpponentColor,hasPose:false};
function raceShareUrl(){return buildShareUrl('index.html?join='+raceCode);}
function renderRacePanel(){
 const url=raceShareUrl();
 renderShareQrAndText(
  {warn:'raceLocalWarn',ipRow:'raceIpRow',ipInput:'raceIpInput',qr:'raceQr',url:'raceUrl',code:'raceCode',copy:'copyRaceUrl'},
  url,'http://<laptop-ip>'+(location.port?':'+location.port:'')+'/index.html?join='+raceCode,raceCode
 );
 byId('racePanelStatus').textContent=raceState.connected?tr('Connected to {0}!',raceState.oppName):raceState.status;
}
function attachRaceConn(conn,joining=false){
 if(raceConn&&raceConn!==conn)try{raceConn.close();}catch{}
 raceConn=conn;
 conn.on('open',()=>{
  if(raceConn!==conn)return;
  raceState.connected=true;raceState.hasPose=false;raceState.status='Connected to friend!';
  if(opponentActor)opponentActor.visible=true;
  const myColor=byId('paint').value||PERSONAL.bike;
  try{conn.send({type:'hello',name:player||PERSONAL.name,color:myColor});}catch{}
  if(gameState.mode==='race')renderRacePanel();
  showToast('Race connected! Start riding!');
 });
 conn.on('data',msg=>{
  if(raceConn!==conn||!msg||typeof msg!=='object')return;
  if(msg.type==='hello'){
   raceState.oppName=String(msg.name||'Friend').slice(0,20);
   raceState.oppColor=msg.color||RACE.defaultOpponentColor;
   if(window.__updateOppVisuals)window.__updateOppVisuals(raceState.oppName,raceState.oppColor);
   if(gameState.mode==='race')renderRacePanel();
  }else if(msg.type==='state'){
   raceState.tx=Number(msg.x)||0;raceState.ty=Number(msg.y)||pivotY;raceState.tz=Number(msg.z)||0;
   raceState.tyaw=Number(msg.yaw)||0;raceState.tpitch=Number(msg.pitch)||0;raceState.troll=Number(msg.roll)||0;
   if(!raceState.hasPose&&opponentActor){
    opponentActor.x=raceState.tx;opponentActor.y=raceState.ty;opponentActor.z=raceState.tz;
    opponentActor.yaw=raceState.tyaw;opponentActor.pitch=raceState.tpitch;opponentActor.roll=raceState.troll;
    raceState.hasPose=true;
   }
   if(opponentActor)opponentActor.visible=true;
  }else if(msg.type==='win'&&!gameState.raceWinner&&gameState.gameMode==='race'){
   gameState.raceWinner=String(msg.name||raceState.oppName);
   dialog('done',gameState.raceWinner+' wins!');
  }else if(msg.type==='rematch'){
   gameState.raceWinner=null;startRide('race');showToast('Rematch started!');
  }
 });
 const onClose=()=>{
  if(raceConn!==conn)return;
  raceConn=null;raceState.connected=false;raceState.hasPose=false;raceState.status='Friend disconnected.';
  if(opponentActor)opponentActor.visible=false;
  if(gameState.mode==='race')renderRacePanel();
 };
 conn.on('close',onClose);conn.on('error',onClose);
}
function ensureRaceHostPeer(){
 if(!FEATURES.race)return;
 if(racePeer&&!racePeer.destroyed)return;
 raceState.status='Connecting race room...';
 loadPeer().then(({Peer})=>{
  if(racePeer&&!racePeer.destroyed)return;
  const peer=new Peer(RACE.prefix+raceCode,PHONE_CONTROLLER.peerOptions);
  racePeer=peer;
  peer.on('open',()=>{raceState.status=tr('Waiting for friend to join {0}...',raceCode);if(gameState.mode==='race')renderRacePanel();});
  peer.on('connection',attachRaceConn);
  peer.on('error',err=>{
   if(err&&err.type==='unavailable-id'){
    raceCode=makeRoomCode();try{peer.destroy();}catch{} racePeer=null;ensureRaceHostPeer();
    if(gameState.mode==='race')renderRacePanel();
   }else{
    raceState.status='Race signalling error.';if(gameState.mode==='race')renderRacePanel();
   }
  });
 }).catch(()=>{raceState.status='Offline — PeerJS unavailable.';if(gameState.mode==='race')renderRacePanel();});
}
function joinRaceRoom(code){
 const clean=String(code||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);
 if(!FEATURES.race||clean.length!==4)return;
 raceState.status=tr('Joining {0}...',clean);
 if(gameState.mode==='race')renderRacePanel();
 loadPeer().then(({Peer})=>{
  if(racePeer&&!racePeer.destroyed)try{racePeer.destroy();}catch{}
  const peer=new Peer(PHONE_CONTROLLER.peerOptions);
  racePeer=peer;
  peer.on('open',()=>{
   const conn=peer.connect(RACE.prefix+clean,{reliable:false});
   attachRaceConn(conn,true);
  });
  peer.on('error',()=>{raceState.status=tr('Could not join room {0}.',clean);if(gameState.mode==='race')renderRacePanel();});
 }).catch(()=>{raceState.status='Offline — PeerJS unavailable.';if(gameState.mode==='race')renderRacePanel();});
}
function sendRaceWin(winnerName,time){
 if(raceConn&&raceConn.open)try{raceConn.send({type:'win',name:winnerName,time});}catch{}
}
function updateRace(dt,now){
 if(!FEATURES.race||!raceState.connected)return;
 const interval=1000/Math.max(5,RACE.sendRate);
 if(raceConn&&raceConn.open&&now-lastRaceSend>=interval){
  lastRaceSend=now;
  try{
   raceConn.send({
    type:'state',x:gameState.posX,y:poseHeight()+.065,z:gameState.posZ,
    yaw:-gameState.heading-gameState.stunt.yaw,pitch:gameState.stunt.pitch,roll:gameState.lean+gameState.stunt.roll,speed:gameState.velocity
   });
  }catch{}
 }
 if(opponentActor&&raceState.hasPose){
  const k=1-Math.exp(-RACE.interpRate*dt);
  opponentActor.x=mix(opponentActor.x,raceState.tx,k);
  opponentActor.y=mix(opponentActor.y,raceState.ty,k);
  opponentActor.z=mix(opponentActor.z,raceState.tz,k);
  opponentActor.yaw+=Math.atan2(Math.sin(raceState.tyaw-opponentActor.yaw),Math.cos(raceState.tyaw-opponentActor.yaw))*k;
  opponentActor.pitch=mix(opponentActor.pitch,raceState.tpitch,k);
  opponentActor.roll=mix(opponentActor.roll,raceState.troll,k);
 }
}
const onlineClientConns=new Map();
const onlineState={connected:false,isHost:false,joining:false,myId:'',status:'Share link or enter a friend\'s code (up to 4 riders).'};
const _roamStateMsg={type:'state',id:'',x:0,y:.94,z:0,yaw:0,pitch:0,roll:0,speed:0,vehicle:'motorcycle'};
function cleanOnlineName(value,fallback='Friend'){
 return (typeof value==='string'?value.replace(/[<>&"'\x00-\x1f\x7f]/g,'').trim().slice(0,ONLINE_ROAM.maxNameLength).trim():'')||fallback;
}
function onlineName(){return cleanOnlineName(FEATURES.phoneOnlineRooms&&settings.onlineName||player||PERSONAL.name,'Rider');}
function cleanOnlineColor(value,fallback='#ff9f43'){
 return typeof value==='string'&&/^#[0-9a-fA-F]{6}$/.test(value)?value:fallback;
}
function onlineShareUrl(){return buildShareUrl('index.html?room='+onlineCode);}
function getOnlineEmote(id){return ONLINE_ROAM.emotes.find(e=>e.id===id)||null;}
function formatSlotTag(slot){
 const nowSec=performance.now()/1000;
 const em=slot.emoteUntil>nowSec?getOnlineEmote(slot.emoteId):null;
 if(slot.chatUntil>nowSec&&slot.chatText)return (em?em.icon+' ':'')+slot.name+': '+slot.chatText;
 if(em)return em.icon+' '+slot.name;
 return slot.name||'Friend';
}
function syncOnlineCommBar(){
 const bar=byId('onlineCommBar');
 if(!bar)return;
 if(FEATURES.onlineFreeRoam&&bar.childElementCount===0){
  for(const em of ONLINE_ROAM.emotes){
   const b=document.createElement('button');b.type='button';b.dataset.emote=em.id;
   b.textContent=em.key+' '+em.icon+' '+em.label;
   b.onclick=()=>sendOnlineEmote(em.id);bar.appendChild(b);
  }
  ONLINE_ROAM.phrases.forEach((ph,idx)=>{
   const b=document.createElement('button');b.type='button';b.dataset.phrase=String(idx);
   b.textContent=ph.key+' '+ph.text;
   b.onclick=()=>sendOnlineChat(idx);bar.appendChild(b);
  });
 }
 bar.hidden=!(FEATURES.onlineFreeRoam&&onlineState.connected);
}
function renderOnlineRoster(){
 const hudEl=byId('onlineRoster'),listEl=byId('onlinePlayers');
 if(hudEl){
  hudEl.textContent='';
  if(FEATURES.onlineFreeRoam&&onlineState.connected){
   const myColor=cleanOnlineColor(byId('paint').value,PERSONAL.bike);
   const makeChip=(label,col)=>{
    const chip=document.createElement('span');chip.className='online-chip';
    const dot=document.createElement('span');dot.className='online-dot';dot.style.background=col;
    const txt=document.createElement('span');txt.textContent=label;
    chip.append(dot,txt);return chip;
   };
   hudEl.appendChild(makeChip(onlineName()+' (You)',myColor));
   for(const s of onlineSlots)if(s.active)hudEl.appendChild(makeChip(formatSlotTag(s),s.color||s.slotColor));
   hudEl.hidden=false;
  }else hudEl.hidden=true;
 }
 if(listEl){
  listEl.textContent='';
  const count=1+onlineSlots.filter(s=>s.active).length;
  const liMe=document.createElement('li');
  const meLeft=document.createElement('span');meLeft.textContent=onlineName()+' (You · '+count+'/'+ONLINE_ROAM.maxPlayers+')';
  const meRole=document.createElement('span');meRole.textContent=onlineState.isHost?'HOST':(onlineState.connected?'JOINED':'SOLO');
  liMe.append(meLeft,meRole);listEl.appendChild(liMe);
  for(const s of onlineSlots){
   if(!s.active)continue;
   const li=document.createElement('li');
   const left=document.createElement('span');left.style.display='inline-flex';left.style.alignItems='center';left.style.gap='6px';
   const dot=document.createElement('span');dot.className='online-dot';dot.style.background=s.color||s.slotColor;
   const nm=document.createElement('span');nm.textContent=s.name||'Friend';
   left.append(dot,nm);
   const right=document.createElement('span');right.textContent='ONLINE';
   li.append(left,right);listEl.appendChild(li);
  }
 }
 syncOnlineCommBar();
}
function renderOnlinePanel(){
 const name=byId('onlineName');if(name&&name!==document.activeElement)name.value=onlineName();
 if(!byId('onlinePanel'))return;
 const url=onlineShareUrl();
 renderShareQrAndText(
  {warn:'onlineLocalWarn',ipRow:'onlineIpRow',ipInput:'onlineIpInput',qr:'onlineQr',url:'onlineUrl',code:'onlineCode',copy:'copyOnlineUrl'},
  url,'http://<laptop-ip>'+(location.port?':'+location.port:'')+'/index.html?room='+onlineCode,onlineCode
 );
 if(byId('leaveOnlineBtn'))byId('leaveOnlineBtn').hidden=!onlineState.connected&&!onlineState.joining;
 if(byId('onlinePanelStatus'))byId('onlinePanelStatus').textContent=onlineState.status;
 renderOnlineRoster();
}
function allocateOnlineSlot(peerId,name,color){
 const existing=onlineSlots.find(s=>s.active&&s.peerId===peerId);
 if(existing){
  if(name)existing.name=cleanOnlineName(name,existing.name||'Friend');
  if(color)existing.color=cleanOnlineColor(color,existing.slotColor);
  if(window.__updateOnlineVisuals)window.__updateOnlineVisuals(existing.index,formatSlotTag(existing),existing.color);
  return existing;
 }
 const free=onlineSlots.find(s=>!s.active);
 if(!free)return null;
 free.active=true;free.peerId=peerId;
 free.name=cleanOnlineName(name,'Friend');
 free.color=cleanOnlineColor(color,free.slotColor);
 free.hasPose=false;free.lastSeen=performance.now();
 free.emoteId='';free.emoteUntil=0;free.chatText='';free.chatUntil=0;
 free.actor.visible=true;
 if(window.__updateOnlineVisuals)window.__updateOnlineVisuals(free.index,formatSlotTag(free),free.color);
 renderOnlineRoster();
 return free;
}
function releaseOnlineSlot(peerId){
 const slot=onlineSlots.find(s=>s.active&&s.peerId===peerId);
 if(!slot)return;
 slot.active=false;slot.peerId='';slot.hasPose=false;slot.emoteUntil=0;slot.chatUntil=0;
 slot.actor.visible=false;
 renderOnlineRoster();
 if(gameState.mode==='online')renderOnlinePanel();
}
function clearAllOnlineSlots(){
 for(const s of onlineSlots){
  s.active=false;s.peerId='';s.hasPose=false;s.emoteUntil=0;s.chatUntil=0;
  s.actor.visible=false;
 }
 renderOnlineRoster();
}
function cleanOnlineId(value){
 return typeof value==='string'&&/^[a-zA-Z0-9_-]+$/.test(value)?value.slice(0,ONLINE_ROAM.roomIdLength):'';
}
function validateOnlineMessage(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const keys=Object.keys(raw);
 if(keys.length>12)return null;
 for(const k of keys)if(k==='__proto__'||k==='constructor'||k==='prototype')return null;
 try{if(JSON.stringify(raw).length>ONLINE_ROAM.maxMessageBytes)return null;}catch{return null;}
 if(typeof raw.type!=='string'||!ONLINE_ROAM.allowedTypes.includes(raw.type))return null;
 const maxR=WORLD.radius+ONLINE_ROAM.positionMargin;
 if(raw.type==='hello'){
  return {type:'hello',id:cleanOnlineId(raw.id),name:cleanOnlineName(raw.name,'Friend'),color:cleanOnlineColor(raw.color,'#ff9f43')};
 }
 if(raw.type==='state'){
  const {x,y,z,yaw,pitch,roll,speed}=raw;
  if(![x,y,z,yaw].every(Number.isFinite))return null;
  return {
   type:'state',id:cleanOnlineId(raw.id),
   x:clamp(x,WORLD.center[0]-maxR,WORLD.center[0]+maxR),
   y:clamp(y,ONLINE_ROAM.minY,ONLINE_ROAM.maxY),
   z:clamp(z,WORLD.center[1]-maxR,WORLD.center[1]+maxR),
   yaw:clamp(yaw,-Math.PI,Math.PI),
   pitch:Number.isFinite(pitch)?clamp(pitch,-Math.PI,Math.PI):0,
   roll:Number.isFinite(roll)?clamp(roll,-Math.PI,Math.PI):0,
   speed:Number.isFinite(speed)?clamp(speed,ONLINE_ROAM.minSpeed,ONLINE_ROAM.maxSpeed):0,
   vehicle:raw.vehicle==='foot'||typeof raw.vehicle==='string'&&Object.prototype.hasOwnProperty.call(VEHICLES.types,raw.vehicle)?raw.vehicle:'motorcycle'
  };
 }
 if(raw.type==='emote'){
  const em=getOnlineEmote(raw.emoteId);if(!em)return null;
  return {type:'emote',id:cleanOnlineId(raw.id),emoteId:em.id};
 }
 if(raw.type==='chat'){
  if(!Number.isInteger(raw.phraseIndex)||raw.phraseIndex<0||raw.phraseIndex>=ONLINE_ROAM.phrases.length)return null;
  return {type:'chat',id:cleanOnlineId(raw.id),phraseIndex:raw.phraseIndex};
 }
 if(raw.type==='leave'){
  return {type:'leave',id:cleanOnlineId(raw.id)};
 }
 if(raw.type==='roomFull'){return {type:'roomFull'};}
 if(raw.type==='welcome'){
  const outRoster=[];
  if(Array.isArray(raw.roster)){
   for(const item of raw.roster.slice(0,ONLINE_ROAM.maxPlayers)){
    if(item&&typeof item==='object'&&cleanOnlineId(item.id)){
     outRoster.push({id:cleanOnlineId(item.id),name:cleanOnlineName(item.name,'Friend'),color:cleanOnlineColor(item.color,'#ff9f43')});
    }
   }
  }
  return {type:'welcome',myId:cleanOnlineId(raw.myId),roster:outRoster};
 }
 return null;
}
function playHornPattern(){
 soundHorn(1);
 setTimeout(()=>{if(engine&&engine.context.state==='running')playHorn(engine.context.currentTime,1);},170);
}
function handleValidatedOnlineMessage(senderId,msg){
 const fromId=senderId||msg.id;
 if(msg.type==='roomFull'){
  onlineState.status='Room is full (max '+ONLINE_ROAM.maxPlayers+' riders).';
  leaveOnlineRoom(false);
  if(gameState.mode==='online')renderOnlinePanel();
  return;
 }
 if(msg.type==='welcome'){
  onlineState.myId=msg.myId||onlineState.myId;
  onlineState.connected=true;onlineState.joining=false;
  for(const r of msg.roster){
   if(r.id===onlineState.myId)continue;
   allocateOnlineSlot(r.id,r.name,r.color);
  }
  onlineState.status='Connected in Free Roam!';
  renderOnlineRoster();
  if(gameState.mode==='online')renderOnlinePanel();
  return;
 }
 if(!fromId||fromId===onlineState.myId)return;
 if(msg.type==='hello'){
  const slot=allocateOnlineSlot(fromId,msg.name,msg.color);
  if(slot)onlineState.connected=true;
  if(gameState.mode==='online')renderOnlinePanel();
  return;
 }
 if(msg.type==='leave'){releaseOnlineSlot(fromId);return;}
 const slot=onlineSlots.find(s=>s.active&&s.peerId===fromId)||allocateOnlineSlot(fromId,'Friend',ONLINE_ROAM.tagColors[0]);
 if(!slot)return;
 slot.lastSeen=performance.now();
 if(msg.type==='state'){
  if(FEATURES.phoneOnlineRooms&&msg.vehicle!==slot.vehicle){
   slot.vehicle=msg.vehicle;
   for(const p of slot.actor.parts){
    p.visible=!p.vehicleBody||p.vehicleBody===msg.vehicle;
    if(p.actorMesh)p.actorMesh.visible=p.visible;
   }
  }
  slot.tx=msg.x;slot.ty=msg.y;slot.tz=msg.z;slot.tyaw=msg.yaw;slot.tpitch=msg.pitch;slot.troll=msg.roll;
  if(!slot.hasPose){
   slot.actor.x=msg.x;slot.actor.y=msg.y;slot.actor.z=msg.z;
   slot.actor.yaw=msg.yaw;slot.actor.pitch=msg.pitch;slot.actor.roll=msg.roll;
   slot.hasPose=true;
  }
  slot.actor.visible=true;
 }else if(msg.type==='emote'){
  const em=getOnlineEmote(msg.emoteId);if(!em)return;
  slot.emoteId=em.id;slot.emoteUntil=performance.now()/1000+ONLINE_ROAM.emoteSeconds;
  if(window.__updateOnlineVisuals)window.__updateOnlineVisuals(slot.index,formatSlotTag(slot),slot.color);
  renderOnlineRoster();
  showToast(slot.name+' '+em.icon+' '+em.label,2.2);
  if(em.id==='horn')playHornPattern();
 }else if(msg.type==='chat'){
  const ph=ONLINE_ROAM.phrases[msg.phraseIndex];if(!ph)return;
  slot.chatText=ph.text;slot.chatUntil=performance.now()/1000+ONLINE_ROAM.chatSeconds;
  if(window.__updateOnlineVisuals)window.__updateOnlineVisuals(slot.index,formatSlotTag(slot),slot.color);
  renderOnlineRoster();
  showToast(slot.name+': '+ph.text,2.8);
 }
}
function broadcastOnlineMessage(msg,excludePeerId=''){
 if(onlineState.isHost){
  for(const [cid,conn] of onlineClientConns){
   if(cid===excludePeerId||!conn||!conn.open)continue;
   try{conn.send(msg);}catch{}
  }
 }else if(onlineHostConn&&onlineHostConn.open){
  try{onlineHostConn.send(msg);}catch{}
 }
}
function buildHostRoster(){
 const list=[{id:'host',name:onlineName(),color:cleanOnlineColor(byId('paint').value,PERSONAL.bike)}];
 for(const s of onlineSlots)if(s.active)list.push({id:s.peerId,name:s.name,color:s.color});
 return list;
}
function attachOnlineHostClient(conn){
 if(onlineClientConns.size>=ONLINE_ROAM.maxPlayers-1){
  conn.on('open',()=>{try{conn.send({type:'roomFull'});}catch{} setTimeout(()=>{try{conn.close();}catch{}},80);});
  return;
 }
 const cid='c'+(onlineIdSeq++);
 onlineClientConns.set(cid,conn);
 conn.on('open',()=>{
  if(!onlineClientConns.has(cid))return;
  onlineState.isHost=true;onlineState.connected=true;onlineState.myId='host';
  allocateOnlineSlot(cid,'Friend',ONLINE_ROAM.tagColors[onlineSlots.findIndex(s=>!s.active)%3]);
  const roster=buildHostRoster();
  try{conn.send({type:'welcome',myId:cid,roster});}catch{}
  onlineState.status='Hosting room '+onlineCode+' ('+roster.length+'/'+ONLINE_ROAM.maxPlayers+')';
  if(gameState.mode==='online')renderOnlinePanel();
  showToast('Friend joined Free Roam!');
 });
 conn.on('data',raw=>{
  const msg=validateOnlineMessage(raw);
  if(!msg||!onlineClientConns.has(cid)||msg.type==='welcome'||msg.type==='roomFull')return;
  if(msg.type==='leave'){conn.close();return;}
  msg.id=cid;
  handleValidatedOnlineMessage(cid,msg);
  broadcastOnlineMessage(msg,cid);
 });
 const onDrop=()=>{
  if(!onlineClientConns.has(cid))return;
  onlineClientConns.delete(cid);
  releaseOnlineSlot(cid);
  broadcastOnlineMessage({type:'leave',id:cid},cid);
  onlineState.status='Hosting room '+onlineCode+' ('+(1+onlineSlots.filter(s=>s.active).length)+'/'+ONLINE_ROAM.maxPlayers+')';
  if(gameState.mode==='online')renderOnlinePanel();
 };
 conn.on('close',onDrop);conn.on('error',onDrop);
}
function attachOnlineToHost(conn,cleanCode){
 onlineHostConn=conn;onlineState.isHost=false;onlineState.joining=true;
 conn.on('open',()=>{
  if(onlineHostConn!==conn)return;
  onlineState.connected=true;onlineState.joining=false;
  const myColor=cleanOnlineColor(byId('paint').value,PERSONAL.bike);
  try{conn.send({type:'hello',name:onlineName(),color:myColor});}catch{}
  onlineState.status='Connected to room '+cleanCode+'!';
  renderOnlineRoster();
  if(gameState.mode==='online')renderOnlinePanel();
  showToast('Joined Free Roam room '+cleanCode+'!');
 });
 conn.on('data',raw=>{
  const msg=validateOnlineMessage(raw);
  if(!msg)return;
  handleValidatedOnlineMessage(msg.id||'host',msg);
 });
 const onClose=()=>{
  if(onlineHostConn!==conn)return;
  onlineHostConn=null;onlineState.connected=false;onlineState.joining=false;
  clearAllOnlineSlots();
  onlineState.status='Disconnected from Free Roam room.';
  if(gameState.mode==='online')renderOnlinePanel();
 };
 conn.on('close',onClose);conn.on('error',onClose);
}
let onlineAttempt=0;
function ensureOnlineHostPeer(){
 if(!FEATURES.onlineFreeRoam||(!FEATURES.phoneOnlineRooms&&handheldPhone))return;
 if(onlinePeer&&!onlinePeer.destroyed)return;
 const attempt=++onlineAttempt;
 onlineState.isHost=true;onlineState.myId='host';onlineState.status='Connecting Free Roam room...';
 loadPeer().then(({Peer})=>{
  if(attempt!==onlineAttempt||(onlinePeer&&!onlinePeer.destroyed))return;
  const peer=new Peer(ONLINE_ROAM.prefix+onlineCode,PHONE_CONTROLLER.peerOptions);
  onlinePeer=peer;
  peer.on('open',()=>{if(attempt!==onlineAttempt)return;onlineState.status='Room '+onlineCode+' ready (1/'+ONLINE_ROAM.maxPlayers+').';if(gameState.mode==='online')renderOnlinePanel();});
  peer.on('connection',conn=>{if(attempt===onlineAttempt)attachOnlineHostClient(conn);else conn.close();});
  peer.on('error',err=>{
   if(attempt!==onlineAttempt)return;
   if(err&&err.type==='unavailable-id'){
    onlineCode=makeRoomCode();try{peer.destroy();}catch{} onlinePeer=null;ensureOnlineHostPeer();
    if(gameState.mode==='online')renderOnlinePanel();
   }else{
    onlineState.status='Free Roam signalling error.';if(gameState.mode==='online')renderOnlinePanel();
   }
  });
 }).catch(()=>{if(attempt!==onlineAttempt)return;onlineState.status='Offline — PeerJS unavailable.';if(gameState.mode==='online')renderOnlinePanel();});
}
function joinOnlineRoom(code){
 const clean=String(code||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);
 if(!FEATURES.onlineFreeRoam||(!FEATURES.phoneOnlineRooms&&handheldPhone)||clean.length!==4)return;
 leaveOnlineRoom(false);
 const attempt=onlineAttempt;
 onlineCode=clean;onlineState.isHost=false;onlineState.joining=true;onlineState.status=tr('Joining {0}...',clean);
 if(gameState.mode==='online')renderOnlinePanel();
 loadPeer().then(({Peer})=>{
  if(attempt!==onlineAttempt)return;
  const peer=new Peer(PHONE_CONTROLLER.peerOptions);
  onlinePeer=peer;
  peer.on('open',()=>{
   if(attempt!==onlineAttempt)return;
   const conn=peer.connect(ONLINE_ROAM.prefix+clean,{reliable:false});
   attachOnlineToHost(conn,clean);
  });
  peer.on('error',()=>{if(attempt!==onlineAttempt)return;onlineState.joining=false;onlineState.status='Could not join room '+clean+'.';if(gameState.mode==='online')renderOnlinePanel();});
 }).catch(()=>{if(attempt!==onlineAttempt)return;onlineState.joining=false;onlineState.status='Offline — PeerJS unavailable.';if(gameState.mode==='online')renderOnlinePanel();});
}
function leaveOnlineRoom(restartHost=true){
 onlineAttempt++;
 for(const conn of onlineClientConns.values())try{conn.close();}catch{}
 onlineClientConns.clear();
 if(onlineHostConn)try{onlineHostConn.close();}catch{}
 onlineHostConn=null;
 if(onlinePeer&&!onlinePeer.destroyed)try{onlinePeer.destroy();}catch{}
 onlinePeer=null;
 onlineState.connected=false;onlineState.joining=false;onlineState.isHost=false;onlineState.myId='';
 clearAllOnlineSlots();
 onlineState.status='Left room.';
 if(restartHost){onlineCode=makeRoomCode();ensureOnlineHostPeer();}
 if(gameState.mode==='online')renderOnlinePanel();
}
function sendOnlineEmote(emoteId){
 const em=getOnlineEmote(emoteId);if(!em)return;
 if(em.id==='horn')playHornPattern();
 showToast(em.icon+' '+em.label,2);
 if(!FEATURES.onlineFreeRoam||!onlineState.connected)return;
 broadcastOnlineMessage({type:'emote',id:onlineState.myId||'host',emoteId:em.id});
}
function sendOnlineChat(phraseIndex){
 const ph=ONLINE_ROAM.phrases[phraseIndex];if(!ph)return;
 showToast(onlineName()+': '+ph.text,2.4);
 if(!FEATURES.onlineFreeRoam||!onlineState.connected)return;
 broadcastOnlineMessage({type:'chat',id:onlineState.myId||'host',phraseIndex});
}
function updateOnlineRoam(dt,now){
 if(!FEATURES.onlineFreeRoam||!onlineState.connected)return;
 const interval=1000/Math.max(5,ONLINE_ROAM.sendRate);
 if(now-lastOnlineSend>=interval){
  lastOnlineSend=now;
  _roamStateMsg.id=onlineState.myId||'host';
  _roamStateMsg.x=playerX();_roamStateMsg.z=playerZ();
  const walking=FEATURES.phoneOnlineRooms&&gameState.walking;
  _roamStateMsg.y=walking?roadHeight(_roamStateMsg.x,_roamStateMsg.z)+pivotY:poseHeight()+.065;
  const yaw=-playerYaw()-(walking?0:gameState.stunt.yaw);
  _roamStateMsg.yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));
  _roamStateMsg.pitch=walking?0:gameState.stunt.pitch;_roamStateMsg.roll=walking?0:gameState.lean+gameState.stunt.roll;
  _roamStateMsg.speed=gameState.velocity;
  _roamStateMsg.vehicle=FEATURES.phoneOnlineRooms?(walking?'foot':p1.vehicleType||'motorcycle'):'motorcycle';
  broadcastOnlineMessage(_roamStateMsg);
 }
 const k=1-Math.exp(-ONLINE_ROAM.interpRate*dt),nowSec=now/1000;
 for(let i=0;i<onlineSlots.length;i++){
  const s=onlineSlots[i];
  if(!s.active)continue;
  if(now-s.lastSeen>ONLINE_ROAM.staleMs){releaseOnlineSlot(s.peerId);continue;}
  if(s.hasPose){
   const a=s.actor;
   a.x=mix(a.x,s.tx,k);a.y=mix(a.y,s.ty,k);a.z=mix(a.z,s.tz,k);
   a.yaw+=Math.atan2(Math.sin(s.tyaw-a.yaw),Math.cos(s.tyaw-a.yaw))*k;
   a.pitch=mix(a.pitch,s.tpitch,k);a.roll=mix(a.roll,s.troll,k);
  }
  if(s.emoteUntil>0&&s.emoteUntil<=nowSec){
   s.emoteUntil=0;s.emoteId='';
   if(window.__updateOnlineVisuals)window.__updateOnlineVisuals(s.index,formatSlotTag(s),s.color);
   renderOnlineRoster();
  }
  if(s.chatUntil>0&&s.chatUntil<=nowSec){
   s.chatUntil=0;s.chatText='';
   if(window.__updateOnlineVisuals)window.__updateOnlineVisuals(s.index,formatSlotTag(s),s.color);
   renderOnlineRoster();
  }
 }
}
export {
 buildOtherRiders, checkPhoneHealth, closeOnlinePanel, closePhonePanel, closeRacePanel,
 ensurePhonePeer, ghost, isTwoPlayer, joinOnlineRoom, joinRaceRoom, loadExternalScript,
 onlineSlots, onlineState, opponentActor, phoneInputActive, phoneSlotActive, phoneSlots,
 raceColor, raceNames, raceState, sendOnlineChat, sendOnlineEmote, sendPhoneEvent,
 sendPhoneTelemetry, sendRaceWin, setRaceName, setupMultiplayer, setupNetworkPanels,
 setupPhoneSlots, setupRaceNames, showPhonePanel, showRacePanel, syncRaceNameEditor,
 syncRaceNames, syncSplitHud, updateOnlineRoam, updatePhoneHud, updateRace,
};
