import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function copyFixture() {
  mkdirSync('.milkrun', { recursive: true });
  const cwd = mkdtempSync(resolve('.milkrun/sample-'));
  const files = ['src', 'package.json', 'package-lock.json', 'tsconfig.json', '.gitignore', 'UPGRADES.md'];
  for (const file of files) cpSync(join('fixtures/sample-app', file), join(cwd, file), { recursive: true });
  const git = (...args: string[]) => execFileSync('/usr/bin/git', args, {
    cwd, encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' },
  });
  git('init', '-q', '-b', 'milkrun/fixture');
  git('add', '--', ...files);
  const staged = git('status', '--short').trimEnd().split('\n');
  if (staged.some(line => !files.includes(line.slice(3).split('/')[0]))) throw new Error('Unexpected fixture file');
  git('-c', 'user.name=Milkrun', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'test: seed sample app');
  if (git('status', '--short')) throw new Error('Fixture is not clean');
  return cwd;
}
