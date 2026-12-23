// Builds the standalone executable for the system this runs on: Node itself,
// with the program, the editor, the viewer page and the guide inside (ADR-0035).
// Run `pnpm build` first; `pnpm executable` at the root does both.
//   node scripts/executable.mjs [version]
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = dirname(dirname(fileURLToPath(import.meta.url)));
const packages = dirname(cli);
const out = join(cli, 'out');
const work = join(out, 'work');
const exe = join(out, process.platform === 'win32' ? 'abstract.exe' : 'abstract');
const version = (process.argv[2] ?? JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8')).version).replace(/^v/, '');

rmSync(out, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

await build({
  entryPoints: [join(cli, 'dist/index.js')],
  outfile: join(work, 'program.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  legalComments: 'eof',
  define: { ABSTRACT_VERSION: JSON.stringify(version) },
  // `import.meta` is only used where the program is not an executable (assets.ts).
  logOverride: { 'empty-import-meta': 'silent' },
  logLevel: 'warning',
});

// The names `assets.ts` asks for.
const editor = join(packages, 'editor/dist');
const assets = { 'viewer.html': join(packages, 'viewer/dist/index.html'), 'guide.md': join(cli, 'guide.md') };
for (const f of readdirSync(editor, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue;
  const full = join(f.parentPath, f.name);
  assets[`editor/${relative(editor, full).split(sep).join('/')}`] = full;
}

const config = join(work, 'sea.json');
const blob = join(work, 'program.blob');
writeFileSync(config, JSON.stringify({ main: join(work, 'program.cjs'), output: blob, disableExperimentalSEAWarning: true, execArgvExtension: 'none', assets }));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });

copyFileSync(process.execPath, exe);
chmodSync(exe, 0o755);
if (process.platform === 'win32') writeFileSync(exe, withoutSignature(readFileSync(exe)));
const postject = createRequire(import.meta.url).resolve('postject/dist/cli.js');
execFileSync(process.execPath, [postject, exe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit' });
if (process.platform === 'win32') {
  // The app's icon: a few KB that start abstract.exe without a terminal. The compiler is part of Windows.
  const csc = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  execFileSync(csc, ['/nologo', '/target:winexe', '/optimize', '/reference:System.Windows.Forms.dll', `/win32icon:${join(cli, 'launcher/Abstractify.ico')}`, `/out:${join(out, 'Abstractify.exe')}`, join(cli, 'launcher/Abstractify.cs')], { stdio: 'inherit' });
}
rmSync(work, { recursive: true });
console.log(`built ${exe} (${version}, ${Math.round(readFileSync(exe).length / 1e6)} MB)`);

/** Node's own signature can't be valid once the program is added, and a broken one looks tampered with: take it off. */
function withoutSignature(bytes) {
  const optional = bytes.readUInt32LE(0x3c) + 24;
  if (bytes.readUInt16LE(optional) !== 0x20b) throw new Error('not a 64-bit Windows program');
  const entry = optional + 112 + 4 * 8; // the certificate table: file offset and size
  const [at, size] = [bytes.readUInt32LE(entry), bytes.readUInt32LE(entry + 4)];
  bytes.writeBigUInt64LE(0n, entry);
  return size && at + size === bytes.length ? bytes.subarray(0, at) : bytes;
}
