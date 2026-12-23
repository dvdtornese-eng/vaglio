// API PHP vera su un server locale usa-e-getta; le uscite verso Internet sono finte (VAGLIO_PROVA_RETE).
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { evaluate } from '../../src/domain/model.ts';
import { buildReport } from '../../src/domain/report.ts';
import { settingsSchema } from '../../src/domain/settings.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PASSWORD = 'password-di-prova-123';
const run = promisify(execFile);
const temps: string[] = [];
const servers: ChildProcess[] = [];
const temp = (name: string) => { const d = mkdtempSync(join(tmpdir(), `vaglio-${name}-`)); temps.push(d); return d; };

const cleanEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VAGLIO_') && k !== 'TORNIL_PRIVATO'));

const freePort = () => new Promise<number>((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); });
});

async function startServer(env: NodeJS.ProcessEnv) {
  const port = await freePort();
  const sessions = temp('sessioni');
  const child = spawn('php', ['-d', `session.save_path=${sessions}`, '-S', `127.0.0.1:${port}`, '-t', 'public', 'dev/router.php'], { cwd: ROOT, env: { ...cleanEnv(), ...env }, stdio: 'ignore' });
  servers.push(child);
  for (let i = 0; i < 100; i++) {
    const up = await new Promise<boolean>((resolve) => {
      const c = connect(port, '127.0.0.1', () => { c.end(); resolve(true); }).on('error', () => resolve(false));
    });
    if (up) return port;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('php -S non è partito');
}

interface Reply { status: number; body: string; json: any }
/** Un browser minimo: cookie di sessione e gettone CSRF. Si usa node:http per poter scegliere l'intestazione Host. */
class Client {
  cookie = '';
  csrf = '';
  readonly port: number;
  constructor(port: number) { this.port = port; }

  send(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const data = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: this.port, path, method, headers: { ...(this.cookie ? { Cookie: this.cookie } : {}), ...(data ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(data)) } : {}), ...headers } }, (res) => {
        let text = '';
        res.setEncoding('utf8').on('data', (c) => { text += c; }).on('end', () => {
          const set = res.headers['set-cookie']?.at(-1);
          if (set) this.cookie = set.split(';')[0]!;
          let json: any = null;
          try { json = JSON.parse(text); } catch { /* non JSON */ }
          resolve({ status: res.statusCode!, body: text, json });
        });
      });
      req.on('error', reject);
      req.end(data);
    });
  }
  async state() {
    const r = await this.send('/api.php?azione=stato');
    if (r.json?.csrf) this.csrf = r.json.csrf;
    return r.json;
  }
  post(azione: string, body: unknown = {}, headers: Record<string, string> = {}) {
    return this.send(`/api.php?azione=${azione}`, 'POST', body, { 'X-CSRF-Token': this.csrf, ...headers });
  }
  async ok(azione: string, body: unknown = {}) {
    const r = await this.post(azione, body);
    expect(r.status, `${azione}: ${r.body}`).toBe(200);
    return r.json;
  }
  async collect() {
    const g = await this.ok('giro-avvia');
    let more = g.continua;
    for (let i = 0; more && i < 50; i++) more = (await this.ok('giro-passo', { id: g.id })).continua;
    expect(more).toBe(false);
    return this.state();
  }
  async enter(action: 'configura' | 'entra') {
    await this.state();
    await this.ok(action, { password: PASSWORD });
    await this.state();
    return this;
  }
}

const job = (id: number, title: string, extra = '') => ({
  id, title, absolute_url: `https://boards.example.com/zorblat/jobs/${id}`, company_name: 'Zorblat', location: { name: 'Borgo Finto' },
  content: `&lt;p&gt;Guiderai il team e il budget. Contratto a tempo indeterminato. 3 giorni in ufficio, 2 giorni di smart working.&lt;/p&gt;&lt;p&gt;${extra || 'RAL 45.000 - 50.000 euro.'}&lt;/p&gt;`,
});
const board = (dir: string, jobs: unknown[]) => writeFileSync(join(dir, 'board.json'), JSON.stringify({ jobs }));
const page = (ld: Record<string, unknown> | null, body: string) =>
  `<!doctype html><html><head><title>Lavoro</title>${ld ? `<script type="application/ld+json">${JSON.stringify(ld)}</script>` : ''}</head><body>${body}</body></html>`;
const posting = (title: string) => ({
  '@context': 'https://schema.org', '@type': 'JobPosting', title, description: '<p>Guiderai il team.</p>', datePosted: '2026-12-01',
  hiringOrganization: { '@type': 'Organization', name: 'Quux Fittizia' }, jobLocation: { '@type': 'Place', address: { addressLocality: 'Borgo Finto' } },
  baseSalary: { currency: 'EUR', value: { minValue: 41000, maxValue: 47000, unitText: 'YEAR' } },
});

function fixtures() {
  const dir = temp('rete');
  writeFileSync(join(dir, 'mappa.json'), JSON.stringify({
    'https://boards-api.greenhouse.io/v1/boards/zorblat/jobs': 'board.json',
    'http://example.com/aperto': 'aperto.html',
    'http://example.com/chiuso': 'chiuso.html',
    'http://example.com/fino-a-copertura': 'copertura.html',
    'http://example.com/generica': 'generica.html',
  }));
  board(dir, [job(1, 'Supply Chain Manager'), job(2, 'Graphic Designer')]);
  writeFileSync(join(dir, 'aperto.html'), page(posting('Supply Chain Manager'), '<h1>Supply Chain Manager</h1>'));
  writeFileSync(join(dir, 'chiuso.html'), page(posting('Purchasing Officer'), '<p>This job is no longer available.</p>'));
  writeFileSync(join(dir, 'copertura.html'), page(posting('Logistics Lead'), '<p>Applications are reviewed until the position is filled.</p>'));
  writeFileSync(join(dir, 'generica.html'), page(null, '<p>Lavora con noi.</p>'));
  return dir;
}

const CRITERIA = { search: { roleKeywords: ['supply chain manager'] }, workMode: { officeDays: 3 }, compensation: { targetMin: 40000 } };

async function app() {
  const data = temp('dati');
  const net = fixtures();
  const env = { VAGLIO_AUTONOMO: '1', VAGLIO_DATI: data, VAGLIO_PROVA_RETE: net };
  const port = await startServer(env);
  const client = await new Client(port).enter('configura');
  return { data, net, env, port, client };
}

afterAll(() => {
  for (const s of servers) s.kill();
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

describe('accesso', () => {
  it('senza configurazione l\'API risponde 404', async () => {
    const port = await startServer({ VAGLIO_DATI: temp('dati') });
    const r = await new Client(port).send('/api.php?azione=stato');
    expect(r.status).toBe(404);
    expect(r.json.ok).toBe(false);
  });

  it('prima password, ingresso, password sbagliata', async () => {
    const port = await startServer({ VAGLIO_AUTONOMO: '1', VAGLIO_DATI: temp('dati') });
    const a = new Client(port);
    expect(await a.state()).toMatchObject({ authenticated: false, setup: true });
    expect((await a.post('configura', { password: 'corta' })).status).toBe(400);
    const before = a.cookie;
    await a.ok('configura', { password: PASSWORD });
    expect(a.cookie).not.toBe(before); // nuovo id di sessione dopo l'accesso
    expect((await a.state()).authenticated).toBe(true);

    const b = new Client(port);
    expect(await b.state()).toMatchObject({ authenticated: false, setup: false });
    expect((await b.post('configura', { password: 'un-altra-password' })).status).toBe(409);
    expect((await b.post('entra', { password: 'sbagliata-sbagliata' })).status).toBe(401);
    expect((await b.send('/api.php?azione=esporta')).status).toBe(401);
    await b.ok('entra', { password: PASSWORD });
    expect((await b.state()).authenticated).toBe(true);
  });

  it('dopo 8 tentativi sbagliati blocca, anche con la password giusta', async () => {
    const port = await startServer({ VAGLIO_AUTONOMO: '1', VAGLIO_DATI: temp('dati') });
    await new Client(port).enter('configura');
    const c = new Client(port);
    await c.state();
    for (let i = 0; i < 8; i++) expect((await c.post('entra', { password: `sbagliata-${i}-xxxx` })).status).toBe(401);
    expect((await c.post('entra', { password: 'sbagliata-ancora' })).status).toBe(429);
    expect((await c.post('entra', { password: PASSWORD })).status).toBe(429);
  }, 30_000);

  it('tentativi in parallelo non superano il limite', async () => {
    const env = { VAGLIO_AUTONOMO: '1', VAGLIO_DATI: temp('dati'), PHP_CLI_SERVER_WORKERS: '8' };
    const port = await startServer(env);
    await new Client(port).enter('configura');
    const clients = Array.from({ length: 24 }, () => new Client(port));
    for (const c of clients) await c.state();
    const codes = (await Promise.all(clients.map((c, i) => c.post('entra', { password: `sbagliata-${i}-xxxx` })))).map((r) => r.status);
    expect(codes.filter((s) => s === 401)).toHaveLength(8);
    expect(codes.filter((s) => s === 429)).toHaveLength(16);
  }, 30_000);

  it('rifiuta scritture senza gettone, da altra origine o senza accesso', async () => {
    const { client, port } = await app();
    const body = { version: 0, settings: CRITERIA };
    expect((await client.send('/api.php?azione=criteri', 'POST', body)).status).toBe(403);
    expect((await client.send('/api.php?azione=criteri', 'POST', body, { 'X-CSRF-Token': 'sbagliato' })).status).toBe(403);
    expect((await client.post('criteri', body, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await client.post('criteri', body, { Origin: 'null' })).status).toBe(403);
    expect((await client.post('criteri', body, { Origin: `http://127.0.0.1:${port + 1}` })).status).toBe(403);
    expect((await client.state()).settingsVersion).toBe(0);
    expect((await client.post('criteri', body, { Origin: `http://127.0.0.1:${port}` })).status).toBe(200);
    const anonymous = new Client(port);
    await anonymous.state();
    expect((await anonymous.post('cancella-tutto', { confirm: 'CANCELLA' })).status).toBe(401);
  });

  it('rifiuta un Host estraneo (DNS rebinding)', async () => {
    const { client, port } = await app();
    const bad = await client.send('/api.php?azione=esporta', 'GET', undefined, { Host: 'evil.example' });
    expect(bad.status).toBe(421);
    expect(bad.json.items).toBeUndefined();
    expect((await client.send('/api.php?azione=stato', 'GET', undefined, { Host: `localhost:${port}` })).status).toBe(200);
  });

  it('lib/ e i file nascosti non sono serviti', async () => {
    const { client } = await app();
    for (const path of ['/lib/rete.php', '/lib/orologio.php', '/lib/dati.php', '/%6cib/rete.php', '/LIB/rete.php', '//lib/rete.php', '/.htaccess'])
      expect((await client.send(path)).status, path).toBe(404);
  });
});

describe('criteri', () => {
  it('una versione superata dà 409 e non sovrascrive', async () => {
    const { client } = await app();
    expect((await client.ok('criteri', { version: 0, settings: CRITERIA })).version).toBe(1);
    expect((await client.post('criteri', { version: 0, settings: { search: {} } })).status).toBe(409);
    const s = await client.state();
    expect(s.settingsVersion).toBe(1);
    expect(s.settings).toEqual(CRITERIA);
    expect((await client.ok('criteri', { version: 1, settings: CRITERIA })).version).toBe(2);
  });
});

describe('raccolta, report e storico', () => {
  let a: Awaited<ReturnType<typeof app>>;
  beforeAll(async () => {
    a = await app();
    await a.client.ok('criteri', { version: 0, settings: CRITERIA });
  });

  it('aggiunge una fonte Greenhouse e raccoglie solo i ruoli cercati', async () => {
    await a.client.ok('fonte', { kind: 'greenhouse', token: 'zorblat', name: 'Zorblat' });
    expect((await a.client.post('fonte', { kind: 'greenhouse', token: 'zorblat', name: 'Zorblat' })).status).toBe(409);
    expect((await a.client.post('fonte', { kind: 'greenhouse', token: 'inesistente', name: 'X' })).status).toBe(404);
    const s = await a.client.collect();
    expect(s.run.status).toBe('completed');
    expect(s.run.results[0].message).toBe('2 annunci in bacheca, 1 da valutare');
    expect(s.items).toHaveLength(1);
    expect(s.items[0].listing.title).toBe('Supply Chain Manager');
    expect(s.items[0].verification.state).toBe('verified_open');
  });

  it('rileggere la stessa bacheca non crea doppioni', async () => {
    expect((await a.client.collect()).items).toHaveLength(1);
  });

  it('il report salvato aumenta di versione e segna gli annunci come segnalati', async () => {
    const before = await a.client.state();
    const ids = before.items.map((i: any) => i.id);
    const report = { schemaVersion: 1, localDate: '2026-12-23' };
    expect((await a.client.ok('report-salva', { report, ids })).version).toBe(1);
    expect((await a.client.ok('report-salva', { report, ids })).version).toBe(2);
    const s = await a.client.state();
    expect(s.items[0].reportedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(s.reports.map((r: any) => r.version)).toEqual([2, 1]);
    expect((await a.client.send(`/api.php?azione=report&id=${s.reports[0].id}`)).json.report).toEqual(report);
  });

  it('un annuncio cambiato conserva la versione segnalata ed è un aggiornamento, non una novità', async () => {
    await new Promise((r) => setTimeout(r, 1100)); // le date del server hanno la precisione del secondo
    board(a.net, [job(1, 'Supply Chain Manager', 'RAL 52.000 - 58.000 euro.')]);
    const s = await a.client.collect();
    expect(s.items[0].previous.description).toContain('45.000 - 50.000');
    expect(s.items[0].listing.description).toContain('52.000 - 58.000');
    const settings = settingsSchema.parse(s.settings);
    const report = buildReport({ opportunities: evaluate(s.items, settings, 1, s.applications), settings, settingsVersion: 1, coverage: 'complete', limits: [] });
    expect(report.confirmed).toEqual([]);
    expect(report.updates).toHaveLength(1);
    expect(report.updates[0]!.changes.map((c) => c.field)).toContain('RAL');
  });

  it('tolto dalla bacheca => non verificabile (non dichiarato chiuso)', async () => {
    board(a.net, [job(2, 'Graphic Designer')]);
    const s = await a.client.collect();
    expect(s.items[0].verification.state).toBe('unverifiable');
  });

  it.each([
    ['aperto', 'verified_open'],
    ['chiuso', 'verified_closed'],
    ['generica', 'unverifiable'],
    ['fino-a-copertura', 'verified_open'],
  ])('importa da link la pagina "%s" => %s', async (name, state) => {
    const { id } = await a.client.ok('importa-link', { url: `http://example.com/${name}` });
    const found = (await a.client.state()).items.find((i: any) => i.id === id);
    expect(found.verification.state).toBe(state);
    if (name === 'aperto') expect(found.listing).toMatchObject({ title: 'Supply Chain Manager', employer: 'Quux Fittizia', location: 'Borgo Finto', salary: { min: 41000, max: 47000, period: 'year' } });
  });

  it('un annuncio con oggetti al posto dei testi conserva solo testi', async () => {
    writeFileSync(join(a.net, 'aperto.html'), page({ ...posting('Buyer'), hiringOrganization: { name: { x: 1 } } }, '<h1>Buyer</h1>'));
    const { id } = await a.client.ok('importa-link', { url: 'http://example.com/aperto' });
    expect((await a.client.state()).items.find((i: any) => i.id === id).listing.employer).toBeNull();
  });

  it('rifiuta link verso reti interne e pagine inesistenti', async () => {
    expect((await a.client.post('importa-link', { url: 'http://127.0.0.1/x' })).status).toBe(400);
    expect((await a.client.post('importa-link', { url: 'http://example.com/manca' })).status).toBe(422);
  });
});

describe('ricerca pianificata', () => {
  const php = async (code: string, env: NodeJS.ProcessEnv = {}) => (await run('php', ['-r', code], { cwd: ROOT, env: { ...cleanEnv(), ...env } })).stdout;

  it('vg_dovuto rispetta orario, anticipo, giorni e fuso', async () => {
    const base = { enabled: true, time: '08:00', leadMinutes: 30, weekdays: ['WE'], timezone: 'Europe/Rome' };
    const cases: [object, string, string | null][] = [
      [base, '2026-12-23T06:29:00Z', null],
      [base, '2026-12-23T06:30:00Z', '2026-12-23'],
      [base, '2026-12-23T20:00:00Z', '2026-12-23'],
      [base, '2026-12-24T09:00:00Z', null],
      [base, '2027-06-30T05:30:00Z', '2027-06-30'],
      [{ ...base, enabled: false }, '2026-12-23T09:00:00Z', null],
      [{ ...base, timezone: 'Non/Esiste' }, '2026-12-23T09:00:00Z', null],
    ];
    const out = await php(`require 'public/lib/orologio.php'; $r = []; foreach (json_decode(getenv('CASI')) as $c) $r[] = vg_dovuto((object) ['schedule' => $c[0]], new DateTimeImmutable($c[1])); echo json_encode($r);`,
      { CASI: JSON.stringify(cases.map(([p, at]) => [p, at])) });
    expect(JSON.parse(out)).toEqual(cases.map(([, , e]) => e));
  });

  it('php public/lib/orologio.php fa un solo giro al giorno', async () => {
    const a = await app();
    await a.client.ok('criteri', { version: 0, settings: { ...CRITERIA, schedule: { enabled: true, time: '00:00', leadMinutes: 0, timezone: 'Europe/Rome' } } });
    await a.client.ok('fonte', { kind: 'greenhouse', token: 'zorblat', name: 'Zorblat' });
    const clock = () => run('php', ['public/lib/orologio.php'], { cwd: ROOT, env: { ...cleanEnv(), VAGLIO_DATI: a.data, VAGLIO_PROVA_RETE: a.net } });
    const count = () => php(`echo (new PDO('sqlite:' . getenv('DB')))->query('SELECT COUNT(*) FROM vg_giri')->fetchColumn();`, { DB: join(a.data, 'vaglio.sqlite') });
    await clock();
    const first = (await a.client.state()).run;
    expect(first).toMatchObject({ trigger: 'schedule', status: 'completed', pending: 0 });
    expect((await a.client.state()).items).toHaveLength(1);
    await clock();
    expect((await a.client.state()).run.id).toBe(first.id);
    expect(await count()).toBe('1');
  });
});

describe('più persone sullo stesso sito', () => {
  it('un id riusato dal sito dopo aver eliminato un account non eredita i dati di prima', async () => {
    // un sito ospite finto: basta la sua funzione db()
    const site = temp('sito');
    writeFileSync(join(site, 'db.php'), `<?php function db(): PDO { static $d; return $d ??= new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]); }`);
    const code = `define('TORNIL_PRIVATO', getenv('SITO')); require 'public/lib/orologio.php';
      vg_db()->exec('CREATE TABLE utenti (id INTEGER PRIMARY KEY, attivo INTEGER, creato TEXT)');
      $pieno = function () { vg_q("INSERT INTO vg_candidature (utente_id, datore, titolo, stato, nota, creato) VALUES (5, 'd', 't', 'saved', '', 'x')"); vg_chiave_scrivi(5, 'adzuna', '{}'); };
      $resta = fn() => [(int) vg_uno('SELECT COUNT(*) AS n FROM vg_candidature WHERE utente_id = 5')['n'], vg_chiave(5, 'adzuna') !== null];
      vg_q("INSERT INTO utenti VALUES (5, 1, '2026-01-01 10:00:00')"); $pieno(); vg_persona_attiva(5); $r = [$resta()];
      vg_q('UPDATE utenti SET attivo = 0'); $r[] = [vg_persona_attiva(5), $resta()];
      vg_q("UPDATE utenti SET attivo = 1, creato = '2026-02-02 10:00:00'"); vg_persona_attiva(5); $r[] = $resta();
      $pieno(); vg_q('DELETE FROM utenti'); $r[] = [vg_persona_attiva(5), $resta()];
      echo json_encode($r);`;
    const out = await run('php', ['-r', code], { cwd: ROOT, env: { ...cleanEnv(), SITO: site } });
    expect(JSON.parse(out.stdout)).toEqual([[1, true], [false, [1, true]], [0, false], [false, [0, false]]]);
  });

  it('criteri malformati di una persona non fermano la ricerca pianificata delle altre', async () => {
    const env = { ...cleanEnv(), VAGLIO_AUTONOMO: '1', VAGLIO_DATI: temp('dati') };
    const code = `require 'public/lib/orologio.php'; ini_set('error_log', '/dev/null');
      $s = fn($t) => vg_enc(['schedule' => ['enabled' => true, 'time' => $t, 'leadMinutes' => 0]]);
      foreach ([1 => new stdClass(), 2 => '', 3 => '00:00'] as $u => $t) vg_q('INSERT INTO vg_criteri (utente_id, versione, json, creato) VALUES (?,1,?,?)', [$u, $s($t), vg_ora()]);
      $r = vg_orologio_passo(); echo json_encode([$r['ok'], array_column(vg_tutti('SELECT utente_id FROM vg_giri'), 'utente_id')]);`;
    expect(JSON.parse((await run('php', ['-r', code], { cwd: ROOT, env })).stdout)).toEqual([true, [3]]);
  });

  it('nessuno legge o tocca le righe di un altro', async () => {
    const { client, data } = await app();
    const php = async (code: string) => (await run('php', ['-r', code], { cwd: ROOT, env: { ...cleanEnv(), DB: join(data, 'vaglio.sqlite') } })).stdout;
    const db = `$d = new PDO('sqlite:' . getenv('DB'));`;
    await php(`${db} $d->exec("INSERT INTO vg_annunci (id, utente_id, chiave, annuncio, verifica_stato, verifica_data, verifica_nota, visto, aggiornato) VALUES (77, 2, 'k', '{}', 'verified_open', 'x', '', 'x', 'x');
      INSERT INTO vg_candidature (id, utente_id, datore, titolo, stato, nota, creato) VALUES (77, 2, 'd', 't', 'saved', '', 'x');
      INSERT INTO vg_fonti (id, utente_id, tipo, codice, nome) VALUES (77, 2, 'greenhouse', 'zorblat', 'n');
      INSERT INTO vg_seguiti (utente_id, chiave, json, aggiornato) VALUES (2, 'annuncio:77', '{}', 'x');
      INSERT INTO vg_report (id, utente_id, data_locale, versione, creato, json) VALUES (77, 2, '2026-12-23', 1, 'x', '{}');
      INSERT INTO vg_giri (id, utente_id, chiave, origine, stato, iniziato, coda, esiti) VALUES (77, 2, 'k', 'manual', 'running', 'x', '[]', '[]');");`);
    const dump = () => php(`${db} foreach (['annunci', 'candidature', 'seguiti', 'fonti', 'report', 'giri'] as $t) echo json_encode($d->query("SELECT * FROM vg_$t WHERE utente_id = 2")->fetchAll(PDO::FETCH_ASSOC));`);
    const before = await dump();
    expect((await client.send('/api.php?azione=report&id=77')).status).toBe(404);
    expect((await client.send('/api.php?azione=esporta')).json).toMatchObject({ items: [], applications: [], sources: [], reports: [], run: null });
    expect((await client.post('riverifica', { id: 77 })).status).toBe(404);
    expect((await client.post('correggi', { id: 77, overrides: {} })).status).toBe(404);
    expect((await client.post('candidatura', { opportunityId: 77, status: 'saved', employer: 'x' })).status).toBe(404);
    for (const azione of ['fonte-modifica', 'fonte-togli', 'giro-passo', 'giro-annulla', 'percorsi', 'annuncio-togli', 'candidatura-togli']) await client.ok(azione, { id: 77 });
    await client.ok('report-salva', { report: { localDate: '2026-12-23' }, ids: [77] });
    await client.ok('seguito', { key: 'annuncio:77', data: null, old: ['annuncio:77'] });
    await client.ok('cancella-tutto', { confirm: 'CANCELLA' });
    expect(await dump()).toBe(before);
  });
});

describe('storico dei report', () => {
  const card = (id: string, extra: Record<string, unknown> = {}) => ({ id, employer: 'Zorblat', title: 'Buyer', url: `https://jobs.example.com/${id}`, score: 60, reasons: ['non serve'], ...extra });
  const report = (localDate: string) => ({
    schemaVersion: 1, localDate, coverage: 'complete', target: 10, counts: { confirmed: 1, missing: 9, clarify: 0, updates: 1 },
    confirmed: [card('1')], clarify: [], updates: [card('2')], limits: ['x'],
    stats: { total: 3, groups: { confirmed: 1, clarify: 0, excluded: 2, unverifiable: 0 }, stops: [{ id: 'role', label: 'Ruolo', stops: 2, only: 2, asks: 0 }] },
  });

  it('dal più recente, in forma breve', async () => {
    const { client } = await app();
    expect((await client.send('/api.php?azione=storico')).json).toEqual({ ok: true, reports: [] });
    await client.ok('report-salva', { report: report('2026-12-22'), ids: [] });
    await client.ok('report-salva', { report: report('2026-12-23'), ids: [] });
    await client.ok('report-salva', { report: report('2026-12-23'), ids: [] });
    const { reports } = (await client.send('/api.php?azione=storico')).json;
    expect(reports.map((r: any) => [r.localDate, r.version])).toEqual([['2026-12-23', 2], ['2026-12-23', 1], ['2026-12-22', 1]]);
    const { stats, counts } = report('2026-12-22');
    expect(reports[2]).toEqual({
      id: expect.any(String), localDate: '2026-12-22', version: 1, createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), coverage: 'complete', target: 10, counts, stats,
      cards: [
        { id: '1', group: 'confirmed', employer: 'Zorblat', title: 'Buyer', url: 'https://jobs.example.com/1', score: 60 },
        { id: '2', group: 'updates', employer: 'Zorblat', title: 'Buyer', url: 'https://jobs.example.com/2', score: 60 },
      ],
    });
  });

  it('un report incompleto o strano non fa errore: valori sicuri', async () => {
    const { client } = await app();
    await client.ok('report-salva', { report: { localDate: '2026-12-22' }, ids: [] });
    await client.ok('report-salva', { report: {
      localDate: '2026-12-23', coverage: ['x'], target: 'dieci', counts: 'no', stats: { total: '3', groups: 1 },
      confirmed: 'no', clarify: [null, 7, {}, { id: 5, employer: { x: 1 }, score: -1 }], updates: { a: card('9', { title: ['x'] }) },
    }, ids: [] });
    await client.ok('report-salva', { report: { localDate: '2026-12-24', stats: { total: 2, groups: {}, stops: ['x', { id: 'role' }] } }, ids: [] });
    const r = await client.send('/api.php?azione=storico');
    expect(r.status, r.body).toBe(200);
    const [partialStats, odd, empty] = r.json.reports;
    const zero = { confirmed: 0, missing: 0, clarify: 0, updates: 0 };
    expect(empty).toMatchObject({ coverage: 'partial', target: 0, counts: zero, stats: null, cards: [] });
    expect(odd).toMatchObject({ coverage: 'partial', target: 0, counts: zero, stats: null });
    expect(odd.cards).toEqual([
      { id: '5', group: 'clarify', employer: '', title: '', url: '', score: 0 },
      { id: '9', group: 'updates', employer: 'Zorblat', title: '', url: 'https://jobs.example.com/9', score: 60 },
    ]);
    expect(partialStats.stats).toEqual({ total: 2, groups: { confirmed: 0, clarify: 0, excluded: 0, unverifiable: 0 }, stops: [{ id: 'role', label: '', stops: 0, only: 0, asks: 0 }] });
  });

  it('solo i propri report, al massimo 180', async () => {
    const { client, data, port } = await app();
    await run('php', ['-r', `$d = new PDO('sqlite:' . getenv('DB'));
      $q = $d->prepare('INSERT INTO vg_report (utente_id, data_locale, versione, creato, json) VALUES (?,?,?,?,?)');
      for ($i = 1; $i <= 185; $i++) $q->execute([1, '2026-12-23', $i, 'x', '{}']);
      $q->execute([1, '2026-12-24', 1, 'x', 'non è json']);
      $q->execute([2, '2026-12-23', 1, 'x', '{"confirmed":[{"id":"segreto"}]}']);`], { cwd: ROOT, env: { ...cleanEnv(), DB: join(data, 'vaglio.sqlite') } });
    const r = await client.send('/api.php?azione=storico');
    expect(r.status, r.body).toBe(200);
    expect(r.json.reports).toHaveLength(180);
    expect(r.json.reports[0]).toMatchObject({ localDate: '2026-12-24', coverage: 'partial', stats: null, cards: [] });
    expect(r.json.reports[1].version).toBe(185);
    expect(r.body).not.toContain('segreto');
    const anonymous = new Client(port);
    expect((await anonymous.send('/api.php?azione=storico')).body).not.toContain('2026-12');
  });
});

describe('vg_destinazione (SSRF)', () => {
  const rejected = [
    'http://127.0.0.1/', 'http://localhost/', 'http://2130706433/', 'http://10.0.0.5/', 'http://172.16.0.1/', 'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/', 'http://100.64.0.1/', 'http://0.0.0.0/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
    'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[2002:7f00:1::]/',
    'http://93.184.216.34:8080/', 'https://93.184.216.34:22/', 'http://user@93.184.216.34/', 'http://user:secret@93.184.216.34/',
    'file:///etc/passwd', 'ftp://93.184.216.34/', 'gopher://93.184.216.34/',
  ];
  const probe = async (urls: string[], reason = false) => {
    const { stdout } = await run('php', ['-r', `require 'public/lib/host.php'; require 'public/lib/rete.php'; $r = []; foreach (json_decode(getenv('URLS')) as $u) { try { vg_destinazione($u); $r[$u] = 'ammesso'; } catch (VgErrore $e) { $r[$u] = getenv('MOTIVO') ? $e->getMessage() : 'rifiutato'; } } echo json_encode($r);`],
      { cwd: ROOT, env: { ...cleanEnv(), URLS: JSON.stringify(urls), MOTIVO: reason ? '1' : '' } });
    return JSON.parse(stdout) as Record<string, string>;
  };

  it('rifiuta reti interne, porte diverse da 80/443, utente nell\'indirizzo e altri protocolli', async () => {
    expect(await probe(rejected)).toEqual(Object.fromEntries(rejected.map((u) => [u, 'rifiutato'])));
  });
  it('rifiuta prima del DNS i nomi che cURL legge in modo diverso da PHP (l\'IP fissato non varrebbe)', async () => {
    const urls = ['http://%6cocalhost/', 'http://%61.example.com/', 'http://è.example.com/', 'http://127。0。0。1/', 'http://example.com./'];
    for (const [url, why] of Object.entries(await probe(urls, true))) expect(why, url).toMatch(/^Nome del sito non valido/);
  });
  it('ammette un indirizzo pubblico su 80 e 443', async () => {
    const urls = ['http://93.184.216.34/a', 'https://93.184.216.34:443/b'];
    expect(await probe(urls)).toEqual(Object.fromEntries(urls.map((u) => [u, 'ammesso'])));
  });
});

describe('report a browser chiuso', () => {
  const KEY = createHash('sha256').update('prova').digest('hex');
  const script = (url: string, key = KEY) => run('node', ['scripts/report.ts'], { cwd: ROOT, env: { ...cleanEnv(), VAGLIO_OROLOGIO_URL: url, ['VAGLIO_OROLOGIO_CHIAVE']: key } });

  async function prepara(serverReport: boolean) {
    const data = temp('dati');
    const net = fixtures();
    const port = await startServer({ VAGLIO_AUTONOMO: '1', VAGLIO_DATI: data, VAGLIO_PROVA_RETE: net, VAGLIO_OROLOGIO_IMPRONTA: createHash('sha256').update(KEY).digest('hex') });
    const client = await new Client(port).enter('configura');
    const state = await client.state();
    const schedule = { enabled: true, time: '00:00', leadMinutes: 0, timezone: 'UTC', serverReport };
    await client.ok('criteri', { version: state.settingsVersion, settings: { ...CRITERIA, schedule } });
    await client.ok('importa-testo', { title: 'Supply Chain Manager', employer: 'Ditta Inventata', location: 'Borgo Esempio', url: '', description: 'Supply chain manager. 3 giorni in ufficio. RAL 45.000.', note: '' });
    await client.ok('fonte', { kind: 'greenhouse', token: 'zorblat', name: 'Zorblat' });
    const door = `http://127.0.0.1:${port}/orologio`;
    const call = async (body: object, key = KEY) => {
      const r = await fetch(door, { method: 'POST', headers: { 'X-Vaglio-Chiave': key }, body: JSON.stringify(body) });
      return { status: r.status, json: await r.json() as Record<string, any> };
    };
    for (let i = 0; i < 10 && (await call({})).json.continua; i++);
    return { client, door, call };
  }

  it('scrive il report una volta sola, con le regole dell\'app', async () => {
    const a = await prepara(true);
    expect((await a.call({ azione: 'lavoro' })).json.persone).toHaveLength(1);
    const out = await script(a.door);
    expect(out.stdout).toContain('Report scritti: 1.');
    expect(out.stdout).not.toContain('Ditta Inventata');
    expect((await a.client.state()).reports).toHaveLength(1);
    expect((await a.call({ azione: 'lavoro' })).json.persone).toHaveLength(0);
    expect((await a.call({ azione: 'report-salva', u: 1, report: { localDate: '2026-01-01' }, ids: [] })).status).toBe(409);
  }, 40_000);

  it('spento nei criteri non esce nessun dato, e senza chiave la porta è chiusa', async () => {
    const a = await prepara(false);
    expect((await a.call({ azione: 'lavoro' })).json.persone).toHaveLength(0);
    expect((await a.call({ azione: 'percorsi', u: 1, id: 1 })).status).toBe(409);
    expect((await a.call({ azione: 'lavoro' }, 'x'.repeat(40))).status).toBe(403);
    expect((await a.client.state()).reports).toHaveLength(0);
  }, 40_000);
});

describe('ricerche con Adzuna e Jooble', () => {
  const ADZUNA = { service: 'adzuna', appId: 'finto-app-id', appKey: 'finta-chiave-adzuna-000' };
  const search = (q = 'supply chain manager', dove = 'Borgo Finto') => JSON.stringify({ q, dove, km: 16, paese: 'it' });
  const hit = (id: string, extra: Record<string, unknown> = {}) => ({
    id, title: 'Supply Chain <strong>Manager</strong>', description: 'Guiderai il team. Contratto a tempo indeterminato…', created: '2026-12-20T08:00:00Z',
    redirect_url: `https://www.adzuna.it/land/ad/${id}`, company: { display_name: 'Quux Fittizia' }, location: { display_name: 'Borgo Finto' }, contract_type: 'permanent', ...extra,
  });
  const serve = (net: string, adzuna: unknown[] | string, jooble: unknown[] | string = []) => {
    const map = JSON.parse(readFileSync(join(net, 'mappa.json'), 'utf8')) as Record<string, string>;
    map['https://api.adzuna.com/v1/api/jobs/it/search/'] = typeof adzuna === 'string' ? adzuna : 'adzuna.json';
    map['https://it.jooble.org/api/'] = typeof jooble === 'string' ? jooble : 'jooble.json';
    writeFileSync(join(net, 'mappa.json'), JSON.stringify(map));
    if (typeof adzuna !== 'string') writeFileSync(join(net, 'adzuna.json'), JSON.stringify({ count: adzuna.length, results: adzuna }));
    if (typeof jooble !== 'string') writeFileSync(join(net, 'jooble.json'), JSON.stringify({ totalCount: jooble.length, jobs: jooble }));
  };
  const requests = (net: string) => readFileSync(join(net, 'richieste.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as [string, string | null]);

  it('le chiavi si salvano solo se accettate e non tornano mai al browser', async () => {
    const { client, net } = await app();
    serve(net, 'stato:401');
    const refused = await client.post('chiavi-salva', ADZUNA);
    expect(refused.status).toBe(502);
    expect(refused.body).not.toContain(ADZUNA.appKey);
    expect((await client.state()).services).toEqual({ adzuna: false, jooble: false });
    expect((await client.post('chiavi-salva', { ...ADZUNA, appKey: 'con spazi & simboli' })).status).toBe(400);

    serve(net, []);
    await client.ok('chiavi-salva', ADZUNA);
    expect((await client.state()).services).toEqual({ adzuna: true, jooble: false });
    const exported = (await client.send('/api.php?azione=esporta')).body;
    for (const text of [exported, (await client.send('/api.php?azione=stato')).body]) expect(text).not.toContain(ADZUNA.appKey);
    await client.ok('chiavi-togli', { service: 'adzuna' });
    expect((await client.state()).services.adzuna).toBe(false);
  });

  it('senza chiavi la ricerca non si salva', async () => {
    const { client } = await app();
    expect((await client.post('fonte', { kind: 'adzuna', token: search(), name: 'Prova' })).status).toBe(409);
    expect((await client.post('fonte', { kind: 'jooble', token: search('contabile', ''), name: 'Prova' })).status).toBe(400);
  });

  it('i risultati sono piste da verificare, senza retribuzioni stimate, e restano tali', async () => {
    const { client, net } = await app();
    serve(net, [hit('a1', { salary_min: 45000, salary_max: 50000, salary_is_predicted: '1' }), hit('a2', { salary_min: 46000, salary_max: 52000, salary_is_predicted: '0' }),
      hit('a3', { title: 'Graphic Designer' })]);
    await client.ok('criteri', { version: 0, settings: CRITERIA });
    await client.ok('chiavi-salva', ADZUNA);
    await client.ok('fonte', { kind: 'adzuna', token: search(), name: 'Supply a Borgo Finto' });
    let state = await client.collect();
    expect(state.run.results).toEqual([{ name: 'Supply a Borgo Finto', ok: true, message: '3 risultati, 2 piste da verificare' }]);
    expect(state.items.map((i: any) => [i.listing.provider, i.listing.title, i.verification.state, i.listing.salary?.min ?? null]))
      .toEqual([['adzuna', 'Supply Chain Manager', 'discovered', null], ['adzuna', 'Supply Chain Manager', 'discovered', 46000]]);
    const query = new URL(requests(net).at(-1)![0]).searchParams;
    expect([query.get('what'), query.get('where'), query.get('distance'), query.get('results_per_page')]).toEqual(['supply chain manager', 'Borgo Finto', '16', '50']);

    const judged = evaluate(state.items, settingsSchema.parse(state.settings), state.settingsVersion, []);
    expect(judged.map((o) => o.assessment.group)).toEqual(['unverifiable', 'unverifiable']);

    const before = state.items[0].verification;
    serve(net, []);
    state = await client.collect(); // non compare più: non si dice niente di nuovo
    expect(state.items[0].verification).toEqual(before);
    serve(net, [hit('a1')]);
    state = await client.collect(); // ritrovata: non è una verifica
    expect(state.items[0].verification).toEqual(before);

    const again = await client.post('riverifica', { id: state.items[0].id });
    expect(again.status).toBe(200); // rifà la ricerca, non legge la pagina dell'aggregatore
    await client.ok('fonte-togli', { id: state.sources[0].id });
    expect((await client.post('riverifica', { id: state.items[0].id })).status).toBe(409);
    state = await client.collect();
    expect(state.items.every((i: any) => i.verification.state === 'discovered')).toBe(true);
    expect(requests(net).some(([url]) => url.startsWith('https://www.adzuna.it/'))).toBe(false);
  });

  it('Jooble riceve parole, luogo e raggio; la retribuzione resta nel testo', async () => {
    const { client, net } = await app();
    serve(net, [], [{ id: -123456789, title: 'Supply Chain Manager', snippet: '&nbsp;...gestirai il <b>budget</b>...', salary: '€45.000 - €50.000', company: 'Quux Fittizia',
      location: 'Borgo Finto', link: 'https://it.jooble.org/desc/1', updated: '2026-12-21T00:00:00', type: 'Tempo pieno' }]);
    await client.ok('chiavi-salva', { service: 'jooble', key: 'finta-chiave-jooble' });
    await client.ok('fonte', { kind: 'jooble', token: search(), name: 'Jooble' });
    const state = await client.collect();
    expect(state.items[0].listing).toMatchObject({ provider: 'jooble', sourceJobId: '-123456789', publisher: 'Jooble', employer: 'Quux Fittizia', publishedAt: null });
    expect(state.items[0].listing.description).toContain('Retribuzione: €45.000 - €50.000');
    const [url, body] = requests(net).at(-1)!;
    expect(url).toBe('https://it.jooble.org/api/finta-chiave-jooble');
    expect(JSON.parse(body!)).toEqual({ keywords: 'supply chain manager', location: 'Borgo Finto', radius: '16', page: '1', ResultOnPage: '50' });
  });

  it('un link incollato di un aggregatore non diventa mai «aperto»', async () => {
    const { client, net } = await app();
    const map = JSON.parse(readFileSync(join(net, 'mappa.json'), 'utf8')) as Record<string, string>;
    map['http://www.adzuna.it/details/1'] = 'aperto.html';
    writeFileSync(join(net, 'mappa.json'), JSON.stringify(map));
    await client.ok('importa-link', { url: 'http://www.adzuna.it/details/1' });
    expect((await client.state()).items[0].verification.state).toBe('unverifiable');
  });
});

describe('seguito delle candidature', () => {
  it('si salva, si riassorbe sotto la chiave nuova, si cancella e si esporta', async () => {
    const { client } = await app();
    expect((await client.state()).followUps).toEqual({});
    await client.ok('seguito', { key: 'nome:zorblat|planner', data: { contact: 'Persona di prova' } });
    await client.ok('seguito', { key: 'annuncio:1', data: { contact: 'Persona di prova', documents: 'CV di prova' }, old: ['nome:zorblat|planner'] });
    expect((await client.state()).followUps).toEqual({ 'annuncio:1': { contact: 'Persona di prova', documents: 'CV di prova' } });
    expect((await client.send('/api.php?azione=esporta')).json.followUps['annuncio:1'].contact).toBe('Persona di prova');
    await client.ok('seguito', { key: 'annuncio:1', data: null });
    expect((await client.state()).followUps).toEqual({});
  });

  it('rifiuta chiavi estranee, dati non a oggetto e documenti enormi', async () => {
    const { client } = await app();
    for (const body of [{ key: 'password', data: {} }, { key: 'nome:a', data: [1] }, { key: 'nome:a', data: 'x' }, { data: {} }]) {
      expect((await client.post('seguito', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await client.post('seguito', { key: 'nome:a', data: { contact: 'x'.repeat(41_000) } })).status).toBe(413);
  });

  it("togliere un annuncio non lascia la candidatura al numero che verrà riusato", async () => {
    const { client } = await app();
    const testo = { title: 'Planner', description: 'Testo di prova', employer: 'Quux Fittizia' };
    const id = (await client.ok('importa-testo', testo)).id;
    await client.ok('candidatura', { opportunityId: id, employer: 'Quux Fittizia', title: 'Planner', status: 'applied' });
    await client.ok('seguito', { key: `annuncio:${id}`, data: { contact: 'Persona di prova' } });
    await client.ok('annuncio-togli', { id });
    const nuovo = (await client.ok('importa-testo', { ...testo, title: 'Buyer', employer: 'Altra Fittizia' })).id;
    const s = await client.state();
    const [candidatura] = s.applications;
    expect(candidatura.opportunityId).not.toBe(nuovo);
    expect(Number(candidatura.opportunityId)).toBeLessThan(0);
    expect(Object.keys(s.followUps)).toEqual([`annuncio:${candidatura.opportunityId}`]);
  });
});
