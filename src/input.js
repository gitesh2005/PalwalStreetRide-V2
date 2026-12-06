import {
 closeRadioPanel, cycleRadio, soundHorn, stationState, toggleMute, unlockEngine,
} from './audio.js';
import {
 resetToRoad,
} from './collision.js';
import {
 captureGlitch,
} from './glitch-reporter.js';
import {
 CAMERA, TOUCH, FEATURES, GAMEPAD, ONLINE_ROAM, PHONE_CONTROLLER, VEHICLES, settings,
} from './config.js';
import {
 closeOnlinePanel, closePhonePanel, closeRacePanel, isTwoPlayer, phoneSlotActive, phoneSlots,
 sendOnlineChat, sendOnlineEmote,
} from './multiplayer.js';
import {
 resetPerfWindow, updatePerfStats,
} from './perf.js';
import {
 endReplay, playReplayOffer, saveClip, saveReplayClip,
} from './replay.js';
import {
 poseRider,
} from './rider.js';
import {
 p1, p2, started,
} from './simulation.js';
import {
 captureBinding, changeMinimapZoom, closeAchievementsPanel, closeGaragePanel, closeHelp,
 closeSettings, dialog, keyboardAction, renderKeySettings, resume, showHelp, showToast,
 toggleDebugBox,
} from './ui.js';
import {
 activeVehicleSpec, handleVehicleToggle, p2Actor, riderSeat,
} from './vehicles.js';
import {
 bike, byId, clamp, closeStationShop, cycleDay, cycleFestival, cycleView, cycleWeather,
 enterPhoto, exitPhoto, fuelKeyDown, fuelServiceEnabled, fuelStates, handleContextAction,
 orbitCamera,
} from './world.js';
import { gameState } from './state.js';
import { localTiltSteer, syncTouchSettings } from './touch.js';

const keys=new Set(),touchKeys=new Map();
// Input and simulation. Small fixed substeps keep collisions consistent across
// refresh rates. A capsule approximation checks both ends of the bike.
const gamepadState={connected:false,badgeShown:false,steer:0,spin:0,gas:false,brake:false,nitro:false,flipFront:false,flipBack:false,rollL:false,rollR:false,prevA:false,prevB:false,prevY:false,prevStart:false};
function resetGamepadInputs(){
 gamepadState.steer=gamepadState.spin=0;
 gamepadState.gas=gamepadState.brake=gamepadState.nitro=gamepadState.flipFront=gamepadState.flipBack=gamepadState.rollL=gamepadState.rollR=false;
 gamepadState.prevA=gamepadState.prevB=gamepadState.prevY=gamepadState.prevStart=false;
}
function gpBtnPressed(pads,idx){
 const b=pads[idx];if(!b)return false;
 return Boolean(b.pressed||(typeof b.value==='number'&&b.value>GAMEPAD.triggerThreshold));
}
function gpAxis(axes,idx){
 const v=Number(axes[idx])||0;
 if(Math.abs(v)<GAMEPAD.deadZone)return 0;
 return Math.sign(v)*(Math.abs(v)-GAMEPAD.deadZone)/(1-GAMEPAD.deadZone);
}
function pollGamepad(){
 if(!FEATURES.gamepad||!navigator.getGamepads){
  if(gamepadState.connected){gamepadState.connected=false;resetGamepadInputs();}
  if(gamepadState.badgeShown){byId('gamepadBadge').hidden=true;gamepadState.badgeShown=false;}
  return;
 }
 const list=navigator.getGamepads();
 let pad=null;
 if(list)for(let i=0;i<list.length;i++){if(list[i]&&list[i].connected){pad=list[i];break;}}
 if(!pad){
  if(gamepadState.connected){gamepadState.connected=false;resetGamepadInputs();}
  if(gamepadState.badgeShown){byId('gamepadBadge').hidden=true;gamepadState.badgeShown=false;}
  return;
 }
 gamepadState.connected=true;
 if(!gamepadState.badgeShown){byId('gamepadBadge').hidden=false;gamepadState.badgeShown=true;}
 const axes=pad.axes||[],btns=pad.buttons||[];
 const startBtn=gpBtnPressed(btns,9);
 if(startBtn&&!gamepadState.prevStart){
  if(gameState.mode==='ride')dialog('pause');else if(gameState.mode==='pause')resume();
 }
 gamepadState.prevStart=startBtn;
 if(gameState.mode!=='ride'){
  gamepadState.steer=gamepadState.spin=0;
  gamepadState.gas=gamepadState.brake=gamepadState.nitro=gamepadState.flipFront=gamepadState.flipBack=gamepadState.rollL=gamepadState.rollR=false;
  gamepadState.prevA=gpBtnPressed(btns,0);gamepadState.prevB=gpBtnPressed(btns,1);gamepadState.prevY=gpBtnPressed(btns,3);
  return;
 }
 gamepadState.steer=gpAxis(axes,0);
 gamepadState.spin=gpAxis(axes,2);
 const ry=gpAxis(axes,3);
 gamepadState.flipFront=ry<-.1;
 gamepadState.flipBack=ry>.1;
 gamepadState.gas=gpBtnPressed(btns,7);
 gamepadState.brake=gpBtnPressed(btns,6);
 gamepadState.nitro=gpBtnPressed(btns,2);
 gamepadState.rollL=gpBtnPressed(btns,4);
 gamepadState.rollR=gpBtnPressed(btns,5);
 const aBtn=gpBtnPressed(btns,0),bBtn=gpBtnPressed(btns,1),yBtn=gpBtnPressed(btns,3);
 if(aBtn&&!gamepadState.prevA&&!gameState.walking){unlockEngine();gameState.jumpQueued=true;}
 if(bBtn&&!gamepadState.prevB)soundHorn();
 if(yBtn&&!gamepadState.prevY)cycleView();
 if(gamepadState.gas||gamepadState.brake||gamepadState.nitro)unlockEngine();
 gamepadState.prevA=aBtn;gamepadState.prevB=bBtn;gamepadState.prevY=yBtn;
}
function setupGamepad(){
 window.addEventListener('gamepadconnected',pollGamepad);
 window.addEventListener('gamepaddisconnected',pollGamepad);
}
function clearInput(){keys.clear();touchKeys.clear();if(fuelStates?.[1])fuelStates[1].held=false;dragId=pinchId=-1;touchYaw=0;gameState.jumpQueued=false;phoneSlots[1].prevJump=false;phoneSlots[2].prevJump=false;resetGamepadInputs();}
const bindings=['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyN','KeyB','KeyC','ShiftLeft','ShiftRight','ControlLeft','ControlRight','KeyQ','KeyE'];
function touchPressed(code){for(const key of touchKeys.values())if(key===code)return true;return false;}
function localKeyActive(code){return keys.has(code)||(touchKeys.size>0&&touchPressed(code));}
function localPressed(a,b,c,d){
 return localKeyActive(a)||(b!==undefined&&localKeyActive(b))||
  (c!==undefined&&localKeyActive(c))||(d!==undefined&&localKeyActive(d));
}
function phoneKeyActive(k,slotNum=1){
 if(!phoneSlotActive(slotNum))return false;
 const ps=phoneSlots[slotNum];
 if(k==='KeyW'||k==='ArrowUp')return ps.gas>0;
 if(k==='KeyS'||k==='ArrowDown')return ps.brake>0;
 if(k==='KeyN')return ps.nitro>0;
 if(k==='ShiftLeft'||k==='ShiftRight')return ps.wheelie>0;
 if(k==='Flip'||k==='FlipFront')return ps.flipFront>0;
 if(k==='FlipBack')return ps.flipBack>0;
 if(k==='KeyQ')return ps.rollL>0;
 if(k==='KeyE')return ps.rollR>0;
 if(k==='KeyA'||k==='ArrowLeft')return ps.steer<-PHONE_CONTROLLER.deadZone;
 if(k==='KeyD'||k==='ArrowRight')return ps.steer>PHONE_CONTROLLER.deadZone;
 return false;
}
function gamepadKeyActive(k){
 if(!FEATURES.gamepad||!gamepadState.connected)return false;
 if(k==='KeyW'||k==='ArrowUp')return gamepadState.gas;
 if(k==='KeyS'||k==='ArrowDown')return gamepadState.brake;
 if(k==='KeyN')return gamepadState.nitro;
 if(k==='Flip'||k==='FlipFront')return gamepadState.flipFront;
 if(k==='FlipBack')return gamepadState.flipBack;
 if(k==='KeyQ')return gamepadState.rollL;
 if(k==='KeyE')return gamepadState.rollR;
 if(k==='KeyA'||k==='ArrowLeft')return gamepadState.steer<0||(gameState.stunt&&gameState.stunt.air&&gamepadState.spin<0);
 if(k==='KeyD'||k==='ArrowRight')return gamepadState.steer>0||(gameState.stunt&&gameState.stunt.air&&gamepadState.spin>0);
 return false;
}
function keyActive(code){return localKeyActive(code)||phoneKeyActive(code,1)||gamepadKeyActive(code);}
function pressed(a,b,c){return keyActive(a)||(b!==undefined&&keyActive(b))||(c!==undefined&&keyActive(c));}
function getPhoneSteer(slotNum){
 if(!phoneSlotActive(slotNum))return 0;
 let s=clamp(phoneSlots[slotNum].steer*PHONE_CONTROLLER.steerSensitivity,-1,1);
 return Math.abs(s)<PHONE_CONTROLLER.deadZone?0:s;
}
function getSteerInput(){
 const digital=Number(localPressed('KeyD','ArrowRight'))-Number(localPressed('KeyA','ArrowLeft'));
 const button=touchKeys.size&&(touchPressed('KeyA')||touchPressed('KeyD'));
 if(button)return clamp(digital*settings.touchSensitivity,-1,1);
 const ps=getPhoneSteer(1);
 if(ps!==0)return ps;
 if(FEATURES.gamepad&&gamepadState.connected){
  if(gameState.stunt&&gameState.stunt.air&&gamepadState.spin!==0)return gamepadState.spin;
  if(gamepadState.steer!==0)return gamepadState.steer;
 }
 return digital||localTiltSteer();
}
const idlePlayerInput={gas:false,brake:false,hand:false,nitro:false,wheelie:false,stoppie:false,
 flipFront:false,flipBack:false,rollL:false,rollR:false,steer:0};
const playerInput=[null,{...idlePlayerInput},{...idlePlayerInput}];
function getPlayerInput(slotNum){
 const input=playerInput[slotNum];
 if(slotNum===1){
  input.gas=pressed('KeyW','ArrowUp');input.brake=pressed('KeyS','ArrowDown');input.hand=localPressed('KeyB')||(phoneSlotActive(1)&&phoneSlots[1].gas>0&&phoneSlots[1].brake>0);
  input.nitro=pressed('KeyN');input.wheelie=pressed('ShiftLeft','ShiftRight');input.stoppie=pressed('ControlLeft','ControlRight','KeyC');
  input.flipFront=pressed('Flip','FlipFront');input.flipBack=pressed('FlipBack');
  input.rollL=pressed('KeyQ');input.rollR=pressed('KeyE');input.steer=getSteerInput();
  return input;
 }
 if(!phoneSlotActive(2))return idlePlayerInput;
 const s2=phoneSlots[2];
 input.hand=s2.brake>0&&s2.gas>0;input.gas=s2.gas>0;input.brake=s2.brake>0;input.nitro=s2.nitro>0;input.wheelie=s2.wheelie>0;
 input.flipFront=s2.flipFront>0;input.flipBack=s2.flipBack>0;
 input.rollL=s2.rollL>0;input.rollR=s2.rollR>0;input.steer=getPhoneSteer(2);
 return input;
}
let dragId=-1,dragX=0,dragY=0,pinchId=-1,pinchX=0,pinchY=0;
let touchYaw=0;
function cameraNudge(dt){
 if(dragId<0)touchYaw*=Math.exp(-TOUCH.yawReturn*dt);
 return touchYaw;
}
function setupPhotoInput(){
 window.addEventListener('pointerdown',event=>{
  if(!FEATURES.touchCamera||event.pointerType!=='touch'||!event.target.matches?.('canvas.world,#fallback')||
   (gameState.mode!=='ride'&&gameState.mode!=='photo'))return;
  if(dragId<0){dragId=event.pointerId;dragX=event.clientX;dragY=event.clientY;}
  else if(gameState.mode==='photo'&&pinchId<0){pinchId=event.pointerId;pinchX=event.clientX;pinchY=event.clientY;}
  else return;
  event.target.setPointerCapture(event.pointerId);
 });
 window.addEventListener('pointermove',event=>{
  if(event.pointerId!==dragId&&event.pointerId!==pinchId)return;
  const photo=gameState.mode==='photo';
  if(!photo&&gameState.mode!=='ride')return;
  if(photo&&pinchId>=0){
   const before=Math.hypot(dragX-pinchX,dragY-pinchY);
   if(event.pointerId===dragId){dragX=event.clientX;dragY=event.clientY;}
   else{pinchX=event.clientX;pinchY=event.clientY;}
   const distance=Math.hypot(dragX-pinchX,dragY-pinchY);
   if(distance>0&&before>0)gameState.orbitDistance=clamp(gameState.orbitDistance*before/distance,CAMERA.orbitMin,CAMERA.orbitMax);
  }else if(photo){
   gameState.orbitAngle-=(event.clientX-dragX)*CAMERA.orbitDrag;
   gameState.orbitElevation=clamp(gameState.orbitElevation+(event.clientY-dragY)*CAMERA.orbitDrag,CAMERA.orbitLow,CAMERA.orbitHigh);
  }else touchYaw=clamp(touchYaw-(event.clientX-dragX)*TOUCH.yawPerPixel,-TOUCH.yawLimit,TOUCH.yawLimit);
  if(event.pointerId===dragId){dragX=event.clientX;dragY=event.clientY;}
  if(photo)orbitCamera();
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(type,event=>{
  if(event.pointerId===dragId){dragId=pinchId;dragX=pinchX;dragY=pinchY;pinchId=-1;}
  else if(event.pointerId===pinchId)pinchId=-1;
 });
 window.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch'&&gameState.mode==='photo'&&e.target!==byId('exitPhoto'))gameState.drag=[e.clientX,e.clientY,e.pointerId];});
 window.addEventListener('pointermove',e=>{
  if(gameState.mode!=='photo'||!gameState.drag||gameState.drag[2]!==e.pointerId)return;
  gameState.orbitAngle-=(e.clientX-gameState.drag[0])*CAMERA.orbitDrag;gameState.orbitElevation=clamp(gameState.orbitElevation+(e.clientY-gameState.drag[1])*CAMERA.orbitDrag,CAMERA.orbitLow,CAMERA.orbitHigh);
  gameState.drag=[e.clientX,e.clientY,e.pointerId];orbitCamera();
 });
 for(const event of ['pointerup','pointercancel'])window.addEventListener(event,()=>{gameState.drag=null;});
 window.addEventListener('wheel',e=>{if(gameState.mode==='photo'){e.preventDefault();gameState.orbitDistance=clamp(gameState.orbitDistance*Math.exp(e.deltaY*CAMERA.orbitZoom),CAMERA.orbitMin,CAMERA.orbitMax);orbitCamera();}},{passive:false});
}
function pressDigitalControl(source,id,code,isRepeat=false){
 if(gameState.mode!=='ride')return;
 if(!isRepeat){unlockEngine();if(code==='Space'&&!gameState.walking)gameState.jumpQueued=true;}
 if(source==='key')keys.add(code);else touchKeys.set(id,code);
}
function releaseDigitalControl(source,id){
 if(source==='key')keys.delete(id);else touchKeys.delete(id);
}
function handleSeatDebug(e){
 if(!FEATURES.seatDebug||gameState.mode!=='ride'||gameState.walking||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName||''))return false;
 const seat=riderSeat(p1);
 if(e.code==='F4'){
  if(e.repeat)return true;
  gameState.seatDebugActive=!gameState.seatDebugActive;clearInput();gameState.worldNeedsPaint=true;
  if(!gameState.seatDebugActive){showToast('Seat debug off');return true;}
 }else{
  if(!gameState.seatDebugActive)return false;
  const horizontal=e.code==='ArrowLeft'||e.code==='ArrowRight';
  if(!horizontal&&e.code!=='ArrowUp'&&e.code!=='ArrowDown')return false;
  const axis=horizontal?'x':e.shiftKey?'z':'y';
  const direction=e.code==='ArrowLeft'||e.code==='ArrowDown'?-1:1;
  const step=VEHICLES.seatDebug.step;
  seat[axis]=Math.round((seat[axis]+direction*step)/step)*step;
  poseRider(p1,bike,idlePlayerInput,0,1,true);
  if(isTwoPlayer()&&riderSeat(p2)===seat)poseRider(p2,p2Actor.parts,idlePlayerInput,0,2,true);
  gameState.worldNeedsPaint=true;
 }
 const values=activeVehicleSpec(p1).label+' seat | X '+seat.x.toFixed(2)+' Y '+seat.y.toFixed(2)+' Z '+seat.z.toFixed(2)+' m';
 console.log(values);
 showToast(values+' | Arrows X/Y, Shift + Up/Down Z',4);
 return true;
}
function bindControls(){
 window.addEventListener('keydown',e=>{
  if(!e.repeat&&e.code==='Escape'&&!byId('radioPanel').hidden){
   e.preventDefault();closeRadioPanel();return;
  }
  if(!e.repeat&&e.code==='F2'){e.preventDefault();toggleDebugBox();return;}
  if(!e.repeat&&e.code==='F3'){
   e.preventDefault();const stats=byId('perfStats');stats.hidden=!stats.hidden;updatePerfStats();return;
  }
  if(!e.repeat&&e.code==='F7'&&FEATURES.glitchReporter&&settings.developerGlitchReport&&['ride','pause','photo'].includes(gameState.mode)){
   e.preventDefault();captureGlitch();return;
  }
  if(!byId('settingsScreen').hidden){
   if(e.code==='Escape'){e.preventDefault();if(gameState.rebindKey){gameState.rebindKey='';renderKeySettings();}else closeSettings();}
   else if(gameState.rebindKey&&!e.repeat){e.preventDefault();captureBinding(e.code);}
   return;
  }
  if(handleSeatDebug(e)){e.preventDefault();return;}
  if(!e.repeat&&e.code==='Backspace'&&gameState.mode==='ride'&&FEATURES.resetToRoad){
   e.preventDefault();resetToRoad();return;
  }
  if(!e.repeat&&FEATURES.minimapZoom&&gameState.mode==='ride'&&!['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)){
   if(e.code==='Equal'||e.code==='NumpadAdd'){e.preventDefault();changeMinimapZoom(1);return;}
   if(e.code==='Minus'||e.code==='NumpadSubtract'){e.preventDefault();changeMinimapZoom(-1);return;}
  }
  const code=keyboardAction(e.code);
  if(!code)return;
  if(gameState.mode==='garage'){if(code==='Escape')closeGaragePanel();return;}
  if(gameState.mode==='badges'){if(code==='Escape')closeAchievementsPanel();return;}
  if(gameState.mode==='phone'){if(code==='Escape')closePhonePanel();return;}
  if(gameState.mode==='race'){if(code==='Escape')closeRacePanel();return;}
  if(gameState.mode==='online'){if(code==='Escape')closeOnlinePanel();return;}
  if(gameState.mode==='shop'){if(code==='Escape')closeStationShop();return;}
  if(code==='Escape'&&gameState.mode==='replay'){endReplay();return;}
  if(code==='KeyR'&&gameState.mode==='replay'&&!e.repeat){saveReplayClip();return;}
  if(code==='KeyY'&&!e.repeat){playReplayOffer();return;}
  if(!e.repeat&&code==='KeyK'&&FEATURES.radio&&['ride','pause','setup'].includes(gameState.mode)&&!['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)){e.preventDefault();cycleRadio(e.shiftKey?-1:1);return;}
  if(!e.repeat&&code==='KeyM'&&(FEATURES.sound||FEATURES.radio)&&!['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)){toggleMute();return;}
  if(gameState.mode==='setup')return;
  if(gameState.mode==='photo'){if(!e.repeat&&(code==='Escape'||code==='KeyP'))exitPhoto();return;}
  if(!e.repeat&&(code==='F1'||(code==='Slash'&&e.shiftKey))){e.preventDefault();showHelp();return;}
  if(gameState.mode==='help'){if(code==='Escape')closeHelp();return;}
  if(!e.repeat&&code==='KeyH'&&gameState.mode==='ride'){soundHorn();return;}
  if(!e.repeat&&code==='KeyP'){
   if(fuelServiceEnabled()&&gameState.mode==='ride'&&!e.shiftKey)fuelStates[1].guide=!fuelStates[1].guide;
   else enterPhoto();
   return;
  }
  if(!e.repeat&&code==='KeyV'&&gameState.mode==='ride'){cycleWeather();return;}
  if(!e.repeat&&code==='KeyF'&&gameState.mode==='ride'){cycleFestival();return;}
  if(!e.repeat&&code==='KeyR'&&gameState.mode==='ride'){saveClip();return;}
  if(fuelKeyDown(e,code))return;
  if(!e.repeat&&code==='KeyE'&&gameState.mode==='ride'&&!gameState.stunt.air&&!gameState.stunt.crash){handleVehicleToggle(1);return;}
  if(!e.repeat&&code==='KeyG'&&gameState.mode==='ride'){handleContextAction();return;}
  if(!e.repeat&&FEATURES.onlineFreeRoam&&gameState.mode==='ride'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName||'')){
   const digit=e.code.startsWith('Digit')?e.code.slice(5):(e.code.startsWith('Numpad')?e.code.slice(6):'');
   if(digit>='1'&&digit<='4'){sendOnlineEmote(ONLINE_ROAM.emotes[Number(digit)-1].id);return;}
   if(digit>='5'&&digit<='9'){sendOnlineChat(Number(digit)-5);return;}
  }
  if(gameState.mode==='ride'&&!e.repeat&&code==='KeyC')gameState.cStoppie=pressed('KeyS','ArrowDown');
  if(gameState.mode==='ride'&&['KeyS','ArrowDown'].includes(code)&&keys.has('KeyC'))gameState.cStoppie=true;
  if(!e.repeat&&code==='KeyT'&&gameState.mode==='ride'){cycleDay();return;}
  if(code==='Escape'&&!e.repeat){if(gameState.mode==='ride')dialog('pause');else if(gameState.mode==='pause')resume();return;}
  if(gameState.mode==='ride'&&bindings.includes(code)){e.preventDefault();pressDigitalControl('key',code,code,e.repeat);}
 });
 window.addEventListener('keyup',e=>{const code=keyboardAction(e.code);if(code==='KeyE')fuelStates[1].held=false;if(code==='KeyC'&&keys.has('KeyC')&&!gameState.cStoppie)cycleView();releaseDigitalControl('key',code);});
 syncTouchSettings();
 byId('touchCamera').onclick=()=>{if(gameState.mode==='ride')cycleView();};
 for(const button of document.querySelectorAll('[data-key]')){
  button.addEventListener('pointerdown',e=>{e.preventDefault();if(gameState.mode!=='ride')return;button.setPointerCapture(e.pointerId);pressDigitalControl('touch',e.pointerId,button.dataset.key,false);});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,e=>releaseDigitalControl('touch',e.pointerId));
 }
 window.addEventListener('blur',()=>{
   if(!stationState.youtubeReady){focusLost();return;}
   // Clicking native video controls can move focus into the iframe.
   setTimeout(()=>{
    if(document.activeElement===stationState.youtube?.getIframe?.())clearInput();
    else if(!document.hasFocus())focusLost();
   },0);
 });
 document.addEventListener('visibilitychange',()=>{
  gameState.previous=performance.now();gameState.accumulator=0;
  resetPerfWindow();
  if(document.hidden){
   if(FEATURES.backgroundPause&&gameState.mode==='ride'){clearInput();dialog('pause');}
   else focusLost();
  }
 });
}
function focusLost(){clearInput();if(gameState.mode==='ride'&&started)dialog('pause');}
export {
 bindControls, cameraNudge, clearInput, gamepadState, getPlayerInput, getSteerInput, idlePlayerInput, keys,
 localPressed, pollGamepad, pressed, setupGamepad, setupPhotoInput, touchKeys,
};
