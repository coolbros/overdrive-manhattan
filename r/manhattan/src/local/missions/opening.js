// Thirty seconds, twice.

import { rook } from '../rook.js';
import { distXZ } from '../util.js';

const CRASH = [-43, 73];
const YAW = -0.549;
const F = [Math.sin(YAW), Math.cos(YAW)];
const LEFT = [Math.cos(YAW), -Math.sin(YAW)];
const HOME = { x: 0.6, z: -12.2, yaw: YAW };
const from = (ahead, left, base = HOME) => [base.x + F[0] * ahead + LEFT[0] * left, base.z + F[1] * ahead + LEFT[1] * left];

export const opening = {
  title: 'A Quiet Night',
  exclusive: () => true,
  start(sim) {
    const s = sim.s;
    s.mission.quietRadio = true;
    s.clock = 20 * 60 + 14;
    Object.assign(s.player, { ...HOME, speed: 0, mode: 'cab', hold: true, locked: false });
    s.cab = { ...HOME };
    // Behind you: Desmond, who is about to have a worse night than usual.
    const [dx, dz] = from(-8.4, 0.2);
    sim.car('dezcab', 'taxi', { colour: 'yellow', plate: '4H18', x: dx, z: dz, yaw: YAW, arrived: true });
    Object.assign(s.people.dez, { busy: true, inCar: 'dezcab' });
    sim.car('bus', 'bus', { colour: 'white', x: 46, z: 122, yaw: -2.05, max: 0 });
    const [jx, jz] = from(6.5, 13);
    Object.assign(s.people.juno, { busy: true, x: jx, z: jz, yaw: YAW, riding: true, place: null });
    const [rx, rz] = from(17, -4.6);
    sim.addRook({ x: rx, z: rz, yaw: YAW + Math.PI });

    sim.after(0.8, 'line', { who: 'Dispatch', text: 'All cars, Broadway is a car park. If you are on Broadway, you live there now.', kind: 'dispatch' });
    sim.after(5.4, 'line', { who: 'Mira', text: 'Morrow FM. Eight fourteen. It is warm, it is blue, and nothing is going to happen tonight.', kind: 'radio' });
    sim.after(9.2, 'cyclist');
    sim.after(12.4, 'hail');
    sim.after(14.2, 'approach');
  },
  onReload(sim) {
    if (sim.meta.attempt === 2) sim.after(3.4, 'line', { who: null, text: 'You have heard this before.', kind: 'thought' });
  },
  actions(sim) {
    const m = sim.s.mission;
    const list = [];
    if (sim.meta.attempt > 1 && !sim.s.player.locked && m.stage === 'start' && sim.s.player.mode === 'cab') list.push({ id: 'lockdoors', label: 'Lock doors.', key: 'L', big: true });
    if (m.stage === 'asked') {
      list.push({ id: 'yes', label: 'Confirm.', key: '1' });
      list.push({ id: 'what', label: 'Confirm what?', key: '2' });
      list.push({ id: 'quiet', label: 'Say nothing.', key: '3' });
    }
    return list;
  },
  act(sim, id, offered) {
    const m = sim.s.mission;
    if (id === 'lockdoors' && offered) {
      sim.s.player.locked = true;
      m.lockedAt = sim.s.t;
      sim.sfx('lock');
      sim.mark('truth', 'You locked the doors');
      return true;
    }
    if (['yes', 'what', 'quiet'].includes(id) && offered) {
      sim.stage('hired');
      const first = {
        yes: 'Good. Most people lock the doors when he gets there. You locked them before he crossed the road.',
        what: 'You locked your doors before he crossed the road. You knew he was coming. Nobody knows he is coming.',
        quiet: 'Good answer. The last one confirmed it on an open channel.',
      }[id];
      sim.say('Dispatch', first, { kind: 'dispatch' });
      sim.after(5.2, 'line', { who: 'Dispatch', text: 'My name is Bernadette. We call him Rook. He dies, and the evening starts again, and until tonight I was the only one on this channel who minded.', kind: 'dispatch' });
      sim.after(13.4, 'line', { who: 'Dispatch', text: 'Bluebird Coffee, West 46th. A woman called Pilar will get your name wrong. Take the coffee. Do not drink it.', kind: 'dispatch' });
      sim.after(19.5, 'begin');
      return true;
    }
    return ['mirror', 'horn', 'lock', 'light', 'exit', 'enter'].includes(id) && id !== 'mirror' && id !== 'horn';
  },
  on: {
    line: (sim, d) => sim.say(d.who, d.text, { kind: d.kind }),
    cyclist(sim) {
      const path = [from(6.5, 13), from(5.6, 4), from(5.4, -5.4), from(8, -7.2), from(40, -7)];
      sim.walk('juno', 0, 0, { pace: 6.2, path, then: 'junoGone' });
      sim.after(1.3, 'line', { who: 'Cyclist', text: 'Eyes, cabbie!', kind: 'speech' });
      sim.sfx('bell', ...from(6, 6));
    },
    junoGone(sim) { sim.s.people.juno.out = true; },
    hail(sim) {
      sim.cue('A man in a crown puts his hand up.');
      sim.face('rook', sim.s.player.x, sim.s.player.z, 3);
      sim.out({ type: 'gesture', who: 'rook', name: 'hail' });
    },
    approach(sim) {
      sim.walk('rook', 0, 0, { pace: 3.4, path: [from(8, -3.2), from(4.4, 0), from(2, 1.9), from(0.4, 1.75)], then: 'atDoor' });
    },
    atDoor(sim) {
      const s = sim.s;
      sim.face('rook', s.player.x, s.player.z, 2);
      if (!s.player.locked) {
        sim.sfx('door');
        sim.cue('He opens your door and throws you into the road.', { important: true });
        const [x, z] = from(-1.4, 4.4);
        Object.assign(s.player, { mode: 'foot', x, z, speed: 0, yaw: YAW, down: s.t + 2.4 });
        s.cab.gone = true;
        sim.car('stolen', 'taxi', { colour: 'yellow', plate: '7K61', ...HOME, accel: 11 });
        rook.intoCar(sim, 'stolen');
        sim.out({ type: 'place' });
        sim.out({ type: 'thrown' });
        sim.drive('stolen', 0, 0, { path: [[HOME.x, HOME.z], from(14, 3.6), [-3, 2], [-24, 38], CRASH], max: 21, offset: 0, reckless: true });
        sim.stage('stolen');
        sim.minds.happen({ kind: 'theft', by: 'rook', x: HOME.x, z: HOME.z, see: 50, look: { vehicle: 'taxi', colour: 'yellow' }, text: '{who} threw a cabbie into the road and took the cab' });
        return;
      }
      // Locked. This has never happened to him before.
      sim.stage('locked');
      sim.sfx('handle');
      sim.cue('He pulls the handle. Nothing happens.', { important: true });
      sim.minds.happen({ kind: 'locked', by: 'player', x: s.player.x, z: s.player.z, see: 6, look: sim.look(), text: '{who} had the doors locked' });
      sim.mark('rook', 'The door does not open');
      sim.after(2.4, 'again');
      sim.after(4.8, 'stare');
      sim.after(8, 'behind');
    },
    again(sim) {
      sim.sfx('handle');
      sim.cue('He tries again.', { important: true });
    },
    stare(sim) {
      sim.face('rook', sim.s.player.x, sim.s.player.z, 3.2);
      sim.out({ type: 'stare', who: 'rook', seconds: 3 });
      sim.cue('He looks directly at you.', { important: true });
    },
    behind(sim) {
      sim.walk('rook', 0, 0, { pace: 3.6, path: [from(-3, 2.2), from(-8, 2.1)], then: 'plan B' });
    },
    'plan B'(sim) {
      const s = sim.s;
      const dez = s.people.dez;
      const [x, z] = from(-9.5, 4.6);
      Object.assign(dez, { inCar: null, x, z, yaw: YAW });
      sim.say('Dez', 'Hey! HEY! Not again!');
      rook.intoCar(sim, 'dezcab');
      sim.cue('Then he steals the cab behind you.', { important: true });
      sim.drive('dezcab', 0, 0, { path: [from(-8.4, 0.2), from(-1, 4.2), from(14, 3.6), [-3, 2], CRASH, [-81, 142], [-122, 217]], max: 21, offset: 0, reckless: true });
      sim.after(6, 'radioCall');
    },
    radioCall(sim) {
      sim.stage('asked');
      sim.sfx('static');
      sim.say('Dispatch', 'Seven-Kilo-Six-One. Please confirm you just did that on purpose.', { kind: 'dispatch', important: true, secs: 9 });
      if (sim.s.people.rook) sim.s.people.rook.out = true;
    },
    begin(sim) {
      sim.s.player.hold = false;
      if (!sim.meta.rook.some((r) => r.kind === 'locked')) sim.meta.rook.push({ kind: 'locked', x: HOME.x, z: HOME.z, text: 'your cab had its doors locked', attempt: sim.meta.attempt });
      sim.finish({ ok: true, title: 'Hired' });
      sim.start('wrongFare');
    },
    impact(sim) { sim.freeze(2.6, 'restart'); },
    restart(sim) { sim.reload('He hit a bus', { at: { x: CRASH[0], z: CRASH[1] } }); },
  },
  step(sim) {
    const s = sim.s;
    const m = s.mission;
    const car = s.cars.stolen;
    const bus = s.cars.bus;
    if (m.stage === 'stolen' && car && !m.crashed) {
      // The M7 crosses 44th at 8:14 and some seconds. It has always crossed at 8:14 and some seconds.
      const d = distXZ(car.x, car.z, ...CRASH);
      const lead = Math.min(56, d * 0.62);
      bus.x = CRASH[0] + 0.89 * lead + 1.4;
      bus.z = CRASH[1] + 0.49 * lead + 0.8;
      if (d < 46 && !m.watched) {
        m.watched = true;
        sim.out({ type: 'watch', x: CRASH[0], z: CRASH[1], seconds: 6 });
      }
      if (d < 6.4) {
        m.crashed = true;
        car.dead = 99;
        car.speed = 0;
        car.wrecked = true;
        s.people.rook.dead = true;
        sim.minds.happen({ kind: 'crash', by: 'rook', x: car.x, z: car.z, see: 90, hear: 200, heardAs: 'an explosion', big: true, street: '44th Street', text: '{who} drove a cab straight into a bus' });
        sim.sfx('explosion', car.x, car.z);
        sim.out({ type: 'boom', x: car.x, z: car.z });
        sim.after(1.7, 'impact');
      }
    }
  },
};
