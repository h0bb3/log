// Keep the real watch links usable without this enhancement or an embedded player.
for (const preview of document.querySelectorAll('.youtube-preview')) {
  const link = preview.querySelector('.youtube-play');
  const id = preview.dataset.videoId;
  const title = preview.dataset.videoTitle;
  if (!link || link.tagName !== 'A' || !/^[\w-]{11}$/.test(id) || !title) continue;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = link.className;
  button.setAttribute('aria-label', `Play video: ${title}`);
  button.append(...link.childNodes);
  button.querySelector('.youtube-play-text').textContent = 'Play video';
  link.replaceWith(button);

  button.addEventListener('click', () => {
    const iframe = document.createElement('iframe');
    iframe.title = title;
    iframe.src = `https://www.youtube.com/embed/${id}?autoplay=1`;
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allowFullscreen = true;
    button.replaceWith(iframe);
    iframe.focus();
  }, { once: true });
}
