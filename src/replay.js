import {
 updateEngine,
} from './audio.js';
import {
 CLIP, FEATURES, REPLAY, tr,
} from './config.js';
import {
 clearInput,
} from './input.js';
import {
 isTwoPlayer,
} from './multiplayer.js';
import {
 cameraState,
} from './simulation.js';
import {
 renderTutorial, resume, showToast,
} from './ui.js';
import {
 byId, follow, keepCameraClear, mix, roadHeight,
} from './world.js';
import { gameState } from './state.js';

let
 clipMime, clipSlots, clipSwitchTimer, clipActive, replayRing, replayTake, replayWrite,
 replayCount, replayClock, replayRequest, replaySlot;

function setupReplay(){
 // Clip Recording (rolling 20s WebM buffer using staggered MediaRecorder slots)
 gameState.clipStream=null;
 clipMime='';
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
 byId('replayOffer').onclick=startReplay;
 byId('exitReplay').onclick=endReplay;
 byId('saveReplay').onclick=saveReplayClip;
}
function pickClipMime(){
 if(typeof MediaRecorder==='undefined')return '';
 for(const m of ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'])if(MediaRecorder.isTypeSupported(m))return m;
 return '';
}
function makeClipSlot(){
 if(!gameState.clipStream||!clipMime)return null;
 const chunks=[];
 const rec=new MediaRecorder(gameState.clipStream,{mimeType:clipMime,videoBitsPerSecond:CLIP.videoBitsPerSecond});
 const slot={rec,chunks,startedAt:performance.now()};
 rec.ondataavailable=e=>{if(e.data&&e.data.size>0)chunks.push(e.data);};
 try{rec.start(CLIP.sliceMs);}catch{return null;}
 return slot;
}
function stopClipSlot(slot){
 if(!slot)return;
 try{if(slot.rec.state!=='inactive')slot.rec.stop();}catch{}
}
function startClipRecording(){
 if(!FEATURES.clipRecording)return;
 const canvas=byId('view')||byId('fallback');
 if(!canvas||!canvas.captureStream||typeof MediaRecorder==='undefined'){clipActive=false;return;}
 if(!clipMime)clipMime=pickClipMime();
 if(!clipMime){clipActive=false;return;}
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
  const blob=new Blob(chunks,{type:clipMime});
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
const replayWidth=7,replayCapacity=Math.ceil(REPLAY.seconds/REPLAY.interval)+1;
const livePose=new Float64Array(replayWidth);
let replaySaveRequested=false;
function resetReplay(){
 replayWrite=replayCount=gameState.takeCount=replayClock=0;replayRequest=-1;replaySaveRequested=false;document.body.classList.remove('is-replaying');
 stopClipSlot(replaySlot);replaySlot=null;
 byId('replayOffer').hidden=byId('replayControls').hidden=true;
}
function writePose(target,i){
 target[i]=gameState.posX;target[i+1]=gameState.posZ;target[i+2]=gameState.stunt.height;target[i+3]=gameState.heading;
 target[i+4]=gameState.stunt.pitch;target[i+5]=gameState.stunt.yaw;target[i+6]=gameState.stunt.roll+gameState.lean;
}
function sampleReplay(dt){
 if(!FEATURES.instantReplay||gameState.walking)return;
 replayClock+=dt;
 while(replayClock>=REPLAY.interval){
  replayClock-=REPLAY.interval;
  writePose(replayRing,replayWrite*replayWidth);
  replayWrite=(replayWrite+1)%replayCapacity;replayCount=Math.min(replayCapacity,replayCount+1);
 }
 if(replayRequest>=0){replayRequest-=dt;if(replayRequest<=0){replayRequest=-1;offerReplay();}}
}
function requestReplay(delay=0){if(FEATURES.instantReplay)replayRequest=delay;}
function offerReplay(){
 if(replayCount<2)return;
 gameState.takeCount=replayCount;
 const first=(replayWrite-replayCount+replayCapacity)%replayCapacity;
 for(let i=0;i<gameState.takeCount;i++){
  const from=((first+i)%replayCapacity)*replayWidth;
  for(let j=0;j<replayWidth;j++)replayTake[i*replayWidth+j]=replayRing[from+j];
 }
 byId('replayOffer').hidden=false;
}
function startReplay(){
 if(isTwoPlayer()||!FEATURES.instantReplay||gameState.mode!=='ride'||gameState.walking||gameState.takeCount<2)return;
 gameState.mode='replay';document.body.classList.add('is-replaying');renderTutorial();clearInput();updateEngine();gameState.replayPosition=0;
 byId('replayOffer').hidden=true;byId('replayControls').hidden=false;
 const save=byId('saveReplay');save.hidden=!FEATURES.clipRecording;save.disabled=true;
 replaySaveRequested=false;
 stopClipSlot(replaySlot);renderReplay(0);
 replaySlot=FEATURES.clipRecording?makeClipSlot():null;
 if(replaySlot){
  const slot=replaySlot;
  slot.rec.addEventListener('stop',()=>{
   if(replaySlot!==slot||gameState.mode!=='replay')return;
   save.disabled=false;
   if(replaySaveRequested){replaySaveRequested=false;saveClip(slot);}
  },{once:true});
 }
}
function angleMix(a,b,t){return a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;}
function renderReplay(dt){
 const end=gameState.takeCount-1;
 gameState.replayPosition=Math.min(end,gameState.replayPosition+dt*REPLAY.slowRate/REPLAY.interval);
 const i=Math.min(end-1,Math.floor(gameState.replayPosition)),t=gameState.replayPosition-i;
 const a=i*replayWidth,b=a+replayWidth;
 writePose(livePose,0);
 const oldLean=gameState.lean;
 try{
  gameState.posX=mix(replayTake[a],replayTake[b],t);gameState.posZ=mix(replayTake[a+1],replayTake[b+1],t);gameState.stunt.height=mix(replayTake[a+2],replayTake[b+2],t);
  gameState.heading=angleMix(replayTake[a+3],replayTake[b+3],t);gameState.stunt.pitch=angleMix(replayTake[a+4],replayTake[b+4],t);
  gameState.stunt.yaw=angleMix(replayTake[a+5],replayTake[b+5],t);gameState.stunt.roll=angleMix(replayTake[a+6],replayTake[b+6],t);gameState.lean=0;
  const orbit=gameState.heading+gameState.replayPosition*REPLAY.interval*REPLAY.orbitRate+1;
  const c=cameraState;
  c.x=gameState.posX+Math.sin(orbit)*REPLAY.distance;c.z=gameState.posZ+Math.cos(orbit)*REPLAY.distance;
  const ground=roadHeight(gameState.posX,gameState.posZ);c.y=Math.max(ground+.45,ground+gameState.stunt.height+REPLAY.height);c.tx=gameState.posX;c.ty=ground+gameState.stunt.height+1.5;c.tz=gameState.posZ;c.roll=0;
  keepCameraClear(c,gameState.posX,ground+gameState.stunt.height+1.4,gameState.posZ);
  gameState.renderWorld();
 }finally{
  gameState.posX=livePose[0];gameState.posZ=livePose[1];gameState.stunt.height=livePose[2];gameState.heading=livePose[3];gameState.stunt.pitch=livePose[4];
  gameState.stunt.yaw=livePose[5];gameState.stunt.roll=livePose[6]-oldLean;gameState.lean=oldLean;
 }
 if(gameState.replayPosition===end){
  stopClipSlot(replaySlot);
  if(!replaySlot){
   byId('saveReplay').disabled=false;
   if(replaySaveRequested){replaySaveRequested=false;saveReplayClip();}
  }
 }
}
function saveReplayClip(){
 if(!FEATURES.clipRecording)return;
 if(byId('saveReplay').disabled){replaySaveRequested=true;return;}
 if(replaySlot)saveClip(replaySlot);
 else showToast('Clip recording unsupported in this browser');
}
function endReplay(){
 if(gameState.mode!=='replay')return;
 stopClipSlot(replaySlot);byId('replayControls').hidden=true;document.body.classList.remove('is-replaying');resume();follow(1);gameState.renderWorld();
 byId('replayOffer').hidden=false;
}
export {
 angleMix, endReplay, renderReplay, replayCapacity, replayCount, replayRing, replaySlot,
 replayTake, replayWidth, replayWrite, requestReplay, resetReplay, sampleReplay, saveClip,
 saveReplayClip, setupReplay, startClipRecording, startReplay, stopClipSlot,
};
