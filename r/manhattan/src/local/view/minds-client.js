// Optional live phrasing from the local model server. The engine has always decided what is true and
// what happens before this is asked anything, and the written line is already on screen.

import { RESIDENTS } from '../residents.js';

export function createModel() {
  const state = { ready: false, name: 'written lines', lastMs: null, calls: 0, failed: 0 };

  async function check() {
    try {
      const r = await fetch('/health', { cache: 'no-store', signal: AbortSignal.timeout(1500) });
      const j = r.ok ? await r.json() : {};
      state.ready = Boolean(j.ready);
      state.name = j.ready ? String(j.model || 'local model') : 'written lines';
    } catch {
      state.ready = false;
      state.name = 'written lines';
    }
    return state.ready;
  }

  // Say the same thing in this person's own words. Returns null whenever the written line is better.
  async function rephrase({ person, resident, said, answer, facts, history }) {
    if (!state.ready) return null;
    const began = performance.now();
    state.calls++;
    try {
      const r = await fetch('/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          actor: person.name, identity: `${person.name}, ${person.job} in Manhattan`, voice: resident?.voice || 'dry, brief', flaw: 'talks around things',
          goal: resident?.wants || 'get through the evening', trust: Math.round(person.trust || 0), memory: facts.join(' | ').slice(0, 480),
          world: 'A warm summer evening. You are talking to a cab driver.',
          rumors: '', beliefs: `You have decided to answer with exactly this meaning, adding no new facts, names, times or promises: "${answer}"`.slice(0, 340),
          message: said.slice(0, 260), history,
        }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const line = String((await r.json()).reply || '').trim();
      state.lastMs = Math.round(performance.now() - began);
      return safe(line, answer, facts) ? line : null;
    } catch {
      state.failed++;
      return null;
    }
  }
  return { state, check, rephrase };
}

// A name that opens a sentence looks like any other capital, so the people who live here are listed.
const EVERYBODY = new Set(RESIDENTS.flatMap((r) => r.name.toLowerCase().match(/[a-z]{3,}/g) || []));
for (const w of ['mrs', 'guy', 'officer', 'sergeant', 'professor', 'brother', 'auntie', 'from', 'park', 'bell']) EVERYBODY.delete(w);
const COUNTED = new Set('three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty hundred thousand'.split(' '));

// Refuse a rewording that brings in a number, a time or a name the engine did not supply.
export function safe(line, answer, facts = []) {
  if (!line || line.length < 3 || line.length > 260) return false;
  const known = `${answer} ${facts.join(' ')}`.toLowerCase();
  for (const n of line.match(/\d+/g) || []) if (!known.includes(n)) return false;
  for (const w of line.match(/[A-Za-z]+/g) || []) {
    const low = w.toLowerCase();
    if ((COUNTED.has(low) || (w !== low && EVERYBODY.has(low))) && !known.includes(low)) return false;
  }
  const names = line.replace(/(^|[.!?]\s+)[A-Z][a-z']+/g, '$1').match(/\b[A-Z][a-z]{2,}\b/g) || [];
  return names.every((n) => known.includes(n.toLowerCase()));
}
