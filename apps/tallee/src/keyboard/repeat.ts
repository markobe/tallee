// Holding ⌫ keeps deleting, like the standard Android keyboard (spec: "What each key inserts").

/** The wait before the next repeat, after `done` repeats so far. */
export function repeatDelay(done: number): number {
  if (done === 0) return 400;
  return done < 10 ? 100 : 40;
}
