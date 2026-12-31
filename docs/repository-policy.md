# Repository merge policy

This guide records the approved target for repository merge settings and
`main` branch protection. Applying the settings requires separate special
authorization; this page does not imply that they are already active.

## Merge settings

Use these repository settings together:

- Only Squash Merge: `allow_squash_merge: true`,
  `allow_merge_commit: false`, and `allow_rebase_merge: false`.
- Use the pull request title for the squash title:
  `squash_merge_commit_title: "PR_TITLE"`.
- Delete the source branch after merge: `delete_branch_on_merge: true`.
- Disable auto-merge: `allow_auto_merge: false`.
- Do not grant a user, team, role, or GitHub App a protection bypass. Keep
  `enforce_admins: true`; automation may run checks or update dedicated
  branches, but it must not approve, merge, or bypass protection.

## Branch protection

Protect `main` with pull requests, passing required checks, and resolved
discussions. Require `required_approving_review_count: 0`,
`required_conversation_resolution: true`, and
`required_linear_history: true`. Block force pushes with
`allow_force_pushes: false` and branch deletion with
`allow_deletions: false`. Do not require code-owner approval, approval of the
most recent push, commit signatures, or a merge queue.

At initial readback on 2026-12-31 UTC, PR #15 has successful runs for these
five check names:

- `PR title`
- `Quality checks (Ubuntu)`
- `Reference paths (ubuntu-latest)`
- `Reference paths (windows-latest)`
- `Reference paths (macos-latest)`

`Changeset Check` is not required until it has a successful `pull_request`
run on PR #15. For that infrastructure PR, the existing
`scripts/versioning/check-pr.mjs` parser accepts a non-empty line of the form
`skip-changeset: <reason>` in the PR body. Add that line only through a
separately authorized PR edit, and then add the exact check name only through
a separately authorized protection update.

## Proposed branch-protection payload

Apply this JSON with
`gh api --method PUT repos/x3nony4/orch4matt/branches/main/protection --input <file>`
only after explicit special authorization. The check names come from
successful runs on PR #15; do not substitute workflow names.

```json
{
  "required_status_checks": {
    "strict": false,
    "contexts": [
      "PR title",
      "Quality checks (Ubuntu)",
      "Reference paths (ubuntu-latest)",
      "Reference paths (windows-latest)",
      "Reference paths (macos-latest)"
    ]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "dismiss_stale_reviews": false,
    "require_code_owner_reviews": false,
    "required_approving_review_count": 0,
    "require_last_push_approval": false
  },
  "restrictions": null,
  "required_linear_history": true,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "block_creations": false,
  "required_conversation_resolution": true,
  "lock_branch": false,
  "allow_fork_syncing": false
}
```

The matching repository merge settings payload is:

```json
{
  "allow_squash_merge": true,
  "allow_merge_commit": false,
  "allow_rebase_merge": false,
  "squash_merge_commit_title": "PR_TITLE",
  "delete_branch_on_merge": true,
  "allow_auto_merge": false
}
```

## Post-default-branch rechecks

After an authorized settings change or integration merge, read back repository
metadata, branch protection, and rulesets from GitHub. Confirm every
setting above, confirm no bypass actor or auto-merge was added, and do not
mark the change active until the returned values match.

After the changeset workflow reaches the default branch, update a pull request
through `opened`, `synchronize`, `reopened`, or `edited` and confirm its
`pull_request` run appears and passes. Confirm an internal pull request with a
reasoned `skip-changeset: <reason>` body line produces a successful result.
Then re-read the exact check name before adding `Changeset Check` to required
checks. Exercise a failing check and an unresolved conversation through a
non-merging merge-box or protection-inspection check where possible; never
merge to prove enforcement.
