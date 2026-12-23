// Builds the Windows installer from the programs executable.mjs made (ADR-0038).
// Needs Inno Setup 6: https://jrsoftware.org/isinfo.php
//   node scripts/installer.mjs [version] [folder with abstract.exe and Abstractify.exe]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = dirname(dirname(fileURLToPath(import.meta.url)));
const programs = resolve(process.argv[3] ?? join(cli, 'out'));
const version = (process.argv[2] ?? JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8')).version).replace(/^v/, '');
const numbers = /^\d+(\.\d+){0,3}/.exec(version)?.[0];
if (!numbers) throw new Error(`not a version: ${version}`);

const places = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs')];
const compiler = places.map((p) => p && join(p, 'Inno Setup 6/ISCC.exe')).find((p) => p && existsSync(p));
if (!compiler) throw new Error('Inno Setup 6 is not installed: https://jrsoftware.org/isinfo.php');

const args = { Version: version, Numbers: numbers, Programs: programs, Out: programs };
execFileSync(compiler, ['/Qp', ...Object.entries(args).map(([k, v]) => `/D${k}=${v}`), join(cli, 'launcher/Abstractify.iss')], { stdio: 'inherit' });
const setup = join(programs, 'Abstractify-Setup.exe');
console.log(`built ${setup} (${version}, ${Math.round(statSync(setup).size / 1e6)} MB)`);
