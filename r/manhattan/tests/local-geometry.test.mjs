import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCity } from './local-helpers.mjs';

const city = loadCity();

test('the busker sees the bank frontage but not the start of the walk to it', () => {
  const busker = { x: 37.42, z: -116.4 };
  assert.equal(city.vision.wallBetween(busker.x, busker.z, -17, -104), true);
  assert.equal(city.vision.wallBetween(busker.x, busker.z, 9, -80), false);
});

test('a passing bus hides the bank frontage from the busker', () => {
  const busker = { x: 37.42, z: -116.4, yaw: Math.atan2(14 - 37.42, -75 + 116.4) };
  const bank = { x: 14, z: -75 };
  const bus = { id: 'bus', x: 26, z: -96, yaw: 1.07, len: 10.5, width: 2.6, height: 3.1 };
  assert.equal(city.vision.canSee(busker, bank, { range: 60, vehicles: [] }), true);
  assert.equal(city.vision.canSee(busker, bank, { range: 60, vehicles: [bus] }), false);
});

test('Rook can drive from the bank to One Astor and pedestrians can walk from Bluebird to the bank', () => {
  const drive = city.streets.route({ x: 30, z: -66 }, { x: -92, z: 46 }, { wrongWay: 1.3 });
  assert.ok(drive && drive.length > 150 && drive.length < 700, `route length ${drive?.length}`);
  const walk = city.nav.path({ x: -46.42, z: -105.9 }, { x: 14, z: -75 });
  assert.ok(walk, 'no path');
  let len = 0;
  for (let i = 1; i < walk.length; i++) len += Math.hypot(walk[i][0] - walk[i - 1][0], walk[i][1] - walk[i - 1][1]);
  assert.ok(len > 65 && len < 90, `walk length ${len}`);
});

test('avoiding a blocked street changes the route', () => {
  const from = { x: 74, z: -134 };
  const to = { x: -43, z: 73 };
  const first = city.streets.route(from, to);
  const avoid = new Map([[first.edges[1], 4000]]);
  const second = city.streets.route(from, to, { avoid });
  assert.notDeepEqual(second.edges, first.edges);
  assert.ok(!second.edges.includes(first.edges[1]));
});
