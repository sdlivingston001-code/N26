document.addEventListener('DOMContentLoaded', () => {
  const filter = document.querySelector('.action-tag-filter');
  const list = document.querySelector('.action-list');
  const empty = document.querySelector('.action-filter-empty');
  if (!filter || !list || !empty) return;

  filter.closest('.action-filter').hidden = false;
  filter.addEventListener('change', () => {
    let visible = 0;
    list.querySelectorAll('li[data-action-tags]').forEach(item => {
      const matches = !filter.value || item.dataset.actionTags.split('|').includes(filter.value);
      item.hidden = !matches;
      if (matches) visible++;
    });
    empty.hidden = visible > 0;
  });
});
