(() => {
  const find = selector => document.querySelector(selector);
  const mac = /Mac/.test(navigator.platform);
  const input = find('#search-query');
  const focusKey = 'log-focus-search';
  const canFocus = () => input && !input.disabled && !input.closest('[hidden]');
  let age = NaN;
  try {
    age = Date.now() - Number(sessionStorage.getItem(focusKey));
    if (input || age >= 10000 || !Number.isFinite(age)) sessionStorage.removeItem(focusKey);
  } catch {}
  // With a keyboard at hand the reader starts typing on arrival: without focus the first
  // r, n or p was a shortcut and left the page. A touch screen would only raise its keyboard.
  // No scrolling for it: a reader coming back to a long list keeps the place.
  if (canFocus() && [null, document.body, document.documentElement].includes(document.activeElement)) {
    if (age >= 0 && age < 10000) input.focus();
    else if (!matchMedia('(pointer: coarse)').matches) input.focus({ preventScroll: true });
  }

  function isEditable(el) {
    return el instanceof Element && (el.isContentEditable || el.closest(
      'input, textarea, select, [role="textbox"], [role="searchbox"], [role="combobox"]'
    ));
  }

  const demo = find('.render-mode-controls');
  const nextLink = find('.post-foot a[data-nav="next"]');
  const prevLink = find('.post-foot a[data-nav="prev"]');
  const home = new URL(find('.site-head .brand').href);
  const shortcuts = setupShortcuts();
  const randomButton = find('#archive .random-post');
  if (randomButton) {
    randomButton.addEventListener('click', randomPost);
    randomButton.hidden = false;
  }

  async function loadPosts() {
    const search = find('[data-search]');
    if (search?.loadPosts) return search.loadPosts();
    const response = await fetch(new URL('search-index.json', home), { signal: AbortSignal.timeout?.(15000) });
    if (!response.ok) throw new Error('Index unavailable');
    const data = await response.json();
    if (data.version !== 1 || !Array.isArray(data.posts)) throw new Error('Invalid index');
    return data.posts;
  }

  let picking = false;
  let clearStatus;
  async function randomPost() {
    if (picking) return;
    picking = true;
    const status = find('.random-status');
    clearTimeout(clearStatus);
    status.textContent = '';
    const waiting = setTimeout(() => { status.textContent = 'Opening a random post…'; }, 400);
    try {
      const urls = randomButton ? Array.from(document.querySelectorAll('#archive .list a'), a => a.href)
        : (await loadPosts()).map(post => post.url);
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
      if (isEditable(document.activeElement) || document.fullscreenElement || find('dialog[open]')) return;
      location.assign(choices[Math.floor(Math.random() * choices.length)]);
    } catch {
      status.textContent = 'Random post unavailable. Try again later.';
      clearStatus = setTimeout(() => { status.textContent = ''; }, 5000);
    } finally {
      clearTimeout(waiting);
      picking = false;
    }
  }

  function modal(name, title, body) {
    const dialog = document.createElement('dialog');
    dialog.className = 'keys ' + name;
    dialog.setAttribute('aria-labelledby', name + '-title');
    dialog.innerHTML = `<header>
      <h2 id="${name}-title">${title}</h2>
      <button aria-label="Close" title="Close (Esc)"><span>Close</span></button>
    </header>${body}`;
    dialog.querySelector('button').onclick = () => dialog.close();
    const outside = event => {
      if (event.target !== dialog) return false;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
    };
    let backdrop;
    dialog.onpointerdown = event => { backdrop = outside(event); };
    dialog.onclick = event => { if (backdrop && outside(event)) dialog.close(); };
    if (demo) dialog.onkeydown = event => {
      if (/^[1-7]$/.test(event.key)) event.stopPropagation();
    };
    document.body.append(dialog);
    return dialog;
  }

  function setupShortcuts() {
    const link = find('.shortcuts-link');
    if (!link || !window.HTMLDialogElement?.prototype.showModal) return;
    const viewer = find('dialog.post-image-viewer');
    const row = (label, keys) => `<dt>${label}</dt><dd><kbd>${keys.split(' ').join('</kbd> <kbd>')}</kbd></dd>`;
    const inSeries = a => a.closest('.post-series');
    const dialog = modal('shortcuts', 'Keyboard shortcuts', `<dl>
      ${row('<button aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k">Quick jump</button>', mac ? '⌘K' : 'Ctrl+K')}
      ${row('Focus search', '/')}
      ${row('Random post', 'r')}
      ${nextLink ? row(inSeries(nextLink) ? 'Next part in series' : 'Newer post', 'n') : ''}
      ${prevLink ? row(inSeries(prevLink) ? 'Previous part in series' : 'Older post', 'p') : ''}
      ${row('Show or hide this list', '?')}
    </dl>
    <h3>Navigation</h3>
    ${demo ? '<p>Number keys are reserved for the demo on this page.</p>' : ''}
    <dl>${['Projects', 'Archive', 'Tags', 'Search posts', 'Atom feed', 'GitHub'].map((name, i) => row(name, String(i + 1))).join('')}</dl>
    ${viewer ? `<h3>Image viewer</h3><dl>
      ${viewer.querySelector('.post-image-nav') ? row('Browse images in Fit', '← →') + row('First / last image in Fit', 'Home End') : ''}
      ${row('Pan when zoomed', '← ↑ ↓ →')}
      ${row('Zoom in / out', '+ −')}
      ${row('Fit to screen', '0')}
      ${row('Original size (1:1)', '1')}
      ${row('Close viewer', 'Esc')}
    </dl>` : ''}`);
    dialog.querySelector('dt button').onclick = () => { dialog.close(); showJump(); };
    link.querySelector('button').onclick = event => {
      if (document.fullscreenElement || find('dialog[open]')) return;
      event.currentTarget.focus({ preventScroll: true });
      showShortcuts();
    };
    link.hidden = false;
    return dialog;
  }

  function showShortcuts() {
    shortcuts.showModal();
    shortcuts.scrollTop = 0;
  }

  let jump;
  function showJump() {
    if (!jump) {
      jump = modal('quick-jump', 'Quick jump', `
        <input autofocus aria-label="Filter destinations" maxlength="200" autocomplete="off">
        <p role="status"></p><button hidden>Try again</button>`);
      const retry = jump.lastElementChild;
      const status = jump.querySelector('p');
      let render;
      async function load() {
        retry.hidden = true;
        status.textContent = 'Loading…';
        try {
          render ??= (await import('./quick-jump.js?v=1')).setup(jump);
          render(await loadPosts());
        } catch {
          status.textContent = 'Quick jump is unavailable.';
          retry.hidden = false;
        }
      }
      retry.onclick = () => { jump.querySelector('input').focus(); load(); };
      load();
    }
    jump.showModal();
    jump.querySelector('input').select();
  }

  let slashHeld = false;
  window.addEventListener('blur', () => { slashHeld = false; });
  document.addEventListener('keyup', event => {
    if (event.key === '/') slashHeld = false;
  });

  document.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (slashHeld && key === '/' && event.repeat) return event.preventDefault();
    slashHeld = false;
    if (event.defaultPrevented || event.altKey || event.isComposing || event.keyCode === 229 || document.fullscreenElement) return;
    const modified = event.ctrlKey || event.metaKey;
    if ((!modified || (mac && event.ctrlKey)) && (isEditable(event.target) || isEditable(document.activeElement))) return;
    const open = find('dialog[open]');
    if (modified) {
      if (shortcuts && (!open || open === jump) && !event.shiftKey && event.ctrlKey !== event.metaKey && key === 'k') {
        event.preventDefault();
        if (!open && !event.repeat) showJump();
      }
      return;
    }
    if (event.repeat || (open && (open !== shortcuts || key !== '?'))) return;
    if (!event.shiftKey && key === 'r') {
      event.preventDefault();
      randomPost();
      return;
    }
    const neighbour = !event.shiftKey && { n: nextLink, p: prevLink }[key];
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
      if (canFocus()) {
        event.preventDefault();
        slashHeld = true;
        input.focus();
        if (input.value) input.select();
        return;
      }
      try { sessionStorage.setItem(focusKey, String(Date.now())); } catch {}
    } else if (demo || !/^[1-6]$/.test(key)) return;

    event.preventDefault();
    find(`.site-head nav a[data-key="${key === '/' ? '4' : key}"]`)?.click();
  });
})();
