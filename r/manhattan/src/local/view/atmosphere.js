// Steam, rain, light smeared down wet asphalt, and lit roof signs. All instanced, so a busy street
// costs a handful of draw calls.

import * as THREE from 'three';
import { hashString } from '../util.js';
import { glint, soft } from './props.js';

const GROUND = 0.3;
const STREAKS = 220;
const PUFFS = 90;
const SIGNS = 48;
const RAIN = 700;

function streakTexture() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(32, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 32; x++) {
      const v = y / 127; // strongest just under the light, then broken up by the road surface
      const u = (x - 15.5) / 15.5;
      const ripple = 0.72 + 0.28 * Math.sin(y * 0.55 + Math.sin(y * 0.21) * 3);
      const a = Math.max(0, 1 - Math.abs(u) ** 1.6) * Math.min(1, v * 9) * (1 - v) ** 1.5 * ripple;
      const i = (y * 32 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  return t;
}

export function createAtmosphere({ scene, world, streets, vehicles }) {
  const group = new THREE.Group();
  group.name = 'local-atmosphere';
  scene.add(group);
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();

  // Reflections: a flat smear on the road from under each light towards the camera.
  const strip = new THREE.PlaneGeometry(1, 1);
  strip.rotateX(-Math.PI / 2);
  strip.translate(0, 0, 0.5);
  const streakMat = new THREE.MeshBasicMaterial({ map: streakTexture(), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const streaks = new THREE.InstancedMesh(strip, streakMat, STREAKS);
  streaks.frustumCulled = false;
  streaks.renderOrder = 3;
  for (let i = 0; i < STREAKS; i++) streaks.setColorAt(i, col.set(0xffffff));
  group.add(streaks);

  // Cabs announce themselves.
  const signGeo = new THREE.BoxGeometry(0.62, 0.17, 0.24);
  const signMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const signs = new THREE.InstancedMesh(signGeo, signMat, SIGNS);
  signs.frustumCulled = false;
  for (let i = 0; i < SIGNS; i++) signs.setColorAt(i, col.set(0xffd257));
  group.add(signs);

  const puffGeo = new THREE.PlaneGeometry(1, 1);
  const puffs = new THREE.InstancedMesh(puffGeo, new THREE.MeshBasicMaterial({ map: soft(), color: 0xaab6da, transparent: true, opacity: 0.13, depthWrite: false }), PUFFS);
  puffs.frustumCulled = false;
  puffs.renderOrder = 4;
  group.add(puffs);
  const grateGeo = new THREE.CircleGeometry(0.42, 20);
  grateGeo.rotateX(-Math.PI / 2);
  const grateMesh = new THREE.InstancedMesh(grateGeo, new THREE.MeshStandardMaterial({ color: 0x14171f, roughness: 0.5, metalness: 0.6 }), 10);
  grateMesh.frustumCulled = false;
  group.add(grateMesh);

  // One manhole per junction or so, always the same ones.
  const grates = streets.nodes.filter((n) => hashString(`g${n.id}`) % 3 === 0).map((n) => {
    const e = streets.edges[n.out[0] ?? n.in[0]];
    const [ax, az] = e.pts[0];
    const [bx, bz] = e.pts[1];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const d = Math.min(len * 0.5, 9 + (hashString(`d${n.id}`) % 12));
    return { x: ax + ((bx - ax) / len) * d, z: az + ((bz - az) / len) * d, seed: (hashString(`s${n.id}`) % 100) / 100 };
  });

  const lamps = (world.props?.streetlights || []).filter((r) => Number.isFinite(r[0])).map((r) => [r[0], r[1]]);
  const lampCells = new Map();
  for (const l of lamps) {
    const k = `${Math.floor(l[0] / 60)},${Math.floor(l[1] / 60)}`;
    if (!lampCells.has(k)) lampCells.set(k, []);
    lampCells.get(k).push(l);
  }

  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new Float32Array(RAIN * 6);
  const drops = Array.from({ length: RAIN }, () => [Math.random() * 44 - 22, Math.random() * 16, Math.random() * 44 - 22, 15 + Math.random() * 7]);
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x9fb4e8, transparent: true, opacity: 0.34, depthWrite: false }));
  rain.frustumCulled = false;
  rain.visible = false;
  group.add(rain);

  const booms = [];
  function boom(x, z) {
    const g = new THREE.Group();
    g.position.set(x, GROUND + 1.2, z);
    const parts = [];
    for (let i = 0; i < 16; i++) {
      const s = glint(i % 3 ? 0xff8a2b : 0xffe3a0, 1);
      s.userData.v = [(Math.random() - 0.5) * 11, Math.random() * 9, (Math.random() - 0.5) * 11];
      parts.push(s);
      g.add(s);
    }
    const light = new THREE.PointLight(0xff9a4a, 320, 60, 1.6);
    g.add(light);
    scene.add(g);
    booms.push({ g, parts, light, t: 0 });
  }

  let grateSet = [];
  let grateAt = -9;
  let lampSet = [];

  function update(dt, elapsed, camera, focus, { cars, cab, raining }) {
    let n = 0;
    const cam = camera.position;
    const smear = (x, y, z, hex, width, strength) => {
      if (n >= STREAKS) return;
      const dx = cam.x - x;
      const dz = cam.z - z;
      const d = Math.hypot(dx, dz);
      if (d > 150 || d < 3) return;
      // Where a mirror-flat road would show this light, and how far the smear runs from there.
      const mid = (d * y) / (y + Math.max(0.8, cam.y));
      const len = Math.min(d * 0.55, 1.6 + d * 0.1 + y * 0.9);
      const start = Math.max(0, mid - len * 0.35);
      pos.set(x + (dx / d) * start, GROUND + 0.035, z + (dz / d) * start);
      quat.setFromAxisAngle(up, Math.atan2(dx, dz));
      scl.set(width, 1, len);
      streaks.setMatrixAt(n, m4.compose(pos, quat, scl));
      streaks.setColorAt(n, col.set(hex).multiplyScalar(strength * Math.max(0.15, 1 - d / 150)));
      n++;
    };
    let sg = 0;
    // Just larger than the sign each model already has, so that one lights up. Your cab's sits further back.
    const sign = (c, lit, own = false) => {
      if (sg >= SIGNS) return;
      const height = own ? 1.7 : 1.59;
      const back = own ? 0.35 : 0.055;
      pos.set(c.x - Math.sin(c.yaw) * back, GROUND + height, c.z - Math.cos(c.yaw) * back);
      quat.setFromAxisAngle(up, c.yaw);
      signs.setMatrixAt(sg, m4.compose(pos, quat, own ? scl.set(1.26, 0.96, 1.12) : scl.set(1.04, 0.9, 1.02)));
      signs.setColorAt(sg, col.set(lit ? 0xffd257 : 0x4b3a14));
      sg++;
      if (lit) smear(c.x, height, c.z, 0xffb62e, 1.1, 0.7);
    };
    const car = (c, hl, hw) => {
      const fx = Math.sin(c.yaw);
      const fz = Math.cos(c.yaw);
      const facing = fx * (cam.x - c.x) + fz * (cam.z - c.z) > 0;
      for (const side of [-0.7, 0.7]) {
        const k = facing ? hl : -hl;
        smear(c.x + fx * k + fz * side * hw, 0.7, c.z + fz * k - fx * side * hw, facing ? 0xffe9c4 : 0xff2a35, facing ? 0.8 : 0.6, facing ? 1 : 0.85);
      }
    };
    for (const c of vehicles.traffic) {
      if (!c.active || !c.mesh.visible) continue;
      const d2 = (c.x - cam.x) ** 2 + (c.z - cam.z) ** 2;
      if (d2 > 19000) continue;
      car(c, c.dims.halfL, c.dims.halfW);
      if (c.kind === 'taxi') sign(c, (c.phase * 10) % 10 < 6.5);
    }
    for (const c of cars) {
      if (c.kind === 'bike') continue;
      car(c, c.len / 2, c.width / 2);
      if (c.kind === 'taxi') sign(c, !c.driver);
    }
    if (cab) {
      car(cab, cab.len / 2, cab.width / 2);
      if (cab.taxi) sign(cab, cab.lit, cab.own);
    }

    if (elapsed - grateAt > 0.6) {
      grateAt = elapsed;
      grateSet = grates.map((g) => [g, (g.x - focus.x) ** 2 + (g.z - focus.z) ** 2]).filter((g) => g[1] < 22000).sort((a, b) => a[1] - b[1]).slice(0, 10).map((g) => g[0]);
      lampSet = [];
      const cx = Math.floor(focus.x / 60);
      const cz = Math.floor(focus.z / 60);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) lampSet.push(...(lampCells.get(`${cx + i},${cz + j}`) || []));
      lampSet = lampSet.slice(0, 46);
    }
    for (const l of lampSet) smear(l[0], 7.4, l[1], 0xffc777, 1.5, 0.5);
    streaks.count = n;
    streaks.instanceMatrix.needsUpdate = true;
    if (streaks.instanceColor) streaks.instanceColor.needsUpdate = true;
    signs.count = sg;
    signs.instanceMatrix.needsUpdate = true;
    if (signs.instanceColor) signs.instanceColor.needsUpdate = true;

    let p = 0;
    grateSet.forEach((g, i) => {
      grateMesh.setMatrixAt(i, m4.makeTranslation(g.x, GROUND + 0.03, g.z));
      for (let k = 0; k < 9 && p < PUFFS; k++, p++) {
        const life = (elapsed * 0.17 + g.seed + k / 9) % 1;
        const size = 0.7 + life * 3.6;
        pos.set(g.x + Math.sin(life * 5 + k) * 0.35 + life * 1.5, GROUND + 0.2 + life * 5.4, g.z + Math.cos(life * 4 + k * 2) * 0.35);
        scl.setScalar(size * Math.min(1, (1 - life) * 3.2) * Math.min(1, life * 8));
        puffs.setMatrixAt(p, m4.compose(pos, camera.quaternion, scl));
      }
    });
    grateMesh.count = grateSet.length;
    grateMesh.instanceMatrix.needsUpdate = true;
    puffs.count = p;
    puffs.instanceMatrix.needsUpdate = true;

    rain.visible = raining;
    if (raining) {
      drops.forEach((d, i) => {
        d[1] -= d[3] * dt;
        if (d[1] < 0) d[1] += 16;
        const x = cam.x + d[0];
        const y = GROUND + d[1];
        const z = cam.z + d[2];
        rainPos.set([x, y, z, x + 0.05, y + 0.5, z], i * 6);
      });
      rainGeo.attributes.position.needsUpdate = true;
    }

    for (let i = booms.length - 1; i >= 0; i--) {
      const b = booms[i];
      b.t += dt;
      for (const s of b.parts) {
        const [vx, vy, vz] = s.userData.v;
        s.position.set(vx * b.t, vy * b.t - 3 * b.t * b.t, vz * b.t);
        s.scale.setScalar(1.6 + b.t * 5);
        s.material.opacity = Math.max(0, 1 - b.t / 1.7);
      }
      b.light.intensity = Math.max(0, 320 * (1 - b.t * 1.4));
      if (b.t > 1.8) {
        scene.remove(b.g);
        booms.splice(i, 1);
      }
    }
  }
  return { update, boom, group, streaks };
}
