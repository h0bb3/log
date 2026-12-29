// Progressive back-to-top button: shown after scrolling past 1.2 viewport heights,
// hidden near the top and in fullscreen. Modal <dialog open> hiding lives in CSS
// so the browser can restore focus synchronously to the button when a dialog closes.
// Where the text column leaves it no margin (up to 54rem) it lies over the ends of the
// lines being read, so there it waits until the reader turns back up, or reaches the end.
(() => {
  const btn = document.querySelector('.back-to-top');
  if (!btn) return;

  // A page opened inside the post (play-card.js) has buttons of its own, also in its lower right corner.
  const onCard = () => [...document.querySelectorAll('.is-open .play-card-stage')].some(stage => {
    const { top, right, bottom } = stage.getBoundingClientRect();
    return right > innerWidth - 120 && bottom > innerHeight - 64 && top < innerHeight - 8;
  });
  const overText = matchMedia('(max-width: 54rem)');
  let lastY = window.scrollY, run = 0, turned = false;
  function direction() {
    const step = window.scrollY - lastY;
    lastY = window.scrollY;
    if (step) {
      run = Math.sign(run) === Math.sign(step) ? run + step : step;
      if (run <= -32) turned = true; else if (run >= 8) turned = false;
    }
    // The end counts as turned, so the button stays while the reader leaves it upwards.
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) turned = true;
  }
  const shouldShow = () =>
    window.innerHeight > 0 &&
    window.scrollY > window.innerHeight * 1.2 &&
    !document.fullscreenElement && !onCard() &&
    (!overText.matches || turned || document.activeElement === btn);

  let queued = false;
  function sync() {
    queued = false;
    direction();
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
  document.addEventListener('play-card-open', sync);
  overText.addEventListener('change', sync);

  sync();
})();
