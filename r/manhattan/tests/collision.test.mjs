import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createColliderResolver, squareCollider } from '../src/collision.js';
import { LANDMARKS, latLonToWorld } from '../src/config.js';

const readData = (name) => JSON.parse(fs.readFileSync(new URL(`../assets/data/${name}`, import.meta.url), 'utf8'));
const CAR_RADIUS = 1.45;

// A 20 m square turned 45 degrees: its bounding box reaches 14.1 m, its wall only 10 m
const tilted = createColliderResolver({ cellSize: 200, cells: { '0_0': [squareCollider(50, 50, 10, Math.PI / 4)] } });

test('the empty corner of a rotated building does not block', () => {
  assert.equal(tilted(61, 61, CAR_RADIUS).hit, false);
});

test('a circle touching a rotated wall is pushed straight out of it', () => {
  const start = 50 + 10.5 / Math.SQRT2;
  const res = tilted(start, start, CAR_RADIUS);
  assert.equal(res.hit, true);
  assert.ok(Math.abs(Math.hypot(res.x - 50, res.z - 50) - 11.45) < 1e-6);
  assert.ok(Math.abs(res.x - res.z) < 1e-6);
});

test('a circle inside a building, or exactly on its wall, ends up outside', () => {
  const wall = 50 + 10 / Math.SQRT2;
  for (const [x, z] of [[50, 50], [53, 52], [wall, wall]]) {
    const res = tilted(x, z, CAR_RADIUS);
    assert.equal(res.hit, true);
    assert.equal(tilted(res.x, res.z, CAR_RADIUS - 0.01).hit, false);
  }
});

test('bad input never returns NaN', () => {
  assert.deepEqual(tilted(NaN, 5, 1), { x: 0, z: 0, hit: false });
});

test('Manhattan streets are open to cars', () => {
  const resolve = createColliderResolver(readData('colliders.json'));
  let total = 0;
  let blocked = 0;
  for (const lane of readData('traffic_lanes.json')) {
    for (let i = 1; i < lane.pts.length; i++) {
      const [ax, az] = lane.pts[i - 1];
      const [bx, bz] = lane.pts[i];
      const steps = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 4));
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        total++;
        if (resolve(ax + (bx - ax) * t, az + (bz - az) * t, CAR_RADIUS).hit) blocked++;
      }
    }
  }
  // Bounding boxes blocked 29%. What remains is real buildings built over a road.
  assert.ok(blocked / total < 0.01, `${((100 * blocked) / total).toFixed(2)}% of the road centre line is blocked`);
});

test('every fast-travel stop is clear of walls and landmark towers', () => {
  const resolve = createColliderResolver(readData('colliders.json'));
  const towers = JSON.parse(
    fs.readFileSync(new URL('../assets/city/landmarks/nyc_landmarks_manifest.json', import.meta.url), 'utf8'),
  );
  const empire = towers.find((t) => t.slug === 'empire-state-building').meta;
  const tower = latLonToWorld(empire.lat, empire.lng);
  for (const stop of Object.values(LANDMARKS)) {
    const p = latLonToWorld(stop.lat, stop.lon);
    assert.equal(resolve(p.x, p.z, 2.6).hit, false, `${stop.name} is inside a building`);
    // The Empire State Building is about 129 m long, so its centre must be at least 80 m away
    assert.ok(Math.hypot(p.x - tower.x, p.z - tower.z) > 80, `${stop.name} is inside the Empire State Building`);
  }
});
