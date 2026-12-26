// Article link button in .post-head .meta (t1284) and a small "#" after every
// article h2/h3 (t343). Both are added progressively so there is no dead control
// without JavaScript, and share a single manual-copy fallback field per article.
(() => {
  const article = document.querySelector('article.post');
  if (!article) return;

  // At most one copy-this-link field is open in the article at a time (t365).
  let openField = null;
  const closeField = () => { if (openField) openField.hidden = true; openField = null; };
  // Closing a field above the pressed control would pull it up under the finger
  // when no scroll anchoring compensates (t373): keep that control where it was.
  const keepPlace = (anchor, change) => {
    const before = anchor.getBoundingClientRect().top;
    change();
    const moved = anchor.getBoundingClientRect().top - before;
    if (Math.abs(moved) >= 1) scrollBy({ top: moved, behavior: 'instant' });
  };

  // Clean article URL (no #fragment or ?query) copied from .post-head .meta (t1284).
  const meta = article.querySelector('.post-head .meta');
  if (meta && !meta.querySelector('.post-copy')) {
    const cleanUrl = () => {
      if (location.origin && location.origin !== 'null') return new URL(location.pathname, location.origin).href;
      return document.querySelector('link[rel="canonical"]')?.href || location.href.split(/[?#]/)[0];
    };
    const host = document.createElement('span');
    host.className = 'post-copy';
    const sep = document.createElement('span');
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '·';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'post-copy-link';
    button.setAttribute('aria-label', 'Copy link');
    const labelSpan = document.createElement('span');
    labelSpan.className = 'post-copy-label';
    const svgNS = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(svgNS, 'svg');
    icon.setAttribute('width', '13');
    icon.setAttribute('height', '13');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('aria-hidden', 'true');
    for (const d of [
      'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71',
      'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'
    ]) {
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', d);
      icon.append(path);
    }
    labelSpan.append(icon, 'Copy link');
    const doneSpan = document.createElement('span');
    doneSpan.className = 'post-copy-done';
    doneSpan.setAttribute('aria-hidden', 'true');
    doneSpan.textContent = 'Copied ✓';
    button.append(labelSpan, doneSpan);
    const status = document.createElement('span');
    status.className = 'post-copy-status';
    status.setAttribute('role', 'status');
    host.append(sep, ' ', button, status);
    meta.append(' ', host);

    let busy = false, clear, manual;
    const reset = () => {
      status.textContent = '';
      button.classList.remove('is-copied');
    };
    button.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      const href = cleanUrl();
      clearTimeout(clear);
      reset();
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(href);
        if (openField) keepPlace(button, closeField);
        button.classList.add('is-copied');
        status.textContent = 'Link copied';
        clear = setTimeout(reset, 2500);
      } catch {
        if (!manual) {
          manual = document.createElement('label');
          manual.className = 'post-anchor-manual post-copy-manual';
          const field = document.createElement('input');
          field.type = 'text';
          field.readOnly = true;
          field.spellcheck = false;
          manual.append('copy this link:', field);
          meta.after(manual);
          field.addEventListener('keydown', key => {
            if (key.key === 'Escape') { key.preventDefault(); closeField(); button.focus(); }
          });
        }
        const field = manual.querySelector('input');
        field.value = href;
        if (openField !== manual) keepPlace(button, closeField);
        manual.hidden = false;
        openField = manual;
        field.focus({ preventScroll: true });
        field.select();
      } finally {
        busy = false;
      }
    });
  }

  // Section "#" links beside article h2/h3 headings (t343): the link is the
  // heading's sibling, not its child, so the heading's own name and the
  // contents/search text stay exactly as before.
  const prose = article.querySelector(':scope > .prose');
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

    // Receipt where the reader acted (t357): the "#" itself turns into a green "✓",
    // and "link copied" floats beside it when the line has room. Without room the
    // words stay for screen readers only; nothing covers text or appears elsewhere.
    let clear, manual;
    const reset = () => {
      status.textContent = '';
      status.classList.remove('is-quiet');
      link.textContent = '#';
      link.classList.remove('is-copied');
    };
    link.addEventListener('click', async event => {
      // New tab/window and other modified clicks keep the browser's own behaviour.
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const href = link.href;
      // The address bar shows the section, but the page does not move.
      if (location.hash !== link.hash) history.replaceState(history.state, '', link.hash);
      clearTimeout(clear);
      reset();
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(href);
        if (openField) keepPlace(link, closeField);
        link.textContent = '✓';
        link.classList.add('is-copied');
        status.textContent = 'link copied';
        // Beside the "#" only within the text column and the viewport (t364).
        const limit = Math.min(document.documentElement.clientWidth - 8, prose.getBoundingClientRect().right - parseFloat(getComputedStyle(prose).paddingRight));
        if (status.getBoundingClientRect().right > limit) status.classList.add('is-quiet');
        clear = setTimeout(reset, 2500);
      } catch {
        // As the comparisons do (t331/t332): a selected read-only field on its own row
        // under the heading. Phone address bars hide or shorten the fragment (t360).
        if (!manual) {
          manual = document.createElement('label');
          manual.className = 'post-anchor-manual';
          const field = document.createElement('input');
          field.type = 'text';
          field.readOnly = true;
          field.spellcheck = false;
          manual.append('copy this link:', field);
          wrap.after(manual);
          // Escape closes it and returns to the "#".
          field.addEventListener('keydown', key => {
            if (key.key === 'Escape') { key.preventDefault(); closeField(); link.focus(); }
          });
        }
        const field = manual.querySelector('input');
        field.value = href;
        if (openField !== manual) keepPlace(link, closeField);
        manual.hidden = false;
        openField = manual;
        field.focus({ preventScroll: true });
        field.select();
      }
    });
  }
})();
