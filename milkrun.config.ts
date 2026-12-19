export interface Target {
  path: string;
  fork: string;
  upstream: string;
  sonarProject: string;
}

export default {
  targets: [] as Target[],
  model: 'claude-sonnet-4-6',
  nightlyUsd: 5,
  maxTirionCalls: 2,
};
