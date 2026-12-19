import { existsSync, realpathSync, renameSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import config, { type Target } from '../../milkrun.config.ts';
import { command } from './command.ts';
import { copyFixture } from './fixture.ts';

export const fixture = 'fixtures/sample-app';
const sample = resolve('.milkrun/sample-app');

export function targets(selected?: string) {
  const configured = config.targets.map(target => target.path);
  if (configured.includes(fixture) || new Set(configured).size !== configured.length) throw new Error('Reserved or duplicate target path');
  if (selected === undefined) return configured;
  if (selected === fixture) return [fixture];
  const match = configured.find(path => path === selected || path.replace(/^~\//, `${homedir()}/`) === selected);
  if (!match) throw new Error('Repository not configured');
  return [match];
}

export function targetPath(target: Target) {
  const base = resolve(homedir(), 'Developer/milkrun-targets');
  const path = realpathSync(target.path.replace(/^~\//, `${homedir()}/`));
  if (!path.startsWith(base + sep)) throw new Error('Target outside milkrun-targets');
  return path;
}

export function source(target: string) {
  if (target === fixture && !existsSync(sample)) renameSync(copyFixture(), sample);
  const configured = config.targets.find(item => item.path === target);
  if (!configured && target !== fixture) throw new Error('Unconfigured target');
  const dir = configured ? targetPath(configured) : realpathSync(sample);
  if (target === fixture && dir !== sample) throw new Error('Invalid fixture path');
  const root = command(dir, 'git', ['rev-parse', '--show-toplevel']);
  if (!root.ok || root.output.trim() !== dir) throw new Error('Expected an isolated git repository');
  if (target === fixture && !existsSync(`${dir}/node_modules/.package-lock.json`)) {
    const install = command(dir, 'npm', ['ci', '--ignore-scripts', '--no-audit']);
    if (!install.ok) throw new Error('Fixture installation failed');
  }
  return dir;
}
