import { Peer } from 'peerjs';
import { refuelHint } from './fuel-copy.js';

(()=>{
 if(new URLSearchParams(location.search).get('fuelPhone')==='1'){
  const controls=document.getElementById('fuelControls');
  document.getElementById('phoneSettings').before(controls.content);
  const button=document.querySelector('[data-hold="refuel"]');
  button.title=refuelHint.touch;
  button.setAttribute('aria-description',refuelHint.touch);
 }
 const ROOM_PREFIX='palwal-ride-';
 const config={
  steerSensitivity:1,tiltSensitivity:1,invertTilt:false,language:"en",
  deadZone:0.06,
  tiltDeadZoneDeg:5,
  tiltMaxDeg:30,
  sendRate:30
 };

 const byId=id=>document.getElementById(id);
 const phoneSettingsKey='palwal-phone-tilt';
 try{Object.assign(config,JSON.parse(localStorage.getItem(phoneSettingsKey)||'{}'));}catch{}
 const TEXT={en:{},hi:{
 "Settings": "सेटिंग्स",
 "Tilt sensitivity": "झुकाव संवेदनशीलता",
 "Invert tilt": "झुकाव उलटें",
 "HELMET CAM": "हेलमेट कैमरा",
 "Player 1": "खिलाड़ी 1",
 "Player 2": "खिलाड़ी 2",
 "Steer: Tilt": "मोड़ें: झुकाव",
 "Steer: Touch": "मोड़ें: स्पर्श",
 "Steer: Wheel": "मोड़ें: स्टीयरिंग व्हील",
 "Steering wheel": "स्टीयरिंग व्हील",
 "Drag the wheel to steer": "मोड़ने के लिए व्हील घुमाएँ",
 "Connecting...": "जुड़ रहे हैं…",
 "Connected": "जुड़ा है",
 "Disconnected": "कनेक्शन टूटा",
 "Reconnecting...": "फिर जुड़ रहे हैं…",
 "No room": "कोई रूम नहीं",
 "PeerJS offline": "PeerJS ऑफ़लाइन",
 "Rotate phone sideways (landscape) for the best controller layout": "कंट्रोलर के लिए फ़ोन आड़ा करें",
 "Connect to Game": "गेम से जुड़ें",
 "Enter the 4-character room code shown on your laptop screen.": "लैपटॉप स्क्रीन पर दिख रहा चार अक्षरों का रूम कोड डालें।",
 "Connect": "जुड़ें",
 "HORN": "हॉर्न",
 "ROAD": "सड़क",
 "WALK": "पैदल",
 "BIKE": "बाइक",
 "CAM (C)": "कैमरा (C)",
 "TIME (T)": "समय (T)",
 "RADIO NEXT": "अगला स्टेशन",
 "RADIO OFF": "रेडियो बंद",
 "PAUSE": "रोकें",
 "RESTART": "फिर शुरू",
 "KM/H": "किमी/घं",
 "PTS": "अंक",
 "FLIP FRONT": "आगे पलटी",
 "FLIP BACK": "पीछे पलटी",
 "ROLL LEFT": "बायाँ रोल",
 "ROLL RIGHT": "दायाँ रोल",
 "WHEELIE": "व्हीली",
 "JUMP": "छलाँग",
 "NITRO": "नाइट्रो",
 "BRAKE": "ब्रेक",
 "GAS": "गति",
 "Enable Tilt": "झुकाव चालू करें",
 "Calibrate": "कैलिब्रेट करें",
 "Steer": "मोड़ें",
 "Steer left": "बाएँ मोड़ें",
 "Steer right": "दाएँ मोड़ें",
 "Fullscreen": "पूरी स्क्रीन",
 "Tilt needs HTTPS — using touch buttons": "झुकाव के लिए HTTPS चाहिए। स्पर्श बटन चालू हैं।",
 "Gyroscope unavailable — using touch buttons": "जाइरोस्कोप उपलब्ध नहीं है। स्पर्श बटन चालू हैं।",
 "Tap Enable Tilt for gyroscope permission": "जाइरोस्कोप की अनुमति के लिए झुकाव चालू करें दबाएँ",
 "Gyroscope timed out — switched to touch": "जाइरोस्कोप से संकेत नहीं मिला। स्पर्श बटन चालू हैं।",
 "Permission denied — using touch buttons": "अनुमति नहीं मिली। स्पर्श बटन चालू हैं।",
 "Centred": "केंद्र तय हुआ",
 "Palwal Street Ride — Phone Controller": "पलवल फ़ोन कंट्रोलर"
}};
 const tr=key=>TEXT[config.language]?.[key]||key;
 const controllerText=new Map(),controllerAttrs=[];
 for(const root of [byId('app'),byId('roomOverlay')]){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
  while((node=walker.nextNode()))if(node.nodeValue.trim() in TEXT.hi)controllerText.set(node,node.nodeValue.trim());
 }
 for(const element of document.querySelectorAll('[aria-label]')){
  const label=element.getAttribute('aria-label');if(label in TEXT.hi)controllerAttrs.push([element,label]);
 }
 let connectionLabel='Connecting...',walkLabel='WALK',steerLabel='Steer: Tilt';
 function refreshControllerLanguage(){
  document.documentElement.lang=config.language;
  document.title=tr('Palwal Street Ride — Phone Controller');
  for(const [node,label] of controllerText)node.nodeValue=tr(label);
  for(const [element,label] of controllerAttrs)element.setAttribute('aria-label',tr(label));
 }
 function applyTiltSettings(msg){
  if(typeof msg.tiltSensitivity==='number')config.tiltSensitivity=Math.max(.3,Math.min(2.5,msg.tiltSensitivity));
  if(typeof msg.invertTilt==='boolean')config.invertTilt=msg.invertTilt;
  if(msg.language==='hi'||msg.language==='en')config.language=msg.language;
  byId('phoneSensitivity').value=config.tiltSensitivity;byId('phoneInvert').checked=config.invertTilt;
  if(msg.language!==undefined)refreshControllerLanguage();
  try{localStorage.setItem(phoneSettingsKey,JSON.stringify({tiltSensitivity:config.tiltSensitivity,invertTilt:config.invertTilt,language:config.language}));}catch{}
 }
 byId('phoneSensitivity').oninput=e=>applyTiltSettings({tiltSensitivity:Number(e.target.value)});
 byId('phoneInvert').oninput=e=>applyTiltSettings({invertTilt:e.target.checked});
 applyTiltSettings(config);
 const params=new URLSearchParams(location.search);
 let roomCode=(params.get('room')||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);
 let playerSlot=params.get('player')==='2'?2:1;
 let bikeColor=playerSlot===2?'#2b88d8':'#ae4031';
 const nameField=byId('playerName');
 const savedNamesKey='palwal.controllerNames';
 let savedNames={};
 try{savedNames=JSON.parse(localStorage.getItem(savedNamesKey))||{};}catch{}
 function cleanPlayerName(value){
  return (typeof value==='string'?value.replace(/[<>&"'\x00-\x1f\x7f]/g,'').trim().slice(0,12).trim():'')||'Player '+playerSlot;
 }
 function savePlayerName(name,pending){
  savedNames[playerSlot]={name:cleanPlayerName(name),pending};
  try{localStorage.setItem(savedNamesKey,JSON.stringify(savedNames));}catch{}
  updatePlayerName();
 }
 function updatePlayerName(){
  const name=cleanPlayerName(savedNames[playerSlot]?.name);
  byId('playerText').textContent=name;
  if(nameField.value!==name)nameField.value=name;
 }
 function updatePlayerBadge(){
  updatePlayerName();
  byId('playerDot').style.background=bikeColor;
  byId('playerBadge').style.borderColor=bikeColor;
  byId('pickP1').classList.toggle('active',playerSlot===1);
  byId('pickP2').classList.toggle('active',playerSlot===2);
 }
 updatePlayerBadge();
 byId('pickP1').addEventListener('click',()=>{playerSlot=1;bikeColor='#ae4031';updatePlayerBadge();});
 byId('pickP2').addEventListener('click',()=>{playerSlot=2;bikeColor='#2b88d8';updatePlayerBadge();});

 // Prevent long-press menus and accidental pinch-zoom gestures.
 document.addEventListener('contextmenu',e=>e.preventDefault());
 for(const ev of ['gesturestart','gesturechange','gestureend'])document.addEventListener(ev,e=>e.preventDefault(),{passive:false});

 // Screen Wake Lock API to keep the phone screen awake while playing.
 let wakeLock=null;
 async function requestWakeLock(){
  if(!('wakeLock' in navigator)||wakeLock)return;
  try{
   wakeLock=await navigator.wakeLock.request('screen');
   wakeLock.addEventListener('release',()=>{wakeLock=null;});
  }catch{}
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'){
   requestWakeLock();
   if(roomCode&&(!conn||!conn.open))scheduleReconnect(200);
  }
 });
 window.addEventListener('pointerdown',requestWakeLock,{passive:true});

 byId('fsBtn').addEventListener('click',()=>{
  requestWakeLock();
  if(!document.fullscreenElement)document.documentElement.requestFullscreen?.().catch(()=>{});
  else document.exitFullscreen?.().catch(()=>{});
 });

 // Input state (multi-touch safe using active pointer sets per button).
 const holds={steerL:0,steerR:0,gas:0,brake:0,nitro:0,jump:0,wheelie:0,flipFront:0,flipBack:0,rollL:0,rollR:0,refuel:0};
 const activePointers=new Map(); // pointerId -> {key, el}
 const queuedActions=[];

 function syncHoldCounts(){
  for(const k of Object.keys(holds))holds[k]=0;
  for(const {key} of activePointers.values())if(key in holds)holds[key]=1;
 }

 for(const btn of document.querySelectorAll('[data-hold]')){
  const key=btn.dataset.hold;
  btn.addEventListener('pointerdown',e=>{
   e.preventDefault();
   requestWakeLock();
   try{btn.setPointerCapture(e.pointerId);}catch{}
   activePointers.set(e.pointerId,{key,el:btn});
   btn.classList.add('active');
   syncHoldCounts();
   sendInputNow();
  });
  const release=e=>{
   const entry=activePointers.get(e.pointerId);
   if(!entry)return;
   activePointers.delete(e.pointerId);
   const stillHeld=Array.from(activePointers.values()).some(v=>v.el===entry.el);
   if(!stillHeld)entry.el.classList.remove('active');
   syncHoldCounts();
   sendInputNow();
  };
  for(const type of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(type,release);
 }

 function releaseRefuel(){
  if(!holds.refuel)return;
  for(const [pointer,{key,el}] of activePointers){
   if(key!=='refuel')continue;
   activePointers.delete(pointer);
   el.classList.remove('active');
  }
  syncHoldCounts();
  sendInputNow();
 }
 window.addEventListener('blur',releaseRefuel);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseRefuel();});

 for(const btn of document.querySelectorAll('[data-action]')){
  btn.addEventListener('pointerdown',e=>{
   e.preventDefault();
   requestWakeLock();
   queuedActions.push(btn.dataset.action);
   btn.classList.add('active');
   setTimeout(()=>btn.classList.remove('active'),120);
   sendInputNow();
  });
 }

 // Wheel steering uses the angle swept around the center of the control.
 const wheel=byId('steeringWheel');
 const wheelMaxDeg=90;
 let wheelPointer=null;
 let wheelKey=null;
 let wheelLastDeg=null;
 let wheelTurnDeg=0;

 function wheelPointerDeg(e){
  const rect=wheel.getBoundingClientRect();
  const x=e.clientX-(rect.left+rect.width/2);
  const y=e.clientY-(rect.top+rect.height/2);
  if(Math.hypot(x,y)<rect.width*.12)return null;
  return Math.atan2(y,x)*180/Math.PI;
 }

 function setWheelTurn(deg){
  wheelTurnDeg=Math.max(-wheelMaxDeg,Math.min(wheelMaxDeg,deg));
  wheel.style.setProperty('--wheel-angle',`${wheelTurnDeg}deg`);
  wheel.setAttribute('aria-valuenow',String(Math.round(wheelTurnDeg/wheelMaxDeg*100)));
 }

 function releaseWheel(){
  if(wheelPointer===null&&wheelKey===null)return;
  const pointer=wheelPointer;
  wheelPointer=null;
  wheelKey=null;
  wheelLastDeg=null;
  wheel.classList.remove('grabbed');
  setWheelTurn(0);
  if(pointer!==null&&wheel.hasPointerCapture(pointer))wheel.releasePointerCapture(pointer);
  sendInputNow();
 }

 wheel.addEventListener('pointerdown',e=>{
  if(steerMode!=='wheel'||wheelPointer!==null||wheelKey!==null||e.button!==0)return;
  e.preventDefault();
  requestWakeLock();
  wheel.setPointerCapture(e.pointerId);
  wheelPointer=e.pointerId;
  wheelLastDeg=wheelPointerDeg(e);
  wheel.classList.add('grabbed');
 });
 wheel.addEventListener('pointermove',e=>{
  if(e.pointerId!==wheelPointer)return;
  const deg=wheelPointerDeg(e);
  if(deg!==null&&wheelLastDeg!==null)setWheelTurn(wheelTurnDeg+wrapDeg(deg-wheelLastDeg));
  wheelLastDeg=deg;
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture']){
  wheel.addEventListener(type,e=>{if(e.pointerId===wheelPointer)releaseWheel();});
 }
 wheel.addEventListener('keydown',e=>{
  if(wheelPointer!==null||(e.key!=='ArrowLeft'&&e.key!=='ArrowRight'))return;
  e.preventDefault();
  wheelKey=e.key;
  setWheelTurn(e.key==='ArrowLeft'?-wheelMaxDeg:wheelMaxDeg);
  sendInputNow();
 });
 wheel.addEventListener('keyup',e=>{if(e.key===wheelKey)releaseWheel();});
 wheel.addEventListener('blur',releaseWheel);
 window.addEventListener('blur',releaseWheel);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseWheel();});

 // Tilt steering uses the motion sensor with automatic Touch fallback.
 let steerMode='tilt';
 let gyroAvailable=false;
 let gyroListenerAttached=false;
 let zeroTiltDeg=null;
 let lastRawTiltDeg=null;
 let tiltSteer=0;
 let tiltRelDeg=0;
 let gyroTimeout=null;

 function getOrientationAngle(){
  if(screen.orientation&&typeof screen.orientation.angle==='number')return screen.orientation.angle;
  if(typeof window.orientation==='number')return window.orientation;
  return window.innerWidth>=window.innerHeight?90:0;
 }
 function extractRawTiltDeg(e){
  const angle=((getOrientationAngle()%360)+360)%360;
  if(angle===90)return typeof e.beta==='number'?e.beta:null;
  if(angle===270)return typeof e.beta==='number'?-e.beta:null;
  if(angle===180)return typeof e.gamma==='number'?-e.gamma:null;
  return typeof e.gamma==='number'?e.gamma:null;
 }
 function wrapDeg(d){return ((d+540)%360)-180;}

 function effectiveTilt(){return Math.max(-1,Math.min(1,tiltSteer*config.tiltSensitivity*(config.invertTilt?-1:1)));}
 function updateTiltUi(){
  const adjusted=effectiveTilt();
  const pct=Math.round(adjusted*100);
  byId('tiltThumb').style.left=(50+adjusted*42)+'%';
  byId('tiltDeg').textContent=`${tr('Steer')}: ${pct>0?'+':''}${pct}% (${tiltRelDeg.toFixed(0)}\u00B0)`;
 }

 function handleDeviceOrientation(e){
  const raw=extractRawTiltDeg(e);
  if(raw===null||!Number.isFinite(raw))return;
  gyroAvailable=true;
  if(gyroTimeout){clearTimeout(gyroTimeout);gyroTimeout=null;}
  if(steerMode==='tilt')byId('steerNote').textContent='';
  lastRawTiltDeg=raw;
  if(zeroTiltDeg===null)zeroTiltDeg=raw;
  const rel=wrapDeg(raw-zeroTiltDeg);
  tiltRelDeg=rel;
  const dead=config.tiltDeadZoneDeg;
  const maxD=Math.max(dead+1,config.tiltMaxDeg);
  if(Math.abs(rel)<=dead)tiltSteer=0;
  else tiltSteer=Math.sign(rel)*Math.min(1,(Math.abs(rel)-dead)/(maxD-dead));
  updateTiltUi();
 }

 function attachGyro(){
  if(!gyroListenerAttached){
   gyroListenerAttached=true;
   window.addEventListener('deviceorientation',handleDeviceOrientation);
  }
  if(gyroAvailable)return;
  if(gyroTimeout)clearTimeout(gyroTimeout);
  gyroTimeout=setTimeout(()=>{
   gyroTimeout=null;
   if(!gyroAvailable&&steerMode==='tilt'){
    fallbackToTouch('Gyroscope unavailable — using touch buttons');
   }
  },1300);
 }

 function setSteerMode(nextMode,note=''){
  if(nextMode!==steerMode)releaseWheel();
  steerMode=nextMode;
  const isTilt=nextMode==='tilt';
  const isWheel=nextMode==='wheel';
  byId('tiltPanel').hidden=!isTilt;
  byId('touchSteer').hidden=nextMode!=='touch';
  byId('wheelPanel').hidden=!isWheel;
  steerLabel=isTilt?'Steer: Tilt':isWheel?'Steer: Wheel':'Steer: Touch';
  byId('steerToggle').textContent=tr(steerLabel);
  byId('steerNote').textContent=tr(isWheel?'Drag the wheel to steer':note);
  if(!isTilt)tiltSteer=0;
  sendInputNow();
 }

 function fallbackToTouch(reason){
  gyroAvailable=false;
  if(steerMode==='tilt')setSteerMode('touch',reason);
 }

 function initGyro(){
  if(!window.isSecureContext){
   fallbackToTouch('Tilt needs HTTPS — using touch buttons');
   return;
  }
  if(typeof DeviceOrientationEvent==='undefined'){
   fallbackToTouch('Gyroscope unavailable — using touch buttons');
   return;
  }
  if(typeof DeviceOrientationEvent.requestPermission==='function'){
   byId('enableTiltBtn').hidden=false;
   setSteerMode('tilt','Tap Enable Tilt for gyroscope permission');
  }else{
   byId('enableTiltBtn').hidden=true;
   setSteerMode('tilt');
   attachGyro();
  }
 }

 byId('enableTiltBtn').addEventListener('click',async()=>{
  requestWakeLock();
  try{
   const res=await DeviceOrientationEvent.requestPermission();
   if(res==='granted'){
    byId('enableTiltBtn').hidden=true;
    zeroTiltDeg=null;
    attachGyro();
   }else{
    fallbackToTouch('Motion permission denied — using touch buttons');
   }
  }catch{
   fallbackToTouch('Motion permission blocked — using touch buttons');
  }
 });

 byId('calibrateBtn').addEventListener('click',()=>{
  requestWakeLock();
  if(lastRawTiltDeg!==null){
   zeroTiltDeg=lastRawTiltDeg;
   tiltSteer=0;
   tiltRelDeg=0;
   updateTiltUi();
  }else{
   zeroTiltDeg=null;
  }
 });

 byId('steerToggle').addEventListener('click',()=>{
  requestWakeLock();
  if(steerMode==='wheel'){
   setSteerMode('touch');
  }else if(steerMode==='tilt'||!window.isSecureContext||typeof DeviceOrientationEvent==='undefined'){
   setSteerMode('wheel');
  }else if(typeof DeviceOrientationEvent.requestPermission==='function'&&!gyroAvailable){
   byId('enableTiltBtn').hidden=false;
   setSteerMode('tilt','Tap Enable Tilt for gyroscope permission');
  }else{
   setSteerMode('tilt');
   attachGyro();
  }
 });

 window.addEventListener('orientationchange',()=>{zeroTiltDeg=null;});
 screen.orientation?.addEventListener?.('change',()=>{zeroTiltDeg=null;});

 // PeerJS connection + auto-reconnect.
 let peer=null,conn=null,reconnectTimer=null,reconnectDelay=1500,sendTimer=null;
 nameField.addEventListener('change',()=>{
  savePlayerName(nameField.value,true);
  if(conn?.open)try{conn.send({type:'name',player:playerSlot,name:savedNames[playerSlot].name});}catch{}
 });
 nameField.addEventListener('keydown',event=>{
  event.stopPropagation();
  if(event.key==='Enter'){event.preventDefault();nameField.blur();}
 });

 function setConnBadge(state,text){
  const el=byId('roomBtn');
  el.classList.remove('ok','wait');
  if(state==='ok')el.classList.add('ok');
  else if(state==='wait')el.classList.add('wait');
  connectionLabel=text;
  byId('connText').textContent=tr(text)+(roomCode?' ['+roomCode+']':'');
 }

 function updateControllerLabels(){
  updatePlayerBadge();updateTiltUi();
  byId('steerToggle').textContent=tr(steerLabel);byId('walkBtn').textContent=tr(walkLabel);
  if(steerMode==='wheel')byId('steerNote').textContent=tr('Drag the wheel to steer');
  byId('connText').textContent=tr(connectionLabel)+(roomCode?' ['+roomCode+']':'');
 }
 function currentSteer(){
  if(steerMode==='touch')return holds.steerR-holds.steerL;
  if(steerMode==='wheel')return Number((wheelTurnDeg/wheelMaxDeg).toFixed(3));
  return Number(effectiveTilt().toFixed(3));
 }

 function buildPayload(){
  const actions=queuedActions.length?queuedActions.splice(0,queuedActions.length):[];
  return {
   type:'input',
   player:playerSlot,
   steer:currentSteer(),
   gas:holds.gas,
   brake:holds.brake,
   nitro:holds.nitro,
   jump:holds.jump,
   wheelie:holds.wheelie,
   flipFront:holds.flipFront,
   flipBack:holds.flipBack,
   rollL:holds.rollL,
   rollR:holds.rollR,
   refuel:holds.refuel===1,
   actions
  };
 }

 function sendInputNow(){
  if(!conn||!conn.open)return;
  try{conn.send(buildPayload());}catch{}
 }

 function startSendLoop(){
  stopSendLoop();
  const interval=Math.max(16,Math.round(1000/Math.max(10,config.sendRate||30)));
  sendTimer=setInterval(sendInputNow,interval);
 }
 function stopSendLoop(){
  if(sendTimer){clearInterval(sendTimer);sendTimer=null;}
 }

 function scheduleReconnect(delay=reconnectDelay){
  if(!roomCode||reconnectTimer)return;
  setConnBadge('wait','Reconnecting...');
  reconnectTimer=setTimeout(()=>{
   reconnectTimer=null;
   reconnectDelay=Math.min(5000,Math.round(reconnectDelay*1.35));
   connectRoom();
  },delay);
 }

 function triggerVibrate(eventName){
  if(!navigator.vibrate)return;
  try{
   if(eventName==='crash')navigator.vibrate([120,50,180]);
   else if(eventName==='landing')navigator.vibrate(45);
   else if(eventName==='coin')navigator.vibrate([25,30,40]);
  }catch{}
 }

 function openConnection(){
  if(!peer||peer.destroyed||peer.disconnected||!roomCode)return;
  if(conn){try{conn.close();}catch{} conn=null;}
  setConnBadge('wait','Connecting...');
  const c=peer.connect(ROOM_PREFIX+roomCode,{reliable:false});
  conn=c;
  c.on('open',()=>{
   if(conn!==c)return;
   reconnectDelay=1500;
   setConnBadge('ok','Connected');
   try{
    const saved=savedNames[playerSlot];
    c.send({type:'hello',player:playerSlot,name:saved?.pending?saved.name:undefined});
   }catch{}
   startSendLoop();
   sendInputNow();
  });
  c.on('data',msg=>{
   if(conn!==c||!msg||typeof msg!=='object')return;
   if(msg.type==='name'&&msg.player===playerSlot&&typeof msg.name==='string')savePlayerName(msg.name,false);
   else if(msg.type==='tiltSettings'){applyTiltSettings(msg);updateControllerLabels();}
   else if(msg.type==='config'){
    applyTiltSettings(msg);
    if(msg.player===1||msg.player===2)playerSlot=msg.player;
    if(msg.color)bikeColor=msg.color;
    if(typeof msg.name==='string')savePlayerName(msg.name,false);
    updateControllerLabels();
    if(typeof msg.steerSensitivity==='number')config.steerSensitivity=msg.steerSensitivity;
    if(typeof msg.deadZone==='number')config.deadZone=msg.deadZone;
    if(typeof msg.tiltDeadZoneDeg==='number')config.tiltDeadZoneDeg=msg.tiltDeadZoneDeg;
    if(typeof msg.tiltMaxDeg==='number')config.tiltMaxDeg=msg.tiltMaxDeg;
    if(typeof msg.sendRate==='number'&&msg.sendRate!==config.sendRate){
     config.sendRate=msg.sendRate;
     startSendLoop();
    }
   }else if(msg.type==='telemetry'){
    if(msg.color&&msg.color!==bikeColor){bikeColor=msg.color;updatePlayerBadge();}
    byId('tSpeed').textContent=String(Math.round(msg.speed||0)).padStart(2,'0');
    byId('tNitro').style.width=Math.max(0,Math.min(100,(msg.nitro??1)*100))+'%';
    byId('tScore').textContent=String(msg.score||0);
    walkLabel=msg.walking?'BIKE':'WALK';byId('walkBtn').textContent=tr(walkLabel);
   }else if(msg.type==='event'){
    triggerVibrate(msg.event);
   }
  });
  c.on('close',()=>{
   if(conn!==c)return;
   conn=null;stopSendLoop();
   setConnBadge('err','Disconnected');
   scheduleReconnect();
  });
  c.on('error',()=>{
   if(conn!==c)return;
   conn=null;stopSendLoop();
   setConnBadge('err','Disconnected');
   scheduleReconnect();
  });
 }

 function connectRoom(){
  if(!roomCode){
   byId('roomOverlay').hidden=false;
   byId('roomInput').focus();
   return;
  }
  byId('roomOverlay').hidden=true;
  if(typeof RTCPeerConnection!=='function'){setConnBadge('err','PeerJS offline');return;}
  if(!peer||peer.destroyed){
   setConnBadge('wait','Connecting...');
   peer=new Peer();
   peer.on('open',()=>{openConnection();});
   peer.on('disconnected',()=>{
    if(!peer.destroyed){
     try{peer.reconnect();}catch{scheduleReconnect();}
    }
   });
   peer.on('error',()=>{
    stopSendLoop();
    setConnBadge('err','Disconnected');
    scheduleReconnect();
   });
  }else if(peer.disconnected){
   try{peer.reconnect();}catch{scheduleReconnect();}
  }else{
   openConnection();
  }
 }

 byId('roomBtn').addEventListener('click',()=>{
  byId('roomInput').value=roomCode;
  byId('roomOverlay').hidden=false;
  byId('roomInput').focus();
 });

 byId('roomForm').addEventListener('submit',e=>{
  e.preventDefault();
  requestWakeLock();
  const code=byId('roomInput').value.trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);
  if(code.length!==4){byId('roomInput').focus();return;}
  roomCode=code;
  if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null;}
  reconnectDelay=1500;
  const u=new URL(location.href);u.searchParams.set('room',roomCode);u.searchParams.set('player',String(playerSlot));
  history.replaceState(null,'',u.toString());
  connectRoom();
 });

 initGyro();
 if(roomCode)connectRoom();
 else{
  setConnBadge('wait','No room');
  byId('roomOverlay').hidden=false;
 }
})();
