# Release and changesets

Agents may inspect versions, changesets, changelogs, tags, and release state
as a daily operation. Mutating release state requires the authorization in
[task workflow](task-workflow.md#authorization-boundaries).

## Changeset decision

Record a changeset when a change affects what users receive or how they use
it, including:

- new or changed Skill behavior;
- user-visible fixes;
- installation, compatibility, upgrade, or public configuration changes.

Internal repository documentation, development tooling, and pure refactors
with no user-visible effect do not need a changeset. Apply the repository's
explicit `skip-changeset` exemption and give the concrete reason when that
mechanism exists.

Use the repository's current SemVer policy. While the project is below 1.0,
compatible fixes normally take a patch release and new capabilities or
breaking changes take a minor release. Do not decide to publish 1.0 as part of
an ordinary task. Changeset and changelog prose is primarily Chinese, with
English technical terms where they improve precision.

## Release authority

- Writing an in-scope changeset is a routine edit once the task includes it.
- Creating or merging a version PR, creating a release tag, triggering an
  official release workflow, publishing a package, or publishing a GitHub
  Release each require special authorization.
- Do not manually edit release metadata to work around an inconsistent
  authoritative version. Report the mismatch and fix its source when
  authorized.

For a requested release-readiness review, report the target commit, version,
changeset and changelog state, checks, and any mismatch without changing
release state. A preparation report is not authorization to publish.
