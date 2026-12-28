  const decoder = document.createElement('textarea');
  const decodeEntities = value => {
    decoder.innerHTML = value;
    return decoder.value;
  };
  const plain = value => decodeEntities(value).replace(/\s+/gu, ' ').trim();
  const fold = value => value.normalize('NFKC').toLowerCase();
  const graphemes = Intl.Segmenter && new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const decomposedLength = value => value.normalize('NFKD').length;
  function appendHighlighted(container, text, terms) {
    if (!text) return;
    if (!terms.length) {
      container.append(text);
      return;
    }
    const folded = fold(text);
    const raw = [];
    for (const term of terms) {
      let at = folded.indexOf(term);
      while (at >= 0) {
        raw.push([at, at + term.length]);
        at = folded.indexOf(term, at + 1);
      }
    }
    if (!raw.length) {
      container.append(text);
      return;
    }
    raw.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const ranges = [];
    for (const [start, end] of raw) {
      const prev = ranges[ranges.length - 1];
      if (prev && start <= prev[1]) {
        if (end > prev[1]) prev[1] = end;
      } else {
        ranges.push([start, end]);
      }
    }
    const decomposed = ranges.map(([start, end]) => [
      decomposedLength(folded.slice(0, start)),
      decomposedLength(folded.slice(0, end)),
    ]);
    let offset = 0, rangeIndex = 0, marked = false, buffer = '';
    const flush = () => {
      if (!buffer) return;
      if (marked) {
        const mark = document.createElement('mark');
        mark.textContent = buffer;
        container.append(mark);
      } else {
        container.append(buffer);
      }
      buffer = '';
    };
    for (const part of graphemes?.segment(text) ?? text) {
      const segment = part.segment ?? part;
      const len = decomposedLength(fold(segment));
      const segEnd = offset + len;
      while (rangeIndex < decomposed.length && decomposed[rangeIndex][1] <= offset) {
        rangeIndex++;
      }
      const hit = rangeIndex < decomposed.length && (len > 0
        ? decomposed[rangeIndex][0] < segEnd && decomposed[rangeIndex][1] > offset
        : decomposed[rangeIndex][0] < offset && decomposed[rangeIndex][1] > offset);
      if (hit !== marked) {
        flush();
        marked = hit;
      }
      buffer += segment;
      offset = segEnd;
    }
    flush();
  }
