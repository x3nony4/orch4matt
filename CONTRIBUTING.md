# Contributing to orch4matt

Contributions are welcome through GitHub Issues and pull requests. Keep each
change focused, and include enough context for a reviewer to verify it without
reconstructing your intent.

## GitHub Flow

`main` is the only long-lived branch. Make each change on a short-lived branch
and merge it back through a pull request:

1. Start from an up-to-date `main`.
2. Create a short-lived branch for the change.
3. Keep commits and edits scoped to the task.
4. Open a pull request against `main` and complete the
   [pull request template](.github/pull_request_template.md).
5. Address review feedback and applicable checks. A maintainer merges accepted
   pull requests.

### Branch names

Use lowercase ASCII kebab-case in the form
`<type>/[issue-number-]<short-description>`. Include the Issue number when one
exists. Common types are `feat`, `fix`, `docs`, `refactor`, `test`, `chore`,
`ci`, `build`, and `perf`.

Examples:

- `docs/4-contribution-workflow`
- `fix/123-timeout`
- `chore/refresh-links`

## Issues and feedback

The issue chooser offers **Bug report**, **Feature request**, and **Skill
behavior improvement** forms, along with a blank issue option. Form submissions
start with the `needs-triage` label. Maintainers continue to use the five
triage labels: `needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, and `wontfix`.

External pull requests are code-review contributions, not requests for issue
triage. They do not enter the issue triage queue, even when a reviewer asks for
changes or additional context.

New features, Skill behavior changes, important bug fixes, architecture
changes, breaking changes, and large refactors should be associated with a
GitHub Issue. Link it from the pull request with `Closes #123` when the change
resolves the Issue or `Refs #123` while work continues.

Lightweight edits do not require a new Issue. Spelling corrections, typo fixes,
small documentation corrections, and routine maintenance can go directly to a
pull request; briefly explain the scope and motivation in the PR.

## Pull requests

Complete every applicable section of the pull request template. Describe what
motivated the change, what changed, and how it was verified. Link related work
to an Issue, or explain why the lightweight-edit exception applies.

Only check a verification box after performing the corresponding work and
recording its result. Leave it unchecked and explain why when a check was not
run or does not apply. Do not mark an unperformed check as passed.

Report security vulnerabilities through the private channel in
[SECURITY.md](SECURITY.md), never in a public Issue or pull request.
