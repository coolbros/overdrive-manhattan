// Story vehicles: Rook's car, cruisers, the M7, tails and parked cars. Kinematic path followers that
// brake for each other, get stuck behind things you leave in the road, and can be shoved.

import { angleDiff, clamp, distXZ } from './util.js';

export const CAR_SIZES = {
  taxi: { len: 4.7, width: 2.0, height: 1.6 },
  taxivan: { len: 4.85, width: 2.1, height: 2.0 },
  sedan: { len: 4.9, width: 2.0, height: 1.45 },
  suv: { len: 4.6, width: 2.0, height: 1.75 },
  police: { len: 4.9, width: 2.05, height: 1.7 },
  delivery: { len: 5.4, width: 2.2, height: 2.6 },
  bus: { len: 10.5, width: 2.7, height: 3.1 },
  sports: { len: 4.4, width: 1.95, height: 1.2 },
  bike: { len: 1.7, width: 0.6, height: 1.2 },
  garbage: { len: 7.5, width: 2.5, height: 3.2 },
};

export function makeCar(id, kind, data = {}) {
  return { id, kind, colour: 'grey', plate: null, x: 0, z: 0, yaw: 0, speed: 0, max: 12, accel: 7, path: null, pi: 0, offset: 0, stuck: 0, shovedAt: -99, dead: 0, ...CAR_SIZES[kind], ...data };
}

export function setPath(car, pts, { max = null, offset = null } = {}) {
  car.path = pts;
  car.pi = 1;
  car.arrived = pts.length < 2;
  car.legT = 0;
  if (max !== null) car.max = max;
  if (offset !== null) car.offset = offset;
}

// Point on the path pushed to the right-hand side of travel.
function waypoint(car) {
  const p = car.path[car.pi];
  if (!car.offset || car.pi === 0) return p;
  const q = car.path[car.pi - 1];
  const len = distXZ(p[0], p[1], q[0], q[1]) || 1;
  return [p[0] - ((p[1] - q[1]) / len) * car.offset, p[1] + ((p[0] - q[0]) / len) * car.offset];
}

export function stepCar(car, dt, obstacles, { reckless = false, resolve = null } = {}) {
  if (car.dead > 0) {
    car.dead -= dt;
    car.speed *= Math.exp(-3 * dt);
    return;
  }
  if (!car.path || car.arrived) {
    car.speed *= Math.exp(-4 * dt);
    if (car.speed < 0.1) car.speed = 0;
    return;
  }
  let [tx, tz] = waypoint(car);
  let d = distXZ(car.x, car.z, tx, tz);
  const reach = Math.max(2.2, car.speed * 0.32);
  while (d < reach) {
    if (car.pi >= car.path.length - 1) {
      if (d < 2.4 || car.speed < 0.6) {
        car.arrived = true;
        return;
      }
      break;
    }
    car.pi++;
    car.legT = 0;
    [tx, tz] = waypoint(car);
    d = distXZ(car.x, car.z, tx, tz);
  }
  const want = Math.atan2(tx - car.x, tz - car.z);
  const turn = angleDiff(car.yaw, want);
  let target = car.max;
  // Slow for the corner after this point.
  const next = car.path[car.pi + 1];
  if (next) {
    const bend = Math.abs(angleDiff(want, Math.atan2(next[0] - tx, next[1] - tz)));
    const cornerSpeed = Math.max(5, car.max * (1 - bend * 0.45));
    if (d < 24) target = Math.min(target, cornerSpeed + d * 0.35);
  } else target = Math.min(target, Math.sqrt(2 * 6 * Math.max(0, d - 1)) + 1);
  if (Math.abs(turn) > 0.7) target = Math.min(target, 6);

  let blocker = null;
  let ahead = Infinity;
  const fx = Math.sin(car.yaw);
  const fz = Math.cos(car.yaw);
  for (const o of obstacles) {
    if (o === car || o.id === car.id || o.ghost) continue;
    if (reckless && o.id === 'cab' && Math.abs(o.speed) > 1.5) continue; // he expects moving traffic to get out of the way
    const dx = o.x - car.x;
    const dz = o.z - car.z;
    const fwd = dx * fx + dz * fz;
    if (fwd <= 0 || fwd > 26) continue;
    const lat = Math.abs(-dx * fz + dz * fx);
    const c = Math.abs(Math.cos(angleDiff(car.yaw, o.yaw || 0)));
    const half = (o.width / 2) * c + (o.len / 2) * (1 - c);
    if (lat > half + car.width / 2 + 0.15) continue;
    const gap = fwd - car.len / 2 - ((o.len / 2) * c + (o.width / 2) * (1 - c));
    if (gap < ahead) {
      ahead = gap;
      blocker = o;
    }
  }
  if (blocker) {
    const brakeTo = reckless ? Math.max(0, ahead - 0.6) * 1.6 : Math.max(0, ahead - 2) * 0.9;
    target = Math.min(target, brakeTo + Math.max(0, (blocker.speed || 0) * Math.cos(angleDiff(car.yaw, blocker.yaw || 0))) * 0.9);
  }
  car.blockedBy = blocker && ahead < 5 ? blocker.id : null;
  const rate = target < car.speed ? 16 : car.accel;
  car.speed = clamp(target, car.speed - rate * dt, car.speed + rate * dt);
  car.stuck = car.speed < 0.9 && car.max > 1 ? car.stuck + dt : 0;
  // Moving without getting anywhere counts as stuck as well.
  car.legT = (car.legT || 0) + dt;
  if (car.legT > 6 && d < 12) {
    if (car.pi < car.path.length - 1) car.pi++;
    else car.arrived = true;
    car.legT = 0;
  } else if (car.legT > 26) {
    car.stuck = 9;
    car.legT = 0;
  }

  const maxTurn = (car.kind === 'bus' ? 1.1 : 2.6) * clamp(car.speed / 5, 0.12, 1) * dt;
  car.yaw += clamp(turn, -maxTurn, maxTurn);
  car.x += Math.sin(car.yaw) * car.speed * dt;
  car.z += Math.cos(car.yaw) * car.speed * dt;
  if (resolve) {
    const r = resolve(car.x, car.z, Math.min(1.5, car.width * 0.7));
    if (r.hit) {
      car.x = r.x;
      car.z = r.z;
      car.speed *= 0.97;
    }
  }
}

// Push two vehicles apart along the line between them. Each is two circles, front and back.
export function overlap(a, b) {
  const ra = a.width * 0.55;
  const rb = b.width * 0.55;
  const la = Math.max(0, a.len / 2 - ra);
  const lb = Math.max(0, b.len / 2 - rb);
  if (distXZ(a.x, a.z, b.x, b.z) > a.len / 2 + b.len / 2 + 1) return null;
  let best = null;
  const spots = (l) => (l > 2.6 ? [-1, 0, 1] : [-1, 1]);
  for (const i of spots(la)) {
    for (const j of spots(lb)) {
      const ax = a.x + Math.sin(a.yaw) * la * i;
      const az = a.z + Math.cos(a.yaw) * la * i;
      const bx = b.x + Math.sin(b.yaw) * lb * j;
      const bz = b.z + Math.cos(b.yaw) * lb * j;
      const d = distXZ(ax, az, bx, bz);
      const depth = ra + rb - d;
      if (depth > 0 && (!best || depth > best.depth)) best = { depth, nx: (ax - bx) / (d || 1), nz: (az - bz) / (d || 1) };
    }
  }
  return best;
}
