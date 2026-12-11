#!/usr/bin/env python3
"""Check exported text/geometry and render representative pages. Requires PyMuPDF."""
from pathlib import Path
import json
import re
import sys
import unicodedata
import fitz

root = Path(sys.argv[1])
def normalized(text):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', text)).replace('\u00ad', '').casefold()

for entry in json.loads((root / 'manifest.json').read_text()):
    document = fitz.open(root / entry['file'])
    text = ''.join(page.get_text() for page in document)
    searchable = normalized(text)
    missing = [part for part in entry['text'] if normalized(part) not in searchable]
    assert not missing, (entry['file'], 'missing article text', missing[:8])
    assert all(normalized(label) in searchable for label in entry['labels'])
    label_pages = [{i for i, page in enumerate(document) if normalized(label) in normalized(page.get_text())} for label in entry['labels']]
    for left, right in zip(label_pages[::2], label_pages[1::2]):
        assert left & right, (entry['file'], 'comparison pair split across pages')
    assert document[-1].get_text().strip(), (entry['file'], 'blank last page')
    images = sum(len(page.get_image_info()) for page in document)
    assert images >= len(entry['images']), (entry['file'], 'missing printed images', images, len(entry['images']))
    for number, page in enumerate(document, 1):
        for word in page.get_text('words'):
            assert word[0] >= 35 and word[2] <= page.rect.width - 35, (entry['file'], number, 'text outside horizontal page margins', word)
    # First/last plus a middle page containing code/table/images are retained
    # outside the repository for visual review.
    review_pages = {0, len(document) // 2, len(document) - 1}
    for pages in label_pages: review_pages.update(pages)
    if entry['file'].startswith('table-'):
        review_pages.update(i for i, page in enumerate(document) if 'METRIC' in page.get_text())
    for index in sorted(review_pages):
        document[index].get_pixmap(matrix=fitz.Matrix(1.25, 1.25)).save(root / f"{Path(entry['file']).stem}-page-{index + 1}.png")
    print(f"PASS {entry['file']}: {len(document)} pages, all {len(entry['text'])} text fragments, {images} images, labels, margins and last page")
