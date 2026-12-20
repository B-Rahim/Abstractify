import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyEdits, buildProject, type EditOp } from '../src/index.js';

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

  it('adds a note at a place in time, linked to a participant', () => {
    const r = run({ op: 'addNote', id: 'n1', label: 'checks the hash', on: 'login.auth', at: { owner: 'login', before: 'login.auth->login.db' } });
    expect(r.text).toMatch(/n1 += note "checks the hash"\n\s*n1 -- auth\n\s*auth -> db "findUser\(user\)"/);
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
});
