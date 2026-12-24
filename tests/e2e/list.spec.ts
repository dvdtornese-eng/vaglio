import { expect, test } from '@playwright/test';

// Le basi dell'elenco: menu del tasto destro, più annunci insieme, divisorio, scelte ricordate.
const apri = async (page: import('@playwright/test').Page, at = 'annunci') => { await page.goto(`/?demo#/${at}`); await expect(page.locator('h1')).toBeVisible(); };

test('seleziona più annunci, li salva con un solo Annulla e li elimina', async ({ page }) => {
  await apri(page);
  const rows = page.locator('.lrow');
  const total = await rows.count();
  await page.getByRole('button', { name: 'Seleziona', exact: true }).click();
  await rows.nth(0).locator('input').check();
  await rows.nth(1).locator('input').check();
  const bar = page.getByRole('toolbar', { name: 'Azioni sugli annunci selezionati' });
  await expect(bar).toContainText('2 selezionati');
  const download = page.waitForEvent('download');
  await bar.getByRole('button', { name: 'CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^vaglio-annunci-.*\.csv$/);
  await bar.getByRole('button', { name: 'Salva' }).click();
  await expect(page.locator('.toast')).toContainText('Salvati: 2 annunci');
  await page.locator('.toast').getByRole('button', { name: 'Annulla' }).click();
  await expect(page.locator('.toast')).toContainText('Annullato');
  await page.getByRole('button', { name: 'Seleziona', exact: true }).click();
  await rows.nth(0).locator('input').check();
  await bar.getByRole('button', { name: 'Elimina' }).click();
  await page.getByRole('button', { name: 'Sì, elimina' }).click();
  await expect(rows).toHaveCount(total - 1);
});

test('il tasto destro su un annuncio apre il suo menu', async ({ page }) => {
  await apri(page);
  await page.locator('.lrow').first().locator('.lrow-who').click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Azioni sull’annuncio' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Apri la scheda' }).click();
  await expect(page).toHaveURL(/#\/annuncio\//);
});

test('il tasto destro su una candidatura la sposta', async ({ page }) => {
  await apri(page, 'candidature');
  const ticket = page.locator('[data-column="applied"] .ticket').first();
  const title = (await ticket.locator('h3').innerText()).trim();
  await ticket.locator('h3 + p').click({ button: 'right' });
  await page.getByRole('menuitemradio', { name: 'Colloquio' }).click();
  await expect(page.locator('[data-column="interview"]')).toContainText(title);
});

test('filtro e ordine restano dopo aver ricaricato', async ({ page }) => {
  await apri(page);
  await page.getByRole('button', { name: /^Confermate/ }).click();
  await page.getByLabel('Ordina per').selectOption('newest');
  await page.reload();
  await expect(page.getByRole('button', { name: /^Confermate/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Ordina per')).toHaveValue('newest');
});

test('il divisorio dell’anteprima si sposta e resta', async ({ page }, info) => {
  test.skip(info.project.name !== 'computer', 'solo su schermo largo');
  await apri(page);
  const splitter = page.getByRole('separator', { name: 'Larghezza dell\'elenco' });
  const width = async () => (await page.locator('.listbox').boundingBox())!.width;
  const before = await width();
  await splitter.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  expect(await width()).toBeLessThan(before - 20);
  await page.reload();
  await expect(splitter).toHaveAttribute('aria-valuenow', '52');
  await splitter.dblclick();
  await expect(splitter).toHaveAttribute('aria-valuenow', '58');
});

test('avvisa quando manca la connessione', async ({ page, context }) => {
  await apri(page);
  await context.setOffline(true);
  await expect(page.getByText('Sei senza connessione')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Sei senza connessione')).toHaveCount(0);
});

test('in File ci sono Installa ed Esci', async ({ page }, info) => {
  test.skip(info.project.name !== 'computer', 'sul telefono stanno nel foglio Comandi');
  await apri(page, 'oggi');
  await page.getByRole('tab', { name: 'File' }).click();
  await page.getByRole('button', { name: 'Installa app' }).click();
  await expect(page.locator('.toast')).toContainText('Installa');
  await expect(page.getByRole('button', { name: 'Esci', exact: true })).toHaveAttribute('aria-disabled', 'true');
});
