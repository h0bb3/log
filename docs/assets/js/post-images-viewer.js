(() => {
  if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;
  const prose = document.querySelector('article.post > .prose');
  if (!prose) return;
  const images = [...prose.querySelectorAll('img')].filter(img => img.getAttribute('src') &&
    !img.closest('a, button, .cmp, .youtube-preview, video, .print-media, .comments, .card, nav, aside, [role="button"]'));
  if (!images.length) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'post-image-viewer';
  dialog.setAttribute('aria-label', 'Image viewer');
  dialog.innerHTML = `<div class="post-image-controls">
    <div class="post-image-zoom" role="group" aria-label="Zoom">
      <button type="button" data-action="out" disabled aria-label="Zoom out" title="Zoom out (−)">−</button>
      <button type="button" data-action="in" disabled aria-label="Zoom in" title="Zoom in (+)">+</button>
      <button type="button" data-action="fit" disabled aria-label="Fit to screen" title="Fit to screen (0)">fit</button>
      <button type="button" data-action="original" disabled aria-label="1:1 original size" title="Original size (1)">1:1</button>
    </div>
    ${images.length > 1 ? `<div class="post-image-nav" role="group" aria-label="Article images">
      <button type="button" data-action="previous" aria-label="Previous image" title="Previous image">←</button>
      <span class="post-image-count" aria-live="polite" aria-atomic="true"></span>
      <button type="button" data-action="next" aria-label="Next image" title="Next image">→</button>
    </div>` : ''}
    <button type="button" data-action="close" autofocus aria-label="Close" title="Close (Esc)">×</button>
  </div>
  <div class="post-image-stage" role="group" tabindex="0" aria-label="Image area.${images.length > 1 ? ' Swipe left or right to browse in Fit.' : ''} Drag, scroll or swipe to pan when zoomed.">
    <div class="post-image-canvas"><img alt="" hidden draggable="false"></div>
  </div>
  <div class="post-image-description"><p class="post-image-caption"></p><p class="post-image-status" role="status"></p></div>`;
  document.body.append(dialog);
  const image = dialog.querySelector('img');
  const stage = dialog.querySelector('.post-image-stage');
  const count = dialog.querySelector('.post-image-count');
  const caption = dialog.querySelector('.post-image-caption');
  const status = dialog.querySelector('[role="status"]');
  const zoom = dialog.querySelectorAll('.post-image-zoom button');
  let opener, index, savedScroll, savedOverflow, deadline, drag, swipe;
  let ticket = 0;
  let scale = 1;
  let fitted = true;
  let ready = false;

  // The text can change without resizing its box, and rotation can resize the
  // box without changing the text. Only add a Tab stop while scrolling is needed.
  function updateScrollFocus() {
    for (const el of [caption, status]) {
      if (el.scrollHeight > el.clientHeight) el.tabIndex = 0;
      else el.removeAttribute('tabindex');
    }
    updateCaptionBar();
  }
  // Stands in for a hidden system scroll bar. A classic one takes up width.
  function updateCaptionBar() {
    const { scrollTop, scrollHeight, clientHeight, clientWidth, offsetWidth } = caption;
    const hidden = scrollHeight - clientHeight;
    caption.classList.toggle('is-overflowing', hidden > 0 && clientWidth === offsetWidth);
    if (hidden <= 0) return;
    caption.style.setProperty('--thumb', `${clientHeight / scrollHeight * 100}%`);
    caption.style.setProperty('--thumb-at', `${scrollTop / hidden * 100}%`);
  }
  function canPan() {
    return ready && !fitted && (stage.scrollWidth > stage.clientWidth + 1 || stage.scrollHeight > stage.clientHeight + 1);
  }
  function canSwipe() {
    return !!count && fitted && (window.visualViewport?.scale ?? 1) <= 1;
  }
  function updateTouchAction() {
    const magnified = (window.visualViewport?.scale ?? 1) > 1;
    const maxLeft = Math.max(0, stage.scrollWidth - stage.clientWidth);
    const noHoriz = maxLeft <= 1;
    stage.classList.toggle('at-left', !magnified && (noHoriz || stage.scrollLeft <= 1));
    stage.classList.toggle('at-right', !magnified && (noHoriz || stage.scrollLeft >= maxLeft - 1));
  }
  function stopDrag() {
    if (!drag) return;
    const { id } = drag;
    drag = null;
    stage.classList.remove('is-dragging');
    dialog.classList.remove('is-dragging');
    if (stage.hasPointerCapture?.(id)) {
      try { stage.releasePointerCapture(id); } catch {}
    }
  }
  function stopGestures() {
    swipe = null;
    stopDrag();
  }
  function updatePanState() {
    const pannable = canPan();
    updateTouchAction();
    stage.classList.toggle('is-pannable', pannable);
    if (!pannable) stopDrag();
    if (ready) showScale(scale);
  }
  caption.addEventListener('scroll', updateCaptionBar, { passive: true });
  stage.addEventListener('scroll', updateTouchAction, { passive: true });
  stage.addEventListener('scrollend', updateTouchAction, { passive: true });
  // Restore native horizontal panning as soon as the page itself is magnified.
  window.visualViewport?.addEventListener('resize', updateTouchAction);
  const textChanges = new MutationObserver(updateScrollFocus);
  const sizeChanges = window.ResizeObserver && new ResizeObserver(() => {
    updateScrollFocus();
    updatePanState();
  });
  for (const el of [caption, status]) {
    textChanges.observe(el, { childList: true });
    sizeChanges?.observe(el);
  }
  sizeChanges?.observe(stage);

  function clampScale(value) {
    return Math.max(.05, Math.min(4, value));
  }
  function showScale(value) {
    const hint = canPan() ? 'Drag, scroll or swipe to pan.' : 'Zoom in to pan.';
    status.textContent = `${Math.round(value * 100)}%. ${hint}`;
  }
  function resize(nextScale) {
    scale = nextScale;
    image.style.width = `${Math.max(1, Math.round(image.naturalWidth * scale))}px`;
    image.style.height = `${Math.max(1, Math.round(image.naturalHeight * scale))}px`;
    updatePanState();
  }
  function zoomTo(nextScale, anchorX, anchorY) {
    const targetScale = clampScale(nextScale);
    if (!fitted && targetScale === scale) return;
    stopGestures();
    // Measure the image itself: the space around a fitted image does not grow.
    const from = image.getBoundingClientRect();
    const view = stage.getBoundingClientRect();
    const anchored = Number.isFinite(anchorX) && Number.isFinite(anchorY);
    const ax = anchored ? anchorX : view.left + stage.clientWidth / 2;
    const ay = anchored ? anchorY : view.top + stage.clientHeight / 2;
    const x = (ax - from.left) / from.width;
    const y = (ay - from.top) / from.height;
    fitted = false;
    resize(targetScale);
    const to = image.getBoundingClientRect();
    const now = stage.getBoundingClientRect();
    stage.scrollBy({
      left: to.left + x * to.width - (anchored ? anchorX : now.left + stage.clientWidth / 2),
      top: to.top + y * to.height - (anchored ? anchorY : now.top + stage.clientHeight / 2),
      behavior: 'instant',
    });
    updateTouchAction();
  }
  function fit() {
    if (!ready) return;
    stopDrag();
    fitted = true;
    const fitScale = () => Math.max(0, Math.min(1, (stage.clientWidth - 24) / image.naturalWidth, (stage.clientHeight - 24) / image.naturalHeight));
    // The hint's length affects the space. Start from the longest, without scroll bars.
    image.style.width = image.style.height = '1px';
    showScale(1);
    const safe = fitScale();
    resize(safe);
    const roomier = fitScale();
    if (roomier > safe) {
      resize(roomier);
      // 9% on one line can make room for 10% on two.
      if (fitScale() < roomier) resize(safe);
    }
    stage.scrollTo(0, 0);
    updateTouchAction();
  }
  function cleanup(traversed) {
    if (!opener) return;
    stopGestures();
    ticket++;
    clearTimeout(deadline);
    image.onload = image.onerror = null;
    image.removeAttribute('src');
    image.hidden = true;
    ready = false;
    updatePanState();
    document.documentElement.style.overflow = savedOverflow;
    opener = null;
    settle({ focus: back, x: savedScroll.x, y: savedScroll.y });
    if (traversed) return;
    // Closed by its own button or Escape: leave the entry that open() added, once.
    if (!leaving && entry()) {
      leaving = true;
      history.back();
      lost = setTimeout(recover, 1000);
    }
  }
  // The open viewer is an entry of its own in the tab's history, so the phone's Back closes it
  // and the reader stays in the article. The entry holds two numbers: the image that opened the
  // viewer, where focus returns, and the image shown, which Forward opens again. The entry it
  // is added to is marked as the one under it, and an entry that has been the viewer's and is
  // no longer (after a reload) is marked as spent. Both carry the number of their pair: a step
  // back within a pair is the viewer's own and must not move the reader. Any other step,
  // also between entries of two different visits to the viewer, is left to the browser.
  const VIEW = 'postImageViewer', OF = 'postImageViewerOf', UNDER = 'postImageViewerUnder', SPENT = 'postImageViewerSpent';
  let back, lost, leaving = false, current = history.state;
  // The entry under the viewer's stops restoring its scroll position until the reader is back
  // on it: the browser otherwise scrolls to where the image was opened, or to the address's
  // fragment, on the step back out, although nothing has moved. The viewer's own entry keeps
  // restoring, so a reload with an image open comes back to the same place.
  function mark(how, pair) {
    const { [VIEW]: was, [OF]: of, [UNDER]: under, [SPENT]: spent, ...rest } = history.state ?? {};
    const id = how === 'pushState' ? Math.random() : of;
    if (how === 'pushState') {
      history.replaceState({ ...rest, ...(spent == null ? {} : { [SPENT]: spent }), [UNDER]: id }, '');
      history.scrollRestoration = 'manual';
    }
    history[how]({ ...rest, [VIEW]: pair, [OF]: id }, '');
    if (how === 'pushState') history.scrollRestoration = 'auto';
    current = history.state;
  }
  function entry() {
    const at = history.state?.[VIEW];
    return Array.isArray(at) && at.length === 2 && at.every(n => Number.isInteger(n) && images[n]) ? at : null;
  }
  function refocus(target) {
    if (target?.isConnected && target !== document.body) target.focus({ preventScroll: true });
    else document.activeElement?.blur(); // nothing had focus, and the browser may have given it to a heading
  }
  function settle(at) {
    refocus(at.focus);
    window.scrollTo({ left: at.x, top: at.y, behavior: 'instant' });
  }
  // The Back of a close never arrived: a frame in the page (a film, a player) had added a step
  // of its own and took it. No second Back, which could leave the article. The entry is made
  // to say what is true now instead.
  function recover() {
    if (!leaving) return;
    leaving = false;
    if (opener) mark(entry() ? 'replaceState' : 'pushState', [images.indexOf(opener), index]);
    else if (entry()) unmark();
  }
  function unmark() {
    const { [VIEW]: was, [OF]: of, ...rest } = history.state;
    history.replaceState({ ...rest, [SPENT]: of }, '');
    current = history.state;
  }
  window.addEventListener('hashchange', () => { current = history.state; });
  // With a fragment, WebKit can focus the heading and Firefox can blur the
  // reader's link before popstate. The new state is already visible at blur.
  function paired(under, viewer) {
    const id = under?.[UNDER];
    return id != null && (id === viewer?.[OF] || id === viewer?.[SPENT]);
  }
  let displaced;
  function rememberFocus(target) {
    if (dialog.open || displaced) return;
    const dest = history.state;
    if (paired(current, dest) || paired(dest, current)) displaced = target;
  }
  document.addEventListener('focusout', event => rememberFocus(event.target));
  // No focusout when nothing was focused. WebKit still focuses the fragment.
  document.addEventListener('focusin', event => {
    if (event.target.matches(':target')) rememberFocus(document.body);
  });
  window.addEventListener('popstate', () => {
    const focus = displaced;
    displaced = null;
    const at = entry(), left = leaving, from = current;
    current = history.state;
    leaving = false;
    clearTimeout(lost);
    if (at) {
      if (!dialog.open) open(at[0], at[1], focus); // Forward, back into it
      else if (index !== at[1]) select(at[1]);
    } else if (left && dialog.open) {
      // Opened again while its own Back was on the way: the viewer stays and gets a new entry.
      mark('pushState', [images.indexOf(opener), index]);
    } else {
      if (dialog.open) dialog.close();
      cleanup(true);
    }
    if (opener) {
      // Entered by Forward: the browser may go to the address's fragment behind the viewer.
      // WebKit can start the fragment scroll after the first frame.
      const keepPlace = () => {
        if (opener) window.scrollTo({ left: savedScroll.x, top: savedScroll.y, behavior: 'instant' });
      };
      requestAnimationFrame(() => { keepPlace(); requestAnimationFrame(keepPlace); });
      return;
    }
    // Out of the viewer's entry, to the one under it. That one does not restore its scroll, so
    // the browser scrolls nowhere, but with a fragment in the address it gives focus to that
    // heading after this event. Focus that the browser moved goes back in the next frame (not
    // focus the reader has moved on since), and the entry restores its scroll again from then
    // on, for a return from another page. Only an entry that the reader has left by Forward
    // and come back to restores already: there the browser also scrolls, and the place the
    // reader has when the step arrives is put back.
    const manual = history.scrollRestoration === 'manual';
    const own = paired(current, from);
    if (!own && !manual) return;
    if (own && focus) refocus(focus);
    const now = { focus: document.activeElement, x: scrollX, y: scrollY };
    requestAnimationFrame(() => {
      if (opener) return;
      const target = document.querySelector(':target');
      if (own && target && target !== now.focus && document.activeElement === target) refocus(now.focus);
      if (manual) history.scrollRestoration = 'auto';
      else window.scrollTo({ left: now.x, top: now.y, behavior: 'instant' });
    });
  });
  // Loaded anew on the viewer's entry (a reload): the viewer is closed, so the entry becomes an
  // ordinary one. That costs the reader one Back that changes nothing; stepping back here would
  // start the browser's jump to a fragment while the page is still loading. Loaded on an entry
  // that was left not restoring (the reader skipped over it), it restores again from now on.
  if (entry()) unmark();
  else if (history.state?.[UNDER] != null) history.scrollRestoration = 'auto';
  function close() { dialog.close(); cleanup(); }
  function move(step) {
    select((index + step + images.length) % images.length);
  }
  if (count) {
    // Observe the whole dialog so a second finger outside the stage also cancels
    // the swipe. Passive listeners leave scrolling and pinch zoom to the browser.
    dialog.addEventListener('touchstart', event => {
      swipe = canSwipe() && event.touches.length === 1 && stage.contains(event.target)
        ? event.touches[0] : null;
    }, { passive: true });
    dialog.addEventListener('touchcancel', () => { swipe = null; }, { passive: true });
    dialog.addEventListener('touchend', event => {
      const start = swipe;
      swipe = null;
      if (!start || !dialog.open || !canSwipe() || event.touches.length || event.changedTouches.length !== 1) return;
      const end = event.changedTouches[0];
      if (end.identifier !== start.identifier) return;
      const dx = end.clientX - start.clientX;
      const dy = end.clientY - start.clientY;
      if (Math.abs(dx) >= 48 && Math.abs(dx) >= 1.5 * Math.abs(dy)) move(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  stage.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || !canPan()) return;
    const rect = stage.getBoundingClientRect();
    // Leave clicks on classic native scroll bars to the browser.
    if (event.clientX < rect.left + stage.clientLeft ||
      event.clientX >= rect.left + stage.clientLeft + stage.clientWidth ||
      event.clientY < rect.top + stage.clientTop ||
      event.clientY >= rect.top + stage.clientTop + stage.clientHeight) return;
    event.preventDefault();
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: stage.scrollLeft,
      top: stage.scrollTop,
    };
    stage.classList.add('is-dragging');
    dialog.classList.add('is-dragging');
    try { stage.setPointerCapture?.(event.pointerId); } catch {}
  });
  stage.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    if ((event.buttons & 1) === 0) { stopDrag(); return; }
    stage.scrollLeft = drag.left - (event.clientX - drag.x);
    stage.scrollTop = drag.top - (event.clientY - drag.y);
  });
  stage.addEventListener('pointerup', event => { if (drag && event.pointerId === drag.id) stopDrag(); });
  stage.addEventListener('pointercancel', event => { if (drag && event.pointerId === drag.id) stopDrag(); });
  stage.addEventListener('lostpointercapture', event => { if (drag && event.pointerId === drag.id) stopDrag(); });
  window.addEventListener('blur', stopGestures);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopGestures(); });
  stage.addEventListener('wheel', event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    if (!ready || !event.deltaY) return;
    const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? (stage.clientHeight || 400) : 1;
    const dy = Math.max(-300, Math.min(300, event.deltaY * unit));
    zoomTo(scale * Math.pow(1.5, -dy / 100), event.clientX, event.clientY);
  }, { passive: false });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) cleanup(); });
  dialog.addEventListener('keydown', event => {
    if (!dialog.open || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!event.shiftKey) {
      if (fitted && count && (event.key === 'Home' || event.key === 'End')) {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : images.length - 1;
        if (next !== index) select(next);
        return;
      }
      const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      const dy = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      if (fitted && count && dx) {
        event.preventDefault();
        move(dx);
        return;
      } else if (!fitted && (dx || dy) && event.target.closest('button')) {
        // The stage and long captions have their own native keyboard scrolling.
        event.preventDefault();
        stage.scrollBy({ left: dx * 40, top: dy * 40 });
        return;
      }
    }
    if (!ready) return;
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomTo(scale * 1.5);
    } else if (event.key === '-' || event.key === '−') {
      event.preventDefault();
      zoomTo(scale / 1.5);
    } else if (event.key === '0') {
      event.preventDefault();
      fit();
    } else if (event.key === '1') {
      event.preventDefault();
      zoomTo(1);
    }
  });
  dialog.querySelector('.post-image-controls').addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.action;
    if (action === 'close') close();
    else if (action === 'previous') move(-1);
    else if (action === 'next') move(1);
    else if (ready) {
      if (action === 'fit') fit();
      else if (['in', 'out', 'original'].includes(action)) {
        zoomTo(action === 'original' ? 1 : scale * (action === 'in' ? 1.5 : 1 / 1.5));
      }
    }
  });
  window.addEventListener('resize', () => {
    if (!dialog.open) return;
    if (fitted) fit();
    else updatePanState();
  });

  function open(start, show, focus) {
    if (dialog.open) return;
    // No entry while the Back of the last close is on the way: popstate adds it.
    if (show === undefined && !leaving) mark('pushState', [start, start]);
    opener = images[start];
    // Entered again by Forward, the reader may be elsewhere in the article by now: focus returns
    // to where it was, not to an image screens away.
    back = show === undefined ? opener : focus ?? document.activeElement;
    savedScroll = { x: scrollX, y: scrollY };
    savedOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    select(show ?? start);
    dialog.showModal();
  }
  function select(next) {
    const at = !leaving && entry();
    if (at && at[1] !== next) mark('replaceState', [at[0], next]);
    stopGestures();
    const current = ++ticket;
    clearTimeout(deadline);
    index = next;
    const source = images[index];
    ready = false;
    fitted = true;
    scale = 1;
    updatePanState();
    // Keep keyboard focus in the dialog while zoom is temporarily unavailable.
    if (dialog.querySelector('.post-image-zoom :focus')) stage.focus({ preventScroll: true });
    zoom.forEach(button => { button.disabled = true; });
    if (count) count.textContent = `${index + 1} of ${images.length}`;
    caption.textContent = source.closest('figure')?.querySelector('figcaption')?.textContent.trim() ||
      source.closest('p')?.querySelector(':scope > em')?.textContent.trim() || source.alt || 'Article image';
    caption.scrollTop = 0;
    image.alt = source.alt;
    image.hidden = true;
    updateTouchAction();
    status.textContent = 'Loading image…';
    function fail() {
      if (current !== ticket || !dialog.open) return;
      ticket++;
      clearTimeout(deadline);
      image.onload = image.onerror = null;
      image.removeAttribute('src');
      status.textContent = count ? 'Could not load this image. Try another image.' :
        'Could not load this image. Close the viewer and try again.';
    }
    deadline = setTimeout(fail, 20_000);
    image.onerror = fail;
    image.onload = async () => {
      try {
        if (image.decode) await image.decode();
        if (current !== ticket || !dialog.open) return;
        if (!image.naturalWidth || !image.naturalHeight) return fail();
        clearTimeout(deadline);
        image.onload = image.onerror = null;
        ready = true;
        image.hidden = false;
        zoom.forEach(button => { button.disabled = false; });
        fit();
      } catch { fail(); }
    };
    // Reuse the displayed file. With lighter copies in srcset, zoom needs the full-size original.
    image.src = source.srcset ? source.src : source.currentSrc || source.src;
  }
  images.forEach((img, i) => {
    img.classList.add('post-image-open');
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', `Enlarge image${img.alt ? ': ' + img.alt : ''}`);
    img.setAttribute('aria-haspopup', 'dialog');
    img.addEventListener('click', () => open(i));
    img.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(i); }
    });
  });
})();
