// Chip row 2's variable chips (spec: Front end → Phone keyboard).

const ASSIGNMENT = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*=/u;

/** The sheet's most recently defined variable names, newest first. */
export function recentVariables(text: string, count = 3): string[] {
  const names: string[] = [];
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0 && names.length < count; i--) {
    const name = ASSIGNMENT.exec(lines[i])?.[1];
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}
