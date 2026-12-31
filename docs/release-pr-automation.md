# Release PR automation

This guide operates the version pull request workflow in
[`.github/workflows/version-pr.yml`](../.github/workflows/version-pr.yml). It
prepares reviewable versions after changes reach `main`. It does not approve,
merge, tag, publish, or release anything. The version policy remains in
[the release guide](agents/release.md) and
[ADR 0004](adr/0004-version-and-release.md).

## Verified behavior

The repository contract and isolated rehearsal cover these behaviors:

- The workflow runs only for `push` events to `main`. It has no
  `pull_request`, `pull_request_target`, `workflow_run`, `issue_comment`, or
  repository-dispatch trigger.
- The workflow-level permissions contain only `contents: read`. The single
  version job raises permissions to `contents: write` and
  `pull-requests: write`; no other job or write scope exists.
- Checkout does not persist credentials. The setup and Changesets steps use
  these full-SHA pins:
  - `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (`v7.0.1`)
  - `pnpm/setup@731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1` (`v3.2.0`)
  - `changesets/action@8e7ff653316c02f4d48119ea3c54515d9625d65a` (`v2.2.0`)
- Dependencies install with `pnpm install --frozen-lockfile --ignore-scripts`.
  The Changesets step runs `pnpm version:prepare`, which consumes valid
  changesets once and synchronizes the root version, Chinese
  `CHANGELOG.md`, and existing versioned plugin metadata.
- `changesets/action` v2.2.0 checks for pending changesets before acting. With
  no pending changesets and no publish script, it exits without creating a
  branch or pull request. With changesets, it targets the single
  `changeset-release/main` branch and creates or updates its open pull request.
- Both the generated commit message and pull request title are
  `chore(release): 更新版本与变更日志`, which follows Conventional Commits and
  the repository title rule.
- The action receives only the job-scoped `GITHUB_TOKEN` through
  `github-token: ${{ github.token }}`. The workflow sets no custom token or
  package credential. `publish-script` is absent, and
  `create-github-releases: false` plus `push-git-tags: false` explicitly
  disable official release side effects.
- The workflow contains no approval, merge, auto-merge, administrator bypass,
  tag, npm publish, or GitHub Release command. Merge remains an explicit
  maintainer action, and official release authority remains outside this
  workflow.
- Concurrency is serialized with `cancel-in-progress: false`, preventing two
  `main` runs from racing to update `changeset-release/main`.

Run the isolated rehearsal with `pnpm version:rehearse`; use `pnpm check` for
the deterministic repository quality gate.

The existing `Changeset Check` workflow runs on `pull_request` with read-only
permissions and exempts only `github-actions[bot]` pull requests from
`changeset-release/` branches in this repository. Its job checks out the pull
request merge commit with full history, computes the merge-base from the merge
commit parents, and creates detached PR and merge-base worktrees. It installs
frozen dependencies from the PR tree with lifecycle scripts disabled
(`pnpm install --frozen-lockfile --ignore-scripts`), runs the PR checker, and
writes no files. The exemption neither commits nor creates another changeset,
so the version pull request cannot recursively trigger a new changeset or
version update.

## Permissions and repository setting

Repository readback on 2026-12-31 UTC showed:

- Default GitHub Actions workflow permissions: `read`.
- `can_approve_pull_request_reviews`: `false`.
- `allow_auto_merge`: `false`.
- `main` branch protection: not configured.

The approved merge targets, proposed branch-protection payload, and required
post-default-branch readback are recorded in the
[repository merge policy](repository-policy.md).

Keep the repository default at read-only. This task does not change
repository settings. After explicit special authorization, a maintainer must
enable **Allow GitHub Actions to create and approve pull requests** in
**Settings > Actions > General > Workflow permissions**. GitHub exposes that
setting as `can_approve_pull_request_reviews`.

Enabling the repository capability is required because `GITHUB_TOKEN`-backed
Actions cannot create or update pull requests without it. The capability is
repository-wide, but the workflow still starts from read-only defaults and
grants the version job only `contents: write` and `pull-requests: write`. The
workflow does not call any review or approval API even though GitHub names the
setting that way.

Read the setting back after the authorized change:

```sh
gh api repos/x3nony4/orch4matt/actions/permissions/workflow
```

Expected values are `"default_workflow_permissions":"read"` and
`"can_approve_pull_request_reviews":true`. Until then, activation remains
pending and the workflow cannot create or update its version pull request.

## Isolation and trust boundary

The version workflow runs only after reviewed changes have reached `main`.
Untrusted pull request code never runs in this high-permission job, and a
normal pull request receives neither this job's token nor any release
credential.

`Changeset Check` uses `pull_request`. Because GitHub evaluates a pull request
workflow definition from the pull request merge ref, the workflow itself is
also treated as untrusted execution. It has only `contents: read`, uses no
secrets or write scopes, disables persisted checkout credentials, pins every
Action to a full SHA, and disables dependency lifecycle scripts. Its job checks
out the pull request merge commit with full history, computes the merge-base
from the merge commit parents, creates detached PR and merge-base worktrees,
installs frozen dependencies from the PR tree, and runs the PR checker. This
makes workflow and checker changes observable on their own draft PR before
merge while the token remains read-only and secret-free. The active quality
workflow has the same read-only, secret-free boundary and leaves publication
credentials unavailable.

GitHub suppresses new workflow runs for events created by `GITHUB_TOKEN`. A
version pull request created or updated by `changesets/action` can therefore
appear without automatically starting `Quality` or `Changeset Check`. This is
an event-suppression limitation, not permission to bypass required checks.
Branch protection still has to pass before merge.

## Manual approval and reruns

Use these steps when GitHub requires a human action:

1. If a workflow run is awaiting approval, a maintainer opens **Actions**,
   selects the workflow and pending run, and chooses **Approve and run
   workflows**.
2. If a new or updated version pull request has no normal checks because it
   was created with `GITHUB_TOKEN`, open the pull request and choose **Close
   pull request**, then **Reopen pull request**. The maintainer-generated
   reopen event starts the normal `pull_request` checks. Approve any resulting
   run as in step 1.
3. To repeat automation against the same `main` commit, open **Actions**,
   select the `Version PR` workflow and completed run, then choose **Re-run all
   jobs**. The run targets the same `changeset-release/main` branch and
   updates the existing pull request rather than creating another.
4. Inspect the pull request. `Changeset Check` should report that an automatic
   version pull request needs no additional changeset. Do not add a manual
   exemption unless the author is not `github-actions[bot]`, the head is not
   `changeset-release/` in this repository, or the workflow configuration
   changed unexpectedly.
5. A maintainer reviews the version, Chinese changelog, and metadata. After
   required checks pass, an authorized maintainer may merge the pull request
   through the normal protected-branch process. This workflow never approves
   or merges it.

## Post-default-branch verification

GitHub only activates a new workflow from the default branch. After the
authorized integration reaches `main`, perform these live rechecks:

1. Reapply the readback in **Permissions and repository setting**. Confirm
   default permissions remain `read`, auto-merge remains disabled, and the
   PR-creation setting is either still explicitly pending or enabled after
   special authorization.
2. Confirm `Version PR` appears in **Actions** and runs for the merge commit.
   With no pending changesets, the run should succeed, log that it found no
   changesets and no publish script, and create no branch or empty pull
   request.
3. On the next legitimate merged changeset pull request, confirm a single
   open pull request from `changeset-release/main` to `main`. Its title,
   version, Chinese changelog, and existing plugin metadata must agree with
   the Changesets policy.
4. Merge a second legitimate changeset into `main` while that pull request is
   open. Confirm the workflow updates the same pull request number. Re-run the
   workflow once to confirm no duplicate pull request appears.
5. Confirm the version pull request receives no automatic approval or merge.
   Trigger its normal checks with the close/reopen procedure when necessary.
   Verify the Changesets bot exemption does not create a recursive changeset
   or commit.
6. After the version pull request is merged through normal review, confirm the
   resulting `main` push creates no follow-up version pull request, tag,
   GitHub Release, or package publication.
7. Read branch protection or repository rulesets after their separate
   authorized setup. Confirm required checks come from successful runs, bypass
   is not enabled, and auto-merge remains disabled.

## Known limitations

- The isolated rehearsal uses temporary local Git repositories and models
  pull-request lookup by head branch. It exercises the real
  `pnpm version:prepare` output for no changeset, first change, additional
  change, repeated trigger, and post-merge states, but it does not call GitHub
  APIs, run the `changesets/action` JavaScript bundle, or change repository
  settings.
- A live workflow run and pull request creation could not be verified on this
  branch because the workflow is not yet on `main` and
  `can_approve_pull_request_reviews` is still `false`. No workflow run or pull
  request was fabricated to claim coverage.
- `GITHUB_TOKEN`-created pull requests do not automatically trigger downstream
  workflows. The manual close/reopen step is the supported recovery without a
  broader personal access token.
- This workflow intentionally has no `workflow_dispatch` trigger and no
  official release path. Manual reruns use the existing run in **Actions**.
