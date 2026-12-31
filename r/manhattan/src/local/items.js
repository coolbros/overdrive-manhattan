// Things that can change hands. A pouch, the paper inside it, the seal across it and the objective
// marker floating over it are four separate facts, so any one of them can be wrong on its own.

import { distXZ } from './util.js';

export const freshItems = () => ({});

export function createItems(sim) {
  const S = () => sim.s;
  const get = (id) => S().items[id];

  function make(id, kind, data = {}) {
    S().items[id] = { id, kind, name: data.name || kind, holder: null, inside: null, x: null, z: null, ...data };
    return get(id);
  }
  function give(id, holder) {
    const it = get(id);
    const from = it.holder;
    Object.assign(it, { holder, inside: null, x: null, z: null });
    return from;
  }
  function put(id, container) {
    Object.assign(get(id), { inside: container, holder: null, x: null, z: null });
  }
  function drop(id, x, z) {
    Object.assign(get(id), { inside: null, holder: null, x, z });
  }
  const contents = (container) => Object.values(S().items).filter((i) => i.inside === container);
  const heldBy = (who) => Object.values(S().items).filter((i) => i.holder === who);
  function owner(id) {
    let it = get(id);
    for (let n = 0; it?.inside && n < 5; n++) it = get(it.inside);
    return it?.holder || null;
  }
  // Where the thing physically is, following whatever is carrying it.
  function where(id) {
    let it = get(id);
    if (!it) return null;
    for (let n = 0; it.inside && n < 5; n++) it = get(it.inside);
    if (it.holder === 'player') return { x: S().player.x, z: S().player.z };
    if (it.holder === 'cab') return { x: S().cab.x, z: S().cab.z };
    const p = S().people[it.holder];
    if (p) return { x: p.x, z: p.z };
    return it.x === null ? null : { x: it.x, z: it.z };
  }
  // Exchange the papers in a pouch. The seal has to be dealt with separately.
  function swapPaper(pouch, withId) {
    const old = contents(pouch).find((i) => i.kind === 'paper') || null;
    const to = get(withId).holder || 'player';
    if (old) give(old.id, to);
    put(withId, pouch);
    return old;
  }
  const near = (id, r) => {
    const w = where(id);
    return Boolean(w) && distXZ(w.x, w.z, S().player.x, S().player.z) <= r;
  };
  return { make, get, give, put, drop, contents, heldBy, owner, where, swapPaper, near };
}
