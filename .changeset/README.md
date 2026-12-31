# Changesets

Use `pnpm changeset` to record a release-relevant change. Begin every summary
with one of `类别：新增`, `类别：变更`, `类别：修复`, or `类别：破坏性变更`,
include `关联：<issue-or-pr>` when applicable, and add `迁移说明：...` for a
breaking change.

Version preparation is a separate, explicit command: `pnpm version:prepare`.
Use `pnpm version:rehearse` for isolated contract rehearsals and
`pnpm version:verify` to detect metadata drift.

The root `package.json` version is authoritative. Release metadata is only
prepared locally or in an isolated copy; this repository does not publish from
version preparation.
