export function parseModelJson(raw: string) {
  const lines = raw.trim().split(/\r?\n/);
  const fenced = /^```(?:json)?$/i.test(lines[0].trimEnd()) && lines.at(-1)?.trim() === '```';
  return JSON.parse(fenced ? lines.slice(1, -1).join('\n') : raw);
}
