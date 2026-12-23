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

test('criteri del tragitto: orari per giorno senza doppioni, leggibile e accessibile', async ({ page }) => {
  const errori = await apri(page, '#/criteri/tragitto');
  const aggiungi = page.getByRole('button', { name: 'Aggiungi un giorno' });
  await aggiungi.click();
  await aggiungi.click();
  const giorni = page.locator('.day-row select');
  await expect(giorni).toHaveCount(2);
  const primo = await giorni.nth(0).inputValue();
  expect(await giorni.nth(1).inputValue()).not.toBe(primo);
  await expect(giorni.nth(1).locator(`option[value="${primo}"]`)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Frecce e Intercity' })).not.toBeChecked();
  await page.locator('details.fine summary').click();
  await nessunoScorrimento(page);
  await axe(page);
  expect(errori).toEqual([]);
});

test('tabella degli orari: scorre di lato senza spezzare le parole', async ({ page }) => {
  await apri(page, '#/annuncio/1');
  const cella = page.locator('table.times').getByRole('cell', { name: 'Andata', exact: true }).first();
  await expect(cella).toBeVisible();
  // schiacciata, la colonna diventa larga quanto una lettera
  expect((await cella.boundingBox())!.width).toBeGreaterThan(45);
  await nessunoScorrimento(page);
  await axe(page);
});

test('dal link pubblico (/p/…) si apre la demo e non si chiede niente al server', async ({ page }) => {
  const chieste: string[] = [];
  page.on('request', (r) => { if (r.url().includes('api.php')) chieste.push(r.url()); });
  // la stessa app servita sotto /p/<codice>/, come fa il sito che la ospita
  await page.route('**/p/codice/**', async (route) => {
    const risposta = await route.fetch({ url: route.request().url().replace('/p/codice/', '/') });
    await route.fulfill({ response: risposta });
  });
  await page.goto('/p/codice/');
  await expect(page.getByText(/Niente viene salvato/)).toBeVisible();
  expect(chieste).toEqual([]);
});
