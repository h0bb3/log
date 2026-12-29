/* Zero-dependency interactive before/after comparison slider for h0bb3's log.
   Supports mouse drag, touch drag, click-to-jump, double-click reset, keyboard arrows,
   and optional single- or dual-side source toggle pills (data-side="left" / "right"). */
(() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Decode off-screen so the visible image and its description can change in
  // one DOM update. A failed or slow alternative never replaces the last image.
  const loadImage = (original, source, sources) => new Promise((resolve, reject) => {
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
    // Optional lighter copies of the same picture. src stays the identity of the choice.
    if (sources) {
      image.sizes = original.sizes;
      image.srcset = sources;
    }
    image.src = source;
  });

  // A shared view is a fragment: #compare=<figure>&left=<choice>&right=<choice>&pos=<0-100>.
  // Only keys authored in that figure's markup are honoured; anything else is ignored.
  const views = new Map();
  const parseView = hash => {
    if (!hash.startsWith('#compare=')) return null;
    const params = new URLSearchParams(hash.slice(1));
    return { key: params.get('compare'), left: params.get('left'), right: params.get('right'), pos: params.get('pos') };
  };

  for (const fig of document.querySelectorAll('.cmp')) {
    const stage = fig.querySelector('.cmp-stage');
    const knob = fig.querySelector('.cmp-knob');
    const beforeImg = fig.querySelector('img.cmp-before');
    const afterImg = fig.querySelector('img.cmp-after') || fig.querySelector('.cmp-stage > img:not(.cmp-before)');
    const tagL = fig.querySelector('.cmp-tag.left');
    const tagR = fig.querySelector('.cmp-tag.right');
    if (!stage || !knob || !beforeImg) continue;
    const view = { fig, sides: new Map() };
    if (fig.dataset.cmpKey) views.set(fig.dataset.cmpKey, view);

    let pct = parseFloat(stage.dataset.start ?? '50');
    const setPos = (p) => {
      pct = clamp(p, 0, 100);
      stage.style.setProperty('--pos', pct.toFixed(2) + '%');
      knob.setAttribute('aria-valuenow', String(Math.round(pct)));
    };
    setPos(pct);
    view.setPos = setPos;
    view.pos = () => pct;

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
      const select = async btn => {
        const current = ++request;
        const label = btn.dataset.label || btn.textContent.trim();
        const alt = btn.dataset.alt || label;
        for (const tab of tabs) tab.classList.toggle('pending', tab === btn);
        group.dataset.state = 'loading';
        status.textContent = `Loading ${btn.textContent.trim()}…`;
        try {
          const source = new URL(btn.dataset.src, document.baseURI).href;
          const image = source === targetImg.src && targetImg.complete && targetImg.naturalWidth
            ? targetImg : await loadImage(targetImg, source, btn.dataset.srcset);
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
      };
      for (const btn of tabs) btn.addEventListener('click', () => select(btn));
      const restoreChoice = btn => {
        if (btn.getAttribute('aria-pressed') !== 'true') return select(btn);
        // Keep the displayed image (including its original alt), but supersede any pending choice.
        ++request;
        for (const tab of tabs) tab.classList.remove('pending');
        group.dataset.state = 'ready';
        status.textContent = '';
      };
      view.sides.set(side, { tabs, restoreChoice });
    }

    if (fig.dataset.cmpKey) addCopyLink(fig, view);
  }

  // The link describes what is visible: the active (not a pending) choice on each side.
  const viewURL = view => {
    const params = new URLSearchParams({ compare: view.fig.dataset.cmpKey });
    for (const [side, { tabs }] of view.sides) {
      const shown = tabs.find(tab => tab.getAttribute('aria-pressed') === 'true');
      if (shown?.dataset.key) params.set(side, shown.dataset.key);
    }
    params.set('pos', String(Math.round(view.pos())));
    const url = new URL(location.href);
    url.hash = params.toString();
    return url.href;
  };

  function addCopyLink(fig, view) {
    const bar = fig.querySelector('.cmp-bar');
    if (!bar) return;
    const tools = document.createElement('span');
    tools.className = 'cmp-tools';
    const hint = bar.querySelector('.cmp-hint');
    if (hint) bar.insertBefore(tools, hint); else bar.append(tools);
    const status = document.createElement('span');
    status.className = 'cmp-link-status';
    status.setAttribute('role', 'status');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cmp-link';
    button.textContent = 'copy link';
    button.setAttribute('aria-label', 'Copy link to this comparison as shown');
    const manual = document.createElement('label');
    manual.className = 'cmp-link-manual';
    manual.hidden = true;
    const field = document.createElement('input');
    field.type = 'text';
    field.readOnly = true;
    field.spellcheck = false;
    manual.append('copy this link:', field);
    const share = document.createElement('span');
    share.className = 'cmp-share';
    share.append(status, button);
    if (hint) tools.append(hint);
    // The fallback field is the bar's own last row, so a denied clipboard never moves the link (t332).
    bar.append(manual);
    // Phones hide the hint: there the link joins the last row of choices instead of a row of its own.
    const lastTabs = [...bar.querySelectorAll('.cmp-tabs')].at(-1);
    const narrow = matchMedia('(max-width: 37.5rem)');
    const place = () => {
      const host = narrow.matches && lastTabs ? lastTabs : tools;
      if (share.parentNode === host) return;
      // Moving a focused element drops its focus; keyboard readers keep their place when the text size changes.
      const focused = share.contains(document.activeElement);
      host.append(share);
      if (focused) button.focus({ preventScroll: true });
    };
    place();
    narrow.addEventListener?.('change', place);
    // Chromium updates rem media queries without firing MediaQueryList change when only browser font size changes.
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(place).observe(bar);

    let busy = false, clear;
    button.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      clearTimeout(clear);
      status.textContent = '';
      const href = viewURL(view);
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(href);
        manual.hidden = true;
        status.textContent = 'link copied ✓';
        clear = setTimeout(() => { status.textContent = ''; }, 2500);
      } catch {
        field.value = href;
        manual.hidden = false;
        field.focus({ preventScroll: true });
        field.select();
      } finally { busy = false; }
    });
  }

  const restore = (hash, scroll) => {
    const wanted = parseView(hash);
    const view = wanted && views.get(wanted.key);
    if (!view) return;
    for (const [side, { tabs, restoreChoice }] of view.sides) {
      const btn = wanted[side] && tabs.find(tab => tab.dataset.key === wanted[side]);
      // An unknown key requests nothing; the current choice already shown stays.
      if (btn) restoreChoice(btn);
    }
    if (wanted.pos !== null && /^\d{1,3}(\.\d+)?$/.test(wanted.pos) && Number(wanted.pos) <= 100) view.setPos(Number(wanted.pos));
    if (!scroll) return;
    // Images above may still change height; keep the figure in place until the reader moves.
    const place = () => view.fig.scrollIntoView({ behavior: 'instant', block: 'start' });
    let moved = false;
    const stop = () => { moved = true; };
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(type, stop, { once: true, passive: true, capture: true });
    requestAnimationFrame(place);
    if (document.readyState !== 'complete') addEventListener('load', () => { if (!moved) place(); }, { once: true });
  };
  restore(location.hash, true);
  addEventListener('hashchange', () => restore(location.hash, true));
})();
