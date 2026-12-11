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
      <button type="button" data-action="original" disabled aria-label="Original size" title="Original size">1:1</button>
    </div>
    <button type="button" data-action="close" autofocus aria-label="Close" title="Close (Esc)">×</button>
  </div>
  <div class="post-image-stage" tabindex="0" aria-label="Image area. Scroll or swipe to pan when zoomed.">
    <div class="post-image-canvas"><img alt="" hidden></div>
  </div>
  <div class="post-image-description"><p class="post-image-caption"></p><p class="post-image-status" role="status"></p></div>`;
  document.body.append(dialog);
  const image = dialog.querySelector('img');
  const stage = dialog.querySelector('.post-image-stage');
  const caption = dialog.querySelector('.post-image-caption');
  const status = dialog.querySelector('[role="status"]');
  const controls = [...dialog.querySelectorAll('button:not([data-action="close"])')];
  let opener, savedScroll, savedOverflow, deadline;
  let ticket = 0;
  let scale = 1;
  let fitted = true;
  let ready = false;

  function resize(nextScale) {
    const ratio = nextScale / scale;
    const x = (stage.scrollLeft + stage.clientWidth / 2) * ratio - stage.clientWidth / 2;
    const y = (stage.scrollTop + stage.clientHeight / 2) * ratio - stage.clientHeight / 2;
    scale = nextScale;
    image.style.width = `${Math.max(1, Math.round(image.naturalWidth * scale))}px`;
    image.style.height = `${Math.max(1, Math.round(image.naturalHeight * scale))}px`;
    stage.scrollTo({ left: x, top: y, behavior: 'instant' });
    status.textContent = `${Math.round(scale * 100)}%. Scroll or swipe the image to pan.`;
  }
  function fit() {
    if (!ready) return;
    fitted = true;
    resize(Math.min(1, (stage.clientWidth - 24) / image.naturalWidth, (stage.clientHeight - 24) / image.naturalHeight));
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
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) cleanup(); });
  dialog.querySelector('.post-image-controls').addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.action;
    if (action === 'close') close();
    else if (ready) {
      if (action === 'fit') fit();
      else if (['in', 'out', 'original'].includes(action)) {
        fitted = false;
        resize(action === 'original' ? 1 : Math.max(.05, Math.min(4, scale * (action === 'in' ? 1.5 : 1 / 1.5))));
      }
    }
  });
  window.addEventListener('resize', () => { if (dialog.open && fitted) fit(); });

  function open(source) {
    if (dialog.open) return;
    opener = source;
    savedScroll = { x: scrollX, y: scrollY };
    savedOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    ready = false;
    fitted = true;
    scale = 1;
    controls.forEach(button => { button.disabled = true; });
    caption.textContent = source.closest('figure')?.querySelector('figcaption')?.textContent.trim() ||
      source.closest('p')?.querySelector(':scope > em')?.textContent.trim() || source.alt || 'Article image';
    image.alt = source.alt;
    image.hidden = true;
    status.textContent = 'Loading image…';
    dialog.showModal();
    const current = ++ticket;
    function fail() {
      if (current !== ticket || !dialog.open) return;
      ticket++;
      clearTimeout(deadline);
      image.onload = image.onerror = null;
      image.removeAttribute('src');
      status.textContent = 'Could not load this image. Close the viewer and try again.';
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
        controls.forEach(button => { button.disabled = false; });
        fit();
      } catch { fail(); }
    };
    // Reuse the displayed candidate; never predict or prefetch a larger neighbour.
    image.src = source.currentSrc || source.src;
  }
  images.forEach(img => {
    img.classList.add('post-image-open');
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', `Enlarge image${img.alt ? ': ' + img.alt : ''}`);
    img.setAttribute('aria-haspopup', 'dialog');
    img.addEventListener('click', () => open(img));
    img.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(img); }
    });
  });
})();
