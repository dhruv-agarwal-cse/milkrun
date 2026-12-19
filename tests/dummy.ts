import { appendFileSync, existsSync } from 'node:fs';
import { Ledger } from '../src/ledger/store.ts';
import { foreman, type Step } from '../src/roles/foreman.ts';

const ledger = new Ledger();
for (const dep of ['one', 'two', 'three']) {
  ledger.enqueue({ repo: 'dummy', dep, from: '1', to: '2', risk: 3 });
}
const steps: Step[] = ['read', 'fit', 'inspect', 'report'].map((name, index) => ({
  name, role: 'Dummy', state: ['read', 'fitted', 'inspected', 'reported'][index],
  reconcile: async job => existsSync(`${job.id}-${name}`) ? { recovered: true } : undefined,
  run: async job => {
    const key = `${job.id}-${name}`;
    if (key === '2-inspect' && process.argv[2] === 'before') process.kill(process.pid, 'SIGKILL');
    appendFileSync(key, 'x');
    if (key === '2-inspect' && process.argv[2] === 'after') process.kill(process.pid, 'SIGKILL');
    return name === 'report' ? { verdict: 'HOLD' } : {};
  },
}));
await foreman(ledger, 'dummy', steps);
ledger.db.close();
