// The Speedrunner. Somebody runs the same sixty seconds over and over, and every second of it leans
// on this block behaving exactly as it always does. The smallest lie wins.

import { PLACES } from '../places.js';
import { distXZ } from '../util.js';

const M = (sim) => sim.s.mission;
const RUN_AT = 40; // seconds after each reset
export const ROUTE = { start: [86, -116], door: [110, -36], lift: [122, -20], car: [100, 8], light: [38, -65], finish: [14, -76] };
const CAR = { x: 101.2, z: 10.4, yaw: 1.06 };
// Planned splits in seconds, and what each one takes for granted.
export const SPLITS = [['door', 10, 'Mrs. Abadi opens the street door at 8:30:00'], ['lift', 17, 'the lift is waiting on the ground floor'], ['car', 25, 'the parked sedan is exactly where it always is'], ['light', 37, 'the lights on Seventh have just gone red'], ['finish', 44, 'Guy is facing the other way']];

export const speedrunner = {
  title: 'The Speedrunner',
  brief: 'A new Player runs the same minute again and again until it is perfect. Make sure it never is. Try not to be the reason.',

  start(sim) {
    const s = sim.s;
    s.rate = 1;
    s.day = (s.day + 1) % 7;
    s.clock = 20 * 60 + 29 + 16 / 60;
    Object.assign(s.player, { x: 97, z: -34, yaw: -2.05, speed: 0, mode: 'foot', locked: true, lightOn: false, cover: 'taxi', passenger: null, vehicle: { id: 'cab', kind: 'taxi', colour: 'yellow', plate: '7K61' } });
    const e = sim.city.streets.nearestEdge(84, -44);
    s.cab = { x: e.x + 1.6, z: e.z - 3, yaw: -2.05 };
    const spot = sim.city.resolveCircle(s.cab.x + 4, s.cab.z + 4, 0.6);
    Object.assign(s.player, { x: spot.x, z: spot.z });
    Object.assign(M(sim), { stage: 'ready', leg: -1, late: 0, liftHeld: 0, lightHeld: 0, touched: [], splits: [] });
    const put = (id, x, z, yaw, extra = {}) => Object.assign(s.people[id], { busy: true, x, z, yaw, ...extra });
    put('abadi', ROUTE.door[0] + 3.4, ROUTE.door[1] + 4, 3, { inside: true });
    put('viktor', ROUTE.lift[0] + 3, ROUTE.lift[1] + 2.6, -1.4);
    put('otis', ROUTE.light[0] + 9, ROUTE.light[1] - 9, 2.4);
    put('guy', 12.4, -76.4, 0.9);
    sim.car('sedan', 'sedan', { colour: 'green', plate: 'KDR 2209', ...CAR, arrived: true, parked: true });
    sim.addPerson({ id: 'vex', name: 'Vex', job: 'player', look: 'w:scifi', contacts: [], recall: 1, eyesight: 40 }, { busy: true, mute: true, x: ROUTE.start[0], z: ROUTE.start[1], yaw: 0.4 });
    sim.meta.vex = { runs: 0, ruined: [], blamed: {}, watched: [], done: false };
    sim.after(0.8, 'line', { who: 'Dispatch', text: 'New one. Flight suit, at the 49th Street station. She does the same minute every night and she is getting faster at it.', kind: 'dispatch' });
    sim.after(8.5, 'line', { who: 'Dispatch', text: 'Watch a run. Find out what it depends on. Then break something small. If she works out it was you, she will simply go round you.', kind: 'dispatch' });
    this.schedule(sim);
  },
  schedule(sim) {
    sim.after(RUN_AT, 'go');
    sim.after(RUN_AT + 4, 'abadiLeaves');
  },
  onReload(sim, reason) {
    if (reason === 'skip') return;
    const m = M(sim);
    sim.s.timers = [];
    Object.assign(m, { stage: 'ready', leg: -1, late: 0, liftHeld: 0, lightHeld: 0, touched: [], splits: [] });
    const v = sim.meta.vex;
    const blamed = Object.keys(v.blamed);
    const NAMES = { door: 'She is not trusting that front door any more.', lift: 'She is taking the stairs from now on.', car: 'She has stopped using the parked car.', light: 'She has a new way across Seventh.' };
    const last = blamed[blamed.length - 1];
    sim.after(1.2, 'line', { who: 'Dispatch', text: v.lastBlame ? NAMES[last] : v.ruined.length ? 'She thinks that was bad luck. Do something else that looks like bad luck.' : 'Again. Exactly the same. Did you see what she leans on?', kind: 'dispatch' });
    v.lastBlame = null;
    this.schedule(sim);
  },

  actions(sim) {
    const s = sim.s;
    const p = s.player;
    const m = M(sim);
    const list = [];
    const near = (q, r) => distXZ(p.x, p.z, q.x, q.z) < r;
    if (p.mode === 'foot') {
      const c = s.cars.sedan;
      if (c && near(c, 4)) list.push({ id: 'roll', label: 'Let the handbrake off and lean on it', key: 'E', hold: 2 });
    }
    if (m.stage === 'ready' && s.t < RUN_AT - 8) list.push({ id: 'wait', label: 'Wait for her run', key: 'Z', minor: true });
    return list;
  },
  act(sim, id, offered) {
    if (!offered) return false;
    const s = sim.s;
    const m = M(sim);
    if (id === 'roll') {
      const c = s.cars.sedan;
      c.x += Math.sin(c.yaw) * 2;
      c.z += Math.cos(c.yaw) * 2;
      this.touch(sim, 'car', 2, 'You moved a parked car two metres.');
      sim.minds.happen({ kind: 'nudge', by: 'player', x: c.x, z: c.z, see: 24, look: sim.look(), text: '{who} rolled a parked car forward a bit' });
      sim.cue('Two metres. Nobody parks that badly on purpose, so nobody will wonder.');
      return true;
    }
    if (id === 'wait') {
      const skip = RUN_AT - 4 - s.t;
      if (skip > 0) sim.out({ type: 'fast', seconds: skip });
      return true;
    }
    return m.stage === 'never';
  },
  touch(sim, what, size, label) {
    const m = M(sim);
    if (m.touched.some((t) => t.what === what)) return;
    m.touched.push({ what, size, label, t: sim.s.t });
    sim.mark('truth', label.replace(/\.$/, ''), { how: what, trick: size < 2 ? 'She will never know there was a reason.' : 'It was not bad luck.' });
  },

  greet(sim, p) {
    if (p.id === 'abadi') return M(sim).leftAt ? 'I am on my way to the newsstand. You may walk with me, if you can keep up.' : 'I leave at half past eight. You have until half past eight.';
    if (p.id === 'viktor') return 'The lift is fine.';
    if (p.id === 'otis') return 'Evening. Thirty-six seconds. I am just checking it is still thirty-six.';
    return null;
  },
  talkOptions(sim, p) {
    const o = [];
    const add = (text, intent, extra = {}) => o.push({ text, intent: { intent, ...extra } });
    if (p.id === 'abadi' && !M(sim).leftAt) {
      add('Did you really teach half the precinct?', 'keepTalking');
      add('How do you spell "necessary"?', 'keepTalking');
      add('The late paper has not come in yet. Give it a minute.', 'paperLate');
    }
    if (p.id === 'viktor') {
      add('Could you hold the lift for a bit?', 'holdLift');
      add('Ten dollars says your toolbox is heavier than it looks.', 'holdLift', { amount: 10 });
    }
    if (p.id === 'otis') add('What happens if you hold a light for eight seconds?', 'holdLight');
    return o;
  },
  talk(sim, p, i, t) {
    const s = sim.s;
    const m = M(sim);
    const raw = i.raw.toLowerCase();
    if (p.id === 'abadi' && !m.leftAt) {
      if (i.intent === 'paperLate' || /paper|late edition|newsstand/.test(raw)) {
        m.abadiWait = Math.max(m.abadiWait || 0, 30);
        this.touch(sim, 'door', 1, 'You told a retired teacher that the paper was late.');
        return { text: 'Late? The paper? ...Then I shall finish my tea. Thirty seconds. Punctuality is wasted on newspapers.', end: true };
      }
      if (['keepTalking', 'small', 'ask_person', 'ask_want'].includes(i.intent) || t.said < 4) {
        m.abadiWait = Math.min(34, (m.abadiWait || 0) + 9);
        this.touch(sim, 'door', 1, 'You had a conversation with Mrs. Abadi.');
        const lines = ['Officer Ruiz sat in the second row and could not spell "necessary". One collar, two sleeves. One C, two S.', 'I had a boy who said the city repeated itself. I marked him down for repetition. I have thought about that since.', 'You have a teacher\'s posture. No? A liar\'s, then. They are similar.', 'Now look at the time. Look at it. I have been standing in a doorway talking to a cab driver.'];
        return lines[Math.min(lines.length - 1, t.said - 1)];
      }
    }
    if (p.id === 'viktor' && (i.intent === 'holdLift' || i.intent === 'offer_money' || /lift|elevator|toolbox|hold/.test(raw))) {
      if (!i.amount && s.player.cash >= 10 && !m.viktorAsked) {
        m.viktorAsked = true;
        return 'Everybody wants it held. Ten dollars, I drop my toolbox in the door.';
      }
      if (s.player.cash < 10) return 'Ten dollars. You do not have ten dollars. I respect that, but I do not hold lifts for it.';
      s.player.cash -= 10;
      m.liftHeld = s.t + 90;
      this.touch(sim, 'lift', 2, 'You paid a superintendent ten dollars to be clumsy.');
      return { text: 'Oh no. My toolbox. It has gone everywhere. This could take a minute and a bit.', end: true };
    }
    if (p.id === 'otis' && (i.intent === 'holdLight' || /light|hold|eight seconds/.test(raw))) {
      m.lightHeld = s.t + 90;
      this.touch(sim, 'light', 2, 'You asked a signal engineer a question he had always wanted to be asked.');
      return { text: 'Eight seconds? The whole avenue comes through on one green. It is quite something. Would you like to see it? I have never been allowed to show anybody.', end: true };
    }
    return null;
  },

  // Can the player see this split happen? That is how you learn what the run depends on.
  observe(sim, key) {
    const s = sim.s;
    const v = s.people.vex;
    const p = s.player;
    if (distXZ(p.x, p.z, v.x, v.z) > 70 || sim.city.vision.wallBetween(p.x, p.z, v.x, v.z)) return;
    const split = SPLITS.find(([k]) => k === key);
    if (!sim.meta.vex.watched.includes(key)) sim.meta.vex.watched.push(key);
    sim.note(`Vex's run: at ${split[1]} seconds she relies on this: ${split[2]}.`, `vex-${key}`);
  },

  on: {
    line: (sim, d) => sim.say(d.who, d.text, { kind: d.kind }),
    abadiLeaves(sim) {
      const s = sim.s;
      const m = M(sim);
      if (m.leftAt) return;
      if (s.talk?.with === 'abadi' || (m.abadiWait || 0) > 0) {
        m.abadiWait = Math.max(0, (m.abadiWait || 0) - 2);
        sim.after(2, 'abadiLeaves');
        return;
      }
      m.leftAt = s.t;
      sim.sfx('door', ...ROUTE.door);
      s.people.abadi.inside = false;
      sim.walk('abadi', PLACES.newsstand.x, PLACES.newsstand.z, { pace: 1.1 });
      if (sim.near(...ROUTE.door, 40)) sim.cue('Mrs. Abadi opens the street door, and it swings shut slowly behind her.');
    },
    go(sim) {
      const m = M(sim);
      sim.stage('running');
      m.runFrom = sim.s.t;
      m.leg = 0;
      sim.meta.vex.runs++;
      sim.say('Vex', 'Time.', { loud: true });
      sim.out({ type: 'splits', on: true, runs: sim.meta.vex.runs });
      sim.walk('vex', 0, 0, { path: [ROUTE.start, [92, -84], ROUTE.door], pace: distXZ(...ROUTE.start, ...ROUTE.door) / 9.6, then: 'atDoor' });
    },
    atDoor(sim) {
      const m = M(sim);
      const s = sim.s;
      speedrunner.observe(sim, 'door');
      if (sim.meta.vex.blamed.door || (m.leftAt && s.t - m.leftAt < 9)) return speedrunner.leg(sim, 'door', 'lift', sim.meta.vex.blamed.door ? 0.8 : 0);
      if (!m.doorWait) {
        m.doorWait = s.t;
        sim.cue('She runs into a closed door at full speed. It has never been closed before.', { important: true });
        sim.say('Vex', 'What. WHAT. She is always out by now.', { loud: true });
      }
      m.cause = 'door';
      return sim.after(4, 'dead');
    },
    atLift(sim) {
      const m = M(sim);
      const s = sim.s;
      speedrunner.observe(sim, 'lift');
      if (m.liftHeld > s.t && !sim.meta.vex.blamed.lift) {
        m.cause = 'lift';
        sim.cue('The lift doors open on a man, a toolbox, and forty loose screws.', { important: true });
        sim.say('Viktor', 'Sorry. Sorry. Mind the screws.');
        return sim.after(4, 'dead');
      }
      return speedrunner.leg(sim, 'lift', 'car', sim.meta.vex.blamed.lift ? 0.9 : 0);
    },
    atCar(sim) {
      const m = M(sim);
      const s = sim.s;
      speedrunner.observe(sim, 'car');
      const c = s.cars.sedan;
      const off = c ? distXZ(c.x, c.z, CAR.x, CAR.z) : 9;
      if (off > 0.9 && !sim.meta.vex.blamed.car) {
        m.cause = 'car';
        sim.cue('She vaults the bonnet of a car that is two metres to the left of where she jumps.', { important: true });
        sim.sfx('crash', ...ROUTE.car);
        return sim.after(3, 'dead');
      }
      return speedrunner.leg(sim, 'car', 'light', sim.meta.vex.blamed.car ? 0.9 : 0);
    },
    atLight(sim) {
      const m = M(sim);
      const s = sim.s;
      speedrunner.observe(sim, 'light');
      if (m.lightHeld > s.t && !sim.meta.vex.blamed.light) {
        m.cause = 'light';
        sim.cue('She steps off the kerb the way she always does, into an avenue that is eight seconds more green than usual.', { important: true });
        sim.sfx('horn', ...ROUTE.light);
        return sim.after(2.4, 'dead');
      }
      return speedrunner.leg(sim, 'light', 'finish', sim.meta.vex.blamed.light ? 0.9 : 0);
    },
    atFinish(sim) {
      const s = sim.s;
      const time = s.t - M(sim).runFrom;
      speedrunner.observe(sim, 'finish');
      sim.out({ type: 'splits', on: false });
      if (sim.meta.vex.runs >= 8) {
        sim.say('Vex', `${time.toFixed(1)}. That is the run. That is the RUN. Saving.`, { loud: true, important: true });
        sim.meta.vex.done = true;
        sim.stage('done');
        sim.save('Vex saved');
        return sim.after(4, 'wrap', { ok: false });
      }
      sim.say('Vex', `${time.toFixed(1)}. Sloppy. Again.`, { loud: true });
      return sim.freeze(2, 'again', { reason: 'She finished, and wants it faster' });
    },
    dead(sim) {
      const v = sim.meta.vex;
      const m = M(sim);
      sim.out({ type: 'splits', on: false });
      const cause = m.cause;
      const vex = sim.s.people.vex;
      // She blames you if she saw you, or if the same thing has gone wrong twice and has a handprint on it.
      const saw = vex.beliefs.some((b) => b.via === 'saw' && b.eventId && ['nudge', 'ram', 'block'].includes(b.kind)) || (sim.canSeePlayer('vex', 14) && cause !== 'door');
      const twice = v.ruined.includes(cause) && cause !== 'door';
      v.ruined.push(cause);
      v.sizes = [...(v.sizes || []), ...m.touched.map((t) => ({ ...t, run: v.runs }))];
      if (saw || twice) {
        v.blamed[cause] = true;
        v.lastBlame = cause;
        v.ruined.pop();
        sim.say('Vex', saw ? 'That cabbie. THAT CABBIE is touching things.' : 'Twice. The same thing twice is not luck. Fine. New route.', { loud: true, important: true });
        return sim.freeze(2.4, 'again', { reason: 'She found out why' });
      }
      if (v.ruined.length >= 3) {
        sim.mark('rook', 'BAD LUCK', { by: 'vex', name: 'Vex', before: 'Her best run yet' });
        sim.say('Vex', 'Three dead runs. Nothing is even wrong. This city is just LIKE this. ...I am going to bed.', { loud: true, important: true });
        sim.stage('done');
        sim.save('Vex saved');
        return sim.after(4.5, 'wrap', { ok: true });
      }
      sim.say('Vex', ['Bad luck. Reset.', 'Dead run. Reset. Reset.'][v.ruined.length - 1] || 'Reset.', { loud: true });
      return sim.freeze(2, 'again', { reason: 'Dead run' });
    },
    again: (sim, d) => sim.reload(d.reason),
    wrap(sim, d) {
      const v = sim.meta.vex;
      const sizes = v.sizes || [];
      const total = sizes.reduce((n, t) => n + t.size, 0);
      const used = [...new Set(sizes.map((t) => t.label))];
      const chain = d.ok ? [
        `Three runs died and she never found a reason. ${v.runs} runs in all.`, ...used,
        total <= 3 ? 'Anyone watching the footage would see a cab driver talking to an old woman about a newspaper.' : 'Each of those was too small to notice. Together they ended a career.',
        `Total size of your intervention: ${total}. ${total <= 3 ? 'Bern has asked whether you were even there.' : 'It can be done with three.'}`,
      ] : ['She finished a perfect run and saved it.', 'Every split was exactly where she expected it to be.', 'Her route leans on a door, a lift, a parked car and a traffic light. None of them is very heavy.'];
      sim.finish({ ok: d.ok, title: d.ok ? 'Bad Luck' : 'World Record', how: used.length ? 'small' : 'none', chain, score: total });
    },
  },

  leg(sim, from, to, penalty) {
    const m = M(sim);
    m.late += penalty;
    const at = SPLITS.find(([k]) => k === from)[1];
    const next = SPLITS.find(([k]) => k === to)[1];
    const real = sim.s.t - m.runFrom;
    m.splits.push([from, real - at]);
    sim.out({ type: 'split', name: from, delta: real - at });
    const [ax, az] = ROUTE[from];
    const [bx, bz] = ROUTE[to];
    const path = from === 'lift' ? [[ax, az], [bx, bz]] : sim.city.nav.path({ x: ax, z: az }, { x: bx, z: bz }) || [[ax, az], [bx, bz]];
    const len = path.reduce((n, q, i) => (i ? n + distXZ(...path[i - 1], ...q) : 0), 0);
    sim.walk('vex', 0, 0, { path, pace: len / (next - at + penalty), then: { lift: 'atLift', car: 'atCar', light: 'atLight', finish: 'atFinish' }[to] });
  },
  onBump(sim, c) {
    if (c.id === 'sedan') this.touch(sim, 'car', 3, 'You drove into a parked car.');
  },
  step() {},
};
