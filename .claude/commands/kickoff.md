---
description: Kick off work on a WorkshopHub issue — read it, move/comment on its board status, save the story locally, and create a branch
allowed-tools: AskUserQuestion, Bash, mcp__github__issue_read, mcp__github__issue_write
argument-hint: <issue-number-or-WH-id>
---

# Kickoff

Start work on a single GitHub issue from the WorkshopHub project board (https://github.com/orgs/dsta-tw-agentic/projects/6): read it, update its board status (or note an existing attempt), save it locally, and create a feature branch.

Repo: `dsta-tw-agentic/workshophub` (confirm with the user if this command is ever run from a different repo context).

## Steps

1. **Identify the issue.** If `$ARGUMENTS` gives an issue number, use it directly. If it gives a `WH-#` id instead, or nothing at all, and there's ambiguity about which exact GitHub issue number that maps to (there are known duplicate issues across forks with identical `WH-#` titles), use AskUserQuestion to have the user confirm the exact issue number. Do not guess a number when more than one issue shares the same title.

2. **Read the issue.** Call `mcp__github__issue_read` with `method: "get"` for the confirmed issue number. Also check labels via `method: "get_labels"` if useful for status context.

3. **Determine current board status.** Status on this project board is a custom "Status" field (e.g. `Backlog`, `Todo`, `In Progress`, `In Review`, `Done`), not the issue's open/closed state. Look for status in the issue body/fields returned by `issue_read`. If the status cannot be determined confidently from the tool output, use AskUserQuestion to ask the user directly what the card's current status is rather than assuming.

4. **Transition or comment, based on status:**
   - If the issue is **not already "In Progress"**: use `mcp__github__issue_write` with `method: "update"` and `issue_fields` set to move the Status field to `In Progress` (`field_name: "Status"`, `field_option_name: "In Progress"`). If the field name/options don't match what's returned, ask the user to confirm the exact field/option name before writing.
   - If the issue **is already "In Progress"**: do not change status. Instead use `mcp__github__issue_write` with `method: "update"` and a `body`-less comment is not supported by `issue_write` — in that case use `mcp__github__issue_read`'s equivalent write path only if available, otherwise fall back to posting via `issue_write`'s comment-capable fields if present. If no comment capability exists on `issue_write` for this server, tell the user and ask how they'd like to proceed (e.g. note it manually) rather than silently skipping it.

5. **Save the story locally.** Write the issue's title and full body to `./stories/WH-<id>.md` (create `./stories/` if it doesn't exist), using the `WH-#` id if present in the title, otherwise the plain issue number. Include the issue URL at the top.

6. **Create and check out the branch.** Derive a short kebab-case description from the issue title (strip the `WH-#` prefix, lowercase, hyphenate, trim to a reasonable length — a handful of meaningful words, not the full sentence). Branch name format: `wh-{id}-{desc}`, e.g. `wh-2-employee-can-register`. Run:
   ```bash
   git checkout -b wh-{id}-{desc}
   ```
   Before branching, confirm the working tree is clean enough to switch branches safely (check `git status`); if there are uncommitted changes that would conflict, tell the user and ask how to proceed instead of forcing the checkout.

7. **Confirm and stop.** Report the final branch name you created and checked out, the status action taken (transitioned vs. commented), and the saved story path. Do not do any further work — no code changes, no pushing, no further git operations.

## Constraints

- Never guess which GitHub issue number a `WH-#` id refers to when duplicates exist — ask.
- Never assume a Status field value or option name without confirmation if the tool output is ambiguous.
- Never force a branch checkout over uncommitted work — ask first.
- Stop after branch creation and confirmation; do not start implementing the story in this command.
