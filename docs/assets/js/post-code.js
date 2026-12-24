(() => {
  const prose = document.querySelector('article.post > .prose');
  if (!prose) return;

  const updates = [];
  const updateByPre = new WeakMap();
  const observer = 'ResizeObserver' in window
    ? new ResizeObserver(entries => entries.forEach(entry => updateByPre.get(entry.target)?.()))
    : null;

  prose.querySelectorAll('pre').forEach(pre => {
    if (pre.closest('.post-code, .cmp, .youtube-preview, .comments, nav, aside')) return;
    const code = pre.querySelector('code') || pre;
    if (!code.textContent.trim()) return;

    // Keep controls outside the code and its horizontal scrolling area.
    const host = document.createElement('div');
    host.className = 'post-code';
    const bar = document.createElement('div');
    bar.className = 'post-code-bar';
    // Rouge marks the language on its wrapper; plain fences have none.
    const language = [...(pre.closest('.highlighter-rouge') || pre).classList]
      .find(name => name.startsWith('language-'))?.slice(9);
    const label = document.createElement('span');
    label.className = 'post-code-lang';
    if (language && !['plaintext', 'text', 'plain'].includes(language)) label.textContent = language;
    const status = document.createElement('span');
    status.className = 'post-code-status';
    status.setAttribute('role', 'status');
    const actions = document.createElement('div');
    actions.className = 'post-code-actions';
    const wrap = document.createElement('button');
    wrap.type = 'button';
    wrap.className = 'post-code-wrap';
    wrap.textContent = 'Wrap lines';
    wrap.setAttribute('aria-pressed', 'false');
    wrap.hidden = true;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'post-code-copy';
    button.textContent = 'copy';
    button.setAttribute('aria-label', 'Copy code');
    actions.append(wrap, button);
    bar.append(label, status, actions);
    pre.before(host);
    host.append(bar, pre);

    const updateWrap = () => {
      const wrapped = host.classList.contains('is-wrapped');
      // Keep the button visible while wrapped so the reader can switch back.
      wrap.hidden = !wrapped && pre.scrollWidth <= pre.clientWidth + 1;
    };
    updateByPre.set(pre, updateWrap);
    updates.push(updateWrap);
    updateWrap();
    if (observer) observer.observe(pre);

    let addedFocus = false;
    function clearCopyFocus() {
      if (!addedFocus) return;
      addedFocus = false;
      if (pre.getAttribute('tabindex') === '-1') pre.removeAttribute('tabindex');
    }
    pre.addEventListener('blur', clearCopyFocus);

    wrap.addEventListener('click', () => {
      clearCopyFocus();
      const wasFocused = document.activeElement === wrap;
      const wrapped = host.classList.toggle('is-wrapped');
      wrap.setAttribute('aria-pressed', String(wrapped));
      updateWrap();
      if (wrap.hidden && wasFocused) button.focus({ preventScroll: true });
    });

    let busy = false;
    let clearStatus;

    function selectCode() {
      // Focusing the pre gives keyboard users a stable place to copy from.
      if (!pre.hasAttribute('tabindex')) { pre.tabIndex = -1; addedFocus = true; }
      pre.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.classList.remove('is-copied');
      status.textContent = 'Code selected. Use your device’s Copy command (Ctrl+C or ⌘C).';
    }

    button.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      clearTimeout(clearStatus);
      status.textContent = '';
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(code.textContent);
        status.textContent = 'copied ✓';
        status.classList.add('is-copied');
        clearStatus = setTimeout(() => { status.textContent = ''; status.classList.remove('is-copied'); }, 2500);
      } catch {
        selectCode();
      } finally {
        busy = false;
      }
    });
  });

  if (updates.length) {
    const refresh = () => updates.forEach(fn => fn());
    if (!observer) addEventListener('resize', refresh);
    document.fonts?.ready?.then(refresh);
  }
})();
