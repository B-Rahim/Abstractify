import { expect, it } from 'vitest';
import { panelKey } from '../src/SidePanels.js';

const press = (code: string, keys: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}, altGr = false) =>
  panelKey({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...keys, getModifierState: (k) => altGr && k === 'AltGraph' });

it("hides and shows the side panels with VS Code's keys", () => {
  expect(press('KeyB', { ctrlKey: true })).toBe('left');
  expect(press('KeyB', { ctrlKey: true, altKey: true })).toBe('right');
  expect(press('KeyB', { metaKey: true })).toBe('left');
});

it('leaves other keys alone: typing, To back, and what AltGr types', () => {
  expect(press('KeyB')).toBeUndefined();
  expect(press('KeyB', { ctrlKey: true, shiftKey: true })).toBeUndefined();
  expect(press('KeyB', { ctrlKey: true, altKey: true }, true)).toBeUndefined();
  expect(press('KeyJ', { ctrlKey: true })).toBeUndefined();
});
