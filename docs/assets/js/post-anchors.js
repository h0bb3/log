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

  // Only headings that already have an ID: Kramdown names Markdown headings and
  // post-toc.js names the rest when it builds a list. A heading without one
  // (raw HTML in a short article) stays as authored, as the contents leave it.
  const label = heading => heading.textContent.replace(/\s+/g, ' ').trim();

  for (const heading of headings) {
    if (!heading.id) continue;
    const text = label(heading);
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

    // The receipt sits right of the "#"; with no room there it goes below (above would cover the heading's previous line), nudged inside the viewport.
    const show = (text, copied, ms) => {
      status.style.translate = '';
      status.classList.remove('is-below');
      status.classList.toggle('is-copied', copied);
      status.textContent = text;
      const edge = 8, width = document.documentElement.clientWidth;
      if (status.getBoundingClientRect().right > width - edge) {
        status.classList.add('is-below');
        const r = status.getBoundingClientRect();
        const shift = r.left < edge ? edge - r.left : r.right > width - edge ? width - edge - r.right : 0;
        if (shift) status.style.translate = `${Math.round(shift)}px 0`;
      }
      clear = setTimeout(() => { status.textContent = ''; status.classList.remove('is-copied', 'is-below'); status.style.translate = ''; }, ms);
    };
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
        show('link copied ✓', true, 2500);
      } catch {
        show('copy it from the address bar', false, 5000);
      }
    });
  }
})();
