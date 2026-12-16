export type Choice = 'yes' | 'no';
const preference = 'raui_visitor_statistics_v3';
let inMemory: Choice | null = null;
export function readChoice() {
  if (inMemory !== null) return inMemory;
  try {
    const value = localStorage.getItem(preference);
    if (value === 'yes' || value === 'no') return value;
    return localStorage.getItem('raui_visitor_statistics_v2') === 'no' ||
      localStorage.getItem('raui_visitor_statistics') === 'no'
      ? 'no'
      : null;
  } catch {
    return inMemory;
  }
}
export function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(preference, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(preference, notify);
  };
}
export function choose(value: Choice) {
  try {
    localStorage.setItem(preference, value);
    inMemory = null;
  } catch {
    inMemory = value;
  }
  window.dispatchEvent(new Event(preference));
}
