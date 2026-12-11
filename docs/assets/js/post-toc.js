(() => {
  const article = document.querySelector('article.post');
  const prose = article?.querySelector(':scope > .prose');
  const host = article?.querySelector('[data-post-toc]');
  if (!prose || !host || host.firstElementChild) return;
  const headings = [...prose.querySelectorAll('h2, h3')].filter(heading =>
    heading.textContent.trim() && heading.getClientRects().length &&
    !heading.closest('nav, aside, figure, [hidden], [aria-hidden="true"]'));
  if (headings.length < 4) return;

  // Reserve every existing ID, including those outside the article. Old links
  // keep their exact targets; only headings without an ID get a new one.
  const used = new Set([...document.querySelectorAll('[id]')].map(el => el.id));
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'On this page';
  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'On this page');
  const list = document.createElement('ul');
  let parentItem;
  for (const heading of headings) {
    const label = heading.textContent.replace(/\s+/g, ' ').trim();
    if (!heading.id) {
      const slug = label.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join('-') || 'heading';
      const stem = `section-${slug}`;
      let id = stem, suffix = 2;
      while (used.has(id)) id = `${stem}-${suffix++}`;
      heading.id = id;
      used.add(id);
    }
    if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.textContent = label;
    link.href = '#' + encodeURIComponent(heading.id);
    link.addEventListener('click', event => {
      if (!event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        heading.focus({ preventScroll: true });
      }
    });
    item.append(link);
    if (heading.tagName === 'H3' && parentItem) {
      let children = parentItem.querySelector('ul');
      if (!children) { children = document.createElement('ul'); parentItem.append(children); }
      children.append(item);
    } else {
      list.append(item);
      if (heading.tagName === 'H2') parentItem = item;
    }
  }
  nav.append(list);
  details.append(summary, nav);
  host.append(details);
  host.hidden = false;

  // Newly assigned IDs must also work on the very first fragment navigation.
  let fragment;
  try { fragment = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const target = headings.find(heading => heading.id === fragment);
  if (target) requestAnimationFrame(() => target.scrollIntoView({ behavior: 'instant', block: 'start' }));
})();
