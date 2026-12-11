/* Zero-dependency interactive before/after comparison slider for h0bb3's log.
   Supports mouse drag, touch drag, click-to-jump, double-click reset, keyboard arrows,
   and optional single- or dual-side source toggle pills (data-side="left" / "right"). */
(() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Decode off-screen so the visible image and its description can change in
  // one DOM update. A failed or slow alternative never replaces the last image.
  const loadImage = (original, source) => new Promise((resolve, reject) => {
    const image = new Image();
    for (const { name, value } of original.attributes) {
      if (!['src', 'srcset', 'sizes', 'loading', 'decoding'].includes(name)) image.setAttribute(name, value);
    }
    image.decoding = 'async';
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      image.onload = image.onerror = null;
      if (error) reject(error); else resolve(image);
    };
    const timeout = setTimeout(() => finish(new Error('Image timed out')), 20_000);
    image.onload = async () => {
      try {
        if (image.decode) await image.decode();
        if (!image.naturalWidth) throw new Error('Empty image');
        finish();
      } catch (error) { finish(error); }
    };
    image.onerror = () => finish(new Error('Image could not load'));
    image.src = source;
  });

  for (const fig of document.querySelectorAll('.cmp')) {
    const stage = fig.querySelector('.cmp-stage');
    const knob = fig.querySelector('.cmp-knob');
    const beforeImg = fig.querySelector('img.cmp-before');
    const afterImg = fig.querySelector('img.cmp-after') || fig.querySelector('.cmp-stage > img:not(.cmp-before)');
    const tagL = fig.querySelector('.cmp-tag.left');
    const tagR = fig.querySelector('.cmp-tag.right');
    if (!stage || !knob || !beforeImg) continue;

    let pct = parseFloat(stage.dataset.start ?? '50');
    const setPos = (p) => {
      pct = clamp(p, 0, 100);
      stage.style.setProperty('--pos', pct.toFixed(2) + '%');
      knob.setAttribute('aria-valuenow', String(Math.round(pct)));
    };
    setPos(pct);

    const posFromClientX = (clientX) => {
      const r = stage.getBoundingClientRect();
      if (r.width <= 0) return pct;
      return ((clientX - r.left) / r.width) * 100;
    };

    let activeId = null;
    const onDown = (e) => {
      if (activeId !== null || (e.button !== undefined && e.button !== 0)) return;
      activeId = e.pointerId;
      stage.classList.add('dragging');
      try { stage.setPointerCapture(e.pointerId); } catch {}
      setPos(posFromClientX(e.clientX));
    };
    const onMove = (e) => {
      if (activeId !== e.pointerId) return;
      setPos(posFromClientX(e.clientX));
    };
    const endDrag = () => {
      const id = activeId;
      activeId = null;
      stage.classList.remove('dragging');
      try { if (id !== null && stage.hasPointerCapture(id)) stage.releasePointerCapture(id); } catch {}
    };
    const onUp = e => { if (activeId === e.pointerId) endDrag(); };

    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('lostpointercapture', onUp);
    window.addEventListener('blur', endDrag);
    document.addEventListener('visibilitychange', () => { if (document.hidden) endDrag(); });
    stage.addEventListener('dblclick', () => setPos(50));

    knob.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 10 : 2;
      if (e.key === 'ArrowLeft') { e.preventDefault(); setPos(pct - step); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setPos(pct + step); }
      else if (e.key === 'Home') { e.preventDefault(); setPos(0); }
      else if (e.key === 'End') { e.preventDefault(); setPos(100); }
    });

    // Optional source-switcher tabs (supports data-side="left" [default] and data-side="right")
    for (const group of fig.querySelectorAll('.cmp-tabs')) {
      const side = (group.dataset.side || 'left').toLowerCase();
      let targetImg = side === 'right' ? afterImg : beforeImg;
      const targetTag = side === 'right' ? tagR : tagL;
      if (!targetImg) continue;

      const tabs = Array.from(group.querySelectorAll('button[data-src]'));
      const status = document.createElement('span');
      status.className = 'cmp-status';
      status.setAttribute('role', 'status');
      group.append(status);
      group.dataset.state = 'ready';
      let request = 0;
      for (const btn of tabs) {
        btn.addEventListener('click', async () => {
          const current = ++request;
          const label = btn.dataset.label || btn.textContent.trim();
          const alt = btn.dataset.alt || label;
          for (const tab of tabs) tab.classList.toggle('pending', tab === btn);
          group.dataset.state = 'loading';
          status.textContent = `Loading ${btn.textContent.trim()}…`;
          try {
            const source = new URL(btn.dataset.src, document.baseURI).href;
            const image = source === targetImg.src && targetImg.complete && targetImg.naturalWidth
              ? targetImg : await loadImage(targetImg, source);
            if (current !== request) return;
            image.alt = alt;
            if (image !== targetImg) targetImg.replaceWith(image);
            targetImg = image;
            if (targetTag) targetTag.textContent = label;
            for (const tab of tabs) {
              const active = tab === btn;
              tab.classList.toggle('active', active);
              tab.setAttribute('aria-pressed', String(active));
            }
            group.dataset.state = 'ready';
            status.textContent = '';
          } catch {
            if (current !== request) return;
            group.dataset.state = 'error';
            status.textContent = `Could not load ${btn.textContent.trim()}. Choose it again to retry.`;
          } finally {
            if (current === request) for (const tab of tabs) tab.classList.remove('pending');
          }
        });
      }
    }
  }
})();
