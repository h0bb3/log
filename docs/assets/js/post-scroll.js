(() => {
  const prose = document.querySelector('article.post > .prose');
  if (!prose || !('ResizeObserver' in window)) return;

  // Keyboard access to article code blocks and tables that scroll sideways (WCAG 2.1.1):
  // only while they actually overflow, so wide screens get no extra Tab stops.
  const areas = [...prose.querySelectorAll('pre, table')].filter(el => !el.closest('.cmp, nav, aside, .comments'));
  const update = el => {
    const scrolls = el.scrollWidth > el.clientWidth + 1;
    if (scrolls && !el.hasAttribute('tabindex')) { el.tabIndex = 0; el.dataset.scrollFocus = ''; }
    else if (!scrolls && 'scrollFocus' in el.dataset) { el.removeAttribute('tabindex'); delete el.dataset.scrollFocus; }
  };
  const observer = new ResizeObserver(entries => entries.forEach(entry => update(entry.target)));
  areas.forEach(el => observer.observe(el));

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
