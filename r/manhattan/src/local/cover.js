// How suspicious you look, to whom, and why. Suspicion is always held by a particular observer who
// could see you, and every change carries a reason that can be shown to the player.

import { clamp, distXZ } from './util.js';
import { coverNoun } from './minds.js';

export const LEVELS = [
  [85, 'MADE'],
  [60, 'WATCHED'],
  [35, 'NOTICED'],
  [0, 'ORDINARY'],
];

export function createCover(sim) {
  const S = () => sim.s;

  function add(observerId, amount, reason) {
    const s = S();
    const w = (s.cover.eyes[observerId] ||= { value: 0, reasons: [] });
    const before = level(w.value);
    w.value = clamp(w.value + amount, 0, 100);
    // Slow things, such as driving too fast for a while, add up to a reason of their own.
    let whole = amount;
    if (reason && Math.abs(amount) < 1.5) {
      const drip = (w.drip ||= {});
      drip[reason] = (drip[reason] || 0) + amount;
      whole = Math.abs(drip[reason]) >= 1.5 ? drip[reason] : 0;
      if (whole) drip[reason] = 0;
    }
    if (reason && whole) {
      const last = w.reasons[w.reasons.length - 1];
      if (last?.why === reason) {
        last.amount += whole;
        last.t = s.t;
      } else w.reasons.push({ why: reason, amount: whole, t: s.t });
      if (w.reasons.length > 8) w.reasons.shift();
    }
    const after = level(w.value);
    if (after !== before) sim.onSuspicion(observerId, after, before, reason);
    return w.value;
  }

  const level = (v) => LEVELS.find(([min]) => v >= min)[1];
  const of = (id) => S().cover.eyes[id]?.value || 0;

  function highest() {
    const eyes = Object.entries(S().cover.eyes);
    let best = null;
    for (const [id, w] of eyes) if (!best || w.value > best.value) best = { id, value: w.value, reasons: w.reasons };
    return best || { id: null, value: 0, reasons: [] };
  }

  // Something ordinary people do. Works once per kind every so often, or it becomes a routine of its own.
  function actOrdinary(kind, amount, reason) {
    const s = S();
    const last = s.cover.ordinary[kind] ?? -999;
    if (s.t - last < 45) return false;
    s.cover.ordinary[kind] = s.t;
    for (const id of Object.keys(s.cover.eyes)) if (sim.canSeePlayer(id)) add(id, -amount, reason);
    s.cover.good.push({ t: s.t, reason });
    if (s.cover.good.length > 12) s.cover.good.shift();
    return true;
  }

  // Called twice a second for each observer who has a reason to check mirrors.
  function watch(observerId, observer, dt) {
    const s = S();
    const p = s.player;
    const c = s.cover;
    const seen = sim.canSeePlayer(observerId, 75);
    const w = (c.eyes[observerId] ||= { value: 0, reasons: [] });
    if (!seen) {
      if (w.value < 85) w.value = Math.max(0, w.value - 0.6 * dt);
      return;
    }
    const inCar = p.mode === 'cab';
    const alibi = Boolean(p.passenger) || c.fareUntil > s.t;
    const d = distXZ(p.x, p.z, observer.x, observer.z);

    // Following: count the corners you have taken straight after them.
    if (inCar && observer.speed > 2) {
      const here = sim.city.streets.nearestEdge(p.x, p.z, p.yaw)?.edge.id;
      const there = sim.city.streets.nearestEdge(observer.x, observer.z, observer.yaw)?.edge.id;
      const f = (c.follow[observerId] ||= { trail: [], turns: 0, last: null });
      if (there !== undefined && f.trail[f.trail.length - 1] !== there) {
        f.trail.push(there);
        if (f.trail.length > 6) f.trail.shift();
      }
      if (here !== undefined && here !== f.last && f.trail.includes(here) && d < 60) {
        f.last = here;
        f.turns++;
        if (f.turns >= 3) add(observerId, alibi ? 4 : 13, alibi ? `${f.turns} corners behind them, but there's a passenger in the back` : `${f.turns} corners behind them, no passenger`);
      }
    }

    // Loitering near somebody who has noticed the time.
    if (inCar && Math.abs(p.speed) < 0.6 && d < 45) {
      c.idle = (c.idle || 0) + dt;
      const limit = p.cover === 'taxi' && p.lightOn && !p.passenger ? 70 : 35;
      if (c.idle > limit) add(observerId, 1.2 * dt, p.lightOn ? 'Parked in the same spot a long time' : 'Parked with the roof light off, waiting for nobody');
    } else if (Math.abs(p.speed) > 3) c.idle = 0;
    if (!inCar && p.cover !== 'busker' && Math.abs(p.speed) < 0.3 && d < 18) {
      c.idleFoot = (c.idleFoot || 0) + dt;
      if (c.idleFoot > 25) add(observerId, 1.5 * dt, 'Standing around near them');
    } else if (!inCar) c.idleFoot = 0;
    if (p.cover === 'busker' && p.playing && d < 30) c.idleFoot = 0;

    // Tells that belong to a cover.
    if (p.cover === 'taxi' && inCar && !p.lightOn && !p.passenger && c.laps >= 2) add(observerId, 1.6 * dt, 'Circling the block, roof light off');
    if (p.cover === 'police' && d < 14 && observer.job === 'police officer') add(observerId, 6 * dt, "Another officer, and I don't know this one");
    if (inCar && Math.abs(p.speed) > 17 && observer.job !== 'player') add(observerId, 0.8 * dt, 'Driving like the police are behind them');
    if (sim.isWantedVehicle(p.vehicle) && observer.job === 'police officer') add(observerId, 22 * dt, `Matches the description: ${p.vehicle.colour} ${p.vehicle.kind}`);
    if (alibi && w.value > 0) add(observerId, -0.8 * dt, null);
  }

  // Lap counting for "keeps going round the block".
  function trackLaps() {
    const s = S();
    const p = s.player;
    if (p.mode !== 'cab') return;
    const e = sim.city.streets.nearestEdge(p.x, p.z, p.yaw)?.edge.id;
    const c = s.cover;
    if (e === undefined || c.visits[c.visits.length - 1]?.e === e) return;
    c.visits.push({ e, t: s.t });
    c.visits = c.visits.filter((v) => s.t - v.t < 180).slice(-24);
    c.laps = c.visits.filter((v) => v.e === e).length - 1;
  }

  const describe = () => {
    const p = S().player;
    return `a ${p.mode === 'cab' ? `${p.vehicle.colour} ${p.vehicle.kind}` : coverNoun(p.cover)}`;
  };

  return { add, of, level, highest, actOrdinary, watch, trackLaps, describe };
}

export const freshCover = () => ({ eyes: {}, ordinary: {}, good: [], follow: {}, visits: [], laps: 0, idle: 0, idleFoot: 0, fareUntil: -1 });
