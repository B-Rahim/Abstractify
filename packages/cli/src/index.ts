#!/usr/bin/env node
import { Command } from 'commander';
import { guideText } from './assets.js';
import { check, fmt } from './commands.js';
import { exportProject, type ExportOptions } from './export.js';
import { join } from 'node:path';
import { edit, start, startApart, view } from './open.js';
import { homeDir, Recent } from './projects.js';
import { serve } from './serve.js';

/** Set in the standalone executable, from the release's tag. */
declare const ABSTRACT_VERSION: string | undefined;

function fail(e: unknown): void {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}

const program = new Command()
  .name('abstract')
  .description('Diagrams as code with drill-down: check, format, view and export Abstractify projects.')
  .version(typeof ABSTRACT_VERSION === 'string' ? ABSTRACT_VERSION : '0.0.1');

program
  .command('edit')
  .description('open a project in the editor (Ctrl+C to stop)')
  .argument('[dir]', 'project folder (holds abstractify.yml)', '.')
  .option('-p, --port <port>', 'port (default: the first free one from 4100)')
  .option('--browser', 'open a normal browser tab instead of a window of its own')
  .option('--no-open', 'do not open anything')
  .action(async (dir: string, opts: { port?: string; open: boolean; browser?: boolean }) => {
    try {
      await edit(dir, { port: opts.port === undefined ? undefined : Number(opts.port), open: opts.open, browser: opts.browser, recent: new Recent(join(homeDir(), 'recent.json')) });
    } catch (e) {
      fail(e);
    }
  });

program
  .command('start')
  .description('open Abstractify to choose or create a project, as its icon does; it stops by itself after the last window is closed')
  .argument('[dir]', 'project folder to open at once')
  .option('--browser', 'open a normal browser tab instead of a window of its own')
  .option('--no-open', 'do not open anything')
  .action(async (dir: string | undefined, opts: { open: boolean; browser?: boolean }) => {
    try {
      await start(dir, opts);
    } catch (e) {
      fail(e);
    }
  });

program
  .command('view')
  .description('open a project in the read-only viewer')
  .argument('[dir]', 'project folder', '.')
  .option('--browser', 'open a normal browser tab instead of a window of its own')
  .option('--no-open', 'write the page without opening it')
  .action(async (dir: string, opts: { open: boolean; browser?: boolean }) => {
    try {
      process.exitCode = await view(dir, opts);
    } catch (e) {
      fail(e);
    }
  });

program
  .command('check')
  .description('validate a project and print problems (exit code 1 on errors)')
  .argument('[dir]', 'project folder (holds abstractify.yml)', '.')
  .action((dir: string) => {
    process.exitCode = check(dir);
  });

program
  .command('fmt')
  .description('rewrite .abs files in canonical form')
  .argument('[dir]', 'project folder', '.')
  .option('--check', 'only list files that are not formatted (exit code 1 if any)')
  .action((dir: string, opts: { check?: boolean }) => {
    process.exitCode = fmt(dir, opts);
  });

program
  .command('export')
  .description('write a self-contained HTML viewer, or pictures of the pages and their levels')
  .argument('[dir]', 'project folder', '.')
  .option('-f, --format <format>', 'html, png, svg or pdf (default: what the output file ends in, else html)')
  .option('-o, --output <path>', 'output file; for several pictures a folder (default: <dir>/out)')
  .option('--page <file>', 'pictures of this page only, such as `orders` for orders.abs')
  .option('--level <path>', 'a picture of the inside of this block only, such as `cloud.api`')
  .option('--include-project', 'HTML: put the project itself inside too, so Abstractify can open the file and edit a copy')
  .action(async (dir: string, opts: ExportOptions) => {
    try {
      process.exitCode = await exportProject(dir, opts);
    } catch (e) {
      fail(e);
    }
  });

program
  .command('serve')
  .description('run the browser editor on a fixed port without opening it (for scripts)')
  .argument('[dir]', 'project folder', '.')
  .option('-p, --port <port>', 'port', '4100')
  .option('--host <host>', 'host', '127.0.0.1')
  .action(async (dir: string, opts: { port: string; host: string }) => {
    try {
      await serve(dir, { port: Number(opts.port), host: opts.host });
    } catch (e) {
      fail(e);
    }
  });

program
  .command('guide')
  .description('print the DSL guide for AI agents')
  .action(() => {
    process.stdout.write(guideText());
  });

// Not a top-level await: the standalone executable's code is CommonJS, which has none.
if (process.argv.length <= 2) startApart();
else void program.parseAsync();
