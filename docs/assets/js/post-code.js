(() => {
  const prose = document.querySelector('article.post > .prose');
  if (!prose) return;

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
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'copy';
    button.setAttribute('aria-label', 'Copy code');
    const status = document.createElement('span');
    status.className = 'post-code-status';
    status.setAttribute('role', 'status');
    bar.append(label, status, button);
    pre.before(host);
    host.append(bar, pre);
    let busy = false;
    let clearStatus;

    function selectCode() {
      // Focusing the pre gives keyboard users a stable place to copy from.
      if (!pre.hasAttribute('tabindex')) pre.tabIndex = -1;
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
})();
