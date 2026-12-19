// Spec: Front end → Phone keyboard → "What each key inserts", run against the
// reference editor (TextEditorCommands).
import { describe, expect, it } from 'vitest';
import { TextEditorCommands } from '../editor/text-commands';
import { applyAction } from './actions';

function edit(text: string, ...actions: Parameters<typeof applyAction>[0][]) {
  const ed = new TextEditorCommands(text);
  for (const a of actions) applyAction(a, ed);
  return ed;
}

describe('applyAction', () => {
  it('types text at the cursor', () => {
    expect(edit('12', { kind: 'text', text: ' × ' }, { kind: 'text', text: '3' }).getText()).toBe('12 × 3');
  });

  it('inserts word chips with the chip spacing rule', () => {
    expect(edit('5', { kind: 'chip', word: 'km' }).getText()).toBe('5 km ');
    expect(edit('5 km ', { kind: 'chip', word: 'in' }).getText()).toBe('5 km in ');
    expect(edit('x', { kind: 'chip', word: '=' }, { kind: 'text', text: '2' }).getText()).toBe('x = 2');
  });

  it('inserts a function name with an open bracket and no space after', () => {
    expect(edit('', { kind: 'function', name: 'sqrt' }).getText()).toBe('sqrt(');
    expect(edit('2 +', { kind: 'function', name: 'round' }).getText()).toBe('2 + round(');
    expect(edit('(', { kind: 'function', name: 'sqrt' }).getText()).toBe('(sqrt(');
    const ed = edit('2 + ', { kind: 'function', name: 'sqrt' });
    expect(ed.getText()).toBe('2 + sqrt(');
    expect(ed.cursor).toBe(9);
  });

  it('deletes, splits lines and moves the cursor', () => {
    expect(edit('123', { kind: 'delete' }).getText()).toBe('12');
    expect(edit('1\n2', { kind: 'move', direction: 'up' }, { kind: 'enter' }).getText()).toBe('1\n\n2');
    const ed = edit('12', { kind: 'move', direction: 'left' }, { kind: 'text', text: '.' });
    expect(ed.getText()).toBe('1.2');
  });

  it('leaves the text alone for layer and shift keys', () => {
    expect(edit('7', { kind: 'layer', layer: 'letters' }, { kind: 'shift' }).getText()).toBe('7');
  });
});
