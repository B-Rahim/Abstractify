import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { formatDiagnostic, formatText, isImagePath, walkElements, type Project } from '@abstractify/core';
import { loadProject, readSources } from '@abstractify/core/node';
import { addExpansions, buildBundle, type Sidecar, type ViewerBundle } from '@abstractify/layout';
import { viewerTemplate } from './assets.js';
import { projectScript } from './embed.js';

export interface Output {
  out(line: string): void;
  err(line: string): void;
}

export const console_: Output = { out: (l) => process.stdout.write(l + '\n'), err: (l) => process.stderr.write(l + '\n') };

/** `abstractify check`: prints problems; exit code 1 if there are errors (warnings alone are fine). */
export function check(dir: string, io: Output = console_): number {
  const project = loadProject(resolve(dir));
  for (const d of project.diagnostics) io.err(formatDiagnostic(d));
  const errors = project.diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = project.diagnostics.length - errors;
  io.out(summary(project, errors) + (warnings ? `, ${warnings} warning${warnings === 1 ? '' : 's'}` : ''));
  return errors ? 1 : 0;
}

function summary(project: Project, errors: number): string {
  let elements = 0;
  let connections = 0;
  for (const d of project.diagrams) {
    for (const _ of walkElements(d.elements)) elements++;
    connections += d.connections.length;
  }
  const counts = `${project.diagrams.length} diagram${project.diagrams.length === 1 ? '' : 's'}, ${elements} elements, ${connections} connections`;
  return errors ? `${errors} error${errors === 1 ? '' : 's'} (${counts})` : `ok: ${counts}`;
}

/** `abstractify fmt`: rewrites files in canonical form, or lists them with `--check`. */
export function fmt(dir: string, opts: { check?: boolean }, io: Output = console_): number {
  const root = resolve(dir);
  let changed = 0;
  let failed = 0;
  for (const f of readSources(root)) {
    const r = formatText(f.file, f.text);
    if (r.error) {
      io.err(`${f.file}: ${r.error}`);
      failed++;
      continue;
    }
    if (r.text === f.text) continue;
    changed++;
    if (opts.check) io.out(`would reformat ${f.file}`);
    else {
      writeFileSync(join(root, f.file), r.text!);
      io.out(`formatted ${f.file}`);
    }
  }
  if (!changed && !failed) io.out('all files are formatted');
  return failed || (opts.check && changed) ? 1 : 0;
}

/** Path of a diagram's layout sidecar: `system.abs` → `system.layout.json`. */
export function sidecarPath(root: string, file: string): string {
  return join(root, file.replace(/\.abs$/, '') + '.layout.json');
}

/** The project as the viewer shows it. `write: false` leaves the layout files as they are; `redraw: false` (the editor's Export) keeps the places the editor shows. `expand`: a page to read, where closed containers expand in place. */
export async function bundleProject(root: string, opts: { write?: boolean; redraw?: boolean; expand?: boolean } = {}): Promise<{ project: Project; bundle: ViewerBundle }> {
  const project = loadProject(root);
  const previous: Record<string, Sidecar | undefined> = {};
  for (const d of project.diagrams) {
    const p = sidecarPath(root, d.file);
    if (existsSync(p)) {
      try {
        previous[d.file] = JSON.parse(readFileSync(p, 'utf8')) as Sidecar;
      } catch {
        // A broken sidecar is rebuilt from scratch.
      }
    }
  }
  const { bundle, sidecars } = await buildBundle(project, previous, opts.redraw === false ? {} : { redraw: true });
  if (opts.expand) await addExpansions(project, bundle, sidecars);
  // Pictures go inside the page, so an exported diagram stands alone.
  const images: Record<string, string> = {};
  for (const el of Object.values(bundle.elements)) {
    if (!isImagePath(el.icon) || images[el.icon]) continue;
    const p = resolve(root, el.icon);
    if (!p.startsWith(root + sep) || !existsSync(p)) continue;
    const ext = el.icon.split('.').pop()!.toLowerCase();
    images[el.icon] = `data:${ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`};base64,${readFileSync(p).toString('base64')}`;
  }
  if (Object.keys(images).length) bundle.images = images;
  if (opts.write === false) return { project, bundle };
  for (const [file, sc] of Object.entries(sidecars)) {
    const text = JSON.stringify(sc, null, 1) + '\n';
    const p = sidecarPath(root, file);
    if (!existsSync(p) || readFileSync(p, 'utf8') !== text) writeFileSync(p, text);
  }
  return { project, bundle };
}

/** JSON for inside a script tag: `<` is escaped so it can't close the tag. */
export const scriptJson = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** Puts the bundle into the viewer page. */
export function renderHtml(template: string, bundle: ViewerBundle, extraBody = ''): string {
  const json = scriptJson(bundle);
  const title = escapeHtml(bundle.diagrams[0]?.title ?? bundle.project);
  return template
    .replace('__ABSTRACTIFY_DATA__', () => json)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
    .replace('</body>', () => `${extraBody}</body>`);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** `abstractify export`: writes one self-contained HTML viewer. */
export async function exportHtml(dir: string, opts: { output?: string; includeProject?: boolean }, io: Output = console_): Promise<number> {
  const root = resolve(dir);
  const { project, bundle } = await bundleProject(root, { expand: true });
  for (const d of project.diagnostics) io.err(formatDiagnostic(d));
  const out = resolve(opts.output ?? join(root, 'out', 'index.html'));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, renderHtml(viewerTemplate(), bundle, opts.includeProject ? projectScript(root) : ''));
  io.out(`wrote ${out} (${Object.keys(bundle.views).length} views)`);
  return 0;
}
