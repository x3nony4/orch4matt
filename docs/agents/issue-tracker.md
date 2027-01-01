# GitHub Issues

Use `gh` in this clone for issues and specs. Before creating the first issue
in a session, run `gh repo view --json nameWithOwner`. If the target differs
from `x3nony4/orch4matt`, confirm it with the user before filing.

## Working with issues

- Publish with `gh issue create --title "..." --body "..."`. For longer
  bodies, use `--body-file <path>`.
- Fetch a ticket with `gh issue view <n> --json number,title,body,labels,comments`.
- List open issues with `gh issue list --state open`. Filter with `--label`.
- Change labels with `gh issue edit <n> --add-label "..."` or `--remove-label "..."`.
- Explain the resolution with `gh issue comment <n> --body "..."` before
  running `gh issue close <n>`. Comment separately even if already closed.

## Claim before implementation

GitHub Assignee is the ticket ownership record. When an Issue tracks the work,
before creating a task branch or editing implementation files:

1. Read the ticket's state and assignees, then apply the blocker checks under
   **Related issues** below:

   ```bash
   gh issue view <n> --json number,state,assignees,body
   ```

   Start only when the ticket is open, all blockers are closed, and it is
   unassigned or assigned to your authenticated GitHub account. Inspect the
   body as well as native dependencies for fallback `Blocked by` links. Do not
   replace another assignee; coordinate a handoff first.

2. If the ticket is unassigned, claim it:

   ```bash
   gh issue edit <n> --add-assignee "@me"
   ```

   If it is already assigned to you, skip the write and confirm the existing
   assignment. If you cannot assign the ticket, ask a maintainer to assign it
   before you start.

3. Read the assignees back and confirm your account is listed:

   ```bash
   gh issue view <n> --json assignees
   ```

   Do not begin implementation if the claim failed. A label, comment, or
   written intention is not a claim.

## Related issues

- Link a child with `gh issue edit <parent> --add-sub-issue <child>`.
  If unavailable, add `Part of #<parent>` to the child and list it in the
  parent's task list.
- Record dependencies with `gh issue edit <child> --add-blocked-by <blocker>`.
  If unavailable, add `Blocked by: #<n>, #<n>` at the top of the child.
- Count open blockers with `gh api repos/x3nony4/orch4matt/issues/<n> --jq .issue_dependencies_summary.blocked_by`.
  Check any fallback links too. Work can start once all blockers are closed.

## Pull requests

**PRs as a request surface: no.**

Exclude external pull requests from issue triage. If set to `yes`, use the
same labels and states with `gh pr view`, `gh pr diff`, `gh pr comment`,
`gh pr edit` and `gh pr close`.

## Wayfinding

Use one `wayfinder:map` issue for notes, decisions and open questions.
Link child tickets in map order and label each `wayfinder:research`,
`wayfinder:prototype`, `wayfinder:grilling` or `wayfinder:task`.
Claim the first open, unassigned, unblocked child in that order with
`gh issue edit <n> --add-assignee "@me"`. On resolution, comment, close
and add a summary and link under `## Decisions so far` in the map.
