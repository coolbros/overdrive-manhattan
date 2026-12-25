import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The browser finds three.js through the import map in index.html
const three = new URL('../vendor/three/build/three.module.js', import.meta.url).href;
registerHooks({ resolve: (name, ctx, next) => (name === 'three' ? { url: three, shortCircuit: true } : next(name, ctx)) });
const { GameplaySystem } = await import('../src/gameplay.js');

function playerNextTo(...venues) {
  const game = Object.create(GameplaySystem.prototype);
  game.world = { venues };
  game.stats = { cash: 1000, food: 8, maxFood: 12, energy: 90, maxEnergy: 100, health: 10, maxHealth: 10, xp: 0, level: 1, nextLevelXp: 100 };
  game._subwayCursor = 0;
  game._venueReadyAt = new Map();
  game._elapsed = 0;
  game._postWorldAction = () => {};
  return game;
}

test('a bank pays once a minute, however often B is pressed', async () => {
  const game = playerNextTo({ id: 'bank', name: 'Bank', type: 'bank', x: 0, z: 0 });
  for (let i = 0; i < 50; i++) await game.interactWithVenue(0, 0);
  assert.equal(game.stats.cash, 1085);
  assert.equal(game.stats.xp, 30);

  const early = await game.interactWithVenue(0, 0);
  assert.equal(early.ok, false);
  assert.match(early.toast, /60s/);

  game._elapsed = 60;
  await game.interactWithVenue(0, 0);
  assert.equal(game.stats.cash, 1170);
});

test('each venue has its own wait', async () => {
  const game = playerNextTo(
    { id: 'bank', name: 'Bank', type: 'bank', x: 0, z: 0 },
    { id: 'office', name: 'Office', type: 'office', x: 100, z: 0 },
  );
  await game.interactWithVenue(0, 0);
  await game.interactWithVenue(100, 0);
  assert.equal(game.stats.cash, 1150);
});

test('shops and the subway can be used back to back', async () => {
  const game = playerNextTo(
    { id: 'cafe', name: 'Cafe', type: 'cafe', x: 0, z: 0 },
    { id: 'subway', name: 'Subway', type: 'subway', x: 100, z: 0 },
  );
  assert.equal((await game.interactWithVenue(0, 0)).ok, true);
  assert.equal((await game.interactWithVenue(0, 0)).ok, true);
  assert.equal(game.stats.cash, 984);
  assert.ok((await game.interactWithVenue(100, 0)).subwayHub);
  assert.ok((await game.interactWithVenue(100, 0)).subwayHub);
});
