# Git workflow

Git operations must protect user work and stay within the authorization level
defined in [task workflow](task-workflow.md#authorization-boundaries).
The rationale and tradeoffs are recorded in
[ADR 0003](../adr/0003-git-workflow.md).

## Before editing

- Run `git status --short --branch` and inspect the current branch, worktree,
  and dirty files.
- Treat existing modifications as user work. Never discard, overwrite, stage,
  or commit them unless the user explicitly assigned that change.
- Use a short-lived task branch. Follow the repository's branch naming rules
  when present; otherwise use a short type prefix such as `feat/`, `fix/`,
  `docs/`, or `chore/` with an Issue number when available and a lowercase
  hyphenated description.
- Use a separate worktree for concurrent tasks so each writer has an isolated
  checkout and index.
- Use the [worktree lifecycle](../worktree-lifecycle.md) and its single
  `pnpm worktree -- ...` entry point for managed parallel worktrees and shared
  Integration Checkout mutations. Do not edit lease metadata or move
  outside-root worktrees manually.

If the checkout is on the wrong branch or existing changes prevent safe work,
stop and ask before switching, stashing, or moving changes.

## Commits

- Commit only with task authorization. Stage the intended hunks or files,
  inspect `git diff --cached`, and check that no unrelated user change is
  included.
- Use Conventional Commits: lowercase English type, optional scope, and a
  concise summary. Lowercase types include `feat`, `fix`, `docs`, `refactor`,
  `test`, `chore`, `ci`, `build`, and `perf`. Repository commits may mix
  Chinese and English, and generated English subjects are accepted, but code
  identifiers and conventional prefixes remain in English.
- Keep the commit title within 100 characters and use `!` or a
  `BREAKING CHANGE:` footer for a breaking change when applicable. A commit
  body is optional.
- Do not amend, squash, rebase, or reorder commits that may already be shared
  without special authorization. Never rewrite another writer's history.

## Local commit guards

- `pnpm install` runs Husky's `prepare` script. The `pre-commit` hook invokes
  `lint-staged`, which formats supported staged files with Prettier and runs
  markdownlint-cli2 with fixes on staged Markdown only.
- Partial staging is preserved for independent hunks: unstaged edits and
  unrelated files remain outside the commit. If a formatter conflicts with an
  overlapping unstaged hunk, lint-staged rolls back instead of discarding
  work; restage or separate the hunk and retry.
- The `commit-msg` hook runs Commitlint against the actual message. Missing
  types, uppercase types or scopes, and headers over 100 characters fail.
- Do not add a `pre-push` hook or override signing behavior. Hooks must not
  pass `--no-gpg-sign` or `--no-verify`; contributors keep their local signing
  configuration.
- Run `pnpm git:rehearse` to exercise real successful, invalid-message, and
  partially staged commits in isolated temporary clones.

## Pull request titles

- Pull request titles follow the same Conventional Commit rules because
  Squash Merge uses the title as the commit title on `main`.
- The read-only `PR Title` workflow runs on `pull_request` for `opened`,
  `synchronize`, and `edited`. It checks out the pull request merge commit so
  workflow and checker changes run before merge, contains only `contents: read`,
  uses no secrets, disables persisted checkout credentials, installs locked
  dependencies with lifecycle scripts disabled, and pins Actions to full commit
  SHAs.
- Treat the title as untrusted data. The workflow passes it through `PR_TITLE`
  to `pnpm pr-title:check` and never interpolates it into a shell command. Do
  not grant pull request-controlled code write permissions or secrets.

## Integration

- Keep a task branch current only when the task requires it. Integrate the
  current target branch before handoff when repository instructions require
  it, then rerun affected verification.
- Topic branches may contain temporary merge commits created to integrate
  concurrent or shared work before handoff. Those commits remain source-branch
  history and are collapsed when the pull request is Squash Merged. Do not
  rebase or otherwise rewrite the branch merely to remove them.
- Resolve conflicts with the owner of the affected files. Preserve both valid
  intents and stop if an unrelated user change would be lost.
- Push and merge are separate side effects: pushing needs task authorization,
  while merging or changing protected branch state needs special
  authorization.
- Use Squash Merge only when merging a pull request into `main`. The validated
  pull request title becomes the main-branch commit title. Squash Merge keeps
  one traceable change per pull request, at the cost of collapsing intermediate
  commits, temporary integration merge commits, and their individual
  authorship. Summarize important context in the PR body.
- After any merge, rebase, or conflict resolution, inspect the combined diff
  and rerun the unified check. The integration owner reports the combined
  result.

Without special authorization, do not force-push, run destructive resets or
cleanup commands, delete branches with unmerged work, change remote settings,
create release tags, or bypass branch protections.
