import { describe, expect, it } from 'vitest';
import { buildProject, formatDiagnostic, formatText, lineLook } from '@abstractify/core';
import { loadProject } from '@abstractify/core/node';
import { layoutDiagram, viewIds } from '../src/index.js';

// Sequence diagrams laid out by time (ADR-0027).
const corpus = (name: string) => new URL(`../../../corpus/${name}/`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const build = (text: string) => buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }] });

describe('sequence diagrams', () => {
  it('gives an empty sequence its own view to draw in (a new sequence page), and reads the page type', async () => {
    const p = build('title: "Pay"\npage: sequence\n\ns = sequence "S" {\n}\n');
    expect(p.diagnostics).toEqual([]);
    expect(p.diagrams[0]!.page).toBe('sequence');
    expect(viewIds(p.diagrams[0]!)).toEqual(['', 's']);
    const { views } = await layoutDiagram(p.diagrams[0]!, undefined);
    const v = views.find((x) => x.id === 's')!;
    expect(v.sequence?.slots).toEqual([expect.objectContaining({ owner: 's' })]);
    expect(v.width).toBeGreaterThan(0);
    const bad = build('page: sequense\n');
    expect(bad.diagnostics.map(formatDiagnostic)).toEqual([expect.stringContaining('unknown page type `sequense`. Did you mean `sequence`?')]);
  });

  it('gives an icon as participant room for its picture over its name', async () => {
    const head = async (kind: string) => {
      const { views } = await layoutDiagram(build(`s = sequence "S" {\n  a = ${kind} "A"\n}\n`).diagrams[0]!, undefined);
      return views.find((x) => x.id === 's')!.nodes.find((n) => n.id === 's.a')!.lifeline!.head;
    };
    expect(await head('icon')).toBe(await head('actor'));
    expect(await head('icon')).toBeGreaterThan(await head('rectangle'));
  });

  it('shows a frame dropped on a sequence with no participants yet', async () => {
    const p = build('s = sequence "S" {\n  f = loop "again" {}\n}\n');
    const { views } = await layoutDiagram(p.diagrams[0]!, undefined);
    const f = views.find((x) => x.id === 's')!.sequence!.fragments[0]!;
    for (const n of [f.x, f.y, f.width, f.height]) expect(Number.isFinite(n)).toBe(true);
    expect(f.width).toBeGreaterThan(100);
  });

  it('reads message kinds and refuses a misspelt one', () => {
    const p = build('s = sequence {\n a = rectangle\n b = rectangle\n a -> b "x" { message: return }\n a -> b { message: retrun }\n}');
    expect(p.diagrams[0]!.connections[0]!.message).toBe('return');
    expect(p.diagnostics.map(formatDiagnostic)).toEqual([expect.stringContaining('unknown message kind `retrun`. Did you mean `return`?')]);
    expect(lineLook('forward', undefined, {}, 'return')).toEqual({ source: 'none', target: 'open', dashed: true });
    expect(lineLook('forward', undefined, {}, 'async')).toEqual({ source: 'none', target: 'open', dashed: false });
  });

  it('keeps the order of a sequence when formatting', () => {
    const text = 's = sequence {\n  a = rectangle\n  b = rectangle\n  a -> b "one"\n  f = loop "again" {\n    b -> a "two"\n  }\n  n = note "hi"\n  n -- a\n  a -> b "three"\n}\n';
    const out = formatText('main.abs', text).text!;
    const at = (s: string) => out.indexOf(s);
    expect(at('"one"')).toBeLessThan(at('loop'));
    expect(at('b -> a "two"')).toBeGreaterThan(at('loop'));
    expect(at('"two"')).toBeLessThan(at('note'));
    expect(at('note')).toBeLessThan(at('"three"'));
  });

  it('lays the login sample out by time', async () => {
    const project = loadProject(corpus('uml-login'));
    expect(project.diagnostics.map(formatDiagnostic)).toEqual([]);
    const d = project.diagrams[0]!;
    // A sequence's fragments and parts have no view of their own.
    expect(viewIds(d)).toEqual(['', 'login']);
    const views = (await layoutDiagram(d)).views;
    // In its parent, the sequence is one block.
    expect(views[0]!.nodes.map((n) => [n.id, n.role])).toEqual([['login', 'block']]);
    const v = views.find((x) => x.id === 'login')!;
    // Participants in a row, in the order written, each with a lifeline.
    const heads = v.nodes.filter((n) => n.lifeline);
    expect(heads.map((n) => n.id)).toEqual(['login.user', 'login.browser', 'login.auth', 'login.db']);
    expect(heads.every((n, i) => i === 0 || n.x > heads[i - 1]!.x)).toBe(true);
    // Each message is a row below the one before, in the order written.
    const ys = v.edges.map((e) => e.points[0]!.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(v.edges.map((e) => e.label)).toEqual(['enter credentials', 'login(user, pw)', 'hash(pw)', 'findUser(user)', 'row', 'token', 'logLogin(user)', '401 error', 'loadWidget()', 'widget', 'show dashboard']);
    // A self-message loops back.
    expect(v.edges.find((e) => e.label === 'hash(pw)')!.points).toHaveLength(4);
    // A call opens a bar on the one called, its return closes it.
    const db = v.sequence!.activations.filter((a) => a.participant === 'login.db');
    const find = v.edges.find((e) => e.label === 'findUser(user)')!.points[0]!.y;
    const row = v.edges.find((e) => e.label === 'row')!.points[0]!.y;
    expect(db).toEqual([expect.objectContaining({ y: find, height: row - find })]);
    // Frames: an alt of two parts, then a loop, around the right rows.
    const [alt, loop] = v.sequence!.fragments;
    expect([alt!.kind, loop!.kind]).toEqual(['alt', 'loop']);
    expect(alt!.parts.map((p) => p.guard)).toEqual(['password ok', 'wrong password']);
    const token = v.edges.find((e) => e.label === 'token')!.points[0]!.y;
    expect(token).toBeGreaterThan(alt!.y);
    expect(token).toBeLessThan(alt!.parts[1]!.y);
    // The note has its own row, after the loop.
    const note = v.nodes.find((n) => n.id === 'login.memo')!;
    expect(note.y).toBeGreaterThan(loop!.y + loop!.height);
  });
});
