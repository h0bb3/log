#!/usr/bin/env python3
"""Check what a feed reader shows of each feed.xml entry (t337).

Usage: feed-content.py SITE_DIR           (called by site.sh)
       feed-content.py --live BASE_URL    (after Pages, over HTTPS)

A reader shows <content> without the site's CSS and JavaScript and often
ignores xml:base. After removing script and style, each entry must have:
no relative src/href/poster/srcset (images and posters HTTPS), no iframe,
canvas or button, no empty figure or img, alt on every img, no leftover
comparison (.cmp) markup, and for every .cmp figure in the article a
figure.cmp-feed with two labelled images. Every YouTube video and WASM demo of
the article must become a link (with a poster for YouTube). Offline, site
images must exist in SITE_DIR; live, every image URL must answer HTTP 200.
A missing feed.xml (no jekyll-feed in a fixture) is skipped. Errors exit 1.
"""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urljoin, urlsplit
import xml.etree.ElementTree as ElementTree

ATOM = '{http://www.w3.org/2005/Atom}'
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
URL_ATTRIBUTES = ('src', 'href', 'poster', 'srcset')
FORBIDDEN = ('iframe', 'canvas', 'button', 'object', 'embed', 'form')
YOUTUBE_ID = re.compile(r'(?:youtube(?:-nocookie)?\.com/(?:embed/|watch\?v=)|youtu\.be/)([\w-]{11})')


class Node:
    def __init__(self, tag, attrs=None, parent=None):
        self.tag, self.attrs, self.parent = tag, dict(attrs or {}), parent
        self.children, self.text = [], []

    def classes(self):
        return (self.attrs.get('class') or '').split()

    def walk(self):
        yield self
        for child in self.children:
            yield from child.walk()

    def all_text(self):
        return ''.join(self.text) + ''.join(child.all_text() for child in self.children)


class Tree(HTMLParser):
    """Small tolerant DOM; script and style subtrees are dropped."""

    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.root = Node('#root')
        self.current = self.root
        self.skip = 0
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        if self.skip or tag in ('script', 'style'):
            self.skip += tag in ('script', 'style')
            return
        node = Node(tag, attrs, self.current)
        self.current.children.append(node)
        if tag not in VOID:
            self.current = node

    def handle_startendtag(self, tag, attrs):
        if not self.skip and tag not in ('script', 'style'):
            self.current.children.append(Node(tag, attrs, self.current))

    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.skip = max(0, self.skip - 1)
            return
        if self.skip:
            return
        node = self.current
        while node is not self.root and node.tag != tag:
            node = node.parent
        if node is not self.root:
            self.current = node.parent

    def handle_data(self, data):
        if not self.skip:
            self.current.text.append(data)


def srcset_urls(value):
    """URL tokens of a srcset (commas inside URLs are not separators)."""
    urls, rest = [], value.strip()
    while rest:
        rest = rest.lstrip(' \t\n,')
        match = re.match(r'(\S+)', rest)
        if not match:
            break
        url = match.group(1)
        if url.endswith(','):
            url = url.rstrip(',')
        urls.append(url)
        rest = rest[match.end():]
        rest = rest.split(',', 1)[1] if ',' in rest else ''
    return urls


class Checker:
    def __init__(self, base):
        self.base = base.rstrip('/') + '/'
        self.errors = []
        self.images = {}

    def error(self, where, message, value):
        self.errors.append(f'feed.xml: {where}: {message}: {value!r}')

    def check_entry(self, number, link, html, article):
        where = f'entry {number} ({link})'
        root = Tree(html).root
        nodes = list(root.walk())[1:]
        for node in nodes:
            if node.tag in FORBIDDEN:
                self.error(where, f'has <{node.tag}>, which a reader cannot use', node.attrs.get('src') or node.all_text().strip()[:60])
            if 'cmp' in node.classes() or any(c.startswith('cmp-') and c != 'cmp-feed' for c in node.classes() if node.tag != 'img'):
                self.error(where, 'keeps interactive comparison markup', f'<{node.tag} class="{node.attrs.get("class")}">')
            for name in URL_ATTRIBUTES:
                value = node.attrs.get(name)
                if value is None:
                    continue
                for url in (srcset_urls(value) if name == 'srcset' else [value.strip()]):
                    scheme = urlsplit(url).scheme.lower()
                    image = name in ('srcset', 'poster') or (name == 'src' and node.tag in ('img', 'source'))
                    if not url or not scheme:
                        self.error(where, f'relative {name} on <{node.tag}>', url)
                    elif image and scheme != 'https':
                        self.error(where, f'{name} on <{node.tag}> is not HTTPS', url)
                    elif scheme not in ('https', 'http', 'mailto'):
                        self.error(where, f'{name} on <{node.tag}> has scheme {scheme}', url)
                    elif image or (name == 'src' and node.tag in ('video', 'audio')):
                        self.images.setdefault(url, f'entry {number} <{node.tag}> {name}')
            if node.tag == 'img':
                if not (node.attrs.get('src') or '').strip():
                    self.error(where, 'img without src', node.attrs)
                if 'alt' not in node.attrs:
                    self.error(where, 'img without alt', node.attrs.get('src'))
            if node.tag == 'figure':
                media = [n for n in node.walk() if n.tag in ('img', 'video', 'picture')]
                if not media and not node.all_text().strip():
                    self.error(where, 'empty figure', node.attrs.get('class') or '')
        figures = [n for n in nodes if n.tag == 'figure' and 'cmp-feed' in n.classes()]
        for index, figure in enumerate(figures, 1):
            images = [n for n in figure.walk() if n.tag == 'img']
            labels = [n.all_text().strip() for n in figure.walk() if n.tag == 'strong']
            if len(images) != 2 or len([label for label in labels if label]) < 2:
                self.error(where, f'comparison {index} needs two images with labels',
                           f'{len(images)} images, labels {labels}')
        if article is None:
            return
        page = Tree(article).root
        page_nodes = list(page.walk())
        expected = sum(1 for n in page_nodes if n.tag == 'figure' and 'cmp' in n.classes())
        if expected != len(figures):
            self.error(where, f'article has {expected} comparisons, feed shows', len(figures))
        videos = set()
        for n in page_nodes:
            if n.attrs.get('data-video-id'):
                videos.add(n.attrs['data-video-id'])
            if n.tag == 'iframe':
                videos.update(YOUTUBE_ID.findall(n.attrs.get('src') or ''))
        for video in sorted(videos):
            linked = [a for a in nodes if a.tag == 'a' and video in (a.attrs.get('href') or '')]
            if not any(any(child.tag == 'img' for child in a.walk()) for a in linked):
                self.error(where, 'YouTube video is not a link with a poster', video)
        if any(n.tag == 'canvas' for n in page_nodes):
            if not any(n.tag == 'a' and (n.attrs.get('href') or '').split('#')[0] == link for n in nodes):
                self.error(where, 'WASM demo has no link to the article', link)

    def check(self, text, read_article):
        try:
            root = ElementTree.fromstring(text)
        except ElementTree.ParseError as error:
            self.error('XML', 'not well-formed', str(error))
            return 0
        entries = root.findall(ATOM + 'entry')
        for number, entry in enumerate(entries, 1):
            link = next((l.get('href') for l in entry.findall(ATOM + 'link') if l.get('rel', 'alternate') == 'alternate'), '')
            content = entry.find(ATOM + 'content')
            if content is None or not (content.text or '').strip():
                self.error(f'entry {number} ({link})', 'has no content', '')
                continue
            self.check_entry(number, link, content.text, read_article(link))
        return len(entries)


def report(checker, summary):
    for error in checker.errors:
        print(f'ERROR {error}')
    print(f'{summary}; {len(checker.errors)} feed content errors.')
    return 1 if checker.errors else 0


def offline(site_dir):
    root = Path(site_dir).resolve()
    feed = root / 'feed.xml'
    if not feed.is_file():
        print('Feed content: no feed.xml in this build, skipped.')
        return 0
    text = feed.read_text(encoding='utf-8')
    self_link = re.search(r'<link href="([^"]+)" rel="self"', text)
    base = self_link.group(1).rsplit('/', 1)[0] if self_link else ''
    checker = Checker(base)

    def local(url):
        if not url.startswith(checker.base):
            return None
        path = root / unquote(urlsplit(url).path[len(urlsplit(checker.base).path):])
        return path / 'index.html' if path.is_dir() else path

    def read_article(url):
        path = local(url)
        return path.read_text(encoding='utf-8') if path and path.is_file() else None

    count = checker.check(text, read_article)
    external = 0
    for url, where in sorted(checker.images.items()):
        path = local(url)
        if path is None:
            external += 1
        elif not path.is_file():
            checker.error(where, 'has no built target', url)
    return report(checker, f'Checked content of {count} feed.xml entries, {len(checker.images)} media URLs '
                           f'({external} outside the site, not fetched)')


def live(base):
    from concurrent.futures import ThreadPoolExecutor
    from urllib.error import HTTPError, URLError
    from urllib.request import Request, urlopen
    base = base.rstrip('/') + '/'

    def fetch(url, method='GET'):
        request = Request(url, method=method, headers={'Cache-Control': 'no-cache', 'User-Agent': 'log-feed-check'})
        try:
            with urlopen(request, timeout=30) as response:
                return response.status, response.read().decode('utf-8') if method == 'GET' else ''
        except HTTPError as error:
            return error.code, ''
        except URLError as error:
            return str(error.reason), ''

    checker = Checker(base)
    status, text = fetch(urljoin(base, 'feed.xml'))
    if status != 200:
        checker.error('HTTPS', 'status', status)
        return report(checker, 'Live feed not checked')
    count = checker.check(text, lambda url: (lambda r: r[1] if r[0] == 200 else None)(fetch(url)))
    urls = sorted(checker.images)
    with ThreadPoolExecutor(max_workers=6) as pool:
        for url, (code, _) in zip(urls, pool.map(lambda u: fetch(u, 'HEAD'), urls)):
            if code != 200:
                checker.error(checker.images[url], f'answers HTTP {code}', url)
    return report(checker, f'Checked content of {count} entries in {base}feed.xml over HTTPS; '
                           f'{len(urls)} media URLs answered')


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--live':
        sys.exit(live(sys.argv[2]))
    if len(sys.argv) == 2:
        sys.exit(offline(sys.argv[1]))
    sys.exit(__doc__)
