(() => {
  const prose = document.querySelector('article.post > .prose');
  if (!prose || !('ResizeObserver' in window)) return;

  // Keyboard access to article code blocks and tables that scroll sideways (WCAG 2.1.1):
  // only while they actually overflow, so wide screens get no extra Tab stops.
  const areas = [...prose.querySelectorAll('pre, table')].filter(el => !el.closest('.cmp, nav, aside, .comments'));

  // On a phone, a table with a header row that is wider than the screen is read as rows:
  // each cell under the name of its column (post.css, .as-rows). Decided again when the width changes.
  const phone = matchMedia('(max-width: 35rem)');
  const widths = new WeakMap();
  function asRows(table) {
    table.classList.remove('as-rows');
    if (!phone.matches || table.scrollWidth <= table.clientWidth + 1) return;
    if (!table.hasAttribute('role')) {
      const names = [...table.tHead.rows[0].cells].map(cell => cell.textContent.trim());
      // Blocks are no table to a screen reader unless the roles say so.
      table.setAttribute('role', 'table');
      for (const group of table.children) group.setAttribute('role', 'rowgroup');
      for (const row of table.rows) {
        row.setAttribute('role', 'row');
        [...row.cells].forEach((cell, i) => {
          cell.setAttribute('role', cell.tagName === 'TH' ? 'columnheader' : 'cell');
          if (names[i]) cell.dataset.label = names[i];
        });
      }
    }
    table.classList.add('as-rows');
  }
  const update = el => {
    if (el.tHead && el.tHead.rows[0]) {
      // The reader's text size counts too: it changes what fits while the width stays.
      const key = `${el.clientWidth} ${getComputedStyle(el).fontSize} ${phone.matches}`;
      if (widths.get(el) !== key) { widths.set(el, key); asRows(el); }
    }
    const scrolls = el.scrollWidth > el.clientWidth + 1;
    if (scrolls && !el.hasAttribute('tabindex')) { el.tabIndex = 0; el.dataset.scrollFocus = ''; }
    else if (!scrolls && 'scrollFocus' in el.dataset) { el.removeAttribute('tabindex'); delete el.dataset.scrollFocus; }
  };
  const observer = new ResizeObserver(entries => entries.forEach(entry => update(entry.target)));
  areas.forEach(el => observer.observe(el));
  // A late font can make a table wider than it was when its rows were decided.
  document.fonts?.ready.then(() => areas.forEach(el => { widths.delete(el); update(el); }));
  phone.addEventListener('change', () => areas.forEach(update));

  const bar = document.querySelector('.progress');
  const header = document.querySelector('.site-head');
  if (!bar || !header) return;

  // Read from the first line at the sticky header to the last at the viewport bottom.
  function updateProgress() {
    const text = prose.getBoundingClientRect();
    const top = header.getBoundingClientRect().bottom;
    const distance = text.height - (document.documentElement.clientHeight - top);
    bar.toggleAttribute('hidden', distance <= 0);
    if (distance > 0) {
      const fraction = Math.min(1, Math.max(0, (top - text.top) / distance));
      bar.style.transform = `scaleX(${fraction})`;
    }
  }
  const layout = new ResizeObserver(updateProgress);
  layout.observe(header);
  layout.observe(prose);
  layout.observe(prose.parentElement); // Opening the contents can move the text without resizing it.
  addEventListener('scroll', updateProgress, { passive: true });
  addEventListener('resize', updateProgress);
})();
