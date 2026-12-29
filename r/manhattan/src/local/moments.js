// Which ten seconds the replay shows, and how it says how far apart they were.

// Pick the ten seconds worth showing from each side.
export function chooseMoments(clips) {
  const truth = clips.filter((c) => c.kind === 'truth');
  const his = clips.filter((c) => c.kind === 'rook');
  if (!truth.length || !his.length) return null;
  const theirs = his.find((c) => c.label === c.label.toUpperCase()) || his[his.length - 1];
  const mine = truth.filter((c) => c.how && c.t <= theirs.t).pop() || truth.find((c) => c.how) || truth[truth.length - 1];
  return { truth: mine, rook: theirs, apart: Math.max(0, theirs.clock - mine.clock) };
}

// How long before his big moment yours was, the way an editor would write it on the screen.
export function howLongBefore(minutes) {
  const n = Math.round(minutes);
  const words = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'];
  return minutes < 0.06 ? 'MEANWHILE' : n < 1 ? 'MOMENTS EARLIER' : `${words[n] || n} MINUTE${n === 1 ? '' : 'S'} EARLIER`;
}
