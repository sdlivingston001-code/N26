const { test, expect } = require('@playwright/test');
const legacyIds = require('./rule-ids.json');

const rulesPage = '/N26/tools/rules.html';

test('preserves existing rule anchors and reports broken links or duplicate IDs', async ({ page }) => {
  await page.goto(rulesPage);
  const result = await page.evaluate(() => {
    const elements = [...document.querySelectorAll('.main > details[id], .main > details [id]')];
    const counts = new Map();
    document.querySelectorAll('[id]').forEach(element => counts.set(element.id, (counts.get(element.id) || 0) + 1));
    const missingLinks = [...document.querySelectorAll('.main a[href^="#"]')]
      .filter(link => link.hash.length > 1 && !document.getElementById(decodeURIComponent(link.hash.slice(1))))
      .map(link => ({ section: link.closest('.main > details')?.id, hash: link.hash }));
    const navIds = [...document.querySelectorAll('.main > details, .main details[data-nav-child]')]
      .map(element => element.id);
    return {
      ids: [...new Set(elements.map(element => element.id))],
      duplicates: [...counts].filter(([, count]) => count > 1),
      missingLinks,
      missingNavIds: navIds.filter(id => !id).length,
      duplicateNavIds: navIds.filter((id, index) => id && navIds.indexOf(id) !== index),
    };
  });

  expect(legacyIds.filter(id => !result.ids.includes(id))).toEqual([]);
  expect(result.ids.filter(id => !legacyIds.includes(id)), 'Run npm run update-rule-ids for new anchors').toEqual([]);
  expect(result.missingNavIds).toBe(0);
  expect(result.duplicateNavIds).toEqual([]);

  expect(result.duplicates).toEqual([]);
  expect(result.missingLinks).toEqual([]);
});

test('opens direct and cross-linked rules and supports browser history', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error));

  await page.goto(`${rulesPage}#model-types`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'model-types');
  await page.locator('#model-types').getByRole('link', { name: 'Juggernaut' }).click();
  await expect(page).toHaveURL(/#skills-atoz-juggernaut$/);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-atoz-juggernaut');

  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'model-types');
  await page.goForward();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-atoz-juggernaut');
  await page.reload();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-atoz-juggernaut');

  await page.goto(`${rulesPage}#movement-falling`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'falling');
  await expect(page.locator('#movement-falling')).toBeVisible();

  await page.goto(`${rulesPage}#statuses`);
  await page.locator('#statuses').getByRole('link', { name: 'Nerve Checks' }).click();
  await expect(page).toHaveURL(/#nerve-checks$/);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'nerve-checks');
  await page.goto(`${rulesPage}#falling`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'falling');
  expect(errors).toEqual([]);
});

test('shows linked breadcrumbs for the selected rule and updates them with history', async ({ page }) => {
  await page.goto(rulesPage);
  const breadcrumbs = page.getByRole('navigation', { name: 'Breadcrumb', includeHidden: true });
  await expect(breadcrumbs).toBeHidden();

  await page.goto(`${rulesPage}#skills-group-agility-catfall`);
  await expect(breadcrumbs.locator('li')).toHaveText(['Skills (Group)', 'Agility', 'Catfall']);
  await expect(breadcrumbs.locator('[aria-current="page"]')).toHaveText('Catfall');
  await expect(breadcrumbs.getByRole('link', { name: 'Skills (Group)' })).toHaveAttribute('href', '#skills-Group');
  await expect(breadcrumbs.getByRole('link', { name: 'Agility' })).toHaveAttribute('href', '#skills-group-agility');
  await breadcrumbs.getByRole('link', { name: 'Agility' }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility');
  await expect(breadcrumbs.locator('li')).toHaveText(['Skills (Group)', 'Agility']);
  await page.goBack();
  await expect(breadcrumbs.locator('li')).toHaveText(['Skills (Group)', 'Agility', 'Catfall']);
  await page.goForward();
  await expect(breadcrumbs.locator('li')).toHaveText(['Skills (Group)', 'Agility']);

  await page.goto(`${rulesPage}#movement-falling`);
  await expect(breadcrumbs.locator('li')).toHaveText(['Falling']);
  await expect(page.locator('#movement-falling')).toBeVisible();
  await page.goto(`${rulesPage}#not-a-rule`);
  await expect(breadcrumbs).toBeHidden();
});

test.describe('mobile menu positioning', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 600 } });

  test('keeps the menu fully visible while scrolling', async ({ page }) => {
    const toggle = page.getByRole('button', { name: 'Open section navigation' });
    const measure = () => page.evaluate(() => {
      const bounds = document.getElementById('page-nav-toggle').getBoundingClientRect();
      return {
        left: bounds.left,
        right: bounds.right,
        top: bounds.top,
        bottom: bounds.bottom,
        viewportWidth: window.visualViewport.width,
        viewportHeight: window.visualViewport.height,
        documentWidth: document.documentElement.scrollWidth,
        scrollY: window.scrollY,
      };
    });
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 600 });
      await page.goto(`${rulesPage}#movement`);
      const before = await measure();
      expect(before.documentWidth).toBeLessThanOrEqual(before.viewportWidth);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const after = await measure();
      expect(after.scrollY).toBeGreaterThan(0);
      expect(after.left).toBeGreaterThanOrEqual(0);
      expect(after.right).toBeLessThanOrEqual(after.viewportWidth);
      expect(after.top).toBeGreaterThanOrEqual(0);
      expect(after.bottom).toBeLessThanOrEqual(after.viewportHeight);
      expect(after.top).toBe(before.top);
      await toggle.click();
      await expect(page.locator('#page-nav-drawer')).toHaveAttribute('aria-hidden', 'false');
      await page.getByRole('button', { name: 'Close navigation' }).click();
    }
  });
});

for (const reference of [
  {
    section: 'statuses',
    names: ['Active', 'Suppressed', 'Engaged', 'Seriously Injured (Fighters) / Seriously Damaged (Vehicles)', 'Out of Action (OOA)'],
    entry: 'statuses-seriously-injured',
    entryName: 'Seriously Injured (Fighters) / Seriously Damaged (Vehicles)',
    alias: 'statuses-seriously-damaged',
    description: 'Limited actions; must make a Recovery test after activating.',
  },
  {
    section: 'conditions',
    names: ['Injured (Fighters) / Damaged (Vehicles)', 'Out of Ammo', 'Webbed', 'Insanity', 'Intoxicated', 'Blind', 'Rad-poisoned', 'Concussed', 'Frenzy', 'Hatred (X)', 'Fearsome', 'Terrifying'],
    entry: 'conditions-injured',
    entryName: 'Injured (Fighters) / Damaged (Vehicles)',
    alias: 'conditions-damaged',
    description: 'Gained when Wounds reach 0. Can’t use skills.',
  },
]) {
  test(`${reference.section} keeps its ordered list and opens entries and legacy aliases`, async ({ page }) => {
    await page.goto(`${rulesPage}#${reference.section}`);
    const section = page.locator(`#${reference.section}`);
    await expect(section.locator(':scope > ul > li > a')).toHaveText(reference.names);
    await expect(section.locator(':scope > table')).toHaveCount(0);
    await expect(page.locator(`#${reference.entry}`)).toBeHidden();

    await section.getByRole('link', { name: reference.entryName, exact: true }).click();
    await expect(page.locator('.nav-view')).toHaveAttribute('id', reference.entry);
    await expect(page.locator(`#${reference.entry}`)).toContainText(reference.description);
    await page.goBack();
    await expect(page.locator('.nav-view')).toHaveAttribute('id', reference.section);

    await page.goto(`${rulesPage}#${reference.alias}`);
    await expect(page.locator('.nav-view')).toHaveAttribute('id', reference.entry);
    await expect(page.locator(`#${reference.entry}`)).toContainText(reference.description);

    const drawer = page.locator('#page-nav-drawer');
    await page.getByRole('button', { name: 'Open section navigation' }).click();
    await drawer.getByRole('button', { name: 'Reference' }).click();
    await drawer.getByRole('button', { name: `Show ${reference.section === 'statuses' ? 'Statuses' : 'Conditions'} sub-sections` }).click();
    await expect(drawer.locator(`a[href="#${reference.entry}"]`)).toBeVisible();
  });
}

test('filters the action reference and navigates to action and related rules', async ({ page }) => {
  await page.goto(`${rulesPage}#actions-atoz`);
  const list = page.locator('.action-list');
  const filter = page.getByLabel('Filter actions by tag');
  const visibleActions = list.locator('li:visible a');
  await expect(visibleActions).toHaveText([
    'Aimed Shot', 'Braced Shot', 'Charge', 'Concentrate', 'Conduct Repairs',
    'Coup de Grace', 'Crawl', 'Dash', 'Desperate Escape', 'Engage', 'Fight',
    'Fire All', 'Group Activation', 'Interact', 'Maintain Control',
    'Manifest Wyrd Power', 'Move', 'Reload', 'Repair', 'Retreat', 'Sabotage',
    'Shoot', 'Tend Wounds', 'Treat Ally',
  ]);
  await filter.selectOption('Move');
  await expect(visibleActions).toHaveText(['Charge', 'Crawl', 'Dash', 'Engage', 'Move', 'Retreat']);
  await filter.selectOption('Status: Engaged');
  await expect(visibleActions).toHaveText(['Fight', 'Retreat']);
  await filter.selectOption('Condition: Out of Ammo');
  await expect(visibleActions).toHaveText(['Reload']);
  await filter.selectOption('Context: Panicked Pet');
  await expect(visibleActions).toHaveText(['Crawl', 'Dash', 'Move', 'Retreat']);
  await visibleActions.getByText('Crawl', { exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-atoz-crawl');
  await expect(page.locator('#actions-atoz-crawl')).toContainText('Double');
  await page.getByRole('link', { name: 'See Panicked Pets' }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-pets');
  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-atoz-crawl');
  await page.goBack();
  await expect(visibleActions).toHaveText(['Crawl', 'Dash', 'Move', 'Retreat']);
  await filter.selectOption('');
  await expect(visibleActions).toHaveCount(24);

  await page.getByRole('button', { name: 'Open section navigation' }).click();
  const drawer = page.locator('#page-nav-drawer');
  await drawer.getByRole('button', { name: 'Reference' }).click();
  await drawer.getByRole('link', { name: 'Actions (A-Z)', exact: true }).click();
  await drawer.getByRole('link', { name: 'Shoot', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-atoz-shoot');
  await expect(drawer).toHaveAttribute('aria-hidden', 'true');
});

test('shows an accessible home link without JavaScript errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  await page.goto('/N26/gang-deployment.html');
  const home = page.getByRole('link', { name: 'Home', exact: true });
  await expect(home.locator('svg')).toBeVisible();
  await home.click();
  await expect(page).toHaveURL(/\/N26\/$/);
  expect(errors).toEqual([]);
});

test('preserves deployment diagram and description layout when changing options', async ({ page }) => {
  await page.goto('/N26/gang-deployment.html');
  const select = page.locator('#dep-select');
  const figure = page.locator('.deployment-figure');
  const description = page.locator('.deployment-description');

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await select.selectOption('SnipingRange');
    await expect(figure.locator('img')).toHaveAttribute('alt', '1 Sniping Range');
    await expect(description).toContainText('12″');
    await expect(description).toHaveCSS('text-align', 'start');
    await expect.poll(() => figure.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    const layout = await figure.evaluate(element => {
      const parent = element.parentElement.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      const image = element.querySelector('img');
      return {
        widthRatio: bounds.width / parent.width,
        leftGap: bounds.left - parent.left,
        rightGap: parent.right - bounds.right,
        imageDisplay: getComputedStyle(image).display,
      };
    });
    expect(layout.widthRatio).toBeCloseTo(0.8, 2);
    expect(layout.leftGap).toBeCloseTo(0, 1);
    expect(layout.rightGap).toBeGreaterThan(0);
    expect(layout.imageDisplay).toBe('block');

    await select.selectOption('FaceOff');
    await expect(figure.locator('img')).toHaveAttribute('alt', '2 Face Off');
    await expect(description).toContainText('9″');
    await select.selectOption('');
    await expect(figure).toHaveCount(0);
    await expect(description).toHaveCount(0);
  }
});

test('preserves icon dictionary cards and inherited SVG sizing and color', async ({ page }) => {
  await page.goto('/N26/tools/icons.html');
  const card = page.locator('.icon-card').first();
  const icon = card.locator('svg');
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS('text-align', 'center');
  await expect(card).toHaveCSS('align-items', 'center');
  await expect(card.locator('code')).toHaveText('Icons.list');
  const appearance = await icon.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      width: style.width,
      height: style.height,
      fontSize: style.fontSize,
      fill: style.fill,
      color: style.color,
    };
  });
  expect(appearance.width).toBe(appearance.fontSize);
  expect(appearance.height).toBe(appearance.fontSize);
  expect(appearance.fill).toBe(appearance.color);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('shows the complete action list without a nonfunctional filter', async ({ page }) => {
    await page.goto(rulesPage);
    await page.locator('#actions-atoz > summary').click();
    await expect(page.locator('.action-list li:visible')).toHaveCount(24);
    await expect(page.getByLabel('Filter actions by tag')).toBeHidden();
  });

  test('keeps the home link visible and usable', async ({ page }) => {
    await page.goto('/N26/gang-deployment.html');
    const home = page.getByRole('link', { name: 'Home', exact: true });
    await expect(home).toHaveText('Home');
    await home.click();
    await expect(page).toHaveURL(/\/N26\/$/);
  });
});

test('resets the drawer after selecting a rule and handles repeated selection', async ({ page }) => {
  await page.goto(rulesPage);
  const drawer = page.locator('#page-nav-drawer');
  const toggle = page.getByRole('button', { name: 'Open section navigation' });

  await toggle.click();
  await drawer.getByRole('button', { name: 'Reference' }).click();
  await drawer.getByRole('link', { name: 'Skills (Group)', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-Group');
  await expect(drawer).toHaveAttribute('aria-hidden', 'false');
  await drawer.getByRole('link', { name: 'Agility', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility');
  await drawer.getByRole('link', { name: 'Catfall', exact: true }).click();
  await expect(page).toHaveURL(/#skills-group-agility-catfall$/);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility-catfall');
  await expect(drawer).toHaveAttribute('aria-hidden', 'true');
  expect(await drawer.evaluate(element => element.contains(document.activeElement))).toBe(false);

  const historyLength = await page.evaluate(() => history.length);
  await toggle.click();
  await expect(drawer.getByRole('button', { name: 'Reference' })).toHaveAttribute('aria-expanded', 'false');
  await expect(drawer.locator('a[href="#skills-group-agility-catfall"]')).toBeHidden();
  expect(await drawer.evaluate(element => element.scrollTop)).toBe(0);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility-catfall');
  await drawer.getByRole('button', { name: 'Reference' }).click();
  const skillsExpand = drawer.getByRole('button', { name: 'Show Skills (Group) sub-sections' });
  await expect(skillsExpand).toHaveAttribute('aria-expanded', 'false');
  await skillsExpand.click();
  const agilityExpand = drawer.getByRole('button', { name: 'Show Agility sub-sections' });
  await expect(agilityExpand).toHaveAttribute('aria-expanded', 'false');
  await agilityExpand.click();
  await drawer.getByRole('link', { name: 'Catfall', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility-catfall');
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
});

test('searches navigation titles and opens a selected result', async ({ page }) => {
  await page.goto(rulesPage);
  const drawer = page.locator('#page-nav-drawer');
  const toggle = page.getByRole('button', { name: 'Open section navigation' });
  const search = drawer.getByRole('searchbox', { name: 'Search rules' });
  const results = drawer.getByRole('list', { name: 'Search results' });

  await toggle.click();
  await search.fill('  cAtFaLl  ');
  await expect(drawer.locator('#page-nav-list')).toBeHidden();
  await expect(results.locator('a')).toHaveCount(1);
  await expect(results.locator('a[href="#skills-group-agility-catfall"]')).toContainText('Reference / Skills (Group) / Agility');
  await expect(results.locator('a[href="#skills-atoz-catfall"]')).toHaveCount(0);
  await page.evaluate(() => {
    document.addEventListener('click', event => {
      document.body.dataset.modifiedSearchClickPrevented = String(event.defaultPrevented);
      event.preventDefault();
    }, { once: true });
  });
  await results.locator('a[href="#skills-group-agility-catfall"]').click({
    modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'],
  });
  await expect(page.locator('body')).toHaveAttribute('data-modified-search-click-prevented', 'false');
  await expect(drawer).toHaveAttribute('aria-hidden', 'false');
  await results.locator('a[href="#skills-group-agility-catfall"]').click();
  await expect(page).toHaveURL(/#skills-group-agility-catfall$/);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility-catfall');
  await expect(drawer).toHaveAttribute('aria-hidden', 'true');
  await expect(toggle).toBeFocused();

  const historyLength = await page.evaluate(() => history.length);
  await toggle.click();
  await search.fill('catfall');
  await results.locator('a[href="#skills-group-agility-catfall"]').click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility-catfall');
  expect(await page.evaluate(() => history.length)).toBe(historyLength);

  await toggle.click();
  await expect(search).toHaveValue('');
  await expect(drawer.getByRole('button', { name: 'Reference' })).toBeVisible();
  await search.fill('movement actions');
  await results.locator('a[href="#movement"]').click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement');
  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility-catfall');

  await toggle.click();
  await search.fill('skills');
  await expect(results.locator('a[href="#skills-AtoZ"]')).toBeVisible();
  await search.fill('shoot');
  await expect(results.locator('a[href^="#skills-atoz-"]')).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Close navigation' }).click();
  await page.goto(`${rulesPage}#skills-atoz-catfall`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-atoz-catfall');
  await toggle.click();
  await drawer.getByRole('button', { name: 'Reference' }).click();
  await drawer.getByRole('button', { name: 'Show Skills (A-Z) sub-sections' }).click();
  await expect(drawer.locator('a[href="#skills-atoz-catfall"]')).toBeVisible();
});

test('ranks word-start matches ahead of mid-word matches', async ({ page }) => {
  await page.goto(rulesPage);
  const drawer = page.locator('#page-nav-drawer');
  const search = drawer.getByRole('searchbox', { name: 'Search rules' });
  const results = drawer.getByRole('list', { name: 'Search results' });
  await page.getByRole('button', { name: 'Open section navigation' }).click();

  await search.fill('fall');
  await expect(results.locator('a')).toHaveCount(2);
  await expect(results.locator('a').first()).toHaveAttribute('href', '#falling');
  await expect(results.locator('a').last()).toHaveAttribute('href', '#skills-group-agility-catfall');

  await search.fill('actions');
  const hrefs = await results.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')));
  expect(hrefs.indexOf('#movement')).toBeGreaterThanOrEqual(0);
  expect(hrefs.indexOf('#actions')).toBeGreaterThanOrEqual(0);
  expect(hrefs.indexOf('#interactions')).toBeGreaterThan(hrefs.indexOf('#movement'));
  expect(hrefs.indexOf('#actions')).toBeLessThan(hrefs.indexOf('#interactions'));

  await search.fill('shoot');
  const shootingHrefs = await results.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')));
  expect(shootingHrefs.indexOf('#skills-group-shooting-hip-shooting')).toBeGreaterThanOrEqual(0);
  expect(shootingHrefs.indexOf('#skills-group-shooting-sharpshooter')).toBeGreaterThanOrEqual(0);
  expect(shootingHrefs.indexOf('#skills-group-shooting-hip-shooting'))
    .toBeLessThan(shootingHrefs.indexOf('#skills-group-shooting-sharpshooter'));
});

test('limits search to titles and keeps keyboard focus in the drawer', async ({ page }) => {
  await page.goto(rulesPage);
  const drawer = page.locator('#page-nav-drawer');
  const search = drawer.getByRole('searchbox', { name: 'Search rules' });
  const close = drawer.getByRole('button', { name: 'Close navigation' });
  await page.getByRole('button', { name: 'Open section navigation' }).click();
  await search.fill('movement-actions-charge');
  await expect(drawer.getByRole('status')).toHaveText('No matching rules.');
  await search.fill('Perils of the Warp');
  await expect(drawer.getByRole('status')).toHaveText('No matching rules.');
  await search.focus();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(search).toBeFocused();
  await search.fill('');
  await expect(drawer.getByRole('button', { name: 'Reference' })).toBeVisible();
  await expect(drawer.getByRole('status')).toBeHidden();
});

test('toggles expanded drawer sections when their labels are clicked', async ({ page }) => {
  await page.goto(rulesPage);
  const drawer = page.locator('#page-nav-drawer');
  await page.getByRole('button', { name: 'Open section navigation' }).click();
  await drawer.getByRole('button', { name: 'Reference' }).click();

  const conditions = drawer.getByRole('link', { name: 'Conditions', exact: true });
  const conditionsExpand = drawer.getByRole('button', { name: 'Show Conditions sub-sections' });
  const injured = drawer.locator('a[href="#conditions-injured"]');
  await conditions.click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'conditions');
  await expect(conditionsExpand).toHaveAttribute('aria-expanded', 'true');
  await expect(injured).toBeVisible();
  const historyLength = await page.evaluate(() => history.length);
  await conditions.click();
  await expect(conditionsExpand).toHaveAttribute('aria-expanded', 'false');
  await expect(injured).toBeHidden();
  await expect(drawer).toHaveAttribute('aria-hidden', 'false');
  expect(await page.evaluate(() => history.length)).toBe(historyLength);

  await conditionsExpand.click();
  await conditions.click();
  await expect(injured).toBeHidden();

  const skills = drawer.getByRole('link', { name: 'Skills (Group)', exact: true });
  await skills.click();
  const agility = drawer.getByRole('link', { name: 'Agility', exact: true });
  const agilityExpand = drawer.getByRole('button', { name: 'Show Agility sub-sections' });
  await agility.click();
  await expect(agilityExpand).toHaveAttribute('aria-expanded', 'true');
  await agility.click();
  await expect(agilityExpand).toHaveAttribute('aria-expanded', 'false');
  await agility.click();
  await skills.click();
  await expect(agility).toBeHidden();
  await skills.click();
  await expect(agilityExpand).toHaveAttribute('aria-expanded', 'false');
  await expect(drawer.getByRole('link', { name: 'Catfall', exact: true })).toBeHidden();
  await conditions.click();
  await expect(conditionsExpand).toHaveAttribute('aria-expanded', 'true');
  await expect(agility).toBeHidden();
});

test('does not intercept modified drawer-link clicks', async ({ page }) => {
  await page.goto(rulesPage);
  const drawer = page.locator('#page-nav-drawer');
  await page.getByRole('button', { name: 'Open section navigation' }).click();
  await drawer.getByRole('button', { name: 'Reference' }).click();
  await page.evaluate(() => {
    document.addEventListener('click', event => {
      document.body.dataset.modifiedClickPrevented = String(event.defaultPrevented);
      event.preventDefault();
    }, { once: true });
  });
  await drawer.getByRole('link', { name: 'Conditions', exact: true }).click({
    modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'],
  });
  await expect(page.locator('body')).toHaveAttribute('data-modified-click-prevented', 'false');
  await expect(page).toHaveURL(new RegExp(`${rulesPage}$`));
  await expect(drawer).toHaveAttribute('aria-hidden', 'false');
});

test('keeps the closed drawer out of keyboard focus and restores focus on close', async ({ page }) => {
  await page.goto(rulesPage);
  const drawer = page.locator('#page-nav-drawer');
  const toggle = page.getByRole('button', { name: 'Open section navigation' });
  const close = page.locator('#page-nav-close');

  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).not.toBeFocused();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(close).toBeFocused();
  await expect(drawer).not.toHaveAttribute('inert');
  await drawer.getByRole('button', { name: 'Reference' }).click();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(drawer).toHaveAttribute('inert', '');
  await toggle.click();
  await expect(drawer.getByRole('button', { name: 'Reference' })).toHaveAttribute('aria-expanded', 'false');
});
