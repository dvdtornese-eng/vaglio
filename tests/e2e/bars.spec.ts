// Le barre mobili sulla demo: trascinare, scegliere dal menu o da tastiera, nascondere, ripristinare.
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function apri(page: Page) {
  const errori: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
  page.on('pageerror', (e) => errori.push(e.message));
  await page.goto('/?demo#/oggi');
  await expect(page.getByRole('button', { name: /^Datore/ })).toBeVisible();
  return errori;
}

const riquadro = async (page: Page, selettore: string) => (await page.locator(selettore).boundingBox())!;

async function trascina(page: Page, da: { x: number; y: number }, a: { x: number; y: number }) {
  await page.mouse.move(da.x, da.y);
  await page.mouse.down();
  await page.mouse.move((da.x + a.x) / 2, (da.y + a.y) / 2, { steps: 4 });
  await page.mouse.move(a.x, a.y, { steps: 4 });
  await page.mouse.up();
}

async function pulita(page: Page) {
  const d = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(d.s, `scorrimento orizzontale ${d.s}px su ${d.c}px`).toBeLessThanOrEqual(d.c);
  await page.evaluate(() => window.scrollTo(0, 0));
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** Una barra non deve coprire la pagina: di lato e in alto da subito, in basso quando si arriva in fondo. */
async function fuoriDalle(page: Page, barre: string[]) {
  for (const s of barre) {
    await page.evaluate(() => window.scrollTo(0, 0));
    const barra = await riquadro(page, s);
    const vista = page.viewportSize()!;
    const verticale = barra.height > barra.width;
    if (!verticale && barra.y > vista.height / 2) {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const fine = await riquadro(page, 'footer.credits');
      expect(fine.y + fine.height, `${s} copre il fondo della pagina`).toBeLessThanOrEqual((await riquadro(page, s)).y + 1);
      continue;
    }
    const c = await riquadro(page, 'main');
    if (!verticale) expect(c.y, `${s} copre l'inizio della pagina`).toBeGreaterThanOrEqual(barra.y + barra.height - 1);
    else if (barra.x < vista.width / 2) expect(c.x, `${s} copre il contenuto a sinistra`).toBeGreaterThanOrEqual(barra.x + barra.width - 1);
    else expect(c.x + c.width, `${s} copre il contenuto a destra`).toBeLessThanOrEqual(barra.x + 1);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
}

test.describe('computer', () => {
  test.skip(({ viewport }) => viewport!.width < 900, 'trascinamento col mouse sul computer');

  test('le sezioni si trascinano a destra, in alto e in basso, e «Annulla» le riporta', async ({ page }) => {
    const errori = await apri(page);
    const nav = await riquadro(page, '.nav');
    await trascina(page, { x: nav.x + 40, y: nav.y + nav.height - 60 }, { x: 1430, y: 450 });
    await expect.poll(async () => (await riquadro(page, '.nav')).x).toBeGreaterThan(1300);
    await expect(page).toHaveURL(/#\/oggi/);
    await fuoriDalle(page, ['.nav', '.ribbon']);
    await pulita(page);
    const destra = await riquadro(page, '.nav');
    await trascina(page, { x: destra.x + 40, y: destra.y + destra.height - 60 }, { x: 700, y: 895 });
    await expect.poll(async () => (await riquadro(page, '.nav')).y).toBeGreaterThan(780);
    await fuoriDalle(page, ['.nav', '.ribbon']);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await riquadro(page, '.nav')).x).toBeGreaterThan(1300);
    expect(errori).toEqual([]);
  });

  test('il nastro va di lato e in basso: i comandi restano tutti raggiungibili', async ({ page }) => {
    const errori = await apri(page);
    const maniglia = page.getByRole('button', { name: 'Sposta: barra dei comandi' });
    const m = (await maniglia.boundingBox())!;
    await trascina(page, { x: m.x + m.width / 2, y: m.y + m.height / 2 }, { x: 8, y: 450 });
    await expect(page.locator('.ribbon.is-vertical')).toBeVisible();
    await expect.poll(async () => (await riquadro(page, '.ribbon')).width).toBe(256);
    await expect(page.locator('.ribbon').getByRole('button', { name: 'Prepara report' })).toBeVisible();
    await expect(page.locator('.ribbon').getByRole('button', { name: 'Tutto schermo' }).first()).toBeVisible();
    await fuoriDalle(page, ['.ribbon', '.nav']);
    await pulita(page);
    await maniglia.click();
    await page.getByRole('menuitemradio', { name: 'In basso' }).click();
    await expect.poll(async () => (await riquadro(page, '.ribbon')).y).toBeGreaterThan(700);
    await fuoriDalle(page, ['.ribbon', '.nav']);
    await pulita(page);
    expect(errori).toEqual([]);
  });

  test('la misura si cambia tirando il bordo e da tastiera; nascondi, mostra e ripristina', async ({ page }) => {
    await apri(page);
    const bordo = page.getByRole('separator', { name: 'Misura: barra delle sezioni' });
    const b = (await bordo.boundingBox())!;
    await trascina(page, { x: b.x + 4, y: 500 }, { x: 204, y: 500 });
    await expect.poll(async () => (await riquadro(page, '.nav')).width).toBeGreaterThan(180);
    await fuoriDalle(page, ['.nav']);
    await bordo.focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await riquadro(page, '.nav')).width).toBe(56);
    await pulita(page);
    await page.getByRole('button', { name: 'Sposta: barra delle sezioni' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Nascondi' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.nav')).toBeHidden();
    await page.getByRole('button', { name: 'Mostra sezioni' }).click();
    await expect(page.locator('.nav')).toBeVisible();
    await page.getByRole('button', { name: 'Sposta: barra delle sezioni' }).click();
    await page.getByRole('menuitem', { name: 'Ripristina barre' }).click();
    await expect.poll(async () => (await riquadro(page, '.nav')).width).toBe(92);
    await expect(page.locator('html')).not.toHaveAttribute('data-bars');
  });
});

test.describe('telefono', () => {
  test.skip(({ viewport }) => viewport!.width >= 900, 'barre del telefono');

  test('la barra in basso si trascina in alto, poi dai comandi va a sinistra', async ({ page }) => {
    const errori = await apri(page);
    const nav = await riquadro(page, '.nav');
    await trascina(page, { x: nav.x + 40, y: nav.y + 20 }, { x: 195, y: 10 });
    await expect.poll(async () => (await riquadro(page, '.nav')).y).toBeLessThan(120);
    await fuoriDalle(page, ['.nav', '.topbar']);
    await pulita(page);
    await page.getByRole('button', { name: 'Comandi', exact: true }).click();
    const foglio = page.locator('.sheet');
    await foglio.getByRole('button', { name: 'Aspetto', exact: true }).click();
    await foglio.getByRole('group', { name: 'Barra delle sezioni' }).getByRole('button', { name: 'A sinistra' }).click();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await riquadro(page, '.nav')).width).toBe(68);
    await fuoriDalle(page, ['.nav', '.topbar']);
    await pulita(page);
    expect(errori).toEqual([]);
  });

  test('la barra in alto va in basso, si nasconde e torna', async ({ page }) => {
    await apri(page);
    await trascina(page, { x: 130, y: 30 }, { x: 195, y: 835 });
    await expect.poll(async () => (await riquadro(page, '.topbar')).y).toBeGreaterThan(700);
    await fuoriDalle(page, ['.topbar', '.nav']);
    await page.getByRole('button', { name: 'Comandi', exact: true }).click();
    const foglio = page.locator('.sheet');
    await foglio.getByRole('button', { name: 'Aspetto', exact: true }).click();
    await foglio.getByRole('group', { name: 'Comandi: misura' }).getByRole('button', { name: 'Nascondi' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.topbar')).toBeHidden();
    await page.getByRole('button', { name: 'Mostra comandi' }).click();
    await expect(page.locator('.topbar')).toBeVisible();
    await pulita(page);
  });
});
