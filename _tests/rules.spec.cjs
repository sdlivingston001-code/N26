const { test, expect } = require('@playwright/test');
const { execFileSync } = require('child_process');
const path = require('path');
const legacyIds = require('./rule-ids.json');

const rulesPage = '/N26/tools/rules.html';

test('declares all reference tags and resolves registered rule destinations', async ({ page }) => {
  const files = [
    '_data/tags.yml', '_data/actions.yml', '_data/skills.yml',
    '_data/weaponTraits.yml', '_data/conditions.yml', '_data/statuses.yml',
    '_data/modelSubtypes.yml',
  ];
  const json = execFileSync('ruby', [
    '-rjson', '-ryaml', '-e',
    `data = ARGV.map { |file| YAML.load_file(file) }
     rule_ids = Dir.glob('_rules/{resolve,reference}/**/*.md').map do |file|
       file.sub(%r{\\A_rules/(resolve|reference)/}, '').sub(/\\.md\\z/, '').tr('/', '-')
     end
     rule_ids.concat((data[4] + data[5]).map { |entry| entry['id'] })
     slug = ->(value) { value.downcase.gsub(/[^a-z0-9]+/, '-').gsub(/\\A-|-\\z/, '') }
     rule_ids.concat(data[2]['skills'].map { |skill| "skills-#{slug.call(skill['name'])}" })
     rule_ids.concat(data[3]['weapon_traits'].keys.map { |name| "weapon_traits-#{slug.call(name)}" })
     data[6]['model_subtypes'].each_value do |group|
       group_id = slug.call("model-types-#{group['name']}")
       rule_ids << group_id
       rule_ids.concat(group['subtypes'].values.map { |subtype| slug.call("#{group_id}-#{subtype['name']}") })
     end
     puts JSON.generate(data: data, rule_ids: rule_ids)`,
    ...files,
  ], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' });
  const { data: [registry, actions, skills, traits], rule_ids: ruleIds } = JSON.parse(json);

  for (const [label, entries] of [
    ['actions', actions],
    ['skills', skills.skills],
    ['weapon traits', Object.values(traits.weapon_traits)],
  ]) {
    expect(entries.length, label).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(Array.isArray(entry.tags), `${label}: ${entry.name} must have a tag list`).toBe(true);
      expect(entry.tags.length, `${label}: ${entry.name} must have at least one tag`).toBeGreaterThan(0);
      for (const tag of entry.tags) {
        expect(typeof tag, `${label}: ${entry.name} has a non-string tag`).toBe('string');
        expect.soft(Object.hasOwn(registry, tag), `${label}: ${entry.name} uses undeclared tag "${tag}"`).toBe(true);
      }
    }
  }
  for (const action of actions) {
    expect(typeof action.resolution, `${action.name}: missing resolution`).toBe('string');
    expect(action.resolution.trim(), `${action.name}: resolution must not be empty`).not.toBe('');
    expect(Object.hasOwn(action, 'description'), `${action.name}: use the action fields`).toBe(false);
    for (const field of ['restrictions', 'additional_info']) {
      if (Object.hasOwn(action, field)) {
        expect(typeof action[field], `${action.name}: ${field} must be a string`).toBe('string');
        expect(action[field].trim(), `${action.name}: ${field} must not be empty`).not.toBe('');
      }
    }
  }

  await page.goto(rulesPage);
  const ids = await page.locator('.main details[id]').evaluateAll(elements => elements.map(element => element.id));
  for (const [tag, destination] of Object.entries(registry)) {
    expect(tag.length, 'Tag names must not be empty').toBeGreaterThan(0);
    expect(tag.trim(), 'Tag names must not be empty or padded').toBe(tag);
    expect(tag, 'Tag names must not contain the filter delimiter').not.toContain('|');
    if (destination !== null) {
      expect(typeof destination, `${tag}: expected a rule ID or null`).toBe('string');
      expect(ruleIds, `${tag}: rule ID "${destination}" cannot be resolved by the template`).toContain(destination);
      expect(ids, `${tag}: unknown rule ID "${destination}"`).toContain(destination);
    }
  }
  await expect(page.locator('.main li').filter({ hasText: 'Unknown rule:' })).toHaveCount(0);
  await expect(page.locator('#actions-aimed-shot a[href="#weapon_traits-heavy"]')).toHaveText('Heavy');
});

test('links a tag to the vehicle subtype group', async ({ page }) => {
  await page.goto(`${rulesPage}#actions-fire-all`);
  const link = page.locator('#actions-fire-all > ul > li > a').getByText('Vehicle Subtypes', { exact: true });
  await expect(link).toHaveAttribute('href', '#model-types-vehicle-subtypes');
  await link.click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'model-types-vehicle-subtypes');
});

test('preserves baseline rule anchors and reports broken links or duplicate IDs', async ({ page }) => {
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

  expect.soft(legacyIds.filter(id => !result.ids.includes(id))).toEqual([]);
  expect.soft(result.ids.filter(id => !legacyIds.includes(id)), 'Run npm run update-rule-ids for new anchors').toEqual([]);
  expect.soft(result.missingNavIds).toBe(0);
  expect.soft(result.duplicateNavIds).toEqual([]);
  expect.soft(result.duplicates).toEqual([]);
  expect(result.missingLinks).toEqual([]);
});

test('opens direct and cross-linked rules and supports browser history', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error));

  await page.goto(`${rulesPage}#model-types`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'model-types');
  await page.locator('#model-types').getByRole('link', { name: 'Juggernaut' }).click();
  await expect(page).toHaveURL(/#skills-juggernaut$/);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-juggernaut');

  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'model-types');
  await page.goForward();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-juggernaut');
  await page.reload();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-juggernaut');

  await page.goto(`${rulesPage}#movement-falling`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement-falling');
  await expect(page.locator('#movement-falling')).toBeVisible();

  await page.goto(`${rulesPage}#falling`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement-falling');
  expect(errors).toEqual([]);
});

test('shows linked breadcrumbs for the selected rule and updates them with history', async ({ page }) => {
  await page.goto(rulesPage);
  const breadcrumbs = page.getByRole('navigation', { name: 'Breadcrumb', includeHidden: true });
  await expect(breadcrumbs).toBeHidden();

  await page.goto(`${rulesPage}#skills-group-agility-catfall`);
  await expect(breadcrumbs.locator('li')).toHaveText(['Reference', 'Skills (Group)', 'Agility', 'Catfall']);
  await expect(breadcrumbs.locator('[aria-current="page"]')).toHaveText('Catfall');
  await expect(breadcrumbs.getByRole('heading', { name: 'Catfall', level: 1 })).toBeVisible();
  await expect(page.locator('.nav-view > summary')).toBeHidden();
  await expect(breadcrumbs.getByRole('link', { name: 'Skills (Group)' })).toHaveAttribute('href', '#skills-Group');
  await expect(breadcrumbs.getByRole('link', { name: 'Agility' })).toHaveAttribute('href', '#skills-group-agility');
  await breadcrumbs.getByRole('link', { name: 'Agility' }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility');
  await expect(breadcrumbs.locator('li')).toHaveText(['Reference', 'Skills (Group)', 'Agility']);
  await page.goBack();
  await expect(breadcrumbs.locator('li')).toHaveText(['Reference', 'Skills (Group)', 'Agility', 'Catfall']);
  await page.goForward();
  await expect(breadcrumbs.locator('li')).toHaveText(['Reference', 'Skills (Group)', 'Agility']);

  await page.goto(`${rulesPage}#movement-falling`);
  await expect(breadcrumbs.locator('li')).toHaveText(['Resolve', 'Movement', 'Falling']);
  await expect(breadcrumbs.getByRole('heading', { name: 'Falling', level: 1 })).toBeVisible();
  await expect(page.locator('.nav-view > summary')).toBeHidden();
  await expect(page.locator('#movement-falling')).toBeVisible();
  await breadcrumbs.getByRole('link', { name: 'Resolve' }).click();
  await expect(page.locator('[data-nav-holding]')).toBeVisible();
  await expect(breadcrumbs).toBeHidden();
  await page.goBack();
  await expect(breadcrumbs.locator('li')).toHaveText(['Resolve', 'Movement', 'Falling']);
  await page.goto(`${rulesPage}#not-a-rule`);
  await expect(breadcrumbs).toBeHidden();
});

test('opens Falling as a Movement drill-down and retains its previous link', async ({ page }) => {
  await page.goto(`${rulesPage}#movement`);
  const movement = page.locator('#movement');
  await expect(movement.getByRole('link', { name: 'Falling', exact: true })).toHaveAttribute('href', '#movement-falling');
  await expect(page.locator('#movement-falling')).toBeHidden();
  await movement.getByRole('link', { name: 'Falling', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement-falling');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('li')).toHaveText(['Resolve', 'Movement', 'Falling']);
  await expect(page.locator('#movement-falling table')).toBeVisible();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Movement', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement');
  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement-falling');
  await page.goto(`${rulesPage}#falling`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement-falling');
  await page.getByRole('button', { name: 'Open section navigation' }).click();
  const drawer = page.locator('#page-nav-drawer');
  await drawer.getByRole('button', { name: 'Resolve' }).click();
  await drawer.getByRole('button', { name: 'Show Movement sub-sections' }).click();
  await expect(drawer.getByRole('link', { name: 'Falling', exact: true })).toBeVisible();
});

test('opens Ranged Attack from action rules and its previous link', async ({ page }) => {
  await page.goto(`${rulesPage}#action-hierarchy-active`);
  const link = page.locator('#action-hierarchy-active').getByRole('link', { name: 'Ranged Attack', exact: true });
  await expect(link).toHaveAttribute('href', '#ranged-attack');
  await link.click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'ranged-attack');
  await expect(page.getByRole('heading', { name: 'Ranged Attack', level: 1 })).toBeVisible();
  await page.goto(`${rulesPage}#actions-shoot`);
  const related = page.locator('#actions-shoot').getByRole('link', { name: 'Ranged Attack', exact: true });
  await expect(related).toHaveAttribute('href', '#ranged-attack');
  await related.click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'ranged-attack');
  await page.goto(`${rulesPage}#shooting`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'ranged-attack');
});

for (const example of [
  { section: 'skills-group-agility-catfall', group: 'Reference' },
  { section: 'action-hierarchy-engaged', group: 'Resolve' },
]) {
  test(`${example.group} breadcrumb starts a fresh drill-down`, async ({ page }) => {
    await page.goto(`${rulesPage}#${example.section}`);
    const breadcrumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
    const group = breadcrumbs.getByRole('link', { name: example.group, exact: true });
    const lastAncestor = breadcrumbs.locator('li:not([aria-current])').last();
    const heading = breadcrumbs.getByRole('heading', { level: 1 });
    const ancestorBounds = await lastAncestor.boundingBox();
    const headingBounds = await heading.boundingBox();
    expect(headingBounds.y).toBeGreaterThanOrEqual(ancestorBounds.y + ancestorBounds.height);
    await group.click();
    await expect(page.locator('[data-nav-holding]')).toBeVisible();
    await expect(page.locator('.nav-view')).toHaveCount(0);
    await expect(breadcrumbs).toBeHidden();
    await page.getByRole('button', { name: 'Open section navigation' }).click();
    const drawer = page.locator('#page-nav-drawer');
    await expect(drawer.getByRole('button', { name: example.group })).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'Close navigation' }).click();
    await page.goBack();
    await expect(page.locator('.nav-view')).toHaveAttribute('id', example.section);
  });
}

for (const example of [
  { root: 'skills-Group', parent: 'skills-group-agility', entry: 'skills-group-agility-catfall', name: 'Catfall', crumbs: ['Skills (Group)', 'Agility', 'Catfall'], text: 'Falling or jumping' },
  { root: 'model-types', parent: 'model-types-fighter-subtypes', entry: 'model-types-fighter-subtypes-beast', name: 'Beast', crumbs: ['Model types and sub-types', 'Fighter Subtypes', 'Beast'], text: 'may not perform' },
  { root: 'model-types', parent: 'model-types-vehicle-subtypes', entry: 'model-types-vehicle-subtypes-walker', name: 'Walker', crumbs: ['Model types and sub-types', 'Vehicle Subtypes', 'Walker'], text: 'highly manoeuvrable' },
  { parent: 'action-hierarchy', entry: 'action-hierarchy-engaged', name: 'Engaged', crumbs: ['Action Hierarchy', 'Engaged'], text: 'actions are limited to' },
]) {
  test(`${example.parent} presents its children as links with breadcrumb navigation`, async ({ page }) => {
    await page.goto(`${rulesPage}#${example.root || example.parent}`);
    if (example.root) {
      await page.locator('.nav-view').getByRole('link', { name: example.crumbs.at(-2), exact: true }).click();
      await expect(page.locator('.nav-view')).toHaveAttribute('id', example.parent);
    }
    const parent = page.locator('.nav-view');
    const children = parent.locator(':scope > details[data-nav-child]');
    const links = parent.locator(':scope > ul > li > a');
    const childIds = await children.evaluateAll(elements => elements.map(element => `#${element.id}`));
    expect(childIds.length).toBeGreaterThan(0);
    expect(await links.evaluateAll(elements => elements.map(element => element.getAttribute('href')))).toEqual(childIds);
    await expect(children.locator(':scope > summary:visible')).toHaveCount(0);

    await links.getByText(example.name, { exact: true }).click();
    await expect(page.locator('.nav-view')).toHaveAttribute('id', example.entry);
    await expect(page.locator('.nav-view')).toContainText(example.text);
    const breadcrumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(breadcrumbs.locator('li')).toHaveText([example.parent === 'action-hierarchy' ? 'Resolve' : 'Reference', ...example.crumbs]);
    await breadcrumbs.getByRole('link', { name: example.crumbs.at(-2), exact: true }).click();
    await expect(page.locator('.nav-view')).toHaveAttribute('id', example.parent);
    await page.goBack();
    await expect(page.locator('.nav-view')).toHaveAttribute('id', example.entry);
  });
}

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

  test('wraps a long breadcrumb heading on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 600 });
    await page.goto(`${rulesPage}#conditions-injured`);
    const breadcrumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
    const heading = breadcrumbs.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText('Injured (Fighters) / Damaged (Vehicles)');
    const sizes = await breadcrumbs.evaluate(element => ({
      heading: parseFloat(getComputedStyle(element.querySelector('h1')).fontSize),
      link: parseFloat(getComputedStyle(element.querySelector('a')).fontSize),
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }));
    expect(sizes.heading).toBeGreaterThan(sizes.link);
    expect(sizes.documentWidth).toBeLessThanOrEqual(sizes.viewportWidth);
  });
});

for (const reference of [
  {
    section: 'statuses',
    names: ['Out of Action', 'Seriously Injured', 'Seriously Damaged', 'Engaged', 'Suppressed', 'Active'],
    entry: 'statuses-seriously-injured',
    entryName: 'Seriously Injured',
    separateEntry: 'statuses-seriously-damaged',
    description: 'Limited range of actions; must make a Recovery test after activating.',
  },
  {
    section: 'conditions',
    names: ['Blind', 'Concussed', 'Fearsome', 'Frenzy', 'Hatred (X)', 'Injured (Fighters) / Damaged (Vehicles)', 'Insanity', 'Intoxicated', 'Out of Ammo', 'Panicked', 'Rad-poisoned', 'Terrifying', 'Webbed'],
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

    if (reference.alias) {
      await page.goto(`${rulesPage}#${reference.alias}`);
      await expect(page.locator('.nav-view')).toHaveAttribute('id', reference.entry);
      await expect(page.locator(`#${reference.entry}`)).toContainText(reference.description);
    } else {
      await page.goto(`${rulesPage}#${reference.separateEntry}`);
      await expect(page.locator('.nav-view')).toHaveAttribute('id', reference.separateEntry);
      await expect(page.locator(`#${reference.separateEntry}`)).toContainText('Applies to Vehicles');
    }

    const drawer = page.locator('#page-nav-drawer');
    await page.getByRole('button', { name: 'Open section navigation' }).click();
    await drawer.getByRole('button', { name: 'Reference' }).click();
    await drawer.getByRole('button', { name: `Show ${reference.section === 'statuses' ? 'Statuses' : 'Conditions'} sub-sections` }).click();
    await expect(drawer.locator(`a[href="#${reference.entry}"]`)).toBeVisible();
    if (reference.section === 'conditions') {
      await expect(drawer.locator('a[href^="#conditions-"]')).toHaveText(reference.names);
    }
  });
}

test('lists weapon traits as links and keeps their navigation and URLs', async ({ page }) => {
  await page.goto(`${rulesPage}#weapon-traits`);
  const section = page.locator('#weapon-traits');
  const links = section.locator(':scope > ul > li > a');
  const entries = section.locator(':scope > details[data-nav-child]');
  const ids = await entries.evaluateAll(elements => elements.map(element => `#${element.id}`));
  expect(ids.length).toBeGreaterThan(0);
  expect(await links.evaluateAll(elements => elements.map(element => element.getAttribute('href')))).toEqual(ids);
  await expect(entries.locator(':scope > summary:visible')).toHaveCount(0);
  await section.getByRole('link', { name: 'Blaze', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'weapon_traits-blaze');
  await expect(page.locator('.nav-view')).toContainText('additional hit');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('li')).toHaveText(['Reference', 'Weapon Traits (A-Z)', 'Blaze']);
  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'weapon-traits');
  await page.goForward();
  await page.reload();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'weapon_traits-blaze');
  await page.getByRole('button', { name: 'Open section navigation' }).click();
  const drawer = page.locator('#page-nav-drawer');
  await drawer.getByRole('searchbox', { name: 'Search rules' }).fill('Blaze');
  await expect(drawer.getByRole('list', { name: 'Search results' }).locator('a[href="#weapon_traits-blaze"]')).toBeVisible();
});

test('shows skill groups in the alphabetical list and opens a skill', async ({ page }) => {
  await page.goto(`${rulesPage}#skills-AtoZ`);
  const list = page.locator('#skills-AtoZ > ul');
  await expect(list.locator('li').filter({ has: page.getByRole('link', { name: 'Catfall', exact: true }) })).toHaveText('Catfall (Agility)');
  await expect(list.locator('li').filter({ has: page.getByRole('link', { name: 'Fast Shot', exact: true }) })).toHaveText('Fast Shot (Shooting)');
  await list.getByRole('link', { name: 'Catfall', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-catfall');
});

test('filters skills and traits independently and retains their navigation', async ({ page }) => {
  await page.goto(`${rulesPage}#skills-AtoZ`);
  const skills = page.locator('#skills-AtoZ > ul');
  const skillFilter = page.getByLabel('Filter skills by tag');
  await skillFilter.selectOption('Falling');
  await expect(skills.locator('li:visible > a')).toHaveText(['Catfall']);
  await skills.getByRole('link', { name: 'Catfall' }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-catfall');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('li')).toHaveText(['Reference', 'Skills (A-Z)', 'Catfall']);
  await page.goBack();
  await expect(skills.locator('li:visible > a')).toHaveText(['Catfall']);

  await page.evaluate(() => { location.hash = '#weapon-traits'; });
  const traits = page.locator('#weapon-traits > ul');
  const traitFilter = page.getByLabel('Filter weapon traits by tag');
  await traitFilter.selectOption('Webbed');
  await expect(traits.locator('li:visible > a')).toHaveText(['Web']);
  await traits.getByRole('link', { name: 'Web', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'weapon_traits-web');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('li')).toHaveText(['Reference', 'Weapon Traits (A-Z)', 'Web']);
  await page.goBack();
  await traitFilter.selectOption('');
  await expect(traits.locator('li:visible > a')).toHaveCount(await traits.locator('li').count());
  await page.evaluate(() => { location.hash = '#skills-AtoZ'; });
  await expect(skillFilter).toHaveValue('Falling');
  await expect(skills.locator('li:visible > a')).toHaveText(['Catfall']);
  await skillFilter.selectOption('');
  await expect(skills.locator('li:visible > a')).toHaveCount(await skills.locator('li').count());
});

test('offers and applies every skill and trait tag', async ({ page }) => {
  for (const [section, label] of [['skills-AtoZ', 'skills'], ['weapon-traits', 'weapon traits']]) {
    await page.goto(`${rulesPage}#${section}`);
    const list = page.locator(`#${section} > ul`);
    const filter = page.getByLabel(`Filter ${label} by tag`);
    const entries = await list.locator('li').evaluateAll(items => items.map(item => ({
      name: item.querySelector('a').textContent.trim(),
      tags: item.dataset.tags.split('|').filter(Boolean),
    })));
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(entry.tags.length, entry.name).toBeGreaterThan(0);
    const tags = [...new Set(entries.flatMap(entry => entry.tags))];
    const options = await filter.locator('option').evaluateAll(items => items.map(item => item.value).filter(Boolean));
    expect([...options].sort()).toEqual([...tags].sort());
    for (const tag of tags) {
      await filter.selectOption(tag);
      await expect(list.locator('li:visible > a')).toHaveText(entries.filter(entry => entry.tags.includes(tag)).map(entry => entry.name));
    }
  }
});

test('uses shared tag mappings for both skill views and weapon traits', async ({ page }) => {
  await page.goto(`${rulesPage}#skills-catfall`);
  const azLinks = page.locator('#skills-catfall > ul > li > a');
  await expect(azLinks).toHaveText(['Falling']);
  await expect(azLinks.first()).toHaveAttribute('href', '#movement-falling');
  await azLinks.first().click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement-falling');

  await page.goto(`${rulesPage}#skills-group-agility-catfall`);
  await expect(page.locator('#skills-group-agility-catfall > ul > li > a')).toHaveText(['Falling']);
  await page.goto(`${rulesPage}#weapon_traits-web`);
  await expect(page.locator('#weapon_traits-web > ul > li > a')).toHaveText(['Webbed', 'Resolve Hits']);
  await expect(page.locator('#weapon_traits-web > ul > li > a').first()).toHaveAttribute('href', '#conditions-webbed');
  await page.goto(`${rulesPage}#weapon_traits-breaching`);
  await expect(page.locator('#weapon_traits-breaching > ul > li > a')).toHaveText(['Resolve Hits']);
  await page.goto(`${rulesPage}#skills-connected`);
  await expect(page.locator('#skills-connected > ul')).toHaveCount(0);
  await expect(page.locator('#skills-AtoZ li, #skills-Group li, #weapon-traits li').filter({ hasText: 'Unknown rule:' })).toHaveCount(0);
});

test('exposes every trait tag alongside unchanged trait names and descriptions in JSON', async ({ page, request }) => {
  const response = await request.get('/N26/data/weaponTraits.json');
  expect(response.ok()).toBeTruthy();
  const { weapon_traits: traits } = await response.json();
  await page.goto(`${rulesPage}#weapon-traits`);
  const rendered = await page.locator('#weapon-traits > ul > li').evaluateAll(items => items.map(item => ({
    name: item.querySelector('a').textContent.trim(),
    tags: item.dataset.tags.split('|'),
  })));
  const expected = Object.values(traits).map(trait => ({ name: trait.name, tags: trait.tags }));
  expect(rendered).toEqual(expected);
  for (const trait of Object.values(traits)) {
    expect(trait.tags.length, trait.name).toBeGreaterThan(0);
    expect(trait.description, trait.name).toContain('<p>');
  }
});

test('groups every action under each of its tags with separate drill-downs', async ({ page }) => {
  await page.goto(`${rulesPage}#actions-group`);
  const grouped = page.locator('#actions-group');
  const actual = await page.evaluate(() => {
    const actions = [...document.querySelectorAll('#actions-atoz > .action-list > li')].map(item => ({
      name: item.querySelector('a').textContent.trim(),
      tags: item.dataset.tags.split('|'),
    }));
    return [...document.querySelectorAll('#actions-group > ul > li > a')].map(link => {
      const name = link.textContent.trim();
      const group = document.getElementById(link.getAttribute('href').slice(1));
      return {
        name,
        actual: [...group.querySelectorAll(':scope > ul > li > a')].map(item => item.textContent.trim()),
        expected: actions.filter(action => action.tags.includes(name)).map(action => action.name),
      };
    });
  });
  expect(actual.map(group => group.name)).toEqual([
    'Active', 'Bulging biceps', 'Close combat', 'Engaged', 'Heavy', 'Interactions',
    'Move', 'Move into contact', 'Out of Ammo', 'Panicked Pet', 'Ranged attack',
    'Seriously Damaged', 'Seriously Injured', 'Vehicle', 'Wyrd',
  ]);
  for (const group of actual) expect(group.actual, group.name).toEqual(group.expected);

  await grouped.getByRole('link', { name: 'Move', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-group-move');
  await expect(page.locator('#actions-group-move > ul > li').first()).toHaveText('Braced Shot (Double)');
  await page.locator('#actions-group-move').getByRole('link', { name: 'Charge', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-group-move-charge');
  await expect(page.getByRole('heading', { name: 'Charge (Double)', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('li')).toHaveText(['Reference', 'Actions (Group)', 'Move', 'Charge (Double)']);
  await expect(page.locator('#actions-group-move-charge > ul > li > a')).toHaveText(['Movement', 'Close Combat', 'Moving into contact', 'Vehicle Subtypes', 'Active']);
  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-group-move');
  await page.goto(`${rulesPage}#actions-group-close-combat-charge`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-group-close-combat-charge');
  await expect(page.locator('.nav-view')).toContainText('Move up to Movement + D6');

  await page.getByRole('button', { name: 'Open section navigation' }).click();
  const drawer = page.locator('#page-nav-drawer');
  await drawer.getByRole('button', { name: 'Reference' }).click();
  await drawer.getByRole('button', { name: 'Show Actions (Group) sub-sections' }).click();
  await drawer.getByRole('button', { name: 'Show Move sub-sections' }).click();
  await expect(drawer.locator('a[href="#actions-group-move-charge"]')).toHaveText('Charge (Double)');
  await drawer.getByRole('searchbox', { name: 'Search rules' }).fill('Charge');
  const results = drawer.getByRole('list', { name: 'Search results' });
  await expect(results.locator('a[href="#actions-charge"]')).toBeVisible();
  await expect(results.locator('a[href^="#actions-group-"]')).toHaveCount(0);
});

test('labels action resolution, restrictions, and additional information separately', async ({ page }) => {
  await page.goto(`${rulesPage}#actions-braced-shot`);
  const paragraphs = page.locator('#actions-braced-shot > p');
  await expect(paragraphs).toHaveText([
    'Resolution: Make a Ranged Attack.',
    'Restrictions: Can only be used with a Heavy weapon.',
    'Additional information: The Bulging Biceps skill allows the fighter to move up to Initiative inches before or after shooting.',
  ]);
  await expect(paragraphs.nth(2).getByRole('link', { name: 'Bulging Biceps' })).toHaveAttribute('href', '#skills-bulging-biceps');

  await page.goto(`${rulesPage}#actions-move`);
  await expect(page.locator('#actions-move > p')).toContainText('Resolution: Move up to Movement');
});

test('filters the action reference and navigates to action and related rules', async ({ page }) => {
  await page.goto(`${rulesPage}#actions-atoz`);
  const list = page.locator('.action-list');
  const filter = page.getByLabel('Filter actions by tag');
  const visibleActions = list.locator('li:visible a');
  await expect(list.locator('li').filter({ has: page.getByRole('link', { name: 'Aimed Shot', exact: true }) })).toHaveText('Aimed Shot (Double)');
  await expect(list.locator('li').filter({ has: page.getByRole('link', { name: 'Concentrate', exact: true }) })).toHaveText('Concentrate (Single)');
  await expect(visibleActions).toHaveText([
    'Aimed Shot', 'Braced Shot', 'Charge', 'Concentrate', 'Conduct Repairs',
    'Coup de Grace', 'Crawl', 'Dash', 'Desperate Escape', 'Engage', 'Fight',
    'Fire All', 'Group Activation', 'Interact', 'Maintain Control',
    'Manifest Wyrd Power', 'Move', 'Reload', 'Repair', 'Retreat', 'Sabotage',
    'Shoot', 'Tend Wounds', 'Treat Ally',
  ]);
  await filter.selectOption('Move');
  await expect(visibleActions).toHaveText(['Braced Shot', 'Charge', 'Crawl', 'Dash', 'Engage', 'Move', 'Retreat']);
  await filter.selectOption('Close combat');
  await expect(visibleActions).toHaveText(['Charge', 'Coup de Grace', 'Engage', 'Fight']);
  await filter.selectOption('Ranged attack');
  await expect(visibleActions).toHaveText(['Aimed Shot', 'Braced Shot', 'Fire All', 'Shoot']);
  await filter.selectOption('Vehicle');
  await expect(visibleActions).toHaveText(['Charge', 'Fire All']);
  await filter.selectOption('Heavy');
  await expect(visibleActions).toHaveText(['Braced Shot']);
  await filter.selectOption('Engaged');
  await expect(visibleActions).toHaveText(['Fight', 'Retreat']);
  await filter.selectOption('Out of Ammo');
  await expect(visibleActions).toHaveText(['Reload']);
  await filter.selectOption('Interactions');
  await expect(visibleActions).toHaveText(['Coup de Grace', 'Group Activation', 'Interact', 'Repair', 'Sabotage', 'Tend Wounds', 'Treat Ally']);
  await filter.selectOption('Panicked Pet');
  await expect(visibleActions).toHaveText(['Crawl', 'Dash', 'Move', 'Retreat']);
  await visibleActions.getByText('Crawl', { exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-crawl');
  await expect(page.getByRole('heading', { name: 'Crawl (Double)', level: 1 })).toBeVisible();
  await expect(page.locator('#actions-crawl')).not.toContainText(/Type:|Tags:|Related rules:/);
  await expect(page.locator('#actions-crawl > ul > li > a')).toHaveText(['Movement', 'Seriously Injured', 'Panicked Pets']);
  await page.getByRole('link', { name: 'Panicked Pets' }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'action-hierarchy-panicked-pets');
  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-crawl');
  await page.goBack();
  await expect(visibleActions).toHaveText(['Crawl', 'Dash', 'Move', 'Retreat']);
  await filter.selectOption('');
  await expect(visibleActions).toHaveCount(24);

  await page.getByRole('button', { name: 'Open section navigation' }).click();
  const drawer = page.locator('#page-nav-drawer');
  await drawer.getByRole('button', { name: 'Reference' }).click();
  await drawer.getByRole('link', { name: 'Actions (A-Z)', exact: true }).click();
  await expect(drawer.getByRole('link', { name: 'Aimed Shot (Double)', exact: true })).toBeVisible();
  await drawer.getByRole('link', { name: 'Shoot (Single, Not heavy)', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'actions-shoot');
  await expect(drawer).toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('li')).toHaveText(['Reference', 'Actions (A-Z)', 'Shoot (Single, Not heavy)']);
  await page.getByRole('button', { name: 'Open section navigation' }).click();
  await drawer.getByRole('searchbox', { name: 'Search rules' }).fill('aimed shot');
  await expect(drawer.getByRole('list', { name: 'Search results' }).locator('a[href="#actions-aimed-shot"]')).toContainText('Aimed Shot (Double)');
});

test('links shared tag rules without duplicates', async ({ page }) => {
  await page.goto(`${rulesPage}#actions-charge`);
  const action = page.locator('#actions-charge');
  const links = action.locator(':scope > ul > li > a');
  await expect(links).toHaveText(['Movement', 'Close Combat', 'Moving into contact', 'Vehicle Subtypes', 'Active']);
  expect(await links.evaluateAll(elements => elements.map(element => element.getAttribute('href')))).toEqual(['#movement', '#close-combat', '#movement-moving-into-contact', '#model-types-vehicle-subtypes', '#statuses-active']);
  await links.getByText('Close Combat', { exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'close-combat');
  await page.goBack();
  await action.getByRole('link', { name: 'Movement', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement');

  await page.goto(`${rulesPage}#actions-interact`);
  await expect(page.locator('#actions-interact > ul > li > a')).toHaveText(['Interactions']);
  await expect(page.locator('#actions-atoz li').filter({ hasText: 'Unknown rule:' })).toHaveCount(0);
  await page.goto(`${rulesPage}#actions-maintain-control`);
  await expect(page.getByRole('heading', { name: 'Maintain Control (Free or Single)', level: 1 })).toBeVisible();
  const expectedLinks = {
    'actions-aimed-shot': {
      titles: ['Ranged Attack', 'Active'],
      hrefs: ['#ranged-attack', '#statuses-active'],
    },
    'actions-braced-shot': {
      titles: ['Movement', 'Ranged Attack', 'Heavy', 'Bulging Biceps', 'Active'],
      hrefs: ['#movement', '#ranged-attack', '#weapon_traits-heavy', '#skills-bulging-biceps', '#statuses-active'],
    },
    'actions-fire-all': {
      titles: ['Ranged Attack', 'Vehicle Subtypes', 'Active'],
      hrefs: ['#ranged-attack', '#model-types-vehicle-subtypes', '#statuses-active'],
    },
  };
  for (const id of ['actions-aimed-shot', 'actions-braced-shot', 'actions-fire-all']) {
    await page.goto(`${rulesPage}#${id}`);
    const rangedLink = page.locator(`#${id} > ul > li > a`);
    await expect(rangedLink).toHaveText(expectedLinks[id].titles);
    expect(await rangedLink.evaluateAll(elements => elements.map(element => element.getAttribute('href')))).toEqual(expectedLinks[id].hrefs);
  }
  await page.goto(`${rulesPage}#actions-reload`);
  const reloadLinks = page.locator('#actions-reload > ul > li > a');
  await expect(reloadLinks).toHaveText(['Out of Ammo', 'Active']);
  await reloadLinks.getByText('Out of Ammo', { exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'conditions-out-of-ammo');
  await page.goto(`${rulesPage}#actions-coup-de-grace`);
  await expect(page.locator('#actions-coup-de-grace > ul > li > a')).toHaveText(['Close Combat', 'Interactions', 'Active']);
  await page.goto(`${rulesPage}#actions-retreat`);
  await expect(page.locator('#actions-retreat > ul > li > a')).toHaveText(['Movement', 'Engaged', 'Panicked Pets']);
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
    await expect(page.locator('#actions-charge > summary')).toHaveText('Charge (Double)');
    await page.locator('#actions-charge > summary').click();
    await expect(page.locator('#actions-charge > ul > li > a')).toHaveText(['Movement', 'Close Combat', 'Moving into contact', 'Vehicle Subtypes', 'Active']);
  });

  test('shows unfiltered skills and traits and their related links', async ({ page }) => {
    await page.goto(rulesPage);
    await page.locator('#skills-AtoZ > summary').click();
    const skills = page.locator('#skills-AtoZ > ul > li');
    expect(await skills.count()).toBeGreaterThan(0);
    await expect(skills.locator(':scope:visible')).toHaveCount(await skills.count());
    await expect(page.getByLabel('Filter skills by tag')).toBeHidden();
    await page.locator('#skills-catfall > summary').click();
    await expect(page.locator('#skills-catfall > ul > li > a')).toHaveText(['Falling']);

    await page.locator('#weapon-traits > summary').click();
    const traits = page.locator('#weapon-traits > ul > li');
    expect(await traits.count()).toBeGreaterThan(0);
    await expect(traits.locator(':scope:visible')).toHaveCount(await traits.count());
    await expect(page.getByLabel('Filter weapon traits by tag')).toBeHidden();
    await page.locator('#weapon_traits-web > summary').click();
    await expect(page.locator('#weapon_traits-web > ul > li > a')).toHaveText(['Webbed', 'Resolve Hits']);
  });

  test('keeps linked entries readable without JavaScript', async ({ page }) => {
    await page.goto(rulesPage);
    await page.locator('#skills-Group > summary').click();
    await page.locator('#skills-group-agility > summary').click();
    await page.locator('#skills-group-agility-catfall > summary').click();
    await expect(page.locator('#skills-group-agility-catfall')).toContainText('Falling or jumping');
    await page.locator('#model-types > summary').click();
    await page.locator('#model-types-vehicle-subtypes > summary').click();
    await page.locator('#model-types-vehicle-subtypes-walker > summary').click();
    await expect(page.locator('#model-types-vehicle-subtypes-walker')).toContainText('highly manoeuvrable');
    await page.locator('#action-hierarchy > summary').click();
    await page.locator('#action-hierarchy-engaged > summary').click();
    await expect(page.locator('#action-hierarchy-engaged')).toContainText('actions are limited to');
    await page.locator('#weapon-traits > summary').click();
    await page.locator('#weapon_traits-blaze > summary').click();
    await expect(page.locator('#weapon_traits-blaze')).toContainText('additional hit');
    await page.locator('#actions-group > summary').click();
    await page.locator('#actions-group-move > summary').click();
    await page.locator('#actions-group-move-charge > summary').click();
    await expect(page.locator('#actions-group-move-charge')).toContainText('Move up to Movement + D6');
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
  await expect(results.locator('a[href="#skills-catfall"]')).toHaveCount(0);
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
  await search.fill('movement');
  await results.locator('a[href="#movement"]').click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'movement');
  await page.goBack();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-group-agility-catfall');

  await toggle.click();
  await search.fill('skills');
  await expect(results.locator('a[href="#skills-AtoZ"]')).toBeVisible();
  await search.fill('shoot');
  const azSkillIds = await page.locator('#skills-AtoZ details[data-nav-child]').evaluateAll(elements => elements.map(element => `#${element.id}`));
  const resultHrefs = await results.locator('a').evaluateAll(elements => elements.map(element => element.getAttribute('href')));
  expect(resultHrefs.filter(href => azSkillIds.includes(href))).toEqual([]);
  await drawer.getByRole('button', { name: 'Close navigation' }).click();
  await page.goto(`${rulesPage}#skills-catfall`);
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-catfall');
  await toggle.click();
  await drawer.getByRole('button', { name: 'Reference' }).click();
  await drawer.getByRole('button', { name: 'Show Skills (A-Z) sub-sections' }).click();
  await expect(drawer.locator('a[href="#skills-catfall"]')).toHaveText('Catfall (Agility)');
  await drawer.getByRole('link', { name: 'Catfall (Agility)', exact: true }).click();
  await expect(page.locator('.nav-view')).toHaveAttribute('id', 'skills-catfall');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('li')).toHaveText(['Reference', 'Skills (A-Z)', 'Catfall']);
});

test('ranks word-start matches ahead of mid-word matches', async ({ page }) => {
  await page.goto(rulesPage);
  const drawer = page.locator('#page-nav-drawer');
  const search = drawer.getByRole('searchbox', { name: 'Search rules' });
  const results = drawer.getByRole('list', { name: 'Search results' });
  await page.getByRole('button', { name: 'Open section navigation' }).click();

  await search.fill('fall');
  await expect(results.locator('a')).toHaveCount(2);
  await expect(results.locator('a').first()).toHaveAttribute('href', '#movement-falling');
  await expect(results.locator('a').last()).toHaveAttribute('href', '#skills-group-agility-catfall');

  await search.fill('action');
  const hrefs = await results.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')));
  expect(hrefs.indexOf('#action-hierarchy')).toBeGreaterThanOrEqual(0);
  expect(hrefs.indexOf('#actions-atoz')).toBeGreaterThanOrEqual(0);
  expect(hrefs.indexOf('#interactions')).toBeGreaterThan(hrefs.indexOf('#actions-atoz'));
  expect(hrefs.indexOf('#action-hierarchy')).toBeLessThan(hrefs.indexOf('#interactions'));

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
