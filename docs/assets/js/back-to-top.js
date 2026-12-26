// Progressive back-to-top button: shown after scrolling past 1.2 viewport heights,
// hidden near the top and in fullscreen. Modal <dialog open> hiding lives in CSS
// so the browser can restore focus synchronously to the button when a dialog closes.
(() => {
  const btn = document.querySelector('.back-to-top');
  if (!btn) return;

  const shouldShow = () =>
    window.innerHeight > 0 &&
    window.scrollY > window.innerHeight * 1.2 &&
    !document.fullscreenElement;

  let queued = false;
  function sync() {
    queued = false;
    btn.hidden = !shouldShow();
  }
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(sync);
  }

  btn.addEventListener('click', () => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'instant' : 'smooth' });
    const target = document.getElementById('main') || document.body;
    if (target) {
      if (!target.hasAttribute('tabindex')) {
        target.tabIndex = -1;
        target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
      }
      target.focus({ preventScroll: true });
    }
    sync();
  });

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('load', sync);
  window.addEventListener('pageshow', sync);
  window.addEventListener('hashchange', sync);
  document.addEventListener('fullscreenchange', sync);

  sync();
})();
