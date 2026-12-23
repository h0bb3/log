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
      <button type="button" data-action="out" disabled aria-label="Zoom out" title="Zoom out">−</button>
      <button type="button" data-action="in" disabled aria-label="Zoom in" title="Zoom in">+</button>
      <button type="button" data-action="fit" disabled aria-label="Fit to screen" title="Fit to screen">fit</button>
      <button type="button" data-action="original" disabled aria-label="1:1 original size" title="Original size">1:1</button>
    </div>
    ${images.length > 1 ? `<div class="post-image-nav" role="group" aria-label="Article images">
      <button type="button" data-action="previous" aria-label="Previous image" title="Previous image">←</button>
      <span class="post-image-count" aria-live="polite" aria-atomic="true"></span>
      <button type="button" data-action="next" aria-label="Next image" title="Next image">→</button>
    </div>` : ''}
    <button type="button" data-action="close" autofocus aria-label="Close" title="Close (Esc)">×</button>
  </div>
  <div class="post-image-stage" role="group" tabindex="0" aria-label="Image area. Scroll or swipe to pan when zoomed.">
    <div class="post-image-canvas"><img alt="" hidden></div>
  </div>
  <div class="post-image-description"><p class="post-image-caption"></p><p class="post-image-status" role="status"></p></div>`;
  document.body.append(dialog);
  const image = dialog.querySelector('img');
  const stage = dialog.querySelector('.post-image-stage');
  const count = dialog.querySelector('.post-image-count');
  const caption = dialog.querySelector('.post-image-caption');
  const status = dialog.querySelector('[role="status"]');
  const zoom = dialog.querySelectorAll('.post-image-zoom button');
  let opener, index, savedScroll, savedOverflow, deadline;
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
  }
  const textChanges = new MutationObserver(updateScrollFocus);
  const sizeChanges = window.ResizeObserver && new ResizeObserver(updateScrollFocus);
  for (const el of [caption, status]) {
    textChanges.observe(el, { childList: true });
    sizeChanges?.observe(el);
  }

  function resize(nextScale) {
    const ratio = nextScale / scale;
    const x = (stage.scrollLeft + stage.clientWidth / 2) * ratio - stage.clientWidth / 2;
    const y = (stage.scrollTop + stage.clientHeight / 2) * ratio - stage.clientHeight / 2;
    scale = nextScale;
    image.style.width = `${Math.max(1, Math.round(image.naturalWidth * scale))}px`;
    image.style.height = `${Math.max(1, Math.round(image.naturalHeight * scale))}px`;
    stage.scrollTo({ left: x, top: y, behavior: 'instant' });
    const hint = fitted ? 'Zoom in to pan.' : 'Scroll or swipe the image to pan.';
    status.textContent = `${Math.round(scale * 100)}%. ${hint}`;
  }
  function fit() {
    if (!ready) return;
    fitted = true;
    const fitScale = () => Math.min(1, (stage.clientWidth - 24) / image.naturalWidth, (stage.clientHeight - 24) / image.naturalHeight);
    resize(fitScale());
    // Replacing a wrapped pan hint with the shorter Fit hint can free several lines.
    const adjusted = fitScale();
    if (adjusted !== scale) resize(adjusted);
    stage.scrollTo(0, 0);
  }
  function cleanup() {
    if (!opener) return;
    ticket++;
    clearTimeout(deadline);
    image.onload = image.onerror = null;
    image.removeAttribute('src');
    image.hidden = true;
    ready = false;
    document.documentElement.style.overflow = savedOverflow;
    const previous = opener;
    opener = null;
    previous.focus({ preventScroll: true });
    window.scrollTo({ left: savedScroll.x, top: savedScroll.y, behavior: 'instant' });
  }
  function close() { dialog.close(); cleanup(); }
  function move(step) {
    select((index + step + images.length) % images.length);
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) cleanup(); });
  dialog.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const dy = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (fitted && count && dx) {
      event.preventDefault();
      move(dx);
    } else if (!fitted && (dx || dy) && event.target.closest('button')) {
      // The stage and long captions have their own native keyboard scrolling.
      event.preventDefault();
      stage.scrollBy({ left: dx * 40, top: dy * 40 });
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
        fitted = false;
        resize(action === 'original' ? 1 : Math.max(.05, Math.min(4, scale * (action === 'in' ? 1.5 : 1 / 1.5))));
      }
    }
  });
  window.addEventListener('resize', () => { if (dialog.open && fitted) fit(); });

  function open(start) {
    if (dialog.open) return;
    opener = images[start];
    savedScroll = { x: scrollX, y: scrollY };
    savedOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    select(start);
    dialog.showModal();
  }
  function select(next) {
    const current = ++ticket;
    clearTimeout(deadline);
    index = next;
    const source = images[index];
    ready = false;
    fitted = true;
    scale = 1;
    // Keep keyboard focus in the dialog while zoom is temporarily unavailable.
    if (dialog.querySelector('.post-image-zoom :focus')) stage.focus({ preventScroll: true });
    zoom.forEach(button => { button.disabled = true; });
    if (count) count.textContent = `${index + 1} of ${images.length}`;
    caption.textContent = source.closest('figure')?.querySelector('figcaption')?.textContent.trim() ||
      source.closest('p')?.querySelector(':scope > em')?.textContent.trim() || source.alt || 'Article image';
    caption.scrollTop = 0;
    image.alt = source.alt;
    image.hidden = true;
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
    // Reuse the displayed candidate; never predict or prefetch a larger neighbour.
    image.src = source.currentSrc || source.src;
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
