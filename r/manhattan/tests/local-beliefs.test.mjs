import test from 'node:test';
import assert from 'node:assert/strict';
import { newBot } from './local-bot.mjs';
import { RESIDENTS } from '../src/local/residents.js';

// A police car is stolen. Five people end up with five different versions of it.
function stolenPoliceCar(seed = 5) {
  const b = newBot({ seed });
  b.sim.meta.finished = { opening: {}, wrongFare: {}, mole: {}, passenger: {}, fiveStars: {}, speedrunner: {} };
  b.sim.start('free');
  const s = b.sim.s;
  for (const p of Object.values(s.people)) p.out = true;
  s.cars = {};
  const here = { x: -14, z: -97 };
  b.sim.car('cruiser', 'police', { colour: 'white', plate: 'NYPD 1804', ...here, yaw: Math.PI, arrived: true, owner: 'halloran' });
  Object.assign(s.player, { mode: 'foot', x: here.x + 2, z: here.z + 1 });
  s.cab = { x: 200, z: 200, yaw: 0 };
  const face = (x, z) => Math.atan2(here.x - x, here.z - z);
  const put = (id, x, z, yaw, extra = {}) => Object.assign(s.people[id], { out: false, busy: true, x, z, yaw, path: null, transit: null, ...extra });
  put('juno', -20, -92, face(-20, -92));
  put('stavros', 4, -84, face(4, -84) + Math.PI); // facing his onions
  put('denise', -38, -100, face(-38, -100), { recall: 0 }); // never remembers a colour
  put('halloran', 400, 400, 0);
  return { b, s, here };
}

test('five people, five knowledge states', () => {
  const { b, s, here } = stolenPoliceCar();
  assert.ok(b.sim.act('steal:cruiser'));
  assert.equal(s.player.vehicle.kind, 'police');
  const about = (id) => s.people[id].beliefs.filter((x) => x.kind === 'theft' || x.of === 'theft');

  const juno = about('juno')[0];
  assert.equal(juno.via, 'saw');
  assert.equal(juno.who, 'you');
  assert.equal(juno.plate, 'NYPD 1804');

  const shop = about('stavros')[0];
  assert.equal(shop.via, 'heard');
  assert.equal(shop.who, null);
  assert.match(shop.text, /siren/);

  const pedestrian = about('denise')[0];
  assert.equal(pedestrian.via, 'saw');
  assert.equal(pedestrian.heading, 'north');
  assert.notEqual(pedestrian.who, 'you', 'too far away for a face');
  assert.notEqual(pedestrian.colour, 'white');
  assert.ok(pedestrian.mistaken);

  assert.equal(about('halloran').length, 0, 'the owner knows nothing yet');
  b.sim.setPlayer({ x: 300, z: 300 });
  Object.assign(s.people.halloran, { x: here.x + 5, z: here.z + 4 });
  b.run(10);
  const officer = about('halloran')[0];
  assert.equal(officer.via, 'found');
  assert.equal(officer.who, null);
  assert.equal(officer.plate, 'NYPD 1804');

  // The radio gets the pedestrian's version, mistakes included, and passes it on.
  Object.assign(s.people.mira, { out: false });
  b.sim.radio.tip(pedestrian, 'denise');
  assert.ok(b.until(() => about('mira').length, 60));
  assert.equal(about('mira')[0].colour, pedestrian.colour);
  assert.ok(b.heard(new RegExp(`involved a ${pedestrian.colour} police`)));
  assert.ok(s.police.leads.some((l) => l.via === 'radio' && l.colour === pedestrian.colour && l.mistaken));

  // Each of them can say how they know.
  assert.match(b.sim.minds.sayBelief(s.people.juno, juno), /^I saw it myself/);
  assert.match(b.sim.minds.sayBelief(s.people.stavros, shop), /Didn't see a thing/);
  assert.match(b.sim.minds.sayBelief(s.people.halloran, officer), /I didn't see who/);
});

test('a witness who agrees to keep quiet neither reports you nor passes it on', () => {
  const run = (hush) => {
    const { b, s, here } = stolenPoliceCar();
    for (const id of ['juno', 'stavros', 'denise']) s.people[id].out = true;
    Object.assign(s.people.brad, { out: false, busy: true, x: -20, z: -92, yaw: Math.atan2(here.x + 20, here.z + 92), trust: hush ? 2 : 0 });
    b.sim.act('steal:cruiser');
    if (hush) {
      b.sim.exitCar();
      Object.assign(s.player, { x: -19, z: -92 });
      assert.ok(b.sim.act('talk:brad'));
      b.sim.talk.say('Keep this between us.');
      b.sim.talk.end();
    }
    b.run(40);
    return { leads: s.police.leads.length, told: Object.values(s.people).filter((p) => p.id !== 'brad' && p.beliefs.some((x) => x.kind === 'theft')).length };
  };
  assert.deepEqual(run(true), { leads: 0, told: 0 });
  assert.ok(run(false).leads > 0);
});

test('nobody ever knows something without a route for it to have reached them', () => {
  const b = newBot({ start: 'wrongFare', seed: 21 });
  const events = new Map();
  const happen = b.sim.minds.happen;
  b.sim.minds.happen = (e) => { const out = happen(e); events.set(out.id, out); return out; };
  b.until(() => b.sim.meta.attempt > 1, 260);
  const s = b.sim.s;
  for (const p of Object.values(s.people)) {
    for (const belief of p.beliefs) {
      assert.ok(['saw', 'heard', 'found', 'told', 'radio', 'inferred'].includes(belief.via), `${p.id} ${belief.via}`);
      if (belief.via === 'told' && belief.from) assert.ok(s.people[belief.from] || belief.from === 'player', `${p.id} was told by nobody`);
      const e = events.get(belief.eventId);
      if (belief.via === 'saw' && e && !belief.carried) assert.ok(e.seenBy.includes(p.id), `${p.id} saw ${e.kind} without a view of it`);
    }
  }
});

test('residents only refer to people who exist', () => {
  const ids = new Set(RESIDENTS.map((r) => r.id));
  assert.ok(RESIDENTS.length >= 50);
  for (const r of RESIDENTS) {
    for (const c of r.contacts || []) assert.ok(ids.has(c), `${r.id} → ${c}`);
    for (const k of Object.values(r.kin || {})) assert.ok(ids.has(k), `${r.id} kin ${k}`);
    assert.ok(r.secret, `${r.id} has no secret`);
    assert.ok(r.routine?.length || r.base || r.out, `${r.id} is never anywhere`);
  }
});
