import { FEATURES } from './config.js';
import { byId } from './world.js';

export function setupInstall(){
 if(!FEATURES.installable)return;
 const button=byId('installGame'),hint=byId('installHint');
 const showHint=text=>{hint.textContent=text;hint.hidden=false;};
 let prompt=null;
 const applePhone=/iPad|iPhone|iPod/.test(navigator.userAgent)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const installed=matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches||navigator.standalone;
 button.hidden=!applePhone||installed;
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  prompt=event;
  button.hidden=false;
 });
 window.addEventListener('appinstalled',()=>{prompt=null;button.hidden=true;});
 button.onclick=async()=>{
  if(prompt){
   const pending=prompt;prompt=null;
   button.hidden=true;
   try{await pending.prompt();}catch{showHint('The browser could not open the install prompt.');}
  }else if(applePhone)showHint('In Safari, tap Share, then Add to Home Screen.');
 };
 if(import.meta.env.PROD&&'serviceWorker' in navigator){
  navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});
 }
}
