#!/usr/bin/env python3
"""Exercise internal fragment (anchor) checks through the full Jekyll site check.

Each case builds an isolated Jekyll source with site.sh. Valid same-page and
cross-page fragments (static ids, legacy a[name], kramdown heading ids,
percent-encoding, query, directory/index.html, /log and absolute site URLs)
pass; missing, renamed or ambiguous targets make site.sh exit 1 with
file:line and the id. Ids created by post-toc.js are listed for the browser
TOC check instead of being guessed. External sites are never fetched.
"""
from pathlib import Path
import shutil
import subprocess
import tempfile

check = Path(__file__).with_name('site.sh').resolve()

INDEX = '''<!doctype html><html><body>
<h2 id="intro">Intro</h2><a name="legacy"></a><h2 id="café">Café</h2>
<p>
<a href="#">empty fragment: top of page</a>
<a href="#top">top</a>
<a href="#:~:text=Intro">text directive</a>
<a href="#intro">same page</a>
<a href="#legacy">legacy name</a>
<a href="#caf%C3%A9">percent-encoded</a>
<a href="/log/#intro">root with /log</a>
<a href="dir/#deep">relative directory</a>
<a href="/log/dir/index.html?view=1#deep">index.html with query</a>
<a href="https://h0bb3.github.io/log/dir/#deep">absolute site URL</a>
<a href="/log/page.html#hello-world">kramdown heading id</a>
<a href="/log/toc.html#section-generated">id from post-toc.js</a>
<a href="https://example.com/elsewhere#not-fetched">external</a>
EXTRA
</p></body></html>
'''
BASE = {
    '_config.yml': 'url: https://h0bb3.github.io\nbaseurl: /log\n',
    'dir/index.html': '<!doctype html><p id="deep">Deep</p>\n',
    'page.md': '---\ntitle: Page\n---\n\n## Hello world\n\nText.\n',
    'toc.html': '<!doctype html><script defer src="/log/assets/js/post-toc.js"></script>'
                '<div class="prose"><h2>Generated</h2></div>\n',
    'assets/js/post-toc.js': '// fixture\n',
    'dup.html': '<!doctype html>\n<h2 id="dup">One</h2>\n<h2 id="dup">Two</h2>\n<p id="single">x</p>\n',
}
CASES = [
    ('missing same page', '<a href="#nope">x</a>', "index.html:17: href='#nope': missing anchor in index.html"),
    ('missing other page', '<a href="/log/dir/#nope">x</a>', "index.html:17: href='/log/dir/#nope': missing anchor in dir/index.html"),
    ('renamed heading', '<a href="page.html#old-heading">x</a>', "index.html:17: href='page.html#old-heading': missing anchor in page.html"),
    ('ambiguous id', '<a href="/log/dup.html#dup">x</a>', "index.html:17: href='/log/dup.html#dup': ambiguous anchor id 'dup' at lines 2, 3 in dup.html"),
    ('section id without post-toc.js', '<a href="/log/dup.html#section-one">x</a>',
     "index.html:17: href='/log/dup.html#section-one': missing anchor in dup.html"),
    ('legacy name is a only', '<span name="legacy2"></span><a href="#legacy2">x</a>', "href='#legacy2': missing anchor in index.html"),
]


def write(root, extra):
    if root.exists():
        shutil.rmtree(root)
    for name, text in {**BASE, 'index.html': INDEX.replace('EXTRA', extra)}.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text)


with tempfile.TemporaryDirectory(prefix='log-site-anchors-') as temporary:
    source = Path(temporary) / 'source'
    write(source, '<a href="/log/dup.html#single">unique id beside a duplicate</a>')
    result = subprocess.run([str(check), str(source)], text=True, capture_output=True)
    assert result.returncode == 0, result.stdout + result.stderr
    assert '1 left to the browser TOC check' in result.stdout, result.stdout
    assert "BROWSER-TOC index.html:15: href='/log/toc.html#section-generated'" in result.stdout, result.stdout
    assert 'example.com' not in result.stdout
    print('PASS: valid fragments pass; the post-toc.js id is listed for the browser check.')
    for name, extra, expected in CASES:
        write(source, extra)
        result = subprocess.run([str(check), str(source)], text=True, capture_output=True)
        assert result.returncode == 1, (name, result.stdout + result.stderr)
        errors = [line for line in result.stdout.splitlines() if line.startswith('ERROR ')]
        assert any(expected in line for line in errors), (name, expected, errors)
        print(f'PASS {name}: site.sh exit 1; {next(line for line in errors if expected in line)}')
