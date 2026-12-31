// Rook. He plays Manhattan the way people play open worlds: straight at the marker, through anything
// in between, distracted by anything that glows. He only learns from what he personally witnessed.

import { overlap } from './cars.js';
import { clamp, distXZ, nextRandom } from './util.js';

const R = (sim) => sim.s.people.rook;

export const rook = {
  get: R,
  intoCar(sim, carId) {
    const r = R(sim);
    Object.assign(r, { inCar: carId, path: null, then: null });
    if (sim.s.cars[carId]) sim.s.cars[carId].driver = 'rook';
    sim.sfx('door', r.x, r.z);
  },
  outOfCar(sim, side = 1) {
    const r = R(sim);
    const c = sim.s.cars[r.inCar] || sim.s.cab;
    r.inCar = null;
    const spot = sim.city.resolveCircle(c.x + Math.cos(c.yaw) * 1.9 * side, c.z - Math.sin(c.yaw) * 1.9 * side, 0.5);
    Object.assign(r, { x: spot.x, z: spot.z, yaw: c.yaw });
    if (sim.s.cars[c.id]) sim.s.cars[c.id].driver = null;
    sim.sfx('door', r.x, r.z);
  },
  // He never walks anywhere he could run.
  run(sim, x, z, then, pace = 4.6) {
    return sim.walk('rook', x, z, { pace, then });
  },
  look(sim, x, z, seconds) {
    sim.face('rook', x, z, seconds);
  },
  // Something glows. He has a hundred to find.
  tempted(sim) {
    const s = sim.s;
    const c = s.collectible;
    const r = R(sim);
    if (!c || c.taken || !r || r.out || r.tempted || distXZ(r.x, r.z, c.x, c.z) > 75) return false;
    r.tempted = { backTo: r.inCar };
    if (r.inCar && s.cars[r.inCar]) {
      Object.assign(s.cars[r.inCar], { path: null, arrived: true, speed: 0 });
      rook.outOfCar(sim);
    }
    sim.cue('The man in the crown stops. Something is glowing.', { important: true });
    rook.run(sim, c.x, c.z, 'gotGlow', 5.4);
    r.gaze = null;
    return true;
  },
  grabGlow(sim) {
    const s = sim.s;
    const r = R(sim);
    if (s.collectible) {
      s.collectible.taken = true;
      sim.minds.happen({ kind: 'collectible', by: 'rook', x: r.x, z: r.z, see: 30, text: '{who} picked up something glowing and announced a number' });
      sim.say('Rook', 'Forty-one of a hundred. Yes!', { loud: true });
      sim.sfx('coin', r.x, r.z);
    }
    // He admires the counter, looks round for a second one, and only then remembers what he was doing.
    r.gaze = r.yaw + 1.4;
    r.gazeUntil = s.t + 4;
    sim.after(4, 'glowDone');
  },
  headBack(sim) {
    const r = R(sim);
    const c = sim.s.cars[r?.tempted?.backTo];
    if (c) rook.run(sim, c.x, c.z, 'backFromGlow', 3.4);
    else sim.fire('backFromGlow', {});
  },
};

// ------------------------------------------------------------------------------------------ pursuit

export function startChase(sim, carId, { units = 3, heat = 100 } = {}) {
  const s = sim.s;
  const c = s.cars[carId];
  s.mission.chase = { car: carId, heat, hp: 100, bust: 0, goal: null, retry: 0, lost: false, hits: 0, helped: [], since: s.t };
  for (let i = 0; i < units; i++) sim.police.spawnUnit(c, { min: 85 + i * 22, max: 190 + i * 30, id: `unit${i + 1}` });
  sim.out({ type: 'siren', on: true });
}

// Streets Rook has reason to avoid, from timelines that no longer happened.
export function avoidance(sim) {
  const m = new Map(sim.jams());
  for (const k of sim.meta.rook) {
    if (!['death', 'block', 'bus'].includes(k.kind)) continue;
    const e = sim.city.streets.nearestEdge(k.x, k.z);
    if (e && e.d < 14) m.set(e.edge.id, 420);
  }
  return m;
}

export function stepChase(sim, dt, { carId = null } = {}) {
  const s = sim.s;
  const ch = s.mission.chase;
  const c = s.cars[carId || ch.car];
  const r = R(sim);
  if (!c || !r) return 'gone';
  const units = sim.police.units();
  sim.police.stepUnits(dt, () => (ch.lost ? null : c));

  let nearest = Infinity;
  let seen = false;
  for (const u of units) {
    const d = distXZ(u.x, u.z, c.x, c.z);
    if (!u.lure && u.dead <= 0) nearest = Math.min(nearest, d);
    if (d < 58 && u.dead <= 0 && !u.lure && !sim.city.vision.wallBetween(u.x, u.z, c.x, c.z)) seen = true;
    const hit = overlap(c, u);
    if (hit) {
      c.x += hit.nx * hit.depth * 0.6;
      c.z += hit.nz * hit.depth * 0.6;
      u.x -= hit.nx * hit.depth * 0.4;
      u.z -= hit.nz * hit.depth * 0.4;
      if (s.t - (u.hitAt || -9) > 1.4) {
        u.hitAt = s.t;
        const force = Math.abs(u.speed) + Math.abs(c.speed) * 0.3;
        ch.hp -= clamp(force * 0.55, 3, 11);
        ch.hits++;
        sim.sfx('crash', c.x, c.z);
        u.dead = 0.9;
      }
    }
  }
  if (seen) {
    ch.heat = Math.min(100, ch.heat + 45 * dt);
    ch.lost = false;
  } else ch.heat = Math.max(0, ch.heat - 8.5 * dt);
  if (ch.heat <= 0 && !ch.lost) {
    ch.lost = true;
    ch.lostAt = s.t;
    ch.goal = null;
    // They split up and search the wrong blocks for a while.
    for (const u of units) {
      const n = sim.city.streets.nodes.filter((q) => distXZ(q.x, q.z, c.x, c.z) > 210 && distXZ(q.x, q.z, u.x, u.z) < 320);
      const g = n[Math.floor(nextRandom(s) * n.length)];
      if (g) u.lure = { x: g.x, z: g.z, until: s.t + 38 };
      u.repath = 0;
    }
    sim.out({ type: 'siren', on: false });
    return 'lost';
  }

  ch.bust = c.speed < 1.4 && nearest < 9.5 ? ch.bust + dt : Math.max(0, ch.bust - dt * 0.8);
  if (ch.bust > 4.2) return 'busted';
  if (ch.hp <= 0) return 'dead';

  ch.retry -= dt;
  const arrived = c.arrived || !c.path;
  if (!ch.lost && (arrived || ch.retry <= 0 || c.stuck > 1.6)) {
    if (c.stuck > 1.6) {
      sim.noteJam(c);
      c.stuck = 0;
      if (c.blockedBy === 'cab') sim.minds.happen({ kind: 'block', by: 'player', x: c.x, z: c.z, see: 20, look: sim.look(), text: '{who} was parked across the road' });
      // Back up and swing round, as people do when the button they are holding stops working.
      c.x -= Math.sin(c.yaw) * 2.4;
      c.z -= Math.cos(c.yaw) * 2.4;
      c.yaw += nextRandom(s) < 0.5 ? 1.2 : -1.2;
    }
    const target = escape(sim, c, units);
    if (target) sim.drive(c.id, target.x, target.z, { max: 19.5, wrongWay: 1.35, avoid: avoidance(sim), offset: 0.8, reckless: true });
    ch.goal = target ? [target.x, target.z] : null;
    ch.retry = 7;
  }
  return ch.lost ? 'clear' : 'chased';
}

// The junction whose shortest approach keeps him furthest from anyone with a siren.
function escape(sim, c, units) {
  const s = sim.s;
  let best = null;
  let bestScore = -Infinity;
  const live = units.filter((u) => u.dead <= 1 && !u.lure);
  for (const n of sim.city.streets.nodes) {
    const d = distXZ(n.x, n.z, c.x, c.z);
    if (d < 70 || d > 260) continue;
    if (distXZ(n.x, n.z, -40, 0) > 330) continue; // his map only goes as far as the mission area
    let score = nextRandom(s) * 30;
    for (const u of live) {
      const away = distXZ(n.x, n.z, u.x, u.z);
      score += Math.min(170, away) * 0.5;
      // A police car between him and the junction is worse than one at the junction.
      const mid = distXZ((n.x + c.x) / 2, (n.z + c.z) / 2, u.x, u.z);
      score += Math.min(90, mid) * 0.7;
    }
    const ahead = (Math.sin(c.yaw) * (n.x - c.x) + Math.cos(c.yaw) * (n.z - c.z)) / d;
    score += ahead * 26;
    if (score > bestScore) [bestScore, best] = [score, n];
  }
  return best;
}
