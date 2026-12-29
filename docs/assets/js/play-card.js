// Opens a page of its own (_includes/play-card.html) inside the post. On a small or touched screen the link opens it by itself.
const small = matchMedia('(max-width: 55.99rem), (pointer: coarse)');
for (const link of document.querySelectorAll('.play-card-open')) {
  link.addEventListener('click', event => {
    if (small.matches || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const frame = document.createElement('iframe');
    frame.title = link.dataset.title;
    frame.allow = 'autoplay; fullscreen';
    frame.src = link.href;
    link.closest('.play-card').classList.add('is-open');
    link.replaceWith(frame);
    frame.focus({ preventScroll: true });
    frame.scrollIntoView({ behavior: 'instant', block: 'nearest' });
    document.dispatchEvent(new Event('play-card-open'));
  });
}
