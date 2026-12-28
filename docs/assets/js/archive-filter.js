(() => {
  const bar = document.querySelector('.archive-filter');
  const input = bar.querySelector('input');
  const clear = bar.querySelector('button');
  const status = bar.querySelector('[role=status]');
  const search = bar.querySelector('a');
  const nav = document.querySelector('#archive .years');
  const fold = text => text.normalize('NFKC').toLowerCase();
  let total = 0;
  const groups = Array.from(nav.children, jump => {
    const heading = document.querySelector(jump.hash);
    const group = heading.parentElement;
    const posts = Array.from(group.querySelectorAll('li'), li => ({
      li, text: fold(li.textContent + ' ' + li.querySelector('time').dateTime),
    }));
    total += posts.length;
    return { jump, heading, group, posts };
  });

  function render(q = input.value.trim()) {
    const words = fold(q).split(/\s+/);
    let matches = 0;
    for (const { jump, heading, group, posts } of groups) {
      let count = 0;
      for (const { li, text } of posts) {
        li.hidden = !words.every(word => text.includes(word));
        if (!li.hidden) count++;
      }
      group.hidden = jump.hidden = !count;
      jump.querySelector('small').textContent = count;
      jump.ariaLabel = `${heading.textContent}, ${count} post${count === 1 ? '' : 's'}`;
      matches += count;
    }
    nav.hidden = !matches;
    status.textContent = `${matches} of ${total} posts`;
    clear.hidden = !input.value;
    search.hidden = !q;
    search.search = new URLSearchParams({ q });
    search.classList.toggle('empty', !matches);
  }

  function reset() {
    input.value = '';
    render();
    input.focus();
  }

  input.onblur = event => {
    if (!event.relatedTarget?.closest('dialog')) return;
    const range = [input.selectionStart, input.selectionEnd, input.selectionDirection];
    input.addEventListener('focus', () => input.setSelectionRange(...range), { once: true });
  };
  input.oninput = () => {
    if (clear.hidden && input.value) bar.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    if (location.hash.startsWith('#year-')) history.replaceState(history.state, '', '#archive');
    render();
  };
  input.onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing && input.value) {
      event.preventDefault();
      reset();
    }
  };
  clear.onclick = reset;
  window.addEventListener('hashchange', () => {
    const target = document.querySelector('#archive h3:target');
    if (!target || !input.value) return;
    input.value = '';
    render();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: 'instant' });
  });
  window.addEventListener('beforeprint', () => render(''));
  window.addEventListener('afterprint', () => render());
  input.value = '';
  input.disabled = false;
})();
