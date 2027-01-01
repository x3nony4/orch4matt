# Verification

Verification proves an observable requirement from the Issue or task. For
documentation and process contracts, links, line limits, content checks, and
worked examples are valid seams. For runtime behavior, use the public
interface or externally observable result.

## Test-first approach

1. Identify the observable seam and expected outcome from the specification.
2. Express the expectation as a concrete check or walkthrough before changing
   the implementation. Run it when feasible and observe the expected failure.
3. Make the smallest change that satisfies the contract.
4. Rerun the same check and confirm it passes. Add only checks justified by a
   real requirement or observed failure.

Expected values must come from the specification, a worked example, or a known
good result. Do not derive them by repeating implementation logic. Avoid
assertions about private helpers, phrasing that is not part of the contract,
or tool call order.

## Repository checks

- Use the commands defined by the repository's package scripts. `pnpm check` is
  the fast, offline, read-only quality gate; it runs formatting, Markdown
  linting, and the offline local reference check.
- `pnpm rehearse` runs the Git, version, release, and workflow contract
  rehearsals without writing to the repository. Existing individual commands
  remain available for focused diagnosis.
- `pnpm verify` is the complete local verification entry: it composes
  `pnpm check`, `pnpm rehearse`, and the path-sensitive `pnpm references:test`
  suite.
- If a required command is not yet available, report it as Not run and explain
  the resulting limitation. Never invent output or call a partial substitute a
  full pass.
- Confirm that deterministic checks are read-only by inspecting Git status
  before and after. External-link checks run separately and should not make an
  offline deterministic check depend on the network. The
  [verification guide](../verification.md) documents local failure
  reproduction, external report retrieval, and platform coverage.
- Fix failures caused by the change and rerun the check. Do not disable,
  weaken, or skip a check to obtain a pass without explicit review.

## Evidence by change

| Change                         | Observable evidence                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Documentation or process       | Relative links and anchors resolve, required sections or examples exist, and any line or size limit is met   |
| Code or runtime behavior       | Tests or commands exercise the public seam with expected input and observable output                         |
| Reference integrity            | Local files, directories, anchors, URL encoding, and path casing pass; external failures remain separate     |
| Skill content, once present    | Required metadata and resources resolve; run behavior evaluation scenarios when the repository provides them |
| Version or release preparation | Changeset, authoritative version, changelog, and target metadata agree                                       |

Several checks may be appropriate. Report each actual command, walkthrough, or
inspection separately using the states in
[completion](completion.md#report-states), and disclose any gap in coverage.
