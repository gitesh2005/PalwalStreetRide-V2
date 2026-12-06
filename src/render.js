import * as T from 'three';
import {
 requestAudioFile,
} from './audio.js';
import {
 activeMapSource,
} from './collision.js';
import {
 BIKE_MODS, DISTRICTS, DRIFT, FEATURES, FESTIVAL, LANE_HALF, LANE_LIFE, LIGHTING, LIVING_WORLD,
 PALWAL_PARK, PERFORMANCE, PERSONAL, PHONE_CONTROLLER, RIDER, ROAD_NETWORK,
 SPEED_CONFIG, VEHICLES, WALK, WEATHER, WEBGL_LIGHTING, WORLD, settings,
} from './config.js';
import {
 idlePlayerInput,
} from './input.js';
import {
 isTwoPlayer, onlineSlots, opponentActor, raceColor, raceNames, raceState,
} from './multiplayer.js';
import {
 renderStats,
} from './perf.js';
import {
 renderReplay,
} from './replay.js';
import {
 playerX, playerZ, poseRider, quality, updateMountedPose, walkerPlayer, withinSeatReach,
} from './rider.js';
import {
 cameraState, p1, p2, p2SpeedFov, pivotY, poseHeightFor, speedFov, spin,
} from './simulation.js';
import {
 debugEntries, logDebugError,
} from './ui.js';
import {
 headlightLens, p2Actor, riderSeat,
} from './vehicles.js';
import {
 L, TAU, actors, addHouseParts, addToCell, bike, blendColor, buildFuelPumps, byId, cellAt, cellColumn, cellKey, cellRow, cellSize,
 cellX, clamp, districtCell, emptyCell, fogAmount, helmetView, inPalwalPark, inPowerCutNow,
 lifeActors, light, mix, nearRiders, networkRoads, paintSky, parkBuilt, parkGroundWarnings,
 parkRampMesh, pavingY, poseHeight, positionFuelMarkers, radians, rainAmount, roadFaces,
 houseCells, roadPlacement, sceneryCells, wheels, world,
} from './world.js';
import { gameState } from './state.js';
import { phonePointer } from './phone.js';
import { paintSign } from './sign-painter.js';

let
 textureManager;

// Crops are fractions of each original photo, measured from its top left.
const crops={
  foliage:['photo1.jpg',.012,.044,.27,.25],
  peachEntry:['photo1.jpg',.045,.123,.737,.746],
  grilledWindow:['photo4.jpg',.582,.422,.107,.283],
  aged:['frames/f_007.jpg',.49,.095,.085,.10],
  iron:['photo3.jpg',.04,.414,.165,.335],
  black:['photo1.jpg',.181,.167,.505,.66],
  white:['photo3.jpg',.36,.40,.298,.37],
  purple:['photo4.jpg',.32,.469,.2,.177],
  tiles:['photo4.jpg',.573,.328,.108,.075],
  stripes:['photo3.jpg',.762,.542,.21,.223],
  pavers:['photo5.jpg',.215,.775,.34,.185]
 };
function cropPhoto(im,key){
 const [,x,y,w,h]=crops[key];
   const tile=document.createElement('canvas');
   const mirrored=key==='pavers';
   const repeat=mirrored?2:1;
   const width=Math.max(1,Math.round(im.width*w)),height=Math.max(1,Math.round(im.height*h));
   tile.width=width*repeat;tile.height=height*repeat;
   const ctx=tile.getContext('2d');
   for(let row=0;row<(mirrored?2:1);row++)for(let col=0;col<(mirrored?2:1);col++){
    ctx.save();ctx.translate(col*2*width,row*2*height);ctx.scale(col?-1:1,row?-1:1);
    ctx.drawImage(im,im.width*x,im.height*y,width,height,0,0,width,height);ctx.restore();
   }
 if(key==='foliage'){
  // Keep the photographed leaves and feather the sprig silhouette into the solid canopy.
  const pixels=ctx.getImageData(0,0,width,height),rgba=pixels.data;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const i=(y*width+x)*4,r=rgba[i],g=rgba[i+1],b=rgba[i+2];
   const radius=Math.hypot(2*x/width-1,2*y/height-1);
   rgba[i+3]=255*clamp((g-b-6)/16,0,1)*clamp((g-r+5)/12,0,1)*clamp((1-radius)*5,0,1);
  }
  ctx.putImageData(pixels,0,0);
 }
 return tile;
}
function setupRenderer(){
 // Three.js shares static geometry and batches repeated materials into instances.
 textureManager=new T.LoadingManager(
  ()=>{byId('loadingScreen').hidden=true;},
  (_,loaded,total)=>{byId('loadingProgress').value=loaded/total;}
 );
}
function loadOptionalPhoto(url,load){
 textureManager.itemStart(url);
 return requestAudioFile(url,true).then(found=>found?new Promise(load):null)
  .finally(()=>textureManager.itemEnd(url));
}
function buildWebGL(){
 if(FEATURES.loadingScreen)byId('loadingScreen').hidden=false;
 function makeRenderer(canvas){
  const attributes={alpha:true,antialias:true};
  const context=canvas.getContext('webgl2',attributes);
  if(!context)return null;
  const renderer=new T.WebGLRenderer({canvas,context,...attributes});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.shadowMap.type=T.PCFShadowMap;
  return renderer;
 }
 const renderer=makeRenderer(byId('view'));
 if(!renderer)return false;
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(SPEED_CONFIG.FOV_BASE,1,.1,ROAD_NETWORK.drawDistance+6),rightCamera=camera.clone();
 const desktopFog=new T.FogExp2(0xe6d7bd,.0064);
 scene.fog=desktopFog;
 const hemi=new T.HemisphereLight(0xf5f6ff,0xaa9983,.93*WEBGL_LIGHTING.ambientScale);scene.add(hemi);
 const glow=new T.MeshLambertMaterial({emissive:0xffc675});
 const head=FEATURES.timeOfDay?new T.SpotLight(0xffefd1,0,LIGHTING.headlightRange,LIGHTING.headlightAngle,.55,WEBGL_LIGHTING.headlightDecay):null;
 if(head)scene.add(head,head.target);
 const sun=new T.DirectionalLight(0xffebcb,.94*WEBGL_LIGHTING.directionalScale);scene.add(sun,sun.target);sun.castShadow=true;
 Object.assign(sun.shadow.camera,{left:-42,right:42,top:42,bottom:-42,far:155});sun.shadow.camera.updateProjectionMatrix();
 sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0005;sun.shadow.normalBias=.025;
 if(!FEATURES.chunkedGround){
  const groundSegs=24;
  const groundGeom=new T.PlaneGeometry(WORLD.groundSize,WORLD.groundSize,groundSegs,groundSegs);
  {
   const pos=groundGeom.attributes.position,vCol=new Float32Array(pos.count*3),cTmp=new T.Color();
   const cx=WORLD.center[0],cz=WORLD.center[1];
   for(let i=0;i<pos.count;i++){
    const wx=cx+pos.getX(i),wz=cz-pos.getY(i);
    const n=Math.sin(wx*.037)*Math.cos(wz*.041)+Math.sin((wx+wz)*.019)*.5;
    cTmp.setHex(n>.35?0x8ea35d:n<-.35?0x9ea86a:0x97a663);
    vCol[i*3]=cTmp.r;vCol[i*3+1]=cTmp.g;vCol[i*3+2]=cTmp.b;
   }
   groundGeom.setAttribute('color',new T.BufferAttribute(vCol,3));
  }
  const ground=new T.Mesh(groundGeom,new T.MeshLambertMaterial({vertexColors:true}));
  ground.rotation.x=-Math.PI/2;ground.position.set(WORLD.center[0],0,WORLD.center[1]);ground.receiveShadow=true;scene.add(ground);
  if(FEATURES.streamedWorld&&WORLD.radius*2>WORLD.groundSize){
   const width=Math.max(WORLD.expandedGroundSize,WORLD.radius*2+WORLD.stream.cellSize);
   const outerGround=new T.Mesh(new T.PlaneGeometry(width,width),new T.MeshLambertMaterial({color:0x97a663}));
   outerGround.rotation.x=-Math.PI/2;outerGround.position.set(WORLD.center[0],-.024,WORLD.center[1]);outerGround.receiveShadow=true;scene.add(outerGround);
  }
 }
 const geom={box:new T.BoxGeometry(1,1,1),cyl:new T.CylinderGeometry(.5,.5,1,12),wheel:new T.CylinderGeometry(.5,.5,1,12).rotateZ(Math.PI/2),cone:new T.ConeGeometry(.5,1,7),leaf:new T.IcosahedronGeometry(.53,0)};
 // A four-sided hip roof with a short ridge.
 const verts=[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5],[0,.5,-.26],[0,.5,.26]];
 const roof=new T.BufferGeometry();roof.setAttribute('position',new T.Float32BufferAttribute([0,4,1,1,4,5,1,5,2,2,5,3,3,5,4,3,4,0].flatMap(i=>verts[i]),3));roof.computeVertexNormals();geom.roof=roof;
 if(parkBuilt&&parkRampMesh.faces.length){
  const ramp=new T.BufferGeometry();
  ramp.setAttribute('position',new T.Float32BufferAttribute(parkRampMesh.faces.flatMap(face=>face.flatMap(i=>parkRampMesh.vertices[i])),3));
  const palette=PALWAL_PARK.boardTints.map(tint=>new T.Color(tint)),colors=[];
  for(const tint of parkRampMesh.tints){
   const {r,g,b}=palette[tint];colors.push(r,g,b,r,g,b,r,g,b);
  }
  ramp.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  ramp.computeVertexNormals();geom.parkRamp=ramp;
 }
 const mat=new T.MeshLambertMaterial({side:T.DoubleSide});
 const parkRampMaterial=parkBuilt?new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}):null;
 const scenery=new T.Group();scene.add(scenery);
 const loader=new T.TextureLoader(),photos=new Map(),surfaces=new Map();
 let paversMat=null;
 function photoMaterial(p){
  const key=p.surface;
  if(surfaces.has(key))return surfaces.get(key);
  const m=key==='pavers'
   ?new T.MeshPhongMaterial({color:p.color,shininess:0,specular:0x000000})
   :new T.MeshLambertMaterial({color:p.color});
  if(key==='pavers')paversMat=m;
  if(key==='foliage'){m.side=T.DoubleSide;m.alphaTest=.38;}
  surfaces.set(key,m);
  function loadPhoto(){
   const [url]=crops[key];
   if(!photos.has(url))photos.set(url,loadOptionalPhoto(url,
    resolve=>loader.load(url,resolve,undefined,()=>resolve(null))));
   photos.get(url).then(source=>{
    if(!source)return;
    const tile=cropPhoto(source.image,key);
    const tex=new T.CanvasTexture(tile);tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;
     if(key==='tiles')tex.repeat.set(8,5);
    if(key==='stripes')tex.repeat.set(4,1.5);
    tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    m.visible=true;m.map=tex;m.color.set(0xffffff);m.needsUpdate=true;
    gameState.worldNeedsPaint=true;
   });
  }
  loadPhoto();
  return m;
 }
 const plane=new T.PlaneGeometry(1,1),dummy=new T.Object3D();
 const mergedMaterial=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
 const gravelCanvas=document.createElement('canvas');gravelCanvas.width=gravelCanvas.height=64;
 {
  const gCtx=gravelCanvas.getContext('2d');
  let gs=1337;const gRand=()=>{gs=(Math.imul(gs,1664525)+1013904223)>>>0;return gs/4294967296;};
  gCtx.fillStyle='#dedede';gCtx.fillRect(0,0,64,64);
  for(let i=0;i<360;i++){
   const tone=180+Math.floor(gRand()*72);
   gCtx.fillStyle=`rgb(${tone},${tone},${tone})`;
   gCtx.fillRect(Math.floor(gRand()*64),Math.floor(gRand()*64),1+Math.floor(gRand()*2),1+Math.floor(gRand()*2));
  }
 }
 const gravelTexture=new T.CanvasTexture(gravelCanvas);
 gravelTexture.colorSpace=T.SRGBColorSpace;gravelTexture.wrapS=gravelTexture.wrapT=T.RepeatWrapping;
 const railwayMaterials=[new T.MeshLambertMaterial({vertexColors:true,map:gravelTexture,side:T.DoubleSide}),mergedMaterial];
 const paving={surface:'pavers',color:'#cbbb9f'};
 const localBounds=new T.Box3(),point=new T.Vector3(),normal=new T.Vector3(),normalMatrix=new T.Matrix3();
 const staticColor=new T.Color(),activeCells=new Map();
 let cellStamp=0,cellNow=0,cellBudgetAvailable=true,stepEstimate=.4;
 const replenishCellBudget=()=>{cellBudgetAvailable=true;};
 let nextSign=0,signWorker=null;
 const signJobs=new Map();
 if(FEATURES.streamedWorld&&typeof Worker==='function'&&typeof OffscreenCanvas==='function'){
  try{signWorker=new Worker(new URL('./sign-worker.js',import.meta.url),{type:'module'});}catch{}
  if(signWorker){
   signWorker.onmessage=({data:{id,bitmap}})=>{
    const job=signJobs.get(id);signJobs.delete(id);
    if(!job||job.cell.disposed){bitmap.close();return;}
    job.cell.bitmaps.add(bitmap);
    job.cell.work.push(()=>{
     addSignMesh(job.cell,job.part,bitmap,()=>bitmap.close());
     job.cell.bitmaps.delete(bitmap);job.cell.pendingSigns--;
    });
    gameState.worldNeedsPaint=true;
   };
   signWorker.onerror=event=>{
    event.preventDefault();signWorker.terminate();signWorker=null;
    for(const {cell,part} of signJobs.values())if(!cell.disposed){cell.pendingSigns--;cell.work.push(()=>buildSign(cell,part));}
    signJobs.clear();
   };
  }
 }
 function transform(obj,p,pivot=0){
  obj.position.set(p.x,p.y-pivot,p.z);obj.rotation.set(p.rx,p.ry,p.rz);obj.scale.set(p.w,p.h,p.d);obj.updateMatrix();
 }
 function addCellMesh(cell,mesh,bounds,cast=false){
  mesh.matrixAutoUpdate=false;mesh.frustumCulled=false;mesh.castShadow=cast;mesh.receiveShadow=true;
  cell.bounds.union(bounds);cell.parts.push({mesh,bounds});cell.root.add(mesh);
 }
 function buildPaving(cell,faces){
  const positions=[],uv=[];
  for(const face of faces)for(let i=1;i<face.vertices.length-1;i++)
   for(const v of [0,i,i+1]){positions.push(...face.vertices[v]);uv.push(...face.uv[v]);}
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();geometry.computeBoundingBox();
  const material=photoMaterial(paving);material.side=T.DoubleSide;
  addCellMesh(cell,new T.Mesh(geometry,material),geometry.boundingBox);
  cell.owned.push(geometry);
 }
 function buildSign(cell,p){
  if(signWorker){
   const id=++nextSign;
   cell.pendingSigns++;signJobs.set(id,{cell,part:p});cell.signIds.push(id);
   signWorker.postMessage({id,part:{label:p.label,houseBoard:p.houseBoard,fuelBoard:p.fuelBoard}});
   return;
  }
  const canvas=document.createElement('canvas');
  paintSign(canvas,p);addSignMesh(cell,p,canvas);
 }
 function addSignMesh(cell,p,image,close){
  const texture=new T.CanvasTexture(image);texture.colorSpace=T.SRGBColorSpace;
  if(close)texture.flipY=false;
  const material=new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false});
  const mesh=new T.Mesh(plane,material);
  transform(mesh,p);addCellMesh(cell,mesh,new T.Box3().setFromObject(mesh));
  cell.owned.push(texture,material);
  if(close)cell.owned.push({dispose:close});
 }
 function buildInstances(cell,items){
  const first=items[0],geometry=first.surface?plane:geom[first.shape];
  const material=first.shape==='parkRamp'?parkRampMaterial:first.surface?photoMaterial(first):first.lit?glow:mat;
  if(!geometry.boundingBox)geometry.computeBoundingBox();
  const mesh=new T.InstancedMesh(geometry,material,items.length),bounds=new T.Box3();
  for(let i=0;i<items.length;i++){
   const p=items[i];transform(dummy,p);mesh.setMatrixAt(i,dummy.matrix);
   if(!p.surface)mesh.setColorAt(i,staticColor.set(p.color));
   bounds.union(localBounds.copy(geometry.boundingBox).applyMatrix4(dummy.matrix));
  }
  addCellMesh(cell,mesh,bounds,(!first.surface||first.surface==='foliage'));
  cell.owned.push(mesh);
 }
 function mergeScenery(cell,items,castsShadow=true){
  const positions=[],normals=[],colors=[],bounds=new T.Box3();
  for(const p of items){
   const g=geom[p.shape],position=g.attributes.position,vertexNormal=g.attributes.normal;
   const index=g.index,count=index?index.count:position.count;
   transform(dummy,p);normalMatrix.getNormalMatrix(dummy.matrix);staticColor.set(p.color);
   for(let i=0;i<count;i++){
    const vertex=index?index.getX(i):i;
    point.fromBufferAttribute(position,vertex).applyMatrix4(dummy.matrix);bounds.expandByPoint(point);
    normal.fromBufferAttribute(vertexNormal,vertex).applyMatrix3(normalMatrix).normalize();
    positions.push(point.x,point.y,point.z);normals.push(normal.x,normal.y,normal.z);colors.push(staticColor.r,staticColor.g,staticColor.b);
   }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.computeBoundingSphere();
  addCellMesh(cell,new T.Mesh(geometry,mergedMaterial),bounds,castsShadow);
  cell.owned.push(geometry);
 }
 const groundChunkMaterial=FEATURES.chunkedGround?new T.MeshLambertMaterial({vertexColors:true}):null;
 const groundDistrictTints=FEATURES.chunkedGround?DISTRICTS.areas.filter(a=>!a.legacy).map(a=>{
  const col=new T.Color(a.ground);
  return {x:a.at[0],z:a.at[1],span:DISTRICTS.street.span+13,r:col.r,g:col.g,b:col.b};
 }):null;
 const grassTmp=new T.Color();
 function buildChunkGround(cell){
  const cx=cellColumn(cell.key),cz=cellRow(cell.key);
  const g=new T.PlaneGeometry(cellSize,cellSize,4,4);
  const pos=g.attributes.position,vCol=new Float32Array(pos.count*3);
  const mx=cx*cellSize,mz=(cz+.5)*cellSize;
  for(let i=0;i<pos.count;i++){
   const wx=mx+pos.getX(i),wz=mz-pos.getY(i);
   const n=Math.sin(wx*.037)*Math.cos(wz*.041)+Math.sin((wx+wz)*.019)*.5;
   grassTmp.setHex(n>.35?0x8ea35d:n<-.35?0x9ea86a:0x97a663);
   let r=grassTmp.r,gr=grassTmp.g,b=grassTmp.b;
   for(const t of groundDistrictTints){
    const d=Math.max(Math.abs(wx-t.x),Math.abs(wz-t.z))-t.span;
    if(d<18){
     const w=d<=0?1:1-d/18;
     r=mix(r,t.r,w);gr=mix(gr,t.g,w);b=mix(b,t.b,w);
     break;
    }
   }
   vCol[i*3]=r;vCol[i*3+1]=gr;vCol[i*3+2]=b;
  }
  g.setAttribute('color',new T.BufferAttribute(vCol,3));
  const mesh=new T.Mesh(g,groundChunkMaterial);
  mesh.rotation.x=-Math.PI/2;
  mesh.position.set(mx,0,mz);
  mesh.updateMatrix();
  mesh.receiveShadow=true;
  mesh.userData.isGround=true;
  addCellMesh(cell,mesh,new T.Box3(new T.Vector3(mx-cellSize/2,-.02,mz-cellSize/2),new T.Vector3(mx+cellSize/2,.02,mz+cellSize/2)),false);
  cell.owned.push(g);
 }
 function buildRailway(cell,railway){
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(railway.pos,3));
  geometry.setAttribute('normal',new T.BufferAttribute(railway.norm,3));
  geometry.setAttribute('color',new T.BufferAttribute(railway.col,3));
  geometry.setAttribute('uv',new T.BufferAttribute(railway.uv,2));
  const total=railway.pos.length/3;
  if(railway.ballastCount>0)geometry.addGroup(0,railway.ballastCount,0);
  if(total>railway.ballastCount)geometry.addGroup(railway.ballastCount,total-railway.ballastCount,1);
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  addCellMesh(cell,new T.Mesh(geometry,railwayMaterials),geometry.boundingBox,false);
  cell.owned.push(geometry);
 }
 function startCell(key){
  const cell={key,root:null,bounds:null,parts:null,owned:null,stamp:0,priority:Infinity,touched:0,work:null,next:0,
   pendingSigns:0,signIds:[],bitmaps:new Set(),disposed:false};
  activeCells.set(key,cell);return cell;
 }
 function prepareCell(cell){
  const faces=roadFaces.get(cell.key),props=sceneryCells.get(cell.key),houses=houseCells.get(cell.key);
  const district=districtCell(cell.key),generated=district.props,railway=district.railway;
  cell.work=[];
  if(!FEATURES.chunkedGround&&!faces&&!props&&!houses&&!generated.length&&!railway)return;
  cell.root=new T.Group();cell.bounds=new T.Box3();cell.parts=[];cell.owned=[];
  scenery.add(cell.root);
  if(FEATURES.chunkedGround)cell.work.push(()=>buildChunkGround(cell));
  if(faces)cell.work.push(()=>buildPaving(cell,faces));
  if(railway)cell.work.push(()=>buildRailway(cell,railway));
  if(props)cell.work.push(()=>batchCell(cell,props));
  if(generated.length)cell.work.push(()=>batchCell(cell,generated));
  if(houses){
   const parts=[];
   for(const house of houses)cell.work.push(()=>addHouseParts(house,parts));
   cell.work.push(()=>batchCell(cell,parts));
  }
 }
 function batchCell(cell,props){
  const batches=new Map(),merged=[],parkGround=[];
  for(const p of props){
   if(p.label){cell.work.push(()=>buildSign(cell,p));continue;}
   if(p.parkGround){parkGround.push(p);continue;}
   if(!p.surface&&!p.lit&&!p.parkedCar&&(p.shape==='box'||p.shape==='roof')){merged.push(p);continue;}
   const key=p.surface?p.surface:p.lit?'lit/'+p.shape:p.shape;
   addToCell(batches,key,p);
  }
  if(merged.length>WORLD.stream.combinedLimit){
   for(const p of merged)addToCell(batches,'static/'+p.shape,p);
  }else for(let i=0;i<merged.length;i+=WORLD.stream.mergeParts){
   const parts=merged.slice(i,i+WORLD.stream.mergeParts);
   cell.work.push(()=>mergeScenery(cell,parts));
  }
  if(parkGround.length)cell.work.push(()=>mergeScenery(cell,parkGround,false));
  for(const items of batches.values()){
   if(items.length<=WORLD.stream.instanceParts){cell.work.push(()=>buildInstances(cell,items));continue;}
   for(let i=0;i<items.length;i+=WORLD.stream.instanceParts){
    const parts=items.slice(i,i+WORLD.stream.instanceParts);cell.work.push(()=>buildInstances(cell,parts));
   }
  }
 }
 function visitScenery(x,z,radius,priority=0){
  const reach=radius+8;
  for(let cx=cellX(x-reach);cx<=cellX(x+reach);cx++)
   for(let cz=Math.floor((z-reach)/cellSize);cz<=Math.floor((z+reach)/cellSize);cz++){
    const key=cellKey(cx,cz),cell=activeCells.get(key)||startCell(key);
    if(cell.stamp!==cellStamp){cell.priority=Infinity;cell.stamp=cellStamp;}
    const dx=cx*cellSize-x,dz=(cz+.5)*cellSize-z;
    cell.priority=Math.min(cell.priority,dx*dx+dz*dz+priority);
    cell.touched=cellNow;
   }
 }
 function buildScenery(){
  const start=performance.now();
  let steps=0;
  while(cellBudgetAvailable&&steps<WORLD.stream.buildSteps&&(!steps||performance.now()-start+stepEstimate<WORLD.stream.buildMs)){
   let nearest=null;
   for(const cell of activeCells.values())if(cell.stamp===cellStamp&&(!cell.work||cell.next<cell.work.length)&&
    (!nearest||cell.priority<nearest.priority))nearest=cell;
   if(!nearest)break;
   const before=performance.now();
   if(!nearest.work)prepareCell(nearest);
   else{
    const task=nearest.work[nearest.next];nearest.work[nearest.next++]=null;task();
   }
   stepEstimate=.7*stepEstimate+.3*Math.min(WORLD.stream.buildMs,performance.now()-before);
   steps++;
  }
  if(steps){
   cellBudgetAvailable=false;requestAnimationFrame(replenishCellBudget);
   renderStats.chunkBuildMs=performance.now()-start;
   renderStats.chunkPeakMs=Math.max(renderStats.chunkPeakMs,renderStats.chunkBuildMs);
  }
  renderStats.chunks=0;renderStats.pendingChunks=0;
  renderStats.geometries=renderer.info.memory.geometries;renderStats.textures=renderer.info.memory.textures;
  for(const cell of activeCells.values())if(cell.root){
   renderStats.chunks++;
   if(cell.stamp===cellStamp&&(cell.next<cell.work.length||cell.pendingSigns))renderStats.pendingChunks++;
  }else if(!cell.work&&cell.stamp===cellStamp)renderStats.pendingChunks++;
 }
 function pruneScenery(){
  let cached=0;
  for(const [key,cell] of activeCells)if(cell.stamp!==cellStamp){
   if(cell.root&&cellNow-cell.touched<WORLD.stream.cacheMs&&cached<WORLD.stream.cacheCells){cached++;continue;}
   cell.disposed=true;
   for(const id of cell.signIds)signJobs.delete(id);
   for(const bitmap of cell.bitmaps)bitmap.close();
   if(cell.root){scenery.remove(cell.root);for(const resource of cell.owned)resource.dispose();}
   activeCells.delete(key);
  }
 }
 function syncScenery(cam,range){
  const limit=range*range,groundLimit=(range+cellSize)*(range+cellSize);
  for(const cell of activeCells.values()){
   if(!cell.root)continue;
   cell.bounds.clampPoint(cam.position,point);
   cell.root.visible=cell.stamp===cellStamp&&point.distanceToSquared(cam.position)<groundLimit;
   if(!cell.root.visible)continue;
   for(const {mesh,bounds} of cell.parts){
    bounds.clampPoint(cam.position,point);
    const maxDistSq=mesh.userData.isGround?groundLimit:limit;
    mesh.visible=point.distanceToSquared(cam.position)<maxDistSq&&
     ((quality.shadows&&mesh.castShadow)||cameraFrustum.intersectsBox(bounds));
   }
  }
 }
 const riderMaterial=new Map(),riderShell=new T.SphereGeometry(.52,12,8);
 const partGeometry=p=>p.isRider&&p.shape==='leaf'?riderShell:geom[p.shape];
 const playerVehicle=new T.Group(),model=new T.Group(),mountedRider=new T.Group(),secondRider=new T.Group();
 model.position.y=-pivotY;model.add(mountedRider);playerVehicle.add(model);scene.add(playerVehicle);
 let walkingPartIndex=0;
 for(const p of bike){
  const key=p.isRider?(p.paintSlot||p.color):null;
  let material=key&&riderMaterial.get(key);
  if(!material){material=new T.MeshLambertMaterial({color:p.color,});if(key)riderMaterial.set(key,material);}
  const m=new T.Mesh(partGeometry(p),material);m.visible=p.visible!==false;transform(m,p);m.castShadow=true;
  (p.isRider?mountedRider:model).add(m);p.mesh=m;
  if(p.isRider)walkerPlayer.parts[walkingPartIndex++].actorMesh=m;
 }
 const modelSlots=new Map();
 const rigPosition=new T.Vector3(),rigDirection=new T.Vector3(),rigEuler=new T.Euler();
 const rigRotation=new T.Quaternion(),rigFrameRotation=new T.Quaternion(),rigParentRotation=new T.Quaternion();
 let modelLoad;
 function requestRiderModel(){
  if(modelLoad||!FEATURES.riderModel)return;
  textureManager.itemStart(RIDER.model);
  modelLoad=requestAudioFile(RIDER.model).then(async bytes=>{
   if(!bytes||bytes.byteLength<4||new DataView(bytes).getUint32(0,true)!==0x46546c67)return;
   const { GLTFLoader }=await import('three/addons/loaders/GLTFLoader.js');
   const gltfLoader=new GLTFLoader();
   const modelUrl=new URL(RIDER.model,location.href).href;
    for(const [slot,parent,offset,parts] of [[1,mountedRider,0,bike],[2,secondRider,-p2Actor.pivot,p2Actor.parts]]){
    const gltf=await new Promise((resolve,reject)=>gltfLoader.parse(bytes,new URL('.',modelUrl).href,resolve,reject));
    const root=gltf.scene,bones=[],paints=[];
    root.traverse(node=>{if(node.isBone)bones.push(node);if(node.isMesh){
     node.castShadow=true;
     for(const material of [].concat(node.material)){const key=(material.name+' '+node.name).toLowerCase();
      const paint=/visor/.test(key)?'visor':/helmet/.test(key)?'helmet':/jacket|shirt/.test(key)?'shirt':null;
       const part=paint&&parts.find(p=>p.paintSlot===paint);
       if(part&&material.color)paints.push({material,part});
     }
    }});
    const mappings=[];
    for(const bone of bones){
     const n=bone.name.toLowerCase().replace(/mixamorig|[^a-z0-9]/g,'');
     const side=/left|^l(arm|leg|hand|foot|thigh|shin)|l$/.test(n)?-1:1;
     if(/finger|thumb|index|pinky|middle|ring|twist|end|toe|clavicle/.test(n))continue;
     let joint=/hips|pelvis/.test(n)?'hips':/head/.test(n)?'head':/chest|spine2/.test(n)?'chest':/spine/.test(n)?'spine':/forearm|lowerarm/.test(n)?'forearm':/arm/.test(n)?'arm':/hand/.test(n)?'hand':/upleg|thigh|upperleg/.test(n)?'thigh':/leg|shin|calf/.test(n)?'shin':/foot/.test(n)?'boot':null;
     const part=joint&&parts.find(v=>v.joint===joint&&(!v.side||v.side===side));
     if(!part)continue;
     const child=bone.children.find(c=>c.isBone&&c.position.lengthSq()>1e-8);
     const bind=bone.quaternion.clone();
     const aim=joint==='arm'||joint==='forearm'||joint==='thigh'||joint==='shin';
     const footPart=slot===1?walkerPlayer.parts.find(v=>v.joint===joint&&(!v.side||v.side===side)):null;
     mappings.push({bone,joint,part,footPart,bind,axis:aim&&child?child.position.clone().normalize().applyQuaternion(bind):null});
    }
    if(!mappings.some(m=>m.joint==='hips')||!mappings.some(m=>m.joint==='head'))return;
    const frame=new T.Group(),scaled=new T.Group();frame.add(scaled);scaled.add(root);
    const bounds=new T.Box3().setFromObject(root),height=bounds.max.y-bounds.min.y;if(!(height>0))return;
    scaled.scale.setScalar(RIDER.modelHeight/height);scaled.position.y=-bounds.min.y*scaled.scale.y;
    frame.position.y=offset;parent.add(frame);frame.visible=false;
    const mixer=new T.AnimationMixer(root),clips={};
    for(const key of ['walk','run','idle']){const clip=gltf.animations.find(c=>c.name.toLowerCase().includes(key));if(clip)clips[key]=mixer.clipAction(clip);}
     modelSlots.set(slot,{frame,scaled,mappings,paints,mixer,clips,offset,baseY:scaled.position.y,baseScale:scaled.scale.x,lastTime:performance.now()});
   }
  }).catch(()=>{}).finally(()=>textureManager.itemEnd(RIDER.model));
 }
 function applyModel(slot,parts,visible,scale=1,onFoot=false){
  const m=modelSlots.get(slot);if(!m)return false;
  if(onFoot!==m.onFoot){m.mixer.stopAllAction();m.clip=null;m.onFoot=onFoot;}
  m.frame.visible=visible;if(!m.frame.visible)return false;
  for(const {material,part} of m.paints)material.color.set(part.color);
  const now=performance.now(),dt=Math.min(.08,(now-m.lastTime)/1000);m.lastTime=now;
  const clip=onFoot?(Math.abs(gameState.velocity)>.15?(Math.abs(gameState.velocity)>WALK.speed?m.clips.run:null)||m.clips.walk:m.clips.idle):null;
  if(clip!==m.clip){m.clip?.fadeOut(.12);clip?.reset().fadeIn(.12).play();m.clip=clip;}
  m.scaled.scale.setScalar(m.baseScale*scale);
  m.scaled.position.set(0,m.baseY*scale,0);
  if(clip){m.mixer.update(dt);return true;}
  m.frame.getWorldQuaternion(rigFrameRotation);
  for(const mapping of m.mappings){
   const {bone,joint,bind,axis}=mapping,part=onFoot?mapping.footPart:mapping.part;
   if(!part)continue;
   bone.quaternion.copy(bind);
   if(joint==='hips'){
    m.frame.worldToLocal(bone.getWorldPosition(rigPosition));
    m.scaled.position.x+=part.x-rigPosition.x;
    m.scaled.position.y+=part.y-rigPosition.y;
    m.scaled.position.z+=part.z-rigPosition.z;
   }
   rigRotation.setFromEuler(rigEuler.set(part.rx,part.ry,part.rz));
   if(axis){
    bone.parent.getWorldQuaternion(rigParentRotation).invert().multiply(rigFrameRotation);
    rigDirection.set(0,onFoot?-1:1,0).applyQuaternion(rigRotation).applyQuaternion(rigParentRotation);
    bone.quaternion.premultiply(rigRotation.setFromUnitVectors(axis,rigDirection));
   }else bone.quaternion.multiply(rigRotation);
  }
  if(!onFoot&&FEATURES.riderPoseSafety){
   const state=slot===1?p1:p2,seat=riderSeat(state);
   for(const {bone} of m.mappings){
    m.frame.worldToLocal(bone.getWorldPosition(rigPosition));
    if(withinSeatReach(rigPosition,seat))continue;
    m.frame.visible=false;
    poseRider(state,parts,idlePlayerInput,0,slot,true,true);
    return false;
   }
  }
  return true;
 }
 const lifeGroups=new Map(),lifeBatches=[],lifeRoot=new T.Object3D(),lifeMatrix=new T.Matrix4();
 for(const a of lifeActors)for(const p of a.parts){
  if(!lifeGroups.has(p.shape))lifeGroups.set(p.shape,[]);
  lifeGroups.get(p.shape).push({a,p,color:new T.Color(p.color)});
 }
 for(const [shape,parts] of lifeGroups){
  const mesh=new T.InstancedMesh(geom[shape],mat,parts.length);
  mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.setColorAt(0,parts[0].color);mesh.instanceColor.setUsage(T.DynamicDrawUsage);mesh.count=0;mesh.visible=false;
  lifeBatches.push({mesh,parts});scene.add(mesh);
 }
 function syncLaneLife(rider){
  for(const {mesh,parts} of lifeBatches){
   let count=0;
   for(const {a,p,color} of parts){
    if(!a.visible||(rider&&Math.hypot(a.x-rider.x,a.z-rider.z)>=LANE_LIFE.distance))continue;
    lifeRoot.position.set(a.x,a.y,a.z);lifeRoot.rotation.set(a.pitch,a.yaw,a.roll,'YXZ');lifeRoot.updateMatrix();
    transform(dummy,p);lifeMatrix.multiplyMatrices(lifeRoot.matrix,dummy.matrix);
    mesh.setMatrixAt(count,lifeMatrix);mesh.setColorAt(count++,color);
   }
   mesh.count=count;mesh.visible=count>0;
   if(count){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;}
  }
 }
 const actorMaterials=new Map();
 for(const a of actors){
  if(a.laneLife)continue;
  const root=new T.Group(),body=new T.Group();root.add(body);scene.add(root);a.root=root;
  if(a===walkerPlayer)continue;
  if(a===p2Actor)body.add(secondRider);
  const uniqueActor=a===walkerPlayer||a===opponentActor||a===p2Actor||a.uniqueColor;
  for(const p of a.parts){
   const key=uniqueActor?(a.kind+'/'+(p.paintSlot||p.color)):(p.color+'/'+a.opacity);
   if(!actorMaterials.has(key))actorMaterials.set(key,new T.MeshLambertMaterial({color:p.color,transparent:a.opacity<1,opacity:a.opacity,depthWrite:a.opacity===1}));
   const m=new T.Mesh(partGeometry(p),actorMaterials.get(key));transform(m,p);m.position.y-=a.pivot;
   m.visible=p.visible!==false;
   m.castShadow=a.opacity===1;(a===p2Actor&&p.isRider?secondRider:body).add(m);p.actorMesh=m;
  }
 }
 const seatMarkers=[];
 if(FEATURES.seatDebug){
  const material=new T.MeshBasicMaterial({color:VEHICLES.seatDebug.color,depthTest:false,depthWrite:false});
  for(const parent of [playerVehicle,p2Actor.root]){
   const marker=new T.Mesh(riderShell,material);
   marker.scale.setScalar(VEHICLES.seatDebug.markerSize);marker.visible=false;marker.renderOrder=100;
   parent.add(marker);seatMarkers.push(marker);
  }
 }
 const instanceUpdateRanges=new WeakMap();
 function trackInstanceUpdates(mesh){
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.instanceColor.setUsage(T.DynamicDrawUsage);
  instanceUpdateRanges.set(mesh,{matrix:{start:0,count:0},color:{start:0,count:0}});
 }
 function updateInstances(mesh,count){
  // The renderer clears updateRanges after upload. Reuse the same range objects each frame.
  const {matrix,color}=instanceUpdateRanges.get(mesh);
  matrix.count=16*count;color.count=3*count;
  mesh.instanceMatrix.updateRanges[0]=matrix;
  mesh.instanceColor.updateRanges[0]=color;
  mesh.instanceMatrix.needsUpdate=true;
  mesh.instanceColor.needsUpdate=true;
 }
 const cameraFrustum=new T.Frustum(),projectionView=new T.Matrix4(),actorSphere=new T.Sphere();
 function visibleFestivalProp(x,y,z,cam,limit){
  const dx=x-cam.position.x,dy=y-cam.position.y,dz=z-cam.position.z;
  actorSphere.center.set(x,y+1,z);actorSphere.radius=3;
  return dx*dx+dy*dy+dz*dz<limit&&cameraFrustum.intersectsSphere(actorSphere);
 }
 const bikeEffects=[];
 if(FEATURES.bikeMods){
  const flameMat=new T.MeshBasicMaterial({color:BIKE_MODS.flameColor});
  const coreMat=new T.MeshBasicMaterial({color:BIKE_MODS.flameCore});
  const neonMat=new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.36,depthWrite:false});
  const lensMat=new T.MeshBasicMaterial({color:BIKE_MODS.defaultLed});
  headlightLens.mesh.material.dispose();headlightLens.mesh.material=lensMat;
 for(const parent of [playerVehicle,p2Actor.root]){
   const flame=new T.Group();
   const outer=new T.Mesh(geom.cone,flameMat),core=new T.Mesh(geom.cone,coreMat);
   outer.rotation.x=core.rotation.x=Math.PI/2;
   outer.scale.set(.18,BIKE_MODS.flameMax,.18);core.scale.set(.105,BIKE_MODS.flameMax*.55,.105);
   outer.position.z=BIKE_MODS.flameMax*.4;core.position.z=BIKE_MODS.flameMax*.19;
   flame.position.set(.32,.49-pivotY,1.08);flame.add(outer,core);parent.add(flame);
   const neon=new T.Mesh(geom.leaf,neonMat);
   neon.position.set(0,.14-pivotY,.05);neon.scale.set(.95,.09,1.8);parent.add(neon);
   const light=new T.PointLight(0xffffff,0,2.3,WEBGL_LIGHTING.neonDecay);
   light.position.set(0,.29-pivotY,.06);parent.add(light);
   bikeEffects.push({parent,flame,neon,light});
  }
  gameState.updateBikeMods=()=>{
   const neon=BIKE_MODS.neonColours.some(([colour])=>colour===settings.neon)?settings.neon:'';
   const led=BIKE_MODS.ledColours.some(([colour])=>colour===settings.led)?settings.led:BIKE_MODS.defaultLed;
   lensMat.color.set(led);if(head)head.color.set(led);
   headlightLens.color=led;
   if(neon)neonMat.color.set(neon);
   for(const fx of bikeEffects){fx.neon.visible=!!neon;if(neon)fx.light.color.set(neon);}
  };
 }
 function makeTagSprite(parent,borderColor,yPos){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=64;
  const ctx=canvas.getContext('2d'),tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;
  const sprite=new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthTest:true,depthWrite:false,sizeAttenuation:false}));
  sprite.position.set(0,yPos,0);sprite.visible=false;parent.add(sprite);
  let lastTxt='';
  return {
   sprite,
   setText(txt,color=borderColor){
    const key=txt+'|'+color;
    if(!txt||key===lastTxt)return;
    lastTxt=key;
    ctx.clearRect(0,0,256,64);
    ctx.fillStyle='rgba(24,35,31,0.88)';ctx.fillRect(16,10,224,44);
    ctx.strokeStyle=color;ctx.lineWidth=3;ctx.strokeRect(16,10,224,44);
    ctx.fillStyle='#fff4d7';ctx.font='bold 24px Segoe UI,Arial,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(txt.slice(0,32),128,33,204);
    tex.needsUpdate=true;
   }
  };
 }
 const oppTag=opponentActor&&opponentActor.root?makeTagSprite(opponentActor.root,'#ffd479',1.8):null;
 const onlineTags=onlineSlots.map(s=>makeTagSprite(s.actor.root,s.slotColor,1.88));
 const p1Tag=makeTagSprite(playerVehicle,PERSONAL.bike,1.8);
 const p2Tag=makeTagSprite(p2Actor.root,PHONE_CONTROLLER.p2Color,1.8);
 window.__updateOnlineVisuals=(slotIdx,label,color)=>{
  const s=onlineSlots[slotIdx];if(!s)return;
  if(color)for(const p of s.actor.parts)if(p.paintSlot==='paint'&&p.actorMesh)p.actorMesh.material.color.set(color);
  if(onlineTags[slotIdx]&&label)onlineTags[slotIdx].setText(label,color||s.slotColor);
 };
 window.__updateOppVisuals=(name,color)=>{
  if(!opponentActor)return;
  if(color)for(const p of opponentActor.parts)if(p.paintSlot==='paint'&&p.actorMesh)p.actorMesh.material.color.set(color);
  if(oppTag&&name)oppTag.setText(name);
 };
 // Festival props: cheap instanced meshes built once, toggled via .visible.
 const festivalGroups={diwali:new T.Group(),holi:new T.Group(),republic:new T.Group()};
 const diwaliBulbMat=new T.MeshBasicMaterial({color:0xffffff});
 const holiMat=new T.MeshLambertMaterial();
 const republicMat=new T.MeshLambertMaterial({side:T.DoubleSide});
 const festivalBatches=[];
 function addFestivalMesh(group,geometry,material,positions){
  const mesh=new T.InstancedMesh(geometry,material,positions.length),cells=new Map();
  mesh.frustumCulled=false;
  for(let index=0;index<positions.length;index++){
   const p=positions[index];
   festivalTransform(p);dummy.updateMatrix();
   addToCell(cells,cellAt(p.x,p.z),{p,index,color:new T.Color(p.c),matrix:dummy.matrix.clone()});
  }
  mesh.setColorAt(0,staticColor);trackInstanceUpdates(mesh);
  group.add(mesh);festivalBatches.push({group,mesh,cells});
 }
 function syncFestival(cam,range){
  const limit=range*range,px=cam.position.x,pz=cam.position.z;
  const density=Math.round(quality.festivalScale*10);
  for(const {group,mesh,cells} of festivalBatches){
   if(!group.visible)continue;
   let count=0;
   for(let x=cellX(px-range);x<=cellX(px+range);x++)
    for(let z=Math.floor((pz-range)/cellSize);z<=Math.floor((pz+range)/cellSize);z++)
     for(const {p,index,matrix,color} of cells.get(cellKey(x,z))||emptyCell){
      if(index%10>=density||!visibleFestivalProp(p.x,p.y,p.z,cam,limit))continue;
      mesh.setMatrixAt(count,matrix);mesh.setColorAt(count++,color);
     }
   mesh.count=count;
   if(count)updateInstances(mesh,count);
  }
 }
 function sideFestivalProps(style){
  const props=[];
  for(const road of networkRoads.values()){
   if(road.id.startsWith('main-'))continue;
   for(let d=road.from+18,i=0;d<road.to-10;d+=37,i++){
    for(const side of [-1,1]){
     const p=roadPlacement(road.id,d,side*(road.width/2+.28));
     if(style==='diwali')props.push({x:p.x,z:p.z,y:p.y+3.6,s:.16,c:FESTIVAL.diwaliColors[i%FESTIVAL.diwaliColors.length]});
     else if(style==='holi')props.push({x:p.x,z:p.z,y:p.y+.19,sx:.56,sy:.18,sz:.52,c:FESTIVAL.holiColors[i%FESTIVAL.holiColors.length]});
     else for(let k=0;k<3;k++)props.push({x:p.x,z:p.z,y:p.y+1.8+k*.14,sx:.4,sy:.14,sz:.07,c:FESTIVAL.republicColors[k]});
    }
   }
  }
  return props;
 }
 function festivalTransform(p){
  dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,0,0);
  if(p.s)dummy.scale.setScalar(p.s);else dummy.scale.set(p.sx,p.sy,p.sz);
 }
 if(FEATURES.festival){
  const fScale=quality.festivalScale||1;
  // Diwali: string light bulbs along frontages & diyas along kerbs.
  const dPos=[];
  for(let z=-14;z<=626;z+=7){
   if(Math.random()>fScale&&z>10)continue;
   for(const side of [-1,1]){
    for(let b=0;b<3;b++)dPos.push({x:side*(LANE_HALF+.25),y:3.3+.25*Math.sin(b),z:z+b*2.1,s:.15,c:FESTIVAL.diwaliColors[(Math.abs(z)+b)%FESTIVAL.diwaliColors.length],flame:false});
    dPos.push({x:side*(LANE_HALF-.15),y:.11,z:z+1,s:.18,c:'#a85d38',flame:false});
    dPos.push({x:side*(LANE_HALF-.15),y:.22,z:z+1,s:.09,c:'#ffd966',flame:true});
   }
  }
  for(const p of sideFestivalProps('diwali'))dPos.push(p);
  addFestivalMesh(festivalGroups.diwali,geom.leaf,diwaliBulbMat,dPos);
  // Holi: colourful powder puffs on walls and ground edges.
  const hPos=[];
  for(let z=-12;z<=626;z+=8){
   if(Math.random()>fScale&&z>10)continue;
   for(const side of [-1,1]){
    const c1=FESTIVAL.holiColors[Math.abs(z+side*3)%FESTIVAL.holiColors.length];
    const c2=FESTIVAL.holiColors[Math.abs(z+2)%FESTIVAL.holiColors.length];
    hPos.push({x:side*(LANE_HALF-.65+((z*7)%5)*.1),y:.12,z:z+1.2,sx:.75,sy:.14,sz:.75,c:c1});
    hPos.push({x:side*(LANE_HALF+.2),y:1.5+((z*3)%4)*.4,z:z+2.4,sx:.25,sy:.72,sz:.72,c:c2});
   }
  }
  for(const p of sideFestivalProps('holi'))hPos.push(p);
  addFestivalMesh(festivalGroups.holi,geom.leaf,holiMat,hPos);
  // Republic Day: tricolour bunting strung across the lane + kerb flags.
  const rPos=[];
  const spanHalf=LANE_HALF-.4;
  for(let z=-6;z<=622;z+=24){
   for(let k=0;k<15;k++){
    const u=-spanHalf+k*(spanHalf*2/14);
    rPos.push({x:u,y:4.9-.45*(1-Math.abs(u)/spanHalf),z,sx:.44,sy:.28,sz:.04,c:FESTIVAL.republicColors[k%3]});
   }
   for(const side of [-1,1]){
    rPos.push({x:side*(LANE_HALF-.1),y:1.2,z:z+8,sx:.05,sy:2.2,sz:.05,c:'#888'});
    for(let s=0;s<3;s++)rPos.push({x:side*(LANE_HALF-.1)+side*.28,y:2.18-s*.14,z:z+8,sx:.5,sy:.13,sz:.04,c:FESTIVAL.republicColors[s]});
   }
  }
  for(const p of sideFestivalProps('republic'))rPos.push(p);
  addFestivalMesh(festivalGroups.republic,geom.box,republicMat,rPos);
  for(const g of Object.values(festivalGroups)){g.visible=false;scene.add(g);}
 }
 const wetSpec=new T.Color(WEATHER.rain.roadSpecular),drySpec=new T.Color(0x000000),wetTint=new T.Color(WEATHER.rain.roadTint),dryTint=new T.Color(0xffffff);
 let cssW=innerWidth,cssH=innerHeight,viewW=0,viewH=0;
 function resizeRenderer(twoP){
  const scale=quality.renderScale??1;
  const width=Math.max(2,Math.round(cssW*scale)),height=Math.max(1,Math.round(cssH*scale));
  const cap=FEATURES.phoneExperience&&phonePointer.matches?PERFORMANCE.phonePixelRatio:PERFORMANCE.pixelRatio;
  const dpr=Math.min(devicePixelRatio,cap)*(twoP?.85:1);
  if(viewW===width&&viewH===height&&renderer.getPixelRatio()===dpr)return;
  viewW=width;viewH=height;
  if(renderer.getPixelRatio()!==dpr)renderer.setPixelRatio(dpr);
  renderer.setSize(viewW,viewH,false);
 }
 const _tagPos=new T.Vector3();
 function showTag(tag,visible,scale,cam){
  if(!visible){tag.sprite.visible=false;return;}
  tag.sprite.getWorldPosition(_tagPos).project(cam);
  const keepOut=Math.abs(_tagPos.x)<.4&&Math.abs(_tagPos.y)<.45;
  const edge=Math.abs(_tagPos.y)>.78||Math.abs(_tagPos.x)>.95||_tagPos.z>1;
  tag.sprite.visible=!keepOut&&!edge;
  if(tag.sprite.visible)tag.sprite.scale.set(100*scale,25*scale,1);
 }
 let parkShadows=false;
 function renderCamera(cam,pose,fov,x,width,riderX,riderZ,slot,twoP){
  const aspect=width/viewH;
  const inPark=parkBuilt&&inPalwalPark(riderX,riderZ),near=inPark?PALWAL_PARK.near:.1;
  if(cam.aspect!==aspect||cam.fov!==fov||cam.near!==near){cam.aspect=aspect;cam.fov=fov;cam.near=near;cam.updateProjectionMatrix();}
  cam.position.set(pose.x,pose.y,pose.z);cam.lookAt(pose.tx,pose.ty,pose.tz);cam.rotateZ(pose.roll||0);
  cam.updateMatrixWorld();
  const tagScale=(2*Math.tan(radians(fov)/2))/cssH;
  const gap=Math.hypot(gameState.posX-p2.x,gameState.posZ-p2.z,gameState.stunt.height-p2.stunt.height);
  showTag(p1Tag,slot===2&&gap>=4,tagScale,cam);
  showTag(p2Tag,slot===1&&gap>=4,tagScale,cam);
  if(oppTag)showTag(oppTag,FEATURES.race&&raceState.connected&&opponentActor.visible&&
   Math.hypot(pose.x-opponentActor.x,pose.y-opponentActor.y-1.8,pose.z-opponentActor.z)>=4,tagScale,cam);
  for(let i=0;i<onlineSlots.length;i++){
   const s=onlineSlots[i],tag=onlineTags[i];
   if(!tag)continue;
   const vis=FEATURES.onlineFreeRoam&&s.active&&s.actor.visible&&
    Math.hypot(pose.x-s.actor.x,pose.y-s.actor.y-1.8,pose.z-s.actor.z)>=3.5;
   showTag(tag,vis,tagScale,cam);
  }
  cameraFrustum.setFromProjectionMatrix(projectionView.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
  const range=ROAD_NETWORK.drawDistance;
  syncScenery(cam,range);
  syncFestival(cam,range);
  if(twoP){
   syncLaneLife(slot===1?p1:p2);
   for(const a of actors)if(!a.laneLife&&a!==p2Actor&&a!==opponentActor)
   a.root.visible=a.visible&&Math.hypot(a.x-riderX,a.z-riderZ)<range+8;
  }
  renderer.setViewport(x,0,width,viewH);renderer.setScissor(x,0,width,viewH);
  positionFuelMarkers(pose,fov,x*cssW/viewW,width*cssW/viewW,cssH,slot===2?2:1);
  const useParkShadows=inPark&&sun.castShadow;
  if(parkShadows!==useParkShadows){
   parkShadows=useParkShadows;
   const span=parkShadows?PALWAL_PARK.shadowSpan:42,shadowCam=sun.shadow.camera;
   shadowCam.left=shadowCam.bottom=-span;shadowCam.right=shadowCam.top=span;
   shadowCam.far=parkShadows?PALWAL_PARK.shadowFar:155;
   shadowCam.updateProjectionMatrix();
   sun.shadow.bias=parkShadows?PALWAL_PARK.shadowBias:-.0005;
   sun.shadow.normalBias=parkShadows?PALWAL_PARK.shadowNormalBias:.025;
  }
  sun.position.set(riderX-34,54,riderZ+22);sun.target.position.set(riderX,0,riderZ-12);
  renderer.render(scene,cam);
  renderStats.calls+=renderer.info.render.calls;renderStats.triangles+=renderer.info.render.triangles;
 }
 gameState.renderWorld=()=>{
  const twoP=isTwoPlayer();
  resizeRenderer(twoP);
  renderStats.calls=renderStats.triangles=0;
  if(!twoP&&p2Actor)p2Actor.visible=false;
  renderer.shadowMap.enabled=sun.castShadow=quality.shadows&&!(twoP&&gameState.splitShadowsOff);
  const pz=playerZ(),px=playerX();
  if(!twoP)syncLaneLife();
  const range=ROAD_NETWORK.drawDistance;
  cellStamp++;cellNow=performance.now();
  visitScenery(px,pz,WORLD.stream.vehicleRadius,-cellSize*cellSize);
  if(twoP)visitScenery(p2.x,p2.z,WORLD.stream.vehicleRadius,-cellSize*cellSize);
  if(!twoP)for(const slot of onlineSlots){
   const a=slot.actor;
   if(slot.active&&a.visible&&Math.hypot(a.x-cameraState.x,a.z-cameraState.z)<range)
    visitScenery(a.x,a.z,0,-cellSize*cellSize/2);
  }
  visitScenery(cameraState.x,cameraState.z,range);
  if(twoP)visitScenery(p2.cam.x,p2.cam.z,range);
  pruneScenery();buildScenery();
  const distance=range+8;
  for(const a of actors){
   if(a.laneLife)continue;
    a.root.visible=a.visible&&(a===walkerPlayer||a===opponentActor||a===p2Actor||nearRiders(a.x,a.z,distance,px,pz,twoP));
   if(!a.root.visible)continue;
   a.root.scale.setScalar(a.size??1);a.root.position.set(a.x,a.y,a.z);a.root.rotation.set(a.pitch,a.yaw,a.roll,'YXZ');
    if(a===p2Actor)updateMountedPose(p2,a.parts,2);
   for(const p of a.parts){
    if(a===walkerPlayer)transform(p.actorMesh,p);
    else if(p.visible!==false){
     if(p.stride)p.actorMesh.rotation.x=p.rx;
     else if(p.isWheel&&a===p2Actor)p.actorMesh.rotation.x=p.rx+p2.spin;
     else if(a.online&&p.isRider)transform(p.actorMesh,p,a.pivot);
    }
   }
  }
  scene.fog.color.setHex(light[2]);
  desktopFog.density=.018+fogAmount*(WEATHER.fog.density-.0064)+rainAmount*.006+gameState.edgeFactor*.042;
  sun.color.setHex(light[3]);sun.intensity=light[4]*WEBGL_LIGHTING.directionalScale;hemi.intensity=light[5]*WEBGL_LIGHTING.ambientScale;
  glow.emissiveIntensity=FEATURES.livingWorld&&inPowerCutNow()?light[6]*LIVING_WORLD.powerCut.dimFactor:light[6];
  if(paversMat&&paversMat.map){
   paversMat.shininess=rainAmount*WEATHER.rain.roadShininess;
   paversMat.specular.copy(drySpec).lerp(wetSpec,rainAmount);
   paversMat.color.copy(dryTint).lerp(wetTint,rainAmount*.55);
  }
  if(FEATURES.festival){
   festivalGroups.diwali.visible=gameState.festivalIndex===1;
   festivalGroups.holi.visible=gameState.festivalIndex===2;
   festivalGroups.republic.visible=gameState.festivalIndex===3;
   if(festivalGroups.diwali.visible)diwaliBulbMat.color.setScalar(.85+light[6]*.35);
  }
  if(head){head.intensity=LIGHTING.headlightPower*light[6]*WEBGL_LIGHTING.headlightScale;head.position.set(gameState.posX,1.1+gameState.stunt.height,gameState.posZ);head.target.position.set(gameState.posX+Math.sin(gameState.heading)*LIGHTING.headlightAim,gameState.stunt.height,gameState.posZ-Math.cos(gameState.heading)*LIGHTING.headlightAim);}
  playerVehicle.position.set(gameState.posX,.065+poseHeight(),gameState.posZ);
  playerVehicle.rotation.set(gameState.stunt.pitch,-gameState.heading-gameState.stunt.yaw+gameState.driftSlip*DRIFT.lean,gameState.lean+gameState.stunt.roll,'YXZ');
  const riderParent=gameState.walking?walkerPlayer.root:model;
  if(mountedRider.parent!==riderParent){
   riderParent.attach(mountedRider);
   // The world transform survives the handoff before applying the new local pose.
   mountedRider.position.set(0,0,0);mountedRider.quaternion.identity();mountedRider.scale.setScalar(1);
  }
  if(!gameState.walking)updateMountedPose(p1,bike,1);
  requestRiderModel();
  model.visible=!gameState.walking;
  const seat1=riderSeat(p1),seat2=riderSeat(p2),helmet=helmetView();
  // Use the measured procedural head in enclosed cabins for consistent roof clearance.
  const ridingModel=applyModel(1,bike,gameState.walking||(!helmet&&!seat1.enclosed),gameState.walking?1:seat1.scale,gameState.walking);
  const secondModel=applyModel(2,p2Actor.parts,twoP&&!seat2.enclosed,seat2.scale);
  for(const p of bike)if(p.joint&&p.visible!==false&&(!gameState.walking||!p.isRider))transform(p.mesh,p);
  if(twoP)for(const p of p2Actor.parts)if(p.joint&&p.visible!==false){transform(p.actorMesh,p);p.actorMesh.position.y-=p2Actor.pivot;}
  for(const p of wheels)if(p.visible!==false)p.mesh.rotation.x=p.rx+spin;
  for(const p of bike)if(p.isRider)p.mesh.visible=!ridingModel&&(gameState.walking||!p.isHead||!helmet);
  for(const p of p2Actor.parts)if(p.isRider)p.actorMesh.visible=!secondModel;
  if(seatMarkers.length){
   const first=seatMarkers[0],second=seatMarkers[1];
   first.visible=gameState.seatDebugActive&&gameState.mode==='ride'&&!gameState.walking;
   second.visible=gameState.seatDebugActive&&gameState.mode==='ride'&&twoP;
   if(first.visible)first.position.set(seat1.x,seat1.y-pivotY,seat1.z);
   if(second.visible)second.position.set(seat2.x,seat2.y-p2Actor.pivot,seat2.z);
  }
  if(twoP){
   const color=p2.activeVehicle?.baseColor||raceColor(2);
   p1Tag.setText(raceNames[1],raceColor(1));p2Tag.setText(raceNames[2],raceColor(2));
   for(const p of p2Actor.parts)if(p.paintSlot==='paint'&&p.color!==color){
    p.color=color;p.actorMesh.material.color.set(color);
   }
  }
  for(let i=0;i<bikeEffects.length;i++){
   const fx=bikeEffects[i],boosting=i===0?gameState.p1Boosting&&!gameState.walking:gameState.p2Boosting;
   fx.flame.visible=gameState.mode==='ride'&&boosting;
   if(fx.flame.visible)fx.flame.scale.z=.72+Math.sin(gameState.elapsed*63+i)*.25;
   fx.light.intensity=fx.neon.visible&&quality.particles?.65*WEBGL_LIGHTING.neonScale:0;
  }
  renderer.setScissorTest(twoP);
  if(twoP){
   const half=Math.floor(viewW/2);
   renderCamera(camera,cameraState,speedFov(),0,half,px,pz,1,true);
   renderCamera(rightCamera,p2.cam,p2SpeedFov(),half,viewW-half,p2.x,p2.z,2,true);
   renderer.setScissorTest(false);
  }else renderCamera(camera,cameraState,speedFov(),0,viewW,px,pz,0,false);
 };
 gameState.resizeWorld=(w,h)=>{cssW=w;cssH=h;};
}
// Canvas fallback uses the same models, road physics and camera when WebGL 2 is unavailable.
// Clip faces at the camera plane before perspective projection.
function buildCanvas(){
 if(FEATURES.bikeMods)gameState.updateBikeMods=()=>{headlightLens.color=settings.led||BIKE_MODS.defaultLed;};
 if(FEATURES.loadingScreen)byId('loadingScreen').hidden=false;
 const canvas=document.createElement('canvas');canvas.id='fallback';byId('view').replaceWith(canvas);
 const ctx=canvas.getContext('2d'),cache=new Map();
 if(parkBuilt)cache.set('parkRamp',{v:parkRampMesh.vertices,faces:parkRampMesh.faces});
 const patterns=new Map(),images=new Map();
 for(const [key,[url]] of Object.entries(crops)){
  if(!images.has(url)){
   images.set(url,loadOptionalPhoto(url,resolve=>{
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>resolve(null);image.src=url;
   }));
  }
  images.get(url).then(image=>{
   if(!image)return;
   const tile=cropPhoto(image,key);
   patterns.set(key,{pattern:ctx.createPattern(tile,'repeat'),w:tile.width,h:tile.height});
   gameState.worldNeedsPaint=true;
  });
 }
 const cube=[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,.5,-.5],[-.5,.5,-.5],[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]];
 function model(shape){
  if(cache.has(shape))return cache.get(shape);
  let v=[],faces=[];
  if(shape==='box'){v=cube;faces=[[0,1,2,3],[4,7,6,5],[0,3,7,4],[1,5,6,2],[3,2,6,7],[0,4,5,1]];}
  else if(shape==='roof'){
   v=[cube[0],cube[1],cube[5],cube[4],[0,.5,-.26],[0,.5,.26]];faces=[[0,4,1],[1,4,5,2],[2,5,3],[3,5,4,0]];
  }else{
   const n=shape==='cyl'?12:7,rings=shape==='leaf'?[[.015,-.51],[.43,-.25],[.50,.12],[.33,.38],[.01,.51]]:[[.5,-.5],[shape==='cone'?.001:.5,.5]];
   rings.forEach(([r,y],j)=>{for(let i=0;i<n;i++){const a=TAU*(i+(shape==='leaf'?j*.31:0))/n;v.push([r*Math.cos(a),y,r*Math.sin(a)]);}});
   for(let j=1;j<rings.length;j++)for(let i=0;i<n;i++){const a=(j-1)*n+i,b=(j-1)*n+(i+1)%n;faces.push([a,b,b+n,a+n]);}
   faces.push(Array.from({length:n},(_,i)=>i),Array.from({length:n},(_,i)=>v.length-1-i));
  }
  const m={v,faces};cache.set(shape,m);return m;
 }
 function rotate(x,y,z,rx,ry,rz){
  let c=Math.cos(rz),s=Math.sin(rz),a=c*x-s*y,b=s*x+c*y;c=Math.cos(ry);s=Math.sin(ry);
  const u=c*a+s*z,v=-s*a+c*z;c=Math.cos(rx);s=Math.sin(rx);return [u,c*b-s*v,s*b+c*v];
 }
 function prepare(p,rx=p.rx){
  const m=model(p.shape);
  return m.v.map(([x,y,z])=>{const q=rotate(x*p.w,y*p.h,z*p.d,rx,p.ry,p.rz);return [q[0]+p.x,q[1]+p.y,q[2]+p.z];});
 }
 const canvasCells=new Map();
 function canvasParts(key){
  let cell=canvasCells.get(key);
  if(cell)return cell;
  cell=[...(sceneryCells.get(key)||emptyCell),...districtCell(key).props];
  for(const house of houseCells.get(key)||emptyCell)addHouseParts(house,cell);
  for(const part of cell)part.vertices=prepare(part);
  canvasCells.set(key,cell);
  if(canvasCells.size>WORLD.stream.recipeCells)canvasCells.delete(canvasCells.keys().next().value);
  return cell;
 }
 let h,cssW=innerWidth,cssH=innerHeight;
 gameState.resizeWorld=(width,height)=>{cssW=width;cssH=height;};
 gameState.renderWorld=()=>{
  const scale=Math.min(quality.renderScale??1,1400/cssW);
  const width=Math.max(2,Math.round(cssW*scale)),height=Math.max(1,Math.round(cssH*scale));
  if(canvas.width!==width)canvas.width=width;
  if(canvas.height!==height)canvas.height=height;
  h=height;
  if(!gameState.walking)updateMountedPose(p1,bike,1);
  if(isTwoPlayer())updateMountedPose(p2,p2Actor.parts,2);
  if(isTwoPlayer()){
   const half=Math.floor(width/2);
   drawView(cameraState,speedFov(),0,half,1);
   drawView(p2.cam,p2SpeedFov(),half,width-half,2);
  }else drawView(cameraState,speedFov(),0,width,0);
 };
 function drawView(c,fov,x,w,slot){
  positionFuelMarkers(c,fov,x*cssW/canvas.width,w*cssW/canvas.width,cssH,slot===2?2:1);
  if(slot){ctx.save();ctx.translate(x,0);ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();}
  const focal=h/(2*Math.tan(radians(fov)/2));
  const dx=c.tx-c.x,dz=c.tz-c.z,dist=Math.hypot(dx,dz),sx=dx/dist,sz=dz/dist;
  const pitch=Math.atan2(c.ty-c.y,dist),sp=Math.sin(pitch),cp=Math.cos(pitch);
  const roll=c.roll||0,rollCos=Math.cos(roll),rollSin=Math.sin(roll);
 function cameraPoint([x,y,z]){
  const a=x-c.x,b=y-c.y,d=z-c.z,f=a*sx+d*sz,u=-a*sz+d*sx,v=b*cp-f*sp;
  return [u*rollCos+v*rollSin,v*rollCos-u*rollSin,f*cp+b*sp];
 }
  const project=([x,y,z])=>[w*.5+x*focal/z,h*.5-y*focal/z];
  ctx.clearRect(0,0,w,h);const horizon=h*.5+focal*sp/cp;
  const grass=ctx.createLinearGradient(0,horizon,0,h);grass.addColorStop(0,'#d3cba9');grass.addColorStop(.35,'#acb681');grass.addColorStop(1,'#93a36a');ctx.fillStyle=grass;ctx.fillRect(0,horizon,w,h-horizon);
  const polygons=[];
  function face(points,color,layer=2,txt='',texture=null){
   const clipped=[];
   for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    if(a[2]>=.13)clipped.push(a);
    if((a[2]>.13)!==(b[2]>.13)){const t=(.13-a[2])/(b[2]-a[2]);clipped.push(a.map((v,k)=>mix(v,b[k],t)));}
   }
   if(clipped.length<3)return;
   const xy=clipped.map(project);
   if(xy.every(q=>q[0]<0)||xy.every(q=>q[0]>w)||xy.every(q=>q[1]<0)||xy.every(q=>q[1]>h))return;
   polygons.push({xy,color,layer,txt,texture,uv:texture?clipped.map(q=>q.slice(3)):null,depth:clipped.reduce((s,p)=>s+p[2],0)/clipped.length});
  }
  function draw(p,ismoving,a=null){
   if(p.surface==='foliage'&&!patterns.has('foliage'))return;
   if(p.surface && patterns.has(p.surface)){
    const road=p.surface==='pavers',pattern=patterns.get(p.surface);
    const depth=road?p.h:0;
    const uvX=road?p.w/2.25:p.surface==='tiles'?8:p.surface==='stripes'?4:1;
    const uvY=road?p.h/2.5:p.surface==='tiles'?5:p.surface==='stripes'?1.5:1;
    // Short patches preserve perspective in the affine canvas texture mapping.
    const cols=road?3:Math.ceil(p.w/1.5),rows=road?Math.ceil(depth/.85):2;
    const start=road?clamp(Math.floor((c.z-p.z+depth/2-65)/depth*rows),0,rows):0;
    const end=road?clamp(Math.ceil((c.z-p.z+depth/2+65)/depth*rows),0,rows):rows;
    for(let j=start;j<end;j++)for(let i=0;i<cols;i++){
     const corners=[[i,j],[i+1,j],[i+1,j+1],[i,j+1]].map(([u,v])=>{
      u/=cols;v/=rows;
      const q=road?[p.x+(u-.5)*p.w,p.y,p.z+(v-.5)*depth]:
       [p.x+Math.cos(p.ry)*(u-.5)*p.w,p.y+(.5-v)*p.h,p.z-Math.sin(p.ry)*(u-.5)*p.w];
      return [...cameraPoint(q),u*uvX*pattern.w,v*uvY*pattern.h];
     });
     for(const ids of [[0,1,2],[0,2,3]])face(ids.map(k=>corners[k]),p.surface==='foliage'?'transparent':p.color,road?.03:2,'',pattern.pattern);
    }
    return;
   }
   let verts=p.vertices;
   if(ismoving){verts=prepare(p,p.rx+(wheels.includes(p)?spin:0)).map(([x,y,z])=>{
    const tilted=rotate(x,y-pivotY,z,gameState.stunt.pitch,0,gameState.lean+gameState.stunt.roll);
    const q=rotate(...tilted,0,-gameState.heading-gameState.stunt.yaw,0);
    return [gameState.posX+q[0],.065+poseHeight()+q[1],gameState.posZ+q[2]];
   });}
   if(a)verts=prepare(p).map(([x,y,z])=>{
    const size=a.size??1;const q=rotate(x*size,(y-a.pivot)*size,z*size,a.pitch,0,a.roll),v=rotate(...q,0,a.yaw,0);
    return [a.x+v[0],a.y+v[1],a.z+v[2]];
   });
   const pts=verts.map(cameraPoint);
   if(pts.every(q=>q[2]<.13))return;
   const layer=!a&&!ismoving&&p.y<.12&&!p.parkRampReach?p.y:2;
   if(p.label){face([pts[4],pts[5],pts[6],pts[7]],'#384e44',layer,p.label);return;}
   const color=a===p2Actor&&p.paintSlot==='paint'?raceColor(2):p.color;
   const base=parseInt(color.slice(1),16),hex=p.lit?blendColor(base,0xffcf82,light[6]):base,fog=clamp((pts[0][2]-(22-fogAmount*14))/(270-fogAmount*210),0,.88);
   for(const inds of model(p.shape).faces){
    const a=verts[inds[0]],b=verts[inds[1]],d=verts[inds[2]];
    const u=b.map((q,i)=>q-a[i]),v=d.map((q,i)=>q-a[i]);
    let nx=u[1]*v[2]-u[2]*v[1],ny=u[2]*v[0]-u[0]*v[2],nz=u[0]*v[1]-u[1]*v[0];
    const dot=nx*(c.x-a[0])+ny*(c.y-a[1])+nz*(c.z-a[2]);
    if(dot<0){nx=-nx;ny=-ny;nz=-nz;}
    const light=.82+.28*(-nx*.55+ny*.76+nz*.35)/(Math.hypot(nx,ny,nz)||1);
    const color='rgb('+[hex>>16,(hex>>8)&255,hex&255].map((ch,i)=>Math.round(mix(ch*light,[224,214,190][i],fog))).join(',')+')';
    face(inds.map(i=>pts[i]),a&&a.opacity<1?color.replace('rgb(','rgba(').replace(')',','+a.opacity+')'):color,layer);
   }
  }
  const paving=patterns.get('pavers'),roadRange=ROAD_NETWORK.drawDistance;
  for(let cx=cellX(c.x-roadRange);cx<=cellX(c.x+roadRange);cx++)
   for(let cz=Math.floor((c.z-roadRange)/cellSize);cz<=Math.floor((c.z+roadRange)/cellSize);cz++)
    for(const patch of roadFaces.get(cellKey(cx,cz))||emptyCell){
     for(let i=1;i<patch.vertices.length-1;i++){
      const points=[0,i,i+1].map(v=>{
       const point=cameraPoint(patch.vertices[v]);
       if(paving)point.push(patch.uv[v][0]*paving.w,-patch.uv[v][1]*paving.h);
       return point;
      });
      face(points,'#cbbb9f',pavingY,'',paving?.pattern);
     }
    }
  for(let cx=cellX(c.x-roadRange);cx<=cellX(c.x+roadRange);cx++)
   for(let cz=Math.floor((c.z-roadRange)/cellSize);cz<=Math.floor((c.z+roadRange)/cellSize);cz++)
    for(const p of canvasParts(cellKey(cx,cz))){
     if(Math.hypot(p.x-c.x,p.z-c.z)>roadRange||(p.x-c.x)*sx+(p.z-c.z)*sz < -(p.parkRampReach||Math.max(p.w,p.d)))continue;
     draw(p,false);
    }
  function shadow(x,z,rx,rz){
   const pts=[];for(let i=0;i<10;i++){const a=TAU*i/10;pts.push(cameraPoint([x+rx*Math.cos(a),.078,z+rz*Math.sin(a)]));}
   face(pts,'rgba(48,54,38,.19)',.10);
  }
  if(quality.shadows)for(const [x,z] of L.trees)if(Math.hypot(x-c.x,z-c.z)<roadRange)shadow(x+1.4,z-1,3.5,2.4);
  if(quality.shadows)shadow(gameState.posX+.22,gameState.posZ,.71,1.34);
  const actorDistance=65;
  for(const a of actors){
   if(!a.visible||Math.hypot(a.x-c.x,a.z-c.z)>=(a.laneLife?LANE_LIFE.distance:actorDistance))continue;
   for(const p of a.parts)if(p.visible!==false)draw(p,false,a);
  }
  if(!gameState.walking)bike.forEach(p=>{if(p.visible!==false&&!(gameState.walking&&p.isRider)&&!(helmetView(1)&&p.isHead))draw(p,true);});
  polygons.sort((a,b)=>a.layer-b.layer||b.depth-a.depth);
  for(const {xy,color,txt,texture,uv} of polygons){
   ctx.fillStyle=color;ctx.beginPath();for(const [x,y] of xy)ctx.lineTo(x,y);ctx.closePath();ctx.fill();
   if(texture){
    const [a,b,d]=uv,du=b[0]-a[0],dv=b[1]-a[1],eu=d[0]-a[0],ev=d[1]-a[1],det=du*ev-dv*eu;
    if(Math.abs(det)>.00001){
     const coeff=k=>{
      const f=xy[1][k]-xy[0][k],g=xy[2][k]-xy[0][k];
      return [(f*ev-g*dv)/det,(du*g-eu*f)/det];
     };
     const [xx,yx]=coeff(0),[xyScale,yy]=coeff(1);
     ctx.save();ctx.transform(xx,xyScale,yx,yy,xy[0][0]-xx*a[0]-yx*a[1],xy[0][1]-xyScale*a[0]-yy*a[1]);
     ctx.fillStyle=texture;ctx.fill();ctx.restore();
    }
   }
   if(txt){const xs=xy.map(p=>p[0]),ys=xy.map(p=>p[1]),l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
    ctx.fillStyle='#ffedc1';ctx.font='bold '+Math.max(1,(b-t)*.84)+'px Georgia';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(txt.split('').join(' '),(l+r)/2,(t+b)/2,r-l);}
  }
  if(FEATURES.bikeMods&&!gameState.walking&&((gameState.mode==='ride'&&gameState.p1Boosting)||settings.neon)){
   const flames=gameState.mode==='ride'&&gameState.p1Boosting,rear=flames?1.1:0;
   const point=project(cameraPoint([gameState.posX-Math.sin(gameState.heading)*rear,(flames?.5:.16)+gameState.stunt.height,gameState.posZ+Math.cos(gameState.heading)*rear]));
   if(point.every(Number.isFinite)){
    ctx.fillStyle=flames?BIKE_MODS.flameColor:settings.neon;
    ctx.globalAlpha=.65;ctx.beginPath();ctx.ellipse(point[0],point[1],flames?8:20,flames?4:6,0,0,TAU);ctx.fill();ctx.globalAlpha=1;
   }
  }
  if(light[6]){
   ctx.fillStyle='rgba(16,28,58,'+light[6]*.54+')';ctx.fillRect(0,0,w,h);
   const aim=project(cameraPoint([gameState.posX+Math.sin(gameState.heading)*7,.1+gameState.stunt.height,gameState.posZ-Math.cos(gameState.heading)*7]));
   if(aim.every(Number.isFinite)){
    const beam=ctx.createRadialGradient(...aim,0,...aim,h*.19);beam.addColorStop(0,'rgba(255,231,157,'+light[6]*.23+')');beam.addColorStop(1,'transparent');
    ctx.fillStyle=beam;ctx.fillRect(0,0,w,h);
   }
  }
  if(gameState.seatDebugActive&&gameState.mode==='ride'){
   if(!gameState.walking)drawSeatMarker(p1,gameState.posX,.065+poseHeight(),gameState.posZ,gameState.stunt.pitch,-gameState.heading-gameState.stunt.yaw,gameState.lean+gameState.stunt.roll,pivotY);
   if(slot)drawSeatMarker(p2,p2Actor.x,p2Actor.y,p2Actor.z,p2Actor.pitch,p2Actor.yaw,p2Actor.roll,p2Actor.pivot);
  }
  if(slot){
   const other=slot===1?p2:p1;
   if(Math.hypot(gameState.posX-p2.x,gameState.posZ-p2.z,gameState.stunt.height-p2.stunt.height)>=4){
    const point=cameraPoint([other.x,.065+poseHeightFor(other)+1.8,other.z]);
    if(point[2]>.13){
     const [tx,ty]=project(point);
     const name=raceNames[3-slot],scale=canvas.width/innerWidth;
     ctx.font='bold '+11*scale+'px Segoe UI,Arial,sans-serif';
     const width=ctx.measureText(name).width+12*scale;
     ctx.fillStyle='#202b28';ctx.fillRect(tx-width/2,ty-8*scale,width,16*scale);
     ctx.strokeStyle=raceColor(3-slot);ctx.strokeRect(tx-width/2,ty-8*scale,width,16*scale);
     ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff4d7';ctx.fillText(name,tx,ty);
    }
   }
   ctx.restore();
  }
  function drawSeatMarker(s,x,y,z,pitch,yaw,bank,pivot){
   const seat=riderSeat(s),height=seat.y-pivot;
   const bankX=seat.x*Math.cos(bank)-height*Math.sin(bank),bankY=seat.x*Math.sin(bank)+height*Math.cos(bank);
   const pitchZ=bankY*Math.sin(pitch)+seat.z*Math.cos(pitch);
   const a=x+bankX*Math.cos(yaw)+pitchZ*Math.sin(yaw)-c.x;
   const b=y+bankY*Math.cos(pitch)-seat.z*Math.sin(pitch)-c.y;
   const d=z-bankX*Math.sin(yaw)+pitchZ*Math.cos(yaw)-c.z;
   const forward=a*sx+d*sz,u=-a*sz+d*sx,v=b*cp-forward*sp,depth=forward*cp+b*sp;
   if(depth<=.13)return;
   ctx.fillStyle=VEHICLES.seatDebug.color;
   ctx.beginPath();
   ctx.arc(w*.5+(u*rollCos+v*rollSin)*focal/depth,h*.5-(v*rollCos-u*rollSin)*focal/depth,VEHICLES.seatDebug.markerSize*focal/(2*depth),0,TAU);
   ctx.fill();
  }
 }
}
function bootRenderBackend(){
 buildFuelPumps();
 if(parkBuilt)for(const warning of parkGroundWarnings){
  debugEntries.push({text:'[Warning] Palwal Park: '+warning,count:1});
  console.warn('[Palwal Park]',warning);
 }
 poseRider({...p2,pose:null},bike,idlePlayerInput,0,1);poseRider(p2,p2Actor.parts,idlePlayerInput,0,2);
 if(opponentActor)poseRider({...p2,pose:null},opponentActor.parts,idlePlayerInput,0,2);
 try{
  if(buildWebGL()===false)buildCanvas();
 }catch(error){
  logDebugError('buildWebGL',error);
  try{buildCanvas();}catch(err2){logDebugError('buildCanvas',err2);}
 }
}
function startRenderer(){
 if(activeMapSource!=='osm')bootRenderBackend();
}
function resize(){
 try{
  if(!gameState.resizeWorld||!gameState.renderWorld)return;
  const canvas=byId('view')||byId('fallback'),width=canvas.clientWidth||innerWidth,height=canvas.clientHeight||innerHeight;
  paintSky(width,height);gameState.resizeWorld(width,height);if(gameState.mode==='replay')renderReplay(0);else gameState.renderWorld();}
 catch(error){logDebugError('resize',error);}
}
export {
 bootRenderBackend, resize, setupRenderer, startRenderer,
};
