// The small promises: one key never does two things, a rewritten line never adds a fact, the replay
// picks the right ten seconds, and nobody loses Dez by finishing early.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newBot } from './local-bot.mjs';
import { displayScale, pixelRatio } from '../src/local/view/fit.js';
import { chooseMoments, howLongBefore } from '../src/local/moments.js';
import { createModel, safe } from '../src/local/view/minds-client.js';
import { missions } from '../src/local/missions/index.js';
import { shortName } from '../src/local/util.js';

test('one key never means two things, wherever you stand', () => {
  for (const id of ['opening', 'wrongFare', 'mole', 'passenger', 'fiveStars', 'speedrunner', 'free']) {
    const b = newBot({ start: id });
    b.run(2);
    const look = (where) => {
      const keys = b.sim.actions().map((a) => a.key).filter(Boolean);
      assert.equal(new Set(keys).size, keys.length, `${id}, ${where}: ${keys.join(' ')}`);
    };
    look('at the start');
    b.sim.setPlayer({ speed: 0 });
    if (b.act('exit')) look('beside the cab');
    const { cab } = b.sim.s;
    b.sim.setPlayer({ x: cab.x - Math.sin(cab.yaw) * 2.6, z: cab.z - Math.cos(cab.yaw) * 2.6 });
    look('at the boot');
    for (const c of Object.values(b.sim.s.cars)) {
      b.sim.setPlayer({ x: c.x + Math.cos(c.yaw) * 2, z: c.z - Math.sin(c.yaw) * 2 });
      look(`beside ${c.id}`);
    }
    for (const q of Object.values(b.sim.s.people)) {
      b.sim.setPlayer({ x: q.x + 1, z: q.z });
      look(`beside ${q.name}`);
    }
  }
});

test('every outfit at the boot has its own key', () => {
  const b = newBot({ start: 'free' });
  b.run(1);
  b.sim.setPlayer({ speed: 0 });
  assert.ok(b.act('exit'));
  const { cab } = b.sim.s;
  b.sim.setPlayer({ x: cab.x - Math.sin(cab.yaw) * 2.6, z: cab.z - Math.cos(cab.yaw) * 2.6 });
  const outfits = b.sim.actions().filter((a) => a.id.startsWith('cover:'));
  assert.ok(outfits.length >= 3);
  assert.ok(outfits.every((a) => a.key), JSON.stringify(outfits));
});

test('a rewritten line may not bring in a number or a name', () => {
  const answer = 'He came past at 8:14 in a red car.';
  assert.ok(safe('Red car. About 8:14, that was.', answer));
  assert.equal(safe('Red car. About 9:30, that was.', answer), false);
  assert.equal(safe('Red car. He was with Silvio, about 8:14.', answer), false);
  assert.ok(safe('Red car. He was with Silvio, about 8:14.', answer, ['Silvio was in the car']));
  assert.ok(safe('From the park side, my brother. Red car.', answer), 'ordinary words that are also in names');
  assert.equal(safe('Juno did it.', answer), false, 'even at the start of a sentence');
  assert.equal(safe('Red car. About half past nine.', answer), false, 'even spelled out');
  assert.equal(safe('', answer), false);
  assert.equal(safe('Red. '.repeat(80), answer), false);
});

test('no model, a slow model and a lying model all leave the written line alone', async (t) => {
  const ask = { person: { name: 'Pilar Reyes', job: 'barista', trust: 10 }, resident: null, said: 'Who was that?', answer: 'A man in a red car.', facts: [], history: [] };
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body });

  globalThis.fetch = async () => reply({}, false);
  const none = createModel();
  assert.equal(await none.check(), false);
  assert.equal(await none.rephrase(ask), null);
  assert.equal(none.state.calls, 0, 'and it is not even asked');

  let line = 'Some man. Red car.';
  globalThis.fetch = async (url) => (url === '/health' ? reply({ ready: true, model: 'test' }) : reply({ reply: line }));
  const model = createModel();
  assert.equal(await model.check(), true);
  assert.equal(await model.rephrase(ask), line);
  line = 'Some man. Red car. I think his name was Gerald.';
  assert.equal(await model.rephrase(ask), null);

  globalThis.fetch = async () => { throw new DOMException('too slow', 'TimeoutError'); };
  assert.equal(await model.rephrase(ask), null);
  assert.equal(model.state.failed, 1);
});

test('the replay sets his triumph against what you did before it', () => {
  const clip = (kind, label, t, extra = {}) => ({ kind, label, t, clock: 1200 + t / 60, ...extra });
  const clips = [
    clip('truth', 'You swapped the list', 60, { how: 'Pilar shouted' }),
    clip('rook', 'Pouch acquired', 100),
    clip('rook', 'MISSION COMPLETE', 200),
    clip('truth', 'You waved', 240, { how: 'With your hand' }),
  ];
  const m = chooseMoments(clips);
  assert.equal(m.rook.label, 'MISSION COMPLETE');
  assert.equal(m.truth.label, 'You swapped the list');
  assert.ok(m.apart > 0);
  assert.equal(chooseMoments(clips.filter((c) => c.kind === 'truth')), null, 'half a replay is no replay');
  assert.equal(howLongBefore(0), 'MEANWHILE');
  assert.equal(howLongBefore(0.3), 'MOMENTS EARLIER');
  assert.equal(howLongBefore(1.2), 'ONE MINUTE EARLIER');
  assert.equal(howLongBefore(4.4), 'FOUR MINUTES EARLIER');
  assert.equal(howLongBefore(14), '14 MINUTES EARLIER');
});

test('short names stay names', () => {
  assert.equal(shortName('Pilar Reyes'), 'Pilar');
  assert.equal(shortName('Mrs. Abadi'), 'Mrs. Abadi');
});

const fourOutWithDezInACell = () => {
  const b = newBot({ start: 'fiveStars' });
  b.run(2);
  const m = b.sim.s.mission;
  m.dez = 'held';
  m.dezWhy = 'Denise told them it was a yellow cab';
  b.sim.s.flags.dezArrested = true;
  missions.fiveStars.end(b.sim, 'out');
  return b;
};

test('Five Stars: getting all four out does not decide what happens to Dez', () => {
  const back = fourOutWithDezInACell();
  assert.equal(back.sim.s.mission.stage, 'dez');
  back.go(-146, -250);
  assert.ok(back.until(() => back.can('parade'), 10));
  back.act('parade');
  assert.ok(back.until(() => back.sim.s.mission.stage === 'done', 60));
  assert.equal(back.sim.s.mission.dez, 'cleared');

  const home = fourOutWithDezInACell();
  assert.ok(home.until(() => home.out.some((o) => o.type === 'done' || o.type === 'finished' || o.type === 'end') || home.sim.s.flags.dezGone, 160));
  assert.equal(home.sim.s.flags.dezGone, true);
});

test('the display shrinks for a small or zoomed window and is left alone in a normal one', () => {
  for (const [w, h] of [[1280, 720], [1440, 850], [1920, 1080], [1000, 660]]) assert.equal(displayScale(w, h), 1, `${w}x${h}`);
  const k = displayScale(750, 400);
  assert.ok(k < 1 && 400 / k >= 659 && 750 / k >= 999, 'a 750x400 window still gives the display the room it needs');
  assert.equal(displayScale(265, 287), 0.5, 'it stops shrinking while the words can still be read');
});

test('a zoomed window is drawn sharply and never costs more than the size that was timed', () => {
  assert.equal(pixelRatio(1280, 720, 2, { modest: true }), 1);
  assert.equal(pixelRatio(1920, 1080, 2, { modest: true }), 1);
  assert.equal(pixelRatio(1280, 720, 2), 1.5);
  const r = pixelRatio(750, 400, 3.84, { modest: true });
  assert.ok(r > 1.7 && Math.abs(750 * r * 400 * r - 1280 * 720) < 1);
  assert.equal(pixelRatio(300, 200, 1, { modest: true }), 1, 'no finer than the screen itself');
  assert.ok(pixelRatio(750, 400, 3.84, { modest: true, quality: 4 }) < r, 'and it still drops when the machine is struggling');
});
