# [log](https://h0bb3.github.io/log/)

## Site checks

From a clean clone, install Ruby **3.3.14** (also in `.ruby-version`), Bash,
Python 3.9+ and a C/C++ toolchain for native gems. Then run from the repo root:

```sh
gem install bundler -v 2.5.22 --no-document
export BUNDLE_PATH="${XDG_CACHE_HOME:-$HOME/.cache}/h0bb3-log/bundle"
BUNDLE_FROZEN=true bundle _2.5.22_ install
tools/check/site.sh
python3 tools/check/site-srcset.py
python3 tools/check/site-comparisons.py
python3 tools/check/post-images.py
python3 tools/check/site-metadata.py
python3 tools/check/site-search-index.py
python3 tools/check/site-anchors.py
python3 tools/check/feed-content-fixtures.py
```

`Gemfile.lock` fixes the validation dependencies. `tools/check/jekyll.sh` always
uses that bundle, including when a fixture supplies a different source folder to
`site.sh`. Broken local links or anchors, duplicate `comments_id` values or invalid
`feed.xml`/`sitemap.xml`/canonical/`og:image` metadata exit 1. The same check
compares `search-index.json` with the full published archive. Each article
needs one row with its built URL, date and tags, including posts older than
the feed limit. Builds use a temporary directory removed on exit. Dependencies
stay outside the checkout with the command above. Keep `BUNDLE_PATH` exported
in later shells.

For browser checks, keep the same Ruby environment and build a preview outside
the checkout:

```sh
tools/check/jekyll.sh build --source docs --destination /tmp/log-preview/log --baseurl /log --disable-disk-cache
python3 -m http.server 8765 --bind 127.0.0.1 --directory /tmp/log-preview
```

In another terminal, `npm ci --prefix tools/check` installs the locked browser
test driver (Node 22.12+). `tools/check/browser.sh` builds that preview, serves it
on its own port and runs the browser suites. Logs, counts and screenshots go to
`$BROWSER_ARTIFACTS` (default `/tmp/log-browser`).

- `tools/check/browser.sh comments` runs the comment checks with simulated GitHub
  responses. Read individual results in `comments.log` and find screenshots in
  `comments/`.
- `tools/check/browser.sh wasm-demos` checks all four demos against the built
  `/log/assets/wasm-demos/`.

### WebKit and Firefox

The optional reader check uses the same Ruby and Node setup. Install the two
browsers once using the Playwright version locked in this repository. On Linux
the browsers also need their runtime libraries and H.264 playback support.

```sh
tools/check/node_modules/.bin/playwright-core install webkit firefox
```

Build and run all four reader checks locally with one command.

```sh
tools/check/browser.sh reading-engines
```

To test an existing deployment, include the trailing slash.

```sh
node tools/check/reading-engines.mjs https://h0bb3.github.io/log/
```

See [AGENTS.md](AGENTS.md) for individual browser checks and `CLIFFWING_CHROMIUM`.
The Actions **Site checks** job runs the build, link and fixture checks on pushes
and pull requests without a browser or GPU.
GitHub Pages continues to publish `docs/` using its existing build service.

## License

[CC0 1.0](LICENSE). Not for `docs/assets/thesis/`: the two pages there are GPL version 3, since their methods are
ported from [s4rdm3x](https://github.com/h0bb3/s4rdm3x) and Weka. [licenses.txt](docs/assets/thesis/licenses.txt) has all the texts.
