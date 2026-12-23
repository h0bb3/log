(() => {
  const root = document.querySelector('[data-search]');
  if (!root) return;
  const form = root.querySelector('form');
  const query = root.querySelector('[name=q]');
  const tag = root.querySelector('[name=tag]');
  const sort = root.querySelector('[name=sort]');
  const submit = form.querySelector('[type=submit]');
  const status = root.querySelector('[role=status]');
  const results = root.querySelector('#search-results');
  const retry = root.querySelector('#search-retry');
  const indexURL = new URL(root.dataset.index, location.href);
  const postBase = indexURL.pathname.slice(0, indexURL.pathname.lastIndexOf('/') + 1);
  const decoder = document.createElement('textarea');
  const plain = value => {
    decoder.innerHTML = value;
    return decoder.value.replace(/\s+/gu, ' ').trim();
  };
  const fold = value => value.normalize('NFKC').toLowerCase();
  const graphemes = Intl.Segmenter && new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const excerptLimit = 190;
  const decomposedLength = value => value.normalize('NFKD').length;
  const normalizeSort = value => value === 'oldest' || value === 'newest' ? value : '';
  const readURL = () => {
    const params = new URLSearchParams(location.search);
    return {
      q: (params.get('q') || '').slice(0, 200),
      tag: params.get('tag') || '',
      sort: normalizeSort(params.get('sort') || ''),
    };
  };
  let state = readURL(), posts = null, loading = false;
  function setInputs() {
    query.value = state.q;
    tag.querySelector('[data-unknown]')?.remove();
    if (state.tag && ![...tag.options].some(option => option.value === state.tag)) {
      const option = new Option(state.tag + ' (not in archive)', state.tag);
      option.dataset.unknown = '';
      tag.add(option);
    }
    tag.value = state.tag;
    sort.value = state.sort;
  }
  function excerpt(post, terms) {
    const hit = terms.map(term => ({ term, at: post.bodyFold.indexOf(term) }))
      .filter(({ at }) => at >= 0)
      .sort((a, b) => a.at - b.at || b.term.length - a.term.length)[0];
    const text = hit ? post.text : post.description || post.text;
    if (text.length <= excerptLimit) return text;

    // Compare lengths in the same decomposed form on both sides. A ring
    // can compose with its letter and a single ligature can match several letters.
    const from = hit ? decomposedLength(post.bodyFold.slice(0, hit.at)) : 0;
    const to = hit ? from + decomposedLength(hit.term) : 0;
    const chars = [];
    let offset = 0, hitStart = 0, hitEnd = 0;
    for (const part of graphemes?.segment(text) ?? text) {
      const segment = part.segment ?? part;
      if (offset < to) {
        if (offset <= from) hitStart = chars.length;
        hitEnd = chars.length + 1;
        offset += decomposedLength(segment);
      }
      chars.push(segment);
      if (offset >= to && chars.length > hitStart + excerptLimit) break;
    }
    if (chars.length <= excerptLimit) return text;

    // Reserve room for the hit before seeking a word boundary in the context.
    const context = Math.min(60, Math.max(0, excerptLimit - (hitEnd - hitStart)));
    let start = Math.max(0, hitStart - context);
    if (start && chars[start - 1] !== ' ') {
      const space = chars.indexOf(' ', start);
      if (space !== -1 && space < hitStart) start = space + 1;
    }
    let end = start + excerptLimit;
    if (chars[end - 1] === ' ') end--;
    return (start ? '…' : '') + chars.slice(start, end).join('') + (end < chars.length ? '…' : '');
  }
  function render() {
    if (!posts) return;
    const terms = [...new Set(fold(state.q).trim().split(/\s+/u).filter(Boolean))];
    const matches = [];
    for (const post of posts) {
      if (state.tag && !post.tags.includes(state.tag)) continue;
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
    for (const { post } of matches) {
      const item = document.createElement('li');
      const heading = document.createElement('h2');
      const link = document.createElement('a');
      link.href = post.url;
      link.textContent = post.title;
      heading.append(link);
      const meta = document.createElement('div');
      meta.className = 'search-meta';
      const time = document.createElement('time');
      time.dateTime = post.date;
      time.textContent = dateFormat.format(post.time);
      meta.append(time, post.tags.length ? ' · ' + post.tags.join(' · ') : '');
      const snippet = document.createElement('p');
      const text = excerpt(post, terms);
      const lead = text.match(/^…\S+/u)?.[0];
      if (lead) {
        const word = document.createElement('span');
        word.className = 'search-lead';
        word.textContent = lead;
        snippet.append(word, text.slice(lead.length));
      } else snippet.textContent = text;
      item.append(heading, meta, snippet);
      fragment.append(item);
    }
    results.replaceChildren(fragment);
    status.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? 'post' : 'posts'}${state.q ? ` matching “${state.q}”` : ''}${state.tag ? ` tagged “${state.tag}”` : ''}.`
      : `0 posts${state.q ? ` match “${state.q}”` : ''}${state.tag ? ` tagged “${state.tag}”` : ''}. ${
        state.q && state.tag ? 'Try fewer words or another tag.' : state.q ? 'Try fewer or different words.' : 'Choose another tag.'}`;
  }
  function apply() {
    state = {
      q: query.value.replace(/\s+/gu, ' ').trim().slice(0, 200),
      tag: tag.value,
      sort: normalizeSort(sort.value),
    };
    const url = new URL(location.href);
    for (const key of ['q', 'tag', 'sort']) {
      if (state[key]) url.searchParams.set(key, state[key]);
      else url.searchParams.delete(key);
    }
    if (url.href !== location.href) history.pushState(null, '', url);
    setInputs();
    if (posts) render(); else load();
  }
  async function load() {
    if (loading) return;
    const retryHadFocus = document.activeElement === retry;
    loading = true;
    submit.disabled = true;
    retry.disabled = true;
    tag.disabled = true;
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
        const time = Date.parse(entry.date);
        if (url.origin !== location.origin || !url.pathname.startsWith(postBase) || !Number.isFinite(time)) throw new Error('Invalid post target');
        const post = { title: plain(entry.title), description: plain(entry.description), text: plain(entry.text), tags: entry.tags.map(plain), date: entry.date, time, url: url.href };
        if (!post.title) throw new Error('Empty title');
        return { ...post, titleFold: fold(post.title), descriptionFold: fold(post.description), bodyFold: fold(post.text), tagsFold: post.tags.map(fold) };
      });
      const tags = [...new Set(posts.flatMap(post => post.tags))].sort((a, b) => a.localeCompare(b));
      tag.replaceChildren(new Option('All tags', ''), ...tags.map(value => new Option(value, value)));
      // Preserve text being drafted while the first request was in flight.
      const draft = query.value;
      setInputs();
      query.value = draft;
      retry.hidden = true;
      render();
    } catch {
      posts = null;
      results.replaceChildren();
      status.textContent = 'Search is unavailable. Try again, or browse the archive above.';
      retry.hidden = false;
    } finally {
      clearTimeout(timeout);
      loading = false;
      submit.disabled = false;
      retry.disabled = false;
      tag.disabled = false;
      sort.disabled = false;
      if (retryHadFocus && (document.activeElement === retry || document.activeElement === document.body)) {
        (retry.hidden ? query : retry).focus();
      }
    }
  }
  form.hidden = false;
  setInputs();
  form.addEventListener('submit', event => { event.preventDefault(); apply(); });
  tag.addEventListener('change', apply);
  sort.addEventListener('change', apply);
  retry.addEventListener('click', load);
  window.addEventListener('popstate', () => { state = readURL(); setInputs(); render(); });
  load();
})();
