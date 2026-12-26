#!/usr/bin/env python3
"""Exercise the feed/sitemap/canonical metadata check through the full site.sh.

Builds isolated Jekyll fixtures (via site.sh and jekyll.sh) with the real
default layout, post-image include and 404 page. Unpublished, future, draft,
sitemap:false and an excluded Cliffwing-like path must stay out of feed.xml
and sitemap.xml; each broken variant must make site.sh exit 1 and name the
generated file and value.
"""
from pathlib import Path
import shutil
import subprocess
import tempfile

repo = Path(__file__).resolve().parents[2]
check = repo / 'tools/check/site.sh'
jekyll = repo / 'tools/check/jekyll.sh'
origin = 'https://h0bb3.github.io'


def page(front, body=''):
    return '---\n' + ''.join(f'{key}: {value}\n' for key, value in front.items()) + '---\n' + body


def post(title, **front):
    return page({'layout': 'default', 'title': title, **front}, f'<p>{title} text.</p>\n')


BASE = {
    '_config.yml': 'url: https://h0bb3.github.io\nbaseurl: /log\ntitle: Fixture\nauthor: Test\n'
                   'plugins:\n  - jekyll-feed\n  - jekyll-sitemap\nfeed:\n  posts_limit: 3\n'
                   'exclude:\n  - wingsuit/\n',
    'index.html': page({'layout': 'default', 'title': 'Home'}, '<section id="projects"></section><section id="archive"></section>\n'),
    'tags.html': page({'layout': 'default', 'title': 'Tags'}),
    'search.html': page({'layout': 'default', 'title': 'Search'}),
    'hidden.html': page({'layout': 'default', 'title': 'Hidden', 'sitemap': 'false'}),
    'assets/css/log.css': 'body{}\n',
    'assets/js/site-keys.js': '\n',
    'assets/js/back-to-top.js': '\n',
    'assets/img/present.jpg': 'jpeg\n',
    'assets/demo/index.html': '<!doctype html><title>Static demo</title>\n',
    '_posts/2020-01-01-oldest.md': post('Oldest'),
    '_posts/2020-01-02-external.md': post('External', image='https://images.example.org/hero.jpg?w=640'),
    '_posts/2020-01-03-asset.md': post('Asset', image='assets/img/present.jpg'),
    '_posts/2020-01-04-legacy.md': page({'layout': 'default', 'title': 'Legacy'},
                                        '<img src="/log/assets/img/present.jpg" alt="">\n'),
    '_posts/2020-01-05-unpublished.md': post('Unpublished', published='false'),
    '_posts/2999-01-01-future.md': post('Future'),
    '_drafts/draft.md': post('Draft'),
    'wingsuit/index.html': page({'layout': 'default', 'title': 'Cliffwing'}),
}
URL = origin + '/log/2020/01/0{}/{}.html'
LEAKS = ['unpublished', 'future', 'draft', 'wingsuit', 'hidden.html', '404.html']

SITEMAP = '''<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://h0bb3.github.io/log/</loc></url>
<url><loc>https://h0bb3.github.io/log/</loc></url>
<url><loc>https://h0bb3.github.io/log/hidden.html</loc></url>
<url><loc>https://h0bb3.github.io/log/wingsuit/</loc></url>
<url><loc>https://h0bb3.github.io/log/2020/01/01/oldest.html</loc><lastmod>2020-13-45</lastmod></url>
</urlset>
'''
FEED = '''<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<link href="https://h0bb3.github.io/log/feed.xml" rel="self" type="application/atom+xml"/>
<updated>2020-01-05T00:00:00+00:00</updated><id>https://h0bb3.github.io/log/feed.xml</id>
<entry><link href="https://h0bb3.github.io/log/2020/01/05/unpublished.html" rel="alternate"/>
<published>2020-01-05T00:00:00+00:00</published><updated>2020-01-05</updated><id>https://h0bb3.github.io/log/x</id></entry>
<entry><link href="http://h0bb3.github.io/log/2020/01/03/asset.html" rel="alternate"/>
<published>2020-01-03T00:00:00+00:00</published><updated>2020-01-03T00:00:00+00:00</updated><id>https://h0bb3.github.io/log/x</id></entry>
</feed>
'''
CASES = [
    ('feed-baseurl-twice', {'_posts/2020-01-03-asset.md': post('Asset', image='/log/assets/img/present.jpg')},
     ["feed.xml: entry 2 media:thumbnail repeats /log: 'https://h0bb3.github.io/log/log/assets/img/present.jpg'"]),
    ('missing-og-image', {'_posts/2020-01-03-asset.md': post('Asset', image='assets/img/missing.jpg')},
     ["2020/01/03/asset.html: og:image has no built target: 'https://h0bb3.github.io/log/assets/img/missing.jpg'",
      "feed.xml: entry 2 media:thumbnail has no built target"]),
    ('canonical-http', {'_layouts/bare.html': '<link rel="canonical" href="http://h0bb3.github.io/log/bare.html">{{ content }}',
                        'bare.html': page({'layout': 'bare'})},
     ["bare.html: canonical is not HTTPS: 'http://h0bb3.github.io/log/bare.html'"]),
    ('canonical-elsewhere', {'_layouts/bare.html': '<link rel="canonical" href="https://h0bb3.github.io/log/">{{ content }}',
                             'bare.html': page({'layout': 'bare'})},
     ["bare.html: canonical points to another built file (index.html): 'https://h0bb3.github.io/log/'"]),
    ('canonical-missing', {'_layouts/bare.html': '{{ content }}', 'bare.html': page({'layout': 'bare'})},
     ["bare.html: needs exactly one canonical link: []"]),
    ('sitemap-leaks', {'sitemap.xml': SITEMAP},
     ["sitemap.xml: url 2 repeats loc: 'https://h0bb3.github.io/log/'",
      "sitemap.xml: lists a page excluded from the sitemap: 'https://h0bb3.github.io/log/hidden.html'",
      "sitemap.xml: url 4 loc has no built target: 'https://h0bb3.github.io/log/wingsuit/'",
      "sitemap.xml: lists a URL that is not a published page: 'https://h0bb3.github.io/log/wingsuit/'",
      "sitemap.xml: url 5 lastmod is not a W3C date: '2020-13-45'",
      "sitemap.xml: omits a published page: 'https://h0bb3.github.io/log/2020/01/04/legacy.html'"]),
    ('feed-leaks', {'feed.xml': FEED},
     ["feed.xml: entry 1 link has no built target: 'https://h0bb3.github.io/log/2020/01/05/unpublished.html'",
      "feed.xml: entry is not a published post: 'https://h0bb3.github.io/log/2020/01/05/unpublished.html'",
      "feed.xml: entry 1 updated is not an RFC 3339 date: '2020-01-05'",
      "feed.xml: entry 2 repeats id: 'https://h0bb3.github.io/log/x'",
      "feed.xml: entry 2 link is not HTTPS: 'http://h0bb3.github.io/log/2020/01/03/asset.html'",
      "feed.xml: has 2 entries; the posts_limit 3 with 4 published posts gives: 3"]),
    ('feed-malformed', {'feed.xml': '<feed xmlns="http://www.w3.org/2005/Atom"><entry></feed>\n'},
     ["feed.xml: XML is not well-formed: 'mismatched tag"]),
]


def write(root, files):
    if root.exists():
        shutil.rmtree(root)
    for folder in ['_layouts', '_includes']:
        (root / folder).mkdir(parents=True)
    shutil.copyfile(repo / 'docs/_layouts/default.html', root / '_layouts/default.html')
    shutil.copyfile(repo / 'docs/_includes/post-image.html', root / '_includes/post-image.html')
    shutil.copyfile(repo / 'docs/404.html', root / '404.html')
    shutil.copyfile(repo / 'docs/feed.xml', root / 'feed.xml')  # the site's own jekyll-feed template (t337)
    for name in ['feed-content.html', 'feed-strip.html']:
        shutil.copyfile(repo / 'docs/_includes' / name, root / '_includes' / name)
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text)


with tempfile.TemporaryDirectory(prefix='log-site-metadata-') as temporary:
    temporary = Path(temporary)
    source = temporary / 'source'
    write(source, BASE)
    result = subprocess.run([str(check), str(source)], text=True, capture_output=True)
    assert result.returncode == 0, result.stdout + result.stderr
    assert 'Checked 3 feed.xml entries' in result.stdout, result.stdout

    # Inspect the same fixture's real output for leaks, plugin limits and the 404 contract.
    output = temporary / 'output'
    built = subprocess.run([str(jekyll), 'build', '--source', str(source), '--destination', str(output),
                            '--baseurl', '/log', '--disable-disk-cache'], text=True, capture_output=True)
    assert built.returncode == 0, built.stdout + built.stderr
    feed, sitemap = (output / 'feed.xml').read_text(), (output / 'sitemap.xml').read_text()
    for leak in LEAKS:
        assert leak not in feed and leak not in sitemap, f'{leak} leaked into feed.xml/sitemap.xml'
    assert not (output / 'wingsuit').exists() and not (output / '2020/01/05').exists()
    assert feed.count('<entry>') == 3 and URL.format(1, 'oldest') not in feed, 'posts_limit not applied'
    assert '/log/log/' not in feed + sitemap
    assert 'https://images.example.org/hero.jpg?w=640' in feed, 'external image must be kept'
    assert origin + '/log/assets/demo/' in sitemap and URL.format(1, 'oldest') in sitemap
    not_found = (output / '404.html').read_text()
    assert f'<link rel="canonical" href="{origin}/log/404.html">' in not_found, 'fixed 404 canonical'
    print('PASS: published fixture; unpublished/future/draft/sitemap:false/404/excluded wingsuit stay out; '
          'posts_limit 3 and external images respected.')

    for name, changes, expected in CASES:
        write(source, {**BASE, **changes})
        result = subprocess.run([str(check), str(source)], text=True, capture_output=True)
        assert result.returncode == 1, (name, result.returncode, result.stdout + result.stderr)
        errors = [line for line in result.stdout.splitlines() if line.startswith('ERROR ')]
        for message in expected:
            assert any(message in line for line in errors), (name, message, errors)
        print(f'PASS {name}: exit 1; {errors[0]}')
