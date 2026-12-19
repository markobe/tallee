// Placeholder so the failing tests compile; the real class comes with the fix.
export class Autosave {
  currentId = '';
  constructor(..._args: unknown[]) {}
  edited(_text: string): void {}
  async open(_id: string): Promise<void> {}
}
