import { defineConfig } from '@playwright/test';

// Prove nel browser: l'app demo (?demo) servita da dist/, che deve essere già compilata con «npm run build».
const PORTA = 8899;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://127.0.0.1:${PORTA}`,
    locale: 'it-IT',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'telefono',
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, hasTouch: true },
    },
    {
      name: 'computer',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: `php -S 127.0.0.1:${PORTA} -t dist`,
    url: `http://127.0.0.1:${PORTA}/?demo`,
    reuseExistingServer: !process.env.CI,
  },
});
