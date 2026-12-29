#!/usr/bin/env python3
"""Exercise comparison data-src and data-srcset checks through the full Jekyll site check."""
from pathlib import Path
import subprocess
import tempfile

check = Path(__file__).with_name('site.sh').resolve()
with tempfile.TemporaryDirectory(prefix='log-comparison-links-') as temporary:
    root = Path(temporary)
    (root / '_config.yml').write_text('url: https://h0bb3.github.io\nbaseurl: /log\n')
    (root / 'assets').mkdir()
    (root / 'assets/present image.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
    template = '''<!doctype html><html><body>
<div class>Empty class attributes are valid.</div>
<button data-src="/log/unused-outside-comparison.jpg">Not a comparison</button>
<div class="cmp-tabs"><button data-src="/log/unused-outside-figure.jpg">Not a comparison</button></div>
<div class="cmp-tabs"><figure class="cmp"><button data-src="/log/unused-reversed-ancestors.jpg">Not a switcher</button></figure></div>
<figure class="cmp"><div class="cmp-tabs">
<img src="/log/assets/present%20image.svg"><br>
<button data-src="SOURCE">Choice</button>
<button data-src="/log/assets/present%20image.svg" data-srcset="/log/assets/present%20image.svg 720w, COPY 1080w">Lighter copies</button>
<button data-src="https://example.com/remote.jpg">External</button>
</div></figure>
<button data-src="/log/unused-after-comparison.jpg">Not a comparison</button>
</body></html>'''
    present = '/log/assets/present%20image.svg?v=2#view'
    for source, copy, attribute, expected in [
            (present, present, '', 0), ('/log/assets/missing-comparison.jpg', present, 'data-src=', 1),
            ('', present, 'data-src=', 1), (present, '/log/assets/missing-copy.webp', 'data-srcset=', 1)]:
        (root / 'index.html').write_text(template.replace('SOURCE', source).replace('COPY', copy))
        result = subprocess.run([str(check), str(root)], text=True, capture_output=True)
        assert result.returncode == expected, result.stdout + result.stderr
        if expected:
            assert 'ERROR index.html:' in result.stdout and attribute in result.stdout, result.stdout
            print(next(line for line in result.stdout.splitlines() if line.startswith('ERROR ')))
        assert 'unused-' not in result.stdout, 'unrelated data-src must remain outside this check'
    print('PASS: valid comparison sources pass; missing and empty data-src and a missing data-srcset copy fail site.sh with exit 1.')
