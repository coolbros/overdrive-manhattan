// The police know only what somebody told them. A plate, a vehicle and a face are three separate leads.

import { angleDiff, distXZ, nextRandom } from './util.js';
import { makeCar, setPath } from './cars.js';

export function createPolice(sim) {
  const S = () => sim.s;

  // A report becomes a lead. Its mistakes come with it.
  function report(belief, from) {
    const s = S();
    const pol = s.police;
    const lead = { t: s.t, from, via: belief.via, kind: belief.kind, vehicle: belief.vehicle || null, colour: belief.colour || null, plate: belief.plate || null, who: belief.who, place: belief.place, eventId: belief.eventId, x: belief.x, z: belief.z, mistaken: belief.mistaken || false };
    pol.leads.push(lead);
    if (pol.leads.length > 20) pol.leads.shift();
    if (lead.plate && !pol.plates.includes(lead.plate)) {
      pol.plates.push(lead.plate);
      sim.say('NYPD', `All units, plate ${spell(lead.plate)}. Driver unidentified.`, { kind: 'police' });
    } else if (lead.vehicle) sim.say('NYPD', `All units, looking for a ${[lead.colour, lead.vehicle].filter(Boolean).join(' ')} near ${lead.place}. ${lead.via === 'saw' ? 'Witness saw it.' : 'Second-hand.'}`, { kind: 'police' });
    if (lead.who === 'you') identify(from);
    return lead;
  }

  function identify(source) {
    const pol = S().police;
    if (pol.identified) return;
    pol.identified = true;
    pol.identifiedBy = source;
    sim.say('NYPD', 'We have a name for the driver. Repeat, driver identified.', { kind: 'police' });
    sim.out({ type: 'sfx', name: 'wanted' });
  }

  function matches(vehicle) {
    const pol = S().police;
    if (!vehicle) return false;
    if (vehicle.plate && pol.plates.includes(vehicle.plate)) return true;
    return pol.leads.some((l) => S().t - l.t < 150 && l.vehicle === vehicle.kind && l.colour === vehicle.colour && !(vehicle.colour === 'yellow' && !l.plate) && !l.cleared);
  }

  const spell = (p) => p.split(' ').map((part) => part.split('').join('-')).join(', ');

  function spawnUnit(near, { min = 90, max = 230, id = null } = {}) {
    const s = S();
    const cars = Object.values(s.cars);
    const free = sim.city.streets.nodes.filter((n) => !cars.some((c) => distXZ(c.x, c.z, n.x, n.z) < 14));
    const away = (n) => distXZ(n.x, n.z, near.x, near.z);
    const fits = free.filter((n) => away(n) >= min && away(n) <= max);
    // Nothing in range is free: the closest corner that is.
    const miss = (n) => Math.abs(away(n) - (min + max) / 2);
    const choice = fits.length ? fits[Math.floor(nextRandom(s) * fits.length)] : free.reduce((a, b) => (miss(b) < miss(a) ? b : a));
    const car = makeCar(id || `unit${++s.seq}`, 'police', { colour: 'white', x: choice.x, z: choice.z, max: 17.9, accel: 8.5, unit: true, repath: 0, lure: null });
    s.cars[car.id] = car;
    return car;
  }

  const units = () => Object.values(S().cars).filter((c) => c.unit);

  // Drive every cruiser towards whatever it is chasing. A unit that believes a false report goes there first.
  function stepUnits(dt, targetOf) {
    const s = S();
    for (const u of units()) {
      if (u.dead > 0) continue;
      if (u.lure) {
        if (s.t > u.lure.until || distXZ(u.x, u.z, u.lure.x, u.lure.z) < 16) {
          u.lure = null;
          u.repath = 0;
        }
      }
      const goal = u.lure || targetOf(u);
      if (!goal) {
        if (u.post) u.path = null; // told to stand here
        else patrol(u, dt);
        continue;
      }
      u.repath -= dt;
      const d = distXZ(u.x, u.z, goal.x, goal.z);
      if (d < 26 && !u.lure && !sim.city.vision.wallBetween(u.x, u.z, goal.x, goal.z)) {
        setPath(u, [[u.x, u.z], [goal.x + Math.sin(goal.yaw || 0) * (goal.speed || 0) * 0.4, goal.z + Math.cos(goal.yaw || 0) * (goal.speed || 0) * 0.4]], { offset: 0 });
        u.repath = 0.3;
      } else if (u.repath <= 0 || !u.path || u.arrived) {
        const r = sim.city.streets.route(u, goal, { wrongWay: 1.6, yaw: u.speed > 4 ? u.yaw : null, avoid: sim.jams(u.id) });
        if (r) setPath(u, [[u.x, u.z], ...r.pts.slice(1)], { offset: 1.2 });
        u.repath = 2.2 + nextRandom(s);
      }
      if (u.stuck > 2.2) {
        u.repath = 0;
        u.stuck = 0;
        sim.noteJam(u);
      }
    }
  }

  function patrol(u, dt) {
    const s = S();
    u.repath -= dt;
    if (u.path && !u.arrived && u.repath > 0) return;
    const n = sim.city.streets.nodes;
    for (let i = 0; i < 30; i++) {
      const g = n[Math.floor(nextRandom(s) * n.length)];
      const d = distXZ(g.x, g.z, u.homeX ?? u.x, u.homeZ ?? u.z);
      if (d > 220 || d < 40) continue;
      const r = sim.city.streets.route(u, g);
      if (r) setPath(u, [[u.x, u.z], ...r.pts.slice(1)], { max: 9, offset: 1.6 });
      break;
    }
    u.repath = 30;
  }

  // You call something in. Units nearest to it go and look. Your voice stays on the tape.
  function falseReport(x, z, count, seconds) {
    const s = S();
    const list = units().filter((u) => u.dead <= 0 && !u.lure).sort((a, b) => distXZ(a.x, a.z, x, z) - distXZ(b.x, b.z, x, z)).slice(0, count);
    for (const u of list) {
      u.lure = { x, z, until: s.t + seconds };
      u.repath = 0;
      u.max = 17;
    }
    s.police.tape.push({ t: s.t, x, z, sent: list.length });
    return list.length;
  }

  function facing(u, target) {
    return Math.abs(angleDiff(u.yaw, Math.atan2(target.x - u.x, target.z - u.z))) < 1.2;
  }

  return { report, identify, matches, spawnUnit, units, stepUnits, falseReport, facing, spell };
}

export const freshPolice = () => ({ leads: [], plates: [], identified: false, identifiedBy: null, tape: [], arrested: null });
