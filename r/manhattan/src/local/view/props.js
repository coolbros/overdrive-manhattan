// Small hand-built objects: a bicycle you can recognise from a block away, a pouch, a table, a camera.

import * as THREE from 'three';
import { PLACES } from '../places.js';

const GROUND = 0.3;
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...extra });
const glowMat = (color, k = 1.6) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: k, roughness: 0.4 });
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const tube = (r, len, m, seg = 8) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), m);
const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };

let softTexture = null;
export function soft() {
  if (softTexture) return softTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  softTexture = new THREE.CanvasTexture(c);
  return softTexture;
}
export const glint = (color, size) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.setScalar(size);
  return s;
};

function text(lines, { w = 128, h = 64, bg = '#f6f1df', fg = '#1b2440', font = 'bold 40px Arial, sans-serif' } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const list = [].concat(lines);
  list.forEach((l, i) => g.fillText(l, w / 2, (h * (i + 1)) / (list.length + 1) + 2, w - 8));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function plate(value, dims) {
  if (!value || !dims) return null;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.2), new THREE.MeshStandardMaterial({ map: text(value.slice(0, 9), { bg: '#f7c933', font: 'bold 34px Arial, sans-serif' }), emissive: 0x3a2c08, roughness: 0.6 }));
  m.position.set(0, 0.62, -dims.halfL - 0.03);
  m.rotation.y = Math.PI;
  return m;
}

// Tall flag, big wheels, milk crate. It has to read as Juno in silhouette.
export function bicycle(colour) {
  const g = new THREE.Group();
  const frame = mat(colour, { emissive: colour, emissiveIntensity: 0.25 });
  const dark = mat(0x14171f);
  const wheel = new THREE.TorusGeometry(0.35, 0.028, 8, 28);
  const wheels = [];
  for (const z of [0.55, -0.55]) {
    const w = at(new THREE.Group(), 0, 0.37, z);
    const tyre = new THREE.Mesh(wheel, dark);
    tyre.rotation.y = Math.PI / 2;
    w.add(tyre);
    for (let i = 0; i < 4; i++) {
      const spoke = tube(0.006, 0.68, mat(0xcfd6e6));
      spoke.rotation.x = (i * Math.PI) / 4;
      w.add(spoke);
    }
    wheels.push(w);
    g.add(w);
  }
  const bar = (y1, z1, y2, z2, r = 0.022) => {
    const len = Math.hypot(y2 - y1, z2 - z1);
    const b = tube(r, len, frame);
    b.position.set(0, (y1 + y2) / 2, (z1 + z2) / 2);
    b.rotation.x = Math.atan2(z2 - z1, y2 - y1);
    g.add(b);
  };
  bar(0.37, -0.55, 0.36, -0.05);
  bar(0.36, -0.05, 0.86, -0.2);
  bar(0.37, -0.55, 0.8, -0.18);
  bar(0.36, -0.05, 0.84, 0.4);
  bar(0.82, -0.18, 0.88, 0.4);
  bar(0.37, 0.55, 1.02, 0.38);
  g.add(at(box(0.14, 0.05, 0.26, dark), 0, 0.93, -0.22));
  g.add(at(box(0.56, 0.03, 0.03, dark), 0, 1.04, 0.38));
  const crate = at(box(0.36, 0.26, 0.34, mat(0x2f6fdc, { wireframe: false })), 0, 0.98, -0.62);
  g.add(crate);
  const pole = at(tube(0.008, 0.95, mat(0xe9edf7)), 0.14, 1.45, -0.72);
  g.add(pole);
  const flag = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 3), glowMat(0xffd23f, 0.7));
  flag.rotation.x = -Math.PI / 2;
  flag.position.set(0.14, 1.84, -0.9);
  g.add(flag);
  const lamp = at(new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), glowMat(0xfff3d0, 3)), 0, 0.92, 0.52);
  const tail = at(new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glowMat(0xff2b3d, 3)), 0, 0.82, -0.82);
  g.add(lamp, tail);
  g.userData.wheels = wheels;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function guitar() {
  const g = new THREE.Group();
  const wood = mat(0xc9772f, { roughness: 0.35 });
  const a = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.09, 20), wood);
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.09, 20), wood);
  a.rotation.x = b.rotation.x = Math.PI / 2;
  b.position.x = 0.24;
  g.add(a, b, at(box(0.62, 0.05, 0.04, mat(0x33211a)), 0.62, 0, 0.02), at(box(0.14, 0.09, 0.04, mat(0x33211a)), 0.98, 0, 0.02));
  return g;
}

// Attach whatever makes this person recognisable.
export function wear(rig, p) {
  const g = new THREE.Group();
  rig.mesh.add(g);
  const h = rig.height;
  let bike = null;
  if (p.prop === 'bike' || p.id === 'juno') {
    bike = bicycle(0xff5ca8);
    g.add(bike);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(0xffd23f, { roughness: 0.3 }));
    helmet.position.y = h - 0.13;
    helmet.scale.set(1, 0.9, 1.25);
    g.add(helmet);
    g.userData.helmet = helmet;
  }
  if (p.prop === 'guitar') {
    const guit = guitar();
    guit.position.set(-0.05, h * 0.56, 0.24);
    guit.rotation.z = 0.35;
    g.add(guit);
  }
  if (p.prop === 'headphones') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 20, Math.PI), glowMat(0xffba5c, 0.6));
    band.position.y = h - 0.13;
    g.add(band);
  }
  if (p.prop === 'policecap') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.1, 18), mat(0x16213f));
    cap.position.y = h + 0.0;
    g.add(cap, at(box(0.2, 0.02, 0.12, mat(0x0c1020)), 0, h - 0.05, 0.16));
  }
  if (p.prop === 'satchel') g.add(at(box(0.36, 0.28, 0.13, mat(0x7a5230)), -0.26, h * 0.5, 0));
  if (p.id === 'rook') {
    // The crown has to be visible from the far side of a street.
    const gold = glowMat(0xffc93a, 0.85);
    const crown = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.09, 20, 1, true), gold);
    gold.side = THREE.DoubleSide;
    crown.add(ring);
    for (let i = 0; i < 6; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 6), gold);
      spike.position.set(Math.sin((i * Math.PI) / 3) * 0.16, 0.1, Math.cos((i * Math.PI) / 3) * 0.16);
      crown.add(spike);
    }
    // Up close his own crown is enough. This one is for reading him from across the street.
    const far = new THREE.LOD();
    far.addLevel(new THREE.Object3D(), 0);
    far.addLevel(crown, 7);
    far.position.y = h + 0.04;
    g.add(far);
  }
  const update = (state, r, t) => {
    if (!bike) return;
    if (state.riding) {
      bike.position.set(0, -0.34, 0);
      bike.rotation.set(0, 0, Math.sin(t * 5) * 0.02);
      bike.visible = true;
    } else if (state.wheeling) {
      bike.position.set(-0.55, 0, 0.1);
      bike.rotation.set(0, 0, 0.04);
      bike.visible = true;
    } else if (state.id === 'juno' && state.seated) {
      bike.position.set(1.15, 0, -0.5);
      bike.rotation.set(0, 0.35, 0.16);
      bike.visible = true;
    } else bike.visible = state.id === 'juno' && r.v < 0.3;
    if (!state.riding && !state.wheeling && !state.seated) bike.position.set(0.8, 0, 0);
    g.userData.helmet.position.y = r.height - 0.13 - (state.riding ? 0.12 : 0);
    g.userData.helmet.position.z = state.riding ? 0.3 : 0;
    for (const w of bike.userData.wheels) w.rotation.x += state.riding || state.wheeling ? r.v * 0.045 : 0;
  };
  return { group: g, update };
}

// ------------------------------------------------------------------------- things that change hands

export function createItems(group) {
  const pouch = new THREE.Group();
  const body = box(0.46, 0.09, 0.32, mat(0xb98b4e, { roughness: 0.8 }));
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.15), new THREE.MeshStandardMaterial({ map: text('47', { font: 'bold 54px Arial, sans-serif' }), emissive: 0x3b3626, roughness: 0.8 }));
  tag.rotation.x = -Math.PI / 2;
  tag.position.set(0.04, 0.047, 0.03);
  const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.025, 16), glowMat(0x2fbf71, 0.5));
  seal.position.set(-0.16, 0.055, 0);
  pouch.add(body, tag, seal);
  pouch.visible = false;
  const page = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.32), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x77756a, side: THREE.DoubleSide }));
  page.visible = false;
  const glow = new THREE.Group();
  const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), glowMat(0x7dffcf, 2.4));
  const halo = glint(0x7dffcf, 3.4);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 9, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0x7dffcf, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.position.y = 4;
  glow.add(gem, halo, beam);
  glow.visible = false;
  group.add(pouch, page, glow);

  return {
    sync(items, t, people) {
      const p = items?.pouch;
      pouch.visible = Boolean(p);
      if (p) {
        const rig = p.holder ? people.get(p.holder) : null;
        if (rig?.mesh.visible) {
          const y = rig.mesh.rotation.y;
          pouch.position.set(rig.mesh.position.x - Math.cos(y) * 0.36 + Math.sin(y) * 0.12, rig.mesh.position.y + 0.86, rig.mesh.position.z + Math.sin(y) * 0.36 + Math.cos(y) * 0.12);
          pouch.rotation.set(1.3, y, 0);
        } else {
          pouch.position.set(p.x, GROUND + (p.onTable === false ? 0.06 : 0.86), p.z);
          pouch.rotation.set(0, 0.6, 0);
        }
        seal.visible = p.sealed;
      }
      const j = items?.page ? people.get(items.page) : null;
      page.visible = Boolean(j?.mesh.visible);
      if (page.visible) {
        const y = j.mesh.rotation.y;
        page.position.set(j.mesh.position.x + Math.sin(y) * 0.42, j.mesh.position.y + 1.02, j.mesh.position.z + Math.cos(y) * 0.42);
        page.rotation.set(-0.9, y, 0);
      }
      glow.visible = Boolean(items?.glow);
      if (glow.visible) {
        glow.position.set(items.glow.x, GROUND + 1.05 + Math.sin(t * 2.2) * 0.12, items.glow.z);
        gem.rotation.set(t * 1.1, t * 1.7, 0);
        halo.material.opacity = 0.6 + Math.sin(t * 5) * 0.2;
      }
    },
  };
}

// ------------------------------------------------------------------------- places with furniture

export function createSets(group) {
  const table = new THREE.Group();
  const wood = mat(0xf3ede0);
  const steel = mat(0x7f8aa3, { metalness: 0.6, roughness: 0.3 });
  table.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.04, 24), wood), 0, 0.78, 0), at(tube(0.035, 0.76, steel), 0, 0.4, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.03, 18), steel), 0, 0.02, 0));
  const cup = at(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.036, 0.12, 14), mat(0xffffff)), 0.26, 0.86, 0.16);
  table.add(cup);
  table.position.set(-51.6, GROUND, -107.6);
  const stool = at(new THREE.Group(), -52.6, GROUND, -108.3);
  stool.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16), wood), 0, 0.42, 0), at(tube(0.03, 0.42, steel), 0, 0.21, 0));
  const lamp = at(new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), glowMat(0xffb45e, 2.4)), 0.02, 1.02, -0.2);
  table.add(lamp);
  const cafe = new THREE.Group();
  cafe.add(table, stool);

  // Silk: a folding table, a lamp, and an interested expression.
  const silk = new THREE.Group();
  silk.add(at(box(1.5, 0.05, 0.7, mat(0x3b2a55)), 0, 0.76, 0));
  for (const [x, z] of [[-0.65, -0.28], [0.65, -0.28], [-0.65, 0.28], [0.65, 0.28]]) silk.add(at(tube(0.02, 0.76, steel), x, 0.38, z));
  const shade = at(new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.18, 18, 1, true), glowMat(0xc084fc, 2)), -0.45, 1.16, 0);
  shade.material.side = THREE.DoubleSide;
  silk.add(shade, at(tube(0.012, 0.34, steel), -0.45, 0.95, 0));
  for (let i = 0; i < 5; i++) silk.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 14), glowMat([0x2fbf71, 0xe0524a, 0xffc93a, 0x4f77c9, 0xffffff][i], 0.35)), -0.1 + i * 0.16, 0.8, 0.1));
  silk.position.set(PLACES.silks.x, GROUND, PLACES.silks.z + 1);

  // Lou's camera. The lens catches the light when it is pointing at you.
  const tripod = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const leg = tube(0.014, 1.35, steel);
    leg.position.set(Math.sin(i * 2.1) * 0.2, 0.65, Math.cos(i * 2.1) * 0.2);
    leg.rotation.set(Math.cos(i * 2.1) * -0.3, 0, Math.sin(i * 2.1) * 0.3);
    tripod.add(leg);
  }
  tripod.add(at(box(0.16, 0.14, 0.26, mat(0x11141c)), 0, 1.38, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 16), mat(0x2a3350, { metalness: 0.8, roughness: 0.1 })), 0, 1.38, 0.17));
  tripod.children[4].rotation.x = Math.PI / 2;
  const rec = at(new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), glowMat(0xff2b3d, 4)), 0.06, 1.47, 0.08);
  const flash = at(glint(0xdfe9ff, 1.6), 0, 1.38, 0.28);
  tripod.add(rec, flash);

  const cart = new THREE.Group();
  cart.add(at(box(1.7, 0.9, 0.85, mat(0xe8eaf0, { metalness: 0.5, roughness: 0.25 })), 0, 0.72, 0), at(box(1.74, 0.14, 0.9, glowMat(0xff7a3c, 0.7)), 0, 1.1, 0));
  const brolly = at(new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.45, 10), mat(0xffc93a, { emissive: 0x7a5200, side: THREE.DoubleSide })), 0, 2.4, 0);
  cart.add(brolly, at(tube(0.025, 1.4, steel), 0, 1.7, 0));
  cart.position.set(PLACES.cart.x, GROUND, PLACES.cart.z + 1);

  const all = [cafe, silk, tripod, cart];
  for (const o of all) {
    o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    group.add(o);
  }
  return {
    lens: flash,
    sync(view, t) {
      cafe.visible = view.bench;
      const cam = view.filming;
      tripod.visible = Boolean(cam);
      if (cam) {
        tripod.position.set(cam.x - Math.sin(cam.yaw) * -0.9, GROUND, cam.z - Math.cos(cam.yaw) * -0.9);
        tripod.rotation.y = cam.yaw;
        const p = view.player;
        const d = Math.hypot(p.x - cam.x, p.z - cam.z);
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(p.x - cam.x, p.z - cam.z) - cam.yaw), Math.cos(Math.atan2(p.x - cam.x, p.z - cam.z) - cam.yaw)));
        const aimed = off < cam.fov * 0.7 && d < cam.range * 1.3;
        const pulse = Math.max(0, Math.sin(t * 2.4)) ** 6;
        flash.material.opacity = aimed ? 0.35 + pulse * 0.65 : pulse * 0.16;
        flash.scale.setScalar(aimed ? 1.1 + pulse * 2.4 : 0.5);
        rec.visible = Math.sin(t * 4) > 0;
      }
      lamp.material.emissiveIntensity = 2.2 + Math.sin(t * 9) * 0.1;
    },
  };
}
