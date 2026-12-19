import type { Command } from './command.ts';

interface BotPull { number: number; title: string; headRefName: string; url: string; files?: { path: string }[] }
export interface Version { current?: string; latest?: string }

export function botPulls(repo: string, upstream: string, run: Command): BotPull[] {
  if (!/^[\w-]+\/[\w.-]+$/.test(upstream)) throw new Error('Invalid upstream');
  return ['dependabot', 'renovate'].flatMap(app => {
    const list = (filter: string[]) => run(repo, 'gh', ['pr', 'list', '--repo', upstream, ...filter,
      '--state', 'open', '--json', 'number,title,headRefName,url,files', '--limit', '1000']);
    const author = list(['--author', `app/${app}`]);
    const result = author.ok && author.output.trim() !== '[]' ? author : list(['--app', app]);
    if (!result.ok) throw new Error(`Cannot list ${app} pull requests`);
    const pulls: BotPull[] = JSON.parse(result.output);
    return pulls.filter(pr => pr.files?.some(file => !file.path.startsWith('.github/workflows/')) &&
      Number.isSafeInteger(pr.number) && pr.number > 0 &&
      pr.url.toLowerCase() === `https://github.com/${upstream}/pull/${pr.number}`.toLowerCase());
  });
}

export function parseBot(pr: BotPull, versions: Record<string, Version>) {
  const title = pr.title.replaceAll('`', '').trim();
  if (title.match(/\b(?:bump|update)\s/gi)?.length !== 1) return;
  const match = /\b(?:bump|update)\s+(?:dependency\s+)?((?:@[\w.-]+\/)?[a-z0-9][\w.-]*)\s+(?:from\s+v?(\d+\.\d+\.\d+)\s+)?to\s+v?(\d+(?:\.\d+){0,2})(?=\s|$)/i.exec(title);
  if (!match) return;
  const suffix = title.slice(match.index + match[0].length).trim();
  if (suffix && !/^(?:in \/|\[security\])$/i.test(suffix)) return;
  const [, dep, previous, requested] = match;
  if (!Object.hasOwn(versions, dep)) return;
  const { current, latest } = versions[dep];
  const from = previous ?? current;
  const to = requested.split('.').length === 3 ? requested : latest;
  if (!from || !to || !current || from !== current || !`${to}.`.startsWith(`${requested}.`)) return;
  if (![from, to].every(version => /^\d+\.\d+\.\d+$/.test(version)) || from.localeCompare(to, 'en', { numeric: true }) >= 0) return;
  const security = Number(/\b(?:security|vulnerab\w*|cve|ghsa)\b/i.test(`${title} ${pr.headRefName}`));
  return { dep, from, to, source: pr.url, security };
}
