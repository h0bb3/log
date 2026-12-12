// Keyboard access to article code blocks and tables that scroll sideways (WCAG 2.1.1):
// only while they actually overflow, so wide screens get no extra Tab stops.
(() => {
  const prose = document.querySelector('article.post > .prose');
  if (!prose || !('ResizeObserver' in window)) return;
  const areas = [...prose.querySelectorAll('pre, table')].filter(el => !el.closest('.cmp, nav, aside, .comments'));
  const update = el => {
    const scrolls = el.scrollWidth > el.clientWidth + 1;
    if (scrolls && !el.hasAttribute('tabindex')) { el.tabIndex = 0; el.dataset.scrollFocus = ''; }
    else if (!scrolls && 'scrollFocus' in el.dataset) { el.removeAttribute('tabindex'); delete el.dataset.scrollFocus; }
  };
  const observer = new ResizeObserver(entries => entries.forEach(entry => update(entry.target)));
  areas.forEach(el => observer.observe(el));
})();
