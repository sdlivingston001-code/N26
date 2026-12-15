document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-tag-filter]').forEach(filter => {
    const section = filter.closest('details.reference-tables-collapsible');
    const list = section?.querySelector(':scope > [data-tag-list]');
    const empty = section?.querySelector(':scope > [data-tag-filter-empty]');
    if (!list || !empty) {
      console.error('Tag filter is missing its list or empty message.');
      return;
    }

    filter.closest('.tag-filter').hidden = false;
    filter.addEventListener('change', () => {
      let visible = 0;
      list.querySelectorAll('li[data-tags]').forEach(item => {
        const matches = !filter.value || item.dataset.tags.split('|').includes(filter.value);
        item.hidden = !matches;
        if (matches) visible++;
      });
      empty.hidden = visible > 0;
    });
  });
});
