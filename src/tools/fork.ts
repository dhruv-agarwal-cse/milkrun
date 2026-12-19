import type { Target } from '../../milkrun.config.ts';
import type { Job } from '../ledger/store.ts';
import type { Verdict } from '../roles/clerk.ts';
import type { Inspection } from '../roles/inspector.ts';
import { command, type Command } from './command.ts';
import { branch } from './worktree.ts';

export interface Pull { number: number; url: string; revision: string; fork: string }
export interface Fork {
  publish(job: Job, dir: string, revision: string, passes: number): Pull;
  comment(job: Job, pull: Pull, verdict: Verdict, inspection: Inspection): void;
}

function required(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}

export function githubFork(target: Target, repo: string, run: Command = command): Fork {
  const { fork, upstream } = target;
  const valid = /^[\w-]+\/[\w.-]+$/;
  required(valid.test(fork) && valid.test(upstream) && fork.toLowerCase() !== upstream.toLowerCase(), 'Unsafe fork configuration');
  function output(dir: string, program: string, args: string[]) {
    const result = run(dir, program, args);
    required(result.ok, `${program} ${args[0]} failed`);
    return result.output.trim();
  }
  const gh = (...args: string[]) => output(repo, 'gh', args);
  function verify(job: Job) {
    required(job.repo === repo, 'Job belongs to another clone');
    const metadata = JSON.parse(gh('api', `repos/${fork}`));
    const login = gh('api', 'user', '--jq', '.login');
    required(metadata.fork && metadata.full_name === fork && metadata.owner?.login === login &&
      metadata.parent?.full_name === upstream, 'Not the authenticated developer’s configured fork');
    const base = metadata.default_branch;
    required(typeof base === 'string' && base && base !== branch(job), 'Refusing default branch');
    return base;
  }

  function push(job: Job, dir: string, revision: string) {
    const git = (...args: string[]) => output(dir, 'git', args);
    const name = branch(job);
    const remote = git('remote', 'get-url', '--push', '--all', 'origin');
    const identity = /^(?:https:\/\/github\.com\/|git@github\.com:)([\w-]+\/[\w.-]+)$/.exec(remote)?.[1].replace(/\.git$/, '');
    required(identity === fork && git('branch', '--show-current') === name && git('rev-parse', 'HEAD') === revision,
      'Unexpected origin, branch or revision');
    const ref = `refs/heads/${name}`;
    const tip = git('ls-remote', '--heads', remote, ref).split(/\s/)[0];
    if (tip !== revision) git('push', remote, `${revision}:${ref}`);
  }

  function publish(job: Job, dir: string, revision: string, passes: number) {
    const base = verify(job);
    const head = branch(job);
    push(job, dir, revision);
    const list = () => JSON.parse(gh('pr', 'list', '--repo', fork, '--state', 'open', '--head', head,
      '--base', base, '--json', 'number,url,headRefOid,isCrossRepository'))
      .find((pr: { isCrossRepository: boolean }) => pr.isCrossRepository === false);
    let pr = list();
    if (!pr) {
      const title = `chore: update ${job.dep} from ${job.from} to ${job.to}`;
      gh('pr', 'create', '--draft', '--repo', fork, '--base', base, '--head', head, '--title', title,
        '--body', `Milkrun verification only. Build passed. Tests ${passes}/3. Revision ${revision}. Sonar pending.`);
      pr = list();
    }
    required(pr && Number.isSafeInteger(pr.number) && pr.headRefOid === revision, 'Draft PR does not match tested commit');
    return { number: pr.number as number, url: pr.url as string, revision, fork };
  }

  function comment(job: Job, pull: Pull, verdict: Verdict, inspection: Inspection) {
    verify(job);
    required(pull.fork === fork, 'Wrong fork');
    const marker = `<!-- milkrun:${pull.revision}:${verdict.verdict} -->`;
    const comments = gh('api', `repos/${fork}/issues/${pull.number}/comments`, '--paginate', '--jq', '.[].body');
    if (comments.includes(marker)) return;
    const body = `${marker}\n**${verdict.verdict}** ${job.dep} ${job.from} → ${job.to}\n\n${verdict.reason}\n\nTests ${inspection.passes}/3. ${inspection.gate.detail}. Revision ${pull.revision}.`;
    gh('pr', 'comment', String(pull.number), '--repo', fork, '--body', body);
  }
  return { publish, comment };
}
