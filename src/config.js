import { APP_FEATURES } from './app-features.js';


// EDIT THE COLONY HERE. All positions are [x,z] in metres. North is negative z.
// The first block uses the photos. The longer southern stretch is an imagined continuation.
// The road extends behind spawn for the reverse view and beyond finish for bike clearance.
// Feature switches are read on page load. Reload after editing.
const LANE_WIDTH=12;
const LANE_HALF=LANE_WIDTH/2;
// Positions are metres. A curve is a quadratic Bézier control point.
// Junction radii set back each road mouth before the shared paving patch.
const ROAD_NETWORK={
 cellSize:36,drawDistance:80,sampleSpacing:7,frontageSpacing:20,
 // Road id, metres from its start, and lateral offset from its center.
 coins:[['balcony-lane',48,0],['balcony-rise',37,0],['garden-bend',80,0],['garden-lane',65,-1],
  ['garden-return',125,1],['west-diagonal',108,0],['west-link',52,0],['terrace-lane',84,-1],
  ['school-court',76,0],['east-ring',78,0],['workshop-lane',70,1]],
 ramps:[['balcony-lane',115,-1,3.1,2.8,24],['west-diagonal',156,1,3.4,3,28],['workshop-south',85,-1,3.4,3,26]],
 residents:[['walker','balcony-lane',56,2.6,3,10],['kid','garden-bend',61,-2.6,1.5,4],
  ['cycle','garden-return',180,2.65,8,12],['walker','west-diagonal',142,-2.65,3,12],
  ['kid','school-court',94,2.2,1.5,4],['walker','workshop-lane',85,-2.4,3,12]],
 traffic:[['auto','west-diagonal',85,1.6],['scooter','balcony-rise',37,-1.6],['cart','garden-return',155,1.9],
  ['auto','workshop-south',70,-1.5],['scooter','terrace-lane',80,-1.35],['cow','school-court',130,1.5]],
 stuntPark:{at:[348,20],radius:8.3,ramps:[[344,18.1,2.6,2.4,23,1],[351.5,22,2.6,2.4,30,-1]]},
 segments:[
  {id:'main-north',start:[0,-20.4],end:[0,81],width:LANE_WIDTH},
  {id:'main-market',start:[0,81],end:[0,230],width:LANE_WIDTH},
  {id:'main-south',start:[0,230],end:[0,460],width:LANE_WIDTH},
  {id:'main-gardens',start:[0,460],end:[0,555],width:LANE_WIDTH},
  {id:'main-finish',start:[0,555],end:[0,637],width:LANE_WIDTH},
  {id:'balcony-lane',start:[0,81],end:[96,230],width:7},
  {id:'east-market',start:[0,230],end:[96,230],width:8},
  {id:'balcony-rise',start:[96,230],end:[144,313],width:7},
  {id:'garden-bend',start:[144,313],curve:[204,417],end:[280,373],width:8},
  {id:'garden-lane',start:[280,373],end:[280,555],width:8},
  {id:'garden-return',start:[280,555],end:[0,555],width:8},
  {id:'east-chowk',start:[96,230],end:[280,230],width:8},
  {id:'east-link',start:[280,230],end:[280,373],width:7},
  {id:'workshop-lane',start:[280,373],end:[430,373],width:7},
  {id:'workshop-north',start:[430,373],end:[430,230],width:7},
  {id:'workshop-south',start:[430,373],end:[430,555],width:7},
  {id:'workshop-return',start:[430,555],end:[280,555],width:7},
  {id:'east-ring',start:[280,230],end:[430,230],width:7,grade:[32,20,25,20,1.75]},
  {id:'school-lane',start:[280,230],end:[280,110],width:7},
  {id:'school-return',start:[280,110],end:[165,110],width:6},
  {id:'school-north',start:[165,110],end:[165,20],width:6},
  {id:'school-court',start:[165,20],end:[348,20],width:6},
  {id:'west-diagonal',start:[0,230],end:[-210,351],width:8},
  {id:'west-link',start:[-210,351],end:[-210,460],width:7},
  {id:'west-return',start:[-210,460],end:[0,460],width:8},
  {id:'west-market',start:[-210,351],end:[-420,351],width:8},
  {id:'west-north',start:[-420,351],end:[-420,120],width:7},
  {id:'west-north-link',start:[-420,120],end:[-210,120],width:7},
  {id:'terrace-lane',start:[-210,120],end:[-210,351],width:7},
  {id:'west-south',start:[-420,351],end:[-420,460],width:7},
  {id:'west-south-link',start:[-420,460],end:[-210,460],width:7}
 ],
 junctions:[
  {id:'balcony-junction',at:[0,81],radius:20},{id:'main-chowk',at:[0,230],radius:13},
  {id:'west-return-junction',at:[0,460],radius:11},{id:'garden-return-junction',at:[0,555],radius:11},
  {id:'east-market-junction',at:[96,230],radius:12},{id:'garden-entrance',at:[144,313],radius:9},
  {id:'garden-chowk',at:[280,373],radius:11},{id:'garden-crossing',at:[280,555],radius:10},
  {id:'east-ring-chowk',at:[280,230],radius:10},{id:'workshop-junction',at:[430,373],radius:10},
  {id:'workshop-north-corner',at:[430,230],radius:8},{id:'workshop-south-corner',at:[430,555],radius:8},
  {id:'school-turn',at:[280,110],radius:8},{id:'school-crossing',at:[165,110],radius:8},
  {id:'school-north-turn',at:[165,20],radius:8},{id:'school-plaza',at:[348,20],radius:9,plaza:true},
  {id:'west-chowk',at:[-210,351],radius:12},{id:'west-return-turn',at:[-210,460],radius:9},
  {id:'west-market-junction',at:[-420,351],radius:9},{id:'west-north-turn',at:[-420,120],radius:8},
  {id:'terrace-turn',at:[-210,120],radius:8},{id:'west-south-turn',at:[-420,460],radius:8}
 ]
};
const MAP_SOURCE={
 mode:'procedural', // 'procedural' (default fallback) or 'osm' (loads data/colony.json)
 osmPath:'data/colony.json',
 cellSize:100,      // 100 m chunking cells in OSM mode
 treeSpacing:24,
 roadWidths:{motorway:12,trunk:12,primary:12,secondary:10,tertiary:9,residential:7,living_street:6.5,unclassified:7,service:4.8,track:4.5,footway:3.2,path:3,pedestrian:4,default:6.5}
};
const WORLD={
 center:[0,300],
 radius:1100,
 softBoundaryStart:1040,
 softBoundaryPush:28,
 softBoundaryDrag:2.4,
 chunkDrawDistance:80,
 seed:2026,
 autoRightSeconds:2,
 stuckNudgeSeconds:1.5,
 stuckTeleportSeconds:3,
 unstuckNudge:1.35,
 flipAngleDeg:72,
 minimapZoomLevels:[1,1.8,3.2],
 groundSize:1600,
 originalRadius:560, expandedGroundSize:2380,
 stream:{cellSize:100,buildMs:4,buildSteps:8,mergeParts:32,instanceParts:112,combinedLimit:180,cacheCells:7,cacheMs:1600,collisionCells:64,recipeCells:72,vehicleRadius:34},
 speedBreakers:[['main-market',120],['main-south',330],['east-chowk',80],['west-market',90]]
};
// Coordinates are in metres. The existing colony coordinates remain unchanged.
const DISTRICTS={
 street:{span:86,sideSpan:43,frontage:21,depth:23,plinth:.034,connectorInset:.03,floor:3.05,bridgeHeight:5.2,bridgeRamp:39,bridgeDeck:45},
 canal:{grade:[42,25,37,25,1.85],accessCurve:[122,777],legacyAccessCurve:[40,1012],southJunctionOffset:49,
  southLinkWidth:12,junctionPaving:{width:8,depth:11,thickness:.03,top:.023},
  abutment:{bankOffset:11.4,depth:1.2,deckInset:.12,deckClearance:.23,color:'#85867b'}},
 flyover:{southApproachCurve:[-655,880]},
 school:{northApproachCurve:[716,112],southApproachCurve:[716,456]},
 workshop:{northApproachLength:46,schoolApproachCurve:[716,420]},
 redundantRoads:['district-main-cross','district-bazaar-close','district-new-close','district-school-cross','district-workshop-cross','district-fields-cross'],
 areas:[
  {id:'old',name:'Old Colony',at:[0,26],legacy:true,surface:'paver',width:7,ground:'#a5a66d',palette:['#b78d69','#d4ba9b','#927e79'],buildings:['row','house'],floors:[2,3],props:'lanes'},
  {id:'bazaar',name:'Sadar Bazaar',at:[-650,165],approach:19,surface:'paver',width:10,ground:'#aa805f',palette:['#cd734c','#d9a34f','#957685','#e4bd84'],buildings:['shop','shop','row','apartment'],floors:[1,3],props:'market'},
  {id:'main',name:'Palwal Main Road',at:[0,-320],surface:'asphalt',width:19,ground:'#a7a38a',palette:['#ded5c0','#bab7a8','#929d9c'],buildings:['shop','apartment','warehouse'],floors:[2,5],props:'arterial'},
  {id:'new',name:'Garden Colony',at:[410,-195],surface:'concrete',width:12,ground:'#89a265',palette:['#e7d8b9','#d6a098','#efebd4','#a8bbad'],buildings:['villa','villa','apartment'],floors:[2,3],props:'gardens'},
  {id:'temple',name:'Temple Square and Park',at:[690,10],surface:'paver',width:9,ground:'#709350',palette:['#e3ba76','#edcf92','#b77d52'],buildings:['temple','house'],floors:[1,2],props:'park'},
  {id:'school',name:'School and Hospital',at:[716,284],surface:'concrete',width:12,ground:'#9caa7d',palette:['#d9b084','#bc7057','#e8e5d5','#80a8a1'],buildings:['school','hospital','apartment'],floors:[2,4],props:'campus'},
  {id:'workshop',name:'Petrol and Workshop Strip',at:[685,563],surface:'asphalt',width:15,ground:'#ad8f75',palette:['#d4bb8d','#a59b84','#b96746','#788e89'],buildings:['shop','warehouse','shop'],floors:[1,2],props:'service'},
  {id:'fields',name:'Kiln and Farm Outskirts',at:[505,912],surface:'dirt',width:8,ground:'#a08953',palette:['#b47750','#c0a271','#946649'],buildings:['warehouse','house'],floors:[1,1],props:'farm'},
  {id:'canal',name:'Canal Bridge',at:[122,969],surface:'concrete',width:11,ground:'#7d9a72',palette:['#c5b897','#989b85','#a79376'],buildings:['house','warehouse'],floors:[1,2],props:'canal'},
  {id:'rail',name:'Railway Level Crossing',at:[-315,934],surface:'asphalt',width:11,ground:'#a99a80',palette:['#d4b58a','#aa6247','#decaa9'],buildings:['warehouse','row'],floors:[1,2],props:'railway'},
  {id:'flyover',name:'West Flyover',at:[-655,690],surface:'asphalt',width:13,ground:'#929985',palette:['#b7b7a9','#8c9b9b','#bea38d'],buildings:['apartment','warehouse'],floors:[2,5],props:'flyover'},
  {id:'stunts',name:'Construction and Stunt Ground',at:[-810,420],surface:'dirt',width:11,ground:'#ad8e5b',palette:['#bc9865','#a86e4d','#c9bb98'],buildings:['construction','construction','warehouse'],floors:[1,4],props:'construction'},
 ],
 links:[['main','new'],['new','temple'],['temple','school'],['school','workshop'],['workshop','fields'],['fields','canal'],['canal','rail'],['rail','flyover'],['flyover','stunts'],['stunts','bazaar'],['bazaar','main']],
 connections:[['main',[0,-20.4]],['bazaar',[-420,120]],['workshop',[430,555]],['canal',[0,637]],['flyover',[-420,460]],['school',[430,230]],['rail',[-315,460]]],
 surfaces:{paver:'#ad9d83',asphalt:'#565957',concrete:'#aba9a0',dirt:'#94734c'},
 pump:{id:'pump-district',name:'Main Road Petrol',x:704,z:587,bayX:699,bayZ:587},
 station:{id:'district-workshop',kind:'repair',name:'Main Road Workshop',x:700,z:529,color:'#5cc4ff'},
 speedBreakers:[['district-main',104,.88],['district-school',120,1]],
 stuntRamps:[{x:-772,z:388,width:3.6,length:4.6,angle:21,direction:1},{x:-778,z:416,width:3.4,length:3.8,angle:27,direction:-1}],
};
const RAILWAY={
 westEnd:[-445,792],westCurveEnd:-325,crossingX:-315,crossingZ:934,eastCurveStart:-300,eastYardStart:-230,eastEnd:[-172,910],
 step:1.5,gauge:1.435,sleeperSpacing:.6,sleeperLength:2.5,sleeperWidth:.22,sleeperBottom:.078,sleeperTop:.13,
 ballastBaseWidth:3.8,ballastTopWidth:2.6,ballastBottom:.016,ballastTop:.085,
 railWebWidth:.075,railWebTop:.185,railHeadWidth:.088,railTop:.205,
 crossingHalfWidth:6,crossingHalfDepth:2.3,crossingRampDepth:2.2,crossingDeckTop:.194,
 gate:{postInset:.55,approachInset:.85,height:1.15,openAngle:1.24,armThickness:.11,armDepth:.09,
  colliderDepth:.2,closeDistance:32,reopenDistance:6,transitionDistance:14,blockedFraction:.85},
 wheelRadius:.38,bumpHeight:.045,bumpVy:.9,bumpShake:.06,bumpMinSpeed:2.5,bumpCooldown:.28,
 shuttle:{yardInset:33,westStop:8,dwellSeconds:9,travelSeconds:29,couplerGap:.65,
  cars:[{kind:'loco',offset:0,length:9.2,width:2.68,height:2.3,axles:[-3.2,-1.6,1.6,3.2]},
   {kind:'boxcar',offset:15,length:11.4,width:2.72,height:2.2,axles:[-4.1,-2.7,2.7,4.1]}]},
 colors:{ballast:'#84888a',sleeper:'#5b4534',railWeb:'#494f54',railHead:'#b8c0c6',
  crossingDeck:'#726e65',crossingTimber:'#6b5542',curb:'#b8b2a2',bufferRed:'#a83c34',bufferWhite:'#efe7d4'}
};
const DISTRICT_ENABLED={
 old:'full',bazaar:'full',main:'full',new:'full',temple:'full',school:'full',
 workshop:'full',fields:'full',canal:'full',rail:'full',flyover:'full',stunts:'full'
};
const GLITCH_REPORTER={
 storageKey:'palwal-glitches-v1',maxEntries:30,maxImageWidth:640,jpegQuality:.55,nearestCount:15,
 notes:['tilted post','flicker','floating','stuck','unwanted road','blocked road']
};
const SAFETY_RULES={
 roadMargin:.35,
 scaleRanges:{
  prop:[.02,32],building:[.04,28],marking:[.01,20],road:[.015,26],sign:[.015,12],tree:[.2,10]
 }
};
const SURFACES={
 road:{id:'road',grip:1,accel:1,maxSpeed:1,drag:0,particles:null,sound:'dry',color:'#8f9086'},
 paver:{id:'paver',grip:1,accel:1,maxSpeed:1,drag:0,particles:null,sound:'dry',color:'#cbbb9f'},
 dirt:{id:'dirt',grip:.72,accel:.88,maxSpeed:.9,drag:.35,particles:'dust',sound:'gravel',color:'#bfa67a'},
 grass:{id:'grass',grip:.65,accel:.82,maxSpeed:.84,drag:.65,particles:'grass',sound:'gravel',color:'#8ca05c'},
 mud:{id:'mud',grip:.45,accel:.68,maxSpeed:.68,drag:1.4,particles:'mud',sound:'wet',color:'#6d5d47'}
};
const FEATURES={...APP_FEATURES,freeRoam:true,softBoundary:true,chunkScenery:true,streamedWorld:true,chunkedGround:true,glitchGuards:true,districts:true,districtTeleport:true,districtBanner:true,canalBridge:true,westFlyoverConnection:true,oldColonyThroughRoad:true,schoolThroughRoad:true,railway:true,railwayColonyLink:true,railwayShuttle:true,railwayCrossingGates:true,trimDistrictRoadStubs:true,glitchReporter:true,minimapZoom:true,autoRight:true,
 vehicles:true,seatDebug:true,parkTerrainFixes:true,uniqueJumps:true,saveSystem:true,osmMap:true,onlineFreeRoam:true,onlineNetworkDebug:true,phoneOnlineRooms:true,splitScreen:true,economy:true,fuelService:true,activities:true,livingWorld:true,
 animatedRider:true,riderPoseSafety:true,riderModel:true,tyreSamples:true,slopes:false,shortcut:true,waypoints:true,resetToRoad:true,sound:true,engineSamples:true,supraEngineAudio:true,localRadio:true,youtubeRadio:true,ambient:true,timeOfDay:true,personalisation:true,signs:true,
 npcs:true,bikeSelection:true,bestTime:true,ghost:true,collectibles:true,cameraModes:true,
 photoMode:true,slowMotion:true,particles:true,skidMarks:true,speedFov:true,touchControls:true,tiltSteering:true,touchCamera:true,haptics:true,phoneExperience:true,phoneUI:true,shadows:true,autoQuality:true,phoneQuality:true,backgroundPause:true,batteryFrameLimit:true,howToPlay:true,
 phoneController:true,phoneContextAction:true,horn:true,traffic:true,walkMode:true,weather:true,race:true,raceHudLayout:true,clipRecording:true,festival:true,
 gamepad:true,garage:true,stuntPark:true,achievements:true,radio:true,settings:true,notifications:true,loadingScreen:true,tutorial:true,language:true,helmetCam:true,drift:true,instantReplay:true,replayPrompts:true,replayAudio:true,replayHighlights:true,bulletEngineAudio:true,laneLifeV2:true,easterEggs:true,landmarkBoards:true,scoreCard:true,bikeMods:true};
const NOTIFY={
 duration:{info:2000,success:2500,warning:3500,danger:4000},
 cooldown:{qualityAdjusted:30000,careful:20000,turnBack:20000,lowFuel:60000,outOfFuel:60000,lowFuelP2:60000,outOfFuelP2:60000,schoolEntry:60000},
 limit:2,fadeMs:160,defaultCooldownMs:2000,cooldownHistory:96,gap:6,phoneWidth:.38,desktopWidth:300,minWidth:112,keepOutWidth:.4,keepOutHeight:.45,cornerHeight:.70,
 exceptions:[
  {id:'raceCount1',x:50,phoneTop:48,desktopTop:66,splitX:25},
  {id:'raceCount2',x:50,phoneTop:48,desktopTop:66,splitX:75},
  {id:'crashFlash',x:50,phoneTop:12,desktopTop:56},
  {id:'replayOffer',x:50,phoneTop:10,desktopTop:56},
 ],
};
const SCORE_CARD={width:1080,height:780,photoHeight:460,margin:46,ink:'#fff3d0',paper:'#182723',accent:'#ffd479'};
const BIKE_MODS={defaultLed:'#ffefd1',flameColor:'#ff7539',flameCore:'#ffe18a',flameMax:.66,
 neonColours:[['','Off'],['#48e6fa','Cyan'],['#d579ff','Violet'],['#ff4f91','Pink'],['#8df04d','Lime']],
 ledColours:[['#ffefd1','Warm white'],['#e7f6ff','Ice white'],['#8dc5ff','Blue'],['#ffcc6c','Amber']]};
const LANE_LIFE={distance:80,densityTiers:[0,.5,.85],wind:.9,kiteSway:1.2,perchRadius:9,flightSpeed:3.8,flightSeconds:3.3,
 clothesSway:.23,cricketZ:112,ballPeriod:3.5,ballRadius:.14,ballContact:.74,ballSlow:.88,ballCooldown:.8,
 kites:[[-3,11,9],[3,13,48],[-2,14,114],[1,13,252],[3,16,420],[-2,12,568]],
 wireIndices:[2,3,5,10,15,21,27,32],clothes:[[-6.45,3.6,2.5],[6.5,3.1,25],[-6.45,4.2,107],[6.5,3.4,180],[-6.45,3.8,321]],
 cat:[6.11,2.2,1.6],tanker:[4.6,0,102]};
const EASTER_EGGS={key:'palwal-secret-coin-v1',ramp:{x:4.25,z:276,width:1.65,length:2.2,angle:38,direction:1},
 coin:{x:4.25,z:279.2,height:1.65,radius:1.15},item:{id:'stk_hidden_gold',name:'Hidden Gold',price:0,color:'#ffdc50'},
 badge:{id:'hidden_gold',title:'Hidden Gold',desc:'Find the hidden gold coin'}};
const LANDMARKS={boards:[
 {name:'Sharma House',x:-6.19,y:2.7,z:2.6,angle:Math.PI/2,width:2.2,height:.37},
 {name:'Verma Niwas',x:6.28,y:2.7,z:-14.1,angle:-Math.PI/2,width:2.1,height:.37}
]};
const TUTORIAL={steerThreshold:.15,flipThreshold:.2,touchBrief:'Steer with the arrows. Hold Gas or Brake.',keyboardBrief:'Steer with A and D. Use W to ride and S to brake.',
 touchIntro:'Steer with the arrows or enable tilt in Settings. Hold Gas or Brake. Tap Jump, then hold Flip or Roll in the air.',
 keyboardIntro:'Steer with A and D, accelerate with W, and brake with S. Space jumps. Hold N for nitro, and press E to enter or exit a vehicle.'};
const HELMET_CAM={mode:3,height:2.11,forward:.12,bob:.026,bobHz:2.4,lean:.14,look:10};
const RIDER={
 speedForTuck:32,idleSpeed:.6,idleBob:.008,idleHz:28,gasPitch:.055,brakePitch:.12,nitroTuck:.16,stuntTuck:.48,landingDip:.12,landingRate:8,
 maxSeatDistance:1.5,reachEpsilon:.00001,limbOverlap:1.12,throwDistance:.45,
 model:'models/rider.glb',modelHeight:1.95,tuck:.34,lean:.24,headRate:15,shoulderRate:8,hipRate:4,arm:.47,leg:.51,runScale:1.65,hornTime:.55,throwTime:.65,throwGravity:12.9,throwSpeed:4.2,jointSpring:29,jointDamping:6,restTime:1,getUp:.55,returnTime:.9,mountTime:.5};
const DRIFT={
 // Lateral grip & recovery (higher = tighter cornering and faster snap back to straight)
 grip:16,             // old: 6     normal lateral grip so normal turns never slide
 looseGrip:5.5,       // old: 2.5   lateral grip while drifting (controllable slide)
 recovery:14,         // new        self-aligning rate back to straight line after drift
 wetGripLoss:.3,      // old: .35   grip reduction on wet roads
 // Drift entry & slip caps
 minSpeed:10,         // old: 9     m/s (~36 km/h) minimum speed to drift
 cornerSpeed:33,      // old: 14    m/s (~119 km/h) high-speed threshold for no-handbrake slide
 minSteer:.25,        // old: .22   minimum steering input to initiate drift
 breakAngle:.21,      // old: .065  rad (~12 deg) slip angle threshold to trigger slide
 maxAngle:.46,        // old: .58   rad (~26.4 deg) max slip angle cap (25-30 deg)
 // High-speed steering & handbrake tuning
 highSpeedSteer:.16,  // old: .23   steering authority fraction at 100 km/h (prevents spinouts)
 steerRate:2.1,       // old: 2.25  base steering yaw rate
 steeringResponse:{dry:11,wet:5,fullSpeed:3},
 bikeRoadSteering:{rate:2.65,dry:16,wet:8,fullSpeed:2.1,highSpeedAuthority:.145},
 handbrakeSteer:2.55, // old: 2.85  yaw rate when handbrake is pulled
 decel:4.8,           // old: 4.2   handbrake deceleration (m/s^2)
 coastLoss:.08,       // old: .067  speed bleed during slide
 // Audio, particles & visual feedback
 skidThreshold:.15,   // new        rad (~8.6 deg) slip required for skid sound, smoke & marks
 soundFade:.045,      // new        seconds for skid audio fade-out when slide ends
 shoulderWidth:1.2,   // old: 1.2   off-road shoulder threshold
 shakeHz:39,          // old: 39    camera drift shake frequency
 fov:1.6,             // old: 2     extra FOV degrees while drifting
 shake:.028,          // old: .035  camera drift shake amplitude
 lean:.17,            // old: .17   visual drift yaw offset
 pointsPerSecond:8,   // old: 8     drift score rate
 smokeLife:.7,        // old: .8    smoke particle lifetime
 smokeInterval:.075,  // old: .075  smoke emission interval
 // Per-vehicle-class drift multipliers (cars/tractors drift less; bicycle does not drift)
 vehicleScale:{bike:1,car:.55,tractor:.35,bicycle:0}
};
const COLLISION={
 restitution:.25,          // bounce away from wall on impact (0.2-0.3)
 headOnSpeedLoss:.78,      // speed fraction lost on a 90 deg head-on hit
 glanceSpeedLoss:.06,      // speed fraction lost on a near-parallel scrape
 slideFriction:.08,        // tangential speed damping on wall slide
 minBounceSpeed:1.4,       // minimum bounce/slide speed (never zero/freeze)
 bounceLockSeconds:.2,     // brief inward-throttle lock after bounce so gas doesn't re-ram wall
 stuckNudgeSeconds:.8,     // nudge out along shortest way if blocked >= 0.8s
 stuckTeleportSeconds:2.0, // move to nearest free spot if still stuck >= 2.0s
 stuckMoveThreshold:1.1,   // movement rate (m/s) below which pressed drive counts as stuck
 stuckBackwardNudge:1.35,  // metres nudged backward + away on stuck recovery
 iterations:5,             // multi-obstacle resolution passes per substep
 maxStepDistance:.15       // max metres per substep to prevent high-speed tunneling
};
const REPLAY={seconds:10,interval:1/30,slowRate:.55,minFlips:2,orbitRate:.35,distance:5.4,height:2.5,
 highlightSeconds:6,highlightTail:.45,minJumpDistance:4,minDriftPoints:55,promptMs:5000,promptFadeMs:180,promptCooldownMs:20000};
const AUDIO_MIX={
 assetTimeout:6000,
 radio:{youtubeApi:'https://www.youtube.com/iframe_api',youtubeTimeout:9500,minimumPlayer:200,
  synth:{filter:1200,minBpm:40,leadPeak:.42,bassPeak:.55,tail:.08}},

 defaults:{master:.85,engine:.8,effects:.75,radioVolume:.55,engineMode:'synth',bikeMuted:false},
 masterGain:.82,engineGain:.85,effectsGain:.83,radioGain:.48,pausedRadio:.42,
 limiter:{threshold:-14,knee:12,ratio:12,attack:.004,release:.15},
 fps:45,smoothing:.065,release:.14,paramTolerance:.0005,
 gear:{ratios:[3.65,2.46,1.76,1.31,1],up:.87,down:.52,shiftCut:.105,
  idleLoad:.26,throttleRpm:.09,airRpm:.08,resistance:.91,rise:.105,fall:.13,stopKmh:2},
 pulse:{period:.12,length:.36,attack:.025,rumbleHz:51,rumble:.82,noise:.43,
  noiseDecay:19,rumbleDecay:8,envelopeDecay:3,shaperSize:1024,drive:1.6,resonanceQ:1.1},
 engine:{idleGain:.12,loadGain:.48,cutGain:.18,coastGain:.6,brakingGain:.21,
  throttleFilter:1050,rpmFilter:860,exhaustReferenceHz:400,exhaustFilterWeight:.55,harmonicIdle:.28,harmonicLowRev:.55,
  harmonics:[{type:'sawtooth',octave:2,gain:.19},{type:'square',octave:4,gain:.085}],
  brakingFilter:390,brakingSpeed:8,exhaustRevHz:90,coastPopChance:.06,
  backfireMinRev:.32,backfireGap:[.27,.72],shiftPop:.48,coastPop:.66,
  bike:{pulseGain:.78,throttleFilter:460,rpmFilter:480,shiftPop:.08,coastPop:.10,
   pulse:{length:.32,attack:.035,spacing:.39,secondGain:.65,bodyCycles:6,bodyGain:.83,edgeCycles:15,edgeGain:.16}}},
 spatial:{splitPan:.52,panDistance:8,referenceDistance:5,falloff:.095,splitGain:.78},
 noise:{seconds:1.6,windGain:.14,windHz:270,windOpenHz:1150,windSpeed:34,skidGain:.32,skidHz:2260,
  skidQ:2.9,skidSpeed:12,steerSlip:.48,brakeSlip:.62,driftSlip:.85,skidThreshold:.18,
  wetGain:.16,wetHz:4300},
 boost:{airGain:.24,startHz:740,endHz:1860,filterQ:.65,spool:.21},
 samples:{idle:'sounds/engine_idle.wav',mid:'sounds/engine_mid.wav',high:'sounds/engine_high.wav',
  tyres:{start:'skid_start',dry:'skid_loop',wet:'skid_wet',gravel:'skid_gravel',hand:'handbrake',chirp:'skid_chirp'},rate:[.8,1.3],filterHz:[650,5100],maxShots:2,wetThreshold:.18,
  skid:'sounds/skid.wav',horn:'sounds/horn.wav',
  supra:{files:['sounds/supra_idle.wav','sounds/supra_mid.wav','sounds/supra_high.wav'],
   anchors:[0,.40,.77],sampleHz:[118,162,205],revHz:[61,313],pitch:[.5,1.6],gain:1.05},
  bullet:{file:'sounds/bullet_engine.wav',pitch:[.86,2.65],gain:1.15},
  recordedHorn:'sounds/toyota_horn.wav',driftTyre:'sounds/drift_tyre.wav',
  anchors:[.12,.53,.88],pitch:[.63,1.7],engineGain:.62,skidGain:.55,hornGain:.62},
 ambient:{gain:.018,hz:450,barkInterval:17,bellInterval:29,barkEcho:.22},
 duck:{level:.6,hold:.39,attack:.045,fade:.18},
 voices:{
  landing:['sine',114,38,.23,.48,'lowpass'],impact:['noise',510,93,.15,.32,'lowpass'],
  crash:['noise',1900,110,.46,.64,'lowpass'],crunch:['square',93,33,.25,.17,'lowpass'],
  pickup:['sine',730,1180,.14,.18,'lowpass'],bark:['sawtooth',165,69,.13,.035,'lowpass'],
  bell:['sine',870,868,1.7,.035,'lowpass'],whistle:['triangle',2650,2850,.28,.09,'bandpass'],pop:['noise',1400,210,.095,.31,'bandpass'],
  railBump:['sine',145,62,.075,.22,'lowpass']
 },
 horn:{notes:[520,650],shape:'triangle',filter:1800,gain:.28,width:.105,gap:.042,attack:.012,release:.034},
 envelopeFloor:.0001
};
const PHONE_UI={maxShortSide:500,badgeWidth:170,badgeHeight:56,opacity:.82,minOpacity:.35,maxOpacity:1,stoppedSpeed:.5,contextSize:64,
 contextActions:{refuel:['Refuel','⛽'],shop:['Shop','🛍'],enter:['Enter','↪'],exit:['Exit','↩']}};
const TOUCH={buttonSize:56,maxButtonSize:76,steerMin:.5,steerMax:1,deadZone:3,tiltRange:28,
 yawLimit:.48,yawPerPixel:.004,yawReturn:6,hardLandingSpeed:5,lowFuel:15,
 vibration:{crash:[45,30,70],hardLanding:35,coin:18,nitro:30,lowFuel:[20,40,20]}};
const SETTINGS={key:'palwal-settings-v1',tutorialKey:'palwal-tutorial-v1',tiltMin:.3,tiltMax:2.5,
 defaults:{...AUDIO_MIX.defaults,radioStation:'lofi',onlineName:'',tilt:1,invert:false,tiltSteering:false,leftHanded:false,touchSize:TOUCH.buttonSize,touchSensitivity:1,haptics:true,showTouchButtons:true,uiLayout:'auto',phoneMinimap:true,phoneOpacity:PHONE_UI.opacity,quality:null,autoQuality:true,route:null,mapSource:MAP_SOURCE.mode,mapHeading:false,shake:true,replayPrompts:true,notifications:'all',developerTeleport:import.meta.env?.DEV===true,developerGlitchReport:true,language:'en',neon:'',led:BIKE_MODS.defaultLed},
 keys:{KeyW:'Accelerate',KeyS:'Brake / reverse',KeyA:'Steer left',KeyD:'Steer right',Space:'Jump',KeyN:'Nitro',
  KeyB:'Handbrake',KeyH:'Horn',KeyC:'Camera',KeyE:'Walk / roll right',KeyQ:'Roll left',ShiftLeft:'Wheelie',ControlLeft:'Stoppie'},
 reserved:['Escape','F1','F2','F3','F7','Backspace','Equal','NumpadAdd','Minus','NumpadSubtract','KeyP','KeyV','KeyF','KeyR','KeyM','KeyK','KeyT','KeyY','Tab','Enter'],
 alternatives:{ArrowUp:'KeyW',ArrowDown:'KeyS',ArrowLeft:'KeyA',ArrowRight:'KeyD',ShiftRight:'ShiftLeft',ControlRight:'ControlLeft'}};
const TEXT={en:{
 "race_help_1": "{0} gas, {1} brake or reverse, {2}/{3} steer",
 "race_help_2": "{0} + gas wheelie, {1} or {2} + brake stoppie",
 "race_help_3": "{0} jump, {1} handbrake, hold {2} for nitro, {3} horn",
 "race_help_4": "{0} get off / back on the bike (use movement keys to walk)",
 "race_help_5": "In the air: {0}/{1} flip, {2}/{3} roll, {4}/{5} spin",
 "race_help_6": "{0} cameras, P photo, T daylight, V weather, F festival, K radio, R clip, Y replay",
 "race_help_7": "Gamepad: L-stick steer, RT gas, LT brake, A jump, B horn, X nitro, Y camera, R-stick flips/spins, LB/RB rolls, Start pause",
 "race_help_8": "Photo mode: drag to orbit, scroll to zoom, Esc to exit"
},hi:{
 ...{
 "Gamepad connected": "गेमपैड जुड़ा है",
 "P1: disconnected": "खिलाड़ी 1: कनेक्शन नहीं",
 "P2: disconnected": "खिलाड़ी 2: कनेक्शन नहीं",
 "⚑ ROUTE PROGRESS": "⚑ मार्ग की प्रगति",
 "KM/H": "किमी/घं",
 "· BEST": "· सर्वश्रेष्ठ",
 "DEBUG LOG (F2 to hide)": "डीबग लॉग (छिपाने के लिए F2)",
 "No errors logged.": "कोई त्रुटि दर्ज नहीं।",
 "Achievements": "उपलब्धियाँ",
 "UNLOCKED": "अनलॉक",
 "LOCKED": "लॉक",
 "Selected": "चुना गया",
 "Select": "चुनें",
 "Commuter": "कम्यूटर",
 "Sports": "स्पोर्ट्स",
 "Cruiser": "क्रूज़र",
 "Bullet": "बुलेट",
 "Scooter": "स्कूटर",
 "First Flip": "पहली पलटी",
 "Land any front or back flip": "आगे या पीछे की पलटी के बाद सुरक्षित उतरें",
 "Triple Threat": "तीन स्टंट",
 "Land 3+ stunts in a single jump": "एक छलाँग में कम से कम तीन स्टंट करें",
 "Wheelie King": "व्हीली के बादशाह",
 "Hold a continuous wheelie for 5 seconds": "लगातार पाँच सेकंड व्हीली करें",
 "120+ Club": "120+ क्लब",
 "Hit 120 km/h using Nitro": "नाइट्रो से 120 किमी/घं की गति पाएँ",
 "Palwal Express": "पलवल एक्सप्रेस",
 "Finish the lane in under 35s": "35 सेकंड से कम में मार्ग पूरा करें",
 "Moo-ve Aside": "गाय को रास्ते से हटाएँ",
 "Honk a cow out of your lane": "हॉर्न बजाकर गाय को रास्ते से हटाएँ",
 "Coin Collector": "सिक्का संग्राहक",
 "Collect all 11 coins in one run": "एक सवारी में सभी 11 सिक्के लें",
 "Park Visitor": "पार्क की सैर",
 "Ride into the Palwal Stunt Park": "पलवल स्टंट पार्क में जाएँ",
 "Combo Master": "कॉम्बो मास्टर",
 "Bank a 500+ point stunt combo": "500 या अधिक अंकों का स्टंट कॉम्बो पूरा करें",
 "Squad Ride": "साथ में सवारी",
 "Play 2-player mode with two phones": "दो फ़ोन से दो खिलाड़ियों वाला मोड खेलें",
 "Factory Red": "फ़ैक्टरी लाल",
 "Desi Saffron": "देसी केसरिया",
 "Royal Teal": "शाही फ़िरोज़ी",
 "Midnight Black": "आधी रात का काला",
 "Palwal Gold": "पलवल सुनहरा",
 "None": "कोई नहीं",
 "Gold Racing": "सुनहरी रेसिंग पट्टी",
 "Saffron Stripe": "केसरिया पट्टी",
 "Ember Streak": "अंगारा पट्टी",
 "Classic Cream": "क्लासिक क्रीम",
 "Matte Carbon": "मैट कार्बन",
 "Pearl White": "मोती जैसा सफ़ेद",
 "Rally Yellow": "रैली पीला",
 "Stock Pipe": "मूल साइलेंसर",
 "Deep Thump": "गहरी गूँज",
 "Street Screamer": "तेज़ गूँज",
 "Lofi Lane": "लोफ़ाई लेन",
 "Desi Beat": "देसी बीट",
 "Midnight Synth": "मिडनाइट सिंथ",
 "Default": "डिफ़ॉल्ट",
 "More": "और",
 "Evening": "शाम",
 "Stunt Park": "स्टंट पार्क",
 "Park Best": "पार्क में सर्वश्रेष्ठ",
 "PTS": "अंक",
 "CRASH": "दुर्घटना",
 "FRONT FLIP": "आगे की पलटी",
 "BACK FLIP": "पीछे की पलटी",
 "LEFT ROLL": "बायाँ रोल",
 "RIGHT ROLL": "दायाँ रोल",
 "RIGHT SPIN": "दायाँ घुमाव",
 "LEFT SPIN": "बायाँ घुमाव",
 "WHEELIE": "व्हीली",
 "STOPPIE": "स्टॉपी",
 "AIR": "हवा में",
 "Ride": "सवारी",
 "DNF": "पूरा नहीं हुआ",
 "Press {0} to ride": "सवारी के लिए {0} दबाएँ",
 "Walking — press {0} near bike to ride": "पैदल चल रहे हैं। बाइक के पास {0} दबाएँ।",
 "Move closer to your bike to board": "बैठने के लिए बाइक के पास जाएँ",
 "Back on bike": "बाइक पर वापस",
 "Badge: {0}": "बैज: {0}",
 "Unlocked {0}!": "{0} अनलॉक हुआ!",
 "Saved {0}s clip (.webm)": "{0} सेकंड की क्लिप सहेजी गई (.webm)",
 "Race connected! Start riding!": "रेस जुड़ गई। सवारी शुरू करें!",
 "Rematch started!": "दोबारा मुकाबला शुरू!",
 "You opened the game on localhost. Open it using your laptop IP, or use the Netlify link.": "गेम localhost पर खुला है। लैपटॉप के IP या Netlify लिंक से खोलें।",
 "Enter your laptop IP (example 192.168.1.5)": "लैपटॉप का IP डालें (जैसे 192.168.1.5)",
 "Laptop IP address": "लैपटॉप का IP पता",
 "Laptop IP address for race": "रेस के लिए लैपटॉप का IP पता",
 "JOIN CODE": "रूम कोड",
 "Friend room code": "दोस्त का रूम कोड",
 "Both phones connected! Tap Back to ride.": "दोनों फ़ोन जुड़ गए। सवारी के लिए वापस दबाएँ।",
 "{0} connected — waiting for other phone or tap Back.": "{0} जुड़ा है। दूसरे फ़ोन की प्रतीक्षा करें या वापस दबाएँ।",
 "Player 1": "खिलाड़ी 1",
 "Player 2": "खिलाड़ी 2",
 "Connected to {0}!": "{0} से कनेक्शन हो गया!",
 "Connected to friend!": "दोस्त से कनेक्शन हो गया!",
 "Opened via file:// — run an HTTP/HTTPS server so your phone can open controller.html.": "फ़ोन पर controller.html खोलने के लिए गेम HTTP/HTTPS सर्वर से चलाएँ।",
 "Signalling unavailable (offline or PeerJS blocked). Keyboard still works.": "सिग्नलिंग उपलब्ध नहीं है। कीबोर्ड से खेल सकते हैं।",
 "Scan Player 1 / Player 2 QR or enter room code on controller.html.": "खिलाड़ी 1 या 2 का QR स्कैन करें या controller.html में रूम कोड डालें।",
 "Connecting to PeerJS signalling...": "PeerJS सिग्नलिंग से जुड़ रहे हैं…",
 "Enter your laptop IP above": "ऊपर लैपटॉप का IP डालें",
 "QR unavailable": "QR उपलब्ध नहीं है",
 "QR unavailable offline": "ऑफ़लाइन QR उपलब्ध नहीं है",
 "Copied!": "कॉपी हो गया!",
 "Friend disconnected.": "दोस्त का कनेक्शन टूट गया।",
 "Connecting race room...": "रेस रूम से जुड़ रहे हैं…",
 "Offline — PeerJS unavailable.": "ऑफ़लाइन। PeerJS उपलब्ध नहीं है।",
 "Waiting for friend to join {0}...": "{0} में दोस्त के जुड़ने की प्रतीक्षा…",
 "Race signalling error.": "रेस सिग्नलिंग में त्रुटि।",
 "Joining {0}...": "{0} में जुड़ रहे हैं…",
 "Could not join room {0}.": "रूम {0} में नहीं जुड़ सके।",
 "connected": "जुड़ा है",
 "disconnected": "कनेक्शन नहीं",
 "Reconnecting...": "फिर जुड़ रहे हैं…",
 "Cycle camera": "कैमरा बदलें",
 "Mute audio": "आवाज़ बंद करें",
 "Mute bike sound": "बाइक की आवाज़ बंद करें",
 "Bike sound on": "बाइक की आवाज़ चालू",
 "Bike sound off": "बाइक की आवाज़ बंद",
 "Pause or restart ride": "सवारी रोकें या फिर शुरू करें",
 "Pause / Restart (Esc)": "रोकें / फिर शुरू करें (Esc)",
 "Walk movement stick": "पैदल चलने का नियंत्रण",
 "3D bike ride through Palwal Colony": "पलवल कॉलोनी की 3D बाइक सवारी",
 "race_help_1": "{0} गति, {1} ब्रेक या पीछे, {2}/{3} मोड़ें",
 "race_help_2": "व्हीली के लिए {0} + गति, स्टॉपी के लिए {1} या {2} + ब्रेक",
 "race_help_3": "{0} छलाँग, {1} हैंडब्रेक, {2} दबाए रखें नाइट्रो के लिए, {3} हॉर्न",
 "race_help_4": "{0} बाइक से उतरें / बैठें (चलने के लिए दिशा कुंजियाँ)",
 "race_help_5": "हवा में {0}/{1} पलटी, {2}/{3} रोल, {4}/{5} घुमाव",
 "race_help_6": "{0} कैमरा, P फ़ोटो, T दिन का समय, V मौसम, F त्योहार, K रेडियो, R क्लिप, Y रीप्ले",
 "race_help_7": "गेमपैड: बायाँ स्टिक मोड़ें, RT गति, LT ब्रेक, A छलाँग, B हॉर्न, X नाइट्रो, Y कैमरा, दायाँ स्टिक पलटी/घुमाव, LB/RB रोल, Start रोकें",
 "race_help_8": "फ़ोटो मोड: घुमाने के लिए खींचें, ज़ूम के लिए स्क्रॉल, बाहर जाने के लिए Esc"
},
 'Engine volume':'इंजन की आवाज़','Radio volume':'रेडियो की आवाज़','Engine sound':'इंजन ध्वनि','Synth':'सिंथ','Samples':'सैंपल','Now playing':'अब चल रहा है','Radio on':'रेडियो चालू करें','Radio off':'रेडियो बंद करें','Settings':'सेटिंग्स','Route':'मार्ग','Heading-up minimap':'दिशा के अनुसार नक्शा','Checkpoint':'चेकपॉइंट','Finish gate':'फ़िनिश गेट','Auto':'स्वचालित','Share':'साझा करें','Score card':'स्कोर कार्ड','Time':'समय','Best time':'सर्वश्रेष्ठ समय','Trick score':'स्टंट स्कोर','Could not create score card':'स्कोर कार्ड नहीं बन सका','Neon underglow':'नीचे की निऑन रोशनी','LED headlight':'एलईडी हेडलाइट','Warm white':'गर्म सफ़ेद','Ice white':'चमकीला सफ़ेद','Cyan':'आसमानी','Violet':'बैंगनी','Pink':'गुलाबी','Lime':'हरा','Blue':'नीला','Amber':'पीला','Off':'बंद','Master volume':'मुख्य आवाज़','Music volume':'संगीत की आवाज़','Effects volume':'ध्वनि प्रभाव','Tilt sensitivity':'झुकाव संवेदनशीलता','Invert tilt':'झुकाव उलटें','Quality':'गुणवत्ता','Camera shake':'कैमरा कंपन','Language':'भाषा','Reset to default':'डिफ़ॉल्ट कुंजियाँ','Replay tutorial':'ट्यूटोरियल फिर चलाएँ','Back':'वापस','Skip':'छोड़ें','Loading textures…':'टेक्सचर लोड हो रहे हैं…','Tutorial':'ट्यूटोरियल','Helmet cam':'हेलमेट कैमरा','Chase':'पीछे से','Close':'पास से','Side':'बगल से','Drift':'ड्रिफ़्ट','Press Y to watch replay':'रीप्ले देखने के लिए Y दबाएँ','Instant replay':'तुरंत रीप्ले','Save replay clip':'रीप्ले क्लिप सहेजें','Exit replay':'रीप्ले से बाहर','Low':'कम','Medium':'मध्यम','High':'उच्च',
 'Accelerate':'गति बढ़ाएँ','Brake / reverse':'ब्रेक / पीछे','Steer left':'बाएँ मोड़ें','Steer right':'दाएँ मोड़ें','Jump':'छलाँग','Nitro':'नाइट्रो','Handbrake':'हैंडब्रेक','Horn':'हॉर्न','Camera':'कैमरा','Walk / roll right':'पैदल / दायाँ रोल','Roll left':'बायाँ रोल','Wheelie':'व्हीली','Stoppie':'स्टॉपी','Press a key…':'कोई कुंजी दबाएँ…','That key is already in use':'यह कुंजी पहले से इस्तेमाल हो रही है',
 'Ride forward':'आगे चलें','Steer left or right':'बाएँ या दाएँ मुड़ें','Jump into the air':'छलाँग लगाएँ','Try a flip in the air':'हवा में पलटी आज़माएँ','Use nitro':'नाइट्रो चलाएँ','Sound the horn':'हॉर्न बजाएँ','Tutorial complete':'ट्यूटोरियल पूरा',
 'Palwal Street Ride':'पलवल स्ट्रीट राइड','PALWAL STREET RIDE':'पलवल स्ट्रीट राइड','PALWAL':'पलवल','STREET RIDE':'स्ट्रीट राइड','ROUTE PROGRESS':'मार्ग की प्रगति','PALWAL COLONY':'पलवल कॉलोनी','Start ride':'सवारी शुरू करें','Ride again':'फिर सवारी करें','Ride paused':'सवारी रुकी है','Resume ride':'सवारी जारी रखें','Resume':'जारी रखें','Restart ride':'सवारी फिर शुरू करें','Pause / Restart':'रोकें / फिर शुरू करें','Rider name':'सवार का नाम','Bike colour':'बाइक का रंग','Helmet':'हेलमेट','Shirt':'कमीज़','Bike':'बाइक','View':'दृश्य','Photo':'फ़ोटो','Exit photo':'फ़ोटो से बाहर','Sound on':'आवाज़ चालू','Muted':'आवाज़ बंद','Day':'दिन','Dusk':'साँझ','Night':'रात','Radio':'रेडियो','Clear':'साफ़','Rain':'बारिश','Fog':'कोहरा','Festival':'त्योहार','Diwali':'दिवाली','Holi':'होली','Republic Day':'गणतंत्र दिवस','Clip (R)':'क्लिप (R)','Gas':'गति','Brake':'ब्रेक','Steer':'मोड़ें','Walk':'पैदल','Weather':'मौसम','Clip':'क्लिप','Flip':'पलटी','NITRO':'नाइट्रो','BEST':'सर्वश्रेष्ठ','Best':'सर्वश्रेष्ठ','Coins':'सिक्के','Careful!':'सावधान!','Turn back':'वापस मुड़ें','Unstuck!':'बाहर निकला!','Race':'रेस','End Race':'रेस बंद','Free roam':'फ्री रोम','Continue free roam':'फ्री रोम जारी रखें','Hidden Gold':'छिपा सोना','Find the hidden gold coin':'छिपा सोने का सिक्का खोजें','Hidden Gold unlocked in Garage':'गैरेज में छिपा सोना अनलॉक हुआ','Hidden Gold badge unlocked':'छिपे सोने का बैज अनलॉक हुआ','Garage':'गैरेज','Badges':'बैज','GARAGE & SHOP':'गैरेज और दुकान','ACHIEVEMENTS':'उपलब्धियाँ','Connect Phone':'फ़ोन जोड़ें','Race a Friend':'दोस्त से रेस','Rematch':'फिर मुकाबला','Bikes':'बाइकें','Colours':'रंग','Stickers':'स्टिकर','Helmets':'हेलमेट','Exhausts':'साइलेंसर','Equipped':'लगा हुआ','Equip':'लगाएँ','Unlocked':'अनलॉक','Locked':'लॉक','Join':'जुड़ें','ROOM CODE':'रूम कोड','HOST ROOM CODE':'होस्ट रूम कोड','PLAYER 1':'खिलाड़ी 1','PLAYER 2':'खिलाड़ी 2','Copy P1':'खिलाड़ी 1 का लिंक कॉपी करें','Copy P2':'खिलाड़ी 2 का लिंक कॉपी करें','Copy Race Link':'रेस लिंक कॉपी करें','Loading QR...':'QR लोड हो रहा है…','Waiting for connection...':'कनेक्शन की प्रतीक्षा…',"Share link or enter a friend's code.":'लिंक साझा करें या दोस्त का कोड डालें।','Controls':'नियंत्रण','Ride time':'सवारी का समय','wins!':'जीत गए!','reached the end':'अंत तक पहुँचे','Clip recording unsupported in this browser':'इस ब्राउज़र में क्लिप रिकॉर्डिंग उपलब्ध नहीं है','Start riding first to record a clip':'क्लिप रिकॉर्ड करने के लिए पहले सवारी शुरू करें','Clip buffer empty — try again in a second':'क्लिप खाली है, एक सेकंड बाद फिर कोशिश करें','Could not finalize clip':'क्लिप पूरी नहीं हो सकी'
}};
function settingsLoad(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
function settingsSave(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
// Clean up old saved checkpoint/split data from localStorage on load.
try{
 for(let i=localStorage.length-1;i>=0;i--){
  const k=localStorage.key(i);
  if(k&&(k.startsWith('palwal-lane-650-v1')||k.includes(':split')))localStorage.removeItem(k);
 }
}catch{}
const savedSettings=FEATURES.settings?settingsLoad(SETTINGS.key,{}):{};
const settings={...SETTINGS.defaults,keys:{...savedSettings.keys}};
for(const key of Object.keys(SETTINGS.defaults)){
 if(Object.prototype.hasOwnProperty.call(savedSettings,key))settings[key]=savedSettings[key];
}
if(savedSettings.radioVolume==null&&Number.isFinite(savedSettings.music))settings.radioVolume=savedSettings.music;
const hasRetiredSettings=Object.keys(savedSettings).some(key=>!Object.prototype.hasOwnProperty.call(settings,key));
for(const key of ['master','engine','effects','radioVolume'])
 if(!Number.isFinite(settings[key])||settings[key]<0||settings[key]>1)settings[key]=AUDIO_MIX.defaults[key];
if(settings.engineMode!=='samples'||!FEATURES.engineSamples)settings.engineMode='synth';
if(!['en','hi'].includes(settings.language))settings.language='en';
if(!['all','important','off'].includes(settings.notifications))settings.notifications='all';
if(!['Phone','Low','Medium','High'].includes(settings.quality))settings.quality=null;
if(hasRetiredSettings)settingsSave(SETTINGS.key,settings);
function tr(key,a,b,c,d,e,f){
 const text=(FEATURES.language&&settings.language==='hi'?TEXT.hi[key]:TEXT.en[key])||TEXT.en[key]||key;
 if(a===undefined)return text;
 const values=[a,b,c,d,e,f];
 return text.replace(/\{(\d+)\}/g,(_,index)=>values[index]);
}
const STATIONS=[
 {id:'lofi',name:'Lofi Radio',type:'synth',tracks:[
  {title:'Lofi Lane',bpm:78,notes:[220,261.6,329.6,293.7,261.6,220,196,246.9],bass:[110,110,87.3,98],wave:'triangle'},
  {title:'Desi Beat',bpm:108,notes:[293.7,349.2,392,440,392,349.2,329.6,293.7],bass:[146.8,146.8,110,146.8],wave:'sawtooth'},
  {title:'Midnight Synth',bpm:94,notes:[196,246.9,293.7,392,329.6,293.7,246.9,220],bass:[98,98,82.4,110],wave:'sine'}
 ]},
 // Local entries use your own filenames. Example shape: {title: YOUR_TITLE, file: 'music/' + YOUR_FILENAME}
 {id:'local',name:'Local Music',type:'local',tracks:[{title:'Big Plans',file:'music/Big Plans.mp3'},{title:'Zigane',file:'music/Zigane.mp3'}]},
 // Use the ID after v= for videos or after list= for playlists. Example shapes:
 // {videoId: YOUR_VIDEO_ID, title: YOUR_TITLE} or {playlistId: YOUR_PLAYLIST_ID, title: YOUR_TITLE}
 {id:'youtube',name:'YouTube',type:'youtube',tracks:[{videoId:'_ijaEtNzZgw'}]}
];
const GAMEPAD={deadZone:.16,triggerThreshold:.18};
const STUNT_PARK={
 storageKey:'palwal-park-combo-v1',
 minX:LANE_HALF,maxX:46,minZ:12,maxZ:58,
 ramps:[
  {x:14,z:22,width:3.6,length:2.5,angle:22,direction:1},
  {x:22,z:24,width:4.2,length:3.2,angle:30,direction:1},
  {x:31,z:25,width:4.8,length:3.9,angle:36,direction:1},
  {x:18,z:42,width:3.5,length:2.1,angle:40,direction:-1},
  {x:30,z:46,width:5.4,length:4.0,angle:48,direction:1,quarter:true}
 ]
};
const ACHIEVEMENTS={
 storageKey:'palwal-achievements-v1',
 speedrunSeconds:35,
 list:[
  {id:'first_flip',title:'First Flip',desc:'Land any front or back flip'},
  {id:'triple_flip',title:'Triple Threat',desc:'Land 3+ stunts in a single jump'},
  {id:'wheelie_5s',title:'Wheelie King',desc:'Hold a continuous wheelie for 5 seconds'},
  {id:'speed_120',title:'120+ Club',desc:'Hit 120 km/h using Nitro'},
  {id:'fast_lane',title:'Palwal Express',desc:'Finish the lane in under 35s'},
  {id:'cow_horn',title:'Moo-ve Aside',desc:'Honk a cow out of your lane'},
  {id:'coin_sweep',title:'Coin Collector',desc:'Collect all 11 coins in one run'},
  {id:'stunt_park',title:'Park Visitor',desc:'Ride into the Palwal Stunt Park'},
  {id:'combo_500',title:'Combo Master',desc:'Bank a 500+ point stunt combo'},
  {id:'two_player',title:'Squad Ride',desc:'Play 2-player mode with two phones'}
 ]
};
const SHOP={
 storageKey:'palwal-garage-v1',
 colours:[
  {id:'col_red',name:'Factory Red',price:0,value:'#ae4031'},
  {id:'col_saffron',name:'Desi Saffron',price:4,value:'#e07a1f'},
  {id:'col_royal',name:'Royal Teal',price:6,value:'#1f7a8c'},
  {id:'col_midnight',name:'Midnight Black',price:8,value:'#2a2f33'},
  {id:'col_gold',name:'Palwal Gold',price:12,value:'#d4a22c'}
 ],
 stickers:[
  {id:'stk_none',name:'None',price:0,color:null},
  {id:'stk_stripe',name:'Gold Racing',price:5,color:'#ffd479'},
  {id:'stk_tricolour',name:'Saffron Stripe',price:7,color:'#ff9933'},
  {id:'stk_ember',name:'Ember Streak',price:9,color:'#ff4d3b'}
 ],
 helmets:[
  {id:'hlm_cream',name:'Classic Cream',price:0,helmet:'#ede3c7',visor:'#9c5c39'},
  {id:'hlm_carbon',name:'Matte Carbon',price:5,helmet:'#2e3438',visor:'#ff8a3d'},
  {id:'hlm_pearl',name:'Pearl White',price:7,helmet:'#f5f7f8',visor:'#49a6d8'},
  {id:'hlm_rally',name:'Rally Yellow',price:10,helmet:'#e6bd3b',visor:'#28312c'}
 ],
 exhausts:[
  {id:'exh_stock',name:'Stock Pipe',price:0,filterHz:400,harmonicScale:1},
  {id:'exh_thump',name:'Deep Thump',price:6,filterHz:280,harmonicScale:1.35},
  {id:'exh_sport',name:'Street Screamer',price:9,filterHz:640,harmonicScale:.72}
 ]
};
if(FEATURES.easterEggs&&FEATURES.garage)SHOP.stickers.push(EASTER_EGGS.item);
if(FEATURES.easterEggs&&!FEATURES.garage)ACHIEVEMENTS.list.push(EASTER_EGGS.badge);
const QUALITY={
 preset:'High',phonePreset:'Phone',
 presets:{
  Phone:{renderScale:.8,particleScale:.45,shadows:false,particles:true,rainCount:32,splashCount:6,trafficScale:.45,festivalScale:.4,laneLifeScale:.38,residentScale:.45},
  Low:{shadows:false,particles:false,rainCount:36,splashCount:8,trafficScale:.5,festivalScale:.4,laneLifeScale:.4},
  Medium:{shadows:true,particles:true,rainCount:85,splashCount:14,trafficScale:.75,festivalScale:.7,laneLifeScale:.7},
  High:{shadows:true,particles:true,rainCount:150,splashCount:22,trafficScale:1,festivalScale:1,laneLifeScale:1}
 }
};
const PHONE_CONTROLLER={
 splitTabletWidth:900,
 enabled:true,
 steerSensitivity:1,
 deadZone:.06,
 tiltDeadZoneDeg:5,
 tiltMaxDeg:30,
 sendRate:30,
 telemetryRate:5,
 p2Color:'#2b88d8',
 bikeCollisionRadius:.65,
 bikeBumpSlow:.85,
 laneOffsets:[-1.5,1.5],
 roomPrefix:'palwal-ride-',
 peerOptions:{debug:1}
};
const HORN={cooldown:.5,alertRadius:10,dodgeSpeed:4.2};
const TRAFFIC={
 spawnRange:80,contactHeight:1.45,slowFactor:.44,noticeSeconds:1.2,cooldown:1.8,minZ:8,maxZ:618,
 types:{
  auto:{count:2,speed:5.2,laneX:1.25,width:1.28,length:2.35,dir:1},
  scooter:{count:2,speed:6.8,laneX:-1.35,width:.7,length:1.75,dir:1},
  milkman:{count:1,speed:3.3,laneX:1.72,width:.74,length:1.7,dir:1},
  cart:{count:1,speed:1.55,laneX:-1.78,width:1.05,length:1.95,dir:1},
  cow:{count:2,speed:0,laneX:.38,width:.76,length:1.7,dodgeOffset:1.85,dodgeSeconds:4.5}
 }
};
const WALK={speed:5/3.6,turnSpeed:2.8,boardDistance:2.6,exitDistance:1.2,exitStep:.4,exitLimit:6,clearance:.35,
 camBack:3.5,camHeight:1.8,camMin:1.8,camBlend:.4,swingSpeed:8.5,swingAmp:.55};
const WEATHER={
 modes:['Clear','Rain','Fog'],transition:1.3,
 rain:{speed:18,areaX:14,areaZ:28,topY:13,gripScale:.48,brakeScale:.52,slideFactor:.42,soundGain:.08,soundHz:1050,
  sky:[0x4f616e,0x738491,0x7c8a94,0xa2b3bf,.42,.58],roadTint:0x959ea3,roadShininess:75,roadSpecular:0x7b98a8},
 fog:{density:.042,sky:[0xa3b3bf,0xc6d2db,0xc9d5dc,0xd0dce3,.55,.74]}
};
const RACE={sendRate:20,prefix:'palwal-race-',interpRate:14,defaultOpponentColor:'#3a9ad9',
 start:[0,-16],finish:[0,634],finishRadius:9,countdownSeconds:3,
 aiAccel:7.2,aiMaxSpeed:25.5,aiName:'Rival',aiColor:'#3a9ad9',storageKey:'palwal-race-best-v1',
 waypoints:[[0,-16],[0,230],[0,460],[0,634]]};
const ONLINE_ROAM={
 maxNameLength:16,roomIdLength:24,positionMargin:50,minY:-10,maxY:120,minSpeed:-50,maxSpeed:120,
 maxPlayers:4,prefix:'palwal-roam-',sendRate:20,bufferMs:100,extrapolateMs:120,poseHistory:12,staleMs:2000,
 timeoutMs:20000,reconnectTimeoutMs:40000,heartbeatMs:2000,silenceMs:10000,retryMs:1500,iceFetchMs:5000,
 iceRefreshLeadMs:60000,iceRetryMs:30000,errorLimit:10,rejectionDelayMs:150,
 collisionRadius:1.25,collisionHeight:1.1,collisionDrag:5,collisionMinSpeed:.8,teleportDistance:20,
 codeLength:6,codeAlphabet:'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
 iceEndpoint:'/.netlify/functions/ice',
 stunServers:[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302','stun:stun.cloudflare.com:3478']}],
 maxMessageBytes:1024,emoteSeconds:3.2,chatSeconds:4,tagColors:['#ff9f43','#5cc4ff','#7ae582'],
 emotes:[
  {id:'wave',key:'1',icon:'👋',label:'Wave'},
  {id:'thumbs',key:'2',icon:'👍',label:'Thumbs up'},
  {id:'follow',key:'3',icon:'➡️',label:'Follow me'},
  {id:'horn',key:'4',icon:'📣',label:'Horn pattern'}
 ],
 phrases:[
  {key:'5',text:'Nice jump!'},
  {key:'6',text:'Follow me!'},
  {key:'7',text:'Wait up!'},
  {key:'8',text:'Race?'},
  {key:'9',text:'See you at the Mandir!'}
 ],
 allowedTypes:['hello','welcome','state','emote','chat','leave','roomFull','updateNeeded','hostLeft','ping','pong','latency']
};
const ECONOMY={
 lowFuelPct:15,fuelPerCoin:10,freeRefill:20,refuelRate:25,stopKmh:1,limpKmh:8,limpAccel:2.1,sputterGain:.16,
 delivery:{cost:5,seconds:20,fuel:25},markerRange:80,markerHeight:7.2,bayRadius:3.2,
 pumps:[
  {id:'pump1',name:'Start Gate Petrol',x:21,z:9,bayX:16,bayZ:9,free:true},
  {id:'pump2',name:'Palwal Park Petrol',x:-72,z:118,bayX:-72,bayZ:123},
  {id:'pump3',name:'Workshop Petrol',x:442,z:425,bayX:437,bayZ:425}
 ],
 drainPerSecBase:.22,drainPerSpeed:.035,nitroDrainMul:1.45,
 shopTriggerRadius:6.8,
 stations:[
  {id:'repair1',kind:'repair',name:'Verma Paint & Repair',x:10.5,z:88,color:'#5cc4ff'},
  {id:'clothes1',kind:'clothes',name:'Bazaar Helmet & Jackets',x:-10.5,z:312,color:'#7ae582'}
 ],
 clothing:[
  {id:'cl_kurta',name:'Saffron Kurta',slot:'shirt',value:'#e68a2e',price:5},
  {id:'cl_indigo',name:'Denim Jacket',slot:'shirt',value:'#2f5b88',price:6},
  {id:'cl_emerald',name:'Cricket Jersey',slot:'shirt',value:'#2e8b57',price:8},
  {id:'hm_racing',name:'Racing Cream Helmet',slot:'helmet',value:'#f5f1e6',price:6},
  {id:'hm_gold',name:'Desi Gold Helmet',slot:'helmet',value:'#e3b63a',price:10}
 ]
};
const ACTIVITIES={
 triggerRadius:7.2,
 delivery:{id:'delivery',label:'Food Delivery',x:-6.5,z:46,color:'#ff9f43',seconds:55,reward:25,pickupRadius:5.2,
  stops:[{x:8.5,z:112},{x:-7.5,z:244},{x:8.5,z:312}],dropoff:{x:8.5,z:480}},
 driftZone:{id:'driftZone',label:'Drift Zone',x:64,z:226,color:'#d579ff',seconds:25,radius:36,reward:20,minPoints:120},
 longJump:{id:'longJump',label:'Long-Jump Contest',x:0,z:188,color:'#5cc4ff',seconds:30,targetDist:22,reward:20},
 wheelieChallenge:{id:'wheelieChallenge',label:'Wheelie Challenge',x:0,z:435,color:'#7ae582',seconds:22,targetDist:35,reward:15}
};
const LIVING_WORLD={
 powerCut:{blockLength:135,blockCount:5,cycleSeconds:18,dimFactor:.12},
 dogs:{alertRadius:9.5,chaseSpeed:5.8,maxChaseDist:18,barkCooldown:2.4,restSeconds:4},
 vendors:{stopEveryDist:48,stopSeconds:3.2,bellRadius:20},
 schoolZone:{minZ:372,maxZ:432,legacyHalfWidth:32,districtHalfWidth:44,districtHalfLength:60,limitKmh:30,warnKmh:35,dangerKmh:45,whistleCooldown:8}
};
const CLIP={maxSeconds:20,fps:30,sliceMs:1000,videoBitsPerSecond:2400000,audioBitsPerSecond:128000};
const FESTIVAL={
 modes:['Off','Diwali','Holi','Republic Day'],
 diwaliColors:['#ffbe4d','#ff6e40','#ffd966','#ff4f79'],
 holiColors:['#ff3b8d','#24d18a','#ffd02f','#3b9eff','#b34dff'],
 republicColors:['#ff9933','#ffffff','#138808']
};
const CAMERA={chaseBack:4.1,chaseLookHeight:0,chaseClearHeight:2.1,chaseFov:74,closeBack:2.75,sideOffset:1.95,sideBack:2.35,lookAhead:3.2,edgeMargin:.28,
 orbitRadius:4.5,orbitElevation:.38,orbitDrag:.009,orbitZoom:.0015,orbitMin:1.5,orbitMax:15,orbitLow:.08,orbitHigh:1.4,
 slowSeconds:.5,slowScale:.5};
const FX={maxDust:18,maxSkids:28,dustInterval:.09,dustLife:.65,dustMinKmh:25,
 skidInterval:.055,skidLife:4.5,skidMinKmh:16,drift:.6};
const PERFORMANCE={pixelRatio:1.7,phonePixelRatio:1.5,actorDistance:100,mapHz:10,statsSeconds:1,
 phoneFps:60,fallbackFps:30,measurementSeconds:3,downFps:40,upFps:58,recoverySeconds:10,
 minRenderScale:.55,scaleStep:.18,npcScale:.5,lowBattery:.2};
const PERSONAL={name:'Gitu',bike:'#ae4031',helmet:'#ede3c7',shirt:'#b87536',
 signs:[{text:"GITU'S HOUSE",x:-(LANE_HALF+.14),y:2.75,z:2.6,angle:90,width:2.35},
 {text:'PALWAL COLONY',x:0,y:4.4,z:-10,angle:180,width:4.8,arch:true},
 {text:'MANDIR',x:LANE_HALF+.15,y:2.65,z:177,angle:-90,width:1.8},{text:'KIRANA SHOP',x:-(LANE_HALF+.14),y:2.7,z:308,angle:90,width:2.1}]};
// Convert the existing light levels to the current Three.js intensity units.
const WEBGL_LIGHTING={ambientScale:Math.PI,directionalScale:Math.PI*1.6,headlightScale:Math.PI*8,neonScale:Math.PI,headlightDecay:1,neonDecay:2};
const LIGHTING={transition:1.2,headlightPower:2.8,headlightRange:32,headlightAngle:.47,headlightAim:12,lampHeight:5.8,
 // upper sky, horizon, fog, sunlight, sun strength, ambient strength, night lighting
 presets:[[0x9cbedb,0xd1dfe7,0xe6d7bd,0xffebcb,.94,.93,0],
 [0xaf8394,0xffc29a,0xd5a28d,0xffa86f,.69,.77,.18],
 [0x111b34,0x2b3952,0x283449,0xa9c9f5,.16,.34,1]]};
// Forward speed limits in km/h. The simulation uses metres and seconds.
const SPEED_CONFIG={
 MAX_SPEED:100, ACCELERATION:5.05, // m/s^2: 0-100 in about 5.5 seconds
 NITRO_SPEED:140, NITRO_ACCELERATION:12, // boosted limit and acceleration in m/s^2
 NITRO_SECONDS:5, REFILL_SECONDS:15, // full tank duration and full recharge time
 BOOST_COAST_DOWN:6, // m/s^2 lost above the normal limit after boost
 STEER_AT_SPEED:.23, // fraction of low-speed steering authority at 100 km/h
 FOV_BASE:59, FOV_BOOST:7, // vertical degrees at rest and extra degrees at full boost
 CAMERA_PULLBACK:1.4, CAMERA_RESPONSE_BOOST:5, // extra metres and tracking response at full boost
 MAX_STEP_DISTANCE:COLLISION.maxStepDistance // maximum metres travelled between collision checks
};
// Stunt tuning. Distances are metres, time is seconds and angles here are degrees.
const STUNT_CONFIG={
 gravity:9.81, jumpForce:3.65, minRampSpeed:3, // vertical hop speed and minimum forward ramp speed (m/s)
 rotationSpeed:360, landingTolerance:35, minBalanceKmh:15,
 wheelieAngle:35, stoppieAngle:25, balanceResponse:9, settleAngle:1,
 balancePointsPerSecond:30, rotationPoints:100, crashSeconds:1, tumbleSpeed:260,
 cameraBack:1.25, cameraUp:.85, shakeSize:.065, shakeSeconds:.22, shakeHz:18,
 messageSeconds:1.6
};
// Bike multipliers apply to the speed and stunt settings above.
const BIKES={
 Commuter:{speed:1,acceleration:1,steering:1,stunts:1,drift:1,vehicleClass:'bike',tankWidth:1,seatLength:1,sound:{idle:1380,redline:8200,filter:620,resonance:190,body:1.02,harmonics:.84},trim:[]},
 Sports:{speed:1.16,acceleration:1.22,steering:1.14,stunts:.96,drift:1.1,vehicleClass:'bike',tankWidth:1.3,seatLength:.85,sound:{idle:1740,redline:11600,filter:930,resonance:320,body:.82,harmonics:1.28},
  trim:[['paint',0,1.14,-.75,.56,.32,.34,-.28],['#526a70',0,1.4,-.73,.46,.32,.055,-.49]]},
 Cruiser:{speed:.84,acceleration:.89,steering:.78,stunts:1.22,drift:.75,vehicleClass:'bike',tankWidth:1.12,seatLength:1.32,sound:{idle:970,redline:6100,filter:400,resonance:133,body:1.24,harmonics:.65},
  trim:[['#554538',-.42,.82,.71,.23,.38,.55,0],['#554538',.42,.82,.71,.23,.38,.55,0],
   ['#c2c2b6',0,1.42,-.61,1.02,.055,.07,0]]},
 Bullet:{speed:.96,acceleration:.92,steering:.82,stunts:1.08,drift:.8,vehicleClass:'bike',tankWidth:1.22,seatLength:1.24,sound:{idle:875,redline:5500,filter:325,resonance:108,body:1.38,harmonics:.49},
  trim:[['#d9dfd6',0,1.15,-.84,.3,.26,.16,0],['#c6ccc4',-.32,.48,.67,.17,.96,.17,Math.PI/2],
   ['#242926',0,1.02,-.62,.86,.06,.06,0],['#cfd3cc',0,.72,-.68,.78,.28,.06,0]]},
 Scooter:{speed:.78,acceleration:.95,steering:1.28,stunts:1.24,drift:.85,vehicleClass:'bike',tankWidth:.74,seatLength:1.15,sound:{idle:1830,redline:9100,filter:815,resonance:260,body:.71,harmonics:1.02},
  trim:[['paint',0,.95,-.52,.58,.68,.24,-.16],['paint',0,.56,.12,.56,.12,.92,0],
   ['#262c29',0,.62,.16,.48,.05,.72,0],['#e8e2ce',0,1.35,-.62,.28,.16,.14,0]]}
};
const LIFE={max:7,contact:.78,contactHeight:1.4,kidBounce:.22,walkSwing:.32,dogCrossingSpeed:2.5,slowFactor:.54,cooldown:1.8,notice:1.1,
 // kind, x, z, walking excursion in metres, cycle time in seconds
 actors:[['walker',LANE_HALF-.64,20,3,12],['kid',-(LANE_HALF-.68),77,1.8,4],['kid',-(LANE_HALF-.84),81,1.3,3.2],
 ['cycle',LANE_HALF-.95,141,16,16],['dog',0,201,LANE_HALF-.45,14],['walker',-(LANE_HALF-.7),359,5,14],['cycle',LANE_HALF-.8,522,11,15]]};
const EXTRAS={storageKey:'palwal-lane-650-v1',sampleSeconds:.12,maxSamples:12000,ghostOpacity:.32,pickupRadius:.95,coinHeight:.95,coinBob:.1,coinSpin:2.6,
 coins:[[0,9],[2.4,47],[-2.1,104],[2.6,158],[0,216],[-2.4,271],[2.5,338],[0,395],[-2.5,469],[2.3,548],[0,620]],
 extraCoins:[[-105,125],[-100,138],[150,465],[-85,380],[90,150],[195,300],[348,20],[-315,235]]};
const VEHICLES={
 switchDistance:4.2,
 enterDuration:.45,
 // Pelvis anchors in vehicle-local metres. Negative Z points forward.
 SEAT:{
  motorcycle:{x:0,y:1.23,z:.36,scale:1,pose:'bike'},
  scooter:{x:0,y:1.01,z:.26,scale:.8,pose:'upright'},
  auto:{x:0,y:.82,z:-.22,scale:.52,pose:'seated',enclosed:true},
  car:{x:.30,y:.63,z:.18,scale:.49,pose:'seated',enclosed:true},
  tractor:{x:0,y:1.35,z:.70,scale:.76,pose:'seated'},
  bicycle:{x:0,y:1.11,z:.24,scale:.64,pose:'upright'}
 },
 seatDebug:{step:.01,markerSize:.14,color:'#ff58dd'},
 types:{
  motorcycle:{id:'motorcycle',label:'Motorcycle',vehicleClass:'bike',fuelScale:.25,width:.78,length:1.95,halfW:.39,halfD:.98,colRad:.40,wheelRadius:.415,speed:1,accel:1,grip:1,turnRate:1,stunts:1,drift:1,canWheelie:true,canBunnyHop:false,canFlip:true,bunnyHopForce:3.65,sound:null},
  scooter:{id:'scooter',label:'Scooter',vehicleClass:'bike',fuelScale:.25,width:.72,length:1.78,halfW:.36,halfD:.89,colRad:.38,wheelRadius:.28,speed:.82,accel:.96,grip:1.05,turnRate:1.25,stunts:1.15,drift:.85,canWheelie:true,canBunnyHop:false,canFlip:true,bunnyHopForce:3.4,sound:{idle:1830,redline:9100,filter:815,resonance:260,body:.71,harmonics:1.02}},
  auto:{id:'auto',label:'Auto-Rickshaw',vehicleClass:'car',width:1.24,length:2.35,halfW:.62,halfD:1.18,colRad:.52,wheelRadius:.28,speed:.72,accel:.86,grip:.92,turnRate:1.18,stunts:.55,drift:.65,canWheelie:false,canBunnyHop:false,canFlip:false,bunnyHopForce:2.4,sound:{idle:1120,redline:6800,filter:480,resonance:155,body:1.15,harmonics:.9}},
  car:{id:'car',label:'Small Car',vehicleClass:'car',width:1.68,length:3.65,halfW:.84,halfD:1.82,colRad:.68,wheelRadius:.34,speed:1.12,accel:.95,grip:1.1,turnRate:.84,stunts:.35,drift:.55,canWheelie:false,canBunnyHop:false,canFlip:false,bunnyHopForce:2.1,sound:{idle:900,redline:6400,filter:380,resonance:130,body:1.25,harmonics:.7}},
  tractor:{id:'tractor',label:'Tractor',vehicleClass:'tractor',width:1.76,length:3.35,halfW:.88,halfD:1.68,colRad:.72,wheelRadius:.56,speed:.56,accel:.82,grip:1.18,turnRate:.76,stunts:.25,drift:.35,canWheelie:false,canBunnyHop:false,canFlip:false,bunnyHopForce:1.8,sound:{idle:620,redline:3600,filter:240,resonance:85,body:1.65,harmonics:.48}},
  bicycle:{id:'bicycle',label:'Bicycle',vehicleClass:'bicycle',width:.56,length:1.68,halfW:.28,halfD:.84,colRad:.34,wheelRadius:.33,speed:.38,accel:1.1,grip:1.2,turnRate:1.35,stunts:1.3,drift:0,canWheelie:true,canBunnyHop:true,canFlip:true,bunnyHopForce:4.6,sound:{idle:220,redline:480,filter:260,resonance:90,body:.25,harmonics:.2}}
 },
 spawns:[
  ['scooter',-3.8,14,Math.PI,'#4a8da8'],
  ['bicycle',3.9,24,0,'#3a8c76'],
  ['auto',4.1,68,Math.PI,'#2f6f44'],
  ['car',-3.6,148,Math.PI,'#c4583f'],
  ['tractor',138,452,Math.PI/2,'#3d7c3f'],
  ['car',272,222,-Math.PI/2,'#3b6ea5'],
  ['auto',-202,344,Math.PI/2,'#2f6f44'],
  ['scooter',340,26,Math.PI/2,'#d4862e'],
  ['tractor',424,382,Math.PI,'#b34b34'],
  ['bicycle',-96,122,0,'#b55442']
 ]
};
const PALWAL_PARK={x:-105,z:125,w:54,d:46,pathWidth:3.4,grassY:.025,pathY:.045,crossPathY:.052,layerDepth:.008,
 snapWarning:.05,near:.3,shadowSpan:28,shadowFar:115,shadowBias:-.00022,shadowNormalBias:.045,
 rampZ:109,rampFlank:2,rampRunout:3.8,rampPitchProbe:.35,boardWidth:.24,boardTints:[0xffffff,0xe8dbc8,0xf3e9dc]};
const JUMPS=[
 {id:'jump_main_north',name:'Main Road Kicker',start:[-1.6,58],radius:4.5,landing:[-1.6,71],landRadius:8,minDist:8},
 {id:'jump_east_market',name:'Market Overpass Leap',start:[1.8,246],radius:4.5,landing:[1.8,261],landRadius:8,minDist:9},
 {id:'jump_main_south',name:'South Canal Flight',start:[-.4,502],radius:4.5,landing:[-.4,518],landRadius:8.5,minDist:10},
 {id:'jump_balcony_lane',name:'Balcony Alley Boost',start:[63,178],radius:4.5,landing:[74,195],landRadius:8,minDist:9},
 {id:'jump_west_diagonal',name:'West Diagonal Launch',start:[-136,308],radius:4.5,landing:[-152,318],landRadius:8.5,minDist:10},
 {id:'jump_workshop_south',name:'Workshop Yard Hopper',start:[431,458],radius:4.5,landing:[431,474],landRadius:8.5,minDist:9},
 {id:'jump_park_gap',name:'Palwal Park Ridge',start:[-115,FEATURES.parkTerrainFixes?PALWAL_PARK.rampZ:104],radius:4.5,
  landing:[-96,FEATURES.parkTerrainFixes?PALWAL_PARK.rampZ:104],landRadius:8.5,minDist:9,
  ramp:{x:-115,z:FEATURES.parkTerrainFixes?PALWAL_PARK.rampZ:104,width:3.6,length:3.0,angle:27,yaw:Math.PI/2,direction:1,park:FEATURES.parkTerrainFixes}},
 {id:'jump_field_launch',name:'Play Field Skyward',start:[140,480],radius:4.5,landing:[160,480],landRadius:9,minDist:10,ramp:{x:140,z:480,width:3.8,length:3.1,angle:28,yaw:Math.PI/2,direction:1}},
 {id:'jump_stunt_park',name:'Stunt Park Bowl',start:[344,18.1],radius:4.5,landing:[357,18.1],landRadius:8,minDist:8},
 {id:'jump_west_market',name:'West Bazaar Ramp',start:[-295,351],radius:4.5,landing:[-315,351],landRadius:8.5,minDist:9.5,ramp:{x:-295,z:351,width:3.6,length:3.0,angle:27,yaw:-Math.PI/2,direction:1}},
 {id:'jump_school_court',name:'Schoolyard Vault',start:[245,20],radius:4.5,landing:[264,20],landRadius:8.5,minDist:9.5,ramp:{x:245,z:20,width:3.5,length:2.9,angle:26,yaw:Math.PI/2,direction:1}},
 {id:'jump_east_chowk',name:'East Chowk Flyer',start:[175,230],radius:4.5,landing:[194,230],landRadius:8.5,minDist:9.5,ramp:{x:175,z:230,width:3.6,length:3.0,angle:27,yaw:Math.PI/2,direction:1}}
];
const SAVE_CONFIG={
 version:1,
 key:'palwal-save-v1',
 intervalSeconds:20,
 jumpBonusCoins:10,
 jumpReplaySeconds:2.1,
 landmarks:[
  {id:'sharma_house',name:'Sharma House',x:-6.2,z:2.6,radius:14},
  {id:'verma_niwas',name:'Verma Niwas',x:6.3,z:-14.1,radius:14},
  {id:'palwal_park',name:'Palwal Park',x:-105,z:125,radius:28},
  {id:'play_field',name:'Play Field',x:150,z:465,radius:34},
  {id:'stunt_park',name:'Stunt Park',x:348,z:20,radius:18},
  {id:'main_chowk',name:'Main Chowk',x:0,z:230,radius:18}
 ]
};
const COLONY = {
  roads:ROAD_NETWORK.segments,
  // x,z are footprint centres. width runs across the lane, depth along it.
  buildings:[
    {name:'Balcony at start',x:-(LANE_HALF+3.6),z:2.6,width:6.8,depth:8.7,height:6.1,wall:'#dfbaaa',gate:'black'},
    {name:'Brown tile and purple gate',x:-(LANE_HALF+3.6),z:-6.2,width:6.8,depth:8.6,height:6.4,wall:'#ebd6b2',gate:'purple',cladding:'tiles'},
    {name:'Cream frontage beyond parked cars',x:-(LANE_HALF+3.6),z:-14.8,width:6.8,depth:8.4,height:6.3,wall:'#d7beaa'},
    {name:'Setback terrace behind ornate gate',x:LANE_HALF+7.2,z:2.4,width:6.8,depth:9,height:6.1,wall:'#e1c3bc'},
    {name:'Yellow house with white lane wall',x:LANE_HALF+3.65,z:-14.1,width:6.8,depth:11.9,height:6.4,wall:'#ded084',whiteBase:true},
    {name:'Dark gate facing lane',x:0,z:-23.8,width:LANE_WIDTH+4.9,depth:6.4,height:5.9,wall:'#d5baae',gate:'black',endFacing:true,blocksMainAccess:true}
  ],
  // Ramp positions mark the low edge. Rise angles are degrees, direction is along z.
  ramps:[{x:-1.6,z:58,width:3.4,length:2.7,angle:26,direction:1},
    {x:1.8,z:246,width:3.6,length:2.8,angle:30,direction:1},
    {x:-.4,z:502,width:3.8,length:3.1,angle:32,direction:1}],
  extension:{
    start:8.1,end:637,seed:1739,frontages:[7.4,9.2,11.6,8.7,13.8,10.4],
    walls:['#d5aa94','#ddcba9','#d3bb81','#cfb2aa','#c0c2aa','#d6cbb9','#c4ab98'],
    trees:[17,36,62,79,108,132,147,181,208,222,256,281,307,334,350,378,405,432,457,483,515,541,559,591,615,630],
    cars:[34,93,171,232,319,408,476,562,612],
    poles:[12,49,88,131,168,210,252,289,328,368,411,452,492,534,572,613,636]
  },
  landmarks:{
    spawn:[0,-16],finish:{at:[0,634],angle:Math.PI,span:LANE_WIDTH-.2,label:'FINISH'},
    trees:[[-(LANE_HALF-.03),-1],[-(LANE_HALF+.05),-4.8],[LANE_HALF+.45,5.7],[LANE_HALF+1.4,1.5],[LANE_HALF+.95,-7.5],[LANE_HALF-.15,-19.4]],
    cars:[{x:-(LANE_HALF-1.1),z:5.4,color:'#706e6c'}, {x:-(LANE_HALF-1.1),z:-5.8,color:'#566259'},
      {x:-(LANE_HALF-1.1),z:-14.6,color:'#e3e2db',reverse:true},{x:LANE_HALF+5.1,z:2.4,color:'#e4e3db'}],
    // The pan shows canopy supports and wall-mounted wires. Utility pole positions are uncertain.
    boundary:[
      {x:LANE_HALF+.11,z:5.65,length:4.7,height:1.9,texture:'stripes',color:'#b6afa1'},
      {x:LANE_HALF+.11,z:1.6,length:3.4,height:2.2,texture:'white',color:'#d2cbbe'},
      {x:LANE_HALF+.11,z:-1.9,length:3.55,height:2.05,texture:'iron',color:'#57564e'},
      {x:LANE_HALF+.11,z:-5.95,length:4.4,height:1.95,texture:'aged',color:'#a6a39a'}
    ],
    canopy:{x:LANE_HALF+1.95,z:-2.25,width:3.5,depth:4.2,height:2.8},
    wires:[
      [[-(LANE_HALF+.3),5.3,5],[LANE_HALF+.6,4.9,-2.6]],[[LANE_HALF+.6,4.9,-2.6],[LANE_HALF+.4,5.5,-15.6]],
      [[-(LANE_HALF+.35),5.35,-6.9],[LANE_HALF+.4,5.5,-15.6]],[[LANE_HALF+.4,5.5,-15.6],[-1,5.1,-20.6]]
    ]
  }
};
'use strict';
export {
 WEBGL_LIGHTING,
 ACHIEVEMENTS, ACTIVITIES, AUDIO_MIX, BIKES, BIKE_MODS, CAMERA, CLIP, COLLISION, COLONY,
 DISTRICTS, DISTRICT_ENABLED, DRIFT, EASTER_EGGS, ECONOMY, EXTRAS, FEATURES, FESTIVAL, FX, GAMEPAD, GLITCH_REPORTER, HELMET_CAM, HORN,
 JUMPS, LANDMARKS, LANE_HALF, LANE_LIFE, LANE_WIDTH, LIFE, LIGHTING, LIVING_WORLD, MAP_SOURCE,
 NOTIFY, ONLINE_ROAM, PALWAL_PARK, PERFORMANCE, PERSONAL, PHONE_CONTROLLER, PHONE_UI, QUALITY, RACE,
 RAILWAY, REPLAY, RIDER, ROAD_NETWORK, SAFETY_RULES, SAVE_CONFIG, SCORE_CARD, SETTINGS, SHOP, SPEED_CONFIG, STATIONS,
 STUNT_CONFIG, STUNT_PARK, SURFACES, TOUCH, TEXT, TRAFFIC, TUTORIAL, VEHICLES, WALK, WEATHER, WORLD,
 settings, settingsLoad, settingsSave, tr,
};
