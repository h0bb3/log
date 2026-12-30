#!/usr/bin/env python3
"""Build the real homepage/layout with image metadata and legacy Markdown fixtures."""
from html.parser import HTMLParser
from pathlib import Path
import json
import shutil
import subprocess
import tempfile

repo = Path(__file__).resolve().parents[2]
origin = 'https://h0bb3.github.io'
body = '<img class="comparison" src="/log/assets/img/comparison.jpg">\n\n![Fallback](/log/assets/img/fallback.jpg)\n'
cases = [
    ('absolute', {'image': 'https://images.example.org/hero.jpg?w=640&quality=80'}, body,
     'https://images.example.org/hero.jpg?w=640&quality=80', 'https://images.example.org/hero.jpg?w=640&quality=80'),
    ('baseurl', {'image': '/log/assets/img/hero.jpg'}, body, '/log/assets/img/hero.jpg', origin + '/log/assets/img/hero.jpg'),
    ('asset', {'image': 'assets/img/hero.jpg'}, body, '/log/assets/img/hero.jpg', origin + '/log/assets/img/hero.jpg'),
    ('legacy-markdown', {}, '![Old image](/log/assets/img/old.jpg?v=1&size=2)', '/log/assets/img/old.jpg?v=1&size=2', origin + '/log/assets/img/old.jpg?v=1&size=2'),
    ('no-image', {}, 'An article without a picture.', None, None),
    ('thumbnail', {'image': '/log/assets/img/large.jpg', 'thumbnail': 'assets/img/small.jpg'}, body,
     '/log/assets/img/small.jpg', origin + '/log/assets/img/large.jpg'),
    ('root-path', {'image': '/assets/img/root.jpg'}, body, '/assets/img/root.jpg', origin + '/assets/img/root.jpg'),
    ('empty-metadata', {'image': '', 'thumbnail': ''}, '![Old image](/log/assets/img/old.jpg)', '/log/assets/img/old.jpg', origin + '/log/assets/img/old.jpg'),
    ('metadata-only', {'image': '/log/assets/img/hero.jpg'}, 'No inline picture.', '/log/assets/img/hero.jpg', origin + '/log/assets/img/hero.jpg'),
]

# The home page's post tile (t1522) shows the newest post: its card's picture or none, and its own description
# whole. Only a stand-in from the first paragraph is cut, and an empty description counts as none, as on the card.
words = lambda count, word: ' '.join(f'{word}{n}' for n in range(1, count + 1)) + '.'
tiles = [
    ('tile-description', {'description': words(60, 'said'), 'image': '/log/assets/img/large.jpg', 'thumbnail': 'assets/img/small.jpg'}, body,
     '/log/assets/img/small.jpg', words(60, 'said')),
    ('tile-excerpt', {}, words(50, 'first') + '\n\n![Old image](/log/assets/img/old.jpg)\n', '/log/assets/img/old.jpg',
     ' '.join(f'first{n}' for n in range(1, 41)) + '...'),
    ('tile-empty-description', {'description': ''}, 'A readable first paragraph.\n\nAnd a second one.\n', None, 'A readable first paragraph.'),
    ('tile-blank-description', {'description': '  <br>  '}, 'A readable first paragraph.\n\nAnd a second one.\n', None, 'A readable first paragraph.'),
    ('tile-picture-only', {}, '![Old image](/log/assets/img/old.jpg)\n', '/log/assets/img/old.jpg', None),
]

class Images(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tile = self.blurb = False
        self.tile_images, self.tile_texts, self.card_texts = [], [], {}
        self.card = None
        self.cards = {}
        self.og = None
        self.twitter = None
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = (attrs.get('class') or '').split()
        if tag == 'article': self.tile = 'tile-post' in classes
        if tag == 'img' and self.tile: self.tile_images.append(attrs['src'])
        if tag == 'p' and (self.tile and 'blurb' in classes or self.card and not classes):
            self.blurb = True
            (self.tile_texts if self.tile else self.card_texts.setdefault(self.card, [])).append('')
        if tag == 'a' and 'card' in (attrs.get('class') or '').split():
            self.card = attrs['href']
            self.cards[self.card] = None
        if tag == 'img' and self.card:
            self.cards[self.card] = attrs['src']
        if tag == 'meta' and attrs.get('property') == 'og:image':
            assert self.og is None, 'duplicate og:image'
            self.og = attrs['content']
        if tag == 'meta' and attrs.get('name') == 'twitter:card':
            self.twitter = attrs['content']
    def handle_data(self, data):
        if self.blurb: (self.tile_texts if self.tile else self.card_texts[self.card])[-1] += data
    def handle_endtag(self, tag):
        if tag == 'a': self.card = None
        if tag == 'article': self.tile = False
        if tag == 'p': self.blurb = False

command = [str(repo / 'tools/check/jekyll.sh')]
with tempfile.TemporaryDirectory(prefix='log-post-images-') as temporary:
    root = Path(temporary)
    source = root / 'source'
    source.mkdir()
    for folder in ['_includes', '_layouts']:
        shutil.copytree(repo / 'docs' / folder, source / folder)
    shutil.copyfile(repo / 'docs/index.html', source / 'index.html')
    (source / '_config.yml').write_text('url: ' + origin + '\nbaseurl: /log\ntitle: Fixture\nauthor: Test\n')
    posts = source / '_posts'
    posts.mkdir()
    # Three at a time: test the actual latest-three loop, including a no-image
    # card following an explicit thumbnail (no state leaking between iterations).
    for start in range(0, len(cases), 3):
        for path in posts.iterdir(): path.unlink()
        group = cases[start:start+3]
        for day, (name, metadata, content, card, og) in enumerate(group, 1):
            front = {'layout': 'post', 'title': name, 'date': f'2020-01-0{day}', **metadata}
            text = '---\n' + '\n'.join(key + ': ' + json.dumps(value) for key, value in front.items()) + '\n---\n\n' + content
            (posts / f'2020-01-0{day}-{name}.md').write_text(text)
        destination = root / 'output'
        result = subprocess.run(command + ['build', '--source', str(source), '--destination', str(destination), '--baseurl', '/log', '--disable-disk-cache'], text=True, capture_output=True)
        assert result.returncode == 0, result.stdout + result.stderr
        homepage = Images()
        homepage.feed((destination / 'index.html').read_text())
        assert len(homepage.cards) == 3, homepage.cards
        for day, (name, metadata, content, card, og) in enumerate(group, 1):
            route = f'2020/01/0{day}/{name}.html'
            actual_card = homepage.cards['/log/' + route]
            assert actual_card == card, (name, 'card', actual_card, card)
            post = Images()
            post.feed((destination / route).read_text())
            assert post.og == og, (name, 'og:image', post.og, og)
            assert post.twitter == ('summary_large_image' if og else 'summary'), (name, post.twitter)
            assert all('/log/log/' not in value for value in [actual_card, post.og] if value)
            print(json.dumps({'case': name, 'card': actual_card, 'og': post.og, 'ok': True}))
    # One project, so that the grid and its post tile are rendered, and each case as the only and newest post.
    (source / '_data').mkdir(exist_ok=True)
    (source / '_data/projects.yml').write_text('- name: Fixture\n  kind: Test\n  blurb: A project.\n  url: https://example.org/\n  cta: Open\n  image: /assets/img/project.jpg\n  image_width: 16\n  image_height: 9\n')
    for name, metadata, content, picture, text in tiles:
        for path in posts.iterdir(): path.unlink()
        front = {'layout': 'post', 'title': name, 'date': '2020-01-01', **metadata}
        (posts / f'2020-01-01-{name}.md').write_text('---\n' + '\n'.join(key + ': ' + json.dumps(value) for key, value in front.items()) + '\n---\n\n' + content)
        result = subprocess.run(command + ['build', '--source', str(source), '--destination', str(root / 'output'), '--baseurl', '/log', '--disable-disk-cache'], text=True, capture_output=True)
        assert result.returncode == 0, result.stdout + result.stderr
        homepage = Images()
        homepage.feed((root / 'output/index.html').read_text())
        route = f'/log/2020/01/01/{name}.html'
        plain = lambda value: ' '.join(value.split())
        assert homepage.tile_images == ([picture] if picture else []), (name, 'tile picture', homepage.tile_images, picture)
        assert homepage.cards[route] == picture, (name, 'card picture', homepage.cards[route], picture)
        assert [plain(value) for value in homepage.tile_texts] == ([text] if text else []), (name, 'tile text', homepage.tile_texts, text)
        # A cut stand-in is the card's text too; a description is whole in the tile and cut at 40 words on the card.
        card_text = plain(' '.join(homepage.card_texts.get(route, [])))
        if 'said' not in (text or ''): assert card_text == (text or ''), (name, 'card text', card_text, text)
        else: assert card_text == ' '.join(text.split()[:40]) + '...', (name, 'card text', card_text)
        print(json.dumps({'case': name, 'tile': picture, 'words': len((text or '').split()), 'ok': True}))
print('PASS: 9 metadata/fallback cases through the real Jekyll homepage and post layout, and 5 for the post tile.')
