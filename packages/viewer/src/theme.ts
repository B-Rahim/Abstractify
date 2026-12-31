/**
 * Light or dark, chosen by the user (draw.io's Appearance): `system` follows the
 * computer's setting. The colours are CSS `light-dark()` pairs, so the choice is
 * only `color-scheme` on the page (styles.css: `:root[data-theme]`). Kept in the
 * browser, like the other view settings.
 */
export type Theme = 'system' | 'light' | 'dark';

const KEY = 'abstractify.theme';
const EVENT = 'abstractify-theme';
const media = () => matchMedia('(prefers-color-scheme: dark)');

export function getTheme(): Theme {
  let t: string | null | undefined;
  try {
    t = localStorage.getItem(KEY);
  } catch {
    // An exported file in a sandboxed frame has no storage: the choice lasts while it is open.
    t = document.documentElement.dataset.theme;
  }
  return t === 'light' || t === 'dark' ? t : 'system';
}

/** Puts a theme on the page now (also at start-up, before the first paint). */
export function applyTheme(t: Theme = getTheme()): void {
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

export function setTheme(t: Theme): void {
  try {
    if (t === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {
    // Not kept; see getTheme.
  }
  applyTheme(t);
  dispatchEvent(new Event(EVENT));
}

/** Whether the page is dark now, whichever way it was decided. */
export function isDark(t: Theme = getTheme()): boolean {
  return t === 'dark' || (t === 'system' && media().matches);
}

/**
 * The exported viewer's one button: the other of light and dark. What the
 * computer has anyway is not kept as a choice, so the file follows it again
 * (the editor has the system's theme in its View menu instead).
 */
export function switchTheme(): void {
  const dark = !isDark();
  setTheme(dark === isDark('system') ? 'system' : dark ? 'dark' : 'light');
}

/** Calls `fn` when the theme or the computer's setting changes. Returns the unsubscribe. */
export function onThemeChange(fn: () => void): () => void {
  const m = media();
  m.addEventListener('change', fn);
  addEventListener(EVENT, fn);
  return () => {
    m.removeEventListener('change', fn);
    removeEventListener(EVENT, fn);
  };
}

/**
 * The editor's sheet (the canvas), apart from the frame around it: light unless
 * the user picks dark (View > Dark canvas), so the drawing stands out in a dark
 * frame and looks as it will on paper. The exported viewer never calls
 * `applySheet`: its canvas follows the reader's own light or dark.
 */
export type Sheet = 'light' | 'dark';

const SHEET_KEY = 'abstractify.sheet';

export const getSheet = (): Sheet => (localStorage.getItem(SHEET_KEY) === 'dark' ? 'dark' : 'light');

export function applySheet(s: Sheet = getSheet()): void {
  document.documentElement.dataset.sheet = s;
}

export function setSheet(s: Sheet): void {
  localStorage.setItem(SHEET_KEY, s);
  applySheet(s);
}

/** Picking the editor's theme takes the canvas with it; the canvas can then be switched on its own. Returns the sheet. */
export function setLook(t: Theme): Sheet {
  setTheme(t);
  const s: Sheet = isDark(t) ? 'dark' : 'light';
  setSheet(s);
  return s;
}
