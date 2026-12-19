/** A short note at the bottom of the screen ("Copied 4,420"). */
export function toast(message: string, ms = 1400): void {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), ms);
}
