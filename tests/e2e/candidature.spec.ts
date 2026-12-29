// Candidature sulla demo: dall'elenco alla scheda, promemoria, domande e risposte. Tutto inventato.
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function apri(page: Page, percorso = '#/candidature') {
  const errori: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
  page.on('pageerror', (e) => errori.push(e.message));
  await page.goto(`/?demo${percorso}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return errori;
}

async function pulita(page: Page) {
  const d = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(d.s, `scorrimento orizzontale ${d.s}px su ${d.c}px`).toBeLessThanOrEqual(d.c);
  // si controlla dall'inizio pagina: un link finito per metà sotto la barra in alto, che resta ferma, non è un bersaglio piccolo
  await page.evaluate(() => window.scrollTo(0, 0));
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('bacheca ed elenco: agenda, numeri, niente violazioni né scorrimento', async ({ page }) => {
  const errori = await apri(page);
  await expect(page.getByRole('heading', { name: /^Da fare/ })).toBeVisible();
  await expect(page.locator('.agenda li').first()).toBeVisible();
  await pulita(page);
  await page.getByRole('button', { name: 'Elenco' }).click();
  await expect(page.locator('.app-rows li').first()).toBeVisible();
  await pulita(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await pulita(page);
  expect(errori).toEqual([]);
});

test('scheda: promemoria, fatto, sollecito e storia', async ({ page }) => {
  const errori = await apri(page);
  await page.locator('.board').getByRole('link', { name: 'Supply Planner' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Supply Planner');
  await expect(page.getByLabel('Testo del sollecito')).toHaveValue(/Supply Planner \(Cartiera Aurora \(demo\)\)/);

  await page.getByLabel('Cosa devi fare').fill('Richiamare');
  await page.getByRole('button', { name: 'Domani' }).click();
  await page.getByRole('button', { name: 'Salva il promemoria' }).click();
  await expect(page.locator('.step-chip', { hasText: 'Richiamare' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Aggiungi al calendario' }).click();
  expect((await download).suggestedFilename()).toBe('vaglio-promemoria.ics');
  await page.getByRole('button', { name: 'Fatto', exact: true }).click();
  await expect(page.locator('.timeline')).toContainText('Fatto: Richiamare');

  await page.getByRole('button', { name: 'Colloquio', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Colloquio', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.timeline')).toContainText('Colloquio');
  await pulita(page);
  expect(errori).toEqual([]);
});

test('domande al recruiter: la risposta corregge l’annuncio e la domanda sparisce', async ({ page }) => {
  const errori = await apri(page);
  await page.locator('.board').getByRole('link', { name: 'Operations Planning Lead' }).click();
  const domande = page.locator('section', { has: page.getByRole('heading', { name: 'Domande da fare al recruiter' }) });
  await expect(domande.getByLabel('Messaggio con le domande scelte')).toHaveValue(/retribuzione annua lorda/);
  await pulita(page);

  await domande.getByRole('button', { name: /Segna la risposta ?: Retribuzione/ }).click();
  await domande.getByRole('button', { name: 'Salva la risposta' }).click();
  await expect(domande.getByRole('alert')).toContainText('almeno una');
  await domande.getByLabel('Minimo annuo lordo').fill('42.000');
  await domande.getByLabel('Massimo annuo lordo').fill('45.000');
  await domande.getByRole('button', { name: 'Salva la risposta' }).click();
  await expect(domande.getByRole('heading', { name: 'Risposte ricevute' })).toBeVisible();
  await expect(domande.getByRole('button', { name: /Segna la risposta ?: Retribuzione/ })).toHaveCount(0);
  await expect(domande.getByLabel('Messaggio con le domande scelte')).not.toHaveValue(/retribuzione annua lorda/);

  await page.getByRole('link', { name: "Apri l'annuncio" }).click();
  await expect(page.locator('.keyfacts')).toContainText('42.000–45.000');
  expect(errori).toEqual([]);
});
