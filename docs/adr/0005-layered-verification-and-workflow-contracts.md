# ADR 0005: Layered verification and workflow contracts

- Status: Accepted
- Scope: Local verification entry points, pull request checks, and workflow
  contracts

## Context

The repository already separates fast Markdown quality from path-sensitive
reference tests, but ordinary pull requests did not continuously exercise
version and release contracts. Workflow assumptions could also regress
without being noticed: a required check could depend on a trigger that does
not run before merge, or a check that compares a pull request with its base
could accidentally rely on files from the old base instead of the pull request
merge tree.

Contributors and Agents need command names whose responsibilities are clear.
The offline `pnpm check` gate defined by ADR 0002 should remain fast and
focused. A broader entry point should reproduce the complete local verification
set without forcing every pull request CI job to repeat the same work.

## Decision

1. **Preserve `pnpm check` and add explicit rehearsal layers.**
   `pnpm rehearse` runs the Git, version, release, and workflow contract
   rehearsals. It includes `git:rehearse`, `version:rehearse`, `version:verify`,
   `release:rehearse`, and `workflows:rehearse`. `pnpm verify` runs
   `pnpm check`, `pnpm rehearse`, and `pnpm references:test`.
2. **Make release and workflow rehearsals first-class scripts.**
   Add `release:rehearse` and have the manual release workflow call it instead
   of invoking a test file directly. Add `workflows:rehearse` for repository
   workflow contracts. The existing individual scripts remain callable.
3. **Partition pull request CI without duplicating suites.**
   The Quality job runs `pnpm check`, a Contracts job runs `pnpm rehearse`, and
   the reference matrix runs `pnpm references:test` on Ubuntu, Windows, and
   macOS. Together these jobs cover the same verification set as
   `pnpm verify`; no job repeats another job's suite.
4. **Give required checks a machine-readable source and structural tests.**
   Track required checks in `.github/required-checks.json`. A directly pinned
   development dependency on `yaml` validates workflow structure rather than
   relying on text regular expressions. `pnpm workflows:rehearse` verifies that
   every required check maps to a job produced by a `pull_request` workflow,
   rejects `pull_request_target`, post-merge-only pull request events or
   conditional required jobs and steps, broader-than-`contents` permissions,
   and base-ref overrides for those checks, and confirms that pull request
   checks execute from the merge tree. Where a contract compares an old base
   with a pull request, a real temporary Git fixture must prove that the
   checker and its scripts come from the merge tree. The suite does not
   implement a GitHub Actions runner emulator.
5. **Keep activation of a new required check separate.** The Contracts job
   becomes a required `main` check only after it has produced successful
   evidence and a separately authorized repository-settings change has been
   made and read back. The repository manifest records intent; it does not
   prove live branch protection.

## Considered Options

- **Expand `pnpm check` to run every rehearsal.** This would give one command,
  but make the fast Markdown quality gate slow and blur ownership between
  document quality, Git behavior, versioning, release, and workflow policy.
- **Run one monolithic verification job on Ubuntu.** This would be simpler,
  but it would either repeat the path-sensitive suites or remove their
  cross-platform evidence. Stable per-purpose check identities make failures
  easier to understand and rerun.
- **Validate workflow YAML with regular expressions.** Existing tests already
  show how text matching misses structural changes. A YAML parser makes
  triggers, jobs, permissions, and checkout inputs explicit.
- **Build a local GitHub Actions emulator.** A partial emulator would drift
  from GitHub semantics and create false confidence. Static workflow
  constraints plus targeted real-Git fixtures cover the known failure modes
  without claiming runner equivalence.
- **Use branch protection as the only source of truth.** Remote settings are
  authoritative for enforcement, but they cannot explain intended repository
  contracts during local review. The manifest and live readback serve
  different purposes and both remain necessary.

## Consequences

- `pnpm verify` becomes the complete local verification entry, while
  `pnpm check` remains suitable for quick, offline iteration.
- Pull request CI gains a Contracts job. The required-check manifest records it
  as intended, while live branch protection changes only after successful
  evidence and a separately authorized settings update.
- Maintainers must update the required-check manifest when check identities
  change, and must separately update and read back GitHub branch protection.
- The repository takes a direct development dependency on a YAML parser and
  must keep it pinned with the rest of the toolchain.
- A green local check proves workflow structure and isolated Git behavior, not
  GitHub trigger evaluation, runner availability, or live branch protection.
- This work is internal contributor tooling with no user-visible Skill impact,
  so it does not require a changeset; pull requests record the explicit
  `skip-changeset` reason instead.
