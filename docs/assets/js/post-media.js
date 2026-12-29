// Native controls still work without JavaScript; only opted-in loops auto-play.
(() => {
  if (!('IntersectionObserver' in window)) return;
  const videos = [...document.querySelectorAll('.prose video')];
  const visible = new WeakSet();
  const userPaused = new WeakSet();
  const autoPaused = new WeakSet();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // data-autoplay="desktop": on phones and tablets the film waits for Play, and is not fetched before.
  const touch = matchMedia('(pointer: coarse)');
  const autoplays = video => video.hasAttribute('data-autoplay') && !reducedMotion.matches &&
    !(video.dataset.autoplay === 'desktop' && touch.matches);

  function pause(video) {
    if (video.paused) return;
    autoPaused.add(video);
    video.pause();
  }
  function update(video) {
    if (!visible.has(video) || document.hidden) pause(video);
    else if (autoplays(video) && !userPaused.has(video) && video.paused) {
      // Autoplay may be blocked, or a scroll may interrupt a pending play request.
      video.play().catch(() => {});
    }
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.15) visible.add(entry.target);
      else visible.delete(entry.target);
      update(entry.target);
    }
  }, { threshold: [0, 0.15] });
  for (const video of videos) {
    video.addEventListener('pause', () => {
      if (!autoPaused.delete(video)) userPaused.add(video);
    });
    video.addEventListener('play', () => {
      userPaused.delete(video);
      if (!visible.has(video) || document.hidden) pause(video);
    });
    observer.observe(video);
  }
  document.addEventListener('visibilitychange', () => videos.forEach(update));
  reducedMotion.addEventListener('change', () => {
    for (const video of videos) {
      if (reducedMotion.matches && video.hasAttribute('data-autoplay')) pause(video);
      else update(video);
    }
  });
})();
