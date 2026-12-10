#!/usr/bin/env bash
# REASONS-Canvas linter: checks that every spdd/prompt/*.md file contains
# all 7 REASONS sections (Requirements, Entities, Approach, Structure,
# Operations, Norms, Safeguards), each with non-empty content.
#
# Usage: scripts/reasons-lint.sh [file-or-glob ...]
# With no arguments, lints every file in spdd/prompt/*.md.

set -euo pipefail

FAIL=0

SECTIONS=(
  "Requirements"
  "Entities"
  "Approach"
  "Structure"
  "Operations"
  "Norms"
  "Safeguards"
)

echo "=== REASONS-Canvas Lint ==="

if [ "$#" -gt 0 ]; then
  FILES=("$@")
else
  FILES=(spdd/prompt/*.md)
fi

if [ ! -e "${FILES[0]}" ]; then
  echo "SKIP: no prompt files found in spdd/prompt/"
  exit 0
fi

for file in "${FILES[@]}"; do
  if [ ! -f "$file" ]; then
    echo "FAIL [$file] File not found"
    FAIL=1
    continue
  fi

  echo ""
  echo "▶ $file"

  for section in "${SECTIONS[@]}"; do
    heading="## $section"

    if ! grep -qF "$heading" "$file"; then
      echo "  FAIL: missing section '$heading'"
      FAIL=1
      continue
    fi

    # Extract content between this heading and the next "## " heading (or EOF),
    # then check whether anything non-blank remains.
    content=$(awk -v h="$heading" '
      BEGIN { found=0; capturing=0 }
      index($0, h) == 1 { capturing=1; found=1; next }
      capturing && /^## / { capturing=0 }
      capturing { print }
    ' "$file")

    if [ -z "$(echo "$content" | tr -d '[:space:]')" ]; then
      echo "  FAIL: section '$heading' is empty"
      FAIL=1
    else
      echo "  PASS: '$heading' present and populated"
    fi
  done
done

echo ""
if [ "$FAIL" -eq 0 ]; then
  echo "REASONS-Canvas lint passed."
  exit 0
else
  echo "REASONS-Canvas lint failed — one or more prompt files are missing or have empty sections."
  exit 1
fi
