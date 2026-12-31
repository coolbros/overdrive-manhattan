// Pedestrian routes. A* over 2 m cells whose walkability is checked against the building
// colliders the first time anyone needs them. Roads cost more than pavement.

import { distXZ } from './util.js';

const CELL = 2;
const RADIUS = 0.55;

export function createNav(resolveCircle, streets) {
  const walk = new Map();
  const key = (cx, cz) => (cx + 4096) * 8192 + (cz + 4096);

  function walkCost(cx, cz) {
    const k = key(cx, cz);
    let c = walk.get(k);
    if (c === undefined) {
      const x = cx * CELL;
      const z = cz * CELL;
      if (resolveCircle(x, z, RADIUS).hit) c = 0;
      else {
        const e = streets.nearestEdge(x, z);
        c = e && e.d < e.edge.w * 0.42 ? 1.7 : 1;
      }
      walk.set(k, c);
    }
    return c;
  }

  function nearestOpen(x, z) {
    const cx = Math.round(x / CELL);
    const cz = Math.round(z / CELL);
    for (let r = 0; r <= 8; r++) {
      let best = null;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r || !walkCost(cx + dx, cz + dz)) continue;
          const d = distXZ((cx + dx) * CELL, (cz + dz) * CELL, x, z);
          if (!best || d < best.d) best = { cx: cx + dx, cz: cz + dz, d };
        }
      }
      if (best) return best;
    }
    return null;
  }

  function clear(ax, az, bx, bz) {
    const n = Math.ceil(distXZ(ax, az, bx, bz) / 0.9);
    for (let i = 1; i < n; i++) {
      if (resolveCircle(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, RADIUS * 0.9).hit) return false;
    }
    return true;
  }

  function path(from, to, maxNodes = 26000) {
    const a = nearestOpen(from.x, from.z);
    const b = nearestOpen(to.x, to.z);
    if (!a || !b) return null;
    if (clear(from.x, from.z, to.x, to.z) && distXZ(from.x, from.z, to.x, to.z) < 24) return [[from.x, from.z], [to.x, to.z]];
    const g = new Map([[key(a.cx, a.cz), 0]]);
    const came = new Map();
    const h = (cx, cz) => {
      const dx = Math.abs(cx - b.cx);
      const dz = Math.abs(cz - b.cz);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    const heap = [[h(a.cx, a.cz), a.cx, a.cz]];
    const swap = (i, j) => { [heap[i], heap[j]] = [heap[j], heap[i]]; };
    let seen = 0;
    while (heap.length && seen++ < maxNodes) {
      const [, cx, cz] = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const l = i * 2 + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1;
          if (m === i) break;
          swap(m, i);
          i = m;
        }
      }
      if (cx === b.cx && cz === b.cz) return smooth(rebuild(came, a, b), from, to);
      const base = g.get(key(cx, cz));
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (!dx && !dz) continue;
          const c = walkCost(cx + dx, cz + dz);
          if (!c || (dx && dz && (!walkCost(cx + dx, cz) || !walkCost(cx, cz + dz)))) continue;
          const cost = base + c * (dx && dz ? 1.414 : 1);
          const k = key(cx + dx, cz + dz);
          if (cost >= (g.get(k) ?? Infinity)) continue;
          g.set(k, cost);
          came.set(k, [cx, cz]);
          heap.push([cost + h(cx + dx, cz + dz), cx + dx, cz + dz]);
          for (let i = heap.length - 1; i > 0;) {
            const p = (i - 1) >> 1;
            if (heap[p][0] <= heap[i][0]) break;
            swap(p, i);
            i = p;
          }
        }
      }
    }
    return null;
  }

  function rebuild(came, a, b) {
    const out = [];
    let cur = [b.cx, b.cz];
    while (cur) {
      out.push([cur[0] * CELL, cur[1] * CELL]);
      if (cur[0] === a.cx && cur[1] === a.cz) break;
      cur = came.get(key(cur[0], cur[1]));
    }
    return out.reverse();
  }

  function smooth(pts, from, to) {
    const full = [[from.x, from.z], ...pts.slice(1, -1), [to.x, to.z]];
    const out = [full[0]];
    let i = 0;
    while (i < full.length - 1) {
      let j = Math.min(full.length - 1, i + 14);
      while (j > i + 1 && !clear(...full[i], ...full[j])) j--;
      out.push(full[j]);
      i = j;
    }
    return out;
  }

  return { path, nearestOpen, isOpen: (x, z) => walkCost(Math.round(x / CELL), Math.round(z / CELL)) > 0 };
}
