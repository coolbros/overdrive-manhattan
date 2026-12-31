// Morrow FM. Mira can only report what somebody told her, so a caller who misremembers a colour
// puts the wrong colour on the air, and everyone listening now believes it.

import { PLACES } from './places.js';
import { formatClock, nextRandom, pick } from './util.js';

const M = 'Mira';
const L = (who, text) => ({ who, text });

const ADS = [
  [L('Ad', 'Tired of parking? Try Parked. You leave your car with us, and we leave it with somebody else. Parked. It is not here.')],
  [L('Ad', 'Gorman Residential presents The Cupboard. One room. One hook. Views of the other cupboard. From three thousand a month.')],
  [L('Ad', 'Do you suffer from déjà vu? Do you suffer from déjà vu? Ask your doctor about Onceavil. Side effects include surprise.')],
  [L('Ad', 'Pappas Hot Dogs. Everything on it. We have been asked what everything is. We have been asked to stop saying everything.')],
  [L('Ad', 'The Hotel Marlowe. Your room is ready. Your room has always been ready. Please stop asking the porter how.')],
  [L('Ad', 'Big Sal\'s Bail Bonds. You did it. We know you did it. Everyone knows you did it. Now let\'s get you home.')],
  [L('Ad', 'Crowne Insurance now covers theft by the same man up to nine times. Tenth time, that is a friendship.')],
  [L('Ad', 'Introducing Kerb, the app that tells you where the kerb is. Kerb. You are on it. Now you are not.')],
  [L('Ad', 'Bluebird Coffee. We spelled it wrong on purpose.')],
  [L('Ad', 'Starlight Diner: open twenty-four hours, though it often feels like the same one.')],
  [L('Ad', 'Vance Tailoring. People do not see a face. They see a jacket. Be somebody else by Thursday.')],
  [L('Ad', 'Morningside Mattress. Wake up exactly where you left off.')],
  [L('Ad', 'You have been in an accident. You will be in an accident. Pell and Pell, attorneys at law. We saw it coming.')],
  [L('Ad', 'Manhattan Mini-Golf. All eighteen holes are the same hole. Beat your score.')],
  [L('Ad', 'The new Aurelio sedan. Goes from zero to somebody else\'s in four seconds.')],
  [L('Ad', 'Greene Street Gallery invites you to look at a blank wall for forty thousand dollars. Wine is extra.')],
  [L('Ad', 'Tidewater Water. It is water. We have been advised to stop there.')],
  [L('Ad', 'City Harvest Vitamins. Contains iron, zinc, and a sense that you have forgotten something important.')],
  [L('Ad', 'Now hiring: pedestrians. Must be able to walk between two points with conviction. No experience necessary. Previous experience will be reset.')],
];

const CALLERS = [
  [L(M, 'Line two is Gary from Bayside. Gary, I have a mortgage.'), L('Gary', 'The buses, Mira. I counted. There are three. They repaint them round the corner.'), L(M, 'Gary, the city has four thousand buses.'), L('Gary', 'Have you ever seen two at once?'), L(M, 'Every day. They arrive together. It is the only thing they do.')],
  [L(M, 'Gary, briefly.'), L('Gary', 'Pigeons do not blink.'), L(M, 'Thank you, Gary.'), L('Gary', 'I am not saying they are cameras. I am saying ask one.')],
  [L(M, 'Denise in 14C is on the line with a view of everything and a grip on none of it.'), L('Denise', 'It was a blue car, Mira. It was blue, or it was evening.'), L(M, 'What did it do, Denise?'), L('Denise', 'It was parked. But it was parked like it knew something.')],
  [L(M, 'We have an anonymous caller.'), L('Anonymous', 'I do not want to give my name. It is Carl.'), L(M, 'Hello, Carl.'), L('Anonymous', 'If I win the mug, send it to the booth at the bus depot. But do not say it is for me.')],
  [L('Gary', 'Mira, follow-up on the pigeons.'), L(M, 'No.'), L('Gary', 'One blinked.'), L(M, '...Stay on the line, Gary.')],
  [L(M, 'Caller, you are on Morrow FM.'), L('Caller', 'Is that the station?'), L(M, 'It is.'), L('Caller', 'I have been on hold since spring.'), L(M, 'And what was it about?'), L('Caller', 'I think it was about spring.')],
  [L('Denise', 'Fourteen C again. There is a man jumping up the steps instead of walking.'), L(M, 'Is he exercising, Denise?'), L('Denise', 'He is wearing a crown, Mira. Nobody exercises in a crown.')],
  [L(M, 'Brother Ezekiel, you have thirty seconds.'), L('Ezekiel', 'And he shall take the same road, and there shall be a bus upon it, and he shall say: not this time!'), L(M, 'Is that scripture?'), L('Ezekiel', 'Patch four.')],
  [L(M, 'You are on the air.'), L('Harold', 'I would like to report that the six-oh-seven was on time.'), L(M, 'That is not a complaint.'), L('Harold', 'I know. I did not know who else to tell.')],
];

const PANEL = [
  [L('Preston', 'Taxi crime is up. In my day a cabbie knew his place, which was in front, facing forwards.'), L('Dolores', 'Preston, you have never been in a cab. You have been in an argument that was moving.')],
  [L('Preston', 'What we are seeing on Broadway is the decline of a civilisation.'), L('Dolores', 'What we are seeing on Broadway is a bus, sideways.')],
  [L('Dolores', 'If a man steals the same car every night, at what point is it a commute?'), L('Preston', 'When he pays for parking, Dolores. That is what separates us from animals.')],
  [L('Preston', 'I blame the glasses. Young people wearing glasses at night.'), L('Dolores', 'Those are for seeing, Preston.'), L('Preston', 'Seeing what? That is my question to the mayor.')],
  [L('Dolores', 'Can we discuss why the police only ever arrive in threes?'), L('Preston', 'Efficiency.'), L('Dolores', 'And then vanish if you wait in an alley?'), L('Preston', 'Trust. It is called trust.')],
  [L('Preston', 'Kindness to strangers is how this city gets robbed.'), L('Dolores', 'You held a door for me in 1994.'), L('Preston', 'And look what happened.')],
  [L(M, 'Tonight\'s question for the panel: is the mysterious rise in taxi-related crime a sign of moral collapse?'), L('Preston', 'Yes.'), L('Dolores', 'It is a sign that somebody is counting taxis.')],
];

const IDLE = [
  [L(M, 'This is Morrow FM. The time is exactly {time}, and I want you to remember that I said so.')],
  [L(M, 'It is a hot blue evening, the pavements are wet and nobody can tell me when it rained.')],
  [L(M, 'If you are driving, both hands. If you are being driven, look at the driver. Somebody should.')],
  [L(M, 'That was a song. Here is another one. They get closer together the longer you listen.')],
  [L(M, 'You are listening to Morrow FM. We do not have a helicopter. We have Denise.')],
  [L(M, 'And a reminder that this station reports rumours. For facts, look out of the window, and do not trust that either.')],
];

// Things worth knowing, said as if they are not.
const USEFUL = [
  { id: 'theatre', lines: [L(M, 'Theatre news: the Rodgers comes down at ten thirty. Four hundred people, one kerb. If you want to disappear, buy a programme.')] },
  { id: 'truck', lines: [L('Caller', 'Every Tuesday there is a truck parked in front of the bank camera. Every Tuesday. I pay taxes.'), L(M, 'And what does the camera see, caller?'), L('Caller', 'A truck!')] },
  { id: 'lights', lines: [L(M, 'Otis from Signals wants me to tell you the lights change every thirty-six seconds and that pressing the button does nothing. Good night, Otis.')] },
  { id: 'kneel', lines: [L(M, 'Lorraine on the M7 kneels at Duffy for four seconds. If you are filming the bank, that is four seconds of bus. Sorry, Lou.')] },
  { id: 'porter', lines: [L(M, 'A porter at a hotel I will not name has his cigarette at a quarter past ten. The staff door has a phone book in it. I mention this only for the phone book.')] },
  { id: 'crown', lines: [L('Caller', 'There is a man who picks up anything that glows. I dropped a bicycle light and he crossed four lanes.'), L(M, 'Did you get it back?'), L('Caller', 'He said a number out loud and left.')] },
  { id: 'garage', lines: [L(M, 'Osei on 44th is stuck on seven across. "Leaves as something else." If you change cars there tonight, help the man.')] },
];

const JAM = ['what the NYPD is generously describing as an unconventional parking manoeuvre', 'what a police spokesman called "a vehicle, expressing itself"', 'a collision the city would like you to think of as modern art'];

export const freshRadio = () => ({ on: true, nextAt: 14, queue: [], used: [], reported: [], turn: 0, said: 0 });

export function createRadio(sim) {
  const S = () => sim.s;
  const R = () => S().radio;

  function broadcast(kind, lines, extra = {}) {
    const time = formatClock(S().clock);
    const out = lines.map((l) => ({ ...l, text: l.text.replaceAll('{time}', time) }));
    R().said++;
    sim.out({ type: 'radio', kind, lines: out, ...extra });
    const length = out.reduce((n, l) => n + 1.6 + l.text.length * 0.062, 0);
    R().nextAt = S().t + length + (kind === 'news' ? 5 : 9) + nextRandom(S()) * 8;
  }
  const queue = (seconds, kind, lines, extra = {}) => R().queue.push({ at: S().t + seconds, kind, lines, extra });

  // Pick something that has not been on tonight. Memory is kept across reloads by not being perfect.
  function fresh(list, name) {
    const r = R();
    const open = list.map((_, i) => i).filter((i) => !r.used.includes(`${name}${i}`));
    if (!open.length) r.used = r.used.filter((u) => !u.startsWith(name));
    const i = pick(S(), open.length ? open : list.map((_, k) => k));
    r.used.push(`${name}${i}`);
    return list[i];
  }

  function step() {
    const s = S();
    const r = R();
    if (!r.on || s.mission?.quietRadio || s.t < r.nextAt) return;
    const due = r.queue.findIndex((q) => q.at <= s.t);
    if (due >= 0) {
      const [q] = r.queue.splice(due, 1);
      if (q.extra.belief) spreadOnAir(q.extra.belief, q.extra.caller);
      broadcast(q.kind, q.lines, { reactive: true });
      return;
    }
    const kind = ['idle', 'ad', 'caller', 'useful', 'panel', 'ad'][r.turn++ % 6];
    if (kind === 'ad') broadcast('ad', fresh(ADS, 'ad'));
    else if (kind === 'caller') broadcast('caller', fresh(CALLERS, 'ca'));
    else if (kind === 'panel') broadcast('panel', fresh(PANEL, 'pa'));
    else if (kind === 'useful') broadcast('useful', fresh(USEFUL, 'us').lines);
    else broadcast('idle', fresh(IDLE, 'id'));
  }

  // Somebody rings the station with their version. It goes out exactly as wrong as they remember it.
  function tip(belief, callerId) {
    const s = S();
    if (!belief.eventId || R().reported.includes(belief.eventId)) return;
    R().reported.push(belief.eventId);
    const caller = s.people[callerId];
    const car = [belief.colour, belief.vehicle === 'taxi' ? 'cab' : belief.vehicle].filter(Boolean).join(' ');
    const where = belief.place || 'midtown';
    const lines = [L(M, `Unconfirmed, which is my favourite kind. ${caller ? `${caller.name} says` : 'A caller says'} there was ${NEWS[belief.kind] || 'an incident'} at ${where}${car ? `, and it involved a ${car}` : ''}.`)];
    if (belief.heading) lines.push(L(M, `Last seen heading ${belief.heading}. If you are heading ${belief.heading}, stop looking guilty.`));
    queue(6, 'news', lines, { belief, caller: callerId });
  }
  const NEWS = { swap: 'something passed between two people that should not have been', theft: 'a car taken', robbery: 'a robbery', crash: 'a crash', ram: 'a collision with a police car', sabotage: 'somebody lying under a vehicle, not fixing it', shots: 'shooting', jailbreak: 'a disagreement about who was under arrest' };

  function spreadOnAir(belief, callerId) {
    const s = S();
    const heard = { ...belief, caller: callerId };
    const mira = s.people.mira;
    if (mira) sim.minds.tell(callerId, 'mira', heard, 'told');
    for (const p of Object.values(s.people)) {
      if (p.id === callerId || p.id === 'mira' || p.id === 'rook' || p.out) continue;
      if (nextRandom(s) < (p.job === 'police officer' ? 0.9 : 0.22)) sim.minds.tell('mira', p.id, { ...heard, hops: belief.hops + 1 }, 'radio');
    }
    if (belief.vehicle) s.police.leads.push({ t: s.t, from: 'mira', via: 'radio', kind: belief.kind, vehicle: belief.vehicle, colour: belief.colour, plate: null, who: null, place: belief.place, eventId: belief.eventId, mistaken: belief.mistaken || false });
  }

  function onEvent(e) {
    const s = S();
    if (e.kind === 'crash' && e.big) queue(9, 'news', [L(M, `Traffic on ${e.street || 'Broadway'} remains stationary after ${pick(s, JAM)}.`)]);
    if (e.kind === 'robbery') queue(26, 'news', [L(M, `The bank on 47th has been robbed. Again. Guy Pruitt, the teller, described the evening as "smooth".`), L(M, 'If you were in the queue, you are still in the queue.')]);
    if (e.kind === 'collectible') queue(20, 'caller', [L('Denise', 'A man in a crown just climbed a bin to pick up something glowing.'), L(M, 'And did he say anything?'), L('Denise', '"Forty-one of a hundred." Then he looked sad.')]);
    if (e.kind === 'delivered') queue(12, 'news', [L(M, 'A private buyer at One Astor is said to be very pleased with something. In my experience that means nobody has read it.')]);
    if (e.kind === 'arrest') queue(3, 'news', e.lines);
  }

  // After a reload, nobody at the station can explain why they feel they have done this before.
  function onReload() {
    if (nextRandom(S()) < 0.5) queue(18, 'idle', [L(M, pick(S(), ['I have a strong feeling I have already read this. Moving on.', 'Have I done the weather? I feel like I have done the weather. It was the same weather.', 'My producer says I am repeating myself. My producer says I am repeating myself.']))]);
  }

  return { step, tip, onEvent, onReload, broadcast, queue, line: L, place: (id) => PLACES[id].name };
}

export const RADIO_LIBRARY = { ADS, CALLERS, PANEL, IDLE, USEFUL };
