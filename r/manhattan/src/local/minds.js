// What happened versus what each person believes happened.
//
// An event is the truth and lives in the log. A belief is one person's version of it, with a source:
//   saw       had a clear view
//   heard     was close enough to hear it, but learned only what a sound can tell you
//   found     discovered the result afterwards (an empty parking space)
//   told      got it from somebody, who may have been wrong
//   radio     got it from Morrow FM
//   inferred  worked it out
// Information only moves along these routes, so it is always possible to ask where a story came from.

import { compass, distXZ, nextRandom, pick } from './util.js';

const COLOURS = ['blue', 'black', 'white', 'grey', 'green', 'red'];
const MAX_BELIEFS = 26;

export const SOURCE_LABEL = { saw: 'SAW', heard: 'HEARD', found: 'FOUND', told: 'WAS TOLD', radio: 'RADIO', inferred: 'GUESSED' };

export function createMinds(sim) {
  const S = () => sim.s;
  const person = (id) => S().people[id];

  // Record what truly happened, then work out who could perceive it.
  function happen(event) {
    const s = S();
    const e = { id: `e${++s.seq}`, t: s.t, clock: s.clock, see: 42, hear: 0, ...event };
    s.log.push(e);
    if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
    e.seenBy = [];
    e.heardBy = [];
    if (!e.silent) perceive(e);
    sim.onEvent(e);
    return e;
  }

  function perceive(e) {
    const s = S();
    const blockers = sim.tallVehicles();
    for (const p of Object.values(s.people)) {
      if (p.id === e.by || p.away || p.out || e.notTo?.includes(p.id)) continue;
      const d = distXZ(p.x, p.z, e.x, e.z);
      const reach = Math.min(e.see, p.eyesight || 45);
      const looking = { x: p.x, z: p.z, yaw: p.gaze ?? p.yaw };
      // Small, quiet things done with your hands go unnoticed by anybody busy watching a scene.
      if (e.see && d <= reach && !(p.busyEyes > s.t && d > 4 && e.see <= 30 && !e.hear) && sim.city.vision.canSee(looking, e, { range: reach, fov: p.fov || 2.4, vehicles: blockers, ignore: p.inCar })) {
        remember(p.id, fromSight(p, e, d));
        e.seenBy.push(p.id);
      } else if (e.hear && d <= e.hear) {
        remember(p.id, fromSound(p, e));
        e.heardBy.push(p.id);
      }
    }
    for (const c of Object.values(s.cameras)) {
      if (!c.on || !e.see) continue;
      if (sim.city.vision.canSee(c, e, { range: c.range, fov: c.fov, vehicles: blockers })) {
        c.footage.push({ eventId: e.id, t: e.t, kind: e.kind });
        e.seenBy.push(c.id);
      } else if (distXZ(c.x, c.z, e.x, e.z) < c.range && !sim.city.vision.wallBetween(c.x, c.z, e.x, e.z)) {
        const v = sim.city.vision.vehicleBetween(c.x, c.z, e.x, e.z, blockers);
        if (v) e.hiddenBy = v.id;
      }
    }
    if (e.see) sim.crowdWitness(e);
  }

  function fromSight(p, e, d) {
    const s = S();
    const b = { ...template(e), via: 'saw', sure: d < 14 ? 0.95 : 0.75 };
    if (e.look) {
      b.vehicle = e.look.vehicle || null;
      b.colour = e.look.colour || null;
      b.cover = e.look.cover || null;
      b.plate = d < 15 || p.job === 'police officer' ? e.look.plate || null : null;
      if (Number.isFinite(e.look.heading)) b.heading = compass(e.look.heading);
      // Memory is worst for colour, at a distance, for people who weren't expecting to need it.
      if (b.colour && b.colour !== 'yellow' && nextRandom(s) > (p.recall ?? 0.86) - d * 0.004) {
        b.colour = pick(s, COLOURS.filter((c) => c !== e.look.colour));
        b.mistaken = true;
      }
    }
    b.who = whoDid(p, e, d);
    return b;
  }

  // "You" only if they know your face or got a proper look at it.
  function whoDid(p, e, d) {
    if (e.by !== 'player') return e.by || null;
    const hidden = e.look?.inside && d > 7;
    if (!hidden && (p.knowsYou || d < 9)) return 'you';
    return e.look?.cover ? `a ${coverNoun(e.look.cover)}` : 'somebody';
  }

  function fromSound(p, e) {
    return { ...template(e), via: 'heard', sure: 0.5, who: null, text: e.heardAs || 'a loud noise', kind: e.soundKind || 'noise', of: e.kind };
  }

  function template(e) {
    return { eventId: e.id, kind: e.kind, text: e.text, x: e.x, z: e.z, place: e.place || sim.placeNear(e.x, e.z), clock: e.clock, t: S().t, hops: 0, item: e.item || null, to: e.to || null, who: null };
  }

  function remember(id, belief) {
    const p = person(id);
    if (!p) return null;
    const known = p.beliefs.find((b) => b.eventId && b.eventId === belief.eventId);
    if (known) {
      if (known.sure >= belief.sure) return known;
      Object.assign(known, belief);
      return known;
    }
    const b = { id: `b${++S().seq}`, ...belief };
    p.beliefs.push(b);
    if (p.beliefs.length > MAX_BELIEFS) p.beliefs.splice(p.beliefs.findIndex((x) => !x.carried), 1);
    sim.onBelief(p, b);
    return b;
  }

  // Passing something on keeps the original mistakes and adds a hop.
  function tell(fromId, toId, belief, via = 'told') {
    const s = S();
    const to = person(toId);
    if (!to || !belief) return null;
    const copy = { ...belief, id: undefined, via, from: fromId, hops: belief.hops + 1, sure: Math.max(0.2, belief.sure * (via === 'radio' ? 0.7 : 0.8)), t: s.t };
    delete copy.told;
    if (copy.who === 'you' && !to.knowsYou) copy.who = belief.cover ? `a ${coverNoun(belief.cover)}` : 'somebody';
    if (copy.colour && copy.via === 'told' && nextRandom(s) < 0.06) {
      copy.colour = pick(s, COLOURS.filter((c) => c !== copy.colour));
      copy.mistaken = true;
    }
    return remember(toId, copy);
  }

  // People who are together, or who have each other's number, pass on what is on their mind.
  function gossip(dt) {
    const s = S();
    s.gossipIn -= dt;
    if (s.gossipIn > 0) return;
    s.gossipIn = 4;
    const list = Object.values(s.people).filter((p) => !p.away && !p.out);
    for (const p of list) {
      if (p.quiet || p.busy) continue;
      const news = p.beliefs.find((b) => !b.told && !b.secret && s.t - b.t > 6 && b.sure > 0.3 && worthTelling(b));
      if (!news) continue;
      const near = list.find((q) => q !== p && distXZ(p.x, p.z, q.x, q.z) < 7 && !knows(q.id, news.eventId));
      const friend = near ? null : (p.contacts || []).map(person).find((q) => q && !q.out && !knows(q.id, news.eventId) && q.id !== news.who);
      const listener = near || (s.t - news.t > 25 ? friend : null);
      if (!listener) continue;
      news.told = true;
      tell(p.id, listener.id, news);
      s.calls.push({ t: s.t, from: p.id, to: listener.id, kind: near ? 'talk' : 'phone', beliefKind: news.kind });
      if (s.calls.length > 60) s.calls.shift();
      break;
    }
  }

  const DULL = new Set(['noise', 'chat', 'sighting', 'fare']);
  const worthTelling = (b) => !DULL.has(b.kind);
  const knows = (id, eventId) => Boolean(eventId && person(id)?.beliefs.some((b) => b.eventId === eventId));
  const beliefsAbout = (id, test) => (person(id)?.beliefs || []).filter(typeof test === 'string' ? (b) => b.kind === test : test);

  // How a person would explain a belief out loud, including where they got it.
  function sayBelief(p, b) {
    const when = b.clock !== undefined ? sim.timeAgo(b.clock) : '';
    const bits = [];
    if (b.via === 'heard') return `I heard ${b.text} over by ${b.place}${when ? `, ${when}` : ''}. Didn't see a thing.`;
    const doer = b.who === 'you' ? 'you' : sim.nameOf(b.who, 'somebody');
    const car = b.vehicle ? ` in a ${[b.colour, b.vehicle].filter(Boolean).join(' ')}` : '';
    const line = b.text?.replace('{who}', doer) || `${doer} did something`;
    bits.push(line + (b.text?.includes('{who}') && car && !b.text.includes('car') ? car : ''));
    if (b.heading) bits.push(`heading ${b.heading}`);
    const core = bits.join(', ');
    if (b.via === 'saw') return `I saw it myself. ${cap(core)}${when ? `, ${when}` : ''}.`;
    if (b.via === 'found') return `I didn't see who. I just know ${core}.`;
    if (b.via === 'radio') return `It was on Morrow FM. ${cap(core)}.`;
    if (b.via === 'inferred') return `I'm putting two and two together, but I think ${core}.`;
    return `${sim.nameOf(b.from, 'Somebody')} told me. ${cap(core)}. That's all I've got.`;
  }

  return { happen, remember, tell, gossip, knows, beliefsAbout, sayBelief };
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
export const coverNoun = (cover) => ({ taxi: 'cabbie', courier: 'courier', journalist: 'reporter', police: 'cop', hotel: 'bellhop', busker: 'busker' })[cover] || 'person';
