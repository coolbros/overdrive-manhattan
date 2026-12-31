// The existing vehicle system with a city's manners: ambient cars carry on round corners instead of
// vanishing at them, wait at red lights, and get out of the way of the story, or do not manage to.

import { respray } from './paint.js';
import { VehicleSystem } from '../../vehicles.js';
import { VEHICLE_CATALOG } from '../../config.js';
import { angleDiff } from '../util.js';

const AVENUE_YAW = -0.549; // the grid is tilted, like the real one
const DRIVABLE = [
  { id: 'sedan', name: 'SEDAN', file: './assets/vehicles/pf_boxy-sedan-70s-7d55f7.glb', targetLen: 4.88, maxSpeed: 46, accel: 22, grip: 6.4, fallbackColor: 0x6d7890 },
  { id: 'delivery', name: 'DELIVERY VAN', file: './assets/vehicles/pf_delivery-van-84f155.glb', targetLen: 5.4, maxSpeed: 38, accel: 17, grip: 5.6, fallbackColor: 0xe6e8ec },
];
const SAME = { sports: 'ferrari', suv: 'sedan' };
const COLOURS = { grey: 0x9aa6b5, black: 0x2b2f3a, green: 0x5f9a78, red: 0xe0524a, blue: 0x5a7fd0, white: 0xffffff };

export const axisOf = (yaw) => (Math.abs(Math.cos(yaw - AVENUE_YAW)) > 0.707 ? 'avenue' : 'street');

export class LocalVehicles extends VehicleSystem {
  _buildVehicleInstance(template, options = {}) {
    const rig = super._buildVehicleInstance(template, options);
    respray(rig, { taxi: Boolean(options.isTaxi), url: options.sourceUrl || '' });
    return rig;
  }
  constructor(scene, loader, world, streets) {
    for (const v of DRIVABLE) if (!VEHICLE_CATALOG.some((x) => x.id === v.id)) VEHICLE_CATALOG.push(v);
    super(scene, loader, world);
    this.streets = streets;
    this.story = []; // story cars this frame, for ambient traffic to brake behind
    this.clock = 0;
    this.onShunt = null;
    this._proxies = [];
    this._ends = new Map();
  }

  setPlayerKind(kind, x, z, yaw, colour = null) {
    const id = SAME[kind] || kind;
    const i = Math.max(0, VEHICLE_CATALOG.findIndex((v) => v.id === id));
    this.spawnPlayerCar(i, x, z, yaw);
    // The original city is a racetrack. This one has people crossing the road in it.
    const spec = this.player.spec;
    this.player.spec = { ...spec, maxSpeed: spec.maxSpeed * 0.6, accel: spec.accel * 0.6 };
    if (kind === 'sedan' && COLOURS[colour]) {
      this.player.mesh.traverse((o) => {
        if (o.isMesh && o.material?.color && !o.material.transparent && o.material.map) {
          o.material = o.material.clone();
          o.material.color.setHex(COLOURS[colour]);
        }
      });
    }
  }

  _indexTrafficLanes() {
    super._indexTrafficLanes();
    this._ends.clear();
    for (const lane of this.trafficLanes) {
      for (const end of [0, 1]) {
        const [x, z] = end ? lane.pts[lane.pts.length - 1] : lane.pts[0];
        const key = `${Math.floor(x / 24)},${Math.floor(z / 24)}`;
        if (!this._ends.has(key)) this._ends.set(key, []);
        this._ends.get(key).push({ lane, end, x, z });
      }
    }
  }

  _endsNear(x, z, r) {
    const out = [];
    const cx = Math.floor(x / 24);
    const cz = Math.floor(z / 24);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of this._ends.get(`${cx + i},${cz + j}`) || []) if (Math.hypot(e.x - x, e.z - z) < r) out.push(e);
    return out;
  }

  // The junction at the far end of a lane, if it is big enough to have lights.
  _signalFor(lane, dir) {
    const key = dir > 0 ? 'signalB' : 'signalA';
    if (lane[key] !== undefined) return lane[key];
    const [x, z] = dir > 0 ? lane.pts[lane.pts.length - 1] : lane.pts[0];
    let best = null;
    let bestD = 9;
    for (const n of this.streets.nodes) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestD) [bestD, best] = [d, n];
    }
    return (lane[key] = best && new Set([...best.out, ...best.in]).size >= 4 ? best.id : null);
  }

  _assignNearbyLane(car, refX, refZ, minDist, maxDist, anywhere = false) {
    const ended = car.active && car.lane && (car.dist > car.lane.totalLen || car.dist < 0);
    if (!anywhere && ended && this._turnInto(car)) return;
    super._assignNearbyLane(car, refX, refZ, minDist, maxDist, anywhere);
  }

  _turnInto(car) {
    const { lane } = car;
    const [x, z] = car.dist < 0 ? lane.pts[0] : lane.pts[lane.pts.length - 1];
    const options = [];
    for (const e of this._endsNear(x, z, 10)) {
      if (e.lane === lane) continue;
      const dir = e.end ? -1 : 1;
      if ((dir > 0 && e.lane.dir === 'TF') || (dir < 0 && e.lane.dir === 'FT')) continue;
      const p = e.lane.pts;
      const [ax, az, bx, bz] = dir > 0 ? [...p[0], ...p[1]] : [...p[p.length - 1], ...p[p.length - 2]];
      const turn = Math.abs(angleDiff(car.yaw, Math.atan2(bx - ax, bz - az)));
      if (turn < 2) options.push({ lane: e.lane, dir, turn });
    }
    if (!options.length) return false;
    options.sort((a, b) => a.turn - b.turn);
    const next = Math.random() < 0.7 ? options[0] : options[Math.floor(Math.random() * options.length)];
    const oneWay = next.lane.dir === 'FT' || next.lane.dir === 'TF';
    car.lane = next.lane;
    car.dir = next.dir;
    car.dist = next.dir > 0 ? 0.01 : next.lane.totalLen - 0.01;
    car.laneOffset = oneWay ? (Math.random() - 0.5) * Math.min(3.4, next.lane.w * 0.34) : Math.max(1.85, Math.min(3.6, next.lane.w * 0.23));
    const pose = this._sampleLane(car.lane, car.dist, car.dir, car.laneOffset);
    car.bumpOx = car.x - pose.x;
    car.bumpOz = car.z - pose.z;
    return true;
  }

  _rebuildTrafficGrid() {
    super._rebuildTrafficGrid();
    for (let i = 0; i < this.story.length; i++) {
      const s = this.story[i];
      const p = (this._proxies[i] ||= { active: true, dims: { halfL: 0, halfW: 0 } });
      p.x = s.x;
      p.z = s.z;
      p.speed = s.speed;
      p.dims.halfL = s.len / 2;
      p.dims.halfW = s.width / 2;
      const key = (Math.floor(s.x / 20) + 32768) * 65536 + (Math.floor(s.z / 20) + 32768);
      const bucket = this._trafficGrid.get(key);
      if (bucket) bucket.push(p);
    }
  }

  _updateTraffic(dt, elapsed, refX, refZ) {
    for (const car of this.traffic) {
      car.cruise ||= car.cruiseSpeed;
      car.cruiseSpeed = car.cruise;
      if (!car.lane) continue;
      const left = car.dir > 0 ? car.lane.totalLen - car.dist : car.dist;
      if (left < 24 && left > 7) {
        const node = this._signalFor(car.lane, car.dir);
        if (node !== null && this.streets.signalAt(node, this.clock) !== axisOf(car.yaw)) car.cruiseSpeed = Math.max(0, car.cruise * ((left - 10) / 14));
      }
    }
    super._updateTraffic(dt, elapsed, refX, refZ);
    for (const car of this.traffic) {
      if (!car.active) continue;
      // Nobody waits for ever behind something that is never going to move.
      car.still = car.speed < 0.4 ? (car.still || 0) + dt : 0;
      if (car.still > 32 && Math.hypot(car.x - refX, car.z - refZ) > 45) {
        car.still = 0;
        super._assignNearbyLane(car, refX, refZ, 160, 650, true);
        continue;
      }
      for (const s of this.story) {
        if (s.speed < 5) continue;
        const dx = car.x - s.x;
        const dz = car.z - s.z;
        const reach = car.dims.halfW + s.width / 2 + 1.1;
        const d = Math.hypot(dx, dz);
        if (d > reach || d < 0.01) continue;
        const push = Math.min(11, s.speed * 0.7);
        car.bumpVx += (dx / d) * push + Math.sin(s.yaw) * push * 0.4;
        car.bumpVz += (dz / d) * push + Math.cos(s.yaw) * push * 0.4;
        car.speed *= 0.4;
        car.yaw += (Math.random() - 0.5) * 0.9;
        if (elapsed - (car.shuntAt || -9) > 1.2) {
          car.shuntAt = elapsed;
          this.onShunt?.(car, s);
        }
      }
    }
  }

  // A stationary ambient car close enough to get into.
  nearestParked(x, z, r) {
    let best = null;
    let bestD = r;
    for (const c of this.traffic) {
      const d = Math.hypot(c.x - x, c.z - z) - c.dims.halfL * 0.6;
      if (c.active && c.speed < 2.5 && d < bestD) [bestD, best] = [d, c];
    }
    return best;
  }
  remove(car) {
    super._assignNearbyLane(car, car.x, car.z, 220, 650, true);
  }
}
