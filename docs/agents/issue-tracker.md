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

## Closing issues

Editing an Issue body, creating a follow-up Issue, publishing a resolution
comment, and closing an Issue are Issue writes that each require task
authorization. They are not included in a general request to implement the
ticket. Use the four states in the
[completion guide](completion.md#report-states) for every acceptance item and
verification result.

Before closing an Issue:

1. Recheck every acceptance item and its evidence. Do not infer a pass from
   implementation alone. Check only items verified as **Pass**. Leave every
   other checkbox unchecked.
2. For each **Not applicable** item, append
   `Not applicable: <reason>.` to the item and leave it unchecked. Do not use
   this state for unfinished work.
3. Keep an item with a **Fail** or **Not run** result unchecked. Keep the Issue
   open unless the unfinished work is split into a follow-up Issue and linked
   from the resolution evidence. Creating that follow-up is a separate
   authorized Issue write; without an authorized follow-up link, keep the
   original Issue open.
4. After Issue-comment write authorization is granted, publish a separate
   resolution comment that lists **Pass**, **Fail**, **Not run**, and
   **Not applicable** results. Include concrete evidence for every nonempty
   state, write `None` when a state has no items, and identify any follow-up
   Issue. For every **Not run** result, state why it could not run and what
   risk remains. Comment separately from closing, as required above.
5. Read the Issue back after the checkbox and comment writes. Confirm that
   every item that should be checked is checked, every Not applicable item has
   its reason, every Not run item states its reason and residual risk, and no
   Fail or Not run item lacks a linked follow-up Issue. If any check fails,
   keep the Issue open and correct the record.
6. Close the Issue only after the readback succeeds and closing is authorized.

Use this resolution-comment shape:

```markdown
## Resolution

- **Pass:** `<acceptance item>`: `<command, link, or observed evidence>`.
- **Fail:** None.
- **Not run:** None.
- **Not applicable:** `<acceptance item>`: `<reason>`.
```

### Manual close walkthrough

This walkthrough is a review procedure; it does not create a scratch Issue,
edit checkbox state, publish a comment, or close anything.

1. Review an eligible Issue with
   `gh issue view <n> --json body,state,comments`. Suppose it has four
   acceptance items: local checks pass, an environment-specific smoke test
   cannot run here, release notes are unnecessary for an internal tooling
   change, and no item failed.
2. Arrange the unfinished work before closing. After follow-up Issue creation
   is authorized, the smoke test is split into a linked follow-up Issue;
   otherwise this step fails and the original Issue stays open. Recheck the
   remaining evidence and confirm that no acceptance item has a **Fail**
   result.
3. After Issue-body write authorization is granted, check only the verified
   **Pass** item. Leave the other boxes unchecked and append
   `Not run: unavailable environment; residual risk: platform behavior remains unverified; follow-up #<n>.`
   and
   `Not applicable: internal tooling has no user-visible effect.` to their
   respective items.
4. After Issue-comment write authorization is granted, publish the separate
   resolution comment. Its **Pass** section cites the exact check command and
   result; **Fail** says `None`; **Not run** names the unavailable smoke test,
   its residual risk, and the follow-up Issue; **Not applicable** gives the
   release-note reason.
5. Run `gh issue view <n> --json body,state,comments` again. Confirm that the
   Pass box is checked, the Not applicable reason is present, the unchecked
   Not run item states its reason and residual risk and links to its
   follow-up, and the comment contains all four states. If not, stop without
   closing.
6. Only after the readback and separate close authorization, close the Issue.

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
