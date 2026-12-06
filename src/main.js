import {
 requestAudioFile, setupAudio, setupAudioGesture, setupRadioAndEngine, stationState,
 stopRadioTrack, syncRadioUI,
} from './audio.js';
import {
 activeMapSource, setupCollision, setupRampCollision,
} from './collision.js';
import {
 AUDIO_MIX, FEATURES, MAP_SOURCE, PHONE_CONTROLLER,
} from './config.js';
import {
 bindControls, setupGamepad, setupPhotoInput,
} from './input.js';
import {
 buildOtherRiders, ensurePhonePeer, joinRaceRoom, setRaceName,
 openOnlineInvite, setupMultiplayer, setupNetworkPanels, setupPhoneSlots, setupRaceNames, syncRaceNames,
 updatePhoneHud,
} from './multiplayer.js';
import {
 applyQualityPreset, setupBatteryLimit, setupFrameTiming,
} from './perf.js';
import {
 bootRenderBackend, resize, setupRenderer, startRenderer,
} from './render.js';
import {
 setupReplay,
} from './replay.js';
import {
 buildRiderModel, buildWalkerModel, setupWalking,
} from './rider.js';
import {
 loadAchievements, loadGarage, saveProgress, setupProgress,
} from './save.js';
import {
 reset, scheduleFrames, setupDrift, setupFinish, setupPlayerState, setupRideState,
 setupSplitRide, setupStunts,
} from './simulation.js';
import {
 logDebugError, refreshLanguage, setupDebugPanel, setupGarageAndAchievements, setupMinimap,
 setupResults, setupRide, setupRideControls, setupRideOptions, setupSettings,
 setupStartAndPause, showToast,
} from './ui.js';
import {
 buildBikeModels, buildParkedVehicles, buildTrafficModels, buildVehicleModels,
 setupVehicleState,
} from './vehicles.js';
import {
 applyOsmWorld, buildEffectsAndResidents, buildLandmarkGates, buildServiceMarkers,
 buildStreet, buildWorldActors, byId, extendColony, setupCameraModes, setupFuelAndActivities,
 setupLighting, setupSky, setupWorldEffects,
} from './world.js';
import { gameState } from './state.js';
import { setupPhoneExperience } from './phone.js';
import { setupPhoneUI } from './phone-ui.js';
import { setupNotifications } from './notifications.js';
import { setupInstall } from './install.js';
import { setupTeleport, syncTeleportControl } from './teleport.js';
import { setupGlitchReporter, syncGlitchControl } from './glitch-reporter.js';

function initGameWorld(){
 syncTeleportControl();
 syncGlitchControl();
 refreshLanguage();applyQualityPreset(byId('qualitySelect').value);gameState.updateBikeMods();
 for(const slot of [1,2]){
  const input=byId('raceName'+slot);
  input.addEventListener('change',()=>setRaceName(slot,input.value));
  input.addEventListener('keydown',event=>{
   event.stopPropagation();
   if(event.key==='Enter'){event.preventDefault();input.blur();}
  });
 }
 syncRaceNames();
 try{reset();}catch(error){logDebugError('reset',error);}
 resize();
 try{setupRide();}catch(error){logDebugError('setupRide',error);}
 openOnlineInvite();
}
function startGame(){
 // Initialize in the same order as the original game scripts.
 extendColony();
 buildStreet();
 buildBikeModels();
 buildRiderModel();
 buildVehicleModels();
 buildWorldActors();
 buildTrafficModels();
 buildWalkerModel();
 buildEffectsAndResidents();
 buildOtherRiders();
 buildLandmarkGates();
 buildParkedVehicles();
 buildServiceMarkers();
 setupSky();
 setupWalking();
 setupLighting();
 setupRideState();
 setupStunts();
 setupWorldEffects();
 setupDebugPanel();
 setupPhoneSlots();
 setupSplitRide();
 setupRaceNames();
 setupProgress();
 setupVehicleState();
 setupPlayerState();
 setupRenderer();
 setupGamepad();
 setupAudio();
 setupRadioAndEngine();
 setupCameraModes();
 setupNetworkPanels();
 setupRideControls();
 setupTeleport();
 setupGlitchReporter();
 setupPhotoInput();
 setupRideOptions();
 loadGarage();
 loadAchievements();
 setupGarageAndAchievements();
 setupStartAndPause();
 setupAudioGesture();
 setupPhoneExperience();
 setupInstall();
 setupPhoneUI();
 setupNotifications();
 setupResults();
 bindControls();
 setupCollision();
 setupFinish();
 setupRampCollision();
 setupDrift();
 setupMinimap();
 startRenderer();
 setupMultiplayer();
 setupFuelAndActivities();
 setupReplay();
 setupSettings();
 if(activeMapSource==='osm'){
  gameState.mode='loading';
  if(FEATURES.loadingScreen)byId('loadingScreen').hidden=false;
  requestAudioFile(MAP_SOURCE.osmPath).then(buf=>{
   let parsed=null;
   if(buf){try{parsed=JSON.parse(new TextDecoder().decode(buf));}catch{}}
   if(!parsed||!applyOsmWorld(parsed))showToast('colony.json not found — using procedural map',2.4);
   bootRenderBackend();
   initGameWorld();
  }).catch(()=>{
   bootRenderBackend();
   initGameWorld();
  });
 }else{
  initGameWorld();
 }
 window.addEventListener('resize',()=>{
  if(stationState.youtubeReady&&(innerWidth<AUDIO_MIX.radio.minimumPlayer+16||innerHeight<AUDIO_MIX.radio.minimumPlayer+16)){
   stopRadioTrack();stationState.status='Video player needs more screen space';syncRadioUI();
  }
  resize();
 });
 if(FEATURES.phoneController&&PHONE_CONTROLLER.enabled){
  window.addEventListener('online',ensurePhonePeer);
  try{updatePhoneHud();ensurePhonePeer();}catch(error){logDebugError('phoneInit',error);}
 }
 {
  const joinParam=(new URLSearchParams(location.search).get('join')||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);
  if(FEATURES.race&&joinParam.length===4){byId('raceJoinInput').value=joinParam;joinRaceRoom(joinParam);}
 }
 setupFrameTiming();
 setupBatteryLimit();
 window.addEventListener('pagehide',()=>{try{saveProgress();}catch{}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)try{saveProgress();}catch{}});
 scheduleFrames();
}

// Keep existing fuel-enabled QR links working after the controller became a Vite entry.
if(new URLSearchParams(location.search).get('fuelPhone')==='1'){
 location.replace('controller.html'+location.search+location.hash);
}else{
 startGame();
}
