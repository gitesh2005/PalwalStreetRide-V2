import {
 clipAudioTrack, lastHornAt, updateEngine, updateReplayAudio,
} from './audio.js';
import {
 CLIP, FEATURES, REPLAY, settings, tr,
} from './config.js';
import {
 clearInput, getPlayerInput,
} from './input.js';
import {
 isTwoPlayer,
} from './multiplayer.js';
import {
 cameraState, p1,
} from './simulation.js';
import {
 renderTutorial, resume, showToast,
} from './ui.js';
import {
 byId, follow, keepCameraClear, mix, roadHeight,
} from './world.js';
import { gameState } from './state.js';
import { hasActiveToast } from './notifications.js';

let
 clipSlots, clipSwitchTimer, clipActive, replayRing, replayTake, replayWrite,
 replayCount, replayClock, replayRequest, replaySlot;
let replayOffer, promptBlockers, hudToast, raceMenu, promptEndsAt=0, nextPromptAt=0, requestUntil=0;

function setupReplay(){
 // Clip Recording (rolling 20s WebM buffer using staggered MediaRecorder slots)
 gameState.clipStream=null;
 clipSlots=[null,null];
 clipSwitchTimer=null;
 clipActive=false;
 replayRing=new Float64Array(replayWidth*replayCapacity);
 replayTake=new Float64Array(replayRing.length);
 replayWrite=0;
 replayCount=0;
 gameState.takeCount=0;
 replayClock=0;
 replayRequest=-1;
 gameState.replayPosition=0;
 replaySlot=null;
 replayOffer=byId('replayOffer');
 replayOffer.style.setProperty('--replay-prompt-fade',REPLAY.promptFadeMs+'ms');
 hudToast=byId('hudToast');
 promptBlockers=['overlay','phoneMenuPanel','stationShopPanel','settingsScreen','networkDebug','tutorialTip',
  'contextPrompt','fuelService1','fuelService2','activityHud','raceCount1','raceCount2','radioPanel','radioVideoPanel','waypoint1'].map(byId).filter(Boolean);
 raceMenu=byId('raceMenu');
 byId('playReplayOffer').onclick=playReplayOffer;
 byId('dismissReplayOffer').onclick=dismissReplayPrompt;
 byId('exitReplay').onclick=endReplay;
 byId('saveReplay').onclick=saveReplayClip;
}
function pickClipMime(audio=false){
 if(typeof MediaRecorder==='undefined')return '';
 const codecs=audio?['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm']:['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'];
 for(const m of codecs)if(MediaRecorder.isTypeSupported(m))return m;
 return '';
}
function makeClipSlot(){
 if(!gameState.clipStream)return null;
 const track=clipAudioTrack(),withAudio=track&&pickClipMime(true);
 const mimeType=withAudio||pickClipMime();
 if(!mimeType)return null;
 const chunks=[];
 try{
  const stream=withAudio?new MediaStream([...gameState.clipStream.getVideoTracks(),track]):gameState.clipStream;
  const rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:CLIP.videoBitsPerSecond,audioBitsPerSecond:CLIP.audioBitsPerSecond});
  rec.ondataavailable=e=>{if(e.data&&e.data.size>0)chunks.push(e.data);};
  rec.start(CLIP.sliceMs);
  return {rec,chunks,startedAt:performance.now()};
 }catch{return null;}
}
function stopClipSlot(slot){
 if(!slot)return;
 try{if(slot.rec.state!=='inactive')slot.rec.stop();}catch{}
}
function startClipRecording(){
 if(!FEATURES.clipRecording)return;
 const canvas=byId('view')||byId('fallback');
 if(!canvas||!canvas.captureStream||typeof MediaRecorder==='undefined'){clipActive=false;return;}
 if(!pickClipMime()){clipActive=false;return;}
 if(!gameState.clipStream)try{gameState.clipStream=canvas.captureStream(CLIP.fps);}catch{clipActive=false;return;}
 stopClipSlot(clipSlots[0]);stopClipSlot(clipSlots[1]);
 clipSlots[0]=makeClipSlot();clipSlots[1]=null;clipActive=!!clipSlots[0];
 if(clipSwitchTimer)clearInterval(clipSwitchTimer);
 const halfMs=(CLIP.maxSeconds*1000)/2;
 clipSwitchTimer=setInterval(()=>{
  if(!clipActive||gameState.mode!=='ride')return;
  if(!clipSlots[1]){clipSlots[1]=makeClipSlot();}
  else{
   const olderIdx=clipSlots[0].startedAt<=clipSlots[1].startedAt?0:1;
   stopClipSlot(clipSlots[olderIdx]);
   clipSlots[olderIdx]=makeClipSlot();
  }
 },halfMs);
}
function saveClip(replaySlot=null){
 if(!FEATURES.clipRecording)return;
 const canvas=byId('view')||byId('fallback');
 if(!canvas||!canvas.captureStream||typeof MediaRecorder==='undefined'||!pickClipMime()){
  showToast('Clip recording unsupported in this browser',3);return;
 }
 const a=clipSlots[0],b=clipSlots[1];
 const chosen=replaySlot||(!a||b&&b.startedAt<a.startedAt?b:a);
 if(!chosen){showToast('Start riding first to record a clip');return;}
 const idx=clipSlots.indexOf(chosen);
 const rec=chosen.rec,chunks=chosen.chunks;
 const downloadBlob=()=>{
  const blob=new Blob(chunks,{type:rec.mimeType});
  if(!blob.size){showToast('Clip buffer empty — try again in a second');return;}
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;
  a.download='palwal-clip-'+new Date().toISOString().replace(/[:.]/g,'-')+'.webm';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
  const sec=Math.min(CLIP.maxSeconds,Math.max(1,Math.round((performance.now()-chosen.startedAt)/1000)));
  showToast(tr('Saved {0}s clip (.webm)',sec));
 };
 if(rec.state==='inactive'){downloadBlob();if(idx>=0&&clipSlots[idx]===chosen)clipSlots[idx]=makeClipSlot();}
 else{
  rec.onstop=()=>{downloadBlob();if(idx>=0&&clipSlots[idx]===chosen)clipSlots[idx]=makeClipSlot();};
  try{rec.stop();}catch{showToast('Could not finalize clip');}
 }
}
const replayWidth=18,replayCapacity=Math.ceil(REPLAY.seconds/REPLAY.interval)+1;
const livePose=new Float64Array(replayWidth);
const replayInput={gas:false,brake:false,hand:false,horn:false,landing:false,crash:false};
let replaySaveRequested=false,replayVehicle,replayScore=0,requestScore=0,previousSoundFrame=-1;
function resetReplay(){
 replayWrite=replayCount=gameState.takeCount=replayClock=0;replayRequest=-1;replaySaveRequested=false;document.body.classList.remove('is-replaying');
 replayVehicle=p1.vehicleType;replayScore=requestScore=0;previousSoundFrame=-1;
 stopClipSlot(replaySlot);replaySlot=null;
 dismissReplayPrompt();
 byId('replayControls').hidden=true;
}
function dismissReplayPrompt(){
 replayRequest=-1;promptEndsAt=0;replayScore=0;
 if(replayOffer){replayOffer.hidden=true;replayOffer.classList.remove('is-fading');}
}
function canOfferReplay(){
 const hud=replayOffer.parentElement;
 if(!FEATURES.replayPrompts||!settings.replayPrompts||gameState.mode!=='ride'||gameState.walking||p1.mountAnim||isTwoPlayer()||
  (gameState.gameMode==='race'&&gameState.countdown>0)||raceMenu.open||hud.hidden||hud.inert||
  (innerHeight>innerWidth&&document.body.classList.contains('layout-phone')))return false;
 for(const element of promptBlockers)if(!element.hidden)return false;
 return true;
}
function updateReplayPrompt(now){
 if(!promptEndsAt&&replayRequest<0)return;
 if(!canOfferReplay()||(promptEndsAt&&(now>=promptEndsAt||toastVisible()))||
  (replayRequest>=0&&now>=requestUntil)){dismissReplayPrompt();return;}
 if(promptEndsAt&&now>=promptEndsAt-REPLAY.promptFadeMs)replayOffer.classList.add('is-fading');
}
function toastVisible(){return FEATURES.notifications?hasActiveToast():!hudToast.hidden;}
function writePose(target,i){
 target[i]=gameState.posX;target[i+1]=gameState.posZ;target[i+2]=gameState.stunt.height;target[i+3]=gameState.heading;
 target[i+4]=gameState.stunt.pitch;target[i+5]=gameState.stunt.yaw;target[i+6]=gameState.stunt.roll;target[i+7]=gameState.lean;
 target[i+8]=p1.spin;target[i+9]=gameState.stunt.air;target[i+10]=gameState.stunt.crash;target[i+11]=gameState.driftSlip;
 target[i+12]=p1.velocity;target[i+13]=p1.stunt.slipAngle||0;target[i+14]=Boolean(p1.stunt.sliding);
 target[i+15]=Boolean(gameState.p1Boosting);
}
function sampleReplay(dt){
 if(!FEATURES.instantReplay||gameState.walking||isTwoPlayer())return;
 if(replayVehicle!==p1.vehicleType)resetReplay();
 replayClock+=dt;
 while(replayClock>=REPLAY.interval){
  replayClock-=REPLAY.interval;
  const i=replayWrite*replayWidth,input=getPlayerInput(1);
  writePose(replayRing,i);
  replayRing[i+16]=Number(input.gas)+2*Number(input.brake)+4*Number(input.hand);
  replayRing[i+17]=lastHornAt[1];
  replayWrite=(replayWrite+1)%replayCapacity;replayCount=Math.min(replayCapacity,replayCount+1);
 }
 if(replayRequest>=0){
  replayRequest=Math.max(0,replayRequest-dt);
  if(replayRequest===0&&!toastVisible()){replayRequest=-1;offerReplay();}
 }
}
function requestReplay(delay=0,score=0){
 const now=performance.now();
 if(!FEATURES.instantReplay||!FEATURES.replayPrompts||!settings.replayPrompts||isTwoPlayer()||now<nextPromptAt||
  replayRequest>=0&&score<requestScore)return;
 replayRequest=delay;requestScore=score;requestUntil=now+delay*1000+REPLAY.promptMs;
}
function hasReplayHighlight(){return replayScore>0;}
function offerReplay(){
 const now=performance.now();
 if(replayCount<2||now<nextPromptAt||now>=requestUntil||!canOfferReplay())return;
 replayScore=requestScore;
 gameState.takeCount=replayScore>0?Math.min(replayCount,Math.ceil(REPLAY.highlightSeconds/REPLAY.interval)):replayCount;
 const first=(replayWrite-gameState.takeCount+replayCapacity)%replayCapacity;
 for(let i=0;i<gameState.takeCount;i++){
  const from=((first+i)%replayCapacity)*replayWidth;
  for(let j=0;j<replayWidth;j++)replayTake[i*replayWidth+j]=replayRing[from+j];
 }
 promptEndsAt=now+REPLAY.promptMs;
 nextPromptAt=now+REPLAY.promptCooldownMs;
 replayOffer.hidden=false;
}
function playReplayOffer(){
 if(!promptEndsAt||replayOffer.hidden||performance.now()>=promptEndsAt||toastVisible()||!canOfferReplay())return;
 startReplay();
}
function startReplay(){
 if(isTwoPlayer()||!FEATURES.instantReplay||gameState.mode!=='ride'||gameState.walking||gameState.takeCount<2||replayVehicle!==p1.vehicleType)return;
 dismissReplayPrompt();
 gameState.replayPosition=0;gameState.lastReplayFrame=0;
 gameState.mode='replay';document.body.classList.add('is-replaying');renderTutorial();clearInput();updateEngine();
 byId('replayControls').hidden=false;
 const save=byId('saveReplay');save.hidden=!FEATURES.clipRecording;
 replaySaveRequested=false;
 stopClipSlot(replaySlot);
 replaySlot=FEATURES.clipRecording?makeClipSlot():null;
 save.disabled=!replaySlot;
 renderReplay(0);
}
function angleMix(a,b,t){return a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;}
function renderReplay(dt){
 const end=gameState.takeCount-1;
 if(gameState.replayPosition===0)previousSoundFrame=-1;
 gameState.replayPosition=Math.min(end,gameState.replayPosition+dt*REPLAY.slowRate/REPLAY.interval);
 const i=Math.min(end-1,Math.floor(gameState.replayPosition)),t=gameState.replayPosition-i;
 const a=i*replayWidth,b=a+replayWidth,nearest=t<.5?a:b;
 writePose(livePose,0);
 const {slipAngle,sliding}=p1.stunt,boosting=gameState.p1Boosting;
 try{
  gameState.posX=mix(replayTake[a],replayTake[b],t);gameState.posZ=mix(replayTake[a+1],replayTake[b+1],t);gameState.stunt.height=mix(replayTake[a+2],replayTake[b+2],t);
  gameState.heading=angleMix(replayTake[a+3],replayTake[b+3],t);gameState.stunt.pitch=angleMix(replayTake[a+4],replayTake[b+4],t);
  gameState.stunt.yaw=angleMix(replayTake[a+5],replayTake[b+5],t);gameState.stunt.roll=angleMix(replayTake[a+6],replayTake[b+6],t);
  gameState.lean=mix(replayTake[a+7],replayTake[b+7],t);
  p1.spin=mix(replayTake[a+8],replayTake[b+8],t);
  gameState.stunt.air=Boolean(replayTake[nearest+9]);gameState.stunt.crash=Boolean(replayTake[nearest+10]);
  gameState.driftSlip=mix(replayTake[a+11],replayTake[b+11],t);
  p1.velocity=mix(replayTake[a+12],replayTake[b+12],t);
  p1.stunt.slipAngle=mix(replayTake[a+13],replayTake[b+13],t);
  p1.stunt.sliding=Boolean(replayTake[nearest+14]);gameState.p1Boosting=Boolean(replayTake[nearest+15]);
  const orbit=gameState.heading+gameState.replayPosition*REPLAY.interval*REPLAY.orbitRate+1;
  const c=cameraState;
  c.x=gameState.posX+Math.sin(orbit)*REPLAY.distance;c.z=gameState.posZ+Math.cos(orbit)*REPLAY.distance;
  const ground=roadHeight(gameState.posX,gameState.posZ);c.y=Math.max(ground+.45,ground+gameState.stunt.height+REPLAY.height);c.tx=gameState.posX;c.ty=ground+gameState.stunt.height+1.5;c.tz=gameState.posZ;c.roll=0;
  keepCameraClear(c,gameState.posX,ground+gameState.stunt.height+1.4,gameState.posZ);
  if(FEATURES.replayAudio){
   const buttons=replayTake[nearest+16],last=previousSoundFrame;
   replayInput.gas=Boolean(buttons&1);replayInput.brake=Boolean(buttons&2);replayInput.hand=Boolean(buttons&4);
   replayInput.horn=last>=0&&replayTake[last+17]!==replayTake[nearest+17];
   replayInput.landing=last>=0&&replayTake[last+9]&&!replayTake[nearest+9]&&!replayTake[nearest+10];
   replayInput.crash=last>=0&&!replayTake[last+10]&&Boolean(replayTake[nearest+10]);
   updateReplayAudio(replayInput,dt);
   previousSoundFrame=nearest;
  }
  gameState.renderWorld();
 }finally{
  gameState.posX=livePose[0];gameState.posZ=livePose[1];gameState.stunt.height=livePose[2];gameState.heading=livePose[3];gameState.stunt.pitch=livePose[4];
  gameState.stunt.yaw=livePose[5];gameState.stunt.roll=livePose[6];gameState.lean=livePose[7];
  p1.spin=livePose[8];gameState.stunt.air=Boolean(livePose[9]);gameState.stunt.crash=livePose[10];gameState.driftSlip=livePose[11];
  p1.velocity=livePose[12];p1.stunt.slipAngle=slipAngle;p1.stunt.sliding=sliding;gameState.p1Boosting=boosting;
 }
 if(gameState.replayPosition===end)endReplay();
}
function saveReplayClip(){
 if(!FEATURES.clipRecording||!replaySlot||gameState.mode!=='replay')return;
 replaySaveRequested=true;
 byId('saveReplay').disabled=true;
}
function endReplay(){
 if(gameState.mode!=='replay')return;
 if(replaySaveRequested&&replaySlot)saveClip(replaySlot);else stopClipSlot(replaySlot);
 replaySlot=null;replaySaveRequested=false;gameState.jumpReplayAutoTimer=0;
 gameState.replayPosition=gameState.takeCount=gameState.lastReplayFrame=0;
 dismissReplayPrompt();clearInput();
 byId('replayControls').hidden=true;document.body.classList.remove('is-replaying');resume();follow(1);gameState.renderWorld();
}
export {
 angleMix, dismissReplayPrompt, endReplay, hasReplayHighlight, playReplayOffer, renderReplay, replayCapacity, replayCount, replayRing, replaySlot,
 replayTake, replayWidth, replayWrite, requestReplay, resetReplay, sampleReplay, saveClip,
 saveReplayClip, setupReplay, startClipRecording, startReplay, stopClipSlot, updateReplayPrompt,
};
