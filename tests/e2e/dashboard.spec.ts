// La pagina Oggi componibile, provata sulla demo: viste, riquadri, trascinamento, misure, annulla, aspetto.
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];
const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); });
  page.on('pageerror', (e) => list.push(e.message));
  await page.goto('/?demo#/oggi');
  await expect(page.locator('[data-widget="riepilogo"]')).toBeVisible();
});
test.afterEach(({ page }) => { expect(errors.get(page)).toEqual([]); });

const order = (page: Page) => page.locator('.dash > [data-widget]').evaluateAll((els) => els.map((e) => e.getAttribute('data-widget')));
const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
};
const noSideScroll = async (page: Page) => {
  const d = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(d.s).toBeLessThanOrEqual(d.c);
};
const edit = (page: Page) => page.locator('.view-edit').click();
const undoButton = (page: Page) => page.locator('.editbar').getByRole('button', { name: 'Annulla' });

test('viste: cambiare, crearne una, rinominarla, eliminarla e annullare', async ({ page }) => {
  await page.locator('.view-tab', { hasText: 'Analisi' }).click();
  await expect(page.locator('[data-widget="numeri-a"]')).toBeVisible();
  await page.getByRole('button', { name: 'Nuova vista', exact: true }).last().click();
  const name = page.getByRole('textbox', { name: 'Nome della vista' });
  await name.fill('Solo nord');
  await name.press('Enter');
  await expect(page.locator('.view-tab[aria-pressed="true"]')).toHaveText('Solo nord');
  await expect(page.getByText('Questa vista è vuota')).toBeVisible();
  await edit(page);
  await page.getByRole('button', { name: 'Elimina la vista Solo nord' }).click();
  await expect(page.locator('.view-tab', { hasText: 'Solo nord' })).toHaveCount(0);
  await undoButton(page).click();
  await expect(page.locator('.view-tab', { hasText: 'Solo nord' })).toHaveCount(1);
});

test('galleria: si aggiunge un riquadro e si toglie', async ({ page }) => {
  await edit(page);
  await page.locator('.editbar').getByRole('button', { name: 'Aggiungi riquadro' }).click();
  const gallery = page.getByRole('dialog', { name: 'Galleria dei riquadri' });
  await axe(page);
  await gallery.getByRole('button', { name: 'Aggiungi: Nota' }).click();
  await gallery.getByRole('button', { name: 'Fatto' }).click();
  const note = page.locator('.widget-nota');
  await expect(note).toBeVisible();
  await note.getByRole('button', { name: 'Togli Nota' }).click();
  await expect(note).toHaveCount(0);
});

test('riordino con Su e Giù, con annulla e ripeti', async ({ page }) => {
  const before = await order(page);
  await edit(page);
  await page.getByRole('button', { name: `Sposta giù Setaccio` }).click();
  const after = await order(page);
  expect(after.indexOf('riepilogo')).toBe(1);
  await undoButton(page).click();
  expect(await order(page)).toEqual(before);
  await page.locator('.editbar').getByRole('button', { name: 'Ripeti' }).click();
  expect(await order(page)).toEqual(after);
});

test('trascinamento con il mouse: il riquadro va dove lo lasci', async ({ page }, info) => {
  test.skip(info.project.name !== 'computer', 'col mouse');
  await edit(page);
  const from = page.locator('[data-widget="chiarire"] .widget-head h2');
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await page.locator('[data-widget="daFare"] .widget-head h2').boundingBox())!;
  await page.mouse.move(a.x + 10, a.y + 10);
  await page.mouse.down();
  await page.mouse.move(b.x + 20, b.y + 10, { steps: 12 });
  await page.mouse.up();
  const now = await order(page);
  expect(now.indexOf('chiarire')).toBeLessThan(now.indexOf('daFare'));
});

test('misure: dall’angolo con il mouse e con le frecce', async ({ page }, info) => {
  test.skip(info.project.name !== 'computer', 'l’angolo c’è solo con il mouse');
  const widget = page.locator('[data-widget="daFare"]');
  await widget.scrollIntoViewIfNeeded();
  await widget.hover();
  const grip = widget.locator('.resizer');
  // l'angolo sta in fondo: in un riquadro lungo va prima portato nella finestra
  await grip.scrollIntoViewIfNeeded();
  const g = (await grip.boundingBox())!;
  const box = (await widget.boundingBox())!;
  await page.mouse.move(g.x + 12, g.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 2, g.y + 12, { steps: 8 });
  await page.mouse.up();
  await expect(widget).toHaveAttribute('data-span', '6');
  await grip.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(widget).toHaveAttribute('data-span', '4');
  await page.keyboard.press('ArrowDown');
  await expect(widget).toHaveAttribute('data-h', 'basso');
});

test('il menu del riquadro apre le impostazioni e cambia il titolo', async ({ page }) => {
  await page.getByRole('button', { name: 'Opzioni di Confermate' }).click();
  await page.getByRole('menu', { name: 'Opzioni del riquadro' }).getByRole('menuitem', { name: 'Impostazioni' }).click();
  const dialog = page.getByRole('dialog', { name: 'Impostazioni: Confermate' });
  await axe(page);
  await dialog.getByRole('textbox', { name: /^Titolo/ }).fill('Le mie preferite');
  await page.getByRole('dialog').getByRole('button', { name: 'Fatto' }).click();
  await expect(page.getByRole('heading', { name: 'Le mie preferite', level: 2 })).toBeVisible();
});

test('tutte le viste: accessibili e senza scorrimento di lato, anche in scuro e in modifica', async ({ page }) => {
  await edit(page);
  await axe(page);
  await noSideScroll(page);
  await edit(page);
  for (const name of ['Analisi', 'Candidature']) {
    await page.locator('.view-tab', { hasText: name }).click();
    await expect(page.locator('.view-tab[aria-pressed="true"]')).toHaveText(name);
    await axe(page);
    await noSideScroll(page);
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  await axe(page);
});

test('nastro e tastiera: annulla, viste con i numeri, tema e stile dalla ricerca comandi', async ({ page }, info) => {
  test.skip(info.project.name !== 'computer', 'tastiera e nastro');
  await edit(page);
  await page.getByRole('button', { name: 'Togli Confermate' }).click();
  await expect(page.locator('[data-widget="confermate"]')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-widget="confermate"]')).toHaveCount(1);
  await edit(page);
  await page.keyboard.press('2');
  await expect(page.locator('.view-tab[aria-pressed="true"]')).toHaveText('Analisi');
  const run = async (name: string) => { await page.keyboard.press('Control+k'); await page.getByRole('combobox').fill(name); await page.keyboard.press('Enter'); };
  await run('Tema scuro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await run('Il mio colore: viola');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'mio');
  await run('Stile della barra: classico');
  await axe(page);
  await noSideScroll(page);
});

test('sul telefono il foglio Comandi apre le viste', async ({ page }, info) => {
  test.skip(info.project.name !== 'telefono', 'foglio del telefono');
  await page.getByRole('button', { name: 'Comandi', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Comandi' });
  await axe(page);
  await sheet.locator('[data-cmd="vista-analisi"]').click();
  await expect(page.locator('.view-tab[aria-pressed="true"]')).toHaveText('Analisi');
});
