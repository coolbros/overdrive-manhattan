// The look of the place: working billboards, gold in the windows, and cabs that are properly yellow.
// Nothing here changes the shape of the city. It repaints what the world builder made.

import * as THREE from 'three';
import { soft } from './props.js';

const ADS = [
  ['MORROW FM', 'It is warm, it is blue', '#0b1f6b', '#ffd02e'],
  ['BLUEBIRD', 'We will get your name wrong', '#1b57d6', '#ffffff'],
  ['HOTEL MARLOWE', 'Quiet rooms. Quieter lifts.', '#7a1230', '#ffd9a0'],
  ['NINE HUNDRED', 'The musical. Again tonight.', '#ff5a1f', '#fff4d0'],
  ['KOFI’S', 'Hot dogs, no questions', '#ffc21a', '#a11222'],
  ['ONE ASTOR', 'Your money remembers you', '#0d5a50', '#d9fff0'],
  ['LOST?', 'Ask a cab', '#ffd02e', '#101838'],
  ['TKTS', 'Seats behind a pillar', '#c4122f', '#ffffff'],
];
const COLS = 2;
const ROWS = 5; // four rows of adverts, and one of plain colours for tubes and trim
const PLAIN = { red: '#ff3b30', white: '#fff1d0', amber: '#ffb52e', blue: '#3f8cff', green: '#3fe08a', pink: '#ff5fa8', cyan: '#5fe3ff', gold: '#ffc83d', yellow: '#ffd02e', orange: '#ff8a2e', purple: '#a06bff' };
const NAMES = Object.keys(PLAIN);

function sheet() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1280;
  const g = c.getContext('2d');
  const w = c.width / COLS;
  const h = c.height / ROWS;
  ADS.forEach(([name, line, back, front], i) => {
    const x = (i % COLS) * w;
    const y = Math.floor(i / COLS) * h;
    g.fillStyle = back;
    g.fillRect(x, y, w, h);
    g.fillStyle = front;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = 120;
    do g.font = `700 ${(size -= 4)}px "Arial Narrow", "Trebuchet MS", sans-serif`; while (g.measureText(name).width > w * 0.88);
    g.fillText(name, x + w / 2, y + h * 0.42);
    size = 44;
    do g.font = `${(size -= 2)}px "Trebuchet MS", sans-serif`; while (g.measureText(line).width > w * 0.86);
    g.fillText(line, x + w / 2, y + h * 0.78);
  });
  NAMES.forEach((n, i) => {
    g.fillStyle = PLAIN[n];
    g.fillRect((i * c.width) / NAMES.length, h * 4, c.width / NAMES.length + 1, h);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  // The same adverts end to end, for the screens that run round a corner.
  const r = document.createElement('canvas');
  r.width = 4096;
  r.height = 256;
  ADS.forEach((_, i) => r.getContext('2d').drawImage(c, (i % COLS) * w, Math.floor(i / COLS) * h, w, h, i * 512, 0, 512, 256));
  const ribbon = new THREE.CanvasTexture(r);
  ribbon.colorSpace = THREE.SRGBColorSpace;
  ribbon.wrapS = THREE.RepeatWrapping;
  ribbon.anisotropy = 4;
  return { map: t, ribbon };
}

// Unroll a screen that goes round a corner: how far along it each corner post is, in metres.
function unroll(p, tris) {
  const posts = new Map();
  const key = (i) => `${p.getX(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
  const post = (i) => {
    const k = key(i);
    if (!posts.has(k)) posts.set(k, { x: p.getX(i), z: p.getZ(i), to: new Set() });
    return k;
  };
  const faces = [];
  const [a, b, c] = [0, 0, 0].map(() => new THREE.Vector3());
  for (const i of tris) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1).sub(a);
    c.fromBufferAttribute(p, i + 2).sub(a);
    const n = b.cross(c);
    if (Math.abs(n.y) > n.length() * 0.5) continue; // the thin top and bottom
    const ks = [0, 1, 2].map((k) => post(i + k));
    for (const [q, r] of [[0, 1], [1, 2], [2, 0]]) if (ks[q] !== ks[r]) { posts.get(ks[q]).to.add(ks[r]); posts.get(ks[r]).to.add(ks[q]); }
    faces.push({ i, ks, rx: n.z, rz: -n.x });
  }
  if (!faces.length) return null;
  const walk = (from) => {
    const d = new Map([[from, 0]]);
    const todo = [from];
    while (todo.length) {
      const k = todo.shift();
      const o = posts.get(k);
      for (const m of o.to) {
        const q = posts.get(m);
        const far = d.get(k) + Math.hypot(q.x - o.x, q.z - o.z);
        if (far < (d.get(m) ?? Infinity) - 1e-4) { d.set(m, far); todo.push(m); }
      }
    }
    return d;
  };
  const end = (d) => [...d].reduce((x, y) => (y[1] > x[1] ? y : x));
  const d = walk(end(walk(posts.keys().next().value))[0]);
  const long = end(d)[1];
  // Which way does it read? Ask the widest face, and leave out any face that disagrees.
  const way = (f) => {
    const [q, r] = f.ks[0] !== f.ks[1] ? [f.ks[0], f.ks[1]] : [f.ks[1], f.ks[2]];
    const s = posts.get(q);
    const e = posts.get(r);
    return Math.sign(((e.x - s.x) * f.rx + (e.z - s.z) * f.rz) * (d.get(r) - d.get(q)));
  };
  let vote = 0;
  for (const f of faces) vote += way(f) * Math.hypot(f.rx, f.rz);
  const along = new Map();
  for (const f of faces) {
    if (way(f) !== Math.sign(vote) || f.ks.some((k) => !d.has(k))) continue;
    f.ks.forEach((k, j) => along.set(f.i + j, vote > 0 ? d.get(k) : long - d.get(k)));
  }
  return { along, long };
}

// Give every lit panel its own artwork. The models have no texture coordinates, so work out which
// triangles belong to the same panel and lay one advert across each.
function hang(mesh, matName, seed) {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const p = g.attributes.position;
  const parent = new Map();
  const find = (k) => {
    while (parent.get(k) !== k) k = parent.get(k);
    return k;
  };
  const keyOf = (i) => `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
  const keys = [];
  for (let i = 0; i < p.count; i++) {
    keys.push(keyOf(i));
    if (!parent.has(keys[i])) parent.set(keys[i], keys[i]);
  }
  for (let i = 0; i < p.count; i += 3) {
    for (const j of [i + 1, i + 2]) {
      const a = find(keys[i]);
      const b = find(keys[j]);
      if (a !== b) parent.set(a, b);
    }
  }
  const panels = new Map();
  for (let i = 0; i < p.count; i += 3) {
    const k = find(keys[i]);
    if (!panels.has(k)) panels.set(k, []);
    panels.get(k).push(i);
  }
  const uv = new Float32Array(p.count * 2);
  const [a, b, c, n, e] = [0, 0, 0, 0, 0].map(() => new THREE.Vector3());
  const plain = Math.max(0, NAMES.findIndex((x) => matName.includes(x)));
  let number = seed;
  const bent = []; // triangles that belong on the ribbon
  for (const tris of panels.values()) {
    const box = new THREE.Box3();
    for (const i of tris) for (let k = 0; k < 3; k++) box.expandByPoint(a.fromBufferAttribute(p, i + k));
    const size = box.getSize(new THREE.Vector3());
    const wide = Math.hypot(size.x, size.z);
    // Curved screens would smear the lettering round the corner. Those get plain colour.
    const facings = new Set();
    for (const i of tris) {
      a.fromBufferAttribute(p, i);
      n.crossVectors(b.fromBufferAttribute(p, i + 1).sub(a), e.fromBufferAttribute(p, i + 2).sub(a)).normalize();
      facings.add(`${n.x.toFixed(1)}${n.y.toFixed(1)}${n.z.toFixed(1)}`);
    }
    const advert = facings.size < 9 && size.y > 2.2 && wide > 3.5 && wide / size.y < 5 && size.y / wide < 2.4;
    const ad = number++ % ADS.length;
    const roll = facings.size >= 9 && size.y > 2.2 && wide > 5 ? unroll(p, tris) : null;
    if (roll) {
      const each = roll.long / Math.max(1, Math.round(roll.long / (size.y * 2)));
      for (const i of tris) {
        if (!roll.along.has(i)) continue;
        bent.push(i);
        for (let k = 0; k < 3; k++) {
          uv[(i + k) * 2] = (ad + roll.along.get(i + k) / each) / ADS.length;
          uv[(i + k) * 2 + 1] = 0.02 + ((p.getY(i + k) - box.min.y) / size.y) * 0.96;
        }
      }
    }
    for (const i of tris) {
      if (roll?.along.has(i)) continue;
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      n.crossVectors(b.sub(a), e.copy(c).sub(a));
      const face = Math.abs(n.y) < n.length() * 0.5;
      const right = new THREE.Vector3(n.z, 0, -n.x).normalize();
      // How far along the panel this corner is, measured so the writing always reads left to right.
      const corners = [box.min, box.max].flatMap((q) => [box.min, box.max].map((r) => q.x * right.x + r.z * right.z));
      const lo = Math.min(...corners);
      const hi = Math.max(...corners);
      for (let k = 0; k < 3; k++) {
        a.fromBufferAttribute(p, i + k);
        const j = (i + k) * 2;
        if (!advert || !face) {
          uv[j] = (plain + 0.5) / NAMES.length;
          uv[j + 1] = 0.5 / ROWS;
          continue;
        }
        const u = hi - lo > 0.01 ? (a.x * right.x + a.z * right.z - lo) / (hi - lo) : 0.5;
        const v = (a.y - box.min.y) / size.y;
        uv[j] = ((ad % COLS) + 0.01 + u * 0.98) / COLS;
        uv[j + 1] = 1 - (Math.floor(ad / COLS) + 1 - (0.02 + v * 0.96)) / ROWS;
      }
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  mesh.geometry = g;
  if (!bent.length) return null;
  const lift = (attribute, n) => new THREE.BufferAttribute(Float32Array.from(bent.flatMap((i) => [0, 1, 2].flatMap((k) => Array.from({ length: n }, (_, j) => attribute.array[(i + k) * n + j])))), n);
  const strip = new THREE.BufferGeometry();
  strip.setAttribute('position', lift(p, 3));
  strip.setAttribute('uv', lift(g.attributes.uv, 2));
  // Fold the originals away, so nothing is drawn twice.
  const flat = p.clone();
  for (const i of bent) for (let k = 1; k < 3; k++) flat.setXYZ(i + k, p.getX(i), p.getY(i), p.getZ(i));
  g.setAttribute('position', flat);
  return strip;
}

export function lightTheSigns(scene) {
  const root = scene.getObjectByName('manhattan_landmarks');
  if (!root) return 0;
  const { map, ribbon } = sheet();
  const glow = new THREE.MeshBasicMaterial({ map, color: 0xd8d8d8 });
  glow.name = 'local-adverts';
  const screen = new THREE.MeshBasicMaterial({ map: ribbon, color: 0xd8d8d8 });
  screen.name = 'local-ribbon';
  const strips = [];
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material) || !o.material.map?.isCanvasTexture) return;
    if (o.geometry.attributes.position.count > 60000) return;
    const strip = hang(o, o.material.name.toLowerCase(), n * 3);
    o.material = glow;
    if (strip) strips.push([o, strip]);
    n++;
  });
  for (const [o, strip] of strips) {
    const m = new THREE.Mesh(strip, screen);
    m.name = 'wraparound-screen';
    // The adverts slide past, slowly enough to read.
    m.onBeforeRender = () => { ribbon.offset.x = (performance.now() / 160000) % 1; };
    o.add(m);
  }
  return n;
}

// The old map floats a flat awning over every shop, facing any which way. Here a shop is a small lit
// sign squared to the street and a warm patch of pavement.
export function openShops(scene, venues) {
  const root = scene.getObjectByName('manhattan_venues');
  if (!root) return;
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.549);
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const was = new THREE.Quaternion();
  const size = new THREE.Vector3();
  for (const o of root.children) {
    if (!o.isInstancedMesh || !o.instanceColor || o.material.map) continue;
    o.geometry.computeBoundingBox();
    const box = o.geometry.boundingBox;
    if (Math.abs(box.min.y + box.max.y) < 1) {
      o.visible = false; // the awnings are centred on themselves; the signs stand on the ground
      continue;
    }
    o.material = new THREE.MeshBasicMaterial({ color: 0xcfcfcf });
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      m.decompose(at, was, size);
      o.setMatrixAt(i, m.compose(at, turn, size.set(0.55, 1, 0.55)));
    }
    o.instanceMatrix.needsUpdate = true;
  }
  const flat = new THREE.PlaneGeometry(1, 1);
  flat.rotateX(-Math.PI / 2);
  const pool = new THREE.MeshBasicMaterial({ map: soft(), color: 0xff9a3c, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const spill = new THREE.InstancedMesh(flat, pool, venues.length);
  venues.forEach((v, i) => spill.setMatrixAt(i, m.compose(at.set(v.sidewalkX ?? v.x, 0.33, v.sidewalkZ ?? v.z), turn, size.set(11, 1, 8))));
  spill.renderOrder = 2;
  spill.computeBoundingSphere();
  root.add(spill);
}

// Every lit window goes gold, some deeper than others. A few stay blue: somebody has the television on.
export function goldenWindows(scene) {
  const done = new Set();
  scene.getObjectByName('manhattan_chunks')?.traverse((o) => {
    const t = o.material?.emissiveMap;
    if (!t?.image?.getContext || done.has(t)) return;
    done.add(t);
    const g = t.image.getContext('2d');
    const img = g.getImageData(0, 0, t.image.width, t.image.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const [r, green, b] = [d[i], d[i + 1], d[i + 2]];
      const light = Math.min(1, (Math.max(r, green, b) / 255) * 1.55);
      if (light < 0.1) continue;
      const blue = b > r * 1.12;
      const deep = green < r * 0.8 ? 0.8 : 1;
      d[i] = 255 * light * (blue ? 0.42 : 1);
      d[i + 1] = 255 * light * (blue ? 0.62 : 0.66 * deep);
      d[i + 2] = 255 * light * (blue ? 0.95 : 0.25 * deep);
    }
    g.putImageData(img, 0, 0);
    t.needsUpdate = true;
  });
}

// ------------------------------------------------------------------ cars

const sprayed = new WeakMap();
export function respray(rig, { taxi = false, url = '' } = {}) {
  if (!/pf_|mint_/.test(url)) return;
  rig.mesh.traverse((o) => {
    const m = o.material;
    if (!o.isMesh || Array.isArray(m) || !m?.isMeshStandardMaterial || !m.map) return;
    if (!sprayed.has(m)) {
      const c = m.clone();
      c.metalness = 0.25;
      c.roughness = 0.36;
      if (taxi) {
        // The paint glows a little, so a cab reads as a cab from three blocks away.
        c.color.setHex(0xffe08a);
        c.emissive.setHex(0xffa800);
        c.emissiveMap = m.map;
        c.emissiveIntensity = 0.42;
      }
      sprayed.set(m, c);
    }
    o.material = sprayed.get(m);
  });
}
