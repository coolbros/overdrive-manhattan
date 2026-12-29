// Conversation. You can type anything; it is read as one of a small set of intentions, the engine
// decides what is true and what is possible, and only then does somebody find words for it.
// A language model can supply better words or a better reading, but never a different outcome.

import { HOODS, PLACES } from './places.js';
import { RESIDENTS, RESIDENT_BY_ID } from './residents.js';
import { clamp, formatClock, nextRandom, pick, shortName } from './util.js';

const PLACE_WORDS = [
  ['grandCentral', /grand central|the station|\bgct\b/], ['bluebird', /bluebird|coffee (shop|place)/], ['duffy', /duffy|the busker/], ['astor', /astor/], ['bank', /\bbank\b/],
  ['bryant', /bryant/], ['diner', /diner|starlight/], ['wallStreet', /wall st/], ['soho', /soho|gallery|greene/], ['chinatown', /chinatown|tea house|doyers/], ['centralPark', /central park/],
  ['marlowe', /marlowe|the hotel/], ['playwright', /playwright|the bar\b|the pub/], ['garage', /garage/], ['precinct', /precinct|police station/], ['newsstand', /news ?stand/], ['studio', /studio|morrow|radio station/],
  ['theoFlat', /theo'?s (building|place|flat|apartment)/], ['cart', /hot ?dog/], ['laundry', /laund/], ['silks', /silk'?s|folding table/], ['rodgers', /rodgers|theatre|theater/], ['depot', /depot/], ['timesSquare', /times square/],
];
const NUMBER = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40 };

export const INTENTS = ['greet', 'bye', 'thanks', 'ask_seen', 'ask_source', 'ask_person', 'ask_asking', 'claim_kin', 'claim_job', 'admit', 'ask_meet', 'ask_quiet', 'ask_secret', 'ask_want', 'offer_money', 'spread', 'warn', 'insult', 'offer_ticket', 'ask_help', 'refuse', 'agree', 'small', 'unknown'];

export function parse(raw, clock = 1214) {
  const text = ` ${raw.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ')} `;
  const out = { intent: 'unknown', raw, person: null, place: null, at: null, amount: null };
  for (const r of RESIDENTS) if ([...(r.aliases || []), r.name.toLowerCase()].some((a) => new RegExp(`\\b${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(text))) out.person = r.id;
  if (/upstairs/.test(text)) out.person = 'nadia';
  if (/\b(crown|king|rook)\b/.test(text)) out.person = 'rook';
  for (const [id, re] of PLACE_WORDS) if (re.test(text)) { out.place = id; break; }
  out.at = parseTime(text, clock);
  const money = text.match(/\$ ?(\d+)|(\d+|ten|twenty|thirty|forty|fifty|sixty|hundred) (dollars|bucks)/);
  if (money) out.amount = Number(money[1] || money[2]) || { ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100 }[money[2]] || 20;
  const has = (re) => re.test(text);
  const kin = text.match(/\b(?:i'?m|i am|as) (?:actually |also )?(?:her|his|their|\w+'s) (other )?(brother|sister|cousin|husband|wife|father|mother|son|daughter|uncle|aunt)/);
  if (kin) Object.assign(out, { intent: 'claim_kin', kin: kin[2], other: Boolean(kin[1]) });
  else if (has(/other (brother|sister)/)) Object.assign(out, { intent: 'claim_kin', kin: text.match(/other (brother|sister)/)[1], other: true });
  else if (has(/transfer ticket|take this ticket|hold (on to )?this ticket/)) out.intent = 'offer_ticket';
  else if (has(/\bmeet (me|you|up)?|see (me|you) at|be at .* at\b/) && (out.place || out.at !== null)) out.intent = 'ask_meet';
  else if (has(/don'?t (tell|mention|say)|keep (this|it|that) (quiet|between|to yourself)|you (didn'?t|never) s(ee|aw) (me|anything)|say nothing|forget you saw/)) out.intent = 'ask_quiet';
  else if (has(/tell (everyone|people|them|the radio|mira)|spread|it was a (blue|black|white|green|red|grey)|if anyone asks/)) {
    out.intent = 'spread';
    out.colour = text.match(/\b(blue|black|white|green|red|grey)\b/)?.[1] || null;
    out.vehicle = text.match(/\b(sedan|van|bus|taxi|cab|suv|bike)\b/)?.[1]?.replace('cab', 'taxi') || null;
  } else if (has(/(anyone|anybody|someone|somebody).*(asking|looking|come|been)/)) out.intent = 'ask_asking';
  else if (has(/who (told|said)|how (do|did) you (know|hear)|where did you hear|are you sure|did you see (it|that) yourself/)) out.intent = 'ask_source';
  else if (has(/(what|did|have) (did |you )?(you )?(see|seen|saw|hear|heard|notice)|what happened|see anything|anything (odd|strange|unusual)|what'?s going on/)) out.intent = 'ask_seen';
  else if (has(/secret|hiding|not telling me|what aren'?t you/)) out.intent = 'ask_secret';
  else if (has(/what do you (want|need)|can i (help|do anything)|do you need/)) out.intent = 'ask_want';
  else if (has(/i(?:'?m| am) (a |an |with the |from the )?(reporter|journalist|police|cop|officer|detective|courier|doctor|inspector|cab|taxi)/)) Object.assign(out, { intent: 'claim_job', job: text.match(/reporter|journalist|police|cop|officer|detective|courier|doctor|inspector|cab|taxi/)[0] });
  else if (has(/investigat|the truth is|to be honest|i lied|i(?:'?m| am) not (really|actually)|confess/)) out.intent = 'admit';
  else if (has(/watch out|be careful|you'?re in danger|(going|about) to (rob|steal|kill)|he'?ll (rob|steal)|being (watched|followed)|following you|watching you/)) out.intent = 'warn';
  else if (out.amount && has(/here|take|for you|offer|give you|worth/)) out.intent = 'offer_money';
  else if (has(/\bhelp me|i need (you|your|a favour|a favor)|could you|would you|can you|please\b/)) out.intent = 'ask_help';
  else if (has(/\b(idiot|stupid|liar|shut up|moron|clown)\b/)) out.intent = 'insult';
  else if (out.person && has(/\?|who|where|what|know|tell me|about|seen/)) out.intent = 'ask_person';
  else if (has(/^ ?(hi|hey|hello|evening|good evening|yo)\b/)) out.intent = 'greet';
  else if (has(/\b(bye|goodbye|see you|take care|i have to go|gotta go)\b/)) out.intent = 'bye';
  else if (has(/\bthank|cheers\b/)) out.intent = 'thanks';
  else if (has(/^ ?(yes|yeah|ok|okay|sure|deal|agreed|fine)\b/)) out.intent = 'agree';
  else if (has(/\bweather\b/)) out.intent = 'small';
  else if (has(/^ ?(no|nope|never|forget it)\b/)) out.intent = 'refuse';
  else if (has(/how are you|weather|traffic|nice|busy|tonight|city|work/)) out.intent = 'small';
  else if (out.person) out.intent = 'ask_person';
  return out;
}

function parseTime(text, clock) {
  if (/midnight/.test(text)) return 1440;
  if (/\bnoon\b/.test(text)) return 720;
  const rel = text.match(/in (an|a|\d+|\w+) (hour|minute|min)/);
  if (rel) {
    const n = rel[1] === 'an' || rel[1] === 'a' ? 1 : Number(rel[1]) || NUMBER[rel[1]];
    if (n) return clock + n * (rel[2] === 'hour' ? 60 : 1);
  }
  const m = text.match(/\bat (\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/) || text.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/) || text.match(/\b(\d{1,2})()\s*(am|pm)\b/);
  const word = text.match(/\bat (one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/);
  if (!m && !word) return null;
  let h = m ? Number(m[1]) : NUMBER[word[1]];
  const min = m ? Number(m[2] || 0) : 0;
  if (h > 23 || min > 59) return null;
  const half = m?.[3];
  if (half === 'pm' && h < 12) h += 12;
  else if (half === 'am' && h === 12) h = 0;
  else if (!half && h <= 12) {
    // Assume they mean the next time the clock says that.
    const now = clock % 1440;
    const options = [h % 12, (h % 12) + 12].map((x) => x * 60 + min).map((x) => (x <= now ? x + 1440 : x));
    return Math.min(...options);
  }
  const v = h * 60 + min;
  return v < clock % 1440 ? v + 1440 : v;
}

const VOICE_FILLER = {
  dry: ['Mm.', 'If you say so.', 'That is certainly a sentence.'], loud: ['WHAT? Say it by the onions!', 'I hear you, everybody hears you!'], cold: ['That is not a question we answer.', 'Be brief.'],
  slow: ['Hm.', 'I will think about it. It may take a while.'], sly: ['Interesting. Interesting costs extra.', 'Go on. I am not writing this down.'], booming: ['The question is not WHAT but AGAIN!'], urgent: ['Not here. Actually, here is fine. Go on.'],
  regal: ['You ask like somebody who has not eaten.', 'Better question. Try again.'], gruff: ['Is this a police matter? Then no.', 'Uh-huh.'], clipped: ['Move it along.', 'Noted.'],
  plain: ['Not sure what to tell you.', 'I would have to think about that.', 'Is this about the parking?'], radio: ['Hold that thought. Hold it closer to the microphone.'], nosy: ['Ooh. Start again, slower, with names.'],
};
const KIN_WORDS = { brother: 'brother', sister: 'sister', wife: 'wife', husband: 'husband', father: 'father', mother: 'mother', son: 'son', daughter: 'daughter', niece: 'niece', nephew: 'nephew' };

export function createTalk(sim) {
  const S = () => sim.s;
  const T = () => S().talk;
  const resident = (id) => RESIDENT_BY_ID[id] || { chat: [], facts: {}, contacts: [], kin: {} };

  function start(id) {
    const s = S();
    const p = s.people[id];
    if (!p) return false;
    s.talk = { with: id, lines: [], topic: null, claim: null, said: 0, warm: p.trust, since: s.t };
    p.path = p.busy ? p.path : null;
    sim.face(id, s.player.x, s.player.z, 6);
    const hello = sim.mission()?.greet?.(sim, p) || greeting(p);
    if (hello) reply(p, hello);
    sim.out({ type: 'talk', with: id });
    return true;
  }

  function greeting(p) {
    const s = S();
    if (p.remembers) return `You again. And I mean again. I remember ${p.beliefs.some((b) => b.carried) ? 'all of it' : 'you'}.`;
    const checked = p.beliefs.find((b) => b.kind === 'impostor' && !b.said);
    if (checked) {
      checked.said = true;
      return checked.text;
    }
    const saw = p.beliefs.find((b) => b.who === 'you' && ['swap', 'theft', 'ram', 'crash', 'boot', 'disguise', 'carswap'].includes(b.kind) && !b.said);
    if (saw) {
      saw.said = true;
      return `I know you. ${sim.minds.sayBelief(p, saw)}`;
    }
    if (s.player.cover === 'police' && p.job !== 'police officer') return 'Officer. I have done nothing, and I would like that written down.';
    if (s.player.cover === 'journalist') return 'Is this for print? Then I will stand up straight.';
    if (p.trust > 1) return `Hey. ${pick(s, ['Good to see you.', 'You look tired. Again.', 'I was just telling somebody about you. Nothing bad.'])}`;
    return pick(s, resident(p.id).chat.length ? resident(p.id).chat : ['Evening.', 'Can I help you?', 'Yes?']);
  }

  function reply(p, text) {
    const t = T();
    if (!t || !text) return null;
    t.lines.push({ who: p.id, name: p.name, text });
    if (t.lines.length > 30) t.lines.shift();
    sim.out({ type: 'line', who: p.id, name: p.name, text, voice: p.voice });
    return text;
  }

  // What you could say. Missions put their own lines first; the text box accepts anything else.
  function options() {
    const s = S();
    const t = T();
    if (!t) return [];
    const p = s.people[t.with];
    const list = [...(sim.mission()?.talkOptions?.(sim, p) || [])];
    const add = (text, intent) => { if (list.length < 7 && !list.some((o) => o.text === text)) list.push({ text, intent }); };
    if (t.claim?.challenged && !t.claim.resolved) {
      add(`I'm her other brother.`, { intent: 'claim_kin', kin: 'brother', other: true, person: t.claim.about });
      add("All right. I'm investigating something.", { intent: 'admit' });
      add('Forget it. How about this weather?', { intent: 'small' });
    } else {
      if (p.beliefs.some((b) => b.kind !== 'noise' && !b.shared)) add('See anything unusual tonight?', { intent: 'ask_seen' });
      if (t.lastBelief) add('Did you see that yourself?', { intent: 'ask_source' });
      if (p.id === 'walter') add('Has anyone else been asking about the woman upstairs?', { intent: 'ask_asking', person: 'nadia' });
      if (p.id === 'walter' && t.topic === 'nadia' && !t.claim) add("I'm her brother. She hasn't answered her phone since yesterday.", { intent: 'claim_kin', kin: 'brother', person: 'nadia' });
      if (sim.meta.tickets > 0 && sim.slot && sim.s.mission?.id !== 'free' && !p.ticket) add('Hold on to this transfer ticket for me.', { intent: 'offer_ticket' });
      if (s.mission?.id === 'free' && resident(p.id).secret && p.trust >= 2) add('What are you not telling me?', { intent: 'ask_secret' });
      if (s.mission?.id === 'free') add('Meet me at Grand Central at midnight.', { intent: 'ask_meet', place: 'grandCentral', at: 1440 });
      if (p.beliefs.some((b) => b.who === 'you')) add('Keep this between us.', { intent: 'ask_quiet' });
    }
    add('Take care.', { intent: 'bye' });
    return list;
  }

  function say(text, given = null) {
    const s = S();
    const t = T();
    if (!t) return null;
    const p = s.people[t.with];
    const intent = { person: null, place: null, at: null, amount: null, ...(given || parse(text, s.clock)), raw: text };
    if (!intent.person && ['ask_person', 'claim_kin', 'ask_asking', 'warn'].includes(intent.intent)) intent.person = t.topic;
    if (intent.person && intent.person !== p.id) t.topic = intent.person;
    t.lines.push({ who: 'player', name: 'You', text });
    t.said++;
    sim.face(p.id, s.player.x, s.player.z, 8);
    sim.cover.actOrdinary('chat', 4, 'Chatting to a stranger, like anyone');
    const special = sim.mission()?.talk?.(sim, p, intent, t);
    if (special) {
      const answer = typeof special === 'string' ? special : special.text;
      reply(p, answer);
      if (special.end) {
        // They have finished with you, but you still get to read what they said.
        sim.say(shortName(p.name), special.text, { important: true, secs: clamp(special.text.length * 0.065, 4, 14) });
        end(true);
      }
      return { intent, answer };
    }
    const answer = respond(p, intent, t);
    reply(p, answer);
    if (intent.intent === 'bye') end(true);
    return { intent, answer };
  }

  function respond(p, i, t) {
    const s = S();
    const r = resident(p.id);
    const chat = () => pick(s, r.chat.length ? r.chat : VOICE_FILLER.plain);
    switch (i.intent) {
      case 'greet': return pick(s, ['Evening.', `Hello yourself.`, chat()]);
      case 'bye': return pick(s, ['Mind the buses.', 'See you. Probably.', 'Night.']);
      case 'thanks': return pick(s, ['Do not mention it. Really.', 'Sure.']);
      case 'small': {
        if (t.claim?.challenged && !t.claim.resolved) {
          t.claim.resolved = 'dodged';
          return 'The weather. Right. You have her brother\'s phone manner, I will give you that.';
        }
        return chat();
      }
      case 'agree': return 'Good. I think. What did I agree to?';
      case 'refuse': return 'Suit yourself.';
      case 'insult':
        p.trust -= 1;
        return pick(s, ['Charming. I have been insulted by professionals.', 'And you kiss your steering wheel with that mouth?']);
      case 'ask_seen': return askSeen(p, i, t);
      case 'ask_source': return askSource(p, t);
      case 'ask_person': return askPerson(p, i, r);
      case 'ask_asking': return askAsking(p, i);
      case 'claim_kin': return claimKin(p, i, t);
      case 'claim_job': return claimJob(p, i);
      case 'admit': return admit(p, i, t);
      case 'ask_meet': return askMeet(p, i);
      case 'ask_quiet': return askQuiet(p);
      case 'ask_secret':
        if (p.trust >= 2) {
          sim.note(`${p.name}: ${r.secret}`, `secret:${p.id}`);
          p.trust += 1;
          return confess(r);
        }
        return pick(s, ['Everybody has one. You have not earned mine.', 'Ask me when I know you better.']);
      case 'ask_want':
        return r.wants ? `What do I want? ${r.wants}` : 'A quiet night. You are not helping.';
      case 'offer_money': return offerMoney(p, i, r);
      case 'offer_ticket':
        if (!sim.slot || S().mission?.id === 'free') return 'A transfer ticket? Transfer to where? Nothing is ending, is it?';
        return sim.giveTicket(p.id) ? 'It is warm. Why is it warm? ...All right. I will keep it in my shoe.' : 'You have already given yours away.';
      case 'spread': return spread(p, i);
      case 'warn': return warn(p, i);
      case 'ask_help':
        return p.trust >= 1 ? 'Depends. What is it, and does it involve running?' : 'I do not know you well enough to say no politely.';
      default: {
        const fill = VOICE_FILLER[p.voice] || VOICE_FILLER.plain;
        return nextRandom(s) < 0.5 ? pick(s, fill) : chat();
      }
    }
  }

  const DULL = new Set(['noise', 'chat', 'sighting', 'fare', 'disguise', 'ticket']);
  function askSeen(p, i, t) {
    const s = S();
    const wary = p.trust < 0 && s.player.cover !== 'police';
    const list = [...p.beliefs].reverse().filter((b) => !b.secret && b.text && (!DULL.has(b.kind) || (b.kind === 'noise' && s.t - b.t < 240)));
    const b = list.find((x) => !x.shared) || list[0];
    if (!b) return pick(s, ['Tonight? Same as every night. That is what worries me.', 'Nothing. And I look.', 'I saw a man argue with a parking meter. The meter was right.']);
    if (wary) return 'Even if I had, I would not be telling you.';
    b.shared = true;
    t.lastBelief = b.id;
    if (s.player.cover === 'journalist' && b.eventId && !s.radio.reported.includes(b.eventId)) sim.cover.add(p.id, 6, 'A reporter asking about something nobody has reported');
    const line = sim.minds.sayBelief(p, b);
    sim.note(`${p.name}: “${line}”`, `b:${p.id}:${b.eventId}`);
    return line;
  }

  function askSource(p, t) {
    const b = p.beliefs.find((x) => x.id === t.lastBelief) || [...p.beliefs].reverse().find((x) => x.shared);
    if (!b) return 'Sure about what?';
    if (b.via === 'saw') return b.sure > 0.9 ? 'With my own eyes, from about as close as we are now.' : `I saw it. From a distance, mind. ${b.colour ? `I said ${b.colour}. I would not put money on ${b.colour}.` : 'It was busy.'}`;
    if (b.via === 'heard') return 'No. I heard it. A sound does not have a face.';
    if (b.via === 'radio') return `It was on the radio. ${b.caller ? `Some caller. ${sim.nameOf(b.caller)}, I think.` : 'Mira would not lie. She would decorate.'}`;
    if (b.via === 'found') return 'I saw what was missing afterwards. I did not see it go.';
    if (b.via === 'inferred') return 'I worked it out. That is different from knowing, but it feels the same.';
    return `No. ${sim.nameOf(b.from)} told me.${b.hops > 1 ? ' And I think somebody told them.' : ''}`;
  }

  const relation = (aId, bId) => Object.entries(resident(aId).kin || {}).find(([, v]) => v === bId)?.[0] || null;
  function askPerson(p, i, r) {
    const s = S();
    const id = i.person;
    if (!id) return 'Who?';
    if (id === p.id) return 'You are looking at them.';
    if (id === 'rook') {
      const b = [...p.beliefs].reverse().find((x) => x.who === 'rook');
      if (b) return sim.minds.sayBelief(p, b);
      return r.facts?.rook || pick(s, ['The man with the crown? He walks like he knows nobody will stop him.', 'I have seen him. He jumps. When he walks. For no reason.']);
    }
    const q = s.people[id];
    const known = r.facts?.[id] || relation(p.id, id) || (r.contacts || []).includes(id) || relation(id, p.id);
    if (!known) return `${sim.nameOf(id)}? Never heard of them. Ask somebody who has.`;
    if (r.facts?.[id]) return r.facts[id];
    const w = sim.whereabouts(id);
    const rel = relation(p.id, id);
    const where = q?.out || q?.away || !w.place ? 'I could not tell you where.' : `This time of night? ${cap(PLACES[w.place]?.name || 'around')}. ${cap(w.doing)}, I would think.`;
    return `${rel ? `My ${KIN_WORDS[rel] || rel}. ` : 'I know them. '}${where}`;
  }

  function askAsking(p, i) {
    const r = resident(p.id);
    const about = i.person;
    T().topic = about;
    const asked = p.beliefs.filter((b) => b.kind === 'claim' && (!about || b.about === about));
    if (asked.length) return `Yes. Somebody who said they were ${asked[0].claimed}. Now you.`;
    const kin = about && Object.entries(resident(about).kin || {}).find(([, v]) => r.met?.[v]);
    if (kin || r.met) return 'Why?';
    return 'About what? People ask me things all day.';
  }

  // "I'm her brother." The claim is checked against who actually exists and who this person has met.
  function claimKin(p, i, t) {
    const s = S();
    const about = i.person || t.topic;
    if (!about || !RESIDENT_BY_ID[about]) return `Whose ${i.kin}?`;
    if (about === p.id) return `I have met my ${i.kin}. You are not even close.`;
    const target = RESIDENT_BY_ID[about];
    const r = resident(p.id);
    const real = target.kin?.[i.kin] || null;
    const knowsTarget = Boolean(r.facts?.[about] || (r.contacts || []).includes(about) || relation(p.id, about));
    const met = real && r.met?.[real];
    const knowsReal = real && (met || (r.contacts || []).includes(real) || real === p.id);
    const first = shortName(target.name);
    sim.minds.remember(p.id, { eventId: null, kind: 'claim', about, claimed: `${first}'s ${i.other ? 'other ' : ''}${i.kin}`, text: `{who} claimed to be ${first}'s ${i.kin}`, via: 'told', from: null, who: 'you', sure: 1, clock: s.clock, t: s.t, hops: 0, place: sim.placeNear(s.player.x, s.player.z) });
    const claim = (t.claim = { about, kin: i.kin, other: i.other, real, challenged: false, resolved: null });
    if (real === p.id) {
      p.trust -= 2;
      claim.challenged = true;
      return `That is remarkable, because I am ${first}'s ${i.kin}.`;
    }
    if (i.other && real) {
      claim.resolved = 'other';
      if (knowsTarget) {
        p.trust -= 1;
        scheduleCheck(p, claim, 25);
        return `Her other ${i.kin}. ${first} never mentioned two. ...She never mentioned a lot of things. Third floor. I did not say that.`;
      }
      return `Two ${i.kin}s. Lucky ${first}.`;
    }
    if (knowsReal) {
      claim.challenged = true;
      p.trust -= 1;
      scheduleCheck(p, claim, 40);
      return met ? `Funny. ${about === 'nadia' ? 'Her' : `${first}'s`} ${i.kin} was here ${met}.` : `Funny. I know ${first}'s ${i.kin}. ${RESIDENT_BY_ID[real].name}. You are not him.`;
    }
    if (!knowsTarget) return `I would not know. I have never met ${first}.`;
    claim.resolved = 'believed';
    p.trust += 1;
    return real ? `I knew there was a ${i.kin}. I never met them. All right.` : `I did not know ${first} had a ${i.kin}. But then you would know.`;
  }

  // They only ring the real relative if they have a way of doing it.
  function scheduleCheck(p, claim, seconds) {
    const real = claim.real;
    const can = real && (p.contacts.includes(real) || RESIDENT_BY_ID[p.id]?.contacts.includes(real));
    if (can) S().appointments.push({ id: `c${++S().seq}`, kind: 'call', who: p.id, to: real, due: S().t + seconds, about: claim.about, kin: claim.kin, status: 'pending' });
  }
  function stepCalls() {
    const s = S();
    for (const a of s.appointments) {
      if (a.kind !== 'call' || a.status !== 'pending' || s.t < a.due) continue;
      a.status = 'made';
      const to = s.people[a.to];
      s.calls.push({ t: s.t, from: a.who, to: a.to, kind: 'phone', beliefKind: 'claim' });
      if (!to) continue;
      const first = shortName(RESIDENT_BY_ID[a.about].name);
      sim.minds.remember(a.to, { eventId: `call${a.id}`, kind: 'impostor', about: a.about, via: 'told', from: a.who, who: 'you', sure: 0.9, clock: s.clock, t: s.t, hops: 1, place: 'the phone', text: `You drive a cab. ${sim.nameOf(a.who)} rang me. You told them you were ${first}'s ${a.kin}. I am ${first}'s ${a.kin}. Shall we start again?` });
      to.trust -= 1;
    }
  }

  function claimJob(p, i) {
    const s = S();
    const police = /police|cop|officer|detective|inspector/.test(i.job);
    if (police && p.job === 'police officer') {
      sim.cover.add(p.id, 45, 'Claimed to be police, to police');
      return 'Which precinct? Take your time. I know everybody in all of them.';
    }
    if (police && s.player.cover !== 'police') {
      p.trust -= 1;
      return p.id === 'priya' ? investigated(p) : 'You are sitting in a cab. In a cab driver\'s jacket. Sure.';
    }
    if (/reporter|journalist/.test(i.job) && s.player.cover !== 'journalist') return 'Where is your notebook? They always have the notebook.';
    p.trust += 0.5;
    return `A ${i.job}. That explains the shoes.`;
  }

  function admit(p, i, t) {
    if (p.id === 'priya') return investigated(p);
    if (t.claim?.challenged && !t.claim.resolved) {
      t.claim.resolved = 'admitted';
      p.trust += 1.5;
      if (t.claim.about === 'nadia') {
        sim.note('Nadia stopped typing yesterday. Her brother Emil has not heard from her, and tells people he has.', 'nadia');
        return 'That is the first true thing you have said. She stopped typing yesterday. Her brother says she is travelling. He said it twice, and he was holding her umbrella.';
      }
      return 'Investigating. Better. I can work with investigating.';
    }
    p.trust += 0.5;
    return 'Honesty. In this traffic.';
  }

  // The receptionist who has waited nine years for this.
  function investigated(p) {
    const s = S();
    if (p.helping) return 'I have already told them you went north. I drew a map. It is a very good map.';
    p.helping = true;
    p.trust += 3;
    p.reportAt = null;
    for (const l of s.police.leads) l.cleared = true;
    sim.police.falseReport(PLACES.marlowe.x, PLACES.marlowe.z - 160, 9, 40);
    sim.note('Priya believes you are investigating a dangerous cab driver. The description she has is yours. She has sent the police the wrong way on your behalf.', 'priya');
    return 'An investigation. In MY lobby. A cab driver, yellow cab, about your height? I will tell the police he ran north. That will keep them out of your way while you look for him.';
  }

  function askMeet(p, i) {
    const s = S();
    if (!i.place) return 'Meet where?';
    if (i.at === null) return `${cap(PLACES[i.place].name)}, all right. What time?`;
    if (i.at - s.clock < 5) return 'I would need wings, or a better cab.';
    if (i.at - s.clock > 1440) return 'I do not plan that far ahead. Nobody here should.';
    const clash = s.appointments.find((a) => a.who === p.id && a.status === 'agreed' && Math.abs(a.at - i.at) < 40);
    if (clash) return `I am already meeting somebody at ${formatClock(clash.at)}. It might be you.`;
    if (p.trust <= -1) {
      sim.promise(p.id, i.place, i.at, { keeps: false, why: 'they did not trust you' });
      return `${cap(PLACES[i.place].name)}, ${formatClock(i.at)}. Absolutely. I will be the one not being followed.`;
    }
    const r = resident(p.id);
    const awakeEnough = p.trust >= 0.5 || p.awake || nextRandom(s) < 0.6;
    if (!awakeEnough) return pick(s, ['With you? No.', 'I have work. I always have work.']);
    sim.promise(p.id, i.place, i.at, { keeps: true });
    return r.awake ? `${formatClock(i.at)}, ${PLACES[i.place].name}. If the night starts over, I will not remember this. You will.` : `${cap(PLACES[i.place].name)} at ${formatClock(i.at)}. I will be there. Do not be late, I hate standing about looking arranged.`;
  }

  function askQuiet(p) {
    const s = S();
    const mine = p.beliefs.filter((b) => b.who === 'you' || (b.kind !== 'noise' && b.via === 'saw'));
    if (!mine.length) return 'Quiet about what? ...Oh, now I want to know.';
    const price = p.trust >= 1 ? 0 : 20;
    if (price && s.player.cash < price) return 'I am a talker by nature. Sorry.';
    if (price && p.trust < 1 && !p.bribed) return 'My memory is very good. It would cost you twenty dollars to make it worse.';
    p.quiet = true;
    p.reportAt = null;
    for (const b of mine) Object.assign(b, { secret: true, told: true });
    return p.trust >= 1 ? 'I did not see a thing. I was looking at it the whole time and I did not see it.' : 'Who are you again? See? It is working already.';
  }

  function offerMoney(p, i, r) {
    const s = S();
    const amount = Math.min(i.amount || 20, s.player.cash);
    if (amount <= 0) return 'That is an empty hand. I respect the confidence.';
    s.player.cash -= amount;
    p.bribed = true;
    p.trust += amount >= 40 ? 1.5 : 1;
    if (p.beliefs.some((b) => b.who === 'you' && !b.secret)) return askQuiet(p);
    if (p.id === 'fenn') {
      const news = [...s.calls].reverse().find((c) => c.kind === 'phone' && c.to !== 'fenn');
      return news ? `Somebody rang ${sim.nameOf(news.to, news.to === 'nypd' ? 'the police' : 'somebody')} tonight. It was ${sim.nameOf(news.from)}. About a ${news.beliefKind}. That is forty dollars' worth, you got a deal.` : 'Quiet night. The money stays with me, as a matter of principle.';
    }
    return `${amount} dollars. ${pick(s, ['Now we are friends.', 'I feel more talkative already.', 'I will spend it on something foolish.'])}`;
  }

  // Plant a version of events. It travels as far as this person's contacts and their neighbourhood carry it.
  function spread(p, i) {
    const s = S();
    if (p.trust < 0) return 'You want me to say that? To people? No.';
    const b = [...p.beliefs].reverse().find((x) => !x.secret && x.kind !== 'claim' && x.kind !== 'chat');
    if (b && (i.colour || i.vehicle)) {
      Object.assign(b, { colour: i.colour || b.colour, vehicle: i.vehicle || b.vehicle, planted: true, told: false, who: 'somebody', plate: null });
      s.flags.planted = (s.flags.planted || 0) + 1;
      return `A ${[b.colour, b.vehicle].filter(Boolean).join(' ')}. You know, now that you say it, it WAS. I will mention it.`;
    }
    sim.minds.remember(p.id, { eventId: `r${++s.seq}`, kind: 'rumour', text: i.raw.replace(/^.*?\b(that|tell everyone|tell people|tell them)\b\s*/i, '').replace(/[.!]+$/, '') || 'something is going on', via: 'told', who: null, sure: 0.6, clock: s.clock, t: s.t - 10, hops: 0, place: sim.placeNear(p.x, p.z) });
    const reach = HOODS[sim.hoodAt(p.x, p.z)]?.rumour || 1;
    return reach > 1.5 ? 'By the time you reach the corner, the corner will know.' : 'I will drop it into conversation. I am very natural.';
  }

  function warn(p, i) {
    if (!p.awake) return pick(S(), ['Danger? In this city? It is Thursday.', 'Is this about insurance?']);
    p.trust += 0.5;
    return 'Watching me. And you just happened to notice. From a parked cab. With the light on.';
  }

  // The secret itself goes in the notebook, in the narrator's words.
  const confess = (r) => {
    sim.cue(r.secret, { secs: 7 });
    return pick(S(), ['All right. This stays in the cab.', 'Lean in. Further. Now look normal.', 'I have never said this out loud, so be kind about the wording.']);
  };

  function end(polite = false) {
    const s = S();
    if (!s.talk) return false;
    const p = s.people[s.talk.with];
    if (p) p.gazeUntil = s.t + 1;
    s.talk = null;
    sim.out({ type: 'talkEnd', polite });
    return true;
  }

  return { start, say, options, end, reply: (id, text) => reply(S().people[id], text), stepCalls, parse };
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
