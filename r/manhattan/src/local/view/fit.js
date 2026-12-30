// How the picture and the display share a small or zoomed window. No DOM and no Three.js, so it can be tested.

const ROOM = { w: 1000, h: 660 }; // what the display needs before the meter meets the instructions
const TIMED = 1280 * 720; // the picture size the frame budget was measured at

/** Scale for the whole display: 1 when it fits, smaller when it does not. Below a half nobody could read it. */
export function displayScale(w, h) {
  return Math.max(0.5, Math.min(1, w / ROOM.w, h / ROOM.h));
}

/**
 * Pixels to draw per CSS pixel. A zoomed page has few CSS pixels on many real ones and would look like
 * blocks, so it may draw up to 720p, but never finer than the screen.
 */
export function pixelRatio(w, h, screenRatio, { modest = false, quality = 0 } = {}) {
  const base = modest || quality >= 1 ? 1 : Math.min(screenRatio, 1.5);
  const ratio = Math.max(base, Math.min(screenRatio, Math.sqrt(TIMED / Math.max(1, w * h))));
  return quality >= 4 ? ratio * 0.75 : ratio;
}
