#!/usr/bin/env python3
"""Check local HTML resource/link targets in Jekyll output, without network requests."""
import json
from html.parser import HTMLParser
from pathlib import Path
import sys
from urllib.parse import unquote, urljoin, urlsplit


class Links(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.base = None
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag == 'base':
            if self.base is None:
                self.base = dict(attrs).get('href')
        for attr, value in attrs:
            if attr in ('src', 'href', 'poster') and value is not None:
                self.links.append((self.getpos()[0], tag, attr, value.strip()))


def main():
    root = Path(sys.argv[1]).resolve()
    metadata = json.loads(Path(sys.argv[2]).read_text())
    origin = urlsplit(metadata['url'])
    baseurl = '/log'
    prefix = f'{origin.scheme}://{origin.netloc}{baseurl}/'
    errors = []
    checked = 0
    pages = sorted(path for path in root.rglob('*') if path.suffix.lower() in ('.html', '.htm') and path.is_file())
    for page in pages:
        relative = page.relative_to(root).as_posix()
        parser = Links()
        parser.feed(page.read_text(encoding='utf-8'))
        page_url = urljoin(prefix, relative)
        base = urljoin(page_url, parser.base) if parser.base is not None else page_url
        for line, tag, attr, value in parser.links:
            if value.startswith('#'):
                continue
            requested = urlsplit(value)
            resolved = urlsplit(urljoin(page_url if tag == 'base' else base, value))
            if resolved.scheme not in ('http', 'https') or resolved.netloc != origin.netloc:
                continue
            path = unquote(resolved.path)
            in_site = path == baseurl or path.startswith(baseurl + '/')
            # Absolute links to the owner's other GitHub Pages projects are external.
            if not in_site and (requested.scheme or requested.netloc):
                continue
            checked += 1
            problem = None
            if not in_site:
                problem = f'outside baseurl {baseurl}'
            else:
                target = (root / path[len(baseurl):].lstrip('/')).resolve()
                if not target.is_relative_to(root):
                    problem = 'outside build directory'
                elif not (target.is_file() or (target.is_dir() and (tag == 'base' or (target / 'index.html').is_file()))):
                    problem = 'missing target'
            if problem:
                errors.append(f'{relative}:{line}: {attr}={value!r}: {problem}')

    for error in errors:
        print(f'ERROR {error}')
    duplicates = metadata['duplicates']
    for comment_id, files in sorted(duplicates.items(), key=lambda item: item[0]):
        print(f'ERROR duplicate comments_id {comment_id}: {", ".join(files)}')
    print(f'Checked {len(pages)} HTML files, {checked} local src/href/poster references; '
          f'{len(errors)} broken references, {len(duplicates)} duplicate comments_id groups.')
    return 1 if errors or duplicates else 0


if __name__ == '__main__':
    sys.exit(main())
