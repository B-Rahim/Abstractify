// Tries the built installer for real: installs into a temporary folder, checks
// what it added to Windows, installs over a running program, uninstalls, and
// checks that everything is as before.
//   node scripts/try-installer.mjs [version it must install] [folder with Abstractify-Setup.exe]
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const cli = dirname(dirname(fileURLToPath(import.meta.url)));
const setup = join(resolve(process.argv[3] ?? join(cli, 'out')), 'Abstractify-Setup.exe');
const corpus = join(dirname(dirname(cli)), 'corpus/irrigation');
const uninstallKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{6E0B7C1C-3B0E-4B52-9C55-2E8F0B6B7A41}_is1';
const menus = ['Directory\\shell', 'Directory\\Background\\shell'].map((k) => `HKCU\\Software\\Classes\\${k}\\Abstractify`);
const shortcut = join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/Abstractify.lnk');

/** A registry value with its type, as Windows prints it; undefined if there is none. */
function reg(key, name) {
  const { status, stdout } = spawnSync('reg', ['query', key, ...(name ? ['/v', name] : ['/ve'])], { encoding: 'utf8' });
  return status === 0 ? stdout.split(/\r?\n/).find((l) => /\sREG_/.test(l))?.trim() : undefined;
}
const path = () => reg('HKCU\\Environment', 'Path');
async function until(what, check) {
  for (let i = 0; i < 80; i++) {
    if (check()) return;
    await sleep(250);
  }
  assert.fail(`still not after 20 seconds: ${what}`);
}

assert.equal(reg(uninstallKey, 'DisplayName'), undefined, 'Abstractify is installed here already: uninstall it before trying the installer');
const temp = mkdtempSync(join(tmpdir(), 'abstract-setup-'));
// A space and an apostrophe, as a folder may have.
const dir = join(temp, "It's Abstractify");
const exe = join(dir, 'abstract.exe');
const pathBefore = path();
const install = (tasks) => execFileSync(setup, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/DIR=${dir}`, `/TASKS=${tasks}`, `/LOG=${join(temp, 'setup.log')}`], { timeout: 120_000 });
const uninstall = () => execFileSync(join(dir, 'unins000.exe'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { timeout: 120_000 });
/** Our folder is the last one; the PATH may end with a semicolon, as it did before. */
const onPath = () => path().replace(/;$/, '').endsWith(dir);
let program;
async function run() {
  program = spawn(exe, ['serve', corpus, '--port', '4391'], { cwd: temp, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => (program.stdout.once('data', ok), program.once('exit', () => fail(new Error('the program did not start')))));
}

try {
  install('folder,path');
  const version = execFileSync(exe, ['--version'], { encoding: 'utf8' }).trim();
  if (process.argv[2]) assert.equal(version, process.argv[2].replace(/^v/, ''));
  assert.ok(reg(uninstallKey, 'DisplayVersion')?.endsWith(version), 'not in the list of installed apps');
  assert.ok(existsSync(shortcut), 'not in the Start menu');
  assert.ok(onPath(), 'not on the PATH');
  for (const m of menus) assert.ok(reg(`${m}\\command`).endsWith(`"${join(dir, 'Abstractify.exe')}" "%V"`), `${m} is wrong`);

  // Again, over the running program, and with both choices taken back.
  const pathAfter = path();
  await run();
  install('folder,path');
  await until('the old program stopped', () => program.exitCode !== null);
  assert.equal(path(), pathAfter, 'installing twice changed the PATH twice');
  install('');
  assert.equal(path(), pathBefore, 'the PATH is not as before');
  for (const m of menus) assert.equal(reg(`${m}\\command`), undefined, `${m} is still there`);

  // A PATH with and without a semicolon at its end comes back exactly. Only on GitHub's machine: it writes another PATH.
  if (process.env.GITHUB_ACTIONS && pathBefore) {
    const [, type, value] = /(REG_\w+)\s+(.*)$/.exec(pathBefore);
    const write = (v) => execFileSync('reg', ['add', 'HKCU\\Environment', '/v', 'Path', '/t', type, '/d', v, '/f']);
    const bare = value.replace(/;+$/, '');
    try {
      for (const v of [bare, `${bare};`]) {
        write(v);
        const before = path();
        install('path');
        assert.ok(onPath(), `not on the PATH: ${path()}`);
        install('');
        assert.equal(path(), before, 'the PATH is not as before');
      }
    } finally {
      write(value);
    }
  }

  install('folder,path');
  await run();
  uninstall();
  await until('the program folder is gone', () => !existsSync(dir));
  assert.equal(path(), pathBefore, 'the PATH is not as before');
  assert.ok(!existsSync(shortcut), 'still in the Start menu');
  assert.equal(reg(uninstallKey, 'DisplayName'), undefined, 'still in the list of installed apps');
  for (const m of menus) assert.equal(reg(`${m}\\command`), undefined, `${m} is still there`);
  console.log(`the installer works (${version})`);
} finally {
  if (program?.exitCode === null) program.kill();
  if (existsSync(join(dir, 'unins000.exe'))) {
    uninstall();
    await until('cleaned up', () => !existsSync(dir)).catch(() => {});
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
