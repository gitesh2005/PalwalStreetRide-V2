import {
 engine,
} from './audio.js';
import {
 FEATURES, PERFORMANCE, QUALITY, settings,
} from './config.js';
import {
 isTwoPlayer,
} from './multiplayer.js';
import {
 renderReplay,
} from './replay.js';
import {
 quality,
} from './rider.js';
import {
 advanceLaneLife, advanceWeather, byId, effectPools, paintSky, updateTraffic,
} from './world.js';
import { gameState } from './state.js';
import { phonePointer } from './phone.js';
import { notify } from './notifications.js';
import { showToast } from './ui.js';

const renderStats={fps:0,calls:0,triangles:0,chunks:0,pendingChunks:0,chunkBuildMs:0,chunkPeakMs:0,geometries:0,textures:0};
let perfTime=0,renderedFrames=0;
let qualityStep=0,qualityTime=0,qualityFrames=0,recoveryTime=0,nextPaint=0,batteryLimited=false;
let qualityNote='';

function defaultQuality(){
 return FEATURES.phoneQuality&&phonePointer.matches?QUALITY.phonePreset:QUALITY.preset;
}
function applyQualityPreset(name,reset=true){
 if(reset){qualityStep=0;qualityTime=qualityFrames=recoveryTime=0;nextPaint=0;}
 if(!QUALITY.presets[name]||(name===QUALITY.phonePreset&&!FEATURES.phoneQuality))name=defaultQuality();
 const p=QUALITY.presets[name];
 quality.preset=name;quality.renderScale=p.renderScale??1;
 if(qualityStep>=1)quality.renderScale=Math.max(PERFORMANCE.minRenderScale,quality.renderScale-PERFORMANCE.scaleStep);
 quality.rainCount=qualityStep>=3?Math.min(p.rainCount,QUALITY.presets.Phone.rainCount):p.rainCount;
 quality.splashCount=p.splashCount;
 quality.particleScale=p.particleScale??1;
 quality.trafficScale=p.trafficScale;quality.festivalScale=p.festivalScale;quality.laneLifeScale=p.laneLifeScale;
 quality.residentScale=p.residentScale??1;
 if(qualityStep>=4){
  quality.trafficScale*=PERFORMANCE.npcScale;quality.laneLifeScale*=PERFORMANCE.npcScale;
  quality.residentScale*=PERFORMANCE.npcScale;
 }
 quality.particles=FEATURES.particles&&p.particles&&qualityStep<3;
 quality.shadows=FEATURES.shadows&&p.shadows&&qualityStep<2;
 for(const pool of effectPools)for(const a of pool)a.visible=false;
 advanceLaneLife(0);
 updateTraffic(0);
 advanceWeather(0);
 gameState.worldNeedsPaint=true;
}
function setupFrameTiming(){
 gameState.previous=performance.now();
 gameState.accumulator=0;

 resetPerfWindow();
 gameState.nextMap=0;
 gameState.lastReplayFrame=0;
}
function monitorFps(dt){
 if(!FEATURES.autoQuality||!settings.autoQuality||gameState.mode!=='ride'||document.hidden||dt>.25){
  qualityTime=qualityFrames=recoveryTime=0;
  return;
 }
 qualityTime+=dt;qualityFrames++;
 if(qualityTime<PERFORMANCE.measurementSeconds)return;
 const fps=qualityFrames/qualityTime;
 let step=qualityStep;
 if(fps<PERFORMANCE.downFps){step=Math.min(4,step+1);recoveryTime=0;}
 else if(fps>PERFORMANCE.upFps){
  recoveryTime+=qualityTime;
  if(recoveryTime>=PERFORMANCE.recoverySeconds){step=Math.max(0,step-1);recoveryTime=0;}
 }else recoveryTime=0;
 qualityTime=qualityFrames=0;
 if(step!==qualityStep){
  qualityNote=`Quality adjusted · ${quality.preset}, tier ${qualityStep} → ${step}`;
  qualityStep=step;
  applyQualityPreset(quality.preset,false);
  if(FEATURES.notifications)notify('qualityAdjusted','Quality adjusted');else showToast('Quality adjusted');
  updatePerfStats();
 }
}
function setupBatteryLimit(){
 if(!FEATURES.batteryFrameLimit||!navigator.getBattery)return;
 navigator.getBattery().then(battery=>{
  const update=()=>{batteryLimited=!battery.charging&&battery.level<=PERFORMANCE.lowBattery;};
  battery.addEventListener('chargingchange',update);
  battery.addEventListener('levelchange',update);
  update();
 }).catch(()=>{});
}
function updatePerfStats(){
 const el=byId('perfStats');
 if(!el.hidden){
  const stats=Math.round(renderStats.fps)+' FPS · '+renderStats.calls+' draw calls · '+renderStats.triangles+' triangles';
  const audio=engine?engine.riders.map((r,i)=>i===0||isTwoPlayer()?Math.round(r.rpm)+' RPM G'+(r.gear+1):'').filter(Boolean).join(' / '):'idle';
  el.textContent=stats+'\nChunks: '+renderStats.chunks+' loaded · '+renderStats.pendingChunks+' pending · '+renderStats.chunkBuildMs.toFixed(1)+' ms build (peak '+renderStats.chunkPeakMs.toFixed(1)+' ms)'+
   '\nAudio: '+audio+' · '+(engine?.voiceCount??0)+' voices'+(qualityNote?'\n'+qualityNote:'');
 }
}
function paintFrame(now,draw){
 if(!gameState.renderWorld)return false;
 if(phonePointer.matches&&FEATURES.phoneQuality&&(quality.preset===QUALITY.phonePreset||batteryLimited)){
  const fps=batteryLimited||qualityStep>=4?PERFORMANCE.fallbackFps:PERFORMANCE.phoneFps;
  if(now+1<nextPaint)return false;
  nextPaint=Math.max(now,nextPaint+1000/fps);
 }
 gameState.worldNeedsPaint=false;
 if(gameState.skyDirty)paintSky(innerWidth,innerHeight);
 if(draw)renderReplay(gameState.lastReplayFrame?Math.min(.12,(now-gameState.lastReplayFrame)/1000):0);
 else gameState.renderWorld();
 gameState.lastReplayFrame=draw&&gameState.mode==='replay'?now:0;
 renderedFrames++;
 return true;
}
function resetPerfWindow(){perfTime=renderedFrames=0;}
function samplePerf(raw){
 if(document.hidden||byId('perfStats').hidden){resetPerfWindow();return;}
 perfTime+=raw;
 if(perfTime<PERFORMANCE.statsSeconds)return;
 renderStats.fps=renderedFrames/perfTime;
 resetPerfWindow();
 updatePerfStats();
}
const physicsStep=1/90;
export {
 applyQualityPreset, monitorFps, paintFrame, physicsStep, renderStats, resetPerfWindow,
 samplePerf, setupBatteryLimit, setupFrameTiming, updatePerfStats,
};
