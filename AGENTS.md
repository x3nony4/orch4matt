# Agent instructions

This file is the single authoritative entry point for agents working in this
repository. Read it first, then open only the guides relevant to the task.
Host-specific adapters, when needed, must point here instead of copying these
rules.

## Start every task

1. State the goal and acceptance criteria from the request and related Issue.
2. Run `git status --short --branch` and confirm the branch and worktree.
   Preserve existing user changes; never reset, stash, overwrite, or revert them
   without special authorization.
3. Read [domain guidance](docs/agents/domain.md). Open `GLOSSARY.md` and
   relevant ADRs in `docs/adr/` when they exist. If optional domain or
   evaluation documents are absent, continue without creating placeholders.
4. Read [task workflow](docs/agents/task-workflow.md), identify the authorized
   scope and approval level, and check for conflicting work or decisions.
5. Before implementing a ticket, confirm it is open, unblocked, and unassigned
   or already assigned to you. Claim an eligible ticket through GitHub
   Assignee and verify the assignment before implementation. If another
   assignee owns it, do not start; coordinate a handoff. See the
   [issue tracker](docs/agents/issue-tracker.md#claim-before-implementation).
6. For parallel work, use an isolated branch or worktree, assign one writer per
   file, and identify the integration owner.
7. Choose observable checks or a walkthrough before editing. Use the
   [completion standard](docs/agents/completion.md) to define done.

Do not infer permission for consequential actions. A request to implement or
finish a ticket does not by itself authorize pushing, merging, or releasing.

## Guides

Use these guides on demand:

- [Development](docs/agents/development.md): Skill-first boundaries, product
  versus toolchain concerns, and focused edits.
- [Git workflow](docs/agents/git-workflow.md): branch isolation, user changes,
  commits, and integration safety.
- [Worktree lifecycle](docs/worktree-lifecycle.md): fixed managed topology,
  Integration Writer Lease, merge and remove safety, and recovery.
- [Verification](docs/agents/verification.md): test-first checks, observable
  seams, walkthroughs, and check reporting.
- [Release and changesets](docs/agents/release.md): user impact, changeset
  decisions, and release authority.
- [Dependency maintenance](docs/dependency-maintenance.md): Dependabot updates,
  toolchain review and rollback, and Action pinning.
- [Task workflow](docs/agents/task-workflow.md): task start, authorization
  boundaries, parallel coordination, and cross-session records.
- [Completion](docs/agents/completion.md): completion criteria, report states,
  limitations, and a worked example.
- [Skill-first architecture ADR](docs/adr/0001-skill-first-architecture.md):
  independent design, external Matt Pocock Skills, distributable content, and
  toolchain boundaries.
- [Markdown quality strategy ADR](docs/adr/0002-markdown-quality-strategy.md):
  unified local and CI checks, rule layering, and platform validation.
- [Layered verification and workflow contracts ADR](docs/adr/0005-layered-verification-and-workflow-contracts.md):
  `check`, `rehearse`, and `verify` boundaries, required-check intent, and
  workflow guarantees.

The existing Matt Skills guidance remains authoritative for its subject:

- [Domain docs](docs/agents/domain.md)
- [Issue tracker](docs/agents/issue-tracker.md)
- [Triage labels](docs/agents/triage-labels.md)

## Authorization levels

| Level                 | Use                                                                                                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Daily operation       | Read, inspect, run read-only local checks, and make routine in-scope edits without asking again once a task is authorized.                                           |
| Task authorization    | Explicit authority in the current request or Issue for side effects such as dependency or lockfile changes, commits, pushes, and Issue or PR writes.                 |
| Special authorization | Separate, explicit approval for merges, releases, history rewrites, destructive deletion, repository settings, credentials or permissions, or bypassing protections. |

The scenario matrix and edge cases are in
[task workflow](docs/agents/task-workflow.md#authorization-boundaries).

## Non-negotiable working rules

- Keep changes within the authorized task. Do not add unrelated refactors,
  dependency upgrades, placeholders, or bulk formatting.
- Do not implement a closed, blocked, unassigned, or another worker's ticket.
  Claim the ticket and verify the GitHub assignment before changing files.
- Follow the [Skill-first ADR](docs/adr/0001-skill-first-architecture.md). Do not
  vendor Matt Pocock Skills or duplicate canonical instructions across hosts.
- Preserve user work and unrelated dirty files. Stop and ask if existing changes
  make the task impossible to complete safely.
- Verify behavior, links, and process contracts before reporting completion.
  Never label an unexecuted check as passed.
- Record durable context in the named Issue, PR, commit, ADR, or changelog
  instead of relying on chat history.
- Report results using the four states in
  [completion](docs/agents/completion.md#report-states): Pass, Fail, Not run,
  and Not applicable. Disclose limitations and unfinished work.
