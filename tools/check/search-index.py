#!/usr/bin/env python3
"""Build the real Liquid index with isolated published/unpublished fixtures."""
import argparse
import html
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument('--output', type=Path, help='Optional JSON fixture for the browser check, outside the checkout')
args = parser.parse_args()
repo = Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory(prefix='log-search-index-') as temporary:
    source = Path(temporary) / 'source'
    (source / '_includes').mkdir(parents=True)
    (source / '_posts').mkdir()
    (source / '_drafts').mkdir()
    (source / '_data').mkdir()
    (source / '_data/series.yml').write_text('resan:\n  name: Resan & hem\n', encoding='utf-8')
    for name in ['search-index.json']:
        shutil.copyfile(repo / 'docs' / name, source / name)
    shutil.copyfile(repo / 'docs/_includes/search-text.html', source / '_includes/search-text.html')
    (source / '_config.yml').write_text('url: https://h0bb3.github.io\nbaseurl: /log\ntitle: Fixture\n', encoding='utf-8')
    cases = [
        ('2020-01-01-title', {'title': 'Räksmörgås &amp; motor', 'tags': ['svenska', 'graphics'], 'description': 'Café &amp; rendering', 'series': 'resan'}, '''
<p>Visible &amp; useful &#x1F98B; 🦋 text with inline <code>&lt;test&gt;</code>.</p>
<SCRIPT>window.SCRIPT_ONLY_UPPER = true;<h2>SCRIPT_HEADING</h2></SCRIPT>
<ScRiPt>window.SCRIPT_ONLY_MIXED = true;</ScRiPt>
<style>.STYLE_ONLY {display:none}</style>
<pre><code>CODE_ONLY\n<h2 id="code-heading">Code heading</h2>\n''' + ('large code line\n' * 200) + '''</code></pre>
<PRE>CODE_ONLY_UPPER</PRE>
<figure class="cmp"><h2 id="cmp-heading">CMP_HEADING</h2><button data-src="DUPLICATED_DATA">COMPARE_ONLY</button><figcaption>COMPARE_CAPTION</figcaption></figure>
<!-- COMMENT_ONLY <pre> <h2 id="comment-heading">Comment</h2> --><p>After comment.</p>
<nav><h2 id="nav-heading">Nav heading</h2></nav>
<figure><h2 id="fig-heading">Figure heading</h2><figcaption>Caption text.</figcaption></figure>
<h2 id="hidden-heading" hidden>Hidden heading</h2>
<h2 id="aria-hidden-heading" aria-hidden="true">Aria hidden heading</h2>
<h2>Heading without id</h2>
<h2 id="café">Café &amp; <code>c4</code></h2>
<p>Core<em>CAD</em> stays joined.</p><p>Block</p><p>boundary.</p>
<h3 id="sub-section">Sub section</h3>
<p>Deep under subsection.</p>
<h2 id="café">Duplicate id heading</h2>
<p>&lt;img src="https://search-fixture.invalid/leak"&gt;</p>
<!-- COMMENT_AT_END -->'''),
        ('2020-01-02-older', {'title': 'Older notes', 'tags': ['graphics'], 'description': 'Older description.', 'series': 'unregistered'}, 'An ordinary introduction. ' * 35 + '\n\n## Deep notes\n\nRäksmörgås motor deepmatch. ' + 'Some trailing text. ' * 15),
        ('2020-01-03-newer', {'title': 'Newest notes', 'tags': ['graphics'], 'description': 'Newer description.'}, '## Starting heading\n\n' + 'An ordinary introduction. ' * 35 + 'Räksmörgås motor deepmatch. ' + 'Some trailing text. ' * 15),
        ('2020-01-04-tags', {'title': 'Tagged post', 'tags': ['uniktagg', 'svenska'], 'description': 'Beskrivningsord and light.'}, 'A quiet lighthouse.'),
        ('2020-01-05-secret', {'title': 'UNPUBLISHED_SECRET', 'published': False}, 'Must not be indexed.'),
        ('2036-01-01-future', {'title': 'FUTURE_SECRET'}, 'Must not be indexed.'),
    ]
    for name, metadata, body in cases:
        front = '\n'.join(f'{key}: {json.dumps(value, ensure_ascii=False)}' for key, value in metadata.items())
        (source / '_posts' / (name + '.md')).write_text('---\n' + front + '\n---\n' + body, encoding='utf-8')
    (source / '_drafts/secret.md').write_text('---\ntitle: DRAFT_SECRET\n---\nInvisible draft.', encoding='utf-8')
    output = Path(temporary) / 'output'
    subprocess.run([str(repo / 'tools/check/jekyll.sh'), 'build', '--source', str(source), '--destination', str(output), '--baseurl', '/log', '--disable-disk-cache'], check=True)
    raw = (output / 'search-index.json').read_text(encoding='utf-8')
    data = json.loads(raw)
    assert data['version'] == 1 and len(data['posts']) == 4
    assert all(value not in raw for value in ['SCRIPT_ONLY', 'STYLE_ONLY', 'CODE_ONLY', 'COMPARE_ONLY', 'COMPARE_CAPTION', 'DUPLICATED_DATA', 'COMMENT_ONLY', 'COMMENT_AT_END', 'UNPUBLISHED_SECRET', 'FUTURE_SECRET', 'DRAFT_SECRET']), raw
    assert [entry['url'] for entry in data['posts']] == ['/log/2020/01/04/tags.html', '/log/2020/01/03/newer.html', '/log/2020/01/02/older.html', '/log/2020/01/01/title.html']
    assert [entry.get('series', '-') for entry in data['posts']] == ['-', '-', '-', 'resan']
    text = html.unescape(data['posts'][-1]['text'])
    assert 'Visible & useful 🦋 🦋 text with inline <test>.' in text, text
    assert 'CoreCAD stays joined.' in text and 'Block boundary.' in text and 'After comment.' in text, text
    assert '\n' not in text and '  ' not in text, text
    sections_title = data['posts'][-1]['sections']
    assert [(s[1], html.unescape(s[2])) for s in sections_title] == [('café', 'Café & c4'), ('sub-section', 'Sub section')], sections_title
    for at, sid, stitle in sections_title:
        assert data['posts'][-1]['text'][at:].startswith(stitle), (at, sid, stitle, data['posts'][-1]['text'][at:at + 30])
    sections_older = data['posts'][2]['sections']
    assert len(sections_older) == 1 and sections_older[0][1] == 'deep-notes' and sections_older[0][2] == 'Deep notes' and sections_older[0][0] > 0, sections_older
    sections_newer = data['posts'][1]['sections']
    assert sections_newer == [[0, 'starting-heading', 'Starting heading']], sections_newer
    assert data['posts'][0]['sections'] == [], data['posts'][0]['sections']
    if args.output:
        args.output.write_text(raw, encoding='utf-8')
    print(f'PASS: published posts, URLs, Unicode/entities, sections, inline/block boundaries and excluded script/code/comparison/draft data ({len(raw.encode())} bytes).')
