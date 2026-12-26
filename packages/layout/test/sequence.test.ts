import { describe, expect, it } from 'vitest';
import { buildProject, formatDiagnostic, formatText, lineLook } from '@abstractify/core';
import { loadProject } from '@abstractify/core/node';
import { buildBundle, layoutDiagram, viewIds } from '../src/index.js';

// Sequence diagrams laid out by time (ADR-0027).
const corpus = (name: string) => new URL(`../../../corpus/${name}/`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const build = (text: string) => buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }] });

describe('sequence diagrams', () => {
  const flow = async (body: string) => {
    const p = build(`s = sequence "S" {\n  numbered: true\n  a = rectangle "A"\n  b = rectangle "B"\n${body}\n}\n`);
    expect(p.diagnostics).toEqual([]);
    return (await layoutDiagram(p.diagrams[0]!, undefined)).views.find((x) => x.id === 's')!;
  };

  it('draws what is written in an alt beside its cases, in the order written', async () => {
    const v = await flow(
      '  x = alt "kept" {\n    a -> b "one"\n    n = note "seen"\n    n -- b\n    o = opt "maybe" { b -> a "two" }\n    c = case "again" { a -> b "three" }\n    a -> b "four"\n    d = case "never" { a -> b "five" }\n  }\n  a -> b "six"',
    );
    expect(v.edges.map((e) => e.text)).toEqual(['1. one', '2. two', '3. three', '4. four', '5. five', '6. six']);
    const ys = v.edges.map((e) => e.points[0]!.y);
    expect(ys).toEqual([...ys].sort((p, q) => p - q));
    expect(v.nodes.some((n) => n.element === 's.x.n')).toBe(true);
    const alt = v.sequence!.fragments.find((f) => f.element === 's.x')!;
    expect(alt.parts.map((p) => [p.guard, p.element])).toEqual([['kept', undefined], ['again', 's.x.c'], [undefined, undefined], ['never', 's.x.d']]);
    // Each step stands in its own part.
    for (const [row, part] of [[0, 0], [1, 0], [2, 1], [3, 2], [4, 3]] as const) {
      expect(ys[row]!).toBeGreaterThan(alt.parts[part]!.y);
      expect(ys[row]!).toBeLessThan(alt.parts[part + 1]?.y ?? alt.y + alt.height);
    }
    // The end of the first part is a place before the case, not after the last one.
    expect(v.sequence!.slots.some((s) => s.owner === 's.x' && s.before === 's.x.c')).toBe(true);
  });

  it('keeps the words of a message to itself inside every frame around it, also left of others', async () => {
    const v = await flow('  x = loop "each" {\n    y = opt "maybe" {\n      a -> a "check that it is still the same one"\n    }\n  }\n  a -> b "done"');
    const box = v.edges.find((e) => e.source === e.target)!.labelBox!;
    const right = (id: string) => { const f = v.sequence!.fragments.find((o) => o.element === id)!; return f.x + f.width; };
    expect(right('s.x.y')).toBeGreaterThanOrEqual(box.x + box.width);
    expect(right('s.x')).toBeGreaterThan(right('s.x.y'));
    // And clear of the next lifeline.
    const b = v.nodes.find((n) => n.id === 's.b')!;
    expect(right('s.x')).toBeLessThan(b.x + b.width / 2);
  });

  it('shows a label that is the same word as the id, and none when there is none', async () => {
    const v = await flow('  x = alt {\n    keep = case "keep" { a -> b "one" }\n    other = case { a -> b "two" }\n  }\n  maybe = opt "maybe" { a -> b "three" }\n  again = loop { a -> b "four" }');
    expect(v.sequence!.fragments.map((f) => f.parts.map((p) => p.guard))).toEqual([['keep', undefined], ['maybe'], [undefined]]);
  });

  it('draws messages written in a participant or in a case outside a fragment', async () => {
    const v = await flow('  c = rectangle "C" { c -> a "one" }\n  k = case "stray" { a -> b "two" }\n  a -> b "three"');
    expect(v.edges.map((e) => e.text)).toEqual(['1. one', '2. two', '3. three']);
  });

  it('ends an arrow at the outermost bar on the left, so its head is not under it', async () => {
    const p = build('s = sequence "S" {\n  a = rectangle "A"\n  b = rectangle "B"\n  c = rectangle "C"\n  a -> b "1"\n  a -> b "2"\n  c -> b "3"\n  b -> a "4"\n}\n');
    const v = (await layoutDiagram(p.diagrams[0]!, undefined)).views.find((x) => x.id === 's')!;
    const bars = v.sequence!.activations.filter((a) => a.participant === 's.b');
    const at = (y: number) => bars.filter((b) => b.y <= y && y <= b.y + b.height);
    const [one, two, three, four] = v.edges.map((e) => e.points);
    expect(at(two![1]!.y)).toHaveLength(2);
    expect(two![1]!.x).toBe(one![1]!.x);
    for (const end of [one![1]!, two![1]!, four![0]!]) expect(end.x).toBe(Math.min(...at(end.y).map((b) => b.x)));
    expect(three![1]!.x).toBe(Math.max(...at(three![1]!.y).map((b) => b.x + b.width)));
  });

  it('gives a larger label room: columns further apart, and a higher row', async () => {
    const view = async (style: string) => {
      const p = build(`s = sequence "S" {\n  a = rectangle "A"\n  b = rectangle "B"\n  a -> b "first"\n  a -> b "a rather long message label" { ${style} }\n  a -> a "self" { ${style} }\n  a -> b "last"\n}\n`);
      return Object.values((await buildBundle(p)).bundle.views).find((x) => x.id === 's')!;
    };
    const plain = await view('');
    const large = await view('style { font-size: 33 }');
    expect(large.edges[1]!.labelBox!.width).toBeGreaterThan(plain.edges[1]!.labelBox!.width * 2);
    for (const e of large.edges) {
      const box = e.labelBox!;
      if (e.source !== e.target) expect(box.width).toBeLessThan(Math.abs(e.points[1]!.x - e.points[0]!.x));
      // Clear of the other lines and their labels.
      for (const o of large.edges.filter((o) => o !== e)) {
        expect(o.points.every((q) => q.y <= box.y || q.y >= box.y + box.height), `${e.label} / line of ${o.label}`).toBe(true);
        const b = o.labelBox!;
        expect(b.y + b.height <= box.y || box.y + box.height <= b.y, `${e.label} / ${o.label}`).toBe(true);
      }
    }
  });

  it("a larger label on an ordinary line keeps its side of the line, and nothing else moves", async () => {
    const text = (style: string) => `m = container "M" {\n  a = rectangle "A"\n  b = rectangle "B"\n  a -> b "label" { ${style} }\n}\nc = rectangle "C"\nd = rectangle "D"\nc -> d "word" { ${style} }\nc -> m\n`;
    const first = await buildBundle(build(text('')));
    const after = await buildBundle(build(text('style { font-size: 22 }')), first.sidecars);
    const back = await buildBundle(build(text('')), after.sidecars);
    for (const [k, v] of Object.entries(first.bundle.views)) {
      const w = after.bundle.views[k]!;
      expect(w.nodes).toEqual(v.nodes);
      expect(w.edges.map((e) => e.points)).toEqual(v.edges.map((e) => e.points));
      expect(back.bundle.views[k]!.edges).toEqual(v.edges);
      v.edges.forEach((e, i) => {
        if (!e.labelBox) return;
        const [was, now] = [e.labelBox, w.edges[i]!.labelBox!];
        expect(now.width).toBeGreaterThan(was.width);
        expect(now.x === was.x || now.x + now.width === was.x + was.width || Math.abs(now.x + now.width / 2 - was.x - was.width / 2) <= 1).toBe(true);
      });
    }
  });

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

describe('numbers, groups, notes and participants that come and go', () => {
  const open = async (body: string) => {
    const p = build(`s = sequence "S" {\n${body}\n}\n`);
    expect(p.diagnostics).toEqual([]);
    const v = (await layoutDiagram(p.diagrams[0]!, undefined)).views.find((x) => x.id === 's')!;
    const node = (id: string) => v.nodes.find((n) => n.id === `s.${id}`)!;
    const line = (id: string) => node(id).x + node(id).width / 2;
    // Nothing sticks out of the view.
    for (const b of [...v.nodes, ...v.sequence!.groups, ...v.sequence!.fragments]) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(v.width);
      expect(b.y + b.height).toBeLessThanOrEqual(v.height);
    }
    return { v, node, line };
  };
  const ABC = '  a = rectangle "A"\n  b = rectangle "B"\n  c = rectangle "C"\n';

  it('numbers messages in time, through fragments, with room for the number', async () => {
    const body = `${ABC}  a -> b "one"\n  l = loop "again" {\n    b -> c\n    c -> b "three" { message: return }\n  }\n  n = note "not a message"\n  n -- a\n  a -> a "four"`;
    const { v } = await open(`  numbered: true\n${body}`);
    expect(v.edges.map((e) => e.text)).toEqual(['1. one', '2', '3. three', '4. four']);
    expect(v.edges.map((e) => e.label)).toEqual(['one', undefined, 'three', 'four']);
    const plain = await open(body);
    expect(plain.v.edges.every((e) => e.text === undefined)).toBe(true);
    expect(plain.v.edges[1]!.labelBox).toBeUndefined();
    expect(v.edges[0]!.labelBox!.width).toBeGreaterThan(plain.v.edges[0]!.labelBox!.width);
  });

  it('draws a box around a group: its own columns inside, the others outside, nested boxes apart', async () => {
    const { v, node } = await open('  u = actor "U"\n  g = container "A rather long name for the group" {\n    a = rectangle "A"\n    h = container "H" {\n      b = rectangle "B"\n      c = rectangle "C"\n    }\n  }\n  d = rectangle "D"\n  u -> g.a "x"\n  g.a -> g.h.c "y"\n  g.h.c -> d "z"');
    expect(v.nodes.map((n) => n.id)).toEqual(['s.u', 's.g.a', 's.g.h.b', 's.g.h.c', 's.d']);
    const [g, h] = v.sequence!.groups;
    expect([g!.element, h!.element]).toEqual(['s.g', 's.g.h']);
    const holds = (o: { x: number; y: number; width: number; height: number }, i: { x: number; y: number; width: number; height: number }) => i.x > o.x && i.y > o.y && i.x + i.width < o.x + o.width && i.y + i.height < o.y + o.height;
    for (const id of ['g.a', 'g.h.b', 'g.h.c']) expect(holds(g!, node(id)), id).toBe(true);
    for (const id of ['g.h.b', 'g.h.c']) expect(holds(h!, node(id)), id).toBe(true);
    expect(holds(g!, h!)).toBe(true);
    expect(node('g.a').x + node('g.a').width).toBeLessThan(h!.x);
    expect(node('u').x + node('u').width).toBeLessThan(g!.x);
    expect(node('d').x).toBeGreaterThan(g!.x + g!.width);
  });

  it('keeps a message written inside a group, in its time, and a container that is talked to is a participant', async () => {
    const inGroup = await open('  g = container "G" {\n    a = rectangle "A"\n    b = rectangle "B"\n    a -> b "first"\n  }\n  g.b -> g.a "second"');
    expect(inGroup.v.edges.map((e) => e.label)).toEqual(['first', 'second']);
    const talked = await open('  g = container "G" {\n    a = rectangle "A"\n  }\n  b = rectangle "B"\n  b -> g "hello"');
    expect(talked.v.sequence!.groups).toEqual([]);
    expect(talked.v.nodes.map((n) => n.id)).toEqual(['s.g', 's.b']);
  });

  it('puts a note left, right or over its participant, or across several', async () => {
    const { v, node, line } = await open(`${ABC}  l = note "a note on the left" { side: left }\n  l -- a\n  r = note "right"\n  r -- b\n  o = note "over" { side: over }\n  o -- b\n  w = note "wide"\n  w -- a\n  w -- c\n  a -> b`);
    expect(node('l').x + node('l').width).toBeLessThan(line('a'));
    expect(node('r').x).toBeGreaterThan(line('b'));
    expect(Math.abs(node('o').x + node('o').width / 2 - line('b'))).toBeLessThanOrEqual(1);
    expect(node('w').x).toBeLessThan(line('a'));
    expect(node('w').x + node('w').width).toBeGreaterThan(line('c'));
    expect(v.edges).toHaveLength(1);
  });

  it('a note grows down to hold a text that does not fit on one line', async () => {
    const high = async (label: string) => {
      const p = build(`s = sequence "S" {\n  a = rectangle "A"\n  n = note "${label}"\n  n -- a\n}\n`);
      return (await layoutDiagram(p.diagrams[0]!)).views.find((x) => x.id === 's')!.nodes.find((n) => n.element === 's.n')!;
    };
    expect((await high('Kept')).height).toBe(34);
    const long = await high('A page nobody arranged is drawn afresh. An arranged one keeps its places.');
    expect(long.width).toBeLessThanOrEqual(240);
    expect(long.height).toBe(34 + 2 * 16);
  });

  it('starts a participant at the message that creates it, and stops it at the one that ends it', async () => {
    const { v, node, line } = await open(`${ABC}  a -> b "work"\n  b -> c "new" { message: create }\n  b -> c "go"\n  b -> c "bye" { message: destroy }\n  b -> a "done" { message: return }`);
    const [work, made, go, bye, done] = v.edges.map((e) => e.points);
    const c = node('c');
    expect(c.y).toBeGreaterThan(work![0]!.y);
    expect(made![1]).toEqual({ x: c.x, y: c.y + c.lifeline!.head / 2 });
    expect(go![0]!.y).toBeGreaterThan(c.y + c.lifeline!.head);
    expect(c.y + c.height).toBe(bye![1]!.y);
    expect(c.lifeline!.crosses).toEqual([c.height]);
    expect(line('c') - bye![1]!.x).toBe(8);
    expect(node('a').y + node('a').height).toBeGreaterThan(done![1]!.y);
    // Its bars stop with it.
    for (const b of v.sequence!.activations.filter((x) => x.participant === 's.c')) expect(b.y + b.height).toBeLessThanOrEqual(c.y + c.height);
  });

  it('goes on after an end in one case when another case still reaches it, and can end itself', async () => {
    const alt = await open(`${ABC}  x = alt {\n    y = case "y" { a -> b "stop" { message: destroy } }\n    n = case "n" { a -> b "go on" }\n  }`);
    expect(alt.node('b').lifeline!.crosses).toHaveLength(1);
    expect(alt.node('b').y + alt.node('b').height).toBe(alt.node('a').y + alt.node('a').height);
    const self = await open(`${ABC}  a -> b "run"\n  b -> b "exit" { message: destroy }`);
    expect(self.node('b').y + self.node('b').height).toBeLessThan(self.node('a').y + self.node('a').height);
  });

  it('holds a created head in the frame around its message, clear of the next part', async () => {
    const { v, node } = await open(`${ABC}  x = alt {\n    y = case "y" { a -> c "new" { message: create } }\n    n = case "n" { a -> b "no" }\n  }`);
    const frame = v.sequence!.fragments[0]!;
    const c = node('c');
    expect(c.x).toBeGreaterThan(frame.x);
    expect(c.x + c.width).toBeLessThan(frame.x + frame.width);
    expect(c.y).toBeGreaterThan(frame.y + frame.tab.height);
    expect(c.y + c.lifeline!.head).toBeLessThan(frame.parts[1]!.y - 4);
  });

  it('only the first message can create: a later one is an ordinary line', async () => {
    const { node } = await open(`${ABC}  a -> b "hi"\n  a -> b "again" { message: create }`);
    expect(node('b').y).toBe(node('a').y);
  });
});
