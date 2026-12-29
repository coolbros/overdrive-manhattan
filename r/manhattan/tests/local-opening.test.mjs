import test from 'node:test';
import assert from 'node:assert/strict';
import { newBot } from './local-bot.mjs';

const captions = (b, attempt) => b.out.filter((o) => o.type === 'caption' && o.attempt === attempt).map((o) => o.text);

test('the first evening ends in a bus, and the second one repeats until you lock the doors', () => {
  const b = newBot({ start: 'opening' });
  assert.equal(b.can('lockdoors'), undefined, 'nothing to do the first time');
  assert.ok(b.until(() => b.sim.meta.attempt === 2, 60));
  assert.equal(b.sim.s.player.mode, 'cab');
  assert.equal(b.sim.s.people.juno.out, false, 'ordinary people are back where they were');

  b.run(12);
  const again = captions(b, 2).filter((t) => captions(b, 1).includes(t));
  assert.ok(again.some((t) => /Broadway is a car park/.test(t)), 'same dispatcher');
  assert.ok(again.some((t) => /Eyes, cabbie/.test(t)), 'same cyclist');

  assert.equal(b.can('lockdoors').label, 'Lock doors.');
  assert.ok(b.act('lockdoors'));
  assert.ok(b.until(() => b.sim.s.mission.stage === 'asked', 60));
  const order = [/pulls the handle/, /tries again/, /looks directly at you/, /steals the cab behind you/, /confirm you just did that on purpose/].map((re) => captions(b, 2).findIndex((t) => re.test(t)));
  assert.deepEqual([...order].sort((x, y) => x - y), order);
  assert.ok(order[0] >= 0);
  assert.equal(b.sim.s.people.dez.inCar, null, 'Desmond is the one standing in the road now');

  b.act('quiet');
  assert.ok(b.until(() => b.sim.s.mission.id === 'wrongFare', 40));
  assert.ok(b.sim.remembers('locked'), 'Rook remembers a door that did not open');
});

test('leaving the doors unlocked repeats the evening', () => {
  const b = newBot({ start: 'opening' });
  b.until(() => b.sim.meta.attempt === 2, 60);
  assert.ok(b.until(() => b.sim.meta.attempt === 3, 60));
});

test('the same seed plays the same evening', () => {
  const run = () => {
    const b = newBot({ start: 'opening', seed: 11 });
    b.run(20);
    return JSON.stringify(b.sim.s);
  };
  assert.equal(run(), run());
});
