import type { EditorCommands } from '../editor';
import type { KeyAction } from './layout';

/** Apply a key's edit to the sheet. Layer and shift keys change only the keyboard. */
export function applyAction(action: KeyAction, commands: EditorCommands): void {
  switch (action.kind) {
    case 'text':
      return commands.insertText(action.text);
    case 'chip':
      return commands.insertChip(action.word);
    case 'function':
      // The chip rule gives the space before; drop the space after, then open the bracket.
      commands.insertChip(action.name);
      commands.deleteBackward();
      return commands.insertText('(');
    case 'delete':
      return commands.deleteBackward();
    case 'enter':
      return commands.enter();
    case 'move':
      return commands.moveCursor(action.direction);
    case 'layer':
    case 'shift':
      return;
  }
}
