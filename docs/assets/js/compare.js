/* Zero-dependency interactive before/after comparison slider for h0bb3's log.
   Supports mouse drag, touch drag, click-to-jump, double-click reset, keyboard arrows,
   and optional single- or dual-side source toggle pills (data-side="left" / "right"). */
(() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
      if (e.button !== undefined && e.button !== 0) return;
      activeId = e.pointerId;
      stage.classList.add('dragging');
      try { stage.setPointerCapture(e.pointerId); } catch {}
      setPos(posFromClientX(e.clientX));
    };
    const onMove = (e) => {
      if (activeId !== e.pointerId) return;
      setPos(posFromClientX(e.clientX));
    };
    const onUp = (e) => {
      if (activeId !== e.pointerId) return;
      activeId = null;
      stage.classList.remove('dragging');
      try { stage.releasePointerCapture(e.pointerId); } catch {}
    };

    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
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
      const targetImg = side === 'right' ? afterImg : beforeImg;
      const targetTag = side === 'right' ? tagR : tagL;
      if (!targetImg) continue;

      const tabs = Array.from(group.querySelectorAll('button[data-src]'));
      for (const btn of tabs) {
        btn.addEventListener('click', () => {
          for (const b of tabs) {
            const on = b === btn;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
          }
          targetImg.src = btn.dataset.src;
          if (btn.dataset.alt) targetImg.alt = btn.dataset.alt;
          if (targetTag && btn.dataset.label) targetTag.textContent = btn.dataset.label;
        });
      }
    }
  }
})();
