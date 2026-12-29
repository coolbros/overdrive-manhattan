// Everything in the story that has a body: residents, Rook, their props, story vehicles and the items
// that change hands. It draws a plain "view" object, so the live game and the replay share it.

import * as THREE from 'three';
import { CharacterSystem } from '../../characters.js';
import { PLACES } from '../places.js';
import { angleDiff, distXZ } from '../util.js';
import * as props from './props.js';
import { dye, weld } from './skins.js';

const GROUND = 0.3;
const lookUrl = (look) => {
  const [sex, name] = String(look || 'm:casual').split(':');
  return `./assets/chars/modular_${sex === 'w' ? 'women' : 'men'}_${name || 'casual'}.glb`;
};
const LOOKS = ['m:adventurer', 'm:beach', 'm:casual', 'm:casual2', 'm:farmer', 'm:king', 'm:punk', 'w:adventurer', 'w:casual', 'w:formal', 'w:medieval', 'w:punk', 'w:scifi', 'w:soldier', 'w:suit'];
const COVER_LOOK = { taxi: 'm:casual2', courier: 'm:adventurer', journalist: 'm:casual', police: 'w:soldier', hotel: 'w:suit', busker: 'm:punk' };
const KEEP = /skin|hair|eye|brow|earring|gold|metal/i;
const MAX_PEOPLE = 26;

// The city's crowd, without the older game's named cast, economy labels or polling.
export class LocalCrowd extends CharacterSystem {
  async pollDqnWorld() {}
  updateLabels() {}
  async _loadTemplate(url) { return weld(await super._loadTemplate(url)); }
  // Keep everybody close enough to be a crowd, and never let one appear in front of you.
  _pickLaneNear(x, z, radius) { return super._pickLaneNear(x, z, Math.min(radius, 125)); }
  _placePedOnSidewalk(ped, x, z, first = false) {
    for (let tries = 0; tries < 7; tries++) {
      super._placePedOnSidewalk(ped, x, z, first);
      if (first || distXZ(ped.x, ped.z, x, z) > 95 || !this._isInView(ped.x, ped.y, ped.z)) return;
    }
  }
  _updatePedestrians(dt, x, z) {
    for (const ped of this.pedestrians) if (distXZ(ped.x, ped.z, x, z) > 165) this._placePedOnSidewalk(ped, x, z);
    super._updatePedestrians(dt, x, z);
  }
}

const CAR_MODEL = {
  taxi: ['./assets/vehicles/pf_yellow-cab-8df4a0.glb', 4.62, { isTaxi: true, fallbackColor: 0xf7b91e }],
  taxivan: ['./assets/vehicles/mint_yellow_taxi_van.glb', 4.85, { isTaxi: true, fallbackColor: 0xf7b91e }],
  police: ['./assets/vehicles/pf_police-cruiser-a2d25e.glb', 4.81, { isPolice: true, fallbackColor: 0x1b2b4a }],
  bus: ['./assets/vehicles/pf_city-bus-49fd97.glb', 10.5, { fallbackColor: 0xe6edf5 }],
  sedan: ['./assets/vehicles/pf_boxy-sedan-70s-7d55f7.glb', 4.88, { fallbackColor: 0x8aa0b8 }],
  suv: ['./assets/vehicles/pf_family-crossover-suv-42027f.glb', 4.58, { fallbackColor: 0x4f5d6b }],
  delivery: ['./assets/vehicles/pf_delivery-van-84f155.glb', 5.4, { fallbackColor: 0xe6e8ec }],
  sports: ['./assets/vehicles/ferrari.glb', 4.5, { fallbackColor: 0xe62335 }],
  garbage: ['./assets/vehicles/kenney_truck.glb', 7.5, { fallbackColor: 0x4f7a5a }],
};
const TINT = { grey: 0x9aa6b5, black: 0x23262f, green: 0x4f8f6c, blue: 0x4f77c9, red: 0xe0524a, white: null, yellow: null };

export function createCast({ scene, vehicles, crowd, world }) {
  const group = new THREE.Group();
  group.name = 'local-cast';
  scene.add(group);
  const templates = new Map();
  const people = new Map();
  const cars = new Map();
  const sets = props.createSets(group, world);
  const items = props.createItems(group);
  let elapsed = 0;
  let coverRig = null;

  async function init(report) {
    let n = 0;
    await Promise.all(LOOKS.map(async (look) => {
      templates.set(look, await crowd._loadTemplate(lookUrl(look)));
      report?.(++n / LOOKS.length);
    }));
  }

  // ------------------------------------------------------------------ people

  function makePerson(p) {
    const tpl = templates.get(p.look) || templates.get('m:casual');
    const h = p.id === 'rook' ? 1.94 : 1.68 + ((p.id.length * 7 + p.id.charCodeAt(0)) % 17) * 0.01;
    const rig = crowd._instantiateCharacter(tpl, h, p.colour || '#5ef2df', '#26344a', null, true);
    if (tpl?.extraClips && rig.mixer) {
      const extra = (tpl.gestures ||= tpl.extraClips());
      for (const [k, clip] of Object.entries(extra)) if (clip) rig.actions[k] = rig.mixer.clipAction(clip).setLoop(THREE.LoopRepeat, Infinity);
    }
    if (p.colour) dye(rig.model, (name) => !KEEP.test(name) && !/black|white|grey|brown/i.test(name), p.colour);
    rig.model.traverse((o) => { if (o.isBone && /head/i.test(o.name) && !rig.head) rig.head = o; });
    rig.look = p.look;
    rig.props = props.wear(rig, p);
    rig.px = p.x;
    rig.pz = p.z;
    rig.v = 0;
    group.add(rig.mesh);
    return rig;
  }

  function drop(map, id) {
    const rig = map.get(id);
    if (!rig) return;
    group.remove(rig.mesh);
    rig.mixer?.stopAllAction();
    map.delete(id);
  }

  function posePerson(rig, p, dt) {
    const m = rig.mesh;
    const moved = distXZ(p.x, p.z, rig.px, rig.pz);
    if (moved < 6 && dt > 0) rig.v += (moved / dt - rig.v) * Math.min(1, dt * 9);
    else rig.v = 0;
    rig.px = p.x;
    rig.pz = p.z;
    let state = p.pose || (rig.v > 2.6 ? 'run' : rig.v > 0.25 ? 'walk' : 'idle');
    if (!rig.actions[state]) state = 'idle';
    if (rig.animState !== state) {
      crowd._setAnimState(rig, state, 0.2);
      rig.animState = state;
    }
    if (rig.actions.walk && state === 'walk') rig.actions.walk.timeScale = Math.max(0.6, rig.v / 1.45);
    if (rig.actions.run && state === 'run') rig.actions.run.timeScale = Math.max(0.7, rig.v / 5.2);
    if (rig.actions.ride && state === 'ride') rig.actions.ride.timeScale = Math.min(1.6, rig.v / 4);
    const near = rig.near < 60;
    if (near || rig.tick++ % 3 === 0) rig.mixer?.update(near ? dt : dt * 3);
    let y = GROUND + (p.y || 0);
    if (state === 'ride') y += 0.34;
    if (state === 'sit') y += p.seat ?? 0.02;
    m.position.set(p.x, y, p.z);
    m.rotation.set(0, p.yaw, 0);
    rig.model.rotation.x = 0;
    if (p.down) {
      rig.model.rotation.x = -1.5;
      m.position.y = GROUND + 0.15;
    }
    if (rig.head && p.gaze !== null && p.gaze !== undefined && !p.down) {
      const turn = Math.max(-1.1, Math.min(1.1, angleDiff(p.yaw, p.gaze)));
      rig.turn = (rig.turn || 0) + (turn - (rig.turn || 0)) * Math.min(1, dt * 7);
    } else rig.turn = (rig.turn || 0) * Math.max(0, 1 - dt * 6);
    if (rig.head && Math.abs(rig.turn) > 0.02) rig.head.rotateY(rig.turn);
    rig.props?.update?.(p, rig, elapsed);
  }

  function syncPeople(list, dt, focus) {
    const seen = new Set();
    let made = 0;
    const sorted = list.map((p) => [p, p.important ? 0 : distXZ(p.x, p.z, focus.x, focus.z)]).filter(([, d]) => d < 150).sort((a, b) => a[1] - b[1]).slice(0, MAX_PEOPLE);
    for (const [p, d] of sorted) {
      let rig = people.get(p.id);
      if (rig && rig.look !== p.look) {
        drop(people, p.id);
        rig = null;
      }
      if (!rig) {
        if (made >= 2 && !p.important) continue;
        made++;
        rig = makePerson(p);
        rig.tick = made;
        people.set(p.id, rig);
      }
      rig.near = d;
      seen.add(p.id);
      rig.mesh.visible = true;
      posePerson(rig, p, dt);
    }
    for (const [id, rig] of people) if (!seen.has(id)) rig.mesh.visible = false;
    if (people.size > 44) for (const [id, rig] of people) if (!rig.mesh.visible) { drop(people, id); break; }
  }

  // ------------------------------------------------------------------ vehicles

  function makeCar(c) {
    if (c.kind === 'bike') {
      const mesh = props.bicycle(0xff5ca8);
      group.add(mesh);
      return { mesh, wheels: [], kind: c.kind, colour: c.colour };
    }
    let [file, len, opts] = CAR_MODEL[c.kind] || CAR_MODEL.sedan;
    if (c.kind === 'sports' && c.colour !== 'red') file = './assets/vehicles/car_concept.glb';
    const template = vehicles._resolvedTemplates.get(file) || null;
    const tint = ['sedan', 'suv', 'garbage'].includes(c.kind) ? TINT[c.colour] ?? null : null;
    const rig = vehicles._buildVehicleInstance(template, { targetLen: len, isPlayer: false, isPolice: false, isTaxi: false, tintHex: tint, sourceUrl: file, ...opts });
    vehicles._applyNightStateToVehicle(rig, true, false);
    rig.kind = c.kind;
    rig.colour = c.colour;
    rig.plate = props.plate(c.plate, rig.dims);
    if (rig.plate) rig.bodyPivot.add(rig.plate);
    group.add(rig.mesh);
    return rig;
  }

  function syncCars(list, dt) {
    const seen = new Set();
    for (const c of list) {
      let rig = cars.get(c.id);
      if (rig && (rig.kind !== c.kind || rig.colour !== c.colour)) {
        drop(cars, c.id);
        rig = null;
      }
      if (!rig) {
        rig = makeCar(c);
        rig.lastYaw = c.yaw;
        cars.set(c.id, rig);
      }
      seen.add(c.id);
      rig.mesh.visible = true;
      rig.mesh.position.set(c.x, GROUND + (c.wrecked ? -0.05 : 0), c.z);
      rig.mesh.rotation.set(0, c.yaw, 0);
      const speed = c.speed || 0;
      const turn = dt > 0 ? angleDiff(rig.lastYaw, c.yaw) / dt : 0;
      rig.lastYaw = c.yaw;
      rig.steer = (rig.steer || 0) + (Math.max(-0.5, Math.min(0.5, (turn * 2.6) / Math.max(3, speed))) - (rig.steer || 0)) * Math.min(1, dt * 8);
      for (const w of rig.wheels) {
        if (w.spinPivot) w.spinPivot.rotation.x += (speed / (w.radius || 0.34)) * dt;
        if (w.isFront && w.steerPivot) w.steerPivot.rotation.y = rig.steer;
      }
      if (rig.bodyPivot) {
        // A bus kneels on the kerb side. Everything else leans out of corners.
        rig.kneel = (rig.kneel || 0) + ((c.kneel ? 1 : 0) - (rig.kneel || 0)) * Math.min(1, dt * 2.4);
        rig.bodyPivot.rotation.z = rig.kneel * 0.075 + Math.max(-0.06, Math.min(0.06, turn * speed * 0.004));
        rig.bodyPivot.position.y = -rig.kneel * 0.16;
        if (c.wrecked) rig.bodyPivot.rotation.x = 0.07;
      }
      if (rig.policeBar) {
        const on = c.unit && !c.quiet;
        if (on) vehicles._updatePoliceBar(rig.policeBar, elapsed, c.id.length * 0.7);
      }
    }
    for (const [id, rig] of cars) {
      if (seen.has(id)) continue;
      rig.mesh.visible = false;
      if (cars.size > 26) {
        drop(cars, id);
        break;
      }
    }
  }

  // ------------------------------------------------------------------ you, on foot

  function wearCover(cover) {
    const look = COVER_LOOK[cover] || 'm:casual2';
    if (coverRig?.cover === cover) return;
    const tpl = templates.get(look);
    if (!tpl) return;
    const p = crowd.player;
    const inst = crowd._instantiateCharacter(tpl, 1.82, '#5ef2df', '#26344a', null, true);
    if (p.mesh) crowd.rootGroup.remove(p.mesh);
    Object.assign(p, inst);
    crowd.rootGroup.add(p.mesh);
    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.rotation.y = p.yaw;
    const extra = tpl.extraClips ? (tpl.gestures ||= tpl.extraClips()) : {};
    for (const [k, clip] of Object.entries(extra)) if (clip) p.actions[k] = p.mixer.clipAction(clip).setLoop(THREE.LoopRepeat, Infinity);
    coverRig = { cover, props: props.wear(p, { id: 'you', prop: { busker: 'guitar', police: 'policecap', courier: 'satchel' }[cover] || null }) };
  }

  // ------------------------------------------------------------------ per frame

  function sync(view, dt) {
    elapsed += dt;
    syncPeople(view.people, dt, view.focus);
    syncCars(view.cars, dt);
    items.sync(view.items, elapsed, people);
    sets.sync(view, elapsed);
  }

  function headOf(id, out) {
    const rig = people.get(id);
    if (!rig?.mesh.visible) return null;
    rig.head ||= rig.model.getObjectByName('Head') || null;
    if (!rig.head) return out.set(rig.mesh.position.x, rig.mesh.position.y + rig.height * 0.9, rig.mesh.position.z);
    rig.head.getWorldPosition(out);
    out.y += 0.12; // from the neck joint to the eyes
    return out;
  }

  return { group, init, sync, wearCover, headOf, people, cars, sets };
}

// ------------------------------------------------------------------------- what the camera should see

const poseOf = (p, s) => {
  if (p.riding) return 'ride';
  if (p.pulling > s.t) return 'pull';
  if (p.hailing > s.t) return 'hail';
  if (p.playing) return 'play';
  if (p.seated && !p.path) return 'sit';
  if (p.onPhone > s.t) return 'phone';
  return null;
};

export function liveView(sim) {
  const s = sim.s;
  const p = s.player;
  const people = [];
  for (const q of Object.values(s.people)) {
    if (q.out || q.away || q.transit || q.dead || q.inside) continue;
    if (q.inCar && q.inCar !== 'cab') continue;
    if (q.inCar === 'cab') {
      if (p.mode !== 'cab') continue;
      // The back seat. Only the mirror can see it.
      const back = [p.x - Math.sin(p.yaw) * 1.25 + Math.cos(p.yaw) * -0.34, p.z - Math.cos(p.yaw) * 1.25 - Math.sin(p.yaw) * -0.34];
      people.push({ id: q.id, look: q.look, colour: q.colour, prop: null, x: back[0], z: back[1], yaw: p.yaw, gaze: q.gazeUntil > s.t ? q.gaze : null, pose: 'sit', y: -0.4, seat: 0, backseat: true, important: true });
      continue;
    }
    people.push({
      id: q.id, look: q.look, colour: q.colour, prop: q.prop, x: q.x, z: q.z, yaw: q.yaw, gaze: q.gazeUntil > s.t ? q.gaze : null, pose: poseOf(q, s),
      down: q.down > s.t || q.down === true, wheeling: q.wheeling, seated: q.seated, riding: q.riding, important: q.id === 'rook' || q.id === 'vex' || q.id === 'juno',
    });
  }
  const cars = Object.values(s.cars).filter((c) => distXZ(c.x, c.z, p.x, p.z) < 420).map((c) => ({ ...c, kneel: c.kneel > s.t }));
  const w = s.items.pouch47 ? sim.items.where('pouch47') : null;
  const holder = s.items.pouch47?.holder;
  const bench = s.mission?.id === 'wrongFare' || s.mission?.id === 'mole';
  return {
    focus: p, people, cars, clock: s.clock,
    items: {
      pouch: w && holder !== 'player' && holder !== 'vane' && !s.people[holder]?.inCar && !s.people[holder]?.out ? { ...w, holder, loose: holder === null, broken: s.items.pouch47.broken, sealed: s.items.pouch47.sealed } : null,
      page: s.mission?.typo === 1 ? 'juno' : null,
      glow: s.collectible && !s.collectible.taken ? s.collectible : null,
    },
    bench, filming: s.cameras.lou.on ? s.cameras.lou : null, player: p,
  };
}

export const spotOf = (id) => PLACES[id];
