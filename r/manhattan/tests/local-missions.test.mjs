import test from 'node:test';
import assert from 'node:assert/strict';
import { newBot } from './local-bot.mjs';
import { candidates } from '../src/local/missions/mole.js';
import { PLACES } from '../src/local/places.js';

const finished = (b) => b.out.find((o) => o.type === 'finished')?.result;
const end = (b, limit = 40) => b.until(() => finished(b), limit);

// ---------------------------------------------------------------- The Mole

const deduce = () => {
  const b = newBot({ start: 'mole' });
  const assign = (...places) => {
    b.until(() => b.sim.s.mission.stage === 'assign', 40);
    for (const p of places) { b.act(`put:${p}`); b.run(0.3); }
  };
  assign('bluebird', 'bluebird', 'duffy');
  b.go(-41, -105, 1.06);
  b.until(() => b.sim.meta.attempt === 2, 90);
  assign('bank', 'astor', 'bank');
  b.go(-14, -97, 1.06);
  assert.ok(b.until(() => b.sim.s.mission.stage === 'deduce', 120));
  return b;
};

test('The Mole: only one line fits both evenings', () => {
  const b = deduce();
  assert.deepEqual(candidates(b.sim.meta.mole.history), ['juno']);
  assert.deepEqual(b.sim.meta.mole.history.map((h) => h.saw), ['bluebird', 'bank']);
});

test('The Mole: accuse her and the phone goes on listening from a garbage truck', () => {
  const b = deduce();
  b.act('mole:juno');
  b.go(-41, -105, 1.06);
  b.act('exit');
  b.go(-51.4, -109.2);
  b.say('juno', 'It is you. You are the leak.');
  assert.ok(b.until(() => b.sim.s.mission.stage === 'truck', 60));
  b.go(b.sim.s.cab.x + 1.5, b.sim.s.cab.z + 1);
  b.act('enter');
  for (let i = 0; i < 14 && !b.can('aloud'); i++) b.go(b.sim.s.cars.garbage.x - 3, b.sim.s.cars.garbage.z - 3, null, 20);
  assert.ok(b.act('aloud'));
  assert.ok(b.until(() => b.sim.s.mission.stage === 'decoy', 30));
  assert.ok(b.sim.meta.notes.some((n) => /Juno was never the leak/.test(n.text)));
});

test('The Mole: trust her, get her brother out, and she stages the pickup', () => {
  const b = deduce();
  const s = () => b.sim.s;
  b.act('mole:juno');
  b.go(-41, -105, 1.06);
  b.act('exit');
  b.go(-51.4, -109.2);
  b.say('juno', 'Somebody is listening to your phone. I do not think it is you.');
  b.go(s().cab.x + 1.5, s().cab.z + 1);
  b.act('enter');
  b.go(s().people.theo.x + 4, s().people.theo.z + 6);
  b.act('exit');
  b.go(s().people.theo.x + 1, s().people.theo.z + 1);
  b.say('theo', 'Your sister sent me.', 'The cat was called Receipt.');
  b.go(s().cab.x + 1.5, s().cab.z + 1);
  b.act('enter');
  b.run(4);
  assert.ok(b.act('theoin'));
  b.go(-86, 100);
  assert.ok(b.act('theoout'));
  b.run(4);
  assert.ok(b.act('decoy:depot'));
  assert.ok(end(b, 90));
  assert.equal(finished(b).how, 'trusted');
  assert.ok(finished(b).ok);
});

// ---------------------------------------------------------------- The Passenger

const ride = (choose) => {
  const b = newBot();
  b.sim.meta.timelines.push({ mission: 'wrongFare', reason: 'The police boxed him in', trail: [] });
  b.sim.start('passenger');
  b.run(2);
  b.go(-199, -6.5);
  assert.ok(b.act('open'));
  b.speed = 11;
  b.head(582, 622);
  let last = 0;
  b.until(() => {
    const m = b.sim.s.mission;
    b.sim.s.player.mirror = b.sim.s.t % 10 < 3;
    if (m.asked && b.sim.s.t - last > 2) {
      last = b.sim.s.t;
      b.act(`say:${choose(m.asked.options)}`);
    }
    return !b.path || m.stage === 'done';
  }, 220);
  return b;
};

test('The Passenger: she mentions something that no longer happened', () => {
  const calm = ride((options) => options.reduce((best, o, i) => (typeof o[1] === 'number' && o[1] < (typeof options[best][1] === 'number' ? options[best][1] : 99) ? i : best), 0));
  assert.ok(calm.heard(/That red car/), 'the slip comes from a timeline that was reverted');
  assert.ok(calm.act('drop:gct'));
  assert.ok(end(calm));
  assert.ok(finished(calm).ok);
  assert.ok(calm.sim.meta.flags.calderFooled || calm.sim.s.flags.calderFooled);
});

test('The Passenger: the wrong answers tell her who you are', () => {
  const careless = ride((options) => options.reduce((worst, o, i) => (typeof o[1] === 'number' && o[1] > (typeof options[worst][1] === 'number' ? options[worst][1] : -99) ? i : worst), 0));
  const calm = ride((options) => options.reduce((best, o, i) => (typeof o[1] === 'number' && o[1] < (typeof options[best][1] === 'number' ? options[best][1] : 99) ? i : best), 0));
  assert.ok(careless.sim.cover.of('calder') > calm.sim.cover.of('calder') + 25);
});

// ---------------------------------------------------------------- Five Stars

// Drive past the door making a nuisance, then stay well ahead of whoever follows.
const chaos = (seed, { dez = false, idle = false } = {}) => {
  const b = newBot({ seed });
  b.sim.start('fiveStars');
  b.speed = 18;
  const s = () => b.sim.s;
  const d = (a, c) => Math.hypot(a.x - c.x, a.z - c.z);
  const far = [[74, -134], [118, 74], [190, 216], [38, -65]];
  const past = [[-244, -130], [-320, 9]];
  let turn = 0;
  let honked = -9;
  let away = false;
  let going = false;
  b.until(() => {
    const m = s().mission;
    if (m.stage === 'done') return true;
    if (idle) return false;
    if (dez && m.dez === 'held') {
      if (!going) { going = true; b.head(-146, -250); }
      if (b.can('parade')) b.act('parade');
      return false;
    }
    const p = s().player;
    if (s().t - honked > 3 && m.heat < 90 && b.sim.police.units().some((u) => u.dead <= 0 && d(u, p) < 38)) {
      b.sim.act('horn');
      honked = s().t;
    }
    const was = away;
    away = away ? m.heat > 45 : m.heat > 78 || m.risk > 55;
    if (was !== away || !b.path) b.head(...(away ? far : past)[turn++ % (away ? 4 : 2)]);
    return false;
  }, 330);
  end(b);
  return b;
};

test('Five Stars: seven police cars start outside the building, none inside another', () => {
  const b = newBot({ start: 'fiveStars' });
  b.run(20);
  const units = b.sim.police.units();
  assert.equal(units.length, 7);
  assert.equal(b.sim.s.mission.guard, 7);
  assert.equal(b.sim.s.mission.out, 0, 'and nobody gets past them');
  for (const a of units) for (const c of units) if (a !== c) assert.ok(Math.hypot(a.x - c.x, a.z - c.z) > 6);
});

test('Five Stars: chaos empties the street, sitting still does not', () => {
  assert.ok(finished(chaos(317)).ok);
  const quiet = chaos(317, { idle: true });
  assert.equal(finished(quiet).ok, false);
  assert.equal(quiet.sim.meta.reloads, 0, 'nobody reloads tonight');
});

test('Five Stars: the wrong cabbie is arrested because of what witnesses said, and you can clear him', () => {
  const b = chaos(351, { dez: true });
  assert.ok(b.heard(/arrested a cab driver, Desmond Achebe/));
  assert.ok(b.heard(/take the cuffs off that man/));
  assert.equal(b.sim.s.flags.dezGone, undefined);
  const left = chaos(300, { idle: true });
  assert.equal(left.sim.s.flags.dezGone, true, 'and if you leave him there, he stays there');
});

// ---------------------------------------------------------------- The Speedrunner

const runs = (each) => {
  const b = newBot({ start: 'speedrunner' });
  for (let i = 0; i < each.length; i++) {
    each[i](b);
    const at = b.sim.meta.attempt;
    b.until(() => b.sim.meta.attempt > at || finished(b), 130);
  }
  end(b, 20);
  return b;
};
const paperLate = (b) => {
  const a = b.sim.s.people.abadi;
  b.go(a.x + 1.4, a.z + 1.2);
  b.say('abadi', 'The late paper has not come in yet. Give it a minute.');
};
const rollCar = (b) => {
  const c = b.sim.s.cars.sedan;
  b.go(c.x + 2, c.z - 2);
  assert.ok(b.act('roll'));
  b.go(70, -40);
};
const holdLift = (b) => {
  const v = b.sim.s.people.viktor;
  b.go(v.x + 1.2, v.z + 1);
  b.say('viktor', 'Ten dollars, and you hold the lift for a minute.');
  b.go(70, -40);
};

test('The Speedrunner: left alone, she keeps finishing', () => {
  const doNothing = () => {};
  const b = runs([doNothing, doNothing]);
  assert.equal(b.sim.meta.vex.ruined.length, 0);
  assert.equal(finished(b), undefined);
});

test('The Speedrunner: a sentence about a newspaper is enough', () => {
  const b = runs([paperLate, paperLate, paperLate]);
  assert.ok(finished(b).ok);
  assert.equal(finished(b).score, 3);
  assert.deepEqual(b.sim.meta.vex.blamed, {});
});

test('The Speedrunner: two metres and a toolbox also work, but not the same trick twice', () => {
  const b = runs([rollCar, holdLift]);
  assert.deepEqual(b.sim.meta.vex.ruined, ['car', 'lift']);
  const again = runs([rollCar, rollCar]);
  assert.ok(again.sim.meta.vex.blamed.car, 'she stops using the car');
});

// ---------------------------------------------------------------- Off the clock

test('fares find you, pay you, and remember you', () => {
  const b = newBot();
  b.sim.meta.finished.opening = {};
  b.sim.start('free');
  const s = b.sim.s;
  assert.ok(b.until(() => s.mission.hail, 40));
  const who = s.mission.hail;
  const e = b.city.streets.nearestEdge(s.people[who].x, s.people[who].z);
  b.go(e.x, e.z, null, 90);
  assert.ok(b.act('pickup'));
  assert.equal(s.people[who].inCar, 'cab');
  const cash = s.player.cash;
  const to = PLACES[s.mission.fare.to];
  const kerb = b.city.streets.nearestEdge(to.x, to.z);
  b.go(kerb.x, kerb.z, null, 160);
  assert.ok(b.act('dropoff'));
  assert.ok(s.player.cash > cash);
  assert.ok(s.people[who].knowsYou);
});

test('nobody is teleported: a journey takes as long as it takes', () => {
  const b = newBot();
  b.sim.meta.finished.opening = {};
  b.sim.start('free');
  const s = b.sim.s;
  const last = new Map();
  let worst = 0;
  for (let i = 0; i < 1500; i++) {
    b.tick();
    for (const p of Object.values(s.people)) {
      const was = last.get(p.id);
      const near = Math.hypot(p.x - s.player.x, p.z - s.player.z) < 120;
      if (was && near && !p.inCar && s.mission.hail !== p.id) worst = Math.max(worst, Math.hypot(p.x - was[0], p.z - was[1]));
      last.set(p.id, [p.x, p.z]);
    }
  }
  assert.ok(worst < 1, `somebody jumped ${worst.toFixed(1)} m`);
});
