import { describe, expect, it } from 'vitest';
import { applyEdits, buildProject, type EditOp } from '@abstractify/core';
import { layoutDiagram } from '@abstractify/layout';
import { columnAt, groupOps, groupParent, moveColumn, noteLinks, ungroupOps } from '../src/sequence';

// Columns, groups and notes of a sequence, edited from the canvas (ADR-0027).
const START = `s = sequence "S" {
  user = actor "User"

  cloud = container "Cloud" {
    api = rectangle "API"
    db  = cylinder  "DB"
  }

  mail = rectangle "Mail"

  user -> cloud.api "ask"
  cloud.api -> cloud.db "find"
  memo = note "kept"
  memo -- cloud.api
  cloud.api -> mail "send"
}
`;
const open = async (text: string) => {
  const project = buildProject({ name: 't', root: 'm.abs', files: [{ file: 'm.abs', text }] });
  expect(project.diagnostics).toEqual([]);
  const diagram = project.diagrams[0]!;
  const view = (await layoutDiagram(diagram, undefined)).views.find((v) => v.id === 's')!;
  const heads = view.nodes.filter((n) => n.lifeline).sort((a, b) => a.x - b.x);
  const x = (id: string) => { const n = view.nodes.find((k) => k.id === id)!; return n.x + n.width / 2; };
  return { diagram, view, x, columns: heads.map((n) => n.id), labels: view.edges.map((e) => e.label) };
};
const edit = (text: string, ops: EditOp[]) => {
  const r = applyEdits({ name: 't', root: 'm.abs', files: [{ file: 'm.abs', text }] }, 'm.abs', ops);
  if (!r.ok) throw new Error(r.error);
  return r.text;
};
const TOLD = ['ask', 'find', 'send'];

describe('columns of a sequence', () => {
  it('finds the place at a point: in a group, or beside it', async () => {
    const { view, x } = await open(START);
    expect(columnAt(view, 's', x('s.cloud.api') + 5)).toEqual({ parent: 's.cloud', before: 's.cloud.db' });
    expect(columnAt(view, 's', x('s.cloud.db') + 5)).toEqual({ parent: 's.cloud' });
    expect(columnAt(view, 's', x('s.user') + 5)).toEqual({ parent: 's', before: 's.cloud' });
    expect(columnAt(view, 's', 9999)).toEqual({ parent: 's' });
  });

  it('drags a participant into a group and out again, and an emptied group goes', async () => {
    const a = await open(START);
    const into = moveColumn(a.diagram, a.view, 's', 's.mail', a.x('s.cloud.api') + 5);
    expect(into.path).toBe('s.cloud.mail');
    const b = await open(edit(START, into.ops));
    expect(b.columns).toEqual(['s.user', 's.cloud.api', 's.cloud.mail', 's.cloud.db']);
    expect(b.labels).toEqual(TOLD);

    let text = START;
    for (const id of ['api', 'db']) {
      const now = await open(text);
      text = edit(text, moveColumn(now.diagram, now.view, 's', `s.cloud.${id}`, 9999).ops);
    }
    const c = await open(text);
    expect(c.columns).toEqual(['s.user', 's.mail', 's.api', 's.db']);
    expect(c.view.sequence!.groups).toEqual([]);
    expect(text).not.toContain('container');
    expect(c.labels).toEqual(TOLD);
  });

  it('puts participants in a group where the first one stands, and takes the group away again', async () => {
    const a = await open(START);
    const parent = groupParent('s', ['s.mail', 's.user'])!;
    const text = edit(START, groupOps(a.view, parent, 'people', 'People', ['s.mail', 's.user']));
    const b = await open(text);
    expect(b.columns).toEqual(['s.people.user', 's.people.mail', 's.cloud.api', 's.cloud.db']);
    expect(b.view.sequence!.groups.map((g) => g.label).sort()).toEqual(['Cloud', 'People']);
    expect(b.labels).toEqual(TOLD);
    const c = await open(edit(text, ungroupOps(b.diagram, 's.people')!));
    expect(c.columns).toEqual(['s.user', 's.mail', 's.cloud.api', 's.cloud.db']);
    expect(c.labels).toEqual(TOLD);
  });

  it('groups inside a group, and never what is not the sequence’s own', async () => {
    const a = await open(START);
    expect(groupParent('s', ['s.cloud.api', 's.cloud.db'])).toBe('s.cloud');
    expect(groupParent('s', ['s.user', 'other'])).toBeUndefined();
    const b = await open(edit(START, groupOps(a.view, 's.cloud', 'inner', 'Inner', ['s.cloud.api', 's.cloud.db'])));
    expect(b.view.sequence!.groups.map((g) => g.element)).toEqual(['s.cloud', 's.cloud.inner']);
    expect(b.labels).toEqual(TOLD);
  });

  it('does not take a group away with the messages written in it', async () => {
    const { diagram } = await open('s = sequence "S" {\n  g = container "G" {\n    a = rectangle "A"\n    b = rectangle "B"\n    a -> b "x"\n  }\n}\n');
    expect(ungroupOps(diagram, 's.g')).toBeUndefined();
  });

  it('links a note to several participants, on a side, and back', async () => {
    const wide = edit(START, [{ op: 'placeNote', path: 's.memo', on: ['s.user', 's.mail'] }]);
    const a = await open(wide);
    expect(noteLinks(a.diagram, a.view, 's.memo')).toEqual(['s.user', 's.mail']);
    expect(a.labels).toEqual(TOLD);
    const left = edit(wide, [{ op: 'placeNote', path: 's.memo', on: ['s.cloud.api'], side: 'left' }]);
    expect(left).toMatch(/memo = note "kept" \{ side: left \}\n\s*memo -- cloud\.api\n\s*cloud\.api -> mail "send"/);
    expect(edit(left, [{ op: 'placeNote', path: 's.memo', on: ['s.cloud.api'] }])).toBe(edit(START, []));
  });
});
