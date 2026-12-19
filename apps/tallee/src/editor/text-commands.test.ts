import { describeEditorCommands } from './commands.contract';
import { TextEditorCommands } from './text-commands';

describeEditorCommands('TextEditorCommands', (text, cursor) => {
  const e = new TextEditorCommands(text, cursor);
  return { commands: e, text: () => e.text, cursor: () => e.cursor, select: (a, h) => e.select(a, h) };
});
