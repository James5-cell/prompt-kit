#!/usr/bin/env bash
#
# run-deepseek-free-worker.sh
#
# Launch the free DeepSeek coding worker (model: workbuddy-ai/deepseek-v4.1-flash,
# provider: magpie) through the Codex CLI in non-interactive `exec` mode.
#
# Usage:
#   scripts/run-deepseek-free-worker.sh <task-file> [report-file]
#
#   <task-file>    Required. Path to a text/markdown file holding the worker prompt.
#   [report-file]  Optional. Where to write the agent's final message.
#                  Defaults to a gitignored path under .codex-free-worker/runs/.
#
# Artifacts (all created with 0600 permissions via umask):
#   <report-file>         Final agent message (codex -o).
#   <report-file>.jsonl   Full --json event stream (stdout log).
#   <report-file>.err     stderr log.
#
# The task file is the only thing passed to the model. This script never echoes
# environment variables, credentials, or config contents.

set -euo pipefail
umask 077

readonly MODEL="workbuddy-ai/deepseek-v4.1-flash"
readonly PROVIDER="magpie"

usage() {
  cat >&2 <<'EOF'
Usage: scripts/run-deepseek-free-worker.sh <task-file> [report-file]

  <task-file>    Path to a text/markdown file with the worker task prompt.
  [report-file]  Optional output path for the final agent message.
EOF
}

if [[ $# -lt 1 || $# -gt 2 ]]; then
  usage
  exit 64
fi

readonly TASK_FILE="$1"
if [[ ! -f "$TASK_FILE" ]]; then
  echo "error: task file not found: $TASK_FILE" >&2
  exit 66
fi

readonly SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

if [[ $# -eq 2 ]]; then
  readonly REPORT_FILE="$2"
else
  readonly RUN_DIR="$REPO_ROOT/.codex-free-worker/runs"
  mkdir -p "$RUN_DIR"
  TASK_SLUG="$(basename "$TASK_FILE" | tr -c '[:alnum:]._-' '-' | cut -c1-60)"
  readonly REPORT_FILE="$RUN_DIR/${TASK_SLUG%.*}-$(date +%Y%m%dT%H%M%S).md"
fi

mkdir -p "$(dirname "$REPORT_FILE")"

readonly JSON_LOG="${REPORT_FILE}.jsonl"
readonly ERR_LOG="${REPORT_FILE}.err"

echo "repo:   $REPO_ROOT"
echo "task:   $TASK_FILE"
echo "model:  $MODEL"
echo "report: $REPORT_FILE"

set +e
codex exec \
  --ephemeral \
  -C "$REPO_ROOT" \
  -m "$MODEL" \
  -c "model_provider=\"$PROVIDER\"" \
  -c 'model_reasoning_effort="high"' \
  -c 'approval_policy="never"' \
  -s danger-full-access \
  --json \
  -o "$REPORT_FILE" \
  - < "$TASK_FILE" \
  > "$JSON_LOG" 2> "$ERR_LOG"
readonly STATUS=$?
set -e

echo "exit:   $STATUS"
echo "log:    $JSON_LOG"
echo "stderr: $ERR_LOG"
if [[ -f "$REPORT_FILE" ]]; then
  echo "report lines: $(wc -l < "$REPORT_FILE" | tr -d ' ')"
fi

exit "$STATUS"
