import { DISTRICTS, FEATURES, settings } from './config.js';
import { findNearestFreeSpot, legal, prepareVehicleCells } from './collision.js';
import { teleportLocation } from './districts.js';
import { clearInput } from './input.js';
import { isTwoPlayer } from './multiplayer.js';
import { resetReplay } from './replay.js';
import { freshStuntAt, p1 } from './simulation.js';
import { gameState } from './state.js';
import { resume, showToast, updateHud } from './ui.js';
import { byId, districtsAvailable, follow, showDistrictBanner, walkCameraBlend } from './world.js';

let button,panel,returnFocus;

export function syncTeleportControl(){
 if(button)button.hidden=!FEATURES.districtTeleport||!settings.developerTeleport||!districtsAvailable();
}

function close(){
 panel.hidden=true;byId('hud').inert=false;resume();
 if(returnFocus?.getClientRects().length)returnFocus.focus();
}

function teleport(area){
 const target=teleportLocation(area);let {x,z}=target;const {heading}=target;
 prepareVehicleCells(x,z);
 if(!legal(x,z,heading)){
  const free=findNearestFreeSpot(x,z,heading,1,16,1);
  if(!free){close();showToast('No clear space at '+area.name);return;}
  [x,z]=free;
 }
 clearInput();resetReplay();
 p1.x=x;p1.z=z;p1.heading=heading;p1.velocity=p1.steer=p1.lean=0;
 const {total,best,driftBank}=p1.stunt;
 p1.stunt=freshStuntAt(x,z,heading);Object.assign(p1.stunt,{total,best,driftBank});
 p1.jumpTrack=null;p1.pose=null;p1.mountAnim=null;p1.stuckTime=p1.flipTimer=p1.riderPoseDt=0;
 walkCameraBlend.active=false;
 gameState.driftSlip=0;gameState.p1Boosting=false;
 if(gameState.walking){gameState.walkX=x;gameState.walkZ=z;gameState.walkYaw=heading;}
 close();follow(1);gameState.renderWorld();updateHud();showDistrictBanner(area);
}

export function setupTeleport(){
 if(!FEATURES.districtTeleport||!FEATURES.districts)return;
 panel=byId('districtTeleport');
 button=document.createElement('button');button.id='openDistrictTeleport';button.type='button';button.textContent='Teleport';
 byId('rideTools').append(button);
 const list=byId('districtTeleportList');
 for(const area of DISTRICTS.areas){
  const destination=document.createElement('button');destination.type='button';destination.textContent=area.name;
  destination.dataset.district=area.id;destination.onclick=()=>teleport(area);list.append(destination);
 }
 const dismiss=byId('closeDistrictTeleport');
 dismiss.onclick=close;
 button.onclick=()=>{
  if(!districtsAvailable()||gameState.mode!=='ride'||gameState.gameMode!=='freeRoam'||isTwoPlayer())return;
  returnFocus=document.body.classList.contains('layout-phone')?byId('phoneMenu'):button;
  clearInput();gameState.mode='teleport';byId('hud').inert=true;panel.hidden=false;list.firstElementChild.focus();
 };
 panel.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
 });
 syncTeleportControl();
}
