// Gesti del telefono sulla demo. I tocchi passano dal protocollo di Chromium: sono quelli veri, non eventi finti.
import { expect, test, type Page } from '@playwright/test';

test.skip(({ hasTouch }) => !hasTouch, 'solo telefono');

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const cdp = await page.context().newCDPSession(page);
  const point = (k: number) => [{ x: from[0] + (to[0] - from[0]) * k, y: from[1] + (to[1] - from[1]) * k }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(i / 8) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
const middle = async (page: Page, selector: string): Promise<[number, number]> => {
  const box = (await page.locator(selector).first().boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};

test('trascinando una riga verso destra si salva, senza aprirla', async ({ page }) => {
  await page.goto('/?demo#/annunci');
  // una riga che non ha già uno stato
  const row = page.locator('.lrow:has([data-swipe-action="save"]:enabled)').first();
  await row.scrollIntoViewIfNeeded();
  const title = (await row.locator('.lrow-title').textContent())!.trim();
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  await drag(page, [60, y], [240, y]);
  await expect(page.locator('.toast')).toContainText(`Salvato: ${title}`);
  await expect(page).toHaveURL(/#\/annunci/);
});

test('un trascinamento corto non fa niente', async ({ page }) => {
  await page.goto('/?demo#/annunci');
  const row = page.locator('.lrow').first();
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  await drag(page, [200, y], [160, y]);
  await expect(page.locator('.toast')).toHaveCount(0);
  await expect(row).not.toHaveAttribute('data-swipe', /.*/);
});

test('il foglio Comandi si chiude tirandolo giù', async ({ page }) => {
  await page.goto('/?demo#/oggi');
  await page.getByRole('button', { name: 'Comandi', exact: true }).click();
  await expect(page.locator('dialog.sheet')).toBeVisible();
  await page.waitForTimeout(350);
  const [x, y] = await middle(page, 'dialog.sheet .dialog-head h2');
  await drag(page, [x, y], [x, y + 260]);
  await expect(page.locator('dialog')).toHaveCount(0);
});

test('tornando dalla scheda l’elenco è dove l’avevi lasciato', async ({ page }) => {
  await page.goto('/?demo#/annunci');
  await page.locator('.lrow').nth(4).scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(100);
  await page.locator('.lrow .lrow-title a').nth(4).click();
  await expect(page).toHaveURL(/#\/annuncio\//);
  // l'indirizzo cambia un attimo prima che la pagina nuova sia disegnata
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.locator('.back a, a.back').first().click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before - 40);
});

test('dalla schermata Home: tirando giù si aggiornano i dati', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.goto('/?demo#/annunci');
  await expect(page.locator('.lrow').first()).toBeVisible();
  await expect(page.locator('.pull')).toHaveCount(1);
  await drag(page, [190, 200], [190, 520]);
  await expect(page.locator('.pull')).toHaveClass('pull');
  await expect(page.locator('.toast.is-error')).toHaveCount(0);
});

test('il telefono stretto (320 px) non scorre di lato', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const path of ['oggi', 'annunci', 'candidature', 'criteri', 'fonti']) {
    await page.goto(`/?demo#/${path}`);
    await expect(page.locator('main h1, main h2').first()).toBeAttached();
    const d = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(d, path).toBeLessThanOrEqual(0);
  }
});

test('manifesto e icone per la schermata Home', async ({ page, request }) => {
  await page.goto('/?demo');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /^data:image\/png/);
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  for (const icon of manifest.icons) expect((await request.get(`/${icon.src}`)).headers()['content-type']).toBe('image/png');
});

test('dentro una scheda la barra in alto riporta all’elenco', async ({ page }) => {
  await page.goto('/?demo#/annunci');
  await page.locator('.lrow .lrow-title a').first().click();
  await expect(page).toHaveURL(/#\/annuncio\//);
  await page.locator('.topbar-back').click();
  await expect(page).toHaveURL(/#\/annunci$/);
  await expect(page.locator('.topbar-back')).toHaveCount(0);
});

test('i file dell’app restano sul telefono, le pagine no', async ({ page }) => {
  // senza demo l'app si registra il suo aiutante; il server dei dati qui non serve
  await page.route('**/api.php**', (r) => r.fulfill({ status: 500, body: '' }));
  await page.goto('/#/oggi');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('vaglio-assets-1')).keys()).map((r) => new URL(r.url).pathname))).not.toEqual([]);
  const paths = await page.evaluate(async () => (await (await caches.open('vaglio-assets-1')).keys()).map((r) => new URL(r.url).pathname));
  expect(paths.every((p) => p.startsWith('/assets/'))).toBe(true);
});
