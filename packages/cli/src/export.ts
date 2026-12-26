import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { formatDiagnostic } from '@abstractify/core';
import type { ViewerBundle } from '@abstractify/layout';
import { appBrowser } from './app-window.js';
import { viewerTemplate } from './assets.js';
import { bundleProject, console_, exportHtml, renderHtml, type Output } from './commands.js';
import { drawPictures, type Level, type PictureFormat } from './pictures.js';

const FORMATS = ['html', 'png', 'svg', 'pdf'] as const;
type Format = (typeof FORMATS)[number];

export interface ExportOptions {
  format?: string;
  output?: string;
  page?: string;
  level?: string;
  includeProject?: boolean;
}

const isFormat = (s: string): s is Format => (FORMATS as readonly string[]).includes(s);

/** The format asked for: `--format`, else what the output file ends in, else HTML. */
export function exportFormat(opts: ExportOptions): Format {
  const ending = extname(opts.output ?? '').slice(1).toLowerCase();
  const asked = opts.format?.toLowerCase();
  if (asked === undefined) return isFormat(ending) ? ending : 'html';
  if (!isFormat(asked)) throw new Error(`unknown format \`${opts.format}\`: use ${FORMATS.join(', ')}`);
  if (isFormat(ending) && ending !== asked) throw new Error(`\`${opts.output}\` does not end in .${asked}`);
  return asked;
}

/** The page `--page` names: its file, with or without the ending. */
function pageNamed(bundle: ViewerBundle, name: string): string {
  const file = name.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\.abs$/, '') + '.abs';
  if (bundle.diagrams.some((d) => d.file === file)) return file;
  throw new Error(`no page \`${name}\`. The pages are: ${bundle.diagrams.map((d) => d.file.replace(/\.abs$/, '')).join(', ')}`);
}

/** `orders.abs`, level `cloud.api` → `orders.cloud.api.png`. */
export const pictureName = (l: Level, format: PictureFormat): string => `${l.file.replace(/\.abs$/, '')}${l.view ? `.${l.view}` : ''}.${format}`;

/** `abstract export`: the HTML viewer, or pictures. */
export async function exportProject(dir: string, opts: ExportOptions, io: Output = console_, browser: () => string | undefined = appBrowser): Promise<number> {
  const format = exportFormat(opts);
  if (format === 'html') {
    if (opts.page !== undefined || opts.level !== undefined) throw new Error('--page and --level are for pictures: add --format png, svg or pdf');
    return exportHtml(dir, opts, io);
  }
  if (opts.includeProject) throw new Error('--include-project is for HTML: a picture cannot hold the project');

  const root = resolve(dir);
  // A picture is for looking: the project's files stay as they are.
  const { project, bundle } = await bundleProject(root, { write: false });
  for (const d of project.diagnostics) io.err(formatDiagnostic(d));
  const first = bundle.diagrams[0]?.file;
  if (!first) throw new Error(`nothing to draw: no diagram in ${root}`);

  // An output file is one picture; otherwise every level asked for, in a folder.
  const single = opts.output !== undefined && extname(opts.output).toLowerCase() === `.${format}`;
  const page = opts.page !== undefined ? pageNamed(bundle, opts.page) : single || opts.level !== undefined ? first : undefined;
  if (opts.level !== undefined && !bundle.views[`${page}#${opts.level}`]) {
    const inside = Object.entries(bundle.views).filter(([k, v]) => v.id && k === `${page}#${v.id}`).map(([, v]) => v.id);
    throw new Error(`no level \`${opts.level}\` in ${page}. ${inside.length ? `Its levels are: ${inside.join(', ')}` : 'None of its blocks has something inside'}`);
  }
  const wanted = (levels: Level[]) => {
    const on = levels.filter((l) => (page === undefined || l.file === page) && (opts.level === undefined || l.view === opts.level));
    // The page itself comes before what is inside its blocks.
    return single ? on.slice(0, 1) : on;
  };

  const program = browser();
  if (!program) throw new Error('Pictures are drawn by a browser on this computer: install Edge, Chrome or Brave. (`--format html` needs none.)');
  const out = resolve(opts.output ?? join(root, 'out'));
  let count = 0;
  await drawPictures(program, renderHtml(viewerTemplate(), bundle), format, wanted, (level, data) => {
    const file = single ? out : join(out, pictureName(level, format));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
    io.out(`wrote ${file}`);
    count++;
  });
  if (!count) throw new Error(`nothing to draw: ${page ?? 'the project'} is empty`);
  return 0;
}
