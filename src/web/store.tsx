import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { defaultSettings, settingsSchema, type Settings } from '../domain/settings.ts';
import { defaultPrefs, prefsSchema, type Prefs } from '../domain/prefs.ts';
import { evaluate } from '../domain/model.ts';
import { localParts } from '../domain/time.ts';
import type { Opportunity } from '../domain/types.ts';
import { computeCommutes as routeCommutes, saveDailyReport, type Place } from '../pipeline.ts';
import type { Backend, ServerState } from './backend.ts';
import { download } from './files.ts';
import { employerName } from './sieve.ts';
import { applyTrial, mergeTrial, type Trial } from './trial.ts';
import type { ApplicationStatus } from '../domain/types.ts';

export type { Place };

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
  /** Con `undoable` compare un avviso con «Annulla». Modifiche di fila con lo stesso `merge` si annullano in un colpo. */
  savePrefs(next: Prefs, undoable?: string, merge?: string): void;
  /** Le preferenze di questo istante, anche prima che la pagina si ridisegni. */
  currentPrefs(): Prefs;
  /** Annulla e Ripeti per disposizione e aspetto, come in un programma da scrivania. */
  undoPrefs(): void;
  redoPrefs(): void;
  canUndo: boolean;
  canRedo: boolean;
  /** Annota lo stato di una candidatura, con «Annulla». */
  logStatus(target: { opportunityId: string | null; employer: string; title: string }, status: ApplicationStatus, ok: string): Promise<boolean>;
  setStatusFor(o: Opportunity, status: ApplicationStatus): Promise<boolean>;
  /** Lo stesso stato a più annunci, con un solo avviso e un solo «Annulla». */
  logStatusMany(targets: { opportunityId: string | null; employer: string; title: string }[], status: ApplicationStatus, ok: string): Promise<boolean>;
  /** Più scritture di fila con un solo aggiornamento e un solo avviso. */
  actMany(calls: [string, unknown][], ok: string): Promise<boolean>;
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
    // la demo ha tragitti inventati e nessun servizio a cui chiederne altri
    if (backend.demo) return;
    await routeCommutes(backend.post.bind(backend), parseSettings(s.settings), s, {
      only, stop: () => cancelled.current, progress: (n, total) => setBusy(`Calcolo i tragitti (${n} di ${total})`),
    });
  }, [backend]);

  const makeReport = useCallback(async (s: ServerState) => {
    const cfg = parseSettings(s.settings);
    // il report di oggi già salvato: le sue proposte restano nella nuova versione
    const today = localParts(new Date(), cfg.schedule.timezone).date;
    const ref = s.reports.find((r) => r.localDate === today);
    await saveDailyReport(backend.post.bind(backend), cfg, s, ref ? await backend.report(ref.id) : null);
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

  // le scritture partono in fila: l'ultima scelta è sempre quella che resta salvata
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const writePrefs = (next: unknown) => {
    latest.current = { ...latest.current, prefs: next };
    setServer((s) => ({ ...s, prefs: next }));
    queue.current = queue.current.then(() => backend.post('aspetto', { prefs: next })).catch(fail);
  };
  const history = useRef<{ past: Prefs[]; future: Prefs[]; merge: string | null; at: number }>({ past: [], future: [], merge: null, at: 0 });
  const travel = (from: 'past' | 'future') => {
    const h = history.current;
    const next = h[from].pop();
    if (!next) return;
    h[from === 'past' ? 'future' : 'past'].push(parsePrefs(latest.current.prefs));
    h.merge = null;
    writePrefs(next);
    setNotice(null);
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
    savePrefs(next, undoable, merge) {
      const previous = parsePrefs(latest.current.prefs);
      if (JSON.stringify(previous) === JSON.stringify(next)) return;
      // aprire un'altra vista si salva, ma non è una modifica da annullare
      if (JSON.stringify({ ...previous, activeView: next.activeView }) === JSON.stringify(next)) { writePrefs(next); return; }
      const h = history.current;
      const same = !!merge && h.merge === merge && Date.now() - h.at < 4000;
      if (!same) { h.past.push(previous); if (h.past.length > 50) h.past.shift(); }
      h.future = [];
      h.merge = merge ?? null;
      h.at = Date.now();
      writePrefs(next);
      if (undoable) setNotice({ kind: 'ok', text: undoable, action: { label: 'Annulla', run: () => travel('past') } });
    },
    currentPrefs: () => parsePrefs(latest.current.prefs),
    undoPrefs: () => travel('past'),
    redoPrefs: () => travel('future'),
    canUndo: history.current.past.length > 0,
    canRedo: history.current.future.length > 0,
    logStatus: (target, status, ok) => value.logStatusMany([target], status, ok),
    async logStatusMany(targets, status, ok) {
      const before = new Set(latest.current.applications.map((a) => a.id));
      const tz = parseSettings(latest.current.settings).schedule.timezone;
      try {
        for (const target of targets) await backend.post('candidatura', { ...target, status, date: localParts(new Date(), tz).date, note: '' });
        const added = (await load()).applications.filter((a) => !before.has(a.id));
        setNotice({
          kind: 'ok', text: ok,
          action: added.length ? { label: 'Annulla', run: () => { void value.actMany(added.map((a) => ['candidatura-togli', { id: a.id }]), 'Annullato.'); } } : undefined,
        });
        return true;
      } catch (e) {
        // ciò che è già stato scritto si deve vedere
        await load().catch(() => {});
        fail(e); return false;
      }
    },
    async actMany(calls, ok) {
      try {
        for (const [action, body] of calls) await backend.post(action, body);
        await load();
        setNotice({ kind: 'ok', text: ok });
        return true;
      } catch (e) {
        await load().catch(() => {});
        fail(e); return false;
      }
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
