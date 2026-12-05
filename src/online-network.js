import { FEATURES, ONLINE_ROAM, PHONE_CONTROLLER } from './config.js';

const gameVersion=__GAME_VERSION__;
const onlineNetwork={signal:'idle',ice:'Waiting for room',errors:[],links:new Map(),lastLinks:[]};
const candidateTypes=['host','srflx','prflx','relay'];

function onlineError(detail){
 const errors=onlineNetwork.errors;
 errors.push(new Date().toISOString()+' '+String(detail).slice(0,180));
 if(errors.length>ONLINE_ROAM.errorLimit)errors.shift();
}

function onlineRelayOnly(){
 return FEATURES.onlineNetworkDebug&&new URLSearchParams(location.search).get('relay')==='1';
}

async function onlinePeerOptions(relayOnly){
 let iceServers=ONLINE_ROAM.stunServers;
 let source='STUN only',turnExpiresAt=0;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),ONLINE_ROAM.iceFetchMs);
 try{
  const response=await fetch(ONLINE_ROAM.iceEndpoint,{cache:'no-store',signal:controller.signal});
  if(!response.ok)throw new Error('HTTP '+response.status);
  if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('ICE function unavailable');
  const body=await response.json();
  const turn=Array.isArray(body.iceServers)?body.iceServers.filter(server=>
   server&&typeof server.username==='string'&&server.username&&typeof server.credential==='string'&&server.credential&&
   (typeof server.urls==='string'?/^turns?:/.test(server.urls):Array.isArray(server.urls)&&server.urls.length&&server.urls.every(url=>typeof url==='string'&&/^turns?:/.test(url)))
  ):[];
  if(!turn.length||!Number.isFinite(body.expiresIn)||body.expiresIn<=0)throw new Error('No usable TURN credentials returned');
  iceServers=iceServers.concat(turn);
  turnExpiresAt=Date.now()+body.expiresIn*1000;
  source=relayOnly?'TURN credentials loaded (relay-only test)':'STUN + TURN credentials loaded';
 }catch(error){
  source+=' ('+(controller.signal.aborted?'ICE function timed out':error.message)+')';
 }finally{
  clearTimeout(timeout);
 }
 return {options:{...PHONE_CONTROLLER.peerOptions,config:{iceServers,iceTransportPolicy:relayOnly?'relay':'all'}},source,turnExpiresAt};
}

function trackOnlineLink(conn){
 const pc=conn.peerConnection;
 const link={conn,pc,local:new Set(),remote:new Set(),ice:pc?.iceConnectionState||'new',relay:null,path:'pending',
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
 pc?.addEventListener('icecandidateerror',event=>{
  if(event.errorCode)onlineError('ICE candidate gathering reported error '+event.errorCode);
 });
 return link;
}

function linkSummary(link){
 return [
  'Peer '+link.conn.peer+' · game '+link.version,
  'Connection '+(link.pc?.connectionState||'unknown')+' · channel '+(link.conn.dataChannel?.readyState||'pending')+' · gathering '+(link.pc?.iceGatheringState||'unknown'),
  'ICE '+link.ice+' · TURN relay '+(link.relay===null?'pending':link.relay?'yes':'no'),
  'Selected path '+link.path,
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
  const localCandidate=stats.get(pair?.localCandidateId),remoteCandidate=stats.get(pair?.remoteCandidateId);
  const local=localCandidate?.candidateType,remote=remoteCandidate?.candidateType;
  link.relay=local==='relay'||remote==='relay'?true:local&&remote?false:null;
  const transport=localCandidate?.relayProtocol||localCandidate?.protocol;
  link.path=local&&remote?local+' → '+remote+(transport?' ('+transport.toUpperCase()+')':''):'pending';
 }catch{} // Stats can disappear while a connection closes.
}

function onlineDebugText(code,status){
 const links=[...onlineNetwork.links.values()].map(linkSummary);
 return [
  'Origin: '+location.origin,'Room: '+(code||'none'),'Local game: '+gameVersion,
  'Room status: '+status,'Browser network: '+(navigator.onLine?'online':'offline'),
  'PeerJS Cloud: '+onlineNetwork.signal,'ICE servers: '+onlineNetwork.ice,
  ...(links.length?links:onlineNetwork.lastLinks.length?['Last connections:',...onlineNetwork.lastLinks]:['ICE: no peer connection']),
  'Last '+ONLINE_ROAM.errorLimit+' errors:',...onlineNetwork.errors,
 ].join('\n');
}

function setupOnlineDebug(getCode,getStatus){
 const button=document.getElementById('networkSettings'),panel=document.getElementById('networkDebug');
 if(!FEATURES.onlineFreeRoam||!FEATURES.onlineNetworkDebug)return ()=>{};
 const output=document.getElementById('networkDebugInfo');
 const report=()=>onlineDebugText(getCode(),getStatus());
 const refresh=()=>{if(!panel.hidden)output.textContent=report();};
 const toggle=()=>{panel.hidden=!panel.hidden;refresh();};
 button.hidden=false;button.onclick=toggle;
 document.getElementById('closeNetworkDebug').onclick=toggle;
 document.getElementById('copyNetworkDebug').onclick=async event=>{
  const copy=event.currentTarget;
  try{await navigator.clipboard.writeText(report());copy.textContent='Copied';}
  catch{const range=document.createRange();range.selectNodeContents(output);getSelection().removeAllRanges();getSelection().addRange(range);copy.textContent='Copy selected text';}
  setTimeout(()=>{copy.textContent='Copy debug info';},1500);
 };
 window.addEventListener('keydown',event=>{
  if(event.code!=='F6'||event.repeat)return;
  event.preventDefault();toggle();
 });
 return refresh;
}

export {gameVersion,onlineError,onlineNetwork,onlinePeerOptions,onlineRelayOnly,sampleOnlineLink,setupOnlineDebug,trackOnlineLink,untrackOnlineLink};
