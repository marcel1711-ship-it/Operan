'use client';

// "Nautium shell": Operan's dashboard shown inside Nautium (iframe). Hides
// Operan's own navigation and uses Nautium's look. Only ever active inside a
// frame, so opening operan.io directly always looks like Operan.
const KEY = 'operan_shell';

export function isNautiumShell(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.self === window.top) return false;
  if (new URLSearchParams(window.location.search).get('shell') === 'nautium') {
    enableNautiumShell();
    return true;
  }
  try {
    return window.sessionStorage.getItem(KEY) === 'nautium';
  } catch {
    return false;
  }
}

export function enableNautiumShell() {
  if (typeof window === 'undefined' || window.self === window.top) return;
  try { window.sessionStorage.setItem(KEY, 'nautium'); } catch { /* storage blocked */ }
}
