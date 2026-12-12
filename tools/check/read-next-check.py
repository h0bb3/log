#!/usr/bin/env python3
"""Check every built "Read next" section: 1-3 cards, unique, never the page itself
and never a part of the page's own series box.

    python3 tools/check/read-next-check.py <built-site-dir> [--baseurl /log]

An article with no related post has no section at all (an empty one fails).
"""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote
import sys


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = {'read-next': 0, 'post-series': 0}
        self.sections = 0
        self.cards = []
        self.series = []
        self.canonical = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = (attrs.get('class') or '').split()
        if tag == 'link' and attrs.get('rel') == 'canonical':
            self.canonical = attrs.get('href')
        for name in self.depth:
            if self.depth[name]:
                if tag == 'nav':
                    self.depth[name] += 1
            elif tag == 'nav' and name in classes:
                self.depth[name] = 1
                if name == 'read-next':
                    self.sections += 1
        if tag == 'a':
            if self.depth['read-next'] and 'card' in classes:
                self.cards.append(attrs.get('href') or '')
            if self.depth['post-series'] and 'href' in attrs:
                self.series.append(attrs['href'])

    def handle_endtag(self, tag):
        if tag == 'nav':
            for name in self.depth:
                if self.depth[name]:
                    self.depth[name] -= 1


def target(site, baseurl, page_url, href):
    path = unquote(urlsplit(urljoin(page_url, href)).path)
    if not path.startswith(baseurl + '/'):
        return None
    path = path[len(baseurl) + 1:]
    file = site / path
    if path == '' or path.endswith('/'):
        file = file / 'index.html'
    return file.resolve()


def main(argv):
    if not argv or argv[0].startswith('-'):
        print(__doc__.strip())
        return 2
    site = Path(argv[0]).resolve()
    baseurl = argv[argv.index('--baseurl') + 1] if '--baseurl' in argv else '/log'
    errors, sections, cards = [], 0, 0
    for file in sorted(site.rglob('*.html')):
        text = file.read_text(encoding='utf-8', errors='replace')
        if 'read-next' not in text:
            continue
        page = Page()
        page.feed(text)
        if not page.sections:
            continue
        relative = file.relative_to(site).as_posix()
        page_url = 'https://check.invalid' + baseurl + '/' + relative
        sections += page.sections
        cards += len(page.cards)
        if page.sections != 1:
            errors.append(f'{relative}: {page.sections} Read next sections')
        if not 1 <= len(page.cards) <= 3:
            errors.append(f'{relative}: Read next has {len(page.cards)} cards (expected 1-3, or no section)')
        targets = [target(site, baseurl, page_url, href) for href in page.cards]
        if len(set(targets)) != len(targets):
            errors.append(f'{relative}: Read next repeats a post: {page.cards}')
        for href, resolved in zip(page.cards, targets):
            if resolved is None or not resolved.is_file():
                errors.append(f'{relative}: Read next card {href} is not a built page')
            if resolved == file.resolve():
                errors.append(f'{relative}: Read next links to the article itself ({href})')
        series = {target(site, baseurl, page_url, href) for href in page.series if not href.startswith('#')}
        for href, resolved in zip(page.cards, targets):
            if resolved in series:
                errors.append(f'{relative}: Read next repeats a part of its own series ({href})')
    for error in errors:
        print('FAIL', error)
    print(f'read-next: {sections} sections, {cards} cards, {len(errors)} problems')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
