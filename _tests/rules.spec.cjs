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

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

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
