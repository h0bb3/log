#!/usr/bin/env bash
set -euo pipefail

check_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
export BUNDLE_GEMFILE="$check_dir/../../Gemfile"
export BUNDLE_FROZEN=true
# Resolve the executable from the locked bundle, even without gem bin on PATH.
exec ruby -rbundler/setup -e 'load Gem.bin_path("jekyll", "jekyll")' -- "$@"
