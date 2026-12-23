// Prove nel browser della pagina Report sulla demo (?demo): dati finti dichiarati tali.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function apri(page: Page, percorso: string) {
  const errori: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
  page.on('pageerror', (e) => errori.push(e.message));
  await page.goto(`/?demo${percorso}`);
  return errori;
}

async function controlla(page: Page) {
  const d = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(d.s, `scorrimento orizzontale ${d.s}px su ${d.c}px`).toBeLessThanOrEqual(d.c);
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('archivio, analisi e proposte: senza errori, scorrimenti o violazioni', async ({ page }) => {
  const errori = await apri(page, '#/report');
  await expect(page.getByRole('heading', { name: 'Giorni precedenti' })).toBeVisible();
  await controlla(page);
  await page.getByRole('link', { name: 'Analisi', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cosa ferma gli annunci' })).toBeVisible();
  await controlla(page);
  await page.getByRole('link', { name: 'Già proposte' }).click();
  await expect(page.getByRole('heading', { name: 'Che fine hanno fatto' })).toBeVisible();
  await controlla(page);
  expect(errori).toEqual([]);
});

test('analisi a 360 px: nessuno scorrimento', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await apri(page, '#/report/analisi');
  await expect(page.getByRole('heading', { name: 'Andamento' })).toBeVisible();
  await controlla(page);
});

test('un criterio si apre sugli annunci che ferma', async ({ page }) => {
  await apri(page, '#/report/analisi');
  const prima = page.locator('.an-stop').first();
  await prima.click();
  await expect(prima).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('a[href^="#/annuncio/"]').first()).toBeVisible();
});

test('il report del giorno si apre, e una seconda versione resta completa', async ({ page }) => {
  await apri(page, '#/report');
  await page.locator('#contenuto').getByRole('button', { name: 'Prepara report' }).click();
  await expect(page.getByRole('heading', { name: /confermat/ }).first()).toBeVisible();
  const titolo = await page.locator('#an-morning').textContent();
  await page.locator('#contenuto').getByRole('button', { name: 'Prepara report' }).click();
  await expect(page.getByRole('link', { name: 'Apri la versione 2' })).toBeVisible();
  await expect(page.locator('#an-morning')).toHaveText(titolo!);
  await page.getByRole('link', { name: 'Apri la versione 2' }).click();
  await expect(page.getByRole('button', { name: 'Stampa o salva PDF' })).toBeVisible();
  await controlla(page);
});
