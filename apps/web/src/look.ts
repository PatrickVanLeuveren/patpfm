import { useSyncExternalStore } from 'react';
import type { Look } from '@patpfm/api-contract';
import { api } from './api';
import { t } from './i18n';

/**
 * How the app looks: the colour theme and light or dark. Kept with the user, so it follows them
 * to another device; a copy on this device lets the page paint in the right colours at once.
 */

export type { Look };
/** The colour themes, with the two colours their sample is drawn in. The colours themselves are in style.css. */
export const THEMES: { key: Look['theme']; name: string; hint: string; sample: [string, string] }[] = [
  { key: 'violet', name: t('Violet'), hint: t('The look the app came with'), sample: ['#6d4dff', '#ff4fa3'] },
  { key: 'ocean', name: t('Ocean'), hint: t('Blue into teal'), sample: ['#1668d6', '#12a5a8'] },
  { key: 'forest', name: t('Forest'), hint: t('Green, calm'), sample: ['#0b7d57', '#5aa63c'] },
  { key: 'sunset', name: t('Sunset'), hint: t('Orange into pink'), sample: ['#c2500e', '#e8457a'] },
  { key: 'rose', name: t('Rose'), hint: t('Pink into purple'), sample: ['#c22566', '#a45cf0'] },
  { key: 'slate', name: t('Slate'), hint: t('Grey-blue, little colour'), sample: ['#47577a', '#6f7f9f'] },
];
export const MODES: [Look['mode'], string][] = [
  ['system', t('Same as my device')],
  ['light', t('Light')],
  ['dark', t('Dark')],
];

const KEY = 'look';
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
/** A look from the server or this device, with what is not known replaced by the default. */
const clean = (v: unknown): Look => {
  const x = (v ?? {}) as { theme?: unknown; mode?: unknown };
  return {
    theme: THEMES.find((th) => th.key === x.theme)?.key ?? 'violet',
    mode: x.mode === 'light' || x.mode === 'dark' ? x.mode : 'system',
  };
};
function stored(): Look {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v) return clean(v);
  } catch {
    /* not readable: start fresh */
  }
  // Before themes existed only light or dark was kept on the device.
  const old = localStorage.getItem('theme');
  return clean({ mode: old });
}

let look = stored();
const listeners = new Set<() => void>();
export const isDark = (l: Look = look) => l.mode === 'dark' || (l.mode === 'system' && prefersDark.matches);
function paint() {
  const el = document.documentElement;
  el.dataset.theme = isDark() ? 'dark' : 'light';
  if (look.theme === 'violet') delete el.dataset.accent;
  else el.dataset.accent = look.theme;
}
function set(next: Look) {
  look = next;
  localStorage.setItem(KEY, JSON.stringify(look));
  paint();
  listeners.forEach((f) => f());
}
paint();
prefersDark.addEventListener('change', () => {
  paint();
  listeners.forEach((f) => f());
});

/** What the server has for this user wins over what this device remembered. */
export const adoptLook = (v: unknown) => {
  const n = clean(v);
  if (n.theme !== look.theme || n.mode !== look.mode) set(n);
};
/** Applies a change at once and saves it with the user. */
export function changeLook(change: Partial<Look>) {
  set(clean({ ...look, ...change }));
  return api('/look', { method: 'PUT', body: look });
}
export function useLook() {
  const l = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    () => look,
  );
  // The device switching between light and dark changes the outcome without changing the choice.
  const dark = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    () => isDark(),
  );
  return { look: l, dark };
}
