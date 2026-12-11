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
    for name in ['search-index.json']:
        shutil.copyfile(repo / 'docs' / name, source / name)
    shutil.copyfile(repo / 'docs/_includes/search-text.html', source / '_includes/search-text.html')
    (source / '_config.yml').write_text('url: https://h0bb3.github.io\nbaseurl: /log\ntitle: Fixture\n', encoding='utf-8')
    cases = [
        ('2020-01-01-title', {'title': 'Räksmörgås &amp; motor', 'tags': ['svenska', 'graphics'], 'description': 'Café &amp; rendering'}, '''
<p>Visible &amp; useful &#x1F98B; text with inline <code>&lt;test&gt;</code>.</p>
<SCRIPT>window.SCRIPT_ONLY_UPPER = true;</SCRIPT>
<ScRiPt>window.SCRIPT_ONLY_MIXED = true;</ScRiPt>
<style>.STYLE_ONLY {display:none}</style>
<pre><code>CODE_ONLY\n''' + ('large code line\n' * 200) + '''</code></pre>
<PRE>CODE_ONLY_UPPER</PRE>
<figure class="cmp"><button data-src="DUPLICATED_DATA">COMPARE_ONLY</button><figcaption>COMPARE_CAPTION</figcaption></figure>
<!-- COMMENT_ONLY <pre> --><p>After comment.</p>
<p>Core<em>CAD</em> stays joined.</p><p>Block</p><p>boundary.</p>
<p>&lt;img src="https://search-fixture.invalid/leak"&gt;</p>
<!-- COMMENT_AT_END -->'''),
        ('2020-01-02-older', {'title': 'Older notes', 'tags': ['graphics'], 'description': 'Older description.'}, 'An ordinary introduction. ' * 35 + 'Räksmörgås motor deepmatch. ' + 'Some trailing text. ' * 15),
        ('2020-01-03-newer', {'title': 'Newest notes', 'tags': ['graphics'], 'description': 'Newer description.'}, 'An ordinary introduction. ' * 35 + 'Räksmörgås motor deepmatch. ' + 'Some trailing text. ' * 15),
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
    text = html.unescape(data['posts'][-1]['text'])
    assert 'Visible & useful 🦋 text with inline <test>.' in text, text
    assert 'CoreCAD stays joined.' in text and 'Block boundary.' in text and 'After comment.' in text, text
    assert '\n' not in text and '  ' not in text, text
    if args.output:
        args.output.write_text(raw, encoding='utf-8')
    print(f'PASS: published posts, URLs, Unicode/entities, inline/block boundaries and excluded script/code/comparison/draft data ({len(raw.encode())} bytes).')
