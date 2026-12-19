import { rmSync } from 'node:fs';
import { onTestFinished } from 'vitest';
import { Ledger } from '../src/ledger/store.ts';
import { copyFixture } from '../src/tools/fixture.ts';

export function crew() {
  const repo = copyFixture();
  const ledger = new Ledger(`${repo}/.milkrun`);
  onTestFinished(() => {
    ledger.db.close();
    rmSync(repo, { recursive: true, force: true });
  });
  return { ledger, repo };
}
