// The game with no graphics. `sim.s` is plain JSON, so Rook's save is a copy of it and reloading puts
// the copy back. `sim.meta` is everything that survives a reload: what you remember, what Rook
// remembers, and whoever is holding a transfer ticket.

import { createMinds } from './minds.js';
import { createCover, freshCover } from './cover.js';
import { createPolice, freshPolice } from './police.js';
import { createItems, freshItems } from './items.js';
import { createTalk } from './talk.js';
import { createRadio, freshRadio } from './radio.js';
import { CAR_SIZES, makeCar, overlap, setPath, stepCar } from './cars.js';
import { COVERS, HOODS, PLACES } from './places.js';
import { PASSERBY, RESIDENTS, RESIDENT_BY_ID } from './residents.js';
import { angleDiff, clamp, distXZ, formatClock, hashString, nextRandom } from './util.js';
import { missions } from './missions/index.js';

const CRIMES = new Set(['swap', 'theft', 'robbery', 'crash', 'ram', 'sabotage', 'shots', 'jailbreak']);
export const START_CLOCK = 20 * 60 + 14;

export const freshMeta = () => ({
  attempt: 1, reloads: 0, saves: 0,
  rook: [], // what Rook has personally witnessed in timelines that no longer exist
  carried: {}, // person id → beliefs kept by a transfer ticket
  tickets: 1,
  notes: [], timelines: [], finished: {}, flags: {}, glasses: false, found: [], promises: [],
});

export function createSim({ city, seed = 7061, meta = null } = {}) {
  const sim = { city, s: null, meta: meta || freshMeta(), outputs: [], slot: null, marks: [], frames: [], clips: [], lines: [], crowd: [], ambient: [] };

  const S = () => sim.s;
  sim.out = (o) => {
    if (o.type === 'caption' && sim.s) sim.lines.push({ t: sim.s.t, who: o.who, text: o.text });
    sim.outputs.push(o);
  };
  sim.drain = () => sim.outputs.splice(0);
  sim.say = (who, text, extra = {}) => sim.out({ type: 'caption', who, text, kind: 'speech', secs: Math.max(2.6, 1.4 + text.length * 0.055), ...extra });
  sim.cue = (text, extra = {}) => sim.out({ type: 'caption', who: null, text, kind: 'cue', secs: Math.max(2.4, 1.2 + text.length * 0.05), ...extra });
  sim.sfx = (name, x = null, z = null) => sim.out({ type: 'sfx', name, x, z });

  const minds = createMinds(sim);
  const cover = createCover(sim);
  const police = createPolice(sim);
  const items = createItems(sim);
  Object.assign(sim, { minds, cover, police, items });
  sim.talk = createTalk(sim);
  sim.radio = createRadio(sim);

  // ---------------------------------------------------------------- setup

  sim.fresh = () => {
    sim.s = {
      rng: seed, seq: 0, t: 0, clock: START_CLOCK, rate: 1, day: 3, rain: false,
      people: {}, items: freshItems(), cars: {}, cameras: {}, timers: [], log: [], calls: [], missing: [], gossipIn: 4, jams: {},
      player: { x: 0.6, z: -12.2, yaw: -0.549, speed: 0, mode: 'cab', cover: 'taxi', lightOn: true, locked: false, mirror: false, passenger: null, hidden: null, playing: false, cash: 60, parcel: false, vehicle: { id: 'cab', kind: 'taxi', colour: 'yellow', plate: '7K61' }, held: null },
      cab: { x: 0.6, z: -12.2, yaw: -0.549 },
      police: freshPolice(), cover: freshCover(), radio: freshRadio(), talk: null, mission: null, appointments: [], collectible: null, flags: {},
    };
    for (const r of RESIDENTS) sim.addPerson(r);
    sim.s.cameras.lou = { id: 'lou', name: "Lou's camera", x: PLACES.duffy.x, z: PLACES.duffy.z, yaw: Math.atan2(PLACES.bank.x - PLACES.duffy.x, PLACES.bank.z - PLACES.duffy.z), range: 62, fov: 0.62, on: true, footage: [] };
    sim.s.cameras.bankcam = { id: 'bankcam', name: 'the bank camera', x: 16, z: -79, yaw: 0.9, range: 24, fov: 1.5, on: true, footage: [] };
    placeRoutines(true);
  };

  sim.addPerson = (r, extra = {}) => {
    const p = {
      id: r.id, name: r.name, job: r.job, look: r.look, x: 0, z: 0, yaw: 0, gaze: null, gazeUntil: -1, place: r.base || null, doing: '', recall: r.recall ?? 0.86, eyesight: r.eyesight || 45, fov: 2.4,
      awake: Boolean(r.awake), knowsYou: Boolean(r.knowsYou), away: Boolean(r.away), out: Boolean(r.out), voice: r.voice || 'plain', colour: r.colour || null, prop: r.prop || null,
      contacts: [...(r.contacts || [])], beliefs: [], trust: 0, asked: 0, path: null, pi: 0, pace: 1.35, then: null, busy: false, inCar: null, ticket: false, reportAt: null, ...extra,
    };
    sim.s.people[p.id] = p;
    return p;
  };

  // A spot near a place that nobody has to share and nobody can be run over in.
  const spots = new Map();
  sim.spotFor = (id, placeId) => {
    const key = `${id}@${placeId}`;
    if (spots.has(key)) return spots.get(key);
    const place = PLACES[placeId];
    const h = hashString(key);
    let best = { x: place.x, z: place.z };
    for (let i = 0; i < 40; i++) {
      const a = ((h % 628) / 100) + i * 2.4;
      const r = 1.2 + (i % 8) * 0.7 + ((h >> 8) % 10) * 0.1;
      const x = place.x + Math.cos(a) * r;
      const z = place.z + Math.sin(a) * r;
      if (city.resolveCircle(x, z, 0.7).hit) continue;
      const e = city.streets.nearestEdge(x, z);
      if (e && e.d < e.edge.w / 2 + 0.5) continue;
      if ([...spots.values()].some((q) => distXZ(q.x, q.z, x, z) < 1.1)) continue;
      best = { x, z };
      break;
    }
    spots.set(key, best);
    return best;
  };

  const scheduled = (r) => {
    const s = S();
    const h = (s.clock / 60) % 24;
    const hits = r.routine.filter(([from, to, , , cond]) => {
      const inside = (h >= from && h < to) || (h + 24 >= from && h + 24 < to);
      return inside && (!cond?.days || cond.days.includes(s.day)) && (cond?.rain === undefined || cond.rain === s.rain);
    });
    const best = hits.find((x) => x[4]) || hits[0];
    return best ? { place: best[2], doing: best[3] } : { place: r.base, doing: 'off the clock' };
  };
  sim.whereabouts = (id) => (RESIDENT_BY_ID[id] ? scheduled(RESIDENT_BY_ID[id]) : { place: null, doing: '' });

  function placeRoutines(instant) {
    const s = S();
    for (const r of RESIDENTS) {
      const p = s.people[r.id];
      if (!p || p.busy || p.away || p.out || p.inCar || s.talk?.with === p.id) continue;
      const appt = s.appointments.find((a) => a.who === p.id && a.status === 'agreed' && s.clock >= a.at - 25 && s.clock < a.at + 40);
      const want = appt ? { place: appt.place, doing: 'waiting for you' } : scheduled(r);
      if (p.place === want.place && !instant) {
        p.doing = want.doing;
        continue;
      }
      const spot = sim.spotFor(p.id, want.place);
      const far = distXZ(p.x, p.z, s.player.x, s.player.z) > 140 && distXZ(spot.x, spot.z, s.player.x, s.player.z) > 140;
      const journey = distXZ(p.x, p.z, spot.x, spot.z);
      p.place = want.place;
      p.doing = want.doing;
      if (instant || journey < 2) Object.assign(p, { x: spot.x, z: spot.z, yaw: ((hashString(p.id) % 628) / 100) - 3.14, path: null, transit: null });
      else if (far || journey > 260) p.transit = { until: s.clock + journey / 80, x: spot.x, z: spot.z }; // out of sight, but it still takes the time it takes
      else sim.walk(p.id, spot.x, spot.z);
    }
  }
  sim.placeRoutines = placeRoutines;

  // ---------------------------------------------------------------- moving people and cars

  sim.walk = (id, x, z, { pace = 1.35, then = null, path = null } = {}) => {
    const p = S().people[id];
    const route = path || city.nav.path(p, { x, z }) || [[p.x, p.z], [x, z]];
    Object.assign(p, { path: route, pi: path ? 0 : 1, pace, then, transit: null });
    return route;
  };

  function stepWalker(p, dt) {
    if (p.transit) {
      if (S().clock >= p.transit.until) Object.assign(p, { x: p.transit.x, z: p.transit.z, transit: null });
      return;
    }
    if (!p.path) return;
    let left = p.pace * dt;
    while (left > 0 && p.path) {
      const [tx, tz] = p.path[p.pi];
      const d = distXZ(p.x, p.z, tx, tz);
      if (d > 0.01) p.yaw += angleDiff(p.yaw, Math.atan2(tx - p.x, tz - p.z)) * Math.min(1, dt * 10);
      if (d <= left) {
        p.x = tx;
        p.z = tz;
        left -= d;
        p.pi++;
        if (p.pi >= p.path.length) {
          p.path = null;
          const then = p.then;
          p.then = null;
          if (then) fire(then, { who: p.id });
        }
      } else {
        p.x += ((tx - p.x) / d) * left;
        p.z += ((tz - p.z) / d) * left;
        left = 0;
      }
    }
  }

  sim.car = (id, kind, data) => (S().cars[id] = makeCar(id, kind, data));
  sim.drive = (carId, x, z, { max = 12, offset = 1.4, wrongWay = 7, avoid = null, then = null, path = null, reckless = false } = {}) => {
    const c = S().cars[carId];
    if (!c) return null;
    const r = path ? { pts: path, edges: [] } : city.streets.route(c, { x, z }, { wrongWay, avoid, yaw: c.speed > 4 ? c.yaw : null });
    if (!r) return null;
    setPath(c, path || [[c.x, c.z], ...r.pts.slice(1), [x, z]], { max, offset });
    Object.assign(c, { then, reckless, route: r.edges });
    return r;
  };

  sim.obstacles = () => {
    const s = S();
    const list = Object.values(s.cars);
    if (s.player.vehicle && s.player.mode === 'cab') list.push(sim.playerCar());
    else if (!s.cab.gone) list.push({ ...CAR_SIZES[s.player.vehicle.kind], id: 'cab', ...s.cab, speed: 0 });
    return list;
  };
  sim.playerCar = () => ({ ...CAR_SIZES[S().player.vehicle.kind], id: 'cab', x: S().player.x, z: S().player.z, yaw: S().player.yaw, speed: S().player.speed });
  sim.tallVehicles = () => sim.obstacles().filter((c) => c.height >= 1.9);

  // Streets that are currently blocked, learned the hard way by whoever got stuck.
  sim.noteJam = (car) => {
    const e = city.streets.nearestEdge(car.x, car.z, car.yaw);
    if (e) S().jams[e.edge.id] = S().t + 20;
  };
  sim.jams = () => {
    const s = S();
    const m = new Map();
    for (const [id, until] of Object.entries(s.jams)) if (until > s.t) m.set(Number(id), 260);
    return m;
  };

  // ---------------------------------------------------------------- looking

  sim.look = () => {
    const p = S().player;
    return { vehicle: p.mode === 'cab' ? p.vehicle.kind : null, colour: p.mode === 'cab' ? p.vehicle.colour : null, plate: p.mode === 'cab' ? p.vehicle.plate : null, cover: p.cover, heading: p.yaw, inside: p.mode === 'cab' };
  };
  sim.canSeePlayer = (id, range = 45) => {
    const s = S();
    const p = s.player;
    if (p.hidden) return false;
    const person = s.people[id];
    const o = person?.inCar ? s.cars[person.inCar] || person : person || s.cars[id];
    if (!o || person?.out || person?.away) return false;
    const driving = Boolean(person?.inCar) || !person;
    return city.vision.canSee({ x: o.x, z: o.z, yaw: (person?.gazeUntil > s.t ? person.gaze : null) ?? o.yaw }, p, { range, fov: driving ? 5.4 : 2.4, vehicles: sim.tallVehicles(), ignore: person?.inCar || id });
  };
  sim.face = (id, x, z, seconds = 3) => {
    const p = S().people[id];
    if (p) Object.assign(p, { gaze: Math.atan2(x - p.x, z - p.z), gazeUntil: S().t + seconds });
  };
  // Everyone nearby looks at one thing, so nobody is looking at another.
  sim.distract = (x, z, radius, seconds, { except = [], why = '' } = {}) => {
    const s = S();
    const who = [];
    for (const p of Object.values(s.people)) {
      if (p.out || p.away || except.includes(p.id) || distXZ(p.x, p.z, x, z) > radius) continue;
      sim.face(p.id, x, z, seconds);
      p.busyEyes = s.t + seconds;
      who.push(p.id);
    }
    s.distraction = { x, z, until: s.t + seconds, why };
    sim.out({ type: 'attention', x, z, seconds, why });
    return who;
  };

  sim.crowdWitness = (e) => {
    const s = S();
    if (!CRIMES.has(e.kind) || e.by !== 'player') return;
    const hood = HOODS[sim.hoodAt(e.x, e.z)] || HOODS.timesSquare;
    let left = nextRandom(s) < hood.eyes * 0.6 ? 1 : 0;
    if (e.see > 50) left++;
    for (const c of sim.crowd) {
      if (!left) break;
      if (distXZ(c.x, c.z, e.x, e.z) > 24 || Object.values(s.people).some((p) => p.crowdId === c.id)) continue;
      if (!city.vision.canSee(c, e, { range: 24, fov: 2.2, vehicles: sim.tallVehicles() })) continue;
      const used = Object.values(s.people).filter((p) => p.crowdId !== undefined).length;
      const [name, sex] = PASSERBY.filter(([, g]) => !c.sex || g === c.sex)[used % PASSERBY.length] || PASSERBY[used % PASSERBY.length];
      const p = sim.addPerson({ id: `pass${used}`, name, job: 'passer-by', look: sex, contacts: ['denise', 'halloran'].slice(used % 2, (used % 2) + 1), recall: 0.55 }, { x: c.x, z: c.z, yaw: c.yaw, crowdId: c.id });
      minds.remember(p.id, { eventId: e.id, kind: e.kind, text: e.text, x: e.x, z: e.z, place: e.place || sim.placeNear(e.x, e.z), clock: e.clock, t: s.t, hops: 0, via: 'saw', sure: 0.6, vehicle: e.look?.vehicle || null, colour: nextRandom(s) < 0.45 && e.look?.colour !== 'yellow' ? 'blue' : e.look?.colour || null, plate: null, who: e.look?.inside ? 'somebody' : `a ${e.look?.cover === 'taxi' ? 'cabbie' : e.look?.cover || 'person'}` });
      e.seenBy.push(p.id);
      left--;
    }
  };

  sim.hoodAt = (x, z) => {
    let best = 'timesSquare';
    let bestD = Infinity;
    for (const p of Object.values(PLACES)) {
      const d = distXZ(p.x, p.z, x, z);
      if (d < bestD) [bestD, best] = [d, p.hood];
    }
    return best;
  };
  sim.placeNear = (x, z) => {
    let best = null;
    let bestD = 34;
    for (const p of Object.values(PLACES)) {
      const d = distXZ(p.x, p.z, x, z);
      if (d < bestD && p.id !== 'steps') [bestD, best] = [d, p.name];
    }
    return best || city.streets.nearestEdge(x, z)?.edge.name || 'midtown';
  };
  sim.nameOf = (id, fallback = 'somebody') => {
    if (!id) return fallback;
    if (id === 'player') return 'you';
    if (id === 'rook') return 'the man in the crown';
    if (id === 'vex') return 'somebody in a flight suit';
    return S().people[id]?.name || (/\s/.test(id) || id === 'somebody' ? id : fallback);
  };
  sim.timeAgo = (clock) => {
    const m = Math.round(S().clock - clock);
    return m < 1 ? 'just now' : m === 1 ? 'a minute ago' : m < 60 ? `${m} minutes ago` : `at ${formatClock(clock)}`;
  };
  // Who would see you do something here, right now.
  sim.watchersOf = (x = S().player.x, z = S().player.z, ignore = []) => Object.values(S().people).filter((p) => {
    if (p.out || p.away || p.transit || ignore.includes(p.id)) return false;
    const d = distXZ(p.x, p.z, x, z);
    if (p.busyEyes > S().t && d > 4) return false; // watching something else, and enjoying it
    return d < Math.min(42, p.eyesight) && city.vision.canSee({ x: p.x, z: p.z, yaw: p.gaze ?? p.yaw }, { x, z }, { range: 42, fov: p.fov, vehicles: sim.tallVehicles(), ignore: p.inCar });
  }).map((p) => p.id);
  sim.near = (x, z, r) => distXZ(S().player.x, S().player.z, x, z) <= r;
  sim.nearPlace = (id, r = 9) => sim.near(PLACES[id].x, PLACES[id].z, r);
  sim.isWantedVehicle = (v) => police.matches(v);

  // ---------------------------------------------------------------- consequences of perceiving things

  sim.onEvent = (e) => {
    const m = mission();
    m?.onEvent?.(sim, e);
    sim.radio.onEvent(e);
  };
  sim.onBelief = (p, b) => {
    const s = S();
    mission()?.onBelief?.(sim, p, b);
    if (b.via === 'radio' || b.via === 'told' || p.id === 'rook' || p.awake) return;
    if (CRIMES.has(b.kind) && b.who !== 'rook' && p.reportAt === null) p.reportAt = s.t + (p.job === 'police officer' ? 1.5 : 9 + nextRandom(s) * 9);
  };
  sim.onSuspicion = (id, after, before, reason) => {
    mission()?.onSuspicion?.(sim, id, after, before, reason);
    sim.out({ type: 'suspicion', id, level: after, before, reason });
  };

  function reports() {
    const s = S();
    for (const p of Object.values(s.people)) {
      if (p.reportAt === null || s.t < p.reportAt) continue;
      p.reportAt = null;
      if (p.quiet || p.out) continue;
      const b = [...p.beliefs].reverse().find((x) => CRIMES.has(x.kind) && !x.reported);
      if (!b) continue;
      b.reported = true;
      s.calls.push({ t: s.t, from: p.id, to: 'nypd', kind: 'phone', beliefKind: b.kind });
      police.report(b, p.id);
      if (nextRandom(s) < 0.5) sim.radio.tip(b, p.id);
    }
  }

  // An owner who comes back to an empty space knows what is gone. They do not know who has it.
  function missing() {
    const s = S();
    s.missing = s.missing.filter((m) => {
      const p = s.people[m.owner];
      if (!p || p.beliefs.some((b) => b.eventId === m.eventId && b.via === 'saw')) return false;
      if (s.t - m.at < 8 || distXZ(p.x, p.z, m.x, m.z) > 26 || city.vision.wallBetween(p.x, p.z, m.x, m.z)) return true;
      minds.remember(p.id, { eventId: `${m.eventId}:gone`, kind: 'theft', text: `there is an empty space where a ${m.kind === 'police' ? 'police car' : m.kind} was`, x: m.x, z: m.z, place: sim.placeNear(m.x, m.z), clock: s.clock, t: s.t, hops: 0, via: 'found', sure: 0.9, vehicle: m.kind, colour: m.colour, plate: m.plate, who: null });
      return false;
    });
  }

  // ---------------------------------------------------------------- time

  // Timers hold a name instead of a function so that they can be saved.
  sim.after = (seconds, name, data = {}) => S().timers.push({ at: S().t + seconds, name, data });
  sim.cancel = (name) => { S().timers = S().timers.filter((x) => x.name !== name); };
  function fire(name, data) {
    const m = mission();
    if (m?.on?.[name]) m.on[name](sim, data);
    else if (sim.on[name]) sim.on[name](sim, data);
  }
  sim.fire = fire;
  sim.on = {
    captionLater: (_, d) => sim.say(d.who, d.text, d.extra),
    cueLater: (_, d) => sim.cue(d.text, d.extra),
  };
  // Everything stops, including the people who do not know that anything can.
  sim.frozen = null;
  sim.freeze = (seconds, then, data = {}) => {
    sim.frozen = { left: seconds, then, data };
    sim.out({ type: 'freeze', seconds });
  };
  const mission = () => (S()?.mission ? missions[S().mission.id] : null);
  sim.mission = mission;

  let slow = 0;
  let record = 0;
  sim.update = (dt) => {
    const s = S();
    if (!s) return;
    if (sim.frozen) {
      sim.frozen.left -= dt;
      if (sim.frozen.left <= 0) {
        const { then, data } = sim.frozen;
        sim.frozen = null;
        fire(then, data);
      }
      return;
    }
    s.t += dt;
    s.clock += (dt * s.rate) / 60;
    if (s.clock >= 1440) {
      s.clock -= 1440;
      s.day = (s.day + 1) % 7;
    }
    const due = s.timers.filter((x) => x.at <= s.t).sort((a, b) => a.at - b.at);
    if (due.length) {
      s.timers = s.timers.filter((x) => x.at > s.t);
      for (const x of due) {
        fire(x.name, x.data);
        if (sim.s !== s || sim.frozen) return; // a reload happened underneath us
      }
    }
    for (const p of Object.values(s.people)) {
      if (p.gazeUntil < s.t) p.gaze = null;
      if (p.inCar && s.cars[p.inCar]) {
        const c = s.cars[p.inCar];
        Object.assign(p, { x: c.x, z: c.z, yaw: c.yaw });
      } else if (p.inCar === 'cab') Object.assign(p, { x: s.player.x, z: s.player.z, yaw: s.player.yaw });
      else if (!p.out && !p.away) stepWalker(p, dt);
      if (sim.s !== s) return;
    }
    const obstacles = sim.obstacles();
    for (const c of Object.values(s.cars)) {
      const was = c.arrived;
      stepCar(c, dt, obstacles, { reckless: c.reckless, resolve: distXZ(c.x, c.z, s.player.x, s.player.z) < 260 ? city.resolveCircle : null });
      if (!was && c.arrived && c.then) {
        const then = c.then;
        c.then = null;
        fire(then, { car: c.id });
        if (sim.s !== s) return;
      }
    }
    slow += dt;
    if (slow >= 0.5) {
      const step = slow;
      slow = 0;
      cover.trackLaps();
      for (const id of mission()?.watchers?.(sim) || []) {
        const p = s.people[id];
        const o = p?.inCar ? { ...s.cars[p.inCar], job: p.job } : p || s.cars[id];
        if (o) cover.watch(id, o, step);
      }
      placeRoutines(false);
      missing();
      reports();
      appointments();
      sim.talk.stepCalls();
    }
    minds.gossip(dt);
    mission()?.step?.(sim, dt);
    if (sim.s !== s) return;
    sim.radio.step(dt);
    record += dt;
    if (record >= 0.2) {
      record = 0;
      recordFrame();
    }
  };

  sim.setPlayer = (pose) => {
    const p = S().player;
    Object.assign(p, pose);
    if (p.mode === 'cab') Object.assign(S().cab, { x: p.x, z: p.z, yaw: p.yaw });
  };

  // ---------------------------------------------------------------- Rook's save, and what survives it

  sim.save = (label) => {
    sim.meta.saves++;
    sim.s.savedAs = label;
    sim.slot = structuredClone(S());
    sim.marks = [];
    sim.out({ type: 'saved', label });
  };

  // Moments you can come back to without replaying the part before them.
  sim.bookmark = (label) => {
    if (sim.marks.some((m) => m.label === label)) sim.marks = sim.marks.filter((m) => m.label !== label);
    sim.marks.push({ label, attempt: sim.meta.attempt, t: S().t, state: structuredClone(S()) });
  };

  const NOTABLE = new Set(['swap', 'boot', 'block', 'bus', 'tyres', 'sabotage', 'ram', 'trap', 'locked']);
  sim.reload = (reason, { at = null } = {}) => {
    const s = S();
    const meta = sim.meta;
    const learned = [];
    const learn = (m) => {
      if (meta.rook.some((x) => x.kind === m.kind && distXZ(x.x, x.z, m.x, m.z) < 25)) return;
      meta.rook.push({ ...m, attempt: meta.attempt });
      learned.push(m);
    };
    for (const b of s.people.rook?.beliefs || []) if (b.via === 'saw' && NOTABLE.has(b.kind)) learn({ kind: b.kind, x: b.x, z: b.z, text: b.text.replace('{who}', sim.nameOf(b.who === 'you' ? 'player' : b.who)), place: b.place, clock: b.clock });
    if (at) learn({ kind: 'death', x: at.x, z: at.z, text: reason, place: sim.placeNear(at.x, at.z), clock: s.clock });
    for (const p of Object.values(s.people)) if (p.ticket) meta.carried[p.id] = { trust: p.trust, beliefs: p.beliefs.map((b) => ({ ...b, carried: true, told: true })), attempt: meta.attempt };
    meta.timelines.push({ attempt: meta.attempt, mission: s.mission?.id || null, reason, clock: s.clock, x: at?.x ?? s.player.x, z: at?.z ?? s.player.z, trail: sim.frames.filter((_, i) => i % 5 === 0).slice(-120).map((f) => [f.p[0], f.p[1], f.r ? f.r[0] : null, f.r ? f.r[1] : null]) });
    if (meta.timelines.length > 6) meta.timelines.shift();
    meta.attempt++;
    meta.reloads++;
    restore(sim.slot || S());
    sim.out({ type: 'restart', reason, learned, attempt: meta.attempt, marks: sim.marks.map((m) => m.label) });
    mission()?.onReload?.(sim, reason);
    sim.radio.onReload();
  };

  function restore(state) {
    sim.s = structuredClone(state);
    const s = sim.s;
    for (const [id, c] of Object.entries(sim.meta.carried)) {
      const p = s.people[id];
      if (!p) continue;
      p.ticket = false;
      p.remembers = c.attempt;
      p.trust = Math.max(p.trust, c.trust);
      for (const b of c.beliefs) if (!p.beliefs.some((x) => x.eventId === b.eventId && x.clock === b.clock)) p.beliefs.push({ ...b, eventId: `${b.eventId}~${c.attempt}` });
    }
    sim.frames = sim.frames.filter((f) => f.t < s.t);
    sim.clips = sim.clips.filter((c) => c.t < s.t);
    sim.lines = sim.lines.filter((l) => l.t < s.t);
    sim.out({ type: 'place' });
  }

  sim.resumeFrom = (label) => {
    const m = sim.marks.find((x) => x.label === label);
    if (!m) return false;
    restore(m.state);
    sim.marks = sim.marks.filter((x) => x.t <= m.t);
    sim.out({ type: 'skipped', label });
    mission()?.onReload?.(sim, 'skip');
    return true;
  };

  sim.giveTicket = (id) => {
    const p = S().people[id];
    if (!p || sim.meta.tickets < 1) return false;
    sim.meta.tickets--;
    p.ticket = true;
    minds.happen({ kind: 'ticket', by: 'player', x: p.x, z: p.z, see: 6, silent: true, text: `you handed ${p.name} a transfer ticket` });
    sim.note(`${p.name} is holding a transfer ticket. If Rook reloads, they will remember this.`);
    return true;
  };

  sim.remembers = (kind) => sim.meta.rook.find((m) => m.kind === kind) || null;
  sim.note = (text, key = null) => {
    if (sim.meta.notes.some((n) => (key && n.key === key) || n.text === text)) return;
    sim.meta.notes.push({ text, key, attempt: sim.meta.attempt, clock: S().clock });
    sim.out({ type: 'note', text });
  };

  // ---------------------------------------------------------------- replay footage

  function recordFrame() {
    const s = S();
    const p = s.player;
    const r = s.people.rook;
    const w = s.items.pouch47 && s.mission?.id === 'wrongFare' ? items.where('pouch47') : null;
    const near = (o) => distXZ(o.x, o.z, p.x, p.z) < 130 || (r && distXZ(o.x, o.z, r.x, r.z) < 70);
    const round = (v) => Math.round(v * 100) / 100;
    sim.frames.push({
      t: s.t, clock: s.clock, p: [round(p.x), round(p.z), round(p.yaw), p.mode === 'cab' ? 1 : 0, p.hidden ? 1 : 0], c: [round(s.cab.x), round(s.cab.z), round(s.cab.yaw)],
      it: w ? [round(w.x), round(w.z), s.items.pouch47.holder] : null,
      r: r && !r.out ? [round(r.x), round(r.z), round(r.yaw), r.inCar || 0] : null,
      cars: Object.values(s.cars).filter(near).map((c) => [c.id, round(c.x), round(c.z), round(c.yaw)]),
      ppl: Object.values(s.people).filter((q) => q.id !== 'rook' && !q.out && !q.away && !q.inCar && !q.transit && near(q)).map((q) => [q.id, round(q.x), round(q.z), round(q.yaw), q.path ? 1 : 0]),
    });
    if (sim.frames.length > 4500) sim.frames.splice(0, 500);
  }
  // kind 'truth' is what you did, 'rook' is what he thought was happening.
  sim.mark = (kind, label, data = {}) => {
    const s = S();
    sim.clips.push({ kind, label, t: s.t, clock: s.clock, x: s.player.x, z: s.player.z, ...data });
  };

  // ---------------------------------------------------------------- promises

  sim.promise = (who, place, at, { keeps = true, why = '' } = {}) => {
    const s = S();
    const a = { id: `a${++s.seq}`, who, place, at, keeps, why, status: 'agreed', made: s.clock };
    s.appointments.push(a);
    sim.note(`${sim.nameOf(who)} agreed to meet you at ${PLACES[place].name} at ${formatClock(at)}.`);
    return a;
  };
  function appointments() {
    const s = S();
    for (const a of s.appointments) {
      if (a.status !== 'agreed') continue;
      let late = s.clock - a.at;
      if (late < -720) late += 1440;
      if (late < -2 || late > 720) continue;
      if (sim.nearPlace(a.place, 22) && a.keeps && late > -2) {
        a.status = 'kept';
        minds.happen({ kind: 'meeting', by: a.who, x: PLACES[a.place].x, z: PLACES[a.place].z, see: 10, silent: true, text: `{who} turned up at ${PLACES[a.place].name} as promised` });
        sim.cue(`${sim.nameOf(a.who)} is here, as promised.`);
        s.people[a.who].trust += 1;
      } else if (late > 10) {
        a.status = a.keeps ? 'missed by you' : 'stood you up';
        if (!a.keeps && sim.nearPlace(a.place, 26)) sim.cue(`Ten minutes past. ${sim.nameOf(a.who)} is not coming.`);
        if (a.keeps && s.people[a.who]) s.people[a.who].trust -= 1;
      }
    }
  }

  // ---------------------------------------------------------------- things you can do anywhere

  // Two things on offer never share a key. The first keeps it, and the other gets a spare one.
  function ownKeys(list) {
    const used = new Set();
    for (const a of list) {
      if (!a.key) continue;
      if (used.has(a.key)) a.key = ['K', 'O', 'U', 'I'].find((x) => !used.has(x)) || null;
      used.add(a.key);
    }
    return list;
  }

  sim.actions = () => {
    const s = S();
    if (!s || sim.frozen) return [];
    const p = s.player;
    const list = [...(mission()?.actions?.(sim) || [])];
    if (mission()?.exclusive?.(sim)) return ownKeys(list);
    const add = (id, label, key, extra = {}) => { if (!list.some((a) => a.id === id)) list.push({ id, label, key, ...extra }); };
    const still = Math.abs(p.speed) < 1.2;
    if (s.talk) return list;
    if (p.hidden) add('unhide', 'Climb out of the boot', 'E');
    else {
      const who = nearestPerson(p.mode === 'cab' ? 8.5 : 3.6);
      if (who && still) add(`talk:${who.id}`, `Talk to ${who.name}`, 'F');
      if (p.mode === 'cab') {
        if (still) add('exit', 'Get out', 'E');
        add('lock', p.locked ? 'Unlock doors' : 'Lock doors', 'L', { minor: true });
        if (p.vehicle.kind === 'taxi' || p.vehicle.kind === 'taxivan') add('light', p.lightOn ? 'Roof light off' : 'Roof light on', 'T', { minor: true });
      } else {
        if (!s.cab.gone && distXZ(p.x, p.z, s.cab.x, s.cab.z) < 4.2) add('enter', `Get in the ${p.vehicle.kind === 'taxi' ? 'cab' : p.vehicle.kind}`, 'E');
        const spare = Object.values(s.cars).find((c) => !c.driver && !c.unit && c.speed < 1 && c.kind !== 'bike' && distXZ(c.x, c.z, p.x, p.z) < c.len / 2 + 2 && c.id !== 'rookcar' && c.id !== 'garbage');
        if (spare) add(`steal:${spare.id}`, spare.plate === '7K61' ? 'Get back in your cab' : `Take the ${{ police: 'police car', delivery: 'delivery van', taxivan: 'shuttle' }[spare.kind] || spare.kind}`, 'E');
        if (p.cover === 'busker') add('busk', p.playing ? 'Stop playing' : 'Play something', 'B');
      }
      const atBoot = p.mode === 'foot' && !s.cab.gone && distXZ(p.x, p.z, s.cab.x - Math.sin(s.cab.yaw) * 2.6, s.cab.z - Math.cos(s.cab.yaw) * 2.6) < 2;
      let slot = 0;
      if (atBoot) for (const c of Object.values(COVERS)) if (c.id !== p.cover && (c.id !== 'police' || sim.meta.flags.policeUniform)) add(`cover:${c.id}`, `Change into ${c.id === 'taxi' ? 'your own jacket' : `the ${c.name.toLowerCase()} outfit`}`, String(++slot), { minor: true });
      if (sim.nearPlace('garage', 13) && still) {
        for (const [kind, colour, label] of [['taxi', 'yellow', 'the yellow cab'], ['sedan', 'grey', 'a grey sedan'], ['delivery', 'white', 'a delivery van'], ['taxivan', 'yellow', 'the hotel shuttle']]) if (p.mode === 'cab' && p.vehicle.kind !== kind) add(`garage:${kind}:${colour}`, `Leave in ${label}`, { taxi: '6', sedan: '7', delivery: '8', taxivan: '9' }[kind], { minor: true });
        if (p.mode === 'cab' && sim.meta.flags.plates) add('plates', 'Put on the forged plates', 'P', { minor: true });
      }
    }
    return ownKeys(list);
  };

  function nearestPerson(r) {
    const p = S().player;
    let best = null;
    let bestD = r;
    for (const q of Object.values(S().people)) {
      if (q.out || q.away || q.inCar || q.transit || q.mute) continue;
      const d = distXZ(p.x, p.z, q.x, q.z);
      if (d < bestD) [bestD, best] = [d, q];
    }
    return best;
  }
  sim.nearestPerson = nearestPerson;

  sim.act = (id) => {
    const s = S();
    if (!s || sim.frozen) return false;
    const p = s.player;
    const offered = sim.actions().find((a) => a.id === id);
    if (mission()?.act?.(sim, id, offered)) return true;
    if (!offered && !['horn', 'mirror', 'lock', 'light'].includes(id)) return false;
    const [verb, a, b] = id.split(':');
    if (verb === 'talk') return sim.talk.start(a);
    if (verb === 'exit') return sim.exitCar();
    if (verb === 'enter') return sim.enterCar();
    if (verb === 'steal') return sim.steal(a);
    if (verb === 'mirror') {
      p.mirror = !p.mirror;
      return true;
    }
    if (verb === 'lock') {
      p.locked = !p.locked;
      sim.sfx('lock');
      return true;
    }
    if (verb === 'light') {
      p.lightOn = !p.lightOn;
      sim.sfx('click');
      return true;
    }
    if (verb === 'busk') {
      p.playing = !p.playing;
      if (p.playing) cover.actOrdinary('busk', 14, 'Just a busker');
      return true;
    }
    if (verb === 'horn') return sim.horn();
    if (verb === 'cover') return sim.wear(a);
    if (verb === 'garage') return sim.changeCar(a, b);
    if (verb === 'plates') {
      p.vehicle.plate = '9N22';
      sim.meta.flags.plates = false;
      minds.happen({ kind: 'plates', by: 'player', x: p.x, z: p.z, see: 9, look: sim.look(), text: '{who} changed the plates on that car' });
      sim.cue('New plates: 9N22. The sevens are better than the city makes them.');
      return true;
    }
    if (verb === 'unhide') {
      const car = s.cars[p.hidden] || s.cab;
      p.hidden = null;
      Object.assign(p, { x: car.x - Math.sin(car.yaw) * 3.4, z: car.z - Math.cos(car.yaw) * 3.4, mode: 'foot', speed: 0 });
      sim.out({ type: 'place' });
      minds.happen({ kind: 'boot', by: 'player', x: p.x, z: p.z, see: 30, look: sim.look(), text: '{who} climbed out of a car boot' });
      return true;
    }
    return false;
  };

  sim.exitCar = () => {
    const p = S().player;
    if (p.mode !== 'cab') return false;
    const side = { x: p.x + Math.cos(p.yaw) * 1.9, z: p.z - Math.sin(p.yaw) * 1.9 }; // driver's side is the left
    const r = city.resolveCircle(side.x, side.z, 0.55);
    Object.assign(p, { mode: 'foot', x: r.x, z: r.z, speed: 0, mirror: false });
    sim.sfx('door');
    sim.out({ type: 'place' });
    minds.happen({ kind: 'sighting', by: 'player', x: p.x, z: p.z, see: 16, look: { ...sim.look(), vehicle: p.vehicle.kind, colour: p.vehicle.colour, plate: p.vehicle.plate }, text: '{who} got out of that car' });
    return true;
  };
  sim.enterCar = () => {
    const s = S();
    Object.assign(s.player, { mode: 'cab', x: s.cab.x, z: s.cab.z, yaw: s.cab.yaw, speed: 0, playing: false });
    sim.sfx('door');
    sim.out({ type: 'place' });
    return true;
  };
  sim.horn = () => {
    const s = S();
    const p = s.player;
    const since = s.t - (p.hornAt ?? -99);
    if (since < 1) return false;
    const fresh = since > 14;
    p.hornAt = s.t;
    sim.sfx('horn');
    if (fresh) sim.distract(p.x, p.z, 34, 3, { why: 'the horn' });
    minds.happen({ kind: 'noise', by: 'player', x: p.x, z: p.z, see: 0, hear: 40, heardAs: 'somebody leaning on a horn', text: 'somebody leaned on a horn', look: sim.look() });
    const jam = Object.values(s.cars).find((c) => c.kind !== 'police' && distXZ(c.x, c.z, p.x, p.z) < 12);
    if (jam && cover.actOrdinary('argument', 18, 'Shouting at another driver, like everyone')) sim.say('You', 'Sometime today, maestro!');
    return true;
  };
  sim.wear = (id) => {
    const s = S();
    if (!COVERS[id]) return false;
    s.player.cover = id;
    s.player.playing = false;
    s.player.parcel = false;
    for (const w of Object.values(s.cover.eyes)) w.value *= 0.5;
    minds.happen({ kind: 'disguise', by: 'player', x: s.player.x, z: s.player.z, see: 14, look: sim.look(), text: '{who} changed clothes at the back of a car' });
    sim.out({ type: 'cover', id });
    sim.cue(`You are now a ${COVERS[id].name.toLowerCase()}. What gives you away: ${COVERS[id].tell.toLowerCase()}`);
    return true;
  };
  // Changing cars breaks the trail for everybody except the man who watched you do it.
  sim.changeCar = (kind, colour) => {
    const s = S();
    const plates = { taxi: '7K61', sedan: 'HQD 4471', delivery: 'BX 90 214', taxivan: 'MARLOWE 2' };
    const old = { ...s.player.vehicle };
    s.player.vehicle = { id: 'cab', kind, colour, plate: plates[kind] || 'KDR 2209' };
    minds.happen({ kind: 'carswap', by: 'player', x: s.player.x, z: s.player.z, see: 20, look: sim.look(), was: old, text: `{who} left a ${old.colour} ${old.kind} and drove out in a ${colour} ${kind}` });
    for (const w of Object.values(s.cover.eyes)) w.value *= 0.35;
    s.cover.follow = {};
    sim.out({ type: 'vehicle', kind });
    if (!s.people.osei.out) sim.say('Osei', 'I did not see that. I remember it, but I did not see it.');
    return true;
  };

  // Take somebody else's vehicle. Yours stays where you left it, with your plate on it.
  sim.steal = (carId) => {
    const s = S();
    const p = s.player;
    const c = s.cars[carId];
    if (!c || p.mode !== 'foot') return false;
    if (!s.cab.gone) sim.car(`left${++s.seq}`, p.vehicle.kind, { colour: p.vehicle.colour, plate: p.vehicle.plate, x: s.cab.x, z: s.cab.z, yaw: s.cab.yaw, arrived: true, parked: true });
    const mine = c.plate === '7K61';
    delete s.cars[carId];
    p.vehicle = { id: 'cab', kind: c.kind, colour: c.colour, plate: c.plate, stolen: !mine };
    s.cab = { x: c.x, z: c.z, yaw: c.yaw };
    Object.assign(p, { mode: 'cab', x: c.x, z: c.z, yaw: c.yaw, speed: 0, locked: true });
    sim.sfx('door');
    sim.out({ type: 'vehicle', kind: c.kind, colour: c.colour });
    sim.out({ type: 'place' });
    const e = mine ? null : minds.happen({ kind: 'theft', by: 'player', x: c.x, z: c.z, see: 44, hear: c.unit || c.kind === 'police' ? 60 : 24, heardAs: c.kind === 'police' ? 'a police siren starting up' : 'a car alarm', look: { ...sim.look(), inside: false }, text: `{who} got into a ${c.kind === 'police' ? 'police car' : c.kind} and drove off`, victim: c.driver || c.owner || null });
    if (e && c.owner) s.missing.push({ eventId: e.id, owner: c.owner, kind: c.kind, colour: c.colour, plate: c.plate, x: c.x, z: c.z, at: s.t });
    return true;
  };
  sim.stealAmbient = (data) => {
    const id = `ambient${++S().seq}`;
    sim.car(id, data.kind, { ...data, id, arrived: true });
    return sim.steal(id);
  };

  // Collisions between your car and story cars. The view pushes the physical car; this decides what it means.
  sim.bump = (carId, force) => {
    const s = S();
    const c = s.cars[carId];
    if (!c || force < 3 || s.t - c.shovedAt < 1) return;
    c.shovedAt = s.t;
    c.dead = Math.max(c.dead, c.unit ? clamp(force * 0.85, 2, 13) : clamp(force * 0.3, 0.6, 4));
    c.repath = 0;
    minds.happen({ kind: 'ram', by: 'player', x: c.x, z: c.z, see: 46, hear: 55, heardAs: 'metal hitting metal', look: sim.look(), text: `{who} drove into ${c.unit ? 'a police car' : `a ${c.kind}`}`, target: carId });
    mission()?.onBump?.(sim, c, force);
  };
  sim.touching = () => {
    const s = S();
    if (s.player.mode !== 'cab') return [];
    const me = sim.playerCar();
    return Object.values(s.cars).map((c) => ({ car: c, hit: overlap(me, c) })).filter((x) => x.hit);
  };

  // ---------------------------------------------------------------- missions

  sim.start = (id, data = {}) => {
    const s = S();
    Object.assign(s, { timers: [], cars: {}, talk: null, jams: {}, rate: 1, collectible: null, distraction: null });
    s.cover = freshCover();
    s.police = { ...freshPolice(), arrested: s.police.arrested };
    for (const p of Object.values(s.people)) Object.assign(p, { busy: false, inCar: null, mute: false });
    s.player.passenger = null;
    s.player.hidden = null;
    s.player.mirror = false;
    delete s.people.rook;
    s.mission = { id, stage: 'start', since: s.t, began: s.t, ...data };
    sim.frames = [];
    sim.clips = [];
    sim.lines = [];
    sim.marks = [];
    sim.meta.attempt = 1;
    sim.meta.rook = sim.meta.rook.filter((m) => m.kind === 'locked');
    sim.meta.carried = {};
    sim.meta.tickets = 1;
    missions[id].start(sim);
    sim.out({ type: 'mission', id, title: missions[id].title });
    sim.out({ type: 'place' });
    if (sim.s.mission?.id === id && !missions[id].ownSave) sim.save('mission start');
  };
  sim.stage = (name) => {
    const m = S().mission;
    m.stage = name;
    m.since = S().t;
  };
  sim.finish = (result) => {
    const s = S();
    const id = s.mission.id;
    sim.meta.finished[id] = { ...result, attempts: sim.meta.attempt, clock: s.clock };
    sim.out({ type: 'finished', id, result });
  };
  sim.free = () => {
    const s = S();
    Object.assign(s, { cars: {}, timers: [], talk: null, rate: 20, collectible: null });
    for (const p of Object.values(s.people)) Object.assign(p, { busy: false, inCar: null, mute: false, then: null });
    delete s.people.rook;
    s.player.passenger = null;
    s.police = { ...freshPolice(), arrested: s.police.arrested, plates: s.police.plates };
    s.cover = freshCover();
    s.mission = { id: 'free', stage: 'roam', since: s.t, began: s.t };
    missions.free.start(sim);
    sim.slot = null;
    placeRoutines(false);
  };

  sim.addRook = (extra = {}) => sim.addPerson({ id: 'rook', name: 'Rook', job: 'player', look: 'm:king', contacts: [], recall: 1, eyesight: 60 }, { busy: true, mute: true, hp: 100, holding: [], fov: 2.2, ...extra });

  return sim;
}
