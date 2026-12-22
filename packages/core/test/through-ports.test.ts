import { describe, expect, it } from 'vitest';
import { applyEdits, buildProject, throughPorts, NEW_PORT, type Endpoint } from '../src/index.js';

/** Lines drawn to a part inside a module go through its ports (ADR-0033). */
const MODULES = `# Reusable radio
module RadioLink "Radio link" {
  description: "Two ports"

  port uart "UART" # to the board
  port rf "RF"

  tx = rectangle "Transceiver"
  ant = circle "Antenna"

  uart -> tx
  tx -> ant
  ant -> rf
}

module Bare "Bare" {
  # the only part
  p = rectangle "Part"
}

module Box "Box" {
  inner = RadioLink "Inner radio"
  led = circle "LED"
}
`;
const SYSTEM = `mcu = rectangle "MCU"
radio = RadioLink "LoRa"
spare = RadioLink "Spare"
bare = Bare "Bare one"
box = Box "Box one"
g = container "Group" {
  x = rectangle "X"
}
`;
type Files = Record<string, string>;
const input = (files: Files) => ({ name: 'p', root: 'system.abs', libraries: [], files: Object.entries(files).map(([file, text]) => ({ file, text })) });
const FILES: Files = { 'system.abs': SYSTEM, 'modules.abs': MODULES };

/** Draws the line for real and checks the project has no errors. */
function draw(files: Files, file: string, from: Endpoint, to: Endpoint, direction?: 'both' | 'none', picked?: { from?: string; to?: string }) {
  const p = throughPorts(input(files), file, from, to, direction, picked);
  if (!p.ok) throw new Error(JSON.stringify(p));
  const out = { ...files };
  for (const s of [...p.setup, { file, ops: [{ op: 'connect' as const, from: p.from, to: p.to, ...(direction ? { direction } : {}) }] }]) {
    const r = applyEdits(input(out), s.file, s.ops);
    if (!r.ok) throw new Error(r.error);
    out[s.file] = r.text;
  }
  expect(buildProject(input(out)).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return { files: out, p };
}

describe('a line to a part inside a module', () => {
  it('leaves other lines alone', () => {
    const p = throughPorts(input(FILES), 'system.abs', { path: 'mcu' }, { path: 'g.x' });
    expect(p).toMatchObject({ ok: true, from: { path: 'mcu' }, to: { path: 'g.x' }, setup: [], via: [] });
  });

  it('uses the port that leads there', () => {
    const { files, p } = draw(FILES, 'system.abs', { path: 'mcu' }, { path: 'radio.tx' });
    expect(files['system.abs']).toContain('mcu -> radio.uart');
    expect(files['modules.abs']).toBe(MODULES);
    expect(p.via).toMatchObject([{ end: 'to', port: { id: 'uart' }, added: false }]);
    expect(draw(FILES, 'system.abs', { path: 'radio.ant' }, { path: 'mcu' }).files['system.abs']).toContain('radio.rf -> mcu');
  });

  it('adds a port when none goes that way, next to the others, and says how many copies get it', () => {
    const { files, p } = draw(FILES, 'system.abs', { path: 'mcu' }, { path: 'radio.ant' });
    expect(files['system.abs']).toContain('mcu -> radio.ant_in');
    expect(files['modules.abs']).toContain('port uart   "UART" # to the board\n  port rf     "RF"\n  port ant_in "Antenna"\n\n  tx ');
    expect(files['modules.abs']).toContain('ant_in -> ant');
    // Two placed in the diagram, one inside the module Box.
    expect(p.via).toMatchObject([{ added: true, moduleLabel: 'Radio link', copies: 3 }]);
    // Drawn again, it is used.
    const again = draw(files, 'system.abs', { path: 'g.x' }, { path: 'spare.ant' });
    expect(again.p.setup).toEqual([]);
    expect(again.files['system.abs']).toContain('g.x -> spare.ant_in');
  });

  it('works for a module without ports, and keeps its comments in place', () => {
    const { files } = draw(FILES, 'system.abs', { path: 'bare.p' }, { path: 'mcu' }, 'both');
    expect(files['system.abs']).toContain('bare.p_io <-> mcu');
    expect(files['modules.abs']).toMatch(/port p_io "Part"\n\s*# the only part\n\s*p = rectangle "Part"/);
    expect(files['modules.abs']).toMatch(/p <-> p_io|p_io <-> p/);
  });

  it('connects parts of two instances of the same module', () => {
    const { files } = draw(FILES, 'system.abs', { path: 'radio.tx' }, { path: 'spare.ant' });
    expect(files['system.abs']).toContain('radio.tx_out -> spare.ant_in');
  });

  it('goes through every module on the way', () => {
    const { files } = draw(FILES, 'system.abs', { path: 'mcu' }, { path: 'box.inner.tx' });
    expect(files['system.abs']).toContain('mcu -> box.uart_in');
    expect(files['modules.abs']).toContain('uart_in -> inner.uart');
    const deep = draw(FILES, 'system.abs', { path: 'mcu' }, { path: 'box.inner.ant' });
    expect(deep.files['modules.abs']).toContain('ant_in -> ant');
    expect(deep.files['modules.abs']).toContain('ant_in_in -> inner.ant_in');
  });

  it('works on a module page, and in one file', () => {
    expect(draw(FILES, 'modules.abs', { path: 'Box.led' }, { path: 'Box.inner.ant' }).files['modules.abs']).toContain('led -> inner.ant_in');
    const one = draw({ 'system.abs': SYSTEM + MODULES }, 'system.abs', { path: 'mcu' }, { path: 'radio.ant' });
    expect(one.files['system.abs']).toContain('mcu -> radio.ant_in');
  });

  it('asks when several ports lead there', () => {
    const files = { ...FILES, 'modules.abs': MODULES.replace('port rf "RF"\n', 'port rf "RF"\n  port spi "SPI"\n').replace('  uart -> tx\n', '  uart -> tx\n  spi -> tx\n') };
    const ask = throughPorts(input(files), 'system.abs', { path: 'mcu' }, { path: 'radio.tx' });
    expect(ask).toMatchObject({ ok: false, why: 'choose', end: 'to', instance: 'radio', ports: [{ id: 'uart' }, { id: 'spi' }] });
    expect(draw(files, 'system.abs', { path: 'mcu' }, { path: 'radio.tx' }, undefined, { to: 'spi' }).files['system.abs']).toContain('mcu -> radio.spi');
    expect(draw(files, 'system.abs', { path: 'mcu' }, { path: 'radio.tx' }, undefined, { to: NEW_PORT }).files['system.abs']).toContain('mcu -> radio.tx_in');
  });

  it('sends a line inside one instance to the module', () => {
    for (const [a, b] of [['radio.tx', 'radio.ant'], ['radio', 'radio.ant'], ['radio.ant', 'radio']] as const)
      expect(throughPorts(input(FILES), 'system.abs', { path: a }, { path: b })).toMatchObject({ ok: false, why: 'same-module', module: 'RadioLink', moduleLabel: 'Radio link' });
  });
});
