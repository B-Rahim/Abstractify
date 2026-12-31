import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The packages are layers; each may use only the ones below it, so a change in
 * one can't reach into the others (docs/design.md):
 *   core (DSL) <- layout (positions, routes) <- viewer (drawing) <- editor <- cli
 * The viewer draws the layout's output: it shares its types through
 * src/data.ts, and runs its code only to expand in place, through
 * src/expand.ts (ADR-0011). One exception: `layout/points`, a table of the
 * shapes' connection points with no code behind it, which the router and the
 * canvas must agree on.
 */
const ALLOWED: Record<string, string[]> = {
  core: [],
  layout: ['core'],
  viewer: [], // + layout in two files, see below
  editor: ['core', 'layout', 'viewer'],
  cli: ['core', 'layout', 'viewer', 'editor'],
};
const ROOT = join(__dirname, '..', '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}

/** Every `from '@abstractify/x'` in a file, with whether the import is type-only. */
function imports(text: string): { pkg: string; path: string; typeOnly: boolean }[] {
  const out: { pkg: string; path: string; typeOnly: boolean }[] = [];
  const re = /(import|export)\s+(type\s+)?[^'"]*?from\s+['"]@abstractify\/([a-z-]+)[^'"]*['"]|import\s*\(\s*['"]@abstractify\/([a-z-]+)|import\s+['"]@abstractify\/([a-z-]+)/g;
  for (const m of text.matchAll(re)) out.push({ pkg: (m[3] ?? m[4] ?? m[5])!, path: /@abstractify\/([a-z\/-]+)/.exec(m[0])![1]!, typeOnly: !!m[2] });
  return out;
}

describe('layer boundaries', () => {
  for (const [pkg, allowed] of Object.entries(ALLOWED)) {
    it(`${pkg} imports only the layers below it`, () => {
      const bad: string[] = [];
      for (const f of files(join(ROOT, pkg, 'src'))) {
        const rel = relative(join(ROOT, pkg), f).replace(/\\/g, '/');
        for (const i of imports(readFileSync(f, 'utf8'))) {
          if (i.pkg === pkg || allowed.includes(i.pkg)) continue;
          if (pkg === 'viewer' && i.pkg === 'layout' && i.typeOnly && rel === 'src/data.ts') continue;
          if (pkg === 'viewer' && i.pkg === 'layout' && rel === 'src/expand.ts') continue;
          if (pkg === 'viewer' && i.path === 'layout/points') continue;
          bad.push(`${rel} -> @abstractify/${i.pkg}${i.typeOnly ? ' (type)' : ''}`);
        }
      }
      expect(bad).toEqual([]);
    });

    it(`${pkg} declares what it imports`, () => {
      const json = JSON.parse(readFileSync(join(ROOT, pkg, 'package.json'), 'utf8'));
      const declared = Object.keys({ ...json.dependencies, ...json.devDependencies, ...json.peerDependencies }).filter((d) => d.startsWith('@abstractify/'));
      const used = new Set(files(join(ROOT, pkg, 'src')).flatMap((f) => imports(readFileSync(f, 'utf8')).map((i) => `@abstractify/${i.pkg}`)));
      used.delete(`@abstractify/${pkg}`);
      expect([...used].filter((u) => !declared.includes(u))).toEqual([]);
    });
  }

  it('catches a wrong import (the check itself works)', () => {
    expect(imports("import { x } from '@abstractify/editor/model';")).toEqual([{ pkg: 'editor', path: 'editor/model', typeOnly: false }]);
    expect(imports("import type { View } from '@abstractify/layout';")).toEqual([{ pkg: 'layout', path: 'layout', typeOnly: true }]);
  });
});
