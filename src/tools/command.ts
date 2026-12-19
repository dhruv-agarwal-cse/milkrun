import { spawnSync } from 'node:child_process';

export interface Outcome { ok: boolean; output: string; code?: number | null }
export type Command = (cwd: string, program: string, args: string[]) => Outcome;

export function execute(cwd: string, program: string, args: string[], extra: NodeJS.ProcessEnv = {}): Outcome {
  const { PATH, HOME, TMPDIR, LANG, SSH_AUTH_SOCK } = process.env;
  const authentication = program === 'git' ? { SSH_AUTH_SOCK } : {};
  const result = spawnSync(program, args, { cwd, encoding: 'utf8',
    env: { PATH, HOME, TMPDIR, LANG, CI: 'true', GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', ...authentication, ...extra },
    timeout: program === 'tirion' ? 915_000 : 180_000, maxBuffer: 8 * 1024 * 1024 });
  const code = result.status;
  const diagnostics = result.error?.message ?? result.stderr ?? '';
  const output = result.stdout || diagnostics;
  return { ok: code === 0, code, output: program === 'npm' && code !== 0 && args[0] !== 'outdated'
    ? `${result.stdout ?? ''}\n${diagnostics}`.slice(-6000) : output };
}

export const command: Command = execute;
