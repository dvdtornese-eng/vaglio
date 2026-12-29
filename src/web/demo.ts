// Modalità demo: dati inventati e dichiarati tali, tutto in memoria, nessuna chiamata di rete.
import { settingsSchema } from '../domain/settings.ts';
import { evaluate, routeKey, type StoredItem } from '../domain/model.ts';
import { sampleDates } from '../domain/commute.ts';
import { addDays, localParts, zonedToUtc } from '../domain/time.ts';
import type { ApplicationEvent, Itinerary, Listing } from '../domain/types.ts';
import { buildReport, type Coverage, type Report } from '../domain/report.ts';
import type { HistoryEntry } from '../domain/history.ts';
import { ApiError, type Backend, type ServerState } from './backend.ts';

export const demoSettings = () => settingsSchema.parse({
  profile: { displayName: 'Persona di esempio (demo)', headline: 'Profilo inventato per la demo: supply chain e operations', skills: ['pianificazione della domanda', 'S&OP', 'gestione fornitori', 'magazzino'], sectors: ['logistica', 'alimentare'], gaps: ['Six Sigma', 'SAP APO'], degree: 'unspecified' },
  search: { roleKeywords: ['supply chain', 'operations', 'logistics', 'procurement', 'demand planning'], excludedKeywords: ['intern', 'stage'], companyPreference: 'in_house', dailyTarget: 10 },
  blacklist: [{ name: 'Consorzio Vietato (demo)', aliases: [] }],
  compensation: { targetMin: 38000, targetMax: 46000 },
  workMode: { officeDays: 2 },
  location: { accepted: ['Porto Esempio', 'Villa Esempio'] },
  commute: { enabled: true, originLabel: 'Stazione di esempio', originLat: 43.1, originLon: 12.2, outbound: { arriveBy: '08:45' }, inbound: { departAt: '17:30' }, days: ['MO', 'WE'] },
  schedule: { enabled: true },
});

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const listing = (n: number, title: string, employer: string | null, location: string, description: string, extra: Partial<Listing> = {}): Listing => ({
  provider: 'greenhouse', sourceJobId: `demo-${n}`, url: `https://lavoro.example/annunci/${n}`, title, employer, publisher: employer, location, description,
  publishedAt: ago(n), updatedAt: null, salary: null, workplace: null, employmentType: null, validThrough: null, ...extra,
});

function routes(item: StoredItem, out: number, back: number, wait: number): StoredItem['routes'] {
  const s = demoSettings();
  const tz = s.schedule.timezone;
  const trip = (start: Date, minutes: number): Itinerary => ({
    start: start.toISOString(), end: new Date(start.getTime() + minutes * 60_000).toISOString(), transfers: 1,
    legs: [
      { mode: 'walk', minutes: 8, waitBefore: 0, line: null, operator: null, from: 'Partenza', to: 'Stazione' },
      { mode: 'rail', minutes: minutes - 26, waitBefore: 0, line: 'R99', operator: 'Ferrovie di esempio', from: 'Stazione', to: 'Centro' },
      { mode: 'subway', minutes: 8, waitBefore: 3, line: 'M9', operator: 'Metro di esempio', from: 'Centro', to: 'Uffici' },
      { mode: 'walk', minutes: 7, waitBefore: 0, line: null, operator: null, from: 'Uffici', to: 'Arrivo' },
    ],
  });
  return {
    key: routeKey(s, item),
    destination: { label: 'Uffici di esempio', lat: 43.17, lon: 12.31, precision: 'indirizzo' },
    fetchedAt: new Date().toISOString(),
    days: sampleDates(s.commute, tz).flatMap((date) => [
      { direction: 'outbound' as const, date, itineraries: [trip(new Date(zonedToUtc(date, s.commute.outbound.arriveBy, tz).getTime() - (out + 5) * 60_000), out)] },
      { direction: 'inbound' as const, date, itineraries: [trip(new Date(zonedToUtc(date, s.commute.inbound.departAt, tz).getTime() + wait * 60_000), back)] },
    ]),
  };
}

function demoItems(): StoredItem[] {
  const base = (n: number, l: Listing, extra: Partial<StoredItem> = {}): StoredItem => ({
    id: String(n), sourceId: '1', recruiterSource: false, listing: l, previous: null,
    verification: { state: 'verified_open', checkedAt: ago(0), note: 'Presente ora nella bacheca del datore (demo)' },
    overrides: {}, routes: null, firstSeenAt: ago(n), updatedAt: ago(0), reportedAt: null, ...extra,
  });
  const items = [
    base(1, listing(1, 'Supply Chain Manager', 'Nordvento Logistica (demo)', 'Porto Esempio', 'Guiderai il team di pianificazione, con budget e strategia. S&OP, pianificazione della domanda e gestione fornitori nella logistica. Contratto a tempo indeterminato. RAL 42.000 - 46.000 €. 2 giorni in ufficio e 3 giorni di smart working a settimana.')),
    base(2, listing(2, 'Operations Planning Lead', 'Officine Cobalto (demo)', 'Porto Esempio', 'Responsabile della pianificazione di produzione, coordinamento dei fornitori. Tempo indeterminato. Modalità ibrida.')),
    base(3, listing(3, 'Logistics Manager', null, 'Villa Esempio', 'Per un nostro cliente cerchiamo un Logistics Manager. Gestione magazzino e fornitori. RAL 35.000 - 43.000 euro. Smart working.', { provider: 'page', sourceJobId: null }), { sourceId: null }),
    base(4, listing(4, 'Warehouse Operations Manager', 'Ferrameccanica Lumen (demo)', 'Porto Esempio', 'Manager del magazzino e del team di turno. 4 giorni in ufficio. Richiesta laurea. Conoscenza Six Sigma.')),
    base(5, listing(5, 'Procurement Manager', 'Consorzio Vietato (demo)', 'Porto Esempio', 'Manager del team acquisti. 2 giorni in ufficio e 3 giorni da remoto.')),
    base(6, listing(6, 'Supply Chain Project Manager', 'Salgemma Distribuzione (demo)', 'Porto Esempio', 'Progetti di magazzino, con budget e team. RAL 44.000 €. 2 giorni in sede, 3 giorni da casa. Contratto a tempo indeterminato.')),
    base(7, listing(7, 'Logistics Specialist', 'Banchisa Alimentare (demo)', 'Colle Lontano', 'Spedizioni e trasporti refrigerati. Full remote.')),
    base(8, listing(8, 'Demand Planning Manager', 'Mulino Quarzo (demo)', 'Villa Esempio', 'Guiderai il team di demand planning nel settore alimentare: S&OP e strategia. Contratto a tempo indeterminato. RAL 40.000 - 45.000 €. 2 giorni in ufficio, 3 giorni di smart working.')),
  ];
  // minuti di andata, ritorno e attesa: il sesto è troppo lontano
  items[0]!.routes = routes(items[0]!, 38, 41, 7);
  items[1]!.routes = routes(items[1]!, 47, 44, 13);
  items[5]!.routes = routes(items[5]!, 83, 86, 11);
  items[7]!.routes = routes(items[7]!, 33, 36, 18);
  return items;
}

// Annunci dei giorni scorsi, poi tolti dall'archivio: servono solo allo storico dei report.
// [primo giorno (giorni fa), giorno in cui non c'è più, datore, ruolo, tipo, orario di arrivo]
type Past = [seen: number, gone: number, employer: string, title: string, kind: 'ok' | 'ask' | 'low', late?: boolean];
const PAST: Past[] = [
  [10, 6, 'Vetrerie Ponente (demo)', 'Operations Manager', 'ok'],
  [10, 5, 'Cartiera Libeccio (demo)', 'Supply Chain Manager', 'ok'],
  [10, 7, 'Tessitura Grecale (demo)', 'Procurement Manager', 'ask'],
  [9, 4, 'Birrificio Maestrale (demo)', 'Logistics Manager', 'ok'],
  [8, 3, 'Serre Scirocco (demo)', 'Operations Coordinator', 'low'],
  [7, 3, 'Conserve Tramontana (demo)', 'Demand Planning Lead', 'ask'],
  [6, 2, 'Ceramiche Ostro (demo)', 'Supply Chain Planner', 'ok'],
  [5, 2, 'Mollificio Zefiro (demo)', 'Procurement Lead', 'ask'],
  [4, 1, 'Gelati Brezza (demo)', 'Operations Planning Manager', 'ok'],
  [4, 1, 'Cordami Bora (demo)', 'Logistics Operations Manager', 'ok', true],
  [2, 1, 'Saponi Favonio (demo)', 'Supply Chain Analyst', 'ask'],
  [1, 0, 'Lanificio Garbino (demo)', 'Demand Planning Manager', 'ok'],
];
const PAST_DAYS = 10;

function pastItem([seen, , employer, title, kind]: Past, n: number): StoredItem {
  const salary = kind === 'ok' ? ' RAL 41.000 - 45.000 €.' : kind === 'low' ? ' RAL 28.000 - 32.000 €.' : '';
  const id = String(901 + n);
  const item: StoredItem = {
    id, sourceId: '1', recruiterSource: false, previous: null, overrides: {}, routes: null, firstSeenAt: ago(seen), updatedAt: ago(seen), reportedAt: null,
    listing: listing(seen, title, employer, 'Porto Esempio',
      `Guiderai il team, con budget e strategia. S&OP e gestione fornitori nella logistica. Contratto a tempo indeterminato.${salary} 2 giorni in ufficio e 3 giorni di smart working a settimana.`,
      { sourceJobId: `demo-${id}`, url: `https://lavoro.example/annunci/${id}` }),
    verification: { state: 'verified_open', checkedAt: ago(seen), note: 'Presente nella bacheca del datore (demo)' },
  };
  item.routes = routes(item, 36 + n, 39 + n, 9);
  return item;
}

/** Rifà con le regole vere i report dei giorni scorsi e segna come segnalati gli annunci di oggi che vi compaiono. */
function demoHistory(items: StoredItem[], applications: ApplicationEvent[]): { report: Report & { id: string }; version: number }[] {
  const settings = demoSettings();
  const tz = settings.schedule.timezone;
  const today = localParts(new Date(), tz).date;
  const past = PAST.map((p, n) => ({ p, item: pastItem(p, n) }));
  // degli annunci di oggi, i primi tre arrivano dopo l'ultimo report: restano da proporre
  const current = items.slice(3).map((i) => ({ i, item: structuredClone(i) }));
  const out: { report: Report & { id: string }; version: number }[] = [];
  for (let day = PAST_DAYS; day >= 1; day--) {
    const runs = day === 4 ? ['08:00', '14:00'] : ['08:00'];
    for (const [run, time] of runs.entries()) {
      const now = zonedToUtc(addDays(today, -day), time, tz);
      const at = now.toISOString();
      const open = [
        ...past.filter(({ p }) => p[0] >= day && day > p[1] && (p[0] > day || !p[5] || run > 0)).map((x) => x.item),
        ...current.filter(({ i }) => Number(i.id) >= day).map((x) => x.item),
      ];
      for (const i of open) i.verification = { ...i.verification, checkedAt: at };
      // tre giorni dopo la proposta, un annuncio alza la retribuzione: nel report è un aggiornamento
      const raised = past[1]!.item;
      if (day === 7) Object.assign(raised, { previous: raised.listing, updatedAt: at, listing: { ...raised.listing, description: raised.listing.description.replace('41.000 - 45.000', '43.000 - 48.000') } });
      const coverage: Coverage = day === 6 ? 'partial' : 'complete';
      const limits = [...(day === 6 ? ['Bacheca di esempio: non ha risposto per intero (demo)'] : []), 'Dati inventati per la demo.'];
      const known = applications.filter((a) => a.createdAt <= at);
      const report = buildReport({ opportunities: evaluate(open, settings, 1, known, now), settings, settingsVersion: 1, coverage, limits, now, earlier: out[out.length - 1]?.report ?? null });
      const sent = new Set([...report.confirmed, ...report.clarify, ...report.updates].map((c) => c.id));
      for (const i of open) if (sent.has(i.id)) Object.assign(i, { reportedAt: at, previous: null });
      out.push({ report: { ...report, id: String(out.length + 1) }, version: run + 1 });
    }
  }
  for (const { i, item } of current) i.reportedAt = item.reportedAt;
  return out;
}

const historyEntry = (ref: ServerState['reports'][number], r: Report): HistoryEntry => ({
  ...ref, coverage: r.coverage, target: r.target, counts: r.counts, stats: r.stats ?? null,
  cards: (['confirmed', 'clarify', 'updates'] as const).flatMap((group) => r[group].map(({ id, employer, title, url, score }) => ({ id, group, employer, title, url, score }))),
});

const dayAgo = (n: number) => ago(n).slice(0, 10);
const demoApplications = (): ApplicationEvent[] => [
  ['1', null, 'Vetrerie Ponente (demo)', 'Operations Manager', 'applied', 24, ''],
  ['2', null, 'Vetrerie Ponente (demo)', 'Operations Manager', 'interview', 9, 'Primo colloquio fatto'],
  ['3', null, 'Cartiera Aurora (demo)', 'Supply Planner', 'applied', 14, 'Inviata dal loro sito'],
  ['4', '2', 'Officine Cobalto (demo)', 'Operations Planning Lead', 'saved', 2, ''],
  ['5', null, 'Tessuti Maestrale (demo)', 'Buyer', 'applied', 30, ''],
  ['6', null, 'Tessuti Maestrale (demo)', 'Buyer', 'rejected', 16, 'Hanno scelto un profilo interno'],
].map(([id, opportunityId, employer, title, status, days, note]) => ({
  id, opportunityId, employer, title, status, note, date: dayAgo(days as number), createdAt: ago(days as number),
}) as ApplicationEvent);
const demoFollowUps = (): Record<string, unknown> => ({
  'nome:vetrerie ponente demo|operations manager': {
    contact: 'Ufficio del personale (demo)', documents: 'CV operations, versione 2 (demo)',
    activities: [{ id: 'd1', kind: 'interview', date: ago(-4).slice(0, 10), text: 'Secondo colloquio, con il responsabile' }, { id: 'd2', kind: 'cv', date: dayAgo(25), text: '' }],
  },
});

export function demoBackend(): Backend {
  const reports: (Report & { id: string })[] = [];
  const state: ServerState = {
    ok: true, authenticated: true, csrf: 'demo', settingsVersion: 1, settings: demoSettings(), prefs: {}, items: demoItems(),
    applications: demoApplications(), followUps: demoFollowUps(),
    sources: [
      { id: '1', kind: 'greenhouse', token: 'esempio', name: 'Bacheca di esempio', recruiter: false, enabled: true, checkedAt: ago(0), result: 'ok', message: '24 annunci in bacheca, 7 da valutare' },
    ],
    reports: [], run: { id: '1', status: 'completed', trigger: 'schedule', startedAt: ago(0), finishedAt: ago(0), results: [{ name: 'Bacheca di esempio', ok: true, message: '24 annunci in bacheca, 7 da valutare' }], pending: 0 },
  };
  for (const { report, version } of demoHistory(state.items, state.applications)) {
    reports.push(report);
    state.reports.unshift({ id: report.id, localDate: report.localDate, version, createdAt: report.generatedAt });
  }
  let next = 100;
  const nope = (): never => { throw new ApiError('Nella demo questa azione non è disponibile: non ci sono server né rete.', 400); };
  return {
    demo: true,
    async state() { return structuredClone(state); },
    async report(id) { return reports.find((r) => r.id === id) ?? nope(); },
    async history() { return structuredClone(state.reports.slice(0, 180).map((ref) => historyEntry(ref, reports.find((r) => r.id === ref.id)!))); },
    async exportAll() { return new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }); },
    async post<T>(action: string, body: any = {}): Promise<T> {
      const item = state.items.find((i) => i.id === String(body.id));
      switch (action) {
        case 'criteri': state.settings = body.settings; state.settingsVersion++; return { version: state.settingsVersion } as T;
        case 'aspetto': state.prefs = body.prefs; break;
        case 'candidatura': state.applications.push({ id: String(next++), opportunityId: body.opportunityId ?? null, employer: body.employer, title: body.title ?? '', status: body.status, date: body.date ?? null, note: body.note ?? '', createdAt: new Date().toISOString() }); break;
        case 'candidatura-togli': state.applications = state.applications.filter((a) => a.id !== String(body.id)); break;
        case 'seguito': {
          for (const k of body.old ?? []) delete state.followUps[k];
          if (body.data) state.followUps[body.key] = body.data; else delete state.followUps[body.key];
          break;
        }
        case 'correggi': if (item) { item.overrides = body.overrides; if (body.verifiedNow) item.verification.checkedAt = new Date().toISOString(); } break;
        case 'annuncio-togli': state.items = state.items.filter((i) => i !== item); break;
        case 'percorsi': if (item) item.routes = body.routes; break;
        case 'fonte-modifica': { const f = state.sources.find((s) => s.id === String(body.id)); if (f) Object.assign(f, { enabled: body.enabled, recruiter: body.recruiter }); break; }
        case 'importa-testo': {
          const id = String(next++);
          state.items.push({ id, sourceId: null, recruiterSource: false, previous: null, overrides: {}, routes: null, firstSeenAt: ago(0), updatedAt: ago(0), reportedAt: null,
            listing: listing(next, body.title, body.employer || null, body.location || '', body.description, { provider: 'manual', sourceJobId: null, url: body.url || '', publishedAt: null }),
            verification: { state: 'unverifiable', checkedAt: ago(0), note: 'Testo incollato a mano: conferma tu che è aperto' } });
          return { id } as T;
        }
        case 'report-salva': {
          const id = String(next++);
          reports.push({ ...body.report, id });
          const version = state.reports.filter((r) => r.localDate === body.report.localDate).length + 1;
          state.reports.unshift({ id, localDate: body.report.localDate, version, createdAt: new Date().toISOString() });
          for (const i of state.items) if (body.ids.includes(i.id)) { i.reportedAt = new Date().toISOString(); i.previous = null; }
          return { version } as T;
        }
        default: nope();
      }
      return { ok: true } as T;
    },
  };
}
