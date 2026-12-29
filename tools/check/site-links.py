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
        self.anchors = {}  # static fragment targets: id or legacy a[name] -> [line, ...]
        self.toc = False

    void_tags = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
                 'link', 'meta', 'param', 'source', 'track', 'wbr'}

    def handle_starttag(self, tag, attrs):
        classes = (dict(attrs).get('class') or '').split()
        for attr, value in attrs:
            if value and (attr == 'id' or (attr == 'name' and tag == 'a')):
                self.anchors.setdefault(value, []).append(self.getpos()[0])
        if tag == 'script' and 'post-toc.js' in (dict(attrs).get('src') or ''):
            self.toc = True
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
                                    any(parent == 'picture' for parent, _ in self.parents))) or (
                    attr == 'data-srcset' and value is not None and comparison_button):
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


def fragment_problem(fragment, anchors, toc):
    """Why a fragment cannot be resolved statically, or None.

    Follows HTML's indicated-part rules: an empty fragment or `top` means the
    top of the document, a text directive (`:~:`) is not an element id, and
    the raw fragment is tried before its UTF-8 percent-decoding. Ids that
    post-toc.js creates in the browser are never guessed here.
    """
    fragment = fragment.split(':~:', 1)[0]
    if fragment == '' or fragment.lower() == 'top':
        return None
    for candidate in (fragment, unquote(fragment)):
        lines = anchors.get(candidate)
        if lines:
            if len(lines) > 1:
                return f'ambiguous anchor id {candidate!r} at lines {", ".join(map(str, lines))}'
            return None
    if toc and unquote(fragment).startswith('section-'):
        return 'toc'
    return 'missing anchor'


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
    parsed = {}
    fragments = []  # (page, line, attr, value, target page, fragment)
    for page in pages:
        relative = page.relative_to(root).as_posix()
        parser = Links()
        parser.feed(page.read_text(encoding='utf-8'))
        parsed[page] = parser
        page_url = urljoin(prefix, relative)
        base = urljoin(page_url, parser.base) if parser.base is not None else page_url
        for line, tag, attr, value in parser.links:
            if attr == 'data-src' and not value:
                errors.append(f'{relative}:{line}: data-src={value!r}: empty comparison source')
                continue
            requested = urlsplit(value)
            resolved = urlsplit(urljoin(page_url if tag == 'base' else base, value))
            if value.startswith('#') and resolved.path == urlsplit(page_url).path:
                if tag in ('a', 'area') and attr == 'href':
                    fragments.append((relative, line, attr, value, page, requested.fragment))
                continue
            if resolved.scheme not in ('http', 'https') or resolved.netloc != origin.netloc:
                continue
            path = unquote(resolved.path)
            in_site = path == baseurl or path.startswith(baseurl + '/')
            # Absolute links to the owner's other GitHub Pages projects are external.
            if not in_site and (requested.scheme or requested.netloc):
                continue
            checked += 1
            comparison_sources += attr == 'data-src'
            srcset_sources += attr in ('srcset', 'data-srcset')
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
            elif '#' in value and tag in ('a', 'area') and attr == 'href':
                if target.is_dir():
                    target = target / 'index.html'
                if target.suffix.lower() in ('.html', '.htm'):
                    fragments.append((relative, line, attr, value, target, resolved.fragment))

    # Internal fragments, within and across pages, against static ids/a[name].
    toc_links = []
    for relative, line, attr, value, target, fragment in fragments:
        anchors = parsed[target] if target in parsed else None
        if anchors is None:
            continue
        problem = fragment_problem(fragment, anchors.anchors, anchors.toc)
        if problem == 'toc':
            toc_links.append(f'{relative}:{line}: {attr}={value!r}')
        elif problem:
            where = target.relative_to(root).as_posix()
            errors.append(f'{relative}:{line}: {attr}={value!r}: {problem} in {where}')
    for link in toc_links:
        print(f'BROWSER-TOC {link}: id is created by post-toc.js; verify with post-toc.mjs')

    for error in errors:
        print(f'ERROR {error}')
    duplicates = metadata['duplicates']
    for comment_id, files in sorted(duplicates.items(), key=lambda item: item[0]):
        print(f'ERROR duplicate comments_id {comment_id}: {", ".join(files)}')
    print(f'Checked {len(pages)} HTML files, {checked} local references '
          f'(including {comparison_sources} comparison data-src, {srcset_sources} srcset candidates, '
          f'{len(fragments)} internal fragments, {len(toc_links)} left to the browser TOC check); '
          f'{len(errors)} broken references, {len(duplicates)} duplicate comments_id groups.')
    return 1 if errors or duplicates else 0


if __name__ == '__main__':
    sys.exit(main())
