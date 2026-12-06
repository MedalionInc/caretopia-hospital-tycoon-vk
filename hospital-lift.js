// Separate, empty second-floor scene; the first-floor simulation pauses upstairs.
let liftState = 'idle', liftTimer = 0, liftArrivalLock = false;
let upstairsScene = null, upstairsLift = null, floorCaption = null, upstairsVisitorsGroup = null, upstairsEnvironmentGroup = null;
let upstairsLowerBuildingGroup = null, upstairsInterfloorGroup = null;
let upstairsLowerBuildingSignature = '';
let floorSwitchInProgress = false;
let hospitalSecondFloorRoofGroup = null, secondFloorExteriorSignature = '';
let upstairsCardiologyRoom = null, upstairsCardiologyDoctor = null;
let cardiologyDoorFill = null, cardiologyDoorway = null, cardiologyComputer = null;
let upstairsFadeWalls = [], upstairsXrayFadeWalls = [], upstairsUltrasoundFadeWalls = [], upstairsEntFadeWalls = [];
let upstairsXrayRoom = null, upstairsXrayShell = null, xrayGround = null, xrayDoorFill = null, xrayDoorway = null, xrayDoorFrame = null, xrayComputer = null, xrayRoomSign = null, upstairsXrayDoctor = null, xraySignCanvas = null, xraySignTexture = null;
let upstairsUltrasoundRoom = null, upstairsUltrasoundShell = null, ultrasoundGround = null, ultrasoundDoorFill = null, ultrasoundDoorway = null, ultrasoundRoomSign = null, ultrasoundSignCanvas = null, ultrasoundSignTexture = null, upstairsUltrasoundDoctor = null, ultrasoundComputer = null;
let ultrasoundHallSofa = null, entHallSofa = null;
let upstairsEntRoom = null, upstairsEntShell = null, entGround = null, entDoorFill = null, entDoorway = null, entRoomSign = null, entSignCanvas = null, entSignTexture = null, upstairsEntDoctor = null, entDoctorLoading = false, entComputer = null;
const entLevel1Props = [], entLevel2Props = [], entLevel3Props = [];
let upstairsSurgeryRoom = null, surgeryGround = null, surgeryWingLeft = null, surgeryWingRight = null, surgeryTransferAnnexFloor = null, surgeryShell = null, surgeryDoorway = null, surgeryDoorFill = null, surgerySign = null, surgerySignCanvas = null, surgerySignTexture = null;
const surgeryRooms = { surgeryOne: { base: [], advanced: [], shell: null, doctor: null, doctorLoading:false }, surgeryTwo: { base: [], advanced: [], shell: null, doctor: null, doctorLoading:false }, surgeryThree: { base: [], advanced: [], shell: null, doctor: null, doctorLoading:false } };
const surgeryAccessWalls = [];
const surgeryUpperInternalWalls = [];
const surgeryRoomSigns = [];
const surgeryEntranceFadeWalls = [], surgeryBottomFadeWalls = [], surgeryRoomFadeWalls = [];
const ultrasoundLevel1Props = [];
const ultrasoundLevel2Props = [], ultrasoundLevel3Props = [];
let cardiologyRoomSign = null;
let cardiologyRoomSignCanvas = null, cardiologyRoomSignTexture = null;
const cardioLevelProps = [[], [], []];
const cardioVisualLevels = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
const xrayLevel1Props = [];
// Props unlocked by the second X-ray upgrade.  Keeping these in one list makes
// the visual state and the matching collision state use the same level gate.
const xrayLevel2Props = [];
const upstairsColliders = [];

function addUpstairsBox(cx, cz, hw, hd) { const box = { cx, cz, hw, hd }; upstairsColliders.push(box); return box; }
function resolveUpstairsCollisions(px, pz, radius = PLAYER_R) {
  const isVisitor = radius === DOCTOR_R;
  for (let iter = 0; iter < 3; iter++) for (const b of upstairsColliders) {
    if (isVisitor && b.visitorPassable) continue;
    if (b.active && !b.active()) continue;
    const dx = px - b.cx, dz = pz - b.cz;
    const ox = radius + b.hw - Math.abs(dx), oz = radius + b.hd - Math.abs(dz);
    if (ox > 0 && oz > 0) {
      if (ox < oz) px += dx >= 0 ? ox : -ox;
      else pz += dz >= 0 ? oz : -oz;
    }
  }
  return [px, pz];
}
function isUpstairsBlocked(x, z, radius = DOCTOR_R) {
  return upstairsColliders.some(b => (!b.active || b.active()) && Math.abs(x - b.cx) < b.hw + radius && Math.abs(z - b.cz) < b.hd + radius);
}
function upstairsWall(x, z, ry = 0) {
  // Exactly the same factory, transform and source GLB as the first floor.
  const outer = createWallTile(straightTpl, x, z, ry);
  outer.name = 'UpstairsWallTile'; upstairsScene.add(outer);
  return outer;
}
function upstairsDoorway(x, z, ry = 0) {
  const outer = new THREE.Group();
  outer.position.set(x, 0, z); outer.rotation.y = ry;
  const inner = new THREE.Group(); inner.rotation.x = Math.PI / 2;
  inner.add(doorwayTpl.clone(true)); outer.add(inner);
  outer.name = 'UpstairsCardiologyDoorway'; upstairsScene.add(outer);
  return outer;
}
function upstairsProp(template, x, z, ry = 0, y = 0, scale = 1) {
  if (!template) return null;
  const root = new THREE.Group();
  root.position.set(x, y, z); root.rotation.y = ry; root.scale.setScalar(scale);
  root.add(template.clone(true)); upstairsCardiologyRoom.add(root);
  return root;
}
// Keep one physical tile per world metre, exactly like floor() on level one.
// A material clone alone retains the 6×6 corridor repeat and stretches tiles
// on every differently sized upstairs plane.
function upstairsFloor(width, depth, x, z) {
  const material = corridorFloor2.material.clone();
  if (material.map) {
    material.map = material.map.clone(); material.map.wrapS = material.map.wrapT = THREE.RepeatWrapping;
    material.map.repeat.set(width, depth); material.map.needsUpdate = true;
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, .005, z); return mesh;
}
function buildUpstairsXray() {
  upstairsXrayRoom = new THREE.Group(); upstairsXrayRoom.name = 'XrayRoom'; upstairsXrayRoom.visible = false;
  const teal = new THREE.MeshStandardMaterial({color:0x63c7cf, roughness:.6});
  const white = new THREE.MeshStandardMaterial({color:0xf4f7f5, roughness:.8});
  const dark = new THREE.MeshStandardMaterial({color:0x263b45, roughness:.45});
  const add = (geo, mat, x,y,z, ry=0) => { const m=new THREE.Mesh(geo,mat); m.position.set(x,y,z); m.rotation.y=ry; upstairsXrayRoom.add(m); return m; };
  const prop = (template, x, z, ry=0, y=0) => { if (!template) return null; const g=new THREE.Group(); g.position.set(x,y,z); g.rotation.y=ry; g.add(template.clone(true)); upstairsXrayRoom.add(g); return g; };
  // Large room, radiography table and wall Bucky stand.
  add(new THREE.BoxGeometry(4.2,.16,1.45), white, 12.8,.94,11.2);
  add(new THREE.BoxGeometry(3.7,.45,1.1), white, 12.8,.52,11.2);
  add(new THREE.BoxGeometry(3.9,.08,1.18), teal, 12.8,1.03,11.2);
  add(new THREE.BoxGeometry(.18,2.2,1.1), white, 15.1,1.25,9.2);
  add(new THREE.BoxGeometry(.08,1.25,.72), dark, 15.0,1.45,9.2);
  add(new THREE.BoxGeometry(.78,1.35,.58), white, 10.72,.72,14.4);
  add(new THREE.BoxGeometry(.62,.08,.44), dark, 10.72,1.43,14.12);
  // Ceiling rail and the suspended X-ray head, matching the reference layout.
  add(new THREE.CylinderGeometry(.14,.14,1.45,16), white, 12.8,2.55,11.2);
  add(new THREE.BoxGeometry(.55,.34,.42), white, 12.8,1.85,11.2);
  add(new THREE.CylinderGeometry(.18,.18,.18,16), dark, 12.8,1.68,11.2,Math.PI/2);
  // The former white divider after the scan table made the treatment area
  // look closed off and was not needed for either the model or collision.
  // Supporting equipment and room dressing.
  add(new THREE.BoxGeometry(.68,1.55,.16), white, 10.68,.93,8.8);
  add(new THREE.BoxGeometry(.52,.64,.08), teal, 10.68,1.0,8.68); // lead apron rack
  add(new THREE.CylinderGeometry(.30,.30,.08,20), dark, 10.68,.40,8.8);
  add(new THREE.CylinderGeometry(.055,.055,.36,12), white, 10.50,.22,8.8);
  add(new THREE.CylinderGeometry(.055,.055,.36,12), white, 10.86,.22,8.8);
  add(new THREE.BoxGeometry(.7,.55,.55), white, 14.7,.32,14.7); // mobile cart
  add(new THREE.BoxGeometry(.52,.06,.38), dark, 14.7,.63,14.7);
  add(new THREE.CylinderGeometry(.06,.06,.18,12), teal, 14.7,.72,14.7);
  add(new THREE.BoxGeometry(.75,.07,.28), white, 13.2,2.05,8.35); // wall shelf
  add(new THREE.BoxGeometry(.18,.22,.18), teal, 12.85,2.18,8.35);
  add(new THREE.BoxGeometry(.18,.22,.18), teal, 13.55,2.18,8.35);
  add(new THREE.BoxGeometry(.16,.16,.08), teal, 10.45,2.10,14.0); // warning lamp
  // Small staff desk with two matching chairs, like the cardiology room.
  prop(neuroDeskTpl, 14.2, 15.0, PI2);
  // In the gameplay camera the second chair is screen-right (doctor), while
  // the first chair is screen-left (patient).
  prop(doctorChairTpl, 15.05, 15.0, -PI2);
  prop(doctorChairTpl, 13.35, 15.0, PI2);
  // Level 2 turns the basic X-ray bay into a working diagnostic room.  These
  // are separate from the level-1 furniture so the upgrade is immediately
  // visible, rather than only adding the computer on the desk.
  const level2Prop = (template, x, z, ry = 0, y = 0, scale = 1) => {
    const item = prop(template, x, z, ry, y);
    if (!item) return;
    item.scale.setScalar(scale);
    item.visible = false;
    xrayLevel2Props.push(item);
  };
  const level2Unit = (x, z, build) => {
    const unit = new THREE.Group(); unit.position.set(x, 0, z); build(unit);
    unit.visible = false; upstairsXrayRoom.add(unit); xrayLevel2Props.push(unit);
  };
  const unitBox = (parent, size, material, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(x, y, z); parent.add(mesh); return mesh;
  };
  // The previous imported wall props had an oversized hidden pivot and poked
  // through the external wall. These are compact X-ray-specific units with
  // their complete geometry inside the room footprint.
  level2Prop(procedureTrolleyTpl, 14.48, 13.30, -PI2, 0, .88); // instrument trolley
  level2Unit(11.25, 14.15, unit => { // image-control console
    unitBox(unit, [.78,.62,.56], dark, 0,.31,0);
    unitBox(unit, [.88,.09,.66], white, 0,.67,0);
    unitBox(unit, [.50,.31,.06], teal, 0,.92,-.20);
    unitBox(unit, [.35,.05,.04], white, 0,.92,-.235);
  });
  level2Unit(14.40, 9.05, unit => { // movable lead shield
    unitBox(unit, [.16,1.28,.76], teal, 0,.78,0);
    unitBox(unit, [.23,.08,.84], white, 0,1.45,0);
    unitBox(unit, [.48,.08,.50], dark, 0,.06,0);
  });
  level2Unit(11.15, 9.15, unit => { // compact supply cabinet
    unitBox(unit, [.66,.78,.44], white, 0,.39,0);
    unitBox(unit, [.52,.34,.02], teal, 0,.46,-.23);
    unitBox(unit, [.64,.07,.48], dark, 0,.82,0);
  });
  // The X-ray cabinet is on the opposite side of the corridor from
  // cardiology, with its own enlarged 8x8 footprint.
  // Keep a stable list for the same reveal animation used by cardiology.
  // The level-two groups are filtered out when the base room is purchased.
  xrayLevel1Props.push(...upstairsXrayRoom.children.filter(item => !xrayLevel2Props.includes(item)));
  upstairsXrayRoom.position.x = -20; upstairsScene.add(upstairsXrayRoom);
  const canvas = xraySignCanvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 210;
  const texture = xraySignTexture = new THREE.CanvasTexture(canvas); texture.minFilter = THREE.LinearFilter;
  const ctx = canvas.getContext('2d'); ctx.textAlign='center'; ctx.textBaseline='middle';
  const gradient = ctx.createLinearGradient(0,28,0,110); gradient.addColorStop(0,'#ffd06d'); gradient.addColorStop(1,'#f0782e');
  ctx.font='800 56px Nunito, Arial, sans-serif'; ctx.lineJoin='round'; ctx.lineWidth=11; ctx.strokeStyle='rgba(74,38,15,.70)'; const title=window.t?t('rooms.xray','РЕНТГЕН'):'РЕНТГЕН'; ctx.strokeText(title,320,75); ctx.fillStyle=gradient; ctx.fillText(title,320,75);
	  const level = hospitalSave.roomLevels.xray || 1, label = level >= 2 ? (window.t?t('max','MAX'):'MAX') : `${window.t?t('levelShort','Lv.'):'Lv.'} ${level}`;
  ctx.font='800 39px Nunito, Arial, sans-serif'; ctx.lineWidth=8; ctx.strokeStyle='rgba(20,58,79,.82)'; ctx.strokeText(label,320,148); ctx.fillStyle='#fffdf4'; ctx.fillText(label,320,148);
  texture.needsUpdate = true;
  xrayRoomSign = new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));
  xrayRoomSign.position.set(-6,2.45,12); xrayRoomSign.scale.set(4.05,1.33,1); xrayRoomSign.visible=false; upstairsScene.add(xrayRoomSign);
}
function buildUpstairsUltrasound() {
  upstairsUltrasoundRoom = new THREE.Group();
  upstairsUltrasoundRoom.name = 'UltrasoundRoom';
  upstairsUltrasoundRoom.visible = (hospitalSave.roomLevels.ultrasound || 0) > 0;
  upstairsScene.add(upstairsUltrasoundRoom);
  const white = new THREE.MeshStandardMaterial({color:0xf4f7f5, roughness:.78});
  const teal = new THREE.MeshStandardMaterial({color:0x56c4c9, roughness:.55});
  const dark = new THREE.MeshStandardMaterial({color:0x264b58, roughness:.5});
  const add = (geo, mat, x, y, z, ry=0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x,y,z); m.rotation.y=ry; upstairsUltrasoundRoom.add(m); return m; };
  const prop = (template, x, z, ry=0, scale=1) => {
    if (!template) return null;
    const root = new THREE.Group(); root.position.set(x,0,z); root.rotation.y=ry; root.scale.setScalar(scale);
    root.add(template.clone(true)); upstairsUltrasoundRoom.add(root); return root;
  };
  // Clear clinical layout: reporting desk at the entrance, examination couch
  // across the upper half and one dedicated scan chair on its right.
  const ultrasoundCouch = prop(examinationCouchTpl, -5.65, 6.35, 0);
  if(ultrasoundCouch){
    ultrasoundCouch.name='UltrasoundCouch';
    // Rebuild around the original couch bounds to preserve the lying anchor.
    ultrasoundCouch.updateMatrixWorld(true);
    const old=ultrasoundCouch.children[0],bounds=new THREE.Box3().setFromObject(old);
    const size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
    ultrasoundCouch.worldToLocal(center);ultrasoundCouch.remove(old);
    const piece=(w,h,d,mat,x,y,z)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);ultrasoundCouch.add(m);};
    const top=bounds.max.y;
    piece(size.x*.83,.15,size.z*.83,white,center.x,.15,center.z);
    piece(size.x*.42,Math.max(.25,top-.42),size.z*.42,white,center.x,(top-.42)/2+.2,center.z);
    piece(size.x,.16,size.z,white,center.x,top-.23,center.z);
    piece(size.x*.94,.18,size.z*.94,teal,center.x,top-.09,center.z);
    const alongX=size.x>size.z;
    piece(alongX?.40:size.x*.74,.10,alongX?size.z*.74:.40,white,center.x+(alongX?size.x*.31:0),top+.035,center.z+(alongX?0:size.z*.31));
    softenClinicalEquipment(ultrasoundCouch);
  }
  const ultrasoundDesk = prop(neuroDeskTpl, -3.15, 3.20, PI2); if (ultrasoundDesk) ultrasoundDesk.name='UltrasoundDesk';
  const ultrasoundDeskChair = prop(doctorChairTpl, -4.05, 3.20, PI2); if (ultrasoundDeskChair) ultrasoundDeskChair.name='UltrasoundDeskChair';
  const ultrasoundScanChair = prop(doctorChairTpl, -7.25, 6.35, PI2); if (ultrasoundScanChair) ultrasoundScanChair.name='UltrasoundScanChair';
  // Dedicated ultrasound cart beside the couch: wheeled base, console,
  // monitor and probe arm. This replaces the plain white placeholder model.
  const machine = new THREE.Group(); machine.name='UltrasoundMachine'; machine.position.set(-3.10,0,7.15); upstairsUltrasoundRoom.add(machine);
  const unit = (geo,mat,x,y,z) => { const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);machine.add(m);return m; };
  unit(new THREE.BoxGeometry(.82,.12,.66), dark,0,.10,0);
  unit(new THREE.BoxGeometry(.62,.68,.48), white,0,.47,0);
  unit(new THREE.BoxGeometry(.70,.10,.54), teal,0,.86,0);
  unit(new THREE.BoxGeometry(.42,.30,.07), dark,0,1.22,-.14);
  unit(new THREE.BoxGeometry(.34,.20,.025), new THREE.MeshStandardMaterial({color:0x78dfe0,emissive:0x174950,emissiveIntensity:.4}),0,1.22,-.18);
  unit(new THREE.CylinderGeometry(.035,.035,.42,10), dark,.30,.95,.20);
  unit(new THREE.SphereGeometry(.07,10,8), teal,.30,.74,.20);
  for (const x of [-.28,.28]) for (const z of [-.20,.20]) unit(new THREE.CylinderGeometry(.065,.065,.08,10),dark,x,.04,z);
  // Narrow medical supply rack tucked into the far wall corner.
  add(new THREE.BoxGeometry(.48,.76,.24), white, -7.55,.44,3.00);
  add(new THREE.BoxGeometry(.38,.24,.02), teal, -7.55,.49,2.87);
  add(new THREE.BoxGeometry(.50,.06,.28), dark, -7.55,.85,3.00);
  const canvas=ultrasoundSignCanvas=document.createElement('canvas'); canvas.width=640; canvas.height=210;
  const texture=ultrasoundSignTexture=new THREE.CanvasTexture(canvas); texture.minFilter=THREE.LinearFilter;
  const ctx=canvas.getContext('2d'); ctx.textAlign='center'; ctx.textBaseline='middle';
  const grad=ctx.createLinearGradient(0,28,0,110); grad.addColorStop(0,'#ffd06d'); grad.addColorStop(1,'#f0782e');
  ctx.font='800 56px Nunito, Arial, sans-serif'; ctx.lineJoin='round'; ctx.lineWidth=11; ctx.strokeStyle='rgba(74,38,15,.70)'; const title=window.t?t('rooms.ultrasound','УЗИ'):'УЗИ'; ctx.strokeText(title,320,75); ctx.fillStyle=grad; ctx.fillText(title,320,75);
	  ctx.font='800 39px Nunito, Arial, sans-serif'; ctx.lineWidth=8; ctx.strokeStyle='rgba(20,58,79,.82)'; const levelLabel=`${window.t?t('levelShort','Lv.'):'Lv.'} 1`;ctx.strokeText(levelLabel,320,148); ctx.fillStyle='#fffdf4'; ctx.fillText(levelLabel,320,148); texture.needsUpdate=true;
  ultrasoundRoomSign=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));
  ultrasoundRoomSign.position.set(-5,2.45,5); ultrasoundRoomSign.scale.set(4.05,1.33,1); ultrasoundRoomSign.visible = upstairsUltrasoundRoom.visible; upstairsScene.add(ultrasoundRoomSign);
  ultrasoundLevel1Props.push(...upstairsUltrasoundRoom.children);
  const upgradedUnit = (x,z,build,list) => { const g=new THREE.Group(); g.position.set(x,0,z); g.visible=false; build(g); upstairsUltrasoundRoom.add(g); list.push(g); };
  const cube = (g,sz,mat,x,y,z) => { const m=new THREE.Mesh(new THREE.BoxGeometry(...sz),mat);m.position.set(x,y,z);g.add(m);return m; };
  // Level 2: diagnostic wall screen and gel trolley beside the couch.
  upgradedUnit(-7.55,7.20,(g)=>{ cube(g,[.16,1.10,.68],dark,0,.70,0); cube(g,[.05,.54,.46],teal,-.11,.92,0); cube(g,[.56,.08,.74],white,0,.05,0); },ultrasoundLevel2Props);
  upgradedUnit(-4.35,7.20,(g)=>{ cube(g,[.46,.58,.38],white,0,.33,0); cube(g,[.52,.08,.44],teal,0,.67,0); cube(g,[.34,.18,.04],dark,0,.92,-.15); },ultrasoundLevel2Props);
  if (surgeryComputerTpl) {
    ultrasoundComputer = new THREE.Group(); ultrasoundComputer.name='UltrasoundDeskComputer';
    ultrasoundComputer.position.set(-3.15,1.18,3.20); ultrasoundComputer.rotation.y=-PI2;
    ultrasoundComputer.add(surgeryComputerTpl.clone(true)); ultrasoundComputer.visible=false;
    upstairsUltrasoundRoom.add(ultrasoundComputer); ultrasoundLevel2Props.push(ultrasoundComputer);
  }
  // Level 3: a second reporting monitor and compact storage cabinet.
  upgradedUnit(-2.92,5.75,(g)=>{ cube(g,[.58,.70,.34],white,0,.35,0); cube(g,[.42,.30,.04],dark,0,.88,-.18); cube(g,[.32,.20,.02],teal,0,.88,-.205); },ultrasoundLevel3Props);
  upgradedUnit(-7.20,2.65,(g)=>{ cube(g,[.54,.88,.30],white,0,.44,0); cube(g,[.42,.34,.02],teal,0,.50,-.16); cube(g,[.55,.06,.34],dark,0,.91,0); },ultrasoundLevel3Props);
  // A unified rounded finish ties the scan cart and storage units together.
  softenClinicalEquipment(upstairsUltrasoundRoom);
  const cableCurve=new THREE.CatmullRomCurve3([
    new THREE.Vector3(.30,1.0,.20),new THREE.Vector3(.42,.61,.22),new THREE.Vector3(.34,.48,.18),new THREE.Vector3(.30,.74,.20)
  ]);
  machine.add(new THREE.Mesh(new THREE.TubeGeometry(cableCurve,14,.018,6,false),dark));
  for(let i=0;i<5;i++)unit(new THREE.CylinderGeometry(.022,.022,.018,10),white,-.20+i*.09,.925,-.06);
  unit(new THREE.SphereGeometry(.045,12,8),dark,.17,.93,.12);
  // A gel bottle and folded towels make the scanning station recognisable.
  unit(new THREE.CylinderGeometry(.045,.055,.15,12),white,-.25,.99,.15);
  unit(new THREE.CylinderGeometry(.025,.025,.035,10),teal,-.25,1.08,.15);
}
function onUltrasoundLevel(level) {
  makeUpstairsScene();
  if (!upstairsUltrasoundRoom) return;
  upstairsUltrasoundRoom.visible = true;
  if (ultrasoundGround) ultrasoundGround.visible = true;
  if (upstairsUltrasoundShell) upstairsUltrasoundShell.visible = true;
  if (ultrasoundDoorFill) ultrasoundDoorFill.visible = false;
  if (ultrasoundDoorway) ultrasoundDoorway.visible = true;
  if (ultrasoundRoomSign) ultrasoundRoomSign.visible = true;
  if (ultrasoundHallSofa) ultrasoundHallSofa.visible = true;
  upgradeRoomContext = 'ultrasound';
  const reveal = level === 0 ? ultrasoundLevel1Props : level === 1 ? ultrasoundLevel2Props : ultrasoundLevel3Props;
  if (level >= 1) ultrasoundLevel2Props.forEach(item => item.visible=true);
  if (level >= 2) ultrasoundLevel3Props.forEach(item => item.visible=true);
  revealUpgradeProps(reveal, new THREE.Vector3(-5,.4,5));
}
function updateUltrasoundRoomSign() {
  if (!ultrasoundSignCanvas || !ultrasoundSignTexture) return;
  const ctx=ultrasoundSignCanvas.getContext('2d'); ctx.clearRect(0,0,640,210); ctx.textAlign='center'; ctx.textBaseline='middle';
  const grad=ctx.createLinearGradient(0,28,0,110); grad.addColorStop(0,'#ffd06d'); grad.addColorStop(1,'#f0782e');
  ctx.font='800 56px Nunito, Arial, sans-serif'; ctx.lineJoin='round'; ctx.lineWidth=11; ctx.strokeStyle='rgba(74,38,15,.70)'; const title=window.t?t('rooms.ultrasound','УЗИ'):'УЗИ'; ctx.strokeText(title,320,75); ctx.fillStyle=grad; ctx.fillText(title,320,75);
	  const level=hospitalSave.roomLevels.ultrasound||1, label=level>=3?(window.t?t('max','MAX'):'MAX'):`${window.t?t('levelShort','Lv.'):'Lv.'} ${level}`;
  ctx.font='800 39px Nunito, Arial, sans-serif'; ctx.lineWidth=8; ctx.strokeStyle='rgba(20,58,79,.82)'; ctx.strokeText(label,320,148); ctx.fillStyle='#fffdf4'; ctx.fillText(label,320,148); ultrasoundSignTexture.needsUpdate=true;
}
// Rounded replacement for box-authored clinical equipment; retains dimensions
// so existing interaction anchors and furniture collision volumes still match.
function softenClinicalEquipment(root){
  root.traverse(mesh=>{
    if(!mesh.isMesh||mesh.geometry.type!=='BoxGeometry')return;
    const {width:w,height:h,depth:d}=mesh.geometry.parameters;
    const r=Math.min(.075,w*.18,h*.18,d*.18);
    const shape=new THREE.Shape(),a=w/2-r,b=h/2-r;
    shape.moveTo(-a,-b);shape.lineTo(a,-b);shape.lineTo(a,b);shape.lineTo(-a,b);shape.closePath();
    const geo=new THREE.ExtrudeGeometry(shape,{depth:d-2*r,bevelEnabled:true,bevelThickness:r,bevelSize:r,bevelSegments:3,steps:1});
    geo.translate(0,0,-(d-2*r)/2);mesh.geometry=geo;
  });
}

function buildUpstairsEnt() {
  upstairsEntRoom = new THREE.Group(); upstairsEntRoom.name = 'EntRoom';
  upstairsEntRoom.visible = (hospitalSave.roomLevels.ent || 0) > 0; upstairsScene.add(upstairsEntRoom);
  const white=new THREE.MeshStandardMaterial({color:0xf4f7f5,roughness:.78});
  const blue=new THREE.MeshStandardMaterial({color:0x94d5db,roughness:.56});
  const teal=new THREE.MeshStandardMaterial({color:0x3f8794,roughness:.52});
  const dark=new THREE.MeshStandardMaterial({color:0x274d59,roughness:.42});
  const steel=new THREE.MeshStandardMaterial({color:0xaebfc4,roughness:.36,metalness:.32});
  const add=(geo,mat,x,y,z,ry=0,parent=upstairsEntRoom)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.rotation.y=ry;parent.add(m);return m;};
  const group=(x,z,list=entLevel1Props)=>{const g=new THREE.Group();g.position.set(x,0,z);upstairsEntRoom.add(g);list.push(g);return g;};
  const box=(g,size,mat,x,y,z,ry=0)=>add(new THREE.BoxGeometry(...size),mat,x,y,z,ry,g);
  const cyl=(g,r1,r2,h,mat,x,y,z,ry=0)=>add(new THREE.CylinderGeometry(r1,r2,h,16),mat,x,y,z,ry,g);
  const rounded=(g,w,h,d,r,mat,x,y,z)=>{
    const s=new THREE.Shape(), hw=w/2, hh=h/2, q=Math.min(r,hw,hh);
    s.moveTo(-hw+q,-hh);s.lineTo(hw-q,-hh);s.quadraticCurveTo(hw,-hh,hw,-hh+q);s.lineTo(hw,hh-q);s.quadraticCurveTo(hw,hh,hw-q,hh);s.lineTo(-hw+q,hh);s.quadraticCurveTo(-hw,hh,-hw,hh-q);s.lineTo(-hw,-hh+q);s.quadraticCurveTo(-hw,-hh,-hw+q,-hh);
    const geo=new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelThickness:.035,bevelSize:.035,bevelSegments:3,curveSegments:8});geo.translate(0,0,-d/2);return add(geo,mat,x,y,z,0,g);
  };

  // Central reclining ENT chair: seat, angled back, headrest, arms and footrest.
  const chair=group(7.05,5.45);
  cyl(chair,.48,.54,.12,white,0,.10,0);cyl(chair,.17,.21,.43,steel,0,.36,.04);
  rounded(chair,1.02,.20,.86,.15,white,0,.61,-.08);
  rounded(chair,.89,.20,.76,.16,teal,0,.70,-.08);
  const shellBack=rounded(chair,.94,1.10,.23,.18,white,0,1.24,.36);shellBack.rotation.x=-.16;
  const back=rounded(chair,.80,.92,.17,.17,teal,0,1.26,.20);back.rotation.x=-.16;
  rounded(chair,.53,.28,.21,.12,blue,0,1.84,.37);
  for(const x of [-.53,.53]){
    cyl(chair,.035,.035,.30,steel,x,.73,-.02);
    rounded(chair,.17,.12,.62,.07,white,x,.91,-.09);
    rounded(chair,.14,.06,.54,.035,teal,x,.98,-.09);
  }
  rounded(chair,.66,.16,.44,.09,white,0,.48,-.67);
  rounded(chair,.59,.09,.39,.07,teal,0,.58,-.67);
  rounded(chair,.60,.09,.32,.07,dark,0,.27,-.91);

  // Compact instrument cabinets flank the chair, leaving the doorway and centre aisle clear.
  const leftUpper=group(5.00,7.25,entLevel2Props); leftUpper.visible=false; leftUpper.rotation.y=PI2; box(leftUpper,[.42,.72,1.25],white,0,.36,0); box(leftUpper,[.47,.07,1.34],white,0,.75,0); box(leftUpper,[.05,.19,1.06],teal,.24,.38,0); box(leftUpper,[.06,.05,.18],steel,.28,.52,-.30); box(leftUpper,[.06,.05,.18],steel,.28,.52,.30); box(leftUpper,[.20,.08,.26],blue,.24,.88,-.30); box(leftUpper,[.20,.08,.26],blue,.24,.88,.30);
  const leftLower=group(5.10,3.05); leftLower.rotation.y=PI2; box(leftLower,[.42,.72,.82],white,0,.36,0); box(leftLower,[.47,.07,.90],white,0,.75,0); box(leftLower,[.05,.19,.64],teal,.24,.38,0); box(leftLower,[.16,.05,.26],steel,.28,.91,0);
  const rightCab=group(9.55,6.55,entLevel3Props); rightCab.visible=false; rightCab.rotation.y=Math.PI; box(rightCab,[.56,.88,1.55],white,0,.44,0); box(rightCab,[.60,.07,1.65],white,0,.92,0); box(rightCab,[.05,.19,1.36],teal,.32,.42,0); box(rightCab,[.18,.08,.28],blue,.32,1.03,-.52); box(rightCab,[.18,.08,.28],blue,.32,1.03,.02); box(rightCab,[.18,.08,.28],blue,.32,1.03,.52); box(rightCab,[.05,.05,1.18],steel,.34,.73,0);

  // The doctor has a real desk and chair from the first level; only the computer is an L2 upgrade.
  // Desk runs parallel to the lower wall, with chair and computer aligned to it.
  const desk=group(8.20,2.75); desk.name='EntStandardDesk'; desk.rotation.y=0; if (neuroDeskTpl) desk.add(neuroDeskTpl.clone(true)); else { rounded(desk,1.38,.78,.48,.10,white,0,.39,0); rounded(desk,1.50,.08,.58,.08,white,0,.82,0); }
  const doctorChair=group(8.20,3.75); doctorChair.name='EntStandardDoctorChair'; doctorChair.rotation.y=Math.PI;
  if (doctorChairTpl) doctorChair.add(doctorChairTpl.clone(true)); else { cyl(doctorChair,.27,.27,.12,blue,0,.62,0); cyl(doctorChair,.06,.06,.54,steel,0,.34,0); cyl(doctorChair,.34,.34,.07,dark,0,.06,0); }
  // L2 adds a computer aligned with the standard desk.
  if (surgeryComputerTpl) { entComputer=new THREE.Group(); entComputer.name='EntDeskComputer'; entComputer.position.set(8.20,1.18,2.75); entComputer.rotation.y=0; entComputer.add(surgeryComputerTpl.clone(true)); entComputer.visible=false; upstairsEntRoom.add(entComputer); entLevel2Props.push(entComputer); }

  // L3 completes the room with a compact supply trolley.
  const trolley=group(9.20,3.55,entLevel3Props); trolley.visible=false; box(trolley,[.72,.66,.46],white,0,.33,0); box(trolley,[.82,.07,.56],steel,0,.70,0); cyl(trolley,.055,.055,.22,dark,-.27,.11,-.16); cyl(trolley,.055,.055,.22,dark,.27,.11,-.16); cyl(trolley,.055,.055,.22,dark,-.27,.11,.16); cyl(trolley,.055,.055,.22,dark,.27,.11,.16);
  const wallKit=group(8.75,7.42,entLevel3Props); wallKit.visible=false; box(wallKit,[1.05,.54,.10],white,0,1.18,0); box(wallKit,[.34,.20,.04],teal,-.28,1.18,-.07); box(wallKit,[.34,.20,.04],teal,.28,1.18,-.07); box(wallKit,[.86,.06,.15],steel,0,.82,0);

  const canvas=entSignCanvas=document.createElement('canvas');canvas.width=640;canvas.height=210;entSignTexture=new THREE.CanvasTexture(canvas);entSignTexture.minFilter=THREE.LinearFilter;
  entRoomSign=new THREE.Sprite(new THREE.SpriteMaterial({map:entSignTexture,transparent:true,depthTest:false})); entRoomSign.position.set(7,2.45,5);entRoomSign.scale.set(4.05,1.33,1);entRoomSign.visible=upstairsEntRoom.visible;upstairsScene.add(entRoomSign); updateEntRoomSign();
}
function onEntLevel(level) {
  makeUpstairsScene(); if(!upstairsEntRoom)return;
  upstairsEntRoom.visible=true; if(entGround)entGround.visible=true; if(upstairsEntShell)upstairsEntShell.visible=true; if(entDoorFill)entDoorFill.visible=false; if(entDoorway)entDoorway.visible=true; if(entRoomSign)entRoomSign.visible=true; if(entHallSofa)entHallSofa.visible=true;
  if(level>=1)entLevel2Props.forEach(item=>item.visible=true); if(level>=2)entLevel3Props.forEach(item=>item.visible=true);
  upgradeRoomContext='ent'; revealUpgradeProps(level===0?entLevel1Props:level===1?entLevel2Props:entLevel3Props,new THREE.Vector3(7,.4,5));
}
function updateEntRoomSign() {
  if(!entSignCanvas||!entSignTexture)return;const ctx=entSignCanvas.getContext('2d');ctx.clearRect(0,0,640,210);ctx.textAlign='center';ctx.textBaseline='middle';const grad=ctx.createLinearGradient(0,28,0,110);grad.addColorStop(0,'#ffd06d');grad.addColorStop(1,'#f0782e');
  ctx.font='800 56px Nunito, Arial, sans-serif';ctx.lineJoin='round';ctx.lineWidth=11;ctx.strokeStyle='rgba(74,38,15,.70)';const title=window.t?t('rooms.ent','ЛОР'):'ЛОР';ctx.strokeText(title,320,75);ctx.fillStyle=grad;ctx.fillText(title,320,75);
	  const level=hospitalSave.roomLevels.ent||1,label=level>=3?(window.t?t('max','MAX'):'MAX'):`${window.t?t('levelShort','Lv.'):'Lv.'} ${level}`;ctx.font='800 39px Nunito, Arial, sans-serif';ctx.lineWidth=8;ctx.strokeStyle='rgba(20,58,79,.82)';ctx.strokeText(label,320,148);ctx.fillStyle='#fffdf4';ctx.fillText(label,320,148);entSignTexture.needsUpdate=true;
}
function spawnEntDoctor() {
  if (upstairsEntDoctor || entDoctorLoading || !upstairsScene) return;
  entDoctorLoading=true;
  loader.load('Models/staff/LabTechnicianNPC.glb?v=2', gltf => {
    entDoctorLoading=false;
    const model=gltf.scene; model.scale.setScalar(.48); model.traverse(node=>{if(node.isMesh&&/(^Cube$|_Cube$|^Studio_floor$)/.test(node.name))node.visible=false;});
    model.position.set(8.20,.23,3.75); model.rotation.y=Math.PI; upstairsScene.add(model); upstairsEntDoctor=model;
    const mixer=new THREE.AnimationMixer(model); const sit=THREE.AnimationClip.findByName(gltf.animations,'Sit'); const idle=THREE.AnimationClip.findByName(gltf.animations,'Idle')||gltf.animations[0]; const walk=THREE.AnimationClip.findByName(gltf.animations,'Walk')||THREE.AnimationClip.findByName(gltf.animations,'Run');
    model.userData.upstairsDoctor={mixer,idleAction:idle?mixer.clipAction(idle):null,walkAction:walk?mixer.clipAction(walk):null,sitAction:sit?mixer.clipAction(sit):null,pose:null,task:null,ready:false,idleIndex:0,idleTimer:12,yieldSeatForPlayer:false};
    playUpstairsDoctorPose(model.userData.upstairsDoctor,'Sit');
  },undefined,()=>{entDoctorLoading=false;});
}
function setEntDoctorSeatOccupied(byDoctor) {
  const state=upstairsEntDoctor?.userData?.upstairsDoctor;if(!state)return;
  state.yieldSeatForPlayer=!byDoctor;state.task=null;state.taskKey=null;state.ready=false;
}
function buildUpstairsSurgeryBlock() {
  upstairsSurgeryRoom=new THREE.Group(); upstairsSurgeryRoom.name='SurgeryBlock'; upstairsSurgeryRoom.visible=(hospitalSave.roomLevels.surgeryBlock||0)>0; upstairsScene.add(upstairsSurgeryRoom);
  const white=new THREE.MeshStandardMaterial({color:0xf5f8f6,roughness:.75}), teal=new THREE.MeshStandardMaterial({color:0x48bfc6,roughness:.5}), dark=new THREE.MeshStandardMaterial({color:0x234b58,roughness:.42}), steel=new THREE.MeshStandardMaterial({color:0xa9bec3,roughness:.32,metalness:.3});
  const g=(x,z,list)=>{const o=new THREE.Group();o.position.set(x,0,z);upstairsSurgeryRoom.add(o);list.push(o);return o;}; const box=(o,s,m,x,y,z)=>{const v=new THREE.Mesh(new THREE.BoxGeometry(...s),m);v.position.set(x,y,z);o.add(v);return v;}; const cyl=(o,r,h,m,x,y,z)=>{const v=new THREE.Mesh(new THREE.CylinderGeometry(r,r,h,18),m);v.position.set(x,y,z);o.add(v);return v;};
  // A bought operating room receives an operating table, surgical lamp and
  // anaesthesia cart first; level two adds sterile storage and its surgeon.
  const createTheatre=(id,x,z)=>{const room=surgeryRooms[id];
    // This shell is deliberately inside the existing operating block.  It is
    // hidden until this exact theatre is bought, so an empty block stays open.
    const shell=new THREE.Group();shell.name=`${id}-interior`;shell.visible=(hospitalSave.roomLevels[id]||0)>=1;upstairsSurgeryRoom.add(shell);room.shell=shell;
    const wall=(wx,wz,ry=0)=>{const w=upstairsWall(wx,wz,ry);shell.add(w);return w;};
    // Door opens from the internal passage at z=-2.  Walls beside it frame a
    // real room, while the original outside walls of the operating block stay unchanged.
    const topLeft=wall(x-2,-4), topRight=wall(x+2,-4), door=upstairsDoorway(x,-4,Math.PI);shell.add(door);surgeryRoomFadeWalls.push({id,walls:[topLeft,topRight,door]});
    if(id!=='surgeryThree')for(const wz of[-7,-5])wall(x+3,wz,PI2);
    // Rounded, elongated operating couch: capsule-shaped layers instead of a square block.
    const table=g(x+1.25,z,room.base);table.rotation.y=PI2;box(table,[1.14,.20,2.12],white,0,1.02,0);cyl(table,.57,.20,white,0,1.02,-1.06);cyl(table,.57,.20,white,0,1.02,1.06);box(table,[.98,.13,1.82],dark,0,1.18,0);cyl(table,.49,.13,dark,0,1.18,-.91);cyl(table,.49,.13,dark,0,1.18,.91);box(table,[.88,.13,1.64],teal,0,1.34,0);cyl(table,.44,.13,teal,0,1.34,-.82);cyl(table,.44,.13,teal,0,1.34,.82);box(table,[.68,.82,.68],steel,0,.54,0);box(table,[1.12,.13,1.64],dark,0,.12,0);
    table.scale.set(.78,.90,.72);
    const lamp=g(x+1.25,z,room.base);cyl(lamp,.07,2.0,white,0,3.0,0);box(lamp,[2.55,.10,.12],white,0,3.95,0);cyl(lamp,.48,.10,white,-.72,3.73,0);cyl(lamp,.48,.10,white,.72,3.73,0);
    const anaesthesia=g(x-1.85,-6.9,room.base);box(anaesthesia,[.72,.94,.55],white,0,.47,0);box(anaesthesia,[.62,.10,.42],teal,0,1.01,0);box(anaesthesia,[.43,.29,.05],dark,0,1.32,-.23);cyl(anaesthesia,.055,.18,dark,-.25,.10,-.18);cyl(anaesthesia,.055,.18,dark,.25,.10,-.18);
    const cabinet=g(x+2.0,z+1.95,room.advanced);cabinet.visible=false;box(cabinet,[.72,1.25,.44],white,0,.62,0);box(cabinet,[.58,.38,.04],dark,0,1.22,-.24);box(cabinet,[.46,.24,.02],teal,0,1.22,-.275);
    const trolley=g(x-2.05,z+1.75,room.advanced);trolley.visible=false;box(trolley,[.82,.62,.55],white,0,.31,0);box(trolley,[.98,.08,.66],steel,0,.67,0);[-.30,.30].forEach(px=>[-.19,.19].forEach(pz=>cyl(trolley,.055,.18,dark,px,.10,pz)));
    cabinet.position.z=-5.5;trolley.position.z=-5.5;
    const accent=new THREE.MeshStandardMaterial({color:id==='surgeryOne'?0x65c8c1:id==='surgeryTwo'?0x859fce:0xb59ac9,roughness:.65});
    // Segmented upholstery, side rails and a shaped head cushion.
    box(table,[.76,.09,.38],white,0,1.44,-.75);
    for(const tz of [-.30,.36])box(table,[.88,.025,.018],white,0,1.414,tz);
    for(const tx of [-.60,.60]){box(table,[.045,.06,1.65],steel,tx,1.05,0);box(table,[.18,.09,.61],accent,tx,1.31,-.25);}
    for(const lx of [-.72,.72])for(const dx of [-.19,.19])for(const dz of [-.19,.19])cyl(lamp,.105,.025,teal,lx+dx,3.665,dz);
    // Readable patient monitor and controls on the anaesthesia cart.
    box(anaesthesia,[.36,.22,.012],teal,0,1.32,-.263);
    const trace=[[-.15,0],[-.08,0],[-.04,.065],[0,-.06],[.04,.08],[.08,0],[.15,0]].map(([a,b])=>new THREE.Vector3(a,1.32+b,-.273));
    anaesthesia.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(trace),new THREE.LineBasicMaterial({color:0xf0fff0})));
    for(const y of [.25,.51,.77]){box(anaesthesia,[.61,.18,.022],accent,0,y,-.29);box(anaesthesia,[.18,.025,.035],steel,0,y,-.31);}
    // Sterile trays, instruments and folded dressing packs stay on the trolley.
    box(trolley,[.58,.035,.35],dark,0,.73,0);
    for(let i=0;i<4;i++){box(trolley,[.025,.025,.23],steel,-.19+i*.12,.76,0);cyl(trolley,.032,.018,steel,-.19+i*.12,.76,.12);}
    for(const y of [.17,.23,.29])box(trolley,[.32,.05,.27],white,.12,y,0);
    for(const y of [.30,.60,.90]){box(cabinet,[.61,.19,.022],accent,0,y,-.24);box(cabinet,[.17,.025,.035],steel,0,y,-.26);}
    // Wall-mounted supply rail adds detail without occupying walking space.
    const rail=g(x,-7.82,room.base);
    box(rail,[2.0,.18,.10],accent,0,1.65,0);
    for(const px of [-.70,-.25,.25,.70]){box(rail,[.23,.28,.13],white,px,1.38,-.025);box(rail,[.13,.08,.018],teal,px,1.40,-.10);}
    const clock=g(x-1.0,-7.84,room.base);const face=cyl(clock,.25,.045,white,0,2.22,0);face.rotation.x=PI2;
    box(clock,[.025,.16,.018],dark,0,2.27,-.03);box(clock,[.12,.025,.018],dark,.05,2.22,-.03);
  };
  createTheatre('surgeryOne',-5,-6.5); createTheatre('surgeryTwo',1,-6.5); createTheatre('surgeryThree',7,-6.5);
  // Purpose-built rounded lounge furniture, with a clear central transfer aisle.
  const common=new THREE.Group();common.name='SurgeryBlockCommonInterior';upstairsSurgeryRoom.add(common);
  const wood=new THREE.MeshStandardMaterial({color:0xcda77e,roughness:.8});
  const fabric=new THREE.MeshStandardMaterial({color:0x689f9d,roughness:.95});
  const cream=new THREE.MeshStandardMaterial({color:0xe9e2d3,roughness:.95});
  const round=(parent,w,h,d,r,mat,x,y,z)=>{
    const shape=new THREE.Shape(),a=w/2,b=d/2;
    shape.moveTo(-a+r,-b);shape.lineTo(a-r,-b);shape.quadraticCurveTo(a,-b,a,-b+r);
    shape.lineTo(a,b-r);shape.quadraticCurveTo(a,b,a-r,b);shape.lineTo(-a+r,b);shape.quadraticCurveTo(-a,b,-a,b-r);shape.lineTo(-a,-b+r);shape.quadraticCurveTo(-a,-b,-a+r,-b);
    const geo=new THREE.ExtrudeGeometry(shape,{depth:h,bevelEnabled:true,bevelSize:.035,bevelThickness:.035,bevelSegments:2,steps:1,curveSegments:5});geo.rotateX(-Math.PI/2);
    const mesh=new THREE.Mesh(geo,mat);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
  };
  const solid=(x,z,hw,hd)=>{addUpstairsBox(x,z,hw,hd).active=()=> (hospitalSave.roomLevels.surgeryBlock||0)>0;};
  const plant=(x,z,scale)=>{if(!plantTallTpl)return;const root=new THREE.Group();root.position.set(x,0,z);root.scale.setScalar(scale);root.add(plantTallTpl.clone(true));common.add(root);solid(x,z,.3,.3);};
  const lounge=(x,z)=>{
    const root=new THREE.Group();root.name='RoundedWaitingSofa';root.position.set(x,0,z);common.add(root);
    round(root,3.1,.18,1.0,.22,wood,0,.18,0);
    round(root,3.0,.48,.24,.11,fabric,0,.54,.38);
    for(const sx of [-.98,0,.98])round(root,.91,.19,.78,.17,fabric,sx,.39,-.08);
    for(const sx of [-1.43,1.43])round(root,.22,.39,.88,.10,fabric,sx,.40,0);
    for(const sx of [-1.12,1.12])for(const sz of [-.28,.28])cyl(root,.055,.18,dark,sx,.09,sz);
    round(root,.42,.30,.17,.08,cream,-.98,.62,.19);
    solid(x,z,1.57,.54);
    // Low nesting tables stay within the seating alcove, away from doors.
    for(const [dx,dz,r,h] of [[-.40,-1.12,.43,.40],[.35,-1.02,.32,.32]]){
      cyl(common,r,.07,wood,x+dx,h,z+dz);cyl(common,.10,h,dark,x+dx,h/2,z+dz);
      solid(x+dx,z+dz,r,r);
    }
    round(common,.28,.025,.20,.025,cream,x-.42,.45,z-1.13);
    round(common,.24,.025,.18,.025,teal,x-.37,.48,z-1.10);
  };
  lounge(-5.35,.65);lounge(6.65,.65);
  plant(-.50,-.55,.65);plant(2.50,-.55,.65);plant(-7.4,.65,.72);plant(8.65,.65,.72);
  // Hospitality cabinet against the outside wall; rounded top and tidy storage.
  round(common,.64,.70,1.65,.14,white,-7.52,.10,-1.55);
  round(common,.72,.08,1.74,.14,wood,-7.52,.82,-1.55);solid(-7.52,-1.55,.40,.90);
  if(waterCoolerTpl){const cooler=waterCoolerTpl.clone(true);cooler.position.set(9.25,0,-.35);cooler.scale.setScalar(.76);common.add(cooler);solid(9.25,-.35,.37,.35);}
  for(const z of [-1.95,-1.55,-1.15]){cyl(common,.085,.17,cream,-7.50,.96,z);}
  // Timber slats and framed botanical relief are fixed to the left wall.
  for(let i=0;i<12;i++)box(common,[.055,1.65,.065],wood,-7.85,1.25,-.6-i*.23);
  for(const z of [-1.10,-2.45]){
    box(common,[.07,.85,.75],white,-7.78,1.90,z);
    box(common,[.025,.72,.62],cream,-7.73,1.90,z);
    for(let i=0;i<3;i++){const leaf=new THREE.Mesh(new THREE.SphereGeometry(.12,10,6),fabric);leaf.scale.set(.13,1.7,.75);leaf.position.set(-7.70,1.72+i*.15,z+(i%2?.10:-.10));common.add(leaf);}
  }
  // Paired transfer lift from the emergency intake. It lives in a dedicated
  // exterior annex beyond x=10, completely outside the ENT cabinet.
  surgeryTransferAnnexFloor=upstairsFloor(6,4,13,0);common.add(surgeryTransferAnnexFloor);
  for(const z of[-1,1])common.add(upstairsWall(16,z,-PI2));
  for(const x of[11,13,15])common.add(upstairsWall(x,-2,Math.PI));
  common.add(upstairsWall(11,2,0));common.add(upstairsWall(15,2,0));
  if(elevatorProp){
    emergencyLiftUpper=elevatorProp.clone(true); emergencyLiftUpper.name='EmergencyTransferLiftUpper';
    emergencyLiftUpper.position.set(13,0,2); emergencyLiftUpper.rotation.y=0;
    common.add(emergencyLiftUpper); setLiftDoors(emergencyLiftUpper,0);
    box(common,[.16,2.48,.20],teal,11.72,1.24,1.98);
    box(common,[.16,2.48,.20],teal,14.28,1.24,1.98);
    box(common,[2.72,.16,.22],teal,13,2.40,1.98);
  }
  const c=surgerySignCanvas=document.createElement('canvas');c.width=640;c.height=210;surgerySignTexture=new THREE.CanvasTexture(c);surgerySignTexture.minFilter=THREE.LinearFilter;surgerySign=new THREE.Sprite(new THREE.SpriteMaterial({map:surgerySignTexture,transparent:true,depthTest:false}));surgerySign.position.set(1,2.65,-4);surgerySign.scale.set(5,1.45,1);surgerySign.visible=upstairsSurgeryRoom.visible;upstairsScene.add(surgerySign);updateSurgeryBlockSign();
  [['surgeryOne','ОПЕР. №1',-5],['surgeryTwo','ОПЕР. №2',1],['surgeryThree','ОПЕР. №3',7]].forEach(([id,title,x])=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=210;const texture=new THREE.CanvasTexture(canvas);texture.minFilter=THREE.LinearFilter;const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));sprite.position.set(x,2.45,-4);sprite.scale.set(3.7,1.22,1);sprite.visible=false;upstairsScene.add(sprite);surgeryRoomSigns.push({id,title,x,canvas,texture,sprite,level:-1});});
}
function updateSurgeryBlockSign(){if(!surgerySignCanvas)return;const c=surgerySignCanvas.getContext('2d'),title=window.t?t('rooms.surgeryBlock','ОПЕРАЦИОННЫЙ БЛОК'):'ОПЕРАЦИОННЫЙ БЛОК',subtitle=window.t?t('surgeryRooms','ПАЛАТЫ ОПЕРАЦИЙ'):'ПАЛАТЫ ОПЕРАЦИЙ';c.clearRect(0,0,640,210);c.textAlign='center';c.textBaseline='middle';c.font='800 52px Nunito,Arial';c.lineWidth=11;c.strokeStyle='rgba(74,38,15,.7)';c.strokeText(title,320,75);c.fillStyle='#f5ad4e';c.fillText(title,320,75);c.font='800 39px Nunito,Arial';c.lineWidth=8;c.strokeStyle='rgba(20,58,79,.82)';c.strokeText(subtitle,320,148);c.fillStyle='#fffdf4';c.fillText(subtitle,320,148);surgerySignTexture.needsUpdate=true;}
function updateSurgeryRoomSigns(){let inRoom=false;surgeryRoomSigns.forEach(sign=>{const level=hospitalSave.roomLevels[sign.id]||0;const inside=level>0&&player.position.x>sign.x-2.75&&player.position.x<sign.x+2.75&&player.position.z>-7.8&&player.position.z<-.15;sign.sprite.visible=inside;inRoom||=inside;if(level!==sign.level){const title=window.t?t(`rooms.${sign.id}`,sign.title):sign.title,c=sign.canvas.getContext('2d');c.clearRect(0,0,640,210);c.textAlign='center';c.textBaseline='middle';c.font='800 50px Nunito,Arial';c.lineWidth=11;c.strokeStyle='rgba(74,38,15,.7)';c.strokeText(title,320,76);c.fillStyle='#f5ad4e';c.fillText(title,320,76);c.font='800 38px Nunito,Arial';c.lineWidth=8;c.strokeStyle='rgba(20,58,79,.82)';const label=level>=2?(window.t?t('max','MAX'):'MAX'):`${window.t?t('levelShort','Lv.'):'Lv.'} ${level}`;c.strokeText(label,320,148);c.fillStyle='#fffdf4';c.fillText(label,320,148);sign.texture.needsUpdate=true;sign.level=level;}});if(surgerySign)surgerySign.visible=!!(hospitalSave.roomLevels.surgeryBlock||0)&&!inRoom;}
function fadeSurgeryWallSet(walls,target,dt){walls.forEach(w=>w?.traverse(node=>{if(!node.isMesh)return;if(!node.material._surgeryFade){node.material=node.material.clone();node.material.transparent=true;node.material.depthWrite=true;node.material._surgeryFade=true;}node.material.opacity+=(target-node.material.opacity)*(1-Math.exp(-8*dt));}));}
function updateSurgeryWallFade(dt){if(elevatorFloor!==2)return;const p=player.position,built=(hospitalSave.roomLevels.surgeryBlock||0)>0;const nearBottom=built&&p.x>-7.85&&p.x<9.85&&p.z>-7.95&&p.z<-5.35;fadeSurgeryWallSet(surgeryBottomFadeWalls,nearBottom?.12:1,dt);const aboveEntrance=p.z>.15&&p.z<3&&p.x>-2.2&&p.x<4.2;fadeSurgeryWallSet(surgeryEntranceFadeWalls,aboveEntrance?.12:1,dt);surgeryRoomFadeWalls.forEach(({id,walls})=>{const x={surgeryOne:-5,surgeryTwo:1,surgeryThree:7}[id];const above=built&&(hospitalSave.roomLevels[id]||0)>0&&p.x>x-2.8&&p.x<x+2.8&&p.z>-4&&p.z<-.15;fadeSurgeryWallSet(walls,above?.12:1,dt);});}
function onSurgeryBlockLevel(level){makeUpstairsScene();upstairsSurgeryRoom.visible=true;surgeryGround.visible=true;surgeryWingLeft.visible=true;surgeryWingRight.visible=true;surgeryShell.visible=true;surgeryDoorFill.visible=false;surgeryDoorway.visible=true;surgerySign.visible=true;
  // Keep the two wall tiles beside the entrance. Only the middle 2m tile is
  // replaced by the doorway, so the contour stays continuous with the rooms.
  surgeryAccessWalls.forEach((w,index)=>w.visible=index!==1);
  // The operation room opens into its two side extensions, while UZI and ENT
  // retain their own lower walls and remain separate rooms.
  surgeryUpperInternalWalls.forEach(w=>w.visible=false);
  upstairsUltrasoundFadeWalls.forEach(w=>w.visible=!!upstairsUltrasoundShell?.visible); upstairsEntFadeWalls.forEach(w=>w.visible=!!upstairsEntShell?.visible);
  upgradeRoomContext='surgeryBlock';}
function spawnSurgeryDoctor(id,x,z){
  const room=surgeryRooms[id];if(room.doctor||room.doctorLoading||!upstairsScene)return;room.doctorLoading=true;
  loader.load('Models/staff/LabTechnicianNPC.glb?v=2',gltf=>{if(room.doctor)return;
    room.doctorLoading=false;
    const model=gltf.scene;model.scale.setScalar(.48);model.traverse(node=>{if(node.isMesh&&/(^Cube$|_Cube$|^Studio_floor$)/.test(node.name))node.visible=false;});
    model.position.set(x,0,z);model.rotation.y=Math.PI;upstairsScene.add(model);room.doctor=model;
    const mixer=new THREE.AnimationMixer(model),idle=THREE.AnimationClip.findByName(gltf.animations,'Idle')||gltf.animations[0],walk=THREE.AnimationClip.findByName(gltf.animations,'Walk')||THREE.AnimationClip.findByName(gltf.animations,'Run');
    model.userData.surgeryDoctor={mixer,idleAction:idle?mixer.clipAction(idle):null,walkAction:walk?mixer.clipAction(walk):null,pose:null,index:0,timer:3,target:null};
    playUpstairsDoctorPose(model.userData.surgeryDoctor,'Idle');
  },undefined,()=>{room.doctorLoading=false;});
}
function updateSurgeryDoctors(dt){
  const centres={surgeryOne:-5,surgeryTwo:1,surgeryThree:7};
  Object.entries(surgeryRooms).forEach(([id,room])=>{
    const model=room.doctor,state=model?.userData?.surgeryDoctor;if(!model||!state)return;
    const x=centres[id],route=[
      {x:x-.55,z:-5.15,pause:4.5},
      {x:x-1.15,z:-5.85,pause:2.8},
      {x:x-.70,z:-6.70,pause:3.4},
      {x:x-.20,z:-5.55,pause:2.5},
    ];
    const surgeryPatient=visitors.find(v=>v.phase==='emergencySurgeryTreatment'&&v.emergencySurgeryRoomId===id);
    if(surgeryPatient){
      const tx=x+.15,tz=-5.35,dx=tx-model.position.x,dz=tz-model.position.z,dist=Math.hypot(dx,dz);
      if(dist>.08){
        const step=Math.min(1.12*dt,dist),next=resolveUpstairsCollisions(model.position.x+dx/dist*step,model.position.z+dz/dist*step,DOCTOR_R);
        model.position.x=next[0];model.position.z=next[1];
        const facing=Math.atan2(dx,dz);model.rotation.y+=Math.atan2(Math.sin(facing-model.rotation.y),Math.cos(facing-model.rotation.y))*(1-Math.exp(-4*dt));
        playUpstairsDoctorPose(state,'Walk');state.treating=false;
      }else{
        const px=surgeryPatient.model.position.x-model.position.x,pz=surgeryPatient.model.position.z-model.position.z;
        const facing=Math.atan2(px,pz);model.rotation.y+=Math.atan2(Math.sin(facing-model.rotation.y),Math.cos(facing-model.rotation.y))*(1-Math.exp(-6*dt));
        playUpstairsDoctorPose(state,'Idle');state.treating=true;
      }
      state.target=null;state.mixer.update(dt);return;
    }
    state.treating=false;
    if(!state.target){const p=route[state.index%route.length];state.target=new THREE.Vector3(p.x,0,p.z);state.timer=p.pause;}
    const dx=state.target.x-model.position.x,dz=state.target.z-model.position.z,dist=Math.hypot(dx,dz);
    if(dist>.07){const step=Math.min(1.12*dt,dist),next=resolveUpstairsCollisions(model.position.x+dx/dist*step,model.position.z+dz/dist*step,DOCTOR_R);model.position.x=next[0];model.position.z=next[1];const facing=Math.atan2(dx,dz);model.rotation.y+=Math.atan2(Math.sin(facing-model.rotation.y),Math.cos(facing-model.rotation.y))*(1-Math.exp(-4*dt));playUpstairsDoctorPose(state,'Walk');}
    else {playUpstairsDoctorPose(state,'Idle');state.timer-=dt;if(state.timer<=0){state.index=(state.index+1)%route.length;state.target=null;}}
    state.mixer.update(dt);
  });
}
window.isSurgeryDoctorReady=id=>!!surgeryRooms[id]?.doctor?.userData?.surgeryDoctor?.treating;
function onSurgeryRoomLevel(id,level){makeUpstairsScene();onSurgeryBlockLevel(0);const room=surgeryRooms[id];room.shell.visible=true;room.base.forEach(x=>x.visible=true);if(level>=1){room.advanced.forEach(x=>x.visible=true);const centre={surgeryOne:-5,surgeryTwo:1,surgeryThree:7}[id];spawnSurgeryDoctor(id,centre-.55,-5.15);}upgradeRoomContext=id;revealUpgradeProps(level===0?room.base:room.advanced,new THREE.Vector3({surgeryOne:-5,surgeryTwo:1,surgeryThree:7}[id],.4,-4));}
function updateXrayRoomSign() {
  if (!xraySignCanvas || !xraySignTexture) return;
  const ctx=xraySignCanvas.getContext('2d'); ctx.clearRect(0,0,640,210); ctx.textAlign='center'; ctx.textBaseline='middle';
  const gradient=ctx.createLinearGradient(0,28,0,110); gradient.addColorStop(0,'#ffd06d'); gradient.addColorStop(1,'#f0782e');
  ctx.font='800 56px Nunito, Arial, sans-serif'; ctx.lineJoin='round'; ctx.lineWidth=11; ctx.strokeStyle='rgba(74,38,15,.70)'; const title=window.t?t('rooms.xray','РЕНТГЕН'):'РЕНТГЕН'; ctx.strokeText(title,320,75); ctx.fillStyle=gradient; ctx.fillText(title,320,75);
	  const level=hospitalSave.roomLevels.xray||1, label=level>=2?(window.t?t('max','MAX'):'MAX'):`${window.t?t('levelShort','Lv.'):'Lv.'} ${level}`;
  ctx.font='800 39px Nunito, Arial, sans-serif'; ctx.lineWidth=8; ctx.strokeStyle='rgba(20,58,79,.82)'; ctx.strokeText(label,320,148); ctx.fillStyle='#fffdf4'; ctx.fillText(label,320,148); xraySignTexture.needsUpdate=true;
}
function onXrayLevel(level) {
  makeUpstairsScene();
  if (!upstairsXrayRoom) return;
  upstairsXrayRoom.visible = true;
  if (xrayGround) xrayGround.visible = true;
  if (upstairsXrayShell) upstairsXrayShell.visible = true;
  if (xrayDoorFill) xrayDoorFill.visible = false;
  if (xrayDoorway) xrayDoorway.visible = true;
  if (xrayDoorFrame) xrayDoorFrame.visible = true;
  if (xrayRoomSign) xrayRoomSign.visible = true;
  const hasLevel2 = level >= 1 || (hospitalSave.roomLevels.xray || 0) >= 2;
  xrayLevel2Props.forEach(item => item.visible = hasLevel2);
  if (level >= 1 && !xrayComputer && surgeryComputerTpl) {
    xrayComputer = new THREE.Group();
    xrayComputer.position.set(14.2, 1.18, 15.0); xrayComputer.rotation.y = -PI2;
    xrayComputer.add(surgeryComputerTpl.clone(true)); upstairsXrayRoom.add(xrayComputer);
  }
  // Match the construction reveal used by cardiology: the whole first-level
  // bay appears on the first purchase, while only new equipment animates on L2.
  // Structural tiles appear immediately, like on floor one. Only equipment
  // receives the purchase pop-in animation.
  const levelOneShell = xrayLevel1Props.filter(item => /wall|floor|ceiling/i.test(item.name || ''));
  levelOneShell.forEach(item => { item.visible = true; });
  const reveal = level === 0 ? xrayLevel1Props.filter(item => !levelOneShell.includes(item)) : [...xrayLevel2Props, xrayComputer].filter(Boolean);
  upgradeRoomContext = 'xray';
  revealUpgradeProps(reveal, new THREE.Vector3(-6, .4, 12));
}
function spawnXrayDoctor() {
  if (upstairsXrayDoctor || !upstairsScene) return;
  loader.load('Models/staff/LabTechnicianNPC.glb?v=2', gltf => {
    const model = gltf.scene; model.scale.setScalar(.48);
    model.traverse(node => { if (node.isMesh && /(^Cube$|_Cube$|^Studio_floor$)/.test(node.name)) node.visible=false; });
    // Start at the clear front edge of the screen-right staff chair. Starting
    // on the former chair side made the first idle leg cross the mobile cart.
    model.position.set(-6.65,0,14.35); model.rotation.y=PI2;
    upstairsScene.add(model); upstairsXrayDoctor=model;
    const mixer = new THREE.AnimationMixer(model);
    const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle') || gltf.animations[0];
    const walkClip = THREE.AnimationClip.findByName(gltf.animations, 'Walk') || THREE.AnimationClip.findByName(gltf.animations, 'Run');
    const sitClip = THREE.AnimationClip.findByName(gltf.animations, 'Sit');
    model.userData.xrayDoctor = {
      mixer, idleAction: idleClip ? mixer.clipAction(idleClip) : null,
      walkAction: walkClip ? mixer.clipAction(walkClip) : null,
      sitAction: sitClip ? mixer.clipAction(sitClip) : null,
      pose: null, task: null, ready: false, idleIndex: 1, idleTimer: 3.5,
    };
    playUpstairsDoctorPose(model.userData.xrayDoctor, 'Sit');
  });
}
function spawnUltrasoundDoctor() {
  if (upstairsUltrasoundDoctor || !upstairsScene) return;
  loader.load('Models/staff/LabTechnicianNPC.glb?v=2', gltf => {
    const model=gltf.scene; model.scale.setScalar(.48);
    model.traverse(node => { if (node.isMesh && /(^Cube$|_Cube$|^Studio_floor$)/.test(node.name)) node.visible=false; });
    model.position.set(-4.05,.23,3.20); model.rotation.y=PI2; upstairsScene.add(model); upstairsUltrasoundDoctor=model;
    const mixer=new THREE.AnimationMixer(model);
    const idleClip=THREE.AnimationClip.findByName(gltf.animations,'Idle') || gltf.animations[0];
    const walkClip=THREE.AnimationClip.findByName(gltf.animations,'Walk') || THREE.AnimationClip.findByName(gltf.animations,'Run');
    const sitClip=THREE.AnimationClip.findByName(gltf.animations,'Sit');
    model.userData.upstairsDoctor={mixer,idleAction:idleClip?mixer.clipAction(idleClip):null,walkAction:walkClip?mixer.clipAction(walkClip):null,sitAction:sitClip?mixer.clipAction(sitClip):null,pose:null,task:null,ready:false,idleIndex:0,idleTimer:10};
    playUpstairsDoctorPose(model.userData.upstairsDoctor,'Sit');
  });
}
function buildUpstairsCardiology() {
  upstairsCardiologyRoom = new THREE.Group();
  upstairsCardiologyRoom.name = 'CardiologyRoom';
  upstairsCardiologyRoom.visible = (hospitalSave.roomLevels.cardiology || 0) > 0;
  upstairsScene.add(upstairsCardiologyRoom);
  // The room occupies exactly the same 6×6 footprint as a first-floor
  // cabinet: corridor on the left, a doorway in the shared wall, furniture
  // inside and three solid outer walls.
  const furniture = upstairsProp(cardiologyTpl, 7, 11);
  const cardiologyAsset = furniture.children[0];
  // The source asset is flat: every room prop is a direct child. Group each
  // upgrade level before animating it so whole models pop in as one object,
  // rather than leaving individual pieces (for example the computer monitor)
  // static while nearby pieces animate.
  cardiologyAsset.children.slice().forEach(part => {
    const level = Number(part.name.match(/^L([123])_/)?.[1] || 1);
    cardioVisualLevels[level - 1].add(part);
  });
  cardioVisualLevels.forEach((group, index) => {
    group.name = `CardiologyLevel${index + 1}Props`;
    cardiologyAsset.add(group);
    cardioLevelProps[index].push(group);
  });
  furniture.updateMatrixWorld(true);
  cardiologyAsset.traverse(part => {
    if (!part.isMesh) return;
    const level = Number(part.name.match(/^L([123])_/)?.[1] || 1);
    const materials = Array.isArray(part.material) ? part.material : [part.material];
    const hasBrownWood = materials.some(mat => {
      const c = mat?.color; return !!c && c.r > .30 && c.g < .58 && c.b < .38;
    });
    const hasWood = materials.some(mat => (mat?.name && /wood|oak|древ/i.test(mat.name)) || (() => {
      const c = mat?.color; return !!c && c.r > .30 && c.g < .58 && c.b < .38;
    })());
    const bounds = part.isMesh ? new THREE.Box3().setFromObject(part) : null;
    const center = bounds?.getCenter(new THREE.Vector3());
    const isLegacyDesk = !!center && ((center.x > 7.0 && center.x < 10.0 && center.z > 8.0 && center.z < 11.2) ||
      (center.x > 1.0 && center.x < 3.0 && center.z > -2.0 && center.z < .2)) && center.y < 1.8;
    // The hospital shell below owns every structural wall and floor tile.
    // CardiologyRoom.glb also contains its own shell; rendering both created
    // the double/triple lower wall visible from the corridor.
    const isStructuralTile = /wall|floor|ceiling|skirting/i.test(part.name || '');
    const excluded = isStructuralTile || isLegacyDesk || hasWood || /^L1_(Worktop|DeskLeg)/.test(part.name);
    part.userData.cardioUpgradeExcluded = excluded;
    part.visible = !excluded && level <= (hospitalSave.roomLevels.cardiology || 0);
    // The Holter cabinet belongs against the room's upper wall (z=14).
    if (/^L2_(HolterCabinet|Drawer)/.test(part.name)) part.position.z += .60;
  });
  // Use the same desk and visitor/doctor chairs as the neurology cabinet.
  // Standard chair mesh used by every other cabinet.
  const cardioDoctorChair=upstairsProp(doctorChairTpl, 9.60, 9.65, -PI2);
  const cardioPatientChair=upstairsProp(doctorChairTpl, 8.10, 9.65, PI2);
  // Exact neurology desk asset: white top with the turquoise base.
  // Keep the source asset untouched so the cardiology room is visually
  // identical to neurology (including its white top, turquoise base and
  // original materials).
  const cardioDesk=upstairsProp(neuroDeskTpl, 8.70, 9.65, PI2);
  const cardioSofaA=upstairsProp(sofaStraightTpl, .78, 9.65, -PI2, 0, .72);
  const cardioSofaB=upstairsProp(sofaStraightTpl, 1.22, 9.65, PI2, 0, .72);
  cardioLevelProps[0].push(cardioDoctorChair,cardioPatientChair,cardioDesk,cardioSofaA,cardioSofaB);
  const canvas = cardiologyRoomSignCanvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 210;
  const texture = cardiologyRoomSignTexture = new THREE.CanvasTexture(canvas); texture.minFilter = THREE.LinearFilter;
  const ctx = canvas.getContext('2d'); ctx.textAlign='center'; ctx.textBaseline='middle';
  const titleGradient = ctx.createLinearGradient(0,28,0,110); titleGradient.addColorStop(0,'#ffd06d'); titleGradient.addColorStop(1,'#f0782e');
  cardiologyRoomSign = new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));
  updateCardiologyRoomSign();
  // Keep the label over the room centre, matching the first-floor signs.
  cardiologyRoomSign.position.set(7,2.45,11); cardiologyRoomSign.scale.set(4.05,1.33,1); cardiologyRoomSign.visible = upstairsCardiologyRoom.visible; upstairsScene.add(cardiologyRoomSign);
  // Furniture colliders follow the visual footprint and are enabled only
  // when the corresponding room level has been built.
  // Desk footprint ends before the adjacent doctor chair; leave a clear
  // approach lane so the sitting position is not pushed sideways.
  addUpstairsBox(8.70, 9.65, .34, .78);
  const cardioDoctorChairCollider = addUpstairsBox(9.60, 9.65, .30, .30);
  cardioDoctorChairCollider.visitorPassable = true;
  addUpstairsBox(8.10, 9.65, .30, .30);
    // The couch itself must not be a blocking box: the patient's treatment
    // target is on its cushion and collision resolution would push them away.
  // The treatment target is on the couch cushion. It must remain walkable so
  // the patient can reach it and transition into the lying pose.
  const cardioCouch = addUpstairsBox(6.45, 12.25, 1.08, .42);
  // Patients are snapped onto the cushion after reaching the approach point;
  // keep the collider active for the player while allowing visitor navigation.
  // The patient approaches from the open right side. Let visitor routing use
  // the direct edge point; the treatment target is outside the mattress, so
  // this does not allow walking through the couch.
  cardioCouch.visitorPassable = false;
  // ECG console/monitor beside the couch. The imported cardiology model is
  // parented at (7,11), so its local console (-1.85,1.6) is world (5.15,12.6).
  addUpstairsBox(5.15, 12.60, .42, .38);
  // Waiting sofas block their frames while leaving the seat centres usable.
  const cardioSofaLeft = addUpstairsBox(.78, 9.65, .28, .78);
  const cardioSofaRight = addUpstairsBox(1.22, 9.65, .28, .78);
  cardioSofaLeft.active = () => (hospitalSave.roomLevels.cardiology || 0) > 0;
  cardioSofaRight.active = () => (hospitalSave.roomLevels.cardiology || 0) > 0;
  cardioSofaLeft.visitorPassable = true;
  cardioSofaRight.visitorPassable = true;
}
function updateCardiologyRoomSign() {
  if (!cardiologyRoomSignCanvas || !cardiologyRoomSignTexture) return;
  const ctx = cardiologyRoomSignCanvas.getContext('2d');
  ctx.clearRect(0, 0, 640, 210); ctx.textAlign='center'; ctx.textBaseline='middle';
  const titleGradient = ctx.createLinearGradient(0,28,0,110); titleGradient.addColorStop(0,'#ffd06d'); titleGradient.addColorStop(1,'#f0782e');
  ctx.font='800 52px Nunito, Arial, sans-serif'; ctx.lineJoin='round'; ctx.lineWidth=11; ctx.strokeStyle='rgba(74,38,15,.70)'; const title=window.t?t('rooms.cardiology','КАРДИОЛОГ'):'КАРДИОЛОГ'; ctx.strokeText(title,320,75); ctx.fillStyle=titleGradient; ctx.fillText(title,320,75);
  const level = hospitalSave.roomLevels.cardiology || 1;
	  const levelText = level >= 3 ? (window.t?t('max','MAX'):'MAX') : `${window.t?t('levelShort','Lv.'):'Lv.'} ${level}`;
  ctx.font='800 39px Nunito, Arial, sans-serif'; ctx.lineWidth=8; ctx.strokeStyle='rgba(20,58,79,.82)'; ctx.strokeText(levelText,320,148); ctx.fillStyle='#fffdf4'; ctx.fillText(levelText,320,148);
  cardiologyRoomSignTexture.needsUpdate = true;
}
function onCardiologyLevel(level) {
  makeUpstairsScene();
  if (!upstairsCardiologyRoom) return;
  upstairsCardiologyRoom.visible = true;
  if (cardiologyRoomSign) cardiologyRoomSign.visible = true;
  cardiologyDoorFill.visible = false;
  if (cardiologyDoorway) cardiologyDoorway.visible = true;
  upgradeRoomContext = 'cardiology';
  // The computer is a level-2 upgrade and sits on the neurology-style desk,
  // facing the doctor's chair. Recreate it once the asset is available.
  // `level` is zero-based when the purchase animation begins: level 1 is
  // therefore the second purchased room level.
  if (level >= 1 && !cardiologyComputer && surgeryComputerTpl) {
    cardiologyComputer = new THREE.Group();
    cardiologyComputer.position.set(8.70, 1.18, 9.65);
    cardiologyComputer.rotation.y = PI2;
    cardiologyComputer.add(surgeryComputerTpl.clone(true));
    upstairsCardiologyRoom.add(cardiologyComputer);
    cardioLevelProps[1].push(cardiologyComputer);
  }
  if (cardiologyComputer) cardiologyComputer.visible = level >= 1;
  const unlockedVisualLevel = cardioVisualLevels[level];
  unlockedVisualLevel?.traverse(item => {
    if (item.isMesh && !item.userData.cardioUpgradeExcluded) item.visible = true;
  });
  const baseShell = cardioLevelProps[0].filter(item => /wall|floor|ceiling/i.test(item.name || ''));
  baseShell.forEach(item => { item.visible = true; });
  const props = level === 0 ? cardioLevelProps[0].filter(item => !baseShell.includes(item)) : cardioLevelProps[level];
  revealUpgradeProps(props || [], new THREE.Vector3(7,.4,11));
}
function spawnCardiologyDoctor() {
  if (upstairsCardiologyDoctor || !upstairsScene) return;
  loader.load('Models/staff/LabTechnicianNPC.glb?v=2', gltf => {
    const model = gltf.scene;
    model.traverse(node => { if (node.isMesh && /(^Cube$|_Cube$|^Studio_floor$)/.test(node.name)) node.visible = false; });
    model.name = 'AutoDoctor_cardiology'; model.scale.setScalar(.48);
    // Place her on the desk chair instead of inside the worktop, and keep a
    // stable seated work animation while she serves patients.
    model.position.set(9.60, 0, 9.65).add(chairVisualOffset('cardiology')); model.rotation.y = -PI2;
    upstairsScene.add(model); upstairsCardiologyDoctor = model;
    const mixer = new THREE.AnimationMixer(model);
    const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle') || gltf.animations[0];
    const walkClip = THREE.AnimationClip.findByName(gltf.animations, 'Walk') || THREE.AnimationClip.findByName(gltf.animations, 'Run');
    const sitClip = THREE.AnimationClip.findByName(gltf.animations, 'Sit');
    model.userData.upstairsDoctor = { mixer, idleAction: idleClip ? mixer.clipAction(idleClip) : null, walkAction: walkClip ? mixer.clipAction(walkClip) : null, sitAction: sitClip ? mixer.clipAction(sitClip) : null, pose:null, task:null, idleIndex:0, idleTimer:2 };
    playUpstairsDoctorPose(model.userData.upstairsDoctor, 'Idle');
  }, undefined, err => console.error('Cardiology doctor failed', err));
}
function updateUpstairsDoctor(dt) {
  updateAssignedUpstairsDoctor(upstairsCardiologyDoctor, 'cardiology', dt);
  updateAssignedUpstairsDoctor(upstairsXrayDoctor, 'xray', dt);
  updateAssignedUpstairsDoctor(upstairsUltrasoundDoctor, 'ultrasound', dt);
  updateAssignedUpstairsDoctor(upstairsEntDoctor, 'ent', dt);
  updateSurgeryDoctors(dt);
  updateSurgeryRoomSigns();
  updateSurgeryWallFade(dt);
}
function playUpstairsDoctorPose(state, pose) {
  if (!state || state.pose === pose) return;
  state.pose = pose;
  if (pose === 'Idle' && playerIdleClip && !state.playerIdleAction) state.playerIdleAction = state.mixer.clipAction(playerIdleClip);
  const action = pose === 'Walk' ? state.walkAction : pose === 'Sit' ? state.sitAction : (state.playerIdleAction || state.idleAction);
  if (!action) return;
  [state.idleAction,state.playerIdleAction,state.walkAction,state.sitAction].forEach(a=>{if(a&&a!==action)a.fadeOut(.24);});
  action.reset().setLoop(pose==='Sit'?THREE.LoopOnce:THREE.LoopRepeat, pose==='Sit'?1:Infinity); action.clampWhenFinished=pose==='Sit'; action.fadeIn(.24).play();
}
function assignUpstairsDoctorTask(def, patient) {
  const model = def.id === 'cardiology' ? upstairsCardiologyDoctor : def.id === 'xray' ? upstairsXrayDoctor : def.id === 'ultrasound' ? upstairsUltrasoundDoctor : def.id === 'ent' ? upstairsEntDoctor : null;
  const state = model?.userData?.upstairsDoctor || model?.userData?.xrayDoctor;
  if (!model || !state) return false;
  const second = patient.secondStageRoomId === def.id;
  const pos = second ? def.secondDoctorWorkPos : def.doctorWorkPos;
  const pose = second ? (def.secondDoctorWorkPose || 'Idle') : (def.doctorWorkPose || 'Idle');
  const approach = second
    ? (def.secondDoctorSeatApproach || def.secondDoctorWorkApproach || (pose === 'Sit' ? new THREE.Vector3(pos.x,0,pos.z + .70) : null))
    : (def.doctorSeatApproach || def.doctorWorkApproach || (pose === 'Sit' ? new THREE.Vector3(pos.x,0,pos.z + .70) : null));
  const route = second ? def.secondDoctorWorkRoute : def.doctorWorkRoute;
  const key = `active:${second ? 2 : 1}:${pos.x.toFixed(2)}:${pos.z.toFixed(2)}`;
  if (state.taskKey !== key) {
    state.taskKey = key; state.ready = false;
    state.task = { key, pos:pos.clone(), approach:approach?.clone?.() || null, route:route?.map(point=>point.clone())||null, routeIndex:0, pose, angle:second ? def.secondDoctorWorkAngle : def.doctorWorkAngle, active:true, approachDone:!approach, sitT:0 };
  }
  return !!state.ready;
}
function updateAssignedUpstairsDoctor(model, room, dt) {
  const state = model?.userData?.upstairsDoctor || model?.userData?.xrayDoctor;
  if (!state) return;
  const active = visitors.find(v=>v.phase === ROOM_DEFS.find(d=>d.id===room)?.phases.active);
  if (!active) {
    if (state.task?.active) { state.task=null; state.taskKey=null; }
    const idle = room==='cardiology' ? [
      {pos:new THREE.Vector3(9.60,.25,9.65),approach:new THREE.Vector3(9.60,0,10.55),pose:'Sit',angle:-PI2,duration:11},
      {pos:new THREE.Vector3(9.25,0,11.20),pose:'Walk',angle:-PI2,duration:0},
      {pos:new THREE.Vector3(8.35,0,13.25),pose:'Idle',angle:Math.PI,duration:3.5},
      {pos:new THREE.Vector3(7.95,0,11.15),pose:'Idle',angle:0,duration:3},
      {pos:new THREE.Vector3(9.60,0,10.55),pose:'Walk',angle:-PI2,duration:0},
    ] : room==='xray' ? [
      // Most of the free time is spent in the screen-right staff chair.
      {pos:new THREE.Vector3(-6.65,.23,15.0),approach:new THREE.Vector3(-6.65,0,14.35),pose:'Sit',angle:PI2,duration:12},
      // Zero-duration aisle points join into one continuous walk.  Pauses are
      // only made at the two actual places where the doctor looks around.
      {pos:new THREE.Vector3(-6.65,0,14.35),pose:'Walk',angle:Math.PI,duration:0},
      {pos:new THREE.Vector3(-6.65,0,13.00),pose:'Walk',angle:Math.PI,duration:0},
      {pos:new THREE.Vector3(-7.55,0,13.35),pose:'Idle',angle:-PI2,duration:3.5},
      // Return through the same clear aisle.  The former direct final leg
      // crossed the mobile cart beside the desk and left the doctor walking
      // in place there indefinitely.
      {pos:new THREE.Vector3(-6.65,0,13.00),pose:'Idle',angle:0,duration:2.5},
      {pos:new THREE.Vector3(-6.65,0,14.35),pose:'Walk',angle:0,duration:0},
    ] : room==='ultrasound' ? [
      // The ultrasound doctor spends most free time at the reporting desk.
      {pos:new THREE.Vector3(-4.05,.23,3.20),approach:new THREE.Vector3(-4.05,0,3.90),pose:'Sit',angle:PI2,duration:12},
      {pos:new THREE.Vector3(-4.05,0,3.90),pose:'Walk',angle:Math.PI,duration:0},
      {pos:new THREE.Vector3(-5.10,0,4.70),pose:'Idle',angle:-PI2,duration:3.2},
      {pos:new THREE.Vector3(-6.70,0,4.65),pose:'Idle',angle:PI2,duration:2.8},
      {pos:new THREE.Vector3(-5.10,0,4.70),pose:'Walk',angle:0,duration:0},
      {pos:new THREE.Vector3(-4.05,0,3.90),pose:'Walk',angle:0,duration:0},
    ] : [
      {pos:new THREE.Vector3(8.20,.23,3.75),approach:new THREE.Vector3(8.20,0,4.45),pose:'Sit',angle:Math.PI,duration:13},
      {pos:new THREE.Vector3(8.20,0,4.45),pose:'Walk',angle:Math.PI,duration:0},
      {pos:new THREE.Vector3(8.85,0,5.15),pose:'Idle',angle:-PI2,duration:3.2},
      {pos:new THREE.Vector3(8.65,0,6.75),pose:'Idle',angle:Math.PI,duration:3.0},
      {pos:new THREE.Vector3(8.85,0,5.15),pose:'Walk',angle:0,duration:0},
      {pos:new THREE.Vector3(8.20,0,4.45),pose:'Walk',angle:0,duration:0},
    ];
    if (room==='ent' && (playerSeat?.id==='ent' || state.yieldSeatForPlayer)) {
      const wait={pos:new THREE.Vector3(8.85,0,5.15),pose:'Idle',angle:-PI2,duration:1};
      state.taskKey='idle:ent:yield';state.ready=false;state.idleTimer=1;
      state.task={...wait,key:state.taskKey,approach:null,approachDone:true,sitT:0};
      if(playerSeat?.id!=='ent')state.yieldSeatForPlayer=false;
    }
    const selectIdleTask = () => {
      const idleIndex=(state.idleIndex||0)%idle.length, idleTask=idle[idleIndex], key=`idle:${room}:${idleIndex}`;
      state.taskKey=key; state.ready=false; state.idleTimer=idleTask.duration ?? 3;
      state.task={...idleTask,key,approach:idleTask.approach?.clone?.()||null,approachDone:!idleTask.approach,sitT:0};
      // Doctors are spawned in their own chair. Do not make an already seated
      // doctor walk out to the approach marker merely to replay Sit and return.
      if (idleTask.pose==='Sit' && model.position.distanceTo(idleTask.pos)<.24) {
        state.task.approachDone=true;state.task.sitT=1;state.ready=true;
        model.position.copy(idleTask.pos);model.rotation.y=idleTask.angle||0;
        playUpstairsDoctorPose(state,'Sit');
      }
    };
    if (!state.task) selectIdleTask();
    else if (state.ready) {
      state.idleTimer -= dt;
      if (state.idleTimer <= 0) { state.idleIndex=((state.idleIndex||0)+1)%idle.length; selectIdleTask(); }
    }
  }
  const task=state.task; if(!task){state.mixer?.update(dt);return;}
  if(task.pose==='Sit'&&task.approachDone&&!state.ready){
    task.sitT=Math.min(1,(task.sitT||0)+dt/1.10);const ease=1-Math.pow(1-task.sitT,3);
    model.position.x=THREE.MathUtils.lerp(task.approach.x,task.pos.x,ease);model.position.z=THREE.MathUtils.lerp(task.approach.z,task.pos.z,ease);model.position.y=THREE.MathUtils.lerp(0,room==='cardiology'?.25:.23,ease);
    model.rotation.y+=Math.atan2(Math.sin((task.angle||0)-model.rotation.y),Math.cos((task.angle||0)-model.rotation.y))*(1-Math.exp(-4*dt));
    playUpstairsDoctorPose(state,'Sit');if(task.sitT>=1)state.ready=true;state.mixer?.update(dt);return;
  }
  const routeTarget = task.route && task.routeIndex < task.route.length ? task.route[task.routeIndex] : null;
  const target = routeTarget || (task.approach && !task.approachDone ? task.approach : task.pos);
  const dx=target.x-model.position.x,dz=target.z-model.position.z,dist=Math.hypot(dx,dz);
  if(dist>.06){const walkSpeed=task.active?1.55:1.25;const step=Math.min(walkSpeed*dt,dist),next=resolveUpstairsCollisions(model.position.x+dx/dist*step,model.position.z+dz/dist*step,DOCTOR_R);model.position.x=next[0];model.position.z=next[1];model.position.y+= (0-model.position.y)*(1-Math.exp(-6*dt));const facing=Math.atan2(dx,dz);model.rotation.y+=Math.atan2(Math.sin(facing-model.rotation.y),Math.cos(facing-model.rotation.y))*(1-Math.exp(-3*dt));playUpstairsDoctorPose(state,'Walk');state.ready=false;}
  else if(routeTarget){model.position.x=routeTarget.x;model.position.z=routeTarget.z;task.routeIndex++;state.ready=false;playUpstairsDoctorPose(state,'Walk');}
  else if(task.approach&&!task.approachDone){model.position.x=task.approach.x;model.position.z=task.approach.z;model.position.y=0;task.approachDone=true;task.sitT=0;state.ready=false;playUpstairsDoctorPose(state,task.pose==='Sit'?'Sit':'Idle');}
  else { model.position.x=task.pos.x;model.position.z=task.pos.z;model.position.y=task.pose==='Sit'?((room==='cardiology' ? .25 : .23)):0; const turn=Math.atan2(Math.sin((task.angle||0)-model.rotation.y),Math.cos((task.angle||0)-model.rotation.y));model.rotation.y+=turn*(1-Math.exp(-3*dt));playUpstairsDoctorPose(state,task.pose);state.ready=true; }
  state.mixer?.update(dt);
}
function upstairsPathBlocked(x,z,radius=DOCTOR_R){
  return upstairsColliders.some(box=>{
    if(box.active&&!box.active())return false;
    if(radius===DOCTOR_R&&box.visitorPassable)return false;
    return Math.abs(x-box.cx)<box.hw+radius&&Math.abs(z-box.cz)<box.hd+radius;
  });
}
function upstairsSegmentClear(from,to,radius=DOCTOR_R){
  const distance=Math.hypot(to.x-from.x,to.z-from.z),steps=Math.max(1,Math.ceil(distance/.12));
  for(let i=1;i<=steps;i++){
    const t=i/steps,x=THREE.MathUtils.lerp(from.x,to.x,t),z=THREE.MathUtils.lerp(from.z,to.z,t);
    if(upstairsPathBlocked(x,z,radius))return false;
  }
  return true;
}
// Real A* navigation for every moving character upstairs. Hard-coded route
// legs inevitably cut through a newly built room or an upgraded prop.
function findUpstairsPath(from,to,radius=DOCTOR_R){
  const step=.25,minX=-11.75,maxX=16.25,minZ=-8.0,maxZ=18.0;
  const cols=Math.round((maxX-minX)/step)+1,rows=Math.round((maxZ-minZ)/step)+1;
  const cell=p=>({x:Math.round((p.x-minX)/step),z:Math.round((p.z-minZ)/step)});
  const world=c=>new THREE.Vector3(minX+c.x*step,0,minZ+c.z*step);
  const valid=c=>c.x>=0&&c.x<cols&&c.z>=0&&c.z<rows;
  const free=c=>valid(c)&&!upstairsPathBlocked(world(c).x,world(c).z,radius);
  const start=cell(from);let goal=cell(to);
  if(!free(goal)){
    let replacement=null;
    for(let ring=1;ring<=12&&!replacement;ring++)for(let dz=-ring;dz<=ring&&!replacement;dz++)for(let dx=-ring;dx<=ring;dx++){
      const candidate={x:goal.x+dx,z:goal.z+dz};if(free(candidate)){replacement=candidate;break;}
    }
    if(!replacement)return[];goal=replacement;
  }
  const key=c=>`${c.x},${c.z}`,open=[{...start,g:0,f:0}],best=new Map([[key(start),0]]),came=new Map();
  const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  let found=null;
  while(open.length){
    open.sort((a,b)=>a.f-b.f);const current=open.shift();
    if(current.x===goal.x&&current.z===goal.z){found=current;break;}
    for(const [dx,dz] of dirs){
      const next={x:current.x+dx,z:current.z+dz};if(!free(next))continue;
      if(dx&&dz&&(!free({x:current.x+dx,z:current.z})||!free({x:current.x,z:current.z+dz})))continue;
      const g=current.g+(dx&&dz?1.414:1),k=key(next);if(g>=(best.get(k)??Infinity))continue;
      best.set(k,g);came.set(k,current);next.g=g;next.f=g+Math.hypot(goal.x-next.x,goal.z-next.z);open.push(next);
    }
  }
  if(!found)return[];
  const raw=[];for(let cursor=found;cursor;cursor=came.get(key(cursor)))raw.push(world(cursor));raw.reverse();raw.shift();
  const smooth=[];let anchor=from.clone(),index=0;
  while(index<raw.length){let far=index;for(let candidate=raw.length-1;candidate>=index;candidate--){if(upstairsSegmentClear(anchor,raw[candidate],radius)){far=candidate;break;}}smooth.push(raw[far]);anchor=raw[far];index=far+1;}
  return smooth;
}
function setUpstairsVisitorTarget(visitor,target){
  const path=findUpstairsPath(visitor.model.position,target,DOCTOR_R);
  visitor.path=path;
  visitor.target=(path.at(-1)||target).clone();
  visitor.pathIndex=0;visitor.lastTargetDistance=null;visitor.noProgressTime=0;visitor.routeLegTime=0;
}
function makeUpstairsScene() {
  if (upstairsScene) return;
  upstairsScene = new THREE.Scene(); upstairsScene.background = scene.background.clone();
  if (scene.fog) upstairsScene.fog = scene.fog.clone();
  scene.children.filter(o => o.isLight).forEach(o => upstairsScene.add(o.clone()));
  // Reuse the complete landscaped hospital grounds on level two. The upstairs
  // scene uses y=0 for its own floor, so lowering the courtyard slightly keeps
  // the park outside the building and gives the camera a clear sense of height.
  if (hospitalGroundsGroup) {
    upstairsEnvironmentGroup = hospitalGroundsGroup.clone(true);
    upstairsEnvironmentGroup.name = 'UpstairsHospitalEnvironment';
    upstairsEnvironmentGroup.position.y = -2.58;
    upstairsScene.add(upstairsEnvironmentGroup);
  }
  refreshUpstairsLowerBuilding();
  const ground = upstairsFloor(6, 12, 1, 10);
  upstairsScene.add(ground);
  // The ultrasound suite is below X-ray, connected to the main corridor by
  // its own lower doorway — never behind the lift.
  const lowerCorridor = upstairsFloor(6, 4, 1, 2);
  upstairsScene.add(lowerCorridor);
  // Corridor walls and room walls deliberately use the exact same GLB and
  // placement convention as buildMap() on the first floor.
  // Keep a clear two-tile opening for the standard X-ray doorway.
  for (const z of [9,13,15]) upstairsWall(-2, z, PI2);
  for (const z of [1,3,7,9,13,15]) upstairsWall(4, z, -PI2);
  cardiologyDoorFill = upstairsWall(4,11,-PI2);
  cardiologyDoorway = upstairsDoorway(4,11,-PI2);
  cardiologyDoorway.visible = (hospitalSave.roomLevels.cardiology || 0) > 0;
  cardiologyDoorFill.visible = !cardiologyDoorway.visible;
  for (const x of [-1.28,3.28]) { const w=upstairsWall(x,16); w.scale.x=.72; }
  // Standard 6×6 ultrasound room: shared wall has a doorway at z=3.
  for (const z of [1,3,7]) upstairsWall(-2, z, PI2);
  for (const x of [-1,1,3]) surgeryAccessWalls.push(upstairsWall(x,0,Math.PI));
  // Left corridor wall with openings for the X-ray door at z=11. A single
  // continuous collider here made the visible doorway impossible to enter.
  // Keep a full 1m clear opening around the door centre (z=11).
  addUpstairsBox(-2, 7, .1, 1);
  addUpstairsBox(-2, 9.5, .1, .5);
  addUpstairsBox(-2, 14.0, .1, 2.0);
  upstairsColliders.push({cx:-2,cz:11,hw:.1,hd:1,active:()=>!(hospitalSave.roomLevels.xray>0)});
  addUpstairsBox(4, 2, .1, 2); addUpstairsBox(4, 8, .1, 2); addUpstairsBox(4, 14, .1, 2);
  upstairsColliders.push({cx:4,cz:11,hw:.1,hd:1,active:()=>!(hospitalSave.roomLevels.cardiology>0)});
  // L2 Holter cabinet, moved flush to the upper wall.
  // Match the cabinet's actual ~0.65m x 0.60m footprint; the previous
  // half-width extended too far into the right-hand passage.
  upstairsColliders.push({cx:9.5,cz:13.4,hw:.36,hd:.32,active:()=> (hospitalSave.roomLevels.cardiology || 0) >= 2});
  // The corridor extension is open; only the two sides of the door are solid.
  addUpstairsBox(-2,2,.1,2); addUpstairsBox(-2,7,.1,1);
  upstairsColliders.push({cx:4,cz:5,hw:.1,hd:1,active:()=>!(hospitalSave.roomLevels.ent>0)});
  // The lower corridor wall closes until the operating block is purchased.
  // Once built, its central doorway at x=1 becomes passable.
  upstairsColliders.push({cx:1,cz:0,hw:3.1,hd:.1,active:()=>!(hospitalSave.roomLevels.surgeryBlock>0)});
  addUpstairsBox(10, 11, .1, 3.1); addUpstairsBox(7, 8, 3.1, .1); addUpstairsBox(7, 14, 3.1, .1);
  addUpstairsBox(1, 18, 3.1, .1);
  upstairsLift = elevatorProp.clone(true);
  // The first-floor elevator is placed by the map builder; the upstairs
  // scene has no shared parent, so copy that lobby transform explicitly.
  // Match the first-floor lobby transform exactly.
  upstairsLift.position.set(1, 0, 16);
  upstairsLift.visible = true; upstairsScene.add(upstairsLift);
  // The upstairs cabin needs the same physical door as the ground-floor one.
  // It blocks the doorway while the leaves are closed and releases it only
  // after the opening animation has effectively completed.
  addUpstairsBox(1, 16, 1.25, .08).active = () => elevatorOpen < .92;
  buildUpstairsCardiology();
  buildUpstairsXray();
  buildUpstairsUltrasound();
  buildUpstairsEnt();
  buildUpstairsSurgeryBlock();
  // Corridor seating belongs to the cabinet entrances, not inside either
  // room. It uses the same reception sofa model as the main hospital hall.
  const corridorSofa=(x,z,ry,visible)=>{if(!sofaStraightTpl)return null;const root=new THREE.Group();root.position.set(x,0,z);root.rotation.y=ry;root.scale.setScalar(.72);root.visible=visible;root.add(sofaStraightTpl.clone(true));upstairsScene.add(root);return root;};
  ultrasoundHallSofa=corridorSofa(-1.48,3.55,PI2,(hospitalSave.roomLevels.ultrasound||0)>0);
  entHallSofa=corridorSofa(3.48,3.55,-PI2,(hospitalSave.roomLevels.ent||0)>0);
  if (hospitalSave.hiredDoctors.ultrasound) spawnUltrasoundDoctor();
  if (hospitalSave.hiredDoctors.ent) spawnEntDoctor();
  if (hospitalSave.hiredDoctors.cardiology) spawnCardiologyDoctor();
  if (hospitalSave.hiredDoctors.xray) spawnXrayDoctor();
  [['surgeryOne',-5],['surgeryTwo',1],['surgeryThree',7]].forEach(([id,x])=>{
    if ((hospitalSave.roomLevels[id] || 0) >= 2) spawnSurgeryDoctor(id,x,-2.55);
  });
  // `makeUpstairsScene` can be entered from a saved game, without the upgrade
  // callback running in this session. Restore the level-2 dressing directly.
  xrayLevel2Props.forEach(item => item.visible = (hospitalSave.roomLevels.xray || 0) >= 2);
  ultrasoundLevel2Props.forEach(item => item.visible = (hospitalSave.roomLevels.ultrasound || 0) >= 2);
  ultrasoundLevel3Props.forEach(item => item.visible = (hospitalSave.roomLevels.ultrasound || 0) >= 3);
  entLevel2Props.forEach(item => item.visible = (hospitalSave.roomLevels.ent || 0) >= 2);
  entLevel3Props.forEach(item => item.visible = (hospitalSave.roomLevels.ent || 0) >= 3);
  Object.entries(surgeryRooms).forEach(([id,room])=>{const l=hospitalSave.roomLevels[id]||0;room.shell.visible=l>=1;room.base.forEach(item=>item.visible=l>=1);room.advanced.forEach(item=>item.visible=l>=2);});
  const roomGround = upstairsFloor(6,6,7,11); upstairsCardiologyRoom.add(roomGround);
  xrayGround = upstairsFloor(8,8,-6,12); upstairsScene.add(xrayGround);
  xrayGround.visible = (hospitalSave.roomLevels.xray || 0) > 0;
  ultrasoundGround = upstairsFloor(6,6,-5,5); upstairsScene.add(ultrasoundGround);
  ultrasoundGround.visible = (hospitalSave.roomLevels.ultrasound || 0) > 0;
  entGround=upstairsFloor(6,6,7,5);entGround.visible=(hospitalSave.roomLevels.ent||0)>0;upstairsScene.add(entGround);
  upstairsEntShell=new THREE.Group();upstairsEntShell.name='EntRoomWalls';upstairsEntShell.visible=(hospitalSave.roomLevels.ent||0)>0;upstairsScene.add(upstairsEntShell);
  for(const z of [3,5,7])upstairsEntShell.add(upstairsWall(10,z,-PI2));
  // Before purchase every future doorway is an ordinary wall tile, facing in
  // exactly the same direction as the neighbouring corridor tiles.
  entDoorFill=upstairsWall(4,5,-PI2);entDoorFill.visible=!(hospitalSave.roomLevels.ent>0);
  entDoorway=cardiologyDoorway.clone(true);entDoorway.position.set(4,0,5);entDoorway.rotation.copy(cardiologyDoorway.rotation);entDoorway.visible=(hospitalSave.roomLevels.ent||0)>0;upstairsScene.add(entDoorway);
  for(const x of [5,7,9]) { const lowerWall=upstairsWall(x,2,Math.PI); upstairsEntShell.add(lowerWall); upstairsEntFadeWalls.push(lowerWall); }
  const entBuilt=()=> (hospitalSave.roomLevels.ent||0)>=1;
  addUpstairsBox(10,5,.1,3.1).active=entBuilt;addUpstairsBox(7,2,3.1,.1).active=entBuilt;
  // Every volume follows one visible object; the doorway and centre aisle stay open.
  const entExamChairCollider=addUpstairsBox(7.05,5.45,.69,1.02);
  entExamChairCollider.active=entBuilt;
  // The patient must be able to cross the upholstered footprint during the
  // final seating transition. It remains solid for the player.
  entExamChairCollider.visitorPassable=true;
  addUpstairsBox(5.00,7.25,.70,.28).active=()=> (hospitalSave.roomLevels.ent||0)>=2; addUpstairsBox(5.10,3.05,.48,.28).active=entBuilt;
  addUpstairsBox(9.55,6.55,.36,.88).active=()=> (hospitalSave.roomLevels.ent||0)>=3;
  addUpstairsBox(8.20,2.75,.78,.34).active=entBuilt;
  const entDeskChairCollider=addUpstairsBox(8.20,3.75,.30,.30);entDeskChairCollider.active=entBuilt;entDeskChairCollider.visitorPassable=true;
  addUpstairsBox(9.20,3.55,.44,.34).active=()=> (hospitalSave.roomLevels.ent||0)>=3;
  // This is the freestanding white/cyan instrument block at the rear wall
  // (the one visible in the reported screenshot), not a flat wall decoration.
  addUpstairsBox(8.75,7.42,.62,.22).active=()=> (hospitalSave.roomLevels.ent||0)>=3;
  upstairsUltrasoundShell = new THREE.Group(); upstairsUltrasoundShell.name='UltrasoundRoomWalls'; upstairsScene.add(upstairsUltrasoundShell);
  upstairsUltrasoundShell.visible = (hospitalSave.roomLevels.ultrasound || 0) > 0;
  for (const z of [3,5,7]) upstairsUltrasoundShell.add(upstairsWall(-8,z,PI2));
  ultrasoundDoorFill = upstairsWall(-2,5,PI2); ultrasoundDoorFill.visible = !(hospitalSave.roomLevels.ultrasound > 0);
  ultrasoundDoorway = cardiologyDoorway.clone(true);
  ultrasoundDoorway.position.set(-2,0,5); ultrasoundDoorway.rotation.copy(cardiologyDoorway.rotation); ultrasoundDoorway.rotation.y=PI2; upstairsScene.add(ultrasoundDoorway);
  ultrasoundDoorway.visible = (hospitalSave.roomLevels.ultrasound || 0) > 0;
  for (const x of [-7,-5,-3]) { const lowerWall=upstairsWall(x,2,Math.PI); upstairsUltrasoundShell.add(lowerWall); upstairsUltrasoundFadeWalls.push(lowerWall); }
  const ultrasoundBuilt = () => (hospitalSave.roomLevels.ultrasound || 0) >= 1;
  addUpstairsBox(-1.48,3.55,.28,.78).active = ultrasoundBuilt;
  addUpstairsBox(3.48,3.55,.28,.78).active = () => (hospitalSave.roomLevels.ent || 0) >= 1;
  addUpstairsBox(-8,5,.1,3.1).active = ultrasoundBuilt; addUpstairsBox(-5,2,3.1,.1).active = ultrasoundBuilt;
  // Furniture collision volumes correspond to the actual equipment, not the
  // entire model pivots, so both player and patients retain clear access.
  // Couch collider matches its narrow side toward the doorway, preserving a
  // clear path from the door into the compact room.
  // The couch is long along Z and narrow across X. The old broad box made
  // large invisible barriers beside it while leaving the head edge open.
  addUpstairsBox(-5.65,6.35,1.28,.34).active = ultrasoundBuilt;
  addUpstairsBox(-3.10,7.15,.48,.42).active = ultrasoundBuilt;
  addUpstairsBox(-3.15,3.20,.34,.78).active = ultrasoundBuilt;
  const ultrasoundDeskChairCollider=addUpstairsBox(-4.05,3.20,.30,.30);ultrasoundDeskChairCollider.active=ultrasoundBuilt;ultrasoundDeskChairCollider.visitorPassable=true;
  const ultrasoundScanChairCollider=addUpstairsBox(-7.25,6.35,.30,.30);ultrasoundScanChairCollider.active=ultrasoundBuilt;ultrasoundScanChairCollider.visitorPassable=true;
  addUpstairsBox(-7.55,3.00,.30,.17).active = ultrasoundBuilt;
  addUpstairsBox(-7.55,7.20,.16,.34).active = () => (hospitalSave.roomLevels.ultrasound || 0) >= 2;
  addUpstairsBox(-4.35,7.20,.27,.24).active = () => (hospitalSave.roomLevels.ultrasound || 0) >= 2;
  addUpstairsBox(-2.92,5.75,.33,.22).active = () => (hospitalSave.roomLevels.ultrasound || 0) >= 3;
  addUpstairsBox(-7.20,2.65,.30,.18).active = () => (hospitalSave.roomLevels.ultrasound || 0) >= 3;
  upstairsColliders.push({cx:-2,cz:5,hw:.1,hd:1,active:()=>!ultrasoundBuilt()});
  // Large operating block uses the empty southern zone; central doorway is at x=1.
  surgeryGround=upstairsFloor(18,8,1,-4);surgeryGround.visible=(hospitalSave.roomLevels.surgeryBlock||0)>0;upstairsScene.add(surgeryGround);
  // The operating suite extends into both side wings beneath ENT and UZI.
  // These floors replace the former internal partitions with one continuous,
  // deliberately non-rectangular room.
  surgeryWingLeft=upstairsFloor(6,2,-5,1); surgeryWingRight=upstairsFloor(6,2,7,1);
  surgeryWingLeft.visible=surgeryGround.visible; surgeryWingRight.visible=surgeryGround.visible;
  upstairsScene.add(surgeryWingLeft,surgeryWingRight);
  surgeryShell=new THREE.Group();surgeryShell.visible=surgeryGround.visible;upstairsScene.add(surgeryShell);
  // z=1 closes the two short side gaps between the operating block and the
  // upper ultrasound/ENT walls. The perimeter is continuous from here on.
  for(const z of[-7,-5,-3,-1,1]){surgeryShell.add(upstairsWall(-8,z,PI2));if(z<=-3)surgeryShell.add(upstairsWall(10,z,-PI2));}
  for(const x of[-7,-5,-3,5,7,9]) { const wall=upstairsWall(x,0,0); surgeryShell.add(wall); surgeryUpperInternalWalls.push(wall); }
  // The bottom perimeter is a complete wall. It is outside the room, unlike
  // the two upper internal partitions removed when the suite is purchased.
  for(const x of[-7,-5,-3,-1,1,3,5,7,9]) {const wall=upstairsWall(x,-8,Math.PI);surgeryShell.add(wall);surgeryBottomFadeWalls.push(wall);}
  // The middle access tile already closes the unbuilt entrance. Reuse it so
  // there are no coplanar duplicate walls and it participates in fading.
  surgeryDoorFill=surgeryAccessWalls[1];surgeryDoorFill.visible=!(hospitalSave.roomLevels.surgeryBlock>0);surgeryDoorway=upstairsDoorway(1,0,Math.PI);surgeryDoorway.visible=(hospitalSave.roomLevels.surgeryBlock||0)>0;surgeryEntranceFadeWalls.push(...surgeryAccessWalls,surgeryDoorway);
  surgeryAccessWalls.forEach((w,index)=>w.visible=!(hospitalSave.roomLevels.surgeryBlock>0)||index!==1);
  surgeryUpperInternalWalls.forEach(w=>w.visible=!(hospitalSave.roomLevels.surgeryBlock>0));
  const surgeryBuilt=()=> (hospitalSave.roomLevels.surgeryBlock||0)>=1;
  // Each outer side wall is one continuous blocking segment.  The old right
  // segment ended before its last visual tile, which let the player slip out.
  addUpstairsBox(-8,-3,.1,5.1).active=surgeryBuilt;addUpstairsBox(10,-5,.1,3.1).active=surgeryBuilt;addUpstairsBox(1,-8,9.1,.1).active=surgeryBuilt;



  // Outer entrance wall: only the central doorway is passable.
  addUpstairsBox(-1,0,1,.1).active=surgeryBuilt; addUpstairsBox(3,0,1,.1).active=surgeryBuilt;addUpstairsBox(-5,0,3.1,.1).active=()=>!surgeryBuilt();addUpstairsBox(7,0,3.1,.1).active=()=>!surgeryBuilt();
  addUpstairsBox(16,0,.1,2.1).active=surgeryBuilt;addUpstairsBox(13,-2,3.1,.1).active=surgeryBuilt;
  addUpstairsBox(11,2,1.1,.1).active=surgeryBuilt;addUpstairsBox(15,2,1.1,.1).active=surgeryBuilt;
  addUpstairsBox(13,2,1.25,.08).active=()=>surgeryBuilt() && (hospitalSave.roomLevels.emergency||0)>0 && emergencyLiftOpen<.92;
  // Solid cabin sides and rear prevent walking out through the elevator mesh.
  addUpstairsBox(11.70,3.18,.10,1.18).active=surgeryBuilt;addUpstairsBox(14.30,3.18,.10,1.18).active=surgeryBuilt;addUpstairsBox(13,4.25,1.40,.10).active=surgeryBuilt;
  upstairsColliders.push({cx:1,cz:0,hw:1,hd:.1,active:()=>!surgeryBuilt()});
  [['surgeryOne',-5],['surgeryTwo',1],['surgeryThree',7]].forEach(([id,x],i)=>{const built=()=> (hospitalSave.roomLevels[id]||0)>=1;addUpstairsBox(x+1.25,-6.5,1.18,.50).active=built;addUpstairsBox(x-1.85,-6.9,.42,.34).active=built;addUpstairsBox(x+2,-5.5,.40,.30).active=()=> (hospitalSave.roomLevels[id]||0)>=2;addUpstairsBox(x-2.05,-5.5,.48,.34).active=()=> (hospitalSave.roomLevels[id]||0)>=2;addUpstairsBox(x-2,-4,1,.1).active=built;addUpstairsBox(x+2,-4,1,.1).active=built;if(i<2)addUpstairsBox(x+3,-6,.1,2.1).active=built;});
  upstairsXrayShell = new THREE.Group(); upstairsXrayShell.name = 'XrayRoomWalls';
  upstairsXrayShell.visible = (hospitalSave.roomLevels.xray || 0) > 0; upstairsScene.add(upstairsXrayShell);
  // Four 2m tiles cover z=8..16, matching the cardiology wall grid.
  for (const z of [9,11,13,15]) upstairsXrayShell.add(upstairsWall(-10,z,PI2));
  // The corridor wall supplies the shared right edge. Keeping a second run
  // here caused overlapping corner tiles and visible protrusions.
  xrayDoorFill = upstairsWall(-2,11,PI2); xrayDoorFill.visible = !(hospitalSave.roomLevels.xray > 0);
  // Exact same doorway object and transform convention as cardiology.
  xrayDoorway = cardiologyDoorway.clone(true);
  xrayDoorway.position.set(-2,0,11); xrayDoorway.rotation.copy(cardiologyDoorway.rotation); xrayDoorway.rotation.y=PI2;
  xrayDoorway.visible = (hospitalSave.roomLevels.xray || 0) > 0; upstairsScene.add(xrayDoorway);
  for (const x of [-9,-7,-5,-3]) {
    // z=8 is the lower, camera-facing wall in this room, just like the
    // cardiology lower wall. This is the wall that must become transparent.
    const lowerWall = upstairsWall(x,8,Math.PI);
    upstairsXrayShell.add(lowerWall);
    upstairsXrayFadeWalls.push(lowerWall);
    upstairsXrayShell.add(upstairsWall(x,16));
  }
  // Matching collision shell and the opposite-side doorway.
  addUpstairsBox(-10,12,.1,4.1); addUpstairsBox(-6,8,4.1,.1); addUpstairsBox(-6,16,4.1,.1);
  // The long colliders only touched at this corridor-side corner. Overlap the
  // joint so the player cannot slip diagonally through the marked wall seam.
  const xrayBuilt=()=> (hospitalSave.roomLevels.xray||0)>=1;
  addUpstairsBox(-2,8,.24,.24).active=xrayBuilt;
  // Base X-ray furniture. The scan table is solid for everyone: patients
  // stop at its upper edge and are then placed on the mattress by the Lie
  // transition, so they never walk through it.
  const xrayL1 = () => (hospitalSave.roomLevels.xray || 0) >= 1;
  const xrayTable = {cx:-7.20, cz:11.20, hw:2.10, hd:.73, active:xrayL1};
  upstairsColliders.push(xrayTable);
  upstairsColliders.push({cx:-4.90, cz:9.20, hw:.32, hd:.62, active:xrayL1});  // Bucky stand
  upstairsColliders.push({cx:-9.28, cz:14.40, hw:.38, hd:.31, active:xrayL1}); // upright cabinet
  upstairsColliders.push({cx:-9.32, cz:8.80, hw:.33, hd:.18, active:xrayL1});  // apron rack
  upstairsColliders.push({cx:-5.30, cz:14.70, hw:.36, hd:.34, active:xrayL1});  // basic cart
  upstairsColliders.push({cx:-5.80, cz:15.00, hw:.34, hd:.78, active:xrayL1});  // desk
  const xrayPatientChair = {cx:-4.95, cz:15.00, hw:.30, hd:.30, active:xrayL1};
  // Patient stops at the seat's open edge, then is snapped into Sit. Keeping
  // this passable prevents a collision jitter during that final centimetre.
  xrayPatientChair.visitorPassable = true;
  upstairsColliders.push(xrayPatientChair);
  const xrayDoctorChair = {cx:-6.65, cz:15.00, hw:.30, hd:.30, active:xrayL1, visitorPassable:true};
  upstairsColliders.push(xrayDoctorChair);
  // X-ray level-2 dressing: use the physical floor footprint of every
  // freestanding model.  The wall monitor deliberately has no floor collider.
  const xrayL2 = () => (hospitalSave.roomLevels.xray || 0) >= 2;
  upstairsColliders.push({cx:-5.52, cz:13.30, hw:.42, hd:.40, active:xrayL2}); // instrument trolley
  upstairsColliders.push({cx:-8.75, cz:14.15, hw:.44, hd:.34, active:xrayL2}); // image-control console
  upstairsColliders.push({cx:-5.60, cz:9.05, hw:.18, hd:.44, active:xrayL2});  // lead shield
  upstairsColliders.push({cx:-8.85, cz:9.15, hw:.36, hd:.30, active:xrayL2});  // supply cabinet
  for(const z of [9,11,13]) upstairsCardiologyRoom.add(upstairsWall(10,z,-PI2));
  for(const x of [5,7,9]) {
    const lowerWall = upstairsWall(x,8,Math.PI); upstairsCardiologyRoom.add(lowerWall); upstairsFadeWalls.push(lowerWall);
    upstairsCardiologyRoom.add(upstairsWall(x,14));
  }
  upstairsVisitorsGroup = new THREE.Group(); upstairsVisitorsGroup.name = 'UpstairsVisitors'; upstairsScene.add(upstairsVisitorsGroup);
  floorCaption = document.createElement('div');
  floorCaption.textContent = window.tLift?.('floor2')||'Floor 2 · return to the elevator to go down';
  window.refreshHospitalLiftLanguage=()=>{floorCaption.textContent=window.tLift?.('floor2')||'Floor 2 · return to the elevator to go down';surgeryRoomSigns?.forEach?.(sign=>sign.level=-1);updateSurgeryRoomSigns?.();updateSurgeryBlockSign?.();};
  Object.assign(floorCaption.style,{position:'fixed',bottom:'24px',left:'50%',transform:'translateX(-50%)',padding:'12px 18px',background:'#f2fbff',color:'#285061',borderRadius:'14px',font:'bold 16px sans-serif',pointerEvents:'none',display:'none'});
  document.body.appendChild(floorCaption);
}

function refreshUpstairsLowerBuilding(force = false) {
  if (!upstairsScene || typeof scene === 'undefined') return;
  // Rebuilding this shell clones every visible first-floor wall and its
  // materials. The emergency lift used to do that synchronously on every
  // trip, which becomes a multi-second main-thread stall in a developed
  // hospital. Rebuild only when the set of constructed rooms changed.
  const signature = Object.entries(hospitalSave?.roomLevels || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, level]) => `${id}:${level || 0}`)
    .join('|');
  if (!force && upstairsLowerBuildingGroup && upstairsInterfloorGroup && signature === upstairsLowerBuildingSignature) return;
  upstairsLowerBuildingSignature = signature;
  if (upstairsLowerBuildingGroup) upstairsScene.remove(upstairsLowerBuildingGroup);
  if (upstairsInterfloorGroup) upstairsScene.remove(upstairsInterfloorGroup);
  upstairsLowerBuildingGroup = new THREE.Group();
  upstairsLowerBuildingGroup.name = 'VisibleFirstFloorBelow';
  // Show the real built first-floor walls underneath level two. Materials are
  // cloned as well, otherwise a fade on one floor changes the other floor.
  scene.updateMatrixWorld(true);
  scene.traverse(object => {
    if (!object.userData?.hospitalWallTile) return;
    let visible = object.visible, parent = object.parent, generatedShell = false;
    while (parent && parent !== scene) {
      visible = visible && parent.visible;
      if (parent === hospitalSecondFloorShellGroup || parent.name === 'HospitalSecondFloorShell') generatedShell = true;
      parent = parent.parent;
    }
    if (!visible || generatedShell) return;
    const clone = object.clone(true);
    object.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
    // Match the outdoor privacy-roof arrangement: the cover must sit above
    // the lower-storey wall caps. At -2.58 the cap still protruded through the
    // inter-floor slab and drew every wall outline upstairs.
    clone.position.y -= 2.64;
    clone.traverse(node => {
      if (!node.isMesh) return;
      if (Array.isArray(node.material)) node.material = node.material.map(material => material.clone());
      else if (node.material) node.material = node.material.clone();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => { if (material) material.opacity = 1; });
    });
    upstairsLowerBuildingGroup.add(clone);
  });
  upstairsLowerBuildingGroup.visible = true;
  upstairsScene.add(upstairsLowerBuildingGroup);

  // Opaque slab between the floors: upstairs rooms sit on it, while unopened
  // upper areas can no longer reveal the first-floor interior from above.
  upstairsInterfloorGroup = new THREE.Group();
  upstairsInterfloorGroup.name = 'InterfloorSlab';
  const slabMaterial = new THREE.MeshStandardMaterial({ color: 0xb8c1c2, roughness: .92 });
  for (const part of hospitalPrivacyRoofPieces || []) {
    if (!part.enabled()) continue;
    // Extend the cover across wall centre lines. Height alone cannot hide the
    // cap of a wall that lies exactly on the boundary between two rooms.
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(part.hw * 2 + .20, part.hd * 2 + .20), slabMaterial);
    slab.rotation.x = -Math.PI / 2;
    // Lift the inter-floor cover by a screen-pixel-sized amount. It remains
    // below the upstairs floor at y=.005, but now hides the bright top contours
    // of the cloned first-floor walls that could peek through from level two.
    slab.position.set(part.x, 0.004, part.z);
    upstairsInterfloorGroup.add(slab);
  }
  upstairsScene.add(upstairsInterfloorGroup);
}

function secondFloorRoofFootprints() {
  const result = [{ x:1, z:9, w:6, d:18 }]; // corridor and lift lobby
  if ((hospitalSave.roomLevels.cardiology || 0) > 0) result.push({ x:7, z:11, w:6, d:6 });
  if ((hospitalSave.roomLevels.xray || 0) > 0) result.push({ x:-6, z:12, w:8, d:8 });
  if ((hospitalSave.roomLevels.ultrasound || 0) > 0) result.push({ x:-5, z:5, w:6, d:6 });
  if ((hospitalSave.roomLevels.ent || 0) > 0) result.push({ x:7, z:5, w:6, d:6 });
  if ((hospitalSave.roomLevels.surgeryBlock || 0) > 0) {
    result.push({ x:1, z:-4, w:18, d:8 }, { x:-5, z:1, w:6, d:2 }, { x:7, z:1, w:6, d:2 });
  }
  if ((hospitalSave.roomLevels.surgeryBlock || 0) > 0 && (hospitalSave.roomLevels.emergency || 0) > 0) result.push({ x:13, z:0, w:6, d:4 });
  return result;
}

// Mirror only wall tiles that actually exist upstairs. This replaces the old
// upper facade that blindly repeated the complete first-floor footprint.
function syncHospitalSecondFloorExterior(outside = true, force = false) {
  if (!hospitalSecondFloorShellGroup) return;
  const hasLift = (hospitalSave.roomLevels.elevator || 0) > 0;
  if (!hasLift) {
    hospitalSecondFloorShellGroup.visible = false;
    if (hospitalSecondFloorRoofGroup) hospitalSecondFloorRoofGroup.visible = false;
    return;
  }
  makeUpstairsScene();
  const signature = ['cardiology','xray','ultrasound','ent','surgeryBlock','surgeryOne','surgeryTwo','surgeryThree','emergency']
    .map(id => hospitalSave.roomLevels[id] || 0).join(':');
  if (force || signature !== secondFloorExteriorSignature) {
    secondFloorExteriorSignature = signature;
    hospitalSecondFloorShellGroup.clear();
    upstairsScene.updateMatrixWorld(true);
    upstairsScene.traverse(object => {
      if (!object.userData?.hospitalWallTile) return;
      let visible = object.visible, parent = object.parent, lowerClone = false;
      while (parent && parent !== upstairsScene) {
        if (parent.name === 'VisibleFirstFloorBelow') lowerClone = true;
        visible = visible && parent.visible;
        parent = parent.parent;
      }
      if (!visible || lowerClone) return;
      const clone = object.clone(true);
      object.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
      clone.position.y += 2.58;
      hospitalSecondFloorShellGroup.add(clone);
    });
    if (hospitalSecondFloorRoofGroup) scene.remove(hospitalSecondFloorRoofGroup);
    hospitalSecondFloorRoofGroup = new THREE.Group();
    hospitalSecondFloorRoofGroup.name = 'ActualSecondFloorRoof';
    for (const part of secondFloorRoofFootprints()) {
      const roof = new THREE.Mesh(new THREE.PlaneGeometry(part.w, part.d), hospitalPrivacyRoofMaterial);
      roof.rotation.x = -Math.PI / 2; roof.position.set(part.x, 5.22, part.z); roof.renderOrder = 20;
      hospitalSecondFloorRoofGroup.add(roof);
    }
    scene.add(hospitalSecondFloorRoofGroup);
  }
  hospitalSecondFloorShellGroup.visible = outside;
  if (hospitalSecondFloorRoofGroup) hospitalSecondFloorRoofGroup.visible = outside;
}
function visitorNeedsSecondFloor(def) {
  return !!def && (def.floor === 2 || def.treatPos?.z > 14 || def.queueSpots?.some(p => p.z > 14));
}
function routeVisitorToLift(visitor, def) {
  if ((hospitalSave.roomLevels.elevator || 0) <= 0) return false;
  visitor.pendingLiftRoom = def.id;
  visitor.pendingLiftFloor = 2;
  visitor.phase = 'toVisitorLift';
  visitor.waiting = false; visitor.queueSlot = null;
  setVisitorTarget(visitor, new THREE.Vector3(1, 0, 15.65));
  playVisitorWalk(visitor);
  return true;
}
function transferVisitorFloor(visitor, floor) {
  makeUpstairsScene();
  const target = floor === 2 ? upstairsVisitorsGroup : scene;
  target.add(visitor.model);
  visitor.floor = floor;
  visitor.model.position.set(1, 0, 17.1);
  visitor.model.rotation.y = Math.PI;
  visitor.path = []; visitor.pathIndex = 0; visitor.lastTargetDistance = null;
}
function setLiftDoors(root, amount) {
  const left = root.getObjectByName('DoorLeft');
  const right = root.getObjectByName('DoorRight');
  // Widen only the moving door leaves; surrounding wall tiles stay untouched.
  left.scale.x = right.scale.x = 1.24;
  left.position.x = -1.22 * amount;
  right.position.x = 1.22 * amount;
}
function switchHospitalFloor(source = 'main') {
  if (floorSwitchInProgress) return false;
  floorSwitchInProgress = true;
  try {
  makeUpstairsScene();
  elevatorFloor = elevatorFloor === 1 ? 2 : 1;
  if (elevatorFloor === 2) refreshUpstairsLowerBuilding();
  (elevatorFloor === 2 ? upstairsScene : scene).add(player);
  // Route chevrons belong to the active floor just like the player. Keeping
  // them in the downstairs scene made cross-floor guidance disappear upstairs.
  for(const arrow of guideArrows)(elevatorFloor===2?upstairsScene:scene).add(arrow);
  // A stretcher being pushed belongs to the same floor scene as the player.
  // Re-parent it during lift travel so the patient never disappears downstairs.
  if(emergencyStretcherCarried&&emergencyStretcher){
    const stretcherFloor=emergencyStretcherCarrier==='orderly'?(emergencyOrderly?.floor||1):elevatorFloor;
    (stretcherFloor===2?upstairsScene:emergencyArrivalGroup).add(emergencyStretcher);
  }
  // Each shaft owns its arrival position and door state. Previously every
  // transfer was first placed in the main cabin and only afterwards moved to
  // the emergency cabin; the two lift state machines could then fight and
  // leave the player behind closed main doors.
  if(source==='emergency') player.position.set(13,0,3.72);
  else player.position.set(1,0,17.1);
  player.rotation.y = Math.PI;
  vel.set(0,0,0); clearInput();
  if(source==='main'){
    // Arrive with the destination doors already open. Keeping a separate
    // `arrival` animation state occasionally left the new-floor cabin closed
    // after the source cabin had finished travelling.
    elevatorOpen = 1;
    const destinationRoot=elevatorFloor===1?elevatorProp:upstairsLift;
    if(destinationRoot)setLiftDoors(destinationRoot,1);
    liftArrivalLock = true; liftState = 'idle'; liftTimer = 0;
  }else{
    liftArrivalLock = false; liftState = 'idle'; liftTimer = 0;
  }
  floorCaption.style.display = 'none';
  for (const zone of upgradeZones || []) {
    if (zone.id === 'cardiology' || zone.id === 'doctorCardiology' || zone.id === 'xray' || zone.id === 'doctorXray' || zone.id === 'ultrasound' || zone.id === 'doctorUltrasound' || zone.id === 'ent' || zone.id === 'doctorEnt' || zone.id === 'surgeryBlock' || zone.id === 'surgeryOne' || zone.id === 'surgeryTwo' || zone.id === 'surgeryThree') {
      const target = elevatorFloor === 2 ? upstairsScene : scene;
      target.add(zone.floor); if (zone.pulseRing) target.add(zone.pulseRing); target.add(zone.prog);
      const visible = elevatorFloor === 2 && zone.level < zone.costs.length && (zone.id !== 'xray' || (hospitalSave.roomLevels.cardiology || 0) >= 3);
      zone.floor.visible = visible; if (zone.pulseRing) zone.pulseRing.visible = visible; zone.prog.visible = visible;
      zone.floor.position.set(zone.pos.x, .007, zone.pos.z); if (zone.pulseRing) zone.pulseRing.position.set(zone.pos.x,.008,zone.pos.z); zone.prog.position.set(zone.pos.x,.011,zone.pos.z);
    }
  }
  for (const other of upgradeZones || []) {
    if (other.id !== 'cardiology' && other.id !== 'doctorCardiology' && other.id !== 'xray' && other.id !== 'doctorXray' && other.id !== 'ultrasound' && other.id !== 'doctorUltrasound' && other.id !== 'ent' && other.id !== 'doctorEnt' && other.id !== 'surgeryBlock' && other.id !== 'surgeryOne' && other.id !== 'surgeryTwo' && other.id !== 'surgeryThree') {
      other.floor.visible = false; if (other.pulseRing) other.pulseRing.visible = false; other.prog.visible = false;
    }
  }
  for (const id of ['zone-cards','zone-progs']) document.getElementById(id).style.visibility = '';
  for (const id of Object.keys(_zprogEls)) hideZProg(id);
  syncUpgradeZoneVisibility();
  return true;
  } finally {
    // Never leave the lift permanently locked if a visual/UI object is absent.
    floorSwitchInProgress = false;
  }
}
function updateHospitalLift(dt) {
  updateEmergencyTransferLift(dt);
  if (!(hospitalSave.roomLevels.elevator > 0)) return;
  const root = elevatorFloor === 1 ? elevatorProp : upstairsLift;
  if (!root) return;
  // Open from the hall, before the player reaches the visual door plane. On
  // level two the short lobby used to stop the player just outside `z > 14`,
  // so the return doors never received an open request.
  const near = Math.abs(player.position.x-1)<1.8 && player.position.z>12.8 && player.position.z<18.5;
  const inside = Math.abs(player.position.x-1)<.95 && player.position.z>16.25;
  if (player.position.z<15.55) liftArrivalLock=false;
  if (liftState==='idle' && inside && !liftArrivalLock) { liftState='closing'; liftTimer=0; vel.set(0,0,0); }
  const target = liftState==='closing' || liftState==='travel' ? 0 : (near ? 1 : 0);
  elevatorOpen = THREE.MathUtils.clamp(elevatorOpen + Math.sign(target-elevatorOpen)*dt*1.65,0,1);
  setLiftDoors(root,elevatorOpen);
  if (elevatorFloor === 2 && (upstairsFadeWalls.length || upstairsXrayFadeWalls.length || upstairsUltrasoundFadeWalls.length || upstairsEntFadeWalls.length)) {
    const insideRoom = player.position.x > 4.15 && player.position.z > 8.05 && player.position.z < 13.95;
    const insideXray = player.position.x > -9.85 && player.position.x < -2.15 && player.position.z > 8.15 && player.position.z < 15.85;
    // Room labels are readable from the corridor, but should disappear once
    // the player crosses into the cabinet interior.
    if (cardiologyRoomSign) cardiologyRoomSign.visible = !!upstairsCardiologyRoom?.visible && !insideRoom;
    if (xrayRoomSign) xrayRoomSign.visible = !!upstairsXrayRoom?.visible && !insideXray;
    if (ultrasoundRoomSign) ultrasoundRoomSign.visible = !!upstairsUltrasoundRoom?.visible && (player.position.x >= -2.15 || player.position.z < 2.15 || player.position.z > 7.85);
    const insideEnt = player.position.x > 4.15 && player.position.x < 9.85 && player.position.z > 2.15 && player.position.z < 7.85;
    if (entRoomSign) entRoomSign.visible = !!upstairsEntRoom?.visible && !insideEnt;
    const targetOpacity = insideRoom && player.position.z < 10.55 ? .12 : 1;
    for (const wall of upstairsFadeWalls) wall.traverse(node => {
      if (!node.isMesh) return;
      if (!node.material._upstairsFadeReady) {
        node.material = node.material.clone(); node.material.transparent = true; node.material.depthWrite = true; node.material._upstairsFadeReady = true;
      }
      node.material.opacity += (targetOpacity - node.material.opacity) * (1 - Math.exp(-8 * dt));
    });
    // Match the other cabinets: the camera-facing lower wall is z=8.
    const xrayOpacity = insideXray && player.position.z < 10.55 ? .12 : 1;
    for (const wall of upstairsXrayFadeWalls) wall.traverse(node => {
      if (!node.isMesh) return;
      if (!node.material._upstairsFadeReady) {
        node.material = node.material.clone(); node.material.transparent = true; node.material.depthWrite = true; node.material._upstairsFadeReady = true;
      }
      node.material.opacity += (xrayOpacity - node.material.opacity) * (1 - Math.exp(-8 * dt));
    });
    const insideUltrasound = player.position.x > -7.85 && player.position.x < -2.15 && player.position.z > 2.15 && player.position.z < 7.85;
    const ultrasoundOpacity = insideUltrasound && player.position.z < 4.55 ? .12 : 1;
    for (const wall of upstairsUltrasoundFadeWalls) wall.traverse(node => {
      if (!node.isMesh) return;
      if (!node.material._upstairsFadeReady) {
        node.material = node.material.clone(); node.material.transparent = true; node.material.depthWrite = true; node.material._upstairsFadeReady = true;
      }
      node.material.opacity += (ultrasoundOpacity - node.material.opacity) * (1 - Math.exp(-8 * dt));
    });
    // ENT follows the same lower-wall reveal as all other upstairs cabinets.
    const entOpacity = insideEnt && player.position.z < 4.55 ? .12 : 1;
    for (const wall of upstairsEntFadeWalls) wall.traverse(node => {
      if (!node.isMesh) return;
      if (!node.material._upstairsFadeReady) {
        node.material = node.material.clone(); node.material.transparent = true; node.material.depthWrite = true; node.material._upstairsFadeReady = true;
      }
      node.material.opacity += (entOpacity - node.material.opacity) * (1 - Math.exp(-8 * dt));
    });
  }
  if (liftState==='closing' && elevatorOpen===0) {liftState='travel';liftTimer=0;}
  else if (liftState==='travel') {
    liftTimer+=dt;
    if(liftTimer>.65) switchHospitalFloor();
  } else if(liftState==='arrival' && elevatorOpen===1) liftState='idle';
}

function updateEmergencyTransferLift(dt) {
  // Build the paired upper cabin before testing availability. Previously the
  // ground-floor doors stayed shut until the player had visited floor two once.
  if((hospitalSave.roomLevels.emergency||0)>0&&(hospitalSave.roomLevels.surgeryBlock||0)>0&&!emergencyLiftUpper)makeUpstairsScene();
  emergencyLiftBlockedMessageCooldown=Math.max(0,emergencyLiftBlockedMessageCooldown-dt);
  const blockNear=elevatorFloor===1&&(hospitalSave.roomLevels.emergency||0)>0&&!(hospitalSave.roomLevels.surgeryBlock>0)&&Math.abs(player.position.x-13)<1.65&&player.position.z>.25&&player.position.z<3.25;
  if(blockNear&&emergencyLiftBlockedMessageCooldown<=0){sayHospital(player,window.tLift?.('needBlock')||'Build the operating block first.','urgent',1,2600);emergencyLiftBlockedMessageCooldown=3.2;}
  const available=(hospitalSave.roomLevels.emergency||0)>0 && (hospitalSave.roomLevels.surgeryBlock||0)>0 && emergencyLiftLower && emergencyLiftUpper;
  if(emergencyLiftLower) emergencyLiftLower.visible=(hospitalSave.roomLevels.emergency||0)>0;
  if(emergencyLiftUpper) emergencyLiftUpper.visible=!!available;
  if(!available){ emergencyLiftOpen=0; if(emergencyLiftLower)setLiftDoors(emergencyLiftLower,0); if(emergencyLiftUpper)setLiftDoors(emergencyLiftUpper,0); return; }
  const centre={x:13,z:2};
  const root=elevatorFloor===1?emergencyLiftLower:emergencyLiftUpper;
  const near=Math.abs(player.position.x-centre.x)<1.55 && player.position.z>centre.z-1.65 && player.position.z<centre.z+2.25;
  const playerInside=Math.abs(player.position.x-centre.x)<.90 && player.position.z>centre.z+.22&&player.position.z<centre.z+2.08;
  // The stretcher is longer than the cabin's centre trigger and naturally
  // remains partly over the threshold while the player holds its handles.
  // Requiring its centre to fit inside made an otherwise valid trip never
  // start, so the carrier position is the authoritative lift trigger.
  const inside=playerInside;
  // Unlock as soon as the player has clearly crossed the cabin threshold.
  // Requiring them to walk almost a metre farther into the hall made the
  // return trip stay locked in the compact emergency annex.
  if(player.position.z<centre.z+.20) emergencyLiftArrivalLock=false;
  if(emergencyLiftState==='idle'&&inside&&!emergencyLiftArrivalLock){emergencyLiftState='closing';emergencyLiftTimer=0;vel.set(0,0,0);}
  const target=emergencyLiftState==='closing'||emergencyLiftState==='travel'?0:(near?1:0);
  emergencyLiftOpen=THREE.MathUtils.clamp(emergencyLiftOpen+Math.sign(target-emergencyLiftOpen)*dt*1.65,0,1);
  setLiftDoors(root,emergencyLiftOpen);
  if(emergencyLiftState==='closing'&&emergencyLiftOpen===0){emergencyLiftState='travel';emergencyLiftTimer=0;}
  else if(emergencyLiftState==='travel'){
    emergencyLiftTimer+=dt;
    if(emergencyLiftTimer>.65){
      if(!switchHospitalFloor('emergency')) return;
      // Open the matching emergency cabin on the destination floor. This
      // state is fully independent from the main hospital lift.
      emergencyLiftOpen=1;
      const destinationRoot=elevatorFloor===1?emergencyLiftLower:emergencyLiftUpper;
      if(destinationRoot)setLiftDoors(destinationRoot,1);
      if(emergencyStretcherCarried&&emergencyStretcher){emergencyStretcher.position.set(13,0,2.72);emergencyStretcher.rotation.y=Math.PI;}
      emergencyLiftArrivalLock=true;emergencyLiftState='idle';emergencyLiftTimer=0;
    }
  }else if(emergencyLiftState==='arrival'&&emergencyLiftOpen===1)emergencyLiftState='idle';
}
function updateLiftExclusiveFrame(dt) {
  // Both floors use the main simulation, movement, animation and purchase loop.
  return false;
  if(elevatorFloor===1 && !['closing','travel','arrival'].includes(liftState)) return false;
  if(elevatorFloor===2 && liftState==='idle') {
    const x=(keys.has('KeyA')||keys.has('ArrowLeft')?1:0)-(keys.has('KeyD')||keys.has('ArrowRight')?1:0);
    const z=(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0);
    const dir=new THREE.Vector3(x,0,z).normalize();
    if (false) {
    const next=player.position.clone().addScaledVector(dir,SPEED*dt);
    next.z=THREE.MathUtils.clamp(next.z,4.4,17.85);
    next.x=THREE.MathUtils.clamp(next.x,-1.6,3.6);
    if(next.z>15.55) next.x=THREE.MathUtils.clamp(next.x,.0,2.0);
    if(elevatorOpen<.92 && player.position.z<16 && next.z>15.6) next.z=15.6;
    player.position.copy(next);
    if(x||z) player.rotation.y=Math.atan2(x,z);
    }
    const action=(x||z)?run:idle;
    if(active!==action){action.reset().play();action.crossFadeFrom(active,.15,false);active=action;}
  } else if(active!==idle) {idle.reset().play();idle.crossFadeFrom(active,.15,false);active=idle;}
  // The upstairs room has its own construction pad because the normal first
  // floor HUD loop is paused while the camera is in the lift scene.
  const cardio = upgradeZones?.find?.(z => z.id === 'cardiology');
  for (const other of upgradeZones || []) {
    if (other.id !== 'cardiology') { other.floor.visible = false; if (other.pulseRing) other.pulseRing.visible = false; other.prog.visible = false; other.card.classList.remove('vis'); other.card.style.display = 'none'; }
  }
  if (elevatorFloor === 2 && cardio && cardio.level < cardio.costs.length && Math.hypot(player.position.x-cardio.pos.x, player.position.z-cardio.pos.z) < 1.2) {
    cardio.paid = Math.min(cardio.costs[cardio.level], cardio.paid + Math.max(0, playerCoins) * dt * 0.8);
    playerCoins -= Math.min(playerCoins, Math.max(0, cardio.paid - (cardio.paid - Math.max(0, playerCoins) * dt * 0.8)));
    if (cardio.paid >= cardio.costs[cardio.level]) completeZoneLevel(cardio);
  }
  updateHospitalLift(dt);
  camTarget.lerp(new THREE.Vector3(player.position.x,0,player.position.z),1-Math.exp(-8*dt));
  camera.position.copy(camTarget).add(CAM_OFFSET);camera.lookAt(camTarget.x,.8,camTarget.z+3);
  renderer.render(elevatorFloor===2?upstairsScene:scene,camera);
  return true;
}





