"""Verify the completed cases in a wasm-demos.mjs log, including partial runs."""
from collections import Counter
import json
import sys

# Independent of the runner so a skipped demo or scenario fails CI too.
demos = ("fireworks", "interference", "plazma", "random-noise")
common = (
    "cache", "before-load", "before-dom", "slow", "wasm-404", "wasm-abort",
    "js-404", "js-abort", "loader-404", "invalid-wasm", "timeout",
    "visibility", "hidden-load", "hidden-cancel",
    "motion-initial", "motion-loading", "motion-change", "motion-wasm-404",
)
expected = {(demo, scenario) for demo in demos for scenario in common}
expected.add(("interference", "aspect-ratio"))

seen = Counter()
failed = set()
with open(sys.argv[1], encoding="utf-8", errors="replace") as log:
    for line in log:
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue  # stderr diagnostics or a line interrupted by the timeout
        if not isinstance(row, dict) or row.get("result") not in ("PASS", "FAIL"):
            continue
        case = (row.get("demo"), row.get("scenario"))
        seen[case] += 1
        if row["result"] == "FAIL":
            failed.add(case)

print(f"wasm-demos completed {len(expected.intersection(seen))}/{len(expected)} cases, {len(failed)} failed")
problems = {
    "failed": failed,
    "missing": expected.difference(seen),
    "unexpected": set(seen).difference(expected),
    "duplicate": {case for case, count in seen.items() if count > 1},
}
for reason, cases in problems.items():
    if cases:
        print(f"{reason} " + ", ".join(sorted(f"{demo}/{scenario}" for demo, scenario in cases)))
sys.exit(1 if any(problems.values()) else 0)
