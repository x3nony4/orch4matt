# Release and changesets

Agents may inspect versions, changesets, changelogs, tags, and release state
as a daily operation. Mutating release state requires the authorization in
[task workflow](task-workflow.md#authorization-boundaries).

## Version policy

- The root `package.json` `version` is the only authoritative version. The
  initial usable version is `0.1.0`; infrastructure initialization does not
  create a tag, GitHub Release, or npm publication.
- Impact categories map to explicit SemVer bumps. `类别：修复` requires `patch`;
  `类别：新增` and `类别：变更` require `minor`; `类别：破坏性变更` requires
  `minor` before `1.0.0` and `major` from `1.0.0` onward.
- Before `1.0.0`, breaking changes use `minor` unless maintainers separately
  approve `1.0.0`. Version preparation rejects a category whose frontmatter
  bump does not match this policy.
- `1.0.0` requires a separate maintainer decision. Version preparation rejects
  a `major` changeset while the root version is `0.x` unless the maintainer
  explicitly runs `pnpm version:prepare -- --approve-1-0`.
- From `1.0.0` onward, breaking changes use a normal `major` bump.
- When there is no pending changeset, `pnpm version:prepare` exits
  successfully without changing the version or creating an empty changelog.

The policy and tradeoffs are recorded in
[ADR 0004](../adr/0004-version-and-release.md).

## Change records

Record a changeset when a change affects what users receive or how they use
it, including:

- new or changed Skill behavior;
- user-visible fixes;
- installation, compatibility, upgrade, or public configuration changes.

Internal repository documentation, development tooling, and pure refactors
with no user-visible effect do not need a changeset. Apply the repository's
explicit `skip-changeset` exemption described below.

Use `pnpm changeset` to create the record. This entry point only records
pending changes and is separate from version preparation. Each new
`.changeset/<id>.md` summary must begin with the category on its first line and
the association on its second line:

```md
类别：新增
关联：#10

说明用户会受到的影响。
```

The allowed category lines are `类别：新增`, `类别：变更`, `类别：修复`, and
`类别：破坏性变更`. The association line must be `关联：<issue-or-pr>`, or
`关联：无` when no Issue or Pull Request applies. Accepted references are
`#123` and `owner/repo#123`; multiple references may be separated by spaces,
commas, or `、`. The changeset filename is retained in the changelog as its
traceable source. Breaking changes must also include a concrete migration
instruction:

```md
类别：破坏性变更
关联：#10

说明被移除或改变的行为。
迁移说明：给出用户迁移到新行为的步骤。
```

Changeset and changelog prose is primarily Chinese, with English technical
terms where they improve precision.

## Pull request check

The read-only `Changeset Check` workflow runs on `pull_request` for `opened`,
`synchronize`, `reopened`, and `edited`. It has only `contents: read`, uses no
secrets, cancels superseded runs, and disables persisted checkout credentials.
The job checks out the pull request merge commit with full history, so workflow
and checker changes can be observed before merge. It resolves the merge
commit's two parents, computes their merge-base, and creates detached worktrees
for the PR and merge-base data trees. Dependencies install from the checked-out
merge tree with `pnpm install --frozen-lockfile --ignore-scripts`, and that
merge tree's checker runs against the PR and merge-base roots. Actions are
pinned to full commit SHAs, and Node.js setup uses the exact repository pin
directly.

The checker and its locked dependencies come from the merge tree, which
contains the untrusted pull request changes, so the job executes pull request
code. Lifecycle scripts are disabled, and that code runs only with read-only
repository permissions, no secrets, and unpersisted checkout credentials. The
checker reads both data trees and never writes files.

The check compares the merge-base and pull request trees and requires either a
structurally valid `.changeset/*.md` record added or modified since the pull
request's merge-base, or an explicit exemption. A changeset inherited from the
merge-base does not satisfy a later pull request, even when the current base
has since consumed that record. For internal maintenance, include this line in
the pull request body:

```text
skip-changeset: <reason>
```

A marker without a reason fails the check. Infrastructure pull requests use
the same explicit exemption; they do not cause the check to generate a
changeset or another commit.

Pull requests created by `github-actions[bot]` in this repository from
`changeset-release/` branches are automated version pull requests, so they are
exempt automatically because their source changesets were already consumed.
The check remains read-only and never creates recursive changesets or commits.

## Version preparation

`pnpm version:prepare` is the isolated preparation entry point:

1. It validates every pending changeset's category, breaking-change migration
   note, and `1.0.0` decision rule before changing files.
2. It runs the pinned `@changesets/cli` version step and consumes each record
   once.
3. It writes `CHANGELOG.md` sections in the stable order `新增`, `变更`, `修复`,
   `破坏性变更`, retaining the changeset id, related work, and migration notes.
4. It synchronizes an already-present `version` field in existing
   `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` files. Missing
   manifests and manifests without a `version` field are left untouched.
5. It verifies that the root version, changelog, and existing plugin metadata
   agree. A failure restores the snapshots rather than leaving a partial
   version.

Use `pnpm version:verify` to detect drift between the root version,
`CHANGELOG.md`, and existing plugin manifests. Once the root version is above
the initial `0.1.0`, a missing `CHANGELOG.md` is drift. Use
`pnpm version:rehearse` to run the isolated contract rehearsals in temporary
directories. The rehearsals cover category-to-SemVer enforcement, patch, minor,
breaking-change, `1.0.0`, single-consumption, metadata sync, drift, rollback,
and PR-scoped check behavior.

Use `pnpm release:rehearse` to run the isolated manual-release contracts.
The manual release workflow calls the same package command in its validation
job, so local diagnosis and workflow execution share one entry point. The
rehearsal uses temporary Git repositories and a loopback fake GitHub API and
creates no tag or Release in this repository.

## Release authority

- Writing an in-scope changeset is a routine edit once the task includes it.
- Version preparation does not create tags, GitHub Releases, or npm
  publications. Creating or merging a version PR, creating a release tag,
  triggering an official release workflow, publishing a package, or publishing
  a GitHub Release each require special authorization.
- Do not manually edit release metadata to work around an inconsistent
  authoritative version. Report the mismatch and fix its source when
  authorized.

For a requested release-readiness review, report the target commit, version,
changeset and changelog state, checks, and any mismatch without changing
release state. A preparation report is not authorization to publish.
