# Task workflow

This guide defines how an agent starts, bounds, coordinates, and hands off
work. Read it with [completion](completion.md) before editing.

## Start checklist

Before changing files:

1. Restate the goal and acceptance criteria from the user request and related
   Issue. Identify ambiguity, blockers, and explicit non-goals.
2. Confirm the current branch, worktree, and `git status --short --branch`.
   Record user changes that must be preserved.
3. Read [domain guidance](domain.md), plus `GLOSSARY.md` and relevant ADRs when
   present. Absent optional documents do not block work; do not create empty
   conventions or placeholder ADRs.
4. Inspect related Issues, PRs, commits, and existing documentation for prior
   decisions and concurrent ownership.
5. Classify the work under [authorization boundaries](#authorization-boundaries).
   If a needed side effect is not authorized, stop before it.
6. Choose the observable behavior, documents, links, or walkthroughs that will
   prove completion. For parallel work, establish isolation and ownership.

Do not incidentally reformat, refactor, upgrade, delete, or rename unrelated
files. If an in-scope change requires one of those actions, explain why and
obtain the required authorization first.

## Authorization boundaries

- **Daily operation** is routine, reversible work inside an already authorized
  task: reading, searching, inspecting Git state, running read-only local
  checks, editing relevant files, and creating the task branch or worktree.
  These actions do not need a separate request each time.
- **Task authorization** is explicit scope for a side effect beyond routine
  editing. Examples include dependency or lockfile changes, commits, pushes,
  and Issue or PR writes. The current request or Issue must authorize the
  action; otherwise ask first.
- **Special authorization** is a separate, explicit approval for a high-impact
  action, even when the implementation task is otherwise approved. Examples
  include merging, official releases, rewriting shared history, destructive
  deletion, changing repository settings, credentials, or permissions, and
  bypassing required protections.

Scenario checks:

| Scenario | Minimum level | Boundary |
| --- | --- | --- |
| Run local verification | Daily operation | Read-only checks may run inside the task. Report exact outcomes and do not hide failures. |
| Push a task branch | Task authorization | "Implement" does not authorize a remote write. Push only when requested or clearly included in the assigned workflow. |
| Merge a branch or PR | Special authorization | Integration changes shared history or protected branches. A general request to implement, or even commit, does not authorize merge. |
| Publish an official release | Special authorization | Creating tags, triggering release workflows, publishing packages, or merging a version PR requires an explicit release instruction. |

Other common decisions use the same boundaries:

- Editing an in-scope file or creating a task branch/worktree is a daily
  operation after the task is authorized.
- Committing, pushing, writing to an Issue or PR, or changing dependencies and
  lockfiles needs task authorization.
- Force-pushing, resetting shared history, deleting unmerged work, changing
  credentials or access, modifying repository settings, or bypassing checks
  needs special authorization.

When instructions conflict, stop at the side effect and ask for clarification.

## Parallel work

- **Isolation:** give each independent writer its own branch and worktree.
  Never let parallel agents edit one checkout at the same time.
- **Unique writer:** assign exactly one agent or maintainer as writer for each
  file at a time. Record ownership before work starts.
- **Shared files:** package manifests, lockfiles, `AGENTS.md`, ADR indexes,
  generated outputs, and remote settings need one coordinator or a sequenced
  handoff. Only the current writer may edit them; later writers start from the
  updated result.
- **Final verification:** each writer verifies its own slice. The integration
  owner combines branches, resolves conflicts, preserves unrelated changes,
  and reruns the applicable unified checks on the combined result before
  reporting completion.

If another task touches an owned shared file, wait for that write to finish or
coordinate a single combined change instead of editing in parallel.

## Cross-session records

Use durable repository records so a new session does not depend on chat memory:

| Record | Purpose | Update when |
| --- | --- | --- |
| Issue | Requirements, acceptance criteria, decisions, dependencies, and follow-ups | Scope or acceptance changes |
| PR | Motivation, diff discussion, verification evidence, and known limitations | Work is ready for review |
| Git | Atomic history, authorship, ancestry, and reversibility | A coherent change is committed |
| ADR | Durable architecture choices, alternatives, and consequences | A significant decision is accepted |
| Changelog | User-visible impact and migration guidance | A user-visible change is prepared for release |

Read the relevant records before acting. Put new decisions in the record that
owns them rather than copying them across several documents.
