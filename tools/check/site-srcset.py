#!/usr/bin/env python3
"""Exercise responsive image candidates through the complete Jekyll site check."""
from pathlib import Path
import subprocess
import tempfile

check = Path(__file__).with_name('site.sh').resolve()
with tempfile.TemporaryDirectory(prefix='log-srcset-links-') as temporary:
    root = Path(temporary)
    (root / '_config.yml').write_text('url: https://h0bb3.github.io\nbaseurl: /log\n')
    (root / 'assets').mkdir()
    for name in ['small.svg', 'medium.svg', 'large.svg', 'present image.svg',
                 'comma,name.svg', 'encoded, image.svg', 'amp&name.svg']:
        (root / 'assets' / name).write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
    (root / 'nested').mkdir()
    template = '''<!doctype html><html><head>BASE</head><body>
<div srcset="unused-div.svg 1x"></div>
<video><source srcset="unused-video.svg 1x"></video>
MARKUP
<source srcset="unused-after-picture.svg 1x">
</body></html>'''
    cases = [
        ('width', '<img srcset="../assets/small.svg 320w,/log/assets/medium.svg 640w, ../assets/large.svg 1280w">', 0),
        ('density', '<img src="../assets/small.svg" srcset="../assets/small.svg 1x, ../assets/medium.svg 1.5x, ../assets/large.svg 2x">', 0),
        ('picture', '<picture><source media="(min-width: 9999px)" srcset="../assets/large.svg 2x"/><img src="../assets/small.svg" srcset="../assets/medium.svg 2x"></picture>', 0),
        ('encoded-query', '<img srcset="/log/assets/present%20image.svg?v=2&amp;format=a,b#view 1x, ../assets/encoded%2C%20image.svg 2x, ../assets/amp&amp;name.svg 3x">', 0),
        ('commas', '<img srcset=" , ../assets/comma,name.svg, ../assets/small.svg 2x, ">', 0),
        ('external-data', '<img srcset="https://example.invalid/a,b.svg 1x, //example.invalid/missing.svg 2x, data:image/svg+xml,%3Csvg%3E,%3C/svg%3E 3x, data:image/png;base64,AAAA, ../assets/large.svg 4x">', 0),
        ('same-origin', '<img srcset="https://h0bb3.github.io/log/assets/small.svg 1x, https://h0bb3.github.io/other-project/missing.svg 2x">', 0),
        ('whitespace', '<img srcset="\t../assets/small.svg\t320w,\n /log/assets/large.svg\n640w\n">', 0),
        ('empty', '<img srcset=""><img srcset>', 0),
        ('base', '<img srcset="small.svg 1x, large.svg 2x">', 0),
        ('missing-second', '<img src="../assets/small.svg" srcset="../assets/small.svg 1x, ../assets/missing-second.svg 2x, ../assets/large.svg 3x">', 1),
        ('missing-third', '<img srcset="../assets/small.svg 320w, ../assets/medium.svg 640w, /log/assets/missing-third.svg 1280w">', 1),
        ('missing-picture', '<picture><source media="(min-width: 9999px)" srcset="../assets/small.svg 1x, ../assets/missing-picture.svg 2x"><img src="../assets/small.svg"></picture>', 1),
        ('missing-after-data', '<img srcset="data:image/png;base64,AAAA 1x, ../assets/small.svg 2x, ../assets/missing-after-data.svg 3x">', 1),
        ('missing-after-parens', '<img srcset="../assets/small.svg future(a,b), ../assets/missing-after-parens.svg 2x">', 1),
        ('outside-baseurl', '<img srcset="../assets/small.svg 1x, /assets/missing-outside.svg 2x">', 1),
    ]
    for name, markup, expected in cases:
        base = '<base href="/log/assets/">' if name == 'base' else ''
        html = template.replace('BASE', base).replace('MARKUP', markup)
        (root / 'nested/index.html').write_text(html)
        result = subprocess.run([str(check), str(root)], text=True, capture_output=True)
        assert result.returncode == expected, f'{name}:\n{result.stdout}{result.stderr}'
        assert 'unused-' not in result.stdout, result.stdout
        if expected:
            errors = [line for line in result.stdout.splitlines() if line.startswith('ERROR ')]
            assert len(errors) == 1, result.stdout
            assert errors[0].startswith('ERROR nested/index.html:4: srcset='), result.stdout
            assert 'missing-' in errors[0], result.stdout
        print(f'PASS {name}: site.sh exit {expected}')

    # Source metadata validation must still fail even with valid srcset resources.
    (root / 'nested/index.html').write_text(template.replace('BASE', '').replace('MARKUP', cases[0][1]))
    (root / '_posts').mkdir()
    for name in ['undated.md', 'also-undated.md']:
        (root / '_posts' / name).write_text('---\ncomments_id: 42\n---\nFixture\n')
    result = subprocess.run([str(check), str(root)], text=True, capture_output=True)
    assert result.returncode == 1 and 'ERROR duplicate comments_id 42:' in result.stdout, result.stdout + result.stderr
    print('PASS duplicate comments_id: site.sh exit 1')
print(f'PASS: {len(cases) + 1} srcset/metadata fixtures through site.sh.')
