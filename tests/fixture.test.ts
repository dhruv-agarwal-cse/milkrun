import { readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { copyFixture } from '../src/tools/fixture.ts';

test('fixture copies are isolated, clean git repos with three runtime dependencies', () => {
  const cwd = copyFixture();
  try {
    expect(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' }).trim()).toBe(cwd);
    const { dependencies } = JSON.parse(readFileSync(`${cwd}/package.json`, 'utf8'));
    expect(Object.keys(dependencies)).toEqual(['date-fns', 'nanoid', 'picocolors']);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
