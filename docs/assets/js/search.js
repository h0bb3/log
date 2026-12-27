(() => {
  const root = document.querySelector('[data-search]');
  if (!root) return;
  const form = root.querySelector('form');
  const query = root.querySelector('[name=q]');
  const tag = root.querySelector('[name=tag]');
  const year = root.querySelector('[name=year]');
  const sort = root.querySelector('[name=sort]');
  const submit = form.querySelector('[type=submit]');
  const clear = root.querySelector('#search-clear');
  const status = root.querySelector('[role=status]');
  const projectsBox = root.querySelector('#search-projects');
  const projectsHeading = root.querySelector('#search-projects-heading');
  const projectsList = root.querySelector('#search-project-list');
  const projectsData = document.querySelector('#search-projects-data');
  const results = root.querySelector('#search-results');
  const retry = root.querySelector('#search-retry');
  const indexURL = new URL(root.dataset.index, location.href);
  const postBase = indexURL.pathname.slice(0, indexURL.pathname.lastIndexOf('/') + 1);
  const decoder = document.createElement('textarea');
  const decodeEntities = value => {
    decoder.innerHTML = value;
    return decoder.value;
  };
  const plain = value => decodeEntities(value).replace(/\s+/gu, ' ').trim();
  const fold = value => value.normalize('NFKC').toLowerCase();
  const endsWord = /[\p{L}\p{N}]$/u;
  function hasWordPrefix(text, term) {
    let at = text.indexOf(term);
    while (at >= 0) {
      if (at === 0 || !endsWord.test(text.slice(Math.max(0, at - 2), at))) return true;
      at = text.indexOf(term, at + 1);
    }
    return false;
  }
  const graphemes = Intl.Segmenter && new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const excerptLimit = 190;
  const decomposedLength = value => value.normalize('NFKD').length;
  const normalizeSort = value => value === 'oldest' || value === 'newest' ? value : '';
  const normalizeYear = value => /^\d{4}$/.test(value) ? value : '';
  const readURL = () => {
    const params = new URLSearchParams(location.search);
    return {
      q: (params.get('q') || '').slice(0, 200),
      tag: params.get('tag') || '',
      year: normalizeYear(params.get('year') || ''),
      sort: normalizeSort(params.get('sort') || ''),
    };
  };
  let state = readURL(), posts = null, loading = false;
  function parseProjects() {
    if (!projectsData) return [];
    try {
      const raw = JSON.parse(projectsData.textContent || '[]');
      if (!Array.isArray(raw)) return [];
      const list = [];
      for (let i = 0; i < raw.length; i++) {
        const entry = raw[i];
        if (!entry || !['name', 'kind', 'blurb', 'url', 'cta'].every(key => typeof entry[key] === 'string')) continue;
        let url;
        try { url = new URL(entry.url, indexURL); } catch { continue; }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
        const name = plain(entry.name), kind = plain(entry.kind), blurb = plain(entry.blurb), cta = plain(entry.cta);
        if (!name || !cta) continue;
        const host = url.host + url.pathname.replace(/\/+$/u, '');
        list.push({
          order: i, name, kind, blurb, cta, url: url.href, host,
          nameFold: fold(name), kindFold: fold(kind), blurbFold: fold(blurb),
        });
      }
      return list;
    } catch {
      return [];
    }
  }
  const projects = parseProjects();
  function matchProjects(terms) {
    if (!terms.length || state.tag || state.year || !projects.length) return [];
    const matched = [];
    for (const project of projects) {
      let nameHits = 0, score = 0;
      for (const term of terms) {
        if (project.nameFold.includes(term)) nameHits++;
        else if (hasWordPrefix(project.kindFold, term)) score += 5;
        else if (hasWordPrefix(project.blurbFold, term)) score += 1;
        else { score = -1; break; }
      }
      if (score >= 0) matched.push({ project, nameHits, score });
    }
    matched.sort((a, b) => b.nameHits - a.nameHits || b.score - a.score || a.project.order - b.project.order);
    return matched.map(({ project }) => project);
  }
  function renderProjects(matched) {
    if (!projectsBox || !projectsList) return;
    if (!matched.length) {
      projectsBox.hidden = true;
      projectsList.replaceChildren();
      return;
    }
    if (projectsHeading) {
      projectsHeading.textContent = matched.length === 1 ? 'Live project' : 'Live projects';
    }
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < matched.length; i++) {
      const project = matched[i];
      const item = document.createElement('li');
      item.className = 'search-project';
      const meta = document.createElement('div');
      meta.className = 'search-project-meta';
      const live = document.createElement('span');
      live.className = 'search-live';
      live.textContent = 'Live';
      meta.append(live);
      if (project.kind) {
        const kind = document.createElement('span');
        kind.className = 'search-project-kind';
        kind.textContent = project.kind;
        meta.append(kind);
      }
      const heading = document.createElement('h3');
      heading.id = `search-project-${i}`;
      const titleLink = document.createElement('a');
      titleLink.href = project.url;
      titleLink.textContent = project.name;
      heading.append(titleLink);
      const blurb = document.createElement('p');
      blurb.className = 'search-project-blurb';
      blurb.textContent = project.blurb;
      const actions = document.createElement('div');
      actions.className = 'search-project-actions';
      const cta = document.createElement('a');
      cta.className = 'btn';
      cta.href = project.url;
      cta.setAttribute('aria-describedby', heading.id);
      const arrow = document.createElement('span');
      arrow.className = 'arr';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '→';
      cta.append(project.cta + ' ', arrow);
      const host = document.createElement('span');
      host.className = 'search-project-host';
      host.textContent = project.host;
      actions.append(cta, host);
      item.append(meta, heading, blurb, actions);
      fragment.append(item);
    }
    projectsList.replaceChildren(fragment);
    projectsBox.hidden = false;
  }
  function syncClear() {
    if (clear) clear.hidden = !(state.q || state.tag || state.year || state.sort || query.value);
  }
  function setInputs() {
    query.value = state.q;
    for (const [select, value] of [[tag, state.tag], [year, state.year]]) {
      select.querySelector('[data-unknown]')?.remove();
      if (value && ![...select.options].some(option => option.value === value)) {
        // Until the index has loaded, nothing is known to be missing from it.
        const option = new Option(posts ? value + ' (not in archive)' : value, value);
        option.dataset.unknown = '';
        select.add(option);
      }
      select.value = value;
    }
    sort.value = state.sort;
    syncClear();
  }
  function parseBody(rawText, rawSections) {
    if (rawSections === undefined) {
      const text = plain(rawText);
      return { text, bodyFold: fold(text), sections: [] };
    }
    if (!Array.isArray(rawSections)) throw new Error('Invalid post sections');
    if (!rawSections.length) {
      const text = plain(rawText);
      return { text, bodyFold: fold(text), sections: [] };
    }
    // Liquid's string size counts Unicode code points, while JS String.slice counts UTF-16 units.
    // Slice raw text by code points before entity decoding so section boundaries stay exact across
    // HTML entities and astral-plane characters (e.g. emoji).
    const points = Array.from(rawText);
    const parsed = [];
    let prevAt = -1;
    for (const item of rawSections) {
      if (!Array.isArray(item) || item.length !== 3) throw new Error('Invalid post section');
      const [at, rawId, rawTitle] = item;
      if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at <= prevAt || at > points.length ||
          typeof rawId !== 'string' || typeof rawTitle !== 'string') throw new Error('Invalid post section');
      const id = decodeEntities(rawId);
      const title = plain(rawTitle);
      if (!id || /\s/u.test(id) || !title) throw new Error('Invalid post section');
      parsed.push({ at, id, title });
      prevAt = at;
    }
    const slices = [];
    if (parsed[0].at > 0) slices.push({ raw: points.slice(0, parsed[0].at).join(''), section: null });
    for (let i = 0; i < parsed.length; i++) {
      const end = i + 1 < parsed.length ? parsed[i + 1].at : points.length;
      slices.push({ raw: points.slice(parsed[i].at, end).join(''), section: parsed[i] });
    }
    const textParts = [], foldParts = [], sections = [];
    let foldOffset = 0;
    for (const slice of slices) {
      const decoded = plain(slice.raw);
      if (!decoded) continue;
      if (foldParts.length) foldOffset += 1;
      if (slice.section) sections.push({ at: foldOffset, id: slice.section.id, title: slice.section.title });
      const folded = fold(decoded);
      textParts.push(decoded);
      foldParts.push(folded);
      foldOffset += folded.length;
    }
    return { text: textParts.join(' '), bodyFold: foldParts.join(' '), sections };
  }
  function pickHit(post, terms, titleHits) {
    if (!terms.length) return { hit: null, section: null };
    const allInTitle = titleHits === terms.length;
    if (!post.sections.length || allInTitle) {
      const hit = terms.map(term => ({ term, at: post.bodyFold.indexOf(term) }))
        .filter(({ at }) => at >= 0)
        .sort((a, b) => a.at - b.at || b.term.length - a.term.length)[0] || null;
      return { hit, section: null };
    }
    const ranges = [];
    if (post.sections[0].at > 0) ranges.push({ start: 0, end: post.sections[0].at, section: null });
    for (let i = 0; i < post.sections.length; i++) {
      const end = i + 1 < post.sections.length ? post.sections[i + 1].at : post.bodyFold.length;
      ranges.push({ start: post.sections[i].at, end, section: post.sections[i] });
    }
    let best = null;
    for (const range of ranges) {
      const slice = post.bodyFold.slice(range.start, range.end);
      let total = 0, nonTitle = 0, firstAny = null, firstNonTitle = null;
      for (const term of terms) {
        const rel = slice.indexOf(term);
        if (rel < 0) continue;
        total++;
        const candidate = { term, at: range.start + rel };
        if (!firstAny || candidate.at < firstAny.at || (candidate.at === firstAny.at && candidate.term.length > firstAny.term.length)) {
          firstAny = candidate;
        }
        if (!post.titleFold.includes(term)) {
          nonTitle++;
          if (!firstNonTitle || candidate.at < firstNonTitle.at || (candidate.at === firstNonTitle.at && candidate.term.length > firstNonTitle.term.length)) {
            firstNonTitle = candidate;
          }
        }
      }
      if (!total) continue;
      if (!best || nonTitle > best.nonTitle || (nonTitle === best.nonTitle && total > best.total)) {
        best = { nonTitle, total, hit: firstNonTitle || firstAny, section: range.section };
      }
    }
    return best ? { hit: best.hit, section: best.section } : { hit: null, section: null };
  }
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
  function excerpt(post, terms, titleHits = 0) {
    const { hit, section } = pickHit(post, terms, titleHits);
    const text = hit ? post.text : post.description || post.text;
    if (text.length <= excerptLimit) return { text, leadEllipsis: false, trailEllipsis: false, section };

    // Compare lengths in the same decomposed form on both sides. A ring
    // can compose with its letter and a single ligature can match several letters.
    const from = hit ? decomposedLength(post.bodyFold.slice(0, hit.at)) : 0;
    const to = hit ? from + decomposedLength(hit.term) : 0;
    const secFrom = section ? decomposedLength(post.bodyFold.slice(0, section.at)) : 0;
    const chars = [];
    let offset = 0, hitStart = 0, hitEnd = 0, secStart = 0;
    for (const part of graphemes?.segment(text) ?? text) {
      const segment = part.segment ?? part;
      if (offset < to) {
        if (section && offset <= secFrom) secStart = chars.length;
        if (offset <= from) hitStart = chars.length;
        hitEnd = chars.length + 1;
        offset += decomposedLength(segment);
      }
      chars.push(segment);
      if (offset >= to && chars.length > hitStart + excerptLimit) break;
    }
    if (chars.length <= excerptLimit) return { text, leadEllipsis: false, trailEllipsis: false, section };

    // Reserve room for the hit before seeking a word boundary in the context.
    const context = Math.min(60, Math.max(0, excerptLimit - (hitEnd - hitStart)));
    let start = Math.max(secStart, hitStart - context);
    if (start > secStart && chars[start - 1] !== ' ') {
      const space = chars.indexOf(' ', start);
      if (space !== -1 && space < hitStart) start = space + 1;
    }
    let end = start + excerptLimit;
    if (chars[end - 1] === ' ') end--;
    return {
      text: chars.slice(start, end).join(''),
      leadEllipsis: start > 0,
      trailEllipsis: end < chars.length,
      section,
    };
  }
  function render() {
    if (!posts) return;
    const terms = [...new Set(fold(state.q).trim().split(/\s+/u).filter(Boolean))];
    const matches = [];
    for (const post of posts) {
      if (state.tag && !post.tags.includes(state.tag)) continue;
      if (state.year && post.year !== state.year) continue;
      let score = 0, titleHits = 0;
      for (const term of terms) {
        if (post.titleFold.includes(term)) titleHits++;
        else if (post.descriptionFold.includes(term)) score += 10;
        else if (post.tagsFold.some(value => value.includes(term))) score += 5;
        else if (post.bodyFold.includes(term)) score += 1;
        else { score = -1; break; }
      }
      if (score >= 0) matches.push({ post, score, titleHits });
    }
    if (state.sort === 'oldest') {
      matches.sort((a, b) => a.post.time - b.post.time || a.post.url.localeCompare(b.post.url));
    } else if (state.sort === 'newest') {
      matches.sort((a, b) => b.post.time - a.post.time || a.post.url.localeCompare(b.post.url));
    } else {
      matches.sort((a, b) => b.titleHits - a.titleHits || b.score - a.score || b.post.time - a.post.time || a.post.url.localeCompare(b.post.url));
    }
    const fragment = document.createDocumentFragment();
    const dateFormat = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    for (let i = 0; i < matches.length; i++) {
      const { post, titleHits } = matches[i];
      const { text, leadEllipsis, trailEllipsis, section } = excerpt(post, terms, titleHits);
      const item = document.createElement('li');
      const heading = document.createElement('h2');
      const link = document.createElement('a');
      link.href = section ? `${post.url}#${encodeURIComponent(section.id)}` : post.url;
      appendHighlighted(link, post.title, terms);
      heading.append(link);
      const meta = document.createElement('div');
      meta.className = 'search-meta';
      const time = document.createElement('time');
      time.dateTime = post.date;
      // The day as written, like the archive and the Year filter.
      time.textContent = dateFormat.format(Date.parse(post.date.slice(0, 10)));
      meta.append(time, post.tags.length ? ' · ' + post.tags.join(' · ') : '');
      const snippet = document.createElement('p');
      const firstWord = leadEllipsis ? text.match(/^\S+/u)?.[0] || '' : '';
      if (firstWord) {
        const word = document.createElement('span');
        word.className = 'search-lead';
        word.append('…');
        appendHighlighted(word, firstWord, terms);
        const rest = text.slice(firstWord.length);
        if (rest) {
          snippet.append(word);
          appendHighlighted(snippet, rest, terms);
          if (trailEllipsis) snippet.append('…');
        } else {
          if (trailEllipsis) word.append('…');
          snippet.append(word);
        }
      } else {
        if (leadEllipsis) snippet.append('…');
        appendHighlighted(snippet, text, terms);
        if (trailEllipsis) snippet.append('…');
      }
      if (section) {
        const sec = document.createElement('div');
        sec.className = 'search-section';
        sec.id = `search-section-${i}`;
        const sr = document.createElement('span');
        sr.className = 'search-sr';
        sr.textContent = 'Section: ';
        sec.append(sr, section.title);
        link.setAttribute('aria-describedby', sec.id);
        item.append(heading, meta, sec, snippet);
      } else {
        item.append(heading, meta, snippet);
      }
      fragment.append(item);
    }
    results.replaceChildren(fragment);
    const projectMatches = matchProjects(terms);
    renderProjects(projectMatches);
    const projectSummary = projectMatches.length
      ? ` and ${projectMatches.length} ${projectMatches.length === 1 ? 'live project' : 'live projects'}`
      : '';
    const filtered = `${state.tag ? ` tagged “${state.tag}”` : ''}${state.year ? ` from ${state.year}` : ''}`;
    const filters = [state.tag && 'tag', state.year && 'year'].filter(Boolean).join(' or ');
    status.textContent = matches.length || projectMatches.length
      ? `${matches.length} ${matches.length === 1 ? 'post' : 'posts'}${projectSummary}${state.q ? ` matching “${state.q}”` : ''}${filtered}.`
      : `0 posts${state.q ? ` match “${state.q}”` : ''}${filtered}.${
        state.q && filters ? ` Try fewer words or another ${filters}.` : state.q ? ' Try fewer or different words.' : filters ? ` Choose another ${filters}.` : ''}`;
  }
  function apply() {
    state = {
      q: query.value.replace(/\s+/gu, ' ').trim().slice(0, 200),
      tag: tag.value,
      year: normalizeYear(year.value),
      sort: normalizeSort(sort.value),
    };
    const url = new URL(location.href);
    for (const key of ['q', 'tag', 'year', 'sort']) {
      if (state[key]) url.searchParams.set(key, state[key]);
      else url.searchParams.delete(key);
    }
    if (url.href !== location.href) history.pushState(null, '', url);
    setInputs();
    if (posts) render(); else load();
  }
  function reset() {
    query.value = '';
    tag.value = '';
    year.value = '';
    sort.value = '';
    apply();
    query.focus();
  }
  function load() {
    if (loading) return;
    // Let the r shortcut share this request, including while it is still in flight.
    root.postURLs = loadIndex().then(() => posts?.map(post => post.url) || []);
  }
  async function loadIndex() {
    const retryHadFocus = document.activeElement === retry;
    loading = true;
    submit.disabled = true;
    if (clear) clear.disabled = true;
    retry.disabled = true;
    tag.disabled = true;
    year.disabled = true;
    sort.disabled = true;
    status.textContent = 'Loading posts…';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(indexURL, { signal: controller.signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('Index response failed');
      const data = await response.json();
      if (data.version !== 1 || !Array.isArray(data.posts)) throw new Error('Invalid index');
      posts = data.posts.map(entry => {
        if (!entry || !['title', 'date', 'url', 'description', 'text'].every(key => typeof entry[key] === 'string') ||
            !Array.isArray(entry.tags) || !entry.tags.every(value => typeof value === 'string')) throw new Error('Invalid post');
        const url = new URL(entry.url, indexURL);
        url.hash = '';
        const time = Date.parse(entry.date);
        if (url.origin !== location.origin || !url.pathname.startsWith(postBase) || !Number.isFinite(time) || !/^\d{4}-/.test(entry.date)) throw new Error('Invalid post target');
        const body = parseBody(entry.text, entry.sections);
        const post = { title: plain(entry.title), description: plain(entry.description), text: body.text, tags: entry.tags.map(plain), date: entry.date, year: entry.date.slice(0, 4), time, url: url.href, sections: body.sections };
        if (!post.title) throw new Error('Empty title');
        return { ...post, titleFold: fold(post.title), descriptionFold: fold(post.description), bodyFold: body.bodyFold, tagsFold: post.tags.map(fold) };
      });
      const tags = [...new Set(posts.flatMap(post => post.tags))].sort((a, b) => a.localeCompare(b));
      tag.replaceChildren(new Option('All tags', ''), ...tags.map(value => new Option(value, value)));
      // The year as written in the date is the one the archive groups by.
      const years = [...new Set(posts.map(post => post.year))].sort().reverse();
      year.replaceChildren(new Option('All years', ''), ...years.map(value => new Option(value, value)));
      // Preserve text being drafted while the first request was in flight.
      const draft = query.value;
      setInputs();
      query.value = draft;
      syncClear();
      retry.hidden = true;
      render();
    } catch {
      posts = null;
      results.replaceChildren();
      renderProjects([]);
      status.textContent = 'Search is unavailable. Try again, or browse the archive above.';
      retry.hidden = false;
    } finally {
      clearTimeout(timeout);
      loading = false;
      submit.disabled = false;
      if (clear) clear.disabled = false;
      retry.disabled = false;
      tag.disabled = false;
      year.disabled = false;
      sort.disabled = false;
      if (retryHadFocus && (document.activeElement === retry || document.activeElement === document.body)) {
        (retry.hidden ? query : retry).focus();
      }
    }
  }
  form.hidden = false;
  setInputs();
  form.addEventListener('submit', event => { event.preventDefault(); apply(); });
  query.addEventListener('input', syncClear);
  tag.addEventListener('change', apply);
  year.addEventListener('change', apply);
  sort.addEventListener('change', apply);
  if (clear) clear.addEventListener('click', reset);
  retry.addEventListener('click', load);
  window.addEventListener('popstate', () => { state = readURL(); setInputs(); render(); });
  load();
})();
