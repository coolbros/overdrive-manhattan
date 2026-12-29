// The Mole. Three dispatch lines, four suspects, and a man who drives to whatever he overhears.

import { PLACES } from '../places.js';
import { rook } from '../rook.js';
import { distXZ } from '../util.js';

export const LINES = [['juno', "Juno's phone"], ['silk', "Silk's landline"], ['mira', "Mira's studio"]];
export const PICKUPS = { bluebird: 'Bluebird', bank: 'the bank', duffy: 'Duffy Square', astor: 'One Astor' };
const TAPPED = 'juno';
const LAIR = { x: 118, z: 62, yaw: -2.1 };
const DECOYS = { depot: 'the bus depot', precinct: 'the 18th Precinct', astor: 'One Astor' };
const M = (sim) => sim.s.mission;

// Which lines fit everything you actually saw. This is the whole deduction, and all it proves.
export function candidates(history) {
  const seen = history.filter((h) => h.saw);
  return LINES.map(([id]) => id).filter((id) => seen.length && seen.every((h) => h.plan[id] === h.saw));
}

export const mole = {
  title: 'The Mole',
  brief: 'Somebody is telling Rook where our pickups are. Find out which line he is listening to, and then decide what that proves.',

  start(sim) {
    const s = sim.s;
    s.rate = 1.4;
    s.day = (s.day + 1) % 7;
    s.clock = 21 * 60 + 5;
    Object.assign(s.player, { x: 30.5, z: -53.5, yaw: -0.549, speed: 0, mode: 'cab', locked: true, lightOn: true, cover: 'taxi', vehicle: { id: 'cab', kind: 'taxi', colour: 'yellow', plate: '7K61' } });
    s.cab = { x: 30.5, z: -53.5, yaw: -0.549 };
    s.items = {};
    Object.assign(M(sim), { stage: 'brief', plan: {}, order: 0, phone: 'juno', theo: null });
    Object.assign(s.people.juno, { busy: true, out: false, x: -52.6, z: -108.3, yaw: 1.2, seated: true, place: 'bluebird' });
    Object.assign(s.people.theo, { busy: true, x: -296, z: -78, place: 'theoFlat' });
    Object.assign(s.people.lou, { busy: true, x: PLACES.duffy.x, z: PLACES.duffy.z, yaw: -2.55, playing: true });
    for (const [id, x, z] of [['guy', 12.4, -76.4], ['vane', -110, 70], ['pilar', -47.4, -104.6]]) Object.assign(s.people[id], { busy: true, x, z });
    sim.car('rookcar', 'sports', { colour: 'red', plate: 'ROOK 1', ...LAIR, arrived: true });
    sim.addRook({ x: LAIR.x, z: LAIR.z, inCar: 'rookcar' });
    sim.meta.mole = { history: [], accused: null };
    sim.after(0.8, 'line', { who: 'Dispatch', text: 'Rook has been waiting for us at three pickups in a row. Somebody is telling him. Juno, Silk, Mira or Pilar.', kind: 'dispatch' });
    sim.after(8, 'line', { who: 'Dispatch', text: 'I have three lines out tonight. Tell me what to put on each of them, then go and see where he turns up.', kind: 'dispatch' });
    sim.after(9, 'assign');
  },

  onReload(sim, reason) {
    if (reason === 'skip') return;
    const m = M(sim);
    Object.assign(m, { stage: 'brief', plan: {}, order: 0 });
    sim.s.timers = [];
    const h = sim.meta.mole.history;
    const last = h[h.length - 1];
    sim.after(1.4, 'line', { who: 'Dispatch', text: last?.saw ? `He went to ${PICKUPS[last.saw]}. It has not happened any more, but it happened.` : 'He has started the evening again and we did not see where he went. That was a waste of an ending.', kind: 'dispatch' });
    const fits = candidates(h);
    if (h.filter((x) => x.saw).length >= 2 && fits.length === 1) sim.after(5.5, 'deduce');
    else sim.after(5.5, 'assign');
  },

  board(sim) {
    const h = sim.meta.mole?.history || [];
    const m = M(sim);
    const tonight = m.stage === 'assign';
    return {
      rows: LINES.map(([id, name], i) => [name, ...h.map((x) => PICKUPS[x.plan[id]]), ...(tonight ? [m.plan[id] ? PICKUPS[m.plan[id]] : i === m.order ? '?' : ''] : [])]),
      rook: h.map((x) => (x.saw ? PICKUPS[x.saw] : 'not seen')), fits: candidates(h), asking: tonight ? m.order : -1,
    };
  },

  exclusive: (sim) => ['assign', 'deduce'].includes(M(sim).stage),
  actions(sim) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const list = [];
    if (m.stage === 'assign') return Object.entries(PICKUPS).map(([id, name], i) => ({ id: `put:${id}`, label: name, key: String(i + 1) }));
    if (m.stage === 'deduce') return [['juno', "It is Juno's line."], ['silk', "It is Silk's line."], ['mira', "It is Mira's line."], ['pilar', 'It is Pilar.'], ['more', 'One more evening, to be sure.']].map(([id, label], i) => ({ id: `mole:${id}`, label, key: String(i + 1) }));
    if (m.stage === 'raid' && s.people.theo.near && !p.passenger) list.push({ id: 'theoin', label: 'Open the back door for Theo', key: 'E' });
    if (p.passenger === 'theo' && sim.nearPlace('garage', 15) && Math.abs(p.speed) < 1) list.push({ id: 'theoout', label: "Hide Theo in Osei's basement", key: 'E' });
    if (m.stage === 'truck' && m.stop !== undefined && s.cars.garbage && distXZ(p.x, p.z, s.cars.garbage.x, s.cars.garbage.z) < 20) list.push({ id: 'aloud', label: 'Say an address out loud, near the truck', key: 'G' });
    if (m.stage === 'decoy') Object.entries(DECOYS).forEach(([id, name], i) => list.push({ id: `decoy:${id}`, label: `“The pickup is at ${name}.”`, key: String(i + 1) }));
    return list;
  },

  act(sim, id, offered) {
    if (!offered) return false;
    const s = sim.s;
    const m = M(sim);
    const [verb, arg] = id.split(':');
    if (verb === 'put') {
      m.plan[LINES[m.order][0]] = arg;
      m.order++;
      if (m.order < LINES.length) sim.fire('assign');
      else {
        sim.stage('watch');
        sim.meta.mole.history.push({ plan: { ...m.plan }, saw: null });
        sim.out({ type: 'board', ...this.board(sim) });
        const spots = new Set(Object.values(m.plan));
        sim.say('Dispatch', spots.size === 1 ? 'All three lines, same address. He will certainly turn up. We will learn nothing, but we will see him do it.' : 'Going out now. He will drive to the first one he hears. Be somewhere you can see it, or find somebody who was.', { kind: 'dispatch' });
        sim.after(9, 'rookHears');
      }
      return true;
    }
    if (verb === 'mole') return this.name(sim, arg);
    if (verb === 'theoin') {
      s.player.passenger = 'theo';
      Object.assign(s.people.theo, { inCar: 'cab', path: null });
      sim.sfx('door');
      sim.say('Theo', 'Go. Go slowly. Go slowly QUICKLY.');
      return true;
    }
    if (verb === 'theoout') {
      s.player.passenger = null;
      Object.assign(s.people.theo, { inCar: null, out: true });
      s.flags.theoSafe = true;
      m.theo = 'safe';
      sim.say('Osei', 'He can have the cot. I will need a word for "guest", nine letters.');
      sim.cancel('raidArrives');
      sim.stage('decoy');
      sim.after(3, 'line', { who: 'Juno', text: 'He is out? Okay. Okay. Then I am going to have a very loud phone call about a pickup. Where?', kind: 'phone' });
      return true;
    }
    if (verb === 'aloud') {
      m.phoneProof = true;
      sim.note('The phone in the garbage truck is still listening. Rook hears everything said near the handset. Juno was never the leak. Her phone was.', 'phone');
      sim.say('You', 'So the pickup is at Duffy Square. Again. Duffy Square.', { kind: 'you' });
      sim.drive('rookcar', PLACES.duffy.x + 6, PLACES.duffy.z + 14, { max: 18, wrongWay: 1.5, reckless: true });
      sim.after(3, 'line', { who: 'Dispatch', text: 'He just turned round in the middle of the road. He heard you. Through a bin bag.', kind: 'dispatch', important: true });
      sim.after(9, 'line', { who: 'Dispatch', text: 'Then it was the phone. Not her. ...Use it while it still has a battery.', kind: 'dispatch' });
      sim.after(12, 'toDecoy');
      return true;
    }
    if (verb === 'decoy') return this.decoy(sim, arg);
    return false;
  },

  name(sim, who) {
    const s = sim.s;
    const m = M(sim);
    if (who === 'more') {
      m.order = 0;
      m.plan = {};
      sim.fire('assign');
      return true;
    }
    sim.meta.mole.accused = who;
    if (who !== TAPPED) {
      const lines = { silk: 'Silk has heard. He has folded the table. He says he is not angry, and that he will be sending an invoice for not being angry.', mira: 'Mira says if she were leaking she would have done it with better pacing. She has cut you off the request line.', pilar: 'Pilar has no line. She hears everything and she has never told him a thing. She spelled your name right on a cup. That is not a good sign.' };
      sim.say('Dispatch', lines[who], { kind: 'dispatch', important: true });
      s.people[who].trust -= 3;
      s.flags[`accused_${who}`] = true;
      Object.assign(m, { order: 0, plan: {} });
      sim.stage('wrong');
      sim.after(8, 'line', { who: 'Dispatch', text: 'And he is still turning up. So it was not them. Again, please, and look at the table this time.', kind: 'dispatch' });
      sim.after(12, 'assign');
      return true;
    }
    sim.stage('confront');
    sim.bookmark('Juno, at Bluebird');
    sim.say('Dispatch', 'Juno. She is at Bluebird. Think about what you know before you open your mouth. You know which LINE it is.', { kind: 'dispatch', important: true });
    return true;
  },

  decoy(sim, where) {
    const s = sim.s;
    const m = M(sim);
    m.decoy = where;
    sim.stage('lured');
    sim.say(m.theo === 'safe' ? 'Juno' : 'You', `Yes. YES. The pickup is at ${DECOYS[where]}. The BIG one. I am saying it LOUDLY because the line is BAD.`, { loud: true, important: true });
    const at = PLACES[where];
    sim.drive('rookcar', at.x, at.z, { max: 19, wrongWay: 1.5, reckless: true, then: 'atDecoy' });
    sim.mark('truth', `${m.theo === 'safe' ? 'Juno says' : 'You say'} it to a phone he is listening to`, { how: where, trick: 'There was no pickup. There was a brick.' });
    return true;
  },

  greet(sim, p) {
    const m = M(sim);
    if (p.id === 'juno' && m.stage === 'confront') return 'You have a face like a wet receipt. What?';
    if (p.id === 'theo' && m.stage === 'raid') return 'We are closed. The building is closed. I am closed.';
    return null;
  },
  talkOptions(sim, p) {
    const m = M(sim);
    const o = [];
    const add = (text, intent) => o.push({ text, intent: { intent } });
    if (p.id === 'juno' && m.stage === 'confront') {
      add('It is you. You are the leak.', 'accuse');
      add('Somebody is listening to your phone. I do not think it is you.', 'trust');
      add('Where were you when he turned up at the last pickup?', 'alibi');
    }
    if (p.id === 'theo' && m.stage === 'raid') {
      add('The cat was called Receipt.', 'cat');
      add('Your sister sent me. The police are coming up the stairs.', 'sister');
      add('Lift inspection.', 'lift');
    }
    if (['pilar', 'lou', 'guy', 'vane', 'mira', 'kofi', 'winnie', 'brad'].includes(p.id) && m.stage === 'watch') add('Did a man in a red car just turn up here?', 'askRook');
    return o;
  },
  talk(sim, p, i) {
    const s = sim.s;
    const m = M(sim);
    const raw = i.raw.toLowerCase();
    if (i.intent === 'askRook' || (m.stage === 'watch' && i.person === 'rook')) {
      const b = [...p.beliefs].reverse().find((x) => x.kind === 'arrival' && x.via === 'saw');
      if (!b) return 'Red car? Not here. I would have noticed. He does not park, he arrives.';
      this.learnWhere(sim, m.arrivedAt, p.name);
      return `Yes. With my own eyes. He got out, looked at everybody, looked at a bin, and swore at it.`;
    }
    if (p.id === 'juno' && m.stage === 'confront') {
      if (i.intent === 'alibi') return 'Here. With a coffee. With Pilar looking at me. You can ask her, she remembers everything I have ever owed for.';
      if (i.intent === 'accuse' || /you are the leak|it'?s you|traitor|you told him/.test(raw)) {
        s.people.juno.trust -= 4;
        m.phone = 'bin';
        sim.car('garbage', 'garbage', { colour: 'white', x: -92, z: -136, yaw: 1.06, max: 7 });
        sim.drive('garbage', -53, -113, { max: 8, offset: 2, then: 'binCollected' });
        sim.stage('binned');
        s.flags.junoHurt = true;
        return { text: 'Me. Eleven names in my head and you think it is ME. Fine. You want the phone? There. It is in the bin. Everything I have ever said is in the bin. Congratulations.', end: true };
      }
      if (i.intent === 'trust' || /(phone|line).*(tap|bug|listen)|listening|not you|trust you/.test(raw)) {
        s.people.juno.trust += 2;
        sim.stage('raid');
        sim.bookmark('Theo');
        sim.after(165, 'raidArrives');
        sim.note('Juno will stage a loud fake pickup if you get Theo out first. The police are raiding his building on 50th. The cat was called Receipt.', 'theoRaid');
        for (let k = 0; k < 2; k++) sim.police.spawnUnit(PLACES.precinct, { min: 0, max: 90, id: `raid${k}` });
        return { text: 'My phone. My PHONE. I sleep next to that. ...All right. I will read him any address you like, as loud as you like. But the police are going to my brother\'s building tonight because of something I said into it. Get Theo out first. He will not trust you. Tell him the cat was called Receipt.', end: true };
      }
    }
    if (p.id === 'theo' && m.stage === 'raid') {
      if (i.intent === 'cat' || /receipt/.test(raw)) {
        s.people.theo.near = true;
        s.people.theo.trust += 3;
        return { text: 'Receipt. She TOLD you that. Then it is as bad as she said it would be. I have a bag behind the boiler. I have had it there for a year.', end: true };
      }
      if (i.intent === 'sister' || /sister|juno sent/.test(raw)) return 'If my sister sent you, she would have told you what we called the cat.';
      if (i.intent === 'lift' || /lift|inspection/.test(raw)) return 'I AM the lift inspection.';
    }
    return null;
  },

  learnWhere(sim, place, from) {
    const h = sim.meta.mole.history;
    const last = h[h.length - 1];
    if (!last || last.saw || !place) return;
    last.saw = place;
    last.from = from;
    sim.note(`Evening ${h.length}: Rook drove to ${PICKUPS[place]}. ${from === 'you' ? 'You saw it.' : `${from} saw it.`}`, `mole${h.length}`);
    sim.out({ type: 'board', ...this.board(sim) });
  },

  on: {
    line: (sim, d) => sim.say(d.who, d.text, { kind: d.kind, important: d.important }),
    assign(sim) {
      const m = M(sim);
      sim.stage('assign');
      sim.say('Dispatch', `${LINES[m.order][1]}. Where do I say the pickup is?`, { kind: 'dispatch', secs: 8 });
      sim.out({ type: 'board', ...mole.board(sim) });
    },
    rookHears(sim) {
      const m = M(sim);
      const at = PLACES[m.plan[TAPPED]];
      m.arrivedAt = null;
      sim.drive('rookcar', at.x, at.z, { max: 15, wrongWay: 1.8, reckless: true, then: 'rookArrives' });
    },
    rookArrives(sim) {
      const m = M(sim);
      const id = m.plan[TAPPED];
      m.arrivedAt = id;
      rook.outOfCar(sim);
      const at = PLACES[id];
      rook.run(sim, at.x, at.z, 'searches', 4.6);
      sim.minds.happen({ kind: 'arrival', by: 'rook', x: sim.s.cars.rookcar.x, z: sim.s.cars.rookcar.z, see: 45, text: '{who} pulled up in a red car and started looking at people' });
    },
    searches(sim) {
      if (sim.near(rook.get(sim).x, rook.get(sim).z, 60)) sim.say('Rook', 'Where is the courier. There is always a courier.', { loud: true });
      sim.after(17, 'nobody');
    },
    nobody(sim) {
      sim.say('Rook', 'Empty. Reloading.');
      sim.freeze(2.2, 'restart');
    },
    restart: (sim) => sim.reload('He found nobody at the pickup'),
    deduce(sim) {
      sim.stage('deduce');
      sim.out({ type: 'board', ...mole.board(sim) });
      sim.say('Dispatch', 'Two evenings. Only one line was right both times. Which one is he listening to?', { kind: 'dispatch', important: true, secs: 10 });
    },
    binCollected(sim) {
      sim.cue('A garbage truck empties the bin into itself, phone and all.', { important: true });
      sim.sfx('hiss', sim.s.cars.garbage.x, sim.s.cars.garbage.z);
      sim.stage('truck');
      sim.say('Dispatch', 'If it was her, he is deaf now. If it was the phone, he is listening to a garbage truck. Follow it. Say something.', { kind: 'dispatch' });
      sim.after(5, 'truckGoes');
    },
    truckGoes(sim) {
      const stops = [[-128, 217], [110, -20], [-180, -90]];
      const [x, z] = stops[(M(sim).stop = ((M(sim).stop ?? -1) + 1) % stops.length)];
      if (sim.s.cars.garbage) sim.drive('garbage', x, z, { max: 7.5, offset: 2, then: 'truckGoes' });
    },
    toDecoy: (sim) => sim.stage('decoy'),
    raidArrives(sim) {
      const s = sim.s;
      const m = M(sim);
      if (m.theo || s.player.passenger === 'theo') return;
      m.theo = 'taken';
      s.flags.theoTaken = true;
      s.people.theo.out = true;
      s.people.juno.trust -= 5;
      sim.cue('Two police cars outside Theo\'s building. One of them has Theo in it.', { important: true });
      sim.say('Juno', 'You had one thing. You had ONE thing.', { kind: 'phone' });
      sim.after(5, 'line', { who: 'Dispatch', text: 'She has left the phone on the table and gone. It is still listening. You will have to do the talking yourself.', kind: 'dispatch' });
      sim.after(8, 'toDecoy');
    },
    atDecoy(sim) {
      const s = sim.s;
      const m = M(sim);
      if (m.decoy === 'depot') {
        rook.outOfCar(sim);
        sim.minds.happen({ kind: 'collectible', by: 'rook', x: PLACES.depot.x, z: PLACES.depot.z, see: 30, text: '{who} took a parcel marked IMPORTANT from a parking booth and looked delighted' });
        sim.say('Carl', 'He took the parcel. It has a brick in it. He said thank you to the brick.', { kind: 'phone' });
        sim.out({ type: 'missionComplete' });
        sim.sfx('mission_complete');
        sim.mark('rook', 'MISSION COMPLETE', { before: 'He collects the secret package' });
        mole.finish(sim, true);
      } else if (m.decoy === 'precinct') {
        sim.say('Halloran', 'Can I help you, sir? Is that a rocket launcher, sir?', { loud: true });
        m.decoyFailed = true;
        sim.after(3, 'badDecoy', { text: 'He ran into a police station with everything he owns in his hands. Very funny. He has died, he has not saved, and he does not trust that line any more.' });
      } else {
        sim.say('Vane', 'We are not expecting anything tonight. Who told you we were?', {});
        sim.after(3, 'badDecoy', { text: 'He asked Vane about it, and Vane keeps records. Now both of them are wondering who made that call.' });
      }
      return s;
    },
    badDecoy(sim, d) {
      sim.say('Dispatch', d.text, { kind: 'dispatch', important: true });
      mole.finish(sim, false);
    },
    wrap(sim, d) {
      const s = sim.s;
      const m = M(sim);
      const h = sim.meta.mole.history;
      const chain = [
        `You sent different addresses down three lines on ${h.length} evenings and watched where he drove.`,
        'Only Juno\'s phone was right every time. That proves the line is compromised. It does not say who compromised it, or that she knew.',
      ];
      if (s.flags.junoHurt) chain.push('You accused her. She threw the phone away, and he carried on hearing everything near it from inside a garbage truck.');
      else chain.push(m.theo === 'safe' ? 'You trusted her, and got her brother out before the police reached the stairs.' : 'You trusted her, and did not get to her brother in time.');
      chain.push(d.good ? 'He drove to the bus depot, collected a brick, and saved. He thinks he won. Our real pickup was at Bluebird, and nobody was there but us.' : 'The decoy worked as a joke and failed as a decoy. He did not save, so the line is burned and we learned something he did not have to keep.');
      if (s.flags.theoTaken) chain.push('Theo is in custody. That is saved now.');
      sim.finish({ ok: d.good, title: d.good ? 'The Mole' : 'A Very Funny Decoy', how: s.flags.junoHurt ? 'accused' : 'trusted', chain });
    },
  },

  finish(sim, good) {
    sim.stage('done');
    if (good) {
      sim.save('Rook saved');
      sim.say('Dispatch', 'He saved. He is happy. I have never been so pleased to see that man happy.', { kind: 'dispatch', important: true });
    }
    sim.after(5, 'wrap', { good });
  },

  step(sim) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    const r = rook.get(sim);
    // You only know where he went if you were somewhere you could see it.
    if (m.stage === 'watch' && m.arrivedAt && r && !r.out) {
      const d = distXZ(p.x, p.z, r.x, r.z);
      if (d < 75 && !sim.city.vision.wallBetween(p.x, p.z, r.x, r.z)) this.learnWhere(sim, m.arrivedAt, 'you');
    }
    if (m.stage === 'raid' && s.people.theo.near && !p.passenger) {
      const t = s.people.theo;
      if (p.mode === 'cab' && distXZ(p.x, p.z, t.x, t.z) > 9 && !t.path) sim.walk('theo', p.x, p.z, { pace: 2.6 });
    }
    for (const id of ['raid0', 'raid1']) {
      const u = s.cars[id];
      if (u && m.stage === 'raid') sim.police.stepUnits(1 / 30, () => (s.timers.some((t) => t.name === 'raidArrives' && t.at - s.t < 22) ? { x: PLACES.theoFlat.x, z: PLACES.theoFlat.z, speed: 0 } : null));
      if (u) break;
    }
  },
};
