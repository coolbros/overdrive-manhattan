// The same evening from two seats. First his side plays and stops on his triumph. Then the other side
// goes back a few minutes and shows what you did. Both sides point at the same thing, so somebody who
// has never seen the game can follow it. Built from the simulation's own footage: it cannot show
// anything that did not take place.

import * as THREE from 'three';
import { angleDiff, clamp, distXZ, formatClock, lerp } from '../util.js';
import { chooseMoments, howLongBefore } from '../moments.js';
import { HIDDEN_LAYER } from './mirror.js';

const HIS = 4.4; // seconds of his side
const YOURS = 6.6; // seconds of yours
const HOLD = 2.6; // on the last line
const SPAN = HIS + YOURS;
const GROUND = 0.3;

const frameAt = (frames, t) => {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  const b = frames[lo];
  const a = frames[Math.max(0, lo - 1)];
  return { a, b, k: b === a ? 0 : clamp((t - a.t) / (b.t - a.t), 0, 1) };
};
const clockAt = (frames, t) => { const { a, b, k } = frameAt(frames, t); return lerp(a.clock, b.clock, k); };
const mix = (p, q, k) => [lerp(p[0], q[0], k), lerp(p[1], q[1], k), p[2] + angleDiff(p[2], q[2]) * k];

// A view object, the same shape the live game draws, rebuilt from two neighbouring frames.
export function replayView(sim, frames, t) {
  const { a, b, k } = frameAt(frames, t);
  const people = [];
  for (const q of b.ppl) {
    const was = a.ppl.find((x) => x[0] === q[0]) || q;
    const [x, z, yaw] = mix(was.slice(1), q.slice(1), k);
    const who = sim.s.people[q[0]];
    if (who) people.push({ id: q[0], look: who.look, colour: who.colour, prop: who.prop, x, z, yaw, gaze: null, pose: null });
  }
  let rook = null;
  if (b.r && a.r) {
    const [x, z, yaw] = mix(a.r, b.r, k);
    rook = { x, z, yaw, inCar: b.r[3] || null };
    if (!rook.inCar) people.push({ id: 'rook', look: 'm:king', colour: null, prop: null, x, z, yaw, gaze: null, pose: null, important: true });
  }
  const cars = [];
  for (const c of b.cars) {
    const was = a.cars.find((x) => x[0] === c[0]) || c;
    const [x, z, yaw] = mix(was.slice(1), c.slice(1), k);
    const real = sim.s.cars[c[0]] || KNOWN.get(c[0]);
    const step = Math.max(0.05, b.t - a.t);
    if (real) cars.push({ ...real, x, z, yaw, speed: Math.hypot(c[1] - was[1], c[2] - was[2]) / step, kneel: false, driver: c[0] === rook?.inCar ? 'rook' : null });
  }
  const [px, pz, pyaw] = mix(a.p, b.p, k);
  const [cx, cz, cyaw] = mix(a.c, b.c, k);
  return { people, cars, rook, clock: lerp(a.clock, b.clock, k), player: { x: px, z: pz, yaw: pyaw, inCar: b.p[3] === 1, hidden: b.p[4] === 1 }, cab: { x: cx, z: cz, yaw: cyaw }, items: { pouch: b.it && !['player', 'vane'].includes(b.it[2]) ? { x: b.it[0], z: b.it[1], holder: b.it[2], loose: b.it[2] === null, sealed: true, onTable: true } : null, page: null, glow: null }, pouchAt: b.it, bench: true, filming: sim.s.cameras.lou };
}
const KNOWN = new Map();
export const remember = (sim) => { for (const c of Object.values(sim.s.cars)) if (!KNOWN.has(c.id) || KNOWN.get(c.id).kind !== c.kind) KNOWN.set(c.id, { id: c.id, kind: c.kind, colour: c.colour, plate: c.plate, len: c.len, width: c.width, unit: c.unit }); };

export function createReplay({ renderer, scene, cast, vehicles, crowd, world, atmosphere, sound }) {
  const cams = [new THREE.PerspectiveCamera(52, 1, 0.3, 2500), new THREE.PerspectiveCamera(46, 1, 0.3, 2500)];
  cams[0].layers.enable(HIDDEN_LAYER);
  const sheet = document.createElement('canvas');
  const g = sheet.getContext('2d');
  const want = new THREE.Vector3();
  const look = new THREE.Vector3();
  const tag = new THREE.Vector3();
  const halves = [0, 1].map(() => Object.assign(document.createElement('canvas'), { width: 640, height: 720 }));
  const looks = [new THREE.Vector3(), new THREE.Vector3()];
  let state = null;

  function start(sim, { done }) {
    const m = chooseMoments(sim.clips);
    if (!m || sim.frames.length < 10) return false;
    const frames = sim.frames;
    const window = (c, before, length) => {
      const from = clamp(c.t - before, frames[0].t, Math.max(frames[0].t, frames[frames.length - 1].t - length));
      return { from, length, mark: c.t - from };
    };
    const lines = (win) => sim.lines.filter((l) => l.t >= win.from - 0.4 && l.t < win.from + win.length + 0.2);
    const left = window(m.rook, HIS - 1.1, HIS);
    const right = window(m.truth, YOURS - 2.4, YOURS);
    state = { sim, frames, m, left, right, said: [lines(left), lines(right)], tags: [null, null], t: 0, done, cut: [true, true], recorder: null };
    sheet.width = 1280;
    sheet.height = 720;
    return true;
  }

  function pose(view, dt, focus) {
    cast.sync({ ...view, focus }, dt); // people are only drawn near whoever the picture is about
    const car = vehicles.player;
    if (car?.mesh) {
      const at = view.player.inCar ? view.player : view.cab;
      car.mesh.visible = true;
      car.mesh.position.set(at.x, GROUND, at.z);
      car.mesh.rotation.set(0, at.yaw, 0);
    }
    const you = crowd.player;
    if (you?.mesh) {
      you.mesh.visible = !view.player.inCar && !view.player.hidden;
      you.mesh.position.set(view.player.x, GROUND, view.player.z);
      you.mesh.rotation.y = view.player.yaw;
    }
  }

  // Whoever the left half is about: Rook, another Player, a passenger in your cab, or the nearest police car.
  function subject(view) {
    const by = state.m.rook.by;
    if (!by) return view.rook;
    const p = view.people.find((q) => q.id === by);
    if (p) return p;
    const at = view.player.inCar ? view.player : view.cab;
    if (by !== 'nypd') return { ...at, inCar: true };
    const car = view.cars.filter((c) => c.kind === 'police' && distXZ(c.x, c.z, at.x, at.z) < 40).sort((a, b) => distXZ(a.x, a.z, at.x, at.z) - distXZ(b.x, b.z, at.x, at.z))[0];
    return car ? { ...car, inCar: true } : { ...at, inCar: true };
  }

  // He gets the camera every Player gets. You get the one a security guard would have.
  function aim(cam, i, view, cut) {
    const r = subject(view);
    if (i === 0 && r) {
      const other = r.inCar ? null : view.people.filter((p) => p.id !== (state.m.rook.by || 'rook') && distXZ(p.x, p.z, r.x, r.z) < 6).sort((a, b) => distXZ(a.x, a.z, r.x, r.z) - distXZ(b.x, b.z, r.x, r.z))[0];
      const yaw = other ? Math.atan2(other.x - r.x, other.z - r.z) : r.yaw;
      const back = r.inCar ? 8.5 : other ? 2.7 : 4.4;
      const side = other ? 1.35 : 0;
      want.set(r.x - Math.sin(yaw) * back - Math.cos(yaw) * side, GROUND + (r.inCar ? 3 : 2.05), r.z - Math.cos(yaw) * back + Math.sin(yaw) * side);
      if (other) look.set(lerp(r.x, other.x, 0.75), GROUND + 1.25, lerp(r.z, other.z, 0.75));
      else look.set(r.x + Math.sin(yaw) * 6, GROUND + 1.4, r.z + Math.cos(yaw) * 6);
    } else {
      const p = view.player;
      const a = state.angle ?? (state.angle = clearAngle(p, view));
      const far = p.inCar ? 9 : 6.2;
      want.set(p.x + Math.sin(a) * far, GROUND + 3, p.z + Math.cos(a) * far);
      const at = view.pouchAt && distXZ(view.pouchAt[0], view.pouchAt[1], p.x, p.z) < 5 ? view.pouchAt : [p.x, p.z];
      look.set((p.x + at[0]) / 2, GROUND + 1.1, (p.z + at[1]) / 2);
    }
    const k = cut ? 1 : 0.12;
    cam.position.lerp(want, k);
    looks[i].lerp(look, k);
    cam.lookAt(looks[i]);
  }

  // From the far side of you, so he is in the back of the shot, not seeing it. Nothing in the way.
  const ray = new THREE.Raycaster();
  function clearAngle(p, view) {
    const r = view.rook;
    const ideal = r && distXZ(r.x, r.z, p.x, p.z) < 60 ? Math.atan2(p.x - r.x, p.z - r.z) + 0.35 : p.yaw + 0.8;
    const solid = [];
    const box = new THREE.Sphere();
    scene.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.visible || o.material.transparent || o.layers.mask !== 1) return;
      const g3 = o.geometry;
      if (!g3.boundingSphere) g3.computeBoundingSphere();
      if (!o.isInstancedMesh && box.copy(g3.boundingSphere).applyMatrix4(o.matrixWorld).distanceToPoint(look.set(p.x, 1, p.z)) > 12) return;
      solid.push(o);
    });
    const targets = [new THREE.Vector3(p.x, GROUND + 1.2, p.z)];
    if (view.pouchAt) targets.push(new THREE.Vector3(view.pouchAt[0], GROUND + 0.95, view.pouchAt[1]));
    const from = new THREE.Vector3();
    const dir = new THREE.Vector3();
    let best = ideal;
    let least = Infinity;
    for (const off of [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2, -2, 2.7, -2.7]) {
      const a = ideal + off;
      let cost = Math.abs(off) * 0.5;
      if (world.resolveCircle(p.x + Math.sin(a) * 6.2, p.z + Math.cos(a) * 6.2, 0.5).hit) cost += 4;
      from.set(p.x + Math.sin(a) * 6.2, GROUND + 3, p.z + Math.cos(a) * 6.2);
      for (const to of targets) {
        dir.copy(to).sub(from);
        ray.far = dir.length() - 0.5;
        ray.set(from, dir.normalize());
        if (ray.intersectObjects(solid, false).length) cost += 2;
      }
      if (cost < least) [least, best] = [cost, a];
      if (cost < 0.3) break;
    }
    return best;
  }

  function draw(dt, elapsed) {
    const s = state;
    if (!s) return false;
    if (s.t === 0) sound.effect('rewind');
    s.t += dt;
    const w = renderer.domElement.width;
    const height = renderer.domElement.height;
    const ratio = renderer.getPixelRatio();
    const half = Math.floor(w / 2 / ratio);
    const H = Math.floor(height / ratio);
    renderer.setScissorTest(true);
    renderer.autoClear = true;
    [s.left, s.right].forEach((win, i) => {
      win.clock = s.frames.length ? clockAt(s.frames, win.from + clamp(i ? s.t - HIS : s.t, 0, win.length)) : 0;
      win.t = i ? clamp(s.t - HIS, 0, YOURS) : clamp(s.t, 0, HIS);
      const moving = i ? s.t > HIS && s.t < SPAN : s.t < HIS;
      if (!moving && (i ? s.t <= HIS || win.drawn : win.drawn > 4)) return; // nothing new on that side
      const view = replayView(s.sim, s.frames, win.from + win.t);
      pose(view, s.cut[i] ? 0 : dt, (!i && subject(view)) || view.player);
      const cam = cams[i];
      cam.aspect = 640 / 720; // the shape it is shown at, whatever the window is
      cam.updateProjectionMatrix();
      aim(cam, i, view, s.cut[i]);
      const cab = view.player.inCar ? view.player : view.cab;
      atmosphere.update(i ? 0 : dt, elapsed, cam, view.player, { cars: view.cars, cab: { ...cab, len: 4.7, width: 2, taxi: true, lit: true }, raining: s.sim.s.rain });
      renderer.setViewport(i * half, 0, half, H);
      renderer.setScissor(i * half, 0, half, H);
      renderer.render(scene, cam);
      s.tags[i] = null;
      if (view.pouchAt) {
        tag.set(view.pouchAt[0], GROUND + 1, view.pouchAt[1]).project(cam);
        if (tag.z < 1 && Math.abs(tag.x) < 0.94 && Math.abs(tag.y) < 0.7) s.tags[i] = [(tag.x + 1) * 320 + i * 640, (1 - tag.y) * 360];
      }
      halves[i].getContext('2d').drawImage(renderer.domElement, i * half * ratio, 0, half * ratio, height, 0, 0, 640, 720);
      win.drawn = (win.drawn || 0) + 1;
      s.cut[i] = false;
    });
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w / ratio, H);
    captions(s);
    if (s.t >= SPAN + HOLD) {
      if (s.recorder?.state === 'recording') s.recorder.stop();
      const { done } = s;
      const keep = s;
      if (!s.ended) {
        s.ended = true;
        done(keep);
      }
    }
    return true;
  }

  function wrap(text, x, y, width, size) {
    const rows = [''];
    for (const word of text.split(' ')) {
      const next = rows[rows.length - 1] ? `${rows[rows.length - 1]} ${word}` : word;
      if (g.measureText(next).width > width && rows[rows.length - 1]) rows.push(word);
      else rows[rows.length - 1] = next;
    }
    rows.forEach((row, i) => g.fillText(row, x, y + (i - (rows.length - 1) / 2) * size * 1.25));
  }

  function captions(s) {
    const act = s.t < HIS ? 0 : 1;
    const over = s.t >= SPAN;
    const font = (size, bold = true) => { g.font = `${bold ? 'bold ' : ''}${size}px "Trebuchet MS", sans-serif`; };
    [s.left, s.right].forEach((win, i) => {
      const x = i * 640;
      const on = act === i;
      if (i && !act) g.fillStyle = '#0a0f2a';
      else {
        g.drawImage(halves[i], x, 0);
        g.fillStyle = `rgba(8,12,34,${on ? 0 : 0.45})`;
      }
      g.fillRect(x, 0, 640, 720);
      g.fillStyle = 'rgba(8,12,34,0.86)';
      g.fillRect(x, 0, 640, 62);
      const colour = i ? '#ffffff' : '#ffd23f';
      const clip = i ? s.m.truth : s.m.rook;
      const done = win.t >= win.mark - 0.15;
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.fillStyle = colour;
      font(25);
      g.fillText(i ? 'WHAT HAPPENED' : `WHAT ${(s.m.rook.name || 'Rook').toUpperCase()} THINK${s.m.rook.by === 'nypd' ? '' : 'S'} HAPPENED`, x + 24, 32, 470);
      g.textAlign = 'right';
      font(21, false);
      g.fillText(formatClock(win.clock), x + 618, 32);
      g.textAlign = 'center';
      if (i && !act) {
        g.fillStyle = 'rgba(255,255,255,0.75)';
        font(28);
        g.fillText(howLongBefore(s.m.apart), x + 320, 350);
        return;
      }

      // The same thing, pointed at on both sides.
      const at = s.tags[i];
      if (at && (on || !i)) {
        const [tx, ty] = at;
        const flash = i && done ? 1 + 0.35 * Math.max(0, 1 - (win.t - win.mark) / 0.7) : 1;
        g.strokeStyle = colour;
        g.lineWidth = 4;
        g.beginPath();
        g.arc(tx, ty, 25 * flash, 0, Math.PI * 2);
        g.stroke();
        const words = i ? (done ? 'POUCH 47: YOUR LIST' : 'POUCH 47: THE REAL LIST') : 'POUCH 47';
        font(20);
        const w = g.measureText(words).width + 24;
        const lx = clamp(tx, x + w / 2 + 12, x + 628 - w / 2);
        g.fillStyle = colour;
        g.fillRect(lx - w / 2, ty - 70, w, 34);
        g.fillStyle = '#0c1130';
        g.fillText(words, lx, ty - 52);
      }

      g.fillStyle = 'rgba(8,12,34,0.86)';
      g.fillRect(x, 580, 640, 140);
      const line = s.said[i].filter((l) => l.who && l.who !== 'Dispatch' && l.t <= win.from + win.t).pop();
      if (line && !(over && i)) {
        font(20, false);
        g.fillStyle = 'rgba(255,255,255,0.88)';
        wrap(`${line.who}: “${line.text}”`, x + 320, 682, 580, 20);
      }
      g.fillStyle = colour;
      if (!i && done) {
        font(40);
        g.fillText(clip.label, x + 320, 624, 600);
      } else if (i && over) {
        font(27);
        g.fillStyle = '#ffd23f';
        wrap(clip.trick || clip.label, x + 320, 650, 590, 27);
      } else {
        font(28);
        g.fillText(i ? (done ? clip.label : howLongBefore(s.m.apart)) : clip.before || clip.label, x + 320, 624, 600);
      }
    });
    g.fillStyle = '#ffd23f';
    g.fillRect(638, 0, 4, 720);
  }

  // Record the composite, not the raw 3D view, so the clip explains itself without the game.
  function record(onReady) {
    if (!state || !sheet.captureStream || !window.MediaRecorder) return false;
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return false;
    const parts = [];
    const rec = new MediaRecorder(sheet.captureStream(30), { mimeType: type, videoBitsPerSecond: 6_000_000 });
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.onstop = () => onReady(new Blob(parts, { type: 'video/webm' }));
    rec.start();
    state.recorder = rec;
    return true;
  }
  const again = () => { if (!state) return; Object.assign(state, { t: 0, cut: [true, true], ended: false, angle: undefined }); state.left.drawn = state.right.drawn = 0; };
  const stop = () => {
    if (state?.recorder?.state === 'recording') state.recorder.stop();
    state = null;
  };
  return { start, draw, stop, again, record, sheet, get active() { return Boolean(state); }, get moments() { return state?.m; } };
}
