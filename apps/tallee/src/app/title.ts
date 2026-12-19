/** The sheet title for the top bar: its first line without the `#` header mark. */
export function displayTitle(title: string): string {
  return title.replace(/^#+\s*/, '').trim() || 'Tallee';
}
