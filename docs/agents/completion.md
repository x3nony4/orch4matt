# Task completion

Completion means the authorized work is usable and reviewable, not merely that
files were edited. Use this standard before reporting done.

## Completion standard

| Area                      | Required evidence                                                                                                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Behavior                  | Every acceptance criterion is met or explicitly reported as incomplete. Process or documentation behavior is demonstrated by a concrete walkthrough or contract check. |
| Scope                     | Changed files belong to the authorized task; unrelated files and user changes are untouched.                                                                           |
| Verification              | Applicable checks were identified and executed, failures fixed, and exact results recorded. Missing prerequisites are disclosed.                                       |
| Documentation             | Related guides, links, decisions, and examples stay accurate. Optional documents are not invented without need.                                                        |
| Evaluation                | The appropriate validation exists: contract checks or walkthroughs for process changes, and repository-defined behavior evaluation when real Skill behavior exists.    |
| Changeset                 | A changeset is included for user-visible impact, or an explicit skip decision states why there is no user-visible effect.                                              |
| User work and limitations | Existing modifications are preserved; unexecuted checks, residual risks, and follow-ups are stated plainly.                                                            |

## Report states

Use these terms consistently:

- **Pass:** the check ran and produced the expected result.
- **Fail:** the check ran and did not meet the expectation. A failure blocks
  completion unless a new, explicitly authorized task handles it.
- **Not run:** the check was needed or useful but could not be executed. State
  why and what risk remains.
- **Not applicable:** the requirement cannot affect this change. State the
  reason instead of leaving the item out silently.

A completion report should map the task or acceptance criteria to changed
files and evidence, list exact verification outcomes, give the changeset
decision, and disclose limitations. Do not label planned, unavailable, or
manual-only verification as Pass without saying what was actually observed.
Use the same four states and evidence for any authorized Issue resolution
comment; the [Issue closing procedure](issue-tracker.md#closing-issues) defines
the required comment, checkbox, and readback order.

## Worked example

Task: "Clarify agent rules for destructive Git commands. Acceptance: the
guides distinguish daily operations, task authorization, and special
authorization; walk through local verification, push, merge, and release; and
prove the completion report covers every required area. You may edit
`AGENTS.md`, `docs/agents/`, and the relevant ADR, run local checks, and
commit on the task branch. Do not push, merge, or release."

An acceptable final report would show:

| Area                     | Result         | Evidence                                                                                                                                     |
| ------------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Behavior                 | Pass           | The authorization walkthrough gives the expected minimum level for local verification (daily), push (task), and merge and release (special). |
| Scope                    | Pass           | Only the named documentation files changed. The three preserved Matt Skills guides and an unrelated user edit stayed untouched.              |
| Verification             | Pass           | Contract checks, relative-link resolution, `git diff --check`, and the 150-line check for `AGENTS.md` passed after implementation.           |
| Documentation            | Pass           | Links resolve from `AGENTS.md`, the worked example is reproducible, and the ADR-recorded boundaries remain consistent.                       |
| Evaluation               | Pass           | The scenario table and worked example were reviewed against the acceptance criteria; no runtime Skill behavior changed.                      |
| Changeset                | Not applicable | Internal contributor documentation has no user-visible Skill impact. Record the explicit `skip-changeset` reason when preparing the PR.      |
| Unified repository check | Not run        | If `pnpm check` is not yet available on the branch, report that limitation alongside the targeted checks rather than claiming a full pass.   |
| Remaining limitation     | Pass           | The report states that no automated Markdown tool ran if it was unavailable and that links were checked directly.                            |

If a contract fails, the corresponding row is Fail, not Pass. Fix the cause and
rerun it, or leave the task incomplete with the failure and limitation clearly
reported.
