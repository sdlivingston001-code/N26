const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.cjs',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:49382',
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    cwd: require('path').resolve(__dirname, '..'),
    command: 'bundle exec jekyll serve --host 127.0.0.1 --port 49382 --disable-disk-cache',
    url: 'http://127.0.0.1:49382/N26/tools/rules.html',
    reuseExistingServer: false,
    timeout: 120000,
  },
});
