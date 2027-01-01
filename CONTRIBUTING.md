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

Parallel worktrees use the single `pnpm worktree -- ...` lifecycle entry
point. See [Worktree lifecycle](docs/worktree-lifecycle.md) for the fixed
managed topology, Integration Writer Lease, conflict recovery, and conservative
removal rules.

## Commits and local hooks

Use [Conventional Commits](https://www.conventionalcommits.org/) for every
commit. The header is `type(scope)!: description`, with these rules:

- `type` is a lowercase English type such as `feat`, `fix`, `docs`,
  `refactor`, `test`, `chore`, `ci`, `build`, or `perf`.
- `scope` is optional and lowercase when present.
- The complete header is at most 100 characters. The subject may use Chinese,
  mixed Chinese and English, or generated English text.
- Mark a breaking change with `!` before the colon, a `BREAKING CHANGE:`
  footer, or both. Commit bodies and Issue footers are optional.

Examples:

```text
feat(cli): 支持中文提交说明
chore(deps): Bump pnpm from 12.30.0 to 12.31.0
refactor(api)!: 移除旧入口
```

Husky installs the local guards through the package `prepare` script. The
`pre-commit` hook runs `lint-staged`, which formats supported staged files with
Prettier and checks or fixes staged Markdown with markdownlint-cli2. Unstaged
edits and unrelated files stay outside the commit, including when only part of
a file is staged. If formatting changes lines that overlap an unstaged hunk,
the restore cannot apply; lint-staged rolls back the attempt so work is not
lost. Separate or restage the overlapping hunk and retry.

The `commit-msg` hook runs Commitlint and rejects a missing type, uppercase
type or scope, or a header over 100 characters. There is no `pre-push` hook.
The hooks do not alter Git signing settings; keep your local signing habit
and do not bypass the guards with `--no-verify` or signing overrides.

Run the isolated real-Git rehearsals after installing dependencies:

```sh
pnpm git:rehearse
```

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
[development environment](README.en.md#development-environment). Run
`pnpm check` while iterating for the fast, offline, read-only Prettier,
markdownlint, and local reference gate. That is the exact `Quality` CI job.

Run `pnpm rehearse` to aggregate the Git, version, release, and workflow
contract rehearsals that form the `Contracts` CI job. The existing focused
commands remain available:

```sh
pnpm git:rehearse
pnpm version:rehearse
pnpm version:verify
pnpm release:rehearse
pnpm workflows:rehearse
```

Run `pnpm verify` before handoff for the complete local set: `check`,
`rehearse`, and `references:test`. The `Reference paths` matrix runs
`pnpm references:test` on Ubuntu, Windows, and macOS; the jobs do not repeat
each other's suites. Use `pnpm format`, `pnpm lint:fix`, or `pnpm fix` to apply
document fixes, and `pnpm format:check`, `pnpm lint`, or `pnpm references:local`
for individual document checks. See the
[verification guide](docs/verification.md) for layer responsibilities,
workflow contract guarantees, failure reproduction, cross-platform coverage,
and the separate weekly/manual external-link report. The
[quality strategy](docs/adr/0002-markdown-quality-strategy.md) and
[layered verification ADR](docs/adr/0005-layered-verification-and-workflow-contracts.md)
record the boundaries and tradeoffs.

## Pull requests

Complete every applicable section of the pull request template. Describe what
motivated the change, what changed, and how it was verified. Link related work
to an Issue, or explain why the lightweight-edit exception applies.

### Changeset Check

The mandatory read-only `Changeset Check` evaluates the pull request tree against
its merge-base. A user-visible pull request must add or modify a valid
`.changeset/*.md` record. Internal maintenance with no user-visible effect must
include a standalone line in the pull request body with a concrete reason:

```text
skip-changeset: <reason>
```

A marker with an empty reason fails. Changesets inherited from the merge-base
do not satisfy the pull request, and automated `github-actions[bot]` version
pull requests from `changeset-release/` branches are exempt. See the
[release guide](docs/agents/release.md#pull-request-check) for the full contract.

### PR titles and validation

The PR title must follow the same Conventional Commit rules as a commit
header, because Squash Merge uses it verbatim on `main`. The read-only
`PR Title` workflow runs on `pull_request` for `opened`, `synchronize`, and
`edited`. It checks out the pull request merge commit so workflow and checker
changes run before merge, contains only `contents: read`, uses no repository
secrets, disables persisted checkout credentials, installs locked dependencies
with lifecycle scripts disabled, and passes the untrusted title through
`PR_TITLE` to `pnpm pr-title:check` rather than interpolating it into a shell
command. Actions are pinned to full commit SHAs.

Check a title locally with:

```sh
PR_TITLE='feat(ci): validate pull request titles' pnpm pr-title:check
PR_TITLE='missing type' pnpm pr-title:check
```

The first command passes and the second reports the missing type. Do not put
secrets or sensitive details in a PR title or body.

### Squash Merge

Only Squash Merge is accepted when a pull request enters `main`. A short-lived
branch may contain reviewable commits and temporary merge commits created to
integrate concurrent work; `main` still receives one commit per pull request.
Do not rewrite the topic branch merely to remove those temporary merge commits.
The validated PR title becomes the main-branch commit title, so the reviewed PR
title and description carry the permanent context while intermediate commits and
their individual authorship are collapsed.

The active merge settings, classic `main` protection, current payload, and
read-only verification procedure are recorded in the
[repository merge policy](docs/repository-policy.md).

### Reproduce the local guards

Use a disposable clone so experiments cannot affect your working checkout:

```sh
git clone . ../orch4matt-git-repro
cd ../orch4matt-git-repro
pnpm install --frozen-lockfile
git switch -c docs/8-git-guard-repro
printf '# Guide\n\nOriginal.\n' > guide.md
git add guide.md
printf '\nUnstaged change.\n' >> guide.md
git commit -m "docs: 验证暂存钩子"
git status --short
```

The commit succeeds, and `git status --short` still shows `guide.md` with an
unstaged change. Repeat with a malformed message such as
`git commit --allow-empty -m "missing type"` and confirm that Commitlint
blocks it. Inspect `.husky/pre-commit`, `.husky/commit-msg`, and
`commitlint.config.mjs` for the exact local configuration. The automated
reproduction is `pnpm git:rehearse`.

Only check a verification box after performing the corresponding work and
recording its result. Leave it unchecked and explain why when a check was not
run or does not apply. Do not mark an unperformed check as passed.

Report security vulnerabilities through the private channel in
[SECURITY.md](SECURITY.md), never in a public Issue or pull request.

The full rationale and tradeoffs are recorded in
[ADR 0003: Git workflow](docs/adr/0003-git-workflow.md).
