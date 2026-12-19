// The ABC layer's space bar as a cursor pad (spec: "Space bar as a cursor pad").

/** Finger travel per cursor step. */
export const CURSOR_STEP_PX = 12;
/** Holding space this long starts cursor mode. */
export const HOLD_MS = 400;

/** Tracks one touch on space: how far to move the cursor, and whether to type a space. */
export class SpacePad {
  cursorMode = false;
  private applied = 0;

  constructor(private readonly startX: number) {}

  hold(): void {
    this.cursorMode = true;
  }

  /** The finger is at `x`: returns how many characters to move (negative is left). */
  move(x: number): number {
    const steps = Math.trunc((x - this.startX) / CURSOR_STEP_PX);
    const delta = steps - this.applied;
    if (delta !== 0) this.cursorMode = true;
    this.applied = steps;
    return delta;
  }

  /** The finger lifted: a plain tap types a space, cursor mode types nothing. */
  release(): 'space' | 'none' {
    return this.cursorMode ? 'none' : 'space';
  }
}
