import { mediaRequest } from './media-request.js';
import {
 AUDIO_MIX, BIKES, DRIFT, ECONOMY, FEATURES, HORN, SHOP, SPEED_CONFIG, STATIONS, WEATHER,
 settings, tr,
} from './config.js';
import {
 getPlayerInput,
} from './input.js';
import {
 isTwoPlayer, loadExternalScript,
} from './multiplayer.js';
import {
 resize,
} from './render.js';
import {
 playerX, playerZ,
} from './rider.js';
import {
 garageData, storeSettings, unlockAchievement,
} from './save.js';
import {
 cameraState, p1, p2,
} from './simulation.js';
import {
 finishTutorial, showToast, tutorialIndex,
} from './ui.js';
import {
 activeVehicleSpec, trafficActors,
} from './vehicles.js';
import {
 byId, clamp, cycleDay, fuelServiceEnabled, mix, rainAmount, residents, surfaceAt,
} from './world.js';
import { gameState } from './state.js';

let
 stations, stationState;

let engine=null,audioActivated=false,muted=false,nextBark=0,nextBell=0;
function makeGain(context,level=0){
 const gain=context.createGain();gain.gain.value=level;return gain;
}
function makeFilter(context,type,hz,q=1){
 const filter=context.createBiquadFilter();filter.type=type;filter.frequency.value=hz;filter.Q.value=q;return filter;
}
function makeOscillator(context,type,frequency,output){
 const osc=context.createOscillator();osc.type=type;osc.frequency.value=frequency;osc.connect(output);osc.start();return osc;
}
function loopBuffer(context,buffer,output){
 const source=context.createBufferSource();source.buffer=buffer;source.loop=true;
 if(output)source.connect(output);source.start();return source;
}
const audioTargets=new WeakMap();
function audioTarget(param,value,now,time=AUDIO_MIX.smoothing){
 const previous=audioTargets.get(param);
 if(previous===value||(previous!==undefined&&value!==0&&Math.abs(previous-value)<AUDIO_MIX.paramTolerance*Math.max(1,Math.abs(value))))return;
 audioTargets.set(param,value);param.setTargetAtTime(value,now,time);
}
function makeNoiseBed(context,noise,output,type,hz,q=1){
 const filter=makeFilter(context,type,hz,q),gain=makeGain(context);
 noise.connect(filter);filter.connect(gain);gain.connect(output);
 return {filter,gain};
}
function makeEffectVoice(context,noise,output,spec){
 const [type,hz,,,,filterType]=spec,gain=makeGain(context);
 let frequency;
 if(type==='noise'){
  const filter=makeFilter(context,filterType,hz,1.25);noise.connect(filter);filter.connect(gain);
  frequency=filter.frequency;
 }else frequency=makeOscillator(context,type,hz,gain).frequency;
 gain.connect(output);return {gain:gain.gain,frequency,spec,until:0};
}
function playEffectVoice(voice,now,amount=1){
 const [,hz,end,duration,level]=voice.spec,attack=Math.min(.012,duration/3),floor=AUDIO_MIX.envelopeFloor;
 const {gain,frequency}=voice;
 gain.cancelScheduledValues(now);frequency.cancelScheduledValues(now);
 frequency.setValueAtTime(hz,now);frequency.exponentialRampToValueAtTime(end,now+duration);
 gain.setValueAtTime(floor,now);gain.exponentialRampToValueAtTime(Math.max(floor,level*amount),now+attack);
 gain.exponentialRampToValueAtTime(floor,now+duration);gain.setValueAtTime(0,now+duration+.001);
 voice.until=now+duration;
}
function duckRadio(now){
 if(settings.bikeMuted)return;
 engine.duckUntil=Math.max(engine.duckUntil,now+AUDIO_MIX.duck.hold);
 updateRadio(now);
}
function effect(name,delay=0){
 if(!engine||engine.context.state!=='running')return;
 const now=engine.context.currentTime+delay;
 playEffectVoice(engine.voices[name],now);
 if(name==='landing'){playEffectVoice(engine.voices.impact,now);duckRadio(now);}
 if(name==='crash'){playEffectVoice(engine.voices.crunch,now);duckRadio(now);}
}
function updateAudioMix(){
 if(!engine)return;
 const now=engine.context.currentTime;
 audioTarget(engine.master.gain,muted?0:AUDIO_MIX.masterGain*settings.master,now);
 if(engine.captureGain)audioTarget(engine.captureGain.gain,muted?0:AUDIO_MIX.masterGain*settings.master,now);
 audioTarget(engine.engines.gain,settings.bikeMuted?0:AUDIO_MIX.engineGain*settings.engine,now);
 audioTarget(engine.effects.gain,settings.bikeMuted?0:AUDIO_MIX.effectsGain*settings.effects,now);
 updateRadio(now);
}
function syncBikeSound(){
 const button=byId('mute');
 button.textContent=tr(settings.bikeMuted?'Bike sound off':'Bike sound on');
 button.setAttribute('aria-label',tr('Mute bike sound'));
 button.setAttribute('aria-pressed',String(Boolean(settings.bikeMuted)));
}
function toggleBikeSound(){
 settings.bikeMuted=!settings.bikeMuted;
 unlockEngine();
 if(settings.bikeMuted&&engine)engine.duckUntil=0;
 storeSettings();syncBikeSound();
}
function toggleMute(){
 muted=!muted;unlockEngine();updateAudioMix();
 showToast(muted?'All audio muted':'Master audio on');
}
function setupAudio(){
 byId('mute').onclick=toggleBikeSound;
 byId('day').onclick=cycleDay;
 byId('mute').hidden=!FEATURES.sound;
 byId('day').hidden=!FEATURES.timeOfDay;
}
const lastHornAt=[null,-Infinity,-Infinity];
function soundHorn(slot=1){
 if(!FEATURES.horn||gameState.mode!=='ride')return;
 if(tutorialIndex===5){finishTutorial();showToast('Tutorial complete');}
 const nowSec=performance.now()/1000;
 if(nowSec-lastHornAt[slot]<HORN.cooldown)return;
 lastHornAt[slot]=nowSec;
 unlockEngine();
 if(engine&&engine.context.state==='running')playHorn(engine.context.currentTime,slot);
 const px=slot===2?p2.x:playerX(),pz=slot===2?p2.z:playerZ();
 for(const a of residents){
  if(Math.hypot(a.x-px,a.z-pz)<=HORN.alertRadius){
   a.scaredTimer=2.8;a.scaredSide=a.x>=px?1:-1;
  }
 }
 for(const t of trafficActors){
  if(t.trafficType==='cow'&&Math.hypot(t.x-px,t.z-pz)<=HORN.alertRadius){
   t.dodgeTimer=t.spec.dodgeSeconds;t.dodgeDir=t.x>=px?1:-1;
   if(typeof unlockAchievement==='function')unlockAchievement('cow_horn');
  }
 }
}
function currentExhaust(){
 return SHOP.exhausts.find(x=>x.id===garageData.selected.exhaust)||SHOP.exhausts[0];
}
function applyExhaustProfile(){
 if(engine)engine.exhaust=currentExhaust();
}
function setupRadioAndEngine(){
 stations=STATIONS.filter(station=>station.type==='synth'||
  (station.type==='local'&&FEATURES.localRadio)||(station.type==='youtube'&&FEATURES.youtubeRadio));
 stationState={
  index:Math.max(0,stations.findIndex(s=>s.id===settings.radioStation)),track:0,on:false,title:'',status:'',
  generation:0,step:0,nextNote:0,local:null,localGain:null,youtube:null,youtubeReady:false,youtubeVolume:-1,
  youtubeLoading:null,youtubeLevel:0,youtubeAt:0,playlistErrors:0,blocked:false
 };
 byId('pauseRadio').onclick=()=>toggleRadioPanel();
 byId('radioPower').onclick=()=>setRadioPower(!stationState.on);
 byId('radioPrevStation').onclick=()=>cycleRadio(-1);
 byId('radioNextStation').onclick=()=>cycleRadio(1);
 byId('radioPrevTrack').onclick=()=>changeRadioTrack(-1);
 byId('radioNextTrack').onclick=()=>changeRadioTrack(1);
 byId('radioClose').onclick=closeRadioPanel;
 byId('radioRetry').onclick=()=>{
  if(stationState.local)watchLocalPlay(stationState.local,stationState.generation,()=>changeRadioTrack(1));
 };
 let parkedLocal=null,parkedYoutube=null;
 document.addEventListener('visibilitychange',()=>{
  const r=stationState;
  if(document.hidden){
   if(r.youtubeReady&&(!FEATURES.backgroundPause||r.youtube.getPlayerState?.()===1)){
    if(FEATURES.backgroundPause)parkedYoutube=r.youtube;
    r.youtube.pauseVideo();
   }
   if(!FEATURES.backgroundPause)return;
   if(r.local&&!r.local.paused){parkedLocal=r.local;r.local.pause();}
   engine?.context.suspend().catch(()=>{});
  }else if(FEATURES.backgroundPause){
   unlockEngine();
   if(r.on&&parkedLocal&&r.local===parkedLocal)parkedLocal.play().catch(()=>{});
   if(r.on&&parkedYoutube&&r.youtube===parkedYoutube)parkedYoutube.playVideo();
   parkedLocal=parkedYoutube=null;
  }
 });
}
function radioStation(){return stations[stationState.index];}
function radioTrack(){return radioStation().tracks[stationState.track];}
function syncRadioUI(){
 const r=stationState,station=radioStation(),label=tr('Radio')+' · '+tr(station.name);
 const text=r.on?(r.title?label+' · '+r.title:label):label+' · '+tr('Off');
 const button=byId('radioBtn');
 button.textContent=text;button.title=text;
 byId('radioStatus').textContent=r.title?tr('Now playing')+' · '+r.title+(r.status?' · '+tr(r.status):''):
  tr(station.name)+' · '+tr(r.status||(r.on?'No tracks configured':'Off'));
 byId('radioPower').textContent=tr(r.on?'Radio off':'Radio on');
 byId('radioPrevTrack').disabled=byId('radioNextTrack').disabled=!r.on||!station.tracks.length;
 byId('radioRetry').hidden=!r.blocked||station.type!=='local';
}
function toggleRadioPanel(open=byId('radioPanel').hidden){
 const panel=byId('radioPanel'),button=byId('radioBtn');
 panel.hidden=!open;button.setAttribute('aria-expanded',String(open));byId('pauseRadio').setAttribute('aria-expanded',String(open));
 if(open){syncRadioUI();byId('radioPower').focus();}
}
function activeRadioVoices(){
 if(!FEATURES.radio||!stationState.on||!radioTrack()||settings.radioVolume===0)return 0;
 const type=radioStation().type;
 if(type==='synth')return 2;
 if(type==='local')return Number(stationState.local&&!stationState.local.paused);
 return Number(stationState.youtubeReady&&stationState.youtube?.getPlayerState?.()===1);
}
function showRadioVideo(visible){
 const panel=byId('radioVideoPanel');
 if(panel.hidden===!visible)return;
 panel.hidden=!visible;
 document.documentElement.classList.toggle('youtube-radio',visible);
 resize();
}
function stopRadioTrack(keepVideoSpace=false){
 const r=stationState;
 r.generation++;r.title='';r.status='';r.blocked=false;r.playlistErrors=0;
 if(r.local){
  r.local.onended=r.local.onerror=null;
  r.local.pause();
  if(r.local.hasAttribute('src')){r.local.removeAttribute('src');r.local.load();}
 }
 if(r.youtube){r.youtube.stopVideo?.();r.youtube.destroy?.();r.youtube=null;}
 r.youtubeReady=false;r.youtubeVolume=-1;r.youtubeLevel=0;r.youtubeAt=0;
 if(!keepVideoSpace)showRadioVideo(false);
 if(engine)audioTarget(engine.radio.master.gain,0,engine.context.currentTime);
}
function setRadioPower(on){
 if(!FEATURES.radio)return;
 if(on){
  unlockEngine();stationState.on=true;selectRadioTrack(stationState.track);
 }else{
  stationState.on=false;stopRadioTrack();syncRadioUI();
 }
}
function cycleRadio(direction=1){
 if(!FEATURES.radio)return;
 const r=stationState,wasOn=r.on;
 if(wasOn||direction<0)r.index=(r.index+direction+stations.length)%stations.length;
 r.track=0;settings.radioStation=radioStation().id;storeSettings();setRadioPower(true);
}
function changeRadioTrack(direction){
 const r=stationState,track=radioTrack(),list=radioStation().tracks;
 if(!r.on||!list.length)return;
 if(track?.playlistId&&r.youtubeReady){
  const playlistIndex=r.youtube.getPlaylistIndex?.(),length=r.youtube.getPlaylist?.()?.length||0;
  if(playlistIndex>=0&&playlistIndex+direction>=0&&playlistIndex+direction<length){
   r.youtube.playVideoAt(playlistIndex+direction);return;
  }
 }
 selectRadioTrack(r.track+direction,direction);
}
function selectRadioTrack(index,direction=1,attempts=0){
 const r=stationState,station=radioStation(),tracks=station.tracks;
 stopRadioTrack(station.type==='youtube'&&!!tracks.length);
 if(!r.on||!tracks.length){syncRadioUI();return;}
 const token=r.generation;
 r.track=(index%tracks.length+tracks.length)%tracks.length;
 r.step=0;r.nextNote=engine?.context.currentTime||0;
 if(station.type==='synth'){r.title=radioTrack().title;}
 else if(attempts>=tracks.length){r.status='No playable tracks';showRadioVideo(false);}
 else if(station.type==='local')startLocalTrack(radioTrack(),token,direction,attempts);
 else startYoutubeTrack(radioTrack(),token,direction,attempts);
 syncRadioUI();
}
function getLocalRadioPlayer(){
 if(!stationState.local){
  const r=stationState,context=engine.context;
  const element=new Audio();element.preload='none';
  const source=context.createMediaElementSource(element),gain=makeGain(context);
  source.connect(gain);gain.connect(engine.master);
  r.local=element;r.localGain=gain;
 }
 return stationState.local;
}
function watchLocalPlay(player,token,skip){
 player.play().then(()=>{
  if(token!==stationState.generation)return;
  stationState.blocked=false;stationState.status='';syncRadioUI();
 }).catch(error=>{
  if(token!==stationState.generation||error.name==='AbortError')return;
  if(error.name!=='NotAllowedError'){skip();return;}
  stationState.blocked=true;stationState.status='Press Play to start';syncRadioUI();
 });
}
async function startLocalTrack(track,token,direction,attempts){
 const r=stationState,skip=()=>{if(token===r.generation)selectRadioTrack(r.track+direction,direction,attempts+1);};
 if(!engine){r.status='Tap the game to enable audio';return;}
 r.status='Loading';
 let exists=false;
 try{exists=track.file&&await requestAudioFile(track.file,true);}catch{}
 if(token!==r.generation)return;
 if(!exists){skip();return;}
 const player=getLocalRadioPlayer();
 player.onended=()=>{if(token===r.generation)selectRadioTrack(r.track+1);};
 player.onerror=skip;
 r.title=track.title||track.file.split('/').pop();
 player.src=track.file;watchLocalPlay(player,token,skip);syncRadioUI();
}
function loadYoutubeAPI(){
 if(window.YT?.Player)return Promise.resolve(window.YT);
 if(stationState.youtubeLoading)return stationState.youtubeLoading;
 const promise=new Promise((resolve,reject)=>{
  const old=window.onYouTubeIframeAPIReady;
  const timer=setTimeout(()=>reject(new Error('YouTube API timeout')),AUDIO_MIX.radio.youtubeTimeout);
  window.onYouTubeIframeAPIReady=()=>{
   clearTimeout(timer);
   if(typeof old==='function')old();
   resolve(window.YT);
  };
  loadExternalScript(AUDIO_MIX.radio.youtubeApi).catch(error=>{clearTimeout(timer);reject(error);});
 });
 stationState.youtubeLoading=promise.catch(error=>{stationState.youtubeLoading=null;throw error;});
 return stationState.youtubeLoading;
}
async function startYoutubeTrack(track,token,direction,attempts){
 const r=stationState,panel=byId('radioVideoPanel'),min=AUDIO_MIX.radio.minimumPlayer;
 const skip=()=>{if(token===r.generation)selectRadioTrack(r.track+direction,direction,attempts+1);};
 if(!audioActivated){r.status='Tap the game to enable audio';return;}
 if(!track.videoId&&!track.playlistId){queueMicrotask(skip);return;}
 if(innerWidth<min+16||innerHeight<min+16){r.status='Video player needs more screen space';showRadioVideo(false);return;}
 r.status='Loading';showRadioVideo(true);
 try{
  const YT=await loadYoutubeAPI();
  if(token!==r.generation)return;
  const mount=document.createElement('div');panel.replaceChildren(mount);
  r.youtube=new YT.Player(mount,{
   width:panel.clientWidth,height:panel.clientHeight,
   playerVars:{controls:1,playsinline:1,origin:location.origin},
   events:{
    onReady:({target})=>{
     if(token!==r.generation)return;
     r.youtubeReady=true;updateRadio(engine?.context.currentTime||0);
     const visible=!document.hidden&&panel.clientWidth>=min&&panel.clientHeight>=min;
     r.status=visible?'':'Press Play in the player';r.title=track.title||'';syncRadioUI();
     if(track.playlistId)target[visible?'loadPlaylist':'cuePlaylist']({list:track.playlistId,listType:'playlist'});
     else target[visible?'loadVideoById':'cueVideoById'](track.videoId);
    },
    onStateChange:({target,data})=>{
     if(token!==r.generation)return;
     if(data===YT.PlayerState.PLAYING){
      if(document.hidden){target.pauseVideo();return;}
      r.playlistErrors=0;r.title=target.getVideoData?.()?.title||track.title||'YouTube';r.status='';syncRadioUI();
     }
     if(data===YT.PlayerState.ENDED&&(!track.playlistId||
      (target.getPlaylistIndex?.()??-1)+1>=(target.getPlaylist?.()?.length??0)))selectRadioTrack(r.track+1);
    },
    onAutoplayBlocked:()=>{
     if(token!==r.generation)return;
     r.status='Press Play in the player';syncRadioUI();
    },
    onError:({target})=>{
     if(token!==r.generation)return;
     const index=target.getPlaylistIndex?.(),length=target.getPlaylist?.()?.length||0;
     if(track.playlistId&&index>=0&&index+1<length&&++r.playlistErrors<length)target.nextVideo();
     else skip();
    }
   }
  });
 }catch{
  if(token!==r.generation)return;
  r.status='YouTube unavailable';showRadioVideo(false);syncRadioUI();
 }
}
function updateRadio(now){
 const state=stationState,station=radioStation(),track=radioTrack(),gain=radioVolume(AUDIO_MIX.radioGain,now);
 const playing=FEATURES.radio&&state.on&&track;
 const ducking=engine&&now<engine.duckUntil,time=ducking?AUDIO_MIX.duck.attack:AUDIO_MIX.duck.fade;
 if(state.localGain)audioTarget(state.localGain.gain,playing&&station.type==='local'?gain:0,now,time);
 if(state.youtubeReady){
  const target=clamp(gain*settings.master*AUDIO_MIX.masterGain*100,0,100);
  const tick=performance.now()/1000;
  const dt=state.youtubeAt?Math.max(0,tick-state.youtubeAt):time;
  state.youtubeAt=tick;
  state.youtubeLevel=muted?0:mix(state.youtubeLevel,target,1-Math.exp(-dt/time));
  const volume=Math.round(state.youtubeLevel);
  if(volume!==state.youtubeVolume){state.youtube.setVolume(volume);state.youtubeVolume=volume;}
 }
 if(!engine)return;
 const r=engine.radio,synth=playing&&station.type==='synth';
 audioTarget(r.master.gain,synth?gain:0,now,time);
 if(!synth||now<state.nextNote)return;
 const p=AUDIO_MIX.radio.synth,stepDur=30/Math.max(p.minBpm,track.bpm),step=state.step++;
 state.nextNote=now+stepDur;
 r.lead.type=track.wave;
 r.lead.frequency.setTargetAtTime(track.notes[step%track.notes.length],now,.015);
 r.leadGain.gain.cancelScheduledValues(now);r.leadGain.gain.setValueAtTime(.001,now);
 r.leadGain.gain.linearRampToValueAtTime(p.leadPeak,now+.02);
 r.leadGain.gain.exponentialRampToValueAtTime(p.tail,now+stepDur*.9);
 if(step%2===0){
  r.bass.frequency.setTargetAtTime(track.bass[Math.floor(step/2)%track.bass.length],now,.015);
  r.bassGain.gain.cancelScheduledValues(now);r.bassGain.gain.setValueAtTime(.001,now);
  r.bassGain.gain.linearRampToValueAtTime(p.bassPeak,now+.015);
  r.bassGain.gain.exponentialRampToValueAtTime(p.tail,now+stepDur*1.8);
 }
}
function closeRadioPanel(){toggleRadioPanel(false);byId(gameState.mode==='setup'||gameState.mode==='pause'?'pauseRadio':'radioBtn').focus();}
function createSynthRadio(context,output){
 const master=makeGain(context),filter=makeFilter(context,'lowpass',AUDIO_MIX.radio.synth.filter);
 const leadGain=makeGain(context),bassGain=makeGain(context);
 leadGain.connect(filter);filter.connect(master);bassGain.connect(master);master.connect(output);
 return {master,leadGain,bassGain,lead:makeOscillator(context,'triangle',220,leadGain),
  bass:makeOscillator(context,'sine',110,bassGain)};
}
function radioVolume(level,now){
 const duck=engine&&now<engine.duckUntil?AUDIO_MIX.duck.level:1;
 return settings.radioVolume*level*duck*(gameState.mode==='ride'?1:AUDIO_MIX.pausedRadio);
}
function makePulseBuffers(context){
 const p=AUDIO_MIX.pulse,frames=Math.ceil(context.sampleRate*p.period);
 const pulse=context.createBuffer(1,frames,context.sampleRate),envelope=context.createBuffer(1,frames,context.sampleRate);
 const samples=pulse.getChannelData(0),control=envelope.getChannelData(0);
 let dc=0;
 for(let i=0;i<frames*p.length;i++){
  const phase=i/frames,tail=1-phase/p.length,rise=Math.min(phase/p.attack,1);
  control[i]=tail*rise*Math.exp(-p.envelopeDecay*phase);
  const thump=Math.sin(phase*p.period*p.rumbleHz*2*Math.PI)*p.rumble*Math.exp(-phase*p.rumbleDecay);
  samples[i]=(thump+(Math.random()*2-1)*p.noise*Math.exp(-phase*p.noiseDecay))*tail*rise;
  dc+=samples[i];
 }
 for(let i=0;i<frames;i++)samples[i]-=dc/frames;
 return {pulse,envelope};
}
function bikeExhaustPulse(phase,spec){
 if(phase<0||phase>=spec.length)return 0;
 const tail=1-phase/spec.length,attack=Math.min(phase/spec.attack,1);
 const body=Math.sin(2*Math.PI*spec.bodyCycles*phase)*spec.bodyGain;
 const edge=Math.sin(2*Math.PI*spec.edgeCycles*phase)*spec.edgeGain;
 return (body+edge)*attack*tail*tail;
}
function makeBikePulseBuffer(context){
 const spec=AUDIO_MIX.engine.bike.pulse;
 const frames=Math.ceil(context.sampleRate*AUDIO_MIX.pulse.period*2);
 const buffer=context.createBuffer(1,frames,context.sampleRate),samples=buffer.getChannelData(0);
 let dc=0;
 for(let i=0;i<frames;i++){
  const phase=i/frames;
  samples[i]=bikeExhaustPulse(phase,spec)+spec.secondGain*bikeExhaustPulse(phase-spec.spacing,spec);
  dc+=samples[i];
 }
 for(let i=0;i<frames;i++)samples[i]-=dc/frames;
 return buffer;
}
function makeShaper(context){
 const p=AUDIO_MIX.pulse,curve=new Float32Array(p.shaperSize);
 for(let i=0;i<curve.length;i++)curve[i]=Math.tanh(p.drive*(2*i/(curve.length-1)-1))/Math.tanh(p.drive);
 const grit=context.createWaveShaper();grit.curve=curve;return grit;
}
function riderAudioOutput(context,output){
 const gain=makeGain(context);
 const panner=context.createStereoPanner?context.createStereoPanner():null;
 if(panner){gain.connect(panner);panner.connect(output);}else gain.connect(output);
 return {gain,pan:panner?.pan};
}
function attachHarmonic(context,rider,index){
 const spec=AUDIO_MIX.engine.harmonics[index],gain=makeGain(context);
 gain.connect(rider.pulseGate);
 return {gain:gain.gain,osc:makeOscillator(context,spec.type,1,gain),spec};
}
function makeRiderAudio(context,engines,effects,noise,buffers){
 const profile=AUDIO_MIX.engine,fx=AUDIO_MIX.noise,p=AUDIO_MIX.pulse,boost=AUDIO_MIX.boost;
 const motor=riderAudioOutput(context,engines),road=riderAudioOutput(context,effects);
 const synth=makeGain(context,1),thump=makeGain(context),bikeThump=makeGain(context),pulseGate=makeGain(context);
 const grit=makeShaper(context),filter=makeFilter(context,'lowpass',600),exhaust=makeFilter(context,'bandpass',180,p.resonanceQ);
 const exhaustGain=makeGain(context,profile.brakingGain),pulse=loopBuffer(context,buffers.pulse,thump);
 const bikePulse=loopBuffer(context,buffers.bike,bikeThump);
 const gate=loopBuffer(context,buffers.envelope,pulseGate.gain);
 thump.connect(grit);bikeThump.connect(grit);pulseGate.connect(grit);grit.connect(filter);filter.connect(synth);
 filter.connect(exhaust);exhaust.connect(exhaustGain);exhaustGain.connect(synth);synth.connect(motor.gain);
 const wind=makeNoiseBed(context,noise,road.gain,'lowpass',fx.windHz);
 const skid=makeNoiseBed(context,noise,road.gain,'bandpass',fx.skidHz,fx.skidQ);
 const wet=makeNoiseBed(context,noise,road.gain,'highpass',fx.wetHz);
 const nitro=makeNoiseBed(context,noise,road.gain,'bandpass',boost.startHz,boost.filterQ);
 const pop=makeEffectVoice(context,noise,road.gain,AUDIO_MIX.voices.pop);
 const rider={motor,road,synth,thump:thump.gain,bikeThump:bikeThump.gain,pulseGate,pulse,bikePulse,gate,filter,exhaust,exhaustGain:exhaustGain.gain,
  wind,skid,wet,nitro,pop,rpm:BIKES.Commuter.sound.idle,gear:0,
  shiftUntil:0,nextPop:0,wasOnGas:false,active:0,riding:false,high:null,samples:null};
 rider.low=attachHarmonic(context,rider,0);
 rider.high=attachHarmonic(context,rider,1);
 return rider;
}
function makeHorn(context,output){
 const spec=AUDIO_MIX.horn,gain=makeGain(context),filter=makeFilter(context,'lowpass',spec.filter,1.25);
 gain.connect(filter);filter.connect(output);
 const osc=makeOscillator(context,spec.shape,spec.notes[0],gain);
 return {gain:gain.gain,pitch:osc.frequency,until:0};
}
function playHorn(now,slot){
 duckRadio(now);
 if(playSampleHorn(slot))return;
 const voice=engine.horns[slot-1];
 if(!voice.recording){playSynthHorn(now,voice);return;}
 const source=engine.context.createBufferSource();
 source.buffer=voice.recording;
 source.connect(voice.recordingGain);
 source.onended=()=>source.disconnect();
 source.start(now);
 voice.until=now+voice.recording.duration;
}
function playSynthHorn(now,voice){
 const h=AUDIO_MIX.horn,g=voice.gain,floor=AUDIO_MIX.envelopeFloor;
 g.cancelScheduledValues(now);
 voice.pitch.cancelScheduledValues(now);
 for(let i=0;i<h.notes.length;i++){
  const start=now+i*(h.width+h.gap),end=start+h.width;
  voice.pitch.setValueAtTime(h.notes[i],start);
  g.setValueAtTime(floor,start);g.exponentialRampToValueAtTime(h.gain,start+h.attack);
  g.setValueAtTime(h.gain,end-h.release);g.exponentialRampToValueAtTime(floor,end);
  g.setValueAtTime(0,end+.001);
  voice.until=end;
 }
}
function acceptAudioGesture(event){
 if(!event.isTrusted||(event.type==='pointerdown'&&event.pointerType==='touch'))return;
 const first=!audioActivated;audioActivated=true;unlockEngine();
 if(first&&stationState.on&&stationState.status==='Tap the game to enable audio')selectRadioTrack(stationState.track);
}
function unlockEngine(){
 const Audio=window.AudioContext||window.webkitAudioContext;
 if(!audioActivated||!Audio||!FEATURES.sound||(FEATURES.backgroundPause&&document.hidden))return;
 if(!engine){
  const context=new Audio();
  const master=makeGain(context),engines=makeGain(context),effects=makeGain(context);
  const limiter=context.createDynamicsCompressor();
  for(const [name,value] of Object.entries(AUDIO_MIX.limiter))limiter[name].value=value;
  engines.connect(master);effects.connect(master);master.connect(limiter);limiter.connect(context.destination);
  const b=context.createBuffer(1,Math.ceil(AUDIO_MIX.noise.seconds*context.sampleRate),context.sampleRate),data=b.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
  const noise=loopBuffer(context,b),buffers=makePulseBuffers(context);
  buffers.bike=makeBikePulseBuffer(context);
  const riders=[makeRiderAudio(context,engines,effects,noise,buffers),makeRiderAudio(context,engines,effects,noise,buffers)];
  const voices={};
  for(const [id,spec] of Object.entries(AUDIO_MIX.voices))if(id!=='pop')voices[id]=makeEffectVoice(context,noise,effects,spec);
  const rain=makeNoiseBed(context,noise,effects,'bandpass',WEATHER.rain.soundHz);
  const ambient=makeNoiseBed(context,noise,effects,'lowpass',AUDIO_MIX.ambient.hz);
  const radio=createSynthRadio(context,master);
  engine={context,master,engines,effects,limiter,riders,voices,effectList:Object.values(voices),rain,ambient,radio,
   horns:riders.map(r=>makeHorn(context,r.road.gain)),exhaust:currentExhaust(),
   nextUpdate:0,lastUpdate:context.currentTime,duckUntil:0,voiceCount:0,sampleHorn:null};
  stationState.nextNote=context.currentTime;
  nextBark=context.currentTime+AUDIO_MIX.ambient.barkInterval;
  nextBell=context.currentTime+AUDIO_MIX.ambient.bellInterval;
  updateAudioMix();prepareSamples();
 }
 if(!engine.resuming&&['suspended','interrupted'].includes(engine.context.state)){
  engine.resuming=engine.context.resume().catch(()=>{}).finally(()=>{engine.resuming=null;});
 }
}
function riderHarmonic(harmonic,enabled,rate,rev,load,profile,exhaust,now){
 if(!harmonic)return;
 const spec=harmonic.spec;
 audioTarget(harmonic.osc.frequency,rate*spec.octave,now);
 audioTarget(harmonic.gain,enabled?spec.gain*profile.harmonics*mix(AUDIO_MIX.engine.harmonicIdle,1,load)*mix(AUDIO_MIX.engine.harmonicLowRev,1,rev)/exhaust.harmonicScale:0,now);
}
function clipAudioTrack(){
 if(!FEATURES.replayAudio||!engine?.context.createMediaStreamDestination)return null;
 if(!engine.capture){
  try{
   engine.capture=engine.context.createMediaStreamDestination();
   engine.captureGain=makeGain(engine.context,muted?0:AUDIO_MIX.masterGain*settings.master);
   engine.engines.connect(engine.captureGain);engine.effects.connect(engine.captureGain);
   engine.captureGain.connect(engine.capture);
  }catch{return null;}
 }
 return engine.capture.stream.getAudioTracks()[0]||null;
}
function riderAudio(r,s,slot,now,elapsedAudio,split,riding,replayInput){
 const vSpec=activeVehicleSpec(s),preset=vSpec.sound||gameState.selectedBike.sound,g=AUDIO_MIX.gear,e=AUDIO_MIX.engine,n=AUDIO_MIX.noise;
 const bike=vSpec.vehicleClass==='bike',tone=bike?e.bike:e;
 const topSpeedMul=s.vehicleType==='motorcycle'?gameState.selectedBike.speed:vSpec.speed;
 const motorVolScale=vSpec.id==='bicycle'?.18:1;
 if(!riding){
  if(r.riding){
   audioTarget(r.motor.gain.gain,0,now);audioTarget(r.road.gain.gain,0,now);
   r.rpm=preset.idle;r.gear=0;r.active=0;r.wasOnGas=false;r.shiftUntil=0;
  }
  r.riding=false;return;
 }
 r.riding=true;
 const input=replayInput||getPlayerInput(slot),kmh=Math.abs(s.velocity)*3.6;
 const on=!s.stunt.crash&&(Boolean(replayInput)||!(slot===1&&gameState.walking)&&(slot===1?gameState.p1FinishTime===null:p2.finishTime===null));
 const boost=on&&(slot===1?gameState.p1Boosting:gameState.p2Boosting),gas=on&&!input.hand&&(input.gas||boost||input.brake&&s.velocity<=0);
 const revRange=preset.redline-preset.idle,roadRpm=revRange*(kmh/(SPEED_CONFIG.MAX_SPEED*topSpeedMul))*g.resistance;
 let gear=r.gear;
 if(!on||kmh<g.stopKmh)gear=0;
 else if(now>=r.shiftUntil){
  if(gear<g.ratios.length-1&&roadRpm*g.ratios[gear]>=revRange*g.up)gear++;
  else if(gear>0&&roadRpm*g.ratios[gear]<revRange*g.down)gear--;
 }
 if(on&&gear!==r.gear&&kmh>=g.stopKmh){
  r.shiftUntil=now+g.shiftCut;playEffectVoice(r.pop,now,tone.shiftPop);
 }
 r.gear=gear;
 const load=gas&&now>=r.shiftUntil?1:0;
 const rpmTarget=clamp(preset.idle+roadRpm*g.ratios[gear]+revRange*(load*g.throttleRpm+(s.stunt.air?g.airRpm:0)),preset.idle,preset.redline);
 const approach=rpmTarget>r.rpm?g.rise:g.fall;
 r.rpm=mix(r.rpm,rpmTarget,1-Math.exp(-elapsedAudio/approach));
 const rev=clamp((r.rpm-preset.idle)/revRange,0,1),firingRate=r.rpm/120;
 const ex=engine.exhaust;
 const brakeTone=on&&!gas&&kmh>e.brakingSpeed?rev:0;
 const cam=slot===2?p2.cam:cameraState,dx=s.x-cam.x,dz=s.z-cam.z;
 const cx=cam.tx-cam.x,cz=cam.tz-cam.z,distance=Math.hypot(dx,dz);
 const stereo=AUDIO_MIX.spatial,side=(dx*cz-dz*cx)/(Math.hypot(cx,cz)||1);
 const pan=split?clamp((slot===1?-stereo.splitPan:stereo.splitPan)-side/stereo.panDistance,-1,1):0;
 const level=(split?stereo.splitGain:1)/(1+Math.max(0,distance-stereo.referenceDistance)*stereo.falloff);
 if(r.motor.pan){audioTarget(r.motor.pan,pan,now);audioTarget(r.road.pan,pan,now);}
 const starved=fuelServiceEnabled()&&vSpec.id!=='bicycle'&&s.activeVehicle?.fuel===0;
 const sputter=starved&&Math.sin(now*37)+Math.sin(now*59)>.35?ECONOMY.sputterGain:1;
 audioTarget(r.motor.gain.gain,on?level*motorVolScale*sputter*(e.idleGain+e.loadGain*mix(rev*e.coastGain,1,load))*(now<r.shiftUntil?e.cutGain:1):0,now);
 audioTarget(r.road.gain.gain,riding?level:0,now);
 audioTarget(r.pulse.playbackRate,firingRate*r.pulse.buffer.duration,now);
 audioTarget(r.gate.playbackRate,firingRate*r.gate.buffer.duration,now);
 audioTarget(r.bikePulse.playbackRate,firingRate*r.bikePulse.buffer.duration/2,now);
 const pulseGain=preset.body*mix(g.idleLoad,1,Math.max(rev,load));
 audioTarget(r.thump,bike?0:pulseGain,now);
 audioTarget(r.bikeThump,bike?pulseGain*tone.pulseGain:0,now);
 audioTarget(r.filter.frequency,preset.filter+tone.rpmFilter*rev+load*tone.throttleFilter+(ex.filterHz-e.exhaustReferenceHz)*e.exhaustFilterWeight,now);
 audioTarget(r.exhaust.frequency,preset.resonance+brakeTone*e.brakingFilter+rev*e.exhaustRevHz,now);
 audioTarget(r.exhaustGain,e.brakingGain+brakeTone,now);
 riderHarmonic(r.low,!bike,firingRate,rev,load,preset,ex,now);
 riderHarmonic(r.high,!bike,firingRate,rev,load,preset,ex,now);
 if(on&&now>=r.shiftUntil&&!gas&&rev>e.backfireMinRev&&now>=r.nextPop&&(r.wasOnGas||Math.random()<e.coastPopChance)){
  playEffectVoice(r.pop,now,tone.coastPop);
  r.nextPop=now+mix(e.backfireGap[0],e.backfireGap[1],Math.random());
 }
 r.wasOnGas=gas;
 const speed=kmh/3.6,surf=surfaceAt(s.x,s.z),surfGravel=on&&!s.stunt.air&&(surf.sound==='gravel'||surf.sound==='wet');
 const slipRad=Math.abs(s.stunt.slipAngle||0),aboveSkid=s.stunt.sliding&&slipRad>=DRIFT.skidThreshold;
 const slip=aboveSkid?clamp((slipRad-DRIFT.skidThreshold)/(DRIFT.maxAngle-DRIFT.skidThreshold||1),0,1):0;
 const offroadSkid=surfGravel?clamp(speed/24,0,.45):0;
 const skid=on&&!s.stunt.air?Math.max(slip*clamp(speed/n.skidSpeed,0,1),offroadSkid*.45):0,wind=on?clamp(speed/n.windSpeed,0,1):0;
 const wet=on&&!s.stunt.air?(surf.sound==='wet'?clamp(speed/18,0,1):rainAmount*wind):0,tyreSample=updateTyres(r,s,input.hand,on,speed,now),sampled=syncRiderSamples(r,vSpec.id,rev,tyreSample?0:skid,now);
 audioTarget(r.skid.gain.gain,sampled.skid||tyreSample?0:skid*n.skidGain,now,skid>0?AUDIO_MIX.smoothing:DRIFT.soundFade);
 audioTarget(r.wind.gain.gain,wind*wind*n.windGain,now);audioTarget(r.wind.filter.frequency,n.windHz+wind*n.windOpenHz,now);
 audioTarget(r.wet.gain.gain,wet*n.wetGain,now);
 const boostTone=AUDIO_MIX.boost;
 audioTarget(r.nitro.gain.gain,boost?boostTone.airGain:0,now);
 audioTarget(r.nitro.filter.frequency,boost?boostTone.endHz:boostTone.startHz,now,boostTone.spool);
 r.active=(on?(sampled.engine||(bike?1:3+Number(!!r.high))):0)+Number(skid>0)+Number(wind>0)+Number(wet>0)+Number(boost);
}
function updateReplayAudio(input,dt){
 if(!FEATURES.replayAudio||engine?.context.state!=='running')return;
 const now=engine.context.currentTime;
 riderAudio(engine.riders[0],p1,1,now,Math.min(dt,AUDIO_MIX.release),false,true,input);
 if(input.horn)playHorn(now,1);
 if(input.landing)effect('landing');
 if(input.crash)effect('crash');
}
function updateEngine(force=false){
 if(!engine||engine.context.state!=='running'){
  if(stationState.youtubeReady)updateRadio(0);
  return;
 }
 const now=engine.context.currentTime,riding=gameState.mode==='ride',split=isTwoPlayer();
 if(!force&&now<engine.nextUpdate)return;
 engine.nextUpdate=now+1/AUDIO_MIX.fps;
 const dt=clamp(now-engine.lastUpdate,.008,.15);engine.lastUpdate=now;
 const replaying=FEATURES.replayAudio&&gameState.mode==='replay'&&gameState.replayPosition<gameState.takeCount-1;
 if(!replaying)riderAudio(engine.riders[0],p1,1,now,dt,split,riding);
 riderAudio(engine.riders[1],p2,2,now,dt,split,riding&&split);
 const ambient=riding&&FEATURES.ambient;
 audioTarget(engine.ambient.gain.gain,ambient?AUDIO_MIX.ambient.gain:0,now,AUDIO_MIX.release);
 audioTarget(engine.rain.gain.gain,riding&&FEATURES.weather?WEATHER.rain.soundGain*rainAmount:0,now,AUDIO_MIX.release);
 if(ambient&&now>nextBark){effect('bark');effect('bark',AUDIO_MIX.ambient.barkEcho);nextBark=now+AUDIO_MIX.ambient.barkInterval;}
 if(ambient&&now>nextBell){effect('bell');nextBell=now+AUDIO_MIX.ambient.bellInterval;}
 let voices=Number(ambient)+Number(riding&&rainAmount>.05);
 for(const r of engine.riders)voices+=r.active+Number(now<r.pop.until);
 for(const v of engine.effectList)voices+=Number(now<v.until);
 for(const h of engine.horns)if(now<h.until)voices++;
 if(engine.sampleHorn)for(const sample of engine.sampleHorn)if(!sample.paused)voices++;
 engine.voiceCount=muted?0:(settings.bikeMuted?0:voices)+activeRadioVoices();
 updateRadio(now);
}
const noAudioSamples={engine:0,skid:false};
let mediaWorker=null,mediaRequestId=0,sampleLoad=null;
const pendingMedia=new Map();
function requestAudioFile(path,probe=false){
 const url=new URL(path,location.href).href;
 if(!mediaWorker&&typeof Worker!=='undefined'){
  // Optional resources can legitimately be absent. Keep speculative requests out of the page.
  try{
   mediaWorker=new Worker(new URL('./media-worker.js',import.meta.url),{type:'module'});
   mediaWorker.onmessage=({data:{id,value}})=>pendingMedia.get(id)?.(value);
  }catch{}
 }
 if(!mediaWorker)return mediaRequest(url,probe).catch(()=>null);
 return new Promise(resolve=>{
  const id=++mediaRequestId;
  const done=value=>{clearTimeout(timeout);pendingMedia.delete(id);resolve(value);};
  const timeout=setTimeout(()=>done(null),AUDIO_MIX.assetTimeout);
  pendingMedia.set(id,done);mediaWorker.postMessage({id,url,probe});
 });
}
function sampleLoop(context,buffer,output,scale){
 if(!buffer)return null;
 const gain=makeGain(context);gain.connect(output);
 return {gain:gain.gain,source:loopBuffer(context,buffer,gain),scale};
}
function prepareSamples(){
 if(!engine||sampleLoad)return;
 const {context,riders}=engine,p=AUDIO_MIX.samples;
 const load=async file=>{
  const bytes=await requestAudioFile(file);
  if(!bytes)return null;
  try{return await context.decodeAudioData(bytes);}catch{return null;}
 };
 const tyreFiles=FEATURES.tyreSamples?Promise.all(Object.entries(p.tyres).map(async ([key,file])=>[key,await load('sounds/'+file+'.wav')])):[];
 const supraFiles=FEATURES.supraEngineAudio?Promise.all(p.supra.files.map(load)):[];
 sampleLoad=Promise.all([...[p.idle,p.mid,p.high,p.skid].map(file=>FEATURES.engineSamples?load(file):null),requestAudioFile(p.horn),tyreFiles,
  supraFiles,FEATURES.horn?load(p.recordedHorn):null,FEATURES.tyreSamples?load(p.driftTyre):null,FEATURES.bulletEngineAudio?load(p.bullet.file):null])
  .then(([idle,mid,high,skid,horn,tyres,supra,recordedHorn,driftTyre,bullet])=>{
   for(const [i,r] of riders.entries()){
    if(FEATURES.tyreSamples){
     const buffers=Object.fromEntries(tyres),filter=makeFilter(context,'lowpass',p.filterHz[0]);
     filter.connect(r.road.gain);r.tyres={buffers,filter,loops:{},shots:new Set(),active:false,hand:false};
     buffers.dry??=driftTyre;
     for(const key of ['dry','wet','gravel'])if(buffers[key])r.tyres.loops[key]=sampleLoop(context,buffers[key],filter,p.skidGain);
    }
    if(recordedHorn){
     const voice=engine.horns[i];
     voice.recording=recordedHorn;voice.recordingGain=makeGain(context,p.hornGain);
     voice.recordingGain.connect(r.road.gain);
    }
    r.samples={engine:idle&&mid&&high?[idle,mid,high].map(b=>sampleLoop(context,b,r.motor.gain,p.engineGain)):null,
     supra:supra.length&&supra.every(Boolean)?supra.map(b=>sampleLoop(context,b,r.motor.gain,p.supra.gain)):null,
     bullet:sampleLoop(context,bullet,r.motor.gain,p.bullet.gain),
     skid:sampleLoop(context,skid,r.road.gain,p.skidGain),state:{engine:0,skid:false}};
   }
   if(horn){
    try{
     makeHornSamples(horn,context,riders,p.hornGain);
    }catch{}
   }
  }).catch(()=>{});
}
function makeHornSamples(bytes,context,riders,level){
 const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
 engine.sampleHorn=riders.map(r=>{
  const element=new Audio(url),source=context.createMediaElementSource(element);
  const gain=makeGain(context,level);source.connect(gain);gain.connect(r.road.gain);
  return element;
 });
}
function syncEngineLoops(loops,enabled,rev,rpm,now,recorded){
 if(!loops)return 0;
 const p=recorded?AUDIO_MIX.samples.supra:AUDIO_MIX.samples,profile=gameState.selectedBike.sound;
 const [idle,mid,high]=p.anchors;
 const first=1-clamp((rev-idle)/(mid-idle),0,1),last=clamp((rev-mid)/(high-mid),0,1);
 const sourceRate=recorded?mix(p.revHz[0],p.revHz[1],rev):rpm;
 let count=0;
 for(let i=0;i<loops.length;i++){
  const loop=loops[i],weight=i===0?first:i===1?1-first-last:last;
  const anchor=recorded?p.sampleHz[i]:mix(profile.idle,profile.redline,p.anchors[i]);
  audioTarget(loop.source.playbackRate,clamp(sourceRate/anchor,p.pitch[0],p.pitch[1]),now);
  audioTarget(loop.gain,enabled?Math.sqrt(Math.max(0,weight))*loop.scale:0,now);
  if(enabled&&weight>0)count++;
 }
 return count;
}
function syncRiderSamples(r,vehicle,rev,skid,now){
 const samples=r.samples;
 if(!samples)return noAudioSamples;
 const enabled=settings.engineMode==='samples',useEngine=enabled&&!!samples.engine,useSkid=enabled&&!!samples.skid;
 const useSupra=vehicle==='car'&&!useEngine&&!!samples.supra;
 const useBullet=vehicle==='motorcycle'&&!useEngine&&!!samples.bullet;
 audioTarget(r.synth.gain,useEngine||useSupra||useBullet?0:1,now);
 const count=syncEngineLoops(samples.engine,useEngine,rev,r.rpm,now,false)+syncEngineLoops(samples.supra,useSupra,rev,r.rpm,now,true)+Number(useBullet);
 if(samples.bullet){
  const pitch=AUDIO_MIX.samples.bullet.pitch;
  audioTarget(samples.bullet.source.playbackRate,mix(pitch[0],pitch[1],rev),now);
  audioTarget(samples.bullet.gain,useBullet?samples.bullet.scale:0,now);
 }
 if(samples.skid)audioTarget(samples.skid.gain,useSkid?skid*samples.skid.scale:0,now);
 samples.state.engine=count;samples.state.skid=useSkid;return samples.state;
}
function updateTyres(r,s,hand,on,speed,now){
 const t=r.tyres;if(!t)return false;
 const p=AUDIO_MIX.samples,surf=surfaceAt(s.x,s.z),offroadRoll=on&&!s.stunt.air&&surf.sound!=='dry'&&speed>4;
 const slipRad=Math.abs(s.stunt.slipAngle||0),slidingNow=!!s.stunt.sliding&&slipRad>=DRIFT.skidThreshold;
 const active=on&&!s.stunt.air&&(slidingNow||offroadRoll);
 const amount=active?(slidingNow?clamp((slipRad-DRIFT.skidThreshold)/(DRIFT.maxAngle-DRIFT.skidThreshold||1),0,1):clamp(speed/24,0,.5)):0;
 function shot(key){
  if(t.shots.size>=p.maxShots)return;
  const buffer=t.buffers[key],ctx=engine.context;
  if(!buffer&&key!=='chirp')return;
  const gain=makeGain(ctx,.4),source=buffer?ctx.createBufferSource():ctx.createOscillator();
  if(buffer)source.buffer=buffer;
  else{source.frequency.setValueAtTime(1150,now);source.frequency.exponentialRampToValueAtTime(650,now+.06);gain.gain.setValueAtTime(.09,now);gain.gain.exponentialRampToValueAtTime(.001,now+.07);}
  source.connect(gain);gain.connect(r.road.gain);t.shots.add(source);
  source.onended=()=>{source.disconnect();gain.disconnect();t.shots.delete(source);};source.start(now);if(!buffer)source.stop(now+.08);
 }
 if(on&&hand&&!t.hand)shot('hand');
 if(slidingNow&&!t.active)shot('start');else if(!slidingNow&&t.active&&on&&!s.stunt.air)shot('chirp');
 t.hand=on&&hand;t.active=on&&!s.stunt.air&&slidingNow;
 const surface=(rainAmount>p.wetThreshold||surf.sound==='wet')?'wet':surf.sound;
 const selected=t.loops[surface];
 for(const loop of Object.values(t.loops)){
  const targetGain=loop===selected?amount*p.skidGain:0;
  audioTarget(loop.gain,targetGain,now,targetGain>0?AUDIO_MIX.smoothing:DRIFT.soundFade);
  audioTarget(loop.source.playbackRate,mix(...p.rate,clamp(speed/35,0,1)),now);
 }
 audioTarget(t.filter.frequency,mix(...p.filterHz,amount),now);return active&&!!selected;
}
function playSampleHorn(slot){
 const sample=settings.engineMode==='samples'?engine.sampleHorn?.[slot-1]:null;
 if(!sample||sample.readyState<2||sample.error)return false;
 sample.currentTime=0;
 sample.play().catch(()=>playSynthHorn(engine.context.currentTime,engine.horns[slot-1]));
 return true;
}
function setupAudioGesture(){
 for(const type of ['pointerdown','touchend','click','keydown'])window.addEventListener(type,acceptAudioGesture,true);
}
export {
 applyExhaustProfile, clipAudioTrack, closeRadioPanel, cycleRadio, effect, engine, lastHornAt, playHorn,
 prepareSamples, requestAudioFile, setRadioPower, setupAudio, setupAudioGesture,
 setupRadioAndEngine, soundHorn, stationState, stopRadioTrack, 
 syncBikeSound, syncRadioUI, toggleMute, toggleRadioPanel, unlockEngine, updateAudioMix,
 updateEngine, updateReplayAudio,
};
