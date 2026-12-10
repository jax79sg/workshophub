# PreToolUse on Bash
# PostToolUse on Write|Edit
CMD=$(jq -r '.tool_input.command // empty')
FILE=$(jq -r '.tool_input.file_path // empty')
[[ -n "$FILE" ]] && npx prettier --write "$FILE"
if [[ "$CMD" =~ git[[:space:]]+push ]] && [[ "$CMD" =~
(^|[[:space:]:+])main([[:space:]]|$) ]]; then
>/dev/null 2>&1
echo "Direct push to main is blocked. Push a branch and
open a PR." >&2
exit 0
exit 2
fi
exit 0
