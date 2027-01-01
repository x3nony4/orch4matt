# Changesets

Use `pnpm changeset` to record a release-relevant change. Begin every summary
with one of `类别：新增`, `类别：变更`, `类别：修复`, or `类别：破坏性变更`.
Put `关联：#123`, `关联：owner/repo#123`, or `关联：无` on the next line, and
add `迁移说明：...` for a breaking change.

Before `1.0.0`, `新增` and `变更` use a minor bump, `修复` uses a patch bump,
and `破坏性变更` uses a minor bump unless maintainers explicitly approve
`1.0.0`. From `1.0.0` onward, breaking changes use a major bump.

Version preparation is a separate, explicit command: `pnpm version:prepare`.
Use `pnpm version:rehearse` for isolated contract rehearsals and
`pnpm version:verify` to detect metadata drift.

The root `package.json` version is authoritative. Release metadata is only
prepared locally or in an isolated copy; this repository does not publish from
version preparation.
