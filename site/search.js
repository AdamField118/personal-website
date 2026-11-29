// Site search: Ctrl+K (Cmd+K on a Mac), "/", or the button in the header.
// The index, search.json, is written by build.py and fetched on first use.
(function () {
  'use strict';

  // Results are grouped in this order, under these headings
  var GROUPS = [
    ['Page', 'Pages'], ['Research', 'Research'], ['Publication', 'Publications'],
    ['Talk', 'Talks and posters'], ['Outreach', 'Teaching and outreach'],
    ['Writing', 'Writing'], ['Blog', 'Blog posts'], ['Simulation', 'Simulations'],
    ['Link', 'Links']
  ];
  var TAG = { Page: 'Page', Research: 'Research', Publication: 'Paper', Talk: 'Talk',
              Outreach: 'Outreach', Writing: 'Writing', Blog: 'Blog', Simulation: 'Sim', Link: 'Link' };
  var PER_GROUP = 6;

  var button = document.querySelector('.search-open');
  if (!button || !window.HTMLDialogElement) return;
  button.hidden = false;
  var mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  if (mac) button.querySelector('kbd').textContent = '⌘K';

  var index = null, loading = null, results = [], active = 0;

  var dialog = document.createElement('dialog');
  dialog.className = 'search';
  dialog.setAttribute('aria-label', 'Search');
  dialog.innerHTML =
    '<div class="search-box">' +
    '<input type="search" role="combobox" aria-expanded="true" aria-controls="search-results" ' +
    'aria-autocomplete="list" autocomplete="off" spellcheck="false" ' +
    'placeholder="Search posts, papers, simulations..." aria-label="Search the site">' +
    '<button type="button" class="search-close" aria-label="Close search">Esc</button></div>' +
    '<div id="search-results" class="search-results" role="listbox"></div>' +
    '<p class="search-help"><kbd>Up</kbd> <kbd>Down</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close</p>';
  document.body.appendChild(dialog);
  var input = dialog.querySelector('input');
  var list = dialog.querySelector('.search-results');

  function fold(s) {   // lower case, accents dropped: "Schrödinger" matches "schrodinger"
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function load() {
    if (!loading) {
      loading = fetch('/search.json').then(function (r) { return r.json(); }).then(function (items) {
        index = items.map(function (it) {
          it.ft = fold(it.t); it.fd = fold(it.d || ''); it.fx = fold(it.x || '');
          return it;
        });
        render();
      }).catch(function () {
        list.innerHTML = '<p class="search-empty">The search index could not be loaded.</p>';
      });
    }
    return loading;
  }

  function score(it, terms) {
    var total = 0;
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i], s = 0, at = it.ft.indexOf(t);
      if (at === 0 || (at > 0 && /\W/.test(it.ft[at - 1]))) s = 12;
      else if (at > 0) s = 8;
      else if (it.fd.indexOf(t) >= 0) s = 4;
      else if (it.fx.indexOf(t) >= 0) s = 1 + Math.min(it.fx.split(t).length - 2, 4) * 0.25;
      if (!s) return 0;
      total += s;
    }
    return total;
  }

  function esc(s) {
    return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  // Wrap each search term in <mark>; positions come from the folded text,
  // which has the same length as the original for the scripts used here.
  function highlight(text, terms) {
    var f = fold(text);
    if (f.length !== text.length) return esc(text);
    var hits = [];
    terms.forEach(function (t) {
      for (var at = f.indexOf(t); at >= 0; at = f.indexOf(t, at + t.length)) hits.push([at, at + t.length]);
    });
    hits.sort(function (a, b) { return a[0] - b[0]; });
    var out = '', pos = 0;
    hits.forEach(function (h) {
      if (h[0] < pos) return;
      out += esc(text.slice(pos, h[0])) + '<mark>' + esc(text.slice(h[0], h[1])) + '</mark>';
      pos = h[1];
    });
    return out + esc(text.slice(pos));
  }

  // A line of context: the description, or the body text around the first hit
  function snippet(it, terms) {
    if (!terms.length || it.fd && terms.some(function (t) { return it.fd.indexOf(t) >= 0; }))
      return it.d || '';
    var text = it.x || '', at = -1;
    terms.forEach(function (t) { var i = it.fx.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; });
    if (at < 0) return it.d || '';
    var start = Math.max(0, at - 50), end = Math.min(text.length, at + 110);
    if (start > 0) start = text.indexOf(' ', start) + 1;
    return (start > 0 ? '...' : '') + text.slice(start, end) + (end < text.length ? '...' : '');
  }

  function render() {
    if (!index) { list.innerHTML = '<p class="search-empty">Loading...</p>'; return; }
    var q = fold(input.value.trim());
    var terms = q ? q.split(/\s+/) : [];
    var groups = {};
    index.forEach(function (it) {
      var s = terms.length ? score(it, terms) : (it.k === 'Page' || it.k === 'Link' ? 1 : 0);
      if (s) (groups[it.k] = groups[it.k] || []).push({ it: it, s: s });
    });
    results = []; active = 0;
    var html = '';
    var best = function (g) { return groups[g[0]] ? Math.max.apply(null, groups[g[0]].map(function (h) { return h.s; })) : 0; };
    var order = GROUPS.slice();
    if (terms.length) order.sort(function (a, b) { return best(b) - best(a) || GROUPS.indexOf(a) - GROUPS.indexOf(b); });
    order.forEach(function (g) {
      var hits = groups[g[0]];
      if (!hits) return;
      if (terms.length) hits.sort(function (a, b) { return b.s - a.s; });
      html += '<div role="group" aria-label="' + g[1] + '"><h2>' + g[1] + '</h2>';
      hits.slice(0, PER_GROUP).forEach(function (h) {
        var it = h.it, n = results.length, sn = snippet(it, terms);
        results.push(it);
        html += '<a role="option" id="search-r' + n + '" href="' + esc(it.u) + '" data-n="' + n + '">' +
          '<span class="search-tag search-' + it.k.toLowerCase() + '">' + TAG[it.k] + '</span>' +
          '<span class="search-title">' + highlight(it.t, terms) + '</span>' +
          (sn ? '<span class="search-snippet">' + highlight(sn, terms) + '</span>' : '') + '</a>';
      });
      html += '</div>';
    });
    list.innerHTML = html || '<p class="search-empty">Nothing matches "' + esc(input.value.trim()) + '".</p>';
    select(0);
  }

  function select(n) {
    var opts = list.querySelectorAll('[role=option]');
    if (!opts.length) { input.removeAttribute('aria-activedescendant'); return; }
    active = (n + opts.length) % opts.length;
    opts.forEach(function (o, i) { o.setAttribute('aria-selected', i === active ? 'true' : 'false'); });
    input.setAttribute('aria-activedescendant', opts[active].id);
    opts[active].scrollIntoView({ block: 'nearest' });
  }

  function open() {
    if (dialog.open) return;
    dialog.showModal();
    input.select();
    load();
    render();
  }

  button.addEventListener('click', open);
  dialog.querySelector('.search-close').addEventListener('click', function () { dialog.close(); });
  dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });  // the backdrop
  input.addEventListener('input', render);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); select(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select(active - 1); }
    else if (e.key === 'Enter') {
      var o = list.querySelector('[aria-selected=true]');
      if (o) { e.preventDefault(); dialog.close(); location.href = o.getAttribute('href'); }
    }
  });
  list.addEventListener('mousemove', function (e) {
    var o = e.target.closest('[role=option]');
    if (o && +o.dataset.n !== active) select(+o.dataset.n);
  });
  list.addEventListener('click', function (e) { if (e.target.closest('a')) dialog.close(); });

  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      dialog.open ? dialog.close() : open();
    } else if (e.key === '/' && !dialog.open && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)
               && !document.activeElement.isContentEditable) {
      e.preventDefault();
      open();
    }
  });
})();
