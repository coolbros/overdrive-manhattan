// What you have been asked to do, in one line, and where to circle on the map.
// It only ever repeats what somebody told you. It never says how.

import { ROUTE } from './missions/speedrunner.js';
import { PLACES } from './places.js';

const at = (id, name = null) => ({ x: PLACES[id].x, z: PLACES[id].z, name: name || PLACES[id].name.replace(/^the /, '') });

const WEAK = { door: 'Street door', lift: 'Lift', car: 'Parked car', light: 'Crossing' };

const TASKS = {
  opening: (sim, m) => (m.stage === 'start' && sim.meta.attempt === 1 ? ['Wait for a fare.'] : m.stage === 'start' ? ['You know what happens next.'] : null),
  wrongFare(sim, m) {
    const has = (id) => sim.s.items[id]?.holder === 'player';
    if (m.lost || m.won) return null;
    if (m.stage === 'drive') return ['Drive to Bluebird Coffee and pull over by the tables.', at('bluebird')];
    if (m.vane?.convinced && m.stage !== 'mailroom') return ['Let him deliver it, then empty the returns tray.', at('astor')];
    if (m.stage === 'mailroom' || m.mailroom) return ['Take pouch 47 out of the returns tray.', at('mailroom', 'Mailroom')];
    if (m.stage === 'chase') return ['Help the bank robber get away.', at('astor')];
    if (m.stage === 'deliver') return ['Keep him alive as far as One Astor.', at('astor')];
    const fake = m.swap ? 'The fake is in the pouch. Let him steal it.' : has('fakeList') ? 'Get your list into pouch 47.' : 'Collect the coffee from Pilar.';
    return [fake, m.stage === 'bluebird' || m.stage === 'watch' ? at('bluebird') : at('bank')];
  },
  mole(sim, m) {
    if (m.stage === 'watch') return ['Find out which pickup he drives to first.'];
    if (m.stage === 'confront') return ['Talk to Juno at Bluebird.', at('bluebird')];
    if (m.stage === 'raid') return sim.s.player.passenger === 'theo' ? ["Hide Theo in Osei's basement.", at('garage')] : ['Get Theo out before the police go up.', at('theoFlat')];
    if (m.stage === 'binned' || m.stage === 'truck') return ['Follow the phone. Say something near it.', sim.s.cars.garbage ? { x: sim.s.cars.garbage.x, z: sim.s.cars.garbage.z, name: 'Garbage truck' } : null];
    if (m.stage === 'decoy') return ['Choose where to send him.'];
    if (m.stage === 'lured') return ['Watch him go.'];
    return null;
  },
  passenger(sim, m) {
    if (m.stage === 'pickup') return ['Collect your fare from the Hotel Marlowe.', at('marlowe')];
    if (m.stage === 'ride') return ['She asked for Grand Central. Where you take her is up to you.', at('grandCentral')];
    return null;
  },
  fiveStars(sim, m) {
    const p = sim.s.player;
    const own = Object.values(sim.s.cars).find((c) => c.plate === '7K61');
    if (m.stage === 'dez' && m.dez === 'held' && p.vehicle.kind !== 'taxi') return ['All four are out. A yellow cab outside the precinct would free Dez. You left yours here.', own ? { x: own.x, z: own.z, name: 'Your cab' } : at('precinct')];
    if (m.stage === 'dez' && m.dez === 'held') return ['All four are out. Your yellow cab outside the precinct would free Dez. Or leave him.', at('precinct')];
    if (m.stage !== 'run') return null;
    return [`Draw the police away from the flat on 50th. ${m.vans} of 4 are out.${m.dez === 'held' ? ' They are holding Dez for it.' : ''}`, at('theoFlat', 'The flat')];
  },
  speedrunner(sim, m) {
    const v = sim.meta.vex;
    if (!v || m.stage === 'done') return null;
    const seen = v.watched.filter((k) => WEAK[k]);
    const start = { x: ROUTE.start[0], z: ROUTE.start[1], name: 'She starts here' };
    if (!seen.length) return ['Watch her run from the 49th Street station. Find out what it leans on.', start];
    // Every weak point you have watched her use stays on the map as a cross.
    const crosses = seen.map((k) => ({ x: ROUTE[k][0], z: ROUTE[k][1], name: WEAK[k], done: Boolean(v.blamed[k]) }));
    return [`Spoil the run without being the reason. ${v.ruined.length} of 3 ruined.`, null, crosses];
  },
  free(sim, m) {
    if (m.fare) return [`Take ${sim.nameOf(sim.s.player.passenger)} to ${PLACES[m.fare.to].name}.`, at(m.fare.to)];
    if (m.hail) {
      const h = sim.s.people[m.hail];
      return [`${h.name} has a hand up.`, { x: h.x, z: h.z, name: 'Fare' }];
    }
    return null;
  },
};

export function objective(sim) {
  const m = sim.s?.mission;
  const got = m && TASKS[m.id]?.(sim, m);
  if (!got) return { task: '', goal: null };
  return { task: got[0], goal: got[1] || null, crosses: got[2] || null };
}
