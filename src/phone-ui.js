import { FEATURES, PHONE_UI, settings, settingsSave, SETTINGS } from './config.js';
import { phonePointer } from './phone.js';
import { refuelHint } from './fuel-copy.js';
import { dismissReplayPrompt } from './replay.js';

const byId=id=>document.getElementById(id);
let hud, menu, menuPanel, stunts, stuntPanel, overlay, install, installHint, installAnchor;
let phoneLayout=false, mouseActive=false;
let contextButton, contextIcon, contextLabel, contextStatus, contextProgress, contextAction, contextShortfall, contextPointer=null, stopRefuel;

export const isPhoneLayout=()=>phoneLayout;

export function phoneContextEnabled(){
 return phoneLayout&&FEATURES.phoneContextAction&&FEATURES.touchControls&&settings.showTouchButtons;
}

function releaseContextPointer(){
 if(contextPointer===null)return;
 const pointer=contextPointer;
 contextPointer=null;
 stopRefuel();
 if(contextButton.hasPointerCapture(pointer))contextButton.releasePointerCapture(pointer);
}

export function updatePhoneContextAction(action, filling=false, progress=0, shortfall=false){
 if(!contextButton)return;
 const actionChanged=action!==contextAction;
 if(actionChanged){
  releaseContextPointer();
  contextAction=action;
  contextButton.hidden=!action;
  contextButton.disabled=action==='refuelUnavailable';
  if(action){
   const [label,icon]=PHONE_UI.contextActions[action==='refuelUnavailable'?'refuel':action];
   contextLabel.textContent=label;
   contextIcon.textContent=icon;
  }
 }
 if(actionChanged||shortfall!==contextShortfall){
  contextShortfall=shortfall;
  contextStatus.hidden=!shortfall;
  if(action==='refuel')contextButton.setAttribute('aria-description',shortfall?refuelHint.touch+'. '+refuelHint.shortfall:refuelHint.touch);
  else if(shortfall)contextButton.setAttribute('aria-description',refuelHint.shortfall);
  else contextButton.removeAttribute('aria-description');
 }
 contextProgress.hidden=action!=='refuel'||!filling;
 if(!contextProgress.hidden)contextProgress.value=progress;
}

export function setupPhoneContextAction(start, stop, activate){
 if(!FEATURES.phoneUI||!FEATURES.phoneContextAction)return;
 contextButton=byId('phoneContextAction');
 [contextIcon,contextLabel,contextStatus,contextProgress]=contextButton.children;
 contextStatus.textContent=refuelHint.shortfall;
 stopRefuel=stop;
 contextButton.addEventListener('pointerdown',event=>{
  if(!contextAction||contextPointer!==null||event.button!==0)return;
  event.preventDefault();
  if(contextAction!=='refuel'){activate(contextAction);return;}
  start();
  contextPointer=event.pointerId;
  contextButton.setPointerCapture(contextPointer);
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])contextButton.addEventListener(type,event=>{
  if(event.pointerId===contextPointer)releaseContextPointer();
 });
 contextButton.addEventListener('click',event=>{
  if(event.detail===0&&contextAction&&contextAction!=='refuel')activate(contextAction);
 });
 window.addEventListener('blur',releaseContextPointer);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseContextPointer();});
}

export function placeRideTools(soloRace){
 const tools=byId('rideTools'), actions=byId('raceActions'), raceMenu=byId('raceMenu'), race=byId('raceModeBtn');
 const focused=document.activeElement===race;
 raceMenu.open=false;
 actions.hidden=!soloRace||phoneLayout;
 if(phoneLayout){
  tools.insertBefore(race,byId('viewMode'));
  menuPanel.prepend(tools);
 }else if(soloRace){
  actions.prepend(race);
  raceMenu.append(tools);
 }else{
  actions.before(tools);
  byId('viewMode').before(race);
 }
 if(focused)race.focus();
}

function setMenu(open){
 if(open)dismissReplayPrompt();
 menuPanel.hidden=!open;
 menu.setAttribute('aria-expanded',String(open));
 if(open)menuPanel.scrollTop=0;
}

function setStunts(open){
 hud.classList.toggle('phone-stunts-open',open);
 stunts.setAttribute('aria-expanded',String(open||hud.classList.contains('phone-airborne')));
}

function placeInstall(){
 const inMenu=install.parentNode===menuPanel;
 const useMenu=phoneLayout&&overlay.hidden;
 if(useMenu&&!inMenu)menuPanel.append(install,installHint);
 else if(!useMenu&&inMenu)installAnchor.before(install,installHint);
 if(!overlay.hidden){setMenu(false);setStunts(false);}
}

export function updatePhoneLayout(){
 if(!hud)return;
 const {body}=document;
 const opacity=Number(settings.phoneOpacity);
 body.style.setProperty('--phone-opacity',Number.isFinite(opacity)?Math.max(PHONE_UI.minOpacity,Math.min(PHONE_UI.maxOpacity,opacity)):PHONE_UI.opacity);
 body.classList.toggle('phone-map-off',settings.phoneMinimap===false);
 const phone=settings.uiLayout==='phone'||(settings.uiLayout!=='desktop'&&phonePointer.matches&&!mouseActive&&
  Math.min(innerWidth,innerHeight)<=PHONE_UI.maxShortSide);
 body.classList.toggle('layout-phone',phone);
 body.classList.toggle('layout-desktop',!phone);
 if(!phone||innerHeight>innerWidth||!settings.showTouchButtons)updatePhoneContextAction(null);
 if(phone===phoneLayout){
  if(phone&&innerHeight>innerWidth){setMenu(false);setStunts(false);}
  return;
 }
 phoneLayout=phone;
 const drive=hud.querySelector('.touch-drive'), actions=hud.querySelector('.touch-actions');
 const horn=byId('touchHorn');
 if(phone){
  drive.append(horn);
  stuntPanel.append(...actions.querySelectorAll('[data-key]'));
 }else{
  actions.prepend(horn);
  actions.append(...stuntPanel.children);
 }
 setMenu(false);
 setStunts(false);
 placeRideTools(hud.classList.contains('is-solo-race'));
 placeInstall();
}

// Reuse the HUD's existing vehicle proximity and airborne state.
export function updatePhoneHudLayout(airborne, canWalk, onlineRace){
 hud.classList.toggle('phone-walk-available',canWalk);
 if(hud.classList.contains('phone-airborne')!==airborne){
  hud.classList.toggle('phone-airborne',airborne);
  setStunts(hud.classList.contains('phone-stunts-open'));
 }
 hud.classList.toggle('phone-online-race',onlineRace);
}

function setupPhoneSpeed(){
 const root=document.documentElement, speed=hud.querySelector('.speed');
 const groups=hud.querySelectorAll('.touch-steer,.touch-actions,.touch-drive');
 function positionSpeed(){
  if(!phoneLayout||!speed.getClientRects().length)return;
  const frame=hud.getBoundingClientRect();
  const mirrored=root.classList.contains('touch-left-handed');
  const bottom=speed.getBoundingClientRect().bottom;
  const badgeEdge=bottom>innerHeight-PHONE_UI.badgeHeight?innerWidth-PHONE_UI.badgeWidth:frame.right;
  let left=frame.left,right=frame.right;
  for(const group of groups){
   const box=group.getBoundingClientRect();
   if(!box.width)continue;
   const isDrive=group.classList.contains('touch-drive');
   if(isDrive===mirrored)left=Math.max(left,box.right);
   else right=Math.min(right,box.left);
  }
  const midpoint=(left+right)/2;
  right=Math.min(right,badgeEdge);
  const center=midpoint<right?midpoint:(left+right)/2;
  speed.style.setProperty('--phone-speed-center',center-frame.left+'px');
  speed.style.setProperty('--phone-speed-room',Math.max(0,2*Math.min(center-left,right-center))+'px');
 }
 const resizeObserver=new ResizeObserver(positionSpeed);
 resizeObserver.observe(hud);
 for(const group of groups)resizeObserver.observe(group);
 new MutationObserver(positionSpeed).observe(root,{attributeFilter:['class','style']});
}

export function setupPhoneUI(){
 if(!FEATURES.phoneUI)return;
 hud=byId('hud');menu=byId('phoneMenu');menuPanel=byId('phoneMenuPanel');
 stunts=byId('phoneStunts');stuntPanel=byId('phoneStuntPanel');
 overlay=byId('overlay');install=byId('installGame');installHint=byId('installHint');
 installAnchor=installHint.nextElementSibling;
 document.body.style.setProperty('--phone-badge-width',PHONE_UI.badgeWidth+'px');
 document.body.style.setProperty('--phone-badge-height',PHONE_UI.badgeHeight+'px');
 if(FEATURES.phoneContextAction){
  hud.classList.add('phone-context-enabled');
  hud.style.setProperty('--phone-context-size',PHONE_UI.contextSize+'px');
 }
 menu.onclick=()=>setMenu(menuPanel.hidden);
 stunts.onclick=()=>setStunts(!hud.classList.contains('phone-stunts-open'));
 byId('phoneMapToggle').onclick=()=>{
  settings.phoneMinimap=false;
  settingsSave(SETTINGS.key,settings);
  updatePhoneLayout();
 };
 document.addEventListener('pointerdown',event=>{
  if(!phoneLayout)return;
  if(!menuPanel.hidden&&!menuPanel.contains(event.target)&&event.target!==menu)setMenu(false);
  if(!event.target.closest('.touch'))setStunts(false);
 },true);
 menuPanel.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(button&&button!==install){
   setMenu(false);
   if(hud.contains(document.activeElement))menu.focus({preventScroll:true});
  }
 });
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||menuPanel.hidden)return;
  event.preventDefault();
  event.stopPropagation();
  setMenu(false);
  menu.focus();
 },true);
 hud.addEventListener('contextmenu',event=>{
  if(phoneLayout&&event.target.closest('button,.walk-stick'))event.preventDefault();
 });
 const watchInput=event=>{
  if(event.pointerType!=='mouse'&&event.pointerType!=='touch')return;
  const mouse=event.pointerType==='mouse';
  if(mouseActive===mouse)return;
  mouseActive=mouse;
  updatePhoneLayout();
 };
 window.addEventListener('pointerdown',watchInput);
 window.addEventListener('pointermove',event=>{if(event.pointerType==='mouse')watchInput(event);});
 window.addEventListener('resize',updatePhoneLayout);
 window.addEventListener('orientationchange',updatePhoneLayout);
 phonePointer.addEventListener('change',()=>{
  mouseActive=false;
  updatePhoneLayout();
 });
 const layerObserver=new MutationObserver(()=>{
  if(!phoneLayout)return;
  placeInstall();
  if(hud.hidden||hud.inert){setMenu(false);setStunts(false);updatePhoneContextAction(null);}
 });
 layerObserver.observe(overlay,{attributeFilter:['hidden']});
 layerObserver.observe(hud,{attributeFilter:['hidden','inert']});
 setupPhoneSpeed();
 updatePhoneLayout();
}
