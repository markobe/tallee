// Spec: Front end → Phone keyboard → "Space bar as a cursor pad".
import { describe, expect, it } from 'vitest';
import { CURSOR_STEP_PX, SpacePad } from './space';

describe('SpacePad', () => {
  it('is a plain space when the finger barely moves', () => {
    const pad = new SpacePad(100);
    expect(pad.move(105)).toBe(0);
    expect(pad.release()).toBe('space');
  });

  it('moves one character per step of travel, following the finger', () => {
    const pad = new SpacePad(100);
    expect(pad.move(100 + CURSOR_STEP_PX)).toBe(1);
    expect(pad.move(100 + CURSOR_STEP_PX * 3.5)).toBe(2);
    expect(pad.move(100 - CURSOR_STEP_PX)).toBe(-4);
    expect(pad.cursorMode).toBe(true);
    expect(pad.release()).toBe('none');
  });

  it('enters cursor mode on hold, then types nothing on release', () => {
    const pad = new SpacePad(100);
    pad.hold();
    expect(pad.cursorMode).toBe(true);
    expect(pad.move(100 - CURSOR_STEP_PX * 2)).toBe(-2);
    expect(pad.release()).toBe('none');
  });

  it('types nothing after a hold even with no slide', () => {
    const pad = new SpacePad(0);
    pad.hold();
    expect(pad.release()).toBe('none');
  });
});
