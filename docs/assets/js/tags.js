(() => {
  const controls = document.querySelector('.tag-controls');
  const filter = document.getElementById('tag-filter');
  const clear = document.getElementById('tag-clear');
  const sort = document.getElementById('tag-sort');
  const status = controls.querySelector('[role=status]');
  const cloud = document.querySelector('.cloud');
  const groups = document.querySelector('.tag-groups');
  const fold = value => value.normalize('NFKC').toLowerCase();

  // Both lists come from the same A–Z Liquid loop. A stable sort keeps ties in that order.
  const alphabetical = Array.from(cloud.children, (item, i) => {
    const group = groups.children[i];
    const name = fold(group.querySelector('h2').textContent);
    const count = Number(item.querySelector('small').textContent);
    return { item, group, name, count };
  });
  const byCount = [...alphabetical].sort((a, b) => b.count - a.count);
  let order = alphabetical;

  function render() {
    const next = sort.value === 'count' ? byCount : alphabetical;
    if (order !== next) {
      order = next;
      cloud.append(...order.map(tag => tag.item));
      groups.append(...order.map(tag => tag.group));
    }

    const query = fold(filter.value).trim();
    let matches = 0;
    for (const { item, group, name } of order) {
      const match = name.includes(query);
      item.hidden = group.hidden = !match;
      if (match) matches++;
    }
    clear.hidden = !filter.value;
    status.textContent = !matches ? 'No matching tags' :
      query ? `${matches} of ${order.length} tags` : `${order.length} tags`;
  }

  function targetTag() {
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    return alphabetical.find(tag => tag.group.id === id);
  }

  function apply() {
    render();
    const url = new URL(location.href);
    if (filter.value) url.searchParams.set('q', filter.value);
    else url.searchParams.delete('q');
    if (sort.value) url.searchParams.set('sort', sort.value);
    else url.searchParams.delete('sort');
    // Drop a stale fragment only if editing the filter hid that tag.
    if (targetTag()?.group.hidden) url.hash = '';
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }

  function restore() {
    const params = new URLSearchParams(location.search);
    filter.value = (params.get('q') || '').slice(0, filter.maxLength);
    sort.value = params.get('sort') === 'count' ? 'count' : '';
    const target = targetTag();
    // An incoming tag link takes priority over a conflicting filter.
    if (target && !target.name.includes(fold(filter.value).trim())) {
      filter.value = '';
      apply();
      target.group.scrollIntoView({ behavior: 'instant' });
    } else {
      render();
    }
  }

  filter.addEventListener('input', apply);
  sort.addEventListener('change', apply);
  clear.addEventListener('click', () => {
    filter.value = '';
    apply();
    filter.focus();
  });
  window.addEventListener('popstate', restore);
  window.addEventListener('hashchange', restore);
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  restore();
  controls.disabled = false;
})();
