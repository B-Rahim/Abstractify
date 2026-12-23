import { describe, expect, it } from 'vitest';
import { projectFolder } from '../src/projects';

describe('projectFolder', () => {
  it('puts a new project beside the others, named after it', () => {
    expect(projectFolder('D:\\Projects', 'Water pump')).toBe('D:\\Projects\\water-pump');
    expect(projectFolder('D:\\', 'Éclair 2')).toBe('D:\\eclair-2');
    expect(projectFolder('/home/me/', '2nd try')).toBe('/home/me/2nd-try');
    expect(projectFolder('/home/me', '???')).toBe('/home/me/project');
  });
});
