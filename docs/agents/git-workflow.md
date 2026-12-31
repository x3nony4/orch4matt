# Git workflow

Git operations must protect user work and stay within the authorization level
defined in [task workflow](task-workflow.md#authorization-boundaries).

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

If the checkout is on the wrong branch or existing changes prevent safe work,
stop and ask before switching, stashing, or moving changes.

## Commits

- Commit only with task authorization. Stage the intended hunks or files,
  inspect `git diff --cached`, and check that no unrelated user change is
  included.
- Use Conventional Commits: lowercase English type, optional scope, and a
  concise summary. Repository commits may mix Chinese and English, but code
  identifiers and conventional prefixes remain in English.
- Keep the commit title within the repository limit (100 characters) and use
  `!` for a breaking change when applicable. A commit body is optional.
- Do not amend, squash, rebase, or reorder commits that may already be shared
  without special authorization. Never rewrite another writer's history.

## Integration

- Keep a task branch current only when the task requires it. Integrate the
  current target branch before handoff when repository instructions require
  it, then rerun affected verification.
- Resolve conflicts with the owner of the affected files. Preserve both valid
  intents and stop if an unrelated user change would be lost.
- Push and merge are separate side effects: pushing needs task authorization,
  while merging or changing protected branch state needs special
  authorization.
- After any merge, rebase, or conflict resolution, inspect the combined diff
  and rerun the unified check. The integration owner reports the combined
  result.

Without special authorization, do not force-push, run destructive resets or
cleanup commands, delete branches with unmerged work, change remote settings,
create release tags, or bypass branch protections.
