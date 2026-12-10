# AgentSteward Trusted Verification Runner Contract

AgentSteward deliberately does not execute repository test scripts in its API process. Configure a separate CI/sandbox service with:

```dotenv
AGENT_VERIFICATION_RUNNER_URL=https://ci-runner.internal/agentsteward/verify
AGENT_VERIFICATION_RUNNER_TOKEN=<long-random-secret>
```

The runner receives a synchronous `POST application/json` request with Bearer authentication:

```json
{
  "projectId": "prj_xxx",
  "taskId": "task_xxx",
  "stage": "baseline",
  "command": "npm test",
  "worktreePath": "/workspace/.agentsteward-worktrees/abc/task_xxx",
  "commit": "<git-sha>",
  "readOnlySource": true
}
```

`stage` is one of `baseline`, `change`, `integration`, or `recovery`. The `recovery` stage validates a restore candidate before the platform creates a recovery ref. The same absolute workspace path must be mounted into the runner, including `.agentsteward-worktrees` and `.agentsteward-candidates`, or the runner must fetch/check out the supplied commit from the repository itself. The runner response is:

```json
{
  "status": "passed",
  "runnerId": "isolated-ci-01",
  "output": "test suite passed"
}
```

Only `passed` and `failed` are accepted. A timeout, non-2xx response, invalid response, missing runner, or unconfigured test command fails closed and never authorizes code integration.

## Required runner security controls

- Independently validate the command against the AgentSteward allowlist. Never execute arbitrary command strings from request payloads.
- Run each request in an ephemeral container/VM, with no host home directory, no Docker socket, no CI credentials, no cloud metadata access, and no write mount to the original project worktree.
- Prefer a temporary source copy or immutable commit checkout. Restrict all writes to a disposable sandbox directory.
- Disable network egress by default; where dependency downloads are required, allow only a controlled internal package mirror.
- Use a read-only container root, non-root identity, dropped Linux capabilities, no-new-privileges, seccomp/AppArmor, CPU/memory/PID/time limits, and per-task cleanup.
- Return a bounded log excerpt and an explicit `passed`/`failed` result. Do not include API keys, environment values, signed URLs, or secrets in output.
- Authenticate requests with the shared token and restrict the runner listener to the AgentSteward service network.

This directory intentionally documents the runner protocol rather than providing a production Docker-socket service. A safe runner depends on your language toolchains, dependency mirrors, CI identity, and infrastructure isolation policy; a generic sample that mounts arbitrary project code into a privileged Docker daemon would create a larger security risk than it solves.

## Task planning & historical feature regression extensions (v1.6)

When `stage` is `baseline`, `change`, `integration`, or `full-feature-regression`, the request may contain a `testCases` array. Each item describes a registered historical case:

```json
{
  "id": "tc_login_invalid_password",
  "name": "invalid password is rejected",
  "description": "Submit an invalid password for an existing account",
  "expectedBehavior": "Return the documented authentication error and do not create a session",
  "selector": "auth.invalid-password",
  "featureIds": ["feat_auth"],
  "priority": "critical"
}
```

`command` remains a launcher selected from AgentSteward's strict allowlist. It is not a free-form shell command. `selector` is interpreted by the trusted runner adapter for the project's test framework (for example, Jest/Vitest test-name pattern, pytest node id, or a registered test manifest key). Do not concatenate selector values into a shell command. Pass them as discrete argv values or resolve them through a trusted project-specific manifest.

For functional regression, the runner should execute all cases in the request, return an aggregate `status`, and preferably return a `testResults` entry for every case:

```json
{
  "status": "passed",
  "runnerId": "isolated-ci-01",
  "output": "2 historical feature cases passed",
  "testResults": [
    { "testCaseId": "tc_login_invalid_password", "status": "passed", "summary": "No session was created", "durationMs": 183 },
    { "testCaseId": "tc_login_rate_limit", "status": "passed", "summary": "Rate limit still enforced", "durationMs": 91 }
  ]
}
```

The runner must reject unknown test IDs/selectors rather than silently skipping them. A missing per-case result should remain visible as an aggregate-only result; it must not be fabricated as a per-case pass. AgentSteward validates returned IDs against the requested case set and records both grouped run history and per-case last results.

For `full-feature-regression`, AgentSteward snapshots the registered project working tree and creates a disposable detached worktree. The runner must mount that workspace read-only and return only bounded, secret-redacted output.
