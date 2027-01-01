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

There is not yet product code or a distributable Skill. Local reference
checking does exercise path and filename behavior whose failures can differ
between case-sensitive and case-insensitive filesystems.

## Decision

1. **Provide one unified and read-only quality entry.** `pnpm check` runs
   `pnpm format:check`, followed by `pnpm lint`, followed by
   `pnpm references:local`. After dependencies are installed, it requires no
   network access, writes no files, exits non-zero on failure, and reports the
   failing file, rule, or reference. `pnpm format`, `pnpm format:check`,
   `pnpm lint`, `pnpm lint:fix`, `pnpm fix`, `pnpm references:local`, and
   `pnpm references:test` remain separately callable.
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
   - The local reference layer is deterministic and offline. It parses
     Markdown so code examples and optional domain-document mentions in code
     are ignored, resolves relative files and directories with exact path
     casing, decodes URL encoding, and validates fragments against
     GitHub-style heading anchors. It excludes external URLs and reports the
     source location, raw target, and reason for every failure.
   - External link availability is a separate weekly or manually triggered
     `External Links` workflow. Lychee checks HTTP and HTTPS links, writes a
     Markdown report to the job summary and an uploaded artifact, and is not a
     pull request check. External outages therefore do not block ordinary PRs
     or add a network requirement to local checks.
3. **Run the general gate once on Ubuntu.** GitHub Actions runs on pull
   requests and pushes to `main`. One Ubuntu job performs a frozen pnpm
   install and executes `pnpm check`. The workflow uses a pnpm store cache,
   reads Node.js and pnpm versions from `.nvmrc` and `package.json`, pins its
   setup Action and checkout to full commit SHAs with readable version
   comments, and applies a ten-minute timeout. The external-link workflow uses
   the same pinning rule for checkout, Lychee, and artifact upload.
4. **Keep CI read-only and cancel stale pull request runs.** The workflow has
   only `contents: read`, does not persist checkout credentials, and uses no
   release credentials. Concurrency grouping cancels superseded runs for the
   same pull request without cancelling `main` pushes.
5. **Enable platform validation only for a real platform-specific check.**
   Ubuntu remains the only platform for the general gate. A separate
   `references` matrix runs only `pnpm references:test` on Ubuntu, Windows,
   and macOS because those contracts cover paths, case sensitivity, and URL
   encoding. Independent Skill packaging, installation, and runtime checks
   remain disabled until a real Skill exists, so no cross-platform Skill claim
   is made. Run each applicable check once per enabled platform.

## Alternatives

- **Use Prettier alone.** It would standardize layout but would not catch
  heading hierarchy, fence languages, list structure, or invalid fragments.
- **Use markdownlint-cli2 alone.** It detects structural problems but has no
  canonical formatter for all Markdown whitespace and table layout.
- **Make the unified check run fixers.** Automatic writes would hide failures,
  make local and CI behavior differ, and prevent a read-only contract.
- **Use Markdown linting alone or a remark validation CLI.** Markdownlint
  checks syntax and fragments but not complete repository file and directory
  integrity. The existing validation plugin omits cross-file heading checks
  through its programmatic API and does not guarantee case-only path
  mismatches on case-insensitive filesystems. Reusing `remark` parsing and
  GitHub slug generation while keeping a small local resolver closes those
  gaps.
- **Run the full gate on a multi-OS matrix.** Repeating platform-independent
  formatting and lint work spends CI time without adding evidence. Only the
  path-sensitive reference contracts need per-platform coverage.

## Consequences

- Contributors install and lock exact parser, slugger, formatting, and lint
  dependencies, and review updates together with their configuration.
- Existing Markdown tables and list spacing are normalized once, but prose
  wrapping remains stable across repeated formatting.
- `pnpm check` is deterministic and safe for local repetition. It detects
  broken local files, directories, anchors, encoding, and path casing without
  depending on network availability.
- External-service outages are visible only in the separate report and cannot
  fail a normal pull request check.
- The path-sensitive matrix covers filesystem behavior, but Skill packaging,
  independent installation, and runtime behavior remain untested until real
  Skill artifacts exist.
- The single quality job provides a stable candidate check identity for later
  branch-protection configuration, which remains outside this decision.
