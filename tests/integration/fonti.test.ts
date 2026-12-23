// I connettori alle bacheche e la verifica di apertura, con PHP vero e risposte inventate (VAGLIO_PROVA_RETE).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const temps: string[] = [];
afterAll(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'vaglio-fonti-')); temps.push(d); return d; };

/** Un archivio e una rete finta: gli indirizzi (per inizio) rispondono con il testo dato, o con uno stato. */
function world() {
  const net = temp();
  const data = temp();
  const serve = (pages: Record<string, string | number>) => {
    const map: Record<string, string> = {};
    Object.entries(pages).forEach(([url, body], i) => {
      if (typeof body === 'number') map[url] = `stato:${body}`;
      else { writeFileSync(join(net, `p${i}`), body); map[url] = `p${i}`; }
    });
    writeFileSync(join(net, 'mappa.json'), JSON.stringify(map));
  };
  const php = (code: string): any => JSON.parse(execFileSync('php', ['-r', `require 'public/lib/host.php'; require 'public/lib/raccolta.php';
    try { echo json_encode((function () { ${code} })()); } catch (VgErrore $e) { echo json_encode(['errore' => $e->getMessage()]); }`],
  { cwd: ROOT, env: { PATH: process.env.PATH, VAGLIO_AUTONOMO: '1', VAGLIO_DATI: data, VAGLIO_PROVA_RETE: net }, encoding: 'utf8' }));
  const read = (tipo: string, codice = 'zorblat') => php(`[$a, $p, $c] = vg_leggi_fonte(['tipo' => '${tipo}', 'codice' => '${codice}', 'nome' => 'Zorblat'], fn() => true); return ['annunci' => $a, 'presenti' => $p, 'completo' => $c];`);
  return { net, serve, php, read };
}

const PERSONIO = `<?xml version="1.0" encoding="UTF-8"?><workzag-jobs><position><id>7</id><office>Borgo Finto</office>
  <additionalOffices><office>Villa Prova</office></additionalOffices><name>Buyer (m/f/d)</name>
  <jobDescriptions><jobDescription><name>Il ruolo</name><value><![CDATA[<p>3 giorni in ufficio.</p>]]></value></jobDescription></jobDescriptions>
  <employmentType>permanent</employmentType><createdAt>2026-12-01T10:00:00+00:00</createdAt></position></workzag-jobs>`;
const rss = (items: string) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:tt="https://teamtailor.com/locations"><channel><title>Z</title>${items}</channel></rss>`;
const rssItem = (n: number) => `<item><title>Ruolo ${n}</title><description>&lt;p&gt;Testo&lt;/p&gt;</description><pubDate>Fri, 18 Dec 2026 10:00:00 +0100</pubDate>
  <link>https://zorblat.example/jobs/${n}</link><guid>g${n}</guid><remoteStatus>hybrid</remoteStatus>
  <tt:locations><tt:location><tt:name>Sede</tt:name><tt:city>Borgo Finto</tt:city><tt:country>Italia</tt:country></tt:location></tt:locations></item>`;

describe('connettori', () => {
  it('Workable', () => {
    const w = world();
    w.serve({ 'https://www.workable.com/api/accounts/zorblat': JSON.stringify({ name: 'Zorblat', jobs: [{ shortcode: 'AB1', title: 'Buyer', url: 'https://apply.workable.com/j/AB1',
      description: '<p>Contratto a tempo indeterminato.</p>', published_on: '2026-12-01', telecommuting: false, employment_type: 'Full-time', locations: [{ city: 'Borgo Finto', country: 'Italia' }] }] }) });
    expect(w.read('workable').annunci[0]).toMatchObject({ sourceJobId: 'AB1', title: 'Buyer', location: 'Borgo Finto, Italia', description: 'Contratto a tempo indeterminato.', workplace: null, publishedAt: '2026-12-01' });
  });

  it('Personio: «permanent» non prova la durata', () => {
    const w = world();
    w.serve({ 'https://zorblat.jobs.personio.de/xml': PERSONIO });
    expect(w.read('personio').annunci[0]).toMatchObject({ sourceJobId: '7', title: 'Buyer (m/f/d)', location: 'Borgo Finto / Villa Prova', description: 'Il ruolo\n3 giorni in ufficio.',
      url: 'https://zorblat.jobs.personio.de/job/7', employmentType: null });
  });

  it('Personio: il testo si prende dalla lingua che lo ha; le parti assenti non danno avvisi', () => {
    const w = world();
    const bare = '<workzag-jobs><position><id>7</id><name>Buyer</name><jobDescriptions></jobDescriptions></position></workzag-jobs>';
    w.serve({ 'https://zorblat.jobs.personio.de/xml?language=it': bare, 'https://zorblat.jobs.personio.de/xml?language=en': PERSONIO });
    expect(w.read('personio').annunci[0]).toMatchObject({ title: 'Buyer', description: 'Il ruolo\n3 giorni in ufficio.', location: null });
  });

  it('Teamtailor: legge tutte le pagine, anche da un dominio proprio', () => {
    const w = world();
    w.serve({ 'https://lavoro.example.com/jobs.rss?offset=0': rss(Array.from({ length: 100 }, (_, i) => rssItem(i)).join('')), 'https://lavoro.example.com/jobs.rss?offset=100&': rss(rssItem(100)), 'https://lavoro.example.com/jobs.rss?offset=101&': rss('') });
    const r = w.read('teamtailor', 'lavoro.example.com');
    expect(r.presenti).toHaveLength(101);
    expect(r.completo).toBe(true);
    expect(r.annunci[0]).toMatchObject({ sourceJobId: 'g0', location: 'Borgo Finto, Italia', workplace: 'hybrid', description: 'Testo', publishedAt: '2026-12-18T09:00:00+00:00' });
  });

  it('Pinpoint: retribuzione solo se il datore la mostra, scadenza dichiarata', () => {
    const w = world();
    const job = (id: string, visible: boolean) => ({ id, title: 'Buyer', url: `https://zorblat.pinpointhq.com/en/postings/${id}`, description: '<div>Ciao</div>', benefits: '<ul><li>Mensa</li></ul>', benefits_header: 'Offriamo',
      compensation_visible: visible, compensation_minimum: 40000, compensation_maximum: 45000, compensation_currency: 'EUR', compensation_frequency: 'year', employment_type: 'fixed_term_full_time',
      workplace_type: 'onsite', deadline_at: '2027-01-31T23:59:00Z', location: { city: 'Borgo Finto' } });
    w.serve({ 'https://zorblat.pinpointhq.com/postings.json': JSON.stringify({ data: [job('1', true), job('2', false)] }) });
    const [shown, hidden] = w.read('pinpoint').annunci;
    expect(shown).toMatchObject({ salary: { min: 40000, max: 45000, currency: 'EUR', period: 'year' }, employmentType: 'fixed term full time', validThrough: '2027-01-31T23:59:00Z', workplace: 'onsite', description: 'Ciao\nOffriamo\n• Mensa' });
    expect(hidden.salary).toBeNull();
  });

  it('una bacheca grande si legge; oltre il limite è un errore, non un elenco vuoto', () => {
    const w = world();
    const board = (megabytes: number) => JSON.stringify({ jobs: [{ id: 1, title: 'Buyer', absolute_url: 'https://lavoro.example.com/1', content: 'x'.repeat(megabytes * 1_000_000) }] });
    w.serve({ 'https://boards-api.greenhouse.io/': board(16) });
    expect(w.php(`[$a] = vg_leggi_fonte(['tipo' => 'greenhouse', 'codice' => 'zorblat', 'nome' => 'Zorblat'], fn() => false); return count($a);`)).toBe(0);
    expect(w.read('greenhouse').errore).toBeUndefined();
    w.serve({ 'https://boards-api.greenhouse.io/': board(33) });
    expect(w.read('greenhouse').errore).toMatch(/troppo grande/);
  });

  it('il server riconosce gli stessi annunci chiusi', () => {
    const w = world();
    const closed = (text: string) => w.php(`require_once 'public/lib/pagina.php'; return vg_dice_chiuso(${JSON.stringify(text)});`);
    expect(closed('Application is now closed for this role, please view other opportunities.')).toBe(true);
    expect(closed('Application is now closed for this role please view other opportunities')).toBe(false);
  });

  it.each<[string, string, string | number]>([
    ['greenhouse', 'https://boards-api.greenhouse.io/', '{"error":"changed"}'],
    ['workable', 'https://www.workable.com/', '{}'],
    ['personio', 'https://zorblat.jobs.personio.de/', '<html>non è un flusso</html>'],
    ['personio', 'https://zorblat.jobs.personio.de/', '<!DOCTYPE workzag-jobs [<!ENTITY a "aaaa">]><workzag-jobs/>'],
    ['pinpoint', 'https://zorblat.pinpointhq.com/', 429],
  ])('%s: una risposta di altra forma è un errore, non un elenco vuoto', (tipo, url, body) => {
    const w = world();
    w.serve({ [url]: body });
    expect(w.read(tipo).errore).toMatch(/non leggibile|troppe richieste/);
  });
});

const SOURCE = `$f = vg_uno('SELECT * FROM vg_fonti WHERE utente_id = 1') ?? (vg_q("INSERT INTO vg_fonti (utente_id, tipo, codice, nome) VALUES (1,'%s','zorblat','Zorblat')") ? vg_uno('SELECT * FROM vg_fonti WHERE utente_id = 1') : null);`;
const ROWS = `vg_tutti('SELECT id, chiave, fonte_id, verifica_stato, verifica_nota FROM vg_annunci ORDER BY id')`;

describe('apertura verificata', () => {
  it('SmartRecruiters: legge i nuovi a ogni ricerca e tiene verificati quelli ancora in elenco', () => {
    const w = world();
    const list = Array.from({ length: 45 }, (_, i) => ({ id: `j${i}`, name: `Ruolo ${i}` }));
    const pages = { 'https://api.smartrecruiters.com/v1/companies/zorblat/postings?': JSON.stringify({ totalFound: 45, content: list }),
      ...Object.fromEntries([...list].reverse().map((j) => [`https://api.smartrecruiters.com/v1/companies/zorblat/postings/${j.id}`, JSON.stringify({ postingUrl: `https://zorblat.example/${j.id}` })])) };
    w.serve(pages);
    const collect = `${SOURCE.replace('%s', 'smartrecruiters')} $n = vg_raccogli_fonte(1, $f); return ['n' => $n, 'righe' => ${ROWS}];`;
    const first = w.php(collect);
    expect(first.n).toEqual({ total: 45, kept: 40, left: 5 });
    const second = w.php(collect);
    expect(second.n.left).toBe(0);
    expect(second.righe).toHaveLength(45);
    expect(second.righe.every((r: any) => r.verifica_stato === 'verified_open')).toBe(true);
  }, 30_000);

  it('un annuncio aggiunto a mano e poi trovato in bacheca resta uno solo', () => {
    const w = world();
    w.serve({ 'https://www.workable.com/api/accounts/zorblat': JSON.stringify({ jobs: [{ shortcode: 'AB1', title: 'Buyer', url: 'https://apply.workable.com/j/AB1' }] }) });
    const manual = `vg_salva_annuncio(1, vg_listing(['provider' => 'page', 'url' => 'https://apply.workable.com/j/AB1?utm_source=x', 'title' => 'Buyer']), 'verified_open', 'a mano', null)`;
    const r = w.php(`$id = ${manual}; ${SOURCE.replace('%s', 'workable')} vg_raccogli_fonte(1, $f); $ancora = ${manual}; return ['id' => $id, 'ancora' => $ancora, 'righe' => ${ROWS}];`);
    expect(r.ancora).toBe(r.id);
    expect(r.righe).toEqual([expect.objectContaining({ chiave: 'workable:AB1', fonte_id: expect.anything() })]);
  });

  it.each<[string, string, string]>([
    ['chiusa nel testo', '<p>Le candidature sono chiuse.</p>', 'verified_closed'],
    ['frase nascosta', '<div style="display: none">This job is no longer available</div>', 'verified_open'],
    ['altro annuncio nella colonna', '<aside>Designer: posizione chiusa</aside>', 'verified_open'],
    ['domanda frequente', '<p>Cosa succede quando la selezione è conclusa?</p>', 'verified_open'],
    ['scadenza futura', '<p>La selezione è chiusa al 15 gennaio 2027.</p>', 'verified_open'],
    ['codifica dichiarata diversa', '<meta charset="iso-8859-1"><p>L\'annuncio non è più disponibile.</p>', 'verified_closed'],
    ['menu lasciato aperto', '<nav><h1>Buyer</h1><p>This job is no longer available.</p>', 'verified_closed'],
    ['molti livelli annidati', `${'<div>'.repeat(300)}<p>Le candidature sono chiuse.</p>`, 'verified_closed'],
  ])('pagina con %s => %s', (_n, body, state) => {
    const w = world();
    const ld = JSON.stringify({ '@type': 'JobPosting', title: 'Buyer', description: 'Testo' });
    w.serve({ 'http://example.com/j': `<html><head><script type="application/ld+json">${ld}</script></head><body><h1>Buyer</h1>${body}</body></html>` });
    expect(w.php(`return vg_leggi_pagina('http://example.com/j')[1];`)).toBe(state);
  });

  it('due testi incollati con il link della stessa pagina restano due', () => {
    const w = world();
    const manual = (title: string, url: string) => `vg_salva_annuncio(1, vg_listing(['provider' => 'manual', 'url' => '${url}', 'title' => '${title}']), 'unverifiable', 'x', null)`;
    const r = w.php(`${manual('Buyer', 'https://example.com/careers')}; ${manual('Designer', 'https://example.com/careers')}; ${manual('Planner', 'https://example.com/careers#job-2')}; return ${ROWS};`);
    expect(r).toHaveLength(3);
  });

  it('un link che ora mostra un altro ruolo non conferma quello di prima', () => {
    const w = world();
    const page = (title: string) => ({ 'http://example.com/j': `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title, description: 'x' })}</script>` });
    w.serve(page('Supply Chain Manager'));
    const add = `[$a, $s, $n] = vg_leggi_pagina('http://example.com/j'); return vg_salva_annuncio(1, $a, $s, $n, null);`;
    const id = w.php(add);
    w.serve(page('Graphic Designer'));
    const r = w.php(`vg_riverifica(1, ${id}); return vg_uno('SELECT annuncio, verifica_stato, verifica_nota FROM vg_annunci');`);
    expect(r.verifica_stato).toBe('unverifiable');
    expect(r.verifica_nota).toContain('Graphic Designer');
    expect(JSON.parse(r.annuncio).title).toBe('Supply Chain Manager');
  });
});
