const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

async function updateRuleIds() {
  const baselinePath = path.join(__dirname, 'rule-ids.json');
  const previous = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const html = fs.readFileSync(path.join(__dirname, '..', '_site', 'tools', 'rules.html'), 'utf8');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.setContent(html);
    const current = await page.locator('.main > details[id], .main > details [id]')
      .evaluateAll(elements => elements.map(element => element.id));
    const ids = [...new Set([...previous, ...current])].sort();
    fs.writeFileSync(baselinePath, `${JSON.stringify(ids, null, 2)}\n`);
    console.log(`Recorded ${ids.length} rule IDs.`);
  } finally {
    await browser.close();
  }
}

updateRuleIds().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
