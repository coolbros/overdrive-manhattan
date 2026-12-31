import test from 'node:test';
import assert from 'node:assert/strict';
import { begin, lookInMirror, strategies, toBluebird } from './local-strategies.mjs';
import { SPOTS } from '../src/local/missions/wrongfare.js';

const SEEDS = [100, 137, 174, 211, 248, 285];
const played = {};
const play = (name) => {
  if (played[name]) return played[name];
  for (const seed of SEEDS) {
    const b = begin({ seed });
    if (strategies[name](b) && !b.m().lost) return (played[name] = b);
  }
  return (played[name] = null);
};

for (const name of Object.keys(strategies)) {
  test(`Wrong Fare can be won by the "${name}" approach`, () => {
    const b = play(name);
    assert.ok(b, 'no seed won');
    const done = b.out.find((o) => o.type === 'finished').result;
    assert.ok(done.ok);
    assert.ok(done.chain.length >= 3, 'the debrief explains why it worked');
    assert.ok(b.out.some((o) => o.type === 'missionComplete'));
    const receipt = b.out.find((o) => o.type === 'receipt');
    assert.match(receipt.foot, /Driver identified by \w+ witness/);
    // He walked in with a sealed pouch, and the names in it are not real.
    const paper = b.sim.items.contents('pouch')[0] || Object.values(b.sim.s.items).find((i) => i.kind === 'paper' && i.holder === 'vane');
    assert.ok(!paper || paper.id !== 'reallist', `${paper?.id} was delivered`);
  });
}

test('the approaches are different stories', () => {
  const chains = Object.keys(strategies).map((n) => play(n)?.out.find((o) => o.type === 'finished').result.how);
  assert.ok(new Set(chains.filter(Boolean)).size >= 5, chains.join());
});

test('if Rook watches you do it, he checks for it next time', () => {
  let shown = false;
  for (const seed of SEEDS) {
    const b = begin({ seed });
    toBluebird(b);
    lookInMirror(b);
    b.until(() => b.m().typo === 2, 60);
    b.act('exit');
    b.go(SPOTS.table.x + 1.2, SPOTS.table.z - 1);
    b.until(() => b.sim.watchersOf(SPOTS.table.x, SPOTS.table.z).includes('rook'), 20);
    if (!b.act('swap')) continue;
    if (!b.sim.s.people.rook.beliefs.some((x) => x.kind === 'swap' && x.via === 'saw')) continue;
    assert.ok(b.until(() => b.sim.meta.attempt === 2, 260), 'he reloads');
    assert.ok(b.sim.remembers('swap'), 'and remembers why');
    assert.ok(b.m().rookChecks.includes('swap'), 'and looks for it');
    shown = true;
    break;
  }
  assert.ok(shown, 'never caught on any seed');
});

test('a reload resets ordinary people, but not you, Rook or whoever holds the ticket', () => {
  const b = begin({ seed: 100 });
  const { sim } = b;
  toBluebird(b);
  const s = sim.s;
  s.people.pilar.trust = 3;
  s.people.stavros.trust = 3;
  sim.giveTicket('pilar');
  sim.minds.happen({ kind: 'boot', by: 'player', x: s.people.rook?.x ?? 0, z: s.people.rook?.z ?? 0, see: 40, text: '{who} hid in a boot' });
  const saw = Boolean(s.people.rook?.beliefs.some((x) => x.kind === 'boot'));
  sim.reload('test');
  assert.equal(sim.s.people.stavros.trust, 0);
  assert.equal(sim.s.people.pilar.trust, 3);
  assert.equal(sim.s.people.pilar.remembers, 1);
  assert.equal(Boolean(sim.remembers('boot')), saw, 'he only knows what he saw');
  assert.equal(sim.meta.tickets, 0, 'the ticket is spent');
});
