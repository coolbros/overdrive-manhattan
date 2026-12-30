// Overdrive: Local Traffic. The simulation in src/local/ decides everything; this file draws it,
// listens to the keyboard and passes your car's position back.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { buildManhattanWorld } from '../../world.js';
import { CAR_SIZES, overlap } from '../cars.js';
import { JOBS, missions } from '../missions/index.js';
import { createNav } from '../nav.js';
import { objective } from '../objective.js';
import { RESIDENT_BY_ID } from '../residents.js';
import { createSim, freshMeta } from '../sim.js';
import { createStreets } from '../streets.js';
import { angleDiff, clamp, distXZ } from '../util.js';
import { createVision } from '../vision.js';
import { createAtmosphere } from './atmosphere.js';
import { createCast, liveView, LocalCrowd } from './cast.js';
import { pixelRatio } from './fit.js';
import { createGlasses, markerOf } from './glasses.js';
import { createHud } from './hud.js';
import { createModel } from './minds-client.js';
import { BACKSEAT_LAYER, createMirror, HIDDEN_LAYER } from './mirror.js';
import { goldenWindows, lightTheSigns, openShops } from './paint.js';
import { createReplay, remember } from './replay.js';
import { outlinePeople } from './skins.js';
import { createSound } from './sound.js';
import { LocalVehicles } from './traffic.js';

const SAVE = 'overdrive-local-traffic';
const SETTINGS = 'overdrive-local-settings';
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private browsing */ } };
const settings = { voices: false, music: true, contrast: false, slowCaptions: false, mirror: true, grain: true, ...read(SETTINGS) };

// ------------------------------------------------------------------ renderer

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const gl = renderer.getContext();
const info = gl.getExtension('WEBGL_debug_renderer_info');
const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
const modest = /intel|uhd|iris|swiftshader/i.test(gpu);
const sharpness = (quality = 0) => pixelRatio(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1, { modest, quality });
renderer.setPixelRatio(sharpness());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // once every other frame is plenty for an evening
renderer.info.autoReset = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.25, 9500);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(Math.max(1, window.innerWidth >> 1), Math.max(1, window.innerHeight >> 1)), 0.42, 0.5, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const draco = new DRACOLoader();
draco.setDecoderPath('./vendor/three/examples/jsm/libs/draco/gltf/');
const loader = new GLTFLoader();
loader.setDRACOLoader(draco);
if (MeshoptDecoder) loader.setMeshoptDecoder(MeshoptDecoder);

// ------------------------------------------------------------------ state

const keys = new Set();
const model = createModel();
const sound = createSound(settings);
let world, city, vehicles, crowd, cast, atmosphere, mirror, glasses, replay, hud, sim;
let mode = 'loading'; // loading, title, play, card, paused, panel, replay
let elapsed = 0;
let holding = null;
let camYaw = 0;
let camPitch = 0.05;
let orbit = 0;
let dragged = -9;
let dragging = false;
let shake = 0;
let cine = null;
let burst = null;
let fastLeft = 0;
let slip = null;
let ending = null;
let restartCard = null;
let toldGlasses = false;
let dev = false;
let quality = 0;
let slowFor = 0;
const camPos = new THREE.Vector3(0, 40, 60);
const camLook = new THREE.Vector3();
const fps = { ms: 16, n: 0, t: 0, value: 60, low: 60 };

// ------------------------------------------------------------------ boot

async function boot() {
  hud = createHud(document.getElementById('hud'), {
    settings,
    on: {
      press: (a) => press(a), release: () => { holding = null; }, say, endTalk: () => sim.talk.end(), closePanel: resume,
      setting(key, v) { settings[key] = v; write(SETTINGS, settings); hud.applySettings(); outlinePeople(settings.contrast); if (key === 'voices' && !v) sound.hush(); },
      destination: (x) => objective(x).goal, crosses: (x) => objective(x).crosses, radioLine: (who, text) => sound.speak(who || 'Mira', text, 'radio'),
    },
  });
  const load = (from, to) => (frac, text) => hud.loading(from + (to - from) * clamp(Number(frac) || 0, 0, 1), text || 'Warming up the cab');
  load(0, 0.01)(1, 'Finding Manhattan');
  world = await buildManhattanWorld(scene, renderer, loader, load(0.01, 0.6));
  world.setTimeOfDay('evening');
  outlinePeople(settings.contrast);
  lightTheSigns(scene);
  goldenWindows(scene);
  openShops(scene, world.venues || []);
  const streets = createStreets(world.trafficLanes, world.resolveCircle);
  city = { resolveCircle: world.resolveCircle, streets, nav: createNav(world.resolveCircle, streets), vision: createVision(world.colliders) };
  vehicles = new LocalVehicles(scene, loader, world, streets);
  await vehicles.init((f) => load(0.6, 0.78)(f, 'Parking badly'));
  vehicles.setNightMode(true);
  vehicles.setPlayerKind('taxi', 0.6, -12.2, -0.549);
  crowd = new LocalCrowd(scene, loader, world, null);
  await crowd.init((f) => load(0.78, 0.88)(f, 'Waking the neighbours'), { cast: [], crowd: 60 });
  cast = createCast({ scene, vehicles, crowd, world });
  await cast.init((f) => load(0.88, 1)(f, 'Learning everybody’s name'));
  atmosphere = createAtmosphere({ scene, world, streets, vehicles });
  mirror = createMirror(renderer, scene);
  glasses = createGlasses(scene);
  replay = createReplay({ renderer, scene, cast, vehicles, crowd, world, atmosphere, sound });
  vehicles.onShunt = (car) => sound.play('crash', car.x, car.z, sim.s.player);
  sim = createSim({ city });
  sim.fresh();
  bindInput();
  title();
  model.check();
  setInterval(() => model.check(), 30000);
  window.LOCAL = { get sim() { return sim; }, vehicles, crowd, cast, camera, renderer, scene, world, replay, hud, fps, frame, begin, freeRoam, get mode() { return mode; } };
}

// ------------------------------------------------------------------ progress

function store() {
  const s = sim.s;
  write(SAVE, { v: 1, meta: { ...sim.meta, timelines: sim.meta.timelines.map((t) => ({ ...t, trail: t.trail.slice(-60) })) }, flags: s.flags, day: s.day, clock: s.clock, cash: s.player.cash, arrested: s.police.arrested });
}
function restoreProgress() {
  const p = read(SAVE);
  sim.meta = freshMeta();
  if (p?.v === 1) Object.assign(sim.meta, p.meta);
  sim.fresh();
  if (p?.v === 1) {
    Object.assign(sim.s, { flags: p.flags || {}, day: p.day ?? 3, clock: p.clock ?? sim.s.clock });
    sim.s.player.cash = p.cash ?? 60;
    sim.s.police.arrested = p.arrested || sim.s.police.arrested;
  }
  return p;
}
function title() {
  mode = 'title';
  sound.hush();
  hud.clearCaptions();
  document.body.classList.add('at-title');
  const p = read(SAVE);
  hud.title({
    progress: p?.meta, sandbox: './sandbox.html',
    start: () => { sim.meta = freshMeta(); sim.fresh(); begin('opening'); },
    resume: () => { restoreProgress(); freeRoam(); },
    job: (id) => { restoreProgress(); begin(id); },
  });
}
function enter() {
  if (replay.active) stopReplay();
  document.body.classList.remove('at-title');
  hud.closeCard();
  hud.closePanel();
  hud.clearCaptions();
  hud.splitBoard({ type: 'splits', on: false });
  slip = null;
  ending = null;
  burst = null;
  fastLeft = 0;
  restartCard = null;
  mode = 'play';
  sound.unlock();
}
function begin(id) {
  enter();
  sim.start(id);
  consume();
  place(true);
}
function freeRoam() {
  enter();
  const s = sim.s;
  if (s.cab.gone) s.cab = { x: 0.6, z: -12.2, yaw: -0.549 };
  Object.assign(s.player, { hold: false, hidden: null, down: 0 });
  sim.free();
  consume();
  place(true);
}
function resume() {
  hud.closePanel();
  if (mode === 'paused' || mode === 'panel') mode = 'play';
}

// ------------------------------------------------------------------ putting you where the simulation says

let kindNow = '';
function place(snap = false) {
  const s = sim.s;
  const p = s.player;
  const at = p.mode === 'cab' ? p : s.cab;
  const kind = `${p.vehicle.kind}:${p.vehicle.colour}`;
  if (kind !== kindNow) {
    vehicles.setPlayerKind(p.vehicle.kind, at.x, at.z, at.yaw, p.vehicle.colour);
    kindNow = kind;
  }
  vehicles.teleportPlayerCar(at.x, at.z, at.yaw);
  vehicles.player.nitro = Math.max(vehicles.player.nitro, 40);
  cast.wearCover(p.cover);
  if (p.mode === 'foot') crowd.placePlayer(p.x, p.z, p.yaw);
  orbit = 0;
  camYaw = p.yaw;
  if (snap) snapCamera();
}
function snapCamera() {
  const f = focus();
  camPos.set(f.x - Math.sin(camYaw) * 9, 3.6, f.z - Math.cos(camYaw) * 9);
  camLook.set(f.x, 2, f.z);
}
function focus() {
  const s = sim.s;
  const p = s.player;
  if (p.hidden) return s.cars[p.hidden] || s.cab;
  return p;
}

// ------------------------------------------------------------------ what the simulation asks for

function consume() {
  for (let guard = 0; guard < 12; guard++) {
    const list = sim.drain();
    if (!list.length) return;
    for (const o of list) handle(o);
  }
}
function handle(o) {
  const s = sim.s;
  const p = s.player;
  switch (o.type) {
    case 'caption':
      hud.caption(o);
      if (o.who && o.kind !== 'radio' && o.kind !== 'you') sound.speak(o.who, o.text, o.kind);
      break;
    case 'line': sound.speak(o.name, o.text, 'speech'); break;
    case 'radio': for (const l of o.lines) hud.caption({ who: l.who || l[0], text: l.text || l[1], kind: 'radio' }); break;
    case 'sfx':
      sound.play(o.name, o.x, o.z, p);
      if (o.name === 'handle' && s.people.rook) s.people.rook.pulling = s.t + 1.1;
      if (o.name === 'crash') shake = Math.max(shake, 0.35);
      break;
    case 'gesture': if (s.people[o.who]) s.people[o.who].hailing = s.t + 5; break;
    case 'freeze': hud.flash('freeze', o.seconds * 1000); break;
    case 'restart': restarted(o); break;
    case 'saved': if (/Rook/.test(o.label)) hud.flash('saved', 1500); break;
    case 'skipped': place(true); break;
    case 'place': place(distXZ(p.x, p.z, camLook.x, camLook.z) > 25); break;
    case 'vehicle': kindNow = ''; break;
    case 'cover': cast.wearCover(o.id); break;
    case 'thrown': shake = 1; hud.flash('hit', 500); break;
    case 'boom': atmosphere.boom(o.x, o.z); shake = clamp(2 - distXZ(o.x, o.z, p.x, p.z) / 90, 0.3, 1.4); break;
    case 'stare': cine = { until: elapsed + o.seconds, who: o.who }; break;
    case 'watch': cine = { until: elapsed + o.seconds, at: { x: o.x, z: o.z }, eye: vantage(o.x, o.z), cut: true }; break;
    case 'siren': sound.siren(o.on); break;
    case 'mission': hud.closePanel(); if (mode === 'panel') mode = 'play'; break;
    case 'board': hud.board(o); boardUp = elapsed + 7; break;
    case 'splits': case 'split': hud.splitBoard(o); break;
    case 'fast': fastLeft = Math.max(0, o.seconds); break;
    case 'crowdburst': burst = { x: o.x, z: o.z, t: s.t }; break;
    case 'waited': hud.flash('wait', 600); break;
    case 'missionComplete': mode = 'card'; hud.missionComplete(() => { if (mode === 'card') { hud.closeCard(); mode = 'play'; } }); break;
    case 'receipt': slip = o; sound.effect('print'); break;
    case 'finished': finished(o); break;
    default: break; // attention, suspicion, note, talk and talkEnd are drawn from state
  }
}
let mirrorKey = 0;
let boardUp = 0; // when The Mole's board may be put away

function restarted(o) {
  sound.effect('rewind');
  sound.siren(false);
  sound.hush();
  hud.clearCaptions();
  hud.flash('rewind', 900);
  place(true);
  mode = 'card';
  const again = () => { if (restartCard !== o) return; restartCard = null; hud.closeCard(); mode = 'play'; };
  restartCard = o;
  hud.restart(o, sim, { again, resume: (label) => { again(); sim.resumeFrom(label); consume(); place(true); } });
  // The first one explains itself faster than a button would.
  if (sim.s.mission?.id === 'opening') setTimeout(again, 2600);
}

function finished(o) {
  store();
  if (o.id === 'opening' || o.id === 'free') return;
  remember(sim);
  ending = { ...o, at: elapsed + 3.6 };
}
function showDebrief(e) {
  mode = 'card';
  sound.siren(false);
  const nextId = JOBS.find((id) => !sim.meta.finished[id]);
  const watch = () => {
    if (!replay.start(sim, { done: () => replayOver(e) })) return;
    hud.closeCard();
    hud.clearCaptions();
    mode = 'replay';
    document.body.classList.add('replaying');
    document.getElementById('stage').append(replay.sheet);
    replay.record((blob) => { e.clip = URL.createObjectURL(blob); const a = document.getElementById('save-clip'); if (a) { a.href = e.clip; a.hidden = false; } });
  };
  const leave = (fn) => () => { stopReplay(); fn(); };
  // If you lost, he was right about everything and there is nothing to compare.
  e.actions = { replay: e.result?.ok !== false && sim.clips.some((c) => c.kind === 'truth') && sim.clips.some((c) => c.kind === 'rook') ? watch : null, next: nextId ? { title: missions[nextId].title, go: leave(() => begin(nextId)) } : null, free: leave(freeRoam) };
  hud.debrief({ ...e, receipt: slip }, sim, e.actions);
}
function replayOver(e) {
  const save = Object.assign(document.createElement('a'), { id: 'save-clip', className: 'button', textContent: 'Save the clip', download: 'local-traffic-replay.webm', hidden: !e.clip });
  if (e.clip) save.href = e.clip;
  hud.card('after-replay', hud.button('Watch again', () => { hud.closeCard(); replay.again(); }, { class: 'main', autofocus: true }), save, hud.button('Back to the report', () => { stopReplay(); mode = 'card'; hud.debrief({ ...e, receipt: slip }, sim, e.actions); }));
}
function stopReplay() {
  replay.stop();
  document.body.classList.remove('replaying');
  replay.sheet.remove();
  place(true);
}

// ------------------------------------------------------------------ talking

let waiting = null;
function say(text, intent) {
  const t = sim.s.talk;
  if (!t) return;
  const who = sim.s.people[t.with];
  const history = t.lines.slice(-4).map((l) => ({ role: l.who === 'player' ? 'user' : 'assistant', content: l.text }));
  sim.talk.say(text, intent);
  const line = t.lines[t.lines.length - 1];
  consume();
  if (!model.state.ready || !line || line.who === 'player' || sim.s.mission?.chase) return;
  const facts = who.beliefs.filter((b) => !b.secret).slice(-5).map((b) => sim.minds.sayBelief(who, b));
  const ticket = (waiting = {});
  model.rephrase({ person: who, resident: RESIDENT_BY_ID[who.id], said: text, answer: line.text, facts, history }).then((better) => {
    // Too late if you have already moved on to the next thing.
    if (!better || waiting !== ticket || sim.s.talk !== t || t.lines[t.lines.length - 1] !== line) return;
    line.text = better;
  });
}

// ------------------------------------------------------------------ input

function offered() {
  const s = sim.s;
  if (s.talk) return [];
  const list = sim.actions();
  const p = s.player;
  const here = s.mission?.id;
  if (p.mode === 'foot' && !p.hidden && here !== 'opening' && here !== 'mole' && !list.some((a) => a.key === 'K' || a.id.startsWith('steal'))) {
    const c = vehicles.nearestParked(p.x, p.z, 2.6);
    if (c && CAR_SIZES[c.kind]) list.push({ id: 'ambient', label: `Take this ${c.kind === 'taxi' ? 'cab' : { police: 'police car', delivery: 'delivery van', taxivan: 'shuttle' }[c.kind] || c.kind}`, key: list.some((q) => q.key === 'E') ? 'K' : 'E', car: c });
  }
  return list;
}
function press(a) {
  if (mode !== 'play') return;
  if (a.hold) holding = { id: a.id, need: a.hold, spent: 0, t: 0 };
  else run(a);
}
function run(a) {
  if (a.id === 'ambient') {
    const c = a.car;
    if (!c?.active) return;
    const colour = { taxi: 'yellow', taxivan: 'yellow', police: 'white', bus: 'white', delivery: 'white' }[c.kind] || 'grey';
    const letters = 'ABCDEFGHJKLMNPRSTVWXYZ';
    const plate = `${letters[Math.floor(c.phase * 2) % 22]}${letters[Math.floor(c.phase * 7) % 22]}${letters[Math.floor(c.phase * 13) % 22]} ${1000 + (Math.floor(c.phase * 997) % 9000)}`;
    const pose = { kind: c.kind, colour, plate, x: c.x, z: c.z, yaw: c.yaw };
    vehicles.remove(c);
    sim.stealAmbient(pose);
  } else sim.act(a.id);
  consume();
}

function bindInput() {
  const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox';
  window.addEventListener('keydown', (e) => {
    sound.unlock();
    if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && mode !== 'card' && mode !== 'title') e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'F3' || e.code === 'Backquote') {
      e.preventDefault();
      dev = !dev;
      hud.$.dev.hidden = !dev;
      return;
    }
    if (mode === 'panel' || mode === 'paused') {
      if (['Escape', 'Tab'].includes(e.code)) { e.preventDefault(); resume(); }
      return;
    }
    if (mode !== 'play') return;
    const s = sim.s;
    if (s.talk) {
      const n = /^Digit(\d)$/.exec(e.code);
      const o = n && sim.talk.options()[Number(n[1]) - 1];
      if (o) say(o.text, o.intent);
      else if (e.code === 'Escape') { sim.talk.end(); consume(); }
      else if (e.code === 'Enter') { e.preventDefault(); hud.$.talk.querySelector('input')?.focus(); }
      if (s.player.mode !== 'cab' || o || ['Escape', 'Enter'].includes(e.code)) return;
    }
    const letter = /^(Key|Digit)(.)$/.exec(e.code)?.[2];
    const a = letter && offered().find((x) => x.key === letter);
    if (a) return press(a);
    if (e.code === 'KeyQ' && !e.repeat) {
      sim.act('mirror');
      mirrorKey = sim.s.player.mirror ? performance.now() : 0;
    }
    else if (e.code === 'KeyH' && s.player.mode === 'cab') { sim.act('horn'); consume(); }
    else if (e.code === 'KeyC') toggleGlasses();
    else if (e.code === 'Tab') { mode = 'panel'; hud.notebook(sim, city.streets); }
    else if (e.code === 'Escape') pause();
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (holding) holding = null;
    // Tap Q to leave the mirror up, hold it for a glance.
    if (e.code === 'KeyQ' && mirrorKey && performance.now() - mirrorKey > 350) sim.s.player.mirror = false;
  });
  window.addEventListener('blur', () => { keys.clear(); holding = null; if (mode === 'play' && !window.LOCAL?.keepRunning) pause(); });
  canvas.addEventListener('pointerdown', (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); sound.unlock(); document.activeElement?.blur?.(); });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dragged = elapsed;
    if (sim.s.player.mode === 'cab') orbit -= e.movementX * 0.0055;
    else camYaw -= e.movementX * 0.0055;
    camPitch = clamp(camPitch + e.movementY * 0.0035, -0.1, 0.62);
  });
  window.addEventListener('resize', resize);
}
function resize() {
  hud?.fit();
  renderer.setPixelRatio(sharpness(quality));
  composer.setPixelRatio(renderer.getPixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloom.setSize(window.innerWidth >> 1, window.innerHeight >> 1);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
function pause() {
  mode = 'paused';
  hud.pause(sim, { resume, retry: () => begin(sim.s.mission.id), quit: () => { store(); hud.closePanel(); title(); }, free: freeRoam });
}
function toggleGlasses() {
  if (!sim.meta.flags.glasses) return;
  sim.meta.glasses = !sim.meta.glasses;
  sound.effect('shutter');
}

// ------------------------------------------------------------------ driving and walking

const input = { throttle: 0, steer: 0, handbrake: false, nitro: false, keys };
const NONE = { throttle: 0, steer: 0, handbrake: false, nitro: false, keys: new Set() };
let last = { speed: 0 };

function move(dt) {
  const s = sim.s;
  const p = s.player;
  const talking = Boolean(s.talk) && p.mode === 'foot';
  const stuck = p.hold || p.down > s.t || p.hidden || talking || sim.frozen;
  const down = (...c) => c.some((k) => keys.has(k));
  input.throttle = (down('KeyW', 'ArrowUp') ? 1 : 0) - (down('KeyS', 'ArrowDown') ? 1 : 0);
  input.steer = (down('KeyA', 'ArrowLeft') ? 1 : 0) - (down('KeyD', 'ArrowRight') ? 1 : 0);
  input.handbrake = down('Space');
  input.nitro = down('ShiftLeft', 'ShiftRight');
  const inCab = p.mode === 'cab' && !p.hidden;
  vehicles.clock = s.t;
  vehicles.story = Object.values(s.cars).filter((c) => c.kind !== 'bike' && distXZ(c.x, c.z, p.x, p.z) < 260);
  vehicles.update(dt, elapsed, stuck || !inCab ? NONE : input, inCab, focus());
  crowd.update(dt, elapsed, inCab || Boolean(p.hidden), stuck ? NONE : input, camYaw, focus());
  const car = vehicles.player;
  car.mesh.visible = !s.cab.gone;

  if (inCab) {
    for (const { car: c, hit } of sim.touching()) {
      const heavy = c.kind === 'bus' || c.kind === 'garbage';
      const share = heavy ? 1 : 0.55;
      car.x += hit.nx * hit.depth * share;
      car.z += hit.nz * hit.depth * share;
      c.x -= hit.nx * hit.depth * (1 - share);
      c.z -= hit.nz * hit.depth * (1 - share);
      const rvx = car.vx - Math.sin(c.yaw) * c.speed;
      const rvz = car.vz - Math.cos(c.yaw) * c.speed;
      const into = -(rvx * hit.nx + rvz * hit.nz);
      if (into > 0) {
        car.vx += hit.nx * into * 0.8;
        car.vz += hit.nz * into * 0.8;
        if (into > 3) {
          sound.play('crash', car.x, car.z, p);
          shake = Math.max(shake, Math.min(0.9, into / 22));
          sim.bump(c.id, into);
        }
      }
    }
    car.mesh.position.x = car.x;
    car.mesh.position.z = car.z;
    sim.setPlayer({ x: car.x, z: car.z, yaw: car.yaw, speed: car.speed });
    stunts(car);
  } else if (p.hidden) {
    const c = focus();
    sim.setPlayer({ x: c.x, z: c.z, speed: 0 });
  } else {
    const me = crowd.player;
    for (const c of Object.values(s.cars)) {
      if (c.kind === 'bike') continue;
      const hit = overlap({ x: me.x, z: me.z, yaw: 0, len: 0.8, width: 0.8 }, c);
      if (!hit) continue;
      me.x += hit.nx * hit.depth;
      me.z += hit.nz * hit.depth;
      if (c.speed > 6 && !(p.down > s.t)) {
        p.down = s.t + 1.8;
        shake = 0.8;
        sound.play('crash', me.x, me.z, p);
      }
    }
    me.mesh.position.x = me.x;
    me.mesh.position.z = me.z;
    me.model.rotation.x = p.down > s.t ? -1.5 : 0;
    if (p.cover === 'busker' && p.playing) crowd._setAnimState(me, 'play', 0.2);
    sim.setPlayer({ x: me.x, z: me.z, yaw: me.yaw, speed: me.speed });
  }
}

// Showing off, as noticed by whoever is chasing you.
function stunts(car) {
  const m = sim.mission();
  const speed = Math.abs(car.speed);
  if (m?.stunt) {
    if (car.isDrifting && speed > 9) m.stunt(sim, 'drift', speed / 14);
    if (speed > 27) m.stunt(sim, 'speed', speed / 24);
    if (last.speed - speed > 7) m.stunt(sim, 'smash', (last.speed - speed) / 7);
    if (speed > 9) {
      const e = city.streets.nearestEdge(car.x, car.z, car.yaw);
      if (e?.edge.oneWay && e.d < 7 && Math.abs(angleDiff(car.yaw, city.streets.headingAt(e))) > 2.4) m.stunt(sim, 'wrongway', speed / 12);
    }
  }
  if (last.speed - speed > 6) {
    shake = Math.max(shake, 0.4);
    sound.effect('crash', 0.7);
    if (sim.s.mission?.fare) sim.s.mission.fare.bumps = (sim.s.mission.fare.bumps || 0) + 1;
  }
  last.speed = speed;
}

// ------------------------------------------------------------------ camera

// The angle around a point with the most open air, for watching something happen there.
function vantage(x, z) {
  let best = { x: x + 12, z, room: -1 };
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    let room = 0;
    while (room < 17 && !world.resolveCircle(x + Math.sin(a) * (room + 1), z + Math.cos(a) * (room + 1), 0.8).hit) room++;
    const mine = distXZ(x + Math.sin(a) * room, z + Math.cos(a) * room, sim.s.player.x, sim.s.player.z);
    const score = Math.min(room, 14) - mine * 0.02;
    if (score > best.room) best = { x: x + Math.sin(a) * room, z: z + Math.cos(a) * room, room: score };
  }
  return best;
}
const want = new THREE.Vector3();
const aim = new THREE.Vector3();
const head = new THREE.Vector3();
function moveCamera(dt) {
  if (mode === 'title' || mode === 'loading') {
    const a = elapsed * 0.05 + 2.4;
    camera.position.set(Math.cos(a) * 74 + 4, 15 + Math.sin(elapsed * 0.21) * 4, Math.sin(a) * 74 - 40);
    camera.lookAt(8, 17, -62);
    camPos.copy(camera.position);
    return;
  }
  const s = sim.s;
  const p = s.player;
  const f = focus();
  const inCar = p.mode === 'cab' || Boolean(p.hidden);
  const speed = Math.abs(f.speed || 0);
  if (cine?.at && elapsed < cine.until) {
    // Somewhere on the pavement with a clear view of whatever is about to go wrong.
    want.set(cine.eye.x, 2.3, cine.eye.z);
    aim.set(cine.at.x, 1.5, cine.at.z);
    camPos.lerp(want, cine.cut ? 1 : 0.05);
    camLook.lerp(aim, cine.cut ? 1 : 0.1);
    cine.cut = false;
    camera.fov = 50;
  } else if (cine?.who && elapsed < cine.until && cast.headOf(cine.who, head)) {
    // Just this side of the roof sign, looking up into his face.
    const r = s.people[cine.who];
    const dx = p.x - r.x;
    const dz = p.z - r.z;
    const d = Math.hypot(dx, dz) || 1;
    want.set(head.x + (dx / d) * 1.2, head.y + 0.04, head.z + (dz / d) * 1.2);
    aim.set(head.x, head.y - 0.02, head.z);
    camera.fov += (40 - camera.fov) * Math.min(1, dt * 4);
    camPos.lerp(want, Math.min(1, dt * 5));
    camLook.lerp(aim, Math.min(1, dt * 7));
  } else {
    if (cine?.at) snapCamera();
    cine = null;
    const size = p.vehicle.kind === 'bus' && p.mode === 'cab' ? 1.6 : 1;
    if (inCar) {
      if (!dragging && elapsed - dragged > 1.2 && speed > 1.5) orbit *= Math.exp(-3.2 * dt);
    } else if (!dragging && elapsed - dragged > 1.4 && p.speed > 1) {
      const off = angleDiff(camYaw, p.yaw);
      if (Math.abs(off) < 2.1) camYaw += off * Math.min(1, dt * 1.1);
    }
    const yaw = inCar ? f.yaw + orbit : camYaw;
    if (inCar) camYaw = yaw;
    let dist = (inCar ? 8.6 * size : 4.6) + Math.min(4, speed * 0.05);
    const height = (inCar ? 3.05 * size : 2.35) + camPitch * 6.5;
    // Pull in when there is a wall in the way.
    for (let i = 1; i <= 12; i++) {
      const d = (dist * i) / 12;
      if (world.resolveCircle(f.x - Math.sin(yaw) * d, f.z - Math.cos(yaw) * d, inCar ? 1 : 0.6).hit) {
        dist = Math.max(inCar ? 3.6 : 1.8, (dist * (i - 1)) / 12);
        break;
      }
    }
    want.set(f.x - Math.sin(yaw) * dist, Math.max(1.2, height), f.z - Math.cos(yaw) * dist);
    aim.set(f.x + Math.sin(yaw) * (inCar ? 3 : 1), inCar ? 1.9 * size : 1.72, f.z + Math.cos(yaw) * (inCar ? 3 : 1));
    if (!inCar) { aim.x -= Math.cos(yaw) * 0.45; aim.z += Math.sin(yaw) * 0.45; }
    camPos.lerp(want, 1 - Math.exp(-dt * (inCar ? 9.5 : 11)));
    camLook.lerp(aim, 1 - Math.exp(-dt * 14));
    const fov = inCar && vehicles.player.isBoosting ? 70 : 58;
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
  }
  camera.position.copy(camPos);
  if (shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * shake * 0.5;
    camera.position.y += (Math.random() - 0.5) * shake * 0.4;
    shake *= Math.exp(-4 * dt);
  }
  camera.lookAt(camLook);
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ frame

let slowTick = 0;
function step(dt) {
  if (boardUp && (elapsed > boardUp || sim.s.talk) && !['assign', 'deduce'].includes(sim.s.mission?.stage)) { hud.closePanel(); boardUp = 0; }
  if (mode === 'play') {
    if (holding) {
      const a = offered().find((x) => x.id === holding.id);
      if (!a) holding = null;
      else {
        holding.spent += dt;
        holding.t = Math.min(1, holding.spent / holding.need);
        if (holding.spent >= holding.need) {
          holding = null;
          run(a);
        }
      }
    }
    if (!sim.frozen) move(dt);
    let times = keys.has('KeyY') && !sim.s.talk ? 5 : 1;
    if (fastLeft > 0) {
      times = Math.min(200, Math.ceil(fastLeft / dt));
      times = Math.min(times, Math.ceil(6 / dt));
      fastLeft -= times * dt;
    }
    for (let i = 0; i < times && mode === 'play'; i++) {
      sim.update(dt);
      consume();
    }
    slowTick += dt;
    if (slowTick > 0.5) {
      slowTick = 0;
      sim.crowd = crowd.getPedestrians().map((q, i) => ({ id: i, x: q.x, z: q.z, yaw: q.yaw }));
      remember(sim);
      if (sim.s.mission?.id === 'free' && sim.meta.flags.glasses && !toldGlasses) {
        toldGlasses = true;
        hud.caption({ who: 'Dispatch', text: 'Glovebox. The glasses. Press C, and try not to scream.', kind: 'dispatch', secs: 8, important: true });
      }
    }
    if (ending && elapsed > ending.at && !sim.s.talk) {
      const e = ending;
      ending = null;
      showDebrief(e);
    }
  } else if (mode === 'title' || mode === 'loading') {
    vehicles?.update(dt, elapsed, NONE, false, { x: 6, z: -60 });
    crowd?.update(dt, elapsed, true, NONE, 0, { x: 6, z: -60 });
  } else if (mode === 'card') {
    vehicles.clock = sim.s.t;
  }
}

function burstPeople(view) {
  if (!burst) return;
  const t = sim.s.t - burst.t;
  if (t > 80) { burst = null; return; }
  const looks = ['w:formal', 'm:casual', 'w:suit', 'm:farmer', 'w:casual', 'm:casual2'];
  for (let i = 0; i < 14; i++) {
    const a = 1.06 + (i % 2 ? Math.PI : 0) + ((i % 5) - 2) * 0.05;
    const d = 1 + Math.max(0, t - i * 0.7) * (1 + (i % 4) * 0.12);
    view.people.push({ id: `burst${i}`, look: looks[i % 6], colour: null, prop: null, x: burst.x + Math.sin(a) * d + Math.cos(a) * ((i % 4) - 1.5) * 0.9, z: burst.z + Math.cos(a) * d - Math.sin(a) * ((i % 4) - 1.5) * 0.9, yaw: a, gaze: null, pose: null });
  }
}

function present(dt) {
  if (mode === 'replay') {
    renderer.info.reset();
    renderer.shadowMap.needsUpdate = true;
    replay.draw(dt, elapsed);
    return;
  }
  const s = sim?.s;
  const live = mode !== 'title' && mode !== 'loading';
  world.update?.(dt, live ? focus().x : 6, live ? focus().z : -60);
  let view = null;
  if (live) {
    view = liveView(sim);
    burstPeople(view);
    cast.sync(view, sim.frozen || mode !== 'play' ? 0 : dt);
    for (const p of view.people) {
      const rig = cast.people.get(p.id);
      if (rig && rig.back !== Boolean(p.backseat)) {
        rig.back = Boolean(p.backseat);
        rig.mesh.traverse((o) => o.layers.set(rig.back ? BACKSEAT_LAYER : 0));
      }
    }
  }
  moveCamera(dt);
  const p = s?.player;
  atmosphere.update(sim?.frozen ? 0 : dt, elapsed, camera, live ? focus() : { x: 6, z: -60 }, {
    cars: live ? view.cars : [], raining: Boolean(live && s.rain),
    cab: live && !s.cab.gone ? { ...(p.mode === 'cab' ? p : s.cab), len: vehicles.player.dims.length, width: vehicles.player.dims.width, taxi: p.vehicle.kind === 'taxi', lit: p.lightOn && !p.passenger, own: true } : null,
  });
  const glassesOn = Boolean(live && sim.meta.glasses);
  if (glassesOn) camera.layers.enable(HIDDEN_LAYER);
  else camera.layers.disable(HIDDEN_LAYER);
  document.body.classList.toggle('glasses', glassesOn);
  if (live) glasses.update(sim, elapsed);

  renderer.info.reset();
  renderer.shadowMap.needsUpdate = ++drawn % 2 === 0;
  if (quality < 3) composer.render(dt);
  else renderer.render(scene, camera);

  if (!live) return;
  const inCab = p.mode === 'cab' && !p.hidden;
  const showMirror = mode === 'play' && inCab && (p.mirror || (settings.mirror && quality < 2) || Boolean(p.passenger)) && !(cine && elapsed < cine.until);
  const rect = hud.mirrorRect(showMirror, p.mirror);
  if (rect) {
    const m = markerOf(sim);
    let look = 0;
    if (p.mirror && m && distXZ(m.x, m.z, p.x, p.z) < 45) {
      const off = angleDiff(p.yaw + Math.PI, Math.atan2(m.x - p.x, m.z - p.z));
      if (Math.abs(off) < 1.1) look = clamp(off, -0.6, 0.6);
    }
    mirrorLook += (look - mirrorLook) * Math.min(1, dt * 4);
    mirror.render(vehicles.player, rect, { every: p.mirror ? 1 : 3, look: mirrorLook });
  }
  hud.$.top.hidden = mode === 'card';
  if (mode === 'play') {
    if (!sim.frozen) hud.stepCaptions(dt);
    hud.prompts(offered(), holding);
    hud.eyes(sim);
    hud.talk(sim);
    hud.watched(sim, offered().some((a) => a.hold));
    hud.map(sim, city.streets, elapsed);
    hud.instruments(sim, { speed: inCab ? vehicles.player.speed : 0, nitro: vehicles.player.nitro }, city.streets, objective(sim).task);
  }
  hud.labels(glassesOn && mode === 'play' ? glasses.labels(sim, camera, window.innerWidth, window.innerHeight) : []);
  sound.update({ speed: vehicles.player.speed, drifting: vehicles.player.isDrifting }, { inCar: inCab, radio: true, paused: mode !== 'play' });
}
let mirrorLook = 0;
let drawn = 0;

// Drop detail before the frame rate drops: bloom and mirror first, resolution last.
function adapt(dt) {
  if (mode !== 'play' || document.hidden || window.LOCAL.keepRunning) return;
  slowFor = fps.value < 31 ? slowFor + dt : Math.max(0, slowFor - dt * 2);
  if (slowFor < 4 || quality >= 4) return;
  slowFor = 0;
  quality++;
  if (quality === 4) renderer.shadowMap.enabled = false;
  resize(); // sharpness follows quality
}

function diagnostics() {
  const s = sim.s;
  const i = renderer.info.render;
  const p = s.player;
  const near = sim.nearestPerson(12);
  const eyes = Object.entries(s.cover.eyes).map(([id, w]) => `${id} ${w.value.toFixed(0)}`).join('  ') || 'none';
  hud.$.dev.textContent = [
    `${fps.value.toFixed(0)} fps (low ${fps.low.toFixed(0)})  ${i.calls} draws  ${(i.triangles / 1000).toFixed(0)}k tris  quality -${quality}`, gpu.slice(0, 72),
    `x ${p.x.toFixed(1)}  z ${p.z.toFixed(1)}  yaw ${p.yaw.toFixed(2)}  ${p.mode}  ${(Math.abs(p.speed)).toFixed(1)} m/s`,
    `mission ${s.mission?.id}/${s.mission?.stage}  t ${s.t.toFixed(1)}  rate ${s.rate}  attempt ${sim.meta.attempt}  frames ${sim.frames.length}`,
    `timers ${s.timers.map((t) => `${t.name}@${(t.at - s.t).toFixed(0)}`).slice(0, 7).join(' ')}`,
    `cover ${eyes}`, `dialogue: ${model.state.name}  calls ${model.state.calls}  last ${model.state.lastMs ?? '-'} ms  failed ${model.state.failed}`,
    near ? `${near.name}: trust ${near.trust}  awake ${near.awake}  beliefs ${near.beliefs.length}` : '',
    ...(near ? near.beliefs.slice(-5).map((b) => `  ${b.via} ${b.kind} who=${b.who} sure=${(b.sure ?? 0).toFixed(2)} hops=${b.hops}`) : []),
  ].join('\n');
}

const clock = { last: performance.now() };
function tick(now) {
  requestAnimationFrame(tick);
  frame(now);
}
function frame(now) {
  const raw = Math.min(0.25, Math.max(0, now - clock.last) / 1000);
  clock.last = now;
  const dt = Math.min(raw, 0.05);
  elapsed += dt;
  fps.n++;
  fps.t += raw;
  if (fps.t > 0.5) {
    fps.value = fps.n / fps.t;
    fps.low = Math.min(fps.low + 0.4, fps.value);
    fps.n = 0;
    fps.t = 0;
    if (dev && sim?.s) diagnostics();
  }
  if (!sim) return;
  step(dt);
  present(dt);
  adapt(raw);
}

requestAnimationFrame(tick);
boot().catch((e) => {
  console.error(e);
  hud?.loading(1, `Something would not start: ${e.message}. Reload the page to try again.`);
});
