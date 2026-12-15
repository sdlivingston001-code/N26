/**
 * pageNav.js — Builds and wires up the navigation drawer (see
 * _includes/page-nav.html) and drives a single-view layout: only the view
 * selected from the drawer is shown.
 *
 * Navigation tree
 *   - Top level: groups (`data-nav-group` / `data-nav-group-title` on a
 *     top-level `.main > details.reference-tables-collapsible` section).
 *     Sections without a group are listed directly.
 *   - Below a section: any `details[data-nav-child]` nested inside it, to
 *     any depth (a child's own nav children are the `data-nav-child`
 *     details whose nearest enclosing `details` is that child).
 *
 * Drawer behaviour
 *   - The drawer starts at the top level each time it opens. Selecting a
 *     group, or the chevron/link of an item that has children, reveals the
 *     next level down or collapses it again; opening one entry collapses its siblings.
 *   - Selecting an item shows its view. If it has children the drawer stays
 *     open so you can keep drilling; if it is a leaf the drawer closes.
 *   - Search matches navigation titles only, excluding nodes marked
 *     `data-nav-search-exclude`. Word-start matches appear first.
 *     Selecting a result opens its view and closes the drawer.
 *
 * Views
 *   - A view is one nav node: its own content (including any nav children,
 *     shown as normal collapsible elements). Everything else
 *     on the page is hidden (`.nav-off`), and ancestor headers are hidden.
 *   - Breadcrumbs link to the holding page using the group title, and to the
 *     view's ancestors; the current entry serves as the view's heading.
 *   - Links to any nav node id (e.g. Markdown `[text](#movement)`) switch to
 *     that view. The initial view comes from the URL hash. With no (or an
 *     unknown) hash, an optional `[data-nav-holding]` element is shown
 *     instead; if the page has none, the first section is shown.
 *     Back/forward work.
 *
 * The drawer is built once from the rendered page, so every entry (including
 * those generated from YAML data) must be present in the HTML at build time.
 *
 * No external dependencies.
 */

/**
 * @param {Element} details - A <details> element.
 * @returns {string} Navigation title without an optional heading suffix.
 */
function titleOf(details) {
  const summary = details.querySelector(':scope > summary');
  return (summary.querySelector(':scope > [data-nav-title]') || summary).textContent.trim();
}

function drawerTitleOf(details) {
  const suffix = details.getAttribute('data-nav-suffix');
  return suffix ? `${titleOf(details)} (${suffix})` : titleOf(details);
}

/**
 * @param {Element} node - A nav node (section or data-nav-child details).
 * @returns {Element[]} Its direct nav children.
 */
function navChildren(node) {
  return Array.from(node.querySelectorAll('details[data-nav-child]'))
    .filter(d => d.parentElement.closest('details') === node);
}

document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.getElementById('page-nav-toggle');
  const closeBtn = document.getElementById('page-nav-close');
  const drawer = document.getElementById('page-nav-drawer');
  const backdrop = document.getElementById('page-nav-backdrop');
  const list = document.getElementById('page-nav-list');
  const search = document.getElementById('page-nav-search');
  const results = document.getElementById('page-nav-results');
  const searchStatus = document.getElementById('page-nav-search-status');
  const breadcrumbs = document.getElementById('page-nav-breadcrumbs');
  if (!toggle || !closeBtn || !drawer || !backdrop || !list || !search || !results || !searchStatus) return;

  const sections = Array.from(document.querySelectorAll('.main > details.reference-tables-collapsible'));
  if (sections.length === 0) return;
  const nodes = [...sections, ...document.querySelectorAll('.main details[data-nav-child]')];
  const ids = nodes.map(node => node.id);
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) {
    console.error('Every page navigation section must have a unique id.');
    return;
  }

  const holding = document.querySelector('[data-nav-holding]');
  const links = new Map();       // node id -> drawer <a>
  const nodeItems = new Map();   // node id -> drawer <li>
  const searchEntries = [];
  const backgroundInert = new Map();
  let lastPath = [];

  sections.forEach(section => section.classList.add('page-nav-section'));

  /**
   * Stop a view's own heading (and any top-level heading) from toggling.
   */
  function bindSummaries() {
    nodes.forEach(node => {
      node.querySelector(':scope > summary').addEventListener('click', (e) => {
        if (node.classList.contains('page-nav-section') || node.classList.contains('nav-view')) {
          e.preventDefault();
        }
      });
    });
  }

  /**
   * @param {HTMLElement} li - A drawer item or group.
   * @returns {{button: Element|null, sub: HTMLElement|null}}
   */
  function controlsOf(li) {
    return {
      button: li.querySelector(':scope > .page-nav-group-toggle, :scope > .page-nav-row > .page-nav-expand'),
      sub: li.querySelector(':scope > ul'),
    };
  }

  /**
   * Show or hide an item's next level. Hiding also resets everything below.
   * @param {HTMLElement} li
   * @param {boolean} open
   */
  function setOpen(li, open) {
    const { button, sub } = controlsOf(li);
    if (!sub) return;
    sub.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (!open) li.querySelectorAll('li').forEach(inner => {
      const controls = controlsOf(inner);
      if (controls.sub) {
        controls.sub.hidden = true;
        controls.button.setAttribute('aria-expanded', 'false');
      }
    });
  }

  /**
   * Open or close an item, collapsing its siblings when opening.
   * @param {HTMLElement} li
   * @param {boolean} open
   */
  function toggleExclusive(li, open) {
    if (open) {
      Array.from(li.parentElement.children).forEach(sibling => {
        if (sibling !== li) setOpen(sibling, false);
      });
    }
    setOpen(li, open);
  }

  /**
   * Build a drawer link for a nav node.
   * @param {Element} el
   * @returns {HTMLAnchorElement}
   */
  function makeLink(el) {
    const a = document.createElement('a');
    a.href = `#${el.id}`;
    a.textContent = drawerTitleOf(el);
    a.addEventListener('click', (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (window.location.hash === a.hash) showView(el.id);
      if (navChildren(el).length > 0) {
        const li = nodeItems.get(el.id);
        toggleExclusive(li, controlsOf(li).sub.hidden);
      } else {
        closeDrawer();
      }
      // Native fragment navigation can blur focus when its target is inert.
      requestAnimationFrame(() => {
        if (drawer.classList.contains('open')) {
          keepFocusInDrawer(a);
        } else if (document.activeElement === document.body) {
          toggle.focus({ preventScroll: true });
        }
      });
    });
    links.set(el.id, a);
    return a;
  }

  /**
   * Build the drawer item for a nav node, recursing into its children.
   * @param {Element} el
   * @param {string[]} ancestors
   * @returns {HTMLLIElement}
   */
  function buildNode(el, ancestors = []) {
    const title = titleOf(el);
    if (!el.hasAttribute('data-nav-search-exclude')) {
      searchEntries.push({ el, title, ancestors });
    }
    const li = document.createElement('li');
    const row = document.createElement('div');
    row.className = 'page-nav-row';
    row.appendChild(makeLink(el));
    li.appendChild(row);
    nodeItems.set(el.id, li);

    const children = navChildren(el);
    if (children.length > 0) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'page-nav-expand';
      button.setAttribute('aria-label', `Show ${title} sub-sections`);
      const sub = document.createElement('ul');
      children.forEach(child => sub.appendChild(buildNode(child, [...ancestors, title])));
      row.appendChild(button);
      li.appendChild(sub);
      setOpen(li, false);
      button.addEventListener('click', () => toggleExclusive(li, sub.hidden));
    }
    return li;
  }

  /** (Re)build the whole drawer list from the current DOM. */
  function buildNav() {
    list.replaceChildren();
    links.clear();
    nodeItems.clear();
    searchEntries.length = 0;

    const groups = [];
    sections.forEach(section => {
      const key = section.dataset.navGroup || '';
      let group = groups.find(g => g.key === key);
      if (!group) {
        group = { key, title: section.dataset.navGroupTitle || '', sections: [] };
        groups.push(group);
      }
      group.sections.push(section);
    });

    groups.forEach(group => {
      if (!group.title) {
        group.sections.forEach(section => list.appendChild(buildNode(section)));
        return;
      }
      const li = document.createElement('li');
      li.className = 'page-nav-group';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'page-nav-group-toggle';
      button.textContent = group.title;
      const sub = document.createElement('ul');
      group.sections.forEach(section => sub.appendChild(buildNode(section, [group.title])));
      li.appendChild(button);
      li.appendChild(sub);
      setOpen(li, false);
      button.addEventListener('click', () => toggleExclusive(li, sub.hidden));
      list.appendChild(li);
    });
  }

  function updateSearch() {
    const query = search.value.trim().toLocaleLowerCase();
    list.hidden = Boolean(query);
    results.hidden = !query;
    searchStatus.hidden = !query;
    results.replaceChildren();
    if (!query) {
      searchStatus.textContent = '';
      return;
    }

    const wordStarts = [];
    const midWord = [];
    searchEntries.forEach(entry => {
      const title = entry.title.toLocaleLowerCase();
      let index = title.indexOf(query);
      if (index === -1) return;
      while (index > 0 && /[\p{L}\p{N}\p{M}_]$/u.test(title.slice(0, index))) {
        index = title.indexOf(query, index + 1);
      }
      (index === -1 ? midWord : wordStarts).push(entry);
    });
    const matches = [...wordStarts, ...midWord];
    searchStatus.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'}`
      : 'No matching rules.';
    matches.forEach(({ el, ancestors }) => {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${el.id}`;
      link.textContent = drawerTitleOf(el);
      if (ancestors.length) {
        const context = document.createElement('span');
        context.className = 'page-nav-result-context';
        context.textContent = ancestors.join(' / ');
        link.appendChild(context);
      }
      link.addEventListener('click', (e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (window.location.hash === link.hash) showView(el.id);
        closeDrawer();
        requestAnimationFrame(() => {
          if (!drawer.classList.contains('open') && document.activeElement === document.body) {
            toggle.focus({ preventScroll: true });
          }
        });
      });
      li.appendChild(link);
      results.appendChild(li);
    });
  }

  /**
   * Show the view for targetId (a nav node, or anything nested inside one).
   * Falls back to the first section if targetId matches nothing.
   * @param {string} targetId
   * @param {{scroll?: boolean}} [options]
   */
  function showView(targetId, { scroll = true } = {}) {
    document.querySelectorAll('.nav-off, .nav-view, .nav-path').forEach(el => el.classList.remove('nav-off', 'nav-view', 'nav-path'));
    lastPath.forEach(el => {
      if (el.tagName === 'DETAILS' && !el.classList.contains('page-nav-section')) el.open = false;
    });

    const target = targetId ? document.getElementById(targetId) : null;
    const topLevel = target ? sections.find(section => section.contains(target)) : null;

    // No view selected: show the holding page (if the page has one)
    if (!topLevel && holding) {
      sections.forEach(section => {
        section.classList.remove('active');
        section.open = false;
      });
      holding.hidden = false;
      lastPath = [];
      links.forEach(a => a.classList.remove('active'));
      if (breadcrumbs) breadcrumbs.hidden = true;
      return;
    }
    if (holding) holding.hidden = true;

    const active = topLevel || sections[0];
    const viewEl = topLevel
      ? target.closest('details[data-nav-child], .page-nav-section')
      : active;
    const deepTarget = topLevel && viewEl !== target ? target : null;

    sections.forEach(section => {
      const isActive = section === active;
      section.classList.toggle('active', isActive);
      section.open = isActive;
    });

    // Path from the view up to its section: open it, hide everything beside it
    const path = [];
    for (let el = viewEl; el; el = el.parentElement) {
      path.push(el);
      if (el === active) break;
    }
    path.forEach(el => {
      el.classList.add('nav-path');
      if (el.tagName === 'DETAILS') el.open = true;
    });
    path.slice(1).forEach(ancestor => {
      Array.from(ancestor.children).forEach(child => {
        if (!path.includes(child)) child.classList.add('nav-off');
      });
    });
    viewEl.classList.add('nav-view');
    lastPath = path;

    if (breadcrumbs) {
      const entries = path.filter(el => el.matches('.page-nav-section, details[data-nav-child]')).reverse();
      const root = document.createElement('li');
      const rootLink = document.createElement('a');
      rootLink.href = '#';
      rootLink.textContent = active.dataset.navGroupTitle || 'Rules Summary';
      root.appendChild(rootLink);
      const items = entries.map((entry, index) => {
        const li = document.createElement('li');
        if (index === entries.length - 1) {
          li.setAttribute('aria-current', 'page');
          const heading = document.createElement('h1');
          heading.textContent = entry.querySelector(':scope > summary').textContent.trim();
          li.appendChild(heading);
        } else {
          const link = document.createElement('a');
          link.href = `#${entry.id}`;
          link.textContent = titleOf(entry);
          li.appendChild(link);
        }
        return li;
      });
      breadcrumbs.querySelector('ol').replaceChildren(root, ...items);
      breadcrumbs.hidden = false;
    }

    if (deepTarget) {
      for (let el = deepTarget; el && el !== viewEl; el = el.parentElement) {
        if (el.tagName === 'DETAILS') el.open = true;
      }
    }

    links.forEach((a, id) => a.classList.toggle('active', id === viewEl.id));
    if (scroll) {
      (deepTarget || breadcrumbs || viewEl).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function keepFocusInDrawer(preferred = closeBtn) {
    if (drawer.classList.contains('open') && !drawer.contains(document.activeElement)) {
      (preferred.getClientRects().length ? preferred : closeBtn).focus({ preventScroll: true });
    }
  }

  function openDrawer() {
    search.value = '';
    updateSearch();
    Array.from(list.children).forEach(item => setOpen(item, false));
    drawer.scrollTop = 0;
    drawer.inert = false;
    drawer.classList.add('open');
    backdrop.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    toggle.setAttribute('aria-expanded', 'true');
    closeBtn.focus({ preventScroll: true });

    for (let node = drawer; node !== document.body; node = node.parentElement) {
      Array.from(node.parentElement.children).forEach(sibling => {
        if (sibling === node || sibling === backdrop) return;
        backgroundInert.set(sibling, sibling.inert);
        sibling.inert = true;
      });
    }
  }

  function closeDrawer() {
    if (!drawer.classList.contains('open')) return;
    drawer.classList.remove('open');
    backdrop.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
    backgroundInert.forEach((wasInert, element) => { element.inert = wasInert; });
    backgroundInert.clear();
    toggle.focus({ preventScroll: true });
    drawer.inert = true;
    drawer.setAttribute('aria-hidden', 'true');
  }

  toggle.addEventListener('click', () => {
    if (drawer.classList.contains('open')) {
      closeDrawer();
    } else {
      openDrawer();
    }
  });
  closeBtn.addEventListener('click', closeDrawer);
  backdrop.addEventListener('click', closeDrawer);
  search.addEventListener('input', updateSearch);
  document.addEventListener('keydown', (e) => {
    if (!drawer.classList.contains('open')) return;
    if (e.key === 'Escape') {
      closeDrawer();
    } else if (e.key === 'Tab') {
      const focusable = Array.from(drawer.querySelectorAll('a[href], button:not([disabled]), input:not([disabled])'))
        .filter(element => element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  document.addEventListener('focusin', (e) => {
    if (drawer.classList.contains('open') && !drawer.contains(e.target)) {
      closeBtn.focus({ preventScroll: true });
    }
  });
  window.addEventListener('hashchange', () => {
    showView(window.location.hash.replace('#', ''));
    requestAnimationFrame(() => keepFocusInDrawer(links.get(document.querySelector('.nav-view')?.id)));
  });

  bindSummaries();
  buildNav();
  showView(window.location.hash.replace('#', ''), { scroll: false });
});
