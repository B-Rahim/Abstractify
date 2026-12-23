// Tries the built executable as someone who downloaded it would: alone in an
// empty folder, with no Node on the PATH and none of this repository in reach.
//   node scripts/try-executable.mjs [version it must report]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = dirname(dirname(fileURLToPath(import.meta.url)));
const repo = dirname(dirname(cli));
const built = join(cli, 'out', process.platform === 'win32' ? 'abstract.exe' : 'abstract');
const dir = mkdtempSync(join(tmpdir(), 'abstract-try-'));
const exe = join(dir, basename(built));
const project = join(dir, 'irrigation');
const env = process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot, TEMP: dir, TMP: dir, PATH: '' } : { TMPDIR: dir, HOME: dir, PATH: '' };
const run = (...args) => execFileSync(exe, args, { cwd: dir, env, encoding: 'utf8', timeout: 60_000 });

let server;
try {
  copyFileSync(built, exe);
  cpSync(join(repo, 'corpus/irrigation'), project, { recursive: true });

  const version = run('--version').trim();
  if (process.argv[2]) assert.equal(version, process.argv[2].replace(/^v/, ''));
  assert.match(run('check', project), /^ok: /);
  assert.equal(run('guide'), readFileSync(join(cli, 'guide.md'), 'utf8'));
  run('export', project, '-o', join(dir, 'page.html'));
  const page = readFileSync(join(dir, 'page.html'), 'utf8');
  assert.ok(page.includes('</html>') && !page.includes('__ABSTRACTIFY_DATA__'), 'the exported page has no diagram in it');

  server = spawn(exe, ['edit', project, '--no-open'], { cwd: dir, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise((ok, fail) => {
    let text = '';
    const late = setTimeout(() => fail(new Error(`the editor did not start: ${text}`)), 30_000);
    server.on('exit', (code) => fail(new Error(`the editor stopped with code ${code}: ${text}`)));
    server.stdout.on('data', (d) => {
      const found = /http:\/\/[\d.]+:\d+/.exec((text += d));
      if (found) ok((clearTimeout(late), found[0]));
    });
  });
  const html = await (await fetch(`${url}/`)).text();
  assert.match(html, /abstractify-token/);
  // Every file of the editor comes out as it went in.
  const editor = join(repo, 'packages/editor/dist');
  const files = readdirSync(editor, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== 'index.html');
  assert.ok(files.length > 3);
  for (const f of files) {
    const full = join(f.parentPath, f.name);
    const got = Buffer.from(await (await fetch(`${url}/${relative(editor, full).split(sep).join('/')}`)).arrayBuffer());
    assert.ok(got.equals(readFileSync(full)), `${f.name} differs`);
  }
  console.log(`the executable works (${version}, ${files.length} editor files)`);
} finally {
  if (server && server.exitCode === null) {
    server.removeAllListeners('exit');
    await new Promise((done) => (server.once('exit', done), server.kill()));
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
