# ADR 0002: Markdown quality strategy

- Status: Accepted
- Scope: Markdown formatting, structural linting, deterministic quality entry,
  and CI validation

## Context

orch4matt currently consists mostly of contributor and Agent documentation.
Formatting drift creates noisy review diffs, while structural mistakes make
instructions harder to follow. Contributors need one local command that
reproduces CI, works offline after dependencies are installed, and does not
modify the working tree.

Prettier and markdownlint-cli2 cover overlapping Markdown concerns. Without
explicit boundaries, prose wrapping and rule choices can make the two tools
disagree. CI also needs to run external pull request code without exposing
write credentials.

There is not yet product code, a distributable Skill, or a platform-specific
check that would justify validating multiple operating systems.

## Decision

1. **Provide one unified and read-only quality entry.** `pnpm check` runs
   `pnpm format:check` followed by `pnpm lint`. After dependencies are
   installed, it requires no network access, writes no files, exits non-zero
   on failure, and reports the failing file and rule. `pnpm format`,
   `pnpm format:check`, `pnpm lint`, `pnpm lint:fix`, and `pnpm fix` remain
   separately callable.
2. **Separate formatting from structural linting.**
   - Prettier owns canonical whitespace and Markdown layout. `proseWrap` is
     `preserve`, so prose line breaks, Chinese paragraphs, examples, and
     intentional Markdown breaks remain under author control. Generated
     `pnpm-lock.yaml` and local dependency directories are excluded.
   - markdownlint-cli2 owns heading, fence, list, link syntax, and fragment
     checks. Line length (`MD013`) is disabled because prose wrapping is
     preserved. Inline HTML (`MD033`) is limited to `br`, `details`, and
     `summary`. The pull request template, which is inserted as a section
     fragment, is the only file allowed to omit a top-level heading
     (`MD041`).
   - Full file and resource reference integrity and external link
     availability are separate check layers. They are not presented as
     covered by `pnpm check` before those checks exist.
3. **Run the general gate once on Ubuntu.** GitHub Actions runs on pull
   requests and pushes to `main`. One Ubuntu job performs a frozen pnpm
   install and executes `pnpm check`. The workflow uses a pnpm store cache,
   reads Node.js and pnpm versions from `.nvmrc` and `package.json`, pins both
   Actions to full commit SHAs with readable version comments, and applies a
   ten-minute timeout.
4. **Keep CI read-only and cancel stale pull request runs.** The workflow has
   only `contents: read`, does not persist checkout credentials, and uses no
   release credentials. Concurrency grouping cancels superseded runs for the
   same pull request without cancelling `main` pushes.
5. **Enable platform validation only for a real platform-specific check.**
   Ubuntu remains the single general-check platform while the checks are
   platform-independent. Add Windows or macOS when a concrete check covers
   paths, case sensitivity, encoding, Skill packaging, independent
   installation, or runtime behavior that can differ by platform. Run each
   applicable check once per enabled platform.

## Alternatives

- **Use Prettier alone.** It would standardize layout but would not catch
  heading hierarchy, fence languages, list structure, or invalid fragments.
- **Use markdownlint-cli2 alone.** It detects structural problems but has no
  canonical formatter for all Markdown whitespace and table layout.
- **Make the unified check run fixers.** Automatic writes would hide failures,
  make local and CI behavior differ, and prevent a read-only contract.
- **Build custom scripts or add a test framework.** The established tools
  already cover the checks that have real objects today; custom code would add
  maintenance without adding coverage.
- **Run a multi-OS matrix immediately.** It would spend CI time on no
  platform-specific assertion before a Skill or runtime check exists.

## Consequences

- Contributors install and lock two exact dev dependencies and occasionally
  update them together with this configuration.
- Existing Markdown tables and list spacing are normalized once, but prose
  wrapping remains stable across repeated formatting.
- `pnpm check` is deterministic and safe for local repetition, while it does
  not detect external link outages or full reference integrity until separate
  layers are implemented.
- Ubuntu-only coverage can miss operating-system-specific failures until the
  activation conditions above are met and a matching matrix is added.
- The single quality job provides a stable candidate check identity for later
  branch-protection configuration, which remains outside this decision.
