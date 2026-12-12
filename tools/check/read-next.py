#!/usr/bin/env python3
"""Exercise the real Read next include/layout with Jekyll fixtures: shared tags first,
then newest; never itself, its own registered series, drafts, unpublished or future
posts; nothing when nothing matches; card images from rendered and not yet rendered
posts; and the pager never repeating a card. Also runs read-next-check.py on the
output, and requires it to fail on a page that links to itself."""
from html.parser import HTMLParser
from pathlib import Path
import json
import shutil
import subprocess
import sys
import tempfile

repo = Path(__file__).resolve().parents[2]
check = repo / 'tools/check/read-next-check.py'


class ReadNext(HTMLParser):
    def __init__(self):
        super().__init__()
        self.nav = 0
        self.sections = 0
        self.cards = []
        self.images = []
        self.placeholders = 0
        self.thumb = False
        self.pager = []
        self.in_pager = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = (attrs.get('class') or '').split()
        if tag == 'nav' and 'read-next' in classes:
            self.nav, self.sections = 1, self.sections + 1
        if tag == 'nav' and 'pager' in classes:
            self.in_pager = True
        if self.nav:
            if tag == 'a' and 'card' in classes:
                self.cards.append(attrs['href'])
            if tag == 'div' and 'thumb' in classes:
                self.thumb = True
            if tag == 'img' and self.thumb:
                self.images.append(attrs.get('src'))
            if tag == 'span' and self.thumb:
                self.placeholders += 1
        if self.in_pager and tag == 'a':
            self.pager.append(attrs['href'])

    def handle_endtag(self, tag):
        if tag == 'div':
            self.thumb = False
        if tag == 'nav':
            self.nav = 0
            self.in_pager = False


posts = [
    # name, front matter, body
    ('2020-01-01-b', {'tags': ['x', 'y', 'z']}, ''),
    ('2020-01-02-d', {'tags': ['x']}, ''),
    ('2020-01-03-a', {'tags': ['x', 'y', 'z']}, ''),
    ('2020-01-04-e', {'tags': ['z']}, ''),
    ('2020-01-05-c', {'tags': ['x', 'y', 'q']}, ''),
    ('2020-01-06-f', {'tags': ['w']}, ''),
    ('2020-01-07-hidden', {'tags': ['x', 'y', 'z', 's', 'u', 'lonely'], 'published': False}, ''),
    ('2099-01-01-future', {'tags': ['x', 'y', 'z', 's', 'u', 'lonely']}, ''),
    ('2020-02-01-s1', {'tags': ['s'], 'series': 'sample'}, ''),
    ('2020-02-02-s2', {'tags': ['s'], 'series': 'sample'}, ''),
    ('2020-02-03-g', {'tags': ['s']}, ''),
    ('2020-03-01-u1', {'tags': ['u'], 'series': 'nope'}, ''),
    ('2020-03-02-u2', {'tags': ['u'], 'series': 'nope'}, ''),
    ('2020-04-01-n', {}, ''),
    ('2020-04-02-l', {'tags': ['lonely']}, ''),
    ('2020-04-30-i0', {'tags': ['img2']}, ''),
    ('2020-05-01-i1', {'tags': ['img']}, ''),
    ('2020-05-02-i2', {'tags': ['img2']}, 'Text.\n\n![A picture](/log/assets/img/pic.jpg "Title")\n'),
    ('2020-05-03-i3', {'tags': ['img']}, "![Liquid]({{ '/assets/img/liq.jpg' | relative_url }})\n"),
    ('2020-05-04-i4', {'tags': ['img'], 'image': 'assets/img/front.jpg'}, '![Other](/log/assets/img/other.jpg)\n'),
    ('2020-05-05-i5', {'tags': ['img']}, 'No image here.\n'),
    ('2020-05-06-i6', {'tags': ['img2']}, ''),
]


def url(name):
    year, month, day, slug = name.split('-', 3)
    return f'/log/{year}/{month}/{day}/{slug}.html'


expected = {
    '2020-01-03-a': ['2020-01-01-b', '2020-01-05-c', '2020-01-04-e'],
    '2020-01-01-b': ['2020-01-03-a', '2020-01-05-c', '2020-01-04-e'],
    '2020-01-06-f': [],
    '2020-02-01-s1': ['2020-02-03-g'],
    '2020-02-03-g': ['2020-02-02-s2', '2020-02-01-s1'],
    '2020-03-01-u1': ['2020-03-02-u2'],
    '2020-04-01-n': [],
    '2020-04-02-l': [],
    '2020-04-30-i0': ['2020-05-06-i6', '2020-05-02-i2'],
    '2020-05-01-i1': ['2020-05-05-i5', '2020-05-04-i4', '2020-05-03-i3'],
    '2020-05-06-i6': ['2020-05-02-i2', '2020-04-30-i0'],
}
images = {
    '2020-04-30-i0': (['/log/assets/img/pic.jpg'], 1),  # i2 not rendered yet: Markdown
    '2020-05-06-i6': (['/log/assets/img/pic.jpg'], 1),  # i2 already rendered: <img src="
    '2020-05-01-i1': (['/log/assets/img/front.jpg', '/log/assets/img/liq.jpg'], 1),
}

with tempfile.TemporaryDirectory(prefix='log-read-next-') as temporary:
    source = Path(temporary) / 'source'
    source.mkdir()
    for folder in ['_includes', '_layouts']:
        shutil.copytree(repo / 'docs' / folder, source / folder)
    (source / '_data').mkdir()
    (source / '_data/series.yml').write_text('sample:\n  name: Sample\n')
    (source / '_config.yml').write_text('url: https://h0bb3.github.io\nbaseurl: /log\ntitle: Fixture\n')
    (source / '_posts').mkdir()
    (source / '_drafts').mkdir()
    for name, metadata, body in posts:
        front = {'layout': 'post', 'title': name, **metadata}
        text = '---\n' + '\n'.join(f'{key}: {json.dumps(value)}' for key, value in front.items()) + '\n---\n' + (body or 'Article body.\n')
        (source / '_posts' / (name + '.md')).write_text(text)
    (source / '_drafts/draft.md').write_text('---\nlayout: post\ntitle: DRAFT_SECRET\ntags: [x, y, z, s, u, lonely]\ndate: 2019-12-01\n---\nDraft body.\n')
    for flags in [[], ['--drafts', '--future', '--unpublished']]:
        output = Path(temporary) / ('preview' if flags else 'published')
        subprocess.run([str(repo / 'tools/check/jekyll.sh'), 'build', '--source', str(source), '--destination', str(output),
                        '--baseurl', '/log', '--disable-disk-cache', *flags], check=True)
        for name, cards in expected.items():
            page = ReadNext()
            page.feed((output / url(name).removeprefix('/log/')).read_text(encoding='utf-8'))
            assert page.cards == [url(card) for card in cards], (name, page.cards)
            assert page.sections == (1 if cards else 0), (name, page.sections)
            assert not set(page.pager) & set(page.cards), (name, 'pager repeats a card', page.pager)
            if name in images:
                assert (page.images, page.placeholders) == images[name], (name, page.images, page.placeholders)
        page = ReadNext(); page.feed((output / '2020/01/03/a.html').read_text(encoding='utf-8'))
        assert page.pager == [url('2020-01-02-d')], page.pager  # Newer (e) is already a card
        result = subprocess.run([sys.executable, str(check), str(output)], capture_output=True, text=True)
        assert result.returncode == 0, result.stdout + result.stderr
        print('PASS: shared-tag order, newest ties, self/series/draft/unpublished/future exclusion, unknown series, '
              'hidden when empty, Markdown/Liquid/rendered/front-matter images, pager dedupe, static check; '
              + ('draft/future/unpublished preview' if flags else 'normal publication'))
    # The static check must catch a section that links to its own page or has no cards.
    broken = output / '2020/01/03/a.html'
    broken.write_text(broken.read_text(encoding='utf-8').replace(url('2020-01-01-b'), url('2020-01-03-a'), 1), encoding='utf-8')
    empty = output / '2020/02/01/s1.html'
    text = empty.read_text(encoding='utf-8')
    start = text.index('<div class="read-next-cards">')
    empty.write_text(text[:start] + '<div class="read-next-cards"></div></nav>' + text[text.index('</nav>', start) + 6:], encoding='utf-8')
    result = subprocess.run([sys.executable, str(check), str(output)], capture_output=True, text=True)
    assert result.returncode == 1, result.stdout
    assert 'links to the article itself' in result.stdout and 'has 0 cards' in result.stdout, result.stdout
    print('PASS: read-next-check.py fails on a self-link and an empty section')
