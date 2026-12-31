// Different ways of playing Wrong Fare, written the way a player would do them.
import { newBot } from './local-bot.mjs';
import { SPOTS } from '../src/local/missions/wrongfare.js';
import { PLACES } from '../src/local/places.js';
import { distXZ } from '../src/local/util.js';

const T = SPOTS.table;
export const begin = (opts = {}) => {
  const b = newBot({ start: 'wrongFare', ...opts });
  b.m = () => b.sim.s.mission;
  b.stage = (...names) => names.includes(b.m().stage);
  b.over = () => b.stage('done') || b.sim.meta.attempt > 1;
  return b;
};
export const toBluebird = (b) => {
  b.go(SPOTS.cab.x, SPOTS.cab.z, SPOTS.cab.yaw);
  b.act('coffee');
};
export const visitSilk = (b, trade = 'Here is sixty dollars.') => {
  b.go(-62, 62.5);
  b.act('exit');
  b.go(PLACES.silks.x, PLACES.silks.z);
  const who = b.sim.s.people.silk;
  b.go(who.x + 0.8, who.z + 0.8);
  b.say('silk', 'I need a seal. Pouch forty-seven.', 'What does the buyer check?', trade);
  b.go(b.sim.s.cab.x + 1.5, b.sim.s.cab.z + 1);
  b.act('enter');
};
const notWatched = (b, x = T.x + 1.2, z = T.z - 1) => () => {
  const w = b.sim.watchersOf(x, z);
  return !w.includes('rook') && !w.includes('juno');
};
export const lookInMirror = (b) => {
  b.sim.s.player.mirror = true;
  b.until(() => b.m().asking, 60);
  b.act('saw:pouch');
};

// Drive the getaway the way somebody helping would: get between him and the police, use the radio.
export const helpEscape = (b, { tips = 3, ram = true } = {}) => {
  const s = () => b.sim.s;
  if (!b.until(() => b.stage('chase') || b.over(), 260)) return false;
  if (s().player.mode === 'foot' && !s().player.hidden && distXZ(s().player.x, s().player.z, s().cab.x, s().cab.z) < 160) {
    b.go(s().cab.x + 1.4, s().cab.z + 1, null, 40);
    b.act('enter');
  }
  b.speed = 17;
  let used = 0;
  let next = 0;
  b.until(() => {
    if (b.over() || !b.m().chase || b.m().chase.lost) return true;
    if (used < tips && b.can('tip')) {
      b.act('tip');
      used++;
    }
    const c = s().cars[b.m().chase.car];
    const u = b.sim.police.units().filter((q) => q.dead <= 0 && !q.lure).sort((p, q) => distXZ(p.x, p.z, c?.x, c?.z) - distXZ(q.x, q.z, c?.x, c?.z))[0];
    if (ram && u && s().player.mode === 'cab' && s().t > next) {
      next = s().t + 1;
      b.head(u.x + Math.sin(u.yaw) * 6, u.z + Math.cos(u.yaw) * 6);
    }
    return false;
  }, 150);
  b.path = null;
  b.sim.setPlayer({ speed: 0 });
  b.until(() => b.over(), 150);
  b.run(6);
  return b.stage('done');
};

export const strategies = {
  // Pilar shouts, everybody looks at the counter, you change the page.
  table(b) {
    toBluebird(b);
    b.say('pilar', "When I nod, shout Juno's name. Loudly.");
    lookInMirror(b);
    b.until(() => b.m().typo === 2, 60);
    b.act('exit');
    b.go(T.x + 1.2, T.z - 1);
    b.act('nod');
    b.until(notWatched(b), 6);
    b.act('swap');
    return helpEscape(b);
  },
  // Put something shiny down the road and take your time.
  glow(b) {
    toBluebird(b);
    b.until(() => b.stage('watch'), 90);
    b.act('exit');
    b.go(-24, -102);
    b.until(() => b.m().typo === 1, 60);
    b.run(5);
    b.act('glow');
    b.go(T.x + 1.2, T.z - 1);
    b.until(() => b.m().typo === 2 && notWatched(b)(), 20);
    b.act('swap');
    return helpEscape(b);
  },
  // Tell Juno things only an honest person would know.
  juno(b) {
    toBluebird(b);
    b.say('pilar', 'How do I get Juno to trust me?');
    b.until(() => b.stage('watch'), 90);
    b.act('exit');
    const j = b.sim.s.people.juno;
    b.go(j.x + 1.4, j.z - 1);
    b.say('juno', "The cortado's on the house.", 'The man in the red car is watching that pouch.', 'Put this list in the pouch instead. Seal it yourself.');
    b.until(() => b.m().swap, 60);
    return helpEscape(b);
  },
  // Buy a seal, walk into her on the pavement, close it again.
  bump(b) {
    visitSilk(b);
    toBluebird(b);
    b.until(() => b.stage('walk'), 200);
    b.act('exit');
    b.until(() => distXZ(b.sim.s.people.juno.x, b.sim.s.people.juno.z, b.sim.s.player.x, b.sim.s.player.z) < 2.3, 40);
    b.act('bump');
    b.until(() => !b.sim.watchersOf().includes('rook'), 3);
    b.act('swap');
    return helpEscape(b);
  },
  // Ride along in his boot.
  boot(b) {
    visitSilk(b);
    toBluebird(b);
    b.until(() => b.stage('walk'), 200);
    b.go(-4, -87, 1.06);
    b.act('exit');
    b.until(() => b.sim.s.people.rook.inCar !== 'rookcar', 120);
    const c = b.sim.s.cars.rookcar;
    b.go(c.x - Math.sin(c.yaw) * 3, c.z - Math.cos(c.yaw) * 3);
    b.act('hide');
    b.until(() => b.can('swap') || b.over(), 40);
    b.act('swap');
    return helpEscape(b, { ram: false });
  },
  // His car will not start, your light is on, and he uses taxis to fast travel.
  cab(b) {
    visitSilk(b);
    toBluebird(b);
    b.until(() => b.stage('walk'), 200);
    b.go(-6, -92, 1.06);
    b.act('exit');
    b.until(() => b.sim.s.people.rook.inCar !== 'rookcar', 120);
    const c = b.sim.s.cars.rookcar;
    b.go(c.x - 2, c.z + 1.6);
    b.act('tyres');
    b.go(b.sim.s.cab.x + 1.5, b.sim.s.cab.z + 1);
    b.act('enter');
    b.sim.s.player.locked = false;
    b.until(() => b.sim.s.player.passenger === 'rook' || b.over(), 60);
    b.speed = 16;
    b.go(-5, 2, null, 60);
    b.go(-120, 30, null, 60);
    b.act('tip');
    b.until(() => b.can('swap') || b.over(), 20);
    b.act('swap');
    b.until(() => b.over(), 90);
    b.run(6);
    return b.stage('done');
  },
  // Leave the pouch alone and work on the buyer.
  vane(b) {
    visitSilk(b);
    toBluebird(b);
    lookInMirror(b);
    b.go(-118, 28);
    b.act('exit');
    const v = b.sim.s.people.vane;
    b.go(v.x + 1.5, v.z - 1);
    b.say('vane', 'The pouch that is on its way to you is a decoy.', 'Number, seal, contents. In that order.', 'He has never once looked inside it. Ask him.');
    b.go(b.sim.s.cab.x + 1.5, b.sim.s.cab.z + 1);
    b.act('enter');
    b.until(() => b.stage('chase') || b.over(), 200);
    b.until(() => { if (b.can('tip')) b.act('tip'); return b.stage('mailroom') || b.over(); }, 150);
    if (b.stage('mailroom')) {
      b.go(-118, 28);
      b.act('exit');
      b.go(PLACES.mailroom.x, PLACES.mailroom.z);
      b.act('returns');
      b.run(6);
    }
    return b.stage('done');
  },
};
