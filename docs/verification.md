# Verification

This guide explains how maintainers reproduce local reference failures and
inspect external-link reports. It also records which checks run on each
platform and which checks remain unavailable without a real Skill.

## Local reference checks

`pnpm check` is the read-only offline gate after dependencies are installed.
It runs Prettier, markdownlint, and the local reference check in this order:

```sh
pnpm check
```

Run only the reference layer while diagnosing a document:

```sh
pnpm references:local
```

The checker parses Markdown so command examples in inline code or fenced code
blocks are ignored. Optional documents that do not exist yet, such as
`GLOSSARY.md`, remain harmless when they are mentioned as code rather than
written as Markdown links. External URLs are left to the separate workflow.

The check is deterministic and writes no files. It discovers Markdown files in
stable path order, validates local links, verifies exact file and directory
name casing, decodes URL encoding, and checks GitHub-style heading anchors.
Each failure reports the source path, line and column, the raw target, and the
resolved reason.

### Reproduce a local failure

Use a disposable copy or detached worktree so the working tree remains clean:

```sh
git worktree add --detach ../orch4matt-reference-check HEAD
```

Install dependencies in that copy and run the baseline check:

```sh
cd ../orch4matt-reference-check
pnpm install --frozen-lockfile
pnpm check
```

Introduce one change at a time in a Markdown file, run `pnpm check`, confirm
the non-zero exit and diagnostic, then remove the change and rerun the check.

- For a broken link, point at `docs/missing.md`. The report includes the
  source location and says the target was not found.
- For a case mismatch, change `docs/guide.md` to `Docs/Guide.md` when the file
  exists with lowercase directory casing. The report names the requested and
  actual paths, including on case-insensitive filesystems.
- For an invalid heading anchor, append `#missing-heading` to a valid Markdown
  link or use a same-document fragment. The report identifies the missing
  heading anchor.
- For invalid URL encoding, use a target such as `docs/bad%ZZ.md`. The report
  includes the raw target and identifies the encoding error.
- For a directory target, end the link with `/`. A regular file at that path
  fails because the target is not a directory.

After all reproductions are removed, `pnpm check` exits zero and reports the
number of Markdown files and local references checked with no broken
references.

The same scenarios are automated as disposable fixtures:

```sh
pnpm references:test
```

## External link report

The `External Links` workflow checks external `http` and `https` targets in
Markdown with Lychee. It runs on a weekly `schedule` and on manual
`workflow_dispatch`; it does not run on pull requests and does not block normal
PR checks. External availability is therefore never part of the offline
`pnpm check` contract.

After the workflow exists on the default branch, start a manual run from
GitHub Actions or with the GitHub CLI:

```sh
gh workflow run external-links.yml --ref main
```

Open the run's job summary to read the rendered report. The workflow also
uploads the artifact named `external-link-report`, whose file
`lychee/report.md` lists each failed external target and its error. The upload
uses `if: always()`, so it still runs when Lychee fails the job because of a
broken or unavailable external site.

## Platform coverage

The general quality gate runs once on Ubuntu because formatting, Markdown
linting, and the repository-local reference check are not repeated merely to
occupy other runners. Path-sensitive reference contracts run separately on
each supported platform because filesystem casing and path operations can
differ:

| Check                               | Ubuntu | Windows | macOS |
| ----------------------------------- | ------ | ------- | ----- |
| `pnpm check` general gate           | Yes    | No      | No    |
| `pnpm references:test` path checks  | Yes    | Yes     | Yes   |
| Independent Skill installation test | No     | No      | No    |

The Windows and macOS jobs run only the path-sensitive contract suite. They do
not duplicate `pnpm check`.

Independent Skill installation, packaging, host discovery, and runtime checks
are not enabled because there is no real Skill in this repository yet. Do not
describe the Windows, macOS, or Linux results as Skill compatibility evidence
until a real Skill and its installation checks exist.

## Default-branch verification

Scheduled workflow execution and repository-level workflow discovery become
observable only after the change reaches the default branch. Before reporting
completion, separate these pending post-merge verification items from local
evidence:

- The weekly schedule appears and runs on the default branch.
- Manual `workflow_dispatch` from the default branch completes.
- The job summary renders and the `external-link-report` artifact contains
  `lychee/report.md`.

The local scripts, workflow definitions, contract tests, and pinned Action
references can be verified before merge. Do not mark default-branch activation
as passed until an actual run is observed after merge.
