#!/usr/bin/env python3
"""Check local HTML resource/link targets in Jekyll output, without network requests."""
import json
from html.parser import HTMLParser
from pathlib import Path
import sys
from urllib.parse import unquote, urljoin, urlsplit


def srcset_urls(value):
    """Extract candidate URLs using HTML's srcset token boundaries.

    Commas inside a URL (notably a data URL) are not separators. A trailing
    comma ends a descriptorless URL; otherwise consume descriptors up to the
    next comma outside parentheses. Descriptor validation belongs to the browser.
    https://html.spec.whatwg.org/multipage/images.html#parsing-a-srcset-attribute
    """
    whitespace = ' \t\n\r\f'
    position = 0
    while position < len(value):
        while position < len(value) and value[position] in whitespace + ',':
            position += 1
        start = position
        while position < len(value) and value[position] not in whitespace:
            position += 1
        url = value[start:position]
        if not url:
            break
        yield url.rstrip(',')
        if url.endswith(','):
            continue
        in_parentheses = False
        while position < len(value):
            char = value[position]
            position += 1
            if char == ')' and in_parentheses:
                in_parentheses = False
            elif char == '(':
                in_parentheses = True
            elif char == ',' and not in_parentheses:
                break


class Links(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.base = None
        self.links = []
        self.parents = []

    void_tags = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
                 'link', 'meta', 'param', 'source', 'track', 'wbr'}

    def handle_starttag(self, tag, attrs):
        classes = (dict(attrs).get('class') or '').split()
        comparison = next((i for i, (_, parent_classes) in enumerate(self.parents)
                           if 'cmp' in parent_classes), len(self.parents))
        comparison_button = (tag == 'button' and
                             any('cmp-tabs' in parent_classes
                                 for _, parent_classes in self.parents[comparison + 1:]))
        if tag == 'base':
            if self.base is None:
                self.base = dict(attrs).get('href')
        for attr, value in attrs:
            if attr == 'srcset' and value is not None and (
                    tag == 'img' or (tag == 'source' and
                                    any(parent == 'picture' for parent, _ in self.parents))):
                self.links.extend((self.getpos()[0], tag, attr, url)
                                  for url in srcset_urls(value))
            if (attr in ('src', 'href', 'poster') or
                (attr == 'data-src' and comparison_button)) and value is not None:
                self.links.append((self.getpos()[0], tag, attr, value.strip()))
        if tag not in self.void_tags:
            self.parents.append((tag, classes))

    def handle_endtag(self, tag):
        for i in range(len(self.parents) - 1, -1, -1):
            if self.parents[i][0] == tag:
                del self.parents[i:]
                break

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.void_tags:
            self.handle_endtag(tag)


def main():
    root = Path(sys.argv[1]).resolve()
    metadata = json.loads(Path(sys.argv[2]).read_text())
    origin = urlsplit(metadata['url'])
    baseurl = '/log'
    prefix = f'{origin.scheme}://{origin.netloc}{baseurl}/'
    errors = []
    checked = 0
    comparison_sources = 0
    srcset_sources = 0
    pages = sorted(path for path in root.rglob('*') if path.suffix.lower() in ('.html', '.htm') and path.is_file())
    for page in pages:
        relative = page.relative_to(root).as_posix()
        parser = Links()
        parser.feed(page.read_text(encoding='utf-8'))
        page_url = urljoin(prefix, relative)
        base = urljoin(page_url, parser.base) if parser.base is not None else page_url
        for line, tag, attr, value in parser.links:
            if attr == 'data-src' and not value:
                errors.append(f'{relative}:{line}: data-src={value!r}: empty comparison source')
                continue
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
            comparison_sources += attr == 'data-src'
            srcset_sources += attr == 'srcset'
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
    print(f'Checked {len(pages)} HTML files, {checked} local references '
          f'(including {comparison_sources} comparison data-src, {srcset_sources} srcset candidates); '
          f'{len(errors)} broken references, {len(duplicates)} duplicate comments_id groups.')
    return 1 if errors or duplicates else 0


if __name__ == '__main__':
    sys.exit(main())
