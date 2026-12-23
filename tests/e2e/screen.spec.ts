// Tutto schermo: con quello del browser e senza (iPhone), sulla demo.
import { expect, test } from '@playwright/test';

test('il comando entra ed esce dal tutto schermo del browser', async ({ page }) => {
  await page.goto('/?demo#/oggi');
  const entra = page.getByRole('button', { name: 'Tutto schermo', exact: true }).filter({ visible: true }).first();
  await entra.click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.getByRole('button', { name: 'Esci da tutto schermo' }).filter({ visible: true }).first().click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});

test('senza lo schermo intero del browser spariscono le barre in alto e si torna indietro', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
  await page.goto('/?demo#/oggi');
  await page.getByRole('button', { name: 'Tutto schermo', exact: true }).filter({ visible: true }).first().click();
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('.ribbon')).toBeHidden();
  await expect(page.locator('.nav')).toBeVisible();
  await page.locator('.full-exit').click();
  await expect(page.locator('.full-exit')).toHaveCount(0);
  await expect(page.locator('.ribbon, .topbar').filter({ visible: true })).toHaveCount(1);
});

test('dentro un riquadro chiede al sito di togliere le sue barre', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
  await page.goto('/?demo#/oggi');
  await page.evaluate(async () => {
    const messaggi: unknown[] = [];
    (window as unknown as { messaggi: unknown[] }).messaggi = messaggi;
    window.addEventListener('message', (e) => messaggi.push(e.data));
    const f = document.createElement('iframe');
    f.id = 'ospite';
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:999';
    f.src = '/?demo#/oggi';
    document.body.append(f);
    await new Promise((ok) => f.addEventListener('load', ok, { once: true }));
  });
  const dentro = page.frameLocator('#ospite');
  await dentro.getByRole('button', { name: 'Tutto schermo', exact: true }).filter({ visible: true }).first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { messaggi: unknown[] }).messaggi)).toContainEqual({ app: 'vaglio', tornil: 'immersa', si: true });
  await dentro.locator('.full-exit').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { messaggi: unknown[] }).messaggi)).toContainEqual({ app: 'vaglio', tornil: 'immersa', si: false });
});
