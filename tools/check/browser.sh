#!/usr/bin/env bash
# Run the browser suites against a real /log/ preview.
#
#   tools/check/browser.sh [suite...]        (default: every suite below)
#
# Suites: search (with tags, archive-filter and quick-jump) post-code (with post-anchors and post-copy-link)
# post-images-viewer (with post-image-copies, post-previews, project-images, play-card and media-budget) post-toc (with reading-path and reading-details) post-series (with
# read-next) post-print comments not-found a11y comparisons wasm-demos, plus selftest-fail
# (a deliberately failing fixture) and reading-engines (Playwright), both opt-in.
# Needs the locked Ruby bundle (README), Node 22.12+ with
# `npm ci --prefix tools/check`, Python 3 with PyMuPDF for post-print, and
# Chromium at $CLIFFWING_CHROMIUM (default /usr/bin/chromium).
#
# Environment:
#   BROWSER_ARTIFACTS  logs, screenshots, PDFs and summary.txt (default $TMPDIR/log-browser)
#   BROWSER_PORT       port of this script's own preview server (default 18780)
#   BROWSER_TIMEOUT    seconds per suite before it is killed (default 900)
#   BROWSER_PREVIEW    an already built preview directory containing log/; skips the build
#
# Every suite's output goes straight to its own log file (no pipe can hide an
# exit status); the script exits 1 if any suite failed or timed out, 2 if the
# preview could not be built or served.
set -uo pipefail

check_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd -- "$check_dir/../.." && pwd)
artifacts=${BROWSER_ARTIFACTS:-${TMPDIR:-/tmp}/log-browser}
port=${BROWSER_PORT:-18780}
limit=${BROWSER_TIMEOUT:-900}
all=(search post-code post-images-viewer post-toc post-series post-print comments not-found a11y comparisons wasm-demos)
suites=("$@")
[ ${#suites[@]} -gt 0 ] || suites=("${all[@]}")

mkdir -p "$artifacts"
artifacts=$(cd -- "$artifacts" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/log-browser-work.XXXXXX")
server=
cleanup() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null; wait "$server" 2>/dev/null; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

reachable() {
  python3 - "$1" <<'PY'
import sys, urllib.request
try:
    urllib.request.urlopen(sys.argv[1], timeout=2)
except Exception:
    sys.exit(1)
PY
}

base="http://127.0.0.1:$port/log/"
preview=${BROWSER_PREVIEW:-$work/preview}
if [ -z "${BROWSER_PREVIEW:-}" ]; then
  if ! "$check_dir/jekyll.sh" build --source "$repo/docs" --destination "$preview/log" \
      --baseurl /log --disable-disk-cache > "$artifacts/jekyll.log" 2>&1; then
    echo "FAIL preview build; see $artifacts/jekyll.log"; tail -20 "$artifacts/jekyll.log"; exit 2
  fi
fi
if reachable "$base"; then
  echo "FAIL port $port already serves something; set BROWSER_PORT"; exit 2
fi
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$preview" > "$artifacts/http.log" 2>&1 &
server=$!
for _ in $(seq 50); do reachable "$base" && break; sleep 0.2; done
if ! reachable "$base"; then
  echo "FAIL preview server on $base; see $artifacts/http.log"; exit 2
fi

node_suite() {  # node_suite SCRIPT [ARGS...]: one browser run, bounded by the timeout
  timeout --kill-after=15 "$limit" node "$check_dir/$1" "${@:2}"
}

media_budget() {
  node_suite media-network.mjs "$base" --budget "$check_dir/media-budget.json" > "$1/media-budget.json"
}

run() {
  local name=$1 out="$artifacts/$1"
  mkdir -p "$out"
  case $name in
    search)
      python3 "$check_dir/search-index.py" --output "$out/search-fixture.json" &&
      SEARCH_FIXTURE_INDEX="$out/search-fixture.json" SEARCH_SCREENSHOT_DIR="$out" node_suite search.mjs "$base" &&
      TAGS_SCREENSHOT_DIR="$out/tags" node_suite tags.mjs "$base" &&
      ARCHIVE_SCREENSHOT_DIR="$out/archive-filter" node_suite archive-filter.mjs "$base" &&
      JUMP_SCREENSHOT_DIR="$out/quick-jump" node_suite quick-jump.mjs "$base" ;;
    archive-filter) ARCHIVE_SCREENSHOT_DIR="$out" node_suite archive-filter.mjs "$base" ;;
    quick-jump) JUMP_SCREENSHOT_DIR="$out" node_suite quick-jump.mjs "$base" ;;
    tags) TAGS_SCREENSHOT_DIR="$out" node_suite tags.mjs "$base" ;;
    post-code)  # also section links (t343) and article Copy link (t1284): article tools that copy
      CODE_SCREENSHOT_DIR="$out" node_suite post-code.mjs "$base" &&
      ANCHOR_SCREENSHOT_DIR="$out/anchors" node_suite post-anchors.mjs "$base" &&
      COPY_LINK_SCREENSHOT_DIR="$out/copy-link" node_suite post-copy-link.mjs "$base" ;;
    post-anchors) ANCHOR_SCREENSHOT_DIR="$out" node_suite post-anchors.mjs "$base" ;;
    post-copy-link) COPY_LINK_SCREENSHOT_DIR="$out" node_suite post-copy-link.mjs "$base" ;;
    post-images-viewer)  # also the homepage's project tiles (t958): both check lazy image delivery and geometry
      VIEWER_SCREENSHOT_DIR="$out" node_suite post-images-viewer.mjs "$base" &&
      COPIES_SCREENSHOT_DIR="$out/copies" node_suite post-image-copies.mjs "$base" &&
      PREVIEW_SCREENSHOT_DIR="$out/previews" node_suite post-previews.mjs "$base" &&
      PROJECT_SCREENSHOT_DIR="$out/projects" node_suite project-images.mjs "$base" &&
      PLAY_CARD_SCREENSHOT_DIR="$out/play-card" node_suite play-card.mjs "$base" &&
      media_budget "$out" ;;
    post-previews) PREVIEW_SCREENSHOT_DIR="$out" node_suite post-previews.mjs "$base" ;;
    post-image-copies) COPIES_SCREENSHOT_DIR="$out" node_suite post-image-copies.mjs "$base" ;;
    play-card) PLAY_CARD_SCREENSHOT_DIR="$out" node_suite play-card.mjs "$base" ;;
    media-budget) media_budget "$out" ;;
    project-images) PROJECT_SCREENSHOT_DIR="$out" node_suite project-images.mjs "$base" ;;
    post-toc)  # also a reader's path through the site (t1500): tables on a phone, Top, search, home figures, Back in the viewer;
               # and the smaller things on that path (t1509): a still page on load, the date line, Read next, project texts, touch targets
      TOC_SCREENSHOT_DIR="$out" node_suite post-toc.mjs "$base" &&
      READING_PATH_SCREENSHOT_DIR="$out/reading-path" node_suite reading-path.mjs "$base" &&
      READING_DETAILS_SCREENSHOT_DIR="$out/reading-details" node_suite reading-details.mjs "$base" ;;
    reading-engines) ENGINE_SHOTS="${ENGINE_SHOTS:-$out}" node_suite reading-engines.mjs "$base" ;;
    reading-path) READING_PATH_SCREENSHOT_DIR="$out" node_suite reading-path.mjs "$base" ;;
    reading-details) READING_DETAILS_SCREENSHOT_DIR="$out" node_suite reading-details.mjs "$base" ;;
    post-series)  # also Read next: both are the article footer's navigation
      python3 "$check_dir/post-series.py" &&
      python3 "$check_dir/read-next.py" &&
      SERIES_SCREENSHOT_DIR="$out" node_suite post-series.mjs "$base" &&
      READ_NEXT_SCREENSHOT_DIR="$out/read-next" node_suite read-next.mjs "$base" ;;
    post-print)
      PRINT_ARTIFACT_DIR="$out" node_suite post-print.mjs "$base" &&
      python3 "$check_dir/post-print-pdf.py" "$out" ;;
    comments) COMMENTS_SCREENSHOT_DIR="$out" node_suite comments.mjs "$base" ;;
    not-found) NOT_FOUND_SCREENSHOT="$out/not-found.png" node_suite not-found.mjs --site-dir "$preview/log" ;;
    a11y)
      A11Y_REPORT_DIR="$out" node_suite a11y.mjs "$base" &&
      node_suite reflow.mjs "$base" &&
      THEME_SCREENSHOT_DIR="$out/theme" node_suite theme-toggle.mjs "$base" &&
      SITE_KEYS_SCREENSHOT_DIR="$out/site-keys" node_suite site-keys.mjs "$base" &&
      BACK_TO_TOP_SCREENSHOT_DIR="$out/back-to-top" node_suite back-to-top.mjs "$base" ;;
    theme-toggle) THEME_SCREENSHOT_DIR="$out" node_suite theme-toggle.mjs "$base" ;;
    site-keys) SITE_KEYS_SCREENSHOT_DIR="$out" node_suite site-keys.mjs "$base" ;;
    back-to-top) BACK_TO_TOP_SCREENSHOT_DIR="$out" node_suite back-to-top.mjs "$base" ;;
    comparisons)  # switchers, then Copy link (t327)
      COMPARE_SCREENSHOT_DIR="$out" node_suite comparisons.mjs "$base" &&
      COMPARE_LINK_SCREENSHOT_DIR="$out/links" node_suite compare-links.mjs "$base" ;;
    wasm-demos) WASM_SCREENSHOT_DIR="$out" node_suite wasm-demos.mjs "${base}assets/wasm-demos/" ;;
    selftest-fail) SELFTEST_SCREENSHOT_DIR="$out" node_suite browser-selftest.mjs "$base" ;;
    *) echo "unknown suite $name"; return 2 ;;
  esac
}

failed=0
: > "$artifacts/summary.txt"
for name in "${suites[@]}"; do
  started=$SECONDS
  run "$name" > "$artifacts/$name.log" 2>&1
  status=$?
  if [ "$name" = wasm-demos ]; then
    # Count completed cases even on a timeout, preserving the original exit code.
    if ! python3 "$check_dir/wasm-results.py" "$artifacts/$name.log" | tee -a "$artifacts/summary.txt"; then
      [ "$status" -ne 0 ] || status=1
    fi
  fi
  seconds=$((SECONDS - started))
  if [ "$status" -eq 0 ]; then result=PASS; else result=FAIL; failed=1; fi
  [ "$status" -eq 124 ] || [ "$status" -eq 137 ] && result="FAIL (timeout ${limit}s)"
  echo "$result $name exit $status ${seconds}s" | tee -a "$artifacts/summary.txt"
  [ "$status" -eq 0 ] || tail -25 "$artifacts/$name.log"
done
echo "Artifacts: $artifacts"
exit "$failed"
