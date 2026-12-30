// Everything drawn over the city. All text goes in as text, never as markup.

import { displayScale } from './fit.js';
import { COVERS, HOODS, PLACES } from '../places.js';
import { DAYS, formatClock } from '../util.js';
import { JOBS, missions } from '../missions/index.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}
const KEYS = { Space: 'SPACE' };
const VIA = { saw: 'saw it', heard: 'heard it', found: 'found out afterwards', told: 'was told', radio: 'heard it on the radio', inferred: 'worked it out' };

export function createHud(root, { settings, on }) {
  const $ = {};
  const add = (name, el) => ($[name] = el);
  root.append(
    add('mirror', h('div', { id: 'mirror', class: 'mirror', hidden: true }, h('div', { class: 'mirror-glass' }))),
    add('top', h('header', { class: 'top' }, add('clock', h('b')), add('place', h('span')), add('job', h('em')), add('task', h('p')))),
    add('wanted', h('div', { class: 'wanted', hidden: true },
      add('stars', h('b')), add('chasing', h('span')),
      h('div', { class: 'face' }, h('small', {}, 'They could describe you'), h('div', {}, add('face', h('i')))))),
    add('window', h('div', { class: 'window', hidden: true })),
    add('eyes', h('div', { class: 'eyes', 'aria-live': 'polite' })),
    add('radio', h('div', { class: 'radio', hidden: true }, h('b', {}, 'MORROW FM'), h('span'))),
    add('captions', h('div', { class: 'captions', 'aria-live': 'polite' })),
    add('actions', h('div', { class: 'actions' })),
    add('meter', h('div', { class: 'meter' },
      h('div', { class: 'meter-top' }, add('status', h('i')), add('cash', h('b'))),
      h('div', { class: 'meter-row' }, add('speed', h('strong')), h('small', {}, 'MPH'), add('lock', h('span', { class: 'lamp' }, 'DOORS')), add('sign', h('span', { class: 'lamp' }, 'ROOF LIGHT'))),
      h('div', { class: 'nitro' }, add('nitro', h('div'))))),
    add('map', h('div', { class: 'map' }, h('canvas', { width: 220, height: 220 }), add('hood', h('span')))),
    add('talk', h('section', { class: 'talk', hidden: true, 'aria-label': 'Conversation' })),
    add('labels', h('div', { class: 'labels' })),
    add('panel', h('section', { class: 'panel', hidden: true })),
    add('card', h('section', { class: 'card', hidden: true })),
    add('splits', h('div', { class: 'splits', hidden: true })),
    add('dev', h('pre', { class: 'dev', hidden: true })),
    add('flash', h('div', { class: 'flash' })),
    add('letterbox', h('div', { class: 'letterbox' })),
  );

  // ---------------------------------------------------------------- captions

  let caps = [];
  function caption({ who, text, kind = 'speech', secs = 4, important = false, loud = false }) {
    if (kind === 'radio') return radio(who, text, secs);
    const el = h('p', { class: `cap ${kind}${important ? ' important' : ''}${loud ? ' loud' : ''}` }, who ? h('b', {}, who) : null, h('span', {}, text));
    $.captions.append(el);
    // Somebody who starts a new sentence has finished the last one.
    for (const c of caps) if (who && c.who === who && c.age > 0.9) c.left = Math.min(c.left, 0.35);
    caps.push({ el, who, age: 0, left: secs + (settings.slowCaptions ? secs * 0.6 : 0), important });
    const max = 3;
    while (caps.length > max) {
      const i = Math.max(0, caps.findIndex((c) => !c.important));
      caps.splice(i, 1)[0].el.remove();
    }
    return null;
  }
  let radioLeft = 0;
  let radioQueue = [];
  function radio(who, text, secs) {
    radioQueue.push([who, text, secs || Math.max(3, 1.6 + text.length * 0.052)]);
    if (radioQueue.length > 8) radioQueue.shift();
  }
  function stepCaptions(dt) {
    caps = caps.filter((c) => {
      c.left -= dt;
      c.age += dt;
      if (c.left < 0.4) c.el.classList.add('going');
      if (c.left > 0) return true;
      c.el.remove();
      return false;
    });
    radioLeft -= dt;
    if (radioLeft <= 0) {
      const next = radioQueue.shift();
      $.radio.hidden = !next;
      if (next) {
        $.radio.lastChild.textContent = `${next[0] && next[0] !== 'Mira' ? `${next[0]}: ` : ''}${next[1]}`;
        radioLeft = next[2];
        on.radioLine?.(next[0], next[1]);
      }
    }
  }
  function clearCaptions() {
    for (const c of caps) c.el.remove();
    caps = [];
    radioQueue = [];
    radioLeft = 0;
  }

  // ---------------------------------------------------------------- prompts

  let promptKey = '';
  function prompts(list, holding) {
    const key = JSON.stringify(list.map((a) => [a.id, a.label, a.key]));
    if (key !== promptKey) {
      promptKey = key;
      $.actions.replaceChildren(...list.map((a) => h('button', { class: `act${a.big ? ' big' : ''}${a.minor ? ' minor' : ''}${a.risky ? ' risky' : ''}`, 'data-id': a.id, type: 'button', onpointerdown: (e) => { e.preventDefault(); on.press(a); }, onpointerup: () => on.release(a), onpointerleave: () => on.release(a) },
        a.key ? h('kbd', {}, KEYS[a.key] || a.key) : null, h('span', {}, a.label, a.hold ? h('small', {}, ' hold') : null), h('i'))));
    }
    for (const el of $.actions.children) el.lastChild.style.transform = `scaleX(${holding && holding.id === el.dataset.id ? holding.t : 0})`;
  }

  // ---------------------------------------------------------------- instruments

  const cache = {};
  const set = (el, key, value) => {
    if (cache[key] === value) return;
    cache[key] = value;
    el.textContent = value;
  };
  // Five Stars only: how badly they want you, how many of them came, and how close they are to a face.
  function wanted(sim) {
    const m = sim.s.mission;
    const on = m?.id === 'fiveStars' && m.stage === 'run';
    $.wanted.hidden = !on;
    if (!on) return;
    if (cache.stars !== m.stars) {
      cache.stars = m.stars;
      $.stars.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('span', { class: n <= m.stars ? 'on' : '' }, '\u2605')));
      $.stars.setAttribute('aria-label', `${m.stars} of 5 stars`);
    }
    const door = m.guard ?? 0;
    set($.chasing, 'chasing', door ? `${door} police car${door === 1 ? '' : 's'} still on the door` : 'Nobody on the door');
    $.face.style.transform = `scaleX(${Math.min(1, m.risk / 100)})`;
    $.wanted.classList.toggle('close', m.risk > 60);
  }

  function instruments(sim, car, streets, task) {
    wanted(sim);
    set($.task, 'task', task);
    const s = sim.s;
    const p = s.player;
    set($.clock, 'clock', formatClock(s.clock));
    const near = sim.placeNear(p.x, p.z);
    const street = streets.nearestEdge(p.x, p.z)?.edge.name || '';
    set($.place, 'place', near === street ? street : `${near}, ${street}`);
    const m = missions[s.mission?.id];
    set($.job, 'job', !m || s.mission.id === 'free' ? `${DAYS[s.day]}. Off the clock` : sim.meta.attempt > 1 ? `${m.title}. Evening ${sim.meta.attempt}` : m.title);
    const inCar = p.mode === 'cab';
    $.meter.classList.toggle('on-foot', !inCar);
    const taxi = ['taxi', 'taxivan'].includes(p.vehicle.kind);
    set($.status, 'status', !inCar ? COVERS[p.cover].name.toUpperCase() : p.passenger ? 'HIRED' : taxi ? (p.lightOn ? 'FOR HIRE' : 'OFF DUTY') : p.vehicle.stolen ? 'NOT YOURS' : p.vehicle.plate);
    set($.cash, 'cash', `$${Math.round(p.cash)}`);
    set($.speed, 'speed', String(Math.round(Math.abs(car.speed) * 2.237)));
    $.lock.classList.toggle('lit', p.locked);
    $.sign.classList.toggle('lit', p.lightOn);
    $.sign.hidden = !taxi;
    $.nitro.style.transform = `scaleX(${Math.max(0, Math.min(1, car.nitro / 100))})`;
    set($.hood, 'hood', HOODS[sim.hoodAt(p.x, p.z)]?.name || '');
  }

  // Who is starting to wonder about you, and the actual reason.
  let eyesKey = '';
  function eyes(sim) {
    const list = Object.entries(sim.s.cover.eyes).map(([id, w]) => ({ id, value: w.value, level: sim.cover.level(w.value), why: [...w.reasons].reverse().find((r) => r.amount > 0)?.why })).filter((w) => w.level !== 'ORDINARY').sort((a, b) => b.value - a.value).slice(0, 3);
    const key = JSON.stringify(list.map((w) => [w.id, w.level, w.why, Math.round(w.value / 5)]));
    if (key === eyesKey) return;
    eyesKey = key;
    $.eyes.replaceChildren(...list.map((w) => h('div', { class: `eye ${w.level.toLowerCase()}` }, h('b', {}, w.level === 'NOTICED' ? 'Noticed' : w.level === 'WATCHED' ? 'Watching you' : 'Not fooled'), h('span', {}, cap(sim.nameOf(w.id, 'someone'))), w.why ? h('small', {}, w.why) : null, h('i', { style: `width:${Math.round(w.value)}%` }))));
  }

  // While you are about to do something with your hands: who has a clear view of it, and for how long
  // everybody else is busy looking at something.
  let watchAt = 0;
  function watched(sim, hands) {
    const s = sim.s;
    const left = s.distraction ? s.distraction.until - s.t : 0;
    if (!hands && left <= 0) {
      $.window.hidden = true;
      return;
    }
    $.window.hidden = false;
    if (s.t - watchAt < 0.2 && s.t >= watchAt) return;
    watchAt = s.t;
    const people = sim.watchersOf().filter((id) => id !== 'pilar').map((id) => cap(sim.nameOf(id)));
    const p = s.player;
    for (const c of Object.values(s.cameras)) if (c.on && sim.city.vision.canSee(c, p, { range: c.range, fov: c.fov, vehicles: sim.tallVehicles() })) people.push(cap(c.name));
    $.window.className = `window ${people.length ? 'seen' : 'clear'}`;
    $.window.replaceChildren(h('b', {}, people.length ? `In view of ${people.slice(0, 3).join(', ')}${people.length > 3 ? ` and ${people.length - 3} more` : ''}` : 'Nobody is looking'), ...(left > 0 ? [h('span', {}, `${cap(s.distraction.why || 'a distraction')}, ${Math.ceil(left)} s`)] : []));
  }

  // A paper map. It knows the streets, the places and where you are. It does not know about anybody else.
  const mapCanvas = $.map.querySelector('canvas');
  const g2 = mapCanvas.getContext('2d');
  let mapAt = -1;
  function map(sim, streets, now, big = null) {
    if (!big && now - mapAt < 0.12) return;
    mapAt = now;
    const g = big ? big.getContext('2d') : g2;
    const W = g.canvas.width;
    const H = g.canvas.height;
    const p = sim.s.player;
    const scale = big ? 0.62 : 0.52;
    const X = (x, z) => W / 2 + (x - p.x) * scale;
    const Z = (x, z) => H / 2 + (z - p.z) * scale;
    g.fillStyle = '#e9e0c6';
    g.fillRect(0, 0, W, H);
    const reach = Math.max(W, H) / scale / 2 + 60;
    for (const pass of [['#b9a983', 3], ['#fffaf0', 0]]) {
      g.strokeStyle = pass[0];
      g.lineCap = 'round';
      for (const e of streets.edges) {
        const [ax, az] = e.pts[0];
        if (Math.abs(ax - p.x) > reach + 120 || Math.abs(az - p.z) > reach + 120) continue;
        g.lineWidth = Math.max(2.5, e.w * scale * 0.72) + pass[1];
        g.beginPath();
        e.pts.forEach(([x, z], i) => (i ? g.lineTo(X(x, z), Z(x, z)) : g.moveTo(X(x, z), Z(x, z))));
        g.stroke();
      }
    }
    g.font = big ? 'bold 13px "Trebuchet MS", sans-serif' : 'bold 10px "Trebuchet MS", sans-serif';
    g.textAlign = 'center';
    const goal = on.destination?.(sim) || null;
    const taken = []; // labels already on the map; a crowded corner gets the ones that fit
    for (const q of Object.values(PLACES)) {
      if (['timesSquare', 'steps', 'mailroom'].includes(q.id)) continue;
      const x = X(q.x, q.z);
      const y = Z(q.x, q.z);
      if (x < 6 || y < 6 || x > W - 6 || y > H - 6) continue;
      g.fillStyle = '#1f3f8f';
      g.beginPath();
      g.arc(x, y, big ? 5 : 3, 0, 7);
      g.fill();
      if (!big) continue;
      const name = cap(q.name.replace(/^the /, ''));
      const w = g.measureText(name).width;
      const at = [[x, y - 9], [x, y + 18], [x + w / 2 + 10, y + 5], [x - w / 2 - 10, y + 5]].find(([lx, ly]) => lx - w / 2 > 4 && lx + w / 2 < W - 4 && !taken.some((b) => Math.abs(b[0] - lx) < (b[2] + w) / 2 + 5 && Math.abs(b[1] - ly) < 13));
      if (!at) continue;
      taken.push([...at, w]);
      g.fillText(name, ...at);
    }
    // Where you have been asked to go. You circled it in red pen.
    if (goal) {
      let x = X(goal.x, goal.z);
      let y = Z(goal.x, goal.z);
      const edge = 14;
      const off = x < edge || y < edge || x > W - edge || y > H - edge;
      x = Math.max(edge, Math.min(W - edge, x));
      y = Math.max(edge, Math.min(H - edge, y));
      g.strokeStyle = '#d3202e';
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(x, y, off ? 6 : 12, off ? 6 : 9, 0.3, 0, 7);
      g.stroke();
      if (!off || big) {
        g.fillStyle = '#d3202e';
        g.fillText(goal.name, x, y + 22 > H ? y - 14 : y + 22);
      }
    }
    for (const c of on.crosses?.(sim) || []) {
      const x = X(c.x, c.z);
      const y = Z(c.x, c.z);
      if (x < 8 || y < 8 || x > W - 8 || y > H - 8) continue;
      g.strokeStyle = c.done ? '#8d8468' : '#d3202e';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x - 5, y - 5);
      g.lineTo(x + 5, y + 5);
      g.moveTo(x + 5, y - 5);
      g.lineTo(x - 5, y + 5);
      g.stroke();
      g.fillStyle = g.strokeStyle;
      const w = g.measureText(c.name).width;
      const at = [[x, y - 10], [x, y + 19], [x + w / 2 + 11, y + 4], [x - w / 2 - 11, y + 4]].find(([lx, ly]) => !taken.some((b) => Math.abs(b[0] - lx) < (b[2] + w) / 2 + 4 && Math.abs(b[1] - ly) < 12)) || [x, y - 10];
      taken.push([...at, w]);
      g.fillText(c.name, ...at);
    }
    if (p.mode === 'foot' && !sim.s.cab.gone) {
      g.fillStyle = '#f2b400';
      g.fillRect(X(sim.s.cab.x, sim.s.cab.z) - 4, Z(sim.s.cab.x, sim.s.cab.z) - 4, 8, 8);
    }
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(Math.PI - p.yaw);
    g.fillStyle = '#d3202e';
    g.beginPath();
    g.moveTo(0, -10);
    g.lineTo(7, 8);
    g.lineTo(0, 4);
    g.lineTo(-7, 8);
    g.fill();
    g.restore();
  }

  // ---------------------------------------------------------------- conversation

  let talkKey = '';
  function talk(sim) {
    const t = sim.s.talk;
    $.talk.hidden = !t;
    document.body.classList.toggle('talking', Boolean(t));
    if (!t) {
      talkKey = '';
      return;
    }
    const options = sim.talk.options();
    const key = `${t.with}|${t.lines.length}|${t.lines[t.lines.length - 1]?.text}|${options.map((o) => o.text).join('|')}`;
    if (key === talkKey) return;
    const fresh = !talkKey.startsWith(`${t.with}|`);
    talkKey = key;
    const p = sim.s.people[t.with];
    const old = $.talk.querySelector('input');
    const draft = !fresh && old ? old.value : '';
    const typing = document.activeElement === old;
    const input = h('input', { type: 'text', maxlength: 200, placeholder: 'Or say it your own way, then press Enter', 'aria-label': 'Say something', autocomplete: 'off' });
    input.value = draft;
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && input.value.trim()) {
        const text = input.value.trim();
        input.value = '';
        on.say(text, null);
      } else if (e.key === 'Escape') input.blur();
    });
    const log = h('div', { class: 'talk-log' }, t.lines.slice(-6).map((l) => h('p', { class: l.who === 'player' ? 'me' : 'them' }, h('b', {}, l.name), h('span', {}, l.text))));
    $.talk.replaceChildren(
      h('header', {}, h('b', {}, p?.name || ''), h('span', {}, p?.job || ''), h('button', { type: 'button', onclick: () => on.endTalk() }, 'Leave ', h('kbd', {}, 'ESC'))),
      log,
      h('div', { class: 'talk-options' }, options.map((o, i) => h('button', { type: 'button', onclick: () => on.say(o.text, o.intent) }, h('kbd', {}, String(i + 1)), h('span', {}, o.text)))),
      input,
    );
    log.scrollTop = log.scrollHeight;
    if (typing) input.focus();
  }

  // ---------------------------------------------------------------- full-screen cards

  function card(cls, ...kids) {
    $.card.className = `card ${cls}`;
    document.body.classList.toggle('completing', cls === 'complete');
    $.card.replaceChildren(h('div', { class: 'card-body' }, ...kids));
    $.card.hidden = false;
    const first = $.card.querySelector('[autofocus]');
    first?.focus({ preventScroll: true });
  }
  const closeCard = () => { document.body.classList.remove('completing'); $.card.hidden = true; $.card.replaceChildren(); };
  const button = (label, fn, extra = {}) => h('button', { type: 'button', onclick: fn, ...extra }, label);

  function restart(o, sim, { resume, again }) {
    card('restart', h('p', { class: 'why' }, o.reason), h('h1', {}, 'RESTART MISSION'),
      h('p', { class: 'whose' }, sim.s.mission?.id === 'speedrunner' ? 'Her screen. You are not supposed to be able to see it.' : 'His screen. You are not supposed to be able to see it.'),
      o.learned?.length ? h('div', { class: 'learned' }, h('b', {}, 'He saw this, so he will remember it'), h('ul', {}, o.learned.map((l) => h('li', {}, `${cap(l.text)}, near ${l.place}`)))) : null,
      h('div', { class: 'row' }, button('Go back to the start of the evening', again, { class: 'main', autofocus: true }),
        o.marks?.length ? o.marks.slice(-3).map((label) => button(`Skip to: ${label}`, () => resume(label))) : null),
      sim.meta.rook.length ? h('small', {}, `Things he remembers so far: ${sim.meta.rook.length}. Ordinary people remember none of it.`) : null);
  }

  function missionComplete(done) {
    card('complete', h('h1', {}, 'MISSION COMPLETE'), h('p', {}, '+ $12,000   RESPECT +'), h('small', {}, "Rook's screen"));
    setTimeout(done, 3200);
  }

  function receipt(o) {
    return h('div', { class: 'receipt' }, h('h2', {}, 'NYC TAXI'), h('table', {}, h('tbody', {}, o.lines.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b))))), h('p', { class: 'foot' }, o.foot), h('small', {}, 'THANK YOU. PLEASE DO NOT RIDE AGAIN.'));
  }

  function debrief({ id, result, receipt: slip }, sim, { replay, next, free }) {
    const attempts = sim.meta.finished[id]?.attempts || 1;
    card('debrief', h('div', { class: 'cols' },
      slip ? receipt(slip) : null,
      h('div', { class: 'story' }, h('small', {}, missions[id].title === result.title ? 'What actually happened' : missions[id].title), h('h1', {}, result.title),
        h('ol', {}, (result.chain || []).map((line) => h('li', {}, line))),
        id === 'passenger' ? null : h('p', { class: 'tries' }, attempts === 1 ? 'Nobody had to start the evening again.' : `It took ${attempts} evenings. ${id === 'speedrunner' ? 'She' : 'He'} remembers ${attempts === 2 ? 'both' : 'all'} of them. So do you.`),
        h('div', { class: 'row' }, replay ? button(`Watch it twice: ${{ passenger: 'her', speedrunner: 'her', fiveStars: 'their' }[id] || 'his'} version and yours`, replay, { class: 'main', autofocus: true }) : null, next ? button(`Next job: ${next.title}`, next.go, replay ? {} : { class: 'main', autofocus: true }) : null, button('Drive around for a while', free)))));
  }

  // ---------------------------------------------------------------- notebook, map, pause, title

  function openPanel(cls, ...kids) {
    $.panel.className = `panel ${cls}`;
    $.panel.replaceChildren(...kids);
    $.panel.hidden = false;
  }
  const closePanel = () => { document.body.classList.remove('boarding'); $.panel.hidden = true; $.panel.replaceChildren(); };

  function notebook(sim, streets) {
    const { meta, s } = sim;
    const said = Object.values(s.people).flatMap((p) => p.beliefs.filter((b) => b.shared || b.said).map((b) => [p, b])).slice(-10);
    const appts = s.appointments.filter((a) => a.place && a.status);
    const sheet = h('canvas', { width: 640, height: 420 });
    openPanel('notebook',
      h('header', {}, h('h2', {}, 'Notebook'), button('Close', on.closePanel)),
      h('div', { class: 'cols' },
        h('div', {}, s.mission?.id === 'mole' && meta.mole?.history.length ? h('div', { class: 'board' }, h('h3', {}, 'Which line is he listening to?'), boardTable(missions.mole.board(sim))) : null, h('h3', {}, 'Things you know'), meta.notes.length ? h('ul', {}, [...meta.notes].reverse().slice(0, 14).map((n) => h('li', {}, n.text, n.attempt < meta.attempt ? h('small', {}, ` evening ${n.attempt}`) : null))) : h('p', {}, 'Nothing yet. Look in the mirror more.')),
        h('div', {}, sheet,
          h('h3', {}, 'What Rook remembers'), meta.rook.length ? h('ul', {}, meta.rook.map((r) => h('li', {}, `${cap(r.text)}${r.place ? `, near ${r.place}` : ''}`))) : h('p', {}, 'Nothing that involves you.'),
          said.length ? [h('h3', {}, 'What people told you, and how they know'), h('ul', {}, said.map(([p, b]) => h('li', {}, h('b', {}, `${p.name} ${VIA[b.via] || 'says so'}: `), cap((b.text || b.kind).replace('{who}', b.who === 'you' ? 'you' : sim.nameOf(b.who, 'somebody'))), b.from ? h('small', {}, ` from ${sim.nameOf(b.from)}`) : null)))] : null,
          appts.length ? [h('h3', {}, 'Promises'), h('ul', {}, appts.map((a) => h('li', {}, `${sim.nameOf(a.who)}, ${PLACES[a.place].name}, ${formatClock(a.at)}: ${a.status}`)))] : null)));
    map(sim, streets, 1e9, sheet);
    mapAt = -1;
  }

  const boardTable = (o) => h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Line'), o.rook.map((_, i) => h('th', {}, `Evening ${i + 1}`)), o.asking >= 0 ? h('th', {}, 'Tonight') : null)),
    h('tbody', {}, o.rows.map((r, i) => h('tr', i === o.asking ? { class: 'asking' } : {}, r.map((c) => h('td', {}, c)))), h('tr', { class: 'rook' }, h('td', {}, 'Where Rook drove'), o.rook.map((c) => h('td', {}, c)), o.asking >= 0 ? h('td') : null)));
  function board(o) {
    openPanel('board', h('h2', {}, 'Which line is he listening to?'), boardTable(o));
    document.body.classList.add('boarding');
  }

  const toggle = (key, label, note) => h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: settings[key], onchange: (e) => on.setting(key, e.target.checked) }), h('span', {}, label, note ? h('small', {}, note) : null));
  const settingsList = () => h('div', { class: 'settings' }, toggle('voices', 'Read lines aloud', 'Uses the voices already on this computer'), toggle('music', 'Music on the radio'), toggle('contrast', 'High-contrast cues', 'Black captions, outlined people, brighter warnings'), toggle('slowCaptions', 'Keep captions up longer'), toggle('mirror', 'Keep the mirror on screen', 'Turn off for a faster frame rate'), toggle('grain', 'Surveillance grain'));
  const CONTROLS = [['W A S D', 'Drive or walk'], ['Space', 'Handbrake'], ['Shift', 'Nitro, or run'], ['Q', 'Look in the mirror'], ['H', 'Horn'], ['Tab', 'Notebook and map'], ['C', 'Glasses, once you have them'], ['Y', 'Hold to let time pass faster'], ['Drag', 'Look around'], ['Esc', 'Pause']];
  const controls = () => h('dl', { class: 'controls' }, CONTROLS.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));

  function pause(sim, { resume, retry, quit, free }) {
    openPanel('pause', h('header', {}, h('h2', {}, 'Parked'), button('Back to the street', resume, { class: 'main', autofocus: true })),
      h('div', { class: 'cols' }, h('div', {}, h('h3', {}, 'Controls'), controls()), h('div', {}, h('h3', {}, 'Settings'), settingsList(),
        h('div', { class: 'row' }, sim.s.mission?.id !== 'free' ? [button('Start this job again', retry), button('Leave the job and drive around', free)] : null, button('Title screen', quit)))));
  }

  function title({ progress, start, resume, job, sandbox }) {
    const done = progress?.finished || {};
    const any = Object.keys(done).length > 0;
    card('title', h('p', { class: 'kick' }, 'Thursday, 8:14 PM'), h('h1', {}, h('span', {}, 'OVERDRIVE'), 'LOCAL TRAFFIC'),
      h('p', { class: 'pitch' }, 'You drive a cab in somebody else’s video game. He can reload. Now you can remember.'),
      h('div', { class: 'row' }, any ? button('Back on shift', resume, { class: 'main', autofocus: true }) : null, button(any ? 'Start from the first night' : 'Start the shift', start, any ? {} : { class: 'main', autofocus: true })),
      any ? h('div', { class: 'jobs' }, JOBS.map((id, i) => {
        const open = i === 0 || done[JOBS[i - 1]] || done[id];
        return h('button', { type: 'button', disabled: !open, onclick: () => job(id) }, h('b', {}, missions[id].title), h('small', {}, done[id] ? `${done[id].title}. ${done[id].attempts} evening${done[id].attempts === 1 ? '' : 's'}` : open ? missions[id].brief : 'Not offered yet'));
      })) : controls(),
      h('details', {}, h('summary', {}, 'Settings'), settingsList()),
      h('a', { href: sandbox, class: 'old' }, 'Play the original Overdrive: Manhattan'));
  }

  function loading(frac, text) {
    if (!$.card.classList.contains('loading') || $.card.hidden) card('loading', h('h1', {}, h('span', {}, 'OVERDRIVE'), 'LOCAL TRAFFIC'), h('div', { class: 'bar' }, h('div')), h('p', {}, ''));
    $.card.querySelector('.bar div').style.transform = `scaleX(${frac})`;
    $.card.querySelector('.card-body p').textContent = text;
  }

  // ---------------------------------------------------------------- small things

  function splitBoard(o) {
    if (o.type === 'splits') {
      $.splits.hidden = !o.on;
      if (o.on) $.splits.replaceChildren(h('b', {}, `HER RUN ${o.runs}`));
    } else $.splits.append(h('div', { class: o.delta > 0.4 ? 'late' : 'good' }, h('span', {}, o.name), h('b', {}, `${o.delta >= 0 ? '+' : '−'}${Math.abs(o.delta).toFixed(1)}`)));
  }
  function flash(cls, ms = 700) {
    $.flash.className = `flash ${cls}`;
    void $.flash.offsetWidth;
    $.flash.classList.add('go');
    setTimeout(() => $.flash.classList.remove('go'), ms);
  }
  const labelPool = [];
  function labels(list) {
    while (labelPool.length < list.length) {
      const el = h('div', { class: 'tag' }, h('b'), h('i'), h('small'));
      labelPool.push(el);
      $.labels.append(el);
    }
    labelPool.forEach((el, i) => {
      const l = list[i];
      el.hidden = !l;
      if (!l) return;
      el.className = `tag ${l.kind}`;
      let words = false;
      [...el.children].forEach((c, k) => { if (c.textContent !== l.html[k]) { c.textContent = l.html[k]; words = true; } });
      if (words || !el.wide) el.wide = el.offsetWidth;
      const x = Math.max(el.wide / 2 + 6, Math.min(window.innerWidth / scale - el.wide / 2 - 6, l.x / scale));
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(l.y / scale, 50))}px) translate(-50%, -100%)`;
    });
  }
  function mirrorRect(show, big) {
    $.mirror.hidden = !show;
    if (!show) return null;
    $.mirror.classList.toggle('big', big);
    return $.mirror.firstChild.getBoundingClientRect();
  }
  // Shrink the whole display together when the window is too small for it, or the page is zoomed.
  let scale = 1;
  function fit() {
    scale = displayScale(window.innerWidth, window.innerHeight);
    root.style.setProperty('--fit', scale);
    root.classList.toggle('fitted', scale < 1);
  }
  fit();
  function applySettings() {
    document.body.classList.toggle('contrast', settings.contrast);
    document.body.classList.toggle('grain', settings.grain);
  }
  applySettings();

  return { $, caption, stepCaptions, clearCaptions, prompts, instruments, eyes, watched, map, talk, restart, missionComplete, debrief, notebook, board, pause, title, loading, closeCard, closePanel, splitBoard, flash, labels, mirrorRect, fit, applySettings, card, button, openPanel };
}
const cap = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
