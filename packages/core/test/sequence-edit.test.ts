import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyEdits, buildProject, copyElements, type EditOp } from '../src/index.js';

// Drawing sequences by hand (ADR-0027): messages put, moved and wrapped at places in time.
const TEXT = readFileSync(new URL('../../../corpus/uml-login/login.abs', import.meta.url), 'utf8');
const project = { name: 't', root: 'login.abs', files: [{ file: 'login.abs', text: TEXT }] };
const run = (...ops: EditOp[]) => {
  const r = applyEdits(project, 'login.abs', ops);
  if (!r.ok) throw new Error(r.error);
  return r;
};
const labels = (text: string, owner = 'login') => {
  const d = buildProject({ ...project, files: [{ file: 'login.abs', text }] }).diagrams[0]!;
  return d.connections.filter((c) => c.owner === owner && c.label).sort((a, b) => a.span.offset - b.span.offset).map((c) => c.label);
};

describe('sequence edits', () => {
  it('puts a message before another, or at the end', () => {
    const r = run({ op: 'insertMessage', from: { path: 'login.browser' }, to: { path: 'login.db' }, label: 'peek()', at: { owner: 'login', before: 'login.auth->login.db' } });
    expect(labels(r.text).slice(0, 5)).toEqual(['enter credentials', 'login(user, pw)', 'hash(pw)', 'peek()', 'findUser(user)']);
    expect(r.created.connections).toHaveLength(1);
    const end = run({ op: 'insertMessage', from: { path: 'login.db' }, to: { path: 'login.db' }, label: 'vacuum()', message: 'async', at: { owner: 'login' } });
    expect(labels(end.text).at(-1)).toBe('vacuum()');
    expect(end.text).toContain('db -> db "vacuum()" { message: async }');
  });

  it('puts a message inside a part of a fragment', () => {
    const r = run({ op: 'insertMessage', from: { path: 'login.auth' }, to: { path: 'login.browser' }, label: 'retry', message: 'return', at: { owner: 'login.check.wrong' } });
    expect(labels(r.text, 'login.check.wrong')).toEqual(['401 error', 'retry']);
  });

  it('moves a message up, down, and into a fragment', () => {
    const up = run({ op: 'moveMessage', id: 'login.auth->login.auth', at: { owner: 'login', before: 'login.browser->login.auth' } });
    expect(labels(up.text).slice(0, 3)).toEqual(['enter credentials', 'hash(pw)', 'login(user, pw)']);
    const into = run({ op: 'moveMessage', id: 'login.auth->login.auth', at: { owner: 'login.widgets' } });
    expect(labels(into.text, 'login.widgets')).toEqual(['loadWidget()', 'widget', 'hash(pw)']);
  });

  it('wraps messages in a fragment', () => {
    const r = run({ op: 'wrapMessages', ids: ['login.auth->login.db', 'login.db->login.auth'], kind: 'opt', name: 'lookup', label: 'not cached' });
    expect(labels(r.text, 'login.lookup')).toEqual(['findUser(user)', 'row']);
    expect(r.text).toContain('lookup = opt "not cached" {');
    const alt = run({ op: 'wrapMessages', ids: ['login.browser->login.user'], kind: 'alt', name: 'done', label: 'ok' });
    expect(labels(alt.text, 'login.done.case1')).toEqual(['show dashboard']);
  });

  it('keeps every message in its place when a participant is renamed or moved into a group', () => {
    const all = (text: string) => buildProject({ ...project, files: [{ file: 'login.abs', text }] }).diagrams[0]!.connections.filter((c) => c.label).map((c) => `${c.owner}: ${c.label}`);
    const renamed = run({ op: 'rename', path: 'login.auth', id: 'service' });
    expect(all(renamed.text)).toEqual(all(TEXT));
    expect(renamed.text).toContain('service -> browser "token"');
    const grouped = run({ op: 'addElement', parent: 'login', id: 'backend', kind: 'container', label: 'Backend' }, { op: 'moveParticipant', path: 'login.backend', before: 'login.auth' }, { op: 'move', path: 'login.auth', parent: 'login.backend' }, { op: 'move', path: 'login.db', parent: 'login.backend' });
    expect(all(grouped.text)).toEqual(all(TEXT));
    expect(grouped.text).toContain('backend.auth -> backend.db "findUser(user)"');
  });

  it('adds a note at a place in time, linked to a participant', () => {
    const r = run({ op: 'addNote', id: 'n1', label: 'checks the hash', on: 'login.auth', at: { owner: 'login', before: 'login.auth->login.db' } });
    expect(r.text).toMatch(/n1 += note "checks the hash"\n\s*n1 -- auth\n\s*auth -> db "findUser\(user\)"/);
  });

  it('puts an empty fragment at a place in time, and messages can then go into it', () => {
    const r = run({ op: 'insertFragment', kind: 'loop', name: 'retry', label: 'up to 3 times', at: { owner: 'login', before: 'login.auth->login.db' } });
    expect(r.text).toMatch(/retry = loop "up to 3 times" \{\s*\}\s*auth -> db "findUser\(user\)"/);
    const p2 = { ...project, files: [{ file: 'login.abs', text: r.text }] };
    const into = applyEdits(p2, 'login.abs', [{ op: 'moveMessage', id: 'login.auth->login.db', at: { owner: 'login.retry' } }]);
    if (!into.ok) throw new Error(into.error);
    expect(labels(into.text, 'login.retry')).toEqual(['findUser(user)']);
    const alt = run({ op: 'insertFragment', kind: 'alt', name: 'choice', label: 'cached', at: { owner: 'login' } });
    expect(alt.text).toMatch(/choice = alt \{\s*case1 = case "cached" \{\s*\}\s*\}/);
    expect(applyEdits(project, 'login.abs', [{ op: 'insertFragment', kind: 'rectangle', name: 'x', at: { owner: 'login' } }]).ok).toBe(false);
  });

  it('refuses messages outside a sequence', () => {
    const r = applyEdits(project, 'login.abs', [{ op: 'insertMessage', from: { path: 'login.user' }, to: { path: 'login.db' }, at: { owner: '' } }]);
    expect(r.ok).toBe(false);
  });
});

describe('moving a participant', () => {
  const order = (text: string) => buildProject({ ...project, files: [{ file: 'login.abs', text }] }).diagrams[0]!.elements[0]!.children.filter((c) => !['alt', 'loop', 'note'].includes(c.kind)).map((c) => c.id);
  it('moves a column left, to the end, and keeps the messages', () => {
    expect(order(run({ op: 'moveParticipant', path: 'login.db', before: 'login.browser' }).text)).toEqual(['user', 'db', 'browser', 'auth']);
    const end = run({ op: 'moveParticipant', path: 'login.user' });
    expect(order(end.text)).toEqual(['browser', 'auth', 'db', 'user']);
    expect(labels(end.text)).toEqual(labels(TEXT));
  });

  it('deletes a frame with the messages in it, between participants outside it', () => {
    const r = run({ op: 'deleteElement', path: 'login.widgets' });
    expect(r.text).not.toContain('loadWidget()');
    expect(labels(r.text)).toEqual(labels(TEXT));
    const alt = run({ op: 'deleteElement', path: 'login.check' });
    expect(alt.text).not.toContain('401 error');
    expect(alt.text).toContain('loadWidget()');
  });

  it('copies a frame with its messages and pastes it in the same sequence', () => {
    const c = copyElements(project, 'login.abs', ['login.widgets']);
    if (!c.ok) throw new Error(c.error);
    const r = run({ op: 'paste', parent: 'login', text: c.text });
    expect(labels(r.text, 'login.widgets')).toEqual(['loadWidget()', 'widget']);
    expect(labels(r.text, 'login.widgets_2')).toEqual(['loadWidget()', 'widget']);
  });

  it('reads numbers, sides, and messages that create or end a participant', () => {
    const read = (body: string) => buildProject({ name: 't', root: 'a.abs', files: [{ file: 'a.abs', text: `s = sequence "S" {\n  a = rectangle "A"\n  b = rectangle "B"\n${body}\n}\n` }] });
    const p = read('  numbered: true\n  n = note "x" { side: left }\n  n -- a\n  a -> b { message: create }\n  a -> b { message: destroy }');
    expect(p.diagnostics).toEqual([]);
    const s = p.diagrams[0]!.elements[0]!;
    expect([s.numbered, s.children[2]!.side, ...p.diagrams[0]!.connections.map((c) => c.message)]).toEqual([true, 'left', undefined, 'create', 'destroy']);
    expect(read('  n = note "x" { side: lef }').diagnostics[0]!.message).toContain('`left`');
    expect(read('  c = rectangle "C" { side: left }').diagnostics[0]!.code).toBe('invalid-attribute');
    expect(read('  c = rectangle "C" { numbered: true }').diagnostics[0]!.code).toBe('invalid-attribute');
  });
});
