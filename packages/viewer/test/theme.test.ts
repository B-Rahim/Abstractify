import { beforeEach, describe, expect, it, vi } from 'vitest';

// The page, in the small part the theme uses.
const store = new Map<string, string>();
let systemDark = false;
const root = { dataset: {} as Record<string, string> };
const target = new EventTarget();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
vi.stubGlobal('matchMedia', () => ({ matches: systemDark, addEventListener() {}, removeEventListener() {} }));
vi.stubGlobal('document', { documentElement: root });
vi.stubGlobal('addEventListener', target.addEventListener.bind(target));
vi.stubGlobal('removeEventListener', target.removeEventListener.bind(target));
vi.stubGlobal('dispatchEvent', target.dispatchEvent.bind(target));

const { applyTheme, getTheme, isDark, applySheet, getSheet, onThemeChange, setLook, setSheet, setTheme } = await import('../src/theme');

describe('theme', () => {
  beforeEach(() => {
    store.clear();
    root.dataset = {};
    systemDark = false;
  });

  it('follows the computer until the user picks one, and remembers the pick', () => {
    expect(getTheme()).toBe('system');
    systemDark = true;
    expect(isDark()).toBe(true);
    setTheme('light');
    expect(getTheme()).toBe('light');
    expect(root.dataset.theme).toBe('light');
    expect(isDark()).toBe(false);
    setTheme('system');
    expect(store.size).toBe(0);
    expect(root.dataset.theme).toBeUndefined();
  });

  it('applies the stored theme at start-up', () => {
    store.set('abstractify.theme', 'dark');
    applyTheme();
    expect(root.dataset.theme).toBe('dark');
  });

  it('keeps the sheet apart from the theme: light until the user picks dark, and remembered', () => {
    setTheme('dark');
    applySheet();
    expect(getSheet()).toBe('light');
    expect(root.dataset).toEqual({ theme: 'dark', sheet: 'light' });
    setSheet('dark');
    root.dataset = {};
    applySheet();
    expect(root.dataset.sheet).toBe('dark');
    setTheme('light');
    expect(getSheet()).toBe('dark');
  });

  it('tells listeners (the DSL panel) when the theme changes', () => {
    const seen: boolean[] = [];
    const stop = onThemeChange(() => seen.push(isDark()));
    setTheme('dark');
    setTheme('light');
    stop();
    setTheme('dark');
    expect(seen).toEqual([true, false]);
  });
});

describe('picking a theme', () => {
  it('takes the canvas with it, which can still be switched on its own', () => {
    expect(setLook('dark')).toBe('dark');
    expect([getTheme(), getSheet()]).toEqual(['dark', 'dark']);
    setSheet('light');
    expect([getTheme(), getSheet()]).toEqual(['dark', 'light']);
    expect(setLook('light')).toBe('light');
    expect(getSheet()).toBe('light');
  });
});
