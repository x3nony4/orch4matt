# Manual release runbook

Official releases are created only by a maintainer running the manual release
workflow after a reviewed version pull request has been merged into `main`.
No npm publication occurs. The package is private, and the workflow never runs
`npm publish` or `pnpm publish`.

The release policy and version rules live in the
[release guide](agents/release.md) and
[ADR 0004](adr/0004-version-and-release.md). The workflow implementation is in
[release.yml](../.github/workflows/release.yml).

## Development branch and official tags

`main` is the development branch. Merging a pull request, pushing to `main`,
or merging or updating a version pull request never creates a tag or GitHub
Release. Development commits remain ordinary untagged history on `main`.

An official release is identified by the immutable tag
`v<major>.<minor>.<patch>`, such as `v0.1.0`, and its matching GitHub Release.
The root `package.json` version is authoritative. The release candidate must
also have a matching latest section in the Chinese `CHANGELOG.md`, consistent
existing plugin version fields, and no existing tag or Release for the
version. The published tag must stay attached to the exact validated commit.

## Manual release

Run the isolated contract rehearsal before relying on the workflow:

```sh
pnpm release:rehearse
```

The manual release workflow's validation job invokes this same package command.
The rehearsal uses temporary Git clones and a loopback fake GitHub API. It
creates no tag or Release in this repository.

1. Confirm the reviewed version pull request is merged into `main`, required
   checks are green, and `pnpm version:verify` passes at the intended
   candidate.
2. Open **Actions > Manual Release > Run workflow**. Select the `main` branch.
   Enter the full 40-character commit SHA in `target_commit`. Leave `dry_run`
   enabled for the preview run.
3. Inspect the validation job output. A valid dry run prints the exact target
   commit, the `v`-prefixed tag, the Release title, and the release notes taken
   from the matching Chinese changelog section. It creates no tag, GitHub
   Release, or npm package and does not mutate repository history.
4. Confirm the preview matches the reviewed release and verify the existing
   tag and Release checks passed. The workflow rejects a non-maintainer actor,
   dispatch outside `main`, a target outside `main`, a short or unknown SHA,
   an unstable version, metadata drift, a missing or duplicate changelog
   section, an existing remote tag, an out-of-order version, or an existing
   GitHub Release.
5. For an actual release, run **Manual Release** again from `main` with the
   same `target_commit` and set `dry_run` to false. Only the `publish` job
   receives `contents: write`. It repeats validation immediately before one
   GitHub Releases API request that creates the tag and GitHub Release at the
   validated commit.
6. Confirm the workflow succeeded, the tag points to `target_commit`, and the
   GitHub Release contains the expected Chinese notes. Do not publish from a
   local tag or replace this workflow with a push or merge trigger.

The workflow is triggered only by `workflow_dispatch`. Merge, push, pull
request, and version pull request automation have no path to invoke it.

## Retry and failure handling

A failed validation or dry run changes no release state. Correct the source on
`main` through a reviewed pull request and begin again with a new dry run.
Never patch a candidate manually to bypass validation.

If publishing fails before GitHub accepts the request, check that neither the
tag nor the Release exists, run a fresh dry run, and retry the publish
invocation. The workflow serializes runs and revalidates immediately before
creation, so a concurrent or duplicate attempt is rejected.

If a tag or GitHub Release already exists, the workflow intentionally stops.
Do not delete, move, or recreate the tag and do not overwrite the Release.
Verify whether the published artifact is correct; any exceptional recovery of
an orphaned tag requires separate maintainer authorization and a recorded
decision. Normal retries never bypass the existing-tag guard.

## Immutable release history

Published release tags are immutable history. Never force-push, delete, or
repoint a release tag, and never reuse a version for different content.
Corrections ship in a new patch version with new Chinese release notes. A
failed or rejected candidate remains on `main` only as ordinary development
history until a new release candidate is prepared.

## Pre-release channel verification

Before the first official release, and before making any availability claim
for a new version, verify each distribution channel from a clean environment.
Record the checked tag or commit, observed version, install or update result,
and any limitation in the release tracking record.

- **Codex Marketplace:** confirm the listing or source resolves to
  `x3nony4/orch4matt`, whether a fixed version can be selected, what update
  behavior applies, and which version is actually installed. Do not assume the
  marketplace follows the new tag or supports pinned versions until observed.
- **Claude Code Marketplace:** confirm the marketplace or plugin source and
  metadata, whether installation selects the fixed release, and how updates
  behave. If the channel only follows the default branch, disclose that
  limitation instead of claiming tagged-release parity.
- **skills.sh:** confirm discovery and installation source, fixed-version
  selection, and update behavior. Record whether it resolves the official tag
  or only the default branch.

A channel remains **not verified** until these checks have been run and their
results recorded. Presence of files in the repository is not evidence that a
channel works. Until verification is complete, documentation and release
notes must not describe that channel as supported or available.
