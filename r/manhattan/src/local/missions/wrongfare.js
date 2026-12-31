// Wrong Fare. Get Rook to steal the wrong document and be pleased about it.
//
// Nothing here is a scripted solution. There is a pouch, a paper in it, a seal across it and a marker
// attached to it, plus people who are looking somewhere. Any order of events that ends with the fake
// list accepted at One Astor and the real one out of his hands is a win.

import { PLACES } from '../places.js';
import { rook, startChase, stepChase } from '../rook.js';
import { distXZ, formatClock } from '../util.js';

export const SPOTS = {
  cab: { x: -40.9, z: -104.9, yaw: 1.06 },
  table: { x: -51.6, z: -107.6 },
  counter: { x: -47.4, z: -104.6 },
  juno: { x: -52.6, z: -108.3 },
  rookcar: { x: -60.4, z: -123, yaw: 1.06 },
  guy: { x: 12.4, z: -76.4 },
  getaway: [[-34, -105.6], [-14, -94.6], [3, -85.4]],
  vane: { x: -110, z: 70 },
};
const WALK = [[-47, -106], [-21, -106], [-20, -105], [-19, -105], [-18, -104], [-17, -104], [-15, -102], [-14, -102], [-13, -101], [-12, -101], [12.6, -75.4]];
const BUSWAY = [[33, -157], [28, -135], [16, -122], [15, -112], [20, -98], [22.6, -94.6]];
const BUSOUT = [[22.6, -94.6], [30, -84], [33, -72], [38, -65], [-3, 2], [-43, 73], [-81, 142], [-122, 217]];

const M = (sim) => sim.s.mission;
const pouch = (sim) => sim.items.get('pouch47');
const paperIn = (sim) => sim.items.contents('pouch47').find((i) => i.kind === 'paper') || null;
const rookIsAway = (sim) => { const r = rook.get(sim); return !r || r.out || r.tempted; };

// What the replay says once it has shown you the switch.
const TRICK = {
  table: 'Same pouch. Different list. He never looked inside.',
  bump: 'She thinks somebody bumped into her. So does he.',
  bank: 'Guy turned round for a pen. He never looked inside.',
  boot: 'You were in the boot. He drove you there himself.',
  cab: 'He put it on your back seat and paid you for the ride.',
  pocket: 'Same pouch. Different list. He never looked inside.',
};

export const wrongFare = {
  title: 'Wrong Fare',
  brief: 'Let Rook steal the list. Make sure it is the wrong list. Make sure he gets away with it.',

  start(sim) {
    const s = sim.s;
    const m = s.mission;
    s.rate = 1.6;
    s.clock = 20 * 60 + 19;
    Object.assign(s.player, { x: -4.2, z: -4.4, yaw: -0.549, speed: 0, mode: 'cab', locked: true, lightOn: true, cover: 'taxi', cash: 60, vehicle: { id: 'cab', kind: 'taxi', colour: 'yellow', plate: '7K61' } });
    s.cab = { x: -4.2, z: -4.4, yaw: -0.549 };
    s.items = {};
    const it = sim.items;
    it.make('pouch47', 'pouch', { name: 'pouch 47', number: 47, sealed: true, seal: 'juno', broken: false, holder: 'juno' });
    it.make('realList', 'paper', { name: 'the real list', real: true, inside: 'pouch47' });
    it.make('fakeList', 'paper', { name: 'the fake list', real: false, holder: 'pilar' });
    it.make('glow', 'gadget', { name: 'a bicycle light', holder: 'pilar' });
    Object.assign(m, { marker: 'pouch47', stage: 'drive', typo: 0, swap: null, noticed: null, sealFrom: null, busAt: 9999, busKneel: 0, rookChecks: [], tips: 0, facts: [] });

    Object.assign(s.people.juno, { out: true, busy: true, riding: true });
    Object.assign(s.people.guy, { busy: true, x: SPOTS.guy.x, z: SPOTS.guy.z, yaw: -2.4, place: 'bank' });
    Object.assign(s.people.pilar, { busy: true, x: SPOTS.counter.x, z: SPOTS.counter.z, yaw: -1.4, place: 'bluebird' });
    Object.assign(s.people.vane, { busy: true, x: SPOTS.vane.x, z: SPOTS.vane.z, yaw: 1.2, place: 'astor' });
    Object.assign(s.people.silk, { busy: true });
    Object.assign(s.people.lou, { busy: true, x: PLACES.duffy.x, z: PLACES.duffy.z, yaw: -2.55, playing: true });
    Object.assign(s.people.dez, { busy: true });
    // Calder has a room with a view. She will not be mentioned.
    sim.car('rookcar', 'sports', { colour: 'red', plate: 'ROOK 1', x: SPOTS.rookcar.x, z: SPOTS.rookcar.z, yaw: SPOTS.rookcar.yaw, arrived: true });
    sim.addRook({ x: SPOTS.rookcar.x, z: SPOTS.rookcar.z, yaw: 1.06, inCar: 'rookcar' });
    wrongFare.plan(sim);

    sim.after(1, 'line', { who: 'Dispatch', text: 'Bluebird Coffee. West 46th, right-hand side. Pull over by the tables and leave the light on.', kind: 'dispatch' });
    if (sim.meta.reloads < 3) sim.after(9, 'line', { who: 'Dispatch', text: 'A courier called Juno has a list of everyone like us. Rook has been told to steal it. We would like him to succeed, with a different list.', kind: 'dispatch' });
    sim.after(30, 'line', { who: 'Dispatch', text: 'If you find yourself needing wax, there is a man with a folding table on 44th. Do not compliment him.', kind: 'dispatch' });
  },

  // What Rook intends to do differently, given what he has seen with his own eyes.
  plan(sim) {
    const m = M(sim);
    m.rookChecks = [];
    if (sim.remembers('sealRefused')) m.rookChecks.push('seal');
    if (sim.remembers('emptyPouch')) m.rookChecks.push('empty');
    if (sim.remembers('swap')) m.rookChecks.push('swap');
    if (sim.remembers('boot')) m.rookChecks.push('boot');
    if (sim.remembers('tyres')) m.rookChecks.push('tyres');
  },

  onReload(sim, reason) {
    wrongFare.plan(sim);
    const m = M(sim);
    if (reason === 'skip') return;
    const k = m.rookChecks;
    const tell = k.includes('swap') ? 'He saw you at the table. This time he will not look away from it.' : k.includes('boot') ? 'He has started checking boots.' : k.includes('seal') ? 'He knows the buyer cares about the seal now. He will look at it before he drives off.' : k.includes('tyres') ? 'He is parked somewhere he can see all four tyres.' : sim.meta.rook.some((x) => x.kind === 'death') ? `He will not go near ${sim.meta.rook.filter((x) => x.kind === 'death').pop().place} again.` : null;
    if (tell) sim.after(2.5, 'line', { who: 'Dispatch', text: tell, kind: 'dispatch' });
    if (!m.noticed && sim.meta.attempt === 2 && !sim.meta.flags.marker) sim.after(8, 'line', { who: 'Dispatch', text: 'He goes where his marker goes. I cannot see it from here. You have a mirror. When she takes that page out to fix it, watch what the marker does.', kind: 'dispatch' });
    sim.meta.flags.typo = sim.meta.flags.typo || false;
  },

  watchers: () => ['rook'],

  onSuspicion(sim, id, level) {
    const m = M(sim);
    if (id !== 'rook') return;
    if (level === 'WATCHED') sim.cue('The man in the red car checks his mirror. Then he checks it again.');
    if (level === 'MADE' && !m.made) {
      m.made = true;
      sim.minds.remember('rook', { eventId: `made${sim.s.t}`, kind: 'followed', via: 'saw', who: 'you', text: 'a yellow cab kept turning up', x: sim.s.player.x, z: sim.s.player.z, place: sim.placeNear(sim.s.player.x, sim.s.player.z), sure: 1, clock: sim.s.clock, t: sim.s.t, hops: 0 });
      sim.cue('He has decided that this cab is not scenery.', { important: true });
    }
  },

  // ------------------------------------------------------------------ what you can do

  actions(sim) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const list = [];
    const it = sim.items;
    const near = (q, r) => distXZ(p.x, p.z, q.x, q.z) <= r;
    const foot = p.mode === 'foot' && !p.hidden;
    const holding = (id) => it.get(id)?.holder === 'player';

    if (m.asking) return [{ id: 'saw:pouch', label: 'It stayed over the pouch.', key: '1' }, { id: 'saw:paper', label: 'It followed the page.', key: '2' }, { id: 'saw:nothing', label: 'I did not see it.', key: '3' }];
    if (it.get('fakeList').holder === 'pilar' && near(SPOTS.counter, p.mode === 'cab' ? 11 : 4) && Math.abs(p.speed) < 1) list.push({ id: 'coffee', label: 'Take the coffee', key: 'F', big: true });
    if (m.nod && !m.nodded && near(SPOTS.table, 26) && s.people.juno.seated) list.push({ id: 'nod', label: 'Nod to Pilar', key: 'N' });
    if (holding('glow') && !s.collectible) list.push({ id: 'glow', label: 'Drop the glowing thing here', key: 'G' });

    const canReach = foot && this.reachable(sim);
    if (canReach) {
      const pp = paperIn(sim);
      const how = this.sealNeeded(sim);
      if (holding('fakeList') && pp?.id !== 'fakeList') list.push({ id: 'swap', label: how === 'open' ? 'Swap the papers' : how === 'silk' ? "Swap the papers and reseal with Silk's wax" : 'Break the seal and swap the papers', key: 'E', hold: how === 'open' ? 2 : 3, risky: how === 'break' });
      if (pouch(sim).holder === null && pouch(sim).x !== null) list.push({ id: 'take', label: 'Take the whole pouch', key: 'X', hold: 0.8 });
    }
    if (p.hidden === 'rookcar' && pouch(sim).holder === 'rook' && holding('fakeList') && paperIn(sim)?.id !== 'fakeList') list.push({ id: 'swap', label: it.get('silkSeal')?.holder === 'player' ? 'Reach through the seat: swap and reseal' : 'Reach through the seat: break the seal and swap', key: 'E', hold: 3 });
    if (p.passenger === 'rook' && pouch(sim).holder === 'rook' && holding('fakeList') && Math.abs(p.speed) < 1 && paperIn(sim)?.id !== 'fakeList') list.push({ id: 'swap', label: it.get('silkSeal')?.holder === 'player' ? 'He is loading. Swap the papers and reseal' : 'He is loading. Break the seal and swap', key: 'E', hold: 3 });
    if (pouch(sim).holder === 'player' && holding('silkSeal') && !pouch(sim).sealed) list.push({ id: 'reseal', label: "Seal the pouch with Silk's wax", key: 'R', hold: 1.5 });

    const j = s.people.juno;
    if (foot && m.stage === 'walk' && !j.out && near(j, 2.4) && !m.bumped) list.push({ id: 'bump', label: 'Walk into her', key: 'B' });
    const car = s.cars.rookcar;
    const r = rook.get(sim);
    if (foot && car && r?.inCar !== 'rookcar' && near(car, 3.4)) {
      if (!car.flat) list.push({ id: 'tyres', label: 'Let his tyres down', key: 'V', hold: 2.2 });
      list.push({ id: 'hide', label: 'Climb into his boot', key: 'H', hold: 1 });
    }
    if (m.stage === 'chase' && s.t > (m.tipReady || 0)) list.push({ id: 'tip', label: 'Radio the police a false sighting', key: 'R' });
    if (m.mailroom && foot && near(PLACES.mailroom, 7)) list.push({ id: 'returns', label: 'Take pouch 47 out of the returns tray', key: 'E', hold: 1.4 });
    if (pouch(sim).holder === 'player' && p.mode === 'foot') list.push({ id: 'giveback', label: 'Put the pouch down', key: 'Z' });
    return list;
  },

  reachable(sim) {
    const s = sim.s;
    const m = M(sim);
    const w = sim.items.where('pouch47');
    if (!w || distXZ(w.x, w.z, s.player.x, s.player.z) > 2.7) return false;
    const h = pouch(sim).holder;
    return h === null || h === 'player' || (h === 'guy' && m.onLedge) || (h === 'juno' && m.stumble > s.t);
  },
  sealNeeded(sim) {
    const p = pouch(sim);
    if (!p.sealed) return 'open';
    return sim.items.get('silkSeal')?.holder === 'player' ? 'silk' : 'break';
  },

  act(sim, id, offered) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const it = sim.items;
    if (!offered) return false;
    if (id.startsWith('saw:')) {
      m.asking = false;
      const what = id.slice(4);
      if (what === 'pouch') {
        m.noticed = 'pouch';
        sim.meta.flags.marker = true;
        sim.note('Rook\'s objective marker is attached to pouch 47, not to the list. It stayed on the empty pouch.', 'marker');
        sim.say('Dispatch', 'The pouch. Not the paper. Then he can have the pouch.', { kind: 'dispatch', important: true });
      } else if (what === 'paper') {
        m.noticed = null;
        sim.say('Dispatch', 'If it follows the page we have a problem. Look again before you bet a list of names on it.', { kind: 'dispatch' });
        m.lookAgain = s.t + 3;
      } else {
        m.lookAgain = s.t + 2;
        sim.say('Dispatch', 'It is always there. You just have to be looking backwards.', { kind: 'dispatch' });
      }
      return true;
    }
    switch (id) {
      case 'coffee': return this.coffee(sim);
      case 'nod':
        m.nodded = true;
        sim.say('Pilar', 'JUNO! Oat cortado for JUNO! It is getting a skin on it!', { loud: true, important: true });
        sim.distract(SPOTS.counter.x, SPOTS.counter.z, 40, 7.5, { except: ['pilar'], why: 'Pilar shouting' });
        sim.face('juno', SPOTS.counter.x, SPOTS.counter.z, 9);
        // It works on him once. After that he gives it two seconds and goes back to watching the pouch.
        if (rook.get(sim)) {
          const secs = m.rookChecks.includes('swap') ? 2 : 6;
          sim.face('rook', SPOTS.counter.x, SPOTS.counter.z, secs);
          rook.get(sim).busyEyes = s.t + secs;
        }
        m.shoutUntil = s.t + 7.5;
        m.facts.push({ k: 'shout', clock: s.clock });
        return true;
      case 'glow':
        it.drop('glow', p.x, p.z);
        s.collectible = { x: p.x + Math.sin(p.yaw) * 1.4, z: p.z + Math.cos(p.yaw) * 1.4, taken: false, t: s.t };
        sim.cue('It hums. It rotates slightly. Somebody, somewhere, has a list with a hundred of these on it.');
        m.facts.push({ k: 'glow', clock: s.clock });
        return true;
      case 'swap': return this.swap(sim);
      case 'take':
        it.give('pouch47', 'player');
        m.taken = s.t;
        sim.minds.happen({ kind: 'swap', by: 'player', x: p.x, z: p.z, see: 26, look: sim.look(), text: '{who} walked off with a courier\'s pouch' });
        if (s.people.juno.beliefs.some((b) => b.kind === 'swap' && s.t - b.t < 1)) this.caughtByJuno(sim);
        else sim.after(9, 'missing');
        return true;
      case 'giveback': {
        const near = distXZ(p.x, p.z, SPOTS.table.x, SPOTS.table.z) < 4;
        it.drop('pouch47', near ? SPOTS.table.x : p.x, near ? SPOTS.table.z : p.z);
        return true;
      }
      case 'reseal':
        Object.assign(pouch(sim), { sealed: true, broken: false, seal: 'silk' });
        it.give('silkSeal', 'used');
        sim.sfx('seal');
        return true;
      case 'bump': {
        m.bumped = true;
        m.stumble = s.t + 6.5;
        const j = s.people.juno;
        j.held = { path: j.path, pi: j.pi };
        j.path = null;
        j.gaze = j.yaw + 2.6;
        j.gazeUntil = s.t + 6.2;
        sim.say('Juno', 'Are you KIDDING me. My chain!', { loud: true });
        sim.cue('She drops to fix the bike. The pouch is on the pavement beside her.');
        sim.minds.happen({ kind: 'bump', by: 'player', x: p.x, z: p.z, see: 22, look: sim.look(), text: '{who} walked into a courier' });
        sim.after(6.5, 'junoUp');
        return true;
      }
      case 'tyres': {
        const car = s.cars.rookcar;
        car.flat = true;
        sim.sfx('hiss', car.x, car.z);
        sim.minds.happen({ kind: 'tyres', by: 'player', x: car.x, z: car.z, see: 30, look: sim.look(), text: '{who} let the air out of a red car' });
        sim.mark('truth', 'You let his tyres down', { trick: 'That is why he needed a cab.' });
        m.facts.push({ k: 'tyres', clock: s.clock });
        return true;
      }
      case 'hide': {
        const seen = sim.watchersOf().includes('rook');
        p.hidden = 'rookcar';
        p.mode = 'foot';
        sim.sfx('door');
        sim.out({ type: 'place' });
        if (seen) sim.minds.happen({ kind: 'boot', by: 'player', x: p.x, z: p.z, see: 40, text: '{who} climbed into the boot of a red car' });
        m.facts.push({ k: 'boot', clock: s.clock });
        return true;
      }
      case 'tip': {
        m.tips++;
        m.tipReady = s.t + 24;
        const c = s.cars[m.chase?.car] || p;
        const n = sim.city.streets.nodes.filter((q) => { const d = distXZ(q.x, q.z, c.x, c.z); return d > 170 && d < 280; });
        const far = n[Math.floor(n.length * 0.37)] || { x: c.x, z: c.z - 200 };
        const sent = sim.police.falseReport(far.x, far.z, m.tips > 2 ? 1 : 2, m.tips > 2 ? 9 : 17);
        const street = sim.city.streets.nearestEdge(far.x, far.z)?.edge.name || 'uptown';
        sim.say('You', `Red sports car, just went past me on ${street}. Man in a crown. He waved.`, { kind: 'you' });
        if (m.tips === 3) {
          sim.say('NYPD', 'That is the same cabbie. Third time. Somebody find out who that is.', { kind: 'police' });
          sim.minds.remember('halloran', { eventId: `tape${s.t}`, kind: 'falsecall', who: 'you', via: 'heard', text: '{who} kept calling in sightings of a red car', x: p.x, z: p.z, place: 'the tip line', sure: 0.9, clock: s.clock, t: s.t, hops: 0 });
        } else sim.after(1.6, 'line', { who: 'NYPD', text: `${sent === 1 ? 'One unit' : `${sent} units`}, divert to ${street}.`, kind: 'police' });
        sim.mark('truth', 'You radioed in a false sighting');
        m.facts.push({ k: 'tip', clock: s.clock });
        return true;
      }
      case 'returns':
        it.give('pouch47', 'player');
        m.mailroom = null;
        sim.minds.happen({ kind: 'sighting', by: 'player', x: p.x, z: p.z, see: 12, look: sim.look(), text: '{who} took something out of the returns tray' });
        sim.mark('truth', 'You take the real list out of the returns tray', { how: 'vane', trick: 'The buyer thought it was the decoy. You told her so.' });
        this.win(sim, 'vane');
        return true;
      default: return false;
    }
  },

  coffee(sim) {
    const s = sim.s;
    sim.items.give('fakeList', 'player');
    sim.items.give('glow', 'player');
    const wrong = ['Nigel', 'Barnaby', 'Susan', 'Kev', 'Agatha', 'Big Tony'][(sim.meta.attempt - 1) % 6];
    sim.say('Pilar', `Flat white for ${wrong}. Mind the sleeve, it is thicker than it looks. There is a little light in there too. Do not switch it on unless you want company.`);
    sim.note('In the coffee sleeve: a fake list of eleven names, and a bicycle light that Rook will not be able to resist.', 'sleeve');
    M(sim).coffee = s.t;
    if (M(sim).stage === 'drive') sim.stage('bluebird');
    sim.after(5.5, 'line', { who: 'Dispatch', text: 'Now sit there and be a cab. She will be at the table behind you. Use the mirror.', kind: 'dispatch' });
    return true;
  },

  // Exchange the papers, wherever the pouch happens to be, and find out who was looking.
  swap(sim) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const pc = pouch(sim);
    const need = this.sealNeeded(sim);
    const inBoot = p.hidden === 'rookcar';
    const inCab = p.passenger === 'rook';
    if (need === 'silk') {
      Object.assign(pc, { sealed: true, seal: 'silk', broken: false });
      sim.items.give('silkSeal', 'used');
    } else if (need === 'break') Object.assign(pc, { sealed: false, broken: true, seal: null });
    const old = sim.items.swapPaper('pouch47', 'fakeList');
    const how = inBoot ? 'boot' : inCab ? 'cab' : pc.holder === 'guy' ? 'bank' : m.stage === 'walk' ? 'bump' : pc.holder === 'player' ? 'pocket' : 'table';
    const e = sim.minds.happen({ kind: 'swap', by: 'player', x: p.x, z: p.z, see: inBoot || inCab ? 0 : 26, look: sim.look(), text: '{who} swapped the papers in the pouch', notTo: inCab || inBoot ? ['rook'] : [] });
    m.swap = { t: s.t, clock: s.clock, how, need, seenBy: e.seenBy, hiddenBy: e.hiddenBy || null, place: sim.placeNear(p.x, p.z), shout: m.shoutUntil > s.t, glow: Boolean(rook.get(sim)?.tempted), down: Boolean(rook.get(sim)?.down) };
    sim.sfx('paper');
    sim.mark('truth', 'You swap the list inside it', { how, trick: TRICK[how], shout: m.swap.shout });
    sim.cue(old ? `The real list is in your jacket. ${need === 'break' ? 'The seal is in two pieces.' : 'The pouch looks exactly the same.'}` : 'The fake list is in the pouch.', { important: true });
    if (e.hiddenBy === 'bus') sim.cue('The bus hid all of it from the camera on Duffy Square.');
    if (e.seenBy.includes('juno') && !m.junoIn) this.caughtByJuno(sim);
    else if (e.seenBy.includes('rook')) {
      m.rookSaw = true;
      sim.cue('He was looking straight at you.', { important: true });
    }
    if (e.seenBy.includes('guy') && pc.holder === 'guy') {
      sim.say('Guy', 'Are you with the bank? You must be with the bank. Great evening!');
    }
    return true;
  },

  caughtByJuno(sim) {
    const m = M(sim);
    const it = sim.items;
    sim.s.people.juno.trust -= 3;
    sim.say('Juno', 'Excuse me. EXCUSE me. That is not yours.', { loud: true, important: true });
    if (it.get('realList').holder === 'player') {
      it.swapPaper('pouch47', 'realList');
      it.give('fakeList', 'player');
    }
    if (pouch(sim).holder === 'player') it.drop('pouch47', SPOTS.table.x, SPOTS.table.z);
    m.swap = null;
    m.caught = true;
    sim.cue('She takes her page back and throws yours at you. Every part of that was witnessed.');
  },

  // ------------------------------------------------------------------ conversations

  greet(sim, p) {
    const m = M(sim);
    if (p.remembers) {
      if (p.id === 'juno') return 'Do not say anything. The man in the red car, the pouch, the bank. It has already happened, hasn\'t it? The ticket in my shoe is warm.';
      return null;
    }
    if (p.id === 'pilar') return m.coffee ? 'You still here? Good. Look bored. You are very good at it.' : 'Cab driver. You look like a flat white and a bad decision.';
    if (p.id === 'silk') return sim.items.get('silkSeal') ? 'All sales are final. All sales here are final everywhere.' : 'Sit. Speak to the lamp. What are we pretending to be tonight?';
    if (p.id === 'juno') return m.caught ? 'You again. Hands where I can see them.' : m.junoIn ? 'Well? Do it when he looks down.' : 'If you want a delivery, there is a form. If you want a chat, there is a different form.';
    if (p.id === 'vane') return 'You are not expected.';
    if (p.id === 'guy') return 'Good evening! Late counter. Are you here to deposit, withdraw or be robbed? We close after the robbery.';
    return null;
  },

  talkOptions(sim, p) {
    const s = sim.s;
    const m = M(sim);
    const f = sim.meta.flags;
    const o = [];
    const add = (text, intent) => o.push({ text, intent: { intent } });
    const has = (id) => sim.items.get(id)?.holder === 'player';
    if (p.id === 'pilar') {
      if (sim.items.get('fakeList').holder === 'pilar') add('Coffee for a cab driver.', 'coffee');
      if (!m.nod) add("When I nod, shout Juno's name. Loudly.", 'shout');
      add('How do I get Juno to trust me?', 'vouch');
    }
    if (p.id === 'silk' && !sim.items.get('silkSeal')) {
      add('I need a seal. Pouch forty-seven.', 'seal');
      if (m.sealAsked) {
        if (s.player.cash >= 60) add('Here is sixty dollars.', 'pay');
        if (f.marker) add("Rook's marker is on the pouch, not on the paper.", 'tradeMarker');
      }
      add('What does the buyer at One Astor check?', 'order');
    }
    if (p.id === 'juno' && !m.junoIn && !m.caught) {
      if (f.cortado) add("The cortado's on the house.", 'cortado');
      if (f.typo) add('Line nine. "Marsch" has one S too many.', 'typo');
      if (f.cat) add('How is Theo? And how was Receipt?', 'cat');
      add('The man in the red car is watching that pouch.', 'warnRook');
      if (m.junoTrust >= 2) add('Put this list in the pouch instead. Seal it yourself.', 'coop');
    }
    if (p.id === 'vane' && m.stage !== 'done') {
      add('The pouch that is on its way to you is a decoy.', 'decoy');
      if (m.vane?.told) {
        if (f.order) add('Number, seal, contents. In that order.', 'order');
        if (has('fakeList')) add('This is the genuine list. I was told to put it in your hand.', 'hand');
        if (has('silkSeal')) add('Look at the wax. Then look at his.', 'wax');
        if (f.marker) add('He has never once looked inside it. Ask him.', 'neverLooked');
      }
    }
    if (p.id === 'guy') add('Is that a mint on the floor?', 'mint');
    return o;
  },

  talk(sim, p, i, t) {
    const s = sim.s;
    const m = M(sim);
    const f = sim.meta.flags;
    const raw = i.raw.toLowerCase();
    const is = (name, re) => i.intent === name || (re && re.test(raw));

    if (p.id === 'pilar') {
      if (is('coffee', /coffee|flat white|cab driver/) && sim.items.get('fakeList').holder === 'pilar') {
        this.coffee(sim);
        return { text: 'Do not drink it.', end: true };
      }
      if (is('shout', /shout|yell|distract|call (her|juno)/)) {
        m.nod = true;
        return 'Shout a name at a counter? That is the entire job. You nod, I yell, everybody looks at me. You get about seven seconds. People have done a great deal with seven seconds.';
      }
      if (is('vouch', /trust|convince|persuade/)) {
        f.cortado = true;
        sim.note('Pilar\'s phrase for Juno: “The cortado\'s on the house.”', 'cortado');
        return 'Tell her the cortado is on the house. It never is. She will know what it means, and she still will not like you. Give her something only somebody honest would know.';
      }
    }

    if (p.id === 'silk') {
      if (is('order', /check|vane|buyer|astor/)) {
        f.order = true;
        sim.note('The buyer, Vane, checks the number, then the seal, then the contents. Always in that order.', 'order');
        return 'Vane. Number, then seal, then paper. Always that order. Anybody who checks in order can be fed in order.';
      }
      if (is('seal', /seal|wax|pouch/) && !sim.items.get('silkSeal') && i.intent !== 'tradeMarker') {
        m.sealAsked = true;
        return 'Courier\'s wax, green, number forty-seven. I have one that is better than hers. Sixty dollars. Or tell me something about the man in the crown that I do not know, and I will owe you change.';
      }
      if (!sim.items.get('silkSeal') && ((is('pay') || i.intent === 'offer_money') && s.player.cash >= 60)) {
        s.player.cash -= 60;
        sim.items.make('silkSeal', 'seal', { name: "Silk's replacement seal", holder: 'player' });
        sim.note('You have a replacement seal. You can now open pouch 47 anywhere and close it again.', 'silkseal');
        return 'Pleasure. It takes about three seconds and warm hands. If anybody asks, you bought a candle.';
      }
      if (!sim.items.get('silkSeal') && f.marker && is('tradeMarker', /marker.*(pouch|paper)|pouch.*not.*paper/)) {
        sim.items.make('silkSeal', 'seal', { name: "Silk's replacement seal", holder: 'player' });
        sim.note('You have a replacement seal. You can now open pouch 47 anywhere and close it again.', 'silkseal');
        return 'He follows the envelope. Not the letter. The ENVELOPE. Oh, that is worth more than sixty dollars. Take the seal. Take two. No, take one.';
      }
    }

    if (p.id === 'juno') {
      const gain = (key, n, text) => {
        m.junoSaid ||= [];
        if (m.junoSaid.includes(key)) return 'You said that already. It was better the first time.';
        m.junoSaid.push(key);
        m.junoTrust = (m.junoTrust || (p.remembers ? 2 : 0)) + n;
        p.trust += n;
        return m.junoTrust >= 2 ? `${text} All right. Talk fast. What do you want me to do?` : text;
      };
      if (p.remembers && !m.junoTrust) m.junoTrust = 2;
      if (is('cortado', /cortado.*house|on the house/)) return gain('cortado', 1, 'Pilar has never given anything away in her life. So you are one of Bern\'s.');
      if (is('typo', /typo|marsch|line nine/)) return f.typo ? gain('typo', 1.5, 'I have not opened this pouch. I have not shown it to a single person. How do you know what is on line nine?') : 'What typo?';
      if (is('cat', /receipt/)) return gain('cat', 1.5, 'Nobody knows about Receipt. Nobody alive, and Receipt was very discreet.');
      if (is('warnRook', /red car|crown|rook|watching|following/)) return gain('rook', 1, sim.watchersOf(p.x, p.z).includes('rook') ? 'Red car. Do not look. ...I looked. He is just staring at my table. Not at me. At my TABLE.' : 'What red car? ...Oh. That red car.');
      if (is('coop', /(swap|put|use|take).*(list|paper|page)|fake/)) {
        if ((m.junoTrust || 0) < 2) return 'You want me to open a sealed pouch for a cab driver. Say it back to yourself, slowly.';
        if (sim.items.get('fakeList').holder !== 'player') return 'With what? You have not got anything to put in it.';
        if (paperIn(sim)?.id === 'fakeList') return 'It is done. Stop looking at it.';
        m.junoIn = true;
        m.coopDue = s.t + 1.5;
        s.flags.theoPromised = true;
        sim.note('Juno agreed to carry the fake list. In return, she wants her brother Theo somewhere Rook has never heard of.', 'theo');
        return { text: 'Give it here. I do it when he looks down, with my wax, and it goes to the bank like any other night. And you owe me. My brother Theo. Somewhere that man has never heard of.', end: true };
      }
      if (i.intent === 'ask_help' || i.intent === 'warn') return 'Start with something I can check.';
    }

    if (p.id === 'vane') {
      m.vane ||= { told: false, points: 0, used: [] };
      const v = m.vane;
      const point = (key, n, text) => {
        if (v.used.includes(key)) return 'You have said that.';
        v.used.push(key);
        v.points += n;
        if (v.points >= 2 && v.told) {
          if (sim.items.get('fakeList').holder !== 'player' && paperIn(sim)?.id !== 'fakeList') return `${text} And where is this genuine list? You appear to have come without one.`;
          v.convinced = true;
          if (sim.items.get('fakeList').holder === 'player') sim.items.give('fakeList', 'vane');
          sim.minds.remember('vane', { eventId: 'decoy47', kind: 'decoy', via: 'told', from: null, who: 'you', text: 'pouch 47 is a decoy and the genuine list came by cab', sure: 0.8, clock: s.clock, t: s.t, hops: 0, place: 'One Astor' });
          sim.note('Vane believes pouch 47 is the decoy. She will accept it politely and put it in the returns tray in the mailroom.', 'vane');
          return { text: `${text} Very well. We will accept forty-seven from the gentleman, thank him, and place it in returns. One does not embarrass a courier who arrives in a stolen car.`, end: true };
        }
        return text;
      };
      if (s.player.cover === 'courier' && !v.used.includes('cover')) {
        v.used.push('cover');
        v.points += 1;
      }
      if (is('decoy', /decoy|fake|wrong (pouch|list)|genuine/) && !v.told) {
        v.told = true;
        return v.points >= 1 ? 'You are at least dressed for this conversation. Go on. Why should I believe it?' : 'A cab driver would like to discuss our supply chain. You have as long as it takes the lift to arrive.';
      }
      if (is('order', /number.*seal|in (that )?order/)) return f.order ? point('order', 1, 'You know our procedure. Very few people know our procedure. They are all on a different list.') : 'Order?';
      if (is('hand', /genuine|this is the/)) return point('hand', 0.5, 'Eleven names. Good paper. No pouch, which is either careless or confident.');
      if (is('wax', /wax|seal/)) return point('wax', 1, 'Green. The same green. So one of you bought it from the man with the folding table.');
      if (is('neverLooked', /never.*(look|open)|ask him/)) return point('neverLooked', 1, 'He never does. He puts things on my desk as if the desk is what matters.');
    }

    if (p.id === 'guy' && is('mint', /mint|floor|drop/)) {
      sim.face('guy', p.x - 3, p.z - 3, 6);
      m.guyLooks = s.t + 6;
      return { text: 'A mint? Oh! That is one of mine. I leave them for the robbers. Hold on, it has rolled under the thing.', end: true };
    }
    return null;
  },

  // ------------------------------------------------------------------ how the evening goes

  on: {
    line: (sim, d) => sim.say(d.who, d.text, { kind: d.kind }),
    junoAtTable(sim) {
      const s = sim.s;
      const m = M(sim);
      const j = s.people.juno;
      Object.assign(j, { x: SPOTS.juno.x, z: SPOTS.juno.z, yaw: 1.2, riding: false, seated: true, place: 'bluebird' });
      m.junoAt = s.t;
      sim.stage('watch');
      sim.cue('The cyclist from the red light leans her bike on the railing. Pouch 47 goes on the table.');
      sim.bookmark('Juno sits down');
      sim.after(12, 'typoOut');
    },
    typoOut(sim) {
      const s = sim.s;
      const m = M(sim);
      if (pouch(sim).holder !== 'juno' && !m.junoIn) return;
      Object.assign(pouch(sim), { sealed: false });
      sim.items.drop('pouch47', SPOTS.table.x, SPOTS.table.z);
      const paper = paperIn(sim);
      if (paper) sim.items.give(paper.id, 'juno');
      m.typo = 1;
      m.typoPaper = paper?.id;
      sim.face('juno', SPOTS.table.x + 0.6, SPOTS.table.z + 0.4, 14);
      if (sim.near(SPOTS.table.x, SPOTS.table.z, 30)) sim.cue('Juno slides one page out of the pouch and uncaps a pen.', { important: true });
      sim.mark('rook', 'His marker is on the pouch');
      sim.after(13, 'typoIn');
    },
    typoIn(sim) {
      const m = M(sim);
      const paper = m.typoPaper;
      if (sim.items.get(paper)?.holder === 'juno' && pouch(sim).holder === null) sim.items.put(paper, 'pouch47');
      m.typo = 2;
      sim.meta.flags.typo = true;
      sim.note('Juno fixes a typo on line nine: "Marsch". She takes the page out of pouch 47 to do it.', 'typo');
      if (sim.near(SPOTS.table.x, SPOTS.table.z, 30)) sim.cue('The page goes back. She pats her pockets for wax and turns to the counter.', { important: true });
      sim.walk('juno', 0, 0, { path: [[SPOTS.juno.x, SPOTS.juno.z], [-49.6, -106.2], [-48.6, -105.4]], pace: 1.9, then: 'atCounter' });
      sim.after(11.5, 'backToTable');
    },
    atCounter(sim) {
      sim.face('juno', SPOTS.counter.x, SPOTS.counter.z, 7);
      sim.say('Juno', 'Pilar, lend me the lamp. My wax has gone solid.');
    },
    backToTable(sim) {
      const j = sim.s.people.juno;
      if (sim.s.talk?.with === 'juno') return sim.after(2, 'backToTable');
      j.gazeUntil = 0;
      return sim.walk('juno', 0, 0, { path: [[j.x, j.z], [-49.6, -106.2], [SPOTS.juno.x, SPOTS.juno.z]], pace: 1.9, then: 'sealUp' });
    },
    sealUp(sim) {
      const s = sim.s;
      const m = M(sim);
      const pc = pouch(sim);
      if (s.talk?.with === 'juno') return sim.after(2, 'sealUp');
      if (pc.holder !== null) return sim.after(1, 'missing');
      Object.assign(pc, { sealed: true, seal: 'juno', broken: false });
      sim.items.give('pouch47', 'juno');
      s.people.juno.seated = false;
      sim.stage('walk');
      sim.cue('Green wax, pressed with a thumb. Juno picks up the pouch and wheels her bike east.');
      sim.bookmark('Juno leaves for the bank');
      sim.walk('juno', 0, 0, { path: [[SPOTS.juno.x, SPOTS.juno.z], ...WALK], pace: 1.5, then: 'atBank' });
      s.people.juno.wheeling = true;
      sim.after(20, 'busDue');
      sim.after(26, 'rookFollows');
      return null;
    },
    missing(sim) {
      const s = sim.s;
      const m = M(sim);
      if (m.missingSaid || pouch(sim).holder === 'juno') return;
      m.missingSaid = true;
      s.people.juno.seated = false;
      sim.say('Juno', 'Where is it. Where IS it. It was on the table!', { loud: true });
      sim.minds.remember('juno', { eventId: `missing${s.t}`, kind: 'theft', via: 'found', who: null, text: 'somebody took a pouch off my table', x: SPOTS.table.x, z: SPOTS.table.z, place: 'Bluebird Coffee', sure: 0.9, clock: s.clock, t: s.t, hops: 0 });
      sim.stage('walk');
      sim.after(4, 'rookHunts');
    },
    rookFollows(sim) {
      if (rookIsAway(sim) || M(sim).stage !== 'walk') return;
      sim.drive('rookcar', 0, 0, { path: [[SPOTS.rookcar.x, SPOTS.rookcar.z], ...SPOTS.getaway], max: 6, offset: 0, then: 'rookParked' });
    },
    rookParked(sim) { M(sim).rookReady = true; },
    // His marker is moving, and it is not on Juno.
    rookHunts(sim) {
      const m = M(sim);
      if (m.stage === 'chase' || m.hunting) return;
      m.hunting = true;
      sim.cue('His marker has moved. So has he.', { important: true });
    },
    busDue(sim) {
      const s = sim.s;
      if (s.cars.bus) return;
      sim.car('bus', 'bus', { colour: 'white', x: 33, z: -157, yaw: 0.2, max: 8 });
      sim.drive('bus', 0, 0, { path: BUSWAY, max: 8, offset: 0, then: 'busKneels' });
    },
    busKneels(sim) {
      const s = sim.s;
      const b = s.cars.bus;
      if (!b) return;
      b.kneel = s.t + 4;
      sim.sfx('hiss', b.x, b.z);
      sim.cue('The M7 kneels with a hiss. For four seconds, nobody on Duffy Square can see the bank.', { important: true });
      sim.after(6.5, 'busLeaves');
    },
    busLeaves(sim) {
      sim.drive('bus', 0, 0, { path: BUSOUT, max: 9, offset: 0, then: 'busGone' });
    },
    busGone(sim) { delete sim.s.cars.bus; },
    junoUp(sim) {
      const s = sim.s;
      const j = s.people.juno;
      if (pouch(sim).holder !== 'juno') return sim.fire('missing');
      if (j.held) Object.assign(j, { path: j.held.path, pi: j.held.pi, held: null });
      const saw = j.beliefs.some((b) => b.kind === 'swap' && s.t - b.t < 8);
      if (!saw) sim.say('Juno', 'Watch where you are standing next time.');
      return null;
    },
    atBank(sim) {
      const s = sim.s;
      const m = M(sim);
      if (pouch(sim).holder !== 'juno') return;
      sim.stage('bank');
      m.onLedge = true;
      sim.items.give('pouch47', 'guy');
      sim.say('Guy', 'Number forty-seven! Lovely. I just need to sign in three places. Have a mint.');
      sim.minds.happen({ kind: 'handoff', by: 'juno', x: SPOTS.guy.x, z: SPOTS.guy.z, see: 60, text: '{who} handed a pouch to the bank teller' });
      sim.bookmark('The bank steps');
      sim.face('guy', SPOTS.guy.x - 2, SPOTS.guy.z + 2, 3);
      sim.after(3, 'guyForms');
      sim.after(11, 'rob');
    },
    guyForms(sim) {
      const g = sim.s.people.guy;
      sim.cue('Guy puts the pouch on the ledge and turns round to find a pen.');
      sim.face('guy', g.x + 4, g.z + 3, 5.5);
      sim.face('juno', 30, -60, 5);
    },
    rob(sim) {
      const m = M(sim);
      if (rookIsAway(sim)) return sim.after(2, 'rob');
      m.onLedge = false;
      rook.outOfCar(sim, -1);
      const w = sim.items.where('pouch47');
      rook.run(sim, w.x - 1.2, w.z + 0.6, 'grab', 5);
      sim.cue('He leaves the engine running.');
      return null;
    },
    grab(sim) {
      const s = sim.s;
      const m = M(sim);
      const holder = pouch(sim).holder;
      const w = sim.items.where('pouch47');
      const r = rook.get(sim);
      if (w && distXZ(r.x, r.z, w.x, w.z) > 4.5) return rook.run(sim, w.x, w.z, 'grab', 5.4);
      sim.items.give('pouch47', 'rook');
      m.rookHas = s.t;
      if (holder === 'guy') sim.say('Guy', 'And there he is! Right on time. Would you like a mint?');
      else if (holder === 'player' || holder === 'cab') {
        sim.say('Rook', 'Quest item. Mine.', { loud: true });
        m.robbedYou = true;
        if (s.player.mode === 'foot') {
          s.player.down = s.t + 2;
          sim.out({ type: 'thrown' });
        }
      }
      sim.minds.happen({ kind: 'robbery', by: 'rook', x: r.x, z: r.z, see: 60, hear: 70, heardAs: 'an alarm going off', text: '{who} robbed the bank and ran', loud: true });
      sim.sfx('alarm', r.x, r.z);
      sim.mark('rook', 'He steals pouch 47');
      // He looks at the thing he has learned to look at, and nothing else.
      if (m.rookSaw) return sim.after(1.4, 'checksInside');
      if (m.rookChecks.includes('seal') && !pouch(sim).sealed) return sim.after(1.4, 'seesSeal');
      if (m.rookChecks.includes('empty') && !paperIn(sim)) return sim.after(1.4, 'seesEmpty');
      return sim.after(0.6, 'runToCar');
    },
    checksInside(sim) {
      sim.cue('He opens the pouch. He saw you touch it, so this time he looks.', { important: true });
      sim.say('Rook', 'Nope. Reloading.');
      sim.freeze(2.4, 'restart', { reason: 'He watched you make the switch', kind: 'swap' });
    },
    seesSeal(sim) {
      sim.cue('He turns the pouch over and looks at the broken seal.', { important: true });
      sim.say('Rook', 'Damaged. The buyer hates damaged. Reloading.');
      sim.freeze(2.4, 'restart', { reason: 'He noticed the broken seal' });
    },
    seesEmpty(sim) {
      sim.say('Rook', 'It is empty. I am not falling for empty twice.');
      sim.freeze(2.4, 'restart', { reason: 'The pouch was empty' });
    },
    runToCar(sim) {
      const s = sim.s;
      const m = M(sim);
      if (m.rookChecks.includes('boot') && s.cars.rookcar && !m.bootChecked) {
        m.bootChecked = true;
        const c = s.cars.rookcar;
        rook.run(sim, c.x - Math.sin(c.yaw) * 2.8, c.z - Math.cos(c.yaw) * 2.8, 'looksInBoot', 5);
        return;
      }
      const c = s.cars.rookcar;
      rook.run(sim, c.x + 1.6, c.z - 1, 'getaway', 5.4);
    },
    looksInBoot(sim) {
      const s = sim.s;
      sim.cue('He opens the boot, looks in, and closes it.', { important: true });
      if (s.player.hidden === 'rookcar') {
        s.player.hidden = null;
        sim.out({ type: 'place' });
        sim.say('Rook', 'Checked it. CHECKED IT. I knew it.', { loud: true });
        sim.freeze(2.4, 'restart', { reason: 'He found you in the boot', kind: 'boot' });
        return;
      }
      sim.after(1.6, 'runToCar');
    },
    getaway(sim) {
      const s = sim.s;
      const m = M(sim);
      const c = s.cars.rookcar;
      sim.stage('chase');
      sim.bookmark('The getaway');
      if (c.flat) {
        rook.intoCar(sim, 'rookcar');
        sim.cue('The red car leans, sighs and does not go anywhere.', { important: true });
        sim.after(2.2, 'noCar');
        return;
      }
      rook.intoCar(sim, 'rookcar');
      startChase(sim, 'rookcar', { units: 3 });
      sim.say('Dispatch', 'He has it. Now the police are going to ruin everything by doing their job. Keep them off him.', { kind: 'dispatch', important: true });
    },
    noCar(sim) {
      const s = sim.s;
      const p = s.player;
      const r = rook.get(sim);
      rook.outOfCar(sim);
      sim.minds.remember('rook', { eventId: `flat${s.t}`, kind: 'tyres', via: 'saw', who: null, text: 'somebody let the tyres down', x: r.x, z: r.z, place: 'the bank', sure: 1, clock: s.clock, t: s.t, hops: 0 });
      const taxiOk = p.mode === 'cab' && ['taxi', 'taxivan'].includes(p.vehicle.kind) && p.lightOn && !p.passenger && distXZ(p.x, p.z, r.x, r.z) < 60 && sim.cover.of('rook') < 85;
      if (taxiOk) {
        sim.cue('He looks for something to steal. Then he remembers that this cab locks its doors, and sticks out his hand instead.', { important: true });
        M(sim).hailing = s.t;
        M(sim).hailUntil = s.t + 16;
        startChase(sim, 'rookcar', { units: 2, heat: 60 });
        return;
      }
      const spot = sim.city.streets.nearestEdge(r.x + 14, r.z + 10);
      sim.car('stolen2', 'sedan', { colour: 'green', x: spot.x, z: spot.z, yaw: -0.55, arrived: true });
      sim.cue('He takes the next car along. There is always a next car along.');
      rook.run(sim, spot.x + 1.8, spot.z, 'intoSedan', 5.4);
      startChase(sim, 'rookcar', { units: 3, heat: 100 });
    },
    intoSedan(sim) {
      rook.intoCar(sim, 'stolen2');
      const m = M(sim);
      m.chase.car = 'stolen2';
      if (sim.s.player.hidden === 'rookcar') sim.cue('He has left without the car you are hiding in.');
    },
    inYourCab(sim) {
      const s = sim.s;
      const m = M(sim);
      const r = rook.get(sim);
      if (s.player.mode !== 'cab' || distXZ(r.x, r.z, s.player.x, s.player.z) > 5) return;
      r.inCar = 'cab';
      s.player.passenger = 'rook';
      m.hailing = null;
      m.chase.car = 'cab';
      sim.sfx('door');
      sim.say('Rook', 'One Astor. Skip.', { important: true });
      sim.after(1.8, 'skipping');
      const seen = sim.police.units().some((u) => distXZ(u.x, u.z, r.x, r.z) < 60 && !sim.city.vision.wallBetween(u.x, u.z, r.x, r.z));
      if (!seen) m.chase.heat = Math.min(m.chase.heat, 20);
      else if (!s.police.plates.includes(s.player.vehicle.plate)) s.police.plates.push(s.player.vehicle.plate);
    },
    skipping(sim) {
      const r = rook.get(sim);
      r.frozen = true;
      sim.cue('He has gone completely still. His eyes are open. To him this is a loading screen.', { important: true });
      sim.note('Rook uses taxis to fast travel. While he is "travelling" he sees nothing.', 'fasttravel');
    },
    gotGlow: (sim) => rook.grabGlow(sim),
    glowDone: (sim) => rook.headBack(sim),
    backFromGlow(sim) {
      const s = sim.s;
      const m = M(sim);
      const r = rook.get(sim);
      const back = r.tempted?.backTo;
      r.tempted = null;
      if (back && s.cars[back]) rook.intoCar(sim, back);
      s.collectible = null;
      if (m.stage === 'walk' && back === 'rookcar') sim.fire('rookFollows');
      if (m.stage === 'chase' && m.chase) m.chase.retry = 0;
    },
    atAstor(sim) {
      const s = sim.s;
      const m = M(sim);
      if (m.stage === 'deliver') return;
      sim.stage('deliver');
      const r = rook.get(sim);
      r.frozen = false;
      if (r.inCar === 'cab') {
        s.player.passenger = null;
        sim.say('Rook', 'Instant. I love fast travel.');
        rook.outOfCar(sim, -1);
      } else rook.outOfCar(sim);
      const v = s.people.vane;
      rook.run(sim, v.x + 1.6, v.z + 0.4, 'checkNumber', 5.2);
    },
    checkNumber(sim) {
      const p = pouch(sim);
      sim.face('vane', rook.get(sim).x, rook.get(sim).z, 12);
      sim.say('Vane', p.number === 47 ? 'Forty-seven. Good.' : 'This is not forty-seven.');
      sim.after(2.2, 'checkSeal');
    },
    checkSeal(sim) {
      const m = M(sim);
      const p = pouch(sim);
      if (m.vane?.convinced) {
        sim.say('Vane', 'Seal. Yes. Thank you. We are extremely satisfied.');
        return sim.after(2, 'accepted', { tray: true });
      }
      if (!p.sealed) {
        sim.say('Vane', p.broken ? 'This seal has been broken. We do not acquire things that other people have already acquired.' : 'There is no seal. Then there is no delivery.', { important: true });
        sim.minds.remember('rook', { eventId: `ref${sim.s.t}`, kind: 'sealRefused', via: 'saw', who: 'vane', text: 'the buyer refused a broken seal', x: SPOTS.vane.x, z: SPOTS.vane.z, place: 'One Astor', sure: 1, clock: sim.s.clock, t: sim.s.t, hops: 0 });
        return sim.freeze(2.8, 'restart', { reason: 'The buyer refused a broken seal', learn: 'sealRefused' });
      }
      sim.say('Vane', `Seal intact. ${p.seal === 'silk' ? 'Very green.' : 'Courier\'s thumbprint.'}`);
      return sim.after(2.2, 'checkContents');
    },
    checkContents(sim) {
      const paper = paperIn(sim);
      if (!paper) {
        sim.say('Vane', 'There is nothing in it.', { important: true });
        return sim.freeze(2.8, 'restart', { reason: 'He delivered an empty pouch', learn: 'emptyPouch' });
      }
      sim.say('Vane', 'Eleven names. Excellent. Your fee is on the desk. Please do not jump on the desk.');
      return sim.after(2.4, 'accepted', {});
    },
    accepted(sim, d) {
      const s = sim.s;
      const m = M(sim);
      const paper = paperIn(sim);
      m.accepted = s.t;
      sim.minds.happen({ kind: 'delivered', by: 'rook', x: SPOTS.vane.x, z: SPOTS.vane.z, see: 20, text: '{who} delivered a pouch to One Astor' });
      sim.mark('rook', 'MISSION COMPLETE', { before: 'He delivers pouch 47' });
      sim.out({ type: 'missionComplete' });
      sim.sfx('mission_complete');
      if (d.tray) {
        sim.items.drop('pouch47', PLACES.mailroom.x, PLACES.mailroom.z);
        m.mailroom = s.t + 75;
        sim.stage('mailroom');
        sim.say('Dispatch', 'He is happy. The real list is in their returns tray. Mailroom, round the side. You have about a minute before somebody files it.', { kind: 'dispatch', important: true });
        rook.get(sim).out = true;
        sim.save('Rook saved');
        return;
      }
      sim.items.give('pouch47', 'vane');
      if (paper.real) return wrongFare.lose(sim);
      wrongFare.win(sim, m.swap?.how || (m.junoIn ? 'juno' : 'other'));
    },
    paper(sim) { wrongFare.receipt(sim); },
    restart(sim, d) {
      const r = rook.get(sim);
      if (d.learn) sim.meta.rook.push({ kind: d.learn, x: SPOTS.vane.x, z: SPOTS.vane.z, text: d.reason, place: 'One Astor', attempt: sim.meta.attempt });
      sim.reload(d.reason, d.died ? { at: { x: r.x, z: r.z } } : {});
    },
  },

  onEvent(sim, e) {
    if (e.kind === 'swap' && e.seenBy.includes('rook')) M(sim).rookSaw = true;
  },
  onBump(sim, c) {
    const m = M(sim);
    if (c.unit) {
      m.facts.push({ k: 'ram', clock: sim.s.clock });
      sim.mark('truth', 'You drove into a police car');
    }
  },

  step(sim, dt) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const r = rook.get(sim);
    const j = s.people.juno;

    // Juno turns up once you are in position, or without you.
    const elapsed = s.t - m.began;
    if (!m.junoAt && !m.junoRiding && ((m.coffee && s.t - m.coffee > 9 && elapsed > 28) || elapsed > 135)) {
      m.junoRiding = true;
      Object.assign(j, { out: false, busy: true, riding: true, x: -118, z: -152, yaw: 1.06 });
      sim.walk('juno', 0, 0, { path: [[-118, -152], [-70, -124], [-56, -112], [SPOTS.juno.x, SPOTS.juno.z]], pace: 6.5, then: 'junoAtTable' });
      sim.sfx('bell', -90, -135);
    }

    if (r && !r.out && s.collectible && !s.collectible.taken && (r.inCar !== 'cab') && ['bluebird', 'drive', 'watch', 'walk', 'bank', 'chase'].includes(m.stage)) rook.tempted(sim);

    // Where he is looking. Six seconds at the pouch, then down at a map nobody else can see.
    if (r && r.inCar === 'rookcar' && (m.stage === 'watch' || m.stage === 'walk') && !(r.gazeUntil > s.t + 0.6)) {
      const w = sim.items.where('pouch47');
      const cycle = m.rookChecks.includes('swap') ? 100 : 9.6;
      const down = (s.t - m.junoAt) % cycle > 6;
      if (down !== Boolean(r.down)) {
        r.down = down;
        if (down && !m.downSaid) {
          m.downSaid = true;
          if (sim.near(SPOTS.table.x, SPOTS.table.z, 32)) sim.cue('The man in the red car looks down at something only he can see.');
        }
      }
      r.gaze = down || !w ? s.cars.rookcar.yaw + 1.9 : Math.atan2(w.x - r.x, w.z - r.z);
      r.gazeUntil = s.t + 0.5;
    }

    // Juno makes the switch herself when he looks away.
    if (m.junoIn && m.coopDue && s.t > m.coopDue && paperIn(sim)?.id !== 'fakeList' && m.typo !== 1 && (r?.down || rookIsAway(sim) || r?.gazeUntil < s.t)) {
      const old = paperIn(sim);
      if (sim.items.get('fakeList').holder === 'player') {
        sim.items.put('fakeList', 'pouch47');
        if (old) sim.items.give(old.id, 'player');
        m.swap = { t: s.t, clock: s.clock, how: 'juno', need: 'open', seenBy: [], hiddenBy: null, place: sim.placeNear(j.x, j.z) };
        sim.mark('truth', 'Juno swaps the list herself', { how: 'juno', trick: 'She trusted a cab driver. He never looked inside.' });
        sim.sfx('paper');
        sim.cue('Juno swaps the pages under the table without looking down. The real list is in your hand.', { important: true });
        m.coopDue = null;
      }
    }

    // Parked level with her is no use to anybody with a mirror.
    if (s.people.juno.seated && !m.noticed && !m.forward && p.mode === 'cab' && Math.abs(p.speed) < 1 && s.t > (m.coffee || 0) + 8) {
      const back = (SPOTS.table.x - p.x) * Math.sin(p.yaw) + (SPOTS.table.z - p.z) * Math.cos(p.yaw);
      if (back > -2 && distXZ(p.x, p.z, SPOTS.table.x, SPOTS.table.z) < 26) {
        m.forward = true;
        sim.say('Dispatch', 'I said behind you. Roll forward two car lengths, and then she is in the mirror and you are in nobody.', { kind: 'dispatch' });
      }
    }

    // The thing in the mirror.
    if (m.typo === 1 && !m.noticed && !m.asking && s.t > (m.lookAgain || 0)) {
      const behind = (SPOTS.table.x - p.x) * Math.sin(p.yaw) + (SPOTS.table.z - p.z) * Math.cos(p.yaw) < -2;
      const near = distXZ(p.x, p.z, SPOTS.table.x, SPOTS.table.z) < 26;
      m.looked = p.mode === 'cab' && p.mirror && behind && near ? (m.looked || 0) + dt : 0;
      if (m.looked > 1.8) {
        m.asking = true;
        sim.say('Dispatch', 'You have gone quiet. She has the page in her hand. Where is his marker?', { kind: 'dispatch', important: true, secs: 9 });
        sim.after(12, 'unask');
      }
    }

    // His marker is with you.
    if (r && m.hunting && !r.path && !r.tempted && m.stage !== 'chase' && !m.rookHas) {
      const w = sim.items.where('pouch47');
      if (w && r.inCar === 'rookcar') {
        const c = s.cars.rookcar;
        const d = distXZ(c.x, c.z, w.x, w.z);
        m.huntIn = (m.huntIn ?? 0) - dt;
        if (d < 14 && Math.abs(p.speed) < 3) {
          Object.assign(c, { path: null, arrived: true });
          rook.outOfCar(sim);
          rook.run(sim, w.x, w.z, 'grab', 5.6);
        } else if (m.huntIn <= 0) {
          m.huntIn = 2.5;
          sim.drive('rookcar', w.x, w.z, { max: 18, wrongWay: 1.4, offset: 0.6, reckless: true });
        }
      }
    }

    // He wants a cab.
    if (m.hailing) {
      const d = distXZ(p.x, p.z, r.x, r.z);
      if (!r.path && !r.inCar && d < 40 && Math.abs(p.speed) < 2.5 && p.mode === 'cab') rook.run(sim, p.x - Math.cos(p.yaw) * 1.8, p.z + Math.sin(p.yaw) * 1.8, null, 5);
      if (d < 3.4 && Math.abs(p.speed) < 2 && p.mode === 'cab') {
        if (p.locked) {
          if (!m.handleSaid) {
            m.handleSaid = true;
            sim.sfx('handle');
            sim.cue('He tries the back door. It is locked. He knocks, politely, which is worse.');
          }
        } else {
          r.path = null;
          sim.fire('inYourCab');
        }
      }
      if (s.t > m.hailUntil && m.hailing) {
        m.hailing = null;
        const spot = sim.city.streets.nearestEdge(r.x + 14, r.z + 10);
        sim.car('stolen2', 'sedan', { colour: 'green', x: spot.x, z: spot.z, yaw: -0.55, arrived: true });
        sim.cue('He gives up on you and takes the next car along.');
        rook.run(sim, spot.x + 1.8, spot.z, 'intoSedan', 5.4);
      }
    }

    if (m.stage === 'chase' && m.chase && r) this.chase(sim, dt, r);
    if (m.mailroom && s.t > m.mailroom) {
      m.mailroom = null;
      this.lose(sim);
    }
  },

  chase(sim, dt, r) {
    const s = sim.s;
    const m = M(sim);
    const ch = m.chase;
    const c = ch.car === 'cab' ? s.player : s.cars[ch.car];
    if (!r.inCar && ch.car !== 'cab') {
      sim.police.stepUnits(dt, () => ({ x: r.x, z: r.z, speed: 0, yaw: 0 }));
      const close = sim.police.units().some((u) => u.dead <= 0 && !u.lure && distXZ(u.x, u.z, r.x, r.z) < 7);
      ch.bust = close ? ch.bust + dt : 0;
      if (ch.bust > 3.4) this.rookLost(sim, 'busted');
      return;
    }
    const result = ch.car === 'cab' ? this.cabChase(sim, dt, ch) : stepChase(sim, dt);
    if (result === 'dead' || result === 'busted') return this.rookLost(sim, result);
    if (result === 'lost') {
      sim.cue('The sirens go the wrong way. He has lost them.', { important: true });
      sim.mark('rook', 'He loses the police');
      if (ch.car !== 'cab') sim.drive(ch.car, SPOTS.vane.x + 6, SPOTS.vane.z - 26, { max: 15, wrongWay: 2, offset: 1, then: 'atAstor' });
    }
    if (ch.lost && ch.car !== 'cab') {
      if (c.stuck > 2.4) {
        const side = c.offset > 0 ? -2.6 : 2.6;
        c.stuck = 0;
        sim.noteJam(c);
        if (c.blockedBy === 'cab') sim.say('Rook', 'Move! MOVE, you generic cab!', { loud: true });
        c.x -= Math.sin(c.yaw) * 2.2;
        c.z -= Math.cos(c.yaw) * 2.2;
        c.yaw += side > 0 ? -0.7 : 0.7;
        sim.drive(ch.car, SPOTS.vane.x + 6, SPOTS.vane.z - 26, { max: 15, wrongWay: 1.2, offset: side, avoid: sim.jams(), then: 'atAstor' });
      }
      if (distXZ(c.x, c.z, SPOTS.vane.x, SPOTS.vane.z) < 30) sim.fire('atAstor');
    }
    if (ch.car === 'cab' && ch.lost) {
      m.dropOff = distXZ(s.player.x, s.player.z, SPOTS.vane.x, SPOTS.vane.z) < 46 && Math.abs(s.player.speed) < 0.8 ? (m.dropOff || 0) + dt : 0;
      if (m.dropOff > 5) sim.fire('atAstor');
    }
    return null;
  },

  // The robber is in your back seat, so it is your driving that matters.
  cabChase(sim, dt, ch) {
    const s = sim.s;
    const p = s.player;
    sim.police.stepUnits(dt, () => (ch.lost ? null : sim.playerCar()));
    const live = sim.police.units().filter((u) => u.dead <= 0 && !u.lure);
    const near = Math.min(Infinity, ...live.map((u) => distXZ(u.x, u.z, p.x, p.z)));
    const seen = live.some((u) => distXZ(u.x, u.z, p.x, p.z) < 55 && !sim.city.vision.wallBetween(u.x, u.z, p.x, p.z)) && (ch.heat > 0 || sim.isWantedVehicle(p.vehicle));
    ch.heat = seen ? Math.min(100, ch.heat + 30 * dt) : Math.max(0, ch.heat - 9 * dt);
    ch.bust = Math.abs(p.speed) < 1.4 && near < 9 && ch.heat > 0 ? ch.bust + dt : 0;
    if (ch.bust > 4.5) return 'busted';
    if (ch.heat <= 0 && !ch.lost) {
      ch.lost = true;
      sim.out({ type: 'siren', on: false });
      sim.cue('Nobody is following you. Your passenger still has not blinked.');
      return 'quiet';
    }
    return ch.lost ? 'clear' : 'chased';
  },

  rookLost(sim, how) {
    const s = sim.s;
    const r = rook.get(sim);
    if (r.dead) return;
    r.dead = true;
    if (s.player.hidden) s.player.hidden = null;
    const c = s.cars[M(sim).chase.car];
    if (how === 'dead') {
      if (c) c.wrecked = true;
      sim.out({ type: 'boom', x: r.x, z: r.z });
      sim.sfx('explosion', r.x, r.z);
    }
    sim.cue(how === 'dead' ? 'That is the end of the red car.' : 'They have him against the kerb.', { important: true });
    sim.freeze(2.6, 'restart', { reason: how === 'dead' ? 'The police wrecked him' : 'The police boxed him in', died: true });
  },

  // ------------------------------------------------------------------ endings

  // Everyone who can put you at the scene of something, plus one person who has not introduced herself.
  witnesses(sim) {
    const s = sim.s;
    const SERIOUS = new Set(['swap', 'ram', 'boot', 'tyres', 'falsecall', 'bump', 'carswap']);
    const ids = Object.values(s.people).filter((p) => !['rook', 'pilar', 'bern', 'juno'].includes(p.id) && p.beliefs.some((b) => SERIOUS.has(b.kind) && b.who === 'you' && !b.secret && !b.carried)).map((p) => p.id);
    const tape = s.cameras.lou.footage.some((f) => f.kind === 'swap');
    if (tape && !ids.includes('lou')) ids.push('lou');
    return { ids, tape, count: ids.length + 1 };
  },

  win(sim, how) {
    const s = sim.s;
    const m = M(sim);
    if (m.won) return;
    m.won = how;
    sim.stage('done');
    sim.save('Rook saved');
    sim.say('Dispatch', 'He saved. Whatever is true right now stays true.', { kind: 'dispatch', important: true });
    sim.after(4.2, 'paper');
    sim.meta.flags.glasses = true;
    s.flags.listSafe = true;
  },
  lose(sim) {
    const s = sim.s;
    sim.stage('done');
    M(sim).lost = true;
    s.flags.listLost = true;
    sim.meta.flags.glasses = true;
    sim.save('Rook saved');
    sim.say('Dispatch', 'He saved. That was the real list. Eleven people have just become a mission.', { kind: 'dispatch', important: true });
    sim.after(5, 'paper');
  },

  receipt(sim) {
    const s = sim.s;
    const m = M(sim);
    const w = this.witnesses(sim);
    const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    const count = `${words[w.count] || w.count} witness${w.count === 1 ? '' : 'es'}`;
    s.flags.witnesses = w.ids;
    sim.out({ type: 'receipt', lines: [['MEDALLION', '7K61'], ['DATE', `THU ${formatClock(s.clock)}`], ['TRIP', 'W 46 ST → ASTOR PLZ'], ['WAITING', `${Math.round((s.t - m.began) / 60)} MIN`], ['EXTRAS', m.swap ? 'STATIONERY' : 'NONE'], ['FARE', m.lost ? '$0.00' : '$47.00']], foot: `Driver identified by ${count}.` });
    sim.finish({ ok: !m.lost, how: m.won || 'lost', title: m.lost ? 'Wrong list, right thief' : 'Wrong Fare', chain: this.explain(sim, w), witnesses: w.count });
  },

  // The debrief: what Rook believed and exactly why.
  explain(sim, w) {
    const m = M(sim);
    const p = pouch(sim);
    const sw = m.swap;
    const out = [];
    const at = sw ? formatClock(sw.clock) : '';
    const HOW = {
      table: `You swapped the papers on the café table at ${at}.`, juno: `Juno put the fake in the pouch herself at ${at}, because you told her something she could check.`, bump: `You walked into Juno at ${at} and swapped the papers on the pavement.`,
      bank: `You swapped the papers on the bank ledge at ${at} while Guy looked for a pen.`, boot: `You swapped the papers from inside his own boot at ${at}.`, cab: `He sat in your cab at ${at}, waiting for it to load, while you swapped the papers next to him.`,
      pocket: `You had the pouch to yourself at ${at}, and then let him rob you.`,
    };
    if (m.vane?.convinced) out.push('You told Vane that pouch 47 was a decoy, and gave him your list as the genuine one.', 'Vane thanked Rook and put the real list in a tray. You took it out again.');
    else if (sw) out.push(HOW[sw.how] || `You swapped the papers at ${at}.`);
    else out.push('Nobody swapped anything. He stole the real list and delivered it.');
    if (sw?.shout) out.push('Pilar shouted a name, so everybody on that pavement was looking at the counter.');
    if (sw?.glow) out.push('Rook was elsewhere, picking up a bicycle light.');
    else if (sw?.down) out.push('Rook was looking down at his map.');
    if (sw?.hiddenBy === 'bus') out.push('The M7 was kneeling between you and the camera on Duffy Square.');
    if (!m.lost) {
      out.push('His marker was attached to pouch 47. The pouch never stopped being pouch 47, so he never had a reason to look inside.');
      if (!m.vane?.convinced) out.push(p.seal === 'juno' ? 'The seal was Juno\'s own, so Vane had nothing to object to.' : 'The seal was Silk\'s. Vane thought it was very green and accepted it.');
    }
    const helped = [...new Set(m.facts.map((x) => x.k))];
    if (helped.includes('tip')) out.push(`You sent the police to the wrong street ${m.tips === 1 ? 'once' : `${m.tips} times`}.`);
    if (helped.includes('ram')) out.push('You drove into at least one police car, which he will have taken for luck.');
    if (!sim.meta.flags.marker) out.push('One thing you may have missed: when Juno took the page out, his marker stayed over the empty pouch.');
    if (w.ids.length) out.push(`People who can put you there: ${w.ids.map((id) => sim.nameOf(id)).join(', ')}.${w.tape ? ' Lou has it on film.' : ''} And one more.`);
    else out.push('Nobody saw you do anything. The receipt says one person did.');
    return out;
  },
};
wrongFare.on.unask = (sim) => { M(sim).asking = false; };
