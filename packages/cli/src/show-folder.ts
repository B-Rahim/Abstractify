import { spawn } from 'node:child_process';

/** Opens a folder in the system's file manager; false when there is none to open it with. */
export type ShowFolder = (folder: string) => Promise<boolean>;

export const showFolder: ShowFolder = (folder) =>
  new Promise((done) => {
    // Explorer splits an unquoted path at a comma, and Node only quotes one with spaces.
    const [cmd, arg] = process.platform === 'win32' ? ['explorer.exe', `"${folder}"`] : [process.platform === 'darwin' ? 'open' : 'xdg-open', folder];
    const child = spawn(cmd!, [arg!], { stdio: 'ignore', detached: true, windowsVerbatimArguments: true });
    child.on('error', () => done(false));
    child.on('spawn', () => (child.unref(), done(true)));
  });
