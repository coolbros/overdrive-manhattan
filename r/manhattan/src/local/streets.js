// Directed street graph built from the existing traffic_lanes.json.
// Intersections are nodes and each block is an edge. Rook, the police, buses and tails all drive on it.

import { distXZ } from './util.js';

const MERGE = 7; // endpoints this close are the same intersection
const PLAZA_LINK = 32; // bridges the pedestrianised gap in Broadway at 46th

export function createStreets(lanes, resolveCircle = null) {
  const nodes = [];
  const edges = [];
  const cells = new Map();
  const cellKey = (x, z) => `${Math.floor(x / 60)},${Math.floor(z / 60)}`;

  function nodeAt(x, z) {
    const cx = Math.floor(x / 60);
    const cz = Math.floor(z / 60);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const id of cells.get(`${cx + dx},${cz + dz}`) || []) {
          if (distXZ(nodes[id].x, nodes[id].z, x, z) < MERGE) return id;
        }
      }
    }
    const id = nodes.length;
    nodes.push({ id, x, z, out: [], in: [] });
    const key = cellKey(x, z);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(id);
    return id;
  }

  function addEdge(pts, name, w, oneWay) {
    const a = nodeAt(...pts[0]);
    const b = nodeAt(...pts[pts.length - 1]);
    if (a === b) return;
    let len = 0;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      len += distXZ(...pts[i - 1], ...pts[i]);
      cum.push(len);
    }
    const id = edges.length;
    edges.push({ id, a, b, pts, cum, len, name, w, oneWay });
    nodes[a].out.push(id);
    nodes[b].in.push(id);
  }

  for (const lane of lanes) {
    if (!lane?.pts || lane.pts.length < 2) continue;
    const pts = lane.dir === 'TF' ? [...lane.pts].reverse() : lane.pts;
    addEdge(pts, lane.name ? streetName(lane.name) : 'the street', lane.w || 10, lane.dir !== 'TW');
  }
  const passable = (pts, r = 1.35) => {
    if (!resolveCircle) return true;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const n = Math.max(1, Math.ceil(distXZ(ax, az, bx, bz) / 1.5));
      for (let k = 0; k <= n; k++) if (resolveCircle(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, r).hit) return false;
    }
    return true;
  };
  // The straight line across a plaza can run through a building, so bend it round one or two corners.
  function aroundCorner(a, b) {
    if (passable([a, b])) return [a, b];
    const spots = [];
    for (let dx = -24; dx <= 24; dx += 4) for (let dz = -24; dz <= 24; dz += 4) spots.push([(a[0] + b[0]) / 2 + dx, (a[1] + b[1]) / 2 + dz]);
    let best = [a, b];
    let bestLen = Infinity;
    const length = (pts) => pts.reduce((sum, p, i) => (i ? sum + distXZ(...pts[i - 1], ...p) : 0), 0);
    const fromA = spots.filter((p) => passable([a, p]));
    const toB = spots.filter((p) => passable([p, b]));
    for (const p of fromA) {
      for (const q of toB) {
        const pts = p === q ? [a, p, b] : [a, p, q, b];
        const len = length(pts);
        if (len < bestLen && passable([p, q])) [best, bestLen] = [pts, len];
      }
    }
    return best;
  }
  // A block with something standing in it is still a street, but nobody should plan to drive down it.
  const obstructed = (e) => (e.obstructed ??= !passable(e.pts, 1.15));

  const deadEnds = nodes.filter((n) => n.in.length === 0 || n.out.length === 0);
  for (const n of deadEnds) {
    let best = null;
    let bestD = PLAZA_LINK;
    for (const m of nodes) {
      const d = distXZ(n.x, n.z, m.x, m.z);
      if (m !== n && d > 0.1 && d < bestD) {
        best = m;
        bestD = d;
      }
    }
    if (best && !n.linked) {
      n.linked = true;
      addEdge(aroundCorner([n.x, n.z], [best.x, best.z]), 'the plaza', 9, false);
    }
  }

  const edgeCells = new Map();
  for (const e of edges) {
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1];
      const [bx, bz] = e.pts[i];
      const n = Math.max(1, Math.ceil(distXZ(ax, az, bx, bz) / 30));
      for (let k = 0; k <= n; k++) {
        const key = cellKey(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
        if (!edgeCells.has(key)) edgeCells.set(key, new Set());
        edgeCells.get(key).add(e.id);
      }
    }
  }

  function project(edge, x, z) {
    let best = { d: Infinity, s: 0, x: 0, z: 0 };
    for (let i = 1; i < edge.pts.length; i++) {
      const [ax, az] = edge.pts[i - 1];
      const [bx, bz] = edge.pts[i];
      const len2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2));
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const d = distXZ(px, pz, x, z);
      if (d < best.d) best = { d, s: edge.cum[i - 1] + t * Math.sqrt(len2), x: px, z: pz };
    }
    return best;
  }

  function nearestEdge(x, z, yaw = null) {
    const cx = Math.floor(x / 60);
    const cz = Math.floor(z / 60);
    let best = null;
    for (let r = 1; r <= 5 && !best; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          for (const id of edgeCells.get(`${cx + dx},${cz + dz}`) || []) {
            const e = edges[id];
            const p = project(e, x, z);
            let score = p.d;
            if (yaw !== null) {
              const [a, b] = [e.pts[0], e.pts[e.pts.length - 1]];
              const along = Math.sin(yaw) * (b[0] - a[0]) + Math.cos(yaw) * (b[1] - a[1]);
              if (along < 0) score += e.oneWay ? 6 : 1;
            }
            if (!best || score < best.score) best = { ...p, edge: e, score };
          }
        }
      }
    }
    return best;
  }

  function slice(edge, s0, s1) {
    const at = (s) => {
      let i = 1;
      while (i < edge.cum.length - 1 && edge.cum[i] < s) i++;
      const span = edge.cum[i] - edge.cum[i - 1] || 1;
      const t = Math.max(0, Math.min(1, (s - edge.cum[i - 1]) / span));
      return [edge.pts[i - 1][0] + (edge.pts[i][0] - edge.pts[i - 1][0]) * t, edge.pts[i - 1][1] + (edge.pts[i][1] - edge.pts[i - 1][1]) * t];
    };
    const forward = s1 >= s0;
    const mids = edge.pts.filter((_, i) => (forward ? edge.cum[i] > s0 && edge.cum[i] < s1 : edge.cum[i] < s0 && edge.cum[i] > s1));
    return [at(s0), ...(forward ? mids : mids.reverse()), at(s1)];
  }

  // Dijkstra over intersections. `avoid` holds edge ids with an added cost; `wrongWay` multiplies
  // the cost of driving against a one-way street (Rook's is low, everyone else's is high).
  function route(from, to, { avoid = null, wrongWay = 7, yaw = null } = {}) {
    const start = nearestEdge(from.x, from.z, yaw);
    const goal = nearestEdge(to.x, to.z);
    if (!start || !goal) return null;
    const costOf = (e, reverse) => e.len * (reverse && e.oneWay ? wrongWay : 1) + (avoid?.get(e.id) || 0) + (obstructed(e) ? 1500 : 0);
    if (start.edge.id === goal.edge.id && (goal.s >= start.s || !start.edge.oneWay) && !avoid?.get(start.edge.id)) {
      return finish([{ edge: start.edge, s0: start.s, s1: goal.s }]);
    }
    const cost = new Map();
    const prev = new Map();
    const heap = [];
    const push = (id, c, link) => {
      if (c >= (cost.get(id) ?? Infinity)) return;
      cost.set(id, c);
      prev.set(id, link);
      heap.push([c, id]);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const se = start.edge;
    const startShare = (len) => len / Math.max(1, se.len);
    push(se.b, costOf(se, false) * startShare(se.len - start.s), { edge: se, s0: start.s, s1: se.len, from: null });
    push(se.a, costOf(se, true) * startShare(start.s) + 4, { edge: se, s0: start.s, s1: 0, from: null });
    const ge = goal.edge;
    let best = null;
    let bestCost = Infinity;
    while (heap.length) {
      const [c, id] = pop();
      if (c > (cost.get(id) ?? Infinity)) continue;
      if (c >= bestCost) break;
      if (id === ge.a || id === ge.b) {
        const reverse = id === ge.b;
        const part = reverse ? ge.len - goal.s : goal.s;
        const total = c + (costOf(ge, reverse) * part) / Math.max(1, ge.len);
        if (total < bestCost) {
          bestCost = total;
          best = { node: id, last: { edge: ge, s0: reverse ? ge.len : 0, s1: goal.s } };
        }
      }
      if (c > 9000) break;
      for (const eid of nodes[id].out) push(edges[eid].b, c + costOf(edges[eid], false), { edge: edges[eid], s0: 0, s1: edges[eid].len, from: id });
      for (const eid of nodes[id].in) push(edges[eid].a, c + costOf(edges[eid], true), { edge: edges[eid], s0: edges[eid].len, s1: 0, from: id });
    }
    if (!best) return null;
    const parts = [best.last];
    let cur = best.node;
    while (cur !== null && cur !== undefined) {
      const link = prev.get(cur);
      parts.push(link);
      cur = link.from;
    }
    return finish(parts.reverse());
  }

  function finish(parts) {
    const pts = [];
    let length = 0;
    for (const part of parts) {
      length += Math.abs(part.s1 - part.s0);
      for (const p of slice(part.edge, part.s0, part.s1)) {
        const last = pts[pts.length - 1];
        if (!last || distXZ(last[0], last[1], p[0], p[1]) > 1.5) pts.push([Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);
      }
    }
    return { pts, length, edges: parts.filter((p) => Math.abs(p.s1 - p.s0) > 2).map((p) => p.edge.id) };
  }

  // Signal phase for an intersection. Avenues and cross streets alternate.
  function signalAt(nodeId, t) {
    const phase = (t + nodeId * 7.3) % 36;
    return phase < 18 ? 'avenue' : 'street';
  }

  const isAvenue = (e) => /AVE|BROADWAY/.test(e.name);

  // Which way the traffic goes at a point returned by nearestEdge.
  function headingAt(hit) {
    const pts = hit.edge.pts;
    let left = hit.s;
    for (let i = 1; i < pts.length; i++) {
      const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (left <= len || i === pts.length - 1) return Math.atan2(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      left -= len;
    }
    return 0;
  }

  return { nodes, edges, obstructed, route, nearestEdge, headingAt, project, signalAt, isAvenue };
}

const ORDINAL = /^([WE])\s+(\d+)\s+ST$/;
export function streetName(raw) {
  if (!raw) return 'the street';
  const m = ORDINAL.exec(raw);
  if (m) {
    const n = Number(m[2]);
    const suffix = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th';
    return `${n}${suffix} Street`;
  }
  if (raw === 'AVE OF THE AMERICAS') return 'Sixth Avenue';
  if (raw === '7 AVE') return 'Seventh Avenue';
  if (raw === '8 AVE') return 'Eighth Avenue';
  return raw.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
