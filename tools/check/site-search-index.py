#!/usr/bin/env python3
"""Exercise the full site.sh with the real Liquid index in an isolated source."""
from pathlib import Path
import shutil
import subprocess
import tempfile

repo = Path(__file__).resolve().parents[2]
check = repo / 'tools/check/site.sh'
config = 'url: https://h0bb3.github.io\ntitle: Fixture\n'
feed = 'plugins: [jekyll-feed, jekyll-sitemap]\nfeed:\n  posts_limit: 2\n'
oldest = '/log/arkiv/r%C3%A4ksm%C3%B6rg%C3%A5s/'
older = '/log/2020/01/02/older.html'


def run(name, *errors, change=None):
    if change:
        # Mutate only this fixture's finished build, after Jekyll writes it.
        # The independent site.read in the model never runs post_write.
        (source / '_plugins/change.rb').write_text(f"""
require 'json'
Jekyll::Hooks.register :site, :post_write do |site|
  path = site.in_dest_dir('search-index.json')
  index = JSON.parse(File.read(path))
  rows = index.fetch('posts')
  raise 'wrong fixture' unless rows.size == 5 && rows[-1]['url'] == '{oldest}' && rows[-2]['url'] == '{older}'
  {change}
  File.write(path, JSON.generate(index))
end
""", encoding='utf-8')
    result = subprocess.run([str(check), str(source)], capture_output=True, text=True)
    assert result.returncode == (1 if errors else 0), (name, result.stdout, result.stderr)
    messages = [line for line in result.stdout.splitlines() if line.startswith('ERROR search-index.json:')]
    for parts in errors:
        assert any(all(part in line for part in parts) for line in messages), (name, parts, messages)
    print(f'PASS {name} (exit {result.returncode})', *messages, sep=' | ')
    return result.stdout


with tempfile.TemporaryDirectory(prefix='log-site-search-') as temporary:
    source = Path(temporary)
    for folder in ('_posts', '_drafts', '_includes', '_plugins', '_data'):
        (source / folder).mkdir()
    (source / '_config.yml').write_text(config + feed)
    (source / 'index.html').write_text('<h1>Home</h1>')
    (source / '_data/series.yml').write_text('resan:\n  name: Resan\nnameless: {}\n')
    for name, metadata in {
        '_posts/2020-01-01-first.md': 'permalink: /arkiv/räksmörgås/\ntags: [svenska, smörgås]\nseries: resan',
        '_posts/2020-01-02-older.md': 'tags: motor grafik\nseries: unregistered',
        '_posts/2020-01-03-a.md': 'tags: a\nseries: nameless',
        '_posts/2020-01-03-b.md': 'tags: b',
        '_posts/2020-01-04-newest.md': 'date: 2020-01-04 18:30:00 +0200\npermalink: /nytt/årets-notis/',
        '_posts/2020-01-05-secret.md': 'published: false',
        '_posts/2999-01-01-future.md': '',
        '_drafts/draft.md': '',
    }.items():
        (source / name).write_text(f'---\ntitle: Test {name}\n{metadata}\n---\nÅäö.\n\n## Avsnitt ett\n\nMer text.\n', encoding='utf-8')

    page = source / 'search.html'
    page.write_text('<h1>Navigation fixture</h1>')
    run('no search controls or index')
    page.write_text('<section data-search data-index="/log/search-index.json"></section>')
    run('active search without index', ('missing index', 'search.html', '/log/search-index.json'))

    for path in ('search-index.json', '_includes/search-text.html'):
        shutil.copyfile(repo / 'docs' / path, source / path)
    output = run('archive longer than feed, date tie, Swedish permalink and publication rules')
    assert 'Checked 2 feed.xml entries' in output and '5 published posts, 5 distinct URLs matched' in output
    run('same count, one old post replaced', ('duplicate', older), ('missing published post', oldest),
        change='rows[-1] = rows[-2]')
    run('wrong tags', (oldest, 'expected tags', 'smörgås', 'wrong'), change="rows[-1]['tags'] = ['wrong']")
    run('missing series', (oldest, "expected series 'resan'"), change="rows[-1].delete('series')")
    run('unregistered series', (older, 'expected series None', 'unregistered'), change="rows[-2]['series'] = 'unregistered'")
    run('wrong date', (older, 'expected date', '2019-01-01'), change="rows[-2]['date'] = '2019-01-01T00:00:00Z'")
    run('non-post target', ('unknown post URL', '/log/search.html'), change="rows[0]['url'] = '/log/search.html'")
    run('unpublished post', ('unknown post URL', '/log/2020/01/05/secret.html'),
        change="rows << rows.first.merge('url' => '/log/2020/01/05/secret.html')")
    run('missing built page', ('no built target', oldest),
        change="File.rename(site.in_dest_dir('arkiv/räksmörgås/index.html'), site.in_dest_dir('moved.html'))")
    run('wrong version', ('expected version 1',), change="index['version'] = true")
    run('invalid posts array', ('expected a posts array',), change="index['posts'] = {}")
    run('missing row URL', ('row 1 needs a post URL',), change="rows[0]['url'] = nil")
    run('missing sections array', (oldest, 'expected sections array'), change="rows[-1]['sections'] = nil")
    run('missing section id in built page', (oldest, 'id not in built page', 'no-such-heading'),
        change="rows[-1]['sections'][0][1] = 'no-such-heading'")
    run('mismatched section offset', (oldest, 'offset does not match heading title'),
        change="rows[-1]['sections'][0][0] = 0")

    (source / '_config.yml').write_text(config)
    run('reordered archive without feed plugin', change='rows.reverse!')
    run('repeated base without feed plugin', ('unknown post URL', '/log/log/'), change="rows[-1]['url'].prepend('/log')")
