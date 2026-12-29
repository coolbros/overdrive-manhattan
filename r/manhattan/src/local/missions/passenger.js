// The Passenger. A drive across town with somebody who knows more than she should, and says one
// thing that only makes sense if she remembers an evening that no longer happened.

import { distXZ, formatClock } from '../util.js';

const M = (sim) => sim.s.mission;
const HOTEL = { x: -203, z: -14.5, yaw: 0 };

// What she says, in order. Each beat waits for you to have been driving for a while.
const BEATS = [
  { at: 5, say: 'Grand Central, please. Whichever way you like. I am told you people have opinions.', options: [
    ['Forty-second is quicker. Everybody takes Forty-second.', -6, 'A cabbie with an opinion about Forty-second'], ['Is somebody meeting you?', 5, 'Asking who is meeting her'], ['(Nod.)', -2, null]] },
  { at: 20, say: 'Long night? You have the look of somebody who has done this street before.', options: [
    ['Fifteen years. They all look the same by now.', -8, 'Fifteen years of the same streets'], ['Not tonight I have not.', 9, 'A careful answer to an ordinary question'], ['Have you? Done this street before?', 6, 'Turning the question round']] },
  { at: 36, tell: 'In the mirror she turns and looks through the back window. Then she does it again.', say: 'I only landed this morning. I do not know the city at all.', options: [
    ['First time? You want the bridge at night. Tourists love the bridge.', -7, 'Offering a tourist the bridge'], ['You asked the porter for his staff door.', 16, 'Knowing about the staff door'], ['Where from?', -1, null]] },
  { at: 52, bern: true },
  { at: 68, say: null, slip: true },
  { at: 88, tell: 'There is a folder on her knee. The top sheet has your plate on it.', say: 'Do you ever feel followed, driving about?', options: [
    ['Only by the taxi commission.', -9, 'The taxi commission joke'], ['There has been a black car behind us since the hotel.', 14, 'Spotting the tail out loud'], ['Should I?', 5, 'Asking her whether he should worry']] },
  { at: 106, tell: 'She counts something on her fingers, runs out of fingers, and writes a number on the folder.', say: 'We are nearly there. It has been a pleasure to be driven by somebody so unsurprised.', options: [
    ['That is the job, lady.', -6, 'That is the job'], ['How do you remember the bus?', 'confront', null], ['What is the number on the folder?', 22, 'Reading her folder in the mirror']] },
];

export const passenger = {
  title: 'The Passenger',
  brief: 'Pick up a fare at the Hotel Marlowe. She identified you. She does not know that we know.',

  start(sim) {
    const s = sim.s;
    s.rate = 1.2;
    s.clock = 22 * 60 + 2;
    Object.assign(s.player, { x: -167, z: -258, yaw: -1.1, speed: 0, mode: 'cab', locked: false, lightOn: true, cover: 'taxi', passenger: null });
    const e = sim.city.streets.nearestEdge(-150, 13);
    Object.assign(s.player, { x: e.x, z: e.z, yaw: -2.05 });
    Object.assign(s.player, { vehicle: { id: 'cab', kind: 'taxi', colour: 'yellow', plate: '7K61' } });
    s.cab = { x: s.player.x, z: s.player.z, yaw: s.player.yaw };
    Object.assign(M(sim), { stage: 'pickup', ride: 0, beat: 0, asked: null, facts: [], reacted: false, off: 0 });
    Object.assign(s.people.calder, { out: false, busy: true, x: HOTEL.x, z: HOTEL.z, yaw: 2.6 });
    sim.after(1, 'line', { who: 'Dispatch', text: 'There was one witness on your last receipt. Her name is Ines Calder. She is in room 614 of the Marlowe, and she has just asked for a cab.', kind: 'dispatch' });
    sim.after(8.5, 'line', { who: 'Dispatch', text: 'She knows who you are. She does not know that you know. Be a cab driver. Find out what else she knows.', kind: 'dispatch' });
  },
  // Rook is not playing tonight. Nothing you do on this drive will be undone.
  onReload() {},
  watchers: (sim) => (M(sim).stage === 'ride' ? [] : []),

  suspicion: (sim) => sim.cover.of('calder'),
  onSuspicion(sim, id, level, before) {
    if (id !== 'calder') return;
    const m = M(sim);
    if (level === 'WATCHED' && before === 'NOTICED') sim.cue('She stops looking out of the window and starts looking at the mirror.');
    if (level === 'MADE' && m.stage === 'ride') sim.fire('getsOut');
  },

  // The thing that never happened. It has to be something from a timeline that was actually reverted.
  slipLine(sim) {
    const t = sim.meta.timelines.filter((x) => x.mission === 'wrongFare').pop();
    if (t && /broken seal/.test(t.reason)) return { text: 'It reminds me of that business at One Astor. The gentleman with the broken seal. He was so cross.', truth: 'Rook was refused at One Astor over a broken seal, in an evening that was reloaded.' };
    if (t && /wrecked|boxed/.test(t.reason)) return { text: 'At least nobody has been chased into a wall tonight. That red car. Such a noise.', truth: 'The red car was wrecked in an evening that was reloaded.' };
    if (t && /switch/.test(t.reason)) return { text: 'You have quick hands on the gears. You want to be careful who is watching when you use them at café tables.', truth: 'Rook saw you at the café table in an evening that was reloaded.' };
    return { text: 'I still think about that cab. The one that hit the bus on 44th.', truth: 'The cab hit the bus at 8:14. Then the evening started again, and it did not.' };
  },

  actions(sim) {
    const m = M(sim);
    const s = sim.s;
    const p = s.player;
    const list = [];
    if (m.stage === 'pickup' && p.mode === 'cab' && Math.abs(p.speed) < 1 && distXZ(p.x, p.z, HOTEL.x, HOTEL.z) < 14) list.push({ id: 'open', label: 'Let her in', key: 'E', big: true });
    if (m.asked) m.asked.options.forEach(([text], i) => list.push({ id: `say:${i}`, label: text, key: String(i + 1) }));
    if (m.stage === 'ride' && Math.abs(p.speed) < 1.5) {
      if (sim.nearPlace('grandCentral', 60)) list.push({ id: 'drop:gct', label: 'Drop her at Grand Central', key: 'E', big: true });
      else if (sim.nearPlace('garage', 24)) list.push({ id: 'drop:garage', label: "Take her into Osei's garage", key: 'E' });
      else if (sim.nearPlace('duffy', 40)) list.push({ id: 'drop:duffy', label: 'Drop her on Duffy Square, in front of Lou\'s camera', key: 'E' });
    }
    return list;
  },
  act(sim, id, offered) {
    if (!offered) return id === 'exit' && M(sim).stage === 'ride';
    const s = sim.s;
    const m = M(sim);
    if (id === 'exit' && m.stage === 'ride') {
      sim.say('Calder', 'Are we there? This does not look like there.');
      return true;
    }
    if (id === 'open') {
      const c = s.people.calder;
      Object.assign(c, { inCar: 'cab', path: null });
      s.player.passenger = 'calder';
      s.player.lightOn = false;
      sim.stage('ride');
      sim.sfx('door');
      const behind = sim.city.streets.nearestEdge(-262, -46);
      sim.car('tail', 'suv', { colour: 'black', plate: 'HTL 614', x: behind.x, z: behind.z, yaw: -2, max: 15 });
      sim.cover.add('calder', 22, null);
      m.rideFrom = s.t;
      return true;
    }
    if (id.startsWith('say:')) {
      const o = m.asked.options[Number(id.slice(4))];
      this.answer(sim, o, m.asked);
      return true;
    }
    if (id.startsWith('drop:')) return this.drop(sim, id.slice(5));
    return false;
  },

  answer(sim, [text, effect, why], q) {
    const m = M(sim);
    m.asked = null;
    sim.cancel('noAnswer');
    if (!text.startsWith('(')) sim.say('You', text, { kind: 'you' });
    if (effect === 'confront') return this.confront(sim);
    if (typeof effect === 'number') sim.cover.add('calder', effect, why);
    const r = q.replies?.[text];
    if (r) sim.after(2.6, 'line', { who: 'Calder', text: r });
    return null;
  },

  confront(sim) {
    const m = M(sim);
    m.confronted = true;
    m.knows = 'both';
    sim.note('Calder remembers reloads. She has counted 905. Bern has counted 904.', 'calder');
    sim.after(2, 'line', { who: 'Calder', text: '...The bus. Yes. I wondered which of us would go first.', important: true });
    sim.after(7, 'line', { who: 'Calder', text: 'Nine hundred and five. Bernadette will tell you nine hundred and four. Ask her about the one she is leaving out.', important: true });
    sim.after(14, 'line', { who: 'Calder', text: 'I do not work for the men with the crowns. I work for whoever puts the buses back.' });
  },

  drop(sim, where) {
    const s = sim.s;
    const m = M(sim);
    m.dropped = where;
    const c = s.people.calder;
    s.player.passenger = null;
    Object.assign(c, { inCar: null, x: s.player.x + Math.cos(s.player.yaw) * -2.4, z: s.player.z + Math.sin(s.player.yaw) * 2.4 });
    const kerb = sim.city.resolveCircle(c.x, c.z, 0.7);
    Object.assign(c, { x: kerb.x, z: kerb.z });
    sim.sfx('door');
    sim.stage('done');
    const calm = sim.cover.of('calder') < 60;
    if (where === 'garage') {
      sim.say('Calder', m.confronted ? 'A basement. Good. I was worried you would be sentimental about it.' : 'This is not Grand Central. ...Oh, well done. I had you down as the furniture.', { important: true });
      m.knows = 'both';
    } else if (m.confronted) sim.say('Calder', 'Keep the change. I expect you will get it back.', { important: true });
    else if (calm) sim.say('Calder', 'Thank you. You know, for a moment there I thought you were somebody.', { important: true });
    else sim.say('Calder', 'You are very good at the traffic. You are less good at the mirror.', { important: true });
    m.fooled = calm && !m.confronted && where !== 'garage';
    m.ended = where;
    sim.mark('rook', m.fooled ? 'JUST A CAB DRIVER' : 'SHE SAW YOU LOOK', { by: 'calder', name: 'Calder', before: 'Ms. Calder takes a cab' });
    sim.after(6, 'wrap');
    return true;
  },

  on: {
    line: (sim, d) => sim.say(d.who, d.text, { kind: d.kind, important: d.important }),
    noAnswer(sim) {
      const m = M(sim);
      if (!m.asked) return;
      const slip = m.asked.slip;
      m.asked = null;
      if (slip) sim.cover.add('calder', 7, 'Went very quiet at exactly the wrong moment');
    },
    getsOut(sim) {
      const m = M(sim);
      const s = sim.s;
      if (m.stage !== 'ride') return;
      sim.stage('done');
      m.ended = 'left';
      m.knows = 'her';
      s.player.passenger = null;
      Object.assign(s.people.calder, { inCar: null, out: true });
      s.flags.calderKnows = true;
      if (!s.police.plates.includes('7K61')) s.police.plates.push('7K61');
      sim.sfx('door');
      sim.cue('She opens the door while you are still moving and steps out as if you were not.', { important: true });
      sim.say('Calder', 'You looked in that mirror before I did. Good night, Seven-Kilo-Six-One.', { important: true });
      sim.after(6, 'wrap');
    },
    wrap(sim) {
      const s = sim.s;
      const m = M(sim);
      const eyes = s.cover.eyes.calder?.reasons || [];
      const sum = new Map();
      for (const x of eyes) sum.set(x.why, (sum.get(x.why) || 0) + x.amount);
      const whys = [...sum].map(([why, amount]) => ({ why, amount }));
      const worst = whys.filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 2);
      const best = whys.filter((x) => x.amount < 0).sort((a, b) => a.amount - b.amount)[0];
      const chain = m.slip ? [`She mentioned something that did not happen. ${m.slip.truth}`, 'So she remembers reloads, as you do, and she let you see it on purpose or by accident. You still do not know which.'] : ['She got out before she said the thing she got in to say.'];
      if (m.sawTail) chain.push('The black car behind you was hers. It was not there to stop you. It was there to see whether you would notice it.');
      if (worst.length) chain.push(`What made her look at you: ${worst.map((w) => w.why.toLowerCase()).join('; ')}.`);
      if (best) chain.push(`What made her stop: ${best.why.toLowerCase()}.`);
      chain.push(m.fooled ? 'She left believing she had been driven across town by a cab driver.' : m.knows === 'both' ? 'Now you both know. She counted 905 reloads. Bern says 904.' : m.knows === 'her' ? 'She has written your plate down. The police will be hearing about it.' : 'She left with a question about you.');
      s.flags.calderFooled = Boolean(m.fooled);
      sim.finish({ ok: m.fooled || m.knows === 'both', title: m.fooled ? 'The Passenger' : m.knows === 'both' ? 'Nine Hundred and Five' : 'Seen in the Mirror', how: m.ended, chain });
    },
  },

  talk: () => null,

  step(sim, dt) {
    const s = sim.s;
    const m = M(sim);
    const p = s.player;
    if (m.stage !== 'ride') return;
    const c = s.people.calder;

    // The black car keeps a polite distance, through every turn you make.
    const tail = s.cars.tail;
    if (tail) {
      m.tailIn = (m.tailIn ?? 0) - dt;
      const d = distXZ(tail.x, tail.z, p.x, p.z);
      if (m.tailIn <= 0) {
        m.tailIn = 1.4;
        if (d > 32) sim.drive('tail', p.x - Math.sin(p.yaw) * 20, p.z - Math.cos(p.yaw) * 20, { max: d > 90 ? 20 : 14, wrongWay: 2.5, offset: 1.4 });
        else tail.arrived = true;
      }
      const behind = (tail.x - p.x) * Math.sin(p.yaw) + (tail.z - p.z) * Math.cos(p.yaw) < 0;
      if (p.mirror && behind && d < 80 && !sim.city.vision.wallBetween(p.x, p.z, tail.x, tail.z)) {
        m.tailLook = (m.tailLook || 0) + dt;
        if (m.tailLook > 2.5 && !m.sawTail) {
          m.sawTail = true;
          sim.note(`A black car, plate HTL 614, has been behind you since the Marlowe. Her room number is 614.`, 'tail');
        }
      }
    }

    // Driving is a kind of talking. She notices the parts that are not ordinary.
    const v = Math.abs(p.speed);
    if (v > 19) {
      if (!m.fastSaid) sim.cue('She looks at the speedometer, and then at you. Cabs do not usually go this fast.');
      m.fastSaid = true;
      sim.cover.add('calder', 5 * dt, 'Driving as if somebody was behind you');
    }
    else if (v > 4 && v < 14) sim.cover.add('calder', -0.55 * dt, 'Unremarkable driving');
    if (p.mirror) {
      m.mirrorFor = (m.mirrorFor || 0) + dt;
      if (m.mirrorFor > 4 && !m.mirrorSaid) {
        m.mirrorSaid = true;
        sim.cue('You have been looking at her for a while. She is looking back.', { important: true });
      }
      if (m.mirrorFor > 6.5) sim.cover.add('calder', 4 * dt, 'Watching her in the mirror for too long');
    } else m.mirrorFor = 0;
    if (m.slipAt && !m.reacted && s.t - m.slipAt < 3 && m.lastV - v > 5) {
      m.reacted = true;
      sim.cover.add('calder', 17, 'Braking when she mentioned it');
      sim.cue('Your foot found the brake before you did. She noticed.');
    }
    m.vClock = (m.vClock || 0) + dt;
    if (m.vClock > 0.8) {
      m.vClock = 0;
      m.lastV = v;
    }

    if (v > 2 || m.asked) m.ride += dt;
    const b = BEATS[m.beat];
    if (b && m.ride >= b.at && !m.asked && !m.confronted) {
      m.beat++;
      if (b.tell && p.mirror) {
        sim.cue(b.tell, { important: true });
        m.facts.push(b.tell);
      } else if (b.tell) sim.cue('Something moves in the mirror.');
      if (b.bern) {
        sim.say('Dispatch', 'Seven-Kilo-Six-One, are you carrying anything heavy tonight?', { kind: 'dispatch', important: true });
        m.asked = { options: [['Just the one bag, dispatch.', -4, 'Cab talk with dispatch'], ['Yes. She has a folder with my name in it.', 26, 'Reporting on her over an open radio'], ['Traffic is light.', -2, null]], replies: { 'Just the one bag, dispatch.': 'I do not have a bag.', 'Traffic is light.': 'Is that a code? I do love a code.' } };
      } else if (b.slip) {
        m.slip = passenger.slipLine(sim);
        m.slipAt = s.t;
        sim.mark('truth', 'She remembers an evening that never happened', { how: 'slip', trick: 'Only somebody who remembers reloads could know that.' });
        sim.say('Calder', m.slip.text, { important: true, secs: 9 });
        sim.sfx('static');
        const bus = /44th/.test(m.slip.text);
        m.asked = { slip: true, options: [[bus ? 'What bus?' : 'I must have missed that.', -10, 'Not knowing about something that did not happen'], ['That did not happen.', 24, 'Knowing for certain that it did not happen'], ['(Keep your eyes on the road.)', 4, 'Saying nothing at all']], replies: { 'What bus?': 'Never mind. I must be thinking of another city.', 'I must have missed that.': 'Yes. I expect everybody did.', 'That did not happen.': 'No. It did not, did it.' } };
        sim.note(`Calder said: “${m.slip.text}” ${m.slip.truth}`, 'slip');
      } else {
        sim.say('Calder', b.say, { important: true });
        m.asked = { options: b.options };
      }
      sim.after(13, 'noAnswer');
      sim.face('calder', p.x, p.z, 3);
    }
    if (!m.warned && m.ride > 130 && !sim.nearPlace('grandCentral', 160)) {
      m.warned = true;
      sim.say('Calder', `It is ${formatClock(s.clock)}. We have passed that theatre before.`);
      sim.cover.add('calder', 10, 'Going round in circles');
    }
    Object.assign(c, { x: p.x, z: p.z });
  },
};
export { BEATS };

