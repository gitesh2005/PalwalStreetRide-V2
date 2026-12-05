import { FEATURES, NOTIFY, PHONE_UI, settings, tr } from './config.js';

const byId=id=>document.getElementById(id);
const panelIds=['tutorialTip','fuelService1','fuelService2','contextPrompt','activityHud','waypoint1','waypoint2'];
const blockerSelector='#hud button,#hud summary,#hud .speed,#hud .race-hud,#hud .mapbox,#hud .stunts,#hud .top-left,#hud .controls,#hud .route,#hud .online-comm,#hud .notification-exception,#phoneMenuPanel,#radioPanel,#radioVideoPanel';
const cooldowns=new Map();
const priority={info:0,success:1,warning:2,danger:3};
const slots=[];
let hud, minimap, score, pause, connection, safeArea, school, panels, blockers, frame=0, pending=null, sequence=0;
let schoolLeaving=0;

function allowed(kind){
 return settings.notifications==='all'||(settings.notifications==='important'&&(kind==='warning'||kind==='danger'));
}
function scheduleLayout(){
 if(hud&&!frame)frame=requestAnimationFrame(layout);
}
function overlaps(left,top,right,bottom,box){
 return left<box.right&&right>box.left&&top<box.bottom&&bottom>box.top;
}
function place(element, x, y, width, right, safe, obstacles){
 if(width<NOTIFY.minWidth)return false;
 const style=element.style;
 style.width='max-content';style.maxWidth=width+'px';
 const w=element.offsetWidth,h=element.offsetHeight;
 const left=right?x-w:x;
 if(left<safe.left||left+w>safe.right||!w||!h)return false;
 const maxBottom=safe.top+(safe.bottom-safe.top)*NOTIFY.cornerHeight;
 while(y+h<=maxBottom){
  let next=y;
  for(const box of obstacles)if(overlaps(left,y,left+w,y+h,box))next=Math.max(next,box.bottom+NOTIFY.gap);
  if(next===y){
   style.left=left+'px';style.top=y+'px';style.right=style.bottom='auto';style.visibility='visible';
   obstacles.push(element.getBoundingClientRect());
   return true;
  }
  y=next;
 }
 return false;
}
function layout(){
 frame=0;
 if(school.hidden&&panels.every(panel=>panel.hidden)&&slots.every(slot=>slot.element.hidden))return;
 const safe=safeArea.getBoundingClientRect();
 const phone=document.body.classList.contains('layout-phone');
 const rightHanded=!document.documentElement.classList.contains('touch-left-handed');
 const obstacles=[];
 for(const element of blockers){
  if(element.closest('.notification-managed')||!element.getClientRects().length)continue;
  obstacles.push(element.getBoundingClientRect());
 }
 const keep={left:innerWidth*(1-NOTIFY.keepOutWidth)/2,right:innerWidth*(1+NOTIFY.keepOutWidth)/2,
  top:innerHeight*(1-NOTIFY.keepOutHeight)/2,bottom:innerHeight*(1+NOTIFY.keepOutHeight)/2};
 obstacles.push(keep);
 if(phone)obstacles.push({left:innerWidth-PHONE_UI.badgeWidth,right:innerWidth,top:innerHeight-PHONE_UI.badgeHeight,bottom:innerHeight});
 const map=minimap.getBoundingClientRect(), points=score.getBoundingClientRect();
 const leftTop=Math.max(safe.top,connection.getBoundingClientRect().bottom+NOTIFY.gap);
 const rightTop=Math.max(safe.top,pause.getBoundingClientRect().bottom+NOTIFY.gap);
 const phoneTop=Math.max(safe.top,points.bottom+NOTIFY.gap);
 const width=phone?Math.floor(innerWidth*NOTIFY.phoneWidth):NOTIFY.desktopWidth;
 const phoneEdge=rightHanded?safe.left:safe.right;
 const mapGap=map.width?map.right-safe.left+NOTIFY.gap:0;
 const phoneX=phoneEdge+(rightHanded?mapGap:-mapGap);
 const sideWidth=rightHanded?keep.left-safe.left-NOTIFY.gap:safe.right-keep.right-NOTIFY.gap;
 const visibleSlots=slots.filter(slot=>!slot.element.hidden).sort((a,b)=>a.sequence-b.sequence);
 const elements=[...panels.slice(0,2),school,...panels.slice(2),...visibleSlots.map(slot=>slot.element)];
 let count=0;
 for(const element of elements){
  if(element.hidden)continue;
  element.style.visibility='hidden';
  if(count>=NOTIFY.limit)continue;
  const placed=phone?(
   place(element,phoneX,phoneTop,width,!rightHanded,safe,obstacles)||
   place(element,phoneEdge,phoneTop,Math.min(width,sideWidth),!rightHanded,safe,obstacles)
  ):(
   place(element,safe.left,leftTop,width,false,safe,obstacles)||
   place(element,safe.right,rightTop,width,true,safe,obstacles)||
   place(element,safe.left,leftTop,Math.min(width,keep.left-safe.left-NOTIFY.gap),false,safe,obstacles)||
   place(element,safe.right,rightTop,Math.min(width,safe.right-keep.right-NOTIFY.gap),true,safe,obstacles)
  );
  if(placed)count++;
 }
}

function finishSlot(slot){
 clearTimeout(slot.timer);
 slot.element.hidden=true;
 slot.id=slot.text='';slot.leaving=false;
 scheduleLayout();
 if(pending){const next=pending;pending=null;show(slot,next.id,next.text,next.kind);}
}
function fadeSlot(slot){
 if(slot.leaving)return;
 clearTimeout(slot.timer);slot.leaving=true;
 slot.element.classList.remove('notification-enter');slot.element.classList.add('notification-exit');
 slot.timer=setTimeout(()=>finishSlot(slot),NOTIFY.fadeMs);
}
function show(slot,id,text,kind){
 slot.id=id;slot.text=text;slot.sequence=++sequence;
 const element=slot.element;
 element.dataset.kind=kind;element.textContent=text;element.style.visibility='hidden';element.hidden=false;
 element.classList.remove('notification-exit');element.classList.add('notification-enter');
 slot.timer=setTimeout(()=>fadeSlot(slot),NOTIFY.duration[kind]-NOTIFY.fadeMs);
 scheduleLayout();
}
export function notify(id,text,kind='info'){
 if(!hud||!allowed(kind))return;
 if(slots.some(slot=>slot.id===id&&slot.text===text)||pending?.id===id&&pending.text===text)return;
 const now=performance.now(),cooldown=NOTIFY.cooldown[id]??NOTIFY.defaultCooldownMs;
 if(now<(cooldowns.get(id)??-Infinity)+cooldown)return;
 const empty=slots.find(slot=>slot.element.hidden);
 if(empty)show(empty,id,text,kind);
 else{
  const oldest=slots[0].sequence<slots[1].sequence?slots[0]:slots[1];
  if(!oldest.leaving&&priority[kind]<priority[oldest.element.dataset.kind]||pending&&priority[kind]<priority[pending.kind])return;
  pending={id,text,kind};
  fadeSlot(oldest);
 }
 cooldowns.delete(id);cooldowns.set(id,now);
 if(cooldowns.size>NOTIFY.cooldownHistory)cooldowns.delete(cooldowns.keys().next().value);
}
export function hasActiveToast(){
 return slots.some(({element})=>!element.hidden);
}
export function refreshNotifications(){
 pending=null;
 for(const slot of slots)if(!slot.element.hidden&&!allowed(slot.element.dataset.kind))finishSlot(slot);
 if(settings.notifications==='off')setSchoolNotification(false);
 scheduleLayout();
}
export function setSchoolNotification(inside,limit,kind){
 if(!school)return;
 if(inside&&settings.notifications!=='off'){
  if(schoolLeaving){clearTimeout(schoolLeaving);schoolLeaving=0;}
  if(school.hidden){school.querySelector('strong').textContent=limit;school.hidden=false;school.classList.add('notification-enter');scheduleLayout();}
  school.classList.remove('notification-exit');
  if(school.dataset.kind!==kind)school.dataset.kind=kind;
 }else if(!school.hidden&&!schoolLeaving){
  school.classList.remove('notification-enter');school.classList.add('notification-exit');
  schoolLeaving=setTimeout(()=>{school.hidden=true;schoolLeaving=0;scheduleLayout();},NOTIFY.fadeMs);
 }
}
export function setupNotifications(){
 if(!FEATURES.notifications)return;
 hud=byId('hud');minimap=hud.querySelector('.mapbox');score=hud.querySelector('.stunts');pause=byId('pause');connection=hud.querySelector('.top-left');
 const root=document.documentElement,area=byId('notificationArea');
 root.classList.add('notifications-enabled');root.style.setProperty('--notification-fade',NOTIFY.fadeMs+'ms');
 safeArea=document.createElement('div');
 safeArea.style.cssText='position:fixed;inset:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));visibility:hidden;pointer-events:none';
 area.append(safeArea);
 for(let i=0;i<NOTIFY.limit;i++){
  const element=document.createElement('div');element.hidden=true;element.className='notification-managed notification-text';
  element.dataset.notification='toast';area.append(element);slots.push({element,id:'',text:'',sequence:0,timer:0,leaving:false});
 }
 school=document.createElement('div');school.hidden=true;school.className='notification-managed';school.dataset.notification='school';
 const number=document.createElement('strong');school.append(tr('SCHOOL')+' ',number,' km/h');area.append(school);
 panels=panelIds.map(byId);
 for(const panel of panels){panel.classList.add('notification-managed');panel.dataset.notification='panel';panel.style.visibility='hidden';}
 for(const {id,x,phoneTop,desktopTop,splitX} of NOTIFY.exceptions){
  const element=byId(id);element.classList.add('notification-exception');
  element.style.setProperty('--notification-x',x+'%');
  element.style.setProperty('--notification-phone-top',phoneTop+'px');element.style.setProperty('--notification-desktop-top',desktopTop+'px');
  if(splitX)element.style.setProperty('--notification-split-x',splitX+'%');
 }
 blockers=[...document.querySelectorAll(blockerSelector)];
 const resize=new ResizeObserver(scheduleLayout);
 for(const element of [...panels,...blockers,safeArea])resize.observe(element);
 const observer=new MutationObserver(records=>{
  let changed=false;
  for(const {target,attributeName,oldValue} of records){
   if(attributeName==='hidden'&&target.getAttribute('hidden')===oldValue)continue;
   if(attributeName==='hidden'&&target.classList.contains('notification-managed')&&!target.hidden)target.style.visibility='hidden';
   changed=true;
  }
  if(changed){if(frame)cancelAnimationFrame(frame);layout();}
 });
 observer.observe(root,{attributeFilter:['class']});observer.observe(document.body,{attributeFilter:['class']});
 observer.observe(hud,{subtree:true,attributeFilter:['hidden'],attributeOldValue:true});
 observer.observe(byId('tutorialTip'),{attributeFilter:['hidden'],attributeOldValue:true,subtree:true});
 window.addEventListener('resize',scheduleLayout);
 scheduleLayout();
}
