import { describe, expect, it } from 'vitest';
import { applyEdits, buildProject, formatText, walkElements, withDefinitions, type EditOp, type Project } from '../src/index.js';

const MODULES = `# Reusable radio
module RadioLink "Radio link" {
  port uart "UART"
  port rf "RF"

  tx = rectangle "Transceiver"
  ant = circle "Antenna"

  uart -> tx
  tx -> ant
  ant -> rf
}
`;

const SYSTEM = `mcu = rectangle "MCU"
radio = RadioLink "LoRa"
cloud = cloud "Cloud"

mcu -> radio.uart
radio.rf -> cloud
`;

function project(files: Record<string, string>): { name: string; root: string; libraries: string[]; files: { file: string; text: string }[] } {
  return { name: 'p', root: 'system.abs', libraries: [], files: Object.entries(files).map(([file, text]) => ({ file, text })) };
}

function edit(files: Record<string, string>, file: string, ops: EditOp[]) {
  const r = applyEdits(project(files), file, ops);
  if (!r.ok) throw new Error(r.error);
  return r;
}

const errors = (p: Project) => p.diagnostics.filter((d) => d.severity === 'error');
const paths = (p: Project, file: string) => [...walkElements(withDefinitions(p.diagrams.find((d) => d.file === file)!).elements)].map((e) => e.path);

describe('module definitions', () => {
  it('are elements of the file that defines them', () => {
    const p = buildProject(project({ 'system.abs': SYSTEM, 'modules.abs': MODULES }));
    expect(errors(p)).toEqual([]);
    const d = p.diagrams.find((x) => x.file === 'modules.abs')!;
    expect(d.elements).toEqual([]);
    expect(d.definitions!.map((e) => [e.path, e.label, e.definition, e.instanceOf])).toEqual([['RadioLink', 'Radio link', true, undefined]]);
    expect(d.definitions![0]!.children.map((c) => c.path)).toEqual(['RadioLink.tx', 'RadioLink.ant']);
    expect(d.definitionConnections!.map((c) => c.id)).toContain('RadioLink.tx->RadioLink.ant');
    // The diagram that places it is unchanged.
    expect(p.diagrams.find((x) => x.file === 'system.abs')!.definitions).toBeUndefined();
  });

  it('can be edited: add, rename, connect, delete a part', () => {
    let files = { 'system.abs': SYSTEM, 'modules.abs': MODULES };
    const step = (ops: EditOp[]) => {
      const r = edit(files, 'modules.abs', ops);
      files = { ...files, 'modules.abs': r.text };
      return r;
    };
    let r = step([{ op: 'addElement', parent: 'RadioLink', id: 'amp', kind: 'rectangle', label: 'Amplifier' }]);
    expect(r.created.elements).toEqual(['RadioLink.amp']);
    expect(r.text).toContain('amp = rectangle "Amplifier"');
    r = step([{ op: 'connect', from: { path: 'RadioLink.tx' }, to: { path: 'RadioLink.amp' } }]);
    expect(r.text).toMatch(/\n  tx -> amp\n/);
    r = step([{ op: 'connect', from: { path: 'RadioLink.amp' }, to: { path: 'RadioLink', port: 'rf' } }]);
    expect(r.text).toMatch(/\n  amp -> rf\n/);
    r = step([{ op: 'rename', path: 'RadioLink.amp', id: 'pa' }]);
    expect(r.idDeltas).toEqual({ 'RadioLink.amp': 'RadioLink.pa' });
    expect(r.text).toContain('tx -> pa');
    expect(r.text).toContain('pa -> rf');
    r = step([{ op: 'deleteElement', path: 'RadioLink.pa' }]);
    expect(r.text).not.toContain('pa');
    expect(r.text).toBe(formatText('modules.abs', MODULES).text);
    // Every instance follows its module.
    const p = buildProject(project(files));
    expect(errors(p)).toEqual([]);
  });

  it('edits a module placed in the same file through its definition, not the instance', () => {
    const text = SYSTEM + '\n' + MODULES;
    const r = edit({ 'system.abs': text }, 'system.abs', [{ op: 'addElement', parent: 'RadioLink', id: 'amp', kind: 'rectangle' }]);
    expect(r.created.elements).toEqual(['RadioLink.amp']);
    const p = buildProject(project({ 'system.abs': r.text }));
    expect(errors(p)).toEqual([]);
    expect(paths(p, 'system.abs')).toContain('radio.amp');
    expect(() => edit({ 'system.abs': text }, 'system.abs', [{ op: 'addElement', parent: 'radio', id: 'x', kind: 'rectangle' }])).toThrow(/add parts to the module/);
  });

  it('keeps a module self-contained', () => {
    const text = SYSTEM + '\n' + MODULES;
    expect(() => edit({ 'system.abs': text }, 'system.abs', [{ op: 'connect', from: { path: 'mcu' }, to: { path: 'RadioLink.tx' } }])).toThrow(/self-contained/);
    expect(() => edit({ 'system.abs': text }, 'system.abs', [{ op: 'move', path: 'RadioLink.tx', parent: '' }])).toThrow(/self-contained/);
    expect(() => edit({ 'system.abs': text }, 'system.abs', [{ op: 'rename', path: 'RadioLink', id: 'Radio' }])).toThrow(/module itself/);
  });

  it('is deleted when nothing places it', () => {
    // On its own page, with its comment and its parts.
    const r = edit({ 'system.abs': 'a = rectangle "A"\n', 'modules.abs': MODULES }, 'modules.abs', [{ op: 'deleteElement', path: 'RadioLink' }]);
    expect(r.text.trim()).toBe('');
    expect(r.idDeltas).toEqual({ RadioLink: null, 'RadioLink.tx': null, 'RadioLink.ant': null });
    // Beside its last instance, once that is gone: the rest of the page stays.
    const both = edit({ 'system.abs': SYSTEM + '\n' + MODULES }, 'system.abs', [{ op: 'deleteElement', path: 'radio' }, { op: 'deleteElement', path: 'RadioLink' }]);
    expect(both.text).toBe('mcu   = rectangle "MCU"\ncloud = cloud     "Cloud"\n');
  });

  it('leaves an empty page when the last thing on an untitled page goes', () => {
    const files = { 'system.abs': 'a = rectangle "A"\n', 'more.abs': 'b = rectangle "B"\n' };
    const r = edit(files, 'more.abs', [{ op: 'deleteElement', path: 'b' }]);
    expect(r.text.trim()).toBe('');
    expect(buildProject(project({ ...files, 'more.abs': r.text })).diagrams.map((d) => d.file)).toEqual(['system.abs', 'more.abs']);
    // And it can be drawn on again.
    expect(edit({ ...files, 'more.abs': r.text }, 'more.abs', [{ op: 'addElement', parent: '', id: 'c', kind: 'rectangle' }]).created.elements).toEqual(['c']);
  });

  it('is not deleted while something places it, and says where', () => {
    const del = (files: Record<string, string>) => () => edit({ 'modules.abs': MODULES, ...files }, 'modules.abs', [{ op: 'deleteElement', path: 'RadioLink' }]);
    expect(del({ 'system.abs': SYSTEM })).toThrow('module `RadioLink` is still placed as "LoRa" in system.abs; delete it first');
    expect(del({ 'system.abs': [1, 2, 3, 4].map((i) => `r${i} = RadioLink "R${i}"\n`).join('') })).toThrow('"R3" in system.abs and 1 more; delete them first');
    // Placed inside another module: once, however often that module is placed.
    expect(del({ 'system.abs': 'n1 = Node "N1"\nn2 = Node "N2"\n\nmodule Node "Node" {\n  r = RadioLink "Inner"\n}\n' })).toThrow('still placed as "Inner" in system.abs; delete it first');
  });
});

describe('make module', () => {
  it('turns a plain element into an instance of an empty module', () => {
    const r = edit({ 'system.abs': 'app = rectangle "Mobile app"\nuser = person "User"\n\nuser -> app\n' }, 'system.abs', [{ op: 'makeModule', path: 'app', name: 'MobileApp' }]);
    expect(r.text).toBe('app  = MobileApp "Mobile app"\nuser = person    "User"\n\nmodule MobileApp "Mobile app" {}\n\nuser -> app\n');
    const p = buildProject(project({ 'system.abs': r.text }));
    expect(errors(p)).toEqual([]);
  });

  it('moves the parts into the module and splits crossing connections at ports', () => {
    const text = `user = person "User"
app = container "Mobile app" {
  description: "The phone app"
  # the screens
  ui = rectangle "UI"
  store = cylinder "Local store"

  ui -> store
}
backend = rectangle "Backend"

user -> app.ui "taps"
app.store <-> backend "sync"
`;
    const r = edit({ 'system.abs': text }, 'system.abs', [{ op: 'makeModule', path: 'app', name: 'MobileApp' }]);
    const p = buildProject(project({ 'system.abs': r.text }));
    expect(errors(p)).toEqual([]);
    expect(r.text).toContain('app = MobileApp "Mobile app" { description: "The phone app" }');
    expect(r.text).toContain('user -> app.ui_in "taps"');
    expect(r.text).toContain('app.store_io <-> backend "sync"');
    const mod = r.text.slice(r.text.indexOf('module MobileApp'));
    expect(mod).toMatch(/port ui_in +"UI"/);
    expect(mod).toMatch(/port store_io +"Local store"/);
    expect(mod).toContain('# the screens');
    expect(mod).toContain('ui -> store');
    expect(mod).toContain('ui_in -> ui');
    expect(mod).toContain('store <-> store_io');
    // The instance keeps its parts' paths (layout ids), now mirrored from the module.
    expect(paths(p, 'system.abs')).toEqual(expect.arrayContaining(['app.ui', 'app.store', 'MobileApp.ui', 'MobileApp.store']));
  });

  it('refuses names that are taken and elements that are instances', () => {
    const text = SYSTEM + '\n' + MODULES;
    expect(() => edit({ 'system.abs': text }, 'system.abs', [{ op: 'makeModule', path: 'mcu', name: 'RadioLink' }])).toThrow(/already a kind or module/);
    expect(() => edit({ 'system.abs': text }, 'system.abs', [{ op: 'makeModule', path: 'mcu', name: 'rectangle' }])).toThrow(/already a kind or module/);
    expect(() => edit({ 'system.abs': text }, 'system.abs', [{ op: 'makeModule', path: 'radio', name: 'Other' }])).toThrow(/already an instance/);
  });
});
