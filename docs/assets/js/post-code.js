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
    wrap.textContent = 'wrap lines';
    wrap.setAttribute('aria-pressed', 'false');
    wrap.hidden = true;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'post-code-copy';
    button.setAttribute('aria-label', 'Copy code');
    const copyLabel = document.createElement('span');
    copyLabel.className = 'post-code-copy-label';
    copyLabel.textContent = 'copy';
    const copyDone = document.createElement('span');
    copyDone.className = 'post-code-copy-done';
    copyDone.setAttribute('aria-hidden', 'true');
    copyDone.textContent = '✓';
    button.append(copyLabel, copyDone);
    actions.append(wrap, button);
    bar.append(label, status, actions);
    pre.before(host);
    host.append(bar, pre);

    let busy = false;
    let clearStatus;

    function clearCopied() {
      clearTimeout(clearStatus);
      status.textContent = '';
      status.classList.remove('is-copied', 'is-quiet');
      button.classList.remove('is-copied');
    }

    // Show "copied ✓" inline only when it fits on the same row without growing the bar or shifting buttons;
    // otherwise keep the live text for screen readers and show a green "✓" in the copy button itself (t1027).
    function placeCopied() {
      if (!status.classList.contains('is-copied')) return;
      status.classList.add('is-quiet');
      button.classList.remove('is-copied');
      const beforeHeight = bar.offsetHeight;
      const beforeActions = actions.getBoundingClientRect();
      status.classList.remove('is-quiet');
      const afterActions = actions.getBoundingClientRect();
      const sr = status.getBoundingClientRect();
      const cr = button.getBoundingClientRect();
      const sameRow = Math.abs((sr.top + sr.bottom) / 2 - (cr.top + cr.bottom) / 2) <= 4;
      const fitsInline =
        bar.offsetHeight <= beforeHeight + 0.5 &&
        Math.abs(afterActions.top - beforeActions.top) <= 0.5 &&
        Math.abs(afterActions.left - beforeActions.left) <= 0.5 &&
        sameRow;
      if (!fitsInline) {
        status.classList.add('is-quiet');
        button.classList.add('is-copied');
      }
    }

    const updateWrap = () => {
      const wrapped = host.classList.contains('is-wrapped');
      // Keep the button visible while wrapped so the reader can switch back.
      wrap.hidden = !wrapped && pre.scrollWidth <= pre.clientWidth + 1;
      placeCopied();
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

    function selectCode() {
      // Focusing the pre gives keyboard users a stable place to copy from.
      if (!pre.hasAttribute('tabindex')) { pre.tabIndex = -1; addedFocus = true; }
      pre.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.classList.remove('is-copied');
      status.classList.remove('is-copied', 'is-quiet');
      status.textContent = 'Code selected. Use your device’s Copy command (Ctrl+C or ⌘C).';
    }

    button.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      clearCopied();
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(code.textContent);
        status.textContent = 'copied ✓';
        status.classList.add('is-copied');
        placeCopied();
        clearStatus = setTimeout(clearCopied, 2500);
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
