#!/usr/bin/env python3
"""Exercise the real series include/layout, including permissive preview builds."""
from html.parser import HTMLParser
from pathlib import Path
import json
import shutil
import subprocess
import tempfile

repo = Path(__file__).resolve().parents[2]

class Series(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = False
        self.present = False
        self.links = []
        self.text = ''
        self.details = 0
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'nav' and attrs.get('class') == 'post-series':
            self.present = self.active = True
        if self.active:
            if tag == 'a': self.links.append(attrs)
            if tag == 'details': self.details += 1
    def handle_endtag(self, tag):
        if tag == 'nav': self.active = False
    def handle_data(self, text):
        if self.active: self.text += text

class Home(HTMLParser):
    """Series links in the archive and the meta line of each recent card."""
    def __init__(self):
        super().__init__()
        self.nav = False
        self.series = []
        self.meta = []
        self.card = False
        self.into = None
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'nav': self.nav = attrs.get('class') == 'series'
        if tag == 'a' and self.nav:
            self.series.append([attrs['href'], attrs['aria-label'], ''])
            self.into = self.series[-1]
        if tag == 'p' and attrs.get('class') == 'card-meta':
            self.meta.append('')
            self.card = True
        if tag == 'span' and self.card: self.into = self.meta
    def handle_endtag(self, tag):
        if tag == 'nav': self.nav = False
        if tag == 'p': self.card = False
        if tag in ('a', 'span'): self.into = None
    def handle_data(self, text):
        if self.into: self.into[-1] += text

cases = [
    ('2020-01-01-first', {'series': 'sample', 'date': '2020-01-01 00:00:00 +0000'}),
    ('2020-01-01-unrelated', {'date': '2020-01-01 12:00:00 +0000'}),
    ('2020-01-02-zulu', {'series': 'sample', 'date': '2020-01-02 12:00:00 +0000'}),
    ('2020-01-02-alpha', {'series': 'sample', 'date': '2020-01-02 12:00:00 +0000'}),
    ('2020-01-02-between', {'series': 'other', 'date': '2020-01-02 12:00:00 +0000'}),
    ('2020-01-03-last', {'series': 'sample'}),
    ('2020-01-08-other-last', {'series': 'other'}),
    ('2020-01-04-single', {'series': 'single'}),
    ('2020-01-05-unknown', {'series': 'unknown'}),
    ('2020-01-06-empty', {'series': ''}),
    ('2020-01-07-unpublished', {'series': 'sample', 'published': False}),
    ('2099-01-01-future', {'series': 'sample'}),
]
# Two series whose parts alternate, also at the very same time: neither may leak into the other.
chains = {
    'Sample & series': ['2020/01/01/first.html', '2020/01/02/alpha.html', '2020/01/02/zulu.html', '2020/01/03/last.html'],
    'Other': ['2020/01/02/between.html', '2020/01/08/other-last.html'],
}
with tempfile.TemporaryDirectory(prefix='log-series-') as temporary:
    source = Path(temporary) / 'source'
    source.mkdir()
    for folder in ['_includes', '_layouts']:
        shutil.copytree(repo / 'docs' / folder, source / folder)
    (source / '_data').mkdir()
    (source / '_data/series.yml').write_text('sample:\n  name: "Sample & series"\nother:\n  name: Other\nsingle:\n  name: Singleton\nnone:\n  name: No posts yet\n')
    (source / '_config.yml').write_text('url: https://h0bb3.github.io\nbaseurl: /log\ntitle: Fixture\n')
    for name in ['index.html', 'search-index.json']:
        shutil.copy(repo / 'docs' / name, source)
    (source / '_posts').mkdir()
    (source / '_drafts').mkdir()
    for name, metadata in cases:
        front = {'layout': 'post', 'title': name, **metadata}
        text = '---\n' + '\n'.join(f'{key}: {json.dumps(value)}' for key, value in front.items()) + '\n---\nArticle body.\n'
        (source / '_posts' / (name + '.md')).write_text(text)
    (source / '_drafts/draft.md').write_text('---\nlayout: post\ntitle: DRAFT_SECRET\nseries: sample\ndate: 2020-01-02\n---\nDraft body.\n')
    for flags in [[], ['--drafts', '--future', '--unpublished']]:
        output = Path(temporary) / ('preview' if flags else 'published')
        subprocess.run([str(repo / 'tools/check/jekyll.sh'), 'build', '--source', str(source), '--destination', str(output), '--baseurl', '/log', '--disable-disk-cache', *flags], check=True)
        for name, chain in chains.items():
            for index, route in enumerate(chain):
                page = Series()
                page.feed((output / route).read_text())
                # Two parts have each other as their one link and no list (t1509).
                listed = len(chain) > 2
                assert page.present and page.details == (1 if listed else 0), route
                assert name in page.text
                assert f'Part {index + 1} of {len(chain)}' in page.text
                assert [link['href'] for link in page.links if 'rel' not in link] == (['/log/' + route for route in chain] if listed else [])
                assert [link['href'] for link in page.links if link.get('aria-current') == 'page'] == (['/log/' + route] if listed else [])
                for rel, target in [('prev', chain[index - 1] if index else None), ('next', chain[index + 1] if index + 1 < len(chain) else None)]:
                    assert [link['href'] for link in page.links if link.get('rel') == rel] == (['/log/' + target] if target else [])
                for link in page.links:
                    assert (output / link['href'].removeprefix('/log/')).is_file(), link
        for name in ['2020/01/01/unrelated.html', '2020/01/05/unknown.html', '2020/01/06/empty.html']:
            page = Series(); page.feed((output / name).read_text()); assert not page.present
        page = Series(); page.feed((output / '2020/01/04/single.html').read_text())
        assert page.present and page.details == 0 and not page.links and 'Part 1 of 1' in page.text
        # The home page counts the same parts, also in a preview with drafts and future posts.
        home = Home(); home.feed((output / 'index.html').read_text())
        assert home.series == [
            ['/log/search.html?series=sample', 'Sample & series, 4 parts', 'Sample & series 4'],
            ['/log/search.html?series=other', 'Other, 2 parts', 'Other 2'],
            ['/log/search.html?series=single', 'Singleton, 1 part', 'Singleton 1'],
        ], home.series
        # Newest first: the preview starts with the future post, then come other-last and an unpublished or empty one.
        assert home.meta == (['', 'Other, part 2 of 2', ''] if flags else ['Other, part 2 of 2', '', '']), home.meta
        # Search lists as many parts as the links promise.
        indexed = [post.get('series') for post in json.loads((output / 'search-index.json').read_text())['posts']]
        assert [indexed.count(key) for key in ['sample', 'other', 'single']] == [4, 2, 1], indexed
        print('PASS: chronological chains of two interleaved series, URL ties, unrelated post, singleton, missing/unknown/empty series, baseurl, links; ' + ('draft/future/unpublished preview' if flags else 'normal publication'))
