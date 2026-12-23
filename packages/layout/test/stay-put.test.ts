import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { emptySidecar, layoutDiagram, type Sidecar, type View } from '../src/index.js';

const diagram = (text: string) => buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }).diagrams[0]!;
const lay = async (text: string, prev: Sidecar = emptySidecar()) => layoutDiagram(diagram(text), prev);
const at = (v: View, id: string) => { const n = v.nodes.find((x) => x.id === id)!; return { x: n.x, y: n.y }; };
/** Puts a node somewhere, as a drag does: placed by hand. */
function place(s: Sidecar, id: string, x: number, y: number): Sidecar {
  const c = structuredClone(s);
  Object.assign(c.views['']!.view.nodes.find((n) => n.id === id)!, { x, y });
  c.views['']!.pinned = [...(c.views['']!.pinned ?? []), id];
  return c;
}

describe('blocks stay where they are when something else is edited', () => {
  const text = (a: string) => `a = rectangle "${a}"\nb = rectangle "B"\nn = note "N"\na -> b\n`;

  it('a note over a block does not push it away on the next edit', async () => {
    const first = await lay(text('A'));
    const b = at(first.views[0]!, 'b');
    const s = place(first.sidecar, 'n', b.x + 60, b.y + 20);
    const after = await lay(text('Another'), s);
    for (const id of ['a', 'b', 'n']) expect(at(after.views[0]!, id), id).toEqual(at(s.views['']!.view, id));
  });

  it('a block whose label grows towards a hand-placed one stays', async () => {
    const first = await lay(text('A'));
    const a = first.views[0]!.nodes.find((n) => n.id === 'a')!;
    const s = place(first.sidecar, 'n', a.x + a.width + 40, a.y);
    const after = await lay(text('A label that makes it wide'), s);
    for (const id of ['b', 'n']) expect(at(after.views[0]!, id), id).toEqual(at(s.views['']!.view, id));
    // It grows to both sides: its middle stays.
    const wide = after.views[0]!.nodes.find((n) => n.id === 'a')!;
    expect([Math.round(wide.x + wide.width / 2), wide.y]).toEqual([a.x + a.width / 2, a.y]);
  });

  it('still makes room between blocks nobody placed, when one grows over the other', async () => {
    const row = (l: string) => `r = rectangle "R"\na = rectangle "${l}"\nb = rectangle "B"\nr -> a\nr -> b\n`;
    const first = await lay(row('A'));
    const after = (await lay(row('A label that makes this one very wide'), first.sidecar)).views[0]!;
    const [a, b] = ['a', 'b'].map((id) => after.nodes.find((n) => n.id === id)!);
    expect(a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x || a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y).toBe(true);
  });
});
