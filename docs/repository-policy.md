# Repository merge policy

This guide records the authorized merge settings and active branch protection
for `main`, confirmed by a live read-only GitHub inspection on 2027-01-01 UTC.
Settings changes still require separate special authorization and a fresh
readback before this record is updated again.

## Merge settings

The active repository settings allow only Squash Merge:

- `allow_squash_merge: true`, `allow_merge_commit: false`, and
  `allow_rebase_merge: false`.
- The squash commit title uses the pull request title:
  `squash_merge_commit_title: "PR_TITLE"`.
- The source branch is deleted after merge: `delete_branch_on_merge: true`.
- Auto-merge is disabled: `allow_auto_merge: false`.
- No user, team, role, or GitHub App has a protection bypass.
  `enforce_admins: true` applies the rule to administrators and custom roles.

## Branch protection

The active classic branch-protection rule targets `main` and applies to one
branch. It requires pull requests, passing status checks, and resolved
conversations. `required_approving_review_count` is `0`,
`required_conversation_resolution` is `true`, and `required_linear_history` is
`true`. Force pushes and branch deletion are both disabled. Code-owner review,
approval of the most recent push, commit signatures, a merge queue, and bypass
actors are not enabled.

The exact seven required status checks are:

- `PR title`
- `Quality checks (Ubuntu)`
- `Reference paths (ubuntu-latest)`
- `Reference paths (windows-latest)`
- `Reference paths (macos-latest)`
- `Changeset Check`
- `Contracts`

The machine-readable `.github/required-checks.json` manifest records repository
intent for the same seven live checks. `pnpm workflows:rehearse` parses the
manifest and workflow YAML and rejects missing mappings, unsafe pull request
triggers, conditional required execution, base-ref overrides, permissions
beyond `contents: read`, secrets, and unpinned Actions. The `Contracts` job
produced successful `pull_request` evidence on PR #21 at head
`e8ba6d856771a4d54f8ee6c1c80119762c16e3e9` in workflow run `53131400488`
(job `164528517298`). PR #21 merged into `main` as
`23a0a5c45610e582ceeb5873a948c34dc9ee65f7`. The separately authorized
settings update was applied with `main` at
`34c4155e46ae58000b1febdd07af68e3782c5b48` and read back on 2027-01-01 UTC.
The live API readback, not the manifest, remains authoritative for
enforcement.

The repository workflow-permission settings confirmed by the same readback use
a read-only default with `can_approve_pull_request_reviews` enabled. The latter
allows the job-scoped `GITHUB_TOKEN` in the version-PR workflow to create or
update its single pull request; no workflow approves, merges, or releases
automatically.

## Branch-protection payload

This payload matches the active classic protection's required checks and
policy fields:

```json
{
  "required_status_checks": {
    "strict": false,
    "contexts": [
      "PR title",
      "Quality checks (Ubuntu)",
      "Reference paths (ubuntu-latest)",
      "Reference paths (windows-latest)",
      "Reference paths (macos-latest)",
      "Changeset Check",
      "Contracts"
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

The matching repository merge-settings payload is:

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

## Read-only verification

Use read-only API calls for settings that require authentication:

```sh
gh api repos/x3nony4/orch4matt
gh api repos/x3nony4/orch4matt/actions/permissions/workflow
gh api repos/x3nony4/orch4matt/branches/main/protection
```

Confirm the repository returns the six merge values, workflow permissions
return `"default_workflow_permissions":"read"` with
`"can_approve_pull_request_reviews":true`, and branch protection returns the
same seven required contexts and boolean values. Also confirm no bypass actor,
auto-merge, or ruleset overrides the classic rule. Validate the checked-in
intent locally with `pnpm workflows:rehearse`; that command does not call
GitHub or apply branch-protection changes.

After any separately authorized settings change, read those endpoints again
before updating this page. To validate a workflow change without merging, use a
draft pull request or the merge box to inspect failing checks and unresolved
conversations. Never merge or alter protected settings merely to prove
enforcement.
