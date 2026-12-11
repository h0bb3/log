#!/usr/bin/env bash
# Prove that a failing browser assertion survives the runner and a tee pipe,
# and that its log and screenshot are kept. Runs the deliberately failing
# selftest-fail suite exactly as CI does (bash -eo pipefail ... | tee).
set -uo pipefail
check_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
out=$(mktemp -d "${TMPDIR:-/tmp}/log-browser-selftest.XXXXXX")
trap 'rm -rf -- "$out"' EXIT
BROWSER_ARTIFACTS="$out/artifacts" bash -eo pipefail -c '"$1" selftest-fail | tee "$2"' _ \
  "$check_dir/browser.sh" "$out/console.txt" > /dev/null
status=$?
problems=()
[ "$status" -eq 1 ] || problems+=("runner piped through tee exited $status, expected 1")
grep -q 'SELFTEST deliberate browser assertion' "$out/artifacts/selftest-fail.log" 2>/dev/null ||
  problems+=("selftest-fail.log lacks the assertion message")
grep -q '^FAIL selftest-fail exit 1 ' "$out/artifacts/summary.txt" 2>/dev/null ||
  problems+=("summary.txt does not record the failure")
grep -q 'SELFTEST deliberate browser assertion' "$out/console.txt" ||
  problems+=("console output lacks the failing log tail")
python3 - "$out/artifacts/selftest-fail/selftest.png" <<'PY' || problems+=("screenshot missing or not a PNG")
import sys
with open(sys.argv[1], 'rb') as f:
    assert f.read(8) == b'\x89PNG\r\n\x1a\n'
PY
if [ ${#problems[@]} -gt 0 ]; then
  printf 'FAIL %s\n' "${problems[@]}"
  exit 1
fi
echo 'PASS: the failing browser assertion gave exit 1 through tee; log, summary and screenshot were kept.'
