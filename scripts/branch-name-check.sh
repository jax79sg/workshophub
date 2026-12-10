#!/usr/bin/env bash
# Branch naming sensor: checks that the current git branch follows the
# WorkshopHub convention wh-<issue-number>-<kebab-case-description>
# (e.g. wh-117-employee-can-register), as documented in
# .claude/commands/kickoff.md. The protected base branches main/master
# are exempt, since they are not feature branches.
#
# Usage: scripts/branch-name-check.sh [branch-name]
# With no arguments, checks the current git branch (git rev-parse --abbrev-ref HEAD).

set -euo pipefail

FAIL=0

PATTERN='^wh-[0-9]+-[a-z0-9]+(-[a-z0-9]+)*$'

echo "=== Branch Name Check ==="

if [ "$#" -gt 0 ]; then
  BRANCH="$1"
else
  BRANCH=$(git rev-parse --abbrev-ref HEAD)
fi

echo ""
echo "▶ $BRANCH"

if [ "$BRANCH" = "main" ] || [ "$BRANCH" = "master" ]; then
  echo "  PASS: '$BRANCH' is a protected base branch, naming convention not required"
elif [[ "$BRANCH" =~ $PATTERN ]]; then
  echo "  PASS: '$BRANCH' matches required pattern wh-<issue-number>-<kebab-case-description>"
else
  echo "  FAIL: Branch name '$BRANCH' does not match required pattern wh-<issue-number>-<kebab-case-description>, e.g. wh-2-employee-can-register"
  FAIL=1
fi

echo ""
if [ "$FAIL" -eq 0 ]; then
  echo "Branch name check passed."
  exit 0
else
  echo "Branch name check failed — rename the branch to match wh-<issue-number>-<kebab-case-description>."
  exit 1
fi
