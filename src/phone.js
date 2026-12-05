import { FEATURES } from './config.js';
import { resize } from './render.js';
import { gameState } from './state.js';
import { showToast } from './ui.js';
import { isPhoneLayout } from './phone-ui.js';
import { byId } from './world.js';

export const phonePointer=matchMedia('(pointer: coarse)');

export function setupPhoneExperience(){
 if(!FEATURES.phoneExperience)return;
 const root=document.documentElement,button=byId('fullscreen');
 const playing=()=>['ride','photo','replay'].includes(gameState.mode);
 const fullscreen=()=>document.fullscreenElement||document.webkitFullscreenElement;
 const enter=root.requestFullscreen||root.webkitRequestFullscreen;
 const exit=document.exitFullscreen||document.webkitExitFullscreen;
 root.classList.add('phone-experience');
 button.hidden=false;

 let wakeLock=null,wakePending=false,interacted=false;
 async function requestWakeLock(){
  if(!phonePointer.matches||!interacted||document.hidden||!navigator.wakeLock||wakeLock||wakePending)return;
  wakePending=true;
  try{
   const lock=await navigator.wakeLock.request('screen');
   wakeLock=lock;
   lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null;},{once:true});
  }catch{}finally{wakePending=false;}
 }
 window.addEventListener('touchend',event=>{
  if(!event.isTrusted)return;
  interacted=true;
  requestWakeLock();
 },{passive:true});
 document.addEventListener('visibilitychange',requestWakeLock);
 function preventPlayGesture(event){
  if(isPhoneLayout()&&event.target.closest?.('#phoneMenuPanel'))return;
  if(playing()&&event.cancelable&&!event.target.closest?.('#radioPanel,#radioVideoPanel'))event.preventDefault();
 }
 for(const type of ['touchmove','gesturestart','gesturechange','gestureend']){
  document.addEventListener(type,preventPlayGesture,{passive:false});
 }

 function syncFullscreen(){
  const active=Boolean(fullscreen());
  button.textContent=active?'Exit fullscreen':'Fullscreen';
  button.setAttribute('aria-pressed',String(active));
  resize();
 }
 document.addEventListener('fullscreenchange',syncFullscreen);
 document.addEventListener('webkitfullscreenchange',syncFullscreen);
 button.addEventListener('click',async()=>{
  try{
   if(fullscreen()&&exit)await exit.call(document);
   else if(enter)await enter.call(root);
   else showToast('Fullscreen is unavailable. On iPhone, use Add to Home Screen.',4);
  }catch{
   showToast('The browser did not allow fullscreen.',3);
  }
 });
}
