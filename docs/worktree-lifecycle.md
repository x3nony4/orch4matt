# Worktree lifecycle

Contributors and Agents use one lifecycle entry point for parallel work:

```sh
pnpm worktree -- create|merge|remove|status|lease break
```

The design rationale and boundaries are recorded in
[ADR 0006](adr/0006-integration-worktree-lifecycle.md). This guide documents
the executable interface.

## Topology

- Repository-managed worktrees live under
  `<main-worktree>/.cache/worktrees/`, which is ignored by Git.
- The **Integration Checkout** has the fixed name `integration` and uses the
  local branch `integration`.
- A topic worktree uses a short kebab-case name or an Issue-prefixed name such
  as `18-lifecycle`. Its branch is `feat/<topic-name>`.
- `status` inventories every registered worktree. Entries outside the managed
  root are marked `outside-root`; lifecycle mutations never move, delete, or
  take a lease against them.

## Commands

Bootstrap the fixed Integration Checkout from the primary checkout:

```sh
pnpm worktree -- create integration [--base <ref>]
```

Create a topic worktree from the Integration Checkout's current HEAD:

```sh
pnpm worktree -- create <slug> [--issue <number>] [--base <ref>]
```

`--issue 18` with slug `lifecycle` creates `18-lifecycle` on
`feat/18-lifecycle`. `--base` uses an explicit local commit reference instead
of the Integration Checkout HEAD. Create never fetches, rebases, overwrites an
existing path or branch, or creates a symbolic link as the managed root.

Inspect local state without contacting GitHub:

```sh
pnpm worktree -- status [--json]
```

The stable JSON output contains `schemaVersion`, `managedRoot`,
`integrationPath`, `leaseOwner`, `github`, and a path-sorted `worktrees`
array. Each entry contains `path`, `branch`, `head`, `dirty`, `location`,
`role`, `aheadOfIntegration`, `behindIntegration`, `leaseOwner`, and `github`.
`status` is read-only and works offline unless `--github` is passed.
For machine parsing, invoke pnpm with `--silent` so the package manager does
not add its own script banner to standard output:

```sh
pnpm --silent worktree -- status --json
```

Merge a topic branch or commit into the Integration Checkout:

```sh
pnpm worktree -- merge <branch-or-commit> --expected-head <sha> [--owner <id>]
```

Remove a managed topic worktree or the Integration Checkout:

```sh
pnpm worktree -- remove <path-or-slug> --expected-head <sha> [--delete-branch] [--owner <id>]
```

Remove requires the target to be registered under the managed root, clean with
no untracked files, and at exactly the expected HEAD. It invokes
`git worktree remove` without force. After Git removes the worktree, only an
exact residual `node_modules` directory may be cleaned; any other residual
content fails and remains in place. `--delete-branch` is separate and invokes
only the safe `git branch -d` deletion.

## Integration Writer Lease

`merge` and `remove` acquire an **Integration Writer Lease** before re-reading
the Integration Checkout HEAD and cleanliness. The lease key is derived from
the canonical Integration Checkout path and stored in shared Git metadata, so
all worktrees of the repository observe the same holder.

The lease is a single-operation lock. It does not expire, renew, queue, or get
taken over automatically. A normal operation releases its own lease. A merge
conflict leaves the conflict in the Integration Checkout, exits non-zero, and
releases the lease; the dirty checkout then blocks later mutations without
discarding the conflict.

When a process terminates before releasing its lease, inspect the dirty state
and holder before recovering:

```sh
pnpm worktree -- status --json
pnpm worktree -- lease break <integration-path|integration> --owner <holder>
```

`lease break` requires the exact current holder and an Integration Checkout
inside the managed root. If a stopped merge left Git state behind, inspect or
resolve it with normal Git commands before retrying the mutation. Do not edit
lease metadata manually.

## Explicit GitHub status

GitHub data is opt-in:

```sh
pnpm --silent worktree -- status --json --github
```

This mode calls `gh` for the repository and for Issue-numbered topic
worktrees. GitHub remains authoritative for Issue state and assignees. Missing
authentication, unavailable network access, or an invalid `gh` response makes
the command fail instead of returning partial GitHub data.

## Verification

The real-Git rehearsal uses temporary repositories and child processes to
exercise topology, creation conflicts, concurrency, conflict retention,
abandoned leases, conservative removal, and explicit GitHub failure:

```sh
pnpm worktree:rehearse
```

Run the normal repository checks after changes to the lifecycle tool.
This is internal contributor tooling with no user-visible Skill impact, so a
changeset is not required; pull requests should record the reason with
`skip-changeset: internal contributor worktree tooling`.
