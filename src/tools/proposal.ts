import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Job } from '../ledger/store.ts';
import type { Repair } from './tirion.ts';

// A suggestion is evidence, never executable input. Generate only the compiler's
// named-import conversion, and only when the exact old and new lines are present.
export function applyImport(dir: string, job: Job, diagnostic: string, suggestion: string) {
  const match = /^src\/([\w-]+\.ts)\(\d+,\d+\): error TS2613: .*has no default export.*import \{ (\w+) \}/m.exec(diagnostic);
  if (!match) return false;
  const [, file, name] = match;
  const path = join(dir, 'src', file);
  if (realpathSync(path) !== path) return false;
  const source = readFileSync(path, 'utf8');
  const line = source.split('\n').find(row => row.startsWith(`import ${name} from '${job.dep}/`) && row.endsWith("';"));
  if (!line || !suggestion.includes(line)) return false;
  const replacement = line.replace(`import ${name} from`, `import { ${name} } from`);
  if (!suggestion.includes(replacement)) return false;
  writeFileSync(path, source.replace(line, replacement));
  return true;
}

export function replay(path: string): Repair | undefined {
  if (!existsSync(path)) return;
  const proposal = JSON.parse(readFileSync(path, 'utf8'));
  return (dir, job, failure) => {
    const same = job.dep === proposal.dep && job.from === proposal.from && job.to === proposal.to;
    const ok = same && applyImport(dir, job, failure, proposal.suggestion);
    return { ok, reason: ok ? 'Applied saved import proposal' : 'No matching verified import proposal' };
  };
}
