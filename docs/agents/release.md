# Release and changesets

Agents may inspect versions, changesets, changelogs, tags, and release state
as a daily operation. Mutating release state requires the authorization in
[task workflow](task-workflow.md#authorization-boundaries).

## Version policy

- The root `package.json` `version` is the only authoritative version. The
  initial usable version is `0.1.0`; infrastructure initialization does not
  create a tag, GitHub Release, or npm publication.
- Before `1.0.0`, compatible fixes use a `patch` changeset and both new
  capabilities and breaking changes use a `minor` changeset.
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
`.changeset/<id>.md` summary must begin with one category line and may include
an Issue or Pull Request reference:

```md
类别：新增
关联：#10

说明用户会受到的影响。
```

The allowed category lines are `类别：新增`, `类别：变更`, `类别：修复`, and
`类别：破坏性变更`. Use `关联：无` when no Issue or Pull Request applies. The
changeset filename is retained in the changelog as its traceable source.
Breaking changes must also include a concrete migration instruction:

```md
类别：破坏性变更
关联：#10

说明被移除或改变的行为。
迁移说明：给出用户迁移到新行为的步骤。
```

Changeset and changelog prose is primarily Chinese, with English technical
terms where they improve precision.

## Pull request check

The read-only `Changeset Check` workflow runs on pull request edits and
requires either a pending `.changeset/*.md` record or an explicit exemption.
For internal maintenance, include this line in the pull request body:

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
4. It synchronizes only existing version-bearing plugin metadata:
   `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`. Missing
   manifests are not created.
5. It verifies that the root version, changelog, and existing plugin metadata
   agree. A failure restores the snapshots rather than leaving a partial
   version.

Use `pnpm version:verify` to detect drift between the root version,
`CHANGELOG.md`, and existing plugin manifests. Use `pnpm version:rehearse` to
run the isolated contract rehearsals in temporary directories. The rehearsals
cover patch, minor, breaking-change, `1.0.0`, single-consumption, metadata sync,
drift, and PR-check behavior.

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
