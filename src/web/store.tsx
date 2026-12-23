import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { defaultSettings, settingsSchema, type Settings } from '../domain/settings.ts';
import { defaultPrefs, prefsSchema, type Prefs } from '../domain/prefs.ts';
import { destinationText, evaluate, routeKey, type RouteData, type StoredItem } from '../domain/model.ts';
import { sampleDates } from '../domain/commute.ts';
import { zonedToUtc, localParts } from '../domain/time.ts';
import { buildReport, type Coverage, type Report } from '../domain/report.ts';
import type { Itinerary, Opportunity } from '../domain/types.ts';
import type { Backend, ServerState } from './backend.ts';
import { download } from './files.ts';
import { blockers, employerName } from './sieve.ts';
import { applyTrial, mergeTrial, type Trial } from './trial.ts';
import type { ApplicationStatus } from '../domain/types.ts';

export interface Place { label: string; lat: number; lon: number; precision: string }

export interface App {
  backend: Backend;
  server: ServerState;
  /** Criteri usati per giudicare ciò che si vede: quelli salvati, con sopra l'eventuale prova. */
  settings: Settings;
  /** Criteri salvati. Ricerca, tragitti e report usano sempre questi. */
  saved: Settings;
  trial: Trial;
  trying: boolean;
  setTrial(patch: Trial): void;
  clearTrial(): void;
  applyTrialToCriteria(): Promise<void>;
  prefs: Prefs;
  /** Annunci giudicati con `settings`. */
  opportunities: Opportunity[];
  /** Annunci giudicati con i criteri salvati, per confrontare la prova. */
  baseline: Opportunity[];
  busy: string | null;               // testo del lavoro in corso, null se fermo
  notice: Notice | null;
  notify(notice: Omit<Notice, 'id'>): void;
  dismiss(): void;
  reload(): Promise<void>;
  /** Esegue un'azione sul server, ricarica, e mostra l'eventuale errore. true se riuscita. */
  act(action: string, body?: unknown, ok?: string): Promise<boolean>;
  saveSettings(next: unknown): Promise<boolean>;
  /** Con `undoable` compare un avviso con «Annulla». */
  savePrefs(next: Prefs, undoable?: string): void;
  /** Annota lo stato di una candidatura, con «Annulla». */
  logStatus(target: { opportunityId: string | null; employer: string; title: string }, status: ApplicationStatus, ok: string): Promise<boolean>;
  setStatusFor(o: Opportunity, status: ApplicationStatus): Promise<boolean>;
  prepareReport(): Promise<void>;
  exportData(what: 'criteri' | 'tutto'): Promise<void>;
  searchPlaces(q: string): Promise<Place[]>;
  /** Raccoglie dalle fonti, calcola i tragitti mancanti e prepara il report del giorno. */
  runSearch(): Promise<void>;
  cancelSearch(): void;
  checkCommute(id: string): Promise<void>;
}

export interface Notice { id: number; kind: 'ok' | 'error'; text: string; action?: { label: string; run: () => void } }

const Ctx = createContext<App | null>(null);
export const useApp = (): App => useContext(Ctx)!;

export function parseSettings(raw: unknown): Settings {
  const r = settingsSchema.safeParse(raw);
  return r.success ? r.data : defaultSettings();
}
const parsePrefs = (raw: unknown): Prefs => { const r = prefsSchema.safeParse(raw); return r.success ? r.data : defaultPrefs(); };
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Qualcosa non ha funzionato.');

const MAX_COMMUTES = 20;

async function findRoutes(backend: Backend, s: Settings, item: StoredItem): Promise<RouteData | null> {
  const c = s.commute;
  if (c.originLat == null || c.originLon == null) return null;
  const o = item.overrides;
  let destination = o.officeLat != null && o.officeLon != null ? { label: o.officeAddress || 'Sede indicata', lat: o.officeLat, lon: o.officeLon, precision: 'indicata da te' } : null;
  if (!destination) {
    const text = destinationText(item);
    if (!text) return null;
    let places = (await backend.post<{ places: Place[] }>('luoghi', { q: text })).places;
    const city = o.location ?? item.listing.location;
    if (!places.length && city) places = (await backend.post<{ places: Place[] }>('luoghi', { q: city })).places.map((p) => ({ ...p, precision: 'solo la città' }));
    if (!places.length) return null;
    destination = places[0]!;
  }
  // con la sola città i minuti non provano nulla: il tragitto resta da verificare
  if (destination.precision === 'solo la città') return null;
  const tz = s.schedule.timezone;
  const days: RouteData['days'] = [];
  for (const date of sampleDates(c, tz)) {
    for (const direction of ['outbound', 'inbound'] as const) {
      if (!c[direction].enabled) continue;
      const out = direction === 'outbound';
      const { itineraries } = await backend.post<{ itineraries: Itinerary[] }>('percorso', {
        fromLat: out ? c.originLat : destination.lat, fromLon: out ? c.originLon : destination.lon,
        toLat: out ? destination.lat : c.originLat, toLon: out ? destination.lon : c.originLon,
        time: zonedToUtc(date, out ? c.outbound.arriveBy : c.inbound.departAt, tz).toISOString(), arriveBy: out, modes: c.modes,
      });
      days.push({ direction, date, itineraries });
    }
  }
  return { key: routeKey(s, item), destination, fetchedAt: new Date().toISOString(), days };
}

export function AppProvider({ backend, initial, children }: { backend: Backend; initial: ServerState; children: ReactNode }) {
  const [server, setServer] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNoticeState] = useState<App['notice']>(null);
  const [trial, setTrialState] = useState<Trial>({});
  const cancelled = useRef(false);
  const latest = useRef(server);
  latest.current = server;

  const saved = useMemo(() => parseSettings(server.settings), [server.settings]);
  const trying = Object.keys(trial).length > 0;
  const settings = useMemo(() => (Object.keys(trial).length ? applyTrial(saved, trial) : saved), [saved, trial]);
  const prefs = useMemo(() => parsePrefs(server.prefs), [server.prefs]);
  const opportunities = useMemo(() => evaluate(server.items, settings, server.settingsVersion, server.applications), [server, settings]);
  const baseline = useMemo(() => (settings === saved ? opportunities : evaluate(server.items, saved, server.settingsVersion, server.applications)), [server, saved, settings, opportunities]);

  const load = useCallback(async () => { const s = await backend.state(); latest.current = s; setServer(s); return s; }, [backend]);
  const noticeId = useRef(0);
  const setNotice = useCallback((n: Omit<Notice, 'id'> | null) => setNoticeState(n && { ...n, id: ++noticeId.current }), []);
  const fail = (e: unknown) => setNotice({ kind: 'error', text: errorText(e) });

  const computeCommutes = useCallback(async (s: ServerState, only?: string) => {
    const cfg = parseSettings(s.settings);
    // la demo ha tragitti inventati e nessun servizio a cui chiederne altri
    if (backend.demo || !cfg.commute.enabled || cfg.commute.originLat == null) return;
    const judged = evaluate(s.items, cfg, s.settingsVersion, s.applications);
    const todo = s.items.filter((i) => {
      if (only) return i.id === only;
      const o = judged.find((j) => j.id === i.id)!;
      // anche chi è fuori solo perché il tragitto non è ancora noto va controllato, altrimenti non rientra mai
    const stopping = blockers(o);
    const onlyCommute = stopping.length > 0 && stopping.every((g) => g.id === 'commute' && g.state === 'unknown');
    const worth = o.assessment.group === 'confirmed' || o.assessment.group === 'clarify' || onlyCommute;
    return worth && (i.overrides.officeDays ?? o.extraction.officeDays.value) !== 0 && i.routes?.key !== routeKey(cfg, i);
    }).slice(0, MAX_COMMUTES);
    for (const [n, item] of todo.entries()) {
      if (cancelled.current) return;
      setBusy(`Calcolo i tragitti (${n + 1} di ${todo.length})`);
      const routes = await findRoutes(backend, cfg, item);
      if (routes) await backend.post('percorsi', { id: item.id, routes });
      else if (only) throw new Error('Non trovo un indirizzo preciso per la sede: scrivilo nelle correzioni.');
    }
  }, [backend]);

  const makeReport = useCallback(async (s: ServerState) => {
    const cfg = parseSettings(s.settings);
    const run = s.run;
    const coverage: Coverage = !run || run.status === 'failed' ? 'failed' : run.status === 'completed' ? 'complete' : 'partial';
    const limits = (run?.results ?? []).filter((r) => !r.ok).map((r) => `${r.name}: ${r.message}`);
    limits.push(`Fonti controllate: ${s.sources.filter((f) => f.enabled).length}. La copertura riguarda solo queste, non tutto il mercato.`);
    const all = evaluate(s.items, cfg, s.settingsVersion, s.applications);
    const report: Report = buildReport({ opportunities: all, settings: cfg, settingsVersion: s.settingsVersion, coverage, limits });
    await backend.post('report-salva', { report, ids: [...report.confirmed, ...report.clarify, ...report.updates].map((c) => c.id) });
  }, [backend]);

  const runSearch = useCallback(async () => {
    cancelled.current = false;
    setNotice(null);
    try {
      setBusy('Leggo le fonti');
      let { id, continua } = await backend.post<{ id: string; continua: boolean }>('giro-avvia');
      while (continua && !cancelled.current) ({ continua } = await backend.post<{ continua: boolean }>('giro-passo', { id }));
      if (cancelled.current) { await backend.post('giro-annulla', { id }); await load(); return; }
      await computeCommutes(await load()).catch(fail);
      setBusy('Preparo il report');
      await makeReport(await load());
      await load();
      setNotice({ kind: 'ok', text: 'Ricerca finita: il report di oggi è pronto.' });
    } catch (e) { fail(e); } finally { setBusy(null); }
  }, [backend, computeCommutes, load, makeReport]);

  const writePrefs = (next: unknown) => {
    latest.current = { ...latest.current, prefs: next };
    setServer((s) => ({ ...s, prefs: next }));
    backend.post('aspetto', { prefs: next }).catch(fail);
  };

  const value: App = {
    backend, server, settings, saved, trial, trying, prefs, opportunities, baseline, busy, notice,
    setTrial: (patch) => setTrialState((t) => mergeTrial(parseSettings(latest.current.settings), t, patch)),
    clearTrial() {
      const previous = trial;
      setTrialState({});
      if (Object.keys(previous).length) setNotice({ kind: 'ok', text: 'Prova annullata: valgono i criteri salvati.', action: { label: 'Riprendi la prova', run: () => { setTrialState(previous); setNotice(null); } } });
    },
    async applyTrialToCriteria() {
      const before = parseSettings(latest.current.settings);
      if (!(await value.saveSettings(applyTrial(before, trial)))) return;
      setTrialState({});
      setNotice({
        kind: 'ok', text: 'Criteri aggiornati con i valori della prova.',
        action: { label: 'Annulla', run: () => { void value.act('criteri', { version: latest.current.settingsVersion, settings: before }, 'Criteri di prima ripristinati.'); } },
      });
    },
    notify: setNotice,
    dismiss: () => setNotice(null),
    reload: async () => { await load().catch(fail); },
    async act(action, body, ok) {
      try {
        await backend.post(action, body);
        await load();
        setNotice(ok ? { kind: 'ok', text: ok } : null);
        return true;
      } catch (e) { fail(e); return false; }
    },
    async saveSettings(next) {
      const parsed = settingsSchema.safeParse(next);
      if (!parsed.success) { const i = parsed.error.issues[0]!; setNotice({ kind: 'error', text: `Controlla il campo ${i.path.join(' → ')}: ${i.message}` }); return false; }
      return value.act('criteri', { version: latest.current.settingsVersion, settings: parsed.data }, 'Criteri salvati: gli annunci sono stati rivalutati.');
    },
    savePrefs(next, undoable) {
      const previous = parsePrefs(latest.current.prefs);
      writePrefs(next);
      if (undoable) setNotice({ kind: 'ok', text: undoable, action: { label: 'Annulla', run: () => { writePrefs(previous); setNotice(null); } } });
    },
    async logStatus(target, status, ok) {
      const before = new Set(latest.current.applications.map((a) => a.id));
      const tz = parseSettings(latest.current.settings).schedule.timezone;
      try {
        await backend.post('candidatura', { ...target, status, date: localParts(new Date(), tz).date, note: '' });
        const added = (await load()).applications.find((a) => !before.has(a.id));
        setNotice({
          kind: 'ok', text: ok,
          action: added && { label: 'Annulla', run: () => { void value.act('candidatura-togli', { id: added.id }, 'Annullato.'); } },
        });
        return true;
      } catch (e) { fail(e); return false; }
    },
    setStatusFor: (o, status) => value.logStatus(
      { opportunityId: o.id, employer: employerName(o), title: o.listing.title }, status,
      status === 'saved' ? `Salvato: ${o.listing.title}` : status === 'applied' ? `Segnata come inviata: ${o.listing.title}` : `Stato aggiornato: ${o.listing.title}`,
    ),
    async prepareReport() {
      try {
        setBusy('Preparo il report');
        await makeReport(await load());
        const s = await load();
        const id = s.reports[0]?.id;
        setNotice({ kind: 'ok', text: 'Il report di oggi è pronto.', action: id ? { label: 'Apri', run: () => { location.hash = `#/report/${id}`; setNotice(null); } } : undefined });
      } catch (e) { fail(e); } finally { setBusy(null); }
    },
    async exportData(what) {
      try {
        if (what === 'criteri') download('vaglio-criteri.json', JSON.stringify(parseSettings(latest.current.settings), null, 2), 'application/json');
        else download('vaglio-dati.json', await backend.exportAll(), 'application/json');
        setNotice({ kind: 'ok', text: what === 'criteri' ? 'File dei criteri scaricato.' : 'File con tutti i dati scaricato.' });
      } catch (e) { fail(e); }
    },
    async searchPlaces(q) { try { return (await backend.post<{ places: Place[] }>('luoghi', { q })).places; } catch (e) { fail(e); return []; } },
    runSearch,
    cancelSearch: () => { cancelled.current = true; },
    async checkCommute(id) {
      cancelled.current = false;
      try { setBusy('Calcolo il tragitto'); await computeCommutes(latest.current, id); await load(); } catch (e) { fail(e); } finally { setBusy(null); }
    },
  };

  // La raccolta pianificata lascia annunci nuovi: alla prima apertura dopo, si calcolano i tragitti e si scrive il report.
  const started = useRef(false);
  if (!started.current) {
    started.current = true;
    const run = initial.run;
    const last = initial.reports[0];
    const fresh = run?.finishedAt && run.status !== 'cancelled' && (!last || last.createdAt < run.finishedAt);
    const today = run?.finishedAt && localParts(new Date(run.finishedAt), parseSettings(initial.settings).schedule.timezone).date;
    if (fresh && today === localParts(new Date(), parseSettings(initial.settings).schedule.timezone).date) {
      queueMicrotask(async () => {
        try { await computeCommutes(latest.current).catch(fail); setBusy('Preparo il report di oggi'); await makeReport(await load()); await load(); }
        catch (e) { fail(e); } finally { setBusy(null); }
      });
    }
  }

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
