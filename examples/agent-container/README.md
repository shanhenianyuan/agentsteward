# Isolated Agent Runtime Deployment

This Compose example demonstrates the operating-system boundary required for strict AgentSteward operation.

## Required deployment invariant

The Agent container receives **only the exact task worktree** as a writable bind mount. Do not mount:

- the registered project root;
- the parent directory containing `.agentsteward-worktrees`;
- the developer home directory or SSH configuration;
- `/var/run/docker.sock` or any container runtime socket;
- host credentials, cloud credentials, CI secrets, or unrestricted host paths.

The source files in `/workspace` are writable, while the container root filesystem is read-only. Use a dedicated unprivileged UID/GID and ensure the task worktree permissions allow that identity to write. The Agent should not need direct access to the host Git metadata: AgentSteward performs snapshotting, branch/ref operations and candidate creation; the trusted verification Runner performs tests against immutable commit/worktree copies.

## Network policy

Create the named external network and apply host/orchestrator egress policy so the Agent can reach only:

1. the AgentSteward API / control webhook;
2. an approved model gateway or tool gateway;
3. explicitly approved internal services needed by the task.

A normal Docker bridge network alone is not an egress allowlist. Enforce policy using your container platform's NetworkPolicy, firewall, egress gateway or equivalent. Do not attach the Agent to host networking.

## Example

```bash
export AGENT_IMAGE=registry.internal/agents/coder:approved
export TASK_WORKTREE_PATH=/srv/agentsteward/.agentsteward-worktrees/project-key/task_xxx
export AGENTSTEWARD_URL=http://agentsteward.internal:4174
export AGENT_OBSERVABILITY_TOKEN='...'
export AGENTSTEWARD_PROJECT_ID=prj_xxx
export AGENTSTEWARD_TASK_ID=task_xxx
export AGENTSTEWARD_AGENT_ID=coder-01
export AGENTSTEWARD_AGENT_NETWORK=agentsteward-agent-control

docker network create agentsteward-agent-control
docker compose -f compose.yaml run --rm agent-worker
```

Before running, provision the worktree through the AgentSteward task API and verify the path maps to that task's `worktreePath`. Never accept a worktree path from an untrusted Agent request. The runtime image must contain only the tools required by the Agent; do not bake credentials into the image. The Runner is a separate trust domain and must not share writable mounts with the Agent.

## Why this is mandatory

The SDK's pre-write guard and per-file lease are policy controls that cooperative Agent tools must call. A hostile or compromised process can bypass a library hook if it has an alternate write path. The mount boundary is what prevents the Agent process from reaching the primary checkout or other host files. AgentSteward's primary-workspace watcher is a second line of detection, not a substitute for filesystem/container isolation.
