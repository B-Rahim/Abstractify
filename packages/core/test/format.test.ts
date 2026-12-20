import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatText } from '../src/format.js';

function fmt(text: string): string {
  const r = formatText('t.abs', text);
  if (r.error) throw new Error(r.error);
  return r.text!;
}

const corpusFiles = ['irrigation/system.abs', 'irrigation/modules.abs', 'camera-pipeline/pipeline.abs', 'camera-pipeline/modules.abs'];

describe('formatText', () => {
  for (const f of corpusFiles) {
    it(`leaves corpus file ${f} unchanged (it is canonical)`, () => {
      const text = readFileSync(new URL(`../../../corpus/${f}`, import.meta.url), 'utf8');
      expect(fmt(text)).toBe(text);
    });
  }

  it('keeps an element whose id is `port` an element', () => {
    expect(fmt('box = container {\n  port = rectangle "A"\n  b = rectangle\n}\n')).toBe('box = container {\n  port = rectangle "A"\n  b    = rectangle\n}\n');
    expect(fmt('m = container {\n  port = rectangle\n}\n')).toBe('m = container {\n  port = rectangle\n}\n');
  });

  it('keeps a comment with the statement whose last line it is on', () => {
    // One-line statement: stays trailing.
    expect(fmt('a = rectangle "A" { tech: "x" } # about a\nb = rectangle\n')).toBe('a = rectangle "A" { tech: "x" } # about a\nb = rectangle\n');
    // Printed on several lines, or written after a closing brace: printed above it, and stable.
    const out = '# about a\na = rectangle "A" {\n  x = rectangle\n}\n\nb = rectangle\n';
    expect(fmt('a = rectangle "A" { x = rectangle } # about a\nb = rectangle\n')).toBe(out);
    expect(fmt('a = rectangle "A" {\n  x = rectangle\n} # about a\nb = rectangle\n')).toBe(out);
    expect(fmt(out)).toBe(out);
  });

  it('prints a named chain as written instead of duplicating its name', () => {
    const out = fmt('a = rectangle\nb = rectangle\nc = rectangle\nbus = a -> b -> c "x"\n');
    expect(out).toContain('bus = a -> b -> c "x"\n');
    expect(fmt(out)).toBe(out);
  });

  it('keeps comments inside a list, one item per line', () => {
    const out = fmt('a = rectangle {\n  tags: [\n    x, # first\n    # before y\n    y\n    # at the end\n  ]\n}\n');
    expect(out).toBe('a = rectangle {\n  tags: [\n    x, # first\n    # before y\n    y,\n    # at the end\n  ]\n}\n');
    expect(fmt(out)).toBe(out);
  });

  it('is idempotent', () => {
    const messy = 'b=circle\n# about a\na   =   rectangle "A"{tech:"x"}\na->b->c\nc = rectangle';
    expect(fmt(fmt(messy))).toBe(fmt(messy));
  });

  it('orders bodies: attributes, elements, connections, styles', () => {
    const out = fmt('styles { tag x { fill: "#fff" } }\na -> b\nb = circle\ntitle: "T"\na = rectangle');
    expect(out).toBe('title: "T"\n\nb = circle\na = rectangle\n\na -> b\n\nstyles {\n  tag x { fill: "#fff" }\n}\n');
  });

  it('expands chains into one connection per line', () => {
    expect(fmt('a = circle\nb = circle\nc = circle\na -> b <- c "x"')).toContain('a -> b "x"\nb <- c "x"\n');
  });

  it('aligns consecutive one-line declarations', () => {
    expect(fmt('mcu = rectangle "Controller" { tech: "ESP32" }\nsoil = rounded "Soil"\nvalve = rounded')).toBe(
      'mcu   = rectangle "Controller" { tech: "ESP32" }\nsoil  = rounded   "Soil"\nvalve = rounded\n',
    );
  });

  it('keeps comments with the statement they precede or trail', () => {
    const src = '# the controller\nmcu = rectangle # main chip\n\n# a sensor\nsoil = rounded\n# end of file\n';
    expect(fmt(src)).toBe('# the controller\nmcu = rectangle # main chip\n\n# a sensor\nsoil = rounded\n\n# end of file\n');
  });

  it('moves a connection into the smallest container holding both ends', () => {
    const out = fmt('b = container {\n  x = circle\n  y = circle\n}\n# x feeds y\nb.x -> b.y "data"');
    expect(out).toBe('b = container {\n  x = circle\n  y = circle\n\n  # x feeds y\n  x -> y "data"\n}\n');
  });

  it('moves a connection up when it is written too deep', () => {
    const out = fmt('a = circle\nb = container {\n  x = circle\n  x -> a\n}');
    expect(out).toBe('a = circle\n\nb = container {\n  x = circle\n}\n\nb.x -> a\n');
  });

  it('keeps comments inside blocks and forces them onto several lines', () => {
    const out = fmt('a = rectangle {\n  style {\n    fill: "#fff" # white\n  }\n}');
    expect(out).toBe('a = rectangle {\n  style {\n    fill: "#fff" # white\n  }\n}\n');
  });

  it('writes multi-line descriptions as triple-quoted blocks', () => {
    const out = fmt('a = rectangle {\n  description: """\n    one\n    two\n  """\n  tech: "x"\n  link: "y"\n  tooltip: "z"\n}');
    expect(out).toContain('  description: """\n    one\n    two\n  """\n');
  });

  it('refuses files with syntax errors', () => {
    expect(formatText('t.abs', 'a = = b').error).toMatch(/syntax errors/);
  });
});

describe('review regressions', () => {
  const roundTrip = (src: string) => {
    const once = fmt(src);
    expect(fmt(once)).toBe(once);
    return once;
  };

  it('keeps a multi-line string inside a list as one list item', () => {
    expect(roundTrip('a = circle { metadata { k: ["l1\\nl2", x] } }\n')).toContain('k: ["l1\\nl2", x]');
  });

  it('keeps a block inside a list', () => {
    expect(roundTrip('a = circle { metadata { k: [{ v: "l1\\nl2" }] } }\n')).toContain('k: [{ v: "l1\\nl2" }]');
  });

  it('does not use triple quotes for a string that contains them', () => {
    const out = roundTrip('a = circle { description: "x\\n\\"\\"\\" y" }\n');
    expect(out).toContain('description: "x\\n\\"\\"\\" y"');
  });

  it('is idempotent with a comment after a closing brace', () => {
    roundTrip('a = container {\n  x = circle\n} # end\nb = circle\n');
  });

  it('prints large numbers without exponent notation', () => {
    expect(roundTrip('a = circle { metadata { n: 12345678901234567890123 } }\n')).not.toMatch(/e\+/);
  });
});
