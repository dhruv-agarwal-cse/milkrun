export interface Target {
  path: string;
  fork: string;
  upstream: string;
  sonarProject: string;
}

export default {
  targets: ['checkout', 'cache', 'setup-node'].map((name): Target => ({
    path: `~/Developer/milkrun-targets/${name}`,
    fork: `dhruv-agarwal-cse/${name}`,
    upstream: `actions/${name}`,
    sonarProject: `dhruv-agarwal-cse_${name}`,
  })),
  model: 'claude-sonnet-4-6',
  nightlyUsd: 25,
  maxTirionCalls: 2,
};
