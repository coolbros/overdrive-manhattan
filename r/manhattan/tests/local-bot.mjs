// Plays the game without a screen. The bot moves the way the browser version does (streets for cars,
// walkable ground for feet) and can only do what sim.actions() offers.
import { createSim } from '../src/local/sim.js';
import { loadCity } from './local-helpers.mjs';
import { distXZ, angleDiff } from '../src/local/util.js';

const STEP = 1 / 30;

export function newBot({ seed = 7061, start = null, meta = null, verbose = false } = {}) {
  const city = loadCity();
  const sim = createSim({ city, seed, meta });
  sim.fresh();
  const bot = { sim, city, log: [], path: null, pi: 0, speed: 13, out: [] };
  const say = (o) => {
    bot.out.push({ ...o, t: sim.s.t, attempt: sim.meta.attempt });
    if (!verbose) return;
    const at = `${String(sim.meta.attempt)}/${sim.s.t.toFixed(1).padStart(6)}`;
    if (o.type === 'caption') console.log(at, o.who ? `${o.who}: ${o.text}` : `[${o.text}]`);
    else if (o.type === 'line') console.log(at, `  ${o.name}: ${o.text}`);
    else if (o.type === 'radio') { if (verbose === 'radio') for (const l of o.lines) console.log(at, `  (radio) ${l.who}: ${l.text}`); } else if (!['sfx', 'place', 'attention', 'gesture'].includes(o.type)) console.log(at, `<${o.type}>`, JSON.stringify(o).slice(0, 420));
  };
  bot.tick = (dt = STEP) => {
    const p = sim.s.player;
    if (!sim.frozen && bot.path && !p.hold && !p.hidden) {
      let left = (p.mode === 'cab' ? bot.speed : 4.2) * dt;
      while (left > 0 && bot.path) {
        const [x, z] = bot.path[bot.pi];
        const d = distXZ(p.x, p.z, x, z);
        const yaw = d > 0.05 ? Math.atan2(x - p.x, z - p.z) : p.yaw;
        const nx = d <= left ? x : p.x + ((x - p.x) / d) * left;
        const nz = d <= left ? z : p.z + ((z - p.z) / d) * left;
        sim.setPlayer({ x: nx, z: nz, yaw: p.yaw + angleDiff(p.yaw, yaw) * 0.4, speed: p.mode === 'cab' ? bot.speed : 4.2 });
        left -= Math.max(d, 0.001);
        if (d <= left + 0.001 || (nx === x && nz === z)) {
          bot.pi++;
          if (bot.pi >= bot.path.length) {
            bot.path = null;
            sim.setPlayer({ speed: 0, ...(bot.endYaw !== null && bot.endYaw !== undefined ? { yaw: bot.endYaw } : {}) });
          }
        }
      }
      for (const { car } of sim.touching()) sim.bump(car.id, bot.speed);
    }
    sim.update(dt);
    for (const o of sim.drain()) say(o);
  };
  bot.run = (seconds, until = null) => {
    for (let t = 0; t < seconds; t += STEP) {
      if (until?.()) return true;
      bot.tick();
    }
    return until ? Boolean(until()) : true;
  };
  bot.until = (test, limit = 120) => bot.run(limit, test);
  bot.head = (x, z, yaw = null) => {
    const p = sim.s.player;
    bot.endYaw = yaw;
    if (p.mode === 'cab') {
      const r = city.streets.route(p, { x, z });
      bot.path = [...r.pts.slice(1), [x, z]];
    } else bot.path = (city.nav.path(p, { x, z }) || [[p.x, p.z], [x, z]]).slice(1);
    bot.pi = 0;
  };
  bot.go = (x, z, yaw = null, limit = 150) => {
    bot.head(x, z, yaw);
    return bot.until(() => !bot.path, limit);
  };
  bot.can = (id) => sim.actions().find((a) => a.id === id);
  bot.act = (id) => {
    const a = bot.can(id);
    if (!a) return false;
    if (a.hold) bot.run(a.hold);
    if (!bot.can(id)) return false;
    return sim.act(id);
  };
  bot.say = (id, ...lines) => {
    if (!sim.act(`talk:${id}`)) return null;
    let last = null;
    for (const l of lines) {
      last = sim.talk.say(l);
      for (const o of sim.drain()) say(o);
      bot.run(1.2);
    }
    sim.talk.end();
    return last?.answer;
  };
  bot.heard = (re) => bot.out.some((o) => re.test(o.text || '') || o.lines?.some((l) => re.test(l.text || '')));
  if (start) sim.start(start);
  return bot;
}
