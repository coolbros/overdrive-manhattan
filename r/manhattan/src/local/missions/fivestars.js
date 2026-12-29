// Five Stars. Be seen by everybody and recognised by nobody.

import { PLACES } from '../places.js';
import { clamp, distXZ } from '../util.js';

const M = (sim) => sim.s.mission;
const SITE = PLACES.theoFlat;
const LOOT = [['bus', 'white', 'M7 0614'], ['sports', 'red', 'WHY 911'], ['delivery', 'white', 'BX 90 214'], ['sedan', 'green', 'KDR 2209'], ['police', 'white', 'NYPD 18']];
const SPOTS = [[24, -98, 0.3], [92, -148, 2.2], [-128, -128, 1.06], [118, 74, -2.05], [-158, -246, 1.06]];

// Seven places to leave a police car in the street outside the building.
function doorway(sim) {
  const spots = [];
  for (const e of sim.city.streets.edges) {
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1];
      const [bx, bz] = e.pts[i];
      const len = distXZ(ax, az, bx, bz);
      const yaw = Math.atan2(bx - ax, bz - az);
      for (let k = 6; k < len - 6; k += 4) {
        const x = ax + (bx - ax) * (k / len) - Math.cos(yaw) * 3;
        const z = az + (bz - az) * (k / len) + Math.sin(yaw) * 3;
        const d = distXZ(x, z, SITE.x, SITE.z);
        if (d < 110 && !sim.city.resolveCircle(x, z, 1.4).hit) spots.push({ x, z, yaw, d });
      }
    }
  }
  spots.sort((a, b) => a.d - b.d);
  const taken = [];
  for (const p of spots) if (taken.length < 7 && taken.every((q) => distXZ(p.x, p.z, q.x, q.z) > 9)) taken.push(p);
  return taken;
}

export const fiveStars = {
  title: 'Five Stars',
  brief: 'Four people are leaving a building on 50th. Every police car in the way needs to be somewhere else, chasing you, without finding out who you are.',

  start(sim) {
    const s = sim.s;
    s.rate = 1.5;
    s.day = (s.day + 1) % 7;
    s.clock = 22 * 60 + 40;
    Object.assign(s.player, { x: 33, z: -57.8, yaw: -0.549, speed: 0, mode: 'cab', locked: true, lightOn: false, cover: 'taxi', passenger: null, vehicle: { id: 'cab', kind: 'taxi', colour: 'yellow', plate: '7K61' } });
    s.cab = { x: 33, z: -57.8, yaw: -0.549 };
    Object.assign(M(sim), { stage: 'run', out: 0, stars: 0, heat: 0, risk: s.flags.calderKnows ? 25 : 0, drawn: 0, peak: 0, last: null, reports: 0, dez: s.flags.dezArrested ? 'gone' : 'free', chain: 1, chaos: [], vans: 0, said: 0 });
    for (const [i, [kind, colour, plate]] of LOOT.entries()) {
      const [x, z, yaw] = SPOTS[i];
      sim.car(`loot${i}`, kind, { colour, plate, x, z, yaw, arrived: true, parked: true });
    }
    for (const [i, { x, z, yaw }] of doorway(sim).entries()) {
      const u = sim.police.spawnUnit(SITE, { min: 0, max: 400, id: `unit${i + 1}` });
      Object.assign(u, { x, z, yaw, homeX: SITE.x, homeZ: SITE.z, post: [x, z] });
    }
    Object.assign(s.people.halloran, { busy: true, x: PLACES.precinct.x, z: PLACES.precinct.z, place: 'precinct' });
    sim.after(1, 'line', { who: 'Dispatch', text: 'Four people from the list are in a flat on 50th, with seven police cars outside. They come out one at a time, when the street is clear. Clear the street.', kind: 'dispatch' });
    sim.after(9, 'line', { who: 'Dispatch', text: 'Rook has paused to eat something. Nobody is reloading tonight. Whatever you do stays done.', kind: 'dispatch', important: true });
    sim.after(16, 'line', { who: 'Dispatch', text: 'Change cars when nobody is looking. They will chase a plate all night, as long as they do not get a face.', kind: 'dispatch' });
    sim.after(70, 'arrest');
  },

  // What counts as spectacular, and how much of it anyone noticed.
  chaos(sim, kind, points, label) {
    const m = M(sim);
    const s = sim.s;
    const again = m.chaos.filter((c) => c.kind === kind).length;
    const fresh = again === 0 ? 1.6 : again < 3 ? 1 : 0.55;
    m.heat = clamp(m.heat + points * fresh, 0, 100);
    m.chaos.push({ kind, t: s.t, label });
    m.last = { x: s.player.x, z: s.player.z, yaw: s.player.yaw, speed: s.player.speed, t: s.t };
    if (again === 0) sim.cue(label);
    const stars = Math.min(5, Math.ceil(m.heat / 20));
    if (stars > m.stars) {
      sim.sfx('wanted');
      sim.out({ type: 'siren', on: true });
    }
    m.stars = stars;
    m.peak = Math.max(m.peak, stars);
  },

  onEvent(sim, e) {
    if (e.by !== 'player') return;
    if (e.kind === 'ram') this.chaos(sim, 'ram', 13, 'You have hit a police car. They would like to discuss it at speed.');
    if (e.kind === 'theft') this.chaos(sim, `theft-${e.look?.vehicle}`, 11, e.look?.vehicle === 'bus' ? 'You are now driving a city bus. It handles like an apology.' : 'New car, new plate, new problem.');
    if (e.kind === 'noise' && sim.police.units().some((u) => distXZ(u.x, u.z, e.x, e.z) < 40)) this.chaos(sim, 'horn', 7, 'You honk at a police car. In New York this is a formal declaration of war.');
    if (e.kind === 'shot') this.chaos(sim, 'shot', 9, 'Something of yours went off.');
  },
  // The view reports how the car is being driven: airborne, drifting, smashing through street furniture.
  stunt(sim, kind, size) {
    const m = M(sim);
    if (m.stage !== 'run') return;
    const s = sim.s;
    if (s.t - (m[`stunt_${kind}`] ?? -9) < 4) return;
    m[`stunt_${kind}`] = s.t;
    const seen = sim.police.units().some((u) => distXZ(u.x, u.z, s.player.x, s.player.z) < 90) || size > 1.5;
    if (seen) this.chaos(sim, kind, { drift: 6, smash: 6, speed: 5, wrongway: 7 }[kind] || 5, { drift: 'Sideways past a patrol. Beautiful.', smash: 'That was a newspaper stand. It was also evidence.', speed: 'Somebody has just measured how fast you are going.', wrongway: 'Every car on this street disagrees with you.' }[kind] || 'Noted, by the police.');
  },

  actions(sim) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const list = [];
    if (m.dez === 'held') {
      const h = PLACES.precinct;
      const yellow = p.mode === 'cab' && p.vehicle.kind === 'taxi';
      if (yellow && sim.near(h.x, h.z, 45)) list.push({ id: 'parade', label: 'Honk outside the precinct until they look', key: 'G', big: true });
      list.push({ id: 'leave', label: 'Tell Bern to leave Dez where he is', key: 'X', minor: true });
    }
    return list;
  },
  act(sim, id, offered) {
    if (!offered) return false;
    const s = sim.s;
    const m = M(sim);
    if (id === 'parade') {
      s.player.hornAt = -99;
      sim.sfx('horn');
      const e = sim.minds.happen({ kind: 'parade', by: 'player', x: s.player.x, z: s.player.z, see: 60, hear: 90, heardAs: 'a cab leaning on its horn', look: { ...sim.look(), plate: '7K61' }, text: '{who} drove the wanted cab past the police station while the suspect was inside it' });
      m.risk = Math.min(96, m.risk + (e.seenBy.includes('halloran') ? 24 : 14));
      this.chaos(sim, 'parade', 24, 'The entire precinct comes to the window.');
      m.dez = 'cleared';
      s.flags.dezArrested = false;
      s.police.arrested = null;
      s.people.dez.out = false;
      s.people.dez.trust += 4;
      sim.say('Halloran', 'If the cab is out THERE, and the driver is in HERE... Somebody take the cuffs off that man and give him a sandwich.', { loud: true, important: true });
      sim.radio.queue(8, 'news', [sim.radio.line('Mira', 'The NYPD has released a cab driver after the crime he was arrested for drove past the window.'), sim.radio.line('Dolores', 'That is what we in the law call an alibi with a horn.')]);
      sim.mark('truth', 'You drive the wanted cab past the window', { how: 'parade', trick: 'If the cab is out there, the man in the cell is not the driver.' });
      return true;
    }
    if (id === 'leave') {
      m.dez = 'left';
      sim.say('Dispatch', 'Understood. I will tell his wife something. I do not know what.', { kind: 'dispatch', important: true });
      return true;
    }
    return false;
  },
  talkOptions(sim, p) {
    const m = M(sim);
    if (p.id === 'halloran' && m.dez === 'held') return [{ text: 'You have the wrong cabbie. He was with his wife at ten.', intent: { intent: 'alibi' } }];
    return [];
  },
  talk(sim, p, i) {
    const s = sim.s;
    const m = M(sim);
    if (p.id === 'halloran' && m.dez === 'held' && (i.intent === 'alibi' || /wrong (man|cab|guy)|innocent|let him go|dez/i.test(i.raw))) {
      if (s.player.cover === 'journalist') {
        m.dez = 'cleared';
        s.flags.dezArrested = false;
        s.people.dez.out = false;
        s.people.dez.trust += 3;
        return { text: 'The press. Of course. We were just about to release him. We were always about to. Is that being printed?', end: true };
      }
      m.risk = Math.min(100, m.risk + 18);
      return 'And how would a cab driver know what we are holding him for? Take a step into the light, please.';
    }
    return null;
  },

  on: {
    line: (sim, d) => sim.say(d.who, d.text, { kind: d.kind, important: d.important }),
    // They pick up Desmond because of what witnesses actually said, including the parts they got wrong.
    arrest(sim) {
      const s = sim.s;
      const m = M(sim);
      if (m.stage !== 'run' || m.dez !== 'free') return;
      const said = Object.values(s.people).filter((p) => p.id !== 'rook').flatMap((p) => p.beliefs.filter((b) => ['ram', 'theft', 'crash'].includes(b.kind) && b.via === 'saw' && b.who !== 'you').map((b) => ({ p, b })));
      const wrong = said.find((x) => x.b.mistaken) || said.find((x) => x.b.vehicle === 'taxi') || said[0];
      if (!said.length && s.t - m.began < 110) return sim.after(15, 'arrest');
      const quote = wrong ? `${wrong.p.name} told them it was a ${[wrong.b.colour, wrong.b.vehicle === 'taxi' ? 'cab' : wrong.b.vehicle].filter(Boolean).join(' ') || 'cab'}` : 'Denise in 14C told them it was a yellow cab, or possibly a bus';
      m.dez = 'held';
      m.dezWhy = quote;
      s.flags.dezArrested = true;
      s.police.arrested = 'dez';
      s.people.dez.out = true;
      sim.radio.broadcast('news', [sim.radio.line('Mira', `Police have arrested a cab driver, Desmond Achebe, forty-four, in connection with tonight. ${quote}.`), sim.radio.line('Mira', 'Mr Achebe says he was at the lights. Witnesses agree that he looked like somebody who would say that.')], { reactive: true, important: true });
      sim.after(9, 'line', { who: 'Dispatch', text: 'That is Dez. He irons his shirts for this job. ...They think he is you. If they saw your cab on the street while he was in a cell, they would have to let him out. Or you can leave it. It does help us.', kind: 'dispatch', important: true });
      sim.note(`Dez has been arrested for what you did. ${quote}. Your own cab, 7K61, seen outside the 18th Precinct, would clear him.`, 'dez');
      return null;
    },
    wrap(sim) {
      const s = sim.s;
      const m = M(sim);
      const ok = m.ended === 'out';
      const chain = [
        ok ? `All four got out. At one point ${m.most} police cars were chasing you instead of watching a door.` : m.ended === 'identified' ? 'Somebody got a good look at your face, and after that it was not a game of cars any more.' : `The police went in. ${m.vans} of four had already left.`,
        `${m.swaps ? `You changed vehicles ${m.swaps === 1 ? 'once' : m.swaps === 2 ? 'twice' : `${m.swaps} times`}.` : 'You did it all in one car.'} ${s.police.plates.length ? `They are still looking for ${s.police.plates.slice(-2).join(' and ')}.` : 'They never got a plate.'}`,
      ];
      if (m.dez === 'cleared') chain.push('You drove the wanted cab past the police station so that they would have to let Dez go. It was the least sensible thing you did all night.');
      else if (m.dez === 'held' || m.dez === 'left') {
        chain.push(`Dez is still in custody. ${m.dezWhy}. That is permanent.`);
        s.flags.dezGone = true;
      }
      chain.push(m.risk < 50 ? 'Nobody can describe the driver.' : 'Three officers can nearly describe the driver.');
      sim.finish({ ok, title: ok ? 'Five Stars' : 'Four Stars', how: m.dez === 'cleared' ? 'cleared Dez' : 'left Dez', chain, score: Math.round(m.drawn) });
    },
  },

  end(sim, how) {
    const m = M(sim);
    m.ended = how;
    // Nobody should lose Dez because the others ran quickly.
    if (how === 'out' && m.dez === 'held' && m.stage === 'run') {
      sim.stage('dez');
      m.decideBy = sim.s.t + 100;
      sim.say('Dispatch', 'That is four. They are on a train. Which leaves Dez, who ironed a shirt for this. Your cab outside his cell window, or nothing. They move him downtown soon.', { kind: 'dispatch', important: true });
      return null;
    }
    const four = m.stage === 'run';
    sim.stage('done');
    sim.out({ type: 'siren', on: false });
    for (const u of sim.police.units()) u.lure = { x: SITE.x, z: SITE.z, until: sim.s.t + 60 };
    if (how === 'out') sim.mark('rook', 'SUSPECT CONTAINED', { by: 'nypd', name: 'the police', before: 'The net closes in' });
    if (how === 'out') sim.say('Dispatch', four ? 'That is four. They are on a train. Stop driving like that, immediately.' : m.dez === 'cleared' ? 'He is out. He wants to know who to thank. I said a traffic problem. Come home.' : 'Come home by the slow streets.', { kind: 'dispatch', important: true });
    if (how === 'identified') sim.say('NYPD', 'We have a face. Repeat, we have a face.', { kind: 'police', important: true });
    if (how === 'raided') sim.say('Dispatch', 'They have gone in. It is over. Come home by the slow streets.', { kind: 'dispatch', important: true });
    sim.after(6, 'wrap');
    return null;
  },

  step(sim, dt) {
    const s = sim.s;
    const m = M(sim);
    if (m.stage !== 'run') {
      sim.police.stepUnits(dt, () => null);
      if (m.stage === 'dez' && m.dez !== 'held') {
        m.settled ??= s.t;
        if (s.t - m.settled > 5) return this.end(sim, 'out');
      } else if (m.stage === 'dez' && s.t > m.decideBy) return this.end(sim, 'out');
      return null;
    }
    const p = s.player;
    const units = sim.police.units();
    if (m.plateWas && m.plateWas !== p.vehicle.plate) {
      m.swaps = (m.swaps || 0) + 1;
      // A clean change is one nobody in a uniform watched.
      const watched = units.some((u) => u.dead <= 0 && distXZ(u.x, u.z, p.x, p.z) < 50 && !sim.city.vision.wallBetween(u.x, u.z, p.x, p.z));
      if (!watched) {
        m.risk = Math.max(0, m.risk - 22);
        m.marked = true;
        sim.mark('truth', 'You change cars where nobody is looking', { how: 'change', trick: 'They are chasing a car. You have stopped being in it.' });
        sim.cue('Nobody saw you change cars. They are looking for a vehicle you are no longer in.');
      }
    }
    m.plateWas = p.vehicle.plate;

    // As many cars as they think you are worth, sent to where you were last seen.
    const want = m.stars === 0 ? 0 : Math.min(units.length, Math.round(m.stars * 1.7));
    const ranked = [...units].sort((a, b) => distXZ(a.x, a.z, p.x, p.z) - distXZ(b.x, b.z, p.x, p.z));
    const chasing = new Set(ranked.slice(0, want).map((u) => u.id));
    let eyes = 0;
    let near = Infinity;
    for (const u of units) {
      const d = distXZ(u.x, u.z, p.x, p.z);
      if (u.dead > 0 || d > 70 || sim.city.vision.wallBetween(u.x, u.z, p.x, p.z)) continue;
      eyes++;
      near = Math.min(near, d);
    }
    if (eyes && m.stars > 0) {
      m.last = { x: p.x, z: p.z, yaw: p.yaw, speed: p.speed, t: s.t };
      if (!s.police.plates.includes(p.vehicle.plate) && near < 24 && p.mode === 'cab') {
        s.police.plates.push(p.vehicle.plate);
        sim.say('NYPD', `All units, plate ${sim.police.spell(p.vehicle.plate)}. Driver unidentified.`, { kind: 'police' });
      }
    }
    sim.police.stepUnits(dt, (u) => (chasing.has(u.id) && m.last ? m.last : u.post ? (distXZ(u.x, u.z, ...u.post) > 12 ? { x: u.post[0], z: u.post[1], speed: 0 } : null) : null));

    m.heat = Math.max(0, m.heat - (eyes ? 0.3 : 0.95) * dt);
    m.stars = Math.min(5, Math.ceil(m.heat / 20));
    // Your face is a separate problem from your car.
    if (m.stars > 0 && near < (p.mode === 'cab' ? 7.5 : 16)) m.risk += (p.mode === 'cab' ? (Math.abs(p.speed) < 3 ? 13 : 3.2) : 15) * dt;
    else m.risk = Math.max(0, m.risk - 0.7 * dt);
    if (m.risk > 60 && !m.riskSaid) {
      m.riskSaid = true;
      sim.cue('They are close enough to describe you. Get distance, or get a different car.', { important: true });
    }
    if (m.risk >= 100) return this.end(sim, 'identified');

    const guard = units.filter((u) => u.dead <= 0 && distXZ(u.x, u.z, SITE.x, SITE.z) < 65).length;
    m.guard = guard;
    m.most = Math.max(m.most || 0, units.length - guard);
    m.drawn += (units.length - guard) * dt;
    m.out += ([2.8, 2, 1.3, 0.7, 0.2][guard] || 0) * dt;
    const vans = Math.min(4, Math.floor(m.out / 25));
    if (vans > m.vans) {
      m.vans = vans;
      if (vans === 3 && !m.marked) sim.mark('truth', 'You drive as badly as you can, on purpose', { how: 'decoy', trick: 'Every car behind you is a car that is not on the door.' });
      if (vans === 4) return this.end(sim, 'out');
      sim.say('Dispatch', ['', 'One out. Keep going.', 'Two. They are asking who is driving that thing. I said nobody.', 'Three. One more. Do something stupid.'][vans], { kind: 'dispatch', important: true });
    }
    if (s.t - m.began > 300) return this.end(sim, 'raided');
    if (guard >= 5 && s.t - m.said > 28) {
      m.said = s.t;
      sim.say('Dispatch', `${guard} cars still on the door. Nobody can move.`, { kind: 'dispatch' });
    }
    return null;
  },
};
