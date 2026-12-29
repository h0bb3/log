---
layout: null
sitemap: false
---
(() => {
  const root = document.querySelector('[data-search]');
  if (!root) return;
  const form = root.querySelector('form');
  const query = root.querySelector('[name=q]');
  const tag = root.querySelector('[name=tag]');
  const series = root.querySelector('[name=series]');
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
{% include search-highlight.js %}
  const endsWord = /[\p{L}\p{N}]$/u;
  function hasWordPrefix(text, term) {
    let at = text.indexOf(term);
    while (at >= 0) {
      if (at === 0 || !endsWord.test(text.slice(Math.max(0, at - 2), at))) return true;
      at = text.indexOf(term, at + 1);
    }
    return false;
  }
  const excerptLimit = 190;
  const normalizeSort = value => value === 'oldest' || value === 'newest' ? value : '';
  const normalizeYear = value => /^\d{4}$/.test(value) ? value : '';
  // Registered series, key to name. Which of them have posts is known once the index has loaded.
  const seriesNames = new Map(JSON.parse(document.querySelector('#search-series-data').textContent)
    .filter(([, name]) => name).map(([key, name]) => [key, plain(name)]));
  const readURL = () => {
    const params = new URLSearchParams(location.search);
    return {
      q: (params.get('q') || '').slice(0, 200),
      tag: params.get('tag') || '',
      series: params.get('series') || '',
      year: normalizeYear(params.get('year') || ''),
      sort: normalizeSort(params.get('sort') || ''),
    };
  };
  let state = readURL(), posts = null;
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
    if (!terms.length || state.tag || state.series || state.year || !projects.length) return [];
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
    if (clear) clear.hidden = !(state.q || state.tag || state.series || state.year || state.sort || query.value);
  }
  function setInputs() {
    query.value = state.q;
    for (const [select, value] of [[tag, state.tag], [series, state.series], [year, state.year]]) {
      select.querySelector('[data-unknown]')?.remove();
      if (value && ![...select.options].some(option => option.value === value)) {
        // Until the index has loaded, nothing is known to be missing from it.
        const label = select === series ? seriesNames.get(value) || value : value;
        const option = new Option(posts ? label + ' (not in archive)' : label, value);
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
      if (state.series && post.series !== state.series) continue;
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
    } else if (state.series && !terms.length) {
      // Without words there is no relevance, so list a series in reading order.
      matches.sort((a, b) => a.post.part - b.post.part);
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
      meta.append(time);
      if (post.series) {
        const part = document.createElement('span');
        part.className = 'search-series';
        part.textContent = `${seriesNames.get(post.series)}, part ${post.part} of ${post.parts}`;
        meta.append(' · ', part);
      }
      meta.append(post.tags.length ? ' · ' + post.tags.join(' · ') : '');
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
    const filtered = `${state.tag ? ` tagged “${state.tag}”` : ''}${
      state.series ? ` in the series “${seriesNames.get(state.series) || state.series}”` : ''}${state.year ? ` from ${state.year}` : ''}`;
    const filters = [state.tag && 'tag', state.series && 'series', state.year && 'year'].filter(Boolean)
      .join(', ').replace(/, (?=\w+$)/, ' or ');
    status.textContent = matches.length || projectMatches.length
      ? `${matches.length} ${matches.length === 1 ? 'post' : 'posts'}${projectSummary}${state.q ? ` matching “${state.q}”` : ''}${filtered}.`
      : `0 posts${state.q ? ` match “${state.q}”` : ''}${filtered}.${
        state.q && filters ? ` Try fewer words or another ${filters}.` : state.q ? ' Try fewer or different words.' : filters ? ` Choose another ${filters}.` : ''}`;
  }
  function apply() {
    state = {
      q: query.value.replace(/\s+/gu, ' ').trim().slice(0, 200),
      tag: tag.value,
      series: series.value,
      year: normalizeYear(year.value),
      sort: normalizeSort(sort.value),
    };
    const url = new URL(location.href);
    for (const key of ['q', 'tag', 'series', 'year', 'sort']) {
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
    series.value = '';
    year.value = '';
    sort.value = '';
    apply();
    query.focus();
  }
  // Share in-flight requests with Quick jump and Random post.
  let request;
  root.loadPosts = load;
  function load() {
    return request ??= loadIndex();
  }
  async function loadIndex() {
    const retryHadFocus = document.activeElement === retry;
    const controls = [submit, clear, retry, tag, series, year, sort].filter(Boolean);
    for (const control of controls) control.disabled = true;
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
            !Array.isArray(entry.tags) || !entry.tags.every(value => typeof value === 'string') ||
            !['undefined', 'string'].includes(typeof entry.series)) throw new Error('Invalid post');
        const url = new URL(entry.url, indexURL);
        url.hash = '';
        const time = Date.parse(entry.date);
        if (url.origin !== location.origin || !url.pathname.startsWith(postBase) || !Number.isFinite(time) || !/^\d{4}-/.test(entry.date)) throw new Error('Invalid post target');
        const body = parseBody(entry.text, entry.sections);
        const post = { title: plain(entry.title), description: plain(entry.description), text: body.text, tags: entry.tags.map(plain), series: seriesNames.has(entry.series) ? entry.series : '', date: entry.date, year: entry.date.slice(0, 4), time, url: url.href, sections: body.sections };
        if (!post.title) throw new Error('Empty title');
        return { ...post, titleFold: fold(post.title), descriptionFold: fold(post.description), bodyFold: body.bodyFold, tagsFold: post.tags.map(fold) };
      });
      // Same order as the series box in the article: date, then unescaped URL.
      const used = [...seriesNames].filter(([key]) => {
        const parts = posts.filter(post => post.series === key)
          .sort((a, b) => a.time - b.time || (decodeURIComponent(a.url) < decodeURIComponent(b.url) ? -1 : 1));
        parts.forEach((post, i) => { post.part = i + 1; post.parts = parts.length; });
        return parts.length;
      });
      series.replaceChildren(new Option('All series', ''), ...used.map(([key, name]) => new Option(name, key)));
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
      return data.posts.map(({ url, title, series, sections }) => ({ url, title, series, sections }));
    } catch {
      request = null;
      posts = null;
      results.replaceChildren();
      renderProjects([]);
      status.textContent = 'Search is unavailable. Try again, or browse the archive above.';
      retry.hidden = false;
    } finally {
      clearTimeout(timeout);
      for (const control of controls) control.disabled = false;
      if (retryHadFocus && (document.activeElement === retry || document.activeElement === document.body)) {
        (retry.hidden ? query : retry).focus();
      }
    }
  }
  form.hidden = false;
  setInputs();
  // On a phone the form fills the screen and the answer to Search lands below it. When less than
  // 160 px of it shows (in the part of the page a zoom or the keyboard leaves visible), a touch
  // screen gets the count line at the top, with focus on it so the keyboard closes and Tab goes
  // on to the first hit. With a keyboard, focus stays where it is and that control goes to the
  // top: the whole form for the words field, the Search button itself when it was pressed, since
  // at large text the form is taller than the window. At once, not smoothly: the list has already
  // changed. Choosing in a list moves nothing, since the next list is often chosen right after.
  function answer() {
    apply();
    const view = window.visualViewport;
    const bottom = view ? view.offsetTop + view.height : innerHeight;
    if (bottom - status.getBoundingClientRect().top >= 160) return;
    if (matchMedia('(pointer: coarse)').matches) {
      status.tabIndex = -1;
      status.focus({ preventScroll: true });
      status.scrollIntoView({ block: 'start', behavior: 'instant' });
    } else {
      const active = document.activeElement;
      (form.contains(active) && active !== query ? active : form).scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); answer(); });
  query.addEventListener('input', syncClear);
  tag.addEventListener('change', apply);
  series.addEventListener('change', apply);
  year.addEventListener('change', apply);
  sort.addEventListener('change', apply);
  if (clear) clear.addEventListener('click', reset);
  retry.addEventListener('click', load);
  window.addEventListener('popstate', () => { state = readURL(); setInputs(); render(); });
  load();
})();
