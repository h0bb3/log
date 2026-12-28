// Site-wide keyboard shortcuts: / for search, r for a random post, n/p for the next or
// previous post, 1-6 for navigation, ? for help.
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

  const demo = document.querySelector('.render-mode-controls');
  // The footer's own links, series first: it precedes Read next and the pager.
  const nextLink = document.querySelector('.post-foot a[data-nav="next"]');
  const prevLink = document.querySelector('.post-foot a[data-nav="prev"]');
  const shortcuts = setupShortcuts();
  const randomButton = document.querySelector('#archive .random-post');
  if (randomButton) {
    randomButton.addEventListener('click', randomPost);
    randomButton.hidden = false;
  }

  async function postURLs(home) {
    if (randomButton) return Array.from(document.querySelectorAll('#archive .list a'), a => a.href);
    const search = document.querySelector('[data-search]');
    if (search?.postURLs) return search.postURLs;
    const response = await fetch(new URL('search-index.json', home), { signal: AbortSignal.timeout?.(15000) });
    if (!response.ok) throw new Error('Index unavailable');
    const data = await response.json();
    if (data.version !== 1 || !Array.isArray(data.posts)) throw new Error('Invalid index');
    return data.posts.map(post => post.url);
  }

  let picking = false;
  let clearStatus;
  async function randomPost() {
    if (picking) return;
    picking = true;
    const status = document.querySelector('.random-status');
    clearTimeout(clearStatus);
    status.textContent = '';
    const waiting = setTimeout(() => { status.textContent = 'Opening a random post…'; }, 400);
    try {
      // The home link includes the Pages base path even on a nested 404.
      const home = new URL(document.querySelector('.site-head .brand').href);
      const urls = await postURLs(home);
      status.textContent = '';
      const choices = urls.map(value => {
        if (typeof value !== 'string' || !value.trim()) throw new Error('Missing post URL');
        const url = new URL(value, home);
        if (url.origin !== location.origin || !url.pathname.startsWith(home.pathname) || url.pathname === home.pathname) {
          throw new Error('Invalid post URL');
        }
        return url.pathname;
      }).filter(path => path !== location.pathname);
      if (!choices.length) throw new Error('No other posts');
      if (isEditable(document.activeElement) || document.fullscreenElement || document.querySelector('dialog[open]')) return;
      location.assign(choices[Math.floor(Math.random() * choices.length)]);
    } catch {
      status.textContent = 'Random post unavailable. Try again later.';
      clearStatus = setTimeout(() => { status.textContent = ''; }, 5000);
    } finally {
      clearTimeout(waiting);
      picking = false;
    }
  }

  function setupShortcuts() {
    const link = document.querySelector('.shortcuts-link');
    if (!link || typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;

    // The viewer is installed first, and only on posts with eligible images.
    const viewer = document.querySelector('dialog.post-image-viewer');
    const inSeries = link => link.closest('.post-series');
    const dialog = document.createElement('dialog');
    dialog.className = 'shortcuts';
    dialog.setAttribute('aria-labelledby', 'shortcuts-title');
    dialog.innerHTML = `<header>
      <h2 id="shortcuts-title">Keyboard shortcuts</h2>
      <button type="button" autofocus aria-label="Close" title="Close (Esc)"><span>Close</span></button>
    </header>
    <dl>
      <dt>Focus search</dt><dd><kbd>/</kbd></dd>
      <dt>Random post</dt><dd><kbd>r</kbd></dd>
      ${nextLink ? `<dt>${inSeries(nextLink) ? 'Next part in series' : 'Newer post'}</dt><dd><kbd>n</kbd></dd>` : ''}
      ${prevLink ? `<dt>${inSeries(prevLink) ? 'Previous part in series' : 'Older post'}</dt><dd><kbd>p</kbd></dd>` : ''}
      <dt>Show or hide this list</dt><dd><kbd>?</kbd></dd>
    </dl>
    <h3>Navigation</h3>
    ${demo ? '<p>Number keys are reserved for the demo on this page.</p>' : ''}
    <dl>
      <dt>Projects</dt><dd><kbd>1</kbd></dd>
      <dt>Archive</dt><dd><kbd>2</kbd></dd>
      <dt>Tags</dt><dd><kbd>3</kbd></dd>
      <dt>Search posts</dt><dd><kbd>4</kbd></dd>
      <dt>Atom feed</dt><dd><kbd>5</kbd></dd>
      <dt>GitHub</dt><dd><kbd>6</kbd></dd>
    </dl>
    ${viewer ? `<h3>Image viewer</h3>
    <dl>
      ${viewer.querySelector('.post-image-nav') ? `<dt>Browse images in Fit</dt><dd><kbd>←</kbd> <kbd>→</kbd></dd>
      <dt>First / last image in Fit</dt><dd><kbd>Home</kbd> <kbd>End</kbd></dd>` : ''}
      <dt>Pan when zoomed</dt><dd><kbd>←</kbd> <kbd>↑</kbd> <kbd>↓</kbd> <kbd>→</kbd></dd>
      <dt>Zoom in / out</dt><dd><kbd>+</kbd> <kbd>−</kbd></dd>
      <dt>Fit to screen</dt><dd><kbd>0</kbd></dd>
      <dt>Original size (1:1)</dt><dd><kbd>1</kbd></dd>
      <dt>Close viewer</dt><dd><kbd>Esc</kbd></dd>
    </dl>` : ''}`;
    document.body.append(dialog);
    dialog.querySelector('button').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) dialog.close();
    });
    // Embedded demos also listen for digits on document, even during a modal.
    if (demo) dialog.addEventListener('keydown', event => {
      if (/^[1-7]$/.test(event.key)) event.stopPropagation();
    });
    link.querySelector('button').addEventListener('click', event => {
      if (document.fullscreenElement || document.querySelector('dialog[open]')) return;
      event.currentTarget.focus({ preventScroll: true });
      showShortcuts();
    });
    link.hidden = false;
    return dialog;
  }

  function showShortcuts() {
    shortcuts.showModal();
    // A sticky Close button can keep focus in view even at the previous scroll offset.
    shortcuts.scrollTop = 0;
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
    if (document.fullscreenElement) return;
    const key = event.key;
    const open = document.querySelector('dialog[open]');
    if (open && (open !== shortcuts || key !== '?')) return;
    if (!event.shiftKey && key.toLowerCase() === 'r') {
      event.preventDefault();
      randomPost();
      return;
    }
    const neighbour = !event.shiftKey && { n: nextLink, p: prevLink }[key.toLowerCase()];
    if (neighbour) {
      event.preventDefault();
      neighbour.click();
      return;
    }
    if (key === '?' && shortcuts) {
      event.preventDefault();
      if (open) shortcuts.close();
      else showShortcuts();
      return;
    }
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
      if (demo) return;
      const link = document.querySelector(`.site-head nav a[data-key="${key}"]`);
      if (!link) return;
      event.preventDefault();
      link.click();
    }
  });
})();
