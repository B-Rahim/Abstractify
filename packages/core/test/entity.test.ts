import { describe, expect, it } from 'vitest';
import { buildProject, classBox, lineLook, parseColumn } from '../src/index.js';

const build = (text: string) => buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }] });
const problems = (text: string) => build(text).diagnostics.map((d) => `${d.severity} ${d.code} ${d.span.line}`);

// Entity diagrams (ADR-0044).
describe('a table row', () => {
  it('ends in its keys', () => {
    expect(parseColumn('id: int PK')).toMatchObject({ name: 'id', type: 'int', keys: ['PK'], text: 'id: int PK' });
    expect(parseColumn('order_id: int PK, FK')).toMatchObject({ name: 'order_id', type: 'int', keys: ['PK', 'FK'] });
    expect(parseColumn('id PK')).toMatchObject({ name: 'id', keys: ['PK'] });
    expect(parseColumn('name: string')).not.toHaveProperty('keys');
    // Only as words of their own.
    expect(parseColumn('PK')).toMatchObject({ name: 'PK' });
    expect(parseColumn('spk: SPK')).not.toHaveProperty('keys');
  });

  it('makes room for the marks', () => {
    const box = (row: string) => classBox('T', undefined, [parseColumn(row)], [], (t) => t.length * 7);
    expect(box('id: int PK FK').contentWidth).toBe(box('id: int').contentWidth + box('id: int PK FK').keys!);
    expect(box('id: int')).not.toHaveProperty('keys');
  });
});

describe('entity pages', () => {
  const customer = 'customer = entity { fields: ["id: int PK"] }\n';
  const order = 'order = entity { fields: ["id: int PK", "customer_id: int FK"] }\n';

  it('accept tables with their lines, in either direction', () => {
    expect(problems(`page: entity\n${customer}${order}customer -> order { relation: one-to-many }\n`)).toEqual([]);
    expect(problems(`page: entity\n${customer}${order}order -> customer\n`)).toEqual([]);
  });

  it('warn about a foreign key without its line', () => {
    expect(problems(`page: entity\n${customer}${order}`)).toEqual(['warning foreign-key-without-line 3']);
    // A line to another table is not the one.
    const bad = build(`page: entity\n${customer}${order}x = entity\nx -> order { relation: one-to-many }\n`).diagnostics;
    expect(bad.map((d) => d.message)).toEqual([expect.stringContaining('no line to `customer`')]);
    // The help can be copied.
    expect(bad[0]!.help).toContain('customer -> order { relation: one-to-many }');
  });

  it('finds the table by its name, whatever its writing', () => {
    const line = 'line = entity { fields: ["orderItemId: int FK"] }\nitems = entity "Order items"\n';
    expect(build(`${line}`).diagnostics[0]!.message).toContain('`items`');
    expect(problems(`${line}items -> line\n`)).toEqual([]);
  });

  it('is content with any line when the key names no table', () => {
    const t = 'staff = entity { fields: ["manager_id: int FK"] }\n';
    expect(problems(t)).toEqual(['warning foreign-key-without-line 1']);
    expect(problems(`${t}staff -> staff { relation: one-to-many }\n`)).toEqual([]);
  });

  it('refuse methods, and say how to write many-to-one', () => {
    expect(problems('a = entity { methods: ["+x()"] }\n')).toEqual(['error invalid-attribute 1']);
    const d = build('a = entity\nb = entity\nb -> a { relation: many-to-one }\n').diagnostics;
    expect(d).toHaveLength(1);
    expect(d[0]!.message).not.toContain('Did you mean');
    expect(d[0]!.help).toContain('Turn the line around');
  });
});

describe("crow's feet", () => {
  it('follow the relation, and a line end that is set', () => {
    expect(lineLook('forward', 'one-to-many')).toEqual({ source: 'cf-one-required', target: 'crowfoot', dashed: false });
    expect(lineLook('forward', 'one-to-one')).toMatchObject({ source: 'cf-one-required', target: 'cf-one-required' });
    expect(lineLook('forward', 'many-to-many')).toMatchObject({ source: 'crowfoot', target: 'crowfoot' });
    expect(lineLook('forward', 'one-to-many', { 'target-arrowhead': 'cf-many' })).toMatchObject({ source: 'cf-one-required', target: 'cf-many' });
  });
});
