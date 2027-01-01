# ADR 0006: Integration worktree lifecycle and writer lease

- Status: Accepted
- Scope: Worktree topology, integration concurrency, lifecycle commands, and
  cleanup safety

## Context

Parallel workers require isolated worktrees, but the integration checkout is a
shared write target. Documentation alone did not stop two merge operations
from targeting it at nearly the same time. Git's built-in `git worktree lock`
is not sufficient because it protects a worktree from pruning and removal; it
does not prevent concurrent commands from mutating the same checkout.

Ad hoc worktree locations also make recovery expensive. A new session must
combine branches, worktree registrations, Issues, and local conventions before
it can tell what is active or safely removable. After
`git worktree remove`, ignored dependency directories such as `node_modules`
can remain and require unsafe manual cleanup.

## Decision

1. **Use one fixed topology.** Repository-created worktrees live under
   `<main-worktree>/.cache/worktrees/`. The integration checkout has the fixed
   name `integration`; topic worktrees use their Issue number or short topic
   name. `status` inventories every registered worktree and labels paths
   outside this root as `outside-root`.
2. **Expose one lifecycle command.** Use
   `pnpm worktree -- create|merge|remove|status|lease break`. `status` is
   read-only, works offline by default, and supports stable JSON output. It
   reports each worktree's path, branch, HEAD, dirty state, position relative
   to the integration branch, and active lease holder. Issue and GitHub
   assignee data appear only when explicitly requested with `--github`; GitHub
   remains authoritative for them.
3. **Require an Integration Writer Lease for integration mutations.** A lease
   is keyed by the canonical **Integration Checkout** path and stored in the
   shared Git metadata. Lease acquisition is mutually exclusive and fails fast
   when another holder exists, the checkout is dirty, or its HEAD does not
   match the caller's required `--expected-head`. The tool re-reads HEAD after
   acquiring the lease before mutating the checkout.
4. **Do not expire or steal leases automatically.** A lease belongs to one
   lifecycle operation, not to an interactive session or worker identity.
   After a crash, an operator must inspect it and explicitly run
   `lease break --owner <id>`. The normal operation releases its lease when it
   finishes.
5. **Leave merge conflicts inspectable.** A merge uses the integration branch's
   existing history rules. On conflict, it leaves the conflict in place and
   releases the lease. Subsequent mutations fail because the checkout is
   dirty, so releasing the lease does not permit concurrent writes.
6. **Create topic worktrees from the current integration baseline by default.**
   `create <slug> [--issue <n>] [--base <ref>]` creates the branch at the
   integration checkout's current HEAD unless `--base` is supplied. It does
   not fetch, rebase, or overwrite an existing path or branch, and it refuses
   collisions.
7. **Make removal conservative.** `remove` never implies `--force`. It requires
   a registered worktree under the managed root, a clean tracked state, no
   untracked files, and the expected HEAD. After Git removes the worktree, the
   tool deletes only a residual `node_modules` directory at that exact target
   path. Any other residual content makes the command fail without broad
   recursive cleanup. Deleting the local branch requires
   `--delete-branch` and uses `git branch -d`, never forced deletion.
8. **Refuse mutations outside the managed root.** `status` may report existing
   worktrees elsewhere, but `merge`, `remove`, and lease mutation do not manage
   them. Migration or cleanup requires an explicit operator action.

## Considered Options

- **Rely on coordinator memory and written ownership rules.** This was already
  the policy and still allowed two merge attempts to converge on the same
  checkout; coordination must be enforced by the command path.
- **Use `git worktree lock`.** It prevents pruning and removal but provides no
  mutual exclusion for merges or other writes.
- **Wrap arbitrary commands in a lock.** A generic wrapper can still be
  bypassed by direct Git commands and cannot enforce dirty-state, HEAD, or
  cleanup invariants. A lifecycle command owns those invariants directly.
- **Use a waiting queue or expiring lease.** Waiting hides contention and an
  automatic expiry can allow a second writer while a slow operation is still
  active. Immediate failure with explicit ownership is easier to diagnose and
  safer.
- **Allow any registered worktree to be removed with force.** This simplifies
  cleanup but can delete user files outside the agreed topology. Restricting
  destructive behavior to the managed root and known dependency residue keeps
  the common case convenient without granting broad deletion authority.

## Consequences

- Concurrent integration attempts fail before writing, and the diagnostic
  identifies the lease holder instead of leaving a race for the coordinator
  to notice.
- A crashed process can leave a stale lease. Recovery is intentionally an
  explicit, auditable `lease break` operation rather than silent stealing.
- Existing worktrees outside the managed root, including an integration
  checkout created elsewhere, must be migrated or cleaned up manually before
  the lifecycle tool can mutate them.
- Removal handles the common Node.js dependency residue but deliberately
  refuses unfamiliar ignored files. This trades one-command cleanup of every
  artifact for a smaller deletion boundary.
- Local status remains useful without network access; complete Issue and
  assignee state still requires an explicitly authorized GitHub read.
