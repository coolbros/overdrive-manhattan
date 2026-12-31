// What the city looks like to the people running it: objective markers, planned paths, spawn points,
// and faint traces of evenings that were taken back.

import * as THREE from 'three';
import { ODDITIES } from '../missions/free.js';
import { ROUTE } from '../missions/speedrunner.js';
import { PLACES } from '../places.js';
import { distXZ } from '../util.js';
import { HIDDEN_LAYER } from './mirror.js';
import { glint } from './props.js';

const Y = 0.3;
const hidden = (o) => {
  o.traverse((m) => m.layers.set(HIDDEN_LAYER));
  return o;
};

// The thing the enemy's marker is attached to, as a point in the world.
export function markerOf(sim) {
  const s = sim.s;
  const m = s.mission;
  if (!m) return null;
  if (m.marker && s.items[m.marker]) {
    const w = sim.items.where(m.marker);
    if (w) return { ...w, y: s.items[m.marker].holder ? 2.5 : 1.75, label: 'STEAL', what: m.marker };
  }
  if (m.goal && Array.isArray(m.goal)) return { x: m.goal[0], z: m.goal[1], y: 3, label: 'GO' };
  const r = s.people.rook;
  const c = r?.inCar ? s.cars[r.inCar] : r;
  const end = c?.path?.[c.path.length - 1];
  return end && !r.out ? { x: end[0], z: end[1], y: 3, label: 'GO' } : null;
}

export function createGlasses(scene) {
  const group = new THREE.Group();
  group.name = 'infrastructure';
  scene.add(group);

  const marker = new THREE.Group();
  const gold = new THREE.MeshBasicMaterial({ color: 0xffd23f, toneMapped: false });
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.34), gold);
  gem.scale.y = 1.5;
  const halo = glint(0xffd23f, 1.9);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 40, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, depthWrite: false }));
  column.position.y = 20.5;
  marker.add(gem, halo, column);
  group.add(hidden(marker));

  const lineMat = (color, opacity) => new THREE.LineBasicMaterial({ color, transparent: true, opacity, toneMapped: false });
  const path = new THREE.Line(new THREE.BufferGeometry(), lineMat(0xffd23f, 0.95));
  path.frustumCulled = false;
  group.add(hidden(path));
  const trails = new THREE.Group();
  group.add(trails);
  let trailKey = '';
  const posts = new THREE.Group();
  group.add(posts);
  const odd = new Map();
  for (const o of ODDITIES) {
    const g = new THREE.Group();
    const s = glint(0x9ff5ff, 2.2);
    s.position.y = 2.4;
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.24, 6), new THREE.MeshBasicMaterial({ color: 0x9ff5ff, side: THREE.DoubleSide, transparent: true, opacity: 0.85, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    g.add(s, ring);
    g.position.set(o.x, Y + 0.08, o.z);
    odd.set(o.id, g);
    group.add(hidden(g));
  }

  const line = (pts, color, opacity, y) => {
    const g = new THREE.BufferGeometry().setFromPoints(pts.map(([x, z]) => new THREE.Vector3(x, Y + y, z)));
    const l = new THREE.Line(g, lineMat(color, opacity));
    l.frustumCulled = false;
    return l;
  };

  function rebuild(sim) {
    const key = `${sim.meta.timelines.length}:${sim.meta.attempt}:${sim.s.mission?.id}`;
    if (key === trailKey) return;
    trailKey = key;
    trails.clear();
    posts.clear();
    sim.meta.timelines.forEach((t, i) => {
      const age = sim.meta.timelines.length - i;
      const mine = t.trail.map((q) => [q[0], q[1]]);
      const his = t.trail.filter((q) => q[2] !== null).map((q) => [q[2], q[3]]);
      if (mine.length > 1) trails.add(line(mine, 0x66e0ff, 0.65 / age, 0.12));
      if (his.length > 1) trails.add(line(his, 0xff5a8a, 0.75 / age, 0.16));
      const cross = new THREE.Group();
      for (const a of [0.785, -0.785]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.3), new THREE.MeshBasicMaterial({ color: 0xff5a8a, toneMapped: false }));
        bar.rotation.y = a;
        cross.add(bar);
      }
      cross.position.set(t.x, Y + 0.12, t.z);
      trails.add(cross);
    });
    hidden(trails);
    if (sim.s.mission?.id === 'speedrunner') {
      posts.add(line(Object.values(ROUTE), 0xb58cff, 0.95, 0.2));
      hidden(posts);
    }
  }

  function update(sim, elapsed) {
    rebuild(sim);
    const m = markerOf(sim);
    marker.visible = Boolean(m);
    if (m) {
      marker.position.set(m.x, Y + m.y + Math.sin(elapsed * 3) * 0.07, m.z);
      gem.rotation.y = elapsed * 2;
    }
    const s = sim.s;
    const r = s.people.rook || s.people.vex;
    const mover = r?.inCar ? s.cars[r.inCar] : r;
    const pts = mover?.path ? [[mover.x, mover.z], ...mover.path.slice(mover.pi)] : null;
    path.visible = Boolean(pts && pts.length > 1 && !r.out);
    if (path.visible) {
      path.geometry.dispose();
      path.geometry = new THREE.BufferGeometry().setFromPoints(pts.map(([x, z]) => new THREE.Vector3(x, Y + 0.25, z)));
    }
    for (const [id, g] of odd) {
      g.visible = !sim.meta.found.includes(id) && distXZ(g.position.x, g.position.z, s.player.x, s.player.z) < 260;
      g.rotation.y = elapsed * 0.5;
    }
  }

  // Names above heads, and the reason each person is standing there.
  function labels(sim, camera, width, height) {
    const s = sim.s;
    const v = new THREE.Vector3();
    const out = [];
    const put = (x, y, z, html, kind) => {
      v.set(x, y, z).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return;
      out.push({ x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height, html, kind });
    };
    for (const p of Object.values(s.people)) {
      if (p.out || p.away || p.transit || p.inCar || distXZ(p.x, p.z, s.player.x, s.player.z) > 48) continue;
      const role = p.id === 'rook' || p.id === 'vex' ? 'PLAYER' : p.awake ? 'AWAKE' : p.remembers ? 'REMEMBERS' : 'RESIDENT';
      put(p.x, 2.7, p.z, [p.name, role, p.path ? `WALK → ${PLACES[p.place]?.name || '?'}` : p.doing || 'IDLE'], role === 'PLAYER' ? 'enemy' : role === 'RESIDENT' ? '' : 'awake');
    }
    for (const t of sim.meta.timelines) if (distXZ(t.x, t.z, s.player.x, s.player.z) < 120) put(t.x, 1.6, t.z, [`TIMELINE ${t.attempt}`, 'DISCARDED', t.reason], 'enemy');
    const m = markerOf(sim);
    if (m && distXZ(m.x, m.z, s.player.x, s.player.z) < 220) put(m.x, m.y + 1.2, m.z, [m.label, 'OBJECTIVE', `${Math.round(distXZ(m.x, m.z, s.people.rook?.x ?? m.x, s.people.rook?.z ?? m.z))} m FROM ROOK`], 'gold');
    for (const o of ODDITIES) if (!sim.meta.found.includes(o.id) && distXZ(o.x, o.z, s.player.x, s.player.z) < 70) put(o.x, 3, o.z, [o.title, 'DUPLICATE?', ''], 'odd');
    return out.slice(0, 18);
  }
  return { update, labels, group };
}
