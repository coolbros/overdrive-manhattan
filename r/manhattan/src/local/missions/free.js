// Between jobs. Fares, neighbours, appointments, services, and the parts of the city that do not add up.

import { HOODS, PLACES } from '../places.js';
import { RESIDENT_BY_ID } from '../residents.js';
import { clamp, distXZ, nextRandom, pick } from '../util.js';
import { JOBS, missions } from './index.js';

const M = (sim) => sim.s.mission;

// Visible only through the glasses. Together they say who might be running the place.
export const ODDITIES = [
  { id: 'bench', x: 214, z: 330, title: 'Two benches', text: 'Two benches in Bryant Park with the same scratch, the same gum and the same initials. Through the glasses they share one label: BENCH_01.' },
  { id: 'phonebook', x: -186, z: 2, title: 'The staff door', text: 'The phone book holding the Marlowe\'s staff door open has one entry on every page. It is the hotel\'s own number, room 614.' },
  { id: 'lift', x: -60, z: -127, title: 'The lift at the Rodgers', text: 'There is a button above the top floor. The building stops. The button does not.' },
  { id: 'wire', x: 188, z: 208, title: 'The signal box', text: 'One wire goes down instead of along. It has been labelled by hand: KEEP CLOCK. DO NOT LET THEM SEE CLOCK.' },
  { id: 'paper', x: -7, z: 24, title: 'The late edition', text: 'The late edition has tomorrow\'s crossword, already filled in. Seven across is your plate number.' },
  { id: 'coat', x: 37, z: -116, title: 'The man in the coat', text: 'The same man in the same coat has crossed Duffy Square four times. Through the glasses there is no name above him, only the word EXTRA.' },
  { id: 'shirt', x: -179, z: -86, title: 'Ticket 47', text: 'Mr. Park has nine tickets for the same shirt. Each one was collected on the evening before it was dropped off.' },
  { id: 'cart', x: 54, z: -115, title: 'The hot dog cart', text: 'You look underneath. There is no gas bottle, no bread and no Stavros-sized gap where he stores nineteen thousand hot dogs. There is a small light, blinking.' },
  { id: 'lease', x: -298, z: -76, title: 'The lease', text: 'Every building on this block was sold on the same day, to the same buyer. In the box marked USE it says: SET.' },
];
const HAILERS = ['walter', 'brad', 'winnie', 'harold', 'emil', 'priya', 'margot', 'kofi', 'adaeze', 'rosa', 'cosmo', 'lindqvist', 'denise', 'gary', 'nadia', 'stavros'];
const DROPS = ['bluebird', 'bank', 'duffy', 'astor', 'diner', 'rodgers', 'laundry', 'marlowe', 'playwright', 'bryant', 'depot', 'newsstand', 'grandCentral'];
const PARKED = [['cruiser', 'police', 'white', 'NYPD 1804', 'precinct', 'halloran'], ['van', 'delivery', 'white', 'BX 90 214', 'silks', 'silk'], ['coupe', 'sports', 'black', 'GOR 1', 'marlowe', 'brad'], ['saloon', 'sedan', 'green', 'KDR 2209', 'laundry', 'park']];
const REMARKS = [
  'You missed the light. You know that was the light?', 'I like a driver who does not talk. That was not a hint. It was a review.', 'Do you ever get a fare twice in the same night and only one of you remembers?',
  'If you take Eighth I will tip you. If you take Broadway I will write to somebody.', 'My cousin drives. He says the trick is to look annoyed before anything happens.', 'Is that the radio or are you humming? Do not stop.',
];

export const free = {
  title: 'Off the Clock',
  start(sim) {
    const s = sim.s;
    const m = M(sim);
    Object.assign(m, { fare: null, nextHail: s.t + 6, wanted: 0, bust: 0, talkAt: 0, seenTheatre: false });
    s.player.hold = false;
    s.player.hidden = null;
    s.player.lightOn = true;
    s.rain = s.day % 3 === 1;
    if (s.flags.dezGone) s.people.dez.out = true;
    if (s.flags.theoTaken || s.flags.theoSafe) s.people.theo.out = true;
    Object.assign(s.people.juno, { seated: false, riding: false, wheeling: false, out: Boolean(s.flags.junoHurt) });
    s.people.calder.out = true;
    // Somebody always leaves one outside the precinct with the keys in it.
    for (const [id, kind, colour, plate, near, owner] of PARKED) {
      const e = sim.city.streets.nearestEdge(PLACES[near].x, PLACES[near].z);
      const spot = this.kerb(sim, [e.x, e.z]) || e;
      const road = sim.city.streets.nearestEdge(spot.x, spot.z);
      sim.car(id, kind, { colour, plate, x: road.x + (spot.x - road.x) * 0.72, z: road.z + (spot.z - road.z) * 0.72, yaw: sim.city.streets.headingAt(road), arrived: true, parked: true, owner });
    }
    const next = this.nextJob(sim);
    if (next) sim.after(5, 'offer');
    sim.out({ type: 'free' });
  },
  nextJob: (sim) => JOBS.find((id) => !sim.meta.finished[id]) || null,

  onEvent(sim, e) {
    if (e.by !== 'player' || !['theft', 'ram', 'crash'].includes(e.kind)) return;
    const officer = e.seenBy.some((id) => sim.s.people[id]?.job === 'police officer') || sim.police.units().some((u) => distXZ(u.x, u.z, e.x, e.z) < 70);
    if (officer || e.kind === 'ram') this.wanted(sim, e.kind === 'ram' ? 45 : 60);
  },
  onBelief(sim, p, b) {
    if (p.job === 'police officer' && b.via === 'told' && b.kind === 'theft') this.wanted(sim, 25);
  },
  wanted(sim, n) {
    const m = M(sim);
    const s = sim.s;
    if (m.wanted <= 0) {
      const count = 1 + Math.floor(nextRandom(s) * 2);
      for (let i = 0; i < count; i++) if (sim.police.units().length < 3) sim.police.spawnUnit(s.player, { min: 80, max: 180 });
      sim.out({ type: 'siren', on: true });
      sim.sfx('wanted');
    }
    m.wanted = clamp(m.wanted + n, 0, 100);
  },

  actions(sim) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const still = Math.abs(p.speed) < 1.2;
    const list = [];
    if (m.hail && p.mode === 'cab' && still && !p.passenger) {
      const h = s.people[m.hail];
      if (h && distXZ(h.x, h.z, p.x, p.z) < 11) list.push({ id: 'pickup', label: `Pick up ${h.name}`, key: 'E', big: true });
    }
    if (p.passenger && m.fare) {
      if (!s.talk) list.push({ id: 'chat', label: `Talk to ${sim.nameOf(p.passenger)}`, key: 'F' });
      if (still && sim.nearPlace(m.fare.to, 45)) list.push({ id: 'dropoff', label: `Drop off at ${PLACES[m.fare.to].name}`, key: 'E', big: true });
    }
    if (sim.meta.glasses) for (const o of ODDITIES) if (!sim.meta.found.includes(o.id) && sim.near(o.x, o.z, 13)) list.push({ id: `odd:${o.id}`, label: `Look closer: ${o.title}`, key: 'X', big: true });
    const hood = HOODS[sim.hoodAt(p.x, p.z)];
    if (hood.service === 'plate' && sim.nearPlace('soho', 30) && !sim.meta.flags.plates && p.cash >= 80) list.push({ id: 'buyplates', label: 'Buy forged plates from Bas ($80)', key: 'P' });
    if (hood.service === 'ticket' && sim.nearPlace('grandCentral', 45) && sim.meta.tickets < 2) list.push({ id: 'ticket', label: 'Take a transfer ticket from the lost-property window', key: 'P' });
    const next = this.nextJob(sim);
    if (next && !p.passenger && still) list.push({ id: `job:${next}`, label: `Take the job: ${missions[next].title}`, key: 'J', big: !m.hail });
    if (still && !p.passenger && m.wanted <= 0) list.push({ id: 'wait', label: 'Wait fifteen minutes', key: 'Z', minor: true });
    return list;
  },

  act(sim, id, offered) {
    if (!offered) return false;
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const [verb, arg] = id.split(':');
    if (verb === 'job') {
      sim.start(arg);
      return true;
    }
    if (verb === 'pickup') return this.pickup(sim);
    if (verb === 'chat') return sim.talk.start(p.passenger);
    if (verb === 'dropoff') return this.dropoff(sim);
    if (verb === 'wait') {
      s.clock += 15;
      for (const x of s.timers) x.at = Math.min(x.at, s.t + 8);
      sim.placeRoutines(false);
      sim.out({ type: 'waited', minutes: 15 });
      return true;
    }
    if (verb === 'odd') {
      const o = ODDITIES.find((x) => x.id === arg);
      sim.meta.found.push(arg);
      sim.note(o.text, `odd:${arg}`);
      sim.cue(o.text, { important: true, secs: 9 });
      const n = sim.meta.found.length;
      if (n === 3) sim.after(9, 'line', { who: 'Dispatch', text: 'I have found eleven of those over the years. I never wrote them down, because somebody would have had to file it.', kind: 'dispatch' });
      if (n === 6) sim.after(9, 'line', { who: 'Dispatch', text: 'Somebody bought the block. Somebody keeps a clock. Somebody puts the buses back. I do not think it is the men with the crowns, Seven-Kilo. I think they are customers.', kind: 'dispatch', important: true });
      if (n === ODDITIES.length) sim.after(9, 'last');
      return true;
    }
    if (verb === 'buyplates') {
      p.cash -= 80;
      sim.meta.flags.plates = true;
      sim.say('Bas', 'The sevens are correct. The city\'s sevens are not correct. Fit them at Osei\'s, he has the right screwdriver.');
      return true;
    }
    if (verb === 'ticket') {
      sim.meta.tickets++;
      sim.note('You have another transfer ticket. Whoever holds it remembers one evening that did not happen.', `ticket${sim.meta.tickets}`);
      return true;
    }
    return false;
  },

  pickup(sim) {
    const s = sim.s;
    const m = M(sim);
    const id = m.hail;
    const h = s.people[id];
    const to = pick(s, DROPS.filter((d) => !sim.nearPlace(d, 130) && d !== 'grandCentral'));
    Object.assign(h, { inCar: 'cab', path: null, busy: true });
    s.player.passenger = id;
    s.player.lightOn = false;
    m.hail = null;
    m.fare = { who: id, to, from: [s.player.x, s.player.z], since: s.t, said: 0 };
    s.cover.fareUntil = s.t + 400;
    sim.sfx('door');
    sim.say(h.name, id === 'walter' ? `${cap(PLACES[to].name)}. And mind the jacket, it is older than the bridge.` : `${cap(PLACES[to].name)}, please.${nextRandom(s) < 0.4 ? ' I am not late yet.' : ''}`);
    m.talkAt = s.t + 12;
    return true;
  },
  dropoff(sim) {
    const s = sim.s;
    const m = M(sim);
    const h = s.people[s.player.passenger];
    if (s.talk) sim.talk.end();
    const f = m.fare;
    const miles = distXZ(s.player.x, s.player.z, ...f.from) / 1609;
    const rough = f.bumps || 0;
    const fare = Math.round((3 + miles * 14 + Math.max(0, h.trust) * 2 - rough) * 100) / 100;
    s.player.cash += Math.max(2, Math.round(fare));
    h.trust += rough > 3 ? -0.5 : 0.6;
    h.knowsYou = true;
    Object.assign(h, { inCar: null, busy: false, place: null, x: s.player.x - Math.cos(s.player.yaw) * 2.2, z: s.player.z + Math.sin(s.player.yaw) * 2.2 });
    s.player.passenger = null;
    s.player.lightOn = true;
    m.fare = null;
    m.nextHail = s.t + 14;
    sim.sfx('meter');
    sim.minds.happen({ kind: 'fare', by: 'player', x: h.x, z: h.z, see: 14, look: sim.look(), text: `{who} dropped ${h.name} off` });
    sim.say(h.name, rough > 3 ? 'I would like it noted that I screamed quietly.' : pick(s, ['Keep it. I have a feeling I will see you again.', 'That was almost pleasant.', 'Thank you. If anyone asks, I took the train.']));
    sim.cue(`Fare: $${Math.max(2, Math.round(fare))}. ${h.name} would recognise you now.`);
    return true;
  },

  talk(sim, p, i) {
    // In Chinatown one sentence is enough.
    if (p.id === 'mei' && i.intent === 'spread') {
      for (const id of ['park', 'adaeze', 'bas', 'rosa', 'lorraine', 'halloran', 'denise']) sim.minds.remember(id, { eventId: `mei${sim.s.t}`, kind: 'rumour', text: i.raw.replace(/^.*?\b(that|everyone|people)\b\s*/i, '').replace(/[.!]+$/, ''), via: 'told', from: 'mei', who: null, sure: 0.7, clock: sim.s.clock, t: sim.s.t, hops: 1, place: 'Doyers Street' });
      return 'Consider it said. Consider it said by somebody else, last week, with more detail.';
    }
    return null;
  },

  on: {
    line: (sim, d) => sim.say(d.who, d.text, { kind: d.kind, important: d.important }),
    offer(sim) {
      const next = free.nextJob(sim);
      if (next && M(sim).id === 'free') sim.say('Dispatch', `When you have had enough of honest work: ${missions[next].title}. ${missions[next].brief}`, { kind: 'dispatch' });
    },
    last(sim) {
      sim.say('Dispatch', 'That is all nine. ...Seven-Kilo-Six-One, your name has just appeared on a board in a room I did not know we had. Under CAST. Somebody has crossed out the word EXTRA.', { kind: 'dispatch', important: true, secs: 12 });
      sim.meta.flags.cast = true;
    },
  },

  onBump(sim, _car, force) {
    const m = M(sim);
    if (m.fare) m.fare.bumps = (m.fare.bumps || 0) + force / 8;
  },

  step(sim, dt) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;

    // Somebody sticks a hand out if the light is on.
    if (!m.hail && !p.passenger && p.mode === 'cab' && p.lightOn && ['taxi', 'taxivan'].includes(p.vehicle.kind) && s.t > m.nextHail && m.wanted <= 0) {
      const id = !m.first ? 'walter' : pick(s, HAILERS.filter((h) => !s.people[h].out && !s.people[h].busy && s.people[h].place !== 'grandCentral'));
      m.first = true;
      const h = s.people[id];
      const open = h && this.pickupSpot(sim);
      if (open) {
        Object.assign(h, { x: open.x, z: open.z, busy: true, path: null, transit: null });
        m.hail = id;
        m.hailUntil = s.t + 60;
        sim.out({ type: 'gesture', who: id, name: 'hail' });
        sim.face(id, p.x, p.z, 50);
      } else m.nextHail = s.t + 10;
    }
    if (m.hail && (s.t > m.hailUntil || distXZ(s.people[m.hail].x, s.people[m.hail].z, p.x, p.z) > 220)) {
      Object.assign(s.people[m.hail], { busy: false, place: null });
      m.hail = null;
      m.nextHail = s.t + 12;
    }
    if (m.fare && !s.talk && s.t > m.talkAt && m.fare.said < 3) {
      m.fare.said++;
      m.talkAt = s.t + 22;
      const id = p.passenger;
      sim.say(sim.nameOf(id), m.fare.said === 1 && RESIDENT_BY_ID[id]?.chat.length ? pick(s, RESIDENT_BY_ID[id].chat) : pick(s, REMARKS));
      if (id === 'walter' && m.fare.said === 1) sim.after(3, 'line', { who: 'Walter Finch', text: 'It has gone quiet upstairs. The young woman. You would not know her.' });
    }

    // Four hundred people, one kerb.
    if (!m.seenTheatre && s.clock >= 1350 && s.clock < 1365) {
      m.seenTheatre = true;
      sim.out({ type: 'crowdburst', x: PLACES.rodgers.x, z: PLACES.rodgers.z });
      if (sim.nearPlace('rodgers', 120)) sim.cue('The Rodgers comes down. Four hundred people arrive on one pavement at the same moment.');
    }
    // The truck that parks in front of one camera, every Tuesday.
    const truckDue = s.day === 1 && s.clock >= 1200 && s.clock < 1320;
    if (truckDue && !s.cars.tuesday) sim.car('tuesday', 'delivery', { colour: 'white', plate: 'MRK 0040', x: 15, z: -84.6, yaw: 1.06, arrived: true, driver: 'marek' });
    if (!truckDue && s.cars.tuesday) delete s.cars.tuesday;
    s.cameras.bankcam.on = true;

    this.pursuit(sim, dt);
  },
  // The first bit of pavement a little way up the road you are already on.
  pickupSpot(sim) {
    const p = sim.s.player;
    for (const turn of [0, 0.8, -0.8, 1.6, -1.6, 3.1]) {
      const r = sim.city.streets.route(p, { x: p.x + Math.sin(p.yaw + turn) * 95, z: p.z + Math.cos(p.yaw + turn) * 95 });
      let gone = 0;
      for (let i = 1; i < (r?.pts.length || 0); i++) {
        const [ax, az] = r.pts[i - 1];
        const [bx, bz] = r.pts[i];
        const len = distXZ(ax, az, bx, bz);
        for (let d = 0; d < len; d += 6) {
          if (gone + d < 28 || gone + d > 170) continue;
          const spot = this.kerb(sim, [ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len]);
          if (spot) return spot;
        }
        gone += len;
      }
    }
    return null;
  },
  kerb(sim, [x, z]) {
    const e = sim.city.streets.nearestEdge(x, z);
    if (!e) return null;
    for (let r = e.edge.w / 2 + 1; r < e.edge.w / 2 + 6; r += 0.8) {
      for (let a = 0; a < 12; a++) {
        const px = e.x + Math.cos(a * 0.5236) * r;
        const pz = e.z + Math.sin(a * 0.5236) * r;
        const q = sim.city.streets.nearestEdge(px, pz);
        if (q.d > q.edge.w / 2 + 0.6 && !sim.city.resolveCircle(px, pz, 0.7).hit) return { x: px, z: pz };
      }
    }
    return null;
  },
  pursuit(sim, dt) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const units = sim.police.units();
    if (!units.length) return;
    const target = m.wanted > 0 ? { x: p.x, z: p.z, yaw: p.yaw, speed: p.speed } : null;
    sim.police.stepUnits(dt, () => target);
    if (!target) {
      for (const u of units) if (distXZ(u.x, u.z, p.x, p.z) > 260) delete s.cars[u.id];
      return;
    }
    const live = units.filter((u) => u.dead <= 0);
    const near = Math.min(Infinity, ...live.map((u) => distXZ(u.x, u.z, p.x, p.z)));
    const seen = live.some((u) => distXZ(u.x, u.z, p.x, p.z) < 60 && !sim.city.vision.wallBetween(u.x, u.z, p.x, p.z));
    m.wanted = clamp(m.wanted + (seen ? 4 : -9) * dt, 0, 100);
    m.bust = near < 8 && Math.abs(p.speed) < 1.6 ? m.bust + dt : 0;
    if (m.wanted <= 0) {
      sim.out({ type: 'siren', on: false });
      sim.cue('They have lost you. They are still looking for the car.');
    }
    if (m.bust > 3.5) {
      m.bust = 0;
      m.wanted = 0;
      const fine = Math.min(p.cash, 40);
      p.cash -= fine;
      sim.out({ type: 'siren', on: false });
      sim.say('Officer Ruiz', `That is forty dollars and a stern look.${fine < 40 ? ' Fine. A stern look.' : ''} Go home, cabbie.`, { important: true });
      for (const u of units) u.lure = { x: PLACES.precinct.x, z: PLACES.precinct.z, until: s.t + 60 };
    }
  },
};
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
