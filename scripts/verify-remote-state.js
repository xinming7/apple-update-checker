#!/usr/bin/env node
const { execFileSync } = require('node:child_process');

const EXPECTED_WORKFLOW_STATES = {
  '.github/workflows/check-update.yml': 'active',
  '.github/workflows/daily-digest.yml': 'disabled_manually',
};

function parseGitHubRepoFromUrl(url) {
  const value = String(url || '').trim();
  const match = value.match(/github\.com[:/]([^/]+)\/([^/#]+?)(?:\.git)?$/i);
  if (!match) throw new Error(`Cannot infer GitHub repository from origin URL: ${value}`);
  return `${match[1]}/${match[2]}`;
}

function remoteUrl() {
  return execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
}

function resolveRepository() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  return parseGitHubRepoFromUrl(remoteUrl());
}

function fetchWorkflowStates(repository) {
  const raw = execFileSync(
    'gh',
    ['api', `repos/${repository}/actions/workflows`],
    { encoding: 'utf8' },
  );
  const data = JSON.parse(raw);
  return Array.isArray(data.workflows) ? data.workflows : [];
}

function assertRemoteWorkflowStates(workflows) {
  const byPath = new Map(workflows.map(workflow => [workflow.path, workflow]));
  const failures = [];

  for (const [workflowPath, expectedState] of Object.entries(EXPECTED_WORKFLOW_STATES)) {
    const workflow = byPath.get(workflowPath);
    if (!workflow) {
      failures.push(`${workflowPath} is absent on GitHub`);
      continue;
    }
    if (workflow.state !== expectedState) {
      failures.push(`${workflowPath} is ${workflow.state}; expected ${expectedState}`);
    }
  }

  if (failures.length > 0) {
    throw new Error(`Unexpected remote workflow state: ${failures.join('; ')}`);
  }
  return Object.fromEntries(Object.entries(EXPECTED_WORKFLOW_STATES));
}

function main() {
  const repository = resolveRepository();
  const workflows = fetchWorkflowStates(repository);
  const states = assertRemoteWorkflowStates(workflows);
  console.log(`Remote workflow state OK for ${repository}:`);
  for (const [workflowPath, state] of Object.entries(states)) {
    console.log(`- ${workflowPath}: ${state}`);
  }
}

module.exports = {
  EXPECTED_WORKFLOW_STATES,
  parseGitHubRepoFromUrl,
  assertRemoteWorkflowStates,
  resolveRepository,
  fetchWorkflowStates,
};

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
