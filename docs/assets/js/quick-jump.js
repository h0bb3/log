---
layout: null
sitemap: false
---
// This module, including its styles and published links, is fetched only on first use.
{% assign projects = site.data.projects | where_exp: "project", "project.published != false" -%}
const projects = [
  {% for p in projects %}[{{ p.name | jsonify }}, {{ p.url | jsonify }}],
  {% endfor -%}
];
{% assign tags = site.tags | sort -%}
const tags = [
  {% for t in tags %}[{{ t[0] | jsonify }}, {{ t[0] | slugify | jsonify }}],
  {% endfor -%}
];
const series = [
  {% for s in site.data.series %}{% if s[1].name %}[{{ s[0] | jsonify }}, {{ s[1].name | jsonify }}],
  {% endif %}{% endfor -%}
];

{% include search-highlight.js %}

function destinations(posts) {
  const home = new URL(document.querySelector('.site-head .brand').href);
  const tagsURL = document.querySelector('.site-head a[data-key="3"]').href;
  const seriesURL = new URL(document.querySelector('.site-head a[data-key="4"]').href);
  const items = [];
  function add(kind, label, href, parent = '') {
    if (!label) throw new Error('Empty destination');
    items.push({ kind, label, href, parent, text: fold(label) });
  }
  for (const [name, href] of projects) {
    const url = new URL(href, home);
    if (['http:', 'https:'].includes(url.protocol)) add('Project', name, url.href);
  }
  for (const [key, name] of series) {
    const count = posts.filter(post => post.series === key).length;
    if (!count) continue;
    seriesURL.search = new URLSearchParams({ series: key });
    add('Series', plain(name), seriesURL.href, count === 1 ? '1 post' : count + ' posts');
  }
  for (const [name, id] of tags) add('Tag', name, tagsURL + '#' + encodeURIComponent(id));
  for (const post of posts) {
    if (typeof post.title !== 'string' || typeof post.url !== 'string' || !post.url.trim()) {
      throw new Error('Missing post');
    }
    const url = new URL(post.url, home);
    if (url.origin !== home.origin || !url.pathname.startsWith(home.pathname) || url.pathname === home.pathname) {
      throw new Error('Invalid post URL');
    }
    url.hash = '';
    const title = plain(post.title);
    add('Post', title, url.href);
    const sections = post.sections ?? [];
    if (!Array.isArray(sections)) throw new Error('Invalid sections');
    for (const section of sections) {
      if (!Array.isArray(section) || section.length !== 3 ||
          typeof section[1] !== 'string' || typeof section[2] !== 'string') throw new Error('Invalid section');
      const id = decodeEntities(section[1]);
      if (!id || /\s/u.test(id)) throw new Error('Invalid anchor');
      add('Section', plain(section[2]), url.href + '#' + encodeURIComponent(id), title);
    }
  }
  return items;
}

export function setup(dialog) {
  const input = dialog.querySelector('input');
  const status = dialog.querySelector('[role=status]');
  const searchURL = new URL(document.querySelector('.site-head a[data-key="4"]').href);
  const style = document.createElement('style');
  style.textContent = `{% include quick-jump.css %}`;
  document.head.append(style);
  dialog.insertAdjacentHTML('beforeend', `
    <div id="jump-results" role="listbox" aria-label="Destinations" hidden></div>
    <footer><a>Full search →</a></footer>`);
  const list = dialog.querySelector('[role=listbox]');
  const full = dialog.querySelector('footer a');
  full.before(status);
  input.placeholder = 'Filter…';
  input.setAttribute('aria-description', 'Find posts, sections, series, tags and live projects. Use the arrow keys to choose and Enter to open.');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  let items, matches = [], selected = -1;

  function select(index) {
    list.children[selected]?.setAttribute('aria-selected', 'false');
    const active = list.children[index];
    selected = active ? index : -1;
    if (!active) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    active.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  function render() {
    const query = input.value.trim().replace(/\s+/gu, ' ');
    searchURL.search = '';
    if (query) searchURL.searchParams.set('q', query);
    full.href = searchURL.href;
    if (!items) return;

    const folded = fold(query);
    const terms = query ? [...new Set(folded.split(' '))] : [];
    const rank = item => item.text === folded ? 0 : item.text.startsWith(terms[0]) ? 1 : 2;
    matches = query
      ? items.filter(item => terms.every(term => item.text.includes(term))).sort((a, b) => rank(a) - rank(b))
      : items.filter(item => item.kind === 'Post').slice(0, 8);
    const fragment = document.createDocumentFragment();
    for (const [i, item] of matches.entries()) {
      const row = document.createElement('div');
      row.id = 'jump-' + i;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      const kind = document.createElement('span');
      kind.textContent = item.kind;
      const title = document.createElement('div');
      appendHighlighted(title, item.label, terms);
      if (item.parent) {
        const parent = document.createElement('small');
        parent.textContent = item.parent;
        title.append(parent);
      }
      row.append(kind, title);
      row.addEventListener('click', () => go(i));
      fragment.append(row);
    }
    list.replaceChildren(fragment);
    list.hidden = !matches.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    list.scrollTop = 0;
    select(0);
    status.textContent = !matches.length ? 'No matches' : !query ? 'Recent posts' :
      matches.length === 1 ? '1 match' : matches.length + ' matches';
  }

  function go(index) {
    dialog.close();
    location.assign(matches[index].href);
  }

  input.addEventListener('input', render);
  input.addEventListener('keydown', event => {
    if (selected < 0 || event.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const n = matches.length;
    switch (event.key) {
      case 'ArrowDown': select((selected + 1) % n); break;
      case 'ArrowUp': select((selected + n - 1) % n); break;
      case 'Home': select(0); break;
      case 'End': select(n - 1); break;
      case 'Enter': go(selected); break;
      default: return;
    }
    event.preventDefault();
  });

  render();
  return posts => {
    items = destinations(posts);
    render();
  };
}
