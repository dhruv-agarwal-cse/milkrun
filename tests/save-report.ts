import { Ledger } from '../src/ledger/store.ts';
import { writeReport } from '../src/report/write.ts';

const ledger = new Ledger();
const jobs = ledger.jobs(process.argv[2]).filter(job => job.id === Number(process.argv[3]));
const ai = { ask: async () => '{"merge":"One upgrade."}', stopped: () => false };
await writeReport(ledger, jobs, ai);
ledger.db.close();
