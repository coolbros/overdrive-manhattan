import fs from 'node:fs';
import { createColliderResolver, squareCollider } from '../src/collision.js';
import { createStreets } from '../src/local/streets.js';
import { createNav } from '../src/local/nav.js';
import { createVision } from '../src/local/vision.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../assets/data/${name}`, import.meta.url), 'utf8'));
let cached = null;

// The same city data the browser loads, including the bank building placed by world.js.
export function loadCity() {
  if (cached) return cached;
  const colliders = read('colliders.json');
  const size = Number(colliders.cellSize) || 200;
  const key = `${Math.floor(20 / size)}_${Math.floor(-72 / size)}`;
  (colliders.cells[key] ||= []).push(squareCollider(20, -72, 5.8, 1.02));
  const resolveCircle = createColliderResolver(colliders);
  const streets = createStreets(read('traffic_lanes.json'), resolveCircle);
  cached = { resolveCircle, streets, nav: createNav(resolveCircle, streets), vision: createVision(colliders) };
  return cached;
}
