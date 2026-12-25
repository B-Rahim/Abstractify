import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { afterClosing, copyTitle, openTabs, pageFile, pageText, retitle, type PageKind } from '../src/page-kinds';

// Pages (draw.io's page tabs, ADR-0028): a new page's text, file name and copies.
describe('pages', () => {
  it('starts every kind of page blank or from an example, and each one parses', () => {
    for (const kind of ['general', 'flowchart', 'class', 'entity', 'sequence'] as PageKind[]) {
      for (const template of [false, true]) {
        const text = pageText(kind, 'My "flow"', template);
        // Not the main page: a blank page must still be a page (it once was not, and nothing showed).
        const p = buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text: 'x = rectangle\n' }, { file: 'a.abs', text }] });
        expect(p.diagnostics, `${kind} ${template}`).toEqual([]);
        const d = p.diagrams.find((x) => x.file === 'a.abs')!;
        expect(d, `${kind} ${template} is a page`).toBeDefined();
        expect(d.title).toBe('My "flow"');
        expect(d.page).toBe(kind === 'general' ? undefined : kind);
        // A sequence page holds one sequence, which it opens on.
        if (kind === 'sequence') expect(d.elements.map((e) => e.kind)).toEqual(['sequence']);
        if (!template && kind !== 'sequence') expect(d.elements).toEqual([]);
        if (template) expect(d.connections.length).toBeGreaterThan(0);
      }
    }
  });

  it('names the file after the page, beside the main page, without taking a used name', () => {
    expect(pageFile('Checkout flow', [])).toBe('checkout-flow.abs');
    expect(pageFile('Checkout flow', ['checkout-flow.abs', 'checkout-flow-2.abs'])).toBe('checkout-flow-3.abs');
    expect(pageFile('Login', [], 'docs')).toBe('docs/login.abs');
    expect(pageFile('!!!', [])).toBe('item.abs');
  });

  it('titles a copy, and changes the title line of its text', () => {
    expect(copyTitle('Login', ['Login'])).toBe('Copy of Login');
    expect(copyTitle('Login', ['Copy of Login'])).toBe('Copy of Login 2');
    expect(retitle('title: "Login"\na = rectangle\n', 'Copy of Login')).toBe('title: "Copy of Login"\na = rectangle\n');
    expect(retitle('a = rectangle\n', 'X')).toBe('title: "X"\na = rectangle\n');
  });
});

// Tabs are the open pages (ADR-0045).
describe('open tabs', () => {
  const files = ['main.abs', 'a.abs', 'b.abs', 'c.abs'];
  it('are the opened pages that still exist, and the one on the canvas', () => {
    expect(openTabs([], files, 'main.abs')).toEqual(['main.abs']);
    expect(openTabs(['b.abs', 'gone.abs', 'a.abs', 'b.abs'], files, 'a.abs')).toEqual(['b.abs', 'a.abs']);
    expect(openTabs(['b.abs'], files, 'c.abs')).toEqual(['b.abs', 'c.abs']);
    // A page just made is not there until the next build.
    expect(openTabs(['b.abs'], files, 'new.abs')).toEqual(['b.abs']);
  });

  it('close to the next page, else the one before', () => {
    const tabs = ['a.abs', 'b.abs', 'c.abs'];
    expect(afterClosing(tabs, ['b.abs'], 'b.abs')).toBe('c.abs');
    expect(afterClosing(tabs, ['c.abs'], 'c.abs')).toBe('b.abs');
    expect(afterClosing(tabs, ['a.abs', 'b.abs'], 'b.abs')).toBe('c.abs');
    // Another page's tab: the canvas stays.
    expect(afterClosing(tabs, ['a.abs'], 'b.abs')).toBeUndefined();
    expect(afterClosing(['a.abs'], ['a.abs'], 'a.abs')).toBeUndefined();
  });
});
