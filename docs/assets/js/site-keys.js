// Site-wide keyboard shortcuts: / for search, 1-6 for the numbered top-nav links.
(() => {
  const focusKey = 'log-focus-search';
  const focusWindowMs = 10_000;

  // When arriving on /search.html via '/', focus the search input once.
  const queryInput = document.getElementById('search-query');
  if (queryInput) {
    let stamp = '';
    try {
      stamp = sessionStorage.getItem(focusKey) || '';
      if (stamp) sessionStorage.removeItem(focusKey);
    } catch {}
    const at = Number(stamp);
    const active = document.activeElement;
    const untouched = !active || active === document.body || active === document.documentElement;
    if (stamp && Number.isFinite(at) && Date.now() - at >= 0 && Date.now() - at < focusWindowMs &&
        untouched && !queryInput.disabled && !queryInput.closest('[hidden]')) {
      queryInput.focus();
    }
  } else {
    // Clear any stale flag left by an aborted '/' navigation.
    try {
      const stamp = sessionStorage.getItem(focusKey);
      if (stamp && (!Number.isFinite(Number(stamp)) || Date.now() - Number(stamp) >= focusWindowMs)) {
        sessionStorage.removeItem(focusKey);
      }
    } catch {}
  }

  function isEditable(el) {
    if (!(el instanceof Element)) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(el.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], [role="searchbox"], [role="combobox"]'
    ));
  }

  let swallowSlashRepeat = false;
  window.addEventListener('blur', () => { swallowSlashRepeat = false; });
  document.addEventListener('keyup', event => {
    if (event.key === '/') swallowSlashRepeat = false;
  });

  document.addEventListener('keydown', event => {
    if (swallowSlashRepeat) {
      if (event.key === '/' && event.repeat) {
        event.preventDefault();
        return;
      }
      swallowSlashRepeat = false;
    }
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        event.isComposing || event.keyCode === 229 || event.repeat) return;
    if (isEditable(event.target) || isEditable(document.activeElement)) return;
    if (document.fullscreenElement || document.querySelector('dialog[open]')) return;

    const key = event.key;
    if (key === '/') {
      const input = document.getElementById('search-query');
      if (input && !input.disabled && !input.closest('[hidden]')) {
        event.preventDefault();
        swallowSlashRepeat = true;
        input.focus();
        if (input.value) input.select();
        return;
      }
      const searchLink = document.querySelector('.site-head nav a[data-key="4"]');
      if (!searchLink) return;
      event.preventDefault();
      try { sessionStorage.setItem(focusKey, String(Date.now())); } catch {}
      searchLink.click();
      return;
    }

    if (key.length === 1 && key >= '1' && key <= '6') {
      // Leave digit keys to embedded article canvas demos that switch render modes with 1-7.
      if (document.querySelector('.render-mode-controls')) return;
      const link = document.querySelector(`.site-head nav a[data-key="${key}"]`);
      if (!link) return;
      event.preventDefault();
      link.click();
    }
  });
})();
