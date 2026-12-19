import { log, remainingBudget } from '../src/ledger/log.ts';
import { openShift, shiftContext, shiftJobs } from '../src/ledger/shift.ts';
import { Ledger } from '../src/ledger/store.ts';
import { writeReport } from '../src/report/write.ts';

const ledger = new Ledger();
const { shift } = openShift(ledger, [], 1);
await shiftContext.run(shift, async () => {
  log('Reader', 1, 'changes', 'model', 'fake', 0.25);
  console.log(`Balance: ${remainingBudget()}`);
  await writeReport(ledger, shiftJobs(ledger, shift.id), { ask: async () => '{"merge":"Verified."}', stopped: () => false });
});
ledger.db.close();
