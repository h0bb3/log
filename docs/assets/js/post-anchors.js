// A small "#" after every article h2/h3 copies a link to that section (t343).
// The link is the heading's sibling, not its child, so the heading's own name
// and the contents/search text stay exactly as before. Without JavaScript the
// headings are untouched (their IDs still work as ordinary anchors).
(() => {
  const prose = document.querySelector('article.post > .prose');
  if (!prose) return;
  const headings = [...prose.querySelectorAll('h2, h3')].filter(heading =>
    heading.textContent.trim() &&
    !heading.closest('nav, aside, figure, .cmp, [hidden], [aria-hidden="true"]'));
  if (!headings.length) return;

  // post-toc.js (loaded first) names headings only when it builds a list; name
  // the rest the same way, reserving every ID already in the document.
  const used = new Set([...document.querySelectorAll('[id]')].map(el => el.id));
  const label = heading => heading.textContent.replace(/\s+/g, ' ').trim();

  for (const heading of headings) {
    const text = label(heading);
    if (!heading.id) {
      const slug = text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join('-') || 'heading';
      const stem = `section-${slug}`;
      let id = stem, suffix = 2;
      while (used.has(id)) id = `${stem}-${suffix++}`;
      heading.id = id;
      used.add(id);
    }
    const wrap = document.createElement('div');
    wrap.className = 'post-heading';
    heading.before(wrap);
    const tools = document.createElement('span');
    tools.className = 'post-anchor-tools';
    const link = document.createElement('a');
    link.className = 'post-anchor';
    link.href = '#' + encodeURIComponent(heading.id);
    link.textContent = '#';
    link.setAttribute('aria-label', `Link to section: ${text}`);
    const status = document.createElement('span');
    status.className = 'post-anchor-status';
    status.setAttribute('role', 'status');
    tools.append(link, status);
    wrap.append(heading, tools);

    let clear;
    link.addEventListener('click', async event => {
      // New tab/window and other modified clicks keep the browser's own behaviour.
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const href = link.href;
      // The address bar shows the section, but the page does not move.
      if (location.hash !== link.hash) history.replaceState(history.state, '', link.hash);
      clearTimeout(clear);
      status.classList.remove('is-copied');
      status.textContent = '';
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(href);
        status.textContent = 'link copied ✓';
        status.classList.add('is-copied');
        clear = setTimeout(() => { status.textContent = ''; status.classList.remove('is-copied'); }, 2500);
      } catch {
        status.textContent = 'copy it from the address bar';
        clear = setTimeout(() => { status.textContent = ''; }, 5000);
      }
    });
  }
})();
