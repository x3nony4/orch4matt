# ADR 0004: Version preparation and release authority

- Status: Accepted
- Scope: Version source, change records, changelog, and release boundaries

## Context

orch4matt is a private, single-package repository whose usable releases still
begin at `0.1.0`. Contributors need a low-friction way to describe
user-visible impact without making infrastructure pull requests claim a
release. Maintainers need consistent versions, Chinese release notes, and
metadata without letting version preparation create tags or publish anything.

The default Changesets changelog groups entries by `patch`, `minor`, and
`major` and uses English headings. That does not express the required user
impact categories, and a `0.x` feature and breaking change both correctly use a
`minor` bump. The workflow therefore needs the standard Changesets dependency
graph and version calculation with a small repository-specific explanation
layer.

## Decision

1. **Use the root `package.json` version as the sole source.** The private
   package is configured for Changesets versioning with tagging disabled.
   `.changeset/config.json` is the only Changesets configuration.
2. **Pin `@changesets/cli` and keep recording separate from preparation.**
   Contributors use `pnpm changeset` to record impact. Maintainers use
   `pnpm version:prepare` as a separate entry point; it is a no-op when no
   changesets are pending.
3. **Apply the approved 0.x SemVer policy.** Compatible fixes use `patch`; new
   capabilities and other user-visible changes use `minor`; breaking changes
   use `minor` in `0.x` and `major` from `1.0.0` onward. The impact category and
   frontmatter bump must agree. A `major` changeset cannot produce `1.0.0`
   from `0.x` without the explicit `--approve-1-0` decision.
4. **Require structured Chinese change records.** Each changeset declares
   `新增`, `变更`, `修复`, or `破坏性变更` on the first summary line, names
   related work on the second as `无`, `#123`, or `owner/repo#123`, and adds a
   migration instruction for breaking changes. The preparation wrapper writes
   one Chinese `CHANGELOG.md` section per impact category, preserving the
   changeset id for traceability. Each consumed changeset is deleted once.
5. **Synchronize only existing version fields.** Existing
   `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` files update
   only when they already contain `version`; missing manifests and missing
   fields are left untouched. `version:verify` detects root/changelog drift,
   requires a changelog after the initial `0.1.0`, and checks existing version
   fields.
6. **Keep the pull request check isolated, read-only, and observable.** The
   `pull_request` workflow runs for `opened`, `synchronize`, `reopened`, and
   `edited` with only `contents: read`, no secrets, canceled stale runs,
   unpersisted checkout credentials, and full-SHA-pinned Actions. It checks out
   the pull request merge commit with full history so workflow and checker
   changes can be observed before merge. The job derives the merge commit's
   base and PR parents, computes their merge-base, and creates detached
   worktrees for the PR and merge-base trees. It installs frozen dependencies
   from the merge-tree checkout with lifecycle scripts disabled, then runs that
   tree's checker against both data roots. This executes untrusted pull request
   code only inside the read-only, secret-free job. Node.js setup uses the exact
   repository pin directly. The check accepts only valid changeset records
   added or modified since that merge-base; records inherited from it do not
   pass later pull requests. Internal maintenance can add
   `skip-changeset: <reason>` to the pull request body. Automated
   `github-actions[bot]` pull requests from `changeset-release/` branches in
   this repository are exempt because their records were already consumed. The
   check never writes files, so it cannot recursively create changesets or
   commits.
7. **Deliver version-PR and manual-release tooling without automatic
   publication.** The delivered
   [version-PR workflow](../../.github/workflows/version-pr.yml) runs only after
   reviewed changes reach `main`, grants write scopes only to its single job,
   invokes `pnpm version:prepare`, maintains one `changeset-release/main` pull
   request, and disables tags and GitHub Releases. The delivered
   [manual-release workflow](../../.github/workflows/release.yml) is
   `workflow_dispatch` only, defaults to read-only validation, and grants
   `contents: write` only to the explicit publish job after revalidating the
   target commit and metadata. It creates the immutable GitHub tag and Release
   at that commit without publishing to npm, and preserves the separate
   maintainer authorization boundary.

## Alternatives

- **Maintain versions and changelogs manually.** This avoids a dependency, but
  creates drift between `package.json`, changelog, and plugin metadata and
  loses the record of which changes were consumed.
- **Use the default Changesets changelog unchanged.** This is less code, but
  English bump headings cannot distinguish a `0.x` feature from a breaking
  change and do not enforce migration notes or traceable Chinese sections.
- **Use a release tool that publishes automatically.** Automated publication
  would couple merge to release and conflict with the requirement that 1.0.0
  and official releases remain explicit maintainer decisions.
- **Adopt a monorepo or workspace package graph.** Separate release packages
  would add version sources and coordination that the current single-package
  product does not need.

## Consequences

- Changeset summaries have a strict two-line metadata header and category/bump
  policy; malformed records fail both pull request checks and preparation
  before any file changes.
- The thin preparation wrapper and its contract rehearsals must be maintained
  alongside pinned Changesets upgrades.
- In `0.x`, features and breaking changes share a minor version number; the
  changelog category and migration instruction carry the distinction.
- Drift detection covers the changelog and currently supported plugin
  manifests. Adding another version-bearing artifact requires extending the
  metadata list and its rehearsals.
- Version pull request automation and the official manual-release workflow are
  delivered repository tooling covered by isolated contract rehearsals. They
  inherit the one root version source and cannot publish from version
  preparation itself. Remaining post-merge verification is limited to
  default-branch activation, real-token GitHub API behavior, and actual
  distribution-channel checks; the local rehearsals do not claim those live
  results.
