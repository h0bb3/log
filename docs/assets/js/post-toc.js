(() => {
  const article = document.querySelector('article.post');
  const prose = article?.querySelector(':scope > .prose');
  const host = article?.querySelector('[data-post-toc]');
  if (!prose || !host || host.querySelector('nav')) return;
  const headings = [...prose.querySelectorAll('h2, h3')].filter(heading =>
    heading.textContent.trim() && heading.getClientRects().length &&
    !heading.closest('nav, aside, figure, [hidden], [aria-hidden="true"]'));
  // The layout put a closed box here if it counted four headings; take it away if they do not all count.
  if (headings.length < 4) { host.hidden = true; host.replaceChildren(); return; }

  // Reserve every existing ID, including those outside the article. Old links
  // keep their exact targets; only headings without an ID get a new one.
  const used = new Set([...document.querySelectorAll('[id]')].map(el => el.id));
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  const count = document.createElement('span');
  count.className = 'post-toc-count';
  count.textContent = ` · ${headings.length} sections`;
  summary.append('On this page', count);
  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'On this page');
  const list = document.createElement('ul');
  const wide = matchMedia('(min-width: 87.5rem)');
  const entries = [];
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
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      choose(heading);
      if (!wide.matches && details.open) {
        // Collapse first so layout settles before jumping to the heading (t1168).
        event.preventDefault();
        details.open = false;
        if (location.hash !== link.hash) location.hash = link.hash;
        else heading.scrollIntoView({ block: 'start' });
      }
      heading.focus({ preventScroll: true });
    });
    item.append(link);
    entries.push({ heading, link });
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
  host.replaceChildren(details);
  host.hidden = false;

  // Wide screens show the list open in the margin (CSS makes it sticky). Below
  // that it stays a compact closed details above the text, so it is only in view
  // before the first section. There it keeps marking the section the reader last
  // moved down in; the way back up to the list does not count as reading.
  let current = null, lastRead = null, lastY = 0, lastHeight = 0, movedAt = 0, queued = false, resized = false;
  // A heading that was jumped to is the marked one from when the scroll has settled until the reader moves on.
  let chosen = null, chosenY = null, settling;
  function mark() {
    queued = false;
    // Where a heading lands after a jump: a chosen section is always the marked one.
    const landing = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) +
      (parseFloat(getComputedStyle(headings[0]).scrollMarginTop) || 0) + 2;
    const line = wide.matches ? Math.max(innerHeight * .3, landing) : landing;
    let active = null;
    for (const entry of entries) {
      if (entry.heading.getBoundingClientRect().top <= line) active = entry; else break;
    }
    // On a tall screen the last headings cannot reach the line.
    const height = document.documentElement.scrollHeight;
    if (scrollY > 0 && scrollY + innerHeight >= height - 2) active = entries.at(-1);
    if (chosenY !== null && (Math.abs(scrollY - chosenY) > 2 || (resized && !inView(chosen)))) chosen = chosenY = null;
    if (chosenY !== null) active = lastRead = chosen;
    // The browser also moves the page itself just after its layout changes; that is not reading.
    if (resized || height !== lastHeight) movedAt = performance.now();
    if (active && (!lastRead || (scrollY > lastY && performance.now() - movedAt > 300))) lastRead = active;
    lastY = scrollY;
    lastHeight = height;
    resized = false;
    if (!wide.matches) active ??= lastRead;
    if (active === current) return;
    current?.link.removeAttribute('aria-current');
    current = active;
    current?.link.setAttribute('aria-current', 'location');
    reveal();
  }
  // Only the margin list scrolls by itself; below 87.5rem nothing may move the page.
  function reveal() {
    if (!wide.matches || !current) return;
    const link = current.link.getBoundingClientRect(), box = host.getBoundingClientRect();
    if (link.top < box.top || link.bottom > box.bottom) host.scrollTop += link.top - box.top - box.height / 3;
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(mark); } }
  function inView(entry) {
    const top = entry.heading.getBoundingClientRect().top;
    return top >= 0 && top < innerHeight;
  }
  function choose(heading) {
    chosen = entries.find(entry => entry.heading === heading) ?? null;
    chosenY = null;
    settle();
  }
  function settle() {
    clearTimeout(settling);
    settling = setTimeout(() => {
      if (chosen && inView(chosen)) chosenY = scrollY;
      else chosen = null; // the jump was interrupted
      queue();
    }, 200);
  }
  function layout() { details.open = wide.matches; mark(); reveal(); }
  layout();
  wide.addEventListener?.('change', layout);
  addEventListener('scroll', () => { queue(); if (chosen && chosenY === null) settle(); }, { passive: true });
  addEventListener('resize', () => { resized = true; queue(); });

  function addressed() {
    try { return headings.find(heading => heading.id === decodeURIComponent(location.hash.slice(1))); } catch { return; }
  }
  // Links in the text, and Back and Forward.
  addEventListener('hashchange', () => { const heading = addressed(); if (heading) choose(heading); });

  // Newly assigned IDs must also work on the very first fragment navigation.
  const target = addressed();
  if (!target) return;
  choose(target);
  requestAnimationFrame(() => target.scrollIntoView({ behavior: 'instant', block: 'start' }));
})();
