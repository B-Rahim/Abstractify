import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, getTheme, isDark, setTheme, switchTheme } from '../src/theme';

const page = { documentElement: { dataset: {} as Record<string, string | undefined> } };
let system: 'light' | 'dark';

beforeEach(() => {
  system = 'light';
  page.documentElement.dataset = {};
  const kept = new Map<string, string>();
  vi.stubGlobal('document', page);
  vi.stubGlobal('dispatchEvent', () => true);
  vi.stubGlobal('matchMedia', () => ({ matches: system === 'dark' }));
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

describe('the theme of an exported file', () => {
  it('follows the computer until a click, and keeps the choice', () => {
    expect(isDark()).toBe(false);
    switchTheme();
    expect([getTheme(), page.documentElement.dataset.theme]).toEqual(['dark', 'dark']);
    page.documentElement.dataset = {}; // the file opened again
    applyTheme();
    expect(page.documentElement.dataset.theme).toBe('dark');
  });

  it('follows the computer again when switched back to what it has', () => {
    switchTheme();
    switchTheme();
    expect([getTheme(), page.documentElement.dataset.theme]).toEqual(['system', undefined]);
    system = 'dark';
    expect(isDark()).toBe(true);
  });

  it('works where the browser keeps nothing, as in a sandboxed frame', () => {
    const no = () => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no, removeItem: no });
    applyTheme();
    expect(getTheme()).toBe('system');
    switchTheme();
    expect([getTheme(), isDark()]).toEqual(['dark', true]);
    setTheme('system');
    expect(getTheme()).toBe('system');
  });
});
