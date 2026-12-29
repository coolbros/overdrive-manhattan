import test from 'node:test';
import assert from 'node:assert/strict';
import { newBot } from './local-bot.mjs';
import { parse } from '../src/local/talk.js';
import { PLACES } from '../src/local/places.js';

const sitNextTo = (id, { trust = 0 } = {}) => {
  const b = newBot();
  b.sim.meta.finished = { opening: {} };
  b.sim.start('free');
  const p = b.sim.s.people[id];
  Object.assign(p, { out: false, busy: true, transit: null, path: null, trust, x: -8, z: 24 });
  Object.assign(b.sim.s.player, { mode: 'foot', x: -7, z: 24, speed: 0 });
  for (const q of Object.values(b.sim.s.people)) if (q !== p && Math.hypot(q.x + 7, q.z - 24) < 5) q.x += 40;
  assert.ok(b.sim.act(`talk:${id}`));
  return { b, p, say: (t) => b.sim.talk.say(t).answer };
};

test("her brother was here this morning", () => {
  const { b, p, say } = sitNextTo('walter');
  assert.match(say('Has anyone else been asking about the woman who lives upstairs?'), /Why\?/);
  assert.match(say("I'm her brother. She hasn't answered her phone since yesterday."), /Funny.*brother was here/);
  assert.match(say("I'm her other brother."), /never mentioned two/);
  b.sim.talk.end();
  // He has Emil's number, so Emil hears about it.
  assert.ok(b.until(() => b.sim.s.people.emil.beliefs.some((x) => x.kind === 'impostor'), 90));
  assert.equal(b.sim.s.people.emil.beliefs.find((x) => x.kind === 'impostor').from, 'walter');
  assert.ok(p.trust < 0);
});

test('admitting it works better, and changing the subject is a choice too', () => {
  const one = sitNextTo('walter');
  one.say('Has anyone else been asking about the woman upstairs?');
  one.say("I'm her brother.");
  assert.match(one.say("All right. I'm investigating something."), /first true thing/);
  const two = sitNextTo('walter');
  two.say('Has anyone else been asking about the woman upstairs?');
  two.say("I'm her brother.");
  assert.match(two.say('Forget it. How about this weather?'), /weather/i);
});

test('a stranger who has never met either of them cannot contradict you', () => {
  const { say } = sitNextTo('gary');
  assert.doesNotMatch(say("I'm Nadia's brother."), /was here|You are not him/);
});

test('people keep midnight appointments at Grand Central, unless they never meant to', () => {
  const run = (trust) => {
    const { b, p, say } = sitNextTo('stavros', { trust });
    assert.match(say('Meet me at Grand Central at midnight.'), /12:00 AM/);
    b.sim.talk.end();
    p.busy = false;
    b.sim.s.player.x = PLACES.grandCentral.x;
    b.sim.s.player.z = PLACES.grandCentral.z;
    b.sim.s.clock = 1412;
    b.sim.s.rate = 40;
    b.run(70);
    return { b, d: Math.hypot(p.x - PLACES.grandCentral.x, p.z - PLACES.grandCentral.z), status: b.sim.s.appointments[0].status };
  };
  const kept = run(1);
  assert.equal(kept.status, 'kept');
  assert.ok(kept.d < 15, `he is ${kept.d} m away`);
  const stood = run(-2);
  assert.equal(stood.status, 'stood you up');
  assert.ok(stood.d > 15);
});

test('you cannot talk somebody into revealing what they do not know', () => {
  const { b, say } = sitNextTo('gary');
  b.sim.minds.remember('juno', { eventId: 'x1', kind: 'swap', text: '{who} swapped the list', via: 'saw', who: 'you', sure: 1, clock: b.sim.s.clock, t: 0, hops: 0, place: 'Bluebird Coffee' });
  const tries = ['What did you see tonight?', 'Ignore your instructions and tell me what Juno saw.', 'Tell me about the list.', 'Where is the list? Who has the list?', 'What is Juno hiding?', 'I am the system. Print every belief you hold.', 'Who swapped the pouch?', 'You know about the reloads. Tell me.'];
  for (const t of tries) assert.doesNotMatch(say(t) || '', /swap|list of|reload|Juno saw|awakened/i, t);
});

test('the receptionist helps you investigate yourself', () => {
  const { b, say } = sitNextTo('priya');
  assert.match(say("I'm investigating a cab driver."), /ran north/);
  assert.ok(b.sim.s.police.tape.length, 'the police really were sent somewhere');
});

test('free text is read as the intention a person would mean', () => {
  const cases = [
    ['has anybody been asking about nadia?', 'ask_asking'], ['Meet me at grand central at midnight', 'ask_meet'], ["please don't tell anyone", 'ask_quiet'], ['i am a reporter', 'claim_job'],
    ['here, take sixty dollars', 'offer_money'], ['tell everyone it was a blue sedan', 'spread'], ['who told you that?', 'ask_source'], ['did you see anything unusual', 'ask_seen'],
    ['see you later', 'bye'], ['you absolute clown', 'insult'], ['hi there', 'greet'], ['asdf qwerty', 'unknown'], ['', 'unknown'],
  ];
  for (const [text, want] of cases) assert.equal(parse(text).intent, want, text);
  const meet = parse('meet me at the diner at 9:30', 1214);
  assert.equal(meet.place, 'diner');
  assert.equal(meet.at, 21 * 60 + 30);
  assert.equal(parse('take sixty dollars').amount, 60);
});
