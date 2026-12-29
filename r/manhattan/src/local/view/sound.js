// Everything you hear. The older game's synth is reused for effects; this adds the cab, the radio
// station and voices. Speech uses only voices installed on this computer, and is always captioned.

import { CityAudio } from '../../audio.js';
import { clamp, hashString } from '../util.js';

const CHORDS = [[220, 261.6, 329.6, 392], [174.6, 220, 261.6, 329.6], [196, 246.9, 293.7, 370], [164.8, 196, 246.9, 293.7]];
const REUSE = { explosion: 'explosion', crash: 'hit', coin: 'coin', meter: 'cash', wanted: 'wanted', mission_complete: 'mission_complete' };

export function createSound(settings) {
  const city = new CityAudio();
  let engine = null;
  let music = null;
  let queue = [];
  let speaking = false;
  let voices = [];

  function voiceList() {
    if (!('speechSynthesis' in window)) return [];
    if (!voices.length) voices = speechSynthesis.getVoices().filter((v) => v.localService && /^en/i.test(v.lang));
    return voices;
  }
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { voices = []; voiceList(); };

  function unlock() {
    if (!city.unlock()) return;
    if (!engine && city.ctx) build();
  }

  function build() {
    const c = city.ctx;
    const out = city.masterGain;
    const osc = c.createOscillator();
    const sub = c.createOscillator();
    const lp = c.createBiquadFilter();
    const g = c.createGain();
    osc.type = 'sawtooth';
    sub.type = 'triangle';
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    g.gain.value = 0;
    osc.connect(lp);
    sub.connect(lp);
    lp.connect(g).connect(out);
    osc.start();
    sub.start();
    const skid = c.createBufferSource();
    skid.buffer = city.noiseBuffer;
    skid.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1500;
    bp.Q.value = 2.4;
    const sg = c.createGain();
    sg.gain.value = 0;
    skid.connect(bp).connect(sg).connect(out);
    skid.start();
    engine = { osc, sub, lp, g, sg, bp };

    // Morrow FM plays the same four slow chords all night, through a small speaker.
    const mg = c.createGain();
    mg.gain.value = 0;
    const speaker = c.createBiquadFilter();
    speaker.type = 'lowpass';
    speaker.frequency.value = 2600;
    mg.connect(speaker).connect(out);
    music = { g: mg, speaker, bar: 0, next: c.currentTime + 0.2 };
  }

  const tone = (freq, at, len, gain, type = 'sine', dest = city.sfxGain, to = null) => {
    const c = city.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (to) o.frequency.exponentialRampToValueAtTime(to, at + len);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.02, len * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + len + 0.05);
  };
  const noise = (at, len, gain, freq, q = 1, type = 'bandpass') => {
    const c = city.ctx;
    const s = c.createBufferSource();
    s.buffer = city.noiseBuffer;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(f).connect(g).connect(city.sfxGain);
    s.start(at, Math.random() * 2, len + 0.1);
  };

  function schedule() {
    const c = city.ctx;
    while (music.next < c.currentTime + 0.6) {
      const t = music.next;
      const chord = CHORDS[Math.floor(music.bar / 2) % CHORDS.length];
      const beat = 0.74;
      for (const f of chord) tone(f, t, beat * 3.8, 0.05, 'triangle', music.g);
      tone(chord[0] / 2, t, beat * 1.6, 0.16, 'sine', music.g);
      tone(chord[2] / 2, t + beat * 2.5, beat, 0.1, 'sine', music.g);
      const tune = [3, 2, 1, 3, 0, 2][music.bar % 6];
      tone(chord[tune] * 2, t + beat * 1.5, beat * 0.9, 0.045, 'sine', music.g);
      if (music.bar % 3 !== 1) tone(chord[(tune + 1) % 4] * 2, t + beat * 3, beat * 0.8, 0.035, 'sine', music.g);
      for (let i = 0; i < 4; i++) tone(i % 2 ? 180 : 62, t + beat * i, i % 2 ? 0.05 : 0.16, i % 2 ? 0.05 : 0.2, 'sine', music.g, i % 2 ? 120 : 40);
      music.next += beat * 4;
      music.bar++;
    }
  }

  function effect(name, volume = 1) {
    if (!city.ctx || city.isMuted?.() || volume < 0.04) return;
    if (REUSE[name] && volume > 0.3) return city.play(REUSE[name]);
    const t = city.ctx.currentTime;
    const v = volume;
    const list = {
      lock: () => { tone(900, t, 0.05, 0.4 * v, 'square'); tone(420, t + 0.05, 0.07, 0.5 * v, 'square'); noise(t, 0.05, 0.5 * v, 2400); },
      click: () => tone(1300, t, 0.03, 0.25 * v, 'square'),
      handle: () => { for (const d of [0, 0.16]) { noise(t + d, 0.07, 0.9 * v, 900, 2); tone(170, t + d, 0.08, 0.35 * v, 'square'); } },
      door: () => { noise(t, 0.09, 0.8 * v, 380, 1); tone(95, t + 0.03, 0.16, 0.7 * v, 'sine', undefined, 52); },
      bell: () => { for (const d of [0, 0.13]) tone(2350, t + d, 0.34, 0.24 * v); },
      static: () => { noise(t, 0.42, 0.42 * v, 2600, 0.6); noise(t + 0.46, 0.09, 0.5 * v, 1800, 1); },
      paper: () => { for (let i = 0; i < 4; i++) noise(t + i * 0.06, 0.08, 0.3 * v, 4200 + i * 500, 0.8, 'highpass'); },
      seal: () => { noise(t, 0.3, 0.2 * v, 700); tone(240, t + 0.24, 0.12, 0.35 * v, 'sine', undefined, 120); },
      hiss: () => noise(t, 1.5, 0.75 * v, 5200, 0.5, 'highpass'),
      alarm: () => { for (let i = 0; i < 6; i++) tone(i % 2 ? 640 : 860, t + i * 0.17, 0.16, 0.2 * v, 'square'); },
      horn: () => { tone(392, t, 0.42, 0.3 * v, 'sawtooth'); tone(494, t, 0.42, 0.24 * v, 'sawtooth'); },
      siren: () => tone(620, t, 1.1, 0.2 * v, 'sawtooth', undefined, 1080),
      coin: () => { tone(1318, t, 0.1, 0.3 * v); tone(1760, t + 0.09, 0.3, 0.3 * v); },
      crash: () => { noise(t, 0.35, v, 500, 0.7); tone(110, t, 0.24, 0.6 * v, 'square', undefined, 45); },
      explosion: () => { noise(t, 1.2, v, 160, 0.5, 'lowpass'); tone(70, t, 0.9, 0.7 * v, 'sine', undefined, 28); },
      print: () => { for (let i = 0; i < 14; i++) noise(t + i * 0.055, 0.035, 0.26 * v, 3100, 3); },
      rewind: () => { tone(1400, t, 0.8, 0.14 * v, 'sawtooth', undefined, 90); noise(t, 0.8, 0.3 * v, 1500, 0.5); },
      shutter: () => { noise(t, 0.04, 0.6 * v, 3000); noise(t + 0.07, 0.05, 0.5 * v, 2200); },
    };
    list[name]?.();
  }

  // Volume falls with distance from you.
  const play = (name, x, z, you) => {
    const d = x === null || x === undefined || !you ? 0 : Math.hypot(x - you.x, z - you.z);
    effect(name, name === 'explosion' ? clamp(1.25 - d / 260, 0, 1) : clamp(1.1 - d / 75, 0, 1));
  };

  function next() {
    if (speaking || !queue.length || !settings.voices || city.isMuted?.()) return;
    const list = voiceList();
    if (!list.length) return;
    const { who, text, kind } = queue.shift();
    const woman = /dispatch|mira|juno|calder|pilar|vex|abadi|priya|denise|dolores/i.test(who || '') || hashString(who || '') % 2 === 0;
    const pool = list.filter((v) => (/zira|hazel|susan|female|samantha|karen|jenny|aria/i.test(v.name)) === woman);
    const u = new SpeechSynthesisUtterance(text);
    u.voice = (pool.length ? pool : list)[hashString(who || 'x') % (pool.length || list.length)];
    u.rate = kind === 'dispatch' ? 1.12 : /juno|vex/i.test(who || '') ? 1.22 : 1.06;
    u.pitch = clamp(0.8 + (hashString(`p${who}`) % 50) / 100, 0.7, 1.35);
    u.volume = kind === 'radio' ? 0.62 : 0.9;
    u.onend = u.onerror = () => { speaking = false; next(); };
    speaking = true;
    speechSynthesis.speak(u);
  }
  function speak(who, text, kind) {
    if (!settings.voices || !text || !('speechSynthesis' in window)) return;
    if (queue.length > 3) queue = queue.slice(-2);
    // The station waits its turn. People in front of you do not.
    if (kind === 'radio' && (speaking || queue.length > 1)) return;
    queue.push({ who, text: text.replace(/[“”]/g, ''), kind });
    next();
  }
  function hush() {
    queue = [];
    speaking = false;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  function update(car, { inCar, radio, paused }) {
    if (!engine) return;
    const t = city.ctx.currentTime;
    const speed = Math.abs(car.speed);
    const gear = 1 + Math.min(4, Math.floor(speed / 8));
    const rev = 46 + ((speed % 8) / 8) * 46 + gear * 7;
    const quiet = paused || city.isMuted?.();
    engine.osc.frequency.setTargetAtTime(rev, t, 0.06);
    engine.sub.frequency.setTargetAtTime(rev / 2, t, 0.06);
    engine.lp.frequency.setTargetAtTime(170 + speed * 17, t, 0.08);
    engine.g.gain.setTargetAtTime(quiet || !inCar ? 0 : 0.05 + Math.min(0.07, speed * 0.003), t, 0.1);
    engine.sg.gain.setTargetAtTime(!quiet && inCar && car.drifting && speed > 5 ? 0.09 : 0, t, 0.05);
    music.g.gain.setTargetAtTime(quiet || !radio || !settings.music ? 0 : inCar ? (speaking ? 0.12 : 0.34) : 0.05, t, 0.3);
    music.speaker.frequency.setTargetAtTime(inCar ? 2600 : 420, t, 0.2);
    schedule();
  }

  return {
    unlock, play, effect, speak, hush, update,
    siren: (on) => city.setSirenActive?.(on),
    mute: (m) => { city.setMuted?.(m); if (m) hush(); },
  };
}
