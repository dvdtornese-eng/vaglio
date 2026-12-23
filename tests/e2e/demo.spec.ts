// Prove nel browser sulla demo (?demo): dati finti dichiarati tali, nessun server di dati.
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Apre la demo e registra errori di console e di pagina. */
async function apri(page: Page, percorso = '') {
  const errori: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
  page.on('pageerror', (e) => errori.push(e.message));
  await page.goto(`/?demo${percorso}`);
  return errori;
}

async function nessunoScorrimento(page: Page) {
  const d = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(d.s, `scorrimento orizzontale ${d.s}px su ${d.c}px`).toBeLessThanOrEqual(d.c);
}

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('la plancia si carica senza errori di console', async ({ page }) => {
  const errori = await apri(page, '#/oggi');
  await expect(page.getByRole('button', { name: /^Datore/ })).toBeVisible();
  expect(errori).toEqual([]);
});

test('nessuno scorrimento orizzontale, anche a 360 px', async ({ page }) => {
  await apri(page, '#/oggi');
  await expect(page.getByRole('button', { name: /^Datore/ })).toBeVisible();
  await nessunoScorrimento(page);
  await page.setViewportSize({ width: 360, height: 740 });
  for (const percorso of ['#/oggi', '#/annunci']) {
    await page.goto(`/?demo${percorso}`);
    await expect(page.locator('[data-listing], [data-widget]').first()).toBeVisible();
    await nessunoScorrimento(page);
  }
});

test('nessuna violazione di accessibilità: plancia e annunci', async ({ page }) => {
  await apri(page, '#/oggi');
  await expect(page.getByRole('button', { name: /^Datore/ })).toBeVisible();
  await axe(page);
  await page.goto('/?demo#/annunci');
  await expect(page.locator('[data-listing]').first()).toBeVisible();
  await axe(page);
});

test('il setaccio: cliccando una maglia si vedono gli annunci fermati', async ({ page }) => {
  await apri(page, '#/oggi');
  await page.getByRole('button', { name: /^Datore/ }).click();
  await expect(page.locator('.inspector h3')).toHaveText('Datore: ne ferma 1');
  await expect(page.locator('.inspector a[href^="#/annuncio/"]').first()).toBeVisible();
});

test('«Prova i criteri»: cambia un valore, «Annulla» lo ripristina', async ({ page }) => {
  await apri(page, '#/oggi');
  await expect(page.getByRole('button', { name: /^Datore/ })).toBeVisible();
  await page.keyboard.press('p');
  const trial = page.locator('.trial');
  await expect(trial).toBeVisible();
  const slider = page.getByRole('slider', { name: 'Andata al massimo' });
  const prima = await slider.inputValue();
  const nuovo = prima === '100' ? '90' : '100';
  await slider.fill(nuovo);
  await expect(slider).toHaveValue(nuovo);
  await trial.getByRole('button', { name: 'Annulla' }).click();
  await expect(slider).toHaveValue(prima);
});

test('aprendo un annuncio si vede il dettaglio', async ({ page }, info) => {
  await apri(page, '#/annunci');
  const primo = page.locator('[data-listing] a[href^="#/annuncio/"]').first();
  await expect(primo).toBeVisible();
  const titolo = (await primo.textContent())!.trim();
  await primo.click();
  if (info.project.name === 'computer') {
    // in larghezza l'annuncio si legge nell'anteprima accanto all'elenco: la scheda completa è un comando
    await expect(page.locator('.preview h2')).toHaveText(titolo);
    await page.locator('.preview').getByRole('button', { name: 'Scheda completa' }).click();
  }
  await expect(page).toHaveURL(/#\/annuncio\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(titolo);
  await expect(page.getByRole('heading', { name: 'In breve', level: 2 })).toBeVisible();
});

test('Ctrl+K apre la ricerca comandi', async ({ page }, info) => {
  test.skip(info.project.name !== 'computer', 'scorciatoia da tastiera: solo computer');
  await apri(page, '#/oggi');
  await expect(page.getByRole('button', { name: /^Datore/ })).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Scrivi un comando, una pagina o un annuncio' })).toBeVisible();
});

test('la barra laterale resta visibile quando si scorre', async ({ page }, info) => {
  test.skip(info.project.name !== 'computer', 'solo su schermo largo');
  await page.goto('/?demo');
  await page.locator('.nav a').first().waitFor();
  await page.evaluate(() => window.scrollTo(0, 700));
  await expect(page.locator('.nav a').first()).toBeInViewport();
});
