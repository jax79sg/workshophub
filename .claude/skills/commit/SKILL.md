---
name: commit
description: Review staged/unstaged changes, draft a conventional commit message prefixed with the branch's WH-# issue id, confirm with the user, and commit (no push). Use when the user asks to "commit", "commit this", or "/commit".
---

# Commit

Create a single local commit for the current changes on a feature branch. This skill never pushes and never bypasses hooks.

## Steps

1. **Refuse on `main`.** Run `git branch --show-current`. If it is `main` (or `master`), stop immediately and tell the user to create/switch to a feature branch first. Do not proceed with any of the steps below.

2. **Show the current state.** Run `git status` and a short diff summary (`git diff --stat` and `git diff --cached --stat`) so the user can see what would be committed. If there are no changes at all (staged or unstaged), say so and stop.

3. **Determine the issue id.** Look at the branch name (from step 1) for a `WH-<number>` pattern (case-insensitive, e.g. `feature/WH-2-registration`, `wh-12-fix-x`). Normalize it to uppercase (`WH-2`).
   - If found, use it as the commit message prefix.
   - If not found, ask the user directly: "I couldn't find a WH-# issue id in the branch name — what issue is this for?" Do not guess or invent one. If the user says there isn't one, proceed without a prefix.

4. **Draft a conventional commit message.** Use the format:
   ```
   <WH-#> <type>(<scope>): <short summary>
   ```
   - `<type>` is one of `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `style`, `perf`, based on the actual diff content — don't default to `feat` for everything.
   - `<scope>` is optional, inferred from the changed area (e.g. `api`, `app`, `prisma`) when it's unambiguous.
   - Keep the summary imperative and concise (similar to this repo's existing commit log style — check `git log --oneline -10` if unsure).
   - Omit the `WH-#` prefix entirely if step 3 concluded there isn't one.

5. **Confirm with the user before committing.** Present the exact draft commit message and the list of files that would be included. Wait for explicit confirmation or edits. Do not commit on an assumed "yes."

6. **Stage relevant files if needed.** If there are unstaged changes relevant to this commit that aren't yet staged, stage them explicitly by path (`git add <specific files>`) — never `git add -A` or `git add .` blindly. Double-check nothing unexpected (stray build output, `.env`, credentials, unrelated files) is about to be staged; if anything looks suspicious, flag it to the user instead of staging it.

7. **Scan for secrets before committing.** Review the staged diff content for anything that looks like a credential, API key, token, or private key — even in a file whose name looks innocuous. If found, stop and tell the user; do not commit.

8. **Commit.** Run `git commit -m "<confirmed message>"` using the exact message the user approved (use a heredoc for multi-line messages). Never pass `--no-verify`, `--no-gpg-sign`, or skip hooks in any way. If a pre-commit/pre-push hook fails, report the failure to the user and stop — do not retry with hooks bypassed.

9. **Stop after committing.** Confirm the commit succeeded (`git log -1 --oneline` or similar) and report it to the user. Do not run `git push` or any remote operation — that's outside this skill's scope.

## Hard constraints

- Never commit on `main`/`master`.
- Never use `git add -A` / `git add .` — stage specific paths only.
- Never commit if a secret-looking value is detected in the diff.
- Never use `--no-verify`, `--no-gpg-sign`, or any other hook-skipping flag.
- Never push, amend a previous commit, or touch remotes.
- Never invent a `WH-#` id — ask if it's not derivable from the branch name.
