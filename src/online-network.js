import { FEATURES, ONLINE_ROAM, PHONE_CONTROLLER } from './config.js';

const gameVersion=__GAME_VERSION__;
const onlineNetwork={signal:'idle',ice:'Waiting for room',errors:[],links:new Map(),lastLinks:[]};
const candidateTypes=['host','srflx','prflx','relay'];

function onlineError(detail){
 const errors=onlineNetwork.errors;
 errors.push(new Date().toISOString()+' '+String(detail).slice(0,180));
 if(errors.length>ONLINE_ROAM.errorLimit)errors.shift();
}

async function onlinePeerOptions(){
 let iceServers=ONLINE_ROAM.stunServers;
 let source='STUN only';
 try{
  const response=await fetch(ONLINE_ROAM.iceEndpoint,{cache:'no-store',signal:AbortSignal.timeout(ONLINE_ROAM.iceFetchMs)});
  if(!response.ok)throw new Error('HTTP '+response.status);
  if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('ICE function unavailable');
  const body=await response.json();
  const turn=Array.isArray(body.iceServers)?body.iceServers.filter(server=>
   server&&typeof server.username==='string'&&server.username&&typeof server.credential==='string'&&server.credential&&
   (typeof server.urls==='string'?/^turns?:/.test(server.urls):Array.isArray(server.urls)&&server.urls.length&&server.urls.every(url=>typeof url==='string'&&/^turns?:/.test(url)))
  ):[];
  if(!turn.length)throw new Error('No TURN credentials returned');
  iceServers=iceServers.concat(turn);
  source='STUN + TURN credentials loaded';
 }catch(error){
  source+=' ('+error.message+')';
 }
 return {options:{...PHONE_CONTROLLER.peerOptions,config:{iceServers}},source};
}

function trackOnlineLink(conn){
 const pc=conn.peerConnection;
 const link={conn,pc,local:new Set(),remote:new Set(),ice:pc?.iceConnectionState||'new',relay:null,
  lastAt:performance.now(),rx:0,tx:0,rate:'pending',sampleAt:performance.now(),rtt:null,version:'pending',accepted:false,pingAt:0};
 onlineNetwork.links.set(conn,link);
 pc?.addEventListener('icecandidate',event=>{
  const type=event.candidate?.type;
  if(candidateTypes.includes(type))link.local.add(type);
 });
 pc?.addEventListener('iceconnectionstatechange',()=>{
  link.ice=pc.iceConnectionState;
  if(link.ice==='failed')onlineError('ICE failed for '+conn.peer);
 });
 return link;
}

function linkSummary(link){
 return [
  'Peer '+link.conn.peer+' · game '+link.version,
  'ICE '+link.ice+' · TURN relay '+(link.relay===null?'pending':link.relay?'yes':'no'),
  'Local candidates '+([...link.local].join(', ')||'pending')+' · remote '+([...link.remote].join(', ')||'pending'),
  'RTT '+(link.rtt===null?'pending':link.rtt+' ms')+' · packets/s '+link.rate,
 ].join('\n');
}

function untrackOnlineLink(conn){
 const link=onlineNetwork.links.get(conn);
 if(!link)return;
 onlineNetwork.lastLinks.unshift(linkSummary(link));
 onlineNetwork.lastLinks.length=Math.min(ONLINE_ROAM.maxPlayers-1,onlineNetwork.lastLinks.length);
 onlineNetwork.links.delete(conn);
}

async function sampleOnlineLink(link,now){
 const {pc}=link;
 if(!pc)return;
 const elapsed=(now-link.sampleAt)/1000;
 link.rate=Math.round(link.rx/elapsed)+' in / '+Math.round(link.tx/elapsed)+' out';
 link.sampleAt=now;link.rx=link.tx=0;
 const sdp=pc.remoteDescription?.sdp||'';
 for(const candidate of sdp.matchAll(/^a=candidate:.*? typ (host|srflx|prflx|relay)\b/gm))link.remote.add(candidate[1]);
 try{
  const stats=await pc.getStats();
  let selected,fallback;
  for(const report of stats.values()){
   if(report.type==='transport'&&report.selectedCandidatePairId)selected=stats.get(report.selectedCandidatePairId);
   if(report.type==='candidate-pair'&&(report.selected||report.nominated&&report.state==='succeeded'))fallback=report;
   if(!candidateTypes.includes(report.candidateType))continue;
   if(report.type==='local-candidate')link.local.add(report.candidateType);
   if(report.type==='remote-candidate')link.remote.add(report.candidateType);
  }
  const pair=selected||fallback;
  const local=stats.get(pair?.localCandidateId)?.candidateType,remote=stats.get(pair?.remoteCandidateId)?.candidateType;
  link.relay=local==='relay'||remote==='relay'?true:local&&remote?false:null;
 }catch{} // Stats can disappear while a connection closes.
}

function onlineDebugText(code){
 const links=[...onlineNetwork.links.values()].map(linkSummary);
 return [
  'Origin: '+location.origin,'Room: '+(code||'none'),'Local game: '+gameVersion,
  'PeerJS Cloud: '+onlineNetwork.signal,'ICE servers: '+onlineNetwork.ice,
  ...(links.length?links:onlineNetwork.lastLinks.length?['Last connections:',...onlineNetwork.lastLinks]:['ICE: no peer connection']),
  'Last '+ONLINE_ROAM.errorLimit+' errors:',...onlineNetwork.errors,
 ].join('\n');
}

function setupOnlineDebug(getCode){
 const button=document.getElementById('networkSettings'),panel=document.getElementById('networkDebug');
 if(!FEATURES.onlineFreeRoam||!FEATURES.onlineNetworkDebug)return ()=>{};
 const output=document.getElementById('networkDebugInfo');
 const refresh=()=>{if(!panel.hidden)output.textContent=onlineDebugText(getCode());};
 const toggle=()=>{panel.hidden=!panel.hidden;refresh();};
 button.hidden=false;button.onclick=toggle;
 document.getElementById('closeNetworkDebug').onclick=toggle;
 document.getElementById('copyNetworkDebug').onclick=async event=>{
  const copy=event.currentTarget;
  try{await navigator.clipboard.writeText(onlineDebugText(getCode()));copy.textContent='Copied';}
  catch{const range=document.createRange();range.selectNodeContents(output);getSelection().removeAllRanges();getSelection().addRange(range);copy.textContent='Copy selected text';}
  setTimeout(()=>{copy.textContent='Copy debug info';},1500);
 };
 window.addEventListener('keydown',event=>{
  if(event.code!=='F6'||event.repeat)return;
  event.preventDefault();toggle();
 });
 return refresh;
}

export {gameVersion,onlineError,onlineNetwork,onlinePeerOptions,sampleOnlineLink,setupOnlineDebug,trackOnlineLink,untrackOnlineLink};
