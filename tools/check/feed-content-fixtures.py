#!/usr/bin/env python3
"""Exercise the feed reader view (t337) through the full site.sh.

Builds an isolated Jekyll fixture with the site's own feed.xml template,
feed-content/feed-strip, YouTube, play-card and print-media includes and the real
default layout. One article has an image comparison, a lazy Markdown image, a
YouTube preview, a legacy YouTube iframe, a play card, a video and a WASM demo;
its feed entry must pass feed-content.py and show both comparison images with
labels, the posters as links and the demo as a sentence plus link. Broken variants (a relative
image, a comparison without images, a demo without feed markers, an img
without alt) must make site.sh exit 1 and name the problem.
"""
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ElementTree

repo = Path(__file__).resolve().parents[2]
check = repo / 'tools/check/site.sh'
jekyll = repo / 'tools/check/jekyll.sh'
ARTICLE = 'https://h0bb3.github.io/log/2020/01/02/everything.html'


def page(front, body=''):
    return '---\n' + ''.join(f'{key}: {value}\n' for key, value in front.items()) + '---\n' + body


COMPARISON = '''<figure class="cmp" data-cmp-key="fixture">
  <div class="cmp-bar">
    <div class="cmp-tabs">
      <span class="cmp-lbl">Left:</span>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/before.jpg" data-label="BEFORE · Old" data-key="old">Old</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/other.jpg" data-label="OTHER · Input" data-key="other">Other</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="50">
STAGE
    <span class="cmp-tag left">BEFORE · Old</span>
    <span class="cmp-tag right">AFTER · New</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Compare" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l-6-6 6-6"/></svg></div>
  </div>
  <figcaption>Slide to compare old and new.</figcaption>
</figure>
<script defer src="{{ '/assets/js/compare.js' | relative_url }}"></script>
'''
STAGE = '''    <img src="/log/assets/img/after.jpg" alt="The new render">
    <img class="cmp-before" src="/log/assets/img/before.jpg" {% include image-sources.html path="/assets/img/before" widths="720" %} alt="The old render">'''
DEMO = '''<!-- feed-demo: A live WebAssembly fixture effect runs here in the article. -->

<div style="text-align: center; margin: 30px 0;">
  <canvas id="canvas" width="64" height="32"></canvas>
  <div class="controls"><button id="startBtn">Start</button><button id="modeBtn">If Sum > 0</button></div>
</div>

<!-- /feed-demo -->

<script>document.getElementById('startBtn').innerHTML = '<div>started</div>';</script>
'''
BODY = '''Intro with a [section link](#details) and an [older post]({{ '/2020/01/01/older.html' | relative_url }}).

{% include youtube.html id="AAAAAAAAAAA" title="A fixture film" poster="/assets/img/poster.jpg" width=1280 height=720 poster_widths="720" %}

<div class="print-video-frame" style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden"><iframe src="https://www.youtube-nocookie.com/embed/BBBBBBBBBBB" title="Legacy film" allowfullscreen></iframe>{% include print-media.html src="https://www.youtube.com/watch?v=BBBBBBBBBBB" poster="/log/assets/img/poster.jpg" label="Legacy film" %}</div>

{% include play-card.html src="/assets/toy/" query="?play" title="A fixture toy" label="Play the toy" note="2 minutes" alone="Open the toy in its own window" poster="/assets/img/poster.jpg" poster_widths="720" width=1280 height=720 alt="A poster" %}

COMPARISON
![A lazy analysis image](/log/assets/img/lazy.jpg){: {% include image-sources.html path="/assets/img/lazy" widths="720,1080" %} loading="lazy" decoding="async" width="1920" height="1080" }
*An italic caption.*

<video src="/log/assets/vid/clip.mp4" poster="/log/assets/img/poster.jpg" controls preload="none" width="960" height="540"></video>

## Details

DEMO
The end.
'''
BASE = {
    '_config.yml': 'url: https://h0bb3.github.io\nbaseurl: /log\ntitle: Fixture\nauthor: Test\n'
                   'plugins:\n  - jekyll-feed\n',
    'index.html': page({'layout': 'default', 'title': 'Home'}, '<section id="projects"></section><section id="archive"></section>\n'),
    'tags.html': page({'layout': 'default', 'title': 'Tags'}),
    'search.html': page({'layout': 'default', 'title': 'Search'}),
    'assets/css/log.css': 'body{}\n',
    'assets/js/compare.js': '\n',
    'assets/js/site-keys.js': '\n',
    'assets/js/back-to-top.js': '\n',
    'assets/vid/clip.mp4': 'mp4\n',
    'assets/toy/index.html': '<!DOCTYPE html><html lang="en"><head><title>A fixture toy</title></head><body></body></html>\n',
    **{f'assets/img/{name}.jpg': 'jpeg\n' for name in ['after', 'before', 'other', 'lazy', 'poster']},
    **{f'assets/img/{name}.webp': 'webp\n' for name in ['before-720', 'lazy-720', 'lazy-1080', 'poster-720']},
    '_posts/2020-01-01-older.md': page({'layout': 'default', 'title': 'Older'}, 'Plain text.\n'),
}


def article(stage=STAGE, demo=DEMO, extra=''):
    body = BODY.replace('COMPARISON', COMPARISON.replace('STAGE', stage)).replace('DEMO', demo)
    return {'_posts/2020-01-02-everything.md': page({'layout': 'default', 'title': 'Everything'}, extra + body)}


CASES = [
    ('relative-image', article(extra='<img src="assets/img/lazy.jpg" alt="Relative">\n\n'),
     ["relative src on <img>: 'assets/img/lazy.jpg'"]),
    ('comparison-without-images', article(stage='    <!-- no layers -->'),
     ['comparison 1 needs two images with labels']),
    ('demo-without-markers', article(demo=DEMO.replace('<!-- feed-demo: A live WebAssembly fixture effect runs here in the article. -->', '')
                                     .replace('<!-- /feed-demo -->', '')),
     ['has <canvas>, which a reader cannot use']),
    ('image-without-alt', article(extra='<img src="/log/assets/img/lazy.jpg">\n\n'),
     ["img without alt: 'https://h0bb3.github.io/log/assets/img/lazy.jpg'"]),
    ('missing-image', article(extra='![Gone](/log/assets/img/missing.jpg)\n\n'),
     ["has no built target: 'https://h0bb3.github.io/log/assets/img/missing.jpg'"]),
]


def write(root, files):
    if root.exists():
        shutil.rmtree(root)
    for folder in ['_layouts', '_includes']:
        (root / folder).mkdir(parents=True)
    shutil.copyfile(repo / 'docs/_layouts/default.html', root / '_layouts/default.html')
    shutil.copyfile(repo / 'docs/feed.xml', root / 'feed.xml')
    for name in ['post-image.html', 'feed-content.html', 'feed-strip.html', 'youtube.html', 'play-card.html', 'print-media.html', 'image-sources.html']:
        shutil.copyfile(repo / 'docs/_includes' / name, root / '_includes' / name)
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text)


with tempfile.TemporaryDirectory(prefix='log-feed-content-') as temporary:
    temporary = Path(temporary)
    source = temporary / 'source'
    write(source, {**BASE, **article()})
    result = subprocess.run([str(check), str(source)], text=True, capture_output=True)
    assert result.returncode == 0, result.stdout + result.stderr
    assert 'Checked content of 2 feed.xml entries' in result.stdout and '0 feed content errors' in result.stdout, result.stdout

    output = temporary / 'output'
    built = subprocess.run([str(jekyll), 'build', '--source', str(source), '--destination', str(output),
                            '--baseurl', '/log', '--disable-disk-cache'], text=True, capture_output=True)
    assert built.returncode == 0, built.stdout + built.stderr
    atom = '{http://www.w3.org/2005/Atom}'
    entry = ElementTree.parse(output / 'feed.xml').getroot().find(atom + 'entry')
    content = entry.find(atom + 'content').text
    for expected in [
        '<p><strong>BEFORE · Old</strong></p><img class="cmp-before" src="https://h0bb3.github.io/log/assets/img/before.jpg" alt="The old render" />',
        '<p><strong>AFTER · New</strong></p><img src="https://h0bb3.github.io/log/assets/img/after.jpg" alt="The new render" />',
        f'Slide to compare old and new. <a href="{ARTICLE}">Compare them interactively in the article.</a>',
        '<a href="https://www.youtube.com/watch?v=AAAAAAAAAAA"><img src="https://h0bb3.github.io/log/assets/img/poster.jpg" alt="YouTube video: A fixture film"></a>',
        '<a href="https://www.youtube.com/watch?v=BBBBBBBBBBB"><img src="https://h0bb3.github.io/log/assets/img/poster.jpg" alt="YouTube video: Legacy film"></a>',
        '<p><a href="https://h0bb3.github.io/log/assets/toy/"><img src="https://h0bb3.github.io/log/assets/img/poster.jpg" alt="Play the toy: 2 minutes"></a></p>',
        '<p><a href="https://h0bb3.github.io/log/assets/toy/">▶ Play the toy: 2 minutes</a></p>',
        'src="https://h0bb3.github.io/log/assets/img/lazy.jpg" alt="A lazy analysis image" loading="lazy"',
        '</video><p><a href="https://h0bb3.github.io/log/assets/vid/clip.mp4">▶ Watch the video</a></p>',
        f'<p><em>A live WebAssembly fixture effect runs here in the article.</em> <a href="{ARTICLE}">Open the article to run the demo.</a></p>',
        f'<a href="{ARTICLE}#details">section link</a>',
        '<a href="https://h0bb3.github.io/log/2020/01/01/older.html">older post</a>',
    ]:
        assert expected in content, (expected, content)
    for gone in ['<script', '<iframe', '<button', '<canvas', 'youtube-player', 'youtube-fallback', 'print-media', 'play-card-',
                 'cmp-tabs', 'cmp-knob', 'If Sum', 'padding-bottom:56.25%', 'feed-demo', '="/log/', 'srcset=', 'sizes=', '.webp']:
        assert gone not in content, (gone, content)
    page_html = (output / '2020/01/02/everything.html').read_text()
    for kept in ['<canvas id="canvas"', 'class="cmp-knob"', 'class="youtube-player"', 'class="play-card-open" href="/log/assets/toy/?play"', '<iframe src="https://www.youtube-nocookie.com/embed/BBBBBBBBBBB"',
                 'srcset="/log/assets/img/lazy-720.webp 720w, /log/assets/img/lazy-1080.webp 1080w"', '/log/assets/img/before-720.webp 720w', '/log/assets/img/poster-720.webp 720w']:
        assert kept in page_html, f'the article page must keep {kept}'
    print('PASS: fixture article (comparison, lazy image, YouTube preview and iframe, play card, video, WASM demo) '
          'reads correctly in feed.xml; the page keeps its interactive markup.')

    for name, changes, expected in CASES:
        write(source, {**BASE, **changes})
        result = subprocess.run([str(check), str(source)], text=True, capture_output=True)
        assert result.returncode == 1, (name, result.returncode, result.stdout + result.stderr)
        errors = [line for line in result.stdout.splitlines() if line.startswith('ERROR feed.xml')]
        for message in expected:
            assert any(message in line for line in errors), (name, message, errors)
        print(f'PASS {name}: exit 1; {errors[0]}')
