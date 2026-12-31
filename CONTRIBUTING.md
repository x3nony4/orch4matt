# Contributing to orch4matt

Contributions are welcome through GitHub Issues and pull requests. Keep each
change focused, and include enough context for a reviewer to verify it without
reconstructing your intent.

## GitHub Flow

`main` is the only long-lived branch. Make each change on a short-lived branch
and merge it back through a pull request:

1. Choose the Issue that tracks the work, opening one if needed. Before
   implementing it, confirm that it is open, unblocked, and unassigned or
   already assigned to you.
2. Claim the Issue by assigning it to yourself through GitHub Assignee, then
   reread it to confirm the assignment. If you cannot self-assign, ask a
   maintainer to assign it before you start. Do not start or replace another
   assignee; coordinate a handoff first.
3. Start from an up-to-date `main`.
4. Create a short-lived branch for the change.
5. Keep commits and edits scoped to the task.
6. Open a pull request against `main` and complete the
   [pull request template](.github/pull_request_template.md).
7. Address review feedback and applicable checks. A maintainer merges accepted
   pull requests.

The lightweight edits listed under [Issues and feedback](#issues-and-feedback)
do not require an Issue, so they have no ticket to claim. Every work item
tracked by an Issue requires the assignment before implementation.

### Branch names

Use lowercase ASCII kebab-case in the form
`<type>/[issue-number-]<short-description>`. Include the Issue number when one
exists. Common types are `feat`, `fix`, `docs`, `refactor`, `test`, `chore`,
`ci`, `build`, and `perf`.

Examples:

- `docs/4-contribution-workflow`
- `fix/123-timeout`
- `chore/refresh-links`

## Dependency maintenance

Dependabot update policy, Node.js and pnpm review steps, Action pinning,
activation checks, and rollback guidance are documented in
[Dependency maintenance](docs/dependency-maintenance.md).

## Issues and feedback

The issue chooser offers **Bug report**, **Feature request**, and **Skill
behavior improvement** forms, along with a blank issue option. Form submissions
start with the `needs-triage` label. Maintainers continue to use the five
triage labels: `needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, and `wontfix`.

External pull requests are code-review contributions, not requests for issue
triage. They do not enter the issue triage queue, even when a reviewer asks for
changes or additional context.

New features, Skill behavior changes, important bug fixes, architecture
changes, breaking changes, and large refactors should be associated with a
GitHub Issue. Link it from the pull request with `Closes #123` when the change
resolves the Issue or `Refs #123` while work continues.

Lightweight edits do not require a new Issue. Spelling corrections, typo fixes,
small documentation corrections, and routine maintenance can go directly to a
pull request; briefly explain the scope and motivation in the PR.

## Quality checks

Install dependencies as described in the
[development environment](README.en.md#development-environment), then run
`pnpm check` before committing. This read-only command reproduces the Prettier
formatting, markdownlint, and offline local reference checks run by GitHub
Actions. Use `pnpm format`, `pnpm lint:fix`, or `pnpm fix` to apply fixes; use
`pnpm format:check`, `pnpm lint`, or `pnpm references:local` to run individual
checks. Use `pnpm references:test` for the path-sensitive contract suite. See
the [verification guide](docs/verification.md) for failure reproduction,
cross-platform coverage, and the separate weekly/manual external-link report,
and the [quality strategy](docs/adr/0002-markdown-quality-strategy.md) for the
check boundaries.

## Pull requests

Complete every applicable section of the pull request template. Describe what
motivated the change, what changed, and how it was verified. Link related work
to an Issue, or explain why the lightweight-edit exception applies.

Only check a verification box after performing the corresponding work and
recording its result. Leave it unchecked and explain why when a check was not
run or does not apply. Do not mark an unperformed check as passed.

Report security vulnerabilities through the private channel in
[SECURITY.md](SECURITY.md), never in a public Issue or pull request.
