#!/usr/bin/env python3
"""Check built feed.xml, sitemap.xml, canonical and og:image metadata offline.

Usage: site-metadata-check.py SITE_DIR MODEL_JSON   (called by site.sh)
       site-metadata-check.py --live BASE_URL       (read-only HTTPS check after Pages)

MODEL_JSON comes from site-metadata-model.rb: what the locked jekyll-feed and
jekyll-sitemap should select from the source. Every error names the generated
file and the concrete value; any error exits 1. External images are allowed
without network requests.
"""
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
import json
import re
import sys
from urllib.parse import unquote, urlsplit
import xml.etree.ElementTree as ElementTree

ATOM = '{http://www.w3.org/2005/Atom}'
SITEMAP = '{http://www.sitemaps.org/schemas/sitemap/0.9}'
MEDIA = '{http://search.yahoo.com/mrss/}'
W3C_DATE = re.compile(r'\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?')
RFC3339 = re.compile(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})')


def parse_date(value, pattern):
    """Return a comparable datetime for a valid date, else None."""
    value = (value or '').strip()
    if not pattern.fullmatch(value):
        return None
    try:
        return datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError:
        return None


class Site:
    def __init__(self, url, baseurl, root=None):
        parts = urlsplit(url)
        self.origin = f'{parts.scheme}://{parts.netloc}'
        self.host = parts.netloc
        self.baseurl = baseurl.rstrip('/')
        self.root = root
        self.errors = []

    def error(self, file, message, value):
        self.errors.append(f'{file}: {message}: {value!r}')

    def local_path(self, value):
        """Path inside the site for a same-host URL, None for an external one."""
        parts = urlsplit(value)
        if parts.netloc != self.host:
            return None
        return parts.path

    def check_url(self, file, what, value, external=False):
        """Absolute HTTPS URL on the site, with the baseurl exactly once.

        Returns the URL path below the baseurl, or None when it is invalid or
        an allowed external URL.
        """
        parts = urlsplit(value or '')
        if not parts.scheme or not parts.netloc:
            self.error(file, f'{what} is not an absolute URL', value)
            return None
        if parts.scheme != 'https':
            self.error(file, f'{what} is not HTTPS', value)
            return None
        if parts.netloc != self.host:
            if not external:
                self.error(file, f'{what} is not on {self.origin}', value)
            return None
        path = unquote(parts.path)
        base = self.baseurl
        if not (path == base or path.startswith(base + '/')):
            self.error(file, f'{what} lacks {base}', value)
            return None
        rest = path[len(base):]
        if rest == base or rest.startswith(base + '/'):
            self.error(file, f'{what} repeats {base}', value)
            return None
        return rest or '/'

    def target(self, rest):
        """The built file a site path is served from, or None."""
        if self.root is None or rest is None:
            return None
        relative = rest.lstrip('/')
        candidate = (self.root / relative).resolve()
        if not candidate.is_relative_to(self.root):
            return None
        if candidate.is_dir():
            candidate = candidate / 'index.html'
        return candidate if candidate.is_file() else None

    def check_target(self, file, what, value, rest):
        found = self.target(rest)
        if found is None:
            self.error(file, f'{what} has no built target', value)
        return found


def parse_xml(site, file, text):
    try:
        return ElementTree.fromstring(text)
    except ElementTree.ParseError as error:
        site.error(file, 'XML is not well-formed', str(error))
        return None


def check_feed(site, file, text, model=None):
    root = parse_xml(site, file, text)
    if root is None:
        return 0
    if root.tag != ATOM + 'feed':
        site.error(file, 'root element is not an Atom feed', root.tag)
        return 0
    feed_url = site.origin + site.baseurl + (model['path'] if model else '/feed.xml')
    for link in root.findall(ATOM + 'link'):
        href = link.get('href')
        rest = site.check_url(file, f'feed link rel={link.get("rel")}', href)
        if link.get('rel') == 'self' and href != feed_url:
            site.error(file, f'self link is not {feed_url}', href)
        if rest and model:
            site.check_target(file, f'feed link rel={link.get("rel")}', href, rest)
    feed_id = root.findtext(ATOM + 'id')
    site.check_url(file, 'feed id', feed_id)
    if parse_date(root.findtext(ATOM + 'updated'), RFC3339) is None:
        site.error(file, 'feed updated is not an RFC 3339 date', root.findtext(ATOM + 'updated'))

    ids, links, entries = set(), set(), []
    for number, entry in enumerate(root.findall(ATOM + 'entry'), 1):
        label = f'entry {number}'
        entry_id = (entry.findtext(ATOM + 'id') or '').strip()
        if entry_id in ids:
            site.error(file, f'{label} repeats id', entry_id)
        ids.add(entry_id)
        site.check_url(file, f'{label} id', entry_id)
        alternates = [link.get('href') for link in entry.findall(ATOM + 'link')
                      if link.get('rel', 'alternate') == 'alternate']
        if len(alternates) != 1:
            site.error(file, f'{label} needs exactly one alternate link', alternates)
            continue
        href = alternates[0]
        if href in links:
            site.error(file, f'{label} repeats link', href)
        links.add(href)
        rest = site.check_url(file, f'{label} link', href)
        if rest and model:
            site.check_target(file, f'{label} link', href, rest)
        dates = {}
        for name in ('published', 'updated'):
            value = entry.findtext(ATOM + name)
            dates[name] = parse_date(value, RFC3339)
            if dates[name] is None:
                site.error(file, f'{label} {name} is not an RFC 3339 date', value)
        content = entry.find(ATOM + 'content')
        if content is not None and content.get('{http://www.w3.org/XML/1998/namespace}base'):
            site.check_url(file, f'{label} content xml:base',
                           content.get('{http://www.w3.org/XML/1998/namespace}base'))
        for tag in ('thumbnail', 'content'):
            for media in entry.findall(MEDIA + tag):
                value = media.get('url')
                rest = site.check_url(file, f'{label} media:{tag}', value, external=True)
                if rest and model:
                    site.check_target(file, f'{label} media:{tag}', value, rest)
        entries.append((href, dates['published']))

    published = [date for _, date in entries if date is not None]
    if any(newer < older for newer, older in zip(published, published[1:])):
        site.error(file, 'entries are not newest first', [href for href, _ in entries])
    if model:
        posts = model['posts']
        known = {post['url']: post for post in posts}
        for href, _ in entries:
            if href not in known:
                site.error(file, 'entry is not a published post', href)
        expected_count = min(model['limit'], len(posts))
        if len(entries) != expected_count:
            site.error(file, f'has {len(entries)} entries; the posts_limit {model["limit"]} '
                       f'with {len(posts)} published posts gives', expected_count)
        if entries and all(href in known for href, _ in entries):
            oldest = min(datetime.fromisoformat(known[href]['date']) for href, _ in entries)
            for post in posts:
                if datetime.fromisoformat(post['date']) > oldest and post['url'] not in links:
                    site.error(file, 'omits a newer published post', post['url'])
    return len(entries)


def check_sitemap(site, file, text, model=None):
    root = parse_xml(site, file, text)
    if root is None:
        return 0
    if root.tag != SITEMAP + 'urlset':
        site.error(file, 'root element is not a sitemap urlset', root.tag)
        return 0
    locs = []
    for number, url in enumerate(root.findall(SITEMAP + 'url'), 1):
        loc = (url.findtext(SITEMAP + 'loc') or '').strip()
        if loc in locs:
            site.error(file, f'url {number} repeats loc', loc)
        locs.append(loc)
        rest = site.check_url(file, f'url {number} loc', loc)
        if rest and model:
            site.check_target(file, f'url {number} loc', loc, rest)
        lastmod = url.findtext(SITEMAP + 'lastmod')
        if lastmod is not None and parse_date(lastmod, W3C_DATE) is None:
            site.error(file, f'url {number} lastmod is not a W3C date', lastmod)
    if model:
        present = set(locs)
        for loc in sorted(present & set(model['excluded'])):
            site.error(file, 'lists a page excluded from the sitemap', loc)
        for loc in sorted(present - set(model['expected']) - set(model['excluded'])):
            site.error(file, 'lists a URL that is not a published page', loc)
        for loc in sorted(set(model['expected']) - present):
            site.error(file, 'omits a published page', loc)
    return len(locs)


class Head(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.canonical = []
        self.meta = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'link' and 'canonical' in (attrs.get('rel') or '').lower().split():
            self.canonical.append(attrs.get('href'))
        if tag == 'meta' and attrs.get('property') in ('og:url', 'og:image'):
            self.meta.setdefault(attrs['property'], []).append(attrs.get('content'))


def check_pages(site, model):
    rendered = {item['path']: item for item in model['rendered']}
    pages = sorted(path for path in site.root.rglob('*')
                   if path.suffix.lower() in ('.html', '.htm') and path.is_file())
    images = 0
    for page in pages:
        file = page.relative_to(site.root).as_posix()
        head = Head()
        head.feed(page.read_text(encoding='utf-8'))
        item = rendered.get(file)
        if len(head.canonical) > 1 or (item and item['layout'] and not head.canonical):
            site.error(file, 'needs exactly one canonical link', head.canonical)
        for canonical in head.canonical[:1]:
            rest = site.check_url(file, 'canonical', canonical)
            if rest:
                target = site.check_target(file, 'canonical', canonical, rest)
                if target and target != page.resolve():
                    site.error(file, 'canonical points to another built file '
                               f'({target.relative_to(site.root).as_posix()})', canonical)
            for og_url in head.meta.get('og:url', []):
                if og_url != canonical:
                    site.error(file, f'og:url differs from canonical {canonical}', og_url)
        og_images = head.meta.get('og:image', [])
        if len(og_images) > 1:
            site.error(file, 'has more than one og:image', og_images)
        for image in og_images:
            images += 1
            rest = site.check_url(file, 'og:image', image, external=True)
            if rest:
                site.check_target(file, 'og:image', image, rest)
    return len(pages), images


def report(site, summary):
    for error in site.errors:
        print(f'ERROR {error}')
    print(summary + f'; {len(site.errors)} metadata errors.')
    return 1 if site.errors else 0


def offline(root, model_file):
    model = json.loads(Path(model_file).read_text())
    site = Site(model['url'], model['baseurl'], Path(root).resolve())
    counts = {}
    for name, check, part in [((model['feed'] or {}).get('path', '/feed.xml').lstrip('/'), check_feed, model['feed']),
                              ('sitemap.xml', check_sitemap, model['sitemap'])]:
        if not part:
            counts[name] = 0  # plugin not enabled for this source
            continue
        path = site.root / name
        if not path.is_file():
            site.error(name, 'generated file is missing', str(path))
            counts[name] = 0
            continue
        counts[name] = check(site, name, path.read_text(encoding='utf-8'), part)
    pages, images = check_pages(site, model)
    names = list(counts)
    return report(site, f'Checked {counts[names[0]]} {names[0]} entries, {counts[names[1]]} '
                        f'{names[1]} URLs, canonical metadata in {pages} HTML files and {images} og:image values')


def live(base):
    from urllib.request import Request, urlopen
    from urllib.error import HTTPError
    base = base.rstrip('/') + '/'
    parts = urlsplit(base)
    site = Site(f'{parts.scheme}://{parts.netloc}', parts.path)

    def fetch(url, method='GET'):
        request = Request(url, method=method, headers={'Cache-Control': 'no-cache', 'User-Agent': 'log-site-check'})
        try:
            with urlopen(request, timeout=30) as response:
                return response.status, response.read().decode('utf-8') if method == 'GET' else ''
        except HTTPError as error:
            return error.code, ''

    counts = []
    targets = set()
    for name, check in [('feed.xml', check_feed), ('sitemap.xml', check_sitemap)]:
        status, text = fetch(base + name)
        if status != 200:
            site.error(name, 'HTTPS status', status)
            counts.append(0)
            continue
        counts.append(check(site, name, text))
        root = parse_xml(site, name, text)
        if root is not None:
            targets.update((name, link.get('href')) for entry in root.findall(ATOM + 'entry')
                           for link in entry.findall(ATOM + 'link'))
            targets.update((name, loc.text.strip()) for loc in root.iter(SITEMAP + 'loc'))
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=6) as pool:
        for (name, url), (status, _) in zip(sorted(targets), pool.map(lambda t: fetch(t[1], 'HEAD'), sorted(targets))):
            if status != 200:
                site.error(name, f'URL answers HTTP {status}', url)
    return report(site, f'Checked {base}feed.xml ({counts[0]} entries) and sitemap.xml ({counts[1]} URLs) '
                        f'over HTTPS; {len(targets)} linked URLs answered')


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--live':
        sys.exit(live(sys.argv[2]))
    if len(sys.argv) == 3:
        sys.exit(offline(sys.argv[1], sys.argv[2]))
    sys.exit(__doc__)
