'use strict';

function positionScaledWorldBadge(element,x,y){
  const scale=window.worldIndicatorLayoutZoom||1;
  element.style.left=`${x/scale}px`;
  element.style.top=`${y/scale}px`;
}

// ── RENDERER ──────────────────────────────────────────────────────────────────
const androidApp=window.HospitalPlatform?.kind==='android';
const nativeMobileApp=androidApp||window.HospitalPlatform?.kind==='ios';
const coarseMobileInput=matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0;
const vkMobileWeb=window.HospitalPlatform?.kind==='vk'&&coarseMobileInput;
const renderer = new THREE.WebGLRenderer({
  antialias:nativeMobileApp||vkMobileWeb||!matchMedia('(pointer: coarse)').matches,
  powerPreference:'high-performance',
  stencil:false,
  desynchronized:nativeMobileApp
});
const crazyGamesDeviceType=window.HOSPITAL_DEVICE_TYPE||'';
const mobilePerformanceMode = window.HospitalPlatform?.kind==='crazygames'
  ? ['mobile','tablet'].includes(crazyGamesDeviceType)
  : (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
// Keep mobile text and floor prices readable. Performance is recovered by
// reducing simulation/UI work below instead of dropping the whole scene to a
// very blurry 0.65 device-pixel ratio.
// Native apps target the display refresh rate instead of inheriting the
// browser build's 30 FPS cap. Start at a balanced resolution and raise it only
// after the device proves it can sustain a smooth frame rate.
const maxRenderPixelRatio = Math.min(devicePixelRatio, vkMobileWeb ? 2 : (nativeMobileApp ? 1.45 : (mobilePerformanceMode ? 1.08 : 1.35)));
const minRenderPixelRatio = vkMobileWeb ? Math.min(maxRenderPixelRatio,1) : maxRenderPixelRatio * .55;
let adaptivePixelRatio = vkMobileWeb?maxRenderPixelRatio:(nativeMobileApp?Math.min(maxRenderPixelRatio,1.15):maxRenderPixelRatio);
const desktopPhysicalResolution = !nativeMobileApp && !mobilePerformanceMode;
function syncRenderResolution(){
  // Browser zoom changes both CSS viewport size and DPR. Their product is
  // the physical display size; do not cap desktop DPR in CSS-pixel units.
  renderer.setPixelRatio(desktopPhysicalResolution ? (window.devicePixelRatio || 1) * (adaptivePixelRatio/maxRenderPixelRatio) : adaptivePixelRatio);
}
syncRenderResolution();
renderer.setSize(innerWidth, innerHeight);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.shadowMap.enabled = false;
renderer.toneMapping = THREE.LinearToneMapping;
renderer.toneMappingExposure = 0.75;
document.body.prepend(renderer.domElement);
let fpsTime = 0, fpsFrames = 0, stableQualityTime = 0, telemetryFpsTime = 0, telemetryFpsSum = 0, telemetryFpsSamples = 0, telemetryFpsMin = 999;
let mobileFrameAccumulator = 0;

// ── SCENE ─────────────────────────────────────────────────────────────────────
const scene = new THREE.Scene();
// The open campus uses the world itself as its continuous pavement.  Keeping
// the background and fog identical avoids a visible edge around the map.
scene.background = new THREE.Color(0xb9bdc1);
scene.fog = new THREE.Fog(0xb9bdc1, 28, 60);

// ── CAMERA ────────────────────────────────────────────────────────────────────
const CAM_OFFSET = new THREE.Vector3(0, 13, -9);
const responsiveCamOffset = CAM_OFFSET.clone();
function updateResponsiveCameraOffset(){
  // YouTube Playables can resize the game to portrait even on desktop. Camera
  // composition therefore follows the viewport aspect, not the pointer type.
  const portrait=innerHeight>innerWidth*1.05;
  const compactLandscape=matchMedia('(orientation: landscape) and (pointer: coarse) and (max-height: 560px)').matches;
  const scale=portrait?1.38:(compactLandscape?1.08:1);
  responsiveCamOffset.copy(CAM_OFFSET).multiplyScalar(scale);
}
updateResponsiveCameraOffset();
const mobileJoystickState={x:0,z:0,active:false,pointerId:null,hadInput:false};
const mobileJoystickEl=document.getElementById('mobile-joystick');
const mobileJoystickBase=mobileJoystickEl?.querySelector('.mobile-joystick-base');
const mobileJoystickKnob=mobileJoystickEl?.querySelector('.mobile-joystick-knob');
function mobileControlsAvailable(){
  if(window.HospitalPlatform?.kind==='youtube')return true;
  return window.HospitalPlatform?.kind==='crazygames'?['mobile','tablet'].includes(crazyGamesDeviceType):(matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0);
}
function resetMobileJoystick(){
  mobileJoystickState.x=0;mobileJoystickState.z=0;mobileJoystickState.active=false;mobileJoystickState.pointerId=null;mobileJoystickState.hadInput=false;
  if(mobileJoystickKnob)mobileJoystickKnob.style.transform='translate(0px,0px)';
  mobileJoystickEl?.classList.remove('active');
}
function updateMobileControlAvailability(){document.body.classList.toggle('touch-controls',mobileControlsAvailable());if(!mobileControlsAvailable())resetMobileJoystick();}
function moveMobileJoystick(clientX,clientY){
  if(!mobileJoystickBase||!mobileJoystickKnob)return;
  const bounds=mobileJoystickBase.getBoundingClientRect(),cx=bounds.left+bounds.width/2,cy=bounds.top+bounds.height/2;
  let dx=clientX-cx,dy=clientY-cy;const distance=Math.hypot(dx,dy),limit=bounds.width*.28;
  if(distance>limit){dx=dx/distance*limit;dy=dy/distance*limit;}
  const deadZone=limit*.12;
  mobileJoystickState.x=distance>deadZone?dx/limit:0;
  mobileJoystickState.z=distance>deadZone?dy/limit:0;
  if(!mobileJoystickState.hadInput&&(mobileJoystickState.x||mobileJoystickState.z)){
    mobileJoystickState.hadInput=true;
    // A joystick gesture is a new movement press just like a fresh WASD key.
    // This is what lets a seated mobile player stand up.
    playerMovePressSerial++;
  }
  mobileJoystickKnob.style.transform=`translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`;
}
renderer.domElement.addEventListener('pointerdown',event=>{
  const youtubeMouse=window.HospitalPlatform?.kind==='youtube'&&event.pointerType==='mouse';
  if(!mobileControlsAvailable()||(event.pointerType==='mouse'&&!youtubeMouse)||openingTutorialActive)return;
  const radius=(mobileJoystickEl?.offsetWidth||112)*.5;
  const x=THREE.MathUtils.clamp(event.clientX,radius+8,innerWidth-radius-8);
  const y=THREE.MathUtils.clamp(event.clientY,radius+8,innerHeight-radius-8);
  mobileJoystickEl.style.left=`${x}px`;mobileJoystickEl.style.top=`${y}px`;mobileJoystickEl.classList.add('active');
  mobileJoystickState.active=true;mobileJoystickState.pointerId=event.pointerId;
  renderer.domElement.setPointerCapture?.(event.pointerId);moveMobileJoystick(event.clientX,event.clientY);event.preventDefault();
});
renderer.domElement.addEventListener('pointermove',event=>{if(mobileJoystickState.active&&event.pointerId===mobileJoystickState.pointerId){moveMobileJoystick(event.clientX,event.clientY);event.preventDefault();}});
const finishMobileJoystick=event=>{if(mobileJoystickState.active&&event.pointerId===mobileJoystickState.pointerId)resetMobileJoystick();};
renderer.domElement.addEventListener('pointerup',finishMobileJoystick);renderer.domElement.addEventListener('pointercancel',finishMobileJoystick);renderer.domElement.addEventListener('lostpointercapture',resetMobileJoystick);
updateMobileControlAvailability();
function requestPortraitOrientation(){
  if(androidApp||window.HospitalPlatform?.kind==='youtube')return;
  if(!mobileControlsAvailable())return;
  try{screen.orientation?.lock?.('portrait-primary')?.catch?.(()=>{});}catch(_){}
}
document.addEventListener('pointerdown',requestPortraitOrientation,{passive:true});
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 100);
const camTarget = new THREE.Vector3(0, 0, 0);
camera.position.set(0, 13, -9);
camera.lookAt(0, 0, 0);

// ── OPENING CINEMATIC / FIRST-TIME TUTORIAL ──────────────────────────────────
let hospitalMapReady = false;
let openingTutorialState = 'waiting';
let openingTutorialActive = false;
let openingTutorialComplete = false;
let openingTutorialTime = 0;
let openingTutorialTextStage = -1;
let introSkipHolding = false, introSkipHoldTime = 0;
const INTRO_SKIP_HOLD_DURATION = 1.15;
let tutorialTaskToastTimer = 0;
let tutorialTask = null;
let tutorialTaskHudTransitionToken = 0;
let tutorialTaskAnalyticsStartedAt = 0;
let tutorialTaskAnalyticsSequence = 0;
let tutorialForceNextVisitorToBakery = false;
let starterTherapistPatientComplete = false;
let rewardAdsUnlocked = false;
let introPatientModel = null, introPatientMixer = null, introPatientIdle = null, introPatientWalk = null, introPatientSit = null, introPatientLie = null, introPatientPose = '';
const openingCinematicEl = document.getElementById('opening-cinematic');
const introCopyEl = document.getElementById('intro-copy');
const introTitleEl = document.getElementById('intro-title');
const introLineEl = document.getElementById('intro-line');
const introSkipEl = document.getElementById('intro-skip');
const tutorialObjectiveEl = document.getElementById('tutorial-objective');
const tutorialObjectiveTextEl = tutorialObjectiveEl?.querySelector('.tutorial-card');
const tutorialTaskHudEl = document.getElementById('hud-tasks');
const tutorialTaskHudTextEl = document.getElementById('task-list-text');
const tutorialTaskHudIconEl = tutorialTaskHudEl?.querySelector('.task-card-icon');
const tutorialTaskRewardEl = document.getElementById('task-card-reward');
const claimedTutorialRewards = new Set();
const TUTORIAL_BUILD_REWARDS = {
  roomA:2,lab:3,procedure:5,therapist:5,dentist:6,ophthalmology:6,
  receptionist:5,elevator:8,emergency:10,cardiology:8,xray:8,
  ultrasound:10,ent:10,surgeryBlock:12,surgeryOne:8,
};
const TUTORIAL_ACTION_REWARDS = {bakerySupply:2};
const TUTORIAL_COSMETIC_REWARDS = {
  'therapistTreat::':'cloud',
  'build:therapist:0':'rollers',
  'bakeryServe::':'vacuum',
  'build:elevator:0':'medkit',
  // The skateboard is a second-floor milestone, not an early first-floor drop.
  'build:cardiology:0':'skateboard',
  'build:surgeryBlock:0':'drone',
};

function tutorialRewardKey(task){return task?`${task.id}:${task.roomId||''}:${task.level??''}`:'';}
function tutorialAnalyticsData(task,extra={}){
  const key=tutorialRewardKey(task);
  return {
    task_key:key||'none',task_type:task?.id||'none',room:task?.roomId||'none',
    level:Number.isFinite(task?.level)?task.level:-1,sequence:tutorialTaskAnalyticsSequence,
    floor:typeof elevatorFloor==='number'?elevatorFloor:1,...extra,
  };
}
window.getHospitalAnalyticsContext=()=>({
  current_task:tutorialRewardKey(tutorialTask)||'none',
  task_seconds:tutorialTaskAnalyticsStartedAt?Math.max(0,Math.round((Date.now()-tutorialTaskAnalyticsStartedAt)/1000)):0,
  floor:typeof elevatorFloor==='number'?elevatorFloor:1,
  coins:typeof playerCoins==='number'?Math.floor(playerCoins):0,
});
function tutorialRewardAmount(task){
  if(!task)return 0;
  if(task.id==='build'&&(task.level||0)===0)return TUTORIAL_BUILD_REWARDS[task.roomId]||0;
  return TUTORIAL_ACTION_REWARDS[task.id]||0;
}
function tutorialCosmeticReward(task){return TUTORIAL_COSMETIC_REWARDS[tutorialRewardKey(task)]||null;}
function fitTaskText(element,maxSize,minSize){
  if(!element)return;
  const fit=()=>{
    let size=maxSize;
    element.style.fontSize=`${size}px`;
    while(size>minSize&&(element.scrollHeight>element.clientHeight+1||element.scrollWidth>element.clientWidth+1)){
      size=Math.max(minSize,size-.5);
      element.style.fontSize=`${size}px`;
    }
  };
  fit();
  requestAnimationFrame(fit);
}
function animateTutorialRewardCoins(amount){
  const source=tutorialTaskRewardEl?.getBoundingClientRect(),target=document.querySelector('#hud-coins .hc-coin')?.getBoundingClientRect();
  const startX=source?source.left+source.width*.5:innerWidth*.18,startY=source?source.top+source.height*.5:innerHeight*.22;
  const endX=target?target.left+target.width*.5:40,endY=target?target.top+target.height*.5:35;
  let delivered=0;
  const rewardUiScale=window.worldIndicatorLayoutZoom||1;
  const deliver=()=>{delivered++;playerCoins+=1;updateCoinHud();if(delivered===amount)saveGame();};
  for(let i=0;i<amount;i++){
    const coin=document.createElement('div');coin.className='task-flying-coin';coin.innerHTML='<img src="Textures/ui/CoinIcon-v1.webp" alt="">';document.body.appendChild(coin);
    const coinSize=27*rewardUiScale;
    coin.style.width=`${coinSize}px`;coin.style.height=`${coinSize}px`;
    coin.style.left=`${startX-coinSize/2}px`;coin.style.top=`${startY-coinSize/2}px`;
    const delay=i*72,duration=520+Math.min(i,5)*12;
    const dx=endX-startX,dy=endY-startY,arc=(-54-Math.random()*28)*rewardUiScale,side=(Math.random()-.5)*22*rewardUiScale;
    const animation=coin.animate([
      {transform:'translate(0,0) scale(.65)',opacity:0},
      {transform:`translate(${side}px,${arc}px) scale(1.12)`,opacity:1,offset:.28},
      {transform:`translate(${dx}px,${dy}px) scale(.48)`,opacity:.92}
    ],{duration,delay,easing:'cubic-bezier(.25,.72,.28,1)',fill:'forwards'});
    animation.finished.then(()=>{coin.remove();deliver();}).catch(()=>{coin.remove();deliver();});
  }
}
function claimTutorialTaskReward(task){
  const key=tutorialRewardKey(task),amount=tutorialRewardAmount(task),cosmetic=tutorialCosmeticReward(task);
  if(!key||(!amount&&!cosmetic)||claimedTutorialRewards.has(key))return;
  claimedTutorialRewards.add(key);
  if(amount)animateTutorialRewardCoins(amount);
  if(cosmetic)window.unlockHospitalCosmetic?.(cosmetic,true,'task');
  if(task?.id==='therapistTreat')window.startCareRushEvent?.();
}
const VISITOR_MODEL_PATHS=[
  'Models/npc/ResidentNPC.glb',
  'Models/npc/visitors_hospital/HospitalVisitor01.glb',
  'Models/npc/visitors_hospital/HospitalVisitor02.glb',
  'Models/npc/visitors_hospital/HospitalVisitor03.glb',
  'Models/npc/visitors_hospital/HospitalVisitor04.glb',
  'Models/npc/visitors_hospital/HospitalVisitor05.glb',
  'Models/npc/visitors_hospital/HospitalVisitor06.glb',
  'Models/npc/visitors_hospital/HospitalVisitor07.glb',
  'Models/npc/visitors_hospital/HospitalVisitor08.glb',
];
let visitorModelBag=[];
function nextVisitorModelPath(){
  if(!visitorModelBag.length){
    visitorModelBag=VISITOR_MODEL_PATHS.slice();
    for(let i=visitorModelBag.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[visitorModelBag[i],visitorModelBag[j]]=[visitorModelBag[j],visitorModelBag[i]];}
  }
  return visitorModelBag.pop();
}
function createVisitorLoader(){
  const visitorLoader=new THREE.GLTFLoader();
  if(typeof MeshoptDecoder!=='undefined')visitorLoader.setMeshoptDecoder(MeshoptDecoder);
  return visitorLoader;
}
function normalizeVisitorScale(model,modelPath=''){
  // Cafe visitors have a larger authored body than the hospital cast even
  // after rig conversion. Scale only those models down to the resident size.
  model.scale.setScalar(modelPath.includes('/visitors_hospital/')?.42:.48);
}
const CAFE_VISITOR_RIG_MAP={
  root:'Root',pelvis:'Hips',chest:'Chest',head:'Head',
  upper_armL:'UpperArm_L',forearmL:'Forearm_L',handL:'Hand_L',
  upper_armR:'UpperArm_R',forearmR:'Forearm_R',handR:'Hand_R',
  thighL:'Thigh_L',shinL:'Shin_L',footL:'Foot_L',
  thighR:'Thigh_R',shinR:'Shin_R',footR:'Foot_R',
};
function captureRigRest(model){
  const rest={};model?.traverse(node=>{if(node.isBone)rest[node.name]=node.quaternion.clone();});return rest;
}
function retargetHospitalClipToCafe(clip,name,targetModel,sourceRest){
  if(!clip||!targetModel||!sourceRest)return null;
  const tracks=[];
  for(const source of clip.tracks){
    const separator=source.name.indexOf('.');if(separator<0)continue;
    if(!source.name.endsWith('.quaternion'))continue;
    const sourceBoneName=source.name.slice(0,separator),targetName=CAFE_VISITOR_RIG_MAP[sourceBoneName];
    const sourceBase=sourceRest[sourceBoneName],targetBone=targetModel.getObjectByName(targetName);
    if(!targetName||!sourceBase||!targetBone)continue;
    const values=new Float32Array(source.values.length),sourceInv=sourceBase.clone().invert(),animated=new THREE.Quaternion(),delta=new THREE.Quaternion(),result=new THREE.Quaternion();
    for(let i=0;i<source.values.length;i+=4){
      animated.fromArray(source.values,i);delta.copy(sourceInv).multiply(animated);
      result.copy(targetBone.quaternion).multiply(delta).normalize().toArray(values,i);
    }
    const track=source.clone();track.name=targetName+'.quaternion';track.values=values;tracks.push(track);
  }
  return new THREE.AnimationClip(name||clip.name,clip.duration,tracks);
}
const openingShots = [
  { t:0,  pos:new THREE.Vector3(-18,18,-24), look:new THREE.Vector3(0,0,0) },
  { t:4,  pos:new THREE.Vector3(18,15,-20),  look:new THREE.Vector3(2,0,-3) },
  { t:8,  pos:new THREE.Vector3(-1,10,-16),  look:new THREE.Vector3(-1,.6,-7) },
  { t:13, pos:new THREE.Vector3(-5,9,-10),   look:new THREE.Vector3(-1,.5,-4) },
  { t:17, pos:new THREE.Vector3(-1,12,-7),   look:new THREE.Vector3(0,.3,-1) },
  { t:20, pos:new THREE.Vector3(-1,13,-19),  look:new THREE.Vector3(-1,.8,-7) },
];
const openingText = [
  { t:0,   color:'#78e9ff', titleKey:'intro.title', lineKey:'intro.start' },
  { t:4,   color:'#ffd77c', titleKey:'intro.care', lineKey:'intro.careLine' },
  { t:8,   color:'#8ff0bd', titleKey:'intro.visitor', lineKey:'intro.visitorLine' },
  { t:13,  color:'#9ec8ff', titleKey:'intro.grow', lineKey:'intro.growLine' },
  { t:17,  color:'#ffe17c', titleKey:'intro.begin', lineKey:'intro.beginLine' },
];
function cinematicEase(t){return t*t*(3-2*t);}
function setOpeningText(stage,force=false){
  if(stage===openingTutorialTextStage&&!force)return;
  openingTutorialTextStage=stage;introCopyEl?.classList.remove('visible');
  const copy=openingText[stage];if(!copy)return;
  introCopyEl?.style.setProperty('--intro-accent',copy.color||'#78e9ff');
  if(introTitleEl)introTitleEl.textContent=window.t?.(copy.titleKey,copy.titleKey)||copy.titleKey;
  if(introLineEl)introLineEl.textContent=window.t?.(copy.lineKey,copy.lineKey)||copy.lineKey;
  requestAnimationFrame(()=>introCopyEl?.classList.add('visible'));
}
function loadIntroPatient(){
  if(introPatientModel)return;
  const introVisitorPath=nextVisitorModelPath();
  createVisitorLoader().load(introVisitorPath+'?v=3',gltf=>{
    const model=gltf.scene;normalizeVisitorScale(model,introVisitorPath);model.position.set(-1,0,-10.4);model.rotation.y=0;model.visible=openingTutorialTime>=8;
    scene.add(model);introPatientModel=model;introPatientMixer=new THREE.AnimationMixer(model);
    const walkClip=THREE.AnimationClip.findByName(gltf.animations,'Walk')||THREE.AnimationClip.findByName(gltf.animations,'Run');
    const sitClip=THREE.AnimationClip.findByName(gltf.animations,'Sit');
    const lieClip=THREE.AnimationClip.findByName(gltf.animations,'Lie')||makeVisitorHospitalClip('Lie',model);
    // Never use the model's exported Idle: Cafe visitors contain the old
    // hands-forward pose. Every visitor must use the player's calm Idle.
    const breathingClip=makeVisitorHospitalClip('Idle',model);
    if(breathingClip)introPatientIdle=introPatientMixer.clipAction(breathingClip);
    if(walkClip)introPatientWalk=introPatientMixer.clipAction(walkClip);
    if(sitClip)introPatientSit=introPatientMixer.clipAction(sitClip);
    if(lieClip)introPatientLie=introPatientMixer.clipAction(lieClip);
    if(introPatientIdle){introPatientIdle.play();introPatientPose='idle';}
  },undefined,()=>{});
}
function setIntroPatientPose(pose){
  if(!introPatientMixer||introPatientPose===pose)return;
  const next=pose==='walk'?introPatientWalk:introPatientIdle;if(!next)return;
  const previous=introPatientPose==='walk'?introPatientWalk:introPatientIdle;
  next.reset().play();if(previous&&previous!==next)next.crossFadeFrom(previous,.22,false);
  introPatientPose=pose;
}
function startOpeningTutorial(){
  if(openingTutorialState!=='waiting')return;
  const params=new URLSearchParams(location.search);
  if(params.get('skipIntro')==='1'){
    openingTutorialState='done';openingTutorialComplete=true;
    setTutorialTask({id:'build',roomId:'roomA',level:0,textKey:'tasks.roomA'});
    window.trackHospitalEvent?.('intro_skipped',{method:'url'});return;
  }
  openingTutorialState='playing';openingTutorialActive=true;openingTutorialTime=0;openingTutorialTextStage=-1;
  window.trackHospitalEvent?.('intro_started',{});
  clearInput();player.position.set(-1,0,-13.4);player.rotation.y=0;player.visible=false;
  document.body.classList.add('cinematic-mode');
  hideGuideArrows();
  upgradeZones.forEach(zone=>{
    zone.floor.visible=false;zone.prog.visible=false;
    if(zone.pulseRing)zone.pulseRing.visible=false;
    zone.card.classList.remove('vis');zone.card.style.display='none';
  });
  Object.values(playerProgressMarkers).forEach(marker=>{marker.targetOpacity=0;marker.opacity=0;marker.mesh.visible=false;});
  openingCinematicEl?.classList.add('show');openingCinematicEl?.setAttribute('aria-hidden','false');
  setOpeningText(0);loadIntroPatient();
}
function finishOpeningTutorial(skipped=false){
  if(!openingTutorialActive)return;
  window.trackHospitalEvent?.(skipped?'intro_skipped':'intro_completed',{duration_seconds:Math.round(openingTutorialTime)});
  openingTutorialActive=false;openingTutorialComplete=true;openingTutorialState='done';clearInput();
  player.visible=true;player.position.set(-1,0,-13.4);player.rotation.y=0;vel.set(0,0,0);
  document.body.classList.remove('cinematic-mode');
  camTarget.copy(player.position);openingCinematicEl?.classList.remove('show');openingCinematicEl?.setAttribute('aria-hidden','true');
  introCopyEl?.classList.remove('visible');
  setTutorialTask({id:'build',roomId:'roomA',level:0,textKey:'tasks.roomA'});
  if(introPatientModel){
    // Skipping before the walking shot must also advance the actual model.
    // The gameplay state already treats this visitor as waiting at reception.
    introPatientModel.position.set(-1,0,-3.45);introPatientModel.rotation.y=0;
    setIntroPatientPose('idle');introPatientModel.visible=true;
  }
  introSkipHolding=false;introSkipHoldTime=0;introSkipEl?.style.setProperty('--skip-hold','0');introSkipEl?.classList.remove('holding');
  syncUpgradeZoneVisibility();
}
function updateOpeningTutorial(dt){
if(openingTutorialState==='waiting'&&ready&&hospitalMapReady&&window.hospitalLoadingComplete)startOpeningTutorial();
  if(!openingTutorialActive)return;
  openingTutorialTime+=dt;introPatientMixer?.update(dt);
  if(introSkipHolding){
    introSkipHoldTime=Math.min(INTRO_SKIP_HOLD_DURATION,introSkipHoldTime+dt);
    introSkipEl?.style.setProperty('--skip-hold',String(introSkipHoldTime/INTRO_SKIP_HOLD_DURATION));
    if(introSkipHoldTime>=INTRO_SKIP_HOLD_DURATION){finishOpeningTutorial(true);return;}
  }
  player.visible=openingTutorialTime>=4;
  if(introPatientModel){
    introPatientModel.visible=openingTutorialTime>=8;
    if(openingTutorialTime>=8&&openingTutorialTime<13){
      const walkProgress=cinematicEase(THREE.MathUtils.clamp((openingTutorialTime-8)/5,0,1));
      introPatientModel.position.set(-1,0,THREE.MathUtils.lerp(-10.4,-3.45,walkProgress));
      introPatientModel.rotation.y=0;setIntroPatientPose('walk');
    }else if(openingTutorialTime>=13){
      introPatientModel.position.set(-1,0,-3.45);introPatientModel.rotation.y=0;setIntroPatientPose('idle');
    }
  }
  let textStage=0;for(let i=1;i<openingText.length;i++)if(openingTutorialTime>=openingText[i].t)textStage=i;
  setOpeningText(textStage);
  if(openingTutorialTime>=20)finishOpeningTutorial();
}
function applyOpeningTutorialCamera(){
  if(!openingTutorialActive)return;
  let index=0;while(index<openingShots.length-2&&openingTutorialTime>=openingShots[index+1].t)index++;
  const a=openingShots[index],b=openingShots[index+1];
  const p=cinematicEase(THREE.MathUtils.clamp((openingTutorialTime-a.t)/(b.t-a.t),0,1));
  camera.position.lerpVectors(a.pos,b.pos,p);
  const look=new THREE.Vector3().lerpVectors(a.look,b.look,p);camera.lookAt(look);
  // The indoor overview looks through the open roof. It is restored by the
  // regular privacy update immediately after the cinematic ends.
  if(hospitalPrivacyRoofGroup)hospitalPrivacyRoofGroup.visible=false;
}
function updateOpeningTutorialAftermath(dt=0){
  if(!openingTutorialComplete)return;
  introPatientMixer?.update(dt);
  tutorialTaskToastTimer=Math.max(0,tutorialTaskToastTimer-dt);
  tutorialObjectiveEl?.classList.toggle('show',tutorialTaskToastTimer>0);
  if((hospitalSave.roomLevels.roomA||0)>0&&introPatientModel){
    const visitor={
      model:introPatientModel,target:RECEPTION_VISITOR_SPOT.clone(),mixer:introPatientMixer,
      idleAction:introPatientIdle,runAction:introPatientWalk,sitAction:introPatientSit,lieAction:introPatientLie,
      waiting:true,admitted:false,inTreatment:false,phase:'atReception',path:[],pathIndex:0,seat:null,
      starterTherapistPatient:true
    };
    // Preserve the position reached in the cinematic. Snapping to the generic
    // reception anchor made this patient visibly teleport into the counter.
    visitor.target.copy(visitor.model.position);visitor.model.rotation.y=0;visitor.model.visible=true;
    visitors.push(visitor);settleVisitorAtReception(visitor);
    introPatientModel=null;introPatientMixer=null;introPatientIdle=null;introPatientWalk=null;introPatientSit=null;introPatientLie=null;introPatientPose='';
    visitorSpawnTimer=0;
  }
}
function renderTutorialTaskHud(task){
  const card=document.getElementById('task-list-card');
  const progress=card?.querySelector('.task-card-progress');
  if(tutorialTaskHudTextEl){tutorialTaskHudTextEl.textContent=localizedTutorialTaskText(task);fitTaskText(tutorialTaskHudTextEl,18,12);}
  if(progress)progress.textContent='0 / 1';
  tutorialTaskHudEl?.classList.toggle('no-task',!task);
  if(!task)tutorialTaskHudEl?.classList.add('collapsed');
  if(tutorialTaskHudIconEl){
    const taskImageIds={reception:'receptionist',therapistTreat:'roomA',bakerySupply:'bakery',bakeryServe:'bakery'};
    const imageId=task?.id==='build'?(task.roomId||'roomA'):(taskImageIds[task?.id]||'roomA');
    tutorialTaskHudIconEl.replaceChildren();
    if(task){
      const image=document.createElement('img');
      image.src=`Textures/ui/upgrade-icons/${imageId}.webp`;
      image.alt='';
      image.draggable=false;
      tutorialTaskHudIconEl.appendChild(image);
    }
  }
  if(tutorialTaskRewardEl){
    const amount=tutorialRewardAmount(task),cosmetic=tutorialCosmeticReward(task),hasReward=amount>0||!!cosmetic;
    card?.classList.toggle('has-reward',hasReward);
    tutorialTaskRewardEl.classList.toggle('visible',hasReward);
    const value=tutorialTaskRewardEl.querySelector('.task-reward-amount'),image=tutorialTaskRewardEl.querySelector('img');
    if(cosmetic){const def=window.COSMETIC_DEFS?.find(item=>item.id===cosmetic);if(value)value.textContent=window.t?.(`cosmetics.${cosmetic}`,def?.name||'')||def?.name||'';if(image)image.src=def?.uiIcon||'Textures/ui/CoinIcon-v1.webp';tutorialTaskRewardEl.classList.add('item-reward');}
    else{if(value)value.textContent=String(amount);if(image)image.src='Textures/ui/CoinIcon-v1.webp';tutorialTaskRewardEl.classList.remove('item-reward');}
  }
  if(task&&card){
    card.classList.remove('task-completing','task-entering');
    void card.offsetWidth;card.classList.add('task-entering');
    setTimeout(()=>card.classList.remove('task-entering'),520);
  }
}
function setTutorialTask(task){
  const previous=tutorialTask,card=document.getElementById('task-list-card');
  const previousKey=tutorialRewardKey(previous),nextKey=tutorialRewardKey(task);
  if(previous&&previousKey!==nextKey){
    const elapsed=tutorialTaskAnalyticsStartedAt?Math.max(0,Math.round((Date.now()-tutorialTaskAnalyticsStartedAt)/1000)):0;
    window.trackHospitalEvent?.('task_completed',tutorialAnalyticsData(previous,{duration_seconds:elapsed}));
    claimTutorialTaskReward(previous);
  }
  tutorialTask=task;
  if(previousKey!==nextKey){
    tutorialTaskAnalyticsStartedAt=task?Date.now():0;
    if(task){tutorialTaskAnalyticsSequence++;window.trackHospitalEvent?.('task_started',tutorialAnalyticsData(task));}
    else if(previous)window.trackHospitalEvent?.('task_chain_completed',{sequence:tutorialTaskAnalyticsSequence,floor:typeof elevatorFloor==='number'?elevatorFloor:1});
  }
  if(tutorialObjectiveTextEl){tutorialObjectiveTextEl.textContent=localizedTutorialTaskText(task);fitTaskText(tutorialObjectiveTextEl,14,10);}
  const token=++tutorialTaskHudTransitionToken;
  if(previous&&previousKey!==nextKey&&card&&!tutorialTaskHudEl?.classList.contains('no-task')){
    const progress=card.querySelector('.task-card-progress');
    if(progress)progress.textContent='1 / 1';
    card.classList.remove('task-entering');card.classList.add('task-completing');
    setTimeout(()=>{if(token!==tutorialTaskHudTransitionToken)return;card.classList.remove('task-completing');renderTutorialTaskHud(task);},620);
  }else renderTutorialTaskHud(task);
  // The ribbon is only an announcement; the route remains active after it
  // leaves the screen.  This is roughly one second faster than the old card.
  tutorialTaskToastTimer=task?4.2:0;
  tutorialObjectiveEl?.classList.toggle('show',!!task);
  // The visible purchase marker must always agree with the current objective.
  // Action objectives (registration, treatment, supplies) pause construction.
  if(typeof syncUpgradeZoneVisibility==='function')syncUpgradeZoneVisibility();
  // Save every objective transition immediately, including action objectives.
  if(typeof hospitalSave!=='undefined')saveGame();
}
window.refreshHospitalLocalizedUi=()=>{
  if(tutorialTask){renderTutorialTaskHud(tutorialTask);if(tutorialObjectiveTextEl){tutorialObjectiveTextEl.textContent=localizedTutorialTaskText(tutorialTask);fitTaskText(tutorialObjectiveTextEl,14,10);}}
  if(openingTutorialTextStage>=0)setOpeningText(openingTutorialTextStage,true);
  syncBakeryDisplayStock?.();
};
function setNextConstructionTutorialTask(){
  const step=getActiveConstructionStep?.();
  if(!step){setTutorialTask(null);return;}
  const [roomId,level]=step,zone=upgradeZones.find(item=>item.id===roomId);
  setTutorialTask({id:'build',roomId,level});
}
function localizedTutorialTaskText(task){
  if(!task)return '';
  if(task.textKey)return window.t?.(task.textKey,task.text||'')||task.text||'';
  if(task.id==='build'){
    if(task.roomId==='elevator')return window.t?.('repairElevator','Repair the elevator')||'Repair the elevator';
    const name=window.t?.(`rooms.${task.roomId}`,task.roomId)||task.roomId;
    const verb=task.level===0?(task.roomId==='receptionist'?window.t?.('hire','Hire'):window.t?.('build','Build')):window.t?.('upgrade','Upgrade');
    return `${verb} ${String(name).toLocaleLowerCase(window.getLanguage?.()||'en')}`;
  }
  return task.text||'';
}
function completeTutorialBuildTask(zone,purchasedLevel){
  if(tutorialTask?.id!=='build'||tutorialTask.roomId!==zone.id||tutorialTask.level!==purchasedLevel)return;
  // Rewarded offers become available only after the player has genuinely
  // completed the laboratory construction objective, not merely because a
  // room level exists in a modified/legacy save.
  if(zone.id==='lab'&&purchasedLevel===0)rewardAdsUnlocked=true;
  if(zone.id==='roomA'&&purchasedLevel===0)setTutorialTask({id:'reception',textKey:'tasks.reception'});
  else if(zone.id==='bakery'&&purchasedLevel===0)setTutorialTask({id:'bakerySupply',textKey:'tasks.bakerySupply'});
  else setNextConstructionTutorialTask();
}
function completeBakerySupplyTutorial(added){
  if(added<=0||tutorialTask?.id!=='bakerySupply')return;
  tutorialForceNextVisitorToBakery=true;
  setTutorialTask({id:'bakeryServe',textKey:'tasks.bakeryServe'});
}
function beginIntroSkipHold(event){
  if(!openingTutorialActive)return;
  if(event?.button!==undefined&&event.button!==0)return;
  introSkipHolding=true;introSkipHoldTime=0;introSkipEl?.classList.add('holding');introSkipEl?.style.setProperty('--skip-hold','0');
  openingCinematicEl?.setPointerCapture?.(event.pointerId);
}
function cancelIntroSkipHold(){
  if(!introSkipHolding)return;
  introSkipHolding=false;introSkipHoldTime=0;introSkipEl?.classList.remove('holding');introSkipEl?.style.setProperty('--skip-hold','0');
}
openingCinematicEl?.addEventListener('pointerdown',beginIntroSkipHold);
openingCinematicEl?.addEventListener('pointerup',cancelIntroSkipHold);
openingCinematicEl?.addEventListener('pointercancel',cancelIntroSkipHold);
openingCinematicEl?.addEventListener('lostpointercapture',cancelIntroSkipHold);

// ── LIGHTING ──────────────────────────────────────────────────────────────────
scene.add(new THREE.AmbientLight(0xd0dde0, 1.0));
const fill = new THREE.DirectionalLight(0xfff0e0, 0.5);
fill.position.set(-5, 10, -3);
scene.add(fill);

// ── FLOOR HELPER ──────────────────────────────────────────────────────────────
const texLoader = new THREE.TextureLoader();
function floor(texPath, x, z, w, d, repX, repY) {
  const t = texLoader.load(texPath);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.encoding = THREE.sRGBEncoding;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.005, z);
  scene.add(m);
  return m;
}

// ── LAYOUT ────────────────────────────────────────────────────────────────────
//  Reception (oak) : x∈[-6,6],  z∈[-8,-2]   — 12×6m
//  Corridor (blue) : x∈[-2,4],  z∈[-2,14]   — 6×16m
//  Room A   (blue) : x∈[4,10],  z∈[-2,5]    — 6×7m
//  Room B   (blue) : x∈[4,10],  z∈[6,13]    — 6×7m
//
//  Front wall at z=-2:
//    solid x=-5 (x∈[-6,-4])  |  solid x=-3 (x∈[-4,-2])
//    [ 6m corridor opening x∈[-2,4] ]
//    solid x=5 (x∈[4,6])
//
//  Desk: left edge at corridor left wall (x≈-2), faces reception

const OAK  = 'Textures/floors/ReceptionOak_BaseColor.webp';
const BLUE = 'Textures/floors/HospitalBlue_BaseColor.webp';
let roomAFloorMesh = null, labFloorMesh = null, procFloorMesh = null, therapistFloorMesh = null;
let dentistFloorMesh = null, ophthalmologyFloorMesh = null;
let bakeryExpansionFloor = null, bakeryStorageFloor = null, bakeryExpansionWalls = [], bakeryReceptionLeftWalls = [];
let bakeryReceptionSofa = null, bakeryReceptionPlant = null;
let bakeryRightSofa = null, bakeryRightPlant = null, receptionLowerWalls = [];
let receptionRightWalls = [], receptionWaterCooler = null;
let emergencyArrivalGroup = null, emergencyExteriorGroup = null, emergencyStretcher = null, emergencyPatient = null;
let emergencyArrivalBottomWalls = [];
let hospitalGroundsGroup = null;
const outdoorGroundCullObjects = [];
let outdoorGroundCullTimer = 0;
const outdoorGroundCameraForward = new THREE.Vector3();
const outdoorGroundToChunk = new THREE.Vector3();
let hospitalPrivacyRoofGroup = null, hospitalPrivacyRoofMaterial = null;
let hospitalPrivacyOutside = false;
const hospitalPrivacyRoofPieces = [];
const hospitalPrivacyTallProps = [];
let hospitalSecondFloorShellGroup = null;
const hospitalSecondFloorShellSegments = [];
let emergencyArrivalFloor = null, emergencyArrivalAnnexFloor = null;
let emergencyAmbulance = null, emergencyAmbulanceMixer = null, emergencyPatientMixer = null;
let emergencyPatientModelPath = 'Models/npc/ResidentNPC.glb';
let emergencyPatientLoadToken = 0;
let emergencyAmbulanceState = 'parked', emergencyAmbulanceTimer = 0, emergencyAmbulanceReturnDelay = 7;
let emergencyPickupMarker = null, emergencyPickupTimer = 0, emergencyStretcherCarried = false;
let emergencyStretcherCarrier = null, emergencyOrderly = null;
let emergencyDeliveryRoomId = null, emergencyDeliveryTimer = 0, emergencyDeliveryComplete = false;
let emergencyDeliverySpawning = false;
let emergencyParkingMarker = null, emergencyDestinationBadge = null;
let emergencyDeliveryAnimating = false, emergencyDeliveryAnimationTimer = 0;
let emergencyDeliveryReservationActive = false, emergencyStretcherHeading = 0;
const EMERGENCY_URGENT_CHANCE = .20;
const EMERGENCY_URGENT_DURATION = 30;
let emergencyUrgentPatient = false, emergencyUrgencyActive = false;
let emergencyUrgencyRemaining = EMERGENCY_URGENT_DURATION, emergencyUrgencyResultTimer = 0;
let emergencyStretcherEvaporation = null;
let emergencyLiftBlockedMessageCooldown = 0;
const emergencyDeadlineEl = document.getElementById('emergency-deadline');
const emergencyDeadlineTimeEl = emergencyDeadlineEl?.querySelector('.ed-time');
const emergencyDeadlineDistanceEl = emergencyDeadlineEl?.querySelector('.ed-distance');
const emergencyUrgencyWorldPos = new THREE.Vector3();
const emergencySurgeryTimers = { surgeryOne: 0, surgeryTwo: 0, surgeryThree: 0 };
const SURGERY_OPERATION_DURATION = 15;
let emergencyLiftLower = null, emergencyLiftUpper = null;
let emergencyLiftState = 'idle', emergencyLiftTimer = 0, emergencyLiftOpen = 0, emergencyLiftArrivalLock = false;
let bakeryDividerWall = null, bakeryDividerWallCollider = null;
let bakeryCounterProp = null, bakeryDisplayFood = [];
let elevatorProp = null, elevatorDoorLeft = null, elevatorDoorRight = null, elevatorOpen = 0, elevatorFloor = 1;
let brokenElevatorProp = null, elevatorLobbyFloor = null;
const elevatorLobbyWalls = [];
let bakeryCarryBox = null, bakeryDepositTimer = 0, bakeryAutoSupplyTimer = 0;
const bakerySupplyFlights = [];
const bakeryPurchaseFlights = [];
let bakeryWorkerSupplyPhase = 'idle', bakeryWorkerSupplyTimer = 0, bakeryWorkerCarryBox = null;
let bakerySupplyOwner = null;
let corridorEndCap14 = [];
let corridorFloor0 = null, corridorFloor1 = null, corridorFloor2 = null;
let corridorSeg0Walls = [], corridorSeg1Walls = [], corridorSeg2Walls = [];
let corridorEntranceFill = [], corridorEndCap2 = [], corridorEndCap8 = [];
floor(OAK,   0, -5, 12,  6, 12,  6);  // reception
corridorFloor0 = floor(BLUE,  1,  0, 6,  4, 6, 4);  // z∈[-2,2] — visible from start
corridorFloor1 = floor(BLUE,  1,  5, 6,  6, 6, 6); corridorFloor1.visible = false;  // z∈[2,8]
corridorFloor2 = floor(BLUE,  1, 11, 6,  6, 6, 6); corridorFloor2.visible = false;  // z∈[8,14]
roomAFloorMesh     = floor(BLUE,  7,  0,   6,  4,  6,  4); roomAFloorMesh.visible     = false;
labFloorMesh       = floor(BLUE,  7,  5.0, 6,  6,  6,  6); labFloorMesh.visible       = false;
procFloorMesh      = floor(BLUE,  7, 11.0, 6,  6,  6,  6); procFloorMesh.visible      = false;
therapistFloorMesh      = floor(BLUE, -5,  5.0, 6, 6, 6, 6); therapistFloorMesh.visible      = false;
dentistFloorMesh        = floor(BLUE, -5,  0.0, 6, 4, 6, 4); dentistFloorMesh.visible        = false;
ophthalmologyFloorMesh  = floor(BLUE, -5, 11.0, 6, 6, 6, 6); ophthalmologyFloorMesh.visible  = false;
// Café wing plus a separate free-supply alcove above it.
bakeryExpansionFloor = floor(OAK, -9, -5.0, 6, 6, 6, 6); bakeryExpansionFloor.visible = false;
bakeryStorageFloor   = floor(OAK, -10, 0.0, 4, 4, 4, 4); bakeryStorageFloor.visible = false;

// ── MATERIALS ─────────────────────────────────────────────────────────────────
// A small neutral emissive contribution keeps identically authored wall tiles
// from looking like different textures under the angled key light.
const matWall = new THREE.MeshStandardMaterial({ color: 0xf2f0ec, roughness: 1.0, metalness: 0, emissive: 0x3b3a38, emissiveIntensity: 0.12 });
const loader  = new THREE.GLTFLoader();
if(typeof MeshoptDecoder!=='undefined')loader.setMeshoptDecoder(MeshoptDecoder);
const PI2 = Math.PI / 2;

// White floor chevrons form a route from the player to the next affordable
// construction.  This is the same tutorial-route treatment used in cafe-game.
const guideArrows = [];
const guideArrowShape = new THREE.Shape();
guideArrowShape.moveTo(-0.34, -0.16);
guideArrowShape.lineTo(-0.24, -0.27);
guideArrowShape.lineTo(0, 0.00);
guideArrowShape.lineTo(0.24, -0.27);
guideArrowShape.lineTo(0.34, -0.16);
guideArrowShape.lineTo(0, 0.23);
guideArrowShape.closePath();
const guideArrowGeometry = new THREE.ShapeGeometry(guideArrowShape);
guideArrowGeometry.rotateX(Math.PI / 2);
for (let i = 0; i < 40; i++) {
  const arrow = new THREE.Group();
  const shadow = new THREE.Mesh(guideArrowGeometry, new THREE.MeshBasicMaterial({
    color: 0x55626c, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide
  }));
  shadow.position.set(0.012, -0.006, -0.012);
  const face = new THREE.Mesh(guideArrowGeometry, new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide
  }));
  arrow.add(shadow, face);
  arrow.visible = false;
  scene.add(arrow);
  guideArrows.push(arrow);
}
let guideRoute = null, guideRouteKey = '', guidePathCooldown = 0;
// Animated 4x4 therapist VFX. It is active only during the first couch stage;
// the later desk consultation deliberately has no treatment effect.
const therapistTreatmentFxTexture = texLoader.load('Textures/effects/TherapistHealingSpriteSheet-v1.webp');
therapistTreatmentFxTexture.wrapS = therapistTreatmentFxTexture.wrapT = THREE.ClampToEdgeWrapping;
therapistTreatmentFxTexture.repeat.set(.25, .25);
therapistTreatmentFxTexture.encoding = THREE.sRGBEncoding;
therapistTreatmentFxTexture.generateMipmaps = false;
therapistTreatmentFxTexture.minFilter = therapistTreatmentFxTexture.magFilter = THREE.LinearFilter;
const therapistTreatmentFx = new THREE.Sprite(new THREE.SpriteMaterial({
  map: therapistTreatmentFxTexture, transparent: true, depthWrite: false, depthTest: false, opacity: 0
}));
therapistTreatmentFx.position.set(6.45, 1.20, 1.0);
therapistTreatmentFx.scale.set(1.20, 1.20, 1);
therapistTreatmentFx.visible = false;
therapistTreatmentFx.renderOrder = 30;
scene.add(therapistTreatmentFx);
let therapistTreatmentFxTime = 0;

function updateCouchHeartParticles(dt, treatmentActive) {
  const material = therapistTreatmentFx.material;
  if (!treatmentActive) {
    material.opacity = Math.max(0, material.opacity - dt * 7);
    if (material.opacity <= .01) { therapistTreatmentFx.visible = false; therapistTreatmentFxTime = 0; }
    return;
  }
  therapistTreatmentFx.visible = true;
  material.opacity = Math.min(.92, material.opacity + dt * 8);
  therapistTreatmentFxTime = (therapistTreatmentFxTime + dt) % 1.28;
  const frame = Math.min(15, Math.floor(therapistTreatmentFxTime / 1.28 * 16));
  const column = frame % 4, row = Math.floor(frame / 4);
  therapistTreatmentFxTexture.offset.set(column * .25, 1 - (row + 1) * .25);
  const pulse = 1 + Math.sin(therapistTreatmentFxTime / 1.28 * Math.PI * 2) * .035;
  therapistTreatmentFx.scale.set(1.20 * pulse, 1.20 * pulse, 1);
}

// Animated laboratory VFX. It sits on the patient's torso during the active
// sample stage instead of scattering unrelated particles around the room.
const labTreatmentFxTexture = texLoader.load('Textures/effects/LabAnalysisSpriteSheet-v1.webp');
labTreatmentFxTexture.wrapS = labTreatmentFxTexture.wrapT = THREE.ClampToEdgeWrapping;
labTreatmentFxTexture.repeat.set(.25, .25);
labTreatmentFxTexture.encoding = THREE.sRGBEncoding;
labTreatmentFxTexture.generateMipmaps = false;
labTreatmentFxTexture.minFilter = labTreatmentFxTexture.magFilter = THREE.LinearFilter;
const labTreatmentFx = new THREE.Sprite(new THREE.SpriteMaterial({
  map: labTreatmentFxTexture, transparent: true, depthWrite: false, depthTest: false, opacity: 0
}));
labTreatmentFx.position.set(5.45, 1.02, 6.95);
labTreatmentFx.scale.set(1.08, 1.08, 1);
labTreatmentFx.visible = false;
labTreatmentFx.renderOrder = 30;
scene.add(labTreatmentFx);
let labTreatmentFxTime = 0;

function updateLabParticles(dt, treatmentActive) {
  const material = labTreatmentFx.material;
  if (!treatmentActive) {
    material.opacity = Math.max(0, material.opacity - dt * 7);
    if (material.opacity <= .01) { labTreatmentFx.visible = false; labTreatmentFxTime = 0; }
    return;
  }
  labTreatmentFx.visible = true;
  material.opacity = Math.min(.94, material.opacity + dt * 8);
  labTreatmentFxTime = (labTreatmentFxTime + dt) % 1.34;
  const frame = Math.min(15, Math.floor(labTreatmentFxTime / 1.34 * 16));
  const column = frame % 4, row = Math.floor(frame / 4);
  labTreatmentFxTexture.offset.set(column * .25, 1 - (row + 1) * .25);
  const pulse = 1 + Math.sin(labTreatmentFxTime / 1.34 * Math.PI * 2) * .025;
  labTreatmentFx.scale.set(1.08 * pulse, 1.08 * pulse, 1);
}

// Specialty feedback.  Neurology uses soft violet "neural pulses", surgery
// uses clean mint sterile sparks; both are deliberately above the equipment.
const specialtyParticles = [];
const specialtyTimers = { procedure: 0, therapist: 0 };
function makeSpecialtyTexture(kind) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.translate(48, 48);
  ctx.lineCap = 'round';
  ctx.shadowBlur = 8;
  if (kind === 'procedure') {
    ctx.strokeStyle = '#d8bdff'; ctx.shadowColor = 'rgba(115, 70, 210, .65)'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(0, 0, 25, -2.45, -.7); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 14, 2.35, .65); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = '#7cf1c7'; ctx.shadowColor = 'rgba(20, 150, 105, .62)';
    ctx.fillRect(-10, -30, 20, 60); ctx.fillRect(-30, -10, 60, 20);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-5, -24, 10, 48); ctx.fillRect(-24, -5, 48, 10);
  }
  return new THREE.CanvasTexture(canvas);
}
const specialtyTextures = { procedure: makeSpecialtyTexture('procedure'), therapist: makeSpecialtyTexture('therapist') };

const neurologyTreatmentFxTexture = texLoader.load('Textures/effects/NeurologyPulseSpriteSheet-v1.webp');
neurologyTreatmentFxTexture.wrapS = neurologyTreatmentFxTexture.wrapT = THREE.ClampToEdgeWrapping;
neurologyTreatmentFxTexture.repeat.set(.25, .25);
neurologyTreatmentFxTexture.encoding = THREE.sRGBEncoding;
neurologyTreatmentFxTexture.generateMipmaps = false;
neurologyTreatmentFxTexture.minFilter = neurologyTreatmentFxTexture.magFilter = THREE.LinearFilter;
const neurologyTreatmentFx = new THREE.Sprite(new THREE.SpriteMaterial({
  map: neurologyTreatmentFxTexture, transparent: true, depthWrite: false, depthTest: false, opacity: 0
}));
// First neurological examination: keep the pulse around the seated patient's
// head. The later desk consultation intentionally has no VFX.
neurologyTreatmentFx.position.set(5.94, 1.28, 12.60);
neurologyTreatmentFx.scale.set(1.05, 1.05, 1);
neurologyTreatmentFx.visible = false;
neurologyTreatmentFx.renderOrder = 30;
scene.add(neurologyTreatmentFx);
let neurologyTreatmentFxTime = 0;

function updateNeurologyTreatmentFx(dt, active) {
  const material = neurologyTreatmentFx.material;
  if (!active) {
    material.opacity = Math.max(0, material.opacity - dt * 7);
    if (material.opacity <= .01) { neurologyTreatmentFx.visible = false; neurologyTreatmentFxTime = 0; }
    return;
  }
  neurologyTreatmentFx.visible = true;
  material.opacity = Math.min(.92, material.opacity + dt * 8);
  neurologyTreatmentFxTime = (neurologyTreatmentFxTime + dt) % 1.38;
  const frame = Math.min(15, Math.floor(neurologyTreatmentFxTime / 1.38 * 16));
  const column = frame % 4, row = Math.floor(frame / 4);
  neurologyTreatmentFxTexture.offset.set(column * .25, 1 - (row + 1) * .25);
  const pulse = 1 + Math.sin(neurologyTreatmentFxTime / 1.38 * Math.PI * 2) * .03;
  neurologyTreatmentFx.scale.set(1.05 * pulse, 1.05 * pulse, 1);
}

function updateSpecialtyParticles(dt, roomId, treatmentActive) {
  if (roomId === 'procedure') { updateNeurologyTreatmentFx(dt, treatmentActive); return; }
  const isNeuro = roomId === 'procedure';
  const origin = isNeuro ? { x: 7.0, z: 11.0 } : { x: -6.65, z: 7.05 };
  if (treatmentActive) {
    specialtyTimers[roomId] -= dt;
    if (specialtyTimers[roomId] <= 0 && specialtyParticles.filter(p => p.roomId === roomId).length < 9) {
      specialtyTimers[roomId] = isNeuro ? .18 : .20;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: specialtyTextures[roomId], transparent: true, depthWrite: false, depthTest: false }));
      const scale = .18 + Math.random() * .09;
      sprite.position.set(origin.x + (Math.random() - .5) * 1.25, 1.12 + Math.random() * .18, origin.z + (Math.random() - .5) * .75);
      sprite.scale.setScalar(scale); scene.add(sprite);
      specialtyParticles.push({ roomId, sprite, age: 0, life: .78 + Math.random() * .35, scale, drift: (Math.random() - .5) * .35 });
    }
  } else {
    specialtyTimers[roomId] = 0;
  }
  for (let i = specialtyParticles.length - 1; i >= 0; i--) {
    const particle = specialtyParticles[i];
    if (particle.roomId !== roomId) continue;
    particle.age += dt;
    const p = particle.age / particle.life;
    particle.sprite.position.y += dt * .56;
    particle.sprite.position.x += particle.drift * dt;
    particle.sprite.material.opacity = Math.max(0, 1 - p) * .88;
    particle.sprite.scale.setScalar(particle.scale * (1 + p * .32));
    if (p >= 1) { scene.remove(particle.sprite); particle.sprite.material.dispose(); specialtyParticles.splice(i, 1); }
  }
}

// The ophthalmic instrument stage gets one stable scan centred on the
// patient's face. The preceding desk consultation remains effect-free.
const eyeExamFxTexture = texLoader.load('Textures/effects/OphthalmologyScanSpriteSheet-v1.webp');
eyeExamFxTexture.wrapS = eyeExamFxTexture.wrapT = THREE.ClampToEdgeWrapping;
eyeExamFxTexture.repeat.set(.25, .25);
eyeExamFxTexture.encoding = THREE.sRGBEncoding;
eyeExamFxTexture.generateMipmaps = false;
eyeExamFxTexture.minFilter = eyeExamFxTexture.magFilter = THREE.LinearFilter;
const eyeExamFx = new THREE.Sprite(new THREE.SpriteMaterial({
  map: eyeExamFxTexture, transparent: true, depthWrite: false, depthTest: false, opacity: 0
}));
eyeExamFx.position.set(-4.65, 1.30, 11.30);
eyeExamFx.scale.set(1.00, 1.00, 1);
eyeExamFx.visible = false;
eyeExamFx.renderOrder = 30;
scene.add(eyeExamFx);
let eyeExamFxTime = 0;

function updateEyeExamParticles(dt, active) {
  const material = eyeExamFx.material;
  if (!active) {
    material.opacity = Math.max(0, material.opacity - dt * 7);
    if (material.opacity <= .01) { eyeExamFx.visible = false; eyeExamFxTime = 0; }
    return;
  }
  eyeExamFx.visible = true;
  material.opacity = Math.min(.92, material.opacity + dt * 8);
  eyeExamFxTime = (eyeExamFxTime + dt) % 1.32;
  const frame = Math.min(15, Math.floor(eyeExamFxTime / 1.32 * 16));
  const column = frame % 4, row = Math.floor(frame / 4);
  eyeExamFxTexture.offset.set(column * .25, 1 - (row + 1) * .25);
  const pulse = 1 + Math.sin(eyeExamFxTime / 1.32 * Math.PI * 2) * .025;
  eyeExamFx.scale.set(1.00 * pulse, 1.00 * pulse, 1);
}

// Remaining cabinet effects share the same lightweight 4x4 playback code.
// Sprites are created lazily so unopened second-floor rooms cost no scene
// objects, and each effect is anchored to the patient rather than equipment.
const roomTreatmentFx = {
  dentist:    { path:'Textures/effects/DentistTreatmentSpriteSheet-v1.webp', pos:[-4.50,1.28,0.00], scale:1.02, duration:1.30, floor:1 },
  therapist:  { path:'Textures/effects/SurgeryTreatmentSpriteSheet-v1.webp', pos:[-6.65,1.20,7.05], scale:1.12, duration:1.34, floor:1 },
  cardiology: { path:'Textures/effects/CardiologyPulseSpriteSheet-v1.webp', pos:[6.45,1.22,12.25], scale:1.15, duration:1.28, floor:2 },
  xray:       { path:'Textures/effects/XrayScanSpriteSheet-v1.webp', pos:[-7.20,1.34,11.20], scale:1.24, duration:1.38, floor:2 },
  ultrasound: { path:'Textures/effects/UltrasoundScanSpriteSheet-v1.webp', pos:[-6.35,1.20,6.35], scale:1.12, duration:1.34, floor:2 },
  ent:        { path:'Textures/effects/EntExamSpriteSheet-v1.webp', pos:[7.05,1.30,5.25], scale:1.00, duration:1.32, floor:2 },
};

function ensureRoomTreatmentFx(roomId) {
  const fx=roomTreatmentFx[roomId];if(!fx||fx.sprite)return fx;
  fx.texture=texLoader.load(fx.path);
  fx.texture.wrapS=fx.texture.wrapT=THREE.ClampToEdgeWrapping;
  fx.texture.repeat.set(.25,.25);fx.texture.encoding=THREE.sRGBEncoding;
  fx.texture.generateMipmaps=false;fx.texture.minFilter=fx.texture.magFilter=THREE.LinearFilter;
  fx.sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:fx.texture,transparent:true,depthWrite:false,depthTest:false,opacity:0}));
  fx.sprite.position.set(...fx.pos);fx.sprite.scale.set(fx.scale,fx.scale,1);
  fx.sprite.visible=false;fx.sprite.renderOrder=30;fx.time=0;
  if(fx.floor===2){makeUpstairsScene();upstairsScene.add(fx.sprite);}else scene.add(fx.sprite);
  return fx;
}

function updateRoomTreatmentFx(roomId,dt,active){
  let fx=roomTreatmentFx[roomId];if(!fx)return;
  if(!fx.sprite){if(!active)return;fx=ensureRoomTreatmentFx(roomId);}
  const material=fx.sprite.material;
  if(!active){
    material.opacity=Math.max(0,material.opacity-dt*7);
    if(material.opacity<=.01){fx.sprite.visible=false;fx.time=0;}
    return;
  }
  fx.sprite.visible=true;material.opacity=Math.min(.93,material.opacity+dt*8);
  fx.time=(fx.time+dt)%fx.duration;
  const frame=Math.min(15,Math.floor(fx.time/fx.duration*16));
  const column=frame%4,row=Math.floor(frame/4);
  fx.texture.offset.set(column*.25,1-(row+1)*.25);
  const pulse=1+Math.sin(fx.time/fx.duration*Math.PI*2)*.025;
  fx.sprite.scale.set(fx.scale*pulse,fx.scale*pulse,1);
}

// Treatment sprites intentionally ignore the depth buffer so furniture never
// cuts them apart. The privacy roof is the one exception: while the player is
// outside, first-floor medical effects must stay inside the closed building.
// Apply this after all effect updates so an active scrollbar cannot make its
// sprite visible again later in the same frame.
function applyTreatmentFxPrivacyRoofMask(){
  const hideFirstFloorFx = elevatorFloor === 1
    && hospitalPrivacyOutside
    && !!hospitalPrivacyRoofGroup?.visible;

  const maskUpdatedSprite = (sprite) => {
    if (!sprite) return;
    if (hideFirstFloorFx) {
      sprite.userData.hiddenByPrivacyRoof = true;
      sprite.visible = false;
    } else if (sprite.userData.hiddenByPrivacyRoof) {
      // The effect updater, which ran earlier this frame, remains the owner of
      // the real visibility state. We only remove our outside-roof lock.
      sprite.userData.hiddenByPrivacyRoof = false;
    }
  };

  maskUpdatedSprite(therapistTreatmentFx);
  maskUpdatedSprite(labTreatmentFx);
  maskUpdatedSprite(neurologyTreatmentFx);
  maskUpdatedSprite(eyeExamFx);

  for (const fx of Object.values(roomTreatmentFx)) {
    if (fx.floor === 1) maskUpdatedSprite(fx.sprite);
  }

  // Short-lived particles are not explicitly re-enabled by their updater, so
  // restore them once the player is back under the open roof.
  for (const particle of specialtyParticles) {
    const sprite = particle.sprite;
    if (hideFirstFloorFx) {
      sprite.userData.hiddenByPrivacyRoof = true;
      sprite.visible = false;
    } else if (sprite.userData.hiddenByPrivacyRoof) {
      sprite.userData.hiddenByPrivacyRoof = false;
      sprite.visible = true;
    }
  }
}

// ── PROP PLACEMENT (furniture — already Y-up in GLB, no inner rotation) ──────
function placeProp(template, x, z, ry, y = 0, s = 1) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  if (s !== 1) g.scale.setScalar(s);
  g.add(template.clone());
  scene.add(g);
  return g;
}

// ── WALL PLACEMENT ────────────────────────────────────────────────────────────
function createWallTile(template, x, z, ry, y = 0) {
  const outer = new THREE.Group();
  outer.userData.hospitalWallTile = true;
  outer.position.set(x, y, z);
  outer.rotation.y = ry;
  const inner = new THREE.Group();
  inner.rotation.x = Math.PI / 2;
  inner.add(template.clone());
  outer.add(inner);
  return outer;
}

// From outdoors the open-top hospital would otherwise reveal every room at
// once. A nearly opaque frosted roof hides only the rooms that actually exist;
// it fades away as soon as the player steps onto any indoor floor.
function buildHospitalPrivacyRoof() {
  if (hospitalPrivacyRoofGroup) return;
  hospitalPrivacyRoofGroup = new THREE.Group();
  hospitalPrivacyRoofGroup.name = 'HospitalPrivacyRoof';
  hospitalPrivacyRoofMaterial = new THREE.MeshBasicMaterial({
    color: 0xdde7e8,
    transparent: true,
    opacity: 0,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  const piece = (x, z, w, d, enabled = () => true, roofY = 2.64, overlap = 0) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w + overlap, d + overlap), hospitalPrivacyRoofMaterial);
    mesh.rotation.x = -PI2;
    // Sit just inside the wall caps so the angled outdoor camera cannot reveal
    // a hairline gap along the facade.
    mesh.position.set(x, roofY, z);
    mesh.renderOrder = 20;
    mesh.userData.privacyEnabled = enabled;
    hospitalPrivacyRoofGroup.add(mesh);
    hospitalPrivacyRoofPieces.push({ mesh, x, z, hw: w / 2, hd: d / 2, enabled, roofY });
  };
  const level = id => () => (hospitalSave.roomLevels[id] || 0) > 0;
  piece(0, -5, 12, 6);                                      // reception
  piece(1, 0, 6, 4);                                       // first corridor
  piece(-9, -5, 6, 6, level('bakery'));
  // The pantry shelving is already visible with the base buffet. Cover this
  // alcove from level one; waiting for level two left a rectangular roof hole.
  piece(-10, 0, 4, 4, level('bakery'));
  // Slightly overlap the wall caps instead of lowering this panel. Lowering it
  // exposed the panel outline while the original hairline gap stayed visible.
  piece(7, 0, 6, 4, level('roomA'), 2.64, .08);
  piece(-5, 0, 6, 4, level('dentist'));
  piece(1, 5, 6, 6, level('lab'));
  piece(7, 5, 6, 6, level('lab'));
  // Lower the surgeon roof by a screen-pixel-sized step so its wall cap cannot
  // peek through when the hospital is viewed from outside.
  piece(-5, 5, 6, 6, level('therapist'), 2.62);
  piece(1, 11, 6, 6, level('procedure'));
  piece(7, 11, 6, 6, level('procedure'));
  piece(-5, 11, 6, 6, level('ophthalmology'));
  // The lift lobby already exists before the repair is purchased. It must
  // always count as indoors; otherwise approaching the broken lift toggles the
  // outdoor privacy mode and hides the lift in front of the player.
  piece(1, 17, 6, 6);
  piece(11, -5, 10, 6, level('emergency'));
  piece(13, 0, 6, 4, level('emergency'));
  // A purchased lift adds only an exterior upper-storey shell. Split every
  // rectangle edge into short sections so shared room edges can be omitted and
  // the result follows the current hospital footprint without copying rooms.
  hospitalSecondFloorShellGroup = new THREE.Group();
  hospitalSecondFloorShellGroup.name = 'HospitalSecondFloorShell';
  const addEdge = (owner, side) => {
    const horizontal = side === 'north' || side === 'south';
    const length = horizontal ? owner.hw * 2 : owner.hd * 2;
    const count = Math.max(1, Math.ceil(length / 2));
    const segmentLength = length / count;
    for (let i = 0; i < count; i++) {
      const along = -length / 2 + segmentLength * (i + .5);
      const x = horizontal ? owner.x + along : owner.x + (side === 'east' ? owner.hw : -owner.hw);
      const z = horizontal ? owner.z + (side === 'north' ? owner.hd : -owner.hd) : owner.z + along;
      const rotation = side === 'south' ? 0 : side === 'north' ? Math.PI : side === 'east' ? -PI2 : PI2;
      // Reuse the exact first-floor GLB tile, including its panel seams, cap
      // profile and material, rather than approximating it with a plain box.
      const mesh = createWallTile(straightTpl, x, z, rotation, 2.58);
      hospitalSecondFloorShellGroup.add(mesh);
      hospitalSecondFloorShellSegments.push({ mesh, owner, side, x, z });
    }
  };
  for (const owner of hospitalPrivacyRoofPieces) {
    addEdge(owner, 'north'); addEdge(owner, 'south'); addEdge(owner, 'east'); addEdge(owner, 'west');
  }
  hospitalSecondFloorShellGroup.visible = false;
  scene.add(hospitalSecondFloorShellGroup);
  scene.add(hospitalPrivacyRoofGroup);
}

function updateHospitalPrivacyRoof(dt) {
  if (!hospitalPrivacyRoofGroup || !hospitalPrivacyRoofMaterial || !player) return;
  let indoors = false;
  for (const p of hospitalPrivacyRoofPieces) {
    const enabled = !!p.enabled();
    p.mesh.visible = enabled;
    // Slightly overlap neighbouring indoor rectangles. Exact room bounds left
    // a one-pixel seam in doorways where the roof briefly treated the player
    // as outdoors while crossing from one room to the next.
    if (enabled && Math.abs(player.position.x - p.x) < p.hw + .12 && Math.abs(player.position.z - p.z) < p.hd + .12) indoors = true;
  }
  const outside = elevatorFloor === 1 && !indoors;
  hospitalPrivacyOutside = outside;
  const hasUpperStorey = (hospitalSave.roomLevels.elevator || 0) > 0;
  // The first-floor roof remains at its own height and becomes a terrace where
  // level two is shorter. The upper facade/roof is synced from actual upstairs
  // wall tiles instead of repeating the full lower footprint.
  for (const p of hospitalPrivacyRoofPieces) p.mesh.position.y = p.roofY;
  if (hasUpperStorey && typeof syncHospitalSecondFloorExterior === 'function') syncHospitalSecondFloorExterior(outside);
  else if (hospitalSecondFloorShellGroup) hospitalSecondFloorShellGroup.visible = false;
  const target = outside ? 1 : 0;
  // Once the outdoor cover has finished fading in, render it as a truly
  // opaque surface. From the strip below the parking this roof occupies a
  // large part of the screen; keeping it in Three's transparent pass caused
  // heavy overdraw even though it looked opaque. Switch transparency back on
  // before fading indoors so the visual transition stays unchanged.
  if (!outside && !hospitalPrivacyRoofMaterial.transparent) {
    hospitalPrivacyRoofMaterial.transparent = true;
    hospitalPrivacyRoofMaterial.needsUpdate = true;
  }
  hospitalPrivacyRoofMaterial.opacity += (target - hospitalPrivacyRoofMaterial.opacity) * (1 - Math.exp(-(outside ? 30 : 35) * dt));
  if (outside && hospitalPrivacyRoofMaterial.opacity > .985 && hospitalPrivacyRoofMaterial.transparent) {
    hospitalPrivacyRoofMaterial.opacity = 1;
    hospitalPrivacyRoofMaterial.transparent = false;
    hospitalPrivacyRoofMaterial.needsUpdate = true;
  }
  hospitalPrivacyRoofGroup.visible = hospitalPrivacyRoofMaterial.opacity > .008;
  // The lift cabin rises above the room walls, so a flat privacy cover cannot
  // occlude it from an angled camera. Treat it as part of the hidden interior.
  // Keep the purchased lift alive while the privacy cover is transitioning.
  // Hiding it immediately on an outside/inside boundary made it look as if a
  // later room purchase had deleted the lift. Once the opaque roof is fully
  // covering the lobby it can safely be hidden to prevent it poking through.
  const liftFullyCovered = elevatorFloor === 1 && outside && hospitalPrivacyRoofMaterial.opacity > .985;
  if (elevatorProp) elevatorProp.visible = !liftFullyCovered && (hospitalSave.roomLevels.elevator || 0) > 0;
  if (brokenElevatorProp) brokenElevatorProp.visible = !outside && !(hospitalSave.roomLevels.elevator > 0) && isLiftLobbyRevealed();
  // Tall ceiling-mounted equipment can rise above the flat privacy panel.
  // Hide only those tracked props while the hospital interior is covered.
  hospitalPrivacyTallProps.forEach(prop => { prop.visible = !outside; });
}

function buildHospitalGrounds(){
  if(hospitalGroundsGroup)return;
  hospitalGroundsGroup=new THREE.Group();hospitalGroundsGroup.name='HospitalGrounds';scene.add(hospitalGroundsGroup);
  // Lightweight procedural street surfaces replace the old flat world colour.
  // Two tiny generated textures keep draw calls and download size low on web.
  const makeSurfaceTexture=(kind)=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d');
    if(kind==='sidewalk'){
      ctx.fillStyle='#c9cdd0';ctx.fillRect(0,0,256,256);
      ctx.strokeStyle='rgba(151,159,165,.34)';ctx.lineWidth=2;
      for(let p=0;p<=256;p+=64){ctx.beginPath();ctx.moveTo(p,0);ctx.lineTo(p,256);ctx.stroke();ctx.beginPath();ctx.moveTo(0,p);ctx.lineTo(256,p);ctx.stroke();}
      ctx.strokeStyle='rgba(244,246,246,.24)';ctx.lineWidth=1;
      for(let p=2;p<256;p+=64){ctx.beginPath();ctx.moveTo(p,0);ctx.lineTo(p,256);ctx.stroke();ctx.beginPath();ctx.moveTo(0,p);ctx.lineTo(256,p);ctx.stroke();}
    }else{
      ctx.fillStyle='#778187';ctx.fillRect(0,0,256,256);
      // Deterministic fine aggregate: enough texture to stop the asphalt from
      // reading as a solid rectangle, but too subtle to shimmer at a distance.
      let seed=1847;const random=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};
      for(let i=0;i<1250;i++){
        const shade=random()>.52?255:35,alpha=.025+random()*.045;
        ctx.fillStyle=`rgba(${shade},${shade},${shade},${alpha})`;
        const size=.55+random()*1.15;ctx.fillRect(random()*256,random()*256,size,size);
      }
    }
    const texture=new THREE.CanvasTexture(canvas);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.encoding=THREE.sRGBEncoding;
    texture.minFilter=THREE.LinearMipmapLinearFilter;texture.magFilter=THREE.LinearFilter;return texture;
  };
  const sidewalkTexture=makeSurfaceTexture('sidewalk');sidewalkTexture.repeat.set(24,24);
  // Unlit materials are enough for flat ground and save a sizeable full-screen
  // lighting pass on mobile GPUs.
  const sidewalkMat=new THREE.MeshBasicMaterial({map:sidewalkTexture,color:0xffffff});
  const surface=(w,d,x,z,y,material)=>{const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,d),material);mesh.rotation.x=-PI2;mesh.position.set(x,y,z);mesh.receiveShadow=false;hospitalGroundsGroup.add(mesh);return mesh;};
  // Continuous tiled pavement. The parking keeps its own existing surface;
  // no additional public road is drawn across the campus.
  surface(88,88,4,4,-.016,sidewalkMat);

  const optimizedGroundMaterials=new Map();
  const optimizeGroundMaterial=material=>{
    if(Array.isArray(material))return material.map(optimizeGroundMaterial);
    if(optimizedGroundMaterials.has(material))return optimizedGroundMaterials.get(material);
    const optimized=new THREE.MeshLambertMaterial({
      color:material?.color?.clone?.()||new THREE.Color(0xffffff),map:material?.map||null,
      alphaMap:material?.alphaMap||null,transparent:!!material?.transparent,
      opacity:material?.opacity??1,alphaTest:material?.alphaTest||0,side:material?.side??THREE.FrontSide,
      vertexColors:!!material?.vertexColors,emissive:material?.emissive?.clone?.()||new THREE.Color(0x000000),
      emissiveMap:material?.emissiveMap||null,
    });
    optimizedGroundMaterials.set(material,optimized);return optimized;
  };
  const addInstancedPlacements=(source,placements,baseScale=1,stretch=false,label='Environment',verticalScale=1)=>{
    source.updateMatrixWorld(true);
    const sourceMeshes=[];
    source.traverse(object=>{if(object.isMesh)sourceMeshes.push(object);});
    const position=new THREE.Vector3(),quaternion=new THREE.Quaternion(),scaleVector=new THREE.Vector3();
    const rootMatrix=new THREE.Matrix4(),instanceMatrix=new THREE.Matrix4();
    const yAxis=new THREE.Vector3(0,1,0);
    // Spatial chunks preserve frustum culling. A single campus-wide instance
    // batch would draw every tree whenever only one of them touched the camera.
    const chunks=new Map();
    placements.forEach(p=>{const key=`${Math.floor(p[0]/14)}:${Math.floor(p[2]/14)}`;if(!chunks.has(key))chunks.set(key,[]);chunks.get(key).push(p);});
    sourceMeshes.forEach((sourceMesh,index)=>{
      for(const [chunkKey,chunkPlacements] of chunks){
        const instanced=new THREE.InstancedMesh(sourceMesh.geometry,optimizeGroundMaterial(sourceMesh.material),chunkPlacements.length);
        instanced.name=`${label}_${index}_${chunkKey}`;
        instanced.castShadow=false; instanced.receiveShadow=false;
        chunkPlacements.forEach((p,instanceIndex)=>{
          const uniform=(p[4]||1)*baseScale;
          position.set(p[0],p[1]||0,p[2]);
          quaternion.setFromAxisAngle(yAxis,p[3]||0);
          scaleVector.set(stretch?uniform*(p[5]||1):uniform,uniform*verticalScale,stretch?uniform*(p[6]||1):uniform);
          rootMatrix.compose(position,quaternion,scaleVector);
          instanceMatrix.multiplyMatrices(rootMatrix,sourceMesh.matrixWorld);
          instanced.setMatrixAt(instanceIndex,instanceMatrix);
        });
        instanced.instanceMatrix.needsUpdate=true;
        if(instanced.computeBoundingBox)instanced.computeBoundingBox();
        if(instanced.computeBoundingSphere)instanced.computeBoundingSphere();
        instanced.updateMatrix(); instanced.matrixAutoUpdate=false;
        const chunkCenter=chunkPlacements.reduce((sum,p)=>{sum.x+=p[0];sum.z+=p[2];return sum;},{x:0,z:0});
        chunkCenter.x/=chunkPlacements.length;chunkCenter.z/=chunkPlacements.length;
        const key=label.toLowerCase();
        let cullDistance=140;
        if(key.includes('grass_a')||key.includes('grass_b'))cullDistance=60;
        else if(key.includes('flower'))cullDistance=70;
        else if(key.includes('bush')||key.includes('trashcan')||key.includes('cobble'))cullDistance=100;
        else if(key.includes('bench')||key.includes('lantern')||key.includes('hedge'))cullDistance=120;
        else if(key.includes('floor_grass'))cullDistance=37;
        instanced.userData.groundChunkX=chunkCenter.x;instanced.userData.groundChunkZ=chunkCenter.z;
        instanced.userData.groundCullDistance=cullDistance;
        instanced.userData.groundAlwaysVisible=key.includes('floor_grass');
        outdoorGroundCullObjects.push(instanced);
        hospitalGroundsGroup.add(instanced);
      }
    });
  };
  const loadGroundAsset=(name,placements,scale=1)=>loader.load(`Models/environment/kenney/${name}.glb?v=1`,g=>{
    addInstancedPlacements(g.scene,placements,scale,false,`Ground_${name}`);
  },undefined,e=>console.error(`Ground asset ${name}`,e));
  // Original CC0 Tiny Treats Pretty Park models.  Keep the source directory
  // intact so its texture atlas and licence always travel with the game.
  const tinyParkRoot='Models/environment/tiny-treats-pretty-park/Tiny_Treats_Pretty_Park_1.0/Assets/gltf';
  const loadParkAsset=(name,placements,scale=1)=>loader.load(`${tinyParkRoot}/${name}.gltf?v=1`,g=>{
    // Grass tiles are visual surfaces, not raised platforms. Compress only
    // their vertical axis so the visible green edge is roughly one pixel.
    const verticalScale=name==='floor_grass_sliced_base'?.01:1;
    addInstancedPlacements(g.scene,placements,scale,true,`Park_${name}`,verticalScale);
  },undefined,e=>console.error(`Tiny Treats park asset ${name}`,e));
  // Green islands use the pack's own grass-floor mesh; every visible prop in
  // the yard now comes from the downloaded set.
  loadParkAsset('floor_grass_sliced_base',[
    [-7.2,.003,-15.0,0,1,3.0,5.5],[5.2,.003,-15.0,0,1,3.0,5.5],
    [-24,.003,-16,0,4],[-16,.003,-16,0,4],
    [-24,.003,-8,0,4],[-16,.003,-8,0,4],
    [-24,.003,0,0,4],[-16,.003,0,0,4],
    [-24,.003,8,0,4],[-16,.003,8,0,4],[-8,.003,8,0,4],
    [-24,.003,16,0,4],[-16,.003,16,0,4],[-8,.003,16,0,4],[0,.003,16,0,4],[8,.003,16,0,4],[16,.003,16,0,4],[24,.003,16,0,4],[32,.003,16,0,4],
    [-24,.003,24,0,4],[-16,.003,24,0,4],[-8,.003,24,0,4],[0,.003,24,0,4],[8,.003,24,0,4],[16,.003,24,0,4],[24,.003,24,0,4],[32,.003,24,0,4],
    [-24,.003,32,0,4],[-16,.003,32,0,4],[-8,.003,32,0,4],[0,.003,32,0,4],[8,.003,32,0,4],[16,.003,32,0,4],[24,.003,32,0,4],[32,.003,32,0,4],
    [32,.003,7,0,1,2.3,7.3],[31.5,.003,-15.2,0,1,3.7,2.4]
  ]);
  loadParkAsset('tree_large',[
    [-9.3,0,-16.2,.2,1.05],[-7.2,0,-12.4,-.4,.9],[7.3,0,-16.2,-.2,1.05],[5.2,0,-12.4,.4,.9],
    [-22,0,-15,.2,.98],[-23,0,-7,-.3,1.05],[-22,0,2,.25,1.0],[-23,0,10,-.3,1.05],[-22,0,17,.35,.96],
    [14,0,18.4,.35,1.0],[24,0,18.4,-.15,1.05],
    [-22,0,27,.25,.95],[-10,0,31,-.3,1.0],[2,0,26,.2,.92],[15,0,32,-.2,1.0],[27,0,27,.3,.96],
    [29,0,-15.5,.25,.95],[33,0,-14.8,-.25,1.0]
  ],1.05);
  loadParkAsset('tree',[
    [-7.8,0,-15,.2,1.0],[-9.3,0,-11.8,-.4,.9],[5.8,0,-15,-.2,1.0],[7.3,0,-11.8,.4,.9],
    [-17.5,0,-12,-.25,.92],[-18,0,-4,.3,.95],[-17.5,0,5,-.2,.92],[-18,0,14,.3,.95],
    [5,0,18.4,-.35,.95],[19,0,18.4,.2,1.0],[31,0,-16.2,.2,.95]
    ,[-16,0,25,-.2,.9],[-4,0,33,.25,.92],[9,0,27,-.25,.9],[21,0,33,.2,.92],[33,0,25,-.2,.9]
  ],1.15);
  loadParkAsset('bush_large',[
    [-9.2,0,-13],[-6.5,0,-16.5],[7.2,0,-13],[4.5,0,-16.5],
    [-20,0,-17],[-20,0,-9],[-20,0,0],[-20,0,8],[-20,0,17],
    [31.4,0,0],[32.5,0,8],[27.5,0,-14.4],[32,0,-16.4]
  ],1.05);
  loadParkAsset('bush',[
    [-6.3,0,-14],[-9.3,0,-10.7],[4.3,0,-14],[7.3,0,-10.7],
    [-15.5,0,-15],[-16,0,-7],[-15.5,0,2],[-16,0,10],[-15.5,0,17],
    [31.5,0,4],[32.4,0,12],[29,0,-14],[33,0,-16]
  ],1.15);
  loadParkAsset('hedge_straight_long',[
    [-8.7,0,-19.5,0,.72],[-5.8,0,-19.5,0,.72],[3.8,0,-19.5,0,.72],[6.7,0,-19.5,0,.72],[-10.15,0,-15,PI2,2.2],[8.15,0,-15,PI2,2.2],
    [14,0,16.55,0,1.7],[21,0,16.55,0,1.7],[29.5,0,7,PI2,1.7],[34.5,0,7,PI2,1.7]
  ],1);
  loadParkAsset('street_lantern',[
    [-10,0,-17.2,0],[-10,0,-10,Math.PI],[-4,0,-18.2,0],[2,0,-18.2,0],[8,0,-17.2,0],[8,0,-10,Math.PI],
    [-24,0,-10,0],[-24,0,5,0],[-22,0,16,0],[10,0,15,0],[24,0,15,0],[28,0,-11,Math.PI],[33,0,-18,0]
  ],.82);
  loadParkAsset('bench',[
    [-5.2,0,-14.5,PI2,.9],[3.2,0,-14.5,-PI2,.9],[-11.5,0,-10,Math.PI,.9],[-13,0,7,-PI2,.9],[28,0,-10.5,0,.9],
    [-18.5,0,-1,PI2,.9],[-18.5,0,17,PI2,.9],[-7,0,15.4,0,.9],[7,0,15.4,0,.9],[21,0,15.4,0,.9],[28.5,0,5,PI2,.9]
  ]);
  // Keep the right-side bins visually separate from their neighbouring
  // benches; they previously overlapped and read as one combined prop.
  loadParkAsset('trashcan',[[-5.0,0,-13.1],[3.0,0,-13.1],[-12.5,0,-9],[-13,0,6],[23,0,14.2],[30,0,3.7]],.72);
  loadParkAsset('fountain',[[-1,0,-14.2,0,.92]],1);
  // The flower beside the main lift gets its own readable patch rather than
  // spawning through the nearby tree trunk.
  loadParkAsset('flower_A',[[-9.2,0,-14],[-7.7,0,-16],[-15,0,-4],[-17,0,12],[3.45,0,18.2],[18,0,18.2],[31.5,0,5],[29,0,-15]],2.0);
  loadParkAsset('flower_B',[[-8,0,-12],[-9.2,0,-16],[-17,0,0],[-15,0,15],[11,0,18.7],[25,0,18.7],[32.4,0,11],[31,0,-16]],2.2);
  loadParkAsset('grass_A',[[-9.3,0,-15],[-7.5,0,-11],[-16,0,-6],[15,0,18.5],[31.8,0,2],[28,0,-16]],1.25);
  loadParkAsset('cobble_stones_large',[
    [-1,0.018,-9.2,0,.92],[-1,0.018,-11.0,0,.92],
    [-2.6,0.018,-12.1,.45,.88],[-3.4,0.018,-14.0,PI2,.88],[-2.7,0.018,-15.9,-.45,.88],
    [.6,0.018,-12.1,-.45,.88],[1.4,0.018,-14.0,PI2,.88],[.7,0.018,-15.9,.45,.88],
    [-1,0.018,-17.2,0,.92],[-1,0.018,-19.1,0,.92],[-1,0.018,-20.4,0,.82]
  ]);
  // A low planted strip follows the front hospital wall.  The main entrance
  // and the ambulance opening remain clear.
  loadParkAsset('bush',[
    [-5.1,0,-8.65,0,.78],[-3.8,0,-8.65,0,.82],[-2.5,0,-8.65,0,.76],
    [1.0,0,-8.65,0,.76],[2.4,0,-8.65,0,.82],[3.8,0,-8.65,0,.78],[5.0,0,-8.65,0,.75]
  ],1.0);
  // The former public road was removed. Do not keep its sign, traffic lights
  // or cars hidden below the parking where they waste draw calls.
}

function updateOutdoorGroundCulling(dt){
  if(!player||!outdoorGroundCullObjects.length)return;
  outdoorGroundCullTimer-=dt;if(outdoorGroundCullTimer>0)return;
  outdoorGroundCullTimer=.12;
  const indoorPenalty=hospitalPrivacyOutside?0:8;
  // Keep every decoration in front of the camera available to Three.js' own
  // frustum culler. We only switch off chunks that are safely behind it; this
  // avoids visible popping at the sides of the screen.
  camera.updateMatrixWorld();
  camera.getWorldDirection(outdoorGroundCameraForward);
  outdoorGroundCameraForward.y=0;
  outdoorGroundCameraForward.normalize();
  for(const object of outdoorGroundCullObjects){
    // Terrain tiles form the visible world surface. Distance-culling them
    // exposes the flat fallback plane underneath, so only decorative props
    // continue to use the lightweight distance culler.
    if(object.userData.groundAlwaysVisible){object.visible=true;continue;}
    const dx=player.position.x-object.userData.groundChunkX,dz=player.position.z-object.userData.groundChunkZ;
    const limit=Math.max(50,object.userData.groundCullDistance-indoorPenalty);
    const distanceSq=dx*dx+dz*dz;
    outdoorGroundToChunk.set(
      object.userData.groundChunkX-camera.position.x,
      0,
      object.userData.groundChunkZ-camera.position.z
    );
    const cameraDistanceSq=outdoorGroundToChunk.lengthSq();
    if(cameraDistanceSq>0.001)outdoorGroundToChunk.multiplyScalar(1/Math.sqrt(cameraDistanceSq));
    const safelyBehindCamera=cameraDistanceSq>16*16&&outdoorGroundCameraForward.dot(outdoorGroundToChunk)<-.35;
    // Five-times-larger ranges make distance removal practically invisible on
    // the current map; the small hysteresis is retained for future expansion.
    object.visible=!safelyBehindCamera&&distanceSq<=(limit+(object.visible?4:0))**2;
  }
}

function placeWall(template, x, z, ry, y = 0) {
  const outer = createWallTile(template, x, z, ry, y);
  scene.add(outer);
  return outer;
}

// Rooms open by removing their solid wall insert.  The old Doorway GLB is not
// used in the new layout, but keeping a hidden group preserves the existing
// upgrade references without ever leaving a frame in the world.
function placeHiddenDoorway(template, x, z, ry) {
  const doorway = placeWall(template, x, z, ry);
  doorway.visible = false;
  return doorway;
}

function wallRun(tpl, x0, z0, x1, z1, ry) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n   = Math.round(len / 2);
  const dx  = (x1 - x0) / len;
  const dz  = (z1 - z0) / len;
  const walls = [];
  for (let i = 0; i < n; i++) {
    walls.push(placeWall(tpl, x0 + dx * (i + 0.5) * 2, z0 + dz * (i + 0.5) * 2, ry));
  }
  return walls;
}

function loadProp(path, cb) {
  loader.load(path, g => {
    g.scene.traverse(o => { if (o.isMesh) { o.material = matWall; o.castShadow = false; } });
    cb(g.scene);
  }, undefined, e => console.error(path, e));
}

function buildEmergencyArrivalExtension() {
  if (emergencyArrivalGroup) return;
  emergencyExteriorGroup = new THREE.Group();
  emergencyExteriorGroup.name = 'PermanentEmergencyStreet';
  scene.add(emergencyExteriorGroup);
  emergencyArrivalGroup = new THREE.Group();
  emergencyArrivalGroup.name = 'EmergencyArrivalExtension';
  scene.add(emergencyArrivalGroup);
  // This wing sits screen-left of reception, directly below the therapist.
  // It deliberately uses the same oak floor as the main hall.
  // The ambulance bay is wider than the original six-metre room, leaving a
  // proper indoor turning area between the stretcher, street gate and lift.
  emergencyArrivalFloor = floor(OAK, 11, -5, 10, 6, 10, 6);
  // A narrow external annex runs along the outside of the therapist wall. The
  // transfer lift lives here, so its cabin never occupies the doctor's room.
  emergencyArrivalAnnexFloor = floor(OAK, 13, 0, 6, 4, 6, 4);

  const wall = (x,z,ry=0) => { const w=createWallTile(straightTpl,x,z,ry); emergencyArrivalGroup.add(w); return w; };
  emergencyArrivalBottomWalls=[7,9,11,13,15].map(x=>wall(x,-8,Math.PI));
  roomLowerWallFades.push({
    walls: emergencyArrivalBottomWalls,
    minX: 6,
    maxX: 16,
    wallZ: -8,
    useOwnBounds: true,
  });
  // roomA is a prerequisite for the emergency wing, so its existing x=7/9
  // facade already closes this edge. Duplicating those two tiles here left an
  // opaque copy behind when the therapist wall itself faded.
  // The annex shares the therapist's existing x=10 wall and adds only its own
  // outer side; this avoids doubled walls inside the original hospital.
  for(const z of[-7,-3,-1,1]) wall(16,z,-PI2);
  for(const z of[-1,1]) wall(10,z,PI2);
  // The lift is centred in the upper exterior wall, with one full wall tile
  // on either side so its shaft reads as part of the room.
  wall(11,2,0); wall(15,2,0);
  // A clean teal portal makes the ambulance entrance readable without adding
  // another closed door that would obstruct the future stretcher route.
  const white=new THREE.MeshStandardMaterial({color:0xf5f8f7,roughness:.72});
  const teal=new THREE.MeshStandardMaterial({color:0x29aebc,roughness:.48});
  const red=new THREE.MeshStandardMaterial({color:0xe84d52,roughness:.5});
  const dark=new THREE.MeshStandardMaterial({color:0x263942,roughness:.52});
  const glass=new THREE.MeshStandardMaterial({color:0x75c8da,roughness:.2,metalness:.08,transparent:true,opacity:.82});
  const add=(geo,mat,x,y,z,parent=emergencyArrivalGroup,ry=0)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.rotation.y=ry;parent.add(m);return m;};
  // Matching teal portals mark the route from reception and the street.
  for(const x of[6,16]){
    add(new THREE.BoxGeometry(.18,2.35,.16),teal,x,1.18,-6.02);
    add(new THREE.BoxGeometry(.18,2.35,.16),teal,x,1.18,-3.98);
    add(new THREE.BoxGeometry(.20,.18,2.20),teal,x,2.28,-5);
  }
  // Reuse the hospital's real sliding entrance at the street opening. Rotating
  // it by 90° aligns the gate with the side wall facing the parked ambulance.
  if(doorTpl){
    const streetGate=doorTpl.clone(true);streetGate.name='EmergencyStreetGate';
    streetGate.position.set(16,0,-5);streetGate.rotation.y=-PI2;
    emergencyArrivalGroup.add(streetGate);
    // MainEntranceDoor uses Door_Left / Door_Right (the lift uses different
    // node names). Keep this exterior gate fully open until ambulance arrivals
    // are wired to its proximity sensor.
    const gateLeft=streetGate.getObjectByName('Door_Left');
    const gateRight=streetGate.getObjectByName('Door_Right');
    if(gateLeft&&gateRight){gateLeft.position.x=-.55;gateRight.position.x=.55;}
  }
  // A projecting emergency canopy, illuminated cross and protective bollards
  // make the street entrance read as an ambulance unloading bay.
  add(new THREE.BoxGeometry(1.34,.16,2.80),teal,16.55,2.42,-5);
  add(new THREE.BoxGeometry(1.42,.07,2.92),white,16.55,2.52,-5);
  add(new THREE.BoxGeometry(.07,.18,.68),red,16.72,2.16,-5);
  add(new THREE.BoxGeometry(.07,.68,.18),red,16.72,2.16,-5);
  for(const z of[-6.38,-3.62]){
    add(new THREE.CylinderGeometry(.11,.13,.76,14),teal,16.55,.38,z);
    add(new THREE.CylinderGeometry(.12,.12,.10,14),white,16.55,.80,z);
  }

  // The street and marked ambulance parking exist before the room is bought.
  const bayAsphalt=new THREE.MeshStandardMaterial({color:0x56626a,roughness:.96});
  const bayPaint=new THREE.MeshStandardMaterial({color:0xf1f3ef,roughness:.72});
  add(new THREE.PlaneGeometry(9,8),bayAsphalt,20.4,.004,-5,emergencyExteriorGroup,0).rotation.x=-PI2;
  // Transverse bays face the hospital, with a continuous driving aisle on
  // the outer side. The centre bay remains aligned with ambulance unloading.
  for(const z of [-8.5,-6.2,-3.8,-1.5])add(new THREE.BoxGeometry(5.8,.02,.10),bayPaint,19.1,.025,z,emergencyExteriorGroup);
  add(new THREE.BoxGeometry(.10,.02,7),bayPaint,16.25,.025,-5,emergencyExteriorGroup);
  const curbMat=new THREE.MeshStandardMaterial({color:0xc9cecb,roughness:.9});
  for(const z of [-8.85,-1.15]){
    add(new THREE.BoxGeometry(8.9,.10,.19),curbMat,20.4,.025,z,emergencyExteriorGroup);
  }
  // Dashed aisle guide and a clean blue parking sign at the upper edge.
  for(let z=-8;z<-1.5;z+=1.2)add(new THREE.BoxGeometry(.07,.015,.55),bayPaint,23.3,.025,z,emergencyExteriorGroup);
  const signCanvas=document.createElement('canvas');signCanvas.width=128;signCanvas.height=128;
  const signCtx=signCanvas.getContext('2d');signCtx.fillStyle='#367f9d';signCtx.fillRect(0,0,128,128);
  signCtx.strokeStyle='#f4f8f6';signCtx.lineWidth=6;signCtx.strokeRect(5,5,118,118);
  signCtx.fillStyle='#fff';signCtx.font='bold 94px Arial';signCtx.textAlign='center';signCtx.fillText('P',64,99);
  const signMat=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(signCanvas),side:THREE.DoubleSide});
  add(new THREE.CylinderGeometry(.035,.035,1.6,10),curbMat,24.5,.8,-1.3,emergencyExteriorGroup);
  add(new THREE.PlaneGeometry(.65,.65),signMat,24.5,1.65,-1.3,emergencyExteriorGroup);

  // Low-poly ambulance: long axis points toward the emergency opening, with
  // rear doors nearest the room and enough clearance for the stretcher.
  const ambulance=emergencyAmbulance=new THREE.Group();ambulance.name='EmergencyAmbulance';ambulance.position.set(20.5,0,-5);ambulance.rotation.y=PI2;emergencyArrivalGroup.add(ambulance);
  add(new THREE.BoxGeometry(2.18,1.48,3.75),white,0,1.05,0,ambulance);
  add(new THREE.BoxGeometry(2.20,.22,3.78),red,0,1.02,0,ambulance);
  add(new THREE.BoxGeometry(1.92,.70,1.05),white,0,.78,2.18,ambulance);
  add(new THREE.BoxGeometry(1.68,.46,.05),glass,0,1.25,2.71,ambulance);
  add(new THREE.BoxGeometry(.82,.88,.06),white,-.48,1.12,-1.90,ambulance);
  add(new THREE.BoxGeometry(.82,.88,.06),white,.48,1.12,-1.90,ambulance);
  add(new THREE.BoxGeometry(.07,.62,.07),red,0,1.25,-1.95,ambulance);
  add(new THREE.BoxGeometry(.58,.07,.07),red,0,1.25,-1.96,ambulance);
  for(const x of[-.78,.78])for(const z of[-1.18,1.48]){const wheel=add(new THREE.CylinderGeometry(.34,.34,.22,18),dark,x,.42,z,ambulance,PI2);wheel.rotation.z=PI2;}
  add(new THREE.BoxGeometry(.42,.16,.22),new THREE.MeshStandardMaterial({color:0x4bc4e8,emissive:0x164a62}),-.34,1.91,-.30,ambulance);
  add(new THREE.BoxGeometry(.42,.16,.22),new THREE.MeshStandardMaterial({color:0xef5962,emissive:0x641a20}),.34,1.91,-.30,ambulance);
  // Replace the lightweight fallback above with the bundled CC0 Pixor model.
  // Keeping the fallback until loading completes avoids an empty road on slow
  // devices or when the asset cache has not warmed yet.
  loader.load('Models/vehicles/PixorAmbulance.glb?v=2', gltf => {
    ambulance.clear();
    const model=gltf.scene; model.scale.setScalar(.90); ambulance.add(model);
    const clip=THREE.AnimationClip.findByName(gltf.animations,'Lights')||gltf.animations[0];
    if(clip){emergencyAmbulanceMixer=new THREE.AnimationMixer(model);emergencyAmbulanceMixer.clipAction(clip).play();}
  },undefined,error=>console.error('PixorAmbulance.glb',error));

  // First outdoor courtyard beyond the ambulance apron. It stays outside
  // x=24.8 so future hospital expansion can grow without swallowing it.
  const courtyard=new THREE.Group();courtyard.name='HospitalCourtyard';emergencyExteriorGroup.add(courtyard);
  const courtyardAdd=(geo,mat,x,y,z,ry=0)=>add(geo,mat,x,y,z,courtyard,ry);
  const courtyardParkRoot='Models/environment/tiny-treats-pretty-park/Tiny_Treats_Pretty_Park_1.0/Assets/gltf';
  const courtyardModel=(name,placements)=>loader.load(`${courtyardParkRoot}/${name}.gltf?v=1`,g=>placements.forEach(p=>{
    const model=g.scene.clone(true);model.position.set(p[0],p[1]||0,p[2]);model.rotation.y=p[3]||0;
    const s=p[4]||1;
    const sy=name==='floor_grass_sliced_base' ? s*.01 : s;
    model.scale.set(s*(p[5]||1),sy,s*(p[6]||1));courtyard.add(model);
  }),undefined,e=>console.error(`Courtyard asset ${name}`,e));
  courtyardModel('floor_grass_sliced_base',[[29.8,.006,-5,0,1,5,4]]);
  courtyardModel('tree_large',[[27,0,-2.25,0,1.05],[31,0,-7.6,.4,.92],[33,0,-2.35,-.3,1.1]]);
  courtyardModel('bush_large',[[27.8,0,-7.25],[30.2,0,-7.25],[32.2,0,-7.25]]);
  courtyardModel('bench',[[28.6,0,-2,0,.9]]);
  courtyardModel('street_lantern',[[25.7,0,-5.95,0,.82],[34,0,-5.95,Math.PI,.82]]);

  // Dedicated transfer lift. It occupies the missing centre tile of the upper
  // wall and opens directly into the emergency intake room.
  if(elevatorProp){
    emergencyLiftLower=elevatorProp.clone(true); emergencyLiftLower.name='EmergencyTransferLiftLower';
    emergencyLiftLower.position.set(13,0,2); emergencyLiftLower.rotation.y=0;
    emergencyArrivalGroup.add(emergencyLiftLower);
    setLiftDoors(emergencyLiftLower,0);
    add(new THREE.BoxGeometry(.16,2.48,.20),teal,11.72,1.24,1.98);
    add(new THREE.BoxGeometry(.16,2.48,.20),teal,14.28,1.24,1.98);
    add(new THREE.BoxGeometry(2.72,.16,.22),teal,13,2.40,1.98);
  }

  // Long rectangular ambulance stretcher with only softly rounded corners.
  emergencyStretcher=new THREE.Group();emergencyStretcher.name='EmergencyStretcher';emergencyStretcher.position.set(17.75,0,-5);emergencyStretcher.rotation.y=PI2;emergencyStretcher.scale.setScalar(.68);emergencyArrivalGroup.add(emergencyStretcher);
  const stretcherFrameMat=new THREE.MeshStandardMaterial({color:0xc1ced3,metalness:.48,roughness:.34});
  const stretcherPadMat=new THREE.MeshStandardMaterial({color:0x32b8c5,roughness:.58});
  const stretcherEdgeMat=new THREE.MeshStandardMaterial({color:0xe9f4f3,roughness:.42});
  const roundedStretcherGeometry=(width,length,radius,depth)=>{
    const s=new THREE.Shape(),x=width/2,z=length/2,r=Math.min(radius,x,z);
    s.moveTo(-x+r,-z);s.lineTo(x-r,-z);s.quadraticCurveTo(x,-z,x,-z+r);
    s.lineTo(x,z-r);s.quadraticCurveTo(x,z,x-r,z);s.lineTo(-x+r,z);
    s.quadraticCurveTo(-x,z,-x,z-r);s.lineTo(-x,-z+r);s.quadraticCurveTo(-x,-z,-x+r,-z);
    const g=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelSegments:2,bevelSize:.025,bevelThickness:.025,curveSegments:8});
    g.translate(0,0,-depth/2);g.rotateX(PI2);return g;
  };
  // Rounded teal cushion on a slim silver tubular chassis.
  add(roundedStretcherGeometry(1.08,2.82,.25,.07),stretcherFrameMat,0,.79,0,emergencyStretcher);
  add(roundedStretcherGeometry(.99,2.70,.24,.16),stretcherPadMat,0,.92,0,emergencyStretcher);
  const addStretcherTube=(ax,ay,az,bx,by,bz,r=.035,mat=stretcherFrameMat)=>{
    const a=new THREE.Vector3(ax,ay,az),b=new THREE.Vector3(bx,by,bz),dir=b.clone().sub(a);
    const tube=add(new THREE.CylinderGeometry(r,r,dir.length(),10),mat,(ax+bx)/2,(ay+by)/2,(az+bz)/2,emergencyStretcher);
    tube.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());return tube;
  };
  // Continuous rounded side rails, with low supports and open space beneath.
  for(const x of[-.59,.59]){
    const points=[new THREE.Vector3(x,.82,-1.36),new THREE.Vector3(x,1.07,-1.15),new THREE.Vector3(x,1.08,0),new THREE.Vector3(x,1.07,1.15),new THREE.Vector3(x,.82,1.36)];
    const rail=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),24,.035,8,false),stretcherFrameMat);
    emergencyStretcher.add(rail);
    for(const z of[-.86,.86])addStretcherTube(x,.78,z,x,1.07,z,.028);
    addStretcherTube(x,.78,-1.20,x,.78,1.20);
  }
  for(const x of[-.44,.44]){
    addStretcherTube(x,.26,-1.02,x,.26,1.02,.032);
    addStretcherTube(x,.26,-1.02,x,.77,.85,.032);
    addStretcherTube(x,.26,1.02,x,.77,-.85,.032);
    for(const z of[-1.02,1.02]){
      addStretcherTube(x,.14,z,x,.32,z,.035);
      const wheel=add(new THREE.CylinderGeometry(.115,.115,.075,16),dark,x,.125,z,emergencyStretcher);
      wheel.rotation.z=PI2;
      const hub=add(new THREE.CylinderGeometry(.044,.044,.082,12),stretcherFrameMat,x,.125,z,emergencyStretcher);
      hub.rotation.z=PI2;
    }
  }
  for(const z of[-1.02,1.02])addStretcherTube(-.44,.28,z,.44,.28,z,.03);
  // Keep the existing hand-contact location for both carrier animations.
  for(const x of[-.43,.43]){
    addStretcherTube(x,.79,-1.28,x,1.24,-1.91,.04);
    addStretcherTube(x,1.24,-1.76,x,1.24,-1.98,.055,dark);
  }
  addStretcherTube(-.43,1.24,-1.94,.43,1.24,-1.94,.035);
  addStretcherTube(-.53,.80,1.30,.53,.80,1.30,.035);
  emergencyPatient=new THREE.Group();emergencyPatient.name='EmergencyPatient';emergencyStretcher.add(emergencyPatient);
  const skin=new THREE.MeshStandardMaterial({color:0xc9825a,roughness:.78}),shirt=new THREE.MeshStandardMaterial({color:0x4da9b8,roughness:.72}),pants=new THREE.MeshStandardMaterial({color:0x355f83,roughness:.72});
  add(new THREE.CylinderGeometry(.22,.27,.72,12),shirt,0,1.15,.12,emergencyPatient,PI2);
  add(new THREE.SphereGeometry(.25,14,10),skin,0,1.18,-.55,emergencyPatient);
  add(new THREE.CylinderGeometry(.10,.10,.62,10),pants,-.16,1.13,.72,emergencyPatient,PI2);
  add(new THREE.CylinderGeometry(.10,.10,.62,10),pants,.16,1.13,.72,emergencyPatient,PI2);
  // Every ambulance arrival may use any of the hospital visitor skins.
  // Keeping the chosen path also makes the patient on the operating table
  // match the one that was visible on the stretcher.
  loadEmergencyStretcherPatientModel(nextVisitorModelPath());
  function loadEmergencyStretcherPatientModel(modelPath){
    emergencyPatientModelPath=modelPath||'Models/npc/ResidentNPC.glb';
    const token=++emergencyPatientLoadToken;
    createVisitorLoader().load(emergencyPatientModelPath+'?v=8',gltf=>{
      if(token!==emergencyPatientLoadToken)return;
    emergencyPatient.clear();
    const patient=gltf.scene;
    normalizeVisitorScale(patient,emergencyPatientModelPath);
    // Compensate for the stretcher parent's .68 scale so every skin keeps the
    // same visible size as an ordinary walking visitor.
    patient.scale.multiplyScalar(1/.68);
    // Head faces the player at the push handle; the longer bed now supports
    // the entire body. Lift and bias the pose toward the handle as requested.
    patient.position.set(0,1.04,1.20);
    patient.rotation.y=0;
    emergencyPatient.add(patient);
    const lie=THREE.AnimationClip.findByName(gltf.animations,'Lie');
    if(lie){
      emergencyPatientMixer=new THREE.AnimationMixer(patient);
      const action=emergencyPatientMixer.clipAction(lie);
      action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;action.play();
      // Start directly in the final lying pose instead of replaying the visible
      // stand-to-bed transition every time the mixer loops.
      action.time=Math.max(0,lie.duration-.001);action.paused=true;emergencyPatientMixer.update(0);
    }
    initStretcherPatientIdle(patient);
    },undefined,error=>console.error('Emergency patient failed to load',error));
  }
  window.loadEmergencyStretcherPatientModel=loadEmergencyStretcherPatientModel;
  // No permanent floor marker: the circular interaction UI appears only when
  // the player actually approaches the stretcher.
  emergencyPickupMarker=null;

  // Empty copies of the actual ambulance cart, including its rails and handles.
  for(const x of [8.0,11.0]){
    const parked=emergencyStretcher.clone(true);parked.name='EmergencyDecorStretcher';
    const occupant=parked.getObjectByName('EmergencyPatient');if(occupant)occupant.parent.remove(occupant);
    parked.position.set(x,0,-7.22);parked.rotation.y=PI2;parked.scale.setScalar(.68);
    emergencyArrivalGroup.add(parked);
  }
  const oakMat=new THREE.MeshStandardMaterial({color:0xc7a67e,roughness:.83});
  const ivoryMat=new THREE.MeshStandardMaterial({color:0xe7eeea,roughness:.75});
  const inkMat=new THREE.MeshStandardMaterial({color:0x315963,roughness:.7});
  const surface=(w,d,h,r,mat,x,y,z,parent=emergencyArrivalGroup)=>add(roundedStretcherGeometry(w,d,r,h),mat,x,y,z,parent);
  // Long nurse workstation: curved oak worktop, inset drawers and open knee space.
  const desk=new THREE.Group();desk.name='EmergencyNurseWorkstation';desk.position.set(8.0,0,-2.65);emergencyArrivalGroup.add(desk);
  surface(3.0,.86,.12,.22,oakMat,0,.93,0,desk);
  for(const x of[-1.02,1.02]){
    surface(.62,.66,.78,.10,ivoryMat,x,.46,0,desk);
    for(const y of[.27,.50,.73]){
      add(new THREE.BoxGeometry(.51,.18,.025),white,x,y,-.345,desk);
      add(new THREE.BoxGeometry(.17,.025,.035),inkMat,x,y,-.37,desk);
    }
  }
  surface(.40,.27,.035,.06,inkMat,-.42,1.02,.10,desk);
  add(new THREE.CylinderGeometry(.035,.035,.23,10),inkMat,-.42,1.14,.10,desk);
  surface(.74,.075,.43,.035,inkMat,-.42,1.43,.10,desk);
  add(new THREE.BoxGeometry(.63,.31,.012),teal,-.42,1.43,.055,desk);
  surface(.57,.22,.025,.035,inkMat,-.42,1.015,-.23,desk);
  for(let i=0;i<3;i++)surface(.34,.28,.035,.04,i===1?teal:white,.65,1.02+i*.04,-.05,desk);
  // Matching rounded supply console in the opposite corner.
  surface(1.45,.72,.83,.15,ivoryMat,14.8,.45,-7.25);
  surface(1.55,.80,.10,.18,oakMat,14.8,.92,-7.25);
  for(const x of[14.4,14.8,15.2]){
    surface(.29,.25,.07,.05,teal,x,1.02,-7.25);
    add(new THREE.CylinderGeometry(.07,.07,.22,12),white,x,1.16,-7.25);
  }
  const prop=(tpl,x,z,scale)=>{if(!tpl)return;const root=new THREE.Group();root.position.set(x,0,z);root.scale.setScalar(scale);root.add(tpl.clone(true));emergencyArrivalGroup.add(root);};
  prop(waterCoolerTpl,15.25,-2.72,.74);
  prop(plantTallTpl,6.55,-6.1,.64);
  // Wall-mounted supply shelf and clean medical cross above the storage console.
  for(const y of[1.45,1.95]){
    surface(1.45,.28,.06,.06,oakMat,14.8,y,-7.78);
    for(const x of[14.35,14.8,15.25])surface(.28,.18,.21,.04,ivoryMat,x,y+.14,-7.78);
  }
  add(new THREE.BoxGeometry(.46,.13,.035),teal,12.9,1.8,-7.84);
  add(new THREE.BoxGeometry(.13,.46,.035),teal,12.9,1.8,-7.84);

  emergencyArrivalGroup.visible = false;
  emergencyArrivalFloor.visible = false;
  emergencyArrivalAnnexFloor.visible = false;
}

function onEmergencyArrivalLevel(restoring=false) {
  if (!emergencyArrivalGroup) return;
  upgradeRoomContext = 'emergency';
  emergencyArrivalGroup.visible = true;
  emergencyArrivalFloor.visible = true;
  if(emergencyArrivalAnnexFloor) emergencyArrivalAnnexFloor.visible = true;
  if (receptionRightWalls[1]) receptionRightWalls[1].visible = false;
  // Clear the new side doorway while keeping a comfortable waiting area.
  if (bakeryRightSofa) { bakeryRightSofa.position.set(3.45,0,-6.20); bakeryRightSofa.rotation.y=-PI2; }
  if (bakeryRightSofaLongCollider) { bakeryRightSofaLongCollider.cx=3.45; bakeryRightSofaLongCollider.cz=-6.43; }
  if (bakeryRightSofaReturnCollider) { bakeryRightSofaReturnCollider.cx=3.05; bakeryRightSofaReturnCollider.cz=-5.27; }
  // The two right-hand waiting places belong to this corner sofa. Move their
  // logical anchors together with the model and immediately re-seat anyone
  // who was already waiting when the emergency wing was constructed.
  const emergencyMovedSeats=visitorWaitingSeats.slice(2,4);
  if(emergencyMovedSeats.length===2){
    emergencyMovedSeats[0].approach.set(2.55,0,-5.80);emergencyMovedSeats[0].seat.set(3.10,.53,-5.80);emergencyMovedSeats[0].ry=-PI2;
    emergencyMovedSeats[1].approach.set(2.55,0,-6.80);emergencyMovedSeats[1].seat.set(3.10,.53,-6.80);emergencyMovedSeats[1].ry=-PI2;
    visitors.filter(visitor=>emergencyMovedSeats.includes(visitor.seat)).forEach(visitor=>{
      if(visitor.phase==='waitingSeat'){
        visitor.poseTransition=null;
        visitor.model.position.copy(visitor.seat.seat);
        visitor.model.rotation.y=visitor.seat.ry;
        visitor.target.copy(visitor.model.position);
        visitor.path=[];visitor.pathIndex=0;
      }else if(visitor.phase==='toWaitingSeat'){
        setVisitorTarget(visitor,visitor.seat.approach);
      }else if(visitor.phase==='leavingWaitingSeat'){
        setVisitorExitLeg(visitor,visitor.seat.approach);
      }
    });
  }
  // Keep the cooler tight against the corner below the therapist room.  The
  // previous emergency layout left it in the middle of the side passage.
  if (receptionWaterCooler) receptionWaterCooler.position.set(5.52,0,-2.55);
  if (receptionWaterCoolerCollider) { receptionWaterCoolerCollider.cx=5.52; receptionWaterCoolerCollider.cz=-2.55; }
  revealUpgradeProps([...emergencyArrivalGroup.children], new THREE.Vector3(11, .35, -5));
  // On the actual purchase the bay starts empty. Three seconds later the
  // ambulance appears at the end of the road and drives into its parking bay.
  // Restoring an existing test save must not replay this opening arrival.
  if(!restoring&&emergencyAmbulance){
    emergencyAmbulance.visible=false;emergencyAmbulance.position.set(20.5,0,-18);emergencyAmbulance.rotation.y=0;
    emergencyAmbulanceState='away';emergencyAmbulanceTimer=0;emergencyAmbulanceReturnDelay=3;
    emergencyDeliveryComplete=true;emergencyDeliveryRoomId=null;emergencyDeliveryReservationActive=false;
    if(emergencyStretcher)emergencyStretcher.visible=false;
  }
  if(emergencyStretcher?.visible&&!emergencyStretcherCarried&&!emergencyUrgentPatient){
    if(!emergencyDeliveryRoomId)chooseEmergencyDeliveryRoom();
    prepareEmergencyUrgentPatient();
  }
}

const EMERGENCY_DELIVERY_ROOMS = {
  roomA: { floor:1, bounds:[4,10,-2,2], target:new THREE.Vector3(6.45,0,.55), wait:new THREE.Vector3(3.15,0,-1.0), park:new THREE.Vector3(6.45,0,.55), parkRY:0, name:'Терапевт' },
  lab: { floor:1, bounds:[4,10,2,8], target:new THREE.Vector3(6.45,0,6.40), wait:new THREE.Vector3(3.15,0,5.0), park:new THREE.Vector3(6.45,0,6.40), parkRY:0, name:'Анализы' },
  // Side-on hand-off keeps the player clear of the lower workstation chair.
  therapist: { floor:1, bounds:[-8,-2,2,8], target:new THREE.Vector3(-6.65,0,5.75), wait:new THREE.Vector3(-1.55,0,3.0), park:new THREE.Vector3(-6.65,0,5.75), parkRY:-PI2, name:'Хирург' },
  cardiology: { floor:2, bounds:[4,10,8,14], target:new THREE.Vector3(6.45,0,11.40), wait:new THREE.Vector3(3.55,0,11.0), park:new THREE.Vector3(6.45,0,11.40), parkRY:0, name:'Кардиолог' },
  xray: { floor:2, bounds:[-10,-2,8,18], target:new THREE.Vector3(-7.20,0,12.25), wait:new THREE.Vector3(-1.55,0,11.0), park:new THREE.Vector3(-7.20,0,12.25), parkRY:PI2, name:'Рентген' },
  // Operating theatres accept patients only from the ambulance stretcher.
  // Their hand-off points face the doors and leave the central aisle clear.
  surgeryOne: { floor:2, levelKey:'surgeryOne', surgery:true, bounds:[-8,-2,-8,-4], target:new THREE.Vector3(-4.85,0,-5.35), doctorTarget:new THREE.Vector3(-4.85,0,-5.35), wait:new THREE.Vector3(-5.0,0,-3.15), park:new THREE.Vector3(-5.0,0,-5.55), parkRY:PI2, patientAnchor:new THREE.Vector3(-3.00,1.18,-6.50), name:'Опер. №1' },
  surgeryTwo: { floor:2, levelKey:'surgeryTwo', surgery:true, bounds:[-2,4,-8,-4], target:new THREE.Vector3(1.15,0,-5.35), doctorTarget:new THREE.Vector3(1.15,0,-5.35), wait:new THREE.Vector3(1.0,0,-3.15), park:new THREE.Vector3(1.0,0,-5.55), parkRY:PI2, patientAnchor:new THREE.Vector3(3.00,1.18,-6.50), name:'Опер. №2' },
  surgeryThree: { floor:2, levelKey:'surgeryThree', surgery:true, bounds:[4,10,-8,-4], target:new THREE.Vector3(7.15,0,-5.35), doctorTarget:new THREE.Vector3(7.15,0,-5.35), wait:new THREE.Vector3(7.0,0,-3.15), park:new THREE.Vector3(7.0,0,-5.55), parkRY:PI2, patientAnchor:new THREE.Vector3(9.00,1.18,-6.50), name:'Опер. №3' },
};
function ensureEmergencyDeliveryGuides(){
  if(!emergencyParkingMarker){
    const canvas=document.createElement('canvas');canvas.width=256;canvas.height=512;const ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,256,512);
    // Open corner brackets mark the hand-off spot without covering the floor
    // with a large neon rectangle.
    ctx.strokeStyle='rgba(255,67,157,.96)';ctx.lineWidth=14;ctx.lineCap='round';ctx.lineJoin='round';
    const m=25,l=61,r=231,b=487;
    for(const points of[
      [[m,m+l],[m,m],[m+l,m]],[[r-l,m],[r,m],[r,m+l]],
      [[m,b-l],[m,b],[m+l,b]],[[r-l,b],[r,b],[r,b-l]],
    ]){ctx.beginPath();ctx.moveTo(...points[0]);ctx.lineTo(...points[1]);ctx.lineTo(...points[2]);ctx.stroke();}
    ctx.strokeStyle='rgba(255,255,255,.36)';ctx.lineWidth=3;
    ctx.beginPath();ctx.roundRect(24,24,208,464,38);ctx.stroke();
    const texture=new THREE.CanvasTexture(canvas);texture.minFilter=THREE.LinearFilter;
    emergencyParkingMarker=new THREE.Mesh(new THREE.PlaneGeometry(1.45,2.72),new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,opacity:.92,side:THREE.DoubleSide}));
    emergencyParkingMarker.rotation.x=-PI2;emergencyParkingMarker.position.y=.055;emergencyParkingMarker.visible=false;scene.add(emergencyParkingMarker);
  }
  if(!emergencyDestinationBadge){
    emergencyDestinationBadge=document.createElement('div');
    emergencyDestinationBadge.className='emergency-destination-marker';
    emergencyDestinationBadge.innerHTML='<img src="Textures/ui/markers/EmergencyDestinationMarker-v1.webp" alt=""><span class="edm-distance"></span>';
    document.body.appendChild(emergencyDestinationBadge);
  }
}
function updateEmergencyDeliveryGuides(room){
  ensureEmergencyDeliveryGuides();
  const visible=!!(emergencyStretcherCarried&&room&&!emergencyDeliveryAnimating);
  const sameFloor=visible&&elevatorFloor===(room?.floor||1);
  // The floor marker belongs only to the real hand-off point. On another
  // floor the lift is the current destination, so drawing the cabinet marker
  // at the same X/Z would misleadingly place it in the current scene.
  emergencyParkingMarker.visible=sameFloor;
  emergencyDestinationBadge.classList.toggle('show',visible);
  if(!visible){emergencyDestinationBadge.classList.remove('edge');return;}
  if(sameFloor){
    const markerScene=elevatorFloor===2?(makeUpstairsScene(),upstairsScene):scene;
    if(emergencyParkingMarker.parent!==markerScene)markerScene.add(emergencyParkingMarker);
    emergencyParkingMarker.position.x=room.park.x;emergencyParkingMarker.position.z=room.park.z;
    emergencyParkingMarker.rotation.z=-room.parkRY;
    const pulse=1+Math.sin(performance.now()*.005)*.035;emergencyParkingMarker.scale.setScalar(pulse);
  }
  const destination=sameFloor?room.park:nearestFloorTransferTarget();
  const projected=new THREE.Vector3(destination.x,2.45,destination.z).project(camera),W=innerWidth,H=innerHeight;
  const destinationDistance=Math.hypot(player.position.x-destination.x,player.position.z-destination.z);
  const distanceLabel=emergencyDestinationBadge.querySelector('.edm-distance');
  if(distanceLabel)distanceLabel.textContent=window.tMetres?.(Math.max(1,Math.round(destinationDistance)))||`${Math.max(1,Math.round(destinationDistance))} m`;
  // A projected point can technically be inside the viewport while hidden by
  // several rooms. Keep distant guidance on the edge until the player is near
  // enough to genuinely see the destination in the current room.
  const onScreen=destinationDistance<8&&projected.z>-1&&projected.z<1&&Math.abs(projected.x)<.88&&Math.abs(projected.y)<.80;
  let x=(projected.x*.5+.5)*W,y=(-projected.y*.5+.5)*H;
  if(onScreen){
    emergencyDestinationBadge.classList.remove('edge');
    y+=10*(window.worldIndicatorLayoutZoom||1);
  }else{
    let dx=projected.x*W*.5,dy=-projected.y*H*.5;
    // Projection flips when a destination is behind the camera. Reverse the
    // screen vector so the edge marker still points toward the real target.
    if(projected.z>1){dx=-dx;dy=-dy;}
    // Keep directional markers at the actual safe edge of the viewport. The
    // previous wide margin made them look like ordinary world-space badges.
    const markerMargin=76*(window.worldIndicatorLayoutZoom||1);
    const marginX=Math.min(markerMargin,W*.13),marginY=Math.min(markerMargin,H*.13);
    const edgeScale=Math.min((W*.5-marginX)/Math.max(.001,Math.abs(dx)),(H*.5-marginY)/Math.max(.001,Math.abs(dy)));
    x=W*.5+dx*edgeScale;
    y=H*.5+dy*edgeScale;
    const angle=Math.atan2(dy,dx)*180/Math.PI;
    emergencyDestinationBadge.classList.add('edge');
    emergencyDestinationBadge.style.setProperty('--destination-angle',`${Math.round(angle)}deg`);
  }
  positionScaledWorldBadge(emergencyDestinationBadge,x,y);
}
function chooseEmergencyDeliveryRoom(){
  const built=Object.keys(EMERGENCY_DELIVERY_ROOMS).filter(id=>{
    const room=EMERGENCY_DELIVERY_ROOMS[id],levelKey=room.levelKey||id;
    return (hospitalSave.roomLevels[levelKey]||0)>0;
  });
  const regularRooms=built.filter(id=>!EMERGENCY_DELIVERY_ROOMS[id].surgery);
  // An ambulance receives at most one OR option. Pick it strictly in room
  // order, skipping any theatre whose previous patient is still inside.
  // This prevents two stretchers from being assigned to the same table.
  const availableSurgery=['surgeryOne','surgeryTwo','surgeryThree'].find(id=>
    built.includes(id)&&!visitors.some(visitor=>visitor.emergencySurgeryRoomId===id)
  );
  let available=regularRooms.slice();
  if(availableSurgery)available.push(availableSurgery);
  emergencyDeliveryRoomId=available.length?available[Math.floor(Math.random()*available.length)]:null;
  if(!emergencyDeliveryRoomId){emergencyDeliveryReservationActive=false;return false;}
  emergencyDeliveryReservationActive=true;
  emergencyDeliveryTimer=0;
  return true;
}
function emergencyPickupDialogue(target,roomId,floor=1){
  const room=EMERGENCY_DELIVERY_ROOMS[roomId];if(!target||!room)return;
  const localizedRoom=window.t?.(`rooms.${roomId}`,room.name)||room.name;
  const lines=(window.tLines?.('urgentRoutes',[])||[]).map(line=>String(line).replace('{room}',localizedRoom));
  if(!lines.length)lines.push(`Urgent: take the patient to “${localizedRoom}”!`);
  sayHospital(target,lines[Math.floor(Math.random()*lines.length)],'urgent',floor,2700);
}
function prepareEmergencyUrgentPatient(){
  emergencyUrgentPatient=Math.random()<EMERGENCY_URGENT_CHANCE;
  emergencyUrgencyActive=emergencyUrgentPatient;
  emergencyUrgencyRemaining=EMERGENCY_URGENT_DURATION;
  emergencyUrgencyResultTimer=0;
  emergencyDeadlineEl?.classList.remove('show','world','target','critical');
}
function beginEmergencyStretcherEvaporation(){
  if(!emergencyStretcher||emergencyStretcherEvaporation)return;
  const materials=[];
  emergencyStretcher.traverse(node=>{
    if(!node.isMesh)return;
    if(!node.userData.evaporationMaterialReady){
      const source=Array.isArray(node.material)?node.material:[node.material];
      const cloned=source.map(material=>{
        const copy=material.clone();
        copy.userData.evapBaseTransparent=material.transparent;
        copy.userData.evapBaseOpacity=material.opacity;
        copy.userData.evapBaseDepthWrite=material.depthWrite;
        return copy;
      });
      node.material=Array.isArray(node.material)?cloned:cloned[0];
      node.userData.evaporationMaterialReady=true;
    }
    const nodeMaterials=Array.isArray(node.material)?node.material:[node.material];
    for(const material of nodeMaterials){
      material.transparent=true;material.depthWrite=false;material.opacity=material.userData.evapBaseOpacity??1;
      if(!materials.includes(material))materials.push(material);
    }
  });

  const count=34,positions=new Float32Array(count*3),velocities=new Float32Array(count*3),colors=new Float32Array(count*3);
  const teal=new THREE.Color(0x68eadc),pink=new THREE.Color(0xff6c9e);
  for(let i=0;i<count;i++){
    const j=i*3,color=i%3===0?pink:teal;
    positions[j]=(Math.random()-.5)*1.25;positions[j+1]=.18+Math.random()*.9;positions[j+2]=(Math.random()-.5)*2.45;
    velocities[j]=(Math.random()-.5)*.34;velocities[j+1]=.48+Math.random()*.62;velocities[j+2]=(Math.random()-.5)*.34;
    colors[j]=color.r;colors[j+1]=color.g;colors[j+2]=color.b;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  const particleMaterial=new THREE.PointsMaterial({size:.11,vertexColors:true,transparent:true,opacity:.95,depthWrite:false,blending:THREE.AdditiveBlending});
  const particles=new THREE.Points(geometry,particleMaterial);particles.renderOrder=32;
  const parent=emergencyStretcher.parent||scene;parent.add(particles);
  particles.position.copy(emergencyStretcher.position);particles.rotation.copy(emergencyStretcher.rotation);
  emergencyStretcherEvaporation={time:0,duration:.82,materials,particles,geometry,particleMaterial,velocities,
    basePosition:emergencyStretcher.position.clone(),baseScale:emergencyStretcher.scale.clone()};
}
function updateEmergencyStretcherEvaporation(dt){
  const state=emergencyStretcherEvaporation;if(!state)return;
  state.time+=dt;const p=THREE.MathUtils.clamp(state.time/state.duration,0,1),ease=p*p*(3-2*p);
  for(const material of state.materials)material.opacity=(material.userData.evapBaseOpacity??1)*Math.pow(1-p,1.35);
  emergencyStretcher.position.y=state.basePosition.y+.16*ease;
  emergencyStretcher.scale.copy(state.baseScale).multiplyScalar(1-.16*ease);
  const position=state.geometry.attributes.position.array;
  for(let i=0;i<position.length;i+=3){
    position[i]+=state.velocities[i]*dt;position[i+1]+=state.velocities[i+1]*dt;position[i+2]+=state.velocities[i+2]*dt;
  }
  state.geometry.attributes.position.needsUpdate=true;state.particleMaterial.opacity=Math.max(0,1-p);
  if(p<1)return;
  emergencyStretcher.visible=false;emergencyStretcher.position.copy(state.basePosition);emergencyStretcher.scale.copy(state.baseScale);
  for(const material of state.materials){
    material.opacity=material.userData.evapBaseOpacity??1;
    material.transparent=material.userData.evapBaseTransparent??false;
    material.depthWrite=material.userData.evapBaseDepthWrite??true;
  }
  state.particles.parent?.remove(state.particles);state.geometry.dispose();state.particleMaterial.dispose();
  emergencyStretcherEvaporation=null;
}
function expireEmergencyUrgentPatient(){
  if(!emergencyUrgentPatient||!emergencyUrgencyActive)return;
  const carrier=emergencyStretcherCarrier;
  const expiredRoomId=emergencyDeliveryRoomId;
  emergencyUrgencyActive=false;emergencyUrgencyRemaining=0;emergencyUrgencyResultTimer=1.35;
  emergencyStretcherCarried=false;emergencyStretcherCarrier=null;
  emergencyDeliveryAnimating=false;emergencyDeliveryAnimationTimer=0;emergencyDeliveryTimer=0;
  emergencyDeliveryReservationActive=false;emergencyDeliveryRoomId=null;emergencyDeliveryComplete=true;
  beginEmergencyStretcherEvaporation();
  if(emergencyStretcher){
    const missedAt=new THREE.Vector3();emergencyStretcher.getWorldPosition(missedAt);
    window.playSoundAt?.('missedStretcher',missedAt.x,missedAt.z,elevatorFloor,{maxDistance:7,volume:1});
  }
  hideZProg('emergency-pickup');hideZProg('emergency-deliver');updateEmergencyDeliveryGuides(null);
  emergencyDeadlineEl?.classList.remove('show','world','target','critical');
  // Do not blame the player when the timed stretcher was never picked up.
  // A phrase is shown only above the character who was actually carrying it.
  const missedSpeaker=carrier==='orderly'?emergencyOrderly?.model:(carrier==='player'?player:null);
  const missedFloor=carrier==='orderly'?(emergencyOrderly?.floor||1):elevatorFloor;
  if(missedSpeaker)sayHospital(missedSpeaker,window.t?.('missedUrgent','I did not make it…')||'I did not make it…','urgent',missedFloor,2400);
  if(carrier==='orderly'&&emergencyOrderly){
    emergencyOrderly.state=emergencyOrderly.floor===2?'returnLift':'returnHome';
    setEmergencyOrderlyPose(false);
    setEmergencyOrderlyPath(emergencyOrderlyReturnPath(expiredRoomId));
  }
  startEmergencyAmbulanceTrip();
}
function completeEmergencyUrgency(){
  if(!emergencyUrgentPatient)return;
  emergencyUrgencyActive=false;emergencyUrgencyResultTimer=1.35;
  emergencyDeadlineEl?.classList.remove('show','world','target','critical');
}
function updateEmergencyUrgency(dt){
  if(!emergencyDeadlineEl)return;
  if(emergencyUrgencyActive){
    emergencyUrgencyRemaining=Math.max(0,emergencyUrgencyRemaining-dt);
    if(emergencyUrgencyRemaining<=0){expireEmergencyUrgentPatient();return;}
  }else if(emergencyUrgencyResultTimer>0){
    emergencyUrgencyResultTimer=Math.max(0,emergencyUrgencyResultTimer-dt);
    emergencyDeadlineEl.classList.remove('show','world','target','critical');return;
  }else{
    emergencyDeadlineEl.classList.remove('show','world','target','critical');return;
  }
  const seconds=Math.ceil(emergencyUrgencyRemaining);
  if(emergencyDeadlineTimeEl)emergencyDeadlineTimeEl.textContent=String(seconds);
  emergencyDeadlineEl.classList.toggle('critical',emergencyUrgencyRemaining<=5);
  if(!emergencyStretcher?.visible){emergencyDeadlineEl.classList.remove('show','world','target','critical');return;}
  if(emergencyDeadlineDistanceEl){const distance=Math.max(1,Math.round(Math.hypot(player.position.x-emergencyStretcher.position.x,player.position.z-emergencyStretcher.position.z)));emergencyDeadlineDistanceEl.textContent=window.tMetres?.(distance)||`${distance} m`;}

  // Keep the timer just above the lying patient, within the stretcher's visual
  // height instead of floating far above the whole scene.
  emergencyUrgencyWorldPos.set(emergencyStretcher.position.x,1.12,emergencyStretcher.position.z);
  const projected=emergencyUrgencyWorldPos.project(camera),W=innerWidth,H=innerHeight;
  const screenX=(projected.x*.5+.5)*W,screenY=(-projected.y*.5+.5)*H;
  const urgentMargin=62*(window.worldIndicatorLayoutZoom||1);
  const onScreen=projected.z>-1&&projected.z<1&&screenX>urgentMargin&&screenX<W-urgentMargin&&screenY>urgentMargin&&screenY<H-urgentMargin;
  const closeToStretcher=!!player&&Math.hypot(player.position.x-emergencyStretcher.position.x,player.position.z-emergencyStretcher.position.z)<7.5;
  if(onScreen&&closeToStretcher){
    emergencyDeadlineEl.classList.add('show','world');emergencyDeadlineEl.classList.remove('target');
    positionScaledWorldBadge(emergencyDeadlineEl,screenX,screenY+2*(window.worldIndicatorLayoutZoom||1));
    return;
  }

  if(onScreen){
    emergencyDeadlineEl.classList.add('show','target');emergencyDeadlineEl.classList.remove('world');
    positionScaledWorldBadge(emergencyDeadlineEl,screenX,screenY-10*(window.worldIndicatorLayoutZoom||1));
    return;
  }

  emergencyDeadlineEl.classList.add('show');emergencyDeadlineEl.classList.remove('world','target');
  let dx=screenX-W*.5,dy=screenY-H*.5;
  if(projected.z>1){dx=-dx;dy=-dy;}
  const edgeMargin=76*(window.worldIndicatorLayoutZoom||1);
  const edgeScale=Math.min((W*.5-edgeMargin)/Math.max(.001,Math.abs(dx)),(H*.5-edgeMargin)/Math.max(.001,Math.abs(dy)));
  const x=W*.5+dx*edgeScale;
  const y=H*.5+dy*edgeScale;
  positionScaledWorldBadge(emergencyDeadlineEl,x,y);
  emergencyDeadlineEl.style.setProperty('--urgent-arrow-angle',`${Math.round(Math.atan2(dy,dx)*180/Math.PI)}deg`);
}
function isEmergencyRoomReserved(roomId){
  return emergencyDeliveryReservationActive&&emergencyDeliveryRoomId===roomId;
}
function startEmergencyAmbulanceTrip(){
  if(!emergencyAmbulance||emergencyAmbulanceState!=='parked')return;
  // The next arrival follows its own dispatch timer. It must not wait for the
  // current stretcher to reach a cabinet before the vehicle can return.
  emergencyAmbulanceReturnDelay=5+Math.random()*5;
  emergencyAmbulanceState='departing';emergencyAmbulanceTimer=0;
}
function resetEmergencyStretcherAfterArrival(){
  if(emergencyAmbulanceState!=='parked'||!emergencyDeliveryComplete||emergencyStretcherCarried||emergencyDeliveryAnimating||emergencyStretcherEvaporation||emergencyUrgencyResultTimer>0)return;
  emergencyDeliveryComplete=false;emergencyDeliveryRoomId=null;emergencyDeliveryReservationActive=false;emergencyPickupTimer=0;
  emergencyUrgentPatient=false;
  window.loadEmergencyStretcherPatientModel?.(nextVisitorModelPath());
  if(emergencyStretcher){emergencyArrivalGroup?.add(emergencyStretcher);emergencyStretcher.visible=true;emergencyStretcher.position.set(17.75,0,-5);emergencyStretcher.rotation.y=PI2;emergencyStretcher.scale.setScalar(.68);}
  if(emergencyPatient)emergencyPatient.visible=true;
  chooseEmergencyDeliveryRoom();
  prepareEmergencyUrgentPatient();
}
function updateEmergencyAmbulanceTrip(dt){
  if(!emergencyAmbulance)return;
  emergencyAmbulanceTimer+=dt;
  const turnToward=target=>{
    const delta=Math.atan2(Math.sin(target-emergencyAmbulance.rotation.y),Math.cos(target-emergencyAmbulance.rotation.y));
    emergencyAmbulance.rotation.y+=delta*(1-Math.exp(-4.5*dt));return Math.abs(delta);
  };
  if(emergencyAmbulanceState==='departing'){
    turnToward(Math.PI);
    if(emergencyAmbulanceTimer>.45)emergencyAmbulance.position.z-=6.0*dt;
    if(emergencyAmbulance.position.z<-18){emergencyAmbulance.position.z=-18;emergencyAmbulance.visible=false;emergencyAmbulanceState='away';emergencyAmbulanceTimer=0;}
  }else if(emergencyAmbulanceState==='away'){
    if(emergencyAmbulanceTimer>=emergencyAmbulanceReturnDelay){emergencyAmbulance.visible=true;emergencyAmbulance.position.set(20.5,0,-18);emergencyAmbulance.rotation.y=0;emergencyAmbulanceState='returning';emergencyAmbulanceTimer=0;}
  }else if(emergencyAmbulanceState==='returning'){
    emergencyAmbulance.position.z=Math.min(-5,emergencyAmbulance.position.z+5.2*dt);
    if(emergencyAmbulance.position.z>=-5){emergencyAmbulanceState='parking';emergencyAmbulanceTimer=0;}
  }else if(emergencyAmbulanceState==='parking'){
    const remaining=turnToward(PI2);
    if(remaining<.025||emergencyAmbulanceTimer>1.3){
      emergencyAmbulance.position.set(20.5,0,-5);emergencyAmbulance.rotation.y=PI2;emergencyAmbulanceState='parked';emergencyAmbulanceTimer=0;
    }
  }
  resetEmergencyStretcherAfterArrival();
}
// Additive motion always starts from the captured lying pose; no drift.
let stretcherPatientIdle=null;
function initStretcherPatientIdle(model){
  const bones={};
  for(const name of ['head','neck','upper_arm.L','upper_arm.R','forearm.L','forearm.R']){
    const bone=model.getObjectByName(name);if(bone)bones[name]={bone,base:bone.quaternion.clone()};
  }
  stretcherPatientIdle={model,bones,time:0};
}
function updateStretcherPatientIdle(dt){
  const state=stretcherPatientIdle;if(!state)return;
  const {model,bones}=state;
  for(const entry of Object.values(bones))entry.bone.quaternion.copy(entry.base);
  if(!emergencyStretcher?.visible)return;
  state.time+=dt;const t=state.time;
  // Bring each hand toward the bed centre in world space, avoiding assumptions
  // about the mirrored left/right bone axes.
  for(const side of ['L','R']){
    const arm=bones['upper_arm.'+side]?.bone;
    const hand=model.getObjectByName('hand.'+side);
    if(!arm||!hand)continue;
    model.updateWorldMatrix(true,true);
    const origin=arm.getWorldPosition(new THREE.Vector3());
    const tip=hand.getWorldPosition(new THREE.Vector3());
    const local=emergencyStretcher.worldToLocal(tip.clone());
    local.x*=.45;local.y+=.025*Math.sin(t*1.3+(side==='L'?0:2));
    const target=emergencyStretcher.localToWorld(local);
    const delta=new THREE.Quaternion().setFromUnitVectors(tip.sub(origin).normalize(),target.sub(origin).normalize());
    const parentQ=arm.parent.getWorldQuaternion(new THREE.Quaternion());
    arm.quaternion.premultiply(parentQ.clone().invert().multiply(delta).multiply(parentQ));
  }
  const lift=Math.sin(Math.PI*((t%8)/8))**8;
  if(bones.head)bones.head.bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.16*lift,.10*Math.sin(t*.65)*lift,0)));
  if(bones.neck)bones.neck.bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.05*lift,0,0)));
}

function isEmergencyStretcherInsideRoom(roomId){
  if(!emergencyStretcherCarried||emergencyDeliveryRoomId!==roomId||!emergencyStretcher)return false;
  const room=EMERGENCY_DELIVERY_ROOMS[roomId]; if(!room)return false;
  const [x0,x1,z0,z1]=room.bounds,p=emergencyStretcher.position;
  return p.x>x0&&p.x<x1&&p.z>z0&&p.z<z1;
}
function emergencyTreatmentStationFree(roomId){
  if(emergencyDeliverySpawning)return false;
  const emergencyRoom=EMERGENCY_DELIVERY_ROOMS[roomId];
  if(emergencyRoom?.surgery)return !visitors.some(v=>v.emergencySurgeryRoomId===roomId);
  if(roomId==='roomA') return !visitors.some(v=>therapistActivePhases.includes(v.phase)||isVisitorClearingRoom(v,{id:'roomA'}));
  const def=ROOM_DEFS.find(d=>d.id===roomId); if(!def)return false;
  // A queued patient does not occupy the treatment furniture. The emergency
  // reservation already prevents that queue from entering while the stretcher
  // waits, so only an entering, treated or still-exiting patient blocks it.
  return !visitors.some(v=>
    v.phase===def.phases.going||v.phase===def.phases.active||
    (v.entryRoomDef?.id===def.id&&['enteringRoomDoor','crossingRoomDoor'].includes(v.phase))||
    (v.phase==='leavingUpstairsQueue'&&v.departureRoomDef?.id===def.id)||
    isVisitorClearingRoom(v,def)
  );
}
function admitEmergencyPatient(roomId){
  const def=roomId==='roomA'?null:ROOM_DEFS.find(d=>d.id===roomId);
  const emergencyRoom=EMERGENCY_DELIVERY_ROOMS[roomId];
  emergencyDeliverySpawning=true;
  const patientModelPath=emergencyPatientModelPath||nextVisitorModelPath();
  createVisitorLoader().load(patientModelPath+'?v=8',gltf=>{
    const model=gltf.scene;normalizeVisitorScale(model,patientModelPath);
    if(emergencyRoom?.floor===2){makeUpstairsScene();(upstairsVisitorsGroup||upstairsScene).add(model);}else scene.add(model);
    const mixer=new THREE.AnimationMixer(model),clip=n=>THREE.AnimationClip.findByName(gltf.animations,n);
    const hospitalIdle=makeVisitorHospitalClip('Idle',model)||clip('Idle');
    const visitor={model,mixer,idleAction:hospitalIdle?mixer.clipAction(hospitalIdle):null,runAction:clip('Walk')?mixer.clipAction(clip('Walk')):null,
      sitAction:clip('Sit')?mixer.clipAction(clip('Sit')):null,lieAction:clip('Lie')?mixer.clipAction(clip('Lie')):null,
      waiting:true,admitted:true,inTreatment:true,path:[],pathIndex:0,route:[],routeIndex:0,emergencyArrivalPatient:true,
      pendingCoinReward:EMERGENCY_DELIVERY_REWARD,floor:emergencyRoom?.floor||1};
    if(roomId==='roomA'){
      visitor.phase='onCouch';model.position.set(7.326,.96,1);model.rotation.y=PI2;visitor.lieAction?.reset().play();
      if(visitor.lieAction){visitor.lieAction.setLoop(THREE.LoopOnce,1);visitor.lieAction.clampWhenFinished=true;visitor.lieAction.time=Math.max(0,visitor.lieAction.getClip().duration-.001);visitor.lieAction.paused=true;}
    }else if(emergencyRoom?.surgery){
      visitor.phase='emergencySurgeryTreatment';visitor.emergencySurgeryRoomId=roomId;
      // Operating tables run across the room. Rotate the lying pose with the
      // mattress so the patient's head, torso and feet all remain on it.
      model.position.copy(emergencyRoom.patientAnchor);model.rotation.y=PI2;visitor.lieAction?.reset().play();
      if(visitor.lieAction){visitor.lieAction.setLoop(THREE.LoopOnce,1);visitor.lieAction.clampWhenFinished=true;visitor.lieAction.time=Math.max(0,visitor.lieAction.getClip().duration-.001);visitor.lieAction.paused=true;}
    }else{
      visitor.phase=def.phases.active;const anchor=def.treatAnchor||def.lieAnchor||def.treatPos;
      model.position.copy(anchor);model.rotation.y=def.arrivalRY||0;
      const action=def.treatPose==='Lie'?visitor.lieAction:visitor.sitAction;
      action?.reset().play();if(action){action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;action.time=Math.max(0,action.getClip().duration-.001);action.paused=true;}
    }
    visitor.target=model.position.clone();
    visitors.push(visitor);emergencyDeliveryReservationActive=false;emergencyDeliverySpawning=false;
  },undefined,e=>{emergencyDeliveryReservationActive=false;emergencyDeliverySpawning=false;console.error('Emergency admission failed',e);});
}
function finishEmergencyDelivery(){
  const roomId=emergencyDeliveryRoomId;
  const deliveredRoom=EMERGENCY_DELIVERY_ROOMS[roomId];
  emergencyDeliveryAnimating=false;emergencyDeliveryAnimationTimer=0;emergencyDeliveryComplete=true;emergencyDeliveryTimer=0;
  if(emergencyStretcher)emergencyStretcher.visible=false;
  // The ambulance patient is part of the decorative stretcher model. Hide it
  // before the real patient is placed on the operating table.
  if(emergencyPatient)emergencyPatient.visible=false;
  updateEmergencyDeliveryGuides(null);
  hideZProg('emergency-deliver');
  if(deliveredRoom)window.playSoundAt?.('transfer',deliveredRoom.park.x,deliveredRoom.park.z,deliveredRoom.floor||1,{maxDistance:5.2,volume:.9});
  window.trackHospitalEvent?.('emergency_delivered',{room:roomId||'unknown',floor:deliveredRoom?.floor||1,carrier:emergencyStretcherCarrier||'player'});
  admitEmergencyPatient(roomId);
}
function beginEmergencyDelivery(){
  completeEmergencyUrgency();
  emergencyStretcherCarried=false;emergencyStretcherCarrier=null;emergencyDeliveryAnimating=true;emergencyDeliveryAnimationTimer=0;emergencyDeliveryTimer=0;
  hideZProg('emergency-deliver');updateEmergencyDeliveryGuides(null);
}

function updateEmergencyStretcher(dt) {
  // A completed hand-off keeps animating after ownership is released. On the
  // second floor `carried` is already false at that point, so do not return
  // before the cart has faded and the patient has moved onto the table.
  if(!emergencyStretcher || !(hospitalSave.roomLevels.emergency>0) || (elevatorFloor!==1&&!emergencyStretcherCarried&&!emergencyDeliveryAnimating)) {
    hideZProg('emergency-pickup');
    return;
  }
  if(emergencyDeliveryAnimating){
    emergencyDeliveryAnimationTimer+=dt;const t=THREE.MathUtils.clamp(emergencyDeliveryAnimationTimer/.58,0,1),ease=t*t*(3-2*t);
    emergencyStretcher.position.y=.16*ease;emergencyStretcher.scale.setScalar(.68*(1-.10*ease));
    if(t>=1)finishEmergencyDelivery();
    return;
  }
  // The orderly owns movement while pushing. Player-follow code must not pull
  // the same stretcher away from the employee.
  if(emergencyStretcherCarrier==='orderly') { hideZProg('emergency-pickup');hideZProg('emergency-deliver');return; }
  if(emergencyPickupMarker && !emergencyStretcherCarried) {
    const pulse=1+Math.sin(performance.now()*.004)*.055;
    emergencyPickupMarker.scale.setScalar(pulse);
    emergencyPickupMarker.rotation.y+=dt*.45;
  }
  if(!emergencyStretcherCarried) {
    if(emergencyDeliveryComplete){hideZProg('emergency-pickup');hideZProg('emergency-deliver');return;}
    const distance=Math.hypot(player.position.x-17.05,player.position.z+5);
    const active=distance<1.25&&!moving;
    emergencyPickupTimer=active?Math.min(1.1,emergencyPickupTimer+dt):Math.max(0,emergencyPickupTimer-dt*1.8);
    showZProg('emergency-pickup',emergencyPickupTimer/1.1,17.05,2.05,-5,'',active);
    if(emergencyPickupTimer>=1.1) {
      // Start from the cart's real direction. Without this alignment the first
      // carried frame could swing its long body sideways into the ambulance.
      player.rotation.y=Math.atan2(emergencyStretcher.position.x-player.position.x,emergencyStretcher.position.z-player.position.z);
      emergencyStretcherCarried=true; emergencyPickupTimer=0;
      emergencyStretcherCarrier='player';
      emergencyStretcherHeading=player.rotation.y;
      emergencyStretcher.position.y=0;emergencyStretcher.scale.setScalar(.68);
      if(!emergencyDeliveryRoomId&&!chooseEmergencyDeliveryRoom()){emergencyStretcherCarried=false;emergencyStretcherCarrier=null;return;}
      emergencyPickupDialogue(player,emergencyDeliveryRoomId,elevatorFloor);
      startEmergencyAmbulanceTrip();
      if(emergencyPickupMarker) emergencyPickupMarker.visible=false;
      hideZProg('emergency-pickup');
      window.playSoundAt?.('transfer',emergencyStretcher.position.x,emergencyStretcher.position.z,elevatorFloor,{maxDistance:4.8,volume:.8});
    }
    return;
  }
  hideZProg('emergency-pickup');
  // The stretcher has no collision volume. It follows the same already-smoothed
  // body angle as the player, so both complete a turn together as one unit.
  const ahead=1.72;emergencyStretcherHeading=player.rotation.y;
  const forwardX=Math.sin(emergencyStretcherHeading),forwardZ=Math.cos(emergencyStretcherHeading);
  emergencyStretcher.position.set(player.position.x+forwardX*ahead,0,player.position.z+forwardZ*ahead);
  emergencyStretcher.rotation.y=emergencyStretcherHeading;
  const room=EMERGENCY_DELIVERY_ROOMS[emergencyDeliveryRoomId];
  updateEmergencyDeliveryGuides(room);
  if(room&&isEmergencyStretcherInsideRoom(emergencyDeliveryRoomId)&&emergencyTreatmentStationFree(emergencyDeliveryRoomId)){
    const parkDistance=Math.hypot(emergencyStretcher.position.x-room.park.x,emergencyStretcher.position.z-room.park.z);
    const active=parkDistance<1.45&&!moving;
    if(active){
      const snap=1-Math.exp(-9*dt),sin=Math.sin(room.parkRY),cos=Math.cos(room.parkRY);
      const desiredPlayerX=room.park.x-sin*ahead,desiredPlayerZ=room.park.z-cos*ahead;
      player.position.x=THREE.MathUtils.lerp(player.position.x,desiredPlayerX,snap);player.position.z=THREE.MathUtils.lerp(player.position.z,desiredPlayerZ,snap);
      emergencyStretcher.position.x=THREE.MathUtils.lerp(emergencyStretcher.position.x,room.park.x,snap);emergencyStretcher.position.z=THREE.MathUtils.lerp(emergencyStretcher.position.z,room.park.z,snap);
      const angleDelta=Math.atan2(Math.sin(room.parkRY-emergencyStretcher.rotation.y),Math.cos(room.parkRY-emergencyStretcher.rotation.y));
      emergencyStretcher.rotation.y+=angleDelta*snap;emergencyStretcherHeading=emergencyStretcher.rotation.y;player.rotation.y=emergencyStretcher.rotation.y;
    }
    emergencyDeliveryTimer=active?Math.min(1.2,emergencyDeliveryTimer+dt):Math.max(0,emergencyDeliveryTimer-dt*1.8);
    showZProg('emergency-deliver',emergencyDeliveryTimer/1.2,room.park.x,2.15,room.park.z,'',active);
    if(emergencyDeliveryTimer>=1.2)beginEmergencyDelivery();
  }else{emergencyDeliveryTimer=0;hideZProg('emergency-deliver');}
}

function updateEmergencySurgeryTreatments(dt){
  const roomIds=['surgeryOne','surgeryTwo','surgeryThree'];
  for(const id of roomIds){
    const patient=visitors.find(v=>v.phase==='emergencySurgeryTreatment'&&v.emergencySurgeryRoomId===id);
    if(!patient){emergencySurgeryTimers[id]=0;hideZProg(`emergency-${id}`);continue;}
    const room=EMERGENCY_DELIVERY_ROOMS[id];
    const playerActive=elevatorFloor===2&&!moving&&Math.hypot(player.position.x-room.target.x,player.position.z-room.target.z)<1.85;
    const doctorActive=!!window.isSurgeryDoctorReady?.(id);
    const active=playerActive||doctorActive;
    emergencySurgeryTimers[id]=active
      ?Math.min(SURGERY_OPERATION_DURATION,emergencySurgeryTimers[id]+dt)
      :Math.max(0,emergencySurgeryTimers[id]-dt*1.4);
    showZProg(`emergency-${id}`,emergencySurgeryTimers[id]/SURGERY_OPERATION_DURATION,room.target.x,2.2,room.target.z,'',active);
    if(emergencySurgeryTimers[id]<SURGERY_OPERATION_DURATION)continue;
    emergencySurgeryTimers[id]=0;hideZProg(`emergency-${id}`);
    const rewards=SURGERY_COIN_REWARDS[id]||[0];
    const level=Math.max(1,hospitalSave.roomLevels[id]||1);
    const reward=rewards[Math.min(level,rewards.length)-1]||0;
    if(reward)throwCoin(patient.model.position.x,patient.model.position.z,room.wait.x,room.wait.z,reward,2);
    recordCareRushTreatment();
    patient.emergencySurgeryRoomId=null;
    patient.inTreatment=false;
    patient.waiting=false;
    patient.model.position.y=0;
    patient.poseTransition=null;
    patient.completedMedicalExams=(patient.completedMedicalExams||0)+1;
    patient.route=[];patient.routeIndex=0;
    if(Math.random()<.55)assignPatientRoute(patient);
    playVisitorWalk(patient);
    sendToCurrentRoute(patient);
    window.playSoundAt?.('treatment',room.target.x,room.target.z,2,{maxDistance:5.2,volume:1});
  }
}

let straightTpl, doorwayTpl, deskTpl, doorTpl;
let doctorDeskTpl, doctorChairTpl, examinationCouchTpl, medicineCabinetTpl, bpMonitorTpl;
let sofaStraightTpl, sofaCornerTpl, plantTallTpl, plantSmallTpl, coffeeTableTpl, waterCoolerTpl, entryMatTpl, teaSideTableTpl;
let analysisChairTpl, analysisTrolleyTpl, analysisSinkTpl, labStoolTpl, analysisDeskTpl, centrifugeTpl, sampleFridgeTpl, supplyCabinetTpl;
let pediatricCouch2Tpl, pediatricCouch3Tpl, pediatricCouch4Tpl, pediatricDeskTpl, pediatricRugTpl, pediatricPlantTpl, pediatricTvTpl;
let analysisTrolleyUpgradedTpl, analyzerTpl, tubeDispenserTpl, statusBoardTpl;
let procedureCouchTpl, procedureTrolleyTpl, procedureSinkTpl, ivStandTpl, procedureCouch2Tpl, sterilizerTpl, procedureMonitorTpl, procedureLampTpl;
let surgeryComputerTpl;
let coinTpl = null;
let therapistDeskTpl, therapistChairsTpl, ecgMachineTpl, scaleTpl;
let neuroExamSetTpl, surgerySetTpl;
let neuroMedicalChairTpl, neuroDeskTpl, ultrasoundTpl, entExamTpl;
const neuroLevelTpl = [];
const surgeryLevelTpl = [];
let bakeryCounterTpl, coffeeMachineTpl, bakeryTrayTpl, miniCafeTpl, bakeryStorageTpl;
const dentistLevelTpl = [];
let ophthoDeskTpl;
const ophthoLevelTpl = [];
let loadedCount = 0;
function onAssetLoaded() { if (++loadedCount === 79) buildMap(); }

// ── UPGRADE ZONE STATE ────────────────────────────────────────────────────────
// A new key intentionally starts the campaign from scratch and prevents the
// old fully-open testing save from being merged into a real playthrough.
const HOSPITAL_SAVE_KEY = 'hospital3d-save-v3';
// One-time local reset requested for testing. Keep language/audio preferences,
// but clear campaign, profile and daily progression before they are restored.
if(window.HospitalPlatform?.kind==='local'){
  const resetMarker='hospital-local-reset-2026-11-17-v1';
  if(localStorage.getItem(resetMarker)!=='done'){
    ['hospital3d-save-v3','hospital-profile-v3','hospital-daily-rewards-v2'].forEach(key=>localStorage.removeItem(key));
    localStorage.setItem(resetMarker,'done');
  }
}
const defaultHospitalSave = {
  coins: 5,
  bakeryStock: 0,
  roomLevels: {
    roomA: 0, lab: 0, procedure: 0, therapist: 0, bakery: 0,
    dentist: 0, ophthalmology: 0, emergency: 0, elevator: 0,
    cardiology: 0, xray: 0, ultrasound: 0, ent: 0,
    surgeryBlock: 0, surgeryOne: 0, surgeryTwo: 0, surgeryThree: 0,
  },
  hiredDoctors: {
    roomA: false, lab: false, procedure: false, therapist: false,
    bakery: false, dentist: false, ophthalmology: false,
    emergencyTransport: false, cardiology: false, xray: false,
    ultrasound: false, ent: false, receptionist: false,
  },
  upgradePaid: {},
  unlockedCosmetics: [],
  equippedCosmetics: {movement:null,aura:null,companion:null},
  campaign: {
    introComplete: false,
    task: null,
    claimedRewards: [],
    forceNextVisitorToBakery: false,
    starterTherapistPatientComplete: false,
    rewardAdsUnlocked: false,
  },
  careRushEvent: {active:false,endsAt:0,progress:0,claimed:[]},
};
const storedHospitalSave = (()=>{
  try { return JSON.parse(window.HospitalPlatform?.getStorage?.(HOSPITAL_SAVE_KEY) || window.localStorage?.getItem?.(HOSPITAL_SAVE_KEY) || 'null') || {}; }
  catch (_) { return {}; }
})();
const hospitalSave = {
  ...defaultHospitalSave,
  ...storedHospitalSave,
  roomLevels: { ...defaultHospitalSave.roomLevels, ...(storedHospitalSave.roomLevels || {}) },
  hiredDoctors: { ...defaultHospitalSave.hiredDoctors, ...(storedHospitalSave.hiredDoctors || {}) },
  upgradePaid: { ...(storedHospitalSave.upgradePaid || {}) },
  unlockedCosmetics: [...(storedHospitalSave.unlockedCosmetics || defaultHospitalSave.unlockedCosmetics)],
  equippedCosmetics: { ...defaultHospitalSave.equippedCosmetics, ...(storedHospitalSave.equippedCosmetics || {}) },
  campaign: { ...defaultHospitalSave.campaign, ...(storedHospitalSave.campaign || {}) },
  careRushEvent: { ...defaultHospitalSave.careRushEvent, ...(storedHospitalSave.careRushEvent || {}) },
};
// Campaign progress is permanent. Visitors, queues and active treatments are
// intentionally session-only and will be rebuilt after a reload.
const hasSavedCampaign=!!storedHospitalSave.campaign;
const legacyHasProgress=Object.values(hospitalSave.roomLevels).some(level=>Number(level)>0)||Object.values(hospitalSave.hiredDoctors).some(Boolean);
if(hospitalSave.campaign.introComplete||legacyHasProgress){openingTutorialState='done';openingTutorialComplete=true;}
for(const key of hospitalSave.campaign.claimedRewards||[])claimedTutorialRewards.add(key);
tutorialForceNextVisitorToBakery=!!hospitalSave.campaign.forceNextVisitorToBakery;
starterTherapistPatientComplete=!!hospitalSave.campaign.starterTherapistPatientComplete;
rewardAdsUnlocked=!!hospitalSave.campaign.rewardAdsUnlocked;
if(hospitalSave.campaign.task&&typeof hospitalSave.campaign.task==='object')tutorialTask={...hospitalSave.campaign.task};
// Preserve availability for legitimate saves made before this flag existed,
// provided their active objective has already moved beyond laboratory build.
if(!rewardAdsUnlocked&&(hospitalSave.roomLevels.lab||0)>0&&!(tutorialTask?.id==='build'&&tutorialTask.roomId==='lab'&&tutorialTask.level===0))rewardAdsUnlocked=true;
let bakeryRefillTimer = 0;
const bakeryMaxStock = (levelOverride = null) => (levelOverride ?? hospitalSave.roomLevels.bakery ?? 0) >= 2 ? 9 : 4;
function syncBakeryDisplayStock(maxStockOverride = null, levelOverride = null) {
  if (!bakeryDisplayFood.length) return;
  const maxStock = Math.max(1, maxStockOverride ?? bakeryMaxStock());
  const roomLevel = levelOverride ?? hospitalSave.roomLevels.bakery ?? 0;
  const eligible = bakeryDisplayFood.filter(mesh => (mesh.userData.bakeryMinLevel || 1) <= roomLevel);
  const visibleCount = Math.min(eligible.length, Math.max(0, hospitalSave.bakeryStock || 0));
  bakeryDisplayFood.forEach(mesh => { mesh.visible = false; });
  eligible.forEach((mesh, index) => { mesh.visible = index < visibleCount; });
  const zone = upgradeZones?.find?.(item => item.id === 'bakery');
  if (zone?.stockEl) zone.stockEl.textContent = window.tProducts?.(hospitalSave.bakeryStock,maxStock)||`SUPPLIES ${hospitalSave.bakeryStock}/${maxStock}`;
  if (typeof updateRoomSigns === 'function') updateRoomSigns();
}
let   playerCoins    = hospitalSave.coins;
// Local testing convenience only. Platform builds explicitly select another
// adapter, so their economy and saved balances are unchanged.
if(window.HospitalPlatform?.kind==='local')playerCoins=Math.max(playerCoins,1000);
const PROFILE_KEY = 'hospital-profile-v3';
let hospitalProfile = (()=>{
  const fallback={level:1,xp:0,pendingChoices:0,skillPoints:0,bonuses:{magnet:0,walk:0,income:0,care:0}};
  try {
    const stored=JSON.parse(window.HospitalPlatform?.getStorage?.(PROFILE_KEY)||window.localStorage?.getItem?.(PROFILE_KEY)||'null')||storedHospitalSave.profile;
    return stored?{...fallback,...stored,pendingChoices:0,bonuses:{...fallback.bonuses,...(stored.bonuses||{})}}:fallback;
  } catch (_) { return fallback; }
})();
const PROFILE_BONUSES = [
  { id: 'magnet', icon: 'Textures/ui/profile/magnet.webp', nameKey:'bonuses.magnet', max: 3, text: l => window.tf?.('bonuses.magnetText',{value:(1.1+l*.45).toFixed(2)})||'' },
  { id: 'walk', icon: 'Textures/ui/profile/walk.webp', nameKey:'bonuses.walk', max: 3, text: l => window.tf?.('bonuses.walkText',{value:l*8})||'' },
  { id: 'income', icon: 'Textures/ui/profile/income.webp', nameKey:'bonuses.income', max: 3, text: l => window.tf?.('bonuses.incomeText',{value:l*10})||'' },
  { id: 'care', icon: 'Textures/ui/profile/care.webp', nameKey:'bonuses.care', max: 3, text: l => window.tf?.('bonuses.careText',{value:l*8})||'' },
];
// One treated patient gives one XP. The quick 2/5 XP opening teaches upgrades;
// from level 3 onward each next choice takes five more treatments.
function profileNeed() {
  if (hospitalProfile.level === 1) return 2;
  if (hospitalProfile.level === 2) return 5;
  return 10 + (hospitalProfile.level - 3) * 5;
}
function persistedProfileSnapshot(){return {...hospitalProfile,pendingChoices:0,bonuses:{...hospitalProfile.bonuses}};}
function saveProfile() {
  try{
    const snapshot=persistedProfileSnapshot(),value=JSON.stringify(snapshot);hospitalSave.profile=snapshot;
    if(window.HospitalPlatform?.kind!=='youtube')try{window.localStorage?.setItem?.(PROFILE_KEY,value);}catch(error){console.warn('[Save] Local profile write failed',error);}
    window.HospitalPlatform?.saveStorage?.(PROFILE_KEY,value)?.catch?.(error=>console.warn('[Save] Platform profile write failed',error));
    saveGame();
  }catch(error){console.warn('[Save] Profile serialization failed',error);}
}
function earnProfileXp(amount = 1) {
  hospitalProfile.xp += amount;
  let gainedLevels = 0;
  while (hospitalProfile.xp >= profileNeed()) {
    hospitalProfile.xp -= profileNeed();
    hospitalProfile.level++;
    gainedLevels++;
    window.trackHospitalEvent?.('player_level_reached',{level:hospitalProfile.level});
  }
  if(gainedLevels)hospitalProfile.pendingChoices=(hospitalProfile.pendingChoices||0)+gainedLevels;
  saveProfile(); window.renderHospitalProfile?.();
  if (gainedLevels) window.queueLevelUpChoices?.(gainedLevels);
}
window.hospitalProfile = hospitalProfile;
window.PROFILE_BONUSES = PROFILE_BONUSES;
window.profileNeed = profileNeed;
window.earnProfileXp = earnProfileXp;
// The HUD scripts are installed before this deferred game script. Refresh them
// only after the saved profile has been restored and exposed on window.
queueMicrotask(()=>{
  window.renderHospitalProfile?.();
  window.syncHospitalLevelChoices?.();
});
window.upgradeHospitalBonus = id => {
  const item = PROFILE_BONUSES.find(b => b.id === id); if (!item) return;
  const current = hospitalProfile.bonuses[id] || 0;
  if (current >= item.max) return false;
  hospitalProfile.bonuses[id] = current + 1;
  window.trackHospitalEvent?.('level_bonus_selected',{bonus:id,bonus_level:current+1,player_level:hospitalProfile.level});
  saveProfile(); window.renderHospitalProfile?.();
  return true;
};
window.consumeHospitalLevelChoice=()=>{
  hospitalProfile.pendingChoices=Math.max(0,(hospitalProfile.pendingChoices||0)-1);
  saveProfile();
};
window.isHospitalCustomizationUnlocked=()=> (hospitalSave.roomLevels.roomA||0)>0;
let   coinDepositCd  = 0;
let   zoneStandTimer = 0;
let   zoneInTime     = 0;
const flyingCoins    = [];   // монеты в полёте (к зоне или при подбрасывании)
const worldCoins     = [];   // монеты лежат на полу
const collectingCoins = [];  // монеты летят к игроку при подборе
const worldCoinClusters = worldCoins; // алиас для старого кода
const upgradeZones   = [];
let   activeZone     = null;
let   upgradeExitRequired = false;
// All new rooms are bought on this reachable construction pad.  Only upgrades
// of an already built room move to that room's doorway.
const CONSTRUCTION_PAD = new THREE.Vector3(1.0, 0, 1.10);
let   roomABaseCouch = null;
let   upgradeRevealTime = 0;
const upgradeRevealProps = [];
const upgradeRoomProps = new Map();
let upgradeRoomContext = 'misc';
let pediatricUpgradeCouch = null;
let procedureBaseCouch = null;
let cardiologyTpl = null;
let procedureUpgradeCouch = null;
// Мебель, стены и полы кабинетов — скрыты до первой покупки (постройки)
let roomABaseFurniture = [];
let therapistWaitFurniture = [];
let labBaseFurniture   = [];
let procBaseFurniture  = [];
let therapistBaseFurniture = [];
let dentistBaseFurniture   = [];
let ophthalmologyBaseFurniture = [];
let roomAWalls = [], roomAFrontPlaceholder = null;
let labWalls   = [];
let procWalls  = [];
let therapistWalls       = [];
let dentistWalls         = [];
let dentistReceptionWalls = [];
let ophthalmologyWalls   = [];
let roomADoor      = null;
let labDoor        = null;
let procDoor       = null;
let therapistDoor  = null;
let dentistDoor    = null;
let ophthoDoor     = null;
let roomADoorFill  = null;
let labDoorFill    = null;
let procDoorFill       = null;
let therapistDoorFill  = null;
let dentistDoorFill    = null;
let ophthoDoorFill     = null;

// Состояние приёма пациентов
let   receptionHoldTimer = 0;   // 0→3 с
// Every radial progress indicator completes 1.5× faster.
const PROGRESS_SPEED = 1.5;
const RECEPTION_HOLD_DUR = 3.0 / PROGRESS_SPEED;
let   receptionistState  = null; // { model, mixer, idleAction, walkAction, sitAction }
// Зона "за стойкой" — задняя сторона, куда встаёт доктор для приёма
const RECEPTION_DESK_POS = new THREE.Vector3(-0.3, 0, -2.4);
const RECEPTION_DESK_R   = 1.1;

// Круговой прогресс-бар (часы-стиль с иконкой, фиксированная позиция над точкой)
const _zprogEls = {};
const bakeryStockAlertEl = document.getElementById('bakery-stock-alert');
const PROGRESS_PANEL_SCREEN_Y_OFFSET = 16;
const PROGRESS_ICON_FILES = {
  reception: 'reception',
  'emergency-pickup': 'emergency-pickup',
  'emergency-deliver': 'emergency-deliver',
  couch: 'couch', table: 'table', lab: 'lab',
  procedure: 'procedure', 'procedure-response': 'procedure-response',
  therapist: 'therapist', 'therapist-consult': 'therapist-consult',
  dentist: 'dentist', ophthalmology: 'ophthalmology',
  'ophthalmology-exam': 'ophthalmology-exam',
  cardiology: 'cardiology', cardiologyDesk: 'cardiologyDesk',
  xray: 'xray', xrayScan: 'xrayScan', ultrasound: 'ultrasound', ent: 'ent', bakery: 'bakery',
  'bakery-stock': 'bakery-stock', 'bakery-deposit': 'bakery-deposit',
  // The action is identical; the buffet worker reuses the player's supply icons.
  'bakery-worker-stock': 'bakery-stock',
  'bakery-worker-deposit': 'bakery-deposit',
};
const progressPetalRingImage = new Image();
progressPetalRingImage.src = 'Textures/ui/progress-icons/ProgressPetalRing-v1.webp?v=1';
progressPetalRingImage.onload = () => {
  Object.values(_zprogEls).forEach(el => { el._lastProgressStep = -1; });
};

function drawPetalRingFill(canvas, pct) {
  const ctx = canvas.getContext('2d'), size = canvas.width, center = size / 2;
  ctx.clearRect(0, 0, size, size);
  if (pct <= 0 || !progressPetalRingImage.complete || !progressPetalRingImage.naturalWidth) return;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(center, center);
  ctx.arc(center, center, center * 1.42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(pct, .999999), false);
  ctx.closePath();
  const green = ctx.createLinearGradient(20, 18, size - 22, size - 18);
  green.addColorStop(0, '#a0f5cc'); green.addColorStop(.52, '#54e5a0'); green.addColorStop(1, '#29c886');
  ctx.fillStyle = green; ctx.fill();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(progressPetalRingImage, 0, 0, size, size);
  ctx.restore();
}

function progressIconMarkup(id, fallbackIcon) {
  const filename = PROGRESS_ICON_FILES[id];
  if (!filename) return fallbackIcon || '';
  return `<img class="zp-ico-img" src="Textures/ui/progress-icons/${filename}.webp?v=3" alt="" draggable="false">`;
}

function getZProg(id, icon) {
  if (!_zprogEls[id]) {
    const el = document.createElement('div');
    el.className = 'zprog';
    if(id.startsWith('emergency-surgery'))el.classList.add('surgery-treatment-progress');
    const petalAsset = 'Textures/ui/progress-icons/ProgressPetalRing-v1.webp?v=1';
    const petal = index => `<div class="zp-petal q${index}" data-petal="${index}"><img class="zp-petal-base" src="${petalAsset}" alt="" draggable="false"><canvas class="zp-petal-fillcanvas" width="256" height="256"></canvas></div>`;
    el.innerHTML = `${petal(0)}${petal(1)}${petal(2)}${petal(3)}<div class="zp-center"><div class="zp-ico">${progressIconMarkup(id, icon)}</div></div>`;
    el._petalDone = [false, false, false, false];
    document.getElementById('zone-progs').appendChild(el);
    _zprogEls[id] = el;
  }
  return _zprogEls[id];
}
// worldX/Y/Z — фиксированная точка в мире (над зоной), pct 0..1
function showZProg(id, pct, worldX, worldY, worldZ, icon, isActive) {
  const el = getZProg(id, icon);
  // Stretcher actions happen in the ambulance yard and must remain available
  // despite the general rule that hides hospital interaction UI outdoors.
  const outdoorAllowed = id.startsWith('emergency-');
  if (hospitalPrivacyOutside && !outdoorAllowed) { el.style.display = 'none'; return; }
  // Persistent indicators can update their centre icon without being rebuilt.
  const iconEl = el.querySelector('.zp-ico');
  if (iconEl && !PROGRESS_ICON_FILES[id] && iconEl.textContent !== (icon || '')) iconEl.textContent = icon || '';
  let progressFloor = (id === 'cardiology' || id.startsWith('cardiology') || id === 'xray' || id.startsWith('xray') || id === 'ultrasound' || id.startsWith('ultrasound') || id === 'ent' || id.startsWith('ent') || id.includes('surgery')) ? 2 : 1;
  // The same delivery progress widget is used for first- and second-floor
  // destinations. Follow the assigned room instead of hard-coding it to 1F.
  if(id==='emergency-deliver'&&emergencyDeliveryRoomId)progressFloor=EMERGENCY_DELIVERY_ROOMS[emergencyDeliveryRoomId]?.floor||1;
  if (progressFloor !== elevatorFloor) { el.style.display = 'none'; return; }
  el._worldPos = el._worldPos || new THREE.Vector3();
  el._worldPos.set(worldX, worldY, worldZ);
  const pos = el._worldPos.clone().project(camera);
  if (pos.z >= 1) { el.style.display = 'none'; return; }
  const W = window.innerWidth, H = window.innerHeight;
  const indicatorZoom=window.worldIndicatorLayoutZoom||1;
  const left = ((pos.x * 0.5 + 0.5) * W)/indicatorZoom, top = ((-pos.y * 0.5 + 0.5) * H)/indicatorZoom + PROGRESS_PANEL_SCREEN_Y_OFFSET;
  if (Math.abs((el._lastLeft ?? -1e9) - left) > .5) { el.style.left = left + 'px'; el._lastLeft = left; }
  if (Math.abs((el._lastTop ?? -1e9) - top) > .5) { el.style.top = top + 'px'; el._lastTop = top; }
  el.style.display = 'block';
  // The floor target is a permanent companion to every visible progress HUD.
  // It appears empty before work begins, so the player immediately knows the
  // exact place where the action can be performed.
  setPlayerProgressMarker(id, progressFloor, worldX, worldZ, pct, true);
  if (isActive && pct > 0.01) el.classList.add('filling');
  else el.classList.remove('filling');
  const clampedPct = THREE.MathUtils.clamp(pct, 0, 1);
  const progressStep = Math.round(clampedPct * 300);
  if (el._lastProgressStep !== progressStep) {
    el.querySelectorAll('.zp-petal-fillcanvas').forEach(canvas => drawPetalRingFill(canvas, clampedPct));
    el.querySelectorAll('.zp-petal').forEach((petalEl, index) => {
      // q0..q3 are TL, TR, BR, BL. Fill clockwise from the top-right.
      const clockwiseStage = [3, 0, 1, 2][index];
      const local = THREE.MathUtils.clamp(clampedPct * 4 - clockwiseStage, 0, 1);
      const completed = local >= .999;
      if (completed && !el._petalDone[index]) {
        petalEl.classList.remove('pop');
        void petalEl.offsetWidth;
        petalEl.classList.add('pop');
        const centerEl = el.querySelector('.zp-center');
        centerEl.classList.remove('icon-pop');
        void centerEl.offsetWidth;
        centerEl.classList.add('icon-pop');
      }
      if (!completed) el._petalDone[index] = false;
      else el._petalDone[index] = true;
    });
    if(clampedPct>=.999)el._holdVisibleUntil=performance.now()+360;
    el._lastProgressStep = progressStep;
  }
}
function hideZProg(id) {
  const el = _zprogEls[id];
  if (el) {
    if((el._holdVisibleUntil||0)>performance.now())return;
    el.style.display = 'none'; el.classList.remove('filling');
  }
  if (playerProgressMarkers[id]) playerProgressMarkers[id].targetOpacity = 0;
}
// Keeps HUD progress bound to world coordinates even when another indicator replaces it.
function refreshZProgWorldPositions() {
  if (hospitalPrivacyOutside) {
    Object.entries(_zprogEls).forEach(([id, el]) => {
      if (!id.startsWith('emergency-')) el.style.display = 'none';
    });
  }
  const W = window.innerWidth, H = window.innerHeight;
  Object.values(_zprogEls).forEach(el => {
    if (el.style.display !== 'block' || !el._worldPos) return;
    const pos = el._worldPos.clone().project(camera);
    if (pos.z >= 1) { el.style.display = 'none'; return; }
    const indicatorZoom=window.worldIndicatorLayoutZoom||1;
    el.style.left = ((pos.x * .5 + .5) * W / indicatorZoom) + 'px';
    el.style.top = (((-pos.y * .5 + .5) * H)/indicatorZoom + PROGRESS_PANEL_SCREEN_Y_OFFSET) + 'px';
  });
}

function updateBakeryStockAlert() {
  if (!bakeryStockAlertEl) return;
  if (hospitalPrivacyOutside) { bakeryStockAlertEl.style.display = 'none'; return; }
  const empty = elevatorFloor === 1 && (hospitalSave.roomLevels.bakery || 0) > 0 && (hospitalSave.bakeryStock || 0) <= 0;
  if (!empty) { bakeryStockAlertEl.style.display = 'none'; return; }

  // The emblem belongs to the buffet itself, above its room title.  The
  // progress ring below still identifies the exact pickup point at the store.
  const targetWorld = new THREE.Vector3(-9, 2.55, -5);
  const distanceEl=bakeryStockAlertEl.querySelector('.bsa-distance');
  if(distanceEl){const distance=Math.max(1,Math.round(Math.hypot(player.position.x-targetWorld.x,player.position.z-targetWorld.z)));distanceEl.textContent=window.tMetres?.(distance)||`${distance} m`;}
  const target = targetWorld.clone().project(camera);
  const W = innerWidth, H = innerHeight;
  let x = (target.x * .5 + .5) * W;
  let y = (-target.y * .5 + .5) * H;
  // If either the buffet counter or its pantry shelves are visibly inside the
  // viewport, no edge marker is needed. Distance is deliberately irrelevant:
  // the isometric camera can show the whole room while the player is still far
  // away, which previously left a misleading marker floating over the scene.
  const buffetVisibleInFrame = [
    new THREE.Vector3(-9, 1.65, -5),
    new THREE.Vector3(-10, 1.65, 0),
  ].some(world => {
    const p=world.project(camera),sx=(p.x*.5+.5)*W,sy=(-p.y*.5+.5)*H;
    const margin=35*(window.worldIndicatorLayoutZoom||1);
    return p.z>=-1&&p.z<=1&&sx>=margin&&sx<=W-margin&&sy>=margin&&sy<=H-margin;
  });
  if (buffetVisibleInFrame) { bakeryStockAlertEl.style.display = 'none'; bakeryStockAlertEl.classList.remove('edge'); return; }
  const onScreen = false;
  let arrowAngle = 0;
  if (!onScreen) {
    // Projection flips after a point passes behind the camera, so invert the
    // edge direction there to keep the marker pointing toward the stock room.
    let dx = x - W * .5, dy = y - H * .5;
    if (target.z > 1) { dx = -dx; dy = -dy; }
    const edgeMargin=76*(window.worldIndicatorLayoutZoom||1);
    const edgeScale = Math.min((W * .5 - edgeMargin) / Math.max(.001, Math.abs(dx)), (H * .5 - edgeMargin) / Math.max(.001, Math.abs(dy)));
    x = W * .5 + dx * edgeScale;
    y = H * .5 + dy * edgeScale;
    arrowAngle = Math.atan2(dy, dx) * 180 / Math.PI;
  }
  bakeryStockAlertEl.style.display = 'flex';
  bakeryStockAlertEl.classList.toggle('edge', !onScreen);
  positionScaledWorldBadge(bakeryStockAlertEl,x,y);
  bakeryStockAlertEl.style.transform = onScreen ? 'translate(-50%,calc(-100% - 10px))' : 'translate(-50%,-50%)';
  bakeryStockAlertEl.style.setProperty('--bsa-angle', `${Math.round(arrowAngle)}deg`);
}

// Ground progress markers for actions performed by the player. Each marker uses
// the same soft blue edge-to-centre fill as the buffet stock point.
const playerProgressMarkers = {};
function getPlayerProgressMarker(id, floorNumber, x, z) {
  let marker = playerProgressMarkers[id];
  if (marker) return marker;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const texture = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(1.03, 64), new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  mesh.rotation.x = -PI2; mesh.position.set(x, .075, z); mesh.visible = false;
  (floorNumber === 2 && typeof upstairsScene !== 'undefined' && upstairsScene ? upstairsScene : scene).add(mesh);
  marker = playerProgressMarkers[id] = { mesh, canvas, ctx: canvas.getContext('2d'), texture, opacity: 0, targetOpacity: 0, progress: 0 };
  return marker;
}
function setPlayerProgressMarker(id, floorNumber, x, z, progress, active) {
  const marker = getPlayerProgressMarker(id, floorNumber, x, z);
  marker.mesh.position.set(x, .075, z); marker.progress = progress; marker.targetOpacity = active ? .96 : 0;
}
function updatePlayerProgressMarkers(dt) {
  Object.values(playerProgressMarkers).forEach(marker => {
    marker.opacity += (marker.targetOpacity - marker.opacity) * (1 - Math.exp(-8 * dt));
    marker.mesh.material.opacity = marker.opacity; marker.mesh.visible = marker.opacity > .012;
    if (!marker.mesh.visible) return;
    const { ctx, canvas, texture } = marker, r = canvas.width / 2, p = THREE.MathUtils.clamp(marker.progress, 0, 1);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const radius = 101, gap = THREE.MathUtils.degToRad(22), segmentSpan = Math.PI / 2 - gap;
    ctx.lineCap = 'round'; ctx.lineWidth = 18;
    ctx.shadowColor = 'rgba(50,225,255,.78)'; ctx.shadowBlur = 18;
    for (let index = 0; index < 4; index++) {
      const start = -Math.PI / 2 + index * Math.PI / 2 + gap / 2;
      const end = start + segmentSpan;
      ctx.beginPath(); ctx.arc(r, r, radius, start, end);
      ctx.strokeStyle = 'rgba(179,244,255,.88)'; ctx.stroke();
      const local = THREE.MathUtils.clamp(p * 4 - index, 0, 1);
      if (local > .002) {
        ctx.beginPath(); ctx.arc(r, r, radius, start, start + segmentSpan * local);
        ctx.strokeStyle = 'rgba(35,222,255,.98)'; ctx.stroke();
      }
    }
    ctx.shadowColor = 'transparent'; texture.needsUpdate = true;
  });
}
// Позиции взаимодействий в кабинете педиатра
const COUCH_INTERACT_POS = new THREE.Vector3(6.45, 0, 0.55); // доктор стоит у кушетки
const COUCH_INTERACT_R   = 1.3;
const TABLE_INTERACT_POS = new THREE.Vector3(8.0, 0, -0.45); // доктор у стола (рядом с DoctorDesk)
// Второе действие терапевта: зона охватывает стол и оба места рядом с ним,
// включая левый стул, чтобы игроку не приходилось искать одну точку на полу.
const TABLE_INTERACT_R   = 2.0;
const INTERACT_DUR   = 3.5 / PROGRESS_SPEED;
// Animated skinned NPCs are the largest mobile CPU cost. Eight still fills the
// visible sofas/queues but avoids the sharp slowdown once several rooms open.
const MAX_VISITORS   = mobilePerformanceMode ? 8 : 12;
let couchHoldTimer = 0;
let tableHoldTimer = 0;

// ── ROOM DEFINITIONS ─────────────────────────────────────────────────────────
// Каждая запись описывает одну комнату-обследование.
// Добавить новую комнату = добавить одну запись сюда.
const ROOM_DEFS = [
  {
    id: 'cardiology', levelKey: 'cardiology', floor: 2,
    phases: { queuing: 'toCardiologyQueue', waiting: 'cardiologyWaiting', going: 'toCardiologyBed', active: 'atCardiologyBed' },
    queueSpots: [new THREE.Vector3(.78,0,9.65), new THREE.Vector3(1.22,0,9.65)], queueCapacity: 2,
    // Approach the front edge first, then animate onto the cushion. Sending
    // visitors directly to queueSpots made them walk through the sofa.
    // Both visitors approach the sofa from its visible/front edge. Dedicated
    // side waypoints in setUpstairsVisitorTarget keep them out of the backrest.
    queueApproaches: [new THREE.Vector3(.78,0,9.05), new THREE.Vector3(1.22,0,9.05)],
    queueSeatY: .23, queueFacing: [-PI2, PI2],
    // Walk to the centre line of the examination couch, then transition into
    // the lying pose at that same centre point. This avoids the old sideways
    // snap from the couch edge that made patients appear to fly onto it.
    // Stop at the open side of the couch. The lie transition then places the
    // patient at the exact centre, instead of walking through the mattress.
    // Approach the near edge at the couch centre. From the door this is a
    // straight, clear line: no detour around either side of the couch.
    treatPos: new THREE.Vector3(6.45,0,11.40), treatPose: 'Lie', arrivalY: 0, arrivalRY: Math.PI / 2,
    // The Lie rig's head projects toward +X, so the root must start left of
    // the couch centre to place the whole body on the mattress.
    // The imported Lie rig is mirrored relative to the room axes; increasing
    // the root X places its visible body left on screen.
    lieAnchor: new THREE.Vector3(7.10, 0.96, 12.25),
    // Wider treatment zones: the player can work beside the couch and from
    // the opposite desk chair without pixel-perfect positioning.
    interactPos: new THREE.Vector3(6.45,0,12.25), interactR: 2.10,
    exitFurniture: new THREE.Vector3(5.15,0,11.1), exitDoor: new THREE.Vector3(3.55,0,11.0),
    // Stand on the open right side of the couch; its old point was inside the
    // couch collider, so the doctor walked in place and treatment never began.
    doctorWorkApproach: new THREE.Vector3(8.35,0,11.25),
    doctorWorkPos: new THREE.Vector3(7.95,0,12.75), doctorWorkAngle: -1.84,
    secondInteractPos: new THREE.Vector3(8.85,0,9.65), secondInteractR: 1.80,
    secondProgId: 'cardiologyDesk', secondProgIcon: '❤️',
    deskTreatPos: new THREE.Vector3(8.10,0,10.35),
    // z=10.35 is only the approach point. The cushion centre is z=9.65.
    deskTreatAnchor: new THREE.Vector3(8.10,0.32,9.65),
    secondDoctorSeatApproach: new THREE.Vector3(9.60,0,10.55),
    secondDoctorWorkPos: new THREE.Vector3(9.60,0.32,9.65), secondDoctorWorkAngle: -PI2, secondDoctorWorkPose: 'Sit',
    // Reward stack sits beyond/above the doorway in the upstairs view.
    coinTo: {x:3.15,z:11.85}, coinBase: 9, progId:'cardiology', progIcon:'❤️', progY:2.1,
    get coinMult(){ return (hospitalSave.roomLevels.cardiology||0)>=2 ? 1.35 : 1; },
    get speedMult(){ return roomSpeedMult('cardiology'); }, holdTimer:0
  },
  {
    id: 'xray', levelKey: 'xray', floor: 2,
    phases: { queuing: 'toXrayQueue', waiting: 'xrayWaiting', going: 'toXrayDesk', active: 'atXrayDesk' },
    queueSpots: [], queueCapacity: 0,
    // Consultation at the desk comes first.
    // The chair nearest the doorway is reserved for the patient. The other
    // chair is the shared doctor/player workstation.
    // Stop just in front of the chair; the Sit transition then snaps onto
    // its cushion immediately instead of fighting the chair collider.
    // The screen-right chair belongs to the doctor.  The patient approaches
    // the screen-left chair from the clear aisle beside the mobile cart.
    // Approach the patient chair from its open/front side.  The old point at
    // z=15.65 was behind the desk, almost against the outside wall, so the
    // visitor tried to squeeze through the desk and remained in Walk.
    treatPos: new THREE.Vector3(-4.15, 0, 15.55), treatPose: 'Sit', arrivalY: -0.27, arrivalRY: -PI2,
    treatAnchor: new THREE.Vector3(-4.95, 0.32, 15.0),
    interactPos: new THREE.Vector3(-6.65, 0, 15.0), interactR: 2.0,
    // Then the patient moves to the centre of the X-ray table.
    secondInteractPos: new THREE.Vector3(-7.20, 0, 11.20), secondInteractR: 2.0,
    secondProgId: 'xrayScan', secondProgIcon: '☢️', secondTreatPose: 'Lie',
    // Approach from the upper/open side of the table. The mattress itself is
    // solid for walkers, then the Lie transition puts the patient on top.
    deskTreatPos: new THREE.Vector3(-7.20, 0, 12.25),
    deskTreatAnchor: new THREE.Vector3(-7.20, 1.20, 11.20),
    exitFurniture: new THREE.Vector3(-4.00, 0, 11.00), exitDoor: new THREE.Vector3(-1.55, 0, 11.0),
    doctorSeatApproach: new THREE.Vector3(-6.65, 0, 14.35),
    doctorWorkPos: new THREE.Vector3(-6.65, 0.32, 15.0), doctorWorkAngle: PI2, doctorWorkPose: 'Sit',
    // The staff chair and this near table edge share one clear X line. Walk
    // there directly; the former right-side route made a needless large loop.
    secondDoctorWorkApproach: new THREE.Vector3(-6.65, 0, 12.35),
    secondDoctorWorkPos: new THREE.Vector3(-6.65, 0, 12.25), secondDoctorWorkAngle: Math.PI,
    coinTo: {x:-1.15,z:11.85}, coinBase: 12, progId:'xray', progIcon:'☢️', progY:2.1,
    get coinMult(){ return (hospitalSave.roomLevels.xray||0)>=2 ? 1.35 : 1; },
    get speedMult(){ return roomSpeedMult('xray'); }, holdTimer:0
  },
  {
    id: 'ultrasound', levelKey: 'ultrasound', floor: 2,
    phases: { queuing: 'toUltrasoundQueue', waiting: 'ultrasoundWaiting', going: 'toUltrasoundCouch', active: 'atUltrasoundCouch' },
    // The only waiting seat is the corridor sofa outside the cabinet.
    queueSpots: [new THREE.Vector3(-1.48,0,3.55)],
    queueApproaches: [new THREE.Vector3(-.85,0,3.55)],
    queueSeatY: .23, queueFacing: [PI2], queueCapacity: 1,
    // Patient enters through x=-2/z=5, approaches the open lower edge and
    // then lies in the centre of the ultrasound couch.
    treatPos: new THREE.Vector3(-5.65,0,5.25), treatPose:'Lie', arrivalY:0, arrivalRY:-PI2,
    // The Lie clip's body centre is offset from its root. After turning the
    // patient around, this compensated anchor keeps the whole body centred on
    // the mattress instead of hanging over its right edge.
    lieAnchor: new THREE.Vector3(-5.80,.96,6.35),
    interactPos: new THREE.Vector3(-6.35,0,6.35), interactR:1.65,
    exitFurniture: new THREE.Vector3(-3.10,0,5.00), exitDoor:new THREE.Vector3(-1.55,0,5.00),
    // During the scan the doctor sits on the dedicated chair to the right of
    // the couch. The progress bar starts only after this seated pose is ready.
    doctorSeatApproach: new THREE.Vector3(-7.25,0,5.55),
    doctorWorkPos: new THREE.Vector3(-7.25,.23,6.35), doctorWorkAngle:PI2, doctorWorkPose:'Sit',
    coinTo:{x:-1.15,z:5.85}, coinBase:14, progId:'ultrasound', progIcon:'🩺', progY:2.1,
    get coinMult(){return (hospitalSave.roomLevels.ultrasound||0)>=2?1.35:1;},
    get speedMult(){return roomSpeedMult('ultrasound');}, holdTimer:0,
  },
  {
    id: 'ent', levelKey: 'ent', floor: 2,
    phases: { queuing: 'toEntQueue', waiting: 'entWaiting', going: 'toEntChair', active: 'atEntChair' },
    // One corridor sofa is enough for this compact cabinet. The patient
    // enters through the centre of the doorway before approaching the chair.
    queueSpots: [new THREE.Vector3(3.48, 0, 3.55)],
    queueApproaches: [new THREE.Vector3(2.82, 0, 3.55)],
    queueSeatY: .23, queueFacing: [-PI2], queueCapacity: 1,
    entryDoor: new THREE.Vector3(3.55, 0, 5.00),
    entryInside: new THREE.Vector3(4.55, 0, 5.00),
    // Stop in front of the footrest, then settle onto the main cushion.  The
    // anchor stays forward enough for both knees and shoes to remain visible
    // above the footrest instead of disappearing inside the chair.
    treatPos: new THREE.Vector3(7.05, 0, 4.28), treatPose: 'Sit',
    treatAnchor: new THREE.Vector3(7.05, .42, 5.25), arrivalY: -.27, arrivalRY: Math.PI,
    treatmentArrivalDistance: .13,
    // Centre the treatment ring on the chair. Its radius reaches both aisles,
    // so the player can work from either side without entering the collider.
    interactPos: new THREE.Vector3(7.05, 0, 5.45), interactR: 1.85,
    exitFurniture: new THREE.Vector3(5.25, 0, 5.00), exitDoor: new THREE.Vector3(3.55, 0, 5.00),
    doctorWorkPos: new THREE.Vector3(8.15, 0, 5.45), doctorWorkAngle: -PI2,
    coinTo: { x: 3.15, z: 5.85 }, coinBase: 16,
    progId: 'ent', progIcon: '👂', progY: 2.15,
    get coinMult(){ return (hospitalSave.roomLevels.ent || 0) >= 2 ? 1.35 : 1; },
    get speedMult(){ return roomSpeedMult('ent'); }, holdTimer: 0,
  },
  {
    id: 'lab', levelKey: 'lab',
    phases: { queuing: 'toLabQueue', waiting: 'labWaiting', going: 'toLabChair', active: 'atLabChair' },
    // Two separate seat centres, one on each half of the back-to-back benches.
    // The previous 44cm gap placed two character rigs inside one another.
    queueSpots: [
      new THREE.Vector3(0.62, 0, 6.45),
      new THREE.Vector3(1.38, 0, 6.45),
    ],
    // Approach from the aisle; the final seat is reached only during Sit.
    queueApproaches: [
      new THREE.Vector3(0.18, 0, 6.45),
      new THREE.Vector3(1.82, 0, 6.45),
    ],
    queueSeatY: 0.23,
    queueRY:      Math.PI / 2,
    queueFacing:  [-PI2, PI2],
    queueCapacity: 2,
    // Walk to the clear side of the chair, then snap only the seated pose to
    // the cushion. A* correctly avoids the chair collider, but that meant the
    // old target was beside the chair rather than on it.
    treatPos:    new THREE.Vector3(5.45, 0, 6.25),
    treatAnchor: new THREE.Vector3(5.45, 0.32, 6.95),
    interactPos: new THREE.Vector3(6.45, 0, 6.95), interactR: 1.25,
    treatPose: 'Sit', arrivalY: -0.27, arrivalRY: Math.PI / 2,
    exitFurniture: new THREE.Vector3(4.65, 0, 4.65),
    exitDoor:      new THREE.Vector3(3.55, 0, 5.0),
    doctorWorkPos: new THREE.Vector3(6.5, 0, 6.30), doctorWorkAngle: 0,
    coinTo: { x: 3.20, z: 6.65 }, coinBase: 4,
    get coinMult()  { return (hospitalSave.roomLevels.lab || 0) >= 2 ? 1.35 : 1.0; },
    get speedMult() { return roomSpeedMult('lab'); },
    progId: 'lab', progIcon: '🧪', progY: 2.1,
    holdTimer: 0,
  },
  {
    id: 'procedure', levelKey: 'procedure',
    phases: { queuing: 'toProcedureQueue', waiting: 'procedureWaiting', going: 'toProcedureCouch', active: 'atProcedureCouch' },
    queueSpots: [
      new THREE.Vector3(-1.55, 0, 12.55),
      new THREE.Vector3( 3.55, 0,  9.45),
    ],
    queueApproaches: [
      new THREE.Vector3(-1.10, 0, 12.55),
      new THREE.Vector3( 3.10, 0,  9.45),
    ],
    queueSeatY: 0.23,
    queueFacing: [PI2, -PI2],
    queueCapacity: 2,
    // Two examination chairs: the first bar is the reflex/balance check, the
    // second is the neurological response check on the neighbouring chair.
    // The patient approaches the chair from its open side, then settles into
    // the cushion. Targeting the cushion itself made the path hit its collider.
    // Route to the free side first; the chair and trolley colliders then keep
    // the visitor from cutting straight through the furniture.
    // Take the long, clear side of the examination chair: from the doorway
    // the patient goes along its outer edge, then turns toward the cushion.
    // Every walking waypoint is outside the chair collider; only the seated
    // transition moves the model onto the cushion.
    chairEntryForward: new THREE.Vector3(4.35, 0, 11.00),
    chairApproach: new THREE.Vector3(7.00, 0, 11.00),
    chairTurn:    new THREE.Vector3(7.00, 0, 12.70),
    treatPos:     new THREE.Vector3(6.45, 0, 12.70),
    // Slightly forward from the cushion centre: feet stay in front of the
    // chair rather than clipping into its deep backrest.
    // With this chair rotation the seated rig's visible screen-right correction
    // goes toward -X; screen-up remains +Z. Compensate both root offsets here.
    treatAnchor: new THREE.Vector3(5.94, 0.56, 12.60),
    interactPos: new THREE.Vector3(6.45, 0, 12.70), interactR: 1.18,
    // The results interaction covers both chairs and is shown over the middle
    // of the desk, so either the patient-side or doctor-side seat can perform
    // it without hiding the character behind the progress ring.
    secondInteractPos: new THREE.Vector3(8.60, 0, 10.10), secondInteractR: 1.45,
    secondProgId: 'procedure-response', secondProgIcon: '🧠',
    // The Sit clip has a small lateral root offset. Keep the approach point
    // on the chair, but compensate the final seated anchor so the patient
    // stays centred instead of sliding into the left edge of the cushion.
    deskTreatPos: new THREE.Vector3(7.55, 0, 10.78), deskTreatAnchor: new THREE.Vector3(7.70, 0.32, 10.10),
    treatPose: 'Sit', arrivalY: -0.27, arrivalRY: Math.PI / 2,
    exitFurniture: new THREE.Vector3(7.5, 0, 9.45),
    exitDoor:      new THREE.Vector3(3.55, 0, 11.0),
    doctorWorkPos: new THREE.Vector3(6.55, 0, 12.05), doctorWorkAngle: -PI2,
    // The Sit clip shifts the character slightly screen-right. This small
    // root compensation centres the neurologist on the chair cushion.
    secondDoctorWorkPos: new THREE.Vector3(9.60, 0.32, 10.10),
    // Reuse the clear aisle before the doctor's chair for the results stage.
    // Without it, A* resolves the chair centre to a nearby floor cell and the
    // doctor never reports that the neurological consultation is ready.
    secondDoctorSeatApproach: new THREE.Vector3(9.60, 0, 10.82),
    secondDoctorWorkAngle: -PI2, secondDoctorWorkPose: 'Sit',
    // Same corridor-side payout placement as the laboratory: just above door.
    coinTo: { x: 3.20, z: 12.65 }, coinBase: 5,
    get coinMult()  { return (hospitalSave.roomLevels.procedure || 0) >= 2 ? 1.4 : 1.0; },
    get speedMult() { return roomSpeedMult('procedure'); },
    progId: 'procedure', progIcon: '💉', progY: 2.1,
    holdTimer: 0,
  },
  {
    id: 'therapist', levelKey: 'therapist',
    phases: { queuing: 'toTherapistQueue', waiting: 'therapistWaiting', going: 'toTherapistChair', active: 'atTherapistChair' },
    queueSpots: [
      new THREE.Vector3(0.62, 0, 5.65),
      new THREE.Vector3(1.38, 0, 5.65),
    ],
    // Surgery shares the two long corridor sofas with analyses: analyses use
    // the upper halves, surgery uses the two free lower halves.
    queueApproaches: [
      new THREE.Vector3(0.18, 0, 5.65),
      new THREE.Vector3(1.82, 0, 5.65),
    ],
    queueSeatY: 0.23,
    queueFacing: [-PI2, PI2],
    queueCapacity: 2,
    // From the right sofa, cross the precise middle of the surgery door
    // before routing around the furniture inside the cabinet.
    entryDoor: new THREE.Vector3(-2.00, 0, 3.00),
    entryInside: new THREE.Vector3(-2.45, 0, 3.00),
    // Couch lies along the upper wall. The patient approaches its open side,
    // then turns into the same lying direction used in the therapist room.
    // Approach on the same centre line as the lying anchor. This removes the
    // conspicuous sideways slide and turn before the patient lies down.
    treatPos: new THREE.Vector3(-5.77, 0, 6.15),
    // The couch is mirrored in the rendered room, so the animation-root
    // correction goes toward the right-hand end on this model.
    lieAnchor: new THREE.Vector3(-5.77, 0.96, 7.05),
    interactPos: new THREE.Vector3(-6.65, 0, 5.75), interactR: 1.35,
    // After the operation the patient walks around the couch and sits at the
    // consultation desk for the second (results) stage.
    secondInteractPos: new THREE.Vector3(-5.55, 0, 4.00), secondProgId: 'therapist-consult', secondProgIcon: '📋',
    deskTreatPos: new THREE.Vector3(-4.05, 0, 4.65), deskTreatAnchor: new THREE.Vector3(-4.05, 0.32, 4.00),
    deskArrivalRY: -PI2,
    treatPose: 'Lie', arrivalY: 0.75, arrivalRY: PI2,
    // The second stage ends at the consultation chair. Do not route the
    // patient back toward the couch before leaving; head straight to the
    // doorway from the chair instead.
    exitFurniture: new THREE.Vector3(-1.55, 0, 3.0),
    exitDoor: new THREE.Vector3(-1.55, 0, 3.0),
    doctorWorkPos: new THREE.Vector3(-6.65, 0, 6.20), doctorWorkAngle: 0,
    secondDoctorWorkPos: new THREE.Vector3(-5.95, 0.32, 4.00),
    // Stop in the clear aisle below the desk, then use the Sit transition to
    // settle on the surgeon's chair instead of walking into its collider.
    secondDoctorSeatApproach: new THREE.Vector3(-5.95, 0, 4.82),
    secondDoctorWorkAngle: PI2, secondDoctorWorkPose: 'Sit',
    // Mirror the right-side rooms: payout sits in the corridor above the door.
    coinTo: { x: -1.20, z: 4.65 }, coinBase: 6,
    get coinMult() { return (hospitalSave.roomLevels.therapist || 0) >= 2 ? 1.35 : 1.0; },
    get speedMult() { return roomSpeedMult('therapist'); },
    progId: 'therapist', progIcon: '🩺', progY: 2.65,
    holdTimer: 0,
  },
  {
    id: 'bakery', levelKey: 'bakery',
    phases: { queuing: 'toBakeryQueue', waiting: 'bakeryWaiting', going: 'toBakeryCounter', active: 'atBakeryCounter' },
    queueSpots: [
      new THREE.Vector3(-7.00, 0, -5.75),
      new THREE.Vector3(-6.05, 0, -5.75),
      new THREE.Vector3(-5.10, 0, -5.75),
      new THREE.Vector3(-4.15, 0, -5.75),
    ],
    queueCapacity: 4,
    queuePose: 'Idle', queueRY: -PI2,
    treatPos: new THREE.Vector3(-7.45, 0, -5.75),
    interactPos: new THREE.Vector3(-9.45, 0, -5.75), interactR: 1.35,
    progPos: new THREE.Vector3(-8.45, 0, -5.90),
    treatPose: 'Idle', arrivalY: 0, arrivalRY: -PI2,
    // Leave perpendicular to the counter first. The previous diagonal exit
    // crossed through the standing line and made customers walk through one
    // another while the queue was advancing.
    exitFurniture: new THREE.Vector3(-7.45, 0, -4.65),
    exitDoor: new THREE.Vector3(-5.60, 0, -4.20),
    // Keep staff well clear of the counter's wide collider. A point directly
    // against it made the worker keep playing Walk without any movement.
    doctorWorkPos: new THREE.Vector3(-10.05, 0, -5.75), doctorWorkAngle: PI2,
    coinTo: { x: -7.0, z: -6.85 }, coinBase: 3,
    excludeFromMedicalRoute: true,
    get coinMult() { return (hospitalSave.roomLevels.bakery || 0) >= 2 ? 1.25 : 1.0; },
    get speedMult() { return 1.0; },
    progId: 'bakery', progIcon: '☕', progY: 2.1,
    holdTimer: 0,
  },
  {
    id: 'dentist', levelKey: 'dentist',
    phases: { queuing: 'toDentistQueue', waiting: 'dentistWaiting', going: 'toDentistChair', active: 'atDentistChair' },
    queueSpots: [
      new THREE.Vector3(0.5, 0, -0.5),
      new THREE.Vector3(0.5, 0, -1.5),
      new THREE.Vector3(0.5, 0, -2.5),
    ],
    // Enter at the open foot end, then align the Lie animation with the chair.
    treatPos:    new THREE.Vector3(-3.15, 0,  0.0),
    // With the rotated Lie rig, increasing world X moves the visible body to
    // the left along the chair in the isometric camera.
    lieAnchor:   new THREE.Vector3(-4.50, 1.10, 0.0),
    interactPos: new THREE.Vector3(-6.15, 0, -0.82), interactR: 1.35,
    treatPose: 'Lie', arrivalY: 0, arrivalRY: PI2,
    exitFurniture: new THREE.Vector3(-3.15, 0, -0.65),
    // The opening is in the wall at x = -2.  The previous target was already
    // in the corridor (-0.5), so after the coin drop the next "clear door"
    // leg sent the patient backwards and made the turn very noticeable.
    // Keep both the drop and the exit on one straight, left-to-right line.
    exitDoor:      new THREE.Vector3(-2.0, 0, -1.0),
    doctorWorkPos: new THREE.Vector3(-6.15, 0.32, -0.82), doctorWorkAngle: 0, doctorWorkPose: 'Sit',
    // Stop in front of the stool, then ease into the seated pose.  Routing to
    // the stool centre made the doctor walk through it before sitting.
    doctorSeatApproach: new THREE.Vector3(-6.15, 0, -1.30),
    coinTo: { x: -1.20, z: -1.00 }, coinBase: 7,
    get coinMult()  { return (hospitalSave.roomLevels.dentist || 0) >= 2 ? 1.3 : 1.0; },
    get speedMult() { return roomSpeedMult('dentist'); },
    progId: 'dentist', progIcon: '🦷', progY: 2.1,
    holdTimer: 0,
  },
  {
    id: 'ophthalmology', levelKey: 'ophthalmology',
    phases: { queuing: 'toOphthQueue', waiting: 'ophthWaiting', going: 'toOphthChair', active: 'atOphthChair' },
    queueSpots: [
      new THREE.Vector3(0.5, 0,  9.5),
      new THREE.Vector3(0.5, 0, 10.5),
      new THREE.Vector3(0.5, 0, 11.5),
    ],
    // Stage one is the consultation at the desk. The patient sits opposite the
    // doctor before moving to the ophthalmic chair for the instrument exam.
    treatPos:    new THREE.Vector3(-5.85, 0, 11.45),
    treatAnchor: new THREE.Vector3(-6.65, 0.32, 10.80),
    interactPos: new THREE.Vector3(-6.65, 0, 9.48), interactR: 1.15,
    treatPose: 'Sit', arrivalY: -0.27, arrivalRY: Math.PI,
    secondInteractPos: new THREE.Vector3(-5.52, 0, 12.34), secondProgId: 'ophthalmology-exam', secondProgIcon: '👁️',
    // Approach from the desk side, then leave from the opposite side.
    deskTreatPos: new THREE.Vector3(-5.45, 0, 11.30), deskTreatAnchor: new THREE.Vector3(-4.65, 0.36, 11.30),
    deskArrivalY: -0.27, deskArrivalRY: 0,
    exitFurniture: new THREE.Vector3(-3.75, 0, 12.25),
    exitDoor:      new THREE.Vector3(-0.5, 0, 11.0),
    doctorWorkPos: new THREE.Vector3(-6.65, 0.32, 9.48),
    // The aisle below the stool is clear of the desk and starts the sitting
    // animation before the doctor reaches the chair mesh.
    doctorSeatApproach: new THREE.Vector3(-6.65, 0, 8.85),
    doctorWorkAngle: 0, doctorWorkPose: 'Sit',
    secondDoctorWorkPos: new THREE.Vector3(-5.52, 0, 12.34), secondDoctorWorkAngle: PI2,
    coinTo: { x: -1.35, z: 10.35 }, coinBase: 8,
    get coinMult()  { return (hospitalSave.roomLevels.ophthalmology || 0) >= 2 ? 1.3 : 1.0; },
    get speedMult() { return roomSpeedMult('ophthalmology'); },
    progId: 'ophthalmology', progIcon: '👁️', progY: 2.1,
    holdTimer: 0,
  },
];

function saveGame() {
  hospitalSave.coins = Math.max(0, Math.floor(playerCoins));
  hospitalSave.profile = persistedProfileSnapshot();
  hospitalSave.campaign={
    introComplete:!!openingTutorialComplete,
    task:tutorialTask?{
      id:tutorialTask.id,
      roomId:tutorialTask.roomId||null,
      level:Number.isFinite(tutorialTask.level)?tutorialTask.level:null,
      textKey:tutorialTask.textKey||null,
      text:tutorialTask.text||null,
    }:null,
    claimedRewards:[...claimedTutorialRewards],
    forceNextVisitorToBakery:!!tutorialForceNextVisitorToBakery,
    starterTherapistPatientComplete:!!starterTherapistPatientComplete,
    rewardAdsUnlocked:!!rewardAdsUnlocked,
  };
  try {
    const value=JSON.stringify(hospitalSave);
    // A sandbox may deny localStorage. Cloud saving must still run even when
    // that optional local cache fails, so the two writes are deliberately
    // isolated from each other.
    if(window.HospitalPlatform?.kind!=='youtube')try{window.localStorage?.setItem?.(HOSPITAL_SAVE_KEY,value);}catch(error){console.warn('[Save] Local game write failed',error);}
    console.info('[Save] Material progress queued',{platform:window.HospitalPlatform?.kind||'local',bytes:value.length});
    window.HospitalPlatform?.saveStorage?.(HOSPITAL_SAVE_KEY,value)?.catch?.(error=>console.warn('[Save] Platform game write failed',error));
  } catch (error) { console.warn('[Save] Game serialization failed',error); }
}
window.addEventListener('hospital-before-platform-ad',saveGame);
// Level three unlocks the first doctor-speed upgrade. Four-level rooms
// receive one more speed boost at their maximum level.
function roomSpeedMult(levelKey) {
  const level = hospitalSave.roomLevels[levelKey] || 0;
  return (level >= 3 ? 1.20 : 1.0) * (level >= 4 ? 1.20 : 1.0);
}
// Бонусы уровней: скорость и множитель монет
function getPediatricSpeedMult() {
  return roomSpeedMult('roomA');
}
function roomUpgradeBonus(levelKey) {
  return Math.max(0, (hospitalSave.roomLevels[levelKey] || 1) - 1);
}
const ROOM_COIN_REWARDS = {
  roomA: [1, 2, 3, 4],
  lab: [2, 3, 4],
  procedure: [2, 4, 6, 8],
  therapist: [3, 5, 7, 10],
  bakery: [4, 7],
  dentist: [7, 10, 12],
  ophthalmology: [7, 10, 13],
  cardiology: [6, 11, 15],
  xray: [8, 13],
  ultrasound: [6, 8, 13],
  ent: [10, 15, 17],
};
const SURGERY_COIN_REWARDS = {
  surgeryOne: [8, 16],
  surgeryTwo: [8, 16],
  surgeryThree: [8, 16],
};
const EMERGENCY_DELIVERY_REWARD = 5;
function roomCoinReward(def) {
  const rewards = ROOM_COIN_REWARDS[def.levelKey];
  const level = Math.max(1, hospitalSave.roomLevels[def.levelKey] || 1);
  return rewards?.[Math.min(level, rewards.length) - 1] ?? def.coinBase;
}
function getPediatricCoinReward() {
  const rewards = ROOM_COIN_REWARDS.roomA;
  const level = Math.max(1, hospitalSave.roomLevels.roomA || 1);
  return rewards[Math.min(level, rewards.length) - 1];
}

function updateCoinHud() {
  const el = document.getElementById('coin-hud');
  if (el) el.textContent = Math.floor(playerCoins);
}

let rewardCoinCase=null,rewardCoinCaseFloor=0,rewardCoinCaseTimer=30,rewardCoinCaseBusy=false,rewardCoinCaseAge=0;
const rewardCoinCaseHint=document.getElementById('coin-case-hint'),rewardCoinCaseReward=document.getElementById('coin-case-reward');
const REWARD_CASE_VISIBLE_SECONDS=30,REWARD_CASE_COOLDOWN_SECONDS=60;
const REWARD_CASE_ROOMS=['roomA','lab','procedure','therapist','bakery','dentist','ophthalmology','cardiology','xray','ultrasound','ent','surgeryBlock','surgeryOne','surgeryTwo','surgeryThree'];
function rewardCoinCaseAmount(){
  const built=REWARD_CASE_ROOMS.reduce((count,id)=>count+((hospitalSave.roomLevels[id]||0)>0?1:0),0);
  if(built<=3)return 30;if(built<=6)return 40;if(built<=9)return 55;if(built<=12)return 70;return 90;
}
function makeRewardCoinCase(){
  const g=new THREE.Group();g.name='PlaygamaRewardCoinCase';
  const content=new THREE.Group();content.name='CoinCaseSpinningBody';g.add(content);g.userData.spinRoot=content;
  const navy=new THREE.MeshLambertMaterial({color:0x202a3b}),edge=new THREE.MeshLambertMaterial({color:0x596272}),dark=new THREE.MeshLambertMaterial({color:0x111923}),coin=new THREE.MeshLambertMaterial({color:0xffc928,emissive:0x6e3900,emissiveIntensity:.28});
  const add=(geo,mat,x,y,z,rx=0)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.rotation.x=rx;m.castShadow=true;content.add(m);return m;};
  add(new THREE.BoxGeometry(1.35,.34,.88),navy,0,.31,.04);add(new THREE.BoxGeometry(1.43,.08,.96),edge,0,.49,.04);add(new THREE.BoxGeometry(1.28,.05,.77),dark,0,.515,.02);
  add(new THREE.BoxGeometry(1.34,.09,.76),edge,0,.83,-.39,-1.02);add(new THREE.BoxGeometry(1.22,.055,.64),navy,0,.84,-.36,-1.02);
  add(new THREE.BoxGeometry(.48,.07,.08),edge,0,.14,.53);add(new THREE.BoxGeometry(.07,.20,.08),edge,-.205,.22,.53);add(new THREE.BoxGeometry(.07,.20,.08),edge,.205,.22,.53);
  const positions=[];for(let row=0;row<3;row++)for(let col=0;col<5;col++){const stack=2+(row+col)%3;for(let k=0;k<stack;k++)positions.push([(col-2)*.225,.54+k*.042,-.18+row*.21]);}
  const coins=new THREE.InstancedMesh(new THREE.CylinderGeometry(.095,.095,.043,10),coin,positions.length),matrix=new THREE.Matrix4();positions.forEach((p,i)=>{matrix.makeTranslation(...p);coins.setMatrixAt(i,matrix);});coins.instanceMatrix.needsUpdate=true;coins.castShadow=true;content.add(coins);
  const gold=new THREE.MeshLambertMaterial({color:0xf2b62e});[[-.62,.40],[.62,.40],[-.62,-.32],[.62,-.32]].forEach(([x,z])=>add(new THREE.BoxGeometry(.13,.18,.13),gold,x,.39,z));
  content.rotation.y=-.12;
  const ringMaterial=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.82,depthWrite:false,side:THREE.DoubleSide});
  const ring=new THREE.Mesh(new THREE.RingGeometry(1.04,1.14,48),ringMaterial);ring.rotation.x=-Math.PI/2;ring.position.y=.035;ring.visible=false;g.add(ring);g.userData.floorRing=ring;
  const innerMaterial=new THREE.MeshBasicMaterial({color:0x7ce6ef,transparent:true,opacity:.18,depthWrite:false,side:THREE.DoubleSide});
  const inner=new THREE.Mesh(new THREE.CircleGeometry(1.01,48),innerMaterial);inner.rotation.x=-Math.PI/2;inner.position.y=.03;inner.visible=false;g.add(inner);g.userData.floorFill=inner;
  return g;
}
// Dedicated hall locations: never reuse purchase pads or room-door markers.
function rewardCaseCandidates(floorNumber){return floorNumber===2?[new THREE.Vector3(.55,0,3.6),new THREE.Vector3(.55,0,7.6)]:[new THREE.Vector3(.55,0,-5.5),new THREE.Vector3(.55,0,-1.2),new THREE.Vector3(.55,0,3.0)];}
function spawnRewardCoinCase(){
  const floorNumber=elevatorFloor===2?2:1,all=rewardCaseCandidates(floorNumber);
  const pointBlocked=point=>floorNumber===2?isUpstairsBlocked(point.x,point.z,.82):isBlocked(point.x,point.z,.82,'player');
  const overlapsPurchase=point=>upgradeZones.some(zone=>{
    const zoneFloor=['cardiology','doctorCardiology','xray','doctorXray','ultrasound','doctorUltrasound','ent','doctorEnt','surgeryBlock','surgeryOne','surgeryTwo','surgeryThree'].includes(zone.id)?2:1;
    return zoneFloor===floorNumber&&Math.hypot(point.x-zone.pos.x,point.z-zone.pos.z)<1.9;
  });
  const safe=all.filter(point=>!pointBlocked(point)&&!overlapsPurchase(point));
  const available=safe.length?safe:all.filter(point=>!overlapsPurchase(point));
  if(!available.length){rewardCoinCaseTimer=4;return;}
  const candidates=available.filter(point=>point.distanceTo(player.position)>2.2);
  const point=(candidates.length?candidates:available).sort((a,b)=>a.distanceTo(player.position)-b.distanceTo(player.position))[0];
  rewardCoinCase=makeRewardCoinCase();rewardCoinCase.position.copy(point);rewardCoinCase.userData.rewardAmount=rewardCoinCaseAmount();rewardCoinCaseFloor=floorNumber;rewardCoinCaseAge=0;(floorNumber===2?(makeUpstairsScene(),upstairsScene):scene).add(rewardCoinCase);
  if(rewardCoinCaseReward)rewardCoinCaseReward.querySelector('span').textContent=`+${rewardCoinCase.userData.rewardAmount}`;
}
function removeRewardCoinCase(cooldown=REWARD_CASE_COOLDOWN_SECONDS){rewardCoinCaseHint?.classList.remove('show');rewardCoinCaseReward?.classList.remove('show');if(rewardCoinCase?.parent)rewardCoinCase.parent.remove(rewardCoinCase);rewardCoinCase=null;rewardCoinCaseFloor=0;rewardCoinCaseAge=0;rewardCoinCaseTimer=cooldown;}
async function openRewardCoinCase(){
  if(!rewardCoinCase||rewardCoinCaseFloor!==elevatorFloor||rewardCoinCaseBusy)return;
  const reward=rewardCoinCase.userData.rewardAmount||rewardCoinCaseAmount();
  removeRewardCoinCase(REWARD_CASE_COOLDOWN_SECONDS);
  rewardCoinCaseBusy=true;window.trackHospitalEvent?.('ad_reward_requested',{placement:'coin_case'});
  const granted=await window.HospitalPlatform?.rewarded?.('hospital_coin_case');rewardCoinCaseBusy=false;
  if(!granted){window.trackHospitalEvent?.('ad_reward_failed',{placement:'coin_case'});window.showHospitalToast?.(window.t?.('adUnavailable','Ad unavailable')||'Ad unavailable');return;}
  playerCoins+=reward;updateCoinHud();window.queueCoinSound?.(1);saveGame();window.trackHospitalEvent?.('ad_reward_granted',{placement:'coin_case',coins:reward});
}
function updateRewardCoinCase(dt){
  if(window.HospitalPlatform?.adsEnabled===false){if(rewardCoinCase)removeRewardCoinCase(.8);rewardCoinCaseHint?.classList.remove('show');rewardCoinCaseReward?.classList.remove('show');return;}
  const unlocked=rewardAdsUnlocked&&(hospitalSave.roomLevels.lab||0)>0;
  if(!unlocked){if(rewardCoinCase)removeRewardCoinCase(.8);rewardCoinCaseHint?.classList.remove('show');rewardCoinCaseReward?.classList.remove('show');return;}
  if(openingTutorialActive){rewardCoinCaseHint?.classList.remove('show');rewardCoinCaseReward?.classList.remove('show');return;}
  if(!rewardCoinCase){rewardCoinCaseTimer-=dt;if(rewardCoinCaseTimer<=0)spawnRewardCoinCase();return;}
  if(rewardCoinCaseFloor!==elevatorFloor){removeRewardCoinCase(.8);return;}
  rewardCoinCaseAge+=dt;if(rewardCoinCaseAge>=REWARD_CASE_VISIBLE_SECONDS){removeRewardCoinCase(REWARD_CASE_COOLDOWN_SECONDS);return;}
  rewardCoinCase.userData.spinRoot.rotation.y+=dt*1.15;rewardCoinCase.position.y=.03;
  const near=player.position.distanceTo(rewardCoinCase.position)<1.65;rewardCoinCaseHint?.classList.toggle('show',near);
  if(rewardCoinCase.userData.floorRing){rewardCoinCase.userData.floorRing.visible=near;rewardCoinCase.userData.floorFill.visible=near;const pulse=1+Math.sin(performance.now()*.003)*.035;rewardCoinCase.userData.floorRing.scale.setScalar(pulse);}
  if(near&&rewardCoinCaseHint){const projected=rewardCoinCase.position.clone().add(new THREE.Vector3(0,1.28,0)).project(camera);positionScaledWorldBadge(rewardCoinCaseHint,(projected.x*.5+.5)*innerWidth,(-projected.y*.5+.5)*innerHeight);}
  if(rewardCoinCaseReward){const projected=rewardCoinCase.position.clone().add(new THREE.Vector3(0,.12,0)).project(camera),onScreen=projected.z>-1&&projected.z<1;rewardCoinCaseReward.classList.toggle('show',onScreen);if(onScreen){positionScaledWorldBadge(rewardCoinCaseReward,(projected.x*.5+.5)*innerWidth,(-projected.y*.5+.5)*innerHeight);}}
}
rewardCoinCaseHint?.addEventListener('click',openRewardCoinCase);
window.addEventListener('keydown',event=>{if(event.code==='KeyE'&&rewardCoinCase&&player.position.distanceTo(rewardCoinCase.position)<1.65)openRewardCoinCase();});

// A long 2×6 footprint: two coins across and six rows deep. Each stack grows
// to at most ten visible coins. Further value stays in the same pile logically.
const COIN_GRID = [
  [-0.20,-0.40], [0.20,-0.40],
  [-0.20, 0.00], [0.20, 0.00],
  [-0.20, 0.40], [0.20, 0.40],
];
const _coinSlots = {}; // "toX,toZ" -> кол-во монет на этом месте
const MAX_VISIBLE_COINS_PER_DROP = COIN_GRID.length * 10;

// Every reward unit is physical until the visual cap. Overflow is added to an
// existing collectible, preserving the full payout without extra rendering.
function throwCoin(fromX, fromZ, toX, toZ, amount, floor = 1) {
  if (!coinTpl) return;
  const key = floor + ':' + (Math.round(toX * 10)) + ',' + (Math.round(toZ * 10));
  const count = Math.max(1, Math.round(amount));
  for (let coinIndex = 0; coinIndex < count; coinIndex++) {
    const idx = (_coinSlots[key] || 0);
    if(idx>=MAX_VISIBLE_COINS_PER_DROP){
      const carrier=worldCoins.find(c=>c.slotKey===key)||flyingCoins.find(c=>c.slotKey===key&&c.land);
      if(carrier)carrier.amount=(carrier.amount||1)+1;
      continue;
    }
    _coinSlots[key] = idx + 1;
    const off = COIN_GRID[idx % COIN_GRID.length];
    const layer = Math.floor(idx / COIN_GRID.length);
    const mesh = coinTpl.clone();
    mesh.scale.setScalar(0.46);
    mesh.position.set(fromX, 0.8, fromZ);
    ((floor === 2 && upstairsScene) ? upstairsScene : scene).add(mesh);
    const from = new THREE.Vector3(fromX, 0.8, fromZ);
    // 0.08 is just above the scaled model thickness and leaves a hairline gap.
    const to = new THREE.Vector3(toX + off[0], 0.04 + layer * 0.08, toZ + off[1]);
    flyingCoins.push({ mesh, from, to, t: 0, dur: 0.52 + (coinIndex % 4) * 0.045, arcH: 1.35, land: true, amount: 1, slotKey: key, landingRY: PI2 });
  }
}

// Несколько монет рассыпаются равномерно по области (без пирамиды).
function scatterCoins(cx, cz, count, totalAmount) {
  if (!coinTpl) return;
  const perCoin = Math.ceil(totalAmount / count);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 0.18 + (i % 3) * 0.12;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const mesh = coinTpl.clone();
    mesh.scale.setScalar(0.38);
    mesh.position.set(x, 0.05, z);
    mesh.rotation.x = 0;
    mesh.rotation.y = PI2;
    scene.add(mesh);
    worldCoins.push({ mesh, pos: new THREE.Vector3(x, 0.05, z), amount: perCoin, phase: Math.random() * Math.PI * 2 });
  }
}

// Оставляем для совместимости (не используется в новой логике).
function spawnCoinCluster(x, z, amount, large = false) {
  scatterCoins(x, z, large ? 5 : 3, amount);
}

const ROOM_CAPACITY = 3; // two waiting + one being treated
const THERAPIST_QUEUE_SEAT_Y = 0.23;
const THERAPIST_QUEUE_SPOTS = [
  // One bench on each corridor wall: their backs touch the walls and each
  // patient looks toward the corridor / their destination, never into a room.
  // Collider half-width is .28 and an NPC adds .24 radius. Keep approach
  // points beyond that .52 boundary so standing up cannot resolve through a
  // wall or back into the cushion.
  { pos: new THREE.Vector3(-1.55, 0, 1.05), approach: new THREE.Vector3(-0.95, 0, 1.05), ry: PI2 },
  { pos: new THREE.Vector3( 3.55, 0, 2.95), approach: new THREE.Vector3( 2.95, 0, 2.95), ry: -PI2 },
];
// Special walking states that do not come from ROOM_DEFS. Room-specific
// queue/treatment states are detected from their definitions below, so adding
// another cabinet cannot silently create a walk-in-place phase.
const SPECIAL_VISITOR_WALK_PHASES = new Set([
  'toWaitingSeat', 'leavingWaitingSeat', 'toReception', 'leavingReception',
  'leavingUpstairsQueue',
  'leavingTherapistQueue', 'toCouch', 'toTable',
  'toTherapistMainQueue', 'toTherapistRoomEntry', 'enteringRoomDoor', 'crossingRoomDoor', 'neuroRoomForward', 'neuroChairApproach', 'neuroChairTurn',
  'leavingPediatricChair', 'leavingPediatricDoor',
  'leavingRoomFurniture', 'leavingRoomDoor', 'clearingRoomDoor',
  'toNextRoomDoor', 'leaving',
]);
const EXITING_VISITOR_PHASES = new Set([
  'leavingPediatricChair', 'leavingPediatricDoor',
  'leavingRoomFurniture', 'leavingRoomDoor', 'clearingRoomDoor',
  'toNextRoomDoor', 'leaving',
]);
const therapistActivePhases = ['leavingTherapistQueue', 'toCouch', 'onCouch', 'toTable', 'atTable'];
const therapistQueuePhases = ['toTherapistMainQueue', 'therapistMainWaiting'];

function isPediatricBusy() {
  return visitors.some(v => therapistActivePhases.includes(v.phase)) || isEmergencyRoomReserved('roomA') || isEmergencyStretcherInsideRoom('roomA');
}
function therapistLoad() {
  return visitors.filter(v => therapistActivePhases.includes(v.phase) || therapistQueuePhases.includes(v.phase)).length;
}
function therapistCapacity() {
  // The two queue sofas unlock together with the analysis area.
  return (hospitalSave.roomLevels.lab || 0) > 0 ? ROOM_CAPACITY : 1;
}
function isRoomVisitorPhase(def, phase, visitor = null) {
  if ([def.phases.queuing, def.phases.waiting, def.phases.going, def.phases.active].includes(phase)) return true;
  if (phase === 'leavingUpstairsQueue' && visitor?.departureRoomDef?.id === def.id) return true;
  if (visitor?.entryRoomDef?.id === def.id && ['enteringRoomDoor', 'crossingRoomDoor'].includes(phase)) return true;
  // Neurology has three explicit approach phases before the common "going"
  // phase. They reserve the treatment place just like an active patient.
  return def.id === 'procedure' && ['neuroRoomForward', 'neuroChairApproach', 'neuroChairTurn'].includes(phase);
}
// A treatment place remains locked while its previous patient walks away from
// the furniture, reaches the doorway and takes the first step into the hall.
// This is deliberately separate from roomLoad: queue capacity may be free,
// while the doorway itself must still admit only one patient at a time.
function isVisitorClearingRoom(visitor, def) {
  if (!visitor || !def) return false;
  if (['leavingRoomFurniture','leavingRoomDoor'].includes(visitor.phase) && visitor.roomExitDef?.id === def.id) return true;
  if (visitor.phase === 'clearingRoomDoor' && visitor.clearedRoomDef?.id === def.id) return true;
  return def.id === 'roomA' && ['leavingPediatricChair','leavingPediatricDoor'].includes(visitor.phase);
}
function roomDoorLocked(def, exceptVisitor = null) {
  return isEmergencyRoomReserved(def.id) || isEmergencyStretcherInsideRoom(def.id) || visitors.some(visitor => visitor !== exceptVisitor && isVisitorClearingRoom(visitor, def));
}
function roomLoad(def) {
  return visitors.filter(v => isRoomVisitorPhase(def, v.phase, v)).length;
}
function roomCapacity(def) { return 1 + (def.queueCapacity || 0); }
function roomReservationCount(def, exceptVisitor = null) {
  return visitors.filter(v => v !== exceptVisitor && v.reservedRoomId === def.id && !isRoomVisitorPhase(def, v.phase, v)).length;
}
function roomDemand(def, exceptVisitor = null) { return roomLoad(def) + roomReservationCount(def, exceptVisitor); }
function hasRoomCapacity(def, exceptVisitor = null) { return roomDemand(def, exceptVisitor) < roomCapacity(def); }
function isRoomBusy(def) { return !hasRoomCapacity(def); }

// Reserve the single treatment station as soon as a destination is selected.
// This closes the travel-time race where two patients chose the same room.
function reserveRoom(visitor, def) {
  if (!def || !hasRoomCapacity(def, visitor)) return false;
  visitor.reservedRoomId = def.id;
  return true;
}

function sendToTherapistCouch(visitor, enterFromDoor = false) {
  visitor.waiting = false;
  // A seated patient starts inside the sofa collider. First step out through
  // the open side assigned to that exact seat; only then calculate the route
  // to the therapist. Building A* from the cushion could select a grid cell
  // behind the room wall, especially for the right-hand sofa.
  if (!enterFromDoor && visitor.phase === 'therapistMainWaiting' && Number.isInteger(visitor.queueSlot)) {
    const queueSpot = THERAPIST_QUEUE_SPOTS[visitor.queueSlot];
    visitor.queueSlot = null;
    visitor.phase = 'leavingTherapistQueue';
    visitor.poseTransition = null;
    visitor.model.position.y = 0;
    setVisitorExitLeg(visitor, queueSpot.approach);
    playVisitorWalk(visitor);
    return;
  }
  visitor.queueSlot = null;
  if (enterFromDoor) {
    // The patient is already aligned with the therapist doorway in the
    // corridor. Cross the opening first, then build the short furniture path.
    visitor.phase = 'toTherapistRoomEntry';
    visitor.model.position.y = 0;
    visitor.poseTransition = null;
    setVisitorExitLeg(visitor, new THREE.Vector3(4.55, 0, -1.0));
    playVisitorWalk(visitor);
    return;
  }
  visitor.phase = 'toCouch';
  visitor.model.position.y = 0;
  visitor.poseTransition = null;
  setVisitorTarget(visitor, new THREE.Vector3(6.45, 0, 0.15));
  playVisitorWalk(visitor);
}
function moveToTherapistQueue(visitor) {
  const occupied = new Set(visitors
    .filter(v => therapistQueuePhases.includes(v.phase))
    .map(v => v.queueSlot)
    .filter(Number.isInteger));
  const slot = THERAPIST_QUEUE_SPOTS.findIndex((_, index) => !occupied.has(index));
  if (slot < 0) return false;
  const spot = THERAPIST_QUEUE_SPOTS[slot];
  visitor.phase = 'toTherapistMainQueue';
  visitor.waiting = false;
  visitor.queueSlot = slot;
  visitor.queueRY = spot.ry;
  setVisitorTarget(visitor, spot.approach);
  playVisitorWalk(visitor);
}
function advanceTherapistQueue() {
  if (isPediatricBusy() || roomDoorLocked({id:'roomA'})) return;
  const next = visitors.find(v => v.phase === 'therapistMainWaiting');
  if (next) sendToTherapistCouch(next);
}
function moveToRoomQueue(visitor, def) {
  if (!hasRoomCapacity(def, visitor)) return false;
  // A future second-floor cabinet uses the same elevator flow as the player.
  // Reserve the destination before sending the patient to the lift so the
  // queue cannot be claimed by someone else while the doors are travelling.
  if ((visitor.floor || 1) === 1 && visitorNeedsSecondFloor(def)) {
    return routeVisitorToLift(visitor, def);
  }
  // A completely free laboratory receives its first patient immediately.
  // Waiting sofas are for the second and third visitors only.
  // A treatment slot is occupied as soon as a patient is walking to it. Use
  // the definition's phase set explicitly so a second patient can never be
  // sent through the doorway while the first one is being examined.
  const roomIsEmpty = !isEmergencyRoomReserved(def.id) && !isEmergencyStretcherInsideRoom(def.id) && !visitors.some(v => v !== visitor && (isRoomVisitorPhase(def, v.phase, v) || isVisitorClearingRoom(v, def)));
  if (def.id === 'lab' && roomIsEmpty) {
    visitor.phase = def.phases.going;
    visitor.inTreatment = false;
    visitor.waiting = false;
    visitor.queueSlot = null;
    visitor.reservedRoomId = null;
    setVisitorTarget(visitor, def.treatPos);
    playVisitorWalk(visitor);
    return true;
  }
  if (def.id === 'procedure' && roomIsEmpty) {
    visitor.phase = 'neuroRoomForward';
    visitor.inTreatment = false; visitor.waiting = false; visitor.queueSlot = null; visitor.reservedRoomId = null;
    setVisitorTarget(visitor, def.chairEntryForward); playVisitorWalk(visitor);
    return true;
  }
  // As with analyses and neurology, the first surgery patient goes straight
  // into a free room. Previously they were sent to a sofa for a single frame
  // and immediately called back, which could leave the first post-therapist
  // visitor caught between the queue and treatment phases.
  // Buffet customers always join the physical line first, even when the
  // counter is empty. Reserving the counter from the hospital entrance made
  // everybody already standing nearby wait for a distant, slow walker.
  if (roomIsEmpty && def.id !== 'bakery') {
    visitor.phase = def.phases.going;
    visitor.inTreatment = false;
    visitor.waiting = false;
    visitor.queueSlot = null;
    visitor.reservedRoomId = null;
    setVisitorTarget(visitor, def.treatPos);
    playVisitorWalk(visitor);
    return true;
  }
  const occupied = new Set(visitors
    .filter(v => v !== visitor && (v.phase === def.phases.queuing || v.phase === def.phases.waiting))
    .map(v => v.queueSlot)
    .filter(Number.isInteger));
  const usableQueueSpots = def.queueSpots.slice(0, def.queueCapacity || 0);
  const slot = usableQueueSpots.findIndex((_, index) => !occupied.has(index));
  if (slot < 0) return false;
  visitor.phase = def.phases.queuing;
  visitor.inTreatment = false;
  visitor.waiting = false;
  visitor.queueSlot = slot;
  visitor.queueRY = def.queueFacing?.[slot] ?? def.queueRY;
  visitor.reservedRoomId = null;
  setVisitorTarget(visitor, def.queueApproaches?.[slot] || def.queueSpots[slot]);
  return true;
}
function shiftRoomQueue(def) {
  if (def.id !== 'bakery') return;
  // Do not retarget people who are still walking to the line. That was making
  // their destination jump and producing the visible back-and-forth loops.
  const movingSlots = new Set(visitors
    .filter(visitor => visitor.phase === def.phases.queuing)
    .map(visitor => visitor.queueSlot)
    .filter(Number.isInteger));
  const availableSlots = def.queueSpots
    .map((_, index) => index)
    .filter(index => !movingSlots.has(index));
  const line = visitors
    .filter(visitor => visitor.phase === def.phases.waiting)
    .sort((a, b) => (a.bakeryQueueArrivedAt ?? Infinity) - (b.bakeryQueueArrivedAt ?? Infinity));
  line.forEach((visitor, lineIndex) => {
    const slot = availableSlots[lineIndex];
    if (!Number.isInteger(slot) || visitor.queueSlot === slot) return;
    visitor.queueSlot = slot;
    visitor.queueRY = def.queueFacing?.[slot] ?? def.queueRY;
    visitor.phase = def.phases.queuing;
    visitor.waiting = false;
    visitor.poseTransition = null;
    visitor.model.position.y = 0;
    // Every customer moves one short place along the same clear straight line.
    // A* made each of them choose a different detour around the counter.
    setVisitorExitLeg(visitor, def.queueApproaches?.[slot] || def.queueSpots[slot]);
    playVisitorWalk(visitor);
  });
}

function visitorLaneOffset(visitor) {
  if (visitor.exitLaneOffset === undefined) {
    const visitorIndex = Math.max(0, visitors.indexOf(visitor));
    visitor.exitLaneOffset = [-0.34, 0, 0.34][visitorIndex % 3];
  }
  return visitor.exitLaneOffset;
}

function clearRoomDoor(visitor, def) {
  const door = def.exitDoor;
  // Cross the narrow doorway through its centre. Lane offsets are applied to
  // the following corridor legs; applying them inside the opening made the
  // first lane catch the wall edge while the other two visitors passed.
  visitorLaneOffset(visitor);
  const corridorX = door.x > 2 ? 2.55 : -1.15;
  visitor.phase = 'clearingRoomDoor';
  visitor.clearedRoomDef = def;
  visitor.waiting = false;
  // This is a short, known-clear step straight through the doorway. Running
  // A* here could snap two visitors to the same nearby grid cell and leave
  // them walking in place immediately after the therapist.
  setVisitorExitLeg(visitor, new THREE.Vector3(corridorX, 0, door.z));
  playVisitorWalk(visitor);
}

function finishPatientRoute(visitor, justExitedRoom = null) {
  visitor.inTreatment = false;
  // Upstairs patients return through the elevator before using the normal
  // first-floor exit route. This prevents them from walking into the lower
  // wall after treatment.
  if (visitor.floor === 2) {
    visitor.pendingLiftRoom = '__return_home__';
    visitor.pendingLiftFloor = 1;
    visitor.phase = 'toVisitorLift';
    visitor.waiting = false;
    setVisitorTarget(visitor, new THREE.Vector3(1, 0, 15.65));
    playVisitorWalk(visitor);
    return;
  }
  visitor.waiting = false;
  visitor.poseTransition = null;
  visitor.phase = 'leaving';
  // Выход состоит из проходов между кабинетами: NPC никогда не выбирает прямую
  // линию сквозь стену, даже если завершил приём в дальнем кабинете.
  const x = visitor.model.position.x;
  const z = visitor.model.position.z;
  let roomDoor, exitFurniture, roomCoinDrop;
  if (justExitedRoom) {
    // The reward was already dropped at the room door. Starting another
    // in-room exit path here made patients turn around and enter again.
    roomDoor = justExitedRoom.exitDoor.clone();
    exitFurniture = null;
    roomCoinDrop = null;
  } else if (x < 0 && z > 8) {
    // Офтальмология (z∈[8,14])
    roomDoor      = new THREE.Vector3(-0.5, 0, 11.0);
    exitFurniture = new THREE.Vector3(-4.0, 0, 12.5);
    roomCoinDrop  = new THREE.Vector3(-0.55, 0, 11.8);
  } else if (x < 0 && z > 2) {
    // Терапевт (z∈[2,8])
    roomDoor      = new THREE.Vector3(-1.55, 0, 3.0);
    exitFurniture = new THREE.Vector3(-3.0, 0, 6.5);
    roomCoinDrop  = new THREE.Vector3(-1.20, 0, 4.65);
  } else if (x < 0 && z > -2) {
    // Стоматология (z∈[-2,2])
    roomDoor      = new THREE.Vector3(-0.5, 0, -0.5);
    exitFurniture = new THREE.Vector3(-4.0, 0,  1.5);
    roomCoinDrop  = new THREE.Vector3(-0.55, 0, -0.10);
  } else if (x < 0) {
    // Буфет (рецепция, z < -2)
    roomDoor      = new THREE.Vector3(-0.55, 0, -4.15);
    exitFurniture = new THREE.Vector3(-2.5,  0, -5.5);
    roomCoinDrop  = new THREE.Vector3(-0.15, 0, -4.7);
  } else if (z > 8) {
    roomDoor      = new THREE.Vector3(3.55, 0, 11.0);
    exitFurniture = new THREE.Vector3(7.5, 0, 9.45);
    roomCoinDrop  = new THREE.Vector3(3.20, 0, 12.65);
  } else if (z > 2) {
    roomDoor      = new THREE.Vector3(3.55, 0, 5.0);
    exitFurniture = new THREE.Vector3(4.65, 0, 4.65);
    roomCoinDrop  = new THREE.Vector3(3.20, 0, 5.8);
  } else {
    roomDoor      = new THREE.Vector3(3.55, 0, -1.0);
    exitFurniture = new THREE.Vector3(7.25, 0, -1.55);
    // Slightly deeper into the corridor than the doorway, so the stack does
    // not sit directly in the entrance to the therapist room.
    roomCoinDrop  = new THREE.Vector3(3.20, 0, 0.65);
  }
  visitor.exitFurniture = exitFurniture;
  visitor.exitDoor = roomDoor;
  visitor.exitEscapingFurniture = !!exitFurniture;
  // The reward appears only after the patient reaches the doorway, not while
  // they are still being treated inside the cabinet.
  visitor.roomCoinDrop = roomCoinDrop;
  // A completed visit also pays a separate stack when the patient passes the
  // reception desk on the way out.
  visitor.receptionCoinReward = 1;
  const exitLane = visitorLaneOffset(visitor);
  const exitingLeftCabinet = !!justExitedRoom && justExitedRoom.exitDoor.x < 0;
  // A direct line from the left rooms to reception cuts through the desk.
  // First use the unobstructed right side of the corridor, then turn below
  // the desk toward the hospital exit.
  visitor.exitRoute = exitingLeftCabinet
    ? [
        new THREE.Vector3(2.55, 0, justExitedRoom.exitDoor.z),
        new THREE.Vector3(2.55, 0, -4.25),
        new THREE.Vector3(2.15 + exitLane, 0, -4.25),
        new THREE.Vector3(-1.0 + exitLane, 0, -7.25),
        new THREE.Vector3(-1.0 + exitLane, 0, -10.0),
      ]
    : [
        new THREE.Vector3(2.15 + exitLane, 0, -4.25),
        new THREE.Vector3(-1.0 + exitLane, 0, -7.25),
        new THREE.Vector3(-1.0 + exitLane, 0, -10.0),
      ];
  setVisitorExitLeg(visitor, exitFurniture || visitor.exitRoute[0]);
  if (visitor.runAction) {
    [visitor.sitAction, visitor.lieAction, visitor.idleAction].forEach(a => a && a.fadeOut(0.2));
    visitor.runAction.reset().fadeIn(0.2).play();
  }
  visitor.model.position.y = 0;
}

// Last-resort recovery for a visitor whose path repeatedly cannot advance.
// The first recovery cancels the remaining examinations and routes them home;
// if even that route is impossible, the visitor is removed instead of
// blocking a doorway or queue forever.
function sendBrokenVisitorHome(visitor) {
  visitor.inTreatment = false;
  visitor.waiting = false;
  visitor.poseTransition = null;
  visitor.queueSlot = null;
  visitor.route = [];
  visitor.routeIndex = 0;
  visitor.roomExitDef = null;
  visitor.reservedRoomId = null;
  visitor.pendingRouteRoom = null;
  visitor.clearedRoomDef = null;
  visitor.pendingCoinReward = 0;
  visitor.roomCoinDrop = null;
  visitor.phase = 'leaving';
  visitor.model.position.y = 0;
  visitor.emergencyRecovery = true;
  visitor.stuckRetries = 0;
  visitor.stuckTime = 0;
  visitor.exitEscapingFurniture = false;
  const exitLane = visitorLaneOffset(visitor);
  visitor.exitRoute = [
    new THREE.Vector3(2.15 + exitLane, 0, -4.25),
    new THREE.Vector3(-1.0 + exitLane, 0, -7.25),
    new THREE.Vector3(-1.0 + exitLane, 0, -10.0),
  ];
  const x = visitor.model.position.x;
  const z = visitor.model.position.z;
  const firstSafePoint = x > 2
    ? new THREE.Vector3(2.35, 0, z)
    : x < -2
      ? new THREE.Vector3(-1.15, 0, z)
      : visitor.exitRoute.shift();
  setVisitorTarget(visitor, firstSafePoint);
  playVisitorWalk(visitor);
}

// Единственная точка, где выбираются обследования.
// Новая комната = новая запись в ROOM_DEFS; этот код не меняется.
function getAvailableExams() {
  return ROOM_DEFS.filter(d => !d.excludeFromMedicalRoute && (hospitalSave.roomLevels[d.levelKey] || 0) > 0).map(d => d.id);
}
// Общий коэффициент активности пациентов: чаще выбирают обследования и
// дополнительные остановки, но вероятность никогда не становится выше 100%.
const PATIENT_ACTIVITY_MULTIPLIER = 1.3;
const patientChance = probability => Math.min(1, probability * PATIENT_ACTIVITY_MULTIPLIER);

function assignPatientRoute(visitor) {
  // A repeat visit to the therapist is the end of this patient's route.
  // Without this branch they could be sent straight back to analyses forever.
  if (visitor.returningToTherapist) {
    visitor.returningToTherapist = false;
    visitor.route = [];
    visitor.routeIndex = 0;
    return null;
  }
  const available = getAvailableExams();
  const shuffled = available.sort(() => Math.random() - 0.5);
  // В среднем пациент проходит на 30% больше профильных кабинетов.
  const baseExamCount = 1 + Math.floor(Math.random() * Math.min(3, shuffled.length));
  const examCount = Math.min(shuffled.length, Math.max(1, Math.ceil(baseExamCount * PATIENT_ACTIVITY_MULTIPLIER)));
  const route = shuffled.slice(0, examCount);
  // The temporary 100% buffet test happens before registration, directly at
  // the entrance. Medical route generation must not add a duplicate visit.
  visitor.route = route;
  visitor.routeIndex = 0;
  return visitor.route[0] || null;
}

function corridorPointForRoom(def) {
  const door = def.exitDoor;
  return new THREE.Vector3(door.x > 2 ? 2.55 : -1.15, 0, door.z);
}

function stageVisitorAtNextRoomDoor(visitor, def, followUp = false) {
  visitor.phase = 'toNextRoomDoor';
  visitor.pendingRouteRoom = def.id;
  visitor.pendingTherapistFollowUp = followUp;
  visitor.waiting = false;
  // Inter-room travel may cross corridor sofas and upgrade props. Use A*
  // here; the old straight segment could keep walking into either obstacle.
  setVisitorTarget(visitor, corridorPointForRoom(def));
  playVisitorWalk(visitor);
}

function sendToCurrentRoute(visitor, justExitedRoom = null) {
  // After analyses, some patients need a brief follow-up. It is allowed only
  // when the therapist has nobody in treatment or waiting, so no new queue is
  // created by the return visit.
  if (justExitedRoom?.id === 'lab' && !visitor.labFollowUpChecked) {
    visitor.labFollowUpChecked = true;
    if (!isPediatricBusy() && therapistLoad() === 0 && Math.random() < patientChance(0.30)) {
      visitor.returningToTherapist = true;
      stageVisitorAtNextRoomDoor(visitor, {
        id: 'roomA', exitDoor: new THREE.Vector3(3.55, 0, -1.0),
      }, true);
      return;
    }
  }
  // Long routes pause at the buffet after the second completed examination.
  const hasRemainingMedical = visitor.route?.slice(visitor.routeIndex).some(id => id !== 'bakery');
  if (!visitor.midRouteBakery && (visitor.completedMedicalExams || 0) >= 2 && hasRemainingMedical && (hospitalSave.roomLevels.bakery || 0) > 0 && (hospitalSave.bakeryStock || 0) > 0) {
    visitor.midRouteBakery = true;
    visitor.route.splice(visitor.routeIndex, 0, 'bakery');
  }  // Do not freeze at a full cabinet. The patient skips that examination and
  // tries the next one; with no destinations left, they simply leave.
  while (visitor.route && visitor.routeIndex < visitor.route.length) {
    const exam = visitor.route[visitor.routeIndex];
    const def = ROOM_DEFS.find(d => d.id === exam);
    if (def) {
      if ((visitor.floor || 1) === 2 && !visitorNeedsSecondFloor(def)) {
        visitor.pendingLiftRoom = def.id;
        visitor.pendingLiftFloor = 1;
        visitor.phase = 'toVisitorLift';
        setVisitorTarget(visitor, new THREE.Vector3(1, 0, 15.65));
        playVisitorWalk(visitor);
        return;
      }
      // Between cabinets, first travel along the open corridor to the next
      // doorway. The short second path then only has to enter one room.
      if (justExitedRoom) {
        if (reserveRoom(visitor, def)) {
          stageVisitorAtNextRoomDoor(visitor, def);
          return;
        }
        visitor.routeIndex++;
        continue;
      }
      if (moveToRoomQueue(visitor, def)) return;
    }
    visitor.routeIndex++;
  }
  // Once every examination is complete, give another 40% of patients a
  // final buffet visit on the way out. Guard it so a retry/recovery cannot
  // append the same stop repeatedly.
  if (!visitor.afterRouteBakery && (hospitalSave.roomLevels.bakery || 0) > 0 && Math.random() < patientChance(0.40)) {
    visitor.afterRouteBakery = true;
    visitor.route = visitor.route || [];
    visitor.route.push('bakery');
    return sendToCurrentRoute(visitor, justExitedRoom);
  }
  finishPatientRoute(visitor, justExitedRoom);
}

// A room pays out at its doorway. This is also used between two examinations,
// so a completed consultation never holds its coins until the final exit.
function leaveRoomAfterTreatment(visitor, def) {
  visitor.inTreatment = false;
  visitor.waiting = false;
  visitor.poseTransition = null;
  visitor.roomExitDef = def;
  visitor.reservedRoomId = null;
  visitor.phase = 'leavingRoomFurniture';
  visitor.model.position.y = 0;
  playVisitorWalk(visitor);
  setVisitorTarget(visitor, def.exitFurniture);
}

function autoDoctorReachedTask(room) {
  const doctor = autoDoctors[room];
  if (!doctor || doctor.sitTransition) return false;
  // A doctor who is already seated exactly at the requested chair is ready.
  // Do not let an obsolete one-cell approach path keep the treatment stalled.
  if (doctor.workPose === 'Sit' && doctor.pose === 'Sit' &&
      doctor.model.position.distanceTo(doctor.target) < 0.14) return true;
  const pathFinished = !doctor.path || doctor.pathIndex >= doctor.path.length;
  return pathFinished && doctor.model.position.distanceTo(doctor.target) < 0.14 && doctor.pose === doctor.workPose;
}

function assignTreatmentDoctorTask(def, patient) {
  if (def.id === 'cardiology' || def.id === 'xray' || def.id === 'ultrasound' || def.id === 'ent') return assignUpstairsDoctorTask(def, patient);
  const secondStage = patient.secondStageRoomId === def.id && !!def.secondDoctorWorkPos;
  const playerUsesDoctorChair = (secondStage && def.id === 'therapist' && playerSeat?.id === 'surgery') ||
                                (!secondStage && def.id === 'ophthalmology' && playerSeat?.id === 'ophthalmology') ||
                                (!secondStage && def.id === 'dentist' && playerSeat?.id === 'dentist');
  if (playerUsesDoctorChair) {
    const waitPos = def.id === 'ophthalmology'
      ? new THREE.Vector3(-7.45, 0, 12.15)
      : def.id === 'dentist'
        ? new THREE.Vector3(-6.85, 0, -1.45)
        : new THREE.Vector3(-5.55, 0, 4.85);
    setAutoDoctorTask(def.id, waitPos, 'Idle', 0);
  } else {
    setAutoDoctorTask(
      def.id,
      secondStage ? def.secondDoctorWorkPos : def.doctorWorkPos,
      secondStage ? (def.secondDoctorWorkPose || 'Idle') : (def.doctorWorkPose || 'Idle'),
      secondStage ? def.secondDoctorWorkAngle : def.doctorWorkAngle,
      secondStage ? (def.secondDoctorSeatApproach || null) : def.doctorSeatApproach,
    );
  }
  return autoDoctorReachedTask(def.id);
}

// Общая логика обновления одного кабинета-обследования за тик.
function updateRoom(def, dt) {
  const playerOnRoomFloor = (def.floor || 1) === elevatorFloor;
  const roomFloor=def.floor||1;
  const isDoctorHired = def.alwaysAutoServe || hospitalSave.hiredDoctors[def.id];
  const inTreatment   = visitors.find(v => (v.floor||1)===roomFloor&&v.phase === def.phases.active);
  const nextWaiting   = visitors
    .filter(v => (v.floor||1)===roomFloor&&v.phase === def.phases.waiting)
    .sort((a,b)=>def.id==='bakery'
      ? (a.bakeryQueueArrivedAt??Infinity)-(b.bakeryQueueArrivedAt??Infinity)
      : (a.queueSlot??99)-(b.queueSlot??99))[0];
  // A patient who is still walking toward the chair already reserves it.
  // Without this, the next frame could send a second patient inside too.
  const hasReservation = visitors.some(v => (v.floor||1)===roomFloor&&(v.phase === def.phases.going || v.phase === def.phases.active ||
    (v.phase === 'leavingUpstairsQueue' && v.departureRoomDef?.id === def.id) ||
    (v.entryRoomDef?.id === def.id && ['enteringRoomDoor', 'crossingRoomDoor'].includes(v.phase)) ||
    (def.id === 'procedure' && (v.phase === 'neuroRoomForward' || v.phase === 'neuroChairApproach' || v.phase === 'neuroChairTurn'))));
  // The buffet counter opens directly into its standing line. The next buyer
  // can step forward as soon as the counter is free; waiting for the previous
  // customer to cross the distant room exit created a three-second dead gap.
  const doorwayOccupied = def.id === 'bakery' ? false : roomDoorLocked(def);
  // Пересадить первого ждущего пациента в кресло/кушетку, если оно свободно
  if (nextWaiting && !hasReservation && !doorwayOccupied) {
    const waitingQueueSlot = nextWaiting.queueSlot;
    if (def.id === 'bakery') nextWaiting.bakeryQueueArrivedAt = null;
    nextWaiting.queueSlot = null;
    nextWaiting.waiting = false;
    nextWaiting.model.position.y = 0;
    nextWaiting.poseTransition = null;
    // On the second floor a seated visitor must first step straight out from
    // the sofa.  Routing to the cabinet immediately made the first diagonal
    // leg cut through the cushion and armrest.
    const queueDeparture = def.queueApproaches?.[waitingQueueSlot];
    if (queueDeparture) {
      nextWaiting.phase = 'leavingUpstairsQueue';
      nextWaiting.departureRoomDef = def;
      setVisitorTarget(nextWaiting, queueDeparture);
      playVisitorWalk(nextWaiting);
    } else if (def.entryDoor) {
      nextWaiting.phase = 'enteringRoomDoor';
      nextWaiting.entryRoomDef = def;
      setVisitorExitLeg(nextWaiting, def.entryDoor);
    } else if (def.id === 'bakery') {
      nextWaiting.phase = def.phases.going;
      setVisitorExitLeg(nextWaiting, def.treatPos);
    } else {
      nextWaiting.phase = def.id === 'procedure' ? 'neuroRoomForward' : def.phases.going;
      setVisitorTarget(nextWaiting, def.id === 'procedure' ? def.chairEntryForward : def.treatPos);
    }
    if (nextWaiting.runAction) {
      [nextWaiting.idleAction, nextWaiting.sitAction, nextWaiting.lieAction].forEach(a => a && a.fadeOut(0.16));
      nextWaiting.runAction.reset().fadeIn(0.16).play();
    }
    shiftRoomQueue(def);
  }
  // Процедура
  if (inTreatment) {
    const speed = def.speedMult * (1 + (hospitalProfile.bonuses.care || 0) * .08);
    const isSecondStage = inTreatment.secondStageRoomId === def.id;
    const activeInteractPos = isSecondStage && def.secondInteractPos ? def.secondInteractPos : def.interactPos;
    // The dentist stool's animation root is slightly offset from its visual
    // cushion. Treat an occupied dentist chair as in-range directly.
    const seatedAtWorkstation = playerOnRoomFloor && !isSecondStage && def.id === 'dentist' && playerSeat?.id === 'dentist';
    const atRoom = playerOnRoomFloor && (seatedAtWorkstation || Math.hypot(player.position.x - activeInteractPos.x, player.position.z - activeInteractPos.z) < (isSecondStage ? (def.secondInteractR || def.interactR) : def.interactR));
    const hasBakeryStock = def.id !== 'bakery' || hospitalSave.bakeryStock > 0;
    const bakeryWorkerBusy = def.id === 'bakery' && bakeryWorkerSupplyPhase !== 'idle';
    const doctorReady = hasBakeryStock && !bakeryWorkerBusy && (def.alwaysAutoServe || (isDoctorHired && assignTreatmentDoctorTask(def, inTreatment)));
    const seatedPlayerCanWork = !isSecondStage && playerSeat?.room === def.id;
    const playerCanWork = hasBakeryStock && atRoom && (!moving || seatedPlayerCanWork);
    if (isDoctorHired && doctorReady) def.holdTimer = Math.min(def.holdTimer + dt * 0.62 * speed * nearbyDoctorCosmeticMultiplier(activeInteractPos), INTERACT_DUR);
    else if (playerCanWork) def.holdTimer = Math.min(def.holdTimer + dt * speed * cosmeticPlayerActionMultiplier(), INTERACT_DUR);
    const _defActive = doctorReady || playerCanWork;
    if (def.id === 'lab') updateLabParticles(dt, _defActive);
    if (def.id === 'procedure') updateSpecialtyParticles(dt, def.id, _defActive && !isSecondStage);
    if (def.id === 'ophthalmology') updateEyeExamParticles(dt, isSecondStage && _defActive);
    if (roomTreatmentFx[def.id]) {
      const effectStageActive = def.id === 'xray' ? isSecondStage : !isSecondStage;
      updateRoomTreatmentFx(def.id, dt, _defActive && effectStageActive);
    }
    if (!def.secondInteractPos || !isSecondStage) {
      const progressPos = def.progPos || def.interactPos;
      showZProg(def.progId, def.holdTimer / INTERACT_DUR, progressPos.x, def.progY, progressPos.z, def.progIcon, _defActive);
    } else hideZProg(def.progId);
    if (def.secondInteractPos && isSecondStage) {
      showZProg(def.secondProgId, def.holdTimer / INTERACT_DUR, def.secondInteractPos.x, def.progY, def.secondInteractPos.z, def.secondProgIcon, _defActive);
    }
    if (def.holdTimer >= INTERACT_DUR) {
      def.holdTimer = 0;
      if(playerCanWork)window.playSound?.('scroll');
      else window.playSoundAt?.('scroll',activeInteractPos.x,activeInteractPos.z,def.floor||1,{maxDistance:4.8,volume:.86});
      if (def.secondInteractPos && !isSecondStage) {
        // Specialty rooms use a second consultation stage at the desk after
        // the chair/couch examination.
        inTreatment.secondStageRoomId = def.id;
        inTreatment.inTreatment = false;
        inTreatment.waiting = false;
        inTreatment.poseTransition = null;
        inTreatment.model.position.y = 0;
        inTreatment.arrivalY = 0;
        inTreatment.phase = def.phases.going;
        setVisitorTarget(inTreatment, def.deskTreatPos);
        playVisitorWalk(inTreatment);
        return;
      }
      if (def.id === 'bakery') {
        launchBakeryPurchaseAnimation(inTreatment);
        hospitalSave.bakeryStock = Math.max(0, hospitalSave.bakeryStock - 1);
        syncBakeryDisplayStock();
        if (tutorialTask?.id === 'bakeryServe') {
          setNextConstructionTutorialTask();
        }
      }
      // Coins are dropped outside the cabinet when the patient leaves, rather
      // than appearing under the furniture during treatment.
      inTreatment.pendingCoinReward = (inTreatment.pendingCoinReward || 0) + roomCoinReward(def);
      if (def.id !== 'bakery') earnProfileXp(1);
      if (def.id !== 'bakery') recordCareRushTreatment();
      window.trackHospitalEvent?.('treatment_completed',{room:def.id,by:isDoctorHired?'doctor':'player',floor:1});
      inTreatment.secondStageRoomId = null;
      if (def.id !== 'bakery') inTreatment.completedMedicalExams = (inTreatment.completedMedicalExams || 0) + 1;
      inTreatment.routeIndex = (inTreatment.routeIndex || 0) + 1;
      leaveRoomAfterTreatment(inTreatment, def);
    }
  } else {
    if (def.id === 'lab') updateLabParticles(dt, false);
    if (def.id === 'procedure') updateSpecialtyParticles(dt, def.id, false);
    if (def.id === 'ophthalmology') updateEyeExamParticles(dt, false);
    if (roomTreatmentFx[def.id]) updateRoomTreatmentFx(def.id, dt, false);
    hideZProg(def.progId);
    if (def.secondProgId) hideZProg(def.secondProgId);
    def.holdTimer = 0;
    if (isDoctorHired && !(def.id === 'bakery' && bakeryWorkerSupplyPhase !== 'idle')) runDoctorIdleRoutine(def.id, dt);
  }
}

function ensureBakeryCarryBox() {
  if (bakeryCarryBox) return bakeryCarryBox;
  bakeryCarryBox = new THREE.Group();
  const cardboard = new THREE.MeshStandardMaterial({ color: 0xb67b3f, roughness: .72 });
  const tape = new THREE.MeshStandardMaterial({ color: 0xe4c98d, roughness: .66 });
  bakeryCarryBox.add(
    new THREE.Mesh(new THREE.BoxGeometry(.58, .42, .48), cardboard),
    new THREE.Mesh(new THREE.BoxGeometry(.10, .425, .485), tape),
  );
  bakeryCarryBox.position.set(0, .925, .45);
  bakeryCarryBox.rotation.x = -.12;
  bakeryCarryBox.visible = false;
  player.add(bakeryCarryBox);
  return bakeryCarryBox;
}

function ensureBakeryWorkerCarryBox() {
  const worker = autoDoctors.bakery;
  if (!worker) return null;
  if (bakeryWorkerCarryBox?.parent === worker.model) return bakeryWorkerCarryBox;
  const cardboard = new THREE.MeshStandardMaterial({ color: 0xb67b3f, roughness: .72 });
  const tape = new THREE.MeshStandardMaterial({ color: 0xe4c98d, roughness: .66 });
  bakeryWorkerCarryBox = new THREE.Group();
  // The worker model is scaled to .48, whereas the player's box is attached
  // to an unscaled parent. Compensate here so both boxes have the same world
  // size and sit at the hands rather than near the character's feet.
  bakeryWorkerCarryBox.add(new THREE.Mesh(new THREE.BoxGeometry(1.21,.88,1.00),cardboard),new THREE.Mesh(new THREE.BoxGeometry(.19,.90,1.02),tape));
  bakeryWorkerCarryBox.position.set(0,1.88,.92); bakeryWorkerCarryBox.rotation.x=-.10; bakeryWorkerCarryBox.visible=false;
  worker.model.add(bakeryWorkerCarryBox);
  return bakeryWorkerCarryBox;
}

function launchBakerySupplyAnimation(carrier = bakeryCarryBox, productCount = 2) {
  const from = new THREE.Vector3();
  carrier?.getWorldPosition(from);
  // Products travel to exactly the display meshes that will become visible.
  const flyingTargets = new Set(bakerySupplyFlights.map(flight => flight.target));
  const targets = bakeryDisplayFood.filter(item => !item.visible && !flyingTargets.has(item)).slice(0, Math.max(0, productCount));
  targets.forEach((target, index) => {
    // Fly the actual dish assigned to this display position. The old coloured
    // spheres were only placeholders and did not match the buffet models.
    target.updateWorldMatrix(true, true);
    const mesh = target.clone(true);
    const to = new THREE.Vector3();
    const worldScale = new THREE.Vector3();
    const worldRotation = new THREE.Quaternion();
    target.getWorldPosition(to);
    target.getWorldScale(worldScale);
    target.getWorldQuaternion(worldRotation);
    mesh.visible = true;
    mesh.scale.copy(worldScale);
    mesh.quaternion.copy(worldRotation);
    // Materials are cloned because the flying copy fades independently when
    // it reaches the counter; geometry stays shared with the display model.
    mesh.traverse(child => {
      child.visible = true;
      if (!child.isMesh) return;
      if (Array.isArray(child.material)) child.material = child.material.map(material => material.clone());
      else if (child.material?.clone) child.material = child.material.clone();
    });
    mesh.position.copy(from);
    scene.add(mesh);
    bakerySupplyFlights.push({ mesh, target, from: from.clone(), to, t: 0, duration: .72, last: index === targets.length - 1 });
  });
  return targets.length;
}
function updateBakerySupplyFlights(dt) {
  for (let index = bakerySupplyFlights.length - 1; index >= 0; index--) {
    const flight = bakerySupplyFlights[index];
    flight.t = Math.min(1, flight.t + dt / flight.duration);
    const p = flight.t * flight.t * (3 - 2 * flight.t);
    flight.mesh.position.lerpVectors(flight.from, flight.to, p);
    flight.mesh.position.y += Math.sin(Math.PI * p) * .65;
    flight.mesh.rotation.y += dt * 7;
    if (flight.t >= 1) {
      if (flight.mesh.parent) flight.mesh.parent.remove(flight.mesh);
      flight.mesh.traverse(child => {
        if (!child.isMesh) return;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach(material => material?.dispose?.());
      });
      bakerySupplyFlights.splice(index, 1);
      // Flights are processed backwards, so the item marked `last` can finish
      // first. Refresh only when the whole visual batch has really landed.
      if (!bakerySupplyFlights.length) syncBakeryDisplayStock();
    }
  }
}

function getBakeryPurchaseHand(visitor, target = new THREE.Vector3()) {
  visitor.model.getWorldPosition(target);
  // Offset in the patient's local space, so it remains at their hands while
  // they turn and start leaving the counter.
  target.add(new THREE.Vector3(.30, 1.02, .16).applyQuaternion(visitor.model.quaternion));
  return target;
}

function launchBakeryPurchaseAnimation(visitor) {
  // The last visible mesh is exactly the item that disappears after the sale.
  const visibleFood = bakeryDisplayFood.filter(item => item.visible);
  const source = visibleFood[visibleFood.length - 1];
  if (!source || !visitor?.model) return;
  source.updateWorldMatrix(true, true);
  const from = new THREE.Vector3();
  source.getWorldPosition(from);
  const mesh = source.clone();
  // Display products live under a scaled counter hierarchy. Copying only the
  // local model detached that hierarchy and occasionally made the flying dish
  // enormous. Preserve its real world transform at a slightly hand-sized scale.
  const worldScale = new THREE.Vector3();
  const worldRotation = new THREE.Quaternion();
  source.getWorldScale(worldScale);
  source.getWorldQuaternion(worldRotation);
  mesh.scale.copy(worldScale).multiplyScalar(.82);
  mesh.quaternion.copy(worldRotation);
  mesh.traverse(child=>{
    if(child.isMesh&&child.material?.clone)child.material=child.material.clone();
  });
  mesh.position.copy(from);
  // Remove the sold display item immediately. syncBakeryDisplayStock performs
  // the full authoritative refresh after the stock counter is decremented.
  source.visible = false;
  scene.add(mesh);
  bakeryPurchaseFlights.push({ mesh, from, visitor, to: getBakeryPurchaseHand(visitor), t: 0, duration: .58 });
}

function updateBakeryPurchaseFlights(dt) {
  for (let index = bakeryPurchaseFlights.length - 1; index >= 0; index--) {
    const flight = bakeryPurchaseFlights[index];
    flight.t = Math.min(1, flight.t + dt / flight.duration);
    const p = flight.t * flight.t * (3 - 2 * flight.t);
    // The patient starts walking after purchase, so refresh the endpoint each
    // frame. The item travels directly to their current hands.
    getBakeryPurchaseHand(flight.visitor, flight.to);
    flight.mesh.position.lerpVectors(flight.from, flight.to, p);
    flight.mesh.rotation.y += dt * 9;
    if (flight.t >= 1) {
      const soundAt=getBakeryPurchaseHand(flight.visitor,new THREE.Vector3());
      window.playSoundAt?.('eat',soundAt.x,soundAt.z,flight.visitor?.floor||1,{maxDistance:6.2,volume:1});
      // This project uses a Three.js build from before removeFromParent().
      // Remove through the actual parent so the purchase animation works on
      // the bundled runtime as well as newer builds.
      if (flight.mesh.parent) flight.mesh.parent.remove(flight.mesh);
      flight.mesh.traverse(child=>{if(child.isMesh)child.material?.dispose?.();});
      bakeryPurchaseFlights.splice(index, 1);
    }
  }
}
function updateBakerySupply(dt) {
  if ((hospitalSave.roomLevels.bakery || 0) < 1) return;
  const maxStock = bakeryMaxStock(), carryBox = ensureBakeryCarryBox();
  const storagePoint = new THREE.Vector3(-10.15, 0, .55);
  const playerOnBakeryFloor = elevatorFloor === 1;
  const atStorage = playerOnBakeryFloor && Math.hypot(player.position.x - storagePoint.x, player.position.z - storagePoint.z) < 1.05;
  const bakeryHasOrder = visitors.some(v => v.route?.[v.routeIndex] === 'bakery' || v.reservedRoomId === 'bakery' || v.phase === 'bakeryActive');
  const worker = autoDoctors.bakery, workerRestocking = bakeryWorkerSupplyPhase !== 'idle';
  const workerTakingBox = bakeryWorkerSupplyPhase === 'collecting';
  const stockEmpty = (hospitalSave.bakeryStock || 0) <= 0;
  // Keep the familiar stock icon in the ring. The red warning and explanatory
  // text are supplied by the adjacent marker, rather than replacing the icon.
  // The pantry never locks because the buffet is full. As long as the player
  // is not already carrying a box, another one can be collected; depositing
  // it later releases only the number of products that actually fit.
  if ((!carryBox.visible || workerTakingBox) && !(atStorage && !carryBox.visible)) showZProg('bakery-stock', 0, storagePoint.x, 2.0, storagePoint.z, '', false);
  else hideZProg('bakery-stock');

  // Staff and player carry independent boxes. Neither actor locks the pantry
  // or the counter for the other one, so both can refill at the same time.
  if (worker && (workerRestocking ||
      ((stockEmpty || !bakeryHasOrder) && (hospitalSave.bakeryStock || 0) < maxStock))) {
    const storage = storagePoint, counter = new THREE.Vector3(-10.05, 0, -5.75), workerBox = ensureBakeryWorkerCarryBox();
    if (bakeryWorkerSupplyPhase === 'idle') bakeryWorkerSupplyPhase = 'toStorage';
    if (bakeryWorkerSupplyPhase === 'unpacking') {
      setAutoDoctorTask('bakery', counter, 'Idle', PI2);
      if (!bakerySupplyFlights.some(flight => flight.source === 'worker')) bakeryWorkerSupplyPhase = 'idle';
    } else if (bakeryWorkerSupplyPhase === 'toStorage') {
      hideZProg('bakery-worker-deposit');
      setAutoDoctorTask('bakery', storage, 'Idle', Math.PI);
      if (autoDoctorReachedTask('bakery')) { bakeryWorkerSupplyPhase = 'collecting'; bakeryWorkerSupplyTimer = 0; }
    } else if (bakeryWorkerSupplyPhase === 'collecting') {
      setAutoDoctorTask('bakery', storage, 'Idle', Math.PI); bakeryWorkerSupplyTimer += dt;
      showZProg('bakery-worker-stock', bakeryWorkerSupplyTimer / 1.1, storage.x, 2.25, storage.z, '', true);
      if (bakeryWorkerSupplyTimer >= 1.1) { workerBox.visible = true; bakeryWorkerSupplyPhase = 'toCounter'; window.playSoundAt?.('box',storage.x,storage.z,1,{maxDistance:5.5,volume:.9}); }
    } else if (bakeryWorkerSupplyPhase === 'toCounter') {
      hideZProg('bakery-worker-stock');
      setAutoDoctorTask('bakery', counter, 'Carry', PI2);
      if (autoDoctorReachedTask('bakery')) { bakeryWorkerSupplyPhase = 'depositing'; bakeryWorkerSupplyTimer = 0; }
    } else if (bakeryWorkerSupplyPhase === 'depositing') {
      hideZProg('bakery-worker-stock');
      setAutoDoctorTask('bakery', counter, 'Carry', PI2); bakeryWorkerSupplyTimer += dt;
      showZProg('bakery-worker-deposit', bakeryWorkerSupplyTimer / .85, counter.x, 2.25, counter.z, '', true);
      if (bakeryWorkerSupplyTimer >= .85) {
        const added = Math.min(2, Math.max(0, maxStock - (hospitalSave.bakeryStock || 0)));
        const before=bakerySupplyFlights.length;
        launchBakerySupplyAnimation(workerBox, added);
        bakerySupplyFlights.slice(before).forEach(flight=>flight.source='worker');
        workerBox.visible = false;
        hospitalSave.bakeryStock = Math.min(maxStock, (hospitalSave.bakeryStock || 0) + added);
        if(!bakerySupplyFlights.length)syncBakeryDisplayStock();
        window.playSoundAt?.('box',counter.x,counter.z,1,{maxDistance:5.5,volume:.9});
        completeBakerySupplyTutorial(added);
        saveGame();
        bakeryWorkerSupplyPhase = 'unpacking';
        hideZProg('bakery-worker-deposit');
      }
    }
  } else if (!workerRestocking) {
    bakeryWorkerSupplyPhase = 'idle'; if (bakeryWorkerCarryBox) bakeryWorkerCarryBox.visible = false;
    hideZProg('bakery-worker-stock'); hideZProg('bakery-worker-deposit');
  }

  if (!carryBox.visible) {
    if (!atStorage) { bakerySupplyOwner = null; bakeryRefillTimer = 0; hideZProg('bakery-deposit'); return; }
    bakerySupplyOwner = 'player';
    if (!moving) bakeryRefillTimer = Math.min(1, bakeryRefillTimer + dt); else bakeryRefillTimer = Math.max(0, bakeryRefillTimer - dt * 1.5);
    showZProg('bakery-stock', bakeryRefillTimer, storagePoint.x, 2.0, storagePoint.z, '', !moving);
    hideZProg('bakery-deposit');
    if (bakeryRefillTimer >= 1) { carryBox.visible = true; bakeryRefillTimer = 0; window.playSoundAt?.('box',storagePoint.x,storagePoint.z,1,{maxDistance:5.5,volume:1}); }
    return;
  }
  bakerySupplyOwner = 'player'; hideZProg('bakery-stock'); carryBox.position.y = .925;
  const atCounter = playerOnBakeryFloor && Math.hypot(player.position.x + 9.45, player.position.z + 5.75) < 1.05;
  if (!atCounter) hideZProg('bakery-deposit');
  if (atCounter && !moving) bakeryDepositTimer = Math.min(1.15, bakeryDepositTimer + dt); else bakeryDepositTimer = Math.max(0, bakeryDepositTimer - dt * 1.5);
  showZProg('bakery-deposit', bakeryDepositTimer / 1.15, -9.45, 2.0, -5.75, '', atCounter && !moving);
  if (bakeryDepositTimer >= 1.15) {
    const added = Math.min(2, Math.max(0, maxStock - hospitalSave.bakeryStock));
    launchBakerySupplyAnimation(bakeryCarryBox, added);
    carryBox.visible = false;
    bakerySupplyOwner = null;
    hospitalSave.bakeryStock = Math.min(maxStock, hospitalSave.bakeryStock + added);
    if (!bakerySupplyFlights.length) syncBakeryDisplayStock();
    const zone = upgradeZones.find(item => item.id === 'bakery');
    if (zone?.stockEl) zone.stockEl.textContent = window.tProducts?.(hospitalSave.bakeryStock,maxStock)||`SUPPLIES ${hospitalSave.bakeryStock}/${maxStock}`;
    updateRoomSigns();
    bakeryDepositTimer = 0;
    window.playSoundAt?.('box',-9.45,-5.75,1,{maxDistance:5.5,volume:1});
    completeBakerySupplyTutorial(added);
    saveGame();
  }
}
loadProp('Models/walls/Wall_Straight_2m.glb',  t => { straightTpl = t; onAssetLoaded(); });
loadProp('Models/walls/Wall_Doorway_2m.glb',   t => { doorwayTpl  = t; onAssetLoaded(); });
loader.load('Models/doors/MainEntranceDoor_2m.glb', g => {
  doorTpl = g.scene;
  onAssetLoaded();
}, undefined, e => console.error('MainEntranceDoor_2m.glb', e));

// Desk keeps its own embedded textures — no material override
loader.load('Models/walls/ReceptionDeskTyping.glb?v=1', g => {
  deskTpl = g.scene;
  // Place computer parts on the staff side using their actual mesh bounds.
  deskTpl.updateMatrixWorld(true);
  for(const [suffix,z] of [['.012',.62],['.010',.17],['.011',.17]]){
    const part=deskTpl.getObjectByName('ReceptionDesk_OneSideEntry'+suffix);
    if(!part)continue;
    const bounds=new THREE.Box3().setFromObject(part),center=bounds.getCenter(new THREE.Vector3());
    part.position.x-=center.x;part.position.z+=z-center.z;
    if(suffix==='.012')part.position.x+=.10;
    // The earlier export moved these parts vertically instead of along the desk.
    if(suffix==='.012')part.position.y-=.44;else part.position.y+=.20;
  }
  onAssetLoaded();
}, undefined, e => console.error('ReceptionDesk.glb', e));

// Doctor office furniture — embedded textures preserved
loader.load('Models/walls/DoctorDesk.glb', g => { doctorDeskTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/walls/DoctorChair.glb', g => { doctorChairTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/walls/ExaminationCouch.glb', g => { examinationCouchTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/walls/MedicineCabinet.glb', g => { medicineCabinetTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/walls/BloodPressureMonitor.glb', g => { bpMonitorTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));

// Reception waiting area — its own materials are kept from each GLB.
loader.load('Models/reception-decor/ReceptionSofaStraightV2.glb', g => { sofaStraightTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/reception-decor/ReceptionSofaCornerV2.glb', g => { sofaCornerTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/reception-decor/ReceptionPlantTall.glb', g => { plantTallTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/reception-decor/ReceptionPlantSmall.glb', g => { plantSmallTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/reception-decor/ReceptionCoffeeTable.glb', g => { coffeeTableTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/reception-decor/ReceptionWaterCooler.glb', g => { waterCoolerTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/reception-decor/ReceptionEntryMat.glb', g => { entryMatTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/reception-decor/TeaSideTable.glb', g => { teaSideTableTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/collectibles/HospitalCoin.glb', g => {
  coinTpl=g.scene;
  const coinMeshes=[];coinTpl.traverse(o=>{if(o.isMesh)coinMeshes.push(o);});
  coinMeshes.forEach(mesh=>{
    mesh.material=mesh.material.clone();
    mesh.material.color.setHex(0xffdc24);mesh.material.metalness=.28;mesh.material.roughness=.30;
    mesh.material.emissive?.setHex(0x5a3100);mesh.material.emissiveIntensity=.18;
    // Slightly enlarged back faces form a clean golden outline around the
    // original silhouette without adding another collectible object.
    const outline=new THREE.Mesh(mesh.geometry,new THREE.MeshBasicMaterial({color:0xd88900,side:THREE.BackSide}));
    outline.name='CoinGoldenOutline';outline.scale.setScalar(1.075);outline.renderOrder=-1;mesh.add(outline);
  });
  onAssetLoaded();
}, undefined, e => console.error('HospitalCoin.glb', e));
loader.load('Models/analysis-room/AnalysisBloodDrawChair.glb', g => { analysisChairTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/AnalysisTrolley.glb', g => { analysisTrolleyTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/AnalysisSink.glb', g => { analysisSinkTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/LabTechnicianStool.glb', g => { labStoolTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/AnalysisLabDesk.glb', g => { analysisDeskTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/Centrifuge.glb', g => { centrifugeTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/SampleFridge.glb', g => { sampleFridgeTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/LabSupplyCabinet.glb', g => { supplyCabinetTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/AnalysisTrolleyUpgraded.glb', g => { analysisTrolleyUpgradedTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/AutomaticAnalyzer.glb', g => { analyzerTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/TubeDispenser.glb', g => { tubeDispenserTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/analysis-room/AnalysisStatusBoard.glb', g => { statusBoardTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/pediatric-room/PediatricCouch_Level2.glb', g => { pediatricCouch2Tpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/pediatric-room/PediatricCouch_Level3.glb', g => { pediatricCouch3Tpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/pediatric-room/PediatricCouch_Level4.glb', g => { pediatricCouch4Tpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/pediatric-room/PediatricDoctorDesk.glb', g => { pediatricDeskTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/pediatric-room/PediatricColorRug.glb', g => { pediatricRugTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/pediatric-room/PediatricSmallPlant.glb', g => { pediatricPlantTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/pediatric-room/PediatricWallTV.glb', g => { pediatricTvTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/procedure-room/ProcedureCouch.glb', g => { procedureCouchTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/procedure-room/InstrumentTrolley.glb', g => { procedureTrolleyTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/procedure-room/ProcedureSink.glb', g => { procedureSinkTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/procedure-room/IVStand.glb', g => { ivStandTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/procedure-room/ProcedureCouch_Level2.glb', g => { procedureCouch2Tpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/procedure-room/Sterilizer.glb', g => { sterilizerTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/procedure-room/ProcedureWallMonitor.glb', g => { procedureMonitorTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/procedure-room/ProcedureSurgeryLamp.glb', g => { procedureLampTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/therapist-room/TherapistDesk.glb', g => { therapistDeskTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/therapist-room/TherapistChairsAndScreen.glb', g => { therapistChairsTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/therapist-room/ECGMachine.glb', g => { ecgMachineTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/therapist-room/ScaleAndStadiometer.glb', g => { scaleTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/neurology/NeuroExamSet.glb', g => { neuroExamSetTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/neurology/NeurologyMedicalChair.glb', g => { neuroMedicalChairTpl = createNeurologyFurniture(0); onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/neurology/NeurologyDesk.glb', g => { neuroDeskTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/surgery/SurgerySet.glb', g => { surgerySetTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/surgery/SurgeryDeskComputer.glb?v=1', g => { surgeryComputerTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
for (let level = 1; level <= 4; level++) {
  loader.load(`Models/neurology/NeurologyLevel${level}.glb`, g => { neuroLevelTpl[level - 1] = level>1?createNeurologyFurniture(level):g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
  loader.load(`Models/surgery/SurgeryLevel${level}.glb?v=3`, g => { surgeryLevelTpl[level - 1] = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
}
loader.load('Models/bakery/BakeryCounter.glb', g => { bakeryCounterTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/bakery/MiniCafeCounter.glb?v=7', g => { miniCafeTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/bakery/BakeryStorage.glb?v=4', g => { bakeryStorageTpl = createBakeryPantry(); onAssetLoaded(); }, undefined, e => console.error(e));

function createNeurologyFurniture(level){
  const root=new THREE.Group();root.name='NeurologyRoundedEquipment'+level;
  const material=color=>new THREE.MeshStandardMaterial({color,roughness:.55});
  const ivory=material(0xeaf3ee),teal=material(0x55b8bd),dark=material(0x31515d),metal=material(0xa3b9bc),blue=material(0x8bdbdf),gold=material(0xf2c876);
  const add=(geometry,mat,x,y,z)=>{const mesh=new THREE.Mesh(geometry,mat);mesh.position.set(x,y,z);root.add(mesh);return mesh;};
  const rounded=(w,h,d,mat,x,y,z,r=.06)=>{
    r=Math.min(r,w*.22,h*.22,d*.22);
    const s=new THREE.Shape(),a=w/2-r,b=h/2-r;
    s.moveTo(-a,-b);s.lineTo(a,-b);s.lineTo(a,b);s.lineTo(-a,b);s.closePath();
    const geo=new THREE.ExtrudeGeometry(s,{depth:d-2*r,bevelEnabled:true,bevelThickness:r,bevelSize:r,bevelSegments:3,steps:1,curveSegments:4});geo.translate(0,0,-(d-2*r)/2);
    return add(geo,mat,x,y,z);
  };
  const cylinder=(r,h,mat,x,y,z)=>add(new THREE.CylinderGeometry(r,r,h,16),mat,x,y,z);
  const screen=(x,y,z)=>{
    rounded(.65,.47,.10,dark,x,y,z);rounded(.54,.35,.025,blue,x,y,z+.06,.015);
    // A simple pulse trace and status indicators on the diagnostic display.
    const pts=[[-.23,0],[-.12,0],[-.07,.08],[-.02,-.08],[.04,.11],[.09,0],[.23,0]].map(([a,b])=>new THREE.Vector3(x+a,y+b,z+.079));
    root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:0xf3fff4})));
  };
  if(level===0){
    rounded(.78,.16,.92,ivory,0,.16,0,.09);cylinder(.16,.48,metal,0,.43,0);
    rounded(.91,.18,1.0,ivory,0,.68,0);rounded(.78,.18,.88,teal,0,.80,.04,.09);
    const back=rounded(.82,1.12,.17,ivory,0,1.28,-.43,.09);back.rotation.x=-.12;
    const pad=rounded(.72,.94,.16,teal,0,1.30,-.32,.09);pad.rotation.x=-.12;
    rounded(.48,.26,.18,blue,0,1.79,-.23,.07);
    for(const x of [-.51,.51]){cylinder(.035,.39,metal,x,.79,.05);rounded(.16,.12,.66,ivory,x,1.0,.08,.045);rounded(.14,.065,.58,teal,x,1.07,.08,.025);}
    rounded(.64,.13,.45,ivory,0,.49,.65);rounded(.58,.08,.39,teal,0,.57,.65);
    rounded(.58,.10,.37,dark,0,.26,.90);cylinder(.045,.09,gold,.36,.69,.18);
  }else if(level===2){
    // Local coordinates match the existing rotated upgrade footprints.
    rounded(.76,1.76,.42,ivory,-1.45,.94,-1.11);
    rounded(.65,.91,.055,blue,-1.45,1.22,-.875);
    for(const y of [.48,.78,1.09,1.40])rounded(.59,.035,.31,ivory,-1.45,y,-1.08,.008);
    rounded(.045,.29,.06,metal,-1.20,1.12,-.83,.01);
    rounded(.61,.74,.08,ivory,-.40,1.49,-1.12);
    for(let i=0;i<3;i++)rounded(.39-i*.06,.04,.025,i===1?gold:teal,-.40,1.66-i*.15,-1.06,.008);
  }else if(level===3){
    rounded(1.30,.74,.65,ivory,0,.47,-1.27);rounded(1.40,.10,.75,teal,0,.89,-1.27);
    cylinder(.055,.36,metal,0,1.09,-1.37);screen(0,1.43,-1.37);
    for(const x of [-.46,.46])rounded(.40,.43,.05,blue,x,.50,-.91);
    for(let i=0;i<5;i++)cylinder(.035,.025,i===4?gold:ivory,-.27+i*.13,.96,-1.05);
  }else{
    rounded(.82,.67,.41,ivory,-1.55,.54,-1.47);rounded(.89,.09,.45,teal,-1.55,.91,-1.47);
    screen(-1.55,1.26,-1.48);
    for(const x of [-1.85,-1.25])for(const z of [-1.60,-1.33])cylinder(.055,.16,dark,x,.12,z);
    rounded(.46,.12,.18,blue,-1.55,.99,-1.31);
  }
  return root;
}

function createBakeryPantry(){
  const group=new THREE.Group();group.name='BakeryPantryFullWall';
  const mat=c=>new THREE.MeshStandardMaterial({color:c,roughness:.8});
  const oak=mat(0xc58b50),cream=mat(0xffedcf),teal=mat(0x369da6),bread=mat(0xe4a74f),crust=mat(0xa9652e);
  const red=mat(0xe85b44),green=mat(0x76aa42),white=mat(0xfff5de),glass=mat(0x9bc8b4);
  const add=(geo,m,x,y,z)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);group.add(o);return o;};
  const box=(w,h,d,m,x,y,z)=>add(new THREE.BoxGeometry(w,h,d),m,x,y,z);
  const ball=(m,x,y,z,sx,sy,sz)=>{const o=add(new THREE.SphereGeometry(1,12,8),m,x,y,z);o.scale.set(sx,sy,sz);return o;};
  box(3.72,2.25,.08,cream,0,1.19,-.25);
  for(const x of [-1.83,0,1.83])box(.09,2.4,.56,oak,x,1.2,0);
  for(const y of [.18,.87,1.55,2.28]){box(3.72,.09,.62,oak,0,y,.02);box(3.72,.055,.045,teal,0,y+.015,.34);}
  box(3.8,.19,.66,teal,0,2.4,.02);
  // Bottom produce crates with visible fruit and vegetables.
  for(const x of [-1.28,-.43,.43,1.28]){
    box(.72,.07,.48,oak,x,.27,.03);
    for(const dx of [-.35,.35])box(.035,.29,.48,oak,x+dx,.39,.03);
    for(const z of [-.19,.25])box(.72,.17,.035,oak,x,.35,z);
    for(let i=0;i<6;i++){
      const px=x+(i%3-1)*.19,pz=.01+Math.floor(i/3)*.16;
      ball(x<0?red:green,px,.48,pz,.115,.11,.11);
      box(.018,.055,.018,green,px,.60,pz);
    }
  }
  // Bread loaves and baguettes, with pale scoring on their crust.
  for(const x of [-1.38,-.91,-.44]){
    ball(bread,x,1.07,.06,.18,.14,.24);
    for(const z of [-.06,.06,.18]){const cut=box(.23,.018,.024,cream,x,1.196,z);cut.rotation.z=.1;}
  }
  for(const x of [.40,.78,1.16,1.53]){
    const loaf=ball(bread,x,1.10,.04,.12,.16,.25);loaf.rotation.z=-.18;
    box(.12,.018,.025,crust,x,1.25,.06);
  }
  // Milk cartons and labelled preserve jars on the upper shelf.
  for(const x of [-1.48,-1.13,-.78,-.43]){
    box(.24,.43,.26,white,x,1.82,.05);box(.25,.07,.27,teal,x,2.06,.05);
    box(.15,.16,.012,teal,x,1.83,.186);
  }
  for(const x of [.38,.77,1.16,1.55]){
    add(new THREE.CylinderGeometry(.13,.13,.31,12),glass,x,1.75,.07);
    add(new THREE.CylinderGeometry(.14,.14,.045,12),oak,x,1.925,.07);
    box(.16,.13,.015,cream,x,1.76,.20);
  }
  return group;
}
loader.load('Models/bakery/CoffeeMachine.glb?v=2', g => { coffeeMachineTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/bakery/BakeryTrayAndFood.glb?v=3', g => { bakeryTrayTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/elevator/HospitalElevator.glb?v=4', g => { elevatorProp = g.scene; widenElevatorDoorLeaves(elevatorProp); onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/elevator/HospitalElevatorBroken.glb?v=4', g => { brokenElevatorProp = g.scene; widenElevatorDoorLeaves(brokenElevatorProp); onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/cardiology/CardiologyRoom.glb?v=3', g => { cardiologyTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/ultrasound/UltrasoundMachine.glb?v=1', g => { ultrasoundTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
loader.load('Models/ent/ENTExamSet.glb?v=1', g => { entExamTpl = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
for (let level = 1; level <= 3; level++) {
  loader.load(`Models/dentist/DentistLevel${level}.glb?v=5`, g => { dentistLevelTpl[level - 1] = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
}
loader.load('Models/ophthalmology/DoctorDesk.glb',      g => { ophthoDeskTpl    = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
for (let level = 1; level <= 3; level++) {
  loader.load(`Models/ophthalmology/OphthalmologyLevel${level}.glb?v=13`, g => { ophthoLevelTpl[level - 1] = g.scene; onAssetLoaded(); }, undefined, e => console.error(e));
}

function buildMap() {
  updateCoinHud();
  // ── RECEPTION ─────────────────────────────────────────────────────────────
  // Back wall with a 2m automatic main entrance centered at x=-1.
  receptionLowerWalls.push(placeWall(straightTpl, -5, -8, 0));
  // Keep the wall cap flush with the automatic door frame. The frame already
  // provides the tiny seam needed to avoid coplanar faces.
  receptionLowerWalls.push(placeWall(straightTpl, -3.005, -8, 0));
  const entrance = placeWall(doorTpl, -1, -8, 0);
  receptionLowerWalls.push(entrance);
  doorLeft = entrance.getObjectByName('Door_Left');
  doorRight = entrance.getObjectByName('Door_Right');
  receptionLowerWalls.push(placeWall(straightTpl,  1.005, -8, 0));
  receptionLowerWalls.push(placeWall(straightTpl,  3, -8, 0));
  receptionLowerWalls.push(placeWall(straightTpl,  5, -8, 0));
  buildHospitalGrounds();
  buildEmergencyArrivalExtension();
  bakeryReceptionLeftWalls = [...wallRun(straightTpl, -6, -8, -6, -2, PI2)]; // left outer wall (скрывается при покупке буфета)
  bakeryExpansionWalls = [
    ...wallRun(straightTpl, -6, -8, -12, -8, Math.PI), // полная нижняя стена: три секции
    ...wallRun(straightTpl, -12, -8, -12, 2, PI2),     // внешняя стена кафе и склада
    ...wallRun(straightTpl, -12, 2, -8, 2, 0),         // верх мини-склада: две секции
    ...wallRun(straightTpl, -8, 0, -8, 2, -PI2),       // короткая правая стена склада
    placeWall(straightTpl, -7, -2, Math.PI),            // закрывает угол у стоматологии
  ];
  bakeryExpansionWalls.forEach(w => { w.visible = false; });
  // One full standard wall tile closes the visible gap at the dentistry corner.
  // Using the same GLB and placement helper as the cabinet walls keeps its
  // profile, cap and material identical to the neighbouring sections.
  bakeryDividerWall = placeWall(straightTpl, -8, -1, PI2);
  bakeryDividerWall.visible = false;
  receptionRightWalls = wallRun(straightTpl,  6, -8,  6, -2, -PI2); // centre tile becomes emergency doorway

  // Front wall z=-2: two solids on left of corridor, one on right
  dentistReceptionWalls = [
    placeWall(straightTpl, -5, -2, Math.PI),           // x∈[-6,-4]
    placeWall(straightTpl, -3, -2, Math.PI),           // x∈[-4,-2]
  ];
  // Centre is open (6m corridor opening x∈[-2,4]). This one-tile placeholder
  // closes the future Room A shell before it is purchased; it is hidden as
  // soon as the matching room wall is revealed.
  roomAFrontPlaceholder = placeWall(straightTpl, 5, -2, Math.PI);

  // ── CORRIDOR ──────────────────────────────────────────────────────────────

  // Segment 0 z∈[-2,2] — shown when roomA bought
  dentistDoor     = placeHiddenDoorway(doorwayTpl,  -2, -1, PI2);
  dentistDoorFill = placeWall(straightTpl, -2, -1, PI2);
  roomADoor       = placeHiddenDoorway(doorwayTpl,   4, -1, -PI2);
  roomADoorFill   = placeWall(straightTpl,  4, -1, -PI2);
  corridorSeg0Walls.push(
    dentistDoor, dentistDoorFill,
    placeWall(straightTpl, -2,  1, PI2),
    roomADoor, roomADoorFill,
    placeWall(straightTpl,  4,  1, -PI2)
  );
  corridorEndCap2.push(
    placeWall(straightTpl, -1, 2, 0),
    placeWall(straightTpl,  1, 2, 0),
    placeWall(straightTpl,  3, 2, 0)
  );

  // Segment 1 z∈[2,8] — shown when lab bought
  therapistDoor     = placeHiddenDoorway(doorwayTpl,  -2, 3, PI2);
  therapistDoorFill = placeWall(straightTpl, -2, 3, PI2);
  labDoor     = placeHiddenDoorway(doorwayTpl,   4, 5, -PI2);
  labDoorFill = placeWall(straightTpl,  4, 5, -PI2);
  corridorSeg1Walls.push(
    therapistDoor, therapistDoorFill,
    placeWall(straightTpl, -2,  5, PI2),
    placeWall(straightTpl, -2,  7, PI2),
    placeWall(straightTpl,  4,  3, -PI2),
    labDoor, labDoorFill,
    placeWall(straightTpl,  4,  7, -PI2)
  );
  corridorEndCap8.push(
    placeWall(straightTpl, -1, 8, 0),
    placeWall(straightTpl,  1, 8, 0),
    placeWall(straightTpl,  3, 8, 0)
  );

  // Segment 2 z∈[8,14] — shown when procedure bought
  ophthoDoor     = placeHiddenDoorway(doorwayTpl,  -2, 11, PI2);
  ophthoDoorFill = placeWall(straightTpl, -2, 11, PI2);
  procDoor     = placeHiddenDoorway(doorwayTpl,   4, 11, -PI2);
  procDoorFill = placeWall(straightTpl,  4, 11, -PI2);
  corridorSeg2Walls.push(
    placeWall(straightTpl, -2,  9, PI2),
    ophthoDoor, ophthoDoorFill,
    placeWall(straightTpl, -2, 13, PI2),
    placeWall(straightTpl,  4,  9, -PI2),
    procDoor, procDoorFill,
    placeWall(straightTpl,  4, 13, -PI2)
  );
  corridorEndCap14.push(
    placeWall(straightTpl, -1, 14, 0),
    placeWall(straightTpl,  1, 14, 0),
    placeWall(straightTpl,  3, 14, 0)
  );

  // Seg0 visible from start; hide deeper segments until purchased
  corridorSeg1Walls.forEach(w => { w.visible = false; });
  corridorEndCap8.forEach(w => { w.visible = false; });
  corridorSeg2Walls.forEach(w => { w.visible = false; });
  corridorEndCap14.forEach(w => { w.visible = false; });
  elevatorLobbyFloor = floor(BLUE, 1, 15, 6, 2, 6, 2);
  elevatorLobbyFloor.visible = false;
  elevatorLobbyWalls.push(placeWall(straightTpl, -2, 15, PI2), placeWall(straightTpl, 4, 15, -PI2));
  // Short returns fill the space between the corridor walls and the lift frame.
  for (const x of [-1.28, 3.28]) {
    const wall = placeWall(straightTpl, x, 16, 0); wall.scale.x = .72;
    elevatorLobbyWalls.push(wall);
  }
  elevatorLobbyWalls.forEach(w => { w.visible = false; });

  // ── ROOM A (x∈[4,10], z∈[-2,2]) — стены скрыты до постройки ─────────────
  const _raBot1 = placeWall(straightTpl,  5, -2, Math.PI);
  const _raBot2 = placeWall(straightTpl,  7, -2, Math.PI);
  const _raBot3 = placeWall(straightTpl,  9, -2, Math.PI);
  roomAWalls = [
    ...wallRun(straightTpl, 10, -2, 10, 2, -PI2),
    _raBot1, _raBot2, _raBot3,
    ...wallRun(straightTpl,  4,  2, 10,  2,  0),
  ];
  roomAWalls.forEach(w => { w.visible = false; });

  // ── ROOM B (x∈[4,10], z∈[2,8]) — стены скрыты до постройки ─────────────
  labWalls = [
    ...wallRun(straightTpl, 10,  2, 10,  8, -PI2),
    ...wallRun(straightTpl,  4,  8, 10,  8,  0),
  ];
  labWalls.forEach(w => { w.visible = false; });

  // ── ROOM C (x∈[4,10], z∈[8,14]) — стены скрыты до постройки ────────────
  procWalls = [
    ...wallRun(straightTpl, 10,  8, 10, 14, -PI2),
    ...wallRun(straightTpl,  4, 14, 10, 14,  0),
  ];
  procWalls.forEach(w => { w.visible = false; });

  // ── RECEPTION DESK ────────────────────────────────────────────────────────
  // Left edge of desk sits at corridor left wall (x=-2).
  // Desk width = 3.35m → center at x = -2 + 1.675 ≈ -0.3
  // Desk depth ≈ 1.8m → at z=-3.0 the back is near z=-2 wall.
  // ry=0: patient side faces reception interior (−Z direction).
  placeWall(deskTpl, -0.3, -3.0, 0, 0.01);

  // ── RECEPTION WAITING AREA ────────────────────────────────────────────────
  bakeryReceptionSofa = placeProp(sofaStraightTpl, -5.45, -4.85, PI2, 0, 1.30);
  bakeryRightSofa = placeProp(sofaCornerTpl, 5.50, -6.15, -PI2, 0, 1.25);
  bakeryReceptionPlant = placeProp(plantTallTpl, -5.25, -6.85, 0);
  bakeryRightPlant = placeProp(plantSmallTpl, 1.35, -6.60, 0);
  receptionWaterCooler = placeProp(waterCoolerTpl, 5.55, -3.50, -PI2);
  placeProp(entryMatTpl,     -0.60, -4.10, 0);

  // ── ROOM A — КАБИНЕТ ПЕДИАТРА (x∈[4,10], z∈[-2,2]) — скрыт до первой покупки ──
  roomABaseCouch = placeProp(examinationCouchTpl, 6.45, 1.0, Math.PI);
  roomABaseFurniture = [
    placeProp(doctorDeskTpl,      8.70, -0.45, PI2),
    placeProp(doctorChairTpl,     9.25, -0.45, -PI2),
    placeProp(doctorChairTpl,     8.1, -0.45,  PI2),
    placeProp(bpMonitorTpl,       8.8, -0.6,   0,  0.81),
    roomABaseCouch,
    placeProp(medicineCabinetTpl, 4.4,  1.2,  PI2, 0, 1.7),
  ];
  roomABaseFurniture.forEach(p => { p.visible = false; });

  // Therapist queue: one sofa is flush with each corridor wall.  This is the
  // lower waiting pair between the therapist and analysis rooms, never inside
  // either room.
  therapistWaitFurniture = [
    placeProp(sofaStraightTpl, -1.55, 1.05, PI2, 0, 0.72),
    placeProp(sofaStraightTpl, 3.55, 2.95, -PI2, 0, 0.72),
  ];
  therapistWaitFurniture.forEach(p => { p.visible = false; });

  // ── ROOM B — КАБИНЕТ АНАЛИЗОВ — скрыт до первой покупки ─────────────────
  // Two facing benches make a compact, symmetrical waiting row. Patients can
  // use either side instead of standing beside a single sofa.
  const labSofaLeft  = placeProp(sofaStraightTpl, 0.78, 6.05, -PI2, 0, 0.72);
  const labSofaRight = placeProp(sofaStraightTpl, 1.22, 6.05,  PI2, 0, 0.72);
  labBaseFurniture = [
    // Рабочее место анализов стоит одной линией у верхней стены кабинета.
    placeProp(analysisChairTpl,   5.45, 6.95, PI2),
    placeProp(analysisTrolleyTpl, 6.50, 6.95, 0),
    placeProp(labStoolTpl,        7.75, 6.95, 0),
    // Separate workstation for the lab doctor.
    // Desk is flush with the screen-left wall; the chair faces the desk from
    // the aisle and the monitor is placed on the desktop facing the doctor.
    placeProp(analysisDeskTpl,    9.38, 5.35, PI2),
    placeProp(doctorChairTpl,     8.35, 5.35, PI2),
    placeProp(bpMonitorTpl,       9.26, 5.12, PI2, 0.81),
    // Screen-left rear corner of the room.
    placeProp(analysisSinkTpl,    9.55, 7.15, PI2),
    labSofaLeft,
    labSofaRight,
  ];
  labBaseFurniture.forEach(p => { p.visible = false; });

  // ── ROOM C — НЕВРОЛОГ — скрыт до первой покупки ─────────────────────────
  // Neurology waiting sofas mirror the therapist corridor layout: each back
  // is flush with an outer corridor wall, leaving the centre completely open.
  const procSofaLeft  = placeProp(sofaStraightTpl, -1.55, 12.55,  PI2, 0, 0.72);
  const procSofaRight = placeProp(sofaStraightTpl,  3.55,  9.45, -PI2, 0, 0.72);
  // Four Blender-authored neurology sets: the first level is the actual
  // examination area with two chairs, subsequent sets are room upgrades.
  // Keep the base neurology layout composed from the same finished hospital
  // assets as the laboratory: it keeps every object aligned independently.
  procedureBaseCouch = placeProp(neuroMedicalChairTpl, 5.55, 12.70, PI2);
  procBaseFurniture = [
    procSofaLeft,
    procSofaRight,
    procedureBaseCouch,
    // The exact same consultation set as the therapist room: one doctor and
    // one patient chair at a shared desk.
    placeProp(neuroDeskTpl,  8.70, 10.10, PI2),
    // This GLB faces the lower edge of the room at -90°, matching the
    // therapist consultation layout.
    placeProp(doctorChairTpl, 9.60, 10.10, -PI2),
    placeProp(doctorChairTpl, 7.55, 10.10, PI2),
  ];
  procBaseFurniture.forEach(p => { p.visible = false; });

  // ── ROOM D — ХИРУРГ (x∈[-8,-2], z∈[2,8]) — скрыт до покупки ─────────────
  therapistWalls = [
    ...wallRun(straightTpl, -8, 2, -8, 8, PI2),     // задняя стена
  ];
  therapistWalls.forEach(w => { w.visible = false; });
  therapistBaseFurniture = [
    // Reuse the upholstered examination couch so surgery matches the visual
    // language of the earlier rooms. The Blender-authored L1 set adds the
    // emergency cart, sterile tools and one surgeon stool along the wall.
    placeProp(examinationCouchTpl, -6.65, 7.05, Math.PI),
    // Move all first-level instruments and the round stool to the upper-left
    // equipment row, beside (rather than in front of) the treatment couch.
    placeProp(surgeryLevelTpl[0], -3.40, 7.15, 0),
    // Central consultation area: the same finished desk language as neurology,
    // with one chair on each side.
    placeProp(neuroDeskTpl,        -5.00, 4.00, PI2),
    placeProp(doctorChairTpl,      -4.05, 4.00, -PI2),
    placeProp(doctorChairTpl,      -5.95, 4.00,  PI2),
  ];
  therapistBaseFurniture.forEach(p => { p.visible = false; });

  // ── СТОМАТОЛОГИЯ (x∈[-8,-2], z∈[-4,2]) — скрыта до покупки ─────────────
  dentistWalls = [
    ...wallRun(straightTpl, -8, -2, -8,  2, PI2),
    placeWall(straightTpl, -7, -2, Math.PI),
    ...wallRun(straightTpl, -8,  2, -2,  2, 0),
  ];
  dentistWalls.forEach(w => { w.visible = false; });
  dentistBaseFurniture = [
    placeProp(dentistLevelTpl[0], -5.0, 0.0, 0),
  ];
  dentistBaseFurniture.forEach(p => { p.visible = false; });

  // ── ОФТАЛЬМОЛОГИЯ (x∈[-8,-2], z∈[8,14]) — скрыта до покупки ────────────
  ophthalmologyWalls = [
    ...wallRun(straightTpl, -8,  8, -8, 14, PI2),
    ...wallRun(straightTpl, -8,  8, -2,  8, Math.PI),
    ...wallRun(straightTpl, -8, 14, -2, 14, 0),
  ];
  ophthalmologyWalls.forEach(w => { w.visible = false; });
  // Camera-facing horizontal walls for every medical room. Shared boundaries
  // can contain two visual wall runs, so both groups fade together.
  roomLowerWallFades.push(
    // Animated door leaves are handled separately; fading them with the wall
    // produces the translucent ghosting seen while approaching the entrance.
    { walls: receptionLowerWalls.filter(w => w !== receptionLowerWalls[2]), minX: -6, maxX: 6, wallZ: -8 },
    {
      walls: bakeryExpansionWalls.filter(w => Math.abs(w.position.z + 8) < .05),
      minX: -12, maxX: -6, wallZ: -8,
    },
    // Only the three lower tiles of therapist's room fade. Both side walls
    // and the doorway-side return stay fully opaque.
    { walls: [_raBot1, _raBot2, _raBot3], minX: 4, maxX: 10, wallZ: -2 },
    { walls: roomAWalls.filter(w => Math.abs(w.position.z - 2) < .05), minX: 4, maxX: 10, wallZ: 2 },
    { walls: labWalls.filter(w => Math.abs(w.position.z - 8) < .05), minX: 4, maxX: 10, wallZ: 8 },
    { walls: procWalls.filter(w => Math.abs(w.position.z - 14) < .05), minX: 4, maxX: 10, wallZ: 14 },
    // The surgeon room borders the outside along x=-8. It needs the same
    // inside-only fade as horizontal lower walls, but measured along X.
    { walls: therapistWalls, wallX: -8, minZ: 2, maxZ: 8, verticalWall: true },
    {
      // The entrance-side return at x=-2 belongs to the corridor wall list,
      // but is a side wall. Only the lower dentistry facade should fade.
      walls: [
        ...dentistReceptionWalls,
        ...dentistWalls.filter(w => Math.abs(w.position.z + 2) < .05),
      ],
      minX: -8, maxX: -2, wallZ: -2,
    },
    {
      walls: dentistWalls.filter(w => Math.abs(w.position.z - 2) < .05),
      minX: -8, maxX: -2, wallZ: 2,
    },
    {
      walls: ophthalmologyWalls.filter(w => Math.abs(w.position.z - 8) < .05),
      minX: -8, maxX: -2, wallZ: 8,
    },
  );
  ophthalmologyBaseFurniture = [
    // Chair, slit lamp and illuminated chart form one aligned examination lane.
    placeProp(ophthoLevelTpl[0], -5.00, 11.30, 0),
  ];
  ophthalmologyBaseFurniture.forEach(p => { p.visible = false; });

  // ── БУФЕТ (расширение рецепции влево) — скрыт до покупки ────────────────
  bakeryCounterProp = placeProp(miniCafeTpl, -8.45, -5.90, PI2);
  bakeryDisplayFood = [];
  bakeryCounterProp.traverse(object => {
    if (object.name.startsWith('display_food') && !object.parent?.name.startsWith('display_food')) {
      object.userData.bakeryMinLevel = 1; bakeryDisplayFood.push(object);
    }
  });
  syncBakeryDisplayStock();
  const bakeryBaseProps = [
    bakeryCounterProp,
    // Shelves sit against the upper storage wall and run top-to-bottom in the
    // room, leaving the aisle clear beside the buffet counter.
    placeProp(bakeryStorageTpl, -10.00, 1.62, Math.PI),
  ];
  const bakeryUpgradeProps = [
    placeProp(coffeeMachineTpl, -9.35, -4.65, PI2),
    placeProp(bakeryTrayTpl, -9.35, -6.85, PI2),
  ];
  bakeryUpgradeProps[1].traverse(object => {
    if (object.name.startsWith('fresh_pastry') && !object.parent?.name.startsWith('fresh_pastry')) {
      object.userData.bakeryMinLevel = 2; bakeryDisplayFood.push(object);
    }
  });
  [...bakeryBaseProps, ...bakeryUpgradeProps].forEach(p => { p.visible = false; });
  window._bakeryProps = bakeryBaseProps;
  window._bakeryUpgradeProps = bakeryUpgradeProps;

  // ── UPGRADE ZONES ─────────────────────────────────────────────────────────
  // The first therapist purchase lives just to the right of its doorway.
  makeUpgradeZone('roomA',      3.15, -1.0, '🩺', 'Терапевт', [5, 20, 45, 80]);
  makeUpgradeZone('lab',        3.15,  5.0, '🔬', 'Анализы', [5, 30, 65],           'roomA');
  makeUpgradeZone('procedure',  3.15, 11.0, '🧠', 'Невролог', [10, 40, 85, 140],   'lab');
  makeUpgradeZone('therapist', -1.15,  3.0, '🩻', 'Хирург', [15, 55, 110, 180],    'procedure');
  // Initial buffet purchase sits in the free reception area beside the sofas,
  // where it is visible without blocking the registrar or the main aisle.
  makeUpgradeZone('bakery',    -4.65, -5.60, '', 'Буфет', [10, 45],               'procedure');
  makeUpgradeZone('doctorRoomA',    9.25,  1.20, '', 'Терапевт',  [30], 'roomA');
  makeUpgradeZone('doctorLab',      9.00,  7.05, '', 'Лаборант',  [50], 'lab');
  makeUpgradeZone('doctorProcedure',9.00, 13.00, '', 'Невролог',  [70], 'procedure');
  makeUpgradeZone('doctorTherapist',-7.10,  7.00, '', 'Хирург',   [90], 'therapist');
  makeUpgradeZone('doctorBakery',  -10.20, -4.35, '', 'Сотрудник буфета', [40], 'bakery');
  makeUpgradeZone('dentist',       -1.15, -0.5, '🦷', 'Стоматолог', [20, 75, 140], 'therapist');
  makeUpgradeZone('doctorDentist', -7.10,  1.40, '', 'Стоматолог', [115], 'dentist');
  makeUpgradeZone('ophthalmology', -1.15, 11.0, '👁️', 'Офтальмолог', [30, 95, 170], 'dentist');
  // In the gameplay camera world X is mirrored horizontally.  This puts the
  // purchase just screen-right and slightly below the emergency-wing cooler.
  // Keep this purchase beside the actual reception cooler. In the gameplay
  // camera decreasing world X moves it visually to the cooler's right.
  makeUpgradeZone('emergency', (receptionWaterCooler?.position.x??5.55)-.95, (receptionWaterCooler?.position.z??-3.50)-.35, '', 'Приём скорой', [220], 'elevator');
  makeUpgradeZone('doctorEmergencyTransport', 13.75, -6.25, '', 'Санитар скорой', [190], 'emergency');
  makeUpgradeZone('elevator', 1.0, 14.65, '🛗', 'Ремонт лифта', [200], null);
  makeUpgradeZone('xray', -1.15, 12.0, '☢️', 'Рентген', [100, 220], 'cardiology');
  // The purchase card sits in the corridor immediately before the room door.
  makeUpgradeZone('cardiology', 3.15, 11.0, '❤️', 'Кардиолог', [60, 140, 240], 'surgeryBlock');
  makeUpgradeZone('doctorCardiology', 8.9, 12.8, '', 'Кардиолог', [210], 'cardiology');
  makeUpgradeZone('doctorXray', -8.0, 14.5, '', 'Рентгенолог', [230], 'xray');
  // Ultrasound is bought at its own doorway on floor two. The first level
  // constructs the whole cabinet; the second expands its equipment later.
  makeUpgradeZone('ultrasound', -1.15, 5.0, '🩺', 'УЗИ', [130, 260, 420], 'xray');
  makeUpgradeZone('doctorUltrasound', -3.70, 4.25, '', 'Врач УЗИ', [250], 'ultrasound');
  makeUpgradeZone('ent', 3.15, 5.0, '👂', 'ЛОР', [160, 320, 500], 'ultrasound');
  makeUpgradeZone('doctorEnt', 8.15, 3.65, '', 'ЛОР-врач', [270], 'ent');
  // The block purchase builds only the empty operating suite. Individual
  // theatres are furnished afterwards and have two levels each.
  // Keep the initial purchase marker in the public corridor, before the solid
  // construction wall. Once bought, the doorway opens into the block below.
  makeUpgradeZone('surgeryBlock', 1.0, 1.2, '🏥', 'Операционный блок', [250], 'emergency');
  makeUpgradeZone('surgeryOne', -5.0, -4.0, '', 'Опер. №1', [220, 460], 'surgeryBlock');
  makeUpgradeZone('surgeryTwo', 1.0, -4.0, '', 'Опер. №2', [220, 460], 'surgeryOne');
  makeUpgradeZone('surgeryThree', 7.0, -4.0, '', 'Опер. №3', [220, 460], 'surgeryTwo');
  if (elevatorProp) {
    elevatorProp.position.set(1.0, 0, 16);
    elevatorProp.visible = hospitalSave.roomLevels.elevator > 0;
    scene.add(elevatorProp);
    elevatorDoorLeft = elevatorProp.getObjectByName('DoorLeft');
    elevatorDoorRight = elevatorProp.getObjectByName('DoorRight');
  }
  brokenElevatorProp.position.set(1, 0, 16);
  brokenElevatorProp.visible = false;
  scene.add(brokenElevatorProp);
  makeUpgradeZone('doctorOphthalmology', -7.10, 13.00, '', 'Офтальмолог', [140], 'ophthalmology');
  // The registrar is hired from the reception desk, not from a room corner.
  // In the gameplay camera, increasing world X moves this marker screen-left.
  makeUpgradeZone('receptionist',  2.25, -3.0, '💼', 'Регистратор', [10], 'roomA');
  if (hospitalSave.hiredDoctors.roomA) spawnAutoDoctor('roomA');
  if (hospitalSave.hiredDoctors.lab) spawnAutoDoctor('lab');
  if (hospitalSave.hiredDoctors.procedure) spawnAutoDoctor('procedure');
  if (hospitalSave.hiredDoctors.therapist) spawnAutoDoctor('therapist');
  if (hospitalSave.hiredDoctors.bakery) spawnAutoDoctor('bakery');
  if (hospitalSave.hiredDoctors.dentist) spawnAutoDoctor('dentist');
  if (hospitalSave.hiredDoctors.ophthalmology) spawnAutoDoctor('ophthalmology');
  if (hospitalSave.hiredDoctors.receptionist) spawnReceptionist();
  if (hospitalSave.hiredDoctors.emergencyTransport) spawnEmergencyOrderly();
  buildRoomSigns();
  restorePurchasedUpgrades();
  hospitalMapReady = true;
  restoreSavedCampaignAfterMap();
}

function restoreSavedCampaignAfterMap(){
  if(!openingTutorialComplete)return;
  // Migrate older saves: their rooms and staff are valid, but they predate the
  // campaign block. Resume from the next construction step without replaying
  // the cinematic or granting earlier rewards again.
  if(!hasSavedCampaign){
    setNextConstructionTutorialTask();
    saveGame();
    return;
  }
  tutorialTaskAnalyticsStartedAt=tutorialTask?Date.now():0;
  renderTutorialTaskHud(tutorialTask);
  tutorialObjectiveEl?.classList.remove('show');
  tutorialTaskToastTimer=0;
  syncUpgradeZoneVisibility();
}

const roomSigns = [];
const ROOM_MAX_LEVELS = {
  roomA: 4,
  lab: 3,
  procedure: 4,
  therapist: 4,
  bakery: 2,
  dentist: 3,
  ophthalmology: 3,
  emergency: 1,
  cardiology: 3,
  xray: 2,
  ultrasound: 3,
  ent: 3,
  surgeryBlock: 1,
  surgeryOne: 2,
  surgeryTwo: 2,
  surgeryThree: 2,
};
function buildRoomSigns() {
  const defs = [
    // key, title, centre and room bounds.  The label fades while the player is inside.
    ['roomA', 'ТЕРАПЕВТ', 7, 0, [4, 10, -2, 2]], ['lab', 'АНАЛИЗЫ', 7, 5, [4, 10, 2, 8]],
    ['procedure', 'НЕВРОЛОГ', 7, 11, [4, 10, 8, 14]], ['therapist', 'ХИРУРГ', -5, 5, [-8, -2, 2, 8]],
    ['dentist', 'СТОМАТОЛОГ', -5, 0, [-8, -2, -2, 2]], ['ophthalmology', 'ОФТАЛЬМОЛОГ', -5, 11, [-8, -2, 8, 14]],
    ['bakery', 'БУФЕТ', -9, -5, [-12, -6, -8, 2]],
    ['emergency', 'ПРИЁМ СКОРОЙ', 11, -5, [6, 16, -8, -2]],
  ];
  for (const [key, title, x, z, bounds] of defs) {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 210;
    const texture = new THREE.CanvasTexture(canvas); texture.minFilter = THREE.LinearFilter;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
    // Bigger room label: readable at the normal game zoom, even in large rooms.
    sprite.position.set(x, 2.45, z); sprite.scale.set(4.05, 1.33, 1); scene.add(sprite);
    roomSigns.push({ key, title, canvas, texture, sprite, bounds, level: -1, stock: -1, opacity: 1 });
  }
  updateRoomSigns();
}
function updateRoomSigns() {
  for (const sign of roomSigns) {
    const level = hospitalSave.roomLevels[sign.key] || 0;
    sign.sprite.visible = level > 0;
    if (level <= 0) continue;
    const stock = sign.key === 'bakery' ? hospitalSave.bakeryStock : -1;
    const localizedTitle = window.t ? t(`rooms.${sign.key}`, sign.title) : sign.title;
    if (sign.level === level && sign.stock === stock && sign.localizedTitle === localizedTitle) continue;
    sign.level = level;
    sign.stock = stock;
    sign.localizedTitle = localizedTitle;
    const c = sign.canvas, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    const size = localizedTitle.length > 12 ? 52 : 62;
    const gradient = g.createLinearGradient(0, 28, 0, 110);
    gradient.addColorStop(0, '#ffd06d'); gradient.addColorStop(1, '#f0782e');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${size}px Nunito, Arial, sans-serif`; g.lineJoin = 'round';
    g.lineWidth = 11; g.strokeStyle = 'rgba(74,38,15,.70)';
    g.strokeText(localizedTitle, 320, 75); g.fillStyle = gradient; g.fillText(localizedTitle, 320, 75);
    const levelText = level >= (ROOM_MAX_LEVELS[sign.key] || Infinity) ? (window.t ? t('max', 'МАКС') : 'МАКС') : `${window.t ? t('level', 'УР.') : 'УР.'} ${level}`;
    g.font = '800 39px Nunito, Arial, sans-serif'; g.lineWidth = 8; g.strokeStyle = 'rgba(20,58,79,.82)';
    g.strokeText(levelText, 320, 148); g.fillStyle = '#fffdf4'; g.fillText(levelText, 320, 148);
    sign.texture.needsUpdate = true;
  }
}

function updateRoomLabelFade(dt) {
  for (const sign of roomSigns) {
    const level = hospitalSave.roomLevels[sign.key] || 0;
    if (level <= 0) { sign.sprite.visible = false; continue; }
    if (hospitalPrivacyOutside) {
      sign.opacity = 0;
      sign.sprite.material.opacity = 0;
      sign.sprite.visible = false;
      continue;
    }
    const [minX, maxX, minZ, maxZ] = sign.bounds;
    const inside = player.position.x > minX && player.position.x < maxX && player.position.z > minZ && player.position.z < maxZ;
    const target = inside ? 0 : 1;
    sign.opacity += (target - sign.opacity) * (1 - Math.exp(-7 * dt));
    sign.sprite.material.opacity = sign.opacity;
    sign.sprite.visible = sign.opacity > 0.015;
  }
}

const UPGRADE_CARD_ICON_IDS = new Set([
  'roomA', 'lab', 'procedure', 'therapist', 'bakery', 'dentist', 'ophthalmology',
  'emergency', 'elevator', 'cardiology', 'xray', 'ultrasound', 'ent',
  'surgeryBlock', 'surgeryOne', 'surgeryTwo', 'surgeryThree',
  'doctorRoomA', 'doctorLab', 'doctorProcedure', 'doctorTherapist', 'doctorBakery',
  'doctorDentist', 'doctorOphthalmology', 'receptionist',
  'doctorEmergencyTransport', 'doctorCardiology', 'doctorXray',
  'doctorUltrasound', 'doctorEnt',
]);

function upgradeCardIconMarkup(id, fallbackIcon) {
  if (!UPGRADE_CARD_ICON_IDS.has(id)) return fallbackIcon;
  return `<img class="zc-ico-img" src="Textures/ui/upgrade-icons/${id}.webp" alt="" draggable="false">`;
}

function roundedSquarePath(ctx, inset, radius, size = 256) {
  const left = inset, top = inset, right = size - inset, bottom = size - inset;
  ctx.beginPath();
  ctx.moveTo(left + radius, top);
  ctx.lineTo(right - radius, top); ctx.quadraticCurveTo(right, top, right, top + radius);
  ctx.lineTo(right, bottom - radius); ctx.quadraticCurveTo(right, bottom, right - radius, bottom);
  ctx.lineTo(left + radius, bottom); ctx.quadraticCurveTo(left, bottom, left, bottom - radius);
  ctx.lineTo(left, top + radius); ctx.quadraticCurveTo(left, top, left + radius, top);
  ctx.closePath();
}

// Soft medical badge used for purchase zones. The shallow side notches make it
// read as an interactive floor marker without looking like another room tile.
function upgradeBadgePath(ctx, inset = 10, size = 256) {
  const l = inset, r = size - inset, t = 37, b = size - 37;
  const shoulder = 31, notch = 16, notchHalf = 25;
  ctx.beginPath();
  ctx.moveTo(l + shoulder, t);
  ctx.quadraticCurveTo(l, t, l, t + shoulder);
  ctx.lineTo(l, 103);
  ctx.quadraticCurveTo(l + notch, 128 - notchHalf, l + notch, 128);
  ctx.quadraticCurveTo(l + notch, 128 + notchHalf, l, 153);
  ctx.lineTo(l, b - shoulder);
  ctx.quadraticCurveTo(l, b, l + shoulder, b);
  ctx.lineTo(r - shoulder, b);
  ctx.quadraticCurveTo(r, b, r, b - shoulder);
  ctx.lineTo(r, 153);
  ctx.quadraticCurveTo(r - notch, 128 + notchHalf, r - notch, 128);
  ctx.quadraticCurveTo(r - notch, 128 - notchHalf, r, 103);
  ctx.lineTo(r, t + shoulder);
  ctx.quadraticCurveTo(r, t, r - shoulder, t);
  ctx.closePath();
}

const upgradeCoinIcon = new Image();
upgradeCoinIcon.src = 'Textures/ui/CoinIcon-v1.webp?v=1';
upgradeCoinIcon.onload = () => {
  for (const zone of upgradeZones) {
    zone.floor._price = null;
    if (zone.level < zone.costs.length) drawUpgradePricePad(zone.floor, zone.costs[zone.level] - zone.paid);
  }
};
const upgradeMarkerCorners = new Image();
upgradeMarkerCorners.src = 'Textures/ui/UpgradeMarkerCorners-v1.webp?v=1';
upgradeMarkerCorners.onload = () => {
  for (const zone of upgradeZones) {
    zone.floor._price = null;
    if (zone.level < zone.costs.length) drawUpgradePricePad(zone.floor, zone.costs[zone.level] - zone.paid);
  }
};

function makeUpgradePricePad(x, z) {
  // The pad is viewed at a steep angle and must keep its price readable from
  // the far side of a room. Render the same artwork at 2x in each dimension.
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  // Transparent CanvasTexture mipmaps are rendered as opaque black on a few
  // mobile WebGL/Mali drivers. The purchase marker is small enough that a
  // direct linear sample stays crisp and avoids that driver path entirely.
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.premultiplyAlpha = true;
  texture.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.42, 1.42),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest:.015, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset:true, polygonOffsetFactor:-3, polygonOffsetUnits:-3 })
  );
  mesh.rotation.x = -Math.PI / 2;
  // Canvas top originally faced away from the gameplay camera.
  mesh.rotation.z = Math.PI;
  // Keep the marker far enough above the floor for mobile depth buffers.
  mesh.position.set(x, .026, z);
  mesh.renderOrder=6;
  mesh._ctx = canvas.getContext('2d'); mesh._ctx.scale(2,2); mesh._tex = texture; mesh._price = null;
  scene.add(mesh);
  return mesh;
}

function drawUpgradePricePad(mesh, price) {
  const value = String(Math.max(0, Number(price) || 0));
  if (mesh._price === value) return;
  mesh._price = value;
  const ctx = mesh._ctx;
  ctx.clearRect(0, 0, 256, 256);

  // Use the generated production texture rather than approximating its rails
  // with canvas strokes, so the in-game marker matches the chosen concept.
  if (upgradeMarkerCorners.complete && upgradeMarkerCorners.naturalWidth) {
    ctx.drawImage(upgradeMarkerCorners, 8, 8, 240, 240);
  }

  // Only the digits grow; the coin and the marker artwork keep their original
  // size. Fit unusually long prices back into the safe inner width.
  let fontSize = value.length >= 4 ? 46 : value.length === 3 ? 53 : 57;
  const coinSize = value.length >= 4 ? 48 : value.length === 3 ? 58 : 64;
  const gap = 7, maxTextWidth=222-coinSize-gap;
  ctx.font = `900 ${fontSize}px Nunito, Arial, sans-serif`;
  while(fontSize>30&&ctx.measureText(value).width>maxTextWidth){fontSize-=1;ctx.font=`900 ${fontSize}px Nunito, Arial, sans-serif`;}
  const textWidth = ctx.measureText(value).width;
  // Match the coin's visual height to the digits instead of leaving a small
  // dot in the middle of the price row.
  const rowWidth = coinSize + gap + textWidth, rowStart = 128 - rowWidth / 2;
  const coinX = rowStart + coinSize / 2, coinY = 128;
  if (upgradeCoinIcon.complete && upgradeCoinIcon.naturalWidth) {
    ctx.drawImage(upgradeCoinIcon, coinX - coinSize / 2, coinY - coinSize / 2, coinSize, coinSize);
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(35,65,82,.64)';
  const priceX = rowStart + coinSize + gap + textWidth / 2;
  ctx.strokeText(value, priceX, 130);
  ctx.fillStyle = '#f8fbfb'; ctx.fillText(value, priceX, 130);
  mesh._tex.needsUpdate = true;
}

function makeUpgradeZone(id, x, z, icon, name, costs, requiresLevel = null) {
  const floor = makeUpgradePricePad(x, z);
  const pulseRing = null;
  const safePurchasePad=window.HospitalPlatform?.kind==='youtube';

  const progCv = document.createElement('canvas');
  progCv.width = 256; progCv.height = 256;
  const progCtx = progCv.getContext('2d');
  const progTex = new THREE.CanvasTexture(progCv);
  progTex.generateMipmaps=false;progTex.minFilter=THREE.LinearFilter;progTex.magFilter=THREE.LinearFilter;progTex.premultiplyAlpha=true;
  const prog = new THREE.Mesh(
    // Must exactly match the generated white purchase-pad texture underneath;
    // even a small size difference makes the coloured mask miss its rails.
    new THREE.PlaneGeometry(1.42, 1.42),
    new THREE.MeshBasicMaterial({ map: progTex, transparent: true, alphaTest:.015, depthWrite: false, opacity: 0, side: THREE.DoubleSide,
      polygonOffset:true, polygonOffsetFactor:-5, polygonOffsetUnits:-5 })
  );
  prog.rotation.x = -Math.PI / 2;
  prog.rotation.z = Math.PI;
  prog.position.set(x, 0.031, z);
  prog.renderOrder=7;
  // Some mobile WebGL implementations render a fully transparent canvas mesh
  // as an opaque black quad. YouTube keeps the readable base marker and its
  // price, but skips this optional animated overlay entirely.
  prog.visible=!safePurchasePad;
  prog.userData.disabledForPlatform=safePurchasePad;
  scene.add(prog);
  prog._ctx = progCtx; prog._tex = progTex;

  const card = document.createElement('div');
  card.className = 'zcard';
  card.innerHTML = `
    <span class="zc-ico">${upgradeCardIconMarkup(id, icon)}</span>
    <span class="zc-name"></span>
    <span class="zc-level"></span>
    <span class="zc-cost"><img class="zc-coin" src="Textures/ui/CoinIcon-v1.webp" alt=""><span class="zc-num"></span></span>`;
  document.getElementById('zone-cards').appendChild(card);
  const nameEl = card.querySelector('.zc-name');
  const levelEl = card.querySelector('.zc-level');
  const costEl = card.querySelector('.zc-cost');
  const costNumEl = card.querySelector('.zc-num');
  const stockEl = card.querySelector('.zc-stock');

  const isDoctor = id.startsWith('doctor') || id === 'receptionist';
  const doctorRoomMap = { doctorRoomA: 'roomA', doctorLab: 'lab', doctorProcedure: 'procedure', doctorTherapist: 'therapist', doctorBakery: 'bakery', doctorDentist: 'dentist', doctorOphthalmology: 'ophthalmology', doctorCardiology: 'cardiology', doctorXray: 'xray', doctorUltrasound: 'ultrasound', doctorEnt: 'ent', doctorEmergencyTransport: 'emergencyTransport' };
  const doctorRoom = doctorRoomMap[id] || 'roomA';
  const savedLevel = isDoctor ? (id === 'receptionist' ? (hospitalSave.hiredDoctors.receptionist ? 1 : 0) : (hospitalSave.hiredDoctors[doctorRoom] ? 1 : 0)) : (hospitalSave.roomLevels[id] || 0);
  const zone = { id, name, pos: new THREE.Vector3(x, 0, z), doorPos: new THREE.Vector3(x, 0, z), floor, pulseRing, prog, card, nameEl, levelEl, stockEl, costEl, costNumEl, costs, level: Math.min(savedLevel, costs.length), paid: hospitalSave.upgradePaid[id] || 0, requiresLevel };
  if (zone.level < costs.length) drawUpgradePricePad(floor, Math.max(0, costs[zone.level] - zone.paid));
  updateZoneCardTitle(zone);
  if (id === 'bakery') syncBakeryDisplayStock();
  updateZoneMarkerPosition(zone);
  upgradeZones.push(zone);
}

function isZoneAvailable(zone) {
  if (zone.id === 'elevator') return allMedicalRoomsMaxed();
  // A doctor becomes available only after the room has received its second
  // level.  This keeps the first level focused on building the room itself.
  if (zone.id.startsWith('doctor')) {
    if (zone.id === 'doctorBakery') return (hospitalSave.roomLevels.bakery || 0) >= 1;
    if (zone.id === 'doctorEmergencyTransport') return (hospitalSave.roomLevels.emergency || 0) >= 1;
    return (hospitalSave.roomLevels[zone.requiresLevel] || 0) >= 2;
  }
  return !zone.requiresLevel || (hospitalSave.roomLevels[zone.requiresLevel] || 0) >= 1;
}

function allMedicalRoomsMaxed() {
  // The elevator is the gateway to floor 2, so unopened upstairs rooms must
  // not prevent its repair marker from appearing after the first floor is maxed.
  // Emergency intake is now a later unlock after the operating block.
  return Object.entries(ROOM_MAX_LEVELS)
    .filter(([key]) => !['emergency','cardiology','xray','ultrasound','ent','surgeryBlock','surgeryOne','surgeryTwo','surgeryThree'].includes(key))
    .every(([key, max]) => (hospitalSave.roomLevels[key] || 0) >= max);
}

function isLiftLobbyRevealed() {
  // The corridor physically reaches the shaft as soon as neurology is built.
  // Show the broken cabin at that moment even though its repair remains a
  // later campaign milestone.
  return (hospitalSave.roomLevels.procedure || 0) > 0;
}

// Construction follows one clear campaign path.  A step stores the level that
// is being purchased (zero is the first build), so the map never shows a cloud
// of competing construction markers.  Hiring staff is deliberately excluded:
// available staff markers remain independent of this path.
const constructionQueue = [
  ['roomA', 0],       // build paediatrics
  ['lab', 0],         // then open the laboratory
  ['receptionist', 0],// the registrar is the third milestone
  ['roomA', 1],       // improve the first room
  ['procedure', 0],   // open the procedure room
  ['lab', 1],
  ['therapist', 0],
  ['roomA', 2],
  ['bakery', 0],      // first level of the cafe
  ['procedure', 1],
  ['dentist', 0],
  ['therapist', 1],
  ['lab', 2],
  ['ophthalmology', 0],
  ['bakery', 1],
  ['roomA', 3],
  ['procedure', 2],
  ['therapist', 2],
  ['dentist', 1],
  ['ophthalmology', 1],
  ['dentist', 2],
  ['ophthalmology', 2],
  ['procedure', 3],
  ['therapist', 3],
  ['elevator', 0],    // repair the lift after the surgeon is fully upgraded
  ['emergency', 0],   // open the ambulance intake beside its actual wing
  ['cardiology', 0],
  ['xray', 0],
  ['ultrasound', 0],
  ['cardiology', 1],
  ['ent', 0],
  ['xray', 1],
  ['ultrasound', 1],
  ['cardiology', 2],
  ['ent', 1],
  ['ultrasound', 2],
  ['ent', 2],
  ['surgeryBlock', 0],// the operating block is the floor-two finale
];

function isStaffZone(zone) {
  return zone.id.startsWith('doctor');
}

function updateZoneCardTitle(zone) {
  const localizedName = window.t ? t(`rooms.${zone.id}`, zone.name) : zone.name;
  if (isStaffZone(zone) || zone.id === 'receptionist') {
    zone.nameEl.textContent = localizedName;
    zone.levelEl.textContent = '';
    updateZoneCardCost(zone);
    return;
  }
  zone.nameEl.textContent = localizedName;
  zone.levelEl.textContent = zone.level >= zone.costs.length ? (window.t ? t('max', 'МАКС') : 'МАКС') : `${window.t ? t('level', 'УР.') : 'УР.'} ${zone.level + 1}`;
  updateZoneCardCost(zone);
}

function updateZoneCardCost(zone){
  if(!zone.costEl||!zone.costNumEl)return;
  const finished=zone.level>=zone.costs.length;
  const remaining=finished?'':String(Math.max(0,(zone.costs[zone.level]||0)-zone.paid));
  zone.costEl.style.display=finished?'none':'flex';
  zone.costEl.dataset.digits=String(Math.min(6,remaining.length));
  zone.costNumEl.textContent=remaining;
}

function updateZoneMarkerPosition(zone) {
  const buildsAtOwnDoor = ['roomA','therapist','dentist','ophthalmology','bakery','emergency'].includes(zone.id);
  const usesConstructionPad = !isStaffZone(zone) && !buildsAtOwnDoor && zone.id !== 'receptionist' && zone.id !== 'elevator' && zone.id !== 'cardiology' && zone.id !== 'xray' && zone.id !== 'ultrasound' && zone.id !== 'ent' && !zone.id.startsWith('surgery') && zone.level === 0;
  const target = usesConstructionPad ? CONSTRUCTION_PAD : zone.doorPos;
  zone.pos.copy(target);
  zone.floor.position.x = target.x; zone.floor.position.z = target.z;
  if (zone.pulseRing) {
    zone.pulseRing.position.x = target.x;
    zone.pulseRing.position.z = target.z;
  }
  zone.prog.position.x = target.x; zone.prog.position.z = target.z;
}

function getActiveConstructionStep() {
  return constructionQueue.find(([id, level]) => {
    const zone = upgradeZones.find(candidate => candidate.id === id);
    return zone && zone.level <= level;
  }) || null;
}

function isUpgradeZoneVisible(zone) {
  if ((zone.id === 'cardiology' || zone.id === 'doctorCardiology' || zone.id === 'xray' || zone.id === 'doctorXray' || zone.id === 'ultrasound' || zone.id === 'doctorUltrasound' || zone.id === 'ent' || zone.id === 'doctorEnt' || zone.id === 'surgeryBlock' || zone.id.startsWith('surgery') ? 2 : 1) !== elevatorFloor) return false;
  if (zone.level >= zone.costs.length) return false;
  const independentSurgeryRoom=zone.id==='surgeryOne'||zone.id==='surgeryTwo'||zone.id==='surgeryThree';
  const campaignPurchase=!isStaffZone(zone)&&!independentSurgeryRoom;
  if(campaignPurchase&&tutorialTask){
    if(tutorialTask.id!=='build')return false;
    if(tutorialTask.roomId!==zone.id||tutorialTask.level!==zone.level)return false;
  }
  if (zone.id === 'emergency') return elevatorFloor === 1 && (hospitalSave.roomLevels.elevator || 0) > 0;
  // Floor two follows the same staggered campaign as floor one: only the
  // current build/upgrade is offered instead of maxing one room at a time.
  if (zone.id === 'cardiology' || zone.id === 'xray' || zone.id === 'ultrasound' || zone.id === 'ent' || zone.id === 'surgeryBlock') {
    const step=getActiveConstructionStep();
    return elevatorFloor===2 && !!step && step[0]===zone.id && step[1]===zone.level;
  }
  if (independentSurgeryRoom) return elevatorFloor === 2 && isZoneAvailable(zone);
  if (zone.id === 'elevator') return allMedicalRoomsMaxed();
  if (isStaffZone(zone)) return isZoneAvailable(zone);
  const step = getActiveConstructionStep();
  return !!step && step[0] === zone.id && step[1] === zone.level;
}

function syncUpgradeZoneVisibility() {
  for (const zone of upgradeZones) {
    updateZoneMarkerPosition(zone);
    const visible = isUpgradeZoneVisible(zone);
    zone.floor.visible = visible;
    if (zone.pulseRing) zone.pulseRing.visible = visible;
    zone.prog.visible = visible&&!zone.prog.userData.disabledForPlatform;
    if (!visible) {
      zone.card.classList.remove('vis');
      zone.card.style.display = 'none';
    } else {
      zone.card.style.display = '';
    }
  }
}

function getGuidedUpgradeZone() {
  return upgradeZones.find(candidate => {
    if (!isUpgradeZoneVisible(candidate)) return false;
    // Hiring a room doctor stays an optional choice.  The receptionist is the
    // single staff purchase that remains part of the guided progression.
    if (isStaffZone(candidate) && candidate.id !== 'receptionist') return false;
    return playerCoins >= candidate.costs[candidate.level] - candidate.paid;
  }) || null;
}

function hideGuideArrows() {
  guideArrows.forEach(arrow => { arrow.visible = false; });
}

function drawGuideArrowPath(points, dt, color = 0xffffff) {
  if (!points || points.length < 2) { hideGuideArrows(); return; }
  const segments = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x, dz = points[i].z - points[i - 1].z;
    const len = Math.hypot(dx, dz);
    if (len < 0.025) continue;
    segments.push({ x: points[i - 1].x, z: points[i - 1].z, dx, dz, len, start: total });
    total += len;
  }
  if (total < 0.65) { hideGuideArrows(); return; }

  // Cap translucent arrows on long routes; overdraw otherwise grows as the
  // destination gets farther away and causes a distance-dependent FPS drop.
  const visibleArrowCount = Math.min(18, guideArrows.length);
  const spacing = Math.max(0.42, (total - 0.42) / Math.max(1, visibleArrowCount - 1));
  guideArrows.forEach((arrow, index) => {
    if (index >= visibleArrowCount) { arrow.visible = false; return; }
    const distance = 0.42 + index * spacing;
    if (distance > total - 0.16) { arrow.visible = false; return; }
    const segment = segments.find(item => distance <= item.start + item.len) || segments.at(-1);
    const progress = THREE.MathUtils.clamp((distance - segment.start) / segment.len, 0, 1);
    const x = segment.x + segment.dx * progress, z = segment.z + segment.dz * progress;
    arrow.visible = true;
    arrow.position.set(x, 0.045, z);
    arrow.rotation.y = Math.atan2(segment.dx, segment.dz);
    const pulse = 0.43 + 0.025 * Math.sin(performance.now() * 0.006 - index * 0.7);
    arrow.scale.setScalar(pulse);
    const fade = Math.min(1, (total - distance) / 0.30);
    arrow.children[0].material.opacity = 0.16 * fade;
    arrow.children[1].material.opacity = 0.82 * fade;
    arrow.children[0].material.color.setHex(color === 0xffffff ? 0x55626c : 0xa57d12);
    arrow.children[1].material.color.setHex(color);
  });
}

function nearestFloorTransferTarget(){
  const lifts=[];
  if((hospitalSave.roomLevels.elevator||0)>0)lifts.push(new THREE.Vector3(1,0,15.65));
  if((hospitalSave.roomLevels.emergency||0)>0&&(hospitalSave.roomLevels.surgeryBlock||0)>0)lifts.push(new THREE.Vector3(13,0,2.75));
  // A cross-floor objective normally exists only after a lift is built. Keep
  // the main shaft as a safe fallback for restored/legacy save states.
  if(!lifts.length)lifts.push(new THREE.Vector3(1,0,15.65));
  return lifts.reduce((best,next)=>player.position.distanceTo(next)<player.position.distanceTo(best)?next:best);
}

function mainFloorTransferTarget(){
  // Tutorial construction always uses the public central lift. The emergency
  // transfer lift is reserved for stretcher traffic and must never steal a
  // normal build objective just because it happens to be closer.
  return new THREE.Vector3(1,0,15.65);
}

function tutorialZoneFloor(zone) {
  return (zone?.id === 'cardiology' || zone?.id === 'doctorCardiology' || zone?.id === 'xray' || zone?.id === 'doctorXray' || zone?.id === 'ultrasound' || zone?.id === 'doctorUltrasound' || zone?.id === 'ent' || zone?.id === 'doctorEnt' || zone?.id === 'surgeryBlock' || zone?.id?.startsWith('surgery')) ? 2 : 1;
}

function getTutorialTaskTarget() {
  if (!tutorialTask) return null;
  if (tutorialTask.id === 'build') {
    const zone = upgradeZones.find(item => item.id === tutorialTask.roomId);
    if (!zone) return null;
    updateZoneMarkerPosition(zone);
    return {pos:zone.pos.clone(),floor:tutorialZoneFloor(zone),key:`build:${zone.id}:${tutorialTask.level}`};
  }
  if (tutorialTask.id === 'reception') return {pos:RECEPTION_DESK_POS.clone(),floor:1,key:'reception'};
  if (tutorialTask.id === 'therapistTreat') {
    const tablePatient = visitors.find(v => v.starterTherapistPatient && v.inTreatment && (v.phase === 'atTable' || v.phase === 'toTable' || v.phase === 'leavingPediatricChair'));
    return {pos:(tablePatient ? TABLE_INTERACT_POS : COUCH_INTERACT_POS).clone(),floor:1,key:tablePatient?'therapist-table':'therapist-couch'};
  }
  if (tutorialTask.id === 'bakerySupply') {
    return bakeryCarryBox?.visible
      ? {pos:new THREE.Vector3(-9.45,0,-5.75),floor:1,key:'bakery-deposit'}
      : {pos:new THREE.Vector3(-10.15,0,.55),floor:1,key:'bakery-storage'};
  }
  if (tutorialTask.id === 'bakeryServe') {
    const bakery = ROOM_DEFS.find(def => def.id === 'bakery');
    return bakery ? {pos:bakery.interactPos.clone(),floor:1,key:'bakery-serve'} : null;
  }
  return null;
}

function updateGuideArrows(dt) {
  if(openingTutorialActive){hideGuideArrows();return;}
  if(emergencyStretcherCarried&&emergencyStretcherCarrier==='orderly'){
    hideGuideArrows();return;
  }
  if(emergencyStretcherCarried&&emergencyStretcherCarrier==='player'&&emergencyDeliveryRoomId&&EMERGENCY_DELIVERY_ROOMS[emergencyDeliveryRoomId]){
    const room=EMERGENCY_DELIVERY_ROOMS[emergencyDeliveryRoomId];
    const target=elevatorFloor===(room.floor||1)?room.target:nearestFloorTransferTarget();
    if(player.position.distanceTo(target)<.85){hideGuideArrows();return;}
    const key=`${Math.floor(player.position.x/.5)},${Math.floor(player.position.z/.5)}:emergency:${emergencyDeliveryRoomId}:f${elevatorFloor}`;
    guidePathCooldown=Math.max(0,guidePathCooldown-dt);
    if(key!==guideRouteKey&&guidePathCooldown<=0){guideRouteKey=key;guidePathCooldown=.22;guideRoute=elevatorFloor===1?findDoctorPath(player.position,target,PLAYER_R,'guide'):[target.clone()];}
    drawGuideArrowPath([player.position,...(guideRoute?.length?guideRoute:[target])],dt,0xff2e97);return;
  }
  const tutorialTarget = getTutorialTaskTarget();
  if (tutorialTarget) {
    // When a task is on another floor, the current target is the nearest lift.
    // After the transfer the same task automatically points at its real goal.
    const crossFloor=elevatorFloor!==tutorialTarget.floor;
    const target = crossFloor ? mainFloorTransferTarget() : tutorialTarget.pos;
    // Keep cross-floor arrows visible right up to the public lift threshold.
    // Hiding them at 0.8 m made the route disappear before the doors reacted.
    if (player.position.distanceTo(target) < (crossFloor ? .28 : .8)) { hideGuideArrows(); return; }
    const key = `${Math.floor(player.position.x/.5)},${Math.floor(player.position.z/.5)}:tutorial:${tutorialTarget.key}:f${elevatorFloor}`;
    guidePathCooldown = Math.max(0, guidePathCooldown - dt);
    if (key !== guideRouteKey) {
      guideRouteKey = key; guidePathCooldown = .22;
      guideRoute = elevatorFloor === 1 ? findDoctorPath(player.position,target,PLAYER_R,'guide') : [target.clone()];
    }
    drawGuideArrowPath([player.position,...(guideRoute?.length?guideRoute:[target])],dt,0xffffff);
    return;
  }
  // A carried box always takes priority over the empty-stock warning: once the
  // pickup completes, the route must immediately flip from the pantry to the
  // buffet counter.
  if (elevatorFloor === 1 && bakeryCarryBox?.visible) {
    const target = new THREE.Vector3(-9.45, 0, -5.75);
    if (player.position.distanceTo(target) < .8) { hideGuideArrows(); return; }
    const key = `${Math.floor(player.position.x / .5)},${Math.floor(player.position.z / .5)}:bakery-deposit`;
    guidePathCooldown = Math.max(0, guidePathCooldown - dt);
    if (key !== guideRouteKey && guidePathCooldown <= 0) { guideRouteKey = key; guidePathCooldown = .22; guideRoute = findDoctorPath(player.position, target, PLAYER_R, 'guide'); }
    drawGuideArrowPath([player.position, ...(guideRoute?.length ? guideRoute : [target])], dt, 0xffd34d);
    return;
  }
  // Empty buffet stock points to the pantry only while the player is not
  // already carrying a supply box.
  const needsBuffet = elevatorFloor === 1 && (hospitalSave.roomLevels.bakery || 0) > 0 && (hospitalSave.bakeryStock || 0) <= 0;
  if (needsBuffet) {
    // The empty-stock action begins at the warehouse pickup circle, not at
    // the buffet counter.  The destination and yellow ring now agree.
    const target = new THREE.Vector3(-10.15, 0, .55);
    if (player.position.distanceTo(target) < .8) { hideGuideArrows(); return; }
    const key = `${Math.floor(player.position.x / .5)},${Math.floor(player.position.z / .5)}:bakery-stock`;
    guidePathCooldown = Math.max(0, guidePathCooldown - dt);
    if (key !== guideRouteKey && guidePathCooldown <= 0) {
      guideRouteKey = key; guidePathCooldown = .22;
      guideRoute = findDoctorPath(player.position, target, PLAYER_R, 'guide');
    }
    drawGuideArrowPath([player.position, ...(guideRoute?.length ? guideRoute : [target])], dt, 0xffd34d);
    return;
  }
  const zone = getGuidedUpgradeZone();
  if (!zone) { hideGuideArrows(); return; }
  const dx = zone.pos.x - player.position.x, dz = zone.pos.z - player.position.z;
  if (Math.hypot(dx, dz) < 0.8) { hideGuideArrows(); return; }

  // Route rebuilding occurs only when the player enters a new navigation cell
  // or the active purchase marker changes, keeping it inexpensive per frame.
  const key = `${Math.floor(player.position.x / 0.5)},${Math.floor(player.position.z / 0.5)}:${zone.id}:${zone.level}`;
  guidePathCooldown = Math.max(0, guidePathCooldown - dt);
  if (key !== guideRouteKey && guidePathCooldown <= 0) {
    guideRouteKey = key;
    guidePathCooldown = .22;
    guideRoute = findDoctorPath(player.position, zone.pos, PLAYER_R, 'guide');
  }
  if (!guideRoute || !guideRoute.length) {
    // A direct fallback is useful for the shared construction pad, where the
    // target itself can be inside its purchase circle.
    guideRoute = [zone.pos.clone()];
  }
  drawGuideArrowPath([player.position, ...guideRoute], dt);
}

function restorePurchasedUpgrades() {
  for (const zone of upgradeZones) {
    if (zone.id === 'roomA') for (let level = 0; level < zone.level; level++) onRoomALevel(level);
    if (zone.id === 'lab') for (let level = 0; level < zone.level; level++) onLabLevel(level);
    if (zone.id === 'procedure') for (let level = 0; level < zone.level; level++) onProcedureLevel(level);
    if (zone.id === 'therapist') for (let level = 0; level < zone.level; level++) onTherapistLevel(level);
    if (zone.id === 'bakery') for (let level = 0; level < zone.level; level++) onBakeryLevel(level);
    if (zone.id === 'dentist') for (let level = 0; level < zone.level; level++) onDentistLevel(level);
    if (zone.id === 'ophthalmology') for (let level = 0; level < zone.level; level++) onOphthalmologyLevel(level);
    if (zone.id === 'emergency') for (let level = 0; level < zone.level; level++) onEmergencyArrivalLevel(true);
  }
  if ((hospitalSave.roomLevels.lab       || 0) >= 1) revealCorridorSeg1();
  if ((hospitalSave.roomLevels.procedure || 0) >= 1) revealCorridorSeg2();
  syncUpgradeZoneVisibility();
}

const visitors = [];
const autoDoctors = {};
let bakeryQueueArrivalSequence = 0;
let bakeryQueueDebugSequence = 0;
window.__bakeryQueueSnapshot = () => ({
  stock: hospitalSave.bakeryStock,
  workerPhase: bakeryWorkerSupplyPhase,
  customers: visitors
    .filter(visitor => visitor.preRegistrationBakery || visitor.phase?.toLowerCase().includes('bakery'))
    .map(visitor => ({
      id: visitor._bakeryDebugId ||= ++bakeryQueueDebugSequence,
      phase: visitor.phase,
      slot: visitor.queueSlot ?? null,
      arrived: visitor.bakeryQueueArrivedAt ?? null,
      x: Number(visitor.model.position.x.toFixed(2)),
      z: Number(visitor.model.position.z.toFixed(2)),
    })),
});
const hospitalSpeechBubbles=[];
const hospitalDialogueQueue=[];
const HOSPITAL_DIALOGUE={arrival:'dialogue.arrival',waiting:'dialogue.waiting',patientStart:'dialogue.patientStart',emergency:'dialogue.emergency',patientDone:'dialogue.patientDone',reception:'dialogue.reception',doctorDone:'dialogue.doctorDone',bakeryCustomer:'dialogue.bakeryCustomer',bakeryWaiting:'dialogue.bakeryWaiting',bakeryWorker:'dialogue.bakeryWorker',bakeryCustomerDone:'dialogue.bakeryCustomerDone',bakeryWorkerDone:'dialogue.bakeryWorkerDone'};
const DOCTOR_DIALOGUE={
  roomA:'dialogue.roomA',lab:'dialogue.lab',procedure:'dialogue.procedure',therapist:'dialogue.therapist',dentist:'dialogue.dentist',ophthalmology:'dialogue.ophthalmology',cardiology:'dialogue.cardiology',xray:'dialogue.xray',ultrasound:'dialogue.ultrasound',ent:'dialogue.ent',bakery:'dialogue.bakeryWorker',
};
function hospitalPick(lines){const localized=typeof lines==='string'?(window.tLines?.(lines,[])||[]):lines;return localized[Math.floor(Math.random()*localized.length)]||'';}
function finishHospitalSpeech(bubble,immediate=false){
  if(!bubble||bubble.dead)return;
  const remove=()=>{bubble.dead=true;bubble.el.remove();const index=hospitalSpeechBubbles.indexOf(bubble);if(index>=0)hospitalSpeechBubbles.splice(index,1);};
  if(immediate){remove();return;}
  if(bubble.fading)return;bubble.fading=true;bubble.el.classList.add('out');setTimeout(remove,270);
}
function sayHospital(target,text,kind='patient',floor=1,duration=2700){
  const layer=document.getElementById('speech-layer');if(!layer||!target||!text)return;
  const now=performance.now();
  // Never replace a character's current sentence mid-flight. Fast rooms such
  // as the buffet can finish before the opening line has faded out.
  const existing=hospitalSpeechBubbles.find(b=>b.target===target&&!b.dead);if(existing)return existing;
  if((target.userData.speechCooldownUntil||0)>now)return;
  while(hospitalSpeechBubbles.filter(b=>!b.dead).length>=3)finishHospitalSpeech(hospitalSpeechBubbles.find(b=>!b.dead),true);
  const el=document.createElement('div');el.className=`speech-bubble ${kind}`;el.textContent=text;layer.appendChild(el);
  const bubble={el,target,kind,floor,expires:now+duration,dead:false,fading:false,height:kind==='patient'?2.45:2.55};
  target.userData.speechCooldownUntil=now+duration+900;
  hospitalSpeechBubbles.push(bubble);return bubble;
}
function queueHospitalSpeech(delay,target,text,kind='doctor',floor=1){
  if(!target||hospitalDialogueQueue.some(item=>item.target===target))return;
  hospitalDialogueQueue.push({at:performance.now()+delay,target,text,kind,floor});
}
function hospitalDoctorModel(roomId){
  if(roomId==='cardiology')return typeof upstairsCardiologyDoctor!=='undefined'?upstairsCardiologyDoctor:null;
  if(roomId==='xray')return typeof upstairsXrayDoctor!=='undefined'?upstairsXrayDoctor:null;
  if(roomId==='ultrasound')return typeof upstairsUltrasoundDoctor!=='undefined'?upstairsUltrasoundDoctor:null;
  if(roomId==='ent')return typeof upstairsEntDoctor!=='undefined'?upstairsEntDoctor:null;
  return autoDoctors[roomId]?.model||null;
}
function dialogueRoomForVisitor(visitor){
  if(['onCouch','atTable'].includes(visitor.phase))return {id:'roomA',floor:1};
  const def=ROOM_DEFS.find(room=>visitor.phase===room.phases.active);
  return def?{id:def.id,floor:def.floor||1}:null;
}
function updateHospitalDialogues(){
  const now=performance.now();
  for(let i=hospitalDialogueQueue.length-1;i>=0;i--){
    const item=hospitalDialogueQueue[i];if(item.at>now)continue;hospitalDialogueQueue.splice(i,1);
    if(item.target?.parent&&item.floor===elevatorFloor)sayHospital(item.target,item.text,item.kind,item.floor);
  }
  for(const visitor of visitors){
    const phaseChanged=visitor._dialoguePhase!==visitor.phase;
    const firstSeen=visitor._dialoguePhase===undefined;
    visitor._dialoguePhase=visitor.phase;
    visitor._dialogueNextAt??=now+5000+Math.random()*7000;
    const room=dialogueRoomForVisitor(visitor);
    if(room&&visitor._dialogueTreatmentKey!==`${room.id}:${visitor.phase}`){
      visitor._dialogueTreatmentKey=`${room.id}:${visitor.phase}`;visitor._dialogueRoom=room;
      const isBakery=room.id==='bakery';
      const patientLines=isBakery?HOSPITAL_DIALOGUE.bakeryCustomer:(visitor.emergencyArrivalPatient?HOSPITAL_DIALOGUE.emergency:HOSPITAL_DIALOGUE.patientStart);
      sayHospital(visitor.model,hospitalPick(patientLines),isBakery?'bakery':'patient',room.floor,2800);
      const doctor=hospitalDoctorModel(room.id),lines=DOCTOR_DIALOGUE[room.id]||DOCTOR_DIALOGUE.roomA;
      // At the buffet the employee answers after the customer's order has
      // finished, so the exchange reads as a conversation rather than two
      // simultaneous cards. Medical call-and-response remains quicker.
      if(doctor)queueHospitalSpeech(isBakery?3100:850,doctor,hospitalPick(isBakery?HOSPITAL_DIALOGUE.bakeryWorker:lines),isBakery?'bakery':'doctor',room.floor);
      visitor._dialogueNextAt=now+10000+Math.random()*7000;
      continue;
    }
    if(phaseChanged&&!firstSeen&&visitor._dialogueRoom&&['leavingRoomFurniture','leavingPediatricChair','toNextRoomDoor','leaving'].includes(visitor.phase)){
      const previousRoom=visitor._dialogueRoom;visitor._dialogueRoom=null;visitor._dialogueTreatmentKey=null;
      const wasBakery=previousRoom.id==='bakery';
      // The buffet visit is short: its order and worker response are already
      // the complete exchange. Extra farewell lines caused four cards to flash
      // within a couple of seconds as the customer started leaving.
      if(wasBakery){visitor._dialogueNextAt=now+10000;continue;}
      sayHospital(visitor.model,hospitalPick(wasBakery?HOSPITAL_DIALOGUE.bakeryCustomerDone:HOSPITAL_DIALOGUE.patientDone),wasBakery?'bakery':'patient',visitor.floor||previousRoom.floor,2500);
      const doctor=hospitalDoctorModel(previousRoom.id);if(doctor)queueHospitalSpeech(700,doctor,hospitalPick(wasBakery?HOSPITAL_DIALOGUE.bakeryWorkerDone:HOSPITAL_DIALOGUE.doctorDone),wasBakery?'bakery':'doctor',previousRoom.floor);
      visitor._dialogueNextAt=now+10000;continue;
    }
    if(phaseChanged&&visitor.phase==='atReception'){
      sayHospital(visitor.model,hospitalPick(HOSPITAL_DIALOGUE.arrival),'patient',1,2600);
      if(receptionistState?.model)queueHospitalSpeech(750,receptionistState.model,hospitalPick(HOSPITAL_DIALOGUE.reception),'reception',1);
      visitor._dialogueNextAt=now+9000+Math.random()*5000;continue;
    }
    const waiting=visitor.phase==='waitingSeat'||visitor.phase==='therapistMainWaiting'||ROOM_DEFS.some(def=>visitor.phase===def.phases.waiting);
    if(waiting&&now>=visitor._dialogueNextAt){
      const bakeryWaiting=visitor.phase==='bakeryWaiting';
      if(Math.random()<.72)sayHospital(visitor.model,hospitalPick(bakeryWaiting?HOSPITAL_DIALOGUE.bakeryWaiting:HOSPITAL_DIALOGUE.waiting),bakeryWaiting?'bakery':'patient',visitor.floor||1,2600);
      visitor._dialogueNextAt=now+9000+Math.random()*9000;
    }
  }
}
function updateHospitalSpeechBubbles(){
  const now=performance.now(),W=innerWidth,H=innerHeight;
  for(const bubble of [...hospitalSpeechBubbles]){
    if(bubble.dead)continue;
    // Keep projecting the bubble while its exit animation runs. Marking it
    // dead here used to freeze it in screen space as soon as fading began.
    if(now>=bubble.expires&&!bubble.fading)finishHospitalSpeech(bubble);
    const target=bubble.target;
    const hiddenUnderPrivacyRoof=bubble.kind!=='urgent'&&bubble.floor===1&&elevatorFloor===1&&hospitalPrivacyOutside&&hospitalPrivacyRoofGroup?.visible;
    if(!target?.parent||bubble.floor!==elevatorFloor||target.visible===false||hiddenUnderPrivacyRoof){bubble.el.style.display='none';continue;}
    // Character roots are moved directly by the simulation. Reading their
    // live position avoids relying on a render-time world matrix, which made
    // a bubble appear to lag behind a walking patient for a frame or longer.
    target.updateWorldMatrix(true,true);
    const world=new THREE.Vector3();
    // Follow the animated head bone instead of the model's static bounding
    // box. Some skinned bounds keep the standing pose after the patient lies.
    if(target.userData.speechHeadBone===undefined){
      let head=null;
      target.traverse(object=>{
        if(head||!object.isBone)return;
        const name=(object.name||'').toLowerCase();
        if(name==='head'||name.endsWith('head')||name.includes('head_'))head=object;
      });
      target.userData.speechHeadBone=head||null;
    }
    const head=target.userData.speechHeadBone;
    if(head){head.updateWorldMatrix(true,false);head.getWorldPosition(world);world.y+=.28;}
    else{
      target.getWorldPosition(world);
      const bounds=new THREE.Box3().setFromObject(target,true);
      if(Number.isFinite(bounds.max.y))world.y=bounds.max.y+.16;
      else world.y+=bubble.height;
    }
    const dialogueDistance=Math.hypot(world.x-player.position.x,world.z-player.position.z);
    if(dialogueDistance>14){bubble.el.style.display='none';continue;}
    if(bubble.distanceLod){if(dialogueDistance<6.5)bubble.distanceLod=false;}
    else if(dialogueDistance>8)bubble.distanceLod=true;
    bubble.el.classList.toggle('distance-lod',!!bubble.distanceLod);
    const projected=world.project(camera),x=(projected.x*.5+.5)*W,y=(-projected.y*.5+.5)*H;
    const visible=projected.z<1&&x>-40&&x<W+40&&y>-30&&y<H+30;
    bubble.el.style.display=visible?'block':'none';if(!visible)continue;
    // Keep the bubble attached to its world target every frame. Throttling
    // distant projection made it visibly jump as the camera moved.
    const dialogueZoom=window.worldIndicatorLayoutZoom||1;
    bubble.el.style.left=`${x/dialogueZoom}px`;bubble.el.style.top=`${y/dialogueZoom}px`;
  }
}
let visitorSpawnTimer = 1.2;
let visitorSpawnPending = false;
// Only one patient stands at the registration desk.  Everybody else waits on
// the reception sofas and is called forward one by one.
const RECEPTION_VISITOR_SPOT = new THREE.Vector3(-0.55, 0, -3.15);
function isReceptionApproachClear() {
  return !visitors.some(visitor => visitor.admitted &&
    Math.hypot(visitor.model.position.x - RECEPTION_VISITOR_SPOT.x,
               visitor.model.position.z - RECEPTION_VISITOR_SPOT.z) < 1.05);
}
const visitorWaitingSeats = [
  // The V2 sofas have taller cushions. These anchors keep the pelvis on top
  // of the scaled cushions instead of sinking the patient into the model.
  // Screen-right straight sofa: move occupants 0.25 m to screen-left so
  // their legs clear the sofa's front rim. With this camera, that is +X.
  { approach: new THREE.Vector3(-4.55, 0, -4.55), seat: new THREE.Vector3(-5.15, 0.56, -4.55), ry: PI2 },
  { approach: new THREE.Vector3(-4.55, 0, -5.50), seat: new THREE.Vector3(-5.15, 0.56, -5.50), ry: PI2 },
  // Screen-left corner sofa: restored; its placement was already correct.
  { approach: new THREE.Vector3(4.60, 0, -5.75),  seat: new THREE.Vector3(5.15, 0.53, -5.75),  ry: -PI2 },
  { approach: new THREE.Vector3(4.60, 0, -6.75),  seat: new THREE.Vector3(5.15, 0.53, -6.75),  ry: -PI2 },
];

function playVisitorWalk(visitor) {
  if (visitor.runAction) {
    [visitor.idleAction, visitor.sitAction, visitor.lieAction].forEach(action => action && action.fadeOut(0.16));
    visitor.runAction.reset().fadeIn(0.16).play();
  }
}

function settleVisitorAtReception(visitor) {
  visitor.waiting = true;
  visitor.phase = 'atReception';
  visitor.path = [];
  visitor.pathIndex = 0;
  visitor.target.copy(visitor.model.position);
  visitor.stuckTime = 0;
  visitor.noProgressTime = 0;
  visitor.model.position.y = 0;
  visitor.model.rotation.y = 0;
  // Registration is a stationary state. Stop the walk clip immediately so a
  // queued patient never keeps stepping in place in front of the desk.
  if (visitor.runAction) visitor.runAction.stop();
  if (visitor.idleAction) visitor.idleAction.reset().fadeIn(0.16).play();
}

function sendNextVisitorToReception() {
  if (visitors.some(visitor => !visitor.admitted && ['leavingWaitingSeat', 'toReception', 'atReception'].includes(visitor.phase))) return;
  if (!isReceptionApproachClear()) return;
  const next = visitors.find(visitor => !visitor.admitted && visitor.phase === 'waitingSeat' && (visitor.seatReadyAt || 0) <= performance.now());
  if (!next) return;
  next.waiting = false;
  // First step out perpendicular to the sofa. Routing directly from the Sit
  // anchor made right-sofa patients clip the cushion and walk into the desk.
  next.phase = 'leavingWaitingSeat';
  next.model.position.y = 0;
  next.poseTransition = null;
  setVisitorExitLeg(next, next.seat.approach);
  playVisitorWalk(next);
}

function sendVisitorToReceptionAfterBakery(visitor) {
  visitor.preRegistrationBakery = false;
  visitor.admitted = false;
  visitor.waiting = false;
  visitor.inTreatment = false;
  visitor.route = [];
  visitor.routeIndex = 0;
  visitor.queueSlot = null;
  visitor.reservedRoomId = null;
  visitor.poseTransition = null;
  visitor.model.position.y = 0;

  const receptionBusy = visitors.some(other => other !== visitor && !other.admitted &&
    ['leavingWaitingSeat', 'toReception', 'atReception'].includes(other.phase));
  if (!receptionBusy && isReceptionApproachClear()) {
    visitor.phase = 'toReception';
    setVisitorTarget(visitor, RECEPTION_VISITOR_SPOT);
    playVisitorWalk(visitor);
    return;
  }

  const occupiedSeats = new Set(visitors
    .filter(other => other !== visitor && !other.admitted && ['toWaitingSeat', 'waitingSeat', 'leavingWaitingSeat'].includes(other.phase))
    .map(other => other.seat));
  const seat = visitorWaitingSeats.find(candidate => !occupiedSeats.has(candidate));
  if (seat) {
    visitor.seat = seat;
    visitor.phase = 'toWaitingSeat';
    setVisitorTarget(visitor, seat.approach);
  } else {
    // Capacity is normally guaranteed by the five-place buffet. Keep a safe
    // fallback at the desk if a seat was claimed during the same frame.
    visitor.phase = 'toReception';
    setVisitorTarget(visitor, RECEPTION_VISITOR_SPOT);
  }
  playVisitorWalk(visitor);
}

function setVisitorTarget(visitor, target) {
  if (visitor.floor === 2) {
    setUpstairsVisitorTarget(visitor, target);
    return;
  }
  const path = findDoctorPath(visitor.model.position, target, DOCTOR_R, 'visitor');
  // A* may move a target that lies inside furniture to the nearest walkable
  // cell.  Use that final cell too, otherwise NPCs try to cut through a sofa
  // after finishing their calculated route.
  visitor.path = path;
  visitor.target = (path.at(-1) || target).clone();
  visitor.pathIndex = 0;
  visitor.lastTargetDistance = null;
  visitor.noProgressTime = 0;
  visitor.routeLegTime = 0;
}

// Для коридора и холла точки подобраны вручную: между ними нет стен и мебели.
// Это стабильнее, чем каждый раз искать путь вокруг стойки регистрации.
function setVisitorExitLeg(visitor, target) {
  visitor.target = target.clone();
  visitor.path = [];
  visitor.pathIndex = 0;
  visitor.lastTargetDistance = null;
  visitor.noProgressTime = 0;
  visitor.routeLegTime = 0;
}

function completeZoneLevel(zone) {
  const purchasedLevel = zone.level;
  if (window.playSound) window.playSound('upgrade');
  if (zone.id === 'roomA') onRoomALevel(zone.level);
  if (zone.id === 'lab')   onLabLevel(zone.level);
  if (zone.id === 'procedure') onProcedureLevel(zone.level);
  if (zone.id === 'therapist') onTherapistLevel(zone.level);
  if (zone.id === 'bakery')        onBakeryLevel(zone.level);
  if (zone.id === 'dentist')       onDentistLevel(zone.level);
  if (zone.id === 'ophthalmology') onOphthalmologyLevel(zone.level);
  if (zone.id === 'emergency') onEmergencyArrivalLevel(zone.level);
  if (zone.id === 'elevator') onElevatorBuilt();
  if (zone.id === 'cardiology') onCardiologyLevel(zone.level);
  if (zone.id === 'xray') onXrayLevel(zone.level);
  if (zone.id === 'ultrasound') onUltrasoundLevel(zone.level);
  if (zone.id === 'ent') onEntLevel(zone.level);
  if (zone.id === 'surgeryBlock') onSurgeryBlockLevel(zone.level);
  if (zone.id === 'surgeryOne' || zone.id === 'surgeryTwo' || zone.id === 'surgeryThree') onSurgeryRoomLevel(zone.id, zone.level);
  if (zone.id === 'doctorRoomA')   { hospitalSave.hiredDoctors.roomA = true; spawnAutoDoctor('roomA'); }
  if (zone.id === 'doctorLab')     { hospitalSave.hiredDoctors.lab = true; spawnAutoDoctor('lab'); }
  if (zone.id === 'doctorProcedure') { hospitalSave.hiredDoctors.procedure = true; spawnAutoDoctor('procedure'); }
  if (zone.id === 'doctorTherapist') { hospitalSave.hiredDoctors.therapist = true; spawnAutoDoctor('therapist'); }
  if (zone.id === 'doctorBakery') { hospitalSave.hiredDoctors.bakery = true; spawnAutoDoctor('bakery'); }
  if (zone.id === 'doctorDentist') { hospitalSave.hiredDoctors.dentist = true; spawnAutoDoctor('dentist'); }
  if (zone.id === 'doctorOphthalmology') { hospitalSave.hiredDoctors.ophthalmology = true; spawnAutoDoctor('ophthalmology'); }
  if (zone.id === 'doctorCardiology') { hospitalSave.hiredDoctors.cardiology = true; spawnCardiologyDoctor(); }
  if (zone.id === 'doctorXray') { hospitalSave.hiredDoctors.xray = true; spawnXrayDoctor(); }
  if (zone.id === 'doctorUltrasound') { hospitalSave.hiredDoctors.ultrasound = true; spawnUltrasoundDoctor(); }
  if (zone.id === 'doctorEnt') { hospitalSave.hiredDoctors.ent = true; spawnEntDoctor(); }
  if (zone.id === 'doctorEmergencyTransport') { hospitalSave.hiredDoctors.emergencyTransport = true; spawnEmergencyOrderly(); }
  if (zone.id === 'receptionist')  { hospitalSave.hiredDoctors.receptionist = true; spawnReceptionist(); }
  zone.level++;
  if(isStaffZone(zone)||zone.id==='receptionist')window.trackHospitalEvent?.('staff_hired',{staff:zone.id,room:zone.prereq||'none',floor:elevatorFloor});
  else window.trackHospitalEvent?.(purchasedLevel===0?'room_built':'room_upgraded',{room:zone.id,level:zone.level,floor:elevatorFloor});
  if(zone.id==='elevator'&&purchasedLevel===0)window.trackHospitalEvent?.('second_floor_unlocked',{coins_remaining:Math.floor(playerCoins)});
  if(zone.id==='roomA'&&purchasedLevel===0)window.maybeShowDailyReward?.(true);
  completeTutorialBuildTask(zone, purchasedLevel);
  updateZoneMarkerPosition(zone);
  if (zone.level >= zone.costs.length) {
    zone.floor.visible = false;
    if (zone.pulseRing) zone.pulseRing.visible = false;
    zone.prog.visible  = false;
    zone.card.classList.remove('vis');
    zone.card.style.display = 'none';
  } else {
    zone.paid = 0;
    drawUpgradePricePad(zone.floor, zone.costs[zone.level]);
    updateZoneCardTitle(zone);
  }
  updateZoneCardCost(zone);
  if (!zone.id.startsWith('doctor') && zone.id !== 'receptionist') hospitalSave.roomLevels[zone.id] = zone.level;
  delete hospitalSave.upgradePaid[zone.id];
  saveGame();
  updateRoomSigns();
  if (typeof updateCardiologyRoomSign === 'function') updateCardiologyRoomSign();
  if (typeof updateXrayRoomSign === 'function') updateXrayRoomSign();
  if (typeof updateUltrasoundRoomSign === 'function') updateUltrasoundRoomSign();
  if (typeof updateEntRoomSign === 'function') updateEntRoomSign();
  if (typeof updateSurgeryBlockSign === 'function') updateSurgeryBlockSign();
  syncUpgradeZoneVisibility();
  window.syncHospitalCustomizationButton?.();
  syncCabinetDoors();
}

function onElevatorBuilt() {
  if (!elevatorProp) return;
  elevatorProp.visible = true;
  elevatorProp.position.set(1.0, 0, 16);
  brokenElevatorProp.visible = false;
  elevatorProp.rotation.y = 0;
  elevatorDoorLeft = elevatorProp.getObjectByName('DoorLeft');
  elevatorDoorRight = elevatorProp.getObjectByName('DoorRight');
}

function widenElevatorDoorLeaves(root) {
  if (!root) return;
  // Keep the animated leaf roots and their solid panels, removing decorative
  // windows, inserts and accents from every cloned lift as well.
  const backPanel=root.getObjectByName('CabinBackPanel')||root.getObjectByName('CabinBack');
  const plainDoorMaterial=backPanel?.material?.clone()||new THREE.MeshStandardMaterial({color:0x65777b,roughness:.82,metalness:.08});
  for(const side of ['Left','Right']){
    const leaf=root.getObjectByName('Door'+side);
    if(!leaf)continue;
    const panel=leaf.getObjectByName('DoorPanel'+side);
    if(!panel)continue;
    leaf.traverse(node=>{
      if(!node.isMesh)return;
      node.visible=node===panel;
      if(node===panel)node.material=plainDoorMaterial;
    });
  }
  root.traverse(node => {
    if (!node.isMesh && !node.isObject3D) return;
    if (/door|створ/i.test(node.name || '')) node.scale.x *= 1.24;
  });
}

function syncCabinetDoors() {
  const byRoom = [
    ['roomA', roomADoor], ['lab', labDoor], ['procedure', procDoor],
    ['therapist', therapistDoor],
    ['ophthalmology', ophthoDoor],
  ];
  for (const [room, door] of byRoom) if (door) door.visible = (hospitalSave.roomLevels[room] || 0) > 0;
}

// Declared before the routine table, which is built during map initialization.
const THERAPIST_DOCTOR_CHAIR_APPROACH = new THREE.Vector3(9.45, 0, -0.95);
const NEURO_DOCTOR_CHAIR_APPROACH = new THREE.Vector3(9.60, 0, 10.82);

function doctorHome(room) {
  // This runs during world construction, before the chair constants below are
  // initialized, so keep the initial spawn point literal here.
  if (room === 'roomA')  return new THREE.Vector3(9.45, 0, -0.95);
  if (room === 'lab')    return new THREE.Vector3(8.35, 0,  3.8);
  if (room === 'procedure') return new THREE.Vector3(9.6, 0, 10.1);
  if (room === 'therapist') return new THREE.Vector3(-5.95, 0, 4.0);
  if (room === 'bakery') return new THREE.Vector3(-10.05, 0, -5.75);
  if (room === 'dentist') return new THREE.Vector3(-6.85, 0, -1.45);
  if (room === 'ophthalmology') return new THREE.Vector3(-6.65, 0, 9.48);
  return new THREE.Vector3(0, 0, 0);
}

function playDoctorPose(doctor, pose) {
  if (doctor.pose === pose) return;
  doctor.pose = pose;
  const action = pose === 'Sit' ? doctor.sitAction : pose === 'Walk' ? doctor.walkAction : pose === 'CarryWalk' ? (doctor.carryWalkAction || doctor.walkAction) : pose === 'Carry' ? (doctor.carryAction || doctor.idleAction) : doctor.idleAction;
  if (!action) return;
  [doctor.idleAction, doctor.walkAction, doctor.sitAction, doctor.carryAction, doctor.carryWalkAction].forEach(a => {
    if (a && a !== action) a.fadeOut(0.16);
  });
  action.reset();
  action.setLoop(pose === 'Sit' ? THREE.LoopOnce : THREE.LoopRepeat, pose === 'Sit' ? 1 : Infinity);
  action.clampWhenFinished = pose === 'Sit';
  action.fadeIn(0.16).play();
}

function setAutoDoctorTask(room, target, pose = 'Idle', angle = null, approachTarget = null) {
  const doctor = autoDoctors[room];
  if (!doctor) return;
  const routeTarget = approachTarget || target;
  const changed = !doctor.goal || doctor.goal.distanceToSquared(target) > 0.0025 ||
    doctor.workPose !== pose ||
    (!!doctor.approachTarget !== !!approachTarget) ||
    (approachTarget && doctor.approachTarget.distanceToSquared(approachTarget) > 0.0025);
  if (changed) {
    doctor.sitTransition = null;
    doctor.goal = target.clone();
    doctor.approachTarget = approachTarget?.clone() || null;
    doctor.path = findDoctorPath(doctor.model.position, routeTarget, DOCTOR_R, 'doctor');
    doctor.pathIndex = 0;
  }
  doctor.target.copy(target);
  doctor.workPose = pose;
  doctor.targetAngle = angle;
}

const DOCTOR_IDLE_ROUTINES = {
  bakery: [
    { pos: new THREE.Vector3(-10.05, 0, -5.75), pose: 'Idle', angle: PI2, duration: 9 },
    { pos: new THREE.Vector3(-10.55, 0, -4.35), pose: 'Idle', angle: 0, duration: 5 },
    { pos: new THREE.Vector3(-10.55, 0, -0.20), pose: 'Idle', angle: Math.PI, duration: 6 },
    { pos: new THREE.Vector3(-10.05, 0, -4.35), pose: 'Idle', angle: -PI2, duration: 4 },
  ],
  roomA: [
    // Alternate the chair with short, obstacle-free laps through the lower
    // aisle of this room. Every destination is in the room, away from the
    // desk and couch, so the doctor has no reason to leave or walk in place.
    { pos: new THREE.Vector3(9.25, 0.32, -0.45), pose: 'Sit', angle: -PI2, duration: 13,
      approach: THERAPIST_DOCTOR_CHAIR_APPROACH },
    { pos: new THREE.Vector3(7.55, 0, -1.42), pose: 'Idle', angle: PI2, duration: 4 },
    { pos: new THREE.Vector3(5.35, 0, -1.25), pose: 'Idle', angle: PI2, duration: 4 },
    { pos: new THREE.Vector3(6.85, 0, -0.95), pose: 'Idle', angle: -PI2, duration: 3 },
  ],
  lab: [
    { pos: new THREE.Vector3(8.35, 0.32, 5.35), pose: 'Sit', angle: PI2, duration: 18 },
    { pos: new THREE.Vector3(7.15, 0, 4.15), pose: 'Idle', angle: Math.PI, duration: 4 },
    { pos: new THREE.Vector3(6.35, 0, 5.65), pose: 'Idle', angle: PI2, duration: 3 },
  ],
  procedure: [
    { pos: new THREE.Vector3(9.60, 0.32, 10.10), pose: 'Sit', angle: -PI2, duration: 16,
      approach: NEURO_DOCTOR_CHAIR_APPROACH },
    { pos: new THREE.Vector3(8.65, 0, 11.40), pose: 'Idle', angle: Math.PI, duration: 4 },
    { pos: new THREE.Vector3(6.75, 0, 11.15), pose: 'Idle', angle: -PI2, duration: 3 },
  ],
  therapist: [
    { pos: new THREE.Vector3(-5.95, 0.32, 4.00), pose: 'Sit', angle: PI2, duration: 15,
      approach: new THREE.Vector3(-5.95, 0, 4.82) },
    // These two idle points sit to the left of the desk. The previous first
    // point was inside the desk collider, leaving the surgeon walking into it.
    { pos: new THREE.Vector3(-6.30, 0, 4.85), pose: 'Idle', angle: 0, duration: 4 },
    { pos: new THREE.Vector3(-6.65, 0, 5.65), pose: 'Idle', angle: Math.PI, duration: 3 },
  ],
  ophthalmology: [
    { pos: new THREE.Vector3(-6.65, 0.32, 9.48), pose: 'Sit', angle: 0, duration: 15,
      approach: new THREE.Vector3(-6.65, 0, 8.85) },
    { pos: new THREE.Vector3(-5.52, 0, 12.34), pose: 'Idle', angle: PI2, duration: 5 },
    { pos: new THREE.Vector3(-7.35, 0, 11.45), pose: 'Idle', angle: 0, duration: 4 },
  ],
  dentist: [
    { pos: new THREE.Vector3(-6.15, 0.32, -0.82), pose: 'Sit', angle: 0, duration: 16,
      approach: new THREE.Vector3(-6.15, 0, -1.42) },
    // A short, calm loop around the stool while there is no patient.
    { pos: new THREE.Vector3(-6.85, 0, -1.45), pose: 'Idle', angle: 0, duration: 3 },
    { pos: new THREE.Vector3(-5.25, 0, -1.45), pose: 'Idle', angle: 0, duration: 3 },
  ],
};

const DOCTOR_IDLE_BOUNDS = {
  roomA: { minX: 4.55, maxX: 9.60, minZ: -1.60, maxZ: 1.35 },
  lab: { minX: 4.55, maxX: 9.35, minZ: 2.70, maxZ: 7.35 },
  procedure: { minX: 4.55, maxX: 9.35, minZ: 8.70, maxZ: 13.35 },
  therapist: { minX: -7.30, maxX: -2.70, minZ: 2.70, maxZ: 7.30 },
  dentist: { minX: -7.30, maxX: -2.70, minZ: -1.30, maxZ: 1.35 },
  ophthalmology: { minX: -7.30, maxX: -2.70, minZ: 8.70, maxZ: 13.35 },
};
function keepDoctorIdleTargetInsideRoom(room, target) {
  const bounds = DOCTOR_IDLE_BOUNDS[room];
  if (!bounds) return target.clone();
  const safe = target.clone();
  safe.x = THREE.MathUtils.clamp(safe.x, bounds.minX, bounds.maxX);
  safe.z = THREE.MathUtils.clamp(safe.z, bounds.minZ, bounds.maxZ);
  return safe;
}
function runDoctorIdleRoutine(room, dt) {
  const doctor = autoDoctors[room];
  if (!doctor) return;
  // A seated player owns the chair. The doctor waits beside it and never
  // teleports or sits on top of the player during an idle cycle.
  const playerOwnsThisChair = (room === 'roomA' && playerSeat?.id === 'therapist') ||
                              (room === 'lab' && playerSeat?.id === 'lab') ||
                              (room === 'procedure' && playerSeat?.id === 'neurology') ||
                              (room === 'therapist' && playerSeat?.id === 'surgery') ||
                              (room === 'dentist' && playerSeat?.id === 'dentist') ||
                              (room === 'ophthalmology' && playerSeat?.id === 'ophthalmology');
  if (playerOwnsThisChair || doctor.yieldSeatForPlayer) {
    const waitSpots = {
      roomA: new THREE.Vector3(7.65, 0, -1.45),
      lab: new THREE.Vector3(7.35, 0, 4.55),
      procedure: new THREE.Vector3(8.65, 0, 11.40),
      therapist: new THREE.Vector3(-4.55, 0, 5.25),
      dentist: new THREE.Vector3(-6.85, 0, -1.45),
      ophthalmology: new THREE.Vector3(-7.45, 0, 12.15),
    };
    const waitSpot = waitSpots[room];
    setAutoDoctorTask(room, waitSpot, 'Idle', -PI2);
    if (!playerOwnsThisChair && doctor.model.position.distanceTo(waitSpot) < 0.15) doctor.yieldSeatForPlayer = false;
    return;
  }
  const routine = DOCTOR_IDLE_ROUTINES[room];
  if (!routine?.length) {
    setAutoDoctorTask(room, doctorHome(room), 'Idle', doctor.targetAngle);
    return;
  }
  if (doctor.routineIndex === undefined) {
    doctor.routineIndex = 0;
    doctor.routineTimer = routine[0].duration;
  }
  // Count an idle activity only after the doctor has actually reached it.
  // Previously the walking time consumed the whole sitting interval, so the
  // dentist could sit and immediately receive the next standing task.
  if (autoDoctorReachedTask(room)) doctor.routineTimer -= dt;
  if (doctor.routineTimer <= 0) {
    doctor.routineIndex = (doctor.routineIndex + 1) % routine.length;
    doctor.routineTimer = routine[doctor.routineIndex].duration;
  }
  const activity = routine[doctor.routineIndex];
  const safePos = keepDoctorIdleTargetInsideRoom(room, activity.pos);
  const safeApproach = activity.approach ? keepDoctorIdleTargetInsideRoom(room, activity.approach) : null;
  setAutoDoctorTask(room, safePos, activity.pose, activity.angle, safeApproach);
}

// Treatment gestures are layered over the existing idle/seated clips, only
// after navigation has finished. Restore them before the next mixer update.
const doctorGestureModels=new Set();
function restoreDoctorGestures(){
  for(const model of doctorGestureModels){
    for(const entry of model.userData.treatmentGestureBase||[])entry.bone.quaternion.copy(entry.q);
    model.userData.treatmentGestureBase=[];
  }
}
function updateDoctorTreatmentGestures(dt){
  const upper={cardiology:upstairsCardiologyDoctor,xray:upstairsXrayDoctor,ultrasound:upstairsUltrasoundDoctor,ent:upstairsEntDoctor};
  for(const id of ['roomA','lab','procedure','therapist','dentist','ophthalmology','cardiology','xray','ultrasound','ent']){
    const state=autoDoctors[id],model=state?.model||upper[id];if(!model)continue;
    const def=ROOM_DEFS.find(d=>d.id===id);
    const patient=visitors.find(v=>v.inTreatment&&(id==='roomA'?['onCouch','atTable'].includes(v.phase):v.phase===def?.phases.active));
    const upperState=model.userData.upstairsDoctor;
    const ready=state?autoDoctorReachedTask(id):!!upperState?.ready;
    const seated=(state?.pose||upperState?.pose)==='Sit';
    const talking=patient&&(id==='roomA'?patient.phase==='atTable':patient.secondStageRoomId===id)&&seated;
    const data=model.userData;
    data.gestureWeight=THREE.MathUtils.lerp(data.gestureWeight||0,patient&&ready?1:0,1-Math.exp(-8*dt));
    if(data.gestureWeight<.002)continue;
    doctorGestureModels.add(model);data.treatmentGestureBase=[];
    data.gestureTime=(data.gestureTime||0)+dt;
    const t=data.gestureTime,w=data.gestureWeight;
    const bend=(name,x,y=0,z=0)=>{
      const bone=model.getObjectByName(name)||model.getObjectByName(name.replace('.',''));
      if(!bone)return;
      data.treatmentGestureBase.push({bone,q:bone.quaternion.clone()});
      bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x*w,y*w,z*w)));
    };
    const beat=Math.sin(t*(talking?2.4:3.3));
    bend('head',.035+Math.sin(t*2.1)*.035,Math.sin(t*.8)*.045);
    if(talking){
      // One open-handed explanatory gesture, the other hand stays quiet.
      bend('upper_arm.R',-.16,0,-.10);bend('forearm.R',-.25+beat*.11,0,.06);
      bend('hand.R',Math.sin(t*3)*.045,0,.035);
      bend('forearm.L',-.08+Math.sin(t*1.8)*.025);
    }else{
      const precise=['lab','dentist','ophthalmology','ultrasound','ent'].includes(id);
      const machine=id==='xray'||id==='cardiology';
      bend('upper_arm.R',precise?-.25:-.17,0,-.10);
      bend('forearm.R',-.36+beat*(precise?.035:.09),0,.08);
      bend('hand.R',Math.sin(t*(id==='lab'?5:3.5))*(precise?.045:.025));
      if(!machine){bend('upper_arm.L',-.15,0,.10);bend('forearm.L',-.22-Math.sin(t*2.6)*.025,0,-.06);}
      if(id==='procedure')bend('hand.R',Math.max(0,Math.sin(t*5))*.08);
    }
  }
}

function restoreWaitingPatientGesture(visitor){
  for(const entry of visitor.waitGestureBase||[])entry.bone.quaternion.copy(entry.q);
  visitor.waitGestureBase=[];
}
function updateWaitingPatientGesture(visitor,dt){
  const waiting=visitor.phase==='waitingSeat'||visitor.phase==='therapistMainWaiting'||ROOM_DEFS.some(d=>visitor.phase===d.phases.waiting);
  if(!waiting||visitor.poseTransition){visitor.waitGesture=null;visitor.waitGestureDelay=2+Math.random()*5;return;}
  visitor.waitGestureDelay??=1+Math.random()*7;
  if(!visitor.waitGesture){
    visitor.waitGestureDelay-=dt;if(visitor.waitGestureDelay>0)return;
    visitor.waitGesture={kind:Math.floor(Math.random()*4),time:0,duration:2.4+Math.random()*1.5,side:Math.random()<.5?'L':'R'};
  }
  const g=visitor.waitGesture;g.time+=dt;
  const p=Math.min(1,g.time/g.duration),weight=Math.sin(Math.PI*p)**2;
  const model=visitor.model;
  const bend=(name,x,y=0,z=0)=>{
    const bone=model.getObjectByName(name)||model.getObjectByName(name.replace('.',''));if(!bone)return;
    visitor.waitGestureBase.push({bone,q:bone.quaternion.clone()});
    bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x*weight,y*weight,z*weight)));
  };
  const sign=g.side==='L'?1:-1;
  if(g.kind===0){
    // A slow glance to one side, then back to the queue.
    bend('head',.025,sign*.48,sign*.04);
  }else if(g.kind===1||g.kind===2){
    // Move the hand to a head-relative target, independent of mirrored rig axes.
    const arm=model.getObjectByName('upper_arm.'+g.side)||model.getObjectByName('upper_arm'+g.side);
    const fore=model.getObjectByName('forearm.'+g.side)||model.getObjectByName('forearm'+g.side);
    const hand=model.getObjectByName('hand.'+g.side)||model.getObjectByName('hand'+g.side);
    const head=model.getObjectByName('head');
    if(arm&&fore&&hand&&head){
      model.updateWorldMatrix(true,true);
      const target=head.getWorldPosition(new THREE.Vector3());
      const localOffset=new THREE.Vector3(g.kind===1?sign*.12:0,g.kind===1?.16:.015,.13);
      localOffset.applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()));target.add(localOffset);
      target.y+=Math.sin(g.time*7)*.012;
      const originals=[arm,fore,hand].map(bone=>({bone,q:bone.quaternion.clone()}));
      visitor.waitGestureBase.push(...originals);
      for(let pass=0;pass<4;pass++)for(const joint of [fore,arm]){
        model.updateWorldMatrix(true,true);
        const origin=joint.getWorldPosition(new THREE.Vector3());
        const direction=hand.getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
        const delta=new THREE.Quaternion().setFromUnitVectors(direction,target.clone().sub(origin).normalize());
        const parent=joint.parent.getWorldQuaternion(new THREE.Quaternion());
        joint.quaternion.premultiply(parent.clone().invert().multiply(delta).multiply(parent));
      }
      for(const entry of originals)entry.bone.quaternion.copy(entry.q.clone().slerp(entry.bone.quaternion,weight));
    }
    bend('head',.045,sign*.06);
  }else{
    bend('forearm.'+g.side,-.12,0,sign*.04);
    bend('hand.'+g.side,Math.sin(g.time*4)*.12,.05);
    bend('head',.08);
  }
  if(p>=1){visitor.waitGesture=null;visitor.waitGestureDelay=4+Math.random()*9;}
}

function updateAutoDoctors(dt) {
  for (const doctor of Object.values(autoDoctors)) {
    if (doctor.sitTransition) {
      const transition = doctor.sitTransition;
      transition.elapsed += dt;
      const p = Math.min(1, transition.elapsed / transition.duration);
      const ease = p * p * (3 - 2 * p);
      doctor.model.position.lerpVectors(transition.fromPosition, transition.toPosition, ease);
      doctor.model.position.y = THREE.MathUtils.lerp(transition.fromY, transition.toY, ease);
      if (p >= 1) doctor.sitTransition = null;
      doctor.mixer.update(dt);
      continue;
    }
    // Once seated at the requested chair, stay there. The approach point is
    // only a navigation endpoint; it must never pull a seated doctor back off
    // the stool on the following frame.
    if (doctor.workPose === 'Sit' && doctor.pose === 'Sit' &&
        doctor.model.position.distanceTo(doctor.target) < 0.14) {
      if (doctor.targetAngle !== null) doctor.model.rotation.y = doctor.targetAngle;
      doctor.mixer.update(dt);
      continue;
    }
    // For chairs, navigation ends at the free floor in front of the seat.
    // The final short movement is performed by the seating transition itself.
    const movementTarget = doctor.approachTarget || doctor.target;
    const waypoint = doctor.path && doctor.pathIndex < doctor.path.length ? doctor.path[doctor.pathIndex] : movementTarget;
    const offset = waypoint.clone().sub(doctor.model.position);
    offset.y = 0;
    const distance = offset.length();
    if (distance > 0.045) {
      offset.normalize();
      const next = doctor.model.position.clone().addScaledVector(offset, Math.min(distance, 1.45 * dt));
      const before = doctor.model.position.clone();
      const [safeX, safeZ] = resolveCollisions(next.x, next.z, DOCTOR_R, 'doctor');
      doctor.model.position.set(safeX, doctor.model.position.y, safeZ);
      // Ease the character root down while standing up from a chair. Resetting
      // Y in setAutoDoctorTask made the neurologist visibly snap off the seat
      // on the first frame of an examination.
      if (doctor.workPose !== 'Sit') {
        doctor.model.position.y = THREE.MathUtils.lerp(doctor.model.position.y, doctor.target.y, 1 - Math.exp(-10 * dt));
      }
      const actualMove = Math.hypot(safeX - before.x, safeZ - before.z);
      doctor.blockedTimer = actualMove < 0.002 ? (doctor.blockedTimer || 0) + dt : 0;
      // A blocked chair approach must never leave an NPC playing Walk against
      // furniture. Start Sit now and ease from the clear aisle onto the seat.
      if (doctor.workPose === 'Sit' && doctor.blockedTimer > 0.65) {
        doctor.sitTransition = {
          elapsed: 0, duration: 0.38,
          fromPosition: doctor.model.position.clone(), toPosition: doctor.target.clone(),
          fromY: doctor.model.position.y, toY: doctor.target.y,
        };
        doctor.blockedTimer = 0;
        if (doctor.targetAngle !== null) doctor.model.rotation.y = doctor.targetAngle;
        playDoctorPose(doctor, 'Sit');
        doctor.mixer.update(dt);
        continue;
      }
      const facing = Math.atan2(offset.x, offset.z);
      doctor.model.rotation.y += Math.atan2(Math.sin(facing - doctor.model.rotation.y), Math.cos(facing - doctor.model.rotation.y)) * (1 - Math.exp(-12 * dt));
      playDoctorPose(doctor, doctor.workPose === 'Carry' ? 'CarryWalk' : 'Walk');
    } else {
      if (doctor.path && doctor.pathIndex < doctor.path.length) {
        doctor.pathIndex++;
      } else {
        if (doctor.workPose === 'Sit' && doctor.pose !== 'Sit') {
          // Start Sit at the free side of the chair, then settle smoothly onto
          // the cushion. This avoids both a long teleport and walk-in-place.
          doctor.sitTransition = {
            elapsed: 0, duration: 0.38,
            fromPosition: doctor.model.position.clone(), toPosition: doctor.target.clone(),
            fromY: doctor.model.position.y, toY: doctor.target.y,
          };
          if (doctor.targetAngle !== null) doctor.model.rotation.y = doctor.targetAngle;
          playDoctorPose(doctor, 'Sit');
        } else {
          doctor.model.position.copy(doctor.target);
          if (doctor.targetAngle !== null) doctor.model.rotation.y = doctor.targetAngle;
          playDoctorPose(doctor, doctor.workPose);
        }
      }
    }
    doctor.mixer.update(dt);
  }
  if (receptionistState) {
    const s=receptionistState;
    for(const item of s.typingBones||[])item.bone.quaternion.copy(item.base);
    s.mixer.update(dt);
    s.typingBones=[];
    s.typingBlend+=(Number(!!s.typing)-s.typingBlend)*(1-Math.exp(-10*dt));
    s.typingTime+=dt;
    for(const side of ['L','R']){
      const phase=s.typingTime*13+(side==='L'?0:Math.PI);
      const arm=s.model.getObjectByName('upper_arm'+side)||s.model.getObjectByName('upper_arm.'+side);
      const fore=s.model.getObjectByName('forearm'+side)||s.model.getObjectByName('forearm.'+side);
      const hand=s.model.getObjectByName('hand'+side)||s.model.getObjectByName('hand.'+side);
      for(const bone of [arm,fore,hand])if(bone)s.typingBones.push({bone,base:bone.quaternion.clone()});
      if(arm&&fore&&hand&&s.typingBlend>.001){
        // Solve each arm toward its own half of the keyboard. World-space
        // targets avoid mirrored bone axes folding both arms across the chest.
        s.model.updateWorldMatrix(true,true);
        const shoulder=arm.getWorldPosition(new THREE.Vector3());
        const goal=new THREE.Vector3(-.3+(shoulder.x<-.3?-.14:.14),1.10+Math.max(0,Math.sin(phase))*.035,-2.38);
        for(let pass=0;pass<5;pass++)for(const joint of [fore,arm]){
          s.model.updateWorldMatrix(true,true);
          const origin=joint.getWorldPosition(new THREE.Vector3());
          const end=hand.getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
          const desired=goal.clone().sub(origin).normalize();
          const delta=new THREE.Quaternion().setFromUnitVectors(end,desired);
          const parentQ=joint.parent.getWorldQuaternion(new THREE.Quaternion());
          joint.quaternion.premultiply(parentQ.clone().invert().multiply(delta).multiply(parentQ));
        }
        for(const bone of [arm,fore,hand]){
          const base=s.typingBones.find(item=>item.bone===bone).base;
          bone.quaternion.copy(base.clone().slerp(bone.quaternion,s.typingBlend));
        }
      }
    }
  }
}

function spawnAutoDoctor(room) {
  if (scene.getObjectByName(`AutoDoctor_${room}`)) return;
  const path = room === 'bakery'
    ? 'Models/staff/BakeryWorkerNPC.glb?v=4'
    : room === 'roomA'
    ? 'Models/staff/PediatricianNPC.glb?v=2'
    : room === 'procedure'
      ? 'Models/staff/ProcedureNurseNPC.glb?v=2'
      : 'Models/staff/LabTechnicianNPC.glb?v=2';
  loader.load(path, gltf => {
    const doctor = gltf.scene;
    // This source GLB contains a Blender helper cube.  It is not part of the
    // character, so hide it before the model is placed in the scene.
    doctor.traverse(node => { if (node.isMesh && /(^Cube$|_Cube$)/.test(node.name)) node.visible = false; });
    doctor.name = `AutoDoctor_${room}`;
    doctor.scale.setScalar(0.48);
    const home = doctorHome(room);
    doctor.position.copy(home);
    doctor.rotation.y = room === 'bakery' ? PI2 : room === 'roomA' ? -PI2 : Math.PI;
    scene.add(doctor);
    const mixer = new THREE.AnimationMixer(doctor);
    const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle');
    // BakeryWorker has the same bone names as the medical staff but only
    // exports a Run action. Its Walk comes from the standard staff clip below.
    const walkClip = room === 'bakery' ? null : (THREE.AnimationClip.findByName(gltf.animations, 'Walk') || THREE.AnimationClip.findByName(gltf.animations, 'Run'));
    const sitClip = THREE.AnimationClip.findByName(gltf.animations, 'Sit');
    const carryClip = THREE.AnimationClip.findByName(gltf.animations, 'Carry');
    const carryWalkClip = THREE.AnimationClip.findByName(gltf.animations, 'CarryWalk');
    // Medical NPCs share the player's skeleton. Use the same calm Idle clip
    // everywhere so a doctor never falls back to a model-specific pose.
    // The buffet worker has a different armature and keeps its own Idle.
    const preferredIdleClip = room !== 'bakery' && playerIdleClip
      ? playerIdleClip
      : (idleClip || playerIdleClip);
    const state = {
      room, model: doctor, mixer, target: home.clone(), targetAngle: doctor.rotation.y,
      goal: home.clone(), path: [], pathIndex: 0,
      // Every doctor uses the same relaxed standing Idle as the player.
      // The buffet worker has a custom armature. Reusing the player's clip on
      // it causes incompatible bone tracks and the visible twitching. Use the
      // worker's own exported Idle clip; only legacy medical staff fall back
      // to the player idle when their GLB has no idle action.
      idleAction: preferredIdleClip ? mixer.clipAction(preferredIdleClip) : null,
      walkAction: walkClip && mixer.clipAction(walkClip),
      sitAction: sitClip && mixer.clipAction(sitClip), pose: null, workPose: 'Idle',
      carryAction: room === 'bakery' && carryClip ? mixer.clipAction(carryClip) : null,
      carryWalkAction: room === 'bakery' && carryWalkClip ? mixer.clipAction(carryWalkClip) : null,
    };
    autoDoctors[room] = state;
    playDoctorPose(state, 'Idle');
    if (room === 'bakery') loader.load('Models/staff/LabTechnicianNPC.glb?v=2', staff => {
      const sharedWalk = THREE.AnimationClip.findByName(staff.animations, 'Walk');
      if (!sharedWalk || autoDoctors.bakery !== state) return;
      state.walkAction = mixer.clipAction(sharedWalk);
      if (state.pose === 'Walk') { state.pose = null; playDoctorPose(state, 'Walk'); }
    });
  }, undefined, err => console.error('Auto doctor failed to load', err));
}

function spawnEmergencyOrderly() {
  if (emergencyOrderly?.model) return;
  loader.load('Models/staff/LabTechnicianNPC.glb?v=2', gltf => {
    if (emergencyOrderly?.model) return;
    const model=gltf.scene;model.name='EmergencyOrderly';model.scale.setScalar(.48);
    model.traverse(node=>{if(node.isMesh&&/(^Cube$|_Cube$|^Studio_floor$)/.test(node.name))node.visible=false;});
    model.position.set(15.15,0,-5.9);model.rotation.y=PI2;scene.add(model);
    const mixer=new THREE.AnimationMixer(model),clip=name=>THREE.AnimationClip.findByName(gltf.animations,name);
    emergencyOrderly={model,mixer,idleAction:mixer.clipAction(playerIdleClip||clip('Idle')),walkAction:clip('Walk')?mixer.clipAction(clip('Walk')):null,
      state:'idle',floor:1,path:[],pathIndex:0,wait:0,heading:PI2,returning:false};
    emergencyOrderly.idleAction?.play();
  },undefined,error=>console.error('Emergency orderly failed to load',error));
}

function setEmergencyOrderlyPose(walking){
  const state=emergencyOrderly;if(!state)return;
  const carrying=emergencyStretcherCarrier==='orderly';
  if(carrying&&playerCarryClip&&!state.carryAction)state.carryAction=state.mixer.clipAction(playerCarryClip);
  if(carrying&&playerCarryWalkClip&&!state.carryWalkAction)state.carryWalkAction=state.mixer.clipAction(playerCarryWalkClip);
  const pose=carrying?(walking?'CarryWalk':'Carry'):(walking?'Walk':'Idle');
  if(state.pose===pose)return;state.pose=pose;
  const next=pose==='CarryWalk'?(state.carryWalkAction||state.walkAction):pose==='Carry'?(state.carryAction||state.idleAction):pose==='Walk'?state.walkAction:state.idleAction;
  [state.idleAction,state.walkAction,state.carryAction,state.carryWalkAction].forEach(action=>{if(action&&action!==next)action.fadeOut(.16);});
  next?.reset().fadeIn(.16).play();
}
function setEmergencyOrderlyPath(points){
  emergencyOrderly.path=points.map(point=>point.clone());emergencyOrderly.pathIndex=0;
}
function moveEmergencyOrderly(dt){
  const state=emergencyOrderly,target=state.path[state.pathIndex];
  if(!target){setEmergencyOrderlyPose(false);return true;}
  const dx=target.x-state.model.position.x,dz=target.z-state.model.position.z,dist=Math.hypot(dx,dz);
  if(dist>.07){const step=Math.min(1.55*dt,dist),angle=Math.atan2(dx,dz);state.heading+=Math.atan2(Math.sin(angle-state.heading),Math.cos(angle-state.heading))*(1-Math.exp(-7*dt));state.model.rotation.y=state.heading;state.model.position.x+=dx/dist*step;state.model.position.z+=dz/dist*step;setEmergencyOrderlyPose(true);
    if(emergencyStretcherCarrier==='orderly'){const fx=Math.sin(state.heading),fz=Math.cos(state.heading);emergencyStretcher.position.set(state.model.position.x+fx*1.72,0,state.model.position.z+fz*1.72);emergencyStretcher.rotation.y=state.heading;}
    return false;
  }
  state.model.position.x=target.x;state.model.position.z=target.z;state.pathIndex++;return state.pathIndex>=state.path.length;
}
function emergencyOrderlyRouteToRoom(room, finalLeg=false){
  const destination=finalLeg?room.park:(room.wait||room.park);
  if(room.floor===1){
    const path=findDoctorPath(emergencyOrderly.model.position,destination,DOCTOR_R,'doctor');
    return path.length?path:[destination.clone()];
  }
  if(finalLeg)return [destination.clone()];
  const path=typeof findUpstairsPath==='function'?findUpstairsPath(emergencyOrderly.model.position,destination,.34):[];
  return path.length?path:[destination.clone()];
}
function emergencyOrderlyReturnPath(roomId=emergencyDeliveryRoomId){
  const state=emergencyOrderly,room=EMERGENCY_DELIVERY_ROOMS[roomId];
  if(!state||!room)return [];
  if(state.floor===1){
    // Start navigation from the room's clear doorway waypoint. Asking the
    // pathfinder to begin under the parked stretcher/furniture returns no
    // route and used to fall back to a straight line through the wall.
    const home=new THREE.Vector3(15.15,0,-5.9),path=findDoctorPath(room.wait,home,DOCTOR_R,'doctor');
    return [room.wait.clone(),...(path.length?path:[new THREE.Vector3(1,0,room.wait.z),new THREE.Vector3(1,0,-2.7),new THREE.Vector3(10,0,-2.7),new THREE.Vector3(10,0,-5.9),home])];
  }
  const liftStaging=new THREE.Vector3(13,0,1.35);
  const path=typeof findUpstairsPath==='function'?findUpstairsPath(state.model.position,liftStaging,.34):[];
  return path.length?path:[liftStaging];
}
function updateEmergencyOrderly(dt){
  const state=emergencyOrderly;if(!state)return;state.mixer.update(dt);
  if(state.state==='idle'){
    setEmergencyOrderlyPose(false);state.wait+=dt;
    const ready=!!emergencyDeliveryRoomId&&emergencyStretcher?.visible&&!emergencyStretcherCarried&&!emergencyDeliveryComplete&&!emergencyDeliveryAnimating&&emergencyAmbulanceState==='parked';
    if(ready&&emergencyPickupTimer<=0&&state.wait>1.4){state.state='toPickup';setEmergencyOrderlyPath([new THREE.Vector3(16.05,0,-5)]);}
    return;
  }
  if(state.state==='toPickup'&&emergencyStretcherCarried){state.state='returnHome';setEmergencyOrderlyPath([new THREE.Vector3(15.15,0,-5.9)]);return;}
  if(state.state==='toPickup'&&moveEmergencyOrderly(dt)){
    if(!emergencyDeliveryRoomId&&!chooseEmergencyDeliveryRoom()){state.state='returnHome';setEmergencyOrderlyPath([new THREE.Vector3(15.15,0,-5.9)]);return;}
    emergencyStretcherCarried=true;emergencyStretcherCarrier='orderly';emergencyPickupTimer=0;startEmergencyAmbulanceTrip();
    emergencyPickupDialogue(state.model,emergencyDeliveryRoomId,state.floor);
    const room=EMERGENCY_DELIVERY_ROOMS[emergencyDeliveryRoomId];
    if(room.floor===2){state.state='toLift';setEmergencyOrderlyPath([new THREE.Vector3(13,0,3.55)]);}
    else{state.state='toRoom';setEmergencyOrderlyPath(emergencyOrderlyRouteToRoom(room));}
  }else if(state.state==='toLift'&&moveEmergencyOrderly(dt)){
    makeUpstairsScene();upstairsScene.add(state.model);upstairsScene.add(emergencyStretcher);state.floor=2;
    // Place the orderly just beyond the open door threshold. The cabin's
    // closed-door collider is intended for the player and otherwise traps an
    // autonomous orderly inside before navigation can begin.
    state.model.position.set(13,0,1.35);state.heading=Math.PI;
    state.state='toRoom';setEmergencyOrderlyPath(emergencyOrderlyRouteToRoom(EMERGENCY_DELIVERY_ROOMS[emergencyDeliveryRoomId]));
  }else if(state.state==='toRoom'&&moveEmergencyOrderly(dt)){
    state.state='waitingRoom';state.wait=0;setEmergencyOrderlyPose(false);
  }else if(state.state==='waitingRoom'){
    setEmergencyOrderlyPose(false);
    if(emergencyTreatmentStationFree(emergencyDeliveryRoomId)){
      state.state='enteringRoom';setEmergencyOrderlyPath(emergencyOrderlyRouteToRoom(EMERGENCY_DELIVERY_ROOMS[emergencyDeliveryRoomId],true));
    }
  }else if(state.state==='enteringRoom'&&moveEmergencyOrderly(dt)){
    if(!emergencyTreatmentStationFree(emergencyDeliveryRoomId)){
      state.state='toRoom';setEmergencyOrderlyPath([EMERGENCY_DELIVERY_ROOMS[emergencyDeliveryRoomId].wait.clone()]);
    }else{state.state='delivering';state.wait=0;setEmergencyOrderlyPose(false);}
  }else if(state.state==='delivering'){
    state.wait+=dt;if(state.wait>=1.2){beginEmergencyDelivery();state.state=state.floor===2?'returnLift':'returnHome';
      setEmergencyOrderlyPath(emergencyOrderlyReturnPath());}
  }else if(state.state==='returnLift'&&moveEmergencyOrderly(dt)){
    scene.add(state.model);state.floor=1;state.model.position.set(13,0,3.8);state.state='returnHome';setEmergencyOrderlyPath([new THREE.Vector3(15.15,0,-5.9)]);
  }else if(state.state==='returnHome'&&moveEmergencyOrderly(dt)){state.state='idle';state.wait=0;}
}

function spawnReceptionist() {
  if (receptionistState) return;
  loader.load('Models/reception/ReceptionistMadam.glb?v=1', gltf => {
    const model = gltf.scene;
    // A leftover Blender helper cube was exported with the receptionist asset.
    // Keep the hierarchy intact for the animation; only hide the helper mesh.
    for (const helperName of ['Cube', 'ProcedureNurse_Cube']) {
      const helperCube = model.getObjectByName(helperName);
      if (helperCube) helperCube.visible = false;
    }
    normalizeVisitorScale(model);
    // За рабочей поверхностью стойки: не внутри её геометрии.
    model.position.set(-0.3, 0, -1.86);
    model.rotation.y = Math.PI;
    scene.add(model);
    const mixer = new THREE.AnimationMixer(model);
    const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle');
    const idleAction = idleClip && mixer.clipAction(idleClip);
    receptionistState = { model, mixer, idleAction, typing:false, typingBlend:0, typingTime:0 };
    // Регистратор стоит за стойкой и не участвует в рутине врачей.
    if (idleAction) idleAction.reset().play();
  }, undefined, err => console.error('ReceptionistNPC failed', err));
}

function onRoomALevel(level) {
  upgradeRoomContext = 'roomA';
  if (level === 0) {
    // ПОСТРОЙКА: показываем стены, пол и базовую мебель
    revealCorridorSeg0();
    if (roomADoor) roomADoor.visible = true;
    if (roomADoorFill) roomADoorFill.visible = false;
    if (roomAFrontPlaceholder) roomAFrontPlaceholder.visible = false;
    if (window.playSound) window.playSound('door');
    roomAWalls.forEach(w => { w.visible = true; });
    if (roomAFloorMesh) roomAFloorMesh.visible = true;
    revealUpgradeProps(roomABaseFurniture, new THREE.Vector3(7, 0.35, 0.5));
  } else if (level === 1) {
    if (roomABaseCouch) roomABaseCouch.visible = false;
    const props = [
    placeProp(pediatricCouch2Tpl, 6.45, 1.0, 0),
      placeProp(pediatricRugTpl,    6.6, 0.1,  0),
      placeProp(pediatricPlantTpl,  4.9, 1.35, 0),
      placeProp(pediatricTvTpl,     8.8, 1.78, Math.PI, 1.65),
    ];
    pediatricUpgradeCouch = props[0];
    revealUpgradeProps(props, new THREE.Vector3(7, 0.35, 0.5));
  } else if (level === 2) {
    if (pediatricUpgradeCouch) pediatricUpgradeCouch.visible = false;
    const props = [
    placeProp(pediatricCouch3Tpl, 6.45, 1.0, 0),
      placeProp(pediatricDeskTpl,   8.70, -0.45, PI2),
    ];
    pediatricUpgradeCouch = props[0];
    revealUpgradeProps(props, new THREE.Vector3(7.5, 0.35, 0.5));
  } else if (level === 3) {
    if (pediatricUpgradeCouch) pediatricUpgradeCouch.visible = false;
    pediatricUpgradeCouch = placeProp(pediatricCouch4Tpl, 6.45, 1.0, 0);
    revealUpgradeProps([pediatricUpgradeCouch], new THREE.Vector3(7, 0.35, 1));
  } else {
    celebrateUpgrade(new THREE.Vector3(7, 0.35, 0.5));
  }
}

function onLabLevel(level) {
  upgradeRoomContext = 'lab';
  if (level === 0) {
    // ПОСТРОЙКА: показываем стены, пол и базовую мебель
    revealCorridorSeg1();
    if (labDoor) labDoor.visible = true;
    if (labDoorFill) labDoorFill.visible = false;
    if (window.playSound) window.playSound('door');
    labWalls.forEach(w => { w.visible = true; });
    if (labFloorMesh) labFloorMesh.visible = true;
    // Shared wall between room A and room B — показываем если room A ещё не построен
    if ((hospitalSave.roomLevels.roomA || 0) < 1) roomAWalls.filter(w => w.position.z > 1.5).forEach(w => { w.visible = true; });
    revealUpgradeProps(labBaseFurniture, new THREE.Vector3(7, 0.35, 5.5));
    therapistWaitFurniture.forEach(p => { p.visible = true; });
  } else if (level === 1) {
    revealUpgradeProps([
      // Upgrade equipment stays on the lower wall so the room centre remains
      // a clear passage between the door, patient chair and doctor desk.
      placeProp(centrifugeTpl,    5.25, 2.62, 0, 0.78),
      placeProp(tubeDispenserTpl, 6.05, 2.62, 0, 0.78),
    ], new THREE.Vector3(5.65, 0.35, 2.65));
  } else if (level === 2) {
    revealUpgradeProps([
      placeProp(sampleFridgeTpl,  9.15, 2.82, PI2),
      placeProp(supplyCabinetTpl, 4.36, 7.10, PI2),
      placeProp(analysisTrolleyUpgradedTpl, 6.95, 2.65, 0),
    ], new THREE.Vector3(6.9, 0.35, 3.2));
  } else {
    revealUpgradeProps([
      placeProp(analyzerTpl, 8.00, 2.65, Math.PI),
      placeProp(statusBoardTpl, 9.72, 3.85, -PI2, 1.55),
    ], new THREE.Vector3(8, 0.35, 3.0));
  }
}

function onProcedureLevel(level) {
  upgradeRoomContext = 'procedure';
  if (level === 0) {
    // ПОСТРОЙКА: показываем стены, пол и базовую мебель
    revealCorridorSeg2();
    if (procDoor) procDoor.visible = true;
    if (procDoorFill) procDoorFill.visible = false;
    if (window.playSound) window.playSound('door');
    procWalls.forEach(w => { w.visible = true; });
    if (procFloorMesh) procFloorMesh.visible = true;
    revealUpgradeProps(procBaseFurniture, new THREE.Vector3(7, 0.35, 11.2));
  } else if (level === 1) {
    // The Blender L2 set is offset left/up from its root.  Its root therefore
    // belongs inside the room so the cabinet and chart sit flush to the top wall.
    revealUpgradeProps([placeProp(neuroLevelTpl[1], 8.00, 12.40, Math.PI)], new THREE.Vector3(9.45, 0.35, 13.35));
  } else if (level === 2) {
    // EEG console is also a top-wall fixture; keep the centre of the room clear.
    revealUpgradeProps([placeProp(neuroLevelTpl[2], 7.00, 12.30, Math.PI)], new THREE.Vector3(7.0, 0.35, 13.35));
  } else {
    // L4's local offset faces the other way, so it is placed without rotation
    // against the upper-left section of the same wall.
    revealUpgradeProps([placeProp(neuroLevelTpl[3], 6.10, 11.80, 0)], new THREE.Vector3(4.55, 0.35, 13.35));
  }
}

function onTherapistLevel(level) {
  upgradeRoomContext = 'therapist';
  if (level === 0) {
    if (therapistDoor) therapistDoor.visible = true;
    if (therapistDoorFill) therapistDoorFill.visible = false;
    if (window.playSound) window.playSound('door');
    therapistWalls.forEach(w => { w.visible = true; });
    // The upper and lower boundaries are owned by the neighbouring room sets.
    // Reuse them instead of placing a second wall in the same coordinates.
    dentistWalls.filter(w => Math.abs(w.position.z - 2) < .05).forEach(w => { w.visible = true; });
    ophthalmologyWalls.filter(w => Math.abs(w.position.z - 8) < .05).forEach(w => { w.visible = true; });
    if (therapistFloorMesh) therapistFloorMesh.visible = true;
    revealUpgradeProps(therapistBaseFurniture, new THREE.Vector3(-5, 0.35, 5.2));
  } else if (level === 1) {
    // Surgical lights unlock on level 2. A compact monitor is added to the
    // central consultation table at the same upgrade.
    const ceilingSurgeryLights = placeProp(surgeryLevelTpl[3], -6.65, 7.05, 0);
    hospitalPrivacyTallProps.push(ceilingSurgeryLights);
    revealUpgradeProps([
      ceilingSurgeryLights,
      placeProp(surgeryComputerTpl, -5.00, 4.00, -PI2, 1.18),
    ], new THREE.Vector3(-6.0, 1.10, 5.55));
  } else if (level === 2) {
    // Rotate the anesthesia machine so its back is flush with the left wall.
    revealUpgradeProps([placeProp(surgeryLevelTpl[1], -7.30, 4.00, PI2)], new THREE.Vector3(-7.30, 0.35, 4.00));
  } else {
    // Sterile rack uses the same wall-facing orientation.
    revealUpgradeProps([placeProp(surgeryLevelTpl[2], -7.45, 5.25, PI2)], new THREE.Vector3(-7.45, 0.35, 5.25));
  }
}

function revealCorridorSeg0() {
  // Seg0 is visible from the start — nothing to do here
}

function revealCorridorSeg1() {
  if (corridorSeg1Walls.length === 0) return;
  corridorSeg1Walls.forEach(w => { w.visible = true; });
  corridorEndCap2.forEach(w => { w.visible = false; });
  corridorEndCap8.forEach(w => { w.visible = true; });
  if (corridorFloor1) corridorFloor1.visible = true;
  if (therapistDoor) therapistDoor.visible = false;
  if (labDoor) labDoor.visible = false;
  // Remove z=2 end cap, add z=8 end cap collider
  const idx = walls.findIndex(b => Math.abs(b.cx - 1) < 0.05 && Math.abs(b.cz - 2) < 0.05 && Math.abs(b.hw - 3.1) < 0.05);
  if (idx !== -1) walls.splice(idx, 1);
  box(1, 8, 3.1, 0.1);
  corridorSeg1Walls.length = 0;
}

function revealCorridorSeg2() {
  if (corridorSeg2Walls.length === 0) return;
  corridorSeg2Walls.forEach(w => { w.visible = true; });
  corridorEndCap8.forEach(w => { w.visible = false; });
  corridorEndCap14.forEach(w => { w.visible = false; });
  elevatorLobbyFloor.visible = true;
  elevatorLobbyWalls.forEach(w => { w.visible = true; });
  brokenElevatorProp.visible = !(hospitalSave.roomLevels.elevator > 0) && isLiftLobbyRevealed();
  if (corridorFloor2) corridorFloor2.visible = true;
  if (ophthoDoor) ophthoDoor.visible = false;
  if (procDoor) procDoor.visible = false;
  // Remove z=8 end cap collider (z=14 is static)
  const idx = walls.findIndex(b => Math.abs(b.cx - 1) < 0.05 && Math.abs(b.cz - 8) < 0.05 && Math.abs(b.hw - 3.1) < 0.05);
  if (idx !== -1) walls.splice(idx, 1);
  corridorSeg2Walls.length = 0;
}

function onBakeryLevel(level) {
  upgradeRoomContext = 'bakery';
  if (level === 0) {
    // Раздвигаем рецепцию: скрываем старую левую стену, показываем расширение
    bakeryReceptionLeftWalls.forEach(w => { w.visible = false; });
    if (bakeryExpansionFloor) bakeryExpansionFloor.visible = true;
    if (bakeryStorageFloor) bakeryStorageFloor.visible = true;
    bakeryExpansionWalls.forEach(w => { w.visible = true; });
    if (bakeryDividerWall) bakeryDividerWall.visible = (hospitalSave.roomLevels.dentist || 0) < 1;
    // This is the straight teal sofa visible in the new cafe opening. Move it
    // under the dentistry wall instead of leaving it across the passage.
    if (bakeryReceptionSofa) {
      bakeryReceptionSofa.position.set(-4.45, 0, -2.48);
      bakeryReceptionSofa.rotation.y = Math.PI;
    }
    if (bakeryReceptionPlant) {
      bakeryReceptionPlant.position.set(-2.78, 0, -2.52);
      bakeryReceptionPlant.rotation.y = Math.PI;
    }
    if (window.playSound) window.playSound('door');
    // Обновляем коллайдеры
    for (const [cx, cz] of [[-6, -5]]) {
      const idx = walls.findIndex(b => Math.abs(b.cx - cx) < .05 && Math.abs(b.cz - cz) < .05);
      if (idx !== -1) walls.splice(idx, 1);
    }
    box(-12, -3, .1, 5.1);    // цельная внешняя стена кафе и склада
    box(-9, -8, 3.1, .1);     // нижняя стена ровно из трёх секций
    box(-10, 2, 2.1, .1);     // верхняя стена мини-склада
    box(-8, 1, .1, 1.1);      // бок склада, проход снизу остаётся открытым
    bakeryDividerWallCollider = box(-8, -1, .11, 1.0);
    if (bakeryReceptionSofaCollider) Object.assign(bakeryReceptionSofaCollider, { cx:-4.45, cz:-2.48, hw:1.45, hd:.52 });
    if (bakeryReceptionPlantCollider) Object.assign(bakeryReceptionPlantCollider, { cx:-2.78, cz:-2.52 });
    // Existing visitors keep references to these seat objects. Mutating them
    // moves both future routes and patients who are already sitting.
    const movedSeats = visitorWaitingSeats.slice(0, 2);
    movedSeats[0].approach.set(-5.08, 0, -3.20); movedSeats[0].seat.set(-5.08, .56, -2.75); movedSeats[0].ry = Math.PI;
    movedSeats[1].approach.set(-3.82, 0, -3.20); movedSeats[1].seat.set(-3.82, .56, -2.75); movedSeats[1].ry = Math.PI;
    visitors.filter(v => movedSeats.includes(v.seat)).forEach(v => {
      if (v.phase === 'waitingSeat') {
        v.poseTransition = null;
        v.model.position.copy(v.seat.seat);
        v.model.rotation.y = v.seat.ry;
      } else if (v.phase === 'toWaitingSeat') {
        setVisitorTarget(v, v.seat.approach);
      }
    });
    if (window._bakeryProps) revealUpgradeProps(window._bakeryProps, new THREE.Vector3(-8.5, 0.35, -5.5));
    syncBakeryDisplayStock(4, 1);
  }
  if (level === 1 && window._bakeryUpgradeProps) {
    revealUpgradeProps(window._bakeryUpgradeProps, new THREE.Vector3(-9.3, .35, -5.4));
    // Level two expands capacity from 8 to 14, so redraw the same physical
    // stock against the new maximum immediately after the upgrade.
    syncBakeryDisplayStock(9, 2);
  }
}

function onDentistLevel(level) {
  upgradeRoomContext = 'dentist';
  if (level === 0) {
    // The dentist's outer wall contains the same corner tile used by the
    // buffet before this room is built. Never render both coplanar meshes.
    if (bakeryDividerWall) bakeryDividerWall.visible = false;
    if (dentistDoor) dentistDoor.visible = true;
    if (dentistDoorFill) dentistDoorFill.visible = false;
    if (window.playSound) window.playSound('door');
    dentistWalls.forEach(w => { w.visible = true; });
    if (dentistFloorMesh) dentistFloorMesh.visible = true;
    revealUpgradeProps(dentistBaseFurniture, new THREE.Vector3(-5, 0.35, 1));
  } else if (level === 1) {
    revealUpgradeProps([placeProp(dentistLevelTpl[1], -5.0, 0.0, 0)], new THREE.Vector3(-5.5, 0.35, -0.5));
  } else {
    revealUpgradeProps([placeProp(dentistLevelTpl[2], -5.0, 0.0, 0)], new THREE.Vector3(-6.0, 0.75, 0.8));
  }
}

function onOphthalmologyLevel(level) {
  upgradeRoomContext = 'ophthalmology';
  if (level === 0) {
    if (ophthoDoor) ophthoDoor.visible = true;
    if (ophthoDoorFill) ophthoDoorFill.visible = false;
    if (window.playSound) window.playSound('door');
    ophthalmologyWalls.forEach(w => { w.visible = true; });
    if (ophthalmologyFloorMesh) ophthalmologyFloorMesh.visible = true;
    revealUpgradeProps(ophthalmologyBaseFurniture, new THREE.Vector3(-5, 0.35, 11));
  } else if (level === 1) {
    // Objective refraction station and a shallow supply cabinet at the top wall.
    revealUpgradeProps([placeProp(ophthoLevelTpl[1], -3.25, 8.48, 0)], new THREE.Vector3(-3.7, 0.35, 8.5));
  } else {
    // Only the phoropter appears on level three, directly in front of the
    // seated patient's eyes.
    revealUpgradeProps([placeProp(ophthoLevelTpl[2], -4.65, 11.30, 0)], new THREE.Vector3(-5.3, 0.75, 10.6));
  }
}

function revealUpgradeProps(props, origin) {
  // Finish the previous animation, then replay every currently visible prop
  // belonging to this cabinet. Each room owns its history, so upgrading one
  // cabinet cannot make furniture in the others blink.
  for (const item of upgradeRevealProps) {
    item.prop.scale.setScalar(item.prop.userData.revealBaseScale);
    item.prop.position.y = item.prop.userData.revealBaseY;
  }
  upgradeRevealProps.length = 0;
  upgradeRevealTime = 0;

  const history = (upgradeRoomProps.get(upgradeRoomContext) || []).filter(prop => prop.visible);
  for (const prop of props) if (!history.includes(prop)) history.push(prop);
  upgradeRoomProps.set(upgradeRoomContext, history);

  for (const prop of history) {
    prop.visible = true;
    if (prop.userData.revealBaseScale === undefined) prop.userData.revealBaseScale = prop.scale.x;
    if (prop.userData.revealBaseY === undefined) prop.userData.revealBaseY = prop.position.y;
    prop.scale.setScalar(0.02);
    upgradeRevealProps.push({ prop, delay: Math.random() * 0.32 });
  }
  celebrateUpgrade(origin);
}

function celebrateUpgrade(origin) {
  for (let i = 0; i < 22; i++) {
    const spark = coinTpl.clone(); spark.scale.setScalar(0.20);
    spark.position.copy(origin); ((upgradeRoomContext === 'cardiology' || upgradeRoomContext === 'xray' || upgradeRoomContext === 'ultrasound' || upgradeRoomContext === 'ent') ? upstairsScene : scene).add(spark);
    const from = spark.position.clone();
    const to = from.clone().add(new THREE.Vector3((Math.random()-.5)*3.6, Math.random()*1.7+.4, (Math.random()-.5)*2.8));
    flyingCoins.push({ mesh: spark, from, to, t: 0, dur: .55 + Math.random()*.35 });
  }
}

function spawnVisitor() {
  if (visitorSpawnPending) return;
  if (visitors.length >= MAX_VISITORS) return;
  if ((hospitalSave.roomLevels.roomA || 0) < 1) return; // педиатрия не построена
  if (!canSpawnStarterTherapistVisitor()) return;
  const forceTutorialBakery = tutorialForceNextVisitorToBakery && (hospitalSave.roomLevels.bakery || 0) > 0;
  const usedWaitingSeats = new Set(visitors
    .filter(v => !v.admitted && ['toWaitingSeat', 'waitingSeat'].includes(v.phase))
    .map(v => v.seat));
  const occupiedSeats = usedWaitingSeats.size;
  if (!forceTutorialBakery && occupiedSeats >= visitorWaitingSeats.length) return;
  const deskIsFree = isReceptionApproachClear() && !visitors.some(v => !v.admitted && ['toReception', 'atReception'].includes(v.phase));
  const firstArrival = deskIsFree && occupiedSeats === 0 && !visitors.some(v => !v.admitted);
  visitorSpawnPending = true;
  const visitorModelPath=nextVisitorModelPath();
  createVisitorLoader().load(visitorModelPath+'?v=3', gltf => {
    visitorSpawnPending = false;
    const model = gltf.scene;
    normalizeVisitorScale(model,visitorModelPath);
    // Keep arrivals just outside the entrance and inside the navigation grid.
    // Spawning beyond the fountain put the A* start outside its world bounds;
    // it then clamped the first waypoint into the building and skipped the
    // intended registration approach.
    model.position.set(-1 + (Math.random() - .5) * .35, 0, -8.70);
    scene.add(model);
    const visitorMixer = new THREE.AnimationMixer(model);
    const runClip = THREE.AnimationClip.findByName(gltf.animations, 'Walk') || THREE.AnimationClip.findByName(gltf.animations, 'Run');
    const sitClip = THREE.AnimationClip.findByName(gltf.animations, 'Sit');
    const lieClip = THREE.AnimationClip.findByName(gltf.animations, 'Lie') || makeVisitorHospitalClip('Lie',model);
    // Exported Idle is intentionally ignored. Both the original resident and
    // every Cafe-derived visitor always use the player's relaxed Idle.
    const hospitalIdleClip=makeVisitorHospitalClip('Idle',model);
    const idleAction = hospitalIdleClip?visitorMixer.clipAction(hospitalIdleClip):null;
    const runAction = runClip ? visitorMixer.clipAction(runClip) : null;
    const sitAction = sitClip ? visitorMixer.clipAction(sitClip) : null;
    const lieAction = lieClip ? visitorMixer.clipAction(lieClip) : null;
    if (runAction) runAction.play();
    const seat = visitorWaitingSeats.find(candidate => !usedWaitingSeats.has(candidate));
    if (!forceTutorialBakery && !firstArrival && !seat) { scene.remove(model); return; }
    const target = firstArrival ? RECEPTION_VISITOR_SPOT : seat.approach;
    const starterTherapistPatient=onlyStarterTherapistBuilt()&&!starterTherapistPatientComplete&&!visitors.some(v=>v.starterTherapistPatient);
    const visitor = { model, target: target.clone(), mixer: visitorMixer, idleAction, runAction, sitAction, lieAction, waiting: false, admitted: false, inTreatment: false, phase: firstArrival ? 'toReception' : 'toWaitingSeat', path: [], pathIndex: 0, seat, starterTherapistPatient, tutorialBakeryVisitor:forceTutorialBakery };
    visitors.push(visitor);
    if (forceTutorialBakery) {
      tutorialForceNextVisitorToBakery = false;
      saveGame();
      visitor.admitted = true;
      visitor.route = ['bakery'];
      visitor.routeIndex = 0;
      const bakery = ROOM_DEFS.find(def => def.id === 'bakery');
      if (!bakery || !moveToRoomQueue(visitor, bakery)) {
        visitor.phase = 'toWaitingSeat';
        visitor.admitted = false;
        setVisitorTarget(visitor, target);
      }
    } else {
      setVisitorTarget(visitor, target);
    }
  }, undefined, e => { visitorSpawnPending = false; console.error('Visitor failed to load', e); });
}

function onlyStarterTherapistBuilt(){
  if((hospitalSave.roomLevels.roomA||0)<1)return false;
  const otherCabinets=['lab','procedure','therapist','bakery','dentist','ophthalmology','cardiology','xray','ultrasound','ent','surgeryOne','surgeryTwo','surgeryThree'];
  return otherCabinets.every(key=>(hospitalSave.roomLevels[key]||0)<1);
}
function canSpawnStarterTherapistVisitor(){
  if(!onlyStarterTherapistBuilt()||starterTherapistPatientComplete)return true;
  return !visitors.some(visitor=>visitor.starterTherapistPatient);
}

// Готово для логики кабинетов: setVisitorPose(visitor, 'Sit') или 'Lie'.
function setVisitorPose(visitor, pose, anchor = null) {
  const action = pose === 'Sit' ? visitor.sitAction : pose === 'Lie' ? visitor.lieAction : visitor.idleAction;
  if (!action) return;
  [visitor.idleAction, visitor.runAction, visitor.sitAction, visitor.lieAction].forEach(a => {
    if (a && a !== action) a.fadeOut(0.18);
  });
  action.reset();
  if (pose === 'Sit' || pose === 'Lie') {
    // Сначала плавно сесть/лечь, затем сохранить финальную позу.
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  } else {
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
  }
  action.setEffectiveWeight(1).setEffectiveTimeScale(1).fadeIn(0.18).play();
  if (pose === 'Sit' || pose === 'Lie') {
    visitor.waiting = true;
    const targetAngle = visitor.poseTargetAngle ?? visitor.model.rotation.y;
    visitor.poseTargetAngle = null;
    visitor.poseTransition = {
      elapsed: 0, duration: pose === 'Lie' ? 1.65 : 0.8,
      fromY: visitor.arrivalY ?? 0, toY: anchor ? anchor.y : (pose === 'Sit' ? 0.32 : visitor.model.position.y),
      fromPosition: visitor.model.position.clone(), toPosition: anchor ? anchor.clone() : visitor.model.position.clone(),
      fromAngle: visitor.arrivalAngle ?? visitor.model.rotation.y,
      toAngle: targetAngle,
    };
  }

}

const coughPuffs = [];
const coughPuffCanvas = document.createElement('canvas');
coughPuffCanvas.width = coughPuffCanvas.height = 64;
const coughPuffCtx = coughPuffCanvas.getContext('2d');
coughPuffCtx.fillStyle = 'rgba(235,250,255,.9)';
coughPuffCtx.beginPath();
coughPuffCtx.arc(25, 32, 15, 0, Math.PI * 2);
coughPuffCtx.arc(39, 27, 12, 0, Math.PI * 2);
coughPuffCtx.arc(43, 38, 10, 0, Math.PI * 2);
coughPuffCtx.fill();
const coughPuffTexture = new THREE.CanvasTexture(coughPuffCanvas);

function spawnCoughPuff(visitor) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: coughPuffTexture, transparent: true, depthWrite: false }));
  const forwardX = Math.sin(visitor.model.rotation.y), forwardZ = Math.cos(visitor.model.rotation.y);
  sprite.position.set(visitor.model.position.x + forwardX * 0.28, 0.96, visitor.model.position.z + forwardZ * 0.28);
  sprite.scale.setScalar(0.20);
  scene.add(sprite);
  coughPuffs.push({ sprite, age: 0, life: 0.55, vx: forwardX * 0.42, vz: forwardZ * 0.42 });
}

function updateCoughPuffs(dt) {
  for (let i = coughPuffs.length - 1; i >= 0; i--) {
    const puff = coughPuffs[i];
    puff.age += dt;
    const progress = puff.age / puff.life;
    puff.sprite.position.x += puff.vx * dt;
    puff.sprite.position.z += puff.vz * dt;
    puff.sprite.position.y += dt * (puff.vomit ? -2.1 : .28);
    puff.sprite.material.opacity = Math.max(0, 0.75 * (1 - progress));
    if (!puff.vomit) puff.sprite.scale.setScalar(0.20 + progress * 0.18);
    if (progress >= 1) {
      scene.remove(puff.sprite);
      puff.sprite.material.dispose();
      coughPuffs.splice(i, 1);
    }
  }
}

// Incoming patients are not identical walkers: these lightweight procedural
// overlays sit on top of the GLB walk clip and are cleared as soon as someone
// sits down or starts treatment.
// Restore the underlying animation before the mixer advances (no accumulated offsets).
function restorePatientPose(v) {
  if (v.symptomBones) for (const entry of v.symptomBones) entry.bone.quaternion.copy(entry.base);
}
function updateVisitorIllnessAnimation(v, dt, walking) {
  if (!v.symptomBones) {
    v.symptomBones=[];
    v.model.traverse(b=>{if(b.isBone) v.symptomBones.push({bone:b,base:b.quaternion.clone()});});
    v.illness=['limp','mouth','head','nausea'][Math.floor(Math.random()*4)];
    v.illnessTime=Math.random()*3;
  }
  // Cough audio follows the patient even while waiting or being treated. It
  // remains floor-aware and distance-attenuated inside the audio system.
  if(v.illness==='mouth'){
    v.coughAudioTimer=(v.coughAudioTimer??(2+Math.random()*5))-dt;
    if(v.coughAudioTimer<=0){
      v.coughAudioTimer=8+Math.random()*8;
      window.playSoundAt?.('cough',v.model.position.x,v.model.position.z,v.floor||1,{maxDistance:7.5,volume:.72});
    }
  }
  for(const e of v.symptomBones) e.base.copy(e.bone.quaternion);
  if (!walking || v.admitted) return;
  v.illnessTime+=dt;
  const t=v.illnessTime;
  const cafeBone={
    pelvis:'Hips',spine:'Chest',chest:'Chest',head:'Head',
    'thigh.L':'Thigh_L','shin.L':'Shin_L','thigh.R':'Thigh_R','shin.R':'Shin_R',
    'upper_arm.L':'UpperArm_L','forearm.L':'Forearm_L','upper_arm.R':'UpperArm_R','forearm.R':'Forearm_R',
  };
  const bend=(name,x,y,z)=>{
    const e=v.symptomBones.find(e=>e.bone.name===name || e.bone.name===name.replace('.','') || e.bone.name===cafeBone[name]);
    if(e) e.bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x,y,z)));
  };
  if(v.illness==='limp') {
    bend('pelvis',0,0,Math.sin(t*6)*.10);
    bend('thigh.L',.22+Math.sin(t*6)*.12,0,0);
    bend('shin.L',-.30,0,0);
    bend('spine',.06,0,.08);
  } else if(v.illness==='mouth') {
    bend('upper_arm.R',-.85,0,-.35); bend('forearm.R',-1.65,0,.45);
    bend('head',.12,0,0);
  } else if(v.illness==='head') {
    bend('upper_arm.R',-1.25,0,-.65); bend('forearm.R',-1.70,0,.25);
    bend('head',.13,0,-.13); bend('spine',.10,0,.04);
  } else {
    bend('spine',.35,0,0); bend('chest',.25,0,0); bend('head',.42,0,0);
    bend('upper_arm.L',-.45,0,.20); bend('forearm.L',-1.1,0,0);
    v.vomitTimer=(v.vomitTimer||0)+dt;
    if(t%3<1.3 && v.vomitTimer>.10 && coughPuffs.length<32) {
      v.vomitTimer=0;
      spawnCoughPuff(v);
      const puff=coughPuffs[coughPuffs.length-1];
      const head=v.symptomBones.find(e=>e.bone.name==='head'||e.bone.name==='Head');
      if(head) head.bone.getWorldPosition(puff.sprite.position);
      puff.sprite.position.y-=.13;
      puff.sprite.material.color.setHex(0x9fae48);
      puff.vomit=true; puff.life=.48;
      puff.sprite.scale.set(.065,.13,1);
    }
  }
}

function pickReceptionRoom() {
  // Registration sends visitors to a primary-care doctor, not directly to a
  // diagnostic room. Every open, non-full doctor has the same chance here.
  // Analyses, X-ray and other downstream examinations are assigned only after
  // this consultation has finished.
  const choices = [];
  if ((hospitalSave.roomLevels.roomA || 0) > 0 && therapistLoad() < therapistCapacity()) {
    choices.push({ id: 'roomA' });
  }
  const primarySpecialists = new Set(['procedure', 'therapist', 'dentist', 'ophthalmology', 'cardiology']);
  ROOM_DEFS.forEach(def => {
    if (!primarySpecialists.has(def.id)) return;
    if ((hospitalSave.roomLevels[def.levelKey] || 0) < 1) return;
    if (hasRoomCapacity(def)) choices.push(def);
  });
  return choices.length ? choices[Math.floor(Math.random() * choices.length)] : null;
}

function admitVisitor(visitor, primaryRoom = { id: 'roomA' }) {
  if (primaryRoom.id !== 'roomA' && !reserveRoom(visitor, primaryRoom)) {
    const fallback = ROOM_DEFS
      .filter(def => !def.excludeFromMedicalRoute && (hospitalSave.roomLevels[def.levelKey] || 0) > 0 && hasRoomCapacity(def, visitor))
      .sort((a, b) => roomDemand(a, visitor) - roomDemand(b, visitor))[0];
    if (!fallback || !reserveRoom(visitor, fallback)) {
      visitor.admitted = true;
      sendBrokenVisitorHome(visitor);
      return;
    }
    primaryRoom = fallback;
  }
  visitor.admitted = true;
  visitor.waiting  = false;
  visitor.pendingReceptionRoomId = primaryRoom.id;
  visitor.phase = 'leavingReception';
  visitor.poseTransition = null;
  visitor.model.position.y = 0;
  // First clear the public-facing counter on its open right side. Starting a
  // room route directly against the counter made A* repeatedly resolve the
  // patient back onto the reception mat.
  setVisitorTarget(visitor, new THREE.Vector3(2.15, 0, -3.75));
  playVisitorWalk(visitor);
}

function dispatchVisitorAfterReception(visitor) {
  const primaryRoomId = visitor.pendingReceptionRoomId || 'roomA';
  visitor.pendingReceptionRoomId = null;
  const primaryRoom = primaryRoomId === 'roomA'
    ? { id: 'roomA' }
    : ROOM_DEFS.find(def => def.id === primaryRoomId);
  if (!primaryRoom) {
    sendBrokenVisitorHome(visitor);
    return;
  }
  if (primaryRoom.id !== 'roomA') {
    visitor.primaryConsult = true;
    // A specialist is a valid first visit too. Generate the same follow-up
    // route the therapist would generate, but never send a patient straight
    // back to the doctor they have just seen.
    assignPatientRoute(visitor);
    visitor.route = (visitor.route || []).filter(id => id !== primaryRoom.id);
    visitor.routeIndex = 0;
    if (!moveToRoomQueue(visitor, primaryRoom)) sendBrokenVisitorHome(visitor);
    return;
  }
  if (isPediatricBusy() || roomDoorLocked({id:'roomA'})) moveToTherapistQueue(visitor);
  else sendToTherapistCouch(visitor);
}

// ── COLLISION ─────────────────────────────────────────────────────────────────
const PLAYER_R = 0.3;
const DOCTOR_R = 0.24;
const walls = [];
let bakeryReceptionSofaCollider = null, bakeryReceptionPlantCollider = null;
let bakeryRightSofaLongCollider = null, bakeryRightSofaReturnCollider = null, bakeryRightPlantCollider = null, receptionWaterCoolerCollider = null;
function box(cx, cz, hw, hd, doctorPassable = false) {
  const collider = { cx, cz, hw, hd, doctorPassable };
  walls.push(collider);
  return collider;
}

const emergencyArrivalBuilt = () => (hospitalSave.roomLevels.emergency || 0) >= 1;
// Reception (12m wide, z∈[-8,-2])
// The front entrance stays passable while automatic-door collision is not implemented.
box(-6,  -5,  0.1, 3.1);    // left outer wall x=-6
box( 6,  -5,  0.1, 3.1).isActive = () => !emergencyArrivalBuilt();
box( 6,  -7,  0.1, 1.1).isActive = emergencyArrivalBuilt;
box( 6,  -3,  0.1, 1.1).isActive = emergencyArrivalBuilt;
// Before construction this is an empty outdoor lot, so the future room must
// not contribute any invisible wall collision. Permanent map limits around
// the ambulance apron below still prevent the player leaving the play area.
// The former left part of the back wall is now the emergency transfer opening.
// The main entrance at x=-1 remains unchanged.
// With the current camera, these negative-X tiles are screen-right of the
// entrance. Keep the doorway x∈[-2,0] open and collide with both solid tiles.
box(-5, -8, 1.0, 0.1);
box(-3, -8, 1.0, 0.1);
box( 1.005, -8, 1.0, 0.1);
box( 3, -8, 1.0, 0.1);
box( 5, -8, 1.0, 0.1);
// Emergency intake x∈[6,16], z∈[-8,-2], with centred openings on both sides.
box(11,-8,5.1,.1).isActive=emergencyArrivalBuilt;
box(7,-2,1.1,.1).isActive=emergencyArrivalBuilt;box(9,-2,1.1,.1).isActive=emergencyArrivalBuilt;
// External annex beside (not inside) the therapist cabinet.
box(10,0,.1,2.1).isActive=emergencyArrivalBuilt;box(16,0,.1,2.1).isActive=emergencyArrivalBuilt;
box(11,2,1.1,.1).isActive=emergencyArrivalBuilt;box(15,2,1.1,.1).isActive=emergencyArrivalBuilt;
box(13,2,1.25,.08).isActive=()=>emergencyArrivalBuilt() && (!(hospitalSave.roomLevels.surgeryBlock>0) || emergencyLiftOpen<.92);
// Cabin shell: only the front opening at z=2 is traversable when its doors open.
box(11.70,3.18,.10,1.18).isActive=emergencyArrivalBuilt;box(14.30,3.18,.10,1.18).isActive=emergencyArrivalBuilt;box(13,4.25,1.40,.10).isActive=emergencyArrivalBuilt;
// Solid wall returns on both sides of the right-hand street entrance. Their
// collider thickness matches the visible wall instead of a paper-thin line.
box(16,-7,.22,1.05).isActive=emergencyArrivalBuilt;box(16,-3,.22,1.05).isActive=emergencyArrivalBuilt;
// A parked stretcher is passable so it can never seal the narrow ambulance
// entrance. Collision is applied dynamically only after the player picks it up.
for(const x of [8.0,11.0])box(x,-7.22,1.36,.43).isActive=emergencyArrivalBuilt;
box(8.0,-2.65,1.55,.46).isActive=emergencyArrivalBuilt;
box(14.8,-7.25,.80,.43).isActive=emergencyArrivalBuilt;
box(6.55,-6.1,.28,.28).isActive=emergencyArrivalBuilt;
box(15.25,-2.72,.28,.28).isActive=emergencyArrivalBuilt;
// The lower edge of the marked parking is its open entrance and must remain
// passable. Its far side is closed all the way back to the hospital so the
// player cannot escape through the gap beside the future intake room.
// The room section disappears after construction, preserving indoor movement.
box(26,-1,10.0,.25);
box(13,-1,3.0,.25).isActive=()=>!emergencyArrivalBuilt();
box(24.90,-8.825,.25,7.825);
box(34.8,-5,.1,4.1);
box(27,-2.25,.55,.48);box(31,-7.6,.48,.45);box(33,-2.35,.62,.52);
box(28.6,-2.0,.78,.30);
box(20.5,-5,2.36,1.32).isActive=()=>emergencyArrivalBuilt()&&emergencyAmbulanceState==='parked';
// Outdoor limits sit immediately after the visible landmarks rather than at
// the remote edge of the map: below the fountain and beyond the buffet wall.
// They remain completely outside every hospital room.
// Close the former 1.45 m corner gap where the lower limit stopped short of
// the parking-side limit. The two boundary bars now overlap at their join.
box(6.25,-16.65,18.45,.25);box(5,21,31.2,.12);box(-28,0,.12,21.2);box(36,0,.12,21.2);
box(-20,2.15,8.1,.25);
// The park beside the buffet is visual scenery. Keep the player on the grey
// exterior path by continuing the buffet's outside wall down to the fountain
// boundary; together with the line above this closes the corner completely.
box(-12.20,-7.25,.25,9.50);
// Trees and parked cars keep simple low-cost collision shapes.
for(const p of [
  [-9.3,-16.2,.62],[-7.2,-12.4,.55],[7.3,-16.2,.62],[5.2,-12.4,.55],
  [-22,-15,.59],[-23,-7,.62],[-22,2,.60],[-23,10,.62],[-22,17,.58],
  [14,18.4,.6],[24,18.4,.62],[29,-15.5,.58],[33,-14.8,.6],
  [-7.8,-15,.45],[-9.3,-11.8,.45],[5.8,-15,.45],[7.3,-11.8,.45],[-17.5,-12,.44],[-18,-4,.45],[-17.5,5,.44],[-18,14,.45],[5,18.4,.45],
  [19,18.4,.45],[31,-16.2,.45]
])box(p[0],p[1],p[2],p[2]);
for(const p of [[-5.2,-14.5,.32,.85],[3.2,-14.5,.32,.85],[-11.5,-10,1.05,.34],[-13,7,.34,1.05],[-18.5,-1,.34,1.05],[-18.5,17,.34,1.05],[28,-10.5,1.05,.34],[-7,15.4,1.05,.34],[7,15.4,1.05,.34],[21,15.4,1.05,.34],[28.5,5,.34,1.05]])box(p[0],p[1],p[2],p[3]);
// Hedge colliders follow the actual stretched Tiny Treats meshes.  Keeping the
// list beside the visual placement prevents invisible remnants after edits.
for(const p of [
  [-8.7,-19.5,1.44,.54],[-5.8,-19.5,1.44,.54],[3.8,-19.5,1.44,.54],[6.7,-19.5,1.44,.54],
  [-10.15,-15,1.65,4.4],[8.15,-15,1.65,4.4],
  [14,16.55,3.4,1.28],[21,16.55,3.4,1.28],
  [29.5,7,1.28,3.4],[34.5,7,1.28,3.4]
])box(p[0],p[1],p[2],p[3]);
for(const p of [[-10,-17.2],[-10,-10],[-4,-18.2],[2,-18.2],[8,-17.2],[8,-10],[-24,-10],[-24,5],[-22,16],[10,15],[24,15],[28,-11],[33,-18]])box(p[0],p[1],.20,.20);
for(const p of [[-5,-13.1],[3,-13.1],[-12.5,-9],[-13,6],[21,14.2],[28,3.7]])box(p[0],p[1],.30,.30);
box(-1,-14.2,1.82,1.82);
// Car colliders from the removed public road used to create invisible blocks
// below the parking. The outer boundary at z=-16.65 remains the only blocker.
// Front z=-2
box(-5,  -2,  1.0, 0.1);   // x∈[-6,-4]
box(-3,  -2,  1.0, 0.1);   // x∈[-4,-2]
box(-7,  -2,  1.0, 0.1);   // dentist extension x∈[-8,-6]
box( 5,  -2,  1.0, 0.1);   // x∈[4,6]
box( 1,   2,  3.1, 0.1);   // corridor end cap z=2 (removed when lab bought)

// Corridor (x∈[-2,4])
// Left wall (x=-2) — gaps: dentist z∈[-2,0], therapist z∈[2,4], ophthalmology z∈[10,12]
box(-2,  1.0, 0.1, 1.0);   // z∈[0,2]   between dentist and therapist doors
box(-2,  7.0, 0.1, 3.0);   // z∈[4,10]  between therapist and ophthalmology doors
box(-2, 13.0, 0.1, 1.0);   // z∈[12,14] above ophthalmology door
// Until a room is bought, its doorway must block movement as well as its visual
// entrance. The temporary collider is disabled as soon as that room opens.
box(-2, -1.0, 0.1, 1.0).isActive = () => (hospitalSave.roomLevels.dentist || 0) < 1;
box(-2,  3.0, 0.1, 1.0).isActive = () => (hospitalSave.roomLevels.therapist || 0) < 1;
box(-2, 11.0, 0.1, 1.0).isActive = () => (hospitalSave.roomLevels.ophthalmology || 0) < 1;
box(1, 14, 3.1, .1).isActive = () => !(hospitalSave.roomLevels.procedure > 0);
box(-2, 15, .1, 1.1);
box(4, 15, .1, 1.1);
box(-1.28, 16, .72, .12);
box(3.28, 16, .72, .12);
box(-.43, 17.12, .10, 1.2);
box(2.43, 17.12, .10, 1.2);
box(1, 18.25, 1.55, .10);
box(1, 16, 1.25, .08).isActive = () => !(hospitalSave.roomLevels.elevator > 0) || elevatorOpen < .92;
// Right wall (x=4) — door A gap z∈[-2,0], door B gap z∈[4,6].
box( 4,   1,  0.1, 1.05);   // Room A верхняя часть z∈[0,2]
box( 4,   3,  0.1, 1.05);   // section between rooms and door B
box( 4,   8,  0.1, 2.05);   // Room B upper wall z∈[6,10]
box( 4,  13,  0.1, 1.05);   // Room C upper wall; door gap z∈[10,12]
box( 4, -1.0, 0.1, 1.0).isActive = () => (hospitalSave.roomLevels.roomA || 0) < 1;
box( 4,  5.0, 0.1, 1.0).isActive = () => (hospitalSave.roomLevels.lab || 0) < 1;
box( 4, 11.0, 0.1, 1.0).isActive = () => (hospitalSave.roomLevels.procedure || 0) < 1;

// Room A (x∈[4,10], z∈[-2,2])
box(10,  0.0, 0.1, 2.1);   // far wall x=10
box( 7,  -2,  3.1, 0.1);   // bottom z=-2 (сплошная)
box( 7,   2,  3.1, 0.1);   // top z=2

// Room B (x∈[4,10], z∈[2,8]) shares the wall at z=2 with Room A.
box(10,  5.0, 0.1, 3.1);   // right wall
box( 7,   8,  3.1, 0.1);   // top

// Room C procedure room (x∈[4,10], z∈[8,14])
const procedureWaitSofaColliders = [
  box(-1.55, 12.55, 0.28, 0.78, true),
  box( 3.55,  9.45, 0.28, 0.78, true),
];
procedureWaitSofaColliders.forEach(c => { c.isActive = () => (hospitalSave.roomLevels.procedure || 0) > 0; });
box(10, 11.0, 0.1, 3.1);   // far wall
box( 7, 14.0, 3.1, 0.1);   // top
// Neurology: two individual exam chairs and the sample trolley.  The old
// couch-sized collider made the new chair layout feel like an invisible wall.
box( 5.55, 13.10, 0.38, 0.32); // pedestal/back only; the footrest and front approach stay walkable
// The old trolley collider had no matching prop in the final room layout and
// blocked the exact front-side path to the examination chair.
// NeurologyDesk is 2.08 x 0.92 in Blender. It is rotated 90 degrees here,
// so the collider is narrow on X and covers the whole tabletop on Z.
box( 8.70, 10.10, 0.46, 1.04); // complete desk top
box( 9.60, 10.10, 0.32, 0.32, true); // doctor chair: neurologist can reach and sit
box( 7.55, 10.10, 0.32, 0.32); // patient chair

// The wall-mounted neurology upgrades are separate models, so each needs its
// own level-aware collision volume. They stay tight to the wall and leave the
// centre aisle open.
const neuroUpgradeColliders = [
  // Bounds below come from the exported GLBs after applying each room
  // rotation. L2 contains two separate objects, hence two colliders.
  box(9.45, 13.51, 0.41, 0.24), // L2 tall cabinet
  box(8.40, 13.51, 0.36, 0.24), // L2 wall chart / instrument panel
  box(7.00, 13.57, 0.71, 0.46), // L3 EEG console and controls
  box(4.55, 10.33, 0.46, 0.23), // L4 diagnostics station near the entrance
];
neuroUpgradeColliders[0].isActive = () => (hospitalSave.roomLevels.procedure || 0) >= 2;
neuroUpgradeColliders[1].isActive = () => (hospitalSave.roomLevels.procedure || 0) >= 2;
neuroUpgradeColliders[2].isActive = () => (hospitalSave.roomLevels.procedure || 0) >= 3;
neuroUpgradeColliders[3].isActive = () => (hospitalSave.roomLevels.procedure || 0) >= 4;

// Desk: matching L-shaped collision volumes. The left side remains the staff entry.
// These coordinates come directly from the reception model after its map rotation.
box(-0.30, -3.00, 1.62, 0.23);  // public-facing front counter
box( 1.05, -2.38, 0.23, 0.85);  // right return wing
box(-0.40, -2.42, 1.15, 0.27);  // internal work surface with the computer

// Reception waiting area furniture
bakeryReceptionSofaCollider = box(-5.45, -4.85, 0.52, 1.45);  // moves to the cafe lounge when built
// Corner sofa: two slim collision bars matching its L, leaving the inner seat area free.
bakeryRightSofaLongCollider = box(5.50, -6.38, 0.49, 1.41);  // moves upward with buffet
bakeryRightSofaReturnCollider = box(5.10, -5.22, 0.89, 0.49);
bakeryReceptionPlantCollider = box(-5.25, -6.85, 0.32, 0.32);  // moves with the cafe sofa
bakeryRightPlantCollider = box(1.35, -6.60, 0.20, 0.20);  // moves beside the right sofa
receptionWaterCoolerCollider = box(5.55, -3.50, 0.24, 0.24);

// Café furniture is dormant until construction. The long counter points from
// top to bottom; its public side remains open toward the widened reception.
const bakeryFurnitureColliders = [
  box(-8.45, -5.90, .50, 2.10),
  // Storage cabinet is now centred against the upper wall and rotated 180°.
  box(-10.00, 1.62, 1.90, .36),
  box(-9.35, -4.65, .36, .30),
  box(-9.35, -6.85, .42, .34),
];
bakeryFurnitureColliders.slice(0, 2).forEach(c => { c.isActive = () => (hospitalSave.roomLevels.bakery || 0) >= 1; });
bakeryFurnitureColliders.slice(2).forEach(c => { c.isActive = () => (hospitalSave.roomLevels.bakery || 0) >= 2; });

// Room D — Therapist (x∈[-8,-2], z∈[2,8])
box(-8,  5.0, 0.1, 3.1);   // back wall x=-8
box(-5,  2.0, 3.1, 0.1);   // bottom wall z=2
box(-5,  8.0, 3.1, 0.1);   // top wall z=8
// Surgery furniture. The previous desk/chair colliders remained from an old
// layout and formed a large invisible block through the middle of the room.
const surgeryFurnitureColliders = [
  box(-6.65, 7.05, 1.03, 0.51), // couch along the upper wall
  box(-4.85, 7.15, 0.60, 0.31), // L1 stainless preparation table at upper wall
  box(-3.40, 7.16, 0.61, 0.39), // L1 emergency instrument cart at upper wall
  box(-2.38, 7.15, 0.30, 0.30, true), // L1 surgeon stool at upper wall
  box(-5.00, 4.00, 0.46, 1.04), // central consultation desk
  box(-4.05, 4.00, 0.32, 0.32), // central right chair
  box(-5.95, 4.00, 0.32, 0.32, true), // surgeon chair: doctor can stand up and leave it
  box(-7.33, 4.00, 0.48, 0.46), // L3 anesthesia workstation, facing room
  box(-7.45, 5.25, 0.26, 0.53), // L4 sterile rack, back to wall
];
surgeryFurnitureColliders[0].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 1;
surgeryFurnitureColliders[1].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 1;
surgeryFurnitureColliders[2].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 1;
surgeryFurnitureColliders[3].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 1;
surgeryFurnitureColliders[4].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 1;
surgeryFurnitureColliders[5].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 1;
surgeryFurnitureColliders[6].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 1;
surgeryFurnitureColliders[7].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 3;
surgeryFurnitureColliders[8].isActive = () => (hospitalSave.roomLevels.therapist || 0) >= 4;

// Room E — Dentist (x∈[-8,-2], z∈[-2,2])
box(-8,  0.0, 0.1, 2.1);   // back wall x=-8
box(-5,  2.0, 3.1, 0.1);   // top wall z=2 (shared with therapist bottom)
const dentistFurnitureColliders = [
  box(-5.09,  0.00, 1.56, 0.52),       // dental chair, measured full upholstery footprint
  box(-4.80,  0.72, 0.42, 0.25),       // instrument delivery unit
  box(-6.15, -0.82, 0.31, 0.31, true), // dentist stool
  box(-6.45,  0.82, 0.28, 0.28),       // examination lamp floor base; raised arm stays passable
  box(-7.58,  0.35, 0.40, 0.89),       // sink and base cabinet
  box(-7.56, -0.75, 0.22, 0.40),       // L2 monitor including articulated arm
];
dentistFurnitureColliders.slice(0, 5).forEach(c => { c.isActive = () => (hospitalSave.roomLevels.dentist || 0) >= 1; });
dentistFurnitureColliders.slice(5).forEach(c => { c.isActive = () => (hospitalSave.roomLevels.dentist || 0) >= 2; });

// Room F — Ophthalmology (x∈[-8,-2], z∈[8,14])
box(-8, 11.0, 0.1, 3.1);   // back wall x=-8
box(-5,  8.0, 3.1, 0.1);   // bottom wall z=8 (shared with therapist top)
box(-5, 14.0, 3.1, 0.1);   // top wall z=14
const ophthalmologyFurnitureColliders = [
  box(-4.65, 11.30, 0.43, 0.50), // powered chair, measured from loaded GLB
  box(-4.65, 12.34, 0.53, 0.47, true), // slit lamp, measured from loaded GLB
  box(-4.65, 13.78, 0.50, 0.12), // vision chart, measured from loaded GLB
  box(-6.65, 10.15, 0.80, 0.44), // doctor desk, measured from loaded GLB
  box(-6.65,  9.48, 0.28, 0.27, true), // doctor's chair
  box(-6.65, 10.80, 0.28, 0.27), // patient's consultation chair
  box(-3.25,  8.48, 0.43, 0.38), // L2 autorefractor tight to the lower wall
  box(-4.40,  8.28, 0.40, 0.18), // L2 supply cabinet tight to the lower wall
];
ophthalmologyFurnitureColliders.slice(0, 6).forEach(c => { c.isActive = () => (hospitalSave.roomLevels.ophthalmology || 0) >= 1; });
ophthalmologyFurnitureColliders.slice(6, 8).forEach(c => { c.isActive = () => (hospitalSave.roomLevels.ophthalmology || 0) >= 2; });

// Room A furniture collisions
box(8.70, -0.45, 0.375, 0.75); // DoctorDesk — shifted away from the doctor chair
box(9.25, -0.45, 0.26,  0.26, true);  // doctor chair: врач может выйти из сиденья
box(8.1, -0.45, 0.26,  0.26);  // patient chair
box(6.45, 1.0,    1.025, 0.375); // ExaminationCouch (ry=PI → вдоль X, подушка к z=2)
box(4.4,  1.2,   0.385, 0.782); // MedicineCabinet ×1.7 (у x=4, z=2 угол)
const therapistWaitSofaColliders = [
  box(-1.55, 1.05, 0.28, 0.78),
  box(3.55, 2.95, 0.28, 0.78),
];
therapistWaitSofaColliders.forEach(c => { c.isActive = () => (hospitalSave.roomLevels.lab || 0) > 0; });
// Room B analysis furniture collisions
// The waiting sofas are doctor-passable: patients finish their sitting pose on
// the cushions rather than stopping on the outer edge.
const labWaitSofaColliders = [
  box(0.78, 6.05, 0.28, 0.78),
  box(1.22, 6.05, 0.28, 0.78),
];
labWaitSofaColliders.forEach(c => { c.isActive = () => (hospitalSave.roomLevels.lab || 0) > 0; });
box(5.45, 6.95, 0.42, 0.42); // blood draw chair
box(6.50, 6.95, 0.55, 0.28); // trolley
box(7.75, 6.95, 0.28, 0.28, true); // stool: лаборант может выйти из сиденья
// Rotated desk: the long collision axis follows Z and its edge meets wall x=10.
box(9.38, 5.35, 0.52, 0.70); // laboratory desk, flush with wall x=10
box(8.35, 5.35, 0.26, 0.26, true); // laboratory doctor's chair
box(9.26, 5.12, 0.18, 0.14); // monitor on the laboratory desk
box(9.55, 7.15, 0.22, 0.38); // sink in the screen-left rear corner
// Analysis upgrades stay against the walls and receive matching collisions.
const labUpgradeColliders = [
  box(5.25, 2.62, 0.28, 0.28), // centrifuge
  box(6.05, 2.62, 0.24, 0.20), // tube dispenser
  box(9.15, 2.82, 0.38, 0.50), // sample fridge
  box(4.36, 7.10, 0.36, 0.36), // supply cabinet flush with wall
  box(6.95, 2.65, 0.55, 0.28), // upgraded trolley
  box(8.00, 2.65, 0.46, 0.32), // analyzer
];
labUpgradeColliders[0].isActive = () => (hospitalSave.roomLevels.lab || 0) >= 2;
labUpgradeColliders[1].isActive = () => (hospitalSave.roomLevels.lab || 0) >= 2;
labUpgradeColliders[2].isActive = () => (hospitalSave.roomLevels.lab || 0) >= 3;
labUpgradeColliders[3].isActive = () => (hospitalSave.roomLevels.lab || 0) >= 3;
labUpgradeColliders[4].isActive = () => (hospitalSave.roomLevels.lab || 0) >= 3;
labUpgradeColliders[5].isActive = () => (hospitalSave.roomLevels.lab || 0) >= 4;

function resolveCollisions(px, pz, radius = PLAYER_R, actor = 'player') {
  for (let iter = 0; iter < 3; iter++) {
    for (const b of walls) {
      if (b.isActive && !b.isActive()) continue;
      if (actor === 'doctor' && b.doctorPassable) continue;
      const dx = px - b.cx;
      const dz = pz - b.cz;
      const ox = radius + b.hw - Math.abs(dx);
      const oz = radius + b.hd - Math.abs(dz);
      if (ox > 0 && oz > 0) {
        if (ox < oz) px += dx >= 0 ? ox : -ox;
        else          pz += dz >= 0 ? oz : -oz;
      }
    }
  }
  return [px, pz];
}

function isBlocked(px, pz, radius = DOCTOR_R, actor = 'doctor') {
  return walls.some(b => (!b.isActive || b.isActive()) && !(actor === 'doctor' && b.doctorPassable) && Math.abs(px - b.cx) < b.hw + radius && Math.abs(pz - b.cz) < b.hd + radius);
}

// Небольшой A*: врачу достаточно сетки 0.25 м, зато он не режет углы мебели и стен.
function clearPath(from, to, radius, actor) {
  const distance = from.distanceTo(to);
  const steps = Math.max(1, Math.ceil(distance / 0.12));
  for (let i = 1; i <= steps; i++) {
    const point = from.clone().lerp(to, i / steps);
    if (isBlocked(point.x, point.z, radius, actor)) return false;
  }
  return true;
}

function findDoctorPath(from, to, radius = DOCTOR_R, actor = 'doctor') {
  // Left-side cabinets extend to x=-8 (and the café farther left). The old
  // -5.7 limit cut surgery in half and made valid targets unreachable.
  const step = actor === 'guide' ? 0.5 : 0.25, minX = -11.7, maxX = 9.7, minZ = -10.7, maxZ = 17.9;
  const cols = Math.round((maxX - minX) / step) + 1;
  const rows = Math.round((maxZ - minZ) / step) + 1;
  const toCell = p => ({ x: Math.round((p.x - minX) / step), z: Math.round((p.z - minZ) / step) });
  const toWorld = c => new THREE.Vector3(minX + c.x * step, 0, minZ + c.z * step);
  const clampCell = c => ({ x: THREE.MathUtils.clamp(c.x, 0, cols - 1), z: THREE.MathUtils.clamp(c.z, 0, rows - 1) });
  const start = clampCell(toCell(from));
  let goal = clampCell(toCell(to));
  const key = c => `${c.x},${c.z}`;
  const free = c => c.x >= 0 && c.x < cols && c.z >= 0 && c.z < rows && !isBlocked(toWorld(c).x, toWorld(c).z, radius, actor);
  if (!free(goal)) {
    let found = null;
    for (let radius = 1; radius < 10 && !found; radius++) {
      for (let dz = -radius; dz <= radius && !found; dz++) for (let dx = -radius; dx <= radius; dx++) {
        const candidate = { x: goal.x + dx, z: goal.z + dz };
        if (free(candidate)) { found = candidate; break; }
      }
    }
    if (!found) return [];
    goal = found;
  }
  const open = [{ ...start, g: 0, f: 0 }], came = new Map(), best = new Map([[key(start), 0]]);
  const dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  while (open.length) {
    open.sort((a, b) => a.f - b.f);
    const current = open.shift();
    if (current.x === goal.x && current.z === goal.z) {
      const path = [];
      let cell = current;
      while (cell) { path.push(toWorld(cell)); cell = came.get(key(cell)); }
      path.reverse();
      path.shift();
      // Сгладить путь: из клеток A* остаются только точки, между которыми
      // можно пройти по прямой. Так NPC не делает «лесенку» и не пятится назад.
      const smooth = [];
      let cursor = from.clone();
      let index = 0;
      while (index < path.length) {
        let farthest = index;
        for (let candidate = path.length - 1; candidate >= index; candidate--) {
          if (clearPath(cursor, path[candidate], radius, actor)) { farthest = candidate; break; }
        }
        smooth.push(path[farthest]);
        cursor = path[farthest];
        index = farthest + 1;
      }
      return smooth;
    }
    for (const [dx, dz] of dirs) {
      const next = { x: current.x + dx, z: current.z + dz };
      if (!free(next)) continue;
      if (dx && dz && (!free({ x: current.x + dx, z: current.z }) || !free({ x: current.x, z: current.z + dz }))) continue;
      const g = current.g + (dx && dz ? Math.SQRT2 : 1), nextKey = key(next);
      if (g >= (best.get(nextKey) ?? Infinity)) continue;
      best.set(nextKey, g); came.set(nextKey, current);
      const h = Math.abs(next.x - goal.x) + Math.abs(next.z - goal.z);
      open.push({ ...next, g, f: g + h });
    }
  }
  return [];
}

// ── CHARACTER ─────────────────────────────────────────────────────────────────
const player = new THREE.Group();
player.position.set(0, 0, -6);
scene.add(player);

// ── PLAYER FINERY: one movement, one aura and one companion ─────────────────
const COSMETIC_DEFS=[
  {id:'rollers',category:'movement',source:'task',uiIcon:'Textures/ui/customization/icons/roller-skates.webp',name:'Ролики',bonus:'+5% скорости',file:'RollerSkates.glb',scale:.55,lift:.14},
  {id:'skateboard',category:'movement',source:'task',uiIcon:'Textures/ui/customization/icons/skateboard.webp',name:'Скейтборд',bonus:'+8% скорости',file:'Skateboard.glb',scale:.88,lift:.20},
  {id:'scooter',category:'movement',source:'daily',uiIcon:'Textures/ui/customization/icons/medical-scooter.webp',name:'Медсамокат',bonus:'+12% скорости',file:'MedicalScooter.glb',scale:.80,lift:.18},
  {id:'cloud',category:'aura',source:'task',uiIcon:'Textures/ui/customization/icons/care-cloud.webp',name:'Облачко',bonus:'+8% лечения игроком',file:'CareCloud.glb',scale:.72,offset:[0,2.55,0]},
  {id:'hearts',category:'aura',source:'event',uiIcon:'Textures/ui/customization/icons/care-hearts.webp',name:'Сердечки',bonus:'Врачи рядом лечат на 5% быстрее',file:'CareHearts.glb',scale:.86,offset:[0,2.38,0]},
  {id:'halo',category:'aura',source:'daily',uiIcon:'Textures/ui/customization/icons/medical-halo.webp',name:'Медицинский нимб',bonus:'+5% к доходу',file:'MedicalHalo.glb',scale:.76,offset:[0,2.48,0]},
  {id:'vacuum',category:'companion',source:'task',uiIcon:'Textures/ui/customization/icons/robot-vacuum.webp',name:'Робот-пылесос',bonus:'+35% радиуса монет',file:'RobotVacuum.glb',scale:.72,hover:.03},
  {id:'medkit',category:'companion',source:'task',uiIcon:'Textures/ui/customization/icons/flying-medkit.webp',name:'Летающая аптечка',bonus:'+5% к скорости лечения',file:'FlyingMedkit.glb',scale:.74,hover:.92},
  {id:'drone',category:'companion',source:'task',uiIcon:'Textures/ui/customization/icons/medical-drone.webp',name:'Медицинский дрон',bonus:'+5% к скорости лечения врачей',file:'MedicalDrone.glb',scale:.70,hover:1.12},
];
const equippedCosmetics={movement:null,aura:null,companion:null,...hospitalSave.equippedCosmetics};
const unlockedCosmetics=new Set(hospitalSave.unlockedCosmetics||[]);
hospitalSave.unlockedCosmetics=[...unlockedCosmetics];
window.unlockedCosmetics=unlockedCosmetics;
function unlockHospitalCosmetic(id,showUi=true,source='progression'){
  const def=COSMETIC_DEFS.find(item=>item.id===id);if(!def||unlockedCosmetics.has(id))return false;
  unlockedCosmetics.add(id);hospitalSave.unlockedCosmetics=[...unlockedCosmetics];
  syncCosmeticModels();window.renderHospitalCustomization?.();saveGame();
  window.trackHospitalEvent?.('cosmetic_unlocked',{cosmetic:id,category:def.category,source});
  return true;
}
window.unlockHospitalCosmetic=unlockHospitalCosmetic;
// Seven-day login streak is persisted separately from the temporary test save.
const DAILY_REWARD_KEY='hospital-daily-rewards-v2';
const DAILY_REWARDS=[{coins:5},{cosmetic:'halo'},{coins:8},{coins:10},{coins:12},{coins:15},{cosmetic:'scooter'}];
let dailyRewardState=(()=>{try{return JSON.parse(window.HospitalPlatform?.getStorage?.(DAILY_REWARD_KEY)||window.localStorage?.getItem?.(DAILY_REWARD_KEY)||'null')||{firstSeenDate:null,lastClaimDate:null,streak:0};}catch(_){return{firstSeenDate:null,lastClaimDate:null,streak:0};}})();
function saveDailyRewardState(){try{const value=JSON.stringify(dailyRewardState);if(window.HospitalPlatform?.kind!=='youtube')try{window.localStorage?.setItem?.(DAILY_REWARD_KEY,value);}catch(error){console.warn('[Save] Local daily-reward write failed',error);}window.HospitalPlatform?.saveStorage?.(DAILY_REWARD_KEY,value)?.catch?.(error=>console.warn('[Save] Platform daily-reward write failed',error));}catch(error){console.warn('[Save] Daily-reward serialization failed',error);}}
const dailyRewardWasKnown=!!dailyRewardState.firstSeenDate;
const localDateKey=(date=new Date())=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const dateIndex=key=>{const [y,m,d]=String(key||'').split('-').map(Number);return Number.isFinite(y)?Math.floor(Date.UTC(y,m-1,d)/86400000):null;};
if(!dailyRewardState.firstSeenDate){dailyRewardState.firstSeenDate=localDateKey();saveDailyRewardState();}
let dailyRewardClaim=null,dailyRewardVisible=false;
function currentDailyClaim(){const today=localDateKey();if(dailyRewardState.lastClaimDate===today)return null;const previous=dateIndex(dailyRewardState.lastClaimDate),now=dateIndex(today),consecutive=previous!==null&&previous===now-1;return{day:consecutive?((dailyRewardState.streak||0)>=7?1:(dailyRewardState.streak||0)+1):1,date:today};}
function renderDailyReward(){
  const grid=document.getElementById('daily-grid');if(!grid||!dailyRewardClaim)return;grid.innerHTML='';
  DAILY_REWARDS.forEach((reward,index)=>{const day=index+1,el=document.createElement('div');el.className=`daily-day${day===dailyRewardClaim.day?' today':''}${day<dailyRewardClaim.day?' claimed':''}${day===7?' last':''}`;const icon=reward.cosmetic?(COSMETIC_DEFS.find(item=>item.id===reward.cosmetic)?.uiIcon||''):'Textures/ui/CoinIcon-v1.webp';const label=reward.cosmetic?window.t?.(`cosmetics.${reward.cosmetic}`,reward.cosmetic):window.tf?.('coinsCount',{count:reward.coins},`${reward.coins} coins`);el.innerHTML=`<div class="daily-day-num">${window.t?.('day','Day')} ${day}</div><img class="daily-day-icon" src="${icon}" alt=""><div class="daily-day-value">${label}</div>`;if(day===dailyRewardClaim.day)el.addEventListener('click',()=>{if(el.classList.contains('redeeming'))return;el.classList.add('redeeming');setTimeout(claimDailyReward,620);});grid.appendChild(el);});
}
function showDailyReward(){const claim=currentDailyClaim(),panel=document.getElementById('daily-reward');if(!claim||!panel||dailyRewardVisible)return;dailyRewardClaim=claim;dailyRewardVisible=true;renderDailyReward();panel.classList.add('show');panel.setAttribute('aria-hidden','false');window.trackHospitalEvent?.('daily_reward_shown',{day:claim.day});}
function claimDailyReward(){if(!dailyRewardClaim)return;const reward=DAILY_REWARDS[dailyRewardClaim.day-1];if(reward.coins){playerCoins+=reward.coins;updateCoinHud();window.queueCoinSound?.(1);}if(reward.cosmetic)unlockHospitalCosmetic(reward.cosmetic,true,'daily_reward');dailyRewardState.lastClaimDate=dailyRewardClaim.date;dailyRewardState.streak=dailyRewardClaim.day;saveDailyRewardState();window.trackHospitalEvent?.('daily_reward_claimed',{day:dailyRewardClaim.day,reward:reward.cosmetic||'coins',amount:reward.coins||1});dailyRewardClaim=null;dailyRewardVisible=false;const panel=document.getElementById('daily-reward');panel?.classList.remove('show');panel?.setAttribute('aria-hidden','true');saveGame();}
window.maybeShowDailyReward=(therapistJustBuilt=false)=>{if(!currentDailyClaim())return;if(!dailyRewardWasKnown&&!therapistJustBuilt&&(hospitalSave.roomLevels.roomA||0)<1)return;setTimeout(showDailyReward,therapistJustBuilt?700:2000);};
window.maybeShowDailyReward(false);
const careRushEventState=hospitalSave.careRushEvent;
window.careRushEventState=careRushEventState;
function startCareRushEvent(){
  if(careRushEventState.active||careRushEventState.progress>=50)return;
  careRushEventState.active=true;careRushEventState.endsAt=Date.now()+4*60*60*1000;careRushEventState.progress=0;careRushEventState.claimed=[];
  window.renderCareRushEvent?.();saveGame();
}
function expireCareRushEvent(){careRushEventState.active=false;window.renderCareRushEvent?.();saveGame();}
function recordCareRushTreatment(){
  if(!careRushEventState.active)return;
  if(Date.now()>=careRushEventState.endsAt){expireCareRushEvent();return;}
  careRushEventState.progress=Math.min(50,(careRushEventState.progress||0)+1);
  const claimed=new Set(careRushEventState.claimed||[]);
  if(careRushEventState.progress>=10&&!claimed.has(10)){claimed.add(10);playerCoins+=30;updateCoinHud();}
  if(careRushEventState.progress>=30&&!claimed.has(30)){claimed.add(30);unlockHospitalCosmetic('hearts',true,'care_rush');}
  if(careRushEventState.progress>=50&&!claimed.has(50)){claimed.add(50);playerCoins+=50;updateCoinHud();}
  careRushEventState.claimed=[...claimed];window.renderCareRushEvent?.();saveGame();
}
window.startCareRushEvent=startCareRushEvent;window.expireCareRushEvent=expireCareRushEvent;window.recordCareRushTreatment=recordCareRushTreatment;
const cosmeticRoots=new Map();
let playerVisualModel=null,playerVisualBaseRotationY=0,cosmeticTime=0;
let cosmeticSteerDelta=0;
const cosmeticCooldowns={trail:0,heart:0,rain:0,lightning:0,halo:0};
const companionMotion={initialized:false,floor:1,velocity:new THREE.Vector3(),position:new THREE.Vector3()};
const rollerFeet=[];
const cosmeticParticles=[];
window.COSMETIC_DEFS=COSMETIC_DEFS;window.equippedCosmetics=equippedCosmetics;
function cosmeticEquipped(id){return Object.values(equippedCosmetics).includes(id);}
function cosmeticPlayerActionMultiplier(){return (cosmeticEquipped('cloud')?1.08:1)*(cosmeticEquipped('medkit')?1.05:1);}
function cosmeticRegistrationMultiplier(){return 1;}
let cosmeticIncomeRemainder=0;
function applyCosmeticIncomeBonus(amount){
  if(!cosmeticEquipped('halo'))return amount;
  cosmeticIncomeRemainder+=amount*.05;
  const wholeBonus=Math.floor(cosmeticIncomeRemainder);
  cosmeticIncomeRemainder-=wholeBonus;
  return amount+wholeBonus;
}
function cosmeticMovementMultiplier(carryingBox=false,carryingStretcher=false){
  let value=1;
  if(cosmeticEquipped('skateboard'))value*=1.08;
  if(cosmeticEquipped('scooter'))value*=1.12;
  if(cosmeticEquipped('rollers'))value*=1.05;
  return value;
}
function nearbyDoctorCosmeticMultiplier(pos){
  let value=cosmeticEquipped('drone')?1.05:1;
  if(cosmeticEquipped('hearts')&&pos&&Math.hypot(player.position.x-pos.x,player.position.z-pos.z)<4.2)value*=1.05;
  return value;
}
function syncCosmeticModels(){
  for(const def of COSMETIC_DEFS){
    const root=cosmeticRoots.get(def.id);if(!root)continue;
    root.visible=equippedCosmetics[def.category]===def.id&&def.id!=='hearts';
  }
  rollerFeet.forEach(root=>{root.visible=equippedCosmetics.movement==='rollers';});
  companionMotion.initialized=false;
}
window.equipHospitalCosmetic=id=>{
  const def=COSMETIC_DEFS.find(item=>item.id===id);if(!def)return;
  const unequipped=equippedCosmetics[def.category]===id;
  equippedCosmetics[def.category]=unequipped?null:id;
  hospitalSave.equippedCosmetics={...equippedCosmetics};
  window.trackHospitalEvent?.(unequipped?'cosmetic_unequipped':'cosmetic_equipped',{cosmetic:id,category:def.category});
  syncCosmeticModels();window.renderHospitalProfile?.();window.renderHospitalCustomization?.();saveGame();
};
function initHospitalCosmetics(){
  const cosmeticLoader=new THREE.GLTFLoader();
  if(typeof MeshoptDecoder!=='undefined')cosmeticLoader.setMeshoptDecoder(MeshoptDecoder);
  for(const def of COSMETIC_DEFS)cosmeticLoader.load(`Models/cosmetics/${def.file}?v=6`,gltf=>{
    const root=gltf.scene;root.name=`Cosmetic_${def.id}`;root.scale.setScalar(def.scale||1);
    // Blender's forward axis maps opposite to the character's +Z direction.
    // The board is symmetric, but the scooter has a front handlebar.
    if(def.id==='scooter')root.rotation.y=Math.PI;
    root.traverse(node=>{if(node.isMesh){node.castShadow=false;node.receiveShadow=false;}});
    if(def.id==='rollers'){
      // RollerSkates.glb is one boot. Only the two foot-bound clones belong in
      // the scene; adding `root` as well produced the large inverted pair under
      // the player's body.
      root.visible=false;cosmeticRoots.set(def.id,root);
      for(const side of ['L','R']){
        const skate=gltf.scene.clone(true);skate.name=`Roller_${side}`;skate.scale.setScalar(def.scale||1);player.add(skate);rollerFeet.push(skate);
        const wheelMixer=new THREE.AnimationMixer(skate);
        gltf.animations.forEach(clip=>wheelMixer.clipAction(clip).play());
        skate.userData.wheelMixer=wheelMixer;
      }
    }else if(def.category==='companion'){
      scene.add(root);cosmeticRoots.set(def.id,root);
    }else{
      const offset=def.offset||[0,0,0];root.position.set(offset[0],offset[1],offset[2]);player.add(root);cosmeticRoots.set(def.id,root);
    }
    syncCosmeticModels();
  },undefined,error=>console.error(`Cosmetic ${def.id}`,error));
  const heartShape=new THREE.Shape();heartShape.moveTo(0,.18);heartShape.bezierCurveTo(-.32,.48,-.62,.08,0,-.45);heartShape.bezierCurveTo(.62,.08,.32,.48,0,.18);heartShape.closePath();
  const geometries={spark:new THREE.SphereGeometry(.045,7,6),trail:new THREE.CircleGeometry(.14,12),heart:new THREE.ShapeGeometry(heartShape,5),rain:new THREE.BoxGeometry(.025,.20,.025)};
  for(let i=0;i<52;i++){
    const particle=new THREE.Group();
    for(const [kind,geometry] of Object.entries(geometries)){
      const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide}));mesh.name=kind;mesh.visible=false;if(kind==='trail')mesh.rotation.x=-Math.PI/2;particle.add(mesh);
    }
    particle.visible=false;particle.userData.alive=false;scene.add(particle);cosmeticParticles.push(particle);
  }
}
function emitCosmeticParticle(kind='spark',color=0x65e6ed,position=null,velocity=null,life=.75,scale=1){
  const particle=cosmeticParticles.find(item=>!item.userData.alive);if(!particle)return;
  particle.children.forEach(mesh=>{mesh.visible=mesh.name===kind;mesh.material.color.setHex(color);mesh.material.opacity=.85;});
  particle.visible=true;particle.scale.setScalar(scale);particle.userData.alive=true;particle.userData.life=0;particle.userData.max=life;particle.userData.kind=kind;
  particle.userData.velocity=(velocity||new THREE.Vector3(0,.4,0)).clone();particle.position.copy(position||player.position);
}
function applyCosmeticPlayerPose(isMoving,blocked){
  if(!playerVisualModel||blocked)return;
  const movement=equippedCosmetics.movement;
  // Always build the cosmetic pose from the authored rig rest pose. The old
  // multiply-on-current implementation accumulated tiny deltas on bones that
  // Idle did not key, making the torso spin around after several seconds.
  const bend=(name,x,y,z)=>{const bone=playerVisualModel.getObjectByName(name),base=playerRigRest?.[name];if(bone&&base)bone.quaternion.copy(base).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x,y,z)));};
  if(movement==='skateboard'){
    const sway=isMoving?Math.sin(cosmeticTime*3.4)*.06:0;
    const phase=(cosmeticTime%1.8)/1.8;
    const push=isMoving&&phase<.62?Math.sin(phase/.62*Math.PI):0;
    const recovery=isMoving&&phase>=.62?Math.sin((phase-.62)/.38*Math.PI):0;
    bend('pelvis',.05,0,sway);bend('spine',.12,0,-sway*.6);
    // Rider faces sideways: local lateral motion is the deck's travel axis.
    bend('neck',0,-.45,0);bend('head',-.04,-.85+THREE.MathUtils.clamp(cosmeticSteerDelta,-.3,.3),0);
    bend('thigh.L',.24,0,.06);bend('shin.L',-.25,0,0);
    bend('thigh.R',.16+recovery*.35,0,-.08-push*.48);bend('shin.R',-.12-recovery*.65,0,0);
    bend('upper_arm.L',-.22,0,.72+sway);bend('upper_arm.R',-.22,0,-.72+sway);
  }else if(movement==='scooter'){
    const push=isMoving?(Math.sin(cosmeticTime*5)*.5+.5):0,rock=Math.sin(cosmeticTime*2.4)*.035;
    const steer=THREE.MathUtils.clamp(cosmeticSteerDelta,-.8,.8);
    bend('pelvis',.03+rock*.35,-steer*.12,0);bend('spine',.13+rock,steer*.20,0);bend('chest',.04,steer*.16,0);bend('head',-.03,steer*.55,0);
    // Compact forward reach: hands stay close to the two grips rather than
    // stretching sideways like the box-carry animation.
    bend('upper_arm.L',-.54,0,.11);bend('upper_arm.R',-.54,0,-.11);
    bend('forearm.L',-.72,0,.04);bend('forearm.R',-.72,0,-.04);
    bend('thigh.L',.20,0,0);bend('shin.L',-.24,0,0);bend('thigh.R',.20+push*.18,0,0);bend('shin.R',-.22-push*.28,0,0);
  }else if(movement==='rollers'){
    const stride=isMoving?Math.sin(cosmeticTime*4.4):0;
    bend('pelvis',.06,0,stride*.055);bend('spine',.11,0,-stride*.04);
    // Alternate the complete legs with the two moving skates. The stronger
    // hip/knee motion makes the feet visibly push rather than hovering while
    // only the roller meshes slide underneath them.
    bend('thigh.L',.18+stride*.46,0,.10+Math.max(0,stride)*.24);bend('shin.L',-.22-Math.max(0,-stride)*.52,0,0);bend('foot.L',.06-stride*.18,0,0);
    bend('thigh.R',.18-stride*.46,0,-.10-Math.max(0,-stride)*.24);bend('shin.R',-.22-Math.max(0,stride)*.52,0,0);bend('foot.R',.06+stride*.18,0,0);
    bend('upper_arm.L',-.18,0,.38-stride*.18);bend('upper_arm.R',-.18,0,-.38-stride*.18);
  }
}
function updateRollerFeet(){
  if(rollerFeet.length<2||!playerVisualModel)return;
  rollerFeet.forEach((skate,index)=>{
    if(!skate)return;
    // This character export stores both foot-bone origins at (0, 0, 0), so
    // getWorldPosition() puts both skates on top of each other. Use the actual
    // left/right footwear anchors and reproduce the skating stride explicitly.
    const stride=moving?Math.sin(cosmeticTime*4.4)*.075:0;
    skate.position.set(index===0?-.13:.13,.015,index===0?stride:-stride);
    // The exported roller faces backwards relative to the character rig.
    // Rotate both boots by 180 degrees, retaining only a subtle toe-out while
    // skating so the feet still feel alive.
    const turn=moving?Math.sin(cosmeticTime*4.4):0;
    skate.rotation.set(0,Math.PI+(index===0?-.04-Math.max(0,turn)*.06:.04+Math.max(0,-turn)*.06),0);
  });
}
function updateCosmeticCompanion(dt,blocked){
  const id=equippedCosmetics.companion,def=COSMETIC_DEFS.find(item=>item.id===id),root=cosmeticRoots.get(id);if(!def||!root)return;
  const activeScene=elevatorFloor===2&&upstairsScene?upstairsScene:scene;if(root.parent!==activeScene){activeScene.add(root);companionMotion.initialized=false;}
  const side=1.02,behind=-1.05,angle=player.rotation.y;
  const target=new THREE.Vector3(player.position.x+Math.cos(angle)*side+Math.sin(angle)*behind,def.hover||.03,player.position.z-Math.sin(angle)*side+Math.cos(angle)*behind);
  if(!companionMotion.initialized||companionMotion.floor!==elevatorFloor||root.position.distanceTo(target)>7){root.position.copy(target);companionMotion.position.copy(target);companionMotion.velocity.set(0,0,0);companionMotion.initialized=true;companionMotion.floor=elevatorFloor;}
  const desired=target.clone().sub(root.position).multiplyScalar(5.2);companionMotion.velocity.lerp(desired,1-Math.exp(-5*dt));root.position.addScaledVector(companionMotion.velocity,dt);
  root.position.y=(def.hover||.03)+(id==='vacuum'?0:Math.sin(cosmeticTime*3.4)*.08);
  const face=Math.atan2(player.position.x-root.position.x,player.position.z-root.position.z);root.rotation.y+=Math.atan2(Math.sin(face-root.rotation.y),Math.cos(face-root.rotation.y))*(1-Math.exp(-7*dt));
  if(id==='vacuum'&&companionMotion.velocity.lengthSq()>.02)root.rotation.z=Math.sin(cosmeticTime*8)*.025;
  if(id==='drone')root.traverse(node=>{if(node.name.startsWith('Rotor'))node.rotation.y+=dt*12;});
}
function updateHospitalCosmetics(dt,isMoving,blocked=false){
  cosmeticTime+=dt;
  const movementDef=COSMETIC_DEFS.find(item=>item.id===equippedCosmetics.movement);
  for(const def of COSMETIC_DEFS){
    const root=cosmeticRoots.get(def.id);if(!root)continue;
    const equipped=equippedCosmetics[def.category]===def.id;
    root.visible=equipped&&!openingTutorialActive&&def.id!=='hearts'&&(def.category!=='movement'||(!blocked&&def.id!=='rollers'));
    if(!root.visible)continue;
    if(def.category==='aura'){root.rotation.y+=dt*.45;root.position.y=(def.offset?.[1]||2.4)+Math.sin(cosmeticTime*2.2)*.055;}
    if(isMoving&&def.category==='movement')root.traverse(node=>{if(node.name.includes('wheel')||node.name.includes('Wheel'))node.rotation.x+=dt*13;});
  }
  rollerFeet.forEach(root=>{root.visible=equippedCosmetics.movement==='rollers'&&!openingTutorialActive&&!blocked;if(isMoving&&root.visible)root.traverse(node=>{if(node.name.includes('wheel')||node.name.includes('Wheel'))node.rotation.x+=dt*14;});});updateRollerFeet();updateCosmeticCompanion(dt,blocked);
  if(playerVisualModel){
    if(!playerSitting)playerVisualModel.position.y=movementDef&&!blocked?(movementDef.lift||0):0;
    // A skateboard rider stands across the deck while the board itself keeps
    // pointing along the path of travel.
    playerVisualModel.rotation.y=playerVisualBaseRotationY+(equippedCosmetics.movement==='skateboard'&&!blocked?Math.PI/2:0);
  }
  applyCosmeticPlayerPose(isMoving,blocked);
  for(const skate of rollerFeet)if(skate.visible&&isMoving)skate.userData.wheelMixer?.update(dt);
  // Resolve footwear after the current pose, including all parent matrices.
  player.updateMatrixWorld(true);updateRollerFeet();
  Object.keys(cosmeticCooldowns).forEach(key=>cosmeticCooldowns[key]-=dt);
  if(isMoving&&!blocked&&equippedCosmetics.movement&&cosmeticCooldowns.trail<=0){
    const angle=player.rotation.y,backX=-Math.sin(angle),backZ=-Math.cos(angle),sideX=Math.cos(angle),sideZ=-Math.sin(angle);
    const colors=[0xb9c2c7,0xe5e8e8];
    for(let i=0;i<2;i++){const side=i?-.16:.16,pos=new THREE.Vector3(player.position.x+backX*.48+sideX*side,.065,player.position.z+backZ*.48+sideZ*side);emitCosmeticParticle('trail',colors[i],pos,new THREE.Vector3(backX*.18,.015,backZ*.18),.72,1.05);}
    cosmeticCooldowns.trail=.045;
  }
  if(cosmeticEquipped('hearts')&&cosmeticCooldowns.heart<=0){
    const a=Math.random()*Math.PI*2,r=.38+Math.random()*.42,pos=new THREE.Vector3(player.position.x+Math.cos(a)*r,.08+Math.random()*.20,player.position.z+Math.sin(a)*r);
    emitCosmeticParticle('heart',Math.random()>.35?0xff4f91:0xff8cc0,pos,new THREE.Vector3(Math.cos(a)*.08,.72+Math.random()*.22,Math.sin(a)*.08),1.15,.42+Math.random()*.25);cosmeticCooldowns.heart=.09;
  }
  if(cosmeticEquipped('cloud')){
    if(cosmeticCooldowns.rain<=0){const pos=new THREE.Vector3(player.position.x+(Math.random()-.5)*.65,2.25+Math.random()*.16,player.position.z+(Math.random()-.5)*.45);emitCosmeticParticle('rain',0x58d9ff,pos,new THREE.Vector3(0,-2.1,0),.82,.75);cosmeticCooldowns.rain=.055;}
    if(cosmeticCooldowns.lightning<=0){for(let i=0;i<4;i++){const pos=new THREE.Vector3(player.position.x+(Math.random()-.5)*.3,2.2-i*.18,player.position.z);emitCosmeticParticle('spark',0xffe45c,pos,new THREE.Vector3((Math.random()-.5)*.12,-.55,0),.25,1.15);}cosmeticCooldowns.lightning=1.35+Math.random()*1.1;}
  }
  if(cosmeticEquipped('halo')&&cosmeticCooldowns.halo<=0){const a=Math.random()*Math.PI*2,pos=new THREE.Vector3(player.position.x+Math.cos(a)*.38,2.35+Math.sin(a)*.10,player.position.z+Math.sin(a)*.38);emitCosmeticParticle('spark',0xffd85a,pos,new THREE.Vector3(Math.cos(a)*.16,.22,Math.sin(a)*.16),.7,.8);cosmeticCooldowns.halo=.13;}
  const activeScene=elevatorFloor===2&&upstairsScene?upstairsScene:scene;
  for(const particle of cosmeticParticles){
    if(particle.parent!==activeScene)activeScene.add(particle);
    if(!particle.userData.alive)continue;particle.userData.life+=dt;const p=particle.userData.life/particle.userData.max;
    if(p>=1){particle.userData.alive=false;particle.visible=false;continue;}
    particle.position.addScaledVector(particle.userData.velocity,dt);particle.userData.velocity.multiplyScalar(Math.exp(-1.1*dt));
    const mesh=particle.children.find(child=>child.visible);if(mesh){mesh.material.opacity=(1-p)*.86;if(particle.userData.kind==='heart')particle.quaternion.copy(camera.quaternion);}
    particle.scale.multiplyScalar(1+dt*(particle.userData.kind==='rain'?-.10:.28));
  }
}

// Soft character grounding copied from the cafe game. A cheap blob shadow is
// clearer on both the blue floors and the outdoor background than real-time
// shadow maps, while the tiny pooled puffs give each step a little weight.
const playerBlobShadow = new THREE.Mesh(
  new THREE.CircleGeometry(.38, 16),
  new THREE.MeshBasicMaterial({
    color:0x000000, transparent:true, opacity:.38, depthWrite:false,
    polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1
  })
);
playerBlobShadow.rotation.x=-PI2;
playerBlobShadow.position.y=.055;
playerBlobShadow.renderOrder=1;
scene.add(playerBlobShadow);

const playerStepDust=[];
let playerStepDustCooldown=0;
for(let i=0;i<3;i++){
  const puff=new THREE.Mesh(
    new THREE.SphereGeometry(.18,6,6),
    new THREE.MeshBasicMaterial({color:0xd4b896,transparent:true,opacity:0,depthWrite:false})
  );
  puff.visible=false;puff.userData.stepDustAlive=false;
  scene.add(puff);playerStepDust.push(puff);
}
function spawnPlayerStepDust(){
  const puff=playerStepDust.find(item=>!item.userData.stepDustAlive);if(!puff)return;
  const angle=player.rotation.y;
  puff.position.set(player.position.x-Math.sin(angle)*.45,.08,player.position.z-Math.cos(angle)*.45);
  puff.material.opacity=.55;puff.scale.setScalar(1);puff.visible=true;
  Object.assign(puff.userData,{stepDustAlive:true,stepDustLife:0,stepDustMaxLife:.55,stepDustVelocityY:.018});
}
function updatePlayerGroundEffects(dt,isWalking){
  const activeScene=elevatorFloor===2&&upstairsScene?upstairsScene:scene;
  if(playerBlobShadow.parent!==activeScene)activeScene.add(playerBlobShadow);
  playerBlobShadow.position.set(player.position.x,.055,player.position.z-.035);
  playerBlobShadow.visible=!openingTutorialActive;
  if(openingTutorialActive){
    for(const puff of playerStepDust){puff.userData.stepDustAlive=false;puff.visible=false;}
    playerStepDustCooldown=0;return;
  }
  if(isWalking){
    playerStepDustCooldown-=dt;
    if(playerStepDustCooldown<=0){spawnPlayerStepDust();playerStepDustCooldown=.35;}
  }else playerStepDustCooldown=0;
  for(const puff of playerStepDust){
    if(puff.parent!==activeScene)activeScene.add(puff);
    if(!puff.userData.stepDustAlive)continue;
    puff.userData.stepDustLife+=dt;
    const progress=puff.userData.stepDustLife/puff.userData.stepDustMaxLife;
    if(progress>=1){puff.userData.stepDustAlive=false;puff.visible=false;continue;}
    puff.position.y+=puff.userData.stepDustVelocityY;
    puff.userData.stepDustVelocityY*=.88;
    puff.material.opacity=(1-progress)*.55;
    puff.scale.multiplyScalar(1+dt*1.2);
  }
}

const keys  = new Set();
const vel   = new THREE.Vector3();
const clock = new THREE.Clock();
let mixer, idle, run, active, moving = false, ready = false;
let playerIdleClip = null, playerSitClip = null, visitorLieSourceClip = null, playerRigRest = null, residentRigRest = null, playerCarryClip = null, playerCarryWalkClip = null, playerSitAction = null, playerCarryAction = null, playerCarryWalkAction = null, playerSitting = false;
function makeVisitorHospitalClip(pose,model){
  const cafeRig=!!model?.getObjectByName('Hips');
  if(pose==='Idle')return cafeRig?retargetHospitalClipToCafe(playerIdleClip,'Idle',model,playerRigRest):playerIdleClip;
  if(pose==='Lie')return cafeRig?retargetHospitalClipToCafe(visitorLieSourceClip,'Lie',model,residentRigRest):visitorLieSourceClip;
  return null;
}
function refreshVisitorHospitalClips(){
  const introIdle=makeVisitorHospitalClip('Idle',introPatientModel),introLie=makeVisitorHospitalClip('Lie',introPatientModel);
  if(introPatientMixer&&introIdle&&!introPatientIdle){introPatientIdle=introPatientMixer.clipAction(introIdle);introPatientIdle.play();introPatientPose='idle';}
  if(introPatientMixer&&introLie&&!introPatientLie)introPatientLie=introPatientMixer.clipAction(introLie);
  for(const visitor of visitors){
    const idleClip=makeVisitorHospitalClip('Idle',visitor.model),lieClip=makeVisitorHospitalClip('Lie',visitor.model);
    if(visitor.mixer&&idleClip&&!visitor.idleAction)visitor.idleAction=visitor.mixer.clipAction(idleClip);
    if(visitor.mixer&&lieClip&&!visitor.lieAction)visitor.lieAction=visitor.mixer.clipAction(lieClip);
  }
}
let playerSeatTransition = null;
let playerChairExitLock = false;
let playerMovePressSerial = 0, playerSitPressSerial = 0;
let hudProjectionTimer = 0;
let playerSeatExitArmed = false;
const THERAPIST_DOCTOR_CHAIR = new THREE.Vector3(9.25, 0, -0.45);
const THERAPIST_CHAIR_RY = -PI2;
const LAB_DOCTOR_CHAIR = new THREE.Vector3(8.35, 0, 5.35);
const LAB_CHAIR_RY = PI2;
const NEURO_DOCTOR_CHAIR = new THREE.Vector3(9.60, 0, 10.10);
// This chair is mirrored across the desk, so its seated direction is reversed.
const NEURO_CHAIR_RY = -PI2;
const SURGERY_DOCTOR_CHAIR = new THREE.Vector3(-5.95, 0, 4.00);
const SURGERY_CHAIR_RY = PI2;
const OPHTHO_DOCTOR_CHAIR = new THREE.Vector3(-6.65, 0, 9.48);
const OPHTHO_CHAIR_RY = 0;
const DENTIST_DOCTOR_CHAIR = new THREE.Vector3(-6.15, 0, -0.82);
const DENTIST_DOCTOR_CHAIR_APPROACH = new THREE.Vector3(-6.15, 0, -1.42);
const DENTIST_CHAIR_RY = 0;
const PLAYER_SEATS = [
  // Upstairs cardiology desk chair. It uses the same sit transition as the
  // first-floor rooms and is available only after the room is built.
  // The visitor/player chair is the left chair beside the desk. The right
  // chair belongs to the cardiology doctor; using it for the player put the
  // avatar on the wrong side of the table.
  // Sit animation has a forward offset in the character rig; compensate at
  // the root so the hips land on the cushion instead of the back edge.
  { id: 'cardiology', pos: new THREE.Vector3(9.60, 0, 9.65), ry: -PI2, room: 'cardiology', floor: 2, sitRadius: 0.82, exitPos: new THREE.Vector3(9.60, 0, 10.35) },
  // X-ray: the workstation chair is opposite the patient chair and belongs
  // to the doctor/player. Patients use the doorway-side chair via ROOM_DEFS.
  // Screen-right X-ray chair is reserved for staff/player. The other chair is
  // the patient's consultation seat.
  { id: 'xray', pos: new THREE.Vector3(-6.65, 0, 15.00), ry: PI2, room: 'xray', floor: 2, sitRadius: 0.82, exitPos: new THREE.Vector3(-6.65, 0, 14.35) },
  { id: 'ultrasound', pos: new THREE.Vector3(-4.05, 0, 3.20), ry: PI2, room: 'ultrasound', floor: 2, sitRadius: 0.82, exitPos: new THREE.Vector3(-4.05, 0, 3.90) },
  // The examination chair beside the couch can also be used by the player.
  // It shares the exact work anchor used by the hired ultrasound doctor, so
  // the progress ring works from either seat without a hidden offset.
  { id: 'ultrasound-exam', pos: new THREE.Vector3(-7.25, 0, 6.35), ry: PI2, room: 'ultrasound', floor: 2, sitRadius: 0.82, exitPos: new THREE.Vector3(-7.25, 0, 5.55) },
  // ENT doctor chair at the lower-wall workstation.
  { id: 'ent', pos: new THREE.Vector3(8.20, 0, 3.75), ry: Math.PI, room: 'ent', floor: 2, sitRadius: 0.82, exitPos: new THREE.Vector3(8.20, 0, 4.45) },
  { id: 'therapist', pos: THERAPIST_DOCTOR_CHAIR, ry: THERAPIST_CHAIR_RY, room: 'roomA', exitPos: new THREE.Vector3(9.55, 0, -1.20) },
  { id: 'lab', pos: LAB_DOCTOR_CHAIR, ry: LAB_CHAIR_RY, room: 'lab', exitPos: new THREE.Vector3(8.35, 0, 4.62) },
  // The neurology chair is between the long desk and the wall. Its approach
  // trigger reaches the open end, then the sit action centres the player.
  {
    id: 'neurology', pos: NEURO_DOCTOR_CHAIR, ry: NEURO_CHAIR_RY,
    room: 'procedure', sitRadius: 0.88,
    // The desk and wall leave only one valid side for standing up.
    exitPos: new THREE.Vector3(9.35, 0, 10.92),
  },
  {
    id: 'surgery', pos: SURGERY_DOCTOR_CHAIR, ry: SURGERY_CHAIR_RY,
    room: 'therapist', sitRadius: 0.82,
    exitPos: new THREE.Vector3(-6.70, 0, 4.00),
  },
  {
    id: 'ophthalmology', pos: OPHTHO_DOCTOR_CHAIR, ry: OPHTHO_CHAIR_RY,
    room: 'ophthalmology', sitRadius: 0.82,
    exitPos: new THREE.Vector3(-7.45, 0, 9.48),
  },
  {
    id: 'dentist', pos: DENTIST_DOCTOR_CHAIR, ry: DENTIST_CHAIR_RY,
    // Use the same centre-distance trigger as the working chairs in the other
    // cabinets. The stool collider stops the player at the correct edge.
    room: 'dentist', sitRadius: 0.84,
    exitPos: new THREE.Vector3(-6.15, 0, -1.45),
  },
];
let playerSeat = null, playerLastSeat = null;
let doorLeft, doorRight, doorOpen = 0;
const SPEED = 4.5;

addEventListener('keydown', e => {
  if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight'].includes(e.code)) {
    e.preventDefault();
    if (!keys.has(e.code)) playerMovePressSerial++;
    keys.add(e.code);
  }
});
addEventListener('keyup', e => keys.delete(e.code));
function clearInput() { keys.clear(); vel.set(0, 0, 0); resetMobileJoystick(); }
addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); });

createVisitorLoader().load('Models/head_doctor/head_doctor_animated.glb?v=3', gltf => {
  const model = gltf.scene;
  playerVisualModel=model;
  playerVisualBaseRotationY=model.rotation.y;
  model.scale.setScalar(0.5);
  // Exported studio backdrop is not part of the character. Raising it while
  // sitting otherwise covers the hospital tiles with a 100-metre plane.
  model.traverse(o => { if (o.name === 'Studio_floor') o.visible = false; });
  player.add(model);
  model.traverse(o => { if (o.isMesh) o.castShadow = false; });
  mixer = new THREE.AnimationMixer(model);
  const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle');
  const runClip  = THREE.AnimationClip.findByName(gltf.animations, 'Run');
  const carryClip = THREE.AnimationClip.findByName(gltf.animations, 'Carry');
  const carryWalkClip = THREE.AnimationClip.findByName(gltf.animations, 'CarryWalk');
  if (!idleClip || !runClip) { fail('Анимации не найдены'); return; }
  playerIdleClip = idleClip;playerRigRest=captureRigRest(model);
  refreshVisitorHospitalClips();
  playerCarryClip = carryClip; playerCarryWalkClip = carryWalkClip;
  idle = mixer.clipAction(idleClip);
  run  = mixer.clipAction(runClip);
  playerCarryAction = carryClip ? mixer.clipAction(carryClip) : null;
  playerCarryWalkAction = carryWalkClip ? mixer.clipAction(carryWalkClip) : null;
  // Doctors may finish loading before the player. Replace any temporary
  // model-specific idle with the player's relaxed idle once it is available.
  for (const doctor of Object.values(autoDoctors)) {
    if (doctor.room === 'bakery') {
      continue;
    }
    const wasIdle = doctor.pose === 'Idle';
    if (doctor.idleAction) doctor.idleAction.stop();
    doctor.idleAction = doctor.mixer.clipAction(playerIdleClip);
    if (wasIdle) {
      doctor.pose = null;
      playDoctorPose(doctor, 'Idle');
    }
  }
  if (playerSitClip) playerSitAction = mixer.clipAction(playerSitClip);
  buildHospitalPrivacyRoof();
  idle.play(); active = idle; ready = true;window.hospitalGameReady=true;window.HospitalPlatform?.gameReady?.();initHospitalCosmetics();
}, undefined, () => fail('Не удалось загрузить модель.'));

// The player and visitors use the same named skeleton.  Reusing the player's
// Idle gives visitors the calm standing pose instead of the stiff NPC one;
// the visitor Sit clip is also compatible with the player skeleton.
createVisitorLoader().load('Models/npc/ResidentNPC.glb', gltf => {
  playerSitClip = THREE.AnimationClip.findByName(gltf.animations, 'Sit');
  visitorLieSourceClip = THREE.AnimationClip.findByName(gltf.animations, 'Lie');residentRigRest=captureRigRest(gltf.scene);
  if (mixer && playerSitClip) playerSitAction = mixer.clipAction(playerSitClip);
  refreshVisitorHospitalClips();
}, undefined, () => {});

function fail(msg) { console.error(msg); }

function therapistChairTaken() {
  if (playerSeat?.id === 'therapist') return true;
  const doctor = autoDoctors.roomA;
  return !!doctor && (doctor.workPose === 'Sit' || doctor.model.position.distanceTo(THERAPIST_DOCTOR_CHAIR) < 0.42);
}

function chairVisualOffset(room) {
  // The Sit clip puts the pelvis below every imported chair cushion. Keep a
  // room-specific vertical correction so the player rests on, rather than
  // inside, each chair model. The lab and upstairs seats are lower assets.
  const height = room === 'cardiology' ? 0.25
    : (room === 'xray' || room === 'ultrasound') ? 0.23
    : room === 'lab' ? 0.25
    : 0.18;
  return new THREE.Vector3(0, height, 0);
}

function trySeatPlayer() {
  if (playerSitting || playerSeatTransition) return false;
  const seat = PLAYER_SEATS
    .filter(item => (item.floor || 1) === elevatorFloor)
    .filter(item => (hospitalSave.roomLevels[item.room] || 0) >= 1)
    .map(item => {
      const trigger = item.approachPos || item.pos;
      return { ...item, distance: Math.hypot(player.position.x - trigger.x, player.position.z - trigger.z) };
    })
    .filter(item => item.distance <= (item.sitRadius || 0.78))
    .sort((a, b) => a.distance - b.distance)[0];
  if (!seat) return false;
  // After standing up, the player must leave the chair's immediate area before
  // another walk input may sit them down again.
  if (playerChairExitLock) return false;
  const doctor = autoDoctors[seat.room];
  const doctorOccupiesSeat = doctor && (
    doctor.model.position.distanceTo(seat.pos) < 0.55 ||
    (doctor.workPose === 'Sit' && doctor.target?.distanceTo(seat.pos) < 0.45)
  );
  const upstairsDoctor = seat.id === 'ultrasound-exam' ? upstairsUltrasoundDoctor : null;
  const upstairsDoctorState = upstairsDoctor?.userData?.upstairsDoctor;
  const upstairsDoctorOccupiesSeat = upstairsDoctor && (
    upstairsDoctor.position.distanceTo(seat.pos) < 0.55 ||
    (upstairsDoctorState?.task?.pose === 'Sit' && upstairsDoctorState.task.pos?.distanceTo(seat.pos) < 0.45)
  );
  if (doctorOccupiesSeat || upstairsDoctorOccupiesSeat) {
    // Let the doctor yield the chair first; the player can sit as soon as the
    // short sidestep finishes instead of sharing the same seat.
    doctor.yieldSeatForPlayer = true;
    return false;
  }
  playerSitting = true;
  playerSeat = seat;
  // The hired ENT doctor yields the workstation chair while the player uses it
  // and returns to the same seat after the player stands up.
  if (seat.id === 'ent') setEntDoctorSeatOccupied?.(false);
  playerSitPressSerial = playerMovePressSerial;
  playerSeatExitArmed = false;
  vel.set(0, 0, 0);
  playerSeatTransition = {
    elapsed: 0, duration: 0.38,
    // Keep the player root on the floor. The previous 0.32 Y offset moved the
    // whole player group while sitting, which made the room floor look as if
    // it had risen with the chair. The Sit clip already supplies the visual
    // seated height for the character mesh.
    from: player.position.clone(), to: new THREE.Vector3(seat.pos.x, 0, seat.pos.z),
    fromAngle: player.rotation.y, toAngle: seat.ry,
  };
  // Cardiology uses the same chair rig, but its imported seat is slightly
  // lower in the room. Offset only the character mesh during sitting; keep
  // the root and collider aligned to the chair like the first-floor seats.
  const playerVisual = player.children[0];
  if (playerVisual) {
    // Convert the room-space correction into the rotated character's space.
    playerVisual.position.copy(chairVisualOffset(seat.room).applyAxisAngle(new THREE.Vector3(0, 1, 0), -seat.ry));
  }
  if (playerSitAction) {
    playerSitAction.reset().setLoop(THREE.LoopOnce, 1);
    playerSitAction.clampWhenFinished = true;
    // A short acknowledgement is enough here; long chair animations make
    // movement controls feel unresponsive, especially on touch devices.
    playerSitAction.setEffectiveTimeScale(4).fadeIn(0.06).play();
    if (active && active !== playerSitAction) playerSitAction.crossFadeFrom(active, 0.06, false);
    active = playerSitAction;
  }
  return true;
}

function standPlayerUp() {
  if (!playerSitting) return;
  const previousSeat = playerSeat;
  playerSitting = false;
  if (player.children[0]) {
    player.children[0].position.set(0, 0, 0);
  }
  playerSeatExitArmed = false;
  if (previousSeat?.id === 'ent') setEntDoctorSeatOccupied?.(true);
  playerChairExitLock = true;
  // Direction of the new movement press chooses the side to stand up on.
  // This maps directly to a joystick direction as well as WASD/arrows.
  const exitDirection = moveDir.clone();
  if (exitDirection.lengthSq() < 0.001) exitDirection.set(0, 0, -1);
  exitDirection.normalize();
  const leavingSeat = playerSeat || PLAYER_SEATS[0];
  playerLastSeat = leavingSeat.pos.clone();
  playerSeat = null;
  // Most chairs can use the pressed movement direction. A chair in a narrow
  // furniture gap may provide its clear aisle point, while keeping the same
  // one-press stand-up behaviour and animation.
  const exit = leavingSeat.exitPos
    ? leavingSeat.exitPos.clone()
    : leavingSeat.pos.clone().addScaledVector(exitDirection, 0.72);
  const [safeX, safeZ] = resolveCollisions(exit.x, exit.z, PLAYER_R, 'player');
  playerSeatTransition = {
    elapsed: 0, duration: 0.32,
    from: player.position.clone(), to: new THREE.Vector3(safeX, 0, safeZ),
    fromAngle: player.rotation.y, toAngle: player.rotation.y,
  };
  if (playerSitAction) playerSitAction.fadeOut(0.12);
  idle.reset().fadeIn(0.12).play();
  active = idle;
}

function updatePlayerSeatTransition(dt) {
  if (!playerSeatTransition) return false;
  const transition = playerSeatTransition;
  transition.elapsed += dt;
  const progress = Math.min(1, transition.elapsed / transition.duration);
  const ease = progress * progress * (3 - 2 * progress);
  player.position.lerpVectors(transition.from, transition.to, ease);
  const angleDelta = Math.atan2(
    Math.sin(transition.toAngle - transition.fromAngle),
    Math.cos(transition.toAngle - transition.fromAngle)
  );
  player.rotation.y = transition.fromAngle + angleDelta * ease;
  if (progress >= 1) playerSeatTransition = null;
  return true;
}

function updateProgressRing(mesh, pct, dt = 1 / 60) {
  if(mesh.userData.disabledForPlatform){mesh.visible=false;return;}
  // Inactive pads stay cached; the active pad redraws so its fill can shimmer.
  const target = THREE.MathUtils.clamp(pct, 0, 1);
  const previous = mesh.userData.displayProgress || 0;
  const display = previous + (target - previous) * (1 - Math.exp(-10 * dt));
  mesh.userData.displayProgress = Math.abs(display - target) < .0005 ? target : display;
  const step=Math.round(mesh.userData.displayProgress*600);
  if(mesh.userData.progressStep===step&&step===0)return;
  mesh.userData.progressStep=step;
  if(step===0){mesh.material.opacity=0;mesh.visible=false;return;}
  mesh.visible=true;
  pct=step/600;
  const ctx = mesh._ctx, sz = 256;
  ctx.clearRect(0, 0, sz, sz);
  if (pct <= 0) { mesh.material.opacity = 0; mesh._tex.needsUpdate = true; return; }
  mesh.material.opacity = 1;

  // One continuous clockwise sector is clipped by the exact generated corner
  // texture, so the purchase colour cannot drift outside the visible rails.
  if (upgradeMarkerCorners.complete && upgradeMarkerCorners.naturalWidth) {
    ctx.save();
    ctx.beginPath(); ctx.moveTo(128, 128);
    ctx.arc(128, 128, 190, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(pct, .999999), false);
    ctx.closePath();
    const fill = ctx.createLinearGradient(20, 18, 236, 238);
    fill.addColorStop(0, 'rgba(146,250,241,.98)');
    fill.addColorStop(.55, 'rgba(74,226,221,.98)');
    fill.addColorStop(1, 'rgba(35,183,204,.98)');
    ctx.fillStyle = fill; ctx.fill();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(upgradeMarkerCorners, 8, 8, 240, 240);
    ctx.restore();
  }
  mesh._tex.needsUpdate = true;
}

// Camera-facing wall groups for all rooms. They are filled while buildMap()
// creates the room geometry, then faded together in the main loop.
const roomLowerWallFades = [];

// ── MOVEMENT & LOOP ───────────────────────────────────────────────────────────
const moveDir = new THREE.Vector3();

function hospitalUiBlocksMovement(){
  return !!document.querySelector(
    '#settings-panel.open,#profile-panel.open,#customization-panel.open,#care-event-panel.open,#level-up-panel.show,#daily-reward.show'
  );
}

function frame() {
  requestAnimationFrame(frame);
  let rawFrameDelta = clock.getDelta();
  if(document.hidden||window.hospitalPlatformPaused)return;
  // Follow display refresh on all platforms; dynamic resolution targets 60 FPS.
  const dt = Math.min(rawFrameDelta, 0.05);
  if (emergencyAmbulanceMixer) emergencyAmbulanceMixer.update(dt);
  updateEmergencyAmbulanceTrip(dt);
  updateEmergencyUrgency(dt);
  updateEmergencyStretcherEvaporation(dt);
  if (emergencyPatientMixer) emergencyPatientMixer.update(dt);
  updateStretcherPatientIdle(dt);
  fpsTime += rawFrameDelta; fpsFrames++;
  if (fpsTime >= .5) {
    const measuredFps = fpsFrames / fpsTime;
    telemetryFpsTime+=fpsTime;telemetryFpsSum+=measuredFps;telemetryFpsSamples++;telemetryFpsMin=Math.min(telemetryFpsMin,measuredFps);
    if(telemetryFpsTime>=30){window.trackHospitalEvent?.('performance_sample',{avg_fps:Math.round(telemetryFpsSum/Math.max(1,telemetryFpsSamples)),min_fps:Math.round(telemetryFpsMin),floor:elevatorFloor,pixel_ratio:Number(renderer.getPixelRatio().toFixed(2))});telemetryFpsTime=0;telemetryFpsSum=0;telemetryFpsSamples=0;telemetryFpsMin=999;}
    // Rendering at devicePixelRatio=2 costs four times as many pixels. Adjust
    // resolution only when needed and keep a wide hysteresis to avoid pulsing.
    const activePixelRatioCeiling = maxRenderPixelRatio;
    let nextRatio = Math.min(adaptivePixelRatio, activePixelRatioCeiling);
    const qualityDropFps=vkMobileWeb?40:54;
    const qualityRaiseFps=vkMobileWeb?48:58;
    if(measuredFps < qualityDropFps){
      stableQualityTime=0;
      const dropStep=vkMobileWeb?(measuredFps<30?.12:.06):(measuredFps<40?.10:.05);
      nextRatio=Math.max(minRenderPixelRatio,adaptivePixelRatio-maxRenderPixelRatio*dropStep);
    }else if(measuredFps > qualityRaiseFps){
      stableQualityTime+=fpsTime;
      const recoveryDelay=vkMobileWeb?4:8;
      const recoveryStep=vkMobileWeb?.04:.025;
      if(stableQualityTime>=recoveryDelay){nextRatio=Math.min(activePixelRatioCeiling,adaptivePixelRatio+maxRenderPixelRatio*recoveryStep);stableQualityTime=0;}
    }else stableQualityTime=0;
    if (Math.abs(nextRatio - adaptivePixelRatio) > .001) {
      adaptivePixelRatio = nextRatio;
      syncRenderResolution();
      renderer.setSize(innerWidth, innerHeight, false);
    }
    fpsTime = 0; fpsFrames = 0;
    window.hospitalPerformanceStats={fps:Math.round(measuredFps),quality:Math.round(adaptivePixelRatio/maxRenderPixelRatio*100),pixelRatio:renderer.getPixelRatio(),drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles};
  }

  updateOpeningTutorial(dt);
  updateRewardCoinCase(dt);

  const liftHandled = ready && updateLiftExclusiveFrame(dt);
  if (liftHandled && elevatorFloor !== 2) return;
  if (ready) {
    moveDir.set(0, 0, 0);
    if(openingTutorialActive){
      // The player remains still outside throughout the introduction. The
      // arriving patient supplies the only character movement in this scene.
    }else if(!hospitalUiBlocksMovement()){
      if (keys.has('KeyW') || keys.has('ArrowUp'))    moveDir.z += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown'))  moveDir.z -= 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft'))  moveDir.x += 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) moveDir.x -= 1;
      if(mobileJoystickState.active){
        moveDir.x-=mobileJoystickState.x;
        moveDir.z-=mobileJoystickState.z;
      }
    }else{
      vel.set(0,0,0);
      resetMobileJoystick();
    }
    if (moveDir.lengthSq() > 0) moveDir.normalize();

    // The key used to approach the chair must be released before another
    // movement press can stand the player up. This prevents the seating input
    // (or a second diagonal key) from cancelling the sit transition at once.
    if (playerSitting && moveDir.lengthSq() === 0) playerSeatExitArmed = true;
    if (playerSitting && playerSeatExitArmed && playerMovePressSerial !== playerSitPressSerial) standPlayerUp();

    const playerSeatIsMoving = updatePlayerSeatTransition(dt);
    if (!playerSitting && !playerSeatIsMoving) {
    // The re-seat lock ends as soon as the player has actually left the chair
    // area. It must be checked every frame, not only near another chair.
    if (playerChairExitLock && playerLastSeat &&
        Math.hypot(player.position.x - playerLastSeat.x, player.position.z - playerLastSeat.z) > 1.05) {
      playerChairExitLock = false;
    }
    const playerPushingStretcher=emergencyStretcherCarried&&emergencyStretcherCarrier==='player';
    const carryingSupplyBox=!!bakeryCarryBox?.visible;
    const walkSpeed = SPEED * (1 + (hospitalProfile.bonuses.walk || 0) * .08) * cosmeticMovementMultiplier(carryingSupplyBox,playerPushingStretcher) * (playerPushingStretcher ? .78 : 1);
    // With the stretcher, input changes direction immediately while only the
    // speed is smoothed. Thus the character always walks where WASD points and
    // still accelerates and brakes gently.
    const heavyRide=!playerPushingStretcher&&!carryingSupplyBox&&(cosmeticEquipped('skateboard')||cosmeticEquipped('scooter'));
    let effectiveMoveDir=moveDir;
    if(heavyRide&&moveDir.lengthSq()>0){
      const desiredAngle=Math.atan2(moveDir.x,moveDir.z);
      const rideDelta=Math.atan2(Math.sin(desiredAngle-player.rotation.y),Math.cos(desiredAngle-player.rotation.y));
      const maxTurn=(cosmeticEquipped('skateboard')?2.15:2.55)*dt;
      player.rotation.y+=THREE.MathUtils.clamp(rideDelta,-maxTurn,maxTurn);
      effectiveMoveDir=new THREE.Vector3(Math.sin(player.rotation.y),0,Math.cos(player.rotation.y));
      cosmeticSteerDelta=rideDelta;
    }
    if(playerPushingStretcher){
      const currentSpeed=vel.length();
      const targetSpeed=moveDir.lengthSq()>0?walkSpeed:0;
      const smoothSpeed=THREE.MathUtils.lerp(currentSpeed,targetSpeed,1-Math.exp(-(targetSpeed>0?6:8)*dt));
      if(moveDir.lengthSq()>0)vel.copy(moveDir).multiplyScalar(smoothSpeed);else vel.multiplyScalar(Math.exp(-8*dt));
    }else vel.lerp(effectiveMoveDir.clone().multiplyScalar(moveDir.lengthSq()>0?walkSpeed:0),1-Math.exp(-(heavyRide?5.2:18)*dt));
    if (vel.lengthSq() < 0.002) vel.set(0, 0, 0);

    const prev = player.position.clone();
    player.position.addScaledVector(vel, dt);

    if (elevatorFloor !== 2) {
      const [rx, rz] = resolveCollisions(player.position.x, player.position.z, PLAYER_R, 'player');
      player.position.x = rx;
      player.position.z = rz;
    } else {
      const [rx, rz] = resolveUpstairsCollisions(player.position.x, player.position.z, PLAYER_R);
      const upstairsTransferAnnexOpen=(hospitalSave.roomLevels.surgeryBlock||0)>0&&(hospitalSave.roomLevels.emergency||0)>0;
      player.position.x = THREE.MathUtils.clamp(rx, (hospitalSave.roomLevels.xray || 0) > 0 ? -9.7 : -1.7, upstairsTransferAnnexOpen?15.7:9.7);
      // The operating block extends below z=0. Before it is built, keep the
      // original corridor boundary; after purchase the doorway is traversable.
      player.position.z = THREE.MathUtils.clamp(rz, (hospitalSave.roomLevels.surgeryBlock || 0) > 0 ? -7.7 : .3, 17.85);
      if (elevatorOpen < .92 && prev.z < 16 && player.position.z > 15.6) player.position.z = 15.6;
    }

    // Safety clamp (outer bounds)
    const upperAnnexOpen=elevatorFloor===2&&(hospitalSave.roomLevels.surgeryBlock||0)>0&&(hospitalSave.roomLevels.emergency||0)>0;
    player.position.x = THREE.MathUtils.clamp(player.position.x, elevatorFloor===1?-17.7:-11.7, elevatorFloor===1?35.7:(upperAnnexOpen?15.7:9.7));
    // The upper corridor becomes walkable only after its extension is built.
    // Keeping the bound in sync with that extension prevents an invisible
    // barrier at the old z=14 corridor cap.
    player.position.z = THREE.MathUtils.clamp(player.position.z, elevatorFloor===1?-21.7:-7.7, elevatorFloor === 2 ? 17.85 : 21.7);
    updateHospitalPrivacyRoof(dt);
    updateOutdoorGroundCulling(dt);

    const actualSpeed = dt > 0 ? player.position.distanceTo(prev) / dt : 0;
    moving = actualSpeed > 0.08;

    if (vel.lengthSq() > 0.02 && !heavyRide) {
      const targetAngle = Math.atan2(vel.x, vel.z);
      const delta = Math.atan2(
        Math.sin(targetAngle - player.rotation.y),
        Math.cos(targetAngle - player.rotation.y)
      );
      // Direction input stays responsive, while the visible body turns through
      // a short smooth arc. Pushing a stretcher uses an even calmer turn rate.
      // Roller skates keep the same responsive controls, but visibly carve
      // through a turn instead of snapping to the opposite direction.
      cosmeticSteerDelta=delta;
      const freeTurnRate=cosmeticEquipped('rollers')?8.5:11;
      player.rotation.y += delta * (1 - Math.exp(-(playerPushingStretcher?4:freeTurnRate) * dt));
    }else if(!heavyRide)cosmeticSteerDelta*=Math.exp(-7*dt);

    // Walking into the free doctor chair starts the sit action.
    // A collider can reduce actual displacement to zero exactly at the chair
    // edge, so use movement intent as well as measured movement for seating.
    if (moveDir.lengthSq() > 0 && trySeatPlayer()) moving = false;
    const pushingOrCarrying=carryingSupplyBox||playerPushingStretcher;
    // Transport has its own full-body procedural pose. Keep the base mixer on
    // relaxed Idle so the walking clip cannot fight the board/scooter/skates.
    const cosmeticRidePose=!pushingOrCarrying&&['skateboard','scooter','rollers'].includes(equippedCosmetics.movement);
    const cosmeticRideAction=idle;
    const next = playerSitting ? (playerSitAction || idle) :
      (pushingOrCarrying&&playerCarryAction?(moving?(playerCarryWalkAction||playerCarryAction):playerCarryAction):(cosmeticRidePose?cosmeticRideAction:(moving?run:idle)));
    if (next !== active) {
      next.reset().play();
      next.crossFadeFrom(active, 0.18, false);
      active = next;
    }
    run.timeScale = THREE.MathUtils.clamp(actualSpeed / 2.4, 0.5, 2);
    mixer.update(dt);
    } else {
      vel.set(0, 0, 0);
      moving = false;
      mixer.update(dt);
    }
    updateHospitalCosmetics(dt,moving,playerSitting||playerSeatIsMoving||(emergencyStretcherCarried&&emergencyStretcherCarrier==='player'));
    updatePlayerGroundEffects(dt,moving);

    // Wall transparency is allowed only after the player's centre has clearly
    // crossed into an enabled indoor footprint. The privacy roof deliberately
    // overlaps its pieces to hide seams, but that overlap must not make a
    // player standing outside count as being inside for wall fading.
    const insideHospitalForWallFade=elevatorFloor===1&&hospitalPrivacyRoofPieces.some(piece=>
      piece.enabled()&&
      Math.abs(player.position.x-piece.x)<Math.max(.1,piece.hw-.22)&&
      Math.abs(player.position.z-piece.z)<Math.max(.1,piece.hd-.22)
    );
    // Reception and cafe share one continuous camera-facing facade. Approaching
    // any part of it fades the entire line instead of one local section.
    const nearReceptionFacade = player.position.x > -11.85 && player.position.x < 5.85 &&
                                player.position.z > -7.95 && player.position.z + 8 < 2.5;
    // The camera-facing wall of every medical room fades near the player.
    let playerBehindFadedWall=false;
    for (const fade of roomLowerWallFades) {
      if (!fade.meshes) {
        fade.meshes = [];
        fade.walls.forEach(g => g.traverse(c => { if (c.isMesh) fade.meshes.push(c); }));
        fade.meshes.forEach(c => {
          if (!c.material._fadeReady) {
            c.material = c.material.clone();
            c.material.transparent = true;
            // Keep the nearest surface in the depth buffer while fading. With
            // depthWrite disabled, the wall's own panel, back face and trim
            // all blended together and looked like several stacked walls.
            c.material.depthWrite = true;
            c.material._fadeReady = true;
          }
        });
      }
      // Fade only from inside the room: its camera-facing wall is the lower
      // z boundary, so a player below it must never affect transparency.
      const sharedReceptionWall = !fade.verticalWall && Math.abs(fade.wallZ + 8) < .05 && !fade.useOwnBounds;
      const nearVerticalWall = fade.verticalWall &&
        player.position.z > fade.minZ + .15 && player.position.z < fade.maxZ - .15 &&
        // Require the player's centre to be clearly inside the room. With the
        // old five-centimetre threshold the collision radius could place the
        // centre just across the plane while the character was still outside,
        // fading the facade from the street.
        player.position.x > fade.wallX + .52 && player.position.x - fade.wallX < 2.5;
      const insideNearWall = insideHospitalForWallFade && (fade.verticalWall ? nearVerticalWall :
        (sharedReceptionWall ? nearReceptionFacade :
          (player.position.x > fade.minX + .15 && player.position.x < fade.maxX - .15 &&
           player.position.z > fade.wallZ + .05 && player.position.z - fade.wallZ < 2.5)));
      if(insideNearWall)playerBehindFadedWall=true;
      const targetOp = insideNearWall ? 0.12 : 1.0;
      fade.meshes.forEach(c => {
        c.material.opacity += (targetOp - c.material.opacity) * (1 - Math.exp(-8 * dt));
      });
    }
    // Keep the grounding circle in the floor depth pass. Drawing it without a
    // depth test made the circle render over the character when a wall faded.
    playerBlobShadow.material.depthTest=true;
    playerBlobShadow.renderOrder=1;

    // Main entrance: the panels slide aside near a visitor, then close again.
    if (doorLeft && doorRight) {
      let distance = Math.hypot(player.position.x + 1, player.position.z + 8);
      if(introPatientModel?.visible)distance=Math.min(distance,Math.hypot(introPatientModel.position.x+1,introPatientModel.position.z+8));
      for (const visitor of visitors) distance = Math.min(distance, Math.hypot(visitor.model.position.x + 1, visitor.model.position.z + 8));
      const targetOpen = distance < 2.1 ? 1 : 0;
      doorOpen += (targetOpen - doorOpen) * (1 - Math.exp(-7 * dt));
      doorLeft.position.x = -0.55 * doorOpen;
      doorRight.position.x = 0.55 * doorOpen;
    }
    updateHospitalLift(dt);
    updateEmergencyStretcher(dt);
    updateEmergencySurgeryTreatments(dt);
    updateEmergencyOrderly(dt);

    // Patients arrive from the street, take a sofa seat, then are called to
    // registration one at a time.
    visitorSpawnTimer += dt;
    const queueSize = visitors.filter(v => !v.admitted).length;
    const queueIsSettled = !visitors.some(v => !v.admitted && ['toWaitingSeat', 'toReception'].includes(v.phase));
    if (!openingTutorialActive && visitorSpawnTimer > 0.9 && queueSize < visitorWaitingSeats.length + 1 && queueIsSettled && canSpawnStarterTherapistVisitor()) {
      visitorSpawnTimer = 0;
      spawnVisitor();
    }
    sendNextVisitorToReception();
    for (let vi = visitors.length - 1; vi >= 0; vi--) {
      const visitor = visitors[vi];
      visitor.arrivalY = visitor.model.position.y;
      visitor.arrivalAngle = visitor.model.rotation.y;
      const waypoint = visitor.path && visitor.pathIndex < visitor.path.length ? visitor.path[visitor.pathIndex] : visitor.target;
      const delta = waypoint.clone().sub(visitor.model.position);
      delta.y = 0;
      const distance = delta.length();
      if (visitor.phase === 'toReception' &&
          Math.hypot(visitor.model.position.x - RECEPTION_VISITOR_SPOT.x,
                     visitor.model.position.z - RECEPTION_VISITOR_SPOT.z) < 0.90) {
        settleVisitorAtReception(visitor);
      }
      const walking = SPECIAL_VISITOR_WALK_PHASES.has(visitor.phase) || visitor.phase === 'toVisitorLift' || ROOM_DEFS.some(def =>
        visitor.phase === def.phases.queuing || visitor.phase === def.phases.going
      );
      const exiting = EXITING_VISITOR_PHASES.has(visitor.phase);
      if (walking && distance > 0.06) {
        if (exiting) visitor.routeLegTime = (visitor.routeLegTime || 0) + dt;
        // Detect walking-in-place and sideways sliding too. Merely changing
        // world position is insufficient: the distance to this waypoint must
        // actually decrease.
        if (visitor.lastTargetDistance === null || distance < visitor.lastTargetDistance - 0.006) {
          visitor.lastTargetDistance = distance;
          visitor.noProgressTime = 0;
        } else {
          visitor.noProgressTime = (visitor.noProgressTime || 0) + dt;
        }
        delta.normalize();
        const beforeX = visitor.model.position.x;
        const beforeZ = visitor.model.position.z;
        const nextX = visitor.model.position.x + delta.x * 1.15 * dt;
        const nextZ = visitor.model.position.z + delta.z * 1.15 * dt;
        const [safeX, safeZ] = visitor.floor === 2
          ? resolveUpstairsCollisions(nextX, nextZ, DOCTOR_R)
          : resolveCollisions(nextX, nextZ, DOCTOR_R, 'visitor');
        visitor.model.position.x = safeX;
        visitor.model.position.z = safeZ;
        const actualStep = Math.hypot(safeX - beforeX, safeZ - beforeZ);
        // A collision can invalidate a formerly clear direct leg (for example
        // after an upgrade appears). Rebuild an A* route instead of pushing
        // the patient into the same wall forever.
        if (actualStep < 0.003) {
          visitor.stuckTime = (visitor.stuckTime || 0) + dt;
        } else {
          visitor.stuckTime = 0;
        }
        // Some valid inter-room legs span most of the building, so seven
        // seconds was too short. Collision/no-progress checks still recover
        // local blocks quickly; this is only the final safety timeout.
        const routeTimedOut = exiting && visitor.routeLegTime > 18.0;
        const pathNeedsRepair = visitor.stuckTime > 0.45 || visitor.noProgressTime > (exiting ? 1.15 : 2.5);
        if (pathNeedsRepair || routeTimedOut) {
          visitor.stuckTime = 0;
          visitor.noProgressTime = 0;
          // Entering a room must never be cancelled by the watchdog. Furniture
          // can briefly block an A* cell while another NPC is moving; simply
          // rebuild that path and keep the patient's appointment active.
          if (!exiting) {
            // The desk collider can leave the final A* cell a few centimetres
            // short of the exact marker. Treat a patient already at the mat
            // as arrived instead of replaying Walk forever.
            if (visitor.phase === 'toReception' &&
                Math.hypot(visitor.model.position.x - RECEPTION_VISITOR_SPOT.x,
                           visitor.model.position.z - RECEPTION_VISITOR_SPOT.z) < 0.90) {
              settleVisitorAtReception(visitor);
              continue;
            }
            // Leaving reception is an internal hand-off, not a failed visit.
            // The reception furniture can block the first waypoint by a few
            // centimetres; place the patient on the clear corridor and route
            // them to their assigned room instead of sending them home.
            if (visitor.phase === 'leavingReception') {
              visitor.model.position.set(2.15, 0, -3.75);
              visitor.path = [];
              visitor.pathIndex = 0;
              visitor.stuckRetries = 0;
              visitor.lastTargetDistance = null;
              visitor.noProgressTime = 0;
              dispatchVisitorAfterReception(visitor);
              continue;
            }
            visitor.stuckRetries = (visitor.stuckRetries || 0) + 1;
            if (visitor.stuckRetries >= 3) {
              // An invalid hand-off between two rooms must not reserve either
              // cabinet forever. Release its queue slot and route the broken
              // patient home through the safe central corridor.
              sendBrokenVisitorHome(visitor);
              continue;
            }
            setVisitorTarget(visitor, visitor.target);
            continue;
          }
          visitor.stuckRetries = routeTimedOut ? 3 : (visitor.stuckRetries || 0) + 1;
          if (visitor.stuckRetries >= 3) {
            if (visitor.emergencyRecovery) {
              // Never delete a patient in the middle of the hospital. Move a
              // repeatedly blocked exit walker onto the open centre corridor
              // and let the normal route carry them through the entrance.
              const lane = visitorLaneOffset(visitor);
              visitor.model.position.set(1.0 + lane, 0, THREE.MathUtils.clamp(visitor.model.position.z, -7.0, 13.0));
              visitor.emergencyRecovery = false;
              sendBrokenVisitorHome(visitor);
              continue;
            }
            sendBrokenVisitorHome(visitor);
            continue;
          }
          setVisitorTarget(visitor, visitor.target);
        }
        const targetAngle = Math.atan2(delta.x, delta.z);
        // Upstairs routes contain several furniture-avoidance waypoints.
        // Ease through their direction changes so patients turn naturally
        // instead of snapping at every sofa/door/table corner.
        const visitorTurnSpeed = visitor.floor === 2 ? 3.5 : 8.0;
        visitor.model.rotation.y += Math.atan2(Math.sin(targetAngle - visitor.model.rotation.y), Math.cos(targetAngle - visitor.model.rotation.y)) * (1 - Math.exp(-visitorTurnSpeed * dt));
        // Вторая монета когда пациент проходит мимо ресепшена при выходе
        if (visitor.phase === 'leaving' && !visitor.receptionCoinDropped &&
            visitor.model.position.z < -3.2) {
          visitor.receptionCoinDropped = true;
          throwCoin(visitor.model.position.x, visitor.model.position.z,
                    // Shifted left and upward from the previous drop point.
                    -2.65, -2.75, visitor.receptionCoinReward || 1);
        }
      } else if (visitor.path && visitor.pathIndex < visitor.path.length) {
        visitor.pathIndex++;
        visitor.stuckRetries = 0;
        visitor.lastTargetDistance = null;
        visitor.noProgressTime = 0;
      } else if (visitor.phase === 'leavingReception' && distance <= 0.06) {
        dispatchVisitorAfterReception(visitor);
      } else if (visitor.phase === 'toVisitorLift' && distance <= 0.10) {
        if (visitor.pendingLiftRoom === '__return_home__' && visitor.pendingLiftFloor === 1) {
          transferVisitorFloor(visitor, 1);
          visitor.pendingLiftRoom = null;
          visitor.pendingLiftFloor = null;
          finishPatientRoute(visitor);
          continue;
        }
        const liftDef = ROOM_DEFS.find(def => def.id === visitor.pendingLiftRoom);
        if (liftDef && (hospitalSave.roomLevels.elevator || 0) > 0) {
          const liftFloor = visitor.pendingLiftFloor || 2;
          transferVisitorFloor(visitor, liftFloor);
          visitor.pendingLiftRoom = null;
          if (liftFloor === 2) {
            // On floor 2 the visitor must enter the same queue decision as
            // everybody else. Sending them straight to treatPos bypassed the
            // occupancy check, so they stepped into cardiology and only then
            // turned back toward a waiting sofa.
            if (!moveToRoomQueue(visitor, liftDef)) sendBrokenVisitorHome(visitor);
          } else {
            moveToRoomQueue(visitor, liftDef);
          }
        } else {
          sendBrokenVisitorHome(visitor);
        }
      } else if (visitor.phase === 'leavingTherapistQueue' && distance <= 0.06) {
        sendToTherapistCouch(visitor);
      } else if (visitor.phase === 'toCouch') {
        // Дошёл до кушетки: ложится
        visitor.inTreatment = true;
        visitor.phase = 'onCouch';
        visitor.model.position.y = 0.75; // высота подушки кушетки
        visitor.model.rotation.y = PI2;
        setVisitorPose(visitor, 'Lie', new THREE.Vector3(7.326, 0.96, 1.0));
      } else if (visitor.phase === 'toTherapistRoomEntry' && distance <= 0.06) {
        sendToTherapistCouch(visitor);
      } else if (visitor.phase === 'toTable' && distance <= 0.06) {
        // Дошёл до стола: садится
        visitor.phase = 'atTable';
        visitor.model.position.y = -0.27; // стопы на полу, таз на высоте сиденья
        visitor.model.rotation.y = PI2; // разворачивается лицом к столу и врачу
        setVisitorPose(visitor, 'Sit', new THREE.Vector3(8.1, 0.32, -0.45));
      } else if (visitor.phase === 'toTherapistMainQueue' && distance <= 0.06) {
        visitor.phase = 'therapistMainWaiting';
        visitor.waiting = true;
        visitor.model.position.y = 0;
        visitor.model.rotation.y = visitor.queueRY;
        const seat = THERAPIST_QUEUE_SPOTS[visitor.queueSlot]?.pos || visitor.model.position;
        setVisitorPose(visitor, 'Sit', new THREE.Vector3(
          seat.x, THERAPIST_QUEUE_SEAT_Y, seat.z
        ));
      } else if (visitor.phase === 'leavingPediatricChair' && distance <= 0.06) {
        visitor.phase = 'leavingPediatricDoor';
        setVisitorTarget(visitor, new THREE.Vector3(3.55, 0, -1.0));
      } else if (visitor.phase === 'leavingPediatricDoor' && distance <= 0.06) {
        if (visitor.pendingCoinReward) {
          throwCoin(visitor.model.position.x, visitor.model.position.z, 3.20, 0.65, visitor.pendingCoinReward);
          visitor.pendingCoinReward = 0;
        }
        visitor.waiting = false;
        // Clear the shared doorway before selecting the next destination.
        clearRoomDoor(visitor, { id: 'roomA', exitDoor: new THREE.Vector3(3.55, 0, -1.0) });
      } else if (visitor.phase === 'leavingRoomFurniture' && distance <= 0.06) {
        visitor.phase = 'leavingRoomDoor';
        setVisitorTarget(visitor, visitor.roomExitDef.exitDoor);
      } else if (visitor.phase === 'leavingRoomDoor' && distance <= 0.06) {
        const def = visitor.roomExitDef;
        if (def && visitor.pendingCoinReward) {
          throwCoin(visitor.model.position.x, visitor.model.position.z,
                    def.coinTo.x, def.coinTo.z, visitor.pendingCoinReward, visitor.floor || 1);
          visitor.pendingCoinReward = 0;
        }
        visitor.roomExitDef = null;
        clearRoomDoor(visitor, def);
      } else if (visitor.phase === 'clearingRoomDoor' && distance <= 0.06) {
        const def = visitor.clearedRoomDef;
        visitor.clearedRoomDef = null;
        if (visitor.preRegistrationBakery && def?.id === 'bakery') {
          sendVisitorToReceptionAfterBakery(visitor);
        } else sendToCurrentRoute(visitor, def);
      } else if (visitor.phase === 'toNextRoomDoor' && distance <= 0.06) {
        const roomId = visitor.pendingRouteRoom;
        const isTherapistFollowUp = visitor.pendingTherapistFollowUp;
        visitor.pendingRouteRoom = null;
        visitor.pendingTherapistFollowUp = false;
        if (isTherapistFollowUp) {
          sendToTherapistCouch(visitor, true);
        } else {
          const nextDef = ROOM_DEFS.find(room => room.id === roomId);
          if (!nextDef || visitor.reservedRoomId !== roomId || !moveToRoomQueue(visitor, nextDef)) {
            visitor.reservedRoomId = null;
            visitor.routeIndex = (visitor.routeIndex || 0) + 1;
            sendToCurrentRoute(visitor, { id: 'handoff' });
          }
        }
      } else if (visitor.phase === 'leaving' && distance <= 0.06) {
        if (visitor.exitEscapingFurniture) {
          visitor.exitEscapingFurniture = false;
          // До двери кабинета путь строится с учётом мебели. Дальше маршрут прямой.
          setVisitorTarget(visitor, visitor.exitDoor);
        } else if (visitor.roomCoinDrop && visitor.pendingCoinReward) {
          // Пациент дошёл до двери: оставляет монеты у кабинета.
          throwCoin(visitor.model.position.x, visitor.model.position.z,
                    visitor.roomCoinDrop.x, visitor.roomCoinDrop.z, visitor.pendingCoinReward);
          visitor.pendingCoinReward = 0;
          visitor.roomCoinDrop = null;
        } else if (visitor.exitRoute && visitor.exitRoute.length) {
          setVisitorExitLeg(visitor, visitor.exitRoute.shift());
        } else {
          // Ушёл — удаляем
          scene.remove(visitor.model);
          visitors.splice(vi, 1);
          continue;
        }
      } else if (visitor.phase === 'toWaitingSeat' && !visitor.waiting) {
        visitor.waiting = true;
        visitor.phase = 'waitingSeat';
        visitor.seatReadyAt = performance.now() + 800;
        visitor.model.position.y = 0;
        visitor.model.rotation.y = visitor.seat.ry;
        setVisitorPose(visitor, 'Sit', visitor.seat.seat);
      } else if (visitor.phase === 'leavingWaitingSeat' && distance <= 0.06) {
        // Once clear of the sofa, normal pathfinding takes the patient around
        // the reception counter instead of through its return wing.
        visitor.phase = 'toReception';
        setVisitorTarget(visitor, RECEPTION_VISITOR_SPOT);
        playVisitorWalk(visitor);
      } else if (visitor.phase === 'toReception' && !visitor.waiting) {
        settleVisitorAtReception(visitor);
      } else {
        // Обобщённые фазы для всех комнат из ROOM_DEFS
        if (visitor.phase === 'enteringRoomDoor' && distance <= 0.06) {
          const def = visitor.entryRoomDef;
          visitor.phase = 'crossingRoomDoor';
          setVisitorExitLeg(visitor, def.entryInside);
          playVisitorWalk(visitor);
          continue;
        }
        if (visitor.phase === 'crossingRoomDoor' && distance <= 0.06) {
          const def = visitor.entryRoomDef;
          visitor.entryRoomDef = null;
          visitor.phase = def.phases.going;
          setVisitorTarget(visitor, def.treatPos);
          playVisitorWalk(visitor);
          continue;
        }
        if (visitor.phase === 'leavingUpstairsQueue' && distance <= 0.06) {
          const def = visitor.departureRoomDef;
          visitor.departureRoomDef = null;
          visitor.queueSlot = null;
          // After stepping clear of the sofa, always use the real doorway
          // sequence. Sending an ENT visitor straight to the chair cut through
          // the wall, so they appeared inside, walked back out and re-entered.
          if (def.entryDoor) {
            visitor.phase = 'enteringRoomDoor';
            visitor.entryRoomDef = def;
            setVisitorExitLeg(visitor, def.entryDoor);
          } else {
            visitor.phase = def.id === 'procedure' ? 'neuroRoomForward' : def.phases.going;
            setVisitorTarget(visitor, def.id === 'procedure' ? def.chairEntryForward : def.treatPos);
          }
          playVisitorWalk(visitor);
          continue;
        }
        if (visitor.phase === 'neuroRoomForward' && distance <= 0.06) {
          const neuro = ROOM_DEFS.find(def => def.id === 'procedure');
          visitor.phase = 'neuroChairApproach';
          setVisitorTarget(visitor, neuro.chairApproach);
          playVisitorWalk(visitor);
          continue;
        }
        if (visitor.phase === 'neuroChairApproach' && distance <= 0.06) {
          const neuro = ROOM_DEFS.find(def => def.id === 'procedure');
          visitor.phase = 'neuroChairTurn';
          setVisitorTarget(visitor, neuro.chairTurn);
          playVisitorWalk(visitor);
          continue;
        }
        if (visitor.phase === 'neuroChairTurn' && distance <= 0.06) {
          const neuro = ROOM_DEFS.find(def => def.id === 'procedure');
          visitor.phase = neuro.phases.going;
          // Switch into Sit at the clear front edge, never inside the chair.
          setVisitorTarget(visitor, neuro.treatPos);
          playVisitorWalk(visitor);
          continue;
        }
        for (const def of ROOM_DEFS) {
          if (visitor.phase === def.phases.queuing && distance <= 0.06) {
            visitor.phase = def.phases.waiting;
            visitor.waiting = true;
            if (def.id === 'bakery' && !visitor.bakeryQueueArrivedAt) {
              visitor.bakeryQueueArrivedAt = ++bakeryQueueArrivalSequence;
            }
            visitor.model.position.y = def.queueY ?? 0;
            visitor.model.rotation.y = visitor.queueRY ?? def.queueRY ?? -PI2;
            // Lower the waiting pose into the sofa cushion when the room
            // supplies a seat height, while keeping the exact reserved slot.
            const queueSeat = def.queueSpots[visitor.queueSlot] || visitor.model.position;
            const queueAnchor = def.queueSeatY === undefined ? null : new THREE.Vector3(
              queueSeat.x, def.queueSeatY, queueSeat.z
            );
            setVisitorPose(visitor, def.queuePose || 'Sit', queueAnchor);
            break;
          }
          const treatmentArrivalDistance = def.treatmentArrivalDistance ?? 0.06;
          if (visitor.phase === def.phases.going && distance <= treatmentArrivalDistance) {
            const existingPatient = visitors.find(other => other !== visitor &&
              ([def.phases.going, def.phases.active].includes(other.phase) ||
               (def.id !== 'bakery' && isVisitorClearingRoom(other, def))));
            if (existingPatient) {
              // Hard ownership guard: even if two routes finish on the same
              // frame, only one patient may claim a treatment station.
              visitor.phase = 'requeueingRoom';
              visitor.inTreatment = false;
              visitor.waiting = false;
              if (!moveToRoomQueue(visitor, def)) sendBrokenVisitorHome(visitor);
              break;
            }
            visitor.phase = def.phases.active;
            visitor.reservedRoomId = null;
            visitor.inTreatment = true;
            const isDeskStage = visitor.secondStageRoomId === def.id;
            const arrivalPose = isDeskStage ? (def.secondTreatPose || 'Sit') : def.treatPose;
            visitor.model.position.y = isDeskStage ? (def.deskArrivalY ?? -0.27) : def.arrivalY;
            // Lie transitions include their own smooth turn onto the mattress.
            // Setting this angle immediately caused a visible 180° snap.
            const arrivalAngle = isDeskStage ? (def.deskArrivalRY ?? def.arrivalRY) : def.arrivalRY;
            if (arrivalPose === 'Lie') visitor.poseTargetAngle = arrivalAngle;
            else visitor.model.rotation.y = arrivalAngle;
            // This keeps the visible Sit clip: the patient walks to the
            // chair, then performs the animation while settling on its seat.
            setVisitorPose(visitor, arrivalPose, isDeskStage ? def.deskTreatAnchor : (def.treatAnchor || def.lieAnchor || null));
            break;
          }
        }
      }
      if (visitor.poseTransition) {
        const t = visitor.poseTransition;
        t.elapsed += dt;
        const p = Math.min(1, t.elapsed / t.duration);
        const ease = p * p * (3 - 2 * p);
        visitor.model.position.lerpVectors(t.fromPosition, t.toPosition, ease);
        visitor.model.position.y = THREE.MathUtils.lerp(t.fromY, t.toY, ease);
        const angle = Math.atan2(Math.sin(t.toAngle-t.fromAngle), Math.cos(t.toAngle-t.fromAngle));
        visitor.model.rotation.y = t.fromAngle + angle * Math.min(1, ease * 3);
        if (p === 1) visitor.poseTransition = null;
      }
      restoreWaitingPatientGesture(visitor);
      restorePatientPose(visitor);
      visitor.mixer.update(dt);
      updateVisitorIllnessAnimation(visitor, dt, !!visitor.runAction && visitor.runAction.isRunning() && visitor.runAction.getEffectiveWeight() > .5 && !visitor.waiting);
      updateWaitingPatientGesture(visitor,dt);
    }

    updateCoughPuffs(dt);
    // Open a therapist sofa seat as soon as the current consultation ends.
    advanceTherapistQueue();
    // A patient leaving one room waits at its doorway until their next room
    // has fewer than two people in its queue.
    for (const visitor of visitors) {
      if (visitor.phase !== 'waitingForRoute') continue;
      const def = ROOM_DEFS.find(room => room.id === visitor.waitingForRoom);
      if (def && hasRoomCapacity(def)) {
        visitor.waitingForRoom = null;
        moveToRoomQueue(visitor, def);
      }
    }

    // ── RECEPTION: приём пациента ─────────────────────────────────────────────
    // Проверяем: игрок за стойкой + есть ждущий NPC + не движется
    const atDesk = elevatorFloor === 1 && Math.hypot(player.position.x - RECEPTION_DESK_POS.x,
                               player.position.z - RECEPTION_DESK_POS.z) < RECEPTION_DESK_R;
    const waitingVisitor = visitors.find(v => v.waiting && !v.admitted && v.phase === 'atReception');

    const receptionRoom = waitingVisitor ? pickReceptionRoom() : null;
    if(receptionistState)receptionistState.typing=!!(waitingVisitor&&receptionRoom&&(hospitalSave.hiredDoctors.receptionist||(atDesk&&!moving)));
    if (waitingVisitor && receptionRoom) {
      // Регистратор заполняет таймер медленнее игрока (0.55x)
      const _recepActive = hospitalSave.hiredDoctors.receptionist || (atDesk && !moving);
      if (hospitalSave.hiredDoctors.receptionist) {
        receptionHoldTimer = Math.min(receptionHoldTimer + dt * 0.55 * nearbyDoctorCosmeticMultiplier(RECEPTION_DESK_POS), RECEPTION_HOLD_DUR);
      }
      if (atDesk && !moving) {
        receptionHoldTimer = Math.min(receptionHoldTimer + dt * cosmeticRegistrationMultiplier(), RECEPTION_HOLD_DUR);
      }
      showZProg('reception', receptionHoldTimer / RECEPTION_HOLD_DUR,
                RECEPTION_DESK_POS.x, 2.2, RECEPTION_DESK_POS.z, '🏥', _recepActive);
      if (receptionHoldTimer >= RECEPTION_HOLD_DUR) {
        receptionHoldTimer = 0;
        if(atDesk&&!moving)window.playSound?.('scroll');
        else window.playSoundAt?.('scroll',RECEPTION_DESK_POS.x,RECEPTION_DESK_POS.z,1,{maxDistance:4.8,volume:.82});
        if (tutorialTask?.id === 'reception') {
          setTutorialTask({id:'therapistTreat',textKey:'tasks.therapistTreat'});
        }
        window.trackHospitalEvent?.('patient_registered',{room:receptionRoom?.id||receptionRoom?.levelKey||'unknown',by:hospitalSave.hiredDoctors.receptionist?'receptionist':'player'});
        admitVisitor(waitingVisitor, receptionRoom);
      }
    } else if (waitingVisitor) {
      // Кабинет занят — бар не показываем, таймер сбрасываем
      hideZProg('reception');
      receptionHoldTimer = 0;
    } else {
      hideZProg('reception');
      receptionHoldTimer = 0;
    }

    // ── КАБИНЕТ ПЕДИАТРА: взаимодействия доктора ─────────────────────────────
    const couchPatient = visitors.find(v => v.inTreatment && v.phase === 'onCouch');
    const tablePatient = visitors.find(v => v.inTreatment && v.phase === 'atTable');
    let couchTreatmentActive = false;

    // Кушетка — анализ (бар фиксирован над кушеткой, видно пока есть пациент)
    const atCouch = elevatorFloor === 1 && Math.hypot(player.position.x - COUCH_INTERACT_POS.x,
                               player.position.z - COUCH_INTERACT_POS.z) < COUCH_INTERACT_R;
    if (couchPatient) {
      const pedSpeed = getPediatricSpeedMult();
      let pediatricianReady = false;
      if (hospitalSave.hiredDoctors.roomA) {
        setAutoDoctorTask('roomA', new THREE.Vector3(8.35, 0, 1.0), 'Idle', -PI2);
        pediatricianReady = autoDoctorReachedTask('roomA');
      }
      const _couchActive = pediatricianReady || (atCouch && !moving);
      couchTreatmentActive = _couchActive;
      if (hospitalSave.hiredDoctors.roomA && pediatricianReady) {
        couchHoldTimer = Math.min(couchHoldTimer + dt * 0.62 * pedSpeed * nearbyDoctorCosmeticMultiplier(COUCH_INTERACT_POS), INTERACT_DUR);
      } else if (atCouch && !moving) {
        couchHoldTimer = Math.min(couchHoldTimer + dt * pedSpeed * cosmeticPlayerActionMultiplier(), INTERACT_DUR);
      }
      showZProg('couch', couchHoldTimer / INTERACT_DUR,
                COUCH_INTERACT_POS.x, 2.4, COUCH_INTERACT_POS.z, '🩺', _couchActive);
      if (couchHoldTimer >= INTERACT_DUR) {
        couchHoldTimer = 0;
        if(atCouch&&!moving)window.playSound?.('scroll');
        else window.playSoundAt?.('scroll',COUCH_INTERACT_POS.x,COUCH_INTERACT_POS.z,1,{maxDistance:4.8,volume:.86});
        couchPatient.phase = 'toTable';
        // The lying pose anchor is inside the couch collider. Put the patient
        // at the free edge first; otherwise collision resolution can keep them
        // locked inside the couch while trying to reach the table.
        couchPatient.model.position.set(7.75, 0, 0.25);
        // From this aisle point, the path to the sitting transition is clear
        // of both the couch and the desk.
        setVisitorTarget(couchPatient, new THREE.Vector3(7.75, 0, -1.25));
        if (couchPatient.runAction) {
          [couchPatient.lieAction, couchPatient.idleAction, couchPatient.sitAction].forEach(a => a && a.fadeOut(0.2));
          couchPatient.runAction.reset().fadeIn(0.2).play();
        }
        couchPatient.model.position.y = 0;
      }
    } else {
      hideZProg('couch');
      couchHoldTimer = 0;
    }
    updateCouchHeartParticles(dt, couchTreatmentActive);

    // Стол врача — история болезни (бар фиксирован над столом)
    const atTable = elevatorFloor === 1 && Math.hypot(player.position.x - TABLE_INTERACT_POS.x,
                               player.position.z - TABLE_INTERACT_POS.z) < TABLE_INTERACT_R;
    if (tablePatient) {
      const pedSpeed2 = getPediatricSpeedMult();
      let pediatricianReady = false;
      if (hospitalSave.hiredDoctors.roomA) {
        if (playerSeat?.id === 'therapist') setAutoDoctorTask('roomA', new THREE.Vector3(7.65, 0, -1.45), 'Idle', -PI2);
        else setAutoDoctorTask('roomA', new THREE.Vector3(9.25, 0.32, -0.45), 'Sit', -PI2, THERAPIST_DOCTOR_CHAIR_APPROACH);
        pediatricianReady = autoDoctorReachedTask('roomA');
      }
      const _tableActive = pediatricianReady || (atTable && !moving);
      if (hospitalSave.hiredDoctors.roomA && pediatricianReady) {
        tableHoldTimer = Math.min(tableHoldTimer + dt * 0.62 * pedSpeed2 * nearbyDoctorCosmeticMultiplier(TABLE_INTERACT_POS), INTERACT_DUR);
      } else if (atTable && !moving) {
        tableHoldTimer = Math.min(tableHoldTimer + dt * pedSpeed2 * cosmeticPlayerActionMultiplier(), INTERACT_DUR);
      }
      showZProg('table', tableHoldTimer / INTERACT_DUR,
                TABLE_INTERACT_POS.x, 2.4, TABLE_INTERACT_POS.z, '📋', _tableActive);
      if (tableHoldTimer >= INTERACT_DUR) {
        const tutorialTreatmentDone = tutorialTask?.id === 'therapistTreat';
        tableHoldTimer = 0;
        if(atTable&&!moving)window.playSound?.('scroll');
        else window.playSoundAt?.('scroll',TABLE_INTERACT_POS.x,TABLE_INTERACT_POS.z,1,{maxDistance:4.8,volume:.82});
        tablePatient.inTreatment = false;
        if(tablePatient.starterTherapistPatient)starterTherapistPatientComplete=true;
        if (tutorialTreatmentDone) setNextConstructionTutorialTask();
        tablePatient.pendingCoinReward = (tablePatient.pendingCoinReward || 0) + getPediatricCoinReward();
        earnProfileXp(1);
        if(!tutorialTreatmentDone)recordCareRushTreatment();
        window.trackHospitalEvent?.('treatment_completed',{room:'roomA',by:hospitalSave.hiredDoctors.roomA?'doctor':'player',floor:1});
        const nextExam = assignPatientRoute(tablePatient);
        if (nextExam) {
          if (tablePatient.runAction) {
            [tablePatient.sitAction, tablePatient.lieAction, tablePatient.idleAction].forEach(a => a && a.fadeOut(0.2));
            tablePatient.runAction.reset().fadeIn(0.2).play();
          }
          tablePatient.model.position.y = 0;
          // Сначала пациент отходит от стула: поиск пути изнутри коллайдера
          // кресла давал ему застрять сразу после второго действия педиатра.
          tablePatient.waiting = false;
          tablePatient.poseTransition = null;
          tablePatient.phase = 'leavingPediatricChair';
          setVisitorExitLeg(tablePatient, new THREE.Vector3(7.25, 0, -1.55));
        } else {
          // Route exhaustion still goes through the shared dispatcher so the
          // post-treatment buffet offer can be rolled before the patient goes
          // home.
          sendToCurrentRoute(tablePatient);
        }
      }
    } else {
      hideZProg('table');
      tableHoldTimer = 0;
    }

    // ── КАБИНЕТЫ-ОБСЛЕДОВАНИЯ (через ROOM_DEFS) ──────────────────────────────
    updateBakerySupply(dt);
    updateBakerySupplyFlights(dt);
    updateBakeryPurchaseFlights(dt);
    for (const def of ROOM_DEFS) {
      if ((hospitalSave.roomLevels[def.levelKey] || 0) < 1) continue;
      updateRoom(def, dt);
    }

    // Педиатр-автомат
    if (hospitalSave.hiredDoctors.roomA) {
      if (couchPatient && couchPatient.phase === 'onCouch') {
        setAutoDoctorTask('roomA', new THREE.Vector3(8.35, 0, 1.0), 'Idle', -PI2);
      } else if (tablePatient && tablePatient.phase === 'atTable') {
        // The player and the therapist bot never occupy the same doctor chair.
        if (playerSeat?.id === 'therapist') setAutoDoctorTask('roomA', new THREE.Vector3(7.65, 0, -1.45), 'Idle', -PI2);
        else setAutoDoctorTask('roomA', new THREE.Vector3(9.25, 0.32, -0.45), 'Sit', -PI2, THERAPIST_DOCTOR_CHAIR_APPROACH);
      } else {
        runDoctorIdleRoutine('roomA', dt);
      }
    }
    restoreDoctorGestures();
    updateAutoDoctors(dt);
    updateUpstairsDoctor(dt);
    updateDoctorTreatmentGestures(dt);

    // ── UPGRADE ZONES ─────────────────────────────────────────────────────────
    // Найти зону под игроком
    let nearZone = null;
    for (const zone of upgradeZones) {
      if (!isUpgradeZoneVisible(zone)) continue;
      const d = Math.hypot(player.position.x - zone.pos.x, player.position.z - zone.pos.z);
      if (d < 1.2) { nearZone = zone; break; }
    }
    // A newly revealed marker cannot be paid for while the player is still
    // standing on the previous circle.  Step out, then enter it again.
    if (upgradeExitRequired) {
      const stillOnCircle = upgradeZones.some(zone => Math.hypot(player.position.x - zone.pos.x, player.position.z - zone.pos.z) < 1.45);
      if (stillOnCircle) nearZone = null;
      else upgradeExitRequired = false;
    }

    // Если вышли из зоны — сбросить таймеры
    if (activeZone && activeZone !== nearZone) {
      zoneStandTimer = 0; coinDepositCd = 0; zoneInTime = 0;
    }
    activeZone = nearZone;
    updateGuideArrows(dt);
    const movementCosmeticActive=!!equippedCosmetics.movement;
    window.updateHospitalAudio?.(moving&&!movementCosmeticActive,elevatorFloor,emergencyStretcherCarried,emergencyAmbulanceState,player.position.x,player.position.z,moveDir.lengthSq()>0&&!movementCosmeticActive);

    // Distant cards keep a cheaper visual style, but their screen projection
    // is updated every frame. Throttling this made them visibly jump while the
    // camera followed the player.
    for (const zone of upgradeZones) {
      zone.card.style.visibility = hospitalPrivacyOutside ? 'hidden' : '';
      if (hospitalPrivacyOutside) { zone.card.classList.remove('vis'); continue; }
      const isUpstairsZone = zone.id === 'cardiology' || zone.id === 'doctorCardiology' || zone.id === 'xray' || zone.id === 'doctorXray' || zone.id === 'ultrasound' || zone.id === 'doctorUltrasound' || zone.id === 'ent' || zone.id === 'doctorEnt' || zone.id === 'surgeryBlock' || zone.id === 'surgeryOne' || zone.id === 'surgeryTwo' || zone.id === 'surgeryThree';
      if (isUpstairsZone && elevatorFloor !== 2) { zone.card.classList.remove('vis'); zone.card.style.display = 'none'; continue; }
      if (elevatorFloor === 2 && !isUpstairsZone) { zone.card.classList.remove('vis'); zone.card.style.display = 'none'; continue; }
      if (!isUpgradeZoneVisible(zone)) { zone.card.classList.remove('vis'); continue; }
      const cardDistance=Math.hypot(player.position.x-zone.pos.x,player.position.z-zone.pos.z);
      const v3 = new THREE.Vector3(zone.pos.x, 1.55, zone.pos.z).project(camera);
      if (v3.z < 1) {
        if(zone._cardDistanceLod){if(cardDistance<8.5)zone._cardDistanceLod=false;}
        else if(cardDistance>10)zone._cardDistanceLod=true;
        zone.card.classList.toggle('distance-lod',!!zone._cardDistanceLod);
        const W = innerWidth, H = innerHeight;
        // CSS zoom changes layout coordinates. Project in viewport pixels,
        // then convert to the card's layout space; its bottom stays anchored.
        const cardZoom=window.purchaseCardLayoutZoom||1;
        zone.card.style.left = ((v3.x * 0.5 + 0.5) * W / cardZoom) + 'px';
        zone.card.style.top  = ((-v3.y * 0.5 + 0.5) * H / cardZoom) + 'px';
        zone.card.classList.add('vis');
      } else zone.card.classList.remove('vis');
    }

    // Логика стояния и депозита монет
    // On touch controls a held joystick can push against a collider while the
    // measured position is stationary. Movement intent must also be idle,
    // otherwise a nearby purchase pad deposits coins "by itself".
    const purchaseInputIdle=moveDir.lengthSq()<0.0025;
    if (activeZone && !moving && purchaseInputIdle && playerCoins > 0) {
      const zone = activeZone;
      zoneStandTimer = Math.min(zoneStandTimer + dt * 5 * PROGRESS_SPEED * (cosmeticEquipped('medkit')?1.05:1), 1);

      if (zoneStandTimer >= 1.0 && coinTpl) {
        coinDepositCd -= dt;
        if (coinDepositCd <= 0) {
          zoneInTime += dt + Math.abs(coinDepositCd);
          const speed = 1 + Math.floor(zoneInTime / 0.05);
          coinDepositCd = Math.max(0.012, 0.35 / speed);

          const currentCost = zone.costs[zone.level];
          const batch = Math.min(
            Math.max(1, Math.floor(zoneInTime * zoneInTime * 3)),
            currentCost - zone.paid,
            playerCoins
          );
          playerCoins -= batch;
          zone.paid   += batch;
          hospitalSave.upgradePaid[zone.id] = zone.paid;
          saveGame();

          const coin = coinTpl.clone();
          coin.scale.setScalar(0.35);
          const from = new THREE.Vector3(
            player.position.x + (Math.random() - 0.5) * 0.25, 1.0,
            player.position.z + (Math.random() - 0.5) * 0.25
          );
          coin.position.copy(from);
          (elevatorFloor === 2 ? upstairsScene : scene).add(coin);
          const to = new THREE.Vector3(
            zone.pos.x + (Math.random() - 0.5) * 0.35, 0.25,
            zone.pos.z + (Math.random() - 0.5) * 0.35
          );
          flyingCoins.push({ mesh: coin, from, to, t: 0, dur: 0.32 });

          updateCoinHud();
          drawUpgradePricePad(zone.floor, currentCost - zone.paid);
          updateZoneCardCost(zone);
          if (zone.paid >= currentCost) {
            completeZoneLevel(zone);
            upgradeExitRequired = true;
            zoneStandTimer = 0; coinDepositCd = 0; zoneInTime = 0;
          }
        }
      }
    } else if (!activeZone || moving || !purchaseInputIdle) {
      zoneStandTimer = Math.max(0, zoneStandTimer - dt * 6 * PROGRESS_SPEED);
      if (!activeZone || moving || !purchaseInputIdle) { coinDepositCd = 0; zoneInTime = 0; }
    }

    // Прогресс-кольцо только для активной зоны
    for (const zone of upgradeZones) {
      if (!isUpgradeZoneVisible(zone)) continue;
      const currentCost = zone.costs[zone.level] || 1;
      const pct = zone === activeZone ? THREE.MathUtils.clamp(zone.paid / currentCost, 0, 1) : 0;
      updateProgressRing(zone.prog, pct, dt);
    }

    // Летящие монеты
    for (let i = flyingCoins.length - 1; i >= 0; i--) {
      const f = flyingCoins[i];
      f.t += dt;
      const p = Math.min(f.t / f.dur, 1);
      f.mesh.position.lerpVectors(f.from, f.to, p);
      const arcH = f.arcH !== undefined ? f.arcH : 1.6;
      f.mesh.position.y = f.from.y * (1 - p) + f.to.y * p + Math.sin(p * Math.PI) * arcH;
      f.mesh.rotation.y += dt * (f.spin || 12);
      if (p >= 1) {
        if (f.land && f.amount) {
          // Монета приземлилась плашмя — коллектибл
          f.mesh.position.copy(f.to);
          f.mesh.rotation.x = 0;
          f.mesh.rotation.y = f.landingRY ?? Math.random() * Math.PI * 2;
          worldCoins.push({ mesh: f.mesh, pos: f.to.clone(), amount: f.amount, phase: Math.random() * Math.PI * 2, slotKey: f.slotKey });
        } else {
          f.mesh.parent?.remove(f.mesh);
        }
        flyingCoins.splice(i, 1);
      }
    }

    // Landed coins remain completely still until the player collects them.
    // Floor scenes share X/Z coordinates, but their coins must never share a
    // pickup radius. A first-floor coin remains owned by `scene` while the
    // player is upstairs (and vice versa).
    const activeCoinScene = elevatorFloor === 2 && upstairsScene ? upstairsScene : scene;
    for (let i = worldCoins.length - 1; i >= 0; i--) {
      const c = worldCoins[i];
      if (c.mesh.parent !== activeCoinScene) continue;
      const magnetRadius = (1.1 + (hospitalProfile.bonuses.magnet || 0) * .45) * (cosmeticEquipped('vacuum')?1.35:1);
      if (Math.hypot(player.position.x - c.pos.x, player.position.z - c.pos.z) < magnetRadius) {
        const from = c.mesh.position.clone();
        const to = new THREE.Vector3(player.position.x, 1.1, player.position.z);
        collectingCoins.push({ mesh: c.mesh, from, to, t: 0, amount: c.amount, floor: elevatorFloor });
        if (c.slotKey && _coinSlots[c.slotKey] > 0) _coinSlots[c.slotKey]--;
        worldCoins.splice(i, 1);
      }
    }
    // Монеты летят к игроку и зачисляются.
    for (let i = collectingCoins.length - 1; i >= 0; i--) {
      const c = collectingCoins[i];
      // Do not complete a first-floor collection while the player travelled
      // upstairs during its short magnet animation.
      if (c.floor !== elevatorFloor) continue;
      c.t += dt / 0.22;
      const p = Math.min(c.t, 1);
      c.mesh.position.lerpVectors(c.from, c.to, p);
      c.mesh.position.y = c.from.y * (1 - p) + c.to.y * p + Math.sin(p * Math.PI) * 0.5;
      c.mesh.rotation.y += dt * 18;
      if (p >= 1) {
        c.mesh.parent?.remove(c.mesh);
        const basePayout = Math.max(1, Math.round(c.amount * (1 + (hospitalProfile.bonuses.income || 0) * .10)));
        const payout = applyCosmeticIncomeBonus(basePayout);
        playerCoins += payout;
        // One queued chime per collected coin model. The audio layer spaces
        // simultaneous pickups instead of stacking several loud samples.
        if (window.queueCoinSound) window.queueCoinSound(1);
        updateCoinHud(); saveGame();
        collectingCoins.splice(i, 1);
      }
    }

    // Предметы кабинета мягко появляются после каждого улучшения.
    if (upgradeRevealProps.length > 0) {
      upgradeRevealTime += dt;
      for (let i = upgradeRevealProps.length - 1; i >= 0; i--) {
        const item = upgradeRevealProps[i];
        const p = Math.max(0, Math.min(1, (upgradeRevealTime - item.delay) * 5));
        const ease = 1 - Math.pow(1 - p, 3);
        item.prop.scale.setScalar(0.02 + (item.prop.userData.revealBaseScale - 0.02) * ease);
        item.prop.position.y = item.prop.userData.revealBaseY + (1 - ease) * 0.45;
        if (p >= 1) upgradeRevealProps.splice(i, 1);
      }
    }

    camTarget.lerp(
      new THREE.Vector3(player.position.x, 0, player.position.z),
      1 - Math.exp(-8 * dt)
    );
    camera.position.copy(camTarget).add(responsiveCamOffset);
    camera.lookAt(camTarget.x, 0.8, camTarget.z + 3);
    applyOpeningTutorialCamera();
    updateOpeningTutorialAftermath(dt);
    updateHospitalDialogues();
    updateHospitalSpeechBubbles();
    updateRoomLabelFade(dt);
    updatePlayerProgressMarkers(dt);
    refreshZProgWorldPositions();
    updateBakeryStockAlert();
  }

  applyTreatmentFxPrivacyRoofMask();

  renderer.render(elevatorFloor === 2 && upstairsScene ? upstairsScene : scene, camera);
}

addEventListener('resize', () => {
  updateMobileControlAvailability();
  updateResponsiveCameraOffset();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  syncRenderResolution();
  renderer.setSize(innerWidth, innerHeight);
  requestPortraitOrientation();
});

frame();


