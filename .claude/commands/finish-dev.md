---
description: Finish a dev cycle on a WorkshopHub issue — commit the current work and move its board status to "In Review"
allowed-tools: AskUserQuestion, Bash, mcp__github__issue_read, mcp__github__issue_write
argument-hint: [issue-number-or-WH-id]
---

# Finish Dev

End-of-cycle counterpart to `/kickoff`. Commit the current work on this branch and move the corresponding GitHub issue to "In Review" on the project board (https://github.com/orgs/dsta-tw-agentic/projects/6).

Repo: `dsta-tw-agentic/workshophub` (confirm with the user if this command is ever run from a different repo context).

## Steps

1. **Determine the issue.** Run `git branch --show-current` and extract the leading `wh-<number>` from the branch name (branches are named `wh-{id}-{desc}`, per `/kickoff`'s convention). If `$ARGUMENTS` is given, it takes precedence over the branch-derived id — but if both the branch and `$ARGUMENTS` yield an id and they disagree, warn the user about the mismatch and ask which one to use rather than silently picking one. If neither the branch nor `$ARGUMENTS` yields a confident issue number, use AskUserQuestion to ask the user directly. Do not guess: there are known duplicate issues across forks with identical `WH-#` titles (the same caution `/kickoff`'s step 1 calls out), so an unconfirmed guess risks transitioning the wrong card.

2. **Commit the work.** This mirrors the `commit` skill's discipline: refuse to commit if the current branch is `main`/`master`; run `git status` plus `git diff --stat` and `git diff --cached --stat` to show what would be committed; derive the `WH-#` prefix from the branch name (same as step 1); draft a conventional `<WH-#> <type>(<scope>): <summary>` commit message based on the actual diff content; present the draft message and file list and wait for explicit user confirmation before committing; stage only specific paths by name, never `git add -A` or `git add .`; scan the staged diff for anything that looks like a credential, API key, token, or private key and stop if found; commit with `git commit -m "<confirmed message>"` (heredoc for multi-line messages) and never pass `--no-verify`, `--no-gpg-sign`, or otherwise skip hooks; if a hook fails, report it and stop rather than retrying with hooks bypassed.

   Check both staged and unstaged state before concluding there is nothing to commit. If the working tree is genuinely clean (no staged or unstaged changes — for example because the commit already happened earlier in the session), say so explicitly and move on to step 3 rather than treating it as a failure.

3. **Move the issue to "In Review" on the project board.** First call `mcp__github__issue_read` with `method: "get"` for the confirmed issue number to read its current board status (the same custom "Status" field `/kickoff` uses, with values like `Backlog`, `Todo`, `In Progress`, `In Review`, `Done`). Report the current status to the user. If it is **not** currently "In Progress" (e.g. already "In Review", already "Done", or still "Todo"), warn the user about this and ask whether to proceed anyway rather than silently re-transitioning or silently refusing. Once confirmed, call `mcp__github__issue_write` with `method: "update"` and `issue_fields` set to move the Status field to `In Review` (`field_name: "Status"`, `field_option_name: "In Review"`), mirroring `/kickoff`'s step 4 pattern. If the field name/options don't match what's returned, ask the user to confirm the exact field/option name before writing.

4. **Confirm and stop.** Report: the commit made (its message and hash), or "no commit needed" if the tree was already clean; the issue number, its Status before and after this command; and the issue URL. Do not push, do not open a pull request, and do not perform any further git or GitHub operations — this command's scope ends at commit + status transition.

## Constraints

- Never guess which GitHub issue number a `WH-#` id refers to when ambiguous — ask.
- Never commit on `main`/`master`.
- Never use `git add -A` / `git add .` — stage specific paths only.
- Never bypass hooks (`--no-verify`, `--no-gpg-sign`, or any other hook-skipping flag).
- Never push or open a pull request as part of this command.
- Never silently skip the commit step just because nothing is staged — explicitly check both staged and unstaged state before concluding there is nothing to commit.
- Never transition the Status field without reading current status first and surfacing it to the user if it's unexpected (already "In Review", already "Done", still "Todo", etc.).
