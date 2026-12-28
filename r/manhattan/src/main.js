// Overdrive: Manhattan Edition — Main Game Entry (Three.js r188 + real NYC Open Data + Qwen 3.5 4B)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { LANDMARKS, latLonToWorld, worldToLatLon, getDistrictAt } from './config.js';
import { QwenClient } from './qwen.js';
import { buildManhattanWorld } from './world.js';
import { VehicleSystem } from './vehicles.js';
import { CharacterSystem } from './characters.js';
import { GameplaySystem } from './gameplay.js';
import { CityAudio } from './audio.js';
import { CombatSystem } from './combat.js';
import { MissionSystem } from './missions.js';

const $ = (id) => document.getElementById(id);

function setProgress(pct, msg) {
  const fill = $('load-fill');
  const txt = $('load-status');
  if (fill) fill.style.width = `${Math.max(4, Math.min(100, Math.round(pct)))}%`;
  if (txt && msg) txt.textContent = msg;
}

let toastUntil = 0;
function toast(msg, secs = 3.0) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  toastUntil = performance.now() + secs * 1000;
}

// --- Core Renderer & Post-Processing ---
const canvas = $('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const glCtx = renderer.getContext();
const dbgInfo = glCtx.getExtension('WEBGL_debug_renderer_info');
const gpuName = dbgInfo ? String(glCtx.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL)) : '';
const isIntegrated = /intel|uhd|iris|swiftshader/i.test(gpuName);
renderer.setPixelRatio(isIntegrated ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // r188 soft shadow map

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.25, 9500);
camera.position.set(18, 22, 55);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(Math.max(1, window.innerWidth >> 1), Math.max(1, window.innerHeight >> 1)),
  0.22, // crisp selective glow strength
  0.38, // radius
  0.96, // high threshold so daylight/roads never wash out
);
bloomPass.enabled = false;
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

function renderScene() {
  if (TIME_MODES[timeIdx] === 'day' || bloomPass.strength < 0.1) {
    bloomPass.enabled = false;
    renderer.render(scene, camera);
  } else {
    bloomPass.enabled = true;
    composer.render();
  }
}

// Shared singleton GLTFLoader with Draco + Meshopt
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('./vendor/three/examples/jsm/libs/draco/gltf/');
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);
if (MeshoptDecoder) {
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
}

// --- Game State ---
const qwen = new QwenClient();
const audio = new CityAudio();
let world = null;
let vehicles = null;
let characters = null;
let gameplay = null;
let combat = null;
let missions = null;
let minimapImg = null;
let hitstopTimer = 0;
let koInProgress = false;
let lastKOAt = -10;
let camWallLift = 0;
let downX = 0;
let downY = 0;
let mode = 'loading'; // 'loading' | 'title' | 'play' | 'chat' | 'places'
let activeDirCat = 'all';
let inCar = true;
let camMode = 0; // 0: chase, 1: wide chase, 2: helicopter skyline
let camYawOffset = 0;
let onFootCamYaw = Math.PI;
let lastCamDragAt = -10;
let camPitch = 0.05;
let camZoom = 1.0;
let dragging = false;
let lastMouseX = 0;
let lastMouseY = 0;
let timeIdx = 0;
const TIME_MODES = ['day', 'dusk', 'night'];
let showVenueLabels = true;
let inspectedCitizenId = null;
const keys = new Set();
let activeChatNpc = null;
let chatPending = false;
let chatterItems = [];
let lastChatterSig = '';
let nextGossipAt = 12;
const _carHitCooldowns = new WeakMap();
let hudAccum = 0;
let fpsFrames = 0;
let fpsTimer = 0;
let currentFps = 0;
let viewW = window.innerWidth;
let viewH = window.innerHeight;
let currentCamPos = new THREE.Vector3(18, 22, 55);
let currentLookAt = new THREE.Vector3(0, 2, 0);
let currentCamYaw = Math.PI;
let elapsed = 0;

// Reusable scratch vectors (avoid per-frame / per-shot allocations)
const _wantPos = new THREE.Vector3();
const _wantLook = new THREE.Vector3();
const _fireOrigin = new THREE.Vector3();
const _fireDir = new THREE.Vector3();

// Cached DOM references (populated once at boot)
const ui = {
  minimapCanvas: null,
  minimapCtx: null,
  minimapLabel: null,
  chatterBox: null,
  toast: null,
  prompt: null,
  hitmarker: null,
  comboBadge: null,
  borough: null,
  landmark: null,
  coords: null,
  speed: null,
  unit: null,
  car: null,
  nitro: null,
  fps: null,
  ai: null,
  stars: null,
  cash: null,
  mTitle: null,
  mObj: null,
  mReward: null,
  mTime: null,
  mDrones: null,
  vLvl: null,
  vFood: null,
  vNrg: null,
  vHp: null,
  dqnEco: null,
  dqnDay: null,
  dqnName: null,
  dqnJob: null,
  dqnAction: null,
  dqnDest: null,
  dMoney: null,
  dFood: null,
  dEnergy: null,
  dHealth: null,
  dvMoney: null,
  dvFood: null,
  dvEnergy: null,
  dvHealth: null,
  dqnAllies: null,
  qBars: {},
  qCols: {},
};

function cacheHudRefs() {
  ui.minimapCanvas = $('minimap');
  ui.minimapCtx = ui.minimapCanvas ? ui.minimapCanvas.getContext('2d') : null;
  ui.minimapLabel = $('minimap-label');
  ui.chatterBox = $('chatter-box');
  ui.toast = $('toast');
  ui.prompt = $('prompt');
  ui.hitmarker = $('hitmarker');
  ui.comboBadge = $('combo-badge');
  ui.borough = $('hud-borough');
  ui.landmark = $('hud-landmark');
  ui.coords = $('hud-coords');
  ui.speed = $('hud-speed');
  ui.unit = $('hud-unit');
  ui.car = $('hud-car');
  ui.nitro = $('bar-nitro');
  ui.fps = $('hud-fps');
  ui.ai = $('hud-ai');
  ui.stars = $('hud-stars');
  ui.cash = $('hud-cash');
  ui.mTitle = $('m-title');
  ui.mObj = $('m-obj');
  ui.mReward = $('m-reward');
  ui.mTime = $('m-time');
  ui.mDrones = $('m-drones');
  ui.vLvl = $('v-lvl');
  ui.vFood = $('v-food');
  ui.vNrg = $('v-nrg');
  ui.vHp = $('v-hp');
  ui.dqnEco = $('dqn-eco');
  ui.dqnDay = $('dqn-day');
  ui.dqnName = $('dqn-name');
  ui.dqnJob = $('dqn-job');
  ui.dqnAction = $('dqn-action');
  ui.dqnDest = $('dqn-dest');
  ui.dMoney = $('d-money');
  ui.dFood = $('d-food');
  ui.dEnergy = $('d-energy');
  ui.dHealth = $('d-health');
  ui.dvMoney = $('dv-money');
  ui.dvFood = $('dv-food');
  ui.dvEnergy = $('dv-energy');
  ui.dvHealth = $('dv-health');
  ui.dqnAllies = $('dqn-allies');
  for (const act of ['rest', 'work', 'buy_food', 'ally']) {
    ui.qBars[act] = $(`q-${act}`);
    ui.qCols[act] = document.querySelector(`.q-col[data-act="${act}"]`);
  }
}

function addChatter(npc, text, thought) {
  if (!text) return;
  const dup = chatterItems.find((c) => c.id === npc.id && c.text === text);
  if (dup) {
    dup.until = elapsed + 14;
    return;
  }
  chatterItems.unshift({ id: npc.id, name: npc.name, color: npc.color, text, thought, until: elapsed + 14 });
  chatterItems = chatterItems.slice(0, 2);
  renderChatter();
}

function renderChatter() {
  const box = ui.chatterBox || $('chatter-box');
  if (!box) return;
  const live = chatterItems.filter((c) => elapsed < c.until);
  const sig = live.map((c) => `${c.id}:${c.text}:${c.thought || ''}`).join('|');
  if (sig === lastChatterSig) return;
  lastChatterSig = sig;
  box.replaceChildren(...live.map((item) => {
    const div = document.createElement('div');
    div.className = 'chatter-item';
    div.style.borderLeft = `3px solid ${item.color}`;
    const st = document.createElement('strong');
    st.style.color = item.color;
    st.textContent = item.name;
    const tx = document.createElement('span');
    tx.textContent = item.text;
    div.append(st, tx);
    if (item.thought) {
      const th = document.createElement('span');
      th.className = 'thought';
      th.textContent = `“${item.thought}”`;
      div.append(th);
    }
    return div;
  }));
}

function teleportTo(lmKey) {
  const lm = LANDMARKS[lmKey];
  if (!lm || !vehicles || !characters) return;
  const prevCar = vehicles.getPlayerCar();
  const prevPl = characters.getPlayer();
  const oldX = (inCar ? prevCar?.x : prevPl?.x) ?? prevCar?.x ?? 0;
  const oldZ = (inCar ? prevCar?.z : prevPl?.z) ?? prevCar?.z ?? 0;
  const p = latLonToWorld(lm.lat, lm.lon);
  const res = world.resolveCircle(p.x, p.z, 2.2);
  const distMoved = Math.hypot(res.x - oldX, res.z - oldZ);
  camYawOffset = 0;
  camWallLift = 0;
  onFootCamYaw = lm.yaw;
  vehicles.teleportPlayerCar(res.x, res.z, lm.yaw);
  const plRes = world.resolveCircle(res.x + 2.8, res.z, 0.8);
  characters.placePlayer(plRes.x, plRes.z, lm.yaw);
  const camFocusX = inCar ? res.x : plRes.x;
  const camFocusZ = inCar ? res.z : plRes.z;
  const camBack = inCar ? 9.5 : 5.2;
  const camH = inCar ? 3.5 : 2.3;
  let snapX = camFocusX - Math.sin(lm.yaw) * camBack;
  let snapZ = camFocusZ - Math.cos(lm.yaw) * camBack;
  const snapHit = world.resolveCircle(snapX, snapZ, 1.2);
  if (snapHit.hit) {
    snapX = snapHit.x;
    snapZ = snapHit.z;
  }
  currentCamPos.set(snapX, camH, snapZ);
  currentLookAt.set(camFocusX, inCar ? 2.65 : 2.05, camFocusZ);
  currentCamYaw = lm.yaw;
  toast(`Teleported to ${lm.name}`, 2.4);
  missions?.onTeleport?.(distMoved, { x: res.x, z: res.z }, missionCallbacks);
  if (mode === 'title') enterPlay();
}

function handlePlayerKO() {
  if (koInProgress || (elapsed - lastKOAt) < 1.5) return;
  koInProgress = true;
  lastKOAt = elapsed;
  try {
    let fee = 0;
    if (typeof gameplay?.respawnPlayer === 'function') {
      const r = gameplay.respawnPlayer();
      if (r && typeof r === 'object' && typeof r.fee === 'number') {
        fee = Math.max(0, Math.round(r.fee));
      } else if (r && typeof r === 'object' && typeof r.medicalFee === 'number') {
        fee = Math.max(0, Math.round(r.medicalFee));
      } else if (typeof r === 'number') {
        fee = Math.max(0, Math.round(r));
      }
    } else if (gameplay?.stats) {
      const s = gameplay.stats;
      fee = Math.min(50, Math.max(0, Math.floor(s.cash)));
      s.cash = Math.max(0, s.cash - fee);
      s.health = s.maxHealth;
      s.energy = s.maxEnergy;
      s.food = Math.max(4, s.food);
    }

    missions?.clearWanted?.(false);
    keys.clear();
    hitstopTimer = 0;
    dragging = false;
    camYawOffset = 0;
    camPitch = 0.05;
    camWallLift = 0;

    const lm = LANDMARKS.timesSquare;
    const p = latLonToWorld(lm.lat, lm.lon);
    const res = world.resolveCircle(p.x, p.z, 2.5);
    onFootCamYaw = lm.yaw;
    vehicles?.teleportPlayerCar?.(res.x, res.z, lm.yaw);
    const plRes = world.resolveCircle(res.x + 2.8, res.z, 0.8);
    characters?.placePlayer?.(plRes.x, plRes.z, lm.yaw);

    const camFocusX = inCar ? res.x : plRes.x;
    const camFocusZ = inCar ? res.z : plRes.z;
    const camBack = inCar ? 9.5 : 5.2;
    const camH = inCar ? 3.5 : 2.3;
    let snapX = camFocusX - Math.sin(lm.yaw) * camBack;
    let snapZ = camFocusZ - Math.cos(lm.yaw) * camBack;
    const snapHit = world.resolveCircle(snapX, snapZ, 1.2);
    if (snapHit.hit) {
      snapX = snapHit.x;
      snapZ = snapHit.z;
    }
    currentCamPos.set(snapX, camH, snapZ);
    currentLookAt.set(camFocusX, inCar ? 2.65 : 2.05, camFocusZ);
    currentCamYaw = lm.yaw;

    audio.play('error');
    toast(`Knocked Out! Respawned at Times Square (-$${fee} medical)`, 3.8);
  } finally {
    koInProgress = false;
  }
}

function cycleTimeOfDay() {
  timeIdx = (timeIdx + 1) % TIME_MODES.length;
  const m = TIME_MODES[timeIdx];
  world?.setTimeOfDay(m);
  vehicles?.setNightMode(m !== 'day');
  bloomPass.strength = m === 'night' ? 0.30 : m === 'dusk' ? 0.22 : 0.08;
  bloomPass.threshold = m === 'day' ? 1.15 : 0.95;
  bloomPass.enabled = m !== 'day' && bloomPass.strength >= 0.1;
  const label = m[0].toUpperCase() + m.slice(1);
  if ($('btn-time')) $('btn-time').textContent = label;
  toast(`Lighting: ${label} in Manhattan`, 2.0);
}

function selectWeapon(idx) {
  if (!combat) return;
  combat.setWeapon(idx);
  document.querySelectorAll('#weapon-bar .w-chip').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.w) === combat.weaponIdx);
  });
  const info = combat.getWeaponInfo();
  toast(`Weapon: ${info.name}`, 1.4);
}

const missionCallbacks = {
  onToast: (msg) => toast(msg, 3.0),
  onCheckpoint: () => { audio.play('checkpoint'); },
  onMissionComplete: (m) => {
    const rw = typeof m?.cash === 'number' ? m.cash : (typeof m?.reward === 'object' ? (m.reward?.cash ?? 0) : (m?.reward ?? 0));
    audio.play('mission_complete');
    // missions.js emits the completion toast immediately via onToast; only fallback-toast if missing title/cash summary
    if (!m || typeof m.cash !== 'number') {
      toast(`COMPLETE: ${m?.title || 'Mission'} (+$${rw})!`, 3.6);
    }
  },
  onExplosion: (u) => {
    hitstopTimer = 0.045;
    combat?.spawnBurst(u.x, 1.5, u.z, 0xff8c2a, 24, 14);
    audio.play('explosion');
  },
  onPlayerDamaged: (info) => {
    if (koInProgress || (elapsed - lastKOAt) < 1.5) return;
    const dmg = Math.max(1, Number(typeof info === 'number' ? info : (info?.damage ?? info?.amount ?? 1)) || 1);
    audio.play('damage');
    if (gameplay) {
      if (info && typeof info === 'object' && typeof info.hp === 'number') {
        gameplay.stats.health = Math.max(0, info.hp);
      } else {
        gameplay.stats.health = Math.max(0, gameplay.stats.health - dmg);
      }
      if (gameplay.stats.health <= 0) {
        handlePlayerKO();
        return;
      }
      toast(`NYPD bump! (-${dmg} HP)`, 1.6);
    }
  },
  onPlayerKO: () => {
    handlePlayerKO();
  },
  getActiveDronePos: (refPos) => {
    if (!combat?.drones?.length) return null;
    const rx = Number.isFinite(refPos?.x)
      ? refPos.x
      : ((inCar ? vehicles?.getPlayerCar()?.x : characters?.getPlayer()?.x) ?? 0);
    const rz = Number.isFinite(refPos?.z)
      ? refPos.z
      : ((inCar ? vehicles?.getPlayerCar()?.z : characters?.getPlayer()?.z) ?? 0);
    let best = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < combat.drones.length; i++) {
      const d = combat.drones[i];
      if (!d?.alive) continue;
      const dx = d.x - rx;
      const dz = d.z - rz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = d;
      }
    }
    return best ? { x: best.x, y: best.y, z: best.z } : null;
  },
};

function triggerNextMission() {
  const nm = missions?.startNextMission(missionCallbacks);
  if (nm) {
    // missions.js already displays the mission toast via missionCallbacks.onToast
    audio.play('mission_start');
  }
}

const combatCallbacks = {
  policeUnits: [],
  onDroneDestroyed: () => {
    hitstopTimer = 0.035;
    missions?.notifyDroneDestroyed(missionCallbacks);
  },
  onCrime: (kind) => {
    missions?.addHeat(kind === 'ko' ? 30 : 18, kind);
  },
  onPoliceHit: (unit, dmg) => {
    missions?.damagePoliceUnit(unit, dmg, missionCallbacks);
  },
  onPoliceDisabled: (unit) => {
    hitstopTimer = 0.045;
    combat?.spawnBurst(unit.x, 1.5, unit.z, 0xff8c2a, 26, 15);
  },
};

const gameplayCallbacks = {
  onCoin: (info) => {
    audio.play('coin');
    if (info.leveledUp) {
      audio.play('levelup');
      toast(`+$${info.amount} Coin! LEVEL UP! Good Guy LV ${info.level}!`, 3.0);
    } else {
      toast(`+$${info.amount} Free-City Coin! (+${info.xp} XP)`, 2.0);
    }
  },
  onWaypointReached: (wp) => {
    audio.play('ally');
    toast(`Arrived near ${wp.label}! Press [B] to interact.`, 2.6);
  },
};

function fireCurrentWeapon() {
  if (!combat || !vehicles || !characters || mode !== 'play') return;
  audio.unlock();
  const car = vehicles.getPlayerCar();
  const pl = characters.getPlayer();
  if (inCar) {
    _fireOrigin.set(car.x, (car.y || 0.3) + 1.55, car.z);
  } else {
    _fireOrigin.set(pl.x, (pl.y || 0.3) + 1.45, pl.z);
  }
  camera.getWorldDirection(_fireDir);
  _fireDir.normalize();
  combatCallbacks.policeUnits = missions?.getPoliceUnits() || [];
  combat.fire(_fireOrigin, _fireDir, inCar, combatCallbacks);
}

function enterPlay() {
  audio.unlock();
  audio.play('ally');
  mode = 'play';
  document.body.classList.remove('title-mode', 'loading-mode');
  if ($('title-overlay')) $('title-overlay').hidden = true;
  if ($('reticle')) $('reticle').hidden = false;
  toast('Free City Live! Click/[F] Shoot · [1-3] Weapons · [J] Mission · [G] Shades', 4.8);
}

function syncSignsButton() {
  const btn = $('btn-signs');
  if (!btn) return;
  btn.classList.toggle('active', showVenueLabels);
  btn.textContent = showVenueLabels ? 'Signs [L]' : 'Signs Off [L]';
}

function getVehicleCamScale(carState) {
  const len = carState?.dims?.length ?? carState?.spec?.targetLen ?? 4.6;
  const h = carState?.dims?.height ?? 1.45;
  const id = carState?.spec?.id || '';
  if (id === 'bus' || len > 7.5) {
    return { distMul: 1.85, heightAdd: 3.1, lookYAdd: 1.55 };
  }
  if (id === 'taxivan' || h > 1.85) {
    return { distMul: 1.24, heightAdd: 1.2, lookYAdd: 0.55 };
  }
  return { distMul: 1.0, heightAdd: 0, lookYAdd: 0 };
}

function cyclePlayerVehicle() {
  if (!vehicles) return;
  vehicles.cyclePlayerCar();
  const car = vehicles.getPlayerCar();
  if (car && world?.resolveCircle) {
    const id = car.spec?.id || '';
    const r = (id === 'bus' || (car.dims?.length ?? 0) > 7.0) ? 3.2 : (id === 'taxivan' ? 2.8 : 2.4);
    const res = world.resolveCircle(car.x, car.z, r);
    if (res && res.hit && Number.isFinite(res.x) && Number.isFinite(res.z)) {
      vehicles.teleportPlayerCar(res.x, res.z, car.yaw);
    }
  }
  toast(`Switched to ${car?.spec?.name || 'Vehicle'}`, 2.0);
}

function checkCarPedestrianHits(carState) {
  if (!inCar || mode !== 'play' || !carState || !characters || !combat) return;
  const speed = Number(carState.speed) || 0;
  const absSpeed = Math.abs(speed);
  if (absSpeed < 2.8) return; // < ~10 km/h: parked or creeping

  const halfL = carState.dims?.halfL ?? 2.3;
  const halfW = carState.dims?.halfW ?? 1.05;
  const dirSign = speed >= 0 ? 1 : -1;
  const fx = Math.sin(carState.yaw);
  const fz = Math.cos(carState.yaw);
  const rx = -fz;
  const rz = fx;
  const bumperReach = Math.max(0.8, halfL - 0.5);
  const hitHalfW = halfW + 0.55;
  const hitHalfL = halfL + 0.55;
  const maxR = hitHalfL + hitHalfW;
  const heavy = absSpeed >= 9.0; // ~32 km/h+ = instant lethal/heavy KO
  const baseDmg = heavy
    ? 120
    : Math.round(35 + ((absSpeed - 2.8) / (9.0 - 2.8)) * 30);

  const carHitHooks = {
    policeUnits: combatCallbacks.policeUnits,
    onCrime: () => {},
  };

  const groups = [
    { arr: characters.getNPCs?.() || [], isNamed: true },
    { arr: characters.getPedestrians?.() || [], isNamed: false },
  ];

  for (let g = 0; g < groups.length; g++) {
    const { arr, isNamed } = groups[g];
    for (let i = 0; i < arr.length; i++) {
      const ent = arr[i];
      if (!ent || ent.ko || ent.mesh?.visible === false) continue;

      const lastHit = _carHitCooldowns.get(ent);
      if (lastHit !== undefined && (elapsed - lastHit) < 0.75) continue;

      const dx = ent.x - carState.x;
      const dz = ent.z - carState.z;
      if (dx * dx + dz * dz > maxR * maxR) continue;

      const localFwd = dx * fx + dz * fz;
      const localLat = dx * rx + dz * rz;
      if (Math.abs(localFwd) > hitHalfL || Math.abs(localLat) > hitHalfW) continue;

      _carHitCooldowns.set(ent, elapsed);

      const sideSign = localLat >= 0 ? 1 : -1;
      let kx = fx * dirSign * 0.72 + rx * sideSign * 0.68;
      let kz = fz * dirSign * 0.72 + rz * sideSign * 0.68;
      const kLen = Math.hypot(kx, kz) || 1;
      kx /= kLen;
      kz /= kLen;

      const prevSt = combat._actorStates?.get?.(ent);
      const effectiveDmg = heavy ? Math.max(baseDmg, prevSt?.maxHp ?? 120) : baseDmg;

      const didHit = combat._applyDamageToActor?.(ent, isNamed, effectiveDmg, kx, kz, carHitHooks, true);
      if (!didHit) continue;

      const shakeAmt = heavy ? 0.45 : 0.24;
      if (typeof combat.addShake === 'function') combat.addShake(shakeAmt);
      else combat.shake = Math.min(1, (combat.shake || 0) + shakeAmt);

      const bx = carState.x + fx * dirSign * bumperReach;
      const bz = carState.z + fz * dirSign * bumperReach;
      combat.spawnBurst?.(ent.x, (ent.y || 0.3) + 1.0, ent.z, heavy ? 0xff4d6d : 0xffb347, heavy ? 14 : 8, heavy ? 11 : 7);
      combat.spawnBurst?.(bx, (carState.y || 0.3) + 0.7, bz, 0xffe066, 5, 6);
      audio.play(heavy || ent.ko ? 'ko' : 'hit');
      if (ent.ko) {
        toast(isNamed ? `Knocked out ${ent.name || 'NPC'}!` : 'Ran over pedestrian!', 2.2);
      } else if (isNamed) {
        characters.setNPCBubble?.(ent.id, 'Whoa! Watch where you drive!', 'anxious');
      }
      missions?.addHeat?.(14, 'hit_and_run');
    }
  }
}

function toggleGlasses() {
  if (!gameplay) return;
  audio.unlock();
  const on = gameplay.toggleGlassesMode();
  audio.play('glasses');
  if ($('glasses-overlay')) $('glasses-overlay').hidden = !on;
  $('btn-shades')?.classList.toggle('active', on);
  toast(on ? 'Free-City Shades ON — AR coins & venue scan boosted!' : 'Free-City Shades OFF', 2.2);
}

async function renderEconomyChart() {
  const cv = $('econ-chart');
  const leg = $('econ-legend');
  if (!cv || !leg) return;
  const ctx = cv.getContext('2d');
  const w = cv.width;
  const h = cv.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(10, 18, 34, 0.9)';
  ctx.fillRect(0, 0, w, h);
  try {
    const r = await fetch('/economy-history', { cache: 'no-store' });
    if (!r.ok) throw new Error('offline');
    const data = await r.json();
    const hist = data?.history || [];
    if (hist.length < 2) {
      leg.textContent = 'Warming up economy data…';
      return;
    }
    const padL = 8;
    const padR = 8;
    const padT = 13;
    const padB = 13;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Subtle horizontal gridlines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
      const gy = Math.round(padT + plotH * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(w - padR, gy);
      ctx.stroke();
    }

    const computeRange = (vals) => {
      const rawMin = Math.min(...vals);
      const rawMax = Math.max(...vals);
      if (Math.abs(rawMax - rawMin) < 1e-6) {
        const pad = Math.max(1, Math.abs(rawMax) * 0.12);
        return { min: rawMin - pad, max: rawMax + pad, rawMin, rawMax };
      }
      const span = rawMax - rawMin;
      return {
        min: rawMin - span * 0.12,
        max: rawMax + span * 0.12,
        rawMin,
        rawMax,
      };
    };

    const drawSeries = (vals, color, range) => {
      const span = Math.max(1e-6, range.max - range.min);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      vals.forEach((v, i) => {
        const x = padL + (i / Math.max(1, vals.length - 1)) * plotW;
        const norm = Math.max(0, Math.min(1, (v - range.min) / span));
        const y = padT + plotH * (1 - norm);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };

    const moneyVals = hist.map((p) => p.avgMoney || 0);
    const stockVals = hist.map((p) => p.foodStock || 0);
    const allyVals = hist.map((p) => p.totalAllies || 0);
    const moneyRange = computeRange(moneyVals);
    const stockRange = computeRange(stockVals);
    const allyRange = computeRange(allyVals);
    drawSeries(moneyVals, '#4ade80', moneyRange);
    drawSeries(stockVals, '#fbbf24', stockRange);
    drawSeries(allyVals, '#38bdf8', allyRange);

    // Compact per-series min/max range labels
    ctx.font = '9px system-ui, sans-serif';
    const drawEdgeLabels = (items, y, baseline) => {
      ctx.textBaseline = baseline;
      let lx = padL;
      for (const it of items) {
        ctx.fillStyle = it.c;
        ctx.fillText(it.t, lx, y);
        lx += ctx.measureText(it.t).width + 8;
      }
    };
    drawEdgeLabels([
      { t: `MAX $${Math.round(moneyRange.rawMax)}`, c: '#4ade80' },
      { t: `${Math.round(stockRange.rawMax)}`, c: '#fbbf24' },
      { t: `${Math.round(allyRange.rawMax)}`, c: '#38bdf8' },
    ], 2, 'top');
    drawEdgeLabels([
      { t: `MIN $${Math.round(moneyRange.rawMin)}`, c: '#4ade80' },
      { t: `${Math.round(stockRange.rawMin)}`, c: '#fbbf24' },
      { t: `${Math.round(allyRange.rawMin)}`, c: '#38bdf8' },
    ], h - 2, 'bottom');

    const last = hist[hist.length - 1];
    leg.innerHTML = `<span style="color:#4ade80">● Avg Cash $${last.avgMoney}</span><span style="color:#fbbf24">● Food Stock ${last.foodStock}</span><span style="color:#38bdf8">● Allies ${last.totalAllies}</span><span style="color:#f472b6">Trades ${last.totalTrades} · Loss ${Number(last.loss || 0).toFixed(0)}</span>`;
  } catch {
    leg.textContent = 'DQN economy offline (start agent_world.py)';
  }
}

function renderPlacesList() {
  const list = $('places-list');
  if (!list || !gameplay || !vehicles || !characters) return;
  const car = vehicles.getPlayerCar();
  const pl = characters.getPlayer();
  const fx = inCar ? car.x : pl.x;
  const fz = inCar ? car.z : pl.z;
  const rows = gameplay.getVenueDirectory(fx, fz, activeDirCat, 18);
  list.replaceChildren(...rows.map((v) => {
    const row = document.createElement('div');
    row.className = 'place-row';
    const b = document.createElement('span');
    b.className = 'p-badge';
    b.style.background = v.color || '#3b82f6';
    b.textContent = v.badge || String(v.type).toUpperCase();
    const nm = document.createElement('span');
    nm.className = 'p-name';
    nm.textContent = v.name;
    const dist = document.createElement('span');
    dist.className = 'p-dist';
    dist.textContent = `${Math.round(v.dist)}m`;
    const btnPin = document.createElement('button');
    btnPin.className = 'mini-chip';
    btnPin.textContent = 'Pin';
    btnPin.addEventListener('click', () => {
      gameplay.setWaypoint(v.x, v.z, v.name, v.color || '#40d9ff');
      audio.play('glasses');
      closePlaces();
      toast(`Waypoint set: ${v.name}`, 2.6);
    });
    const btnGo = document.createElement('button');
    btnGo.className = 'mini-chip';
    btnGo.textContent = 'Go';
    btnGo.addEventListener('click', () => {
      const prevCar = vehicles.getPlayerCar();
      const prevPl = characters.getPlayer();
      const oldX = (inCar ? prevCar?.x : prevPl?.x) ?? prevCar?.x ?? 0;
      const oldZ = (inCar ? prevCar?.z : prevPl?.z) ?? prevCar?.z ?? 0;
      // Land 16m outside the awning/signboard facing it so the chase camera sits further back in open space
      const svx = v.sidewalkX ?? v.x;
      const svz = v.sidewalkZ ?? v.z;
      let target = { x: svx, z: svz + 16, yaw: Math.PI };
      for (const [dx, dz] of [[0, 16], [0, -16], [16, 0], [-16, 0], [12, 12], [-12, 12], [12, -12], [-12, -12]]) {
        const test = world.resolveCircle(svx + dx, svz + dz, 3.0);
        if (!test.hit && Math.hypot(test.x - svx, test.z - svz) >= 11) {
          target = { x: test.x, z: test.z, yaw: Math.atan2(svx - test.x, svz - test.z) };
          break;
        }
      }
      const distMoved = Math.hypot(target.x - oldX, target.z - oldZ);
      camYawOffset = 0;
      camWallLift = 0;
      onFootCamYaw = target.yaw;
      vehicles.teleportPlayerCar(target.x, target.z, target.yaw);
      characters.placePlayer(target.x + 2.6, target.z, target.yaw);
      gameplay.clearWaypoint();
      audio.play('teleport');
      closePlaces();
      toast(`Arrived at ${v.name} — press [B] to interact!`, 2.8);
      missions?.onTeleport?.(distMoved, { x: target.x, z: target.z }, missionCallbacks);
    });
    row.append(b, nm, dist, btnPin, btnGo);
    return row;
  }));
}

function openPlaces() {
  audio.unlock();
  mode = 'places';
  keys.clear();
  if ($('places-modal')) $('places-modal').hidden = false;
  if ($('places-sub')) $('places-sub').textContent = `${world?.venues?.length || 0} real NYC venues · Free City`;
  renderPlacesList();
  void renderEconomyChart();
}

function closePlaces() {
  if ($('places-modal')) $('places-modal').hidden = true;
  if (mode === 'places') mode = 'play';
}

function openChat(npc) {
  if (!npc) return;
  activeChatNpc = npc;
  mode = 'chat';
  keys.clear();
  const st = qwen.getState(npc);
  $('chat-name').textContent = npc.name;
  $('chat-name').style.color = npc.color;
  $('chat-mood').textContent = st.mood;
  $('chat-thought').textContent = st.thought ? `“${st.thought}”` : '';
  const log = $('chat-log');
  log.replaceChildren(...st.history.map((m) => {
    const d = document.createElement('div');
    d.className = `chat-msg ${m.role === 'user' ? 'user' : 'npc'}`;
    d.textContent = m.content;
    return d;
  }));
  $('chat-modal').hidden = false;
  setTimeout(() => $('chat-input')?.focus(), 40);
}

function closeChat() {
  activeChatNpc = null;
  $('chat-modal').hidden = true;
  $('chat-input')?.blur();
  if (mode === 'chat') mode = 'play';
}

function drawMinimap(px, pz, pyaw) {
  const mc = ui.minimapCanvas;
  const ctx = ui.minimapCtx;
  if (!mc || !ctx || !minimapImg || !world) return;
  const w = mc.width;
  const h = mc.height;
  const b = world.manifest.bounds;
  ctx.fillStyle = '#09162a';
  ctx.fillRect(0, 0, w, h);

  // Crop ~1200m × 1200m around player onto minimap!
  const iw = minimapImg.naturalWidth || 1024;
  const ih = minimapImg.naturalHeight || 1024;
  const spanX = b.maxX - b.minX;
  const spanZ = b.maxZ - b.minZ;
  const viewM = camMode === 2 ? 2600 : 1200;
  const sx = ((px - viewM * 0.5 - b.minX) / spanX) * iw;
  const sy = ((pz - viewM * 0.5 - b.minZ) / spanZ) * ih;
  const sw = (viewM / spanX) * iw;
  const sh = (viewM / spanZ) * ih;
  ctx.drawImage(minimapImg, sx, sy, sw, sh, 0, 0, w, h);

  const worldToMM = (wx, wz) => [
    ((wx - (px - viewM * 0.5)) / viewM) * w,
    ((wz - (pz - viewM * 0.5)) / viewM) * h,
  ];

  // Draw AI NPC dots
  if (characters) {
    for (const n of characters.getNPCs()) {
      const [mx, my] = worldToMM(n.x, n.z);
      if (mx < 0 || mx > w || my < 0 || my > h) continue;
      ctx.fillStyle = n.color || '#ff5ca8';
      ctx.beginPath();
      ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // Draw pursuing NYPD Interceptor dots (flashing red/blue!)
  if (missions) {
    const policeFlash = Math.floor(elapsed * 8) % 2 === 0 ? '#ef4444' : '#3b82f6';
    for (const u of missions.getPoliceUnits()) {
      if (!u.alive) continue;
      const [mx, my] = worldToMM(u.x, u.z);
      if (mx < 0 || mx > w || my < 0 || my > h) continue;
      ctx.fillStyle = policeFlash;
      ctx.beginPath();
      ctx.arc(mx, my, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // Player directional chevron
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.rotate(-pyaw + Math.PI);
  ctx.fillStyle = '#5ef2df';
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(5, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function updateHUD(dt, carState, pState) {
  if (mode === 'title') return;
  hudAccum += dt;
  if (hudAccum < 0.08) return;
  hudAccum = 0;

  const fx = inCar ? carState.x : pState.x;
  const fz = inCar ? carState.z : pState.z;
  const fyaw = inCar ? carState.yaw : pState.yaw;

  const dist = getDistrictAt(fx, fz);
  const ll = worldToLatLon(fx, fz);
  if (ui.borough) ui.borough.textContent = dist.borough;
  if (ui.landmark) ui.landmark.textContent = dist.name;
  if (ui.coords) ui.coords.textContent = `${ll.lat.toFixed(4)}° N, ${Math.abs(ll.lon).toFixed(4)}° W`;
  if (ui.minimapLabel) ui.minimapLabel.textContent = dist.name.toUpperCase();

  if (ui.speed) ui.speed.textContent = inCar ? Math.round(Math.abs(carState.speed || 0) * 3.6) : Math.round((pState.speed || 0) * 3.6);
  if (ui.unit) ui.unit.textContent = 'KM/H';
  if (ui.car) ui.car.textContent = inCar ? (carState.spec?.name || 'CAR') : 'ON FOOT';
  if (ui.nitro) ui.nitro.style.width = `${Math.round(carState.nitro ?? 100)}%`;
  if (ui.fps) ui.fps.textContent = currentFps ? `${currentFps}` : '—';
  if (ui.ai) ui.ai.textContent = qwen.model;
  if (missions) {
    const wl = missions.wantedLevel || 0;
    if (ui.stars) {
      ui.stars.textContent = '★'.repeat(wl) + '☆'.repeat(Math.max(0, 3 - wl));
      ui.stars.classList.toggle('hot', wl > 0);
    }
    document.body.classList.toggle('wanted-pulse', wl > 0);
    audio.setSirenActive(wl > 0 && mode === 'play');
    const am = missions.getActiveMission();
    if (am) {
      if (ui.mTitle) ui.mTitle.textContent = am.title;
      if (ui.mObj) ui.mObj.textContent = am.objective;
      const rw = typeof am.reward === 'object' ? (am.reward?.cash ?? 0) : (am.reward ?? 0);
      if (ui.mReward) ui.mReward.textContent = `+$${rw}`;
      if (ui.mTime) ui.mTime.textContent = am.timeLeft > 0 ? `${Math.ceil(am.timeLeft)}s LEFT` : 'NO LIMIT';
    }
  }
  if (combat) {
    const cs = combat.getStats();
    if (ui.mDrones) ui.mDrones.textContent = `DRONES: ${cs.activeDrones} · KO: ${cs.kos}`;
    if (ui.comboBadge) {
      if (cs.combo >= 2) {
        ui.comboBadge.textContent = `COMBO x${cs.combo}!`;
        ui.comboBadge.hidden = false;
      } else {
        ui.comboBadge.hidden = true;
      }
    }
  }
  if (gameplay) {
    const st = gameplay.stats;
    if (ui.cash) ui.cash.textContent = `$${Math.round(st.cash).toLocaleString()}`;
    if (ui.vLvl) ui.vLvl.textContent = `LV ${st.level} (${st.xp}/${st.nextLevelXp})`;
    if (ui.vFood) ui.vFood.textContent = `F ${st.food.toFixed(0)}/${st.maxFood}`;
    if (ui.vNrg) ui.vNrg.textContent = `E ${Math.round(st.energy)}%`;
    if (ui.vHp) ui.vHp.textContent = `HP ${st.health.toFixed(0)}`;
  }

  // Update Free-Guy Citizen Inspector (Live DQN)
  if (characters) {
    const sum = characters.getDqnSummary();
    if (ui.dqnEco) {
      ui.dqnEco.textContent = sum
        ? `DQN · ${sum.alive}/${sum.totalAgents} · T:${sum.totalTrades} · A:${sum.totalAllies}`
        : 'DQN Offline (run .cmd)';
    }
    if (ui.dqnDay) {
      ui.dqnDay.textContent = sum ? `DAY ${sum.day} · STK ${sum.foodStock}` : 'SIM';
    }
    const nearCit = characters.getNearestCitizen(fx, fz, 55) || characters.getNPCs()[0];
    if (nearCit) {
      inspectedCitizenId = nearCit.dqn?.id || nearCit.id || null;
      const d = nearCit.dqn;
      if (ui.dqnName) ui.dqnName.textContent = d?.name || nearCit.name || 'Citizen';
      if (ui.dqnJob) ui.dqnJob.textContent = d?.job || nearCit.role || 'Resident';
      if (ui.dqnAction) ui.dqnAction.textContent = d?.actionLabel || (nearCit.mood || 'IDLE').toUpperCase();
      if (ui.dqnDest) ui.dqnDest.textContent = d?.statusText || 'Strolling Manhattan';
      const money = d?.money ?? 25;
      const food = d?.food ?? 5;
      const energy = d?.energy ?? 75;
      const health = d?.health ?? 9;
      if (ui.dMoney) ui.dMoney.style.width = `${Math.min(100, (money / 80) * 100)}%`;
      if (ui.dFood) ui.dFood.style.width = `${Math.min(100, (food / 12) * 100)}%`;
      if (ui.dEnergy) ui.dEnergy.style.width = `${Math.min(100, energy)}%`;
      if (ui.dHealth) ui.dHealth.style.width = `${Math.min(100, (health / 10) * 100)}%`;
      if (ui.dvMoney) ui.dvMoney.textContent = `$${Math.round(money)}`;
      if (ui.dvFood) ui.dvFood.textContent = `${food.toFixed(0)}`;
      if (ui.dvEnergy) ui.dvEnergy.textContent = `${Math.round(energy)}%`;
      if (ui.dvHealth) ui.dvHealth.textContent = `${health.toFixed(0)}`;
      const qv = d?.qValues || { rest: 0, work: 0, buy_food: 0, ally: 0 };
      const qMin = Math.min(qv.rest, qv.work, qv.buy_food, qv.ally);
      const qMax = Math.max(qv.rest, qv.work, qv.buy_food, qv.ally);
      const qSpan = Math.max(1, qMax - qMin);
      for (const act of ['rest', 'work', 'buy_food', 'ally']) {
        const bar = ui.qBars[act];
        const col = ui.qCols[act];
        if (bar) bar.style.height = `${Math.max(12, Math.round(((qv[act] - qMin) / qSpan) * 100))}%`;
        if (col) col.classList.toggle('win', d?.action === act);
      }
      const allyNames = Array.isArray(d?.allies) ? [...d.allies] : [];
      if (d?.playerAlly && !allyNames.includes('You')) allyNames.unshift('You');
      const al = allyNames.length ? allyNames.join(', ') : 'none yet';
      if (ui.dqnAllies) ui.dqnAllies.textContent = `Allies: ${al}`;
    }
  }

  // Contextual prompt
  const promptEl = ui.prompt;
  if (promptEl) {
    if (mode === 'play' && characters) {
      const nearNpc = characters.getNearestNPC(fx, fz, 18);
      const nearVenue = gameplay?.getNearbyVenuePrompt(fx, fz, 26);
      const hints = [];
      if (nearVenue) hints.push(`<kbd>${nearVenue.key}</kbd> ${nearVenue.label}${nearVenue.cost > 0 ? ` ($${nearVenue.cost})` : ''}`);
      if (nearNpc) hints.push(`<kbd>T</kbd> Talk to ${nearNpc.name}`);
      if (!inCar) {
        const dCar = Math.hypot(carState.x - pState.x, carState.z - pState.z);
        if (dCar < 8.5) hints.push(`<kbd>E</kbd> Enter ${carState.spec?.name || 'Car'}`);
      } else if ((Math.abs(carState.speed || 0)) < 12) {
        hints.push('<kbd>E</kbd> Step Out');
      }
      if (hints.length) {
        promptEl.innerHTML = hints.join(' &nbsp;·&nbsp; ');
        promptEl.hidden = false;
      } else {
        promptEl.hidden = true;
      }
    } else {
      promptEl.hidden = true;
    }
  }

  if (toastUntil && performance.now() > toastUntil) {
    ui.toast?.classList.remove('show');
    toastUntil = 0;
  }
  drawMinimap(fx, fz, fyaw);
  renderChatter();
}

function updateCamera(dt, carState, pState) {
  if (mode === 'title') {
    // Sweeping dusk helicopter flyover orbiting Times Square & Midtown!
    const a = elapsed * 0.14;
    const rad = 185;
    camera.position.set(Math.cos(a) * rad, 118 + Math.sin(elapsed * 0.35) * 18, Math.sin(a) * rad);
    camera.lookAt(0, 48, 0);
    currentCamYaw = Math.atan2(-camera.position.x, -camera.position.z);
    return;
  }

  const targetObj = inCar ? carState : pState;
  if (mode === 'chat' && activeChatNpc) {
    const dirX = Math.sin(activeChatNpc.yaw || 0);
    const dirZ = Math.cos(activeChatNpc.yaw || 0);
    _wantPos.set(activeChatNpc.x + dirX * 4.2 + dirZ * 1.1, 2.25, activeChatNpc.z + dirZ * 4.2 - dirX * 1.1);
    _wantLook.set(activeChatNpc.x, 1.55, activeChatNpc.z);
    currentCamPos.lerp(_wantPos, Math.min(1, dt * 5));
    currentLookAt.lerp(_wantLook, Math.min(1, dt * 5));
    camera.position.copy(currentCamPos);
    camera.lookAt(currentLookAt);
    return;
  }

  const vcs = inCar ? getVehicleCamScale(carState) : { distMul: 1, heightAdd: 0, lookYAdd: 0 };
  let dist = (inCar ? 9.5 * vcs.distMul : 5.2) * camZoom;
  let height = (inCar ? 3.3 + vcs.heightAdd : 2.1) + camPitch * 6.5;
  let lookY = inCar ? 2.65 + vcs.lookYAdd : 2.05;
  if (camMode === 1) {
    dist = (inCar ? 16.5 * vcs.distMul : 9.0) * camZoom;
    height = (inCar ? 7.2 + vcs.heightAdd * 1.15 : 4.6) + camPitch * 8.0;
  } else if (camMode === 2) {
    dist = 148 * camZoom;
    height = 215 * camZoom;
    lookY = 18;
  }

  const speed = inCar ? Math.abs(carState.speed || 0) : 0;
  if (camMode !== 2) {
    dist += Math.min(4.2, speed * 0.055);
    const wantFov = (inCar && (keys.has('ShiftLeft') || keys.has('ShiftRight')) && (keys.has('KeyW') || keys.has('ArrowUp'))) ? 68 : 58;
    if (Math.abs(wantFov - camera.fov) > 0.02) {
      camera.fov += (wantFov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
    }
  }

  // Smoothly auto-recenter mouse-orbit offset behind the car when driving without dragging
  if (inCar && !dragging && elapsed - lastCamDragAt > 1.15 && speed > 1.5 && Math.abs(camYawOffset) > 0.002) {
    camYawOffset *= Math.exp(-3.2 * dt);
    if (Math.abs(camYawOffset) < 0.003) camYawOffset = 0;
  }

  const baseForCam = inCar ? carState.yaw : onFootCamYaw;
  const steerLead = inCar ? -(carState.steerInput || 0) * Math.min(0.18, speed * 0.01) : 0;
  const yawForCam = baseForCam + camYawOffset + steerLead;
  const cx = targetObj.x - Math.sin(yawForCam) * dist;
  const cz = targetObj.z - Math.cos(yawForCam) * dist;
  const cy = height;

  // Ray-step camera against Manhattan buildings so it NEVER clips inside a wall or snaps steep overhead!
  let safeX = cx;
  let safeZ = cz;
  let safeY = Math.max(1.4, cy);
  let desiredLift = 0;
  if (camMode !== 2 && world?.resolveCircle) {
    const steps = 12;
    const camRad = inCar ? 1.4 : 1.0;
    const minDist = inCar ? 3.8 : 2.2;
    const minPrev = Math.min(1, minDist / Math.max(0.01, dist));
    const maxLift = inCar ? 1.1 + vcs.heightAdd * 0.35 : 0.6;
    const maxSafeY = inCar ? Math.max(cy, 4.8 + vcs.heightAdd) : Math.max(cy, 3.1);

    let hitWall = false;
    let hitPrev = 1.0;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = targetObj.x + (cx - targetObj.x) * t;
      const sz = targetObj.z + (cz - targetObj.z) * t;
      const hit = world.resolveCircle(sx, sz, camRad);
      if (hit.hit) {
        hitWall = true;
        hitPrev = Math.max(minPrev, (s - 1) / steps);
        break;
      }
    }
    if (hitWall) {
      safeX = targetObj.x + (cx - targetObj.x) * hitPrev;
      safeZ = targetObj.z + (cz - targetObj.z) * hitPrev;
      // Slide along the wall normal if minimum pullback still touches a building footprint
      const clampedHit = world.resolveCircle(safeX, safeZ, camRad * 0.7);
      if (clampedHit.hit) {
        safeX = clampedHit.x;
        safeZ = clampedHit.z;
      }
      desiredLift = (1 - hitPrev) * maxLift;
      safeY = Math.min(maxSafeY, safeY + desiredLift);
    }

    const liftRate = desiredLift > camWallLift ? 6.0 : 3.2;
    camWallLift += (desiredLift - camWallLift) * Math.min(1, dt * liftRate);
    safeY = Math.min(maxSafeY, Math.max(1.4, cy) + camWallLift);

    // Clamp height relative to actual horizontal pullback so camera never plunges straight down
    const horizDist = Math.hypot(safeX - targetObj.x, safeZ - targetObj.z);
    const maxHeightForDist = lookY + Math.max(1.05, horizDist * (inCar ? 0.62 : 0.48));
    safeY = Math.max(1.35, Math.min(safeY, maxHeightForDist));
  } else {
    camWallLift = 0;
  }
  _wantPos.set(safeX, safeY, safeZ);
  const lookAheadX = inCar
    ? Math.sin(carState.yaw) * (4.2 + Math.min(3.0, speed * 0.08))
    : Math.sin(yawForCam) * 1.2;
  const lookAheadZ = inCar
    ? Math.cos(carState.yaw) * (4.2 + Math.min(3.0, speed * 0.08))
    : Math.cos(yawForCam) * 1.2;
  _wantLook.set(
    targetObj.x + lookAheadX,
    lookY,
    targetObj.z + lookAheadZ,
  );

  const k = Math.min(1, dt * (camMode === 2 ? 4.0 : (inCar ? 9.5 : 10.5)));
  currentCamPos.lerp(_wantPos, k);
  currentLookAt.lerp(_wantLook, k);
  const shake = combat ? combat.consumeShake() : 0;
  if (shake > 0.005) {
    camera.position.set(
      currentCamPos.x + (Math.random() - 0.5) * shake * 0.48,
      currentCamPos.y + (Math.random() - 0.5) * shake * 0.36,
      currentCamPos.z + (Math.random() - 0.5) * shake * 0.48,
    );
  } else {
    camera.position.copy(currentCamPos);
  }
  camera.lookAt(currentLookAt);
  if (ui.hitmarker && combat) {
    ui.hitmarker.style.opacity = String(combat.getHitmarker());
  }
  // Keep currentCamYaw strictly matched to unshaken camera -> target forward vector!
  currentCamYaw = Math.atan2(targetObj.x - currentCamPos.x, targetObj.z - currentCamPos.z);
}

async function runGossipTick(carState, pState) {
  if (!characters || elapsed < nextGossipAt || mode !== 'play') return;
  nextGossipAt = elapsed + 22;
  const npcs = characters.getNPCs();
  if (!npcs.length) return;
  const pick = npcs[Math.floor(Math.random() * npcs.length)];
  const fx = inCar ? carState.x : pState.x;
  const fz = inCar ? carState.z : pState.z;
  const dist = getDistrictAt(fx, fz);
  const res = await qwen.think(pick, `${dist.name}, Manhattan (${TIME_MODES[timeIdx]})`, pick.dqn || null);
  if (res && res.say) {
    addChatter(pick, res.say, res.thought);
    characters.setNPCBubble(pick.id, res.say, res.mood);
  }
}

// --- Wire Events ---
window.addEventListener('resize', () => {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  camera.aspect = viewW / viewH;
  camera.updateProjectionMatrix();
  renderer.setSize(viewW, viewH);
  composer.setSize(viewW, viewH);
  bloomPass.setSize(Math.max(1, viewW >> 1), Math.max(1, viewH >> 1));
});

window.addEventListener('keydown', (e) => {
  audio.unlock();
  if (mode === 'chat') {
    if (e.code === 'Escape') closeChat();
    return;
  }
  if (document.activeElement?.id === 'chat-input') {
    if (e.code === 'Escape') closeChat();
    return;
  }
  if (mode === 'places') {
    if (e.code === 'Escape' || e.code === 'KeyM') closePlaces();
    return;
  }
  keys.add(e.code);
  if ((e.code === 'Space' || e.code.startsWith('Arrow')) && mode === 'play') e.preventDefault();
  if (mode !== 'play') return;
  // Holding a key acts once. Only the weapon keeps firing while held.
  if (e.repeat && e.code !== 'KeyF') return;

  if (e.code === 'KeyE') {
    const car = vehicles.getPlayerCar();
    const pl = characters.getPlayer();
    if (inCar) {
      inCar = false;
      onFootCamYaw = car.yaw;
      camYawOffset = 0;
      const sx = car.x - Math.cos(car.yaw) * 2.4;
      const sz = car.z + Math.sin(car.yaw) * 2.4;
      const res = world.resolveCircle(sx, sz, 0.5);
      characters.placePlayer(res.x, res.z, car.yaw);
      toast('Stepped out onto Manhattan streets [E to re-enter]', 2.2);
    } else if (Math.hypot(car.x - pl.x, car.z - pl.z) < 9.0) {
      inCar = true;
      camYawOffset = 0;
      toast(`Back inside ${car.spec?.name || 'car'}`, 1.8);
    } else {
      toast('Too far from your car — walk closer [E]', 2.0);
    }
  } else if (e.code === 'KeyC') {
    cyclePlayerVehicle();
  } else if (e.code === 'KeyV') {
    camMode = (camMode + 1) % 3;
    camYawOffset = 0;
    toast(['Chase Camera', 'Wide Chase', 'Manhattan Helicopter'][camMode], 1.8);
  } else if (e.code === 'KeyN') {
    cycleTimeOfDay();
  } else if (e.code === 'KeyL') {
    showVenueLabels = !showVenueLabels;
    syncSignsButton();
    toast(`Neighborhood signs: ${showVenueLabels ? 'ON' : 'OFF'}`, 1.8);
  } else if (e.code === 'KeyG') {
    toggleGlasses();
  } else if (e.code === 'KeyM') {
    openPlaces();
  } else if (e.code === 'KeyU') {
    const muted = audio.toggleMute();
    if ($('btn-audio')) $('btn-audio').textContent = muted ? 'Muted [U]' : 'Audio [U]';
    toast(muted ? 'City audio muted' : 'City audio ON', 1.6);
  } else if (e.code === 'KeyB') {
    void (async () => {
      if (!gameplay) return;
      const car = vehicles.getPlayerCar();
      const pl = characters.getPlayer();
      const fx = inCar ? car.x : pl.x;
      const fz = inCar ? car.z : pl.z;
      if (missions?.tryInteract({ x: fx, z: fz }, missionCallbacks)) {
        return;
      }
      const res = await gameplay.interactWithVenue(fx, fz);
      if (res?.toast) toast(res.toast, 2.8);
      if (res?.soundType) audio.play(res.soundType);
      if (res?.leveledUp) {
        audio.play('levelup');
        toast(`LEVEL UP! Good Guy LV ${res.level}!`, 3.2);
      }
      if (res?.subwayHub) {
        teleportTo(res.subwayHub);
        audio.play('subway');
      }
      void characters?.pollDqnWorld();
    })();
  } else if (e.code === 'KeyF') {
    fireCurrentWeapon();
  } else if (e.code === 'Digit1') {
    selectWeapon(0);
  } else if (e.code === 'Digit2') {
    selectWeapon(1);
  } else if (e.code === 'Digit3') {
    selectWeapon(2);
  } else if (e.code === 'KeyJ') {
    triggerNextMission();
  } else if (e.code === 'KeyH') {
    audio.unlock();
    audio.play('horn');
    toast('HONK!', 0.9);
    const car = vehicles?.getPlayerCar();
    const pl = characters?.getPlayer();
    const fx = inCar ? car?.x : pl?.x;
    const fz = inCar ? car?.z : pl?.z;
    if (Number.isFinite(fx) && Number.isFinite(fz)) {
      characters?.scatterNear?.(fx, fz, 16);
    }
  } else if (e.code === 'KeyT') {
    const car = vehicles.getPlayerCar();
    const pl = characters.getPlayer();
    const fx = inCar ? car.x : pl.x;
    const fz = inCar ? car.z : pl.z;
    const near = characters.getNearestNPC(fx, fz, 26);
    if (near) openChat(near);
    else toast('Move closer to Juno, Silk, Mira, or Guy to talk [T]', 2.2);
  }
});

window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) keys.clear();
});

canvas.addEventListener('mousedown', (e) => {
  if (mode !== 'play') return;
  audio.unlock();
  dragging = true;
  downX = e.clientX;
  downY = e.clientY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});
window.addEventListener('mouseup', (e) => {
  if (dragging && mode === 'play' && Math.hypot(e.clientX - downX, e.clientY - downY) < 6 && e.target === canvas) {
    fireCurrentWeapon();
  }
  dragging = false;
});
window.addEventListener('mousemove', (e) => {
  if (!dragging || mode !== 'play') return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  camYawOffset -= dx * 0.0055;
  lastCamDragAt = elapsed;
  camPitch = Math.max(-0.06, Math.min(0.62, camPitch + dy * 0.0035));
});
canvas.addEventListener('wheel', (e) => {
  if (mode !== 'play') return;
  camZoom = Math.max(0.6, Math.min(2.4, camZoom + e.deltaY * 0.0008));
}, { passive: true });

// UI Buttons
$('btn-play')?.addEventListener('click', enterPlay);
$('btn-tp-ts')?.addEventListener('click', () => teleportTo('timesSquare'));
$('btn-tp-wtc')?.addEventListener('click', () => teleportTo('wallStreet'));
$('btn-tp-cp')?.addEventListener('click', () => teleportTo('centralPark'));
$('btn-tp-bb')?.addEventListener('click', () => teleportTo('brooklynBridge'));
$('btn-tp-hud')?.addEventListener('click', () => teleportTo('hudsonPier'));
$('btn-time')?.addEventListener('click', cycleTimeOfDay);
$('btn-signs')?.addEventListener('click', () => {
  showVenueLabels = !showVenueLabels;
  syncSignsButton();
  toast(`Neighborhood signs: ${showVenueLabels ? 'ON' : 'OFF'}`, 1.8);
});
$('btn-shades')?.addEventListener('click', toggleGlasses);
$('btn-places')?.addEventListener('click', () => (mode === 'places' ? closePlaces() : openPlaces()));
$('btn-places-close')?.addEventListener('click', closePlaces);
$('places-modal')?.addEventListener('click', (e) => {
  if (e.target === $('places-modal')) closePlaces();
});
$('btn-audio')?.addEventListener('click', () => {
  audio.unlock();
  const muted = audio.toggleMute();
  if ($('btn-audio')) $('btn-audio').textContent = muted ? 'Muted [U]' : 'Audio [U]';
  toast(muted ? 'City audio muted' : 'City audio ON', 1.6);
});
document.querySelectorAll('#cat-row .chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#cat-row .chip').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeDirCat = btn.dataset.cat || 'all';
    renderPlacesList();
  });
});
$('btn-mission')?.addEventListener('click', triggerNextMission);
document.querySelectorAll('#weapon-bar .w-chip').forEach((btn) => {
  btn.addEventListener('click', () => selectWeapon(Number(btn.dataset.w) || 0));
});
$('btn-car')?.addEventListener('click', cyclePlayerVehicle);
$('btn-cam')?.addEventListener('click', () => {
  camMode = (camMode + 1) % 3;
  camYawOffset = 0;
  toast(['Chase Camera', 'Wide Chase', 'Manhattan Helicopter'][camMode], 1.8);
});
$('btn-chat-close')?.addEventListener('click', closeChat);
$('chat-modal')?.addEventListener('click', (e) => {
  if (e.target === $('chat-modal')) closeChat();
});

async function sendCitizenAction(action, cost = 0) {
  audio.unlock();
  if (!inspectedCitizenId) return;
  if (cost > 0 && (gameplay?.stats.cash ?? 0) < cost) {
    toast('Not enough cash!', 2.0);
    return;
  }
  try {
    const r = await fetch('/world-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, agentId: inspectedCitizenId, amount: cost || 10 }),
    });
    const j = await r.json();
    if (j && j.ok) {
      if (cost > 0) gameplay?.spendCash(cost);
      const deed = !j.alreadyAlly
        ? gameplay?.recordGoodDeed(action === 'befriend' ? 15 : 10, action === 'befriend' ? 22 : 16)
        : null;
      audio.play(action === 'tip' ? 'tip' : action === 'feed' ? 'buy' : (j.alreadyAlly ? 'chime' : 'ally'));
      if (j.agent) characters?.updateCitizenFromAction(j.agent);
      const msg = j.message || (j.alreadyAlly ? 'Already allies!' : 'Action applied!');
      toast(deed?.leveledUp ? `${msg} LEVEL UP! LV ${deed.level}!` : msg, 2.6);
      if (deed?.leveledUp) audio.play('levelup');
      void characters?.pollDqnWorld();
    } else {
      toast('DQN world offline — start agent_world.py', 2.4);
    }
  } catch {
    toast('DQN world offline — start agent_world.py', 2.4);
  }
}
$('btn-tip')?.addEventListener('click', () => { void sendCitizenAction('tip', 10); });
$('btn-feed')?.addEventListener('click', () => { void sendCitizenAction('feed', 8); });
$('btn-ally')?.addEventListener('click', () => { void sendCitizenAction('befriend', 0); });

$('chat-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeChatNpc || chatPending) return;
  const inp = $('chat-input');
  const msg = inp.value.trim();
  if (!msg) return;
  chatPending = true;
  inp.value = '';
  const log = $('chat-log');
  const um = document.createElement('div');
  um.className = 'chat-msg user';
  um.textContent = msg;
  log.append(um);
  log.scrollTop = log.scrollHeight;
  const npc = activeChatNpc;
  const focusObj = inCar ? vehicles.getPlayerCar() : characters.getPlayer();
  const dist = getDistrictAt(focusObj.x, focusObj.z);
  try {
    const res = await qwen.chat(npc, msg, `${dist.name}, Manhattan`, npc.dqn || null);
    if (activeChatNpc === npc) {
      const nm = document.createElement('div');
      nm.className = 'chat-msg npc';
      nm.textContent = res.reply;
      log.append(nm);
      log.scrollTop = log.scrollHeight;
      $('chat-mood').textContent = res.mood;
      $('chat-thought').textContent = res.thought ? `“${res.thought}”` : '';
    }
    if (mode !== 'chat') {
      addChatter(npc, res.reply, res.thought);
    }
    characters.setNPCBubble(npc.id, res.reply, res.mood);
  } catch {
    toast('Chat request failed — check Qwen 4B server.', 3.0);
  } finally {
    chatPending = false;
  }
});

// --- Boot Sequence ---
async function boot() {
  try {
    setProgress(8, 'Loading Manhattan terrain, rivers & landmarks…');
    minimapImg = new Image();
    minimapImg.src = './assets/data/minimap.png';

    world = await buildManhattanWorld(scene, renderer, gltfLoader, (frac, msg) => {
      setProgress(10 + frac * 55, msg || 'Streaming Manhattan city chunks…');
    });
    world.setTimeOfDay('day');

    setProgress(68, 'Loading Ferrari 458, Hyper Concept, NYC taxis & traffic…');
    vehicles = new VehicleSystem(scene, gltfLoader, world);
    await vehicles.init((frac, msg) => setProgress(68 + frac * 15, msg || 'Loading vehicles…'));
    vehicles.setNightMode(false);
    bloomPass.strength = 0.08;
    bloomPass.threshold = 1.15;
    bloomPass.enabled = false;

    // Spawn player in Times Square right on Broadway / 7th Ave!
    const ts = latLonToWorld(LANDMARKS.timesSquare.lat, LANDMARKS.timesSquare.lon);
    const tsClear = world.resolveCircle(ts.x, ts.z, 2.5);
    vehicles.spawnPlayerCar(0, tsClear.x, tsClear.z, LANDMARKS.timesSquare.yaw);

    setProgress(85, 'Loading rigged characters (Juno, Silk, Mira, Guy) & pedestrians…');
    characters = new CharacterSystem(scene, gltfLoader, world, qwen);
    await characters.init((frac, msg) => setProgress(85 + frac * 12, msg || 'Loading characters…'));
    characters.placePlayer(tsClear.x + 2.8, tsClear.z, LANDMARKS.timesSquare.yaw);

    gameplay = new GameplaySystem(scene, world, characters);
    combat = new CombatSystem(scene, world, characters, gameplay, audio);
    missions = new MissionSystem(scene, world, gltfLoader, gameplay, audio);

    setProgress(98, 'Checking local Qwen 3.5 4B AI backend…');
    await qwen.checkHealth();
    setInterval(() => { qwen.checkHealth(); }, 10000);

    setProgress(100, 'Manhattan ready!');
    cacheHudRefs();
    syncSignsButton();
    $('loading-overlay').hidden = true;
    $('title-overlay').hidden = false;
    document.body.classList.remove('loading-mode');
    document.body.classList.add('title-mode');
    mode = 'title';

    let last = performance.now();
    const idleInput = { forward: false, back: false, left: false, right: false, handbrake: false, nitro: false, keys: new Set() };
    const playInput = { forward: false, back: false, left: false, right: false, handbrake: false, nitro: false, keys };
    const focusP = { x: 0, y: 0, z: 0 };
    const focusXZ = { x: 0, z: 0 };

    function frame(now) {
      requestAnimationFrame(frame);
      const rawDt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const inHitstop = hitstopTimer > 0;
      if (inHitstop) {
        hitstopTimer = Math.max(0, hitstopTimer - rawDt);
      }
      const simDt = inHitstop ? 0 : rawDt;
      elapsed += simDt;

      fpsFrames++;
      fpsTimer += rawDt;
      if (fpsTimer >= 0.5) {
        currentFps = Math.round(fpsFrames / fpsTimer);
        fpsFrames = 0;
        fpsTimer = 0;
      }

      try {
        let input = idleInput;
        if (mode === 'play') {
          playInput.forward = keys.has('KeyW') || keys.has('ArrowUp');
          playInput.back = keys.has('KeyS') || keys.has('ArrowDown');
          playInput.left = keys.has('KeyA') || keys.has('ArrowLeft');
          playInput.right = keys.has('KeyD') || keys.has('ArrowRight');
          playInput.handbrake = keys.has('Space');
          playInput.nitro = keys.has('ShiftLeft') || keys.has('ShiftRight');
          input = playInput;
        }

        const carState = vehicles.getPlayerCar();
        const pState = characters.getPlayer();
        const fx = inCar ? carState.x : pState.x;
        const fz = inCar ? carState.z : pState.z;
        focusXZ.x = fx;
        focusXZ.z = fz;

        if (!inHitstop) {
          vehicles.update(simDt, elapsed, input, mode === 'play' && inCar, focusXZ);
        }
        const curCar = vehicles.getPlayerCar();
        if (!inHitstop) {
          characters.update(simDt, elapsed, inCar, input, currentCamYaw, focusXZ);
        }
        const curPl = characters.getPlayer();

        const cx = inCar ? curCar.x : curPl.x;
        const cy = inCar ? curCar.y : curPl.y;
        const cz = inCar ? curCar.z : curPl.z;
        focusP.x = cx;
        focusP.y = cy;
        focusP.z = cz;

        if (!inHitstop) {
          world.update(simDt, cx, cz);
          gameplay?.update(simDt, elapsed, cx, cz, gameplayCallbacks);
          combatCallbacks.policeUnits = missions?.getPoliceUnits() || [];
          checkCarPedestrianHits(curCar);
          combat?.update(simDt, elapsed, focusP, combatCallbacks);
          missions?.update(simDt, elapsed, focusP, inCar, missionCallbacks);
          if (gameplay && gameplay.stats.health <= 0) {
            handlePlayerKO();
          }
        }
        updateCamera(rawDt, curCar, curPl);
        combat?.updateOverlay(camera, viewW, viewH);
        characters.updateLabels(camera, viewW, viewH);
        world.updateVenueLabels?.(camera, viewW, viewH, showVenueLabels && mode === 'play', !!gameplay?.stats.glassesMode, activeDirCat !== 'all' ? activeDirCat : null);
        updateHUD(rawDt, curCar, curPl);
        void runGossipTick(curCar, curPl);

        renderScene();
      } catch (err) {
        console.error('Manhattan frame error:', err);
      }
    }
    requestAnimationFrame(frame);
  } catch (err) {
    console.error('Manhattan boot error:', err);
    setProgress(100, `Boot error: ${err?.message || err}`);
  }
}

boot();
