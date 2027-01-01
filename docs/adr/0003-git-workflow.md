# ADR 0003: Git workflow

- Status: Accepted
- Scope: Branches, local commit guards, pull request titles, and merge policy

## Context

Contributors and Agents share one repository and one GitHub account. Without
consistent local feedback, commit messages drift, formatting failures reach
review, and partially staged work can be damaged by broad formatters. Pull
request titles also become permanent history when a pull request is squashed,
so they need the same validation as commit subjects without trusting code or
text supplied by the pull request or granting pull request code repository
write credentials.

The repository uses GitHub Flow with `main` as its only long-lived branch. Work
is expected to stay small and merge into a linear history. Local signing
preferences belong to each contributor and must remain intact.

## Decision

1. **Use short-lived topic branches.** Branch names use lowercase ASCII
   kebab-case in the form `<type>/[issue-number-]<short-description>`, where
   common types include `feat`, `fix`, `docs`, `refactor`, `test`, `chore`,
   `ci`, `build`, and `perf`. Include the Issue number when one exists. Keep
   the branch scoped to one reviewable change and delete it after merge.
2. **Use Conventional Commits with a Chinese-friendly subject policy.**
   Commitlint extends `@commitlint/config-conventional` and enforces a
   lowercase English type, an optional lowercase scope, a non-empty subject,
   and a header of at most 100 characters. Chinese prose, mixed Chinese and
   English terminology, and generated English text are accepted; the subject
   case rule is disabled so automated English messages are not rejected.
   Breaking changes use `!` before the colon, a `BREAKING CHANGE:` footer, or
   both. Body and footer line lengths are not restricted, and Issue references
   and emoji remain optional.
3. **Run staged-only checks with Husky and lint-staged.** The package
   `prepare` script installs Husky during dependency installation. The
   `pre-commit` hook invokes lint-staged, which runs Prettier on supported
   staged files and runs markdownlint-cli2 with automatic fixes on staged
   Markdown. lint-staged backs up and restores unstaged changes around these
   tasks, so independent unstaged edits and unrelated files are preserved.
   Formatting a hunk that overlaps an unstaged change can prevent the restore
   patch from applying; lint-staged then rolls back the commit attempt instead
   of silently losing work. Contributors should restage or separate an
   overlapping hunk before retrying.
4. **Validate commit messages in the `commit-msg` hook.** Husky runs Commitlint
   against the actual message file before Git creates the commit. Missing
   types, uppercase types or scopes, and headers over 100 characters fail with
   actionable diagnostics. There is no `pre-push` hook. Hooks never change
   Git signing configuration and never pass `--no-gpg-sign` or `--no-verify`,
   so an existing local signing habit remains in effect.
5. **Validate pull request titles independently and read-only.** The
   `PR Title` workflow runs on `pull_request` for `opened`, `synchronize`, and
   `edited`. It checks out the pull request merge commit so workflow and checker
   changes can run on their own integration pull request before merge. The
   title is untrusted input: the workflow passes it through `PR_TITLE`, the
   Node checker rejects control-line injection and sends the title to
   Commitlint as stdin without shell interpolation. Because pull request code
   executes, the workflow has only `contents: read`, uses no repository secrets,
   cancels superseded runs, disables persisted checkout credentials, installs
   locked dependencies with lifecycle scripts disabled, and pins every Action
   to a full commit SHA with a readable version comment.
6. **Use Squash Merge only when integrating pull requests into `main`.** The
   validated pull request title becomes the single main-branch commit title, so
   it must satisfy the same Conventional Commit rules. A topic branch may
   contain temporary merge commits created to integrate concurrent or shared
   work before handoff; do not rewrite that branch history merely to remove
   them. Squash Merge collapses those commits and keeps one traceable change
   per pull request on `main`. The tradeoff is that intermediate commits, their
   individual authorship, and local branch granularity disappear from `main`;
   reviewers must inspect the branch commits and the pull request body for that
   context. The pull request body should summarize the change, verification
   evidence, and any migration impact that should survive the squash.

## Alternatives

- **Use merge commits or rebase merges to integrate pull requests.** They
  preserve more individual commits on `main`, but create non-linear history or
  rewritten shared commits and make each pull request less predictable to
  revert. Squash Merge gives the maintainer workflow one clear record per
  change while still allowing temporary merge commits on topic branches before
  the pull request is merged.
- **Rely only on CI for commit quality.** CI cannot protect a local commit
  before it is created, and a broad formatter run locally could modify
  unstaged work. Husky, lint-staged, and Commitlint provide fast feedback
  while leaving the same rules visible in the repository.
- **Replace Commitlint with a custom regular expression.** A bespoke parser
  would drift from Conventional Commits parsing, including footers and
  breaking-change markers. Extending the maintained conventional config keeps
  the grammar and diagnostics consistent across local hooks and pull request
  checks.
- **Run only a workflow definition from the default branch and check out the
  base revision.** This avoids executing pull request files, but the title
  check cannot be exercised on its own integration pull request before merge
  and tests only the base checker. Under `pull_request`, read-only permissions,
  no secrets, unpersisted credentials, disabled dependency lifecycle scripts,
  and data-only title handling bound execution of pull request code.
- **Add a pre-push hook or enforce signing in hooks.** Pre-push validation is
  slower and duplicates CI, while changing signing behavior would override a
  contributor's local security policy. Commit-time validation and CI are
  sufficient without either side effect.

## Consequences

- Contributors receive fast feedback before a commit is created, and a failed
  staged check leaves the index, unstaged work, and unrelated files intact.
- `pnpm install --frozen-lockfile` installs the hook entry point through
  Husky, while CI runs `pnpm git:rehearse` to prove real commits in isolated
  temporary clones.
- Generated commit messages and Agents must produce a lowercase English type
  and optional scope, but may describe the change primarily in Chinese or in
  automatically generated English prose.
- Pull request titles must be reviewed as commit history because Squash Merge
  uses them verbatim. Rewording a title does not rewrite already-pushed
  branch commits, so the title check remains the final gate for `main`.
- Temporary integration merge commits may exist on a topic branch before
  Squash Merge, and they are not rewritten to satisfy `main` linear history.
  The validated pull request title becomes the single main-branch commit title;
  reviewers use the branch commits and PR body only for pre-merge context.
- The title workflow runs against the pull request merge commit on
  `pull_request`, so workflow and checker changes can be validated on an
  integration pull request before merge. This executes untrusted pull request
  code with a read-only token; omitting secrets, disabling persisted checkout
  credentials, and disabling dependency lifecycle scripts constrain that
  execution.
- Contributors can still bypass local hooks with Git's explicit bypass
  options, so required GitHub checks and protected-branch policy remain the
  authoritative enforcement layer.

## Reproduction

Run the isolated real-Git rehearsal suite after installing dependencies:

```sh
pnpm git:rehearse
```

The suite clones the candidate into temporary directories, installs the Husky
hook wiring, and runs successful, invalid-message, and partially staged
commits. It also verifies unrelated files, staged-content rollback, the
read-only title workflow contract, and the removal of pre-push hooks.

To inspect a single title locally, use the same environment boundary as the
workflow:

```sh
PR_TITLE='feat(ci): validate pull request titles' pnpm pr-title:check
PR_TITLE='missing type' pnpm pr-title:check
```

The first command exits zero. The second exits non-zero with the Commitlint
diagnostic and never evaluates the title as shell code.
