// Logica pura dei riquadri: filtri, raggruppamenti, conteggi e cose da fare.
// Legge gli esiti già decisi dalle regole in src/domain: qui non si giudica niente.
import { AGGREGATORS, isAggregator } from '../../domain/aggregators.ts';
import { classifySalary, effectiveSalary } from '../../domain/assess.ts';
import { normalizeEmployer } from '../../domain/employer.ts';
import type { StoredItem } from '../../domain/model.ts';
import type { Dimension, ListGroup, ListSort, Metric, Prefs, Widget, WidgetConfig } from '../../domain/prefs.ts';
import type { Settings } from '../../domain/settings.ts';
import { fold } from '../../domain/text.ts';
import { localParts } from '../../domain/time.ts';
import { SENT_STATUSES, type ApplicationEvent, type ApplicationStatus, type Opportunity } from '../../domain/types.ts';
import type { ReportRef, Run, Source } from '../backend.ts';
import { MESHES, byScore, employerName, isLive, placeName, stopOf, tidy, worstMinutes, type MeshId } from '../sieve.ts';

const today = (now: Date, timeZone: string): string => localParts(now, timeZone).date;
const localDay = (iso: string, timeZone: string): string => (Number.isNaN(Date.parse(iso)) ? '' : localParts(new Date(iso), timeZone).date);
export const webUrl = (url: string): string | null => (/^https?:\/\//i.test(url) ? url : null);

/* ---------- filtri e ordine dell'elenco ---------- */

export const officeDaysOf = (o: Opportunity): number | null =>
  o.overrides.officeDays ?? (o.extraction.officeDays.state === 'confirmed' ? o.extraction.officeDays.value : null);

/** La cifra più alta dichiarata, solo se è annua e nella tua valuta: altrimenti non si confronta. */
export function yearlyTop(o: Opportunity, currency: string): number | null {
  const s = effectiveSalary(o);
  return s && s.period === 'year' && s.currency === currency ? s.max ?? s.min ?? null : null;
}

/** I minuti del giorno peggiore per ogni verso che controlli; null se ne manca anche solo uno. */
function rides(o: Opportunity, c: Settings['commute']): number[] | null {
  if (officeDaysOf(o) === 0) return [0];
  const wanted = (['outbound', 'inbound'] as const).filter((d) => c[d].enabled);
  const minutes = wanted.map((d) => worstMinutes(o, d));
  return c.enabled && wanted.length && minutes.every((m) => m != null) ? (minutes as number[]) : null;
}

export type ListFilters = Pick<WidgetConfig, 'text' | 'minSalary' | 'maxMinutes' | 'remoteOnly'>;

export function matchesFilters(o: Opportunity, f: ListFilters, settings: Settings): boolean {
  const needle = fold(f.text);
  if (needle && !fold([o.listing.title, employerName(o), placeName(o)].join(' ')).includes(needle)) return false;
  if (f.minSalary != null) {
    const top = yearlyTop(o, settings.compensation.currency);
    if (top == null || top < f.minSalary) return false;
  }
  if (f.maxMinutes != null) {
    const r = rides(o, settings.commute);
    if (!r || Math.max(...r) > f.maxMinutes) return false;
  }
  return !f.remoteOnly || officeDaysOf(o) === 0;
}

export const inGroup = (o: Opportunity, group: ListGroup): boolean => {
  switch (group) {
    case 'vive': return isLive(o);
    case 'confermate': return isLive(o) && o.assessment.group === 'confirmed';
    case 'chiarire': return isLive(o) && o.assessment.group === 'clarify';
    case 'scartate': return o.assessment.group === 'excluded';
    case 'tutte': return true;
  }
};

const published = (o: Opportunity): number => Date.parse(o.listing.publishedAt ?? o.firstSeenAt) || 0;
/** Confronto in cui chi non ha il dato va in fondo, sia in salita sia in discesa. */
const known = (a: number | null, b: number | null, direction: 1 | -1): number =>
  a == null || b == null ? Number(a == null) - Number(b == null) : (a - b) * direction;

export function sortOpportunities(list: Opportunity[], sort: ListSort, settings: Settings): Opportunity[] {
  const ride = (o: Opportunity) => rides(o, settings.commute)?.reduce((a, b) => a + b, 0) ?? null;
  const top = (o: Opportunity) => yearlyTop(o, settings.compensation.currency);
  return [...list].sort((a, b) => {
    switch (sort) {
      case 'punteggio': return byScore(a, b);
      case 'recenti': return published(b) - published(a) || byScore(a, b);
      case 'ral': return known(top(a), top(b), -1) || byScore(a, b);
      case 'tragitto': return known(ride(a), ride(b), 1) || byScore(a, b);
    }
  });
}

export const listFor = (opportunities: Opportunity[], config: WidgetConfig, settings: Settings): Opportunity[] =>
  sortOpportunities(opportunities.filter((o) => inGroup(o, config.group) && matchesFilters(o, config, settings)), config.sort, settings);

export const hasFilters = (f: ListFilters): boolean => !!f.text.trim() || f.minSalary != null || f.maxMinutes != null || f.remoteOnly;
export const NO_FILTERS: ListFilters = { text: '', minSalary: null, maxMinutes: null, remoteOnly: false };

/* ---------- confermate e da chiarire ---------- */

const CLARIFY_LABEL: Record<string, string> = {
  salary: 'Stipendio', workMode: 'Giorni in ufficio', commute: 'Tragitto', blacklist: 'Chi è il datore', location: 'Sede',
  contract: 'Contratto', applied: 'Candidature', advancement: 'Crescita', role: 'Ruolo',
};
/** Che cosa manca a un annuncio, secondo le maglie che chiedono un chiarimento. */
export const openQuestions = (o: Opportunity): { id: string; label: string }[] =>
  o.assessment.gates.filter((g) => g.state !== 'pass' && g.action === 'clarify').map((g) => ({ id: g.id, label: CLARIFY_LABEL[g.id] ?? g.label }));

export const updatedSinceReport = (o: Opportunity): Opportunity['changes'] =>
  (o.reportedAt ? o.changes.filter((c) => c.at > o.reportedAt!) : []);

/* ---------- candidature ---------- */

export interface ApplicationRow {
  key: string;
  /** L'ultimo stato annotato. */
  current: ApplicationEvent;
  /** Risulta inviata almeno una volta. */
  sent: boolean;
  opportunityId: string | null;
}

/** Una riga per candidatura (stesso datore e ruolo), dalla più recente. */
export function applicationRows(events: ApplicationEvent[]): ApplicationRow[] {
  const groups = new Map<string, ApplicationEvent[]>();
  const newest = [...events].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || Number(b.id) - Number(a.id));
  for (const e of newest) {
    const key = `${normalizeEmployer(e.employer) || fold(e.employer)}|${fold(e.title)}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups].map(([key, list]) => ({
    key, current: list[0]!, sent: list.some((e) => SENT_STATUSES.includes(e.status)),
    opportunityId: list.find((e) => e.opportunityId)?.opportunityId ?? null,
  }));
}

/* ---------- numeri ---------- */

export interface MetricInput {
  opportunities: Opportunity[];
  applications: ApplicationEvent[];
  sources: Source[];
  settings: Settings;
  now?: Date;
}
export interface MetricValue {
  id: Metric;
  value: number;
  /** Solo per l'obiettivo: il traguardo. */
  of?: number;
  hint: string;
  /** Pagina con l'elenco corrispondente; null se l'elenco si apre lì sotto. */
  href: string | null;
}

export const newToday = (opportunities: Opportunity[], timeZone: string, now = new Date()): Opportunity[] =>
  opportunities.filter((o) => localDay(o.firstSeenAt, timeZone) === today(now, timeZone)).sort(byScore);

export function metricValue(id: Metric, x: MetricInput): MetricValue {
  const count = (group: ListGroup) => x.opportunities.filter((o) => inGroup(o, group)).length;
  const rows = () => applicationRows(x.applications);
  switch (id) {
    case 'confermate': return { id, value: count('confermate'), hint: 'superano i tuoi criteri', href: '#/annunci?gruppo=confirmed' };
    case 'chiarire': return { id, value: count('chiarire'), hint: 'manca un dato', href: '#/annunci?gruppo=clarify' };
    case 'scartate': return { id, value: count('scartate'), hint: 'fermate dai criteri', href: '#/annunci?gruppo=excluded' };
    case 'nuove': return { id, value: newToday(x.opportunities, x.settings.schedule.timezone, x.now).length, hint: 'raccolte oggi', href: null };
    case 'raccolte': return { id, value: x.opportunities.length, hint: 'in archivio', href: '#/annunci?gruppo=all' };
    case 'inviate': return { id, value: rows().filter((r) => r.sent).length, hint: 'annotate come inviate', href: '#/candidature' };
    case 'colloqui': return { id, value: rows().filter((r) => r.current.status === 'interview').length, hint: 'in corso', href: '#/candidature' };
    case 'obiettivo': {
      const value = count('confermate'), of = x.settings.search.dailyTarget;
      return { id, value, of, hint: value >= of ? 'obiettivo raggiunto' : `ne ${of - value === 1 ? 'manca 1' : `mancano ${of - value}`}`, href: '#/annunci?gruppo=confirmed' };
    }
    case 'fonti': {
      const on = x.sources.filter((s) => s.enabled);
      const broken = on.filter((s) => s.result === 'errore').length;
      return { id, value: on.length, hint: broken ? `${broken} non ${broken === 1 ? 'risponde' : 'rispondono'}` : on.length ? 'nessun errore' : 'nessuna accesa', href: '#/fonti' };
    }
  }
}

/* ---------- grafici ---------- */

export interface Bar { key: string; label: string; items: Opportunity[] }

const PROVIDER_LABEL: Record<string, string> = {
  greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', smartrecruiters: 'SmartRecruiters', page: 'Pagine aggiunte a mano', manual: 'Scritti a mano',
};
/** Il nome della fonte di ogni annuncio: quello che le hai dato, altrimenti da dove viene. */
export function sourceNames(items: StoredItem[], sources: Source[]): (o: Opportunity) => string {
  const byItem = new Map(items.map((i) => [i.id, sources.find((s) => s.id === i.sourceId)?.name]));
  return (o) => {
    const p = o.listing.provider;
    return byItem.get(o.id) ?? (isAggregator(p) ? AGGREGATORS[p].name : PROVIDER_LABEL[p] ?? p);
  };
}

/** Il motivo di scarto detto come motivo, non come requisito. */
export const REASON_LABEL: Record<MeshId, string> = {
  aperti: 'Apertura non confermata', datore: 'Datore', inviate: 'Già inviate o archiviate', ruolo: 'Ruolo',
  ral: 'Stipendio', lavoro: 'Ufficio, contratto o sede', tragitto: 'Tragitto', altro: 'Altri criteri',
};

const BANDS = [30_000, 40_000, 50_000, 60_000];
const thousands = (n: number) => n.toLocaleString('it-IT', { useGrouping: 'always' });
/** Ogni fascia comprende il suo estremo alto: chi arriva a 50.000 sta in «40.000–50.000». */
const bandLabel = (i: number) => (i === 0 ? `Fino a ${thousands(BANDS[0]!)}` : i === BANDS.length ? `Oltre ${thousands(BANDS[i - 1]!)}` : `${thousands(BANDS[i - 1]!)}–${thousands(BANDS[i]!)}`);

function collect(list: Opportunity[], of: (o: Opportunity) => [key: string, label: string]): Map<string, Bar> {
  const bars = new Map<string, Bar>();
  for (const o of list) {
    const [key, label] = of(o);
    const bar = bars.get(key) ?? { key, label, items: [] };
    bar.items.push(o);
    bars.set(key, bar);
  }
  return bars;
}
const bySize = (a: Bar, b: Bar) => b.items.length - a.items.length || a.label.localeCompare(b.label, 'it');
/** Oltre il limite le voci più piccole si sommano: nessun annuncio sparisce dal conto. */
function capBars(bars: Bar[], limit: number): Bar[] {
  if (bars.length <= limit) return bars;
  const kept = bars.slice(0, Math.max(0, limit - 1));
  const rest = bars.slice(kept.length);
  return [...kept, { key: 'resto', label: `Altre ${rest.length} voci`, items: rest.flatMap((b) => b.items) }];
}

export interface ChartContext { settings: Settings; limit: number; sourceName: (o: Opportunity) => string }

export function chartBars(opportunities: Opportunity[], dimension: Dimension, ctx: ChartContext): Bar[] {
  const list = [...opportunities].sort(byScore);
  const { settings, limit } = ctx;
  switch (dimension) {
    case 'motivo': {
      const stopped = list.filter((o) => stopOf(o));
      return capBars([...collect(stopped, (o) => { const m = stopOf(o)!.mesh; return [m, REASON_LABEL[m]]; }).values()].sort(bySize), limit);
    }
    case 'sede':
      return capBars([...collect(list, (o) => {
        const place = placeName(o);
        return [fold(place), place.charAt(0).toUpperCase() + place.slice(1)];
      }).values()].sort(bySize), limit);
    case 'fonte':
      return capBars([...collect(list, (o) => { const n = ctx.sourceName(o); return [n, n]; }).values()].sort(bySize), limit);
    case 'ral': {
      const bars = collect(list, (o) => {
        const c = settings.compensation;
        const top = yearlyTop(o, c.currency);
        if (top != null) { const i = BANDS.filter((b) => top > b).length; return [`fascia-${i}`, bandLabel(i)]; }
        return classifySalary(effectiveSalary(o), c) === 'undisclosed' ? ['nessuna', 'Non dichiarata'] : ['altra', 'Non confrontabile'];
      });
      // le fasce vanno in ordine di cifra, comprese quelle vuote in mezzo
      const used = [...bars.keys()].filter((k) => k.startsWith('fascia-')).map((k) => Number(k.slice(7)));
      const ordered: Bar[] = [];
      for (let i = Math.min(...used); used.length && i <= Math.max(...used); i++) ordered.push(bars.get(`fascia-${i}`) ?? { key: `fascia-${i}`, label: bandLabel(i), items: [] });
      return [...ordered, ...['altra', 'nessuna'].flatMap((k) => bars.get(k) ?? [])];
    }
    case 'giorni': {
      const bars = collect(list, (o) => {
        const n = officeDaysOf(o);
        return n == null ? ['ignoto', 'Da verificare'] : [String(n), n === 0 ? 'Da remoto' : n === 1 ? '1 giorno' : `${n} giorni`];
      });
      return [...bars.values()].sort((a, b) => (a.key === 'ignoto' ? 1 : b.key === 'ignoto' ? -1 : Number(a.key) - Number(b.key)));
    }
    case 'arrivo': {
      const tz = settings.schedule.timezone;
      const label = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      const days = [...collect(list, (o) => { const d = localDay(o.firstSeenAt, tz); return [d, label(d)]; }).values()].sort((a, b) => b.key.localeCompare(a.key));
      if (days.length <= limit) return days;
      const kept = days.slice(0, Math.max(0, limit - 1));
      return [...kept, { key: 'prima', label: 'Giorni precedenti', items: days.slice(kept.length).flatMap((b) => b.items) }];
    }
  }
}

/** I motivi per cui un annuncio si ferma, in una riga, con l'estratto se c'è. */
export function stopReason(o: Opportunity): { reason: string; excerpt: string | null } | null {
  const stop = stopOf(o);
  return stop && { reason: tidy(stop.gates.map((g) => g.reason).join('; ')), excerpt: stop.gates.find((g) => g.excerpt)?.excerpt ?? null };
}
export const meshOrder = (bars: Bar[]): Bar[] => [...bars].sort((a, b) => MESHES.findIndex((m) => m.id === a.key) - MESHES.findIndex((m) => m.id === b.key));

/* ---------- da fare ---------- */

export interface Target { opportunityId: string | null; employer: string; title: string }
export type TodoAction =
  | { kind: 'link'; href: string; label: string }
  | { kind: 'external'; href: string; label: string }
  | { kind: 'search' | 'report'; label: string; off?: string }
  | { kind: 'recheck' | 'commute'; id: string; label: string; off?: string }
  | { kind: 'status'; status: ApplicationStatus; target: Target; label: string };

export type TodoType = 'setup' | 'problem' | 'send' | 'verify' | 'decide' | 'clarify' | 'followup' | 'report';
export const TODO_AREAS = { sistemare: 'Da sistemare', candidature: 'Candidature', annunci: 'Annunci' } as const;
export type TodoArea = keyof typeof TODO_AREAS;
export const TODO_AREA: Record<TodoType, TodoArea> = {
  setup: 'sistemare', problem: 'sistemare', report: 'sistemare', send: 'candidature', decide: 'candidature', followup: 'candidature', verify: 'annunci', clarify: 'annunci',
};
const TODO_ORDER: TodoType[] = ['setup', 'problem', 'send', 'verify', 'decide', 'clarify', 'followup', 'report'];

export interface Todo {
  id: string; type: TodoType; title: string; detail: string; actions: TodoAction[];
  /** Da dove viene l'annuncio di cui si parla: gli aggregatori vanno nominati. */
  provider?: string;
}

export interface TodoInput {
  /** Annunci giudicati con i criteri salvati: le prove non creano cose da fare. */
  opportunities: Opportunity[];
  applications: ApplicationEvent[];
  sources: Source[];
  reports: ReportRef[];
  run: Run | null;
  settings: Settings;
  settingsVersion: number;
  demo: boolean;
  now?: Date;
}

const CLARIFY_TITLE: [gate: string, title: string][] = [
  ['salary', 'Chiarisci lo stipendio'], ['workMode', 'Chiarisci i giorni in ufficio'], ['blacklist', 'Scopri chi è il datore'],
  ['location', 'Conferma la sede'], ['contract', 'Chiarisci il contratto'], ['applied', 'Controlla se ti eri già candidato'], ['commute', 'Controlla il tragitto'],
];

export function todos(x: TodoInput): Todo[] {
  const out: (Todo & { score: number })[] = [];
  const add = (type: TodoType, id: string, title: string, detail: string, actions: TodoAction[], o?: Opportunity) =>
    out.push({ id, type, title, detail, actions, score: o?.assessment.score ?? 0, provider: o?.listing.provider });
  const now = x.now ?? new Date();
  const s = x.settings;
  const searchOff = x.demo ? 'Nella demo la ricerca è disattivata' : undefined;
  const commuteOff = x.demo ? 'Nella demo i tragitti sono inventati' : undefined;

  if (x.settingsVersion === 0) add('setup', 'criteri', 'Scrivi i tuoi criteri', 'Senza criteri nessun annuncio viene giudicato su misura.', [{ kind: 'link', href: '#/criteri', label: 'Apri i criteri' }]);
  if (!x.sources.length && !x.opportunities.length) add('setup', 'fonti', 'Aggiungi una fonte', 'Le bacheche delle aziende che ti interessano.', [{ kind: 'link', href: '#/fonti', label: 'Aggiungi una fonte' }]);
  else if (x.sources.some((f) => f.enabled) && !x.run) add('setup', 'prima-ricerca', 'Fai la prima ricerca', 'Le fonti sono pronte.', [{ kind: 'search', label: 'Cerca adesso', off: searchOff }]);
  if (s.commute.enabled && s.commute.originLat == null) add('setup', 'partenza', 'Imposta da dove parti', 'Il controllo del tragitto è acceso ma manca la partenza.', [{ kind: 'link', href: '#/criteri/tragitto', label: 'Imposta la partenza' }]);

  const broken = x.sources.filter((f) => f.enabled && f.result === 'errore');
  for (const f of broken) add('problem', `fonte-${f.id}`, `«${f.name}» non ha risposto`, f.message ?? 'Controlla il codice della bacheca.', [{ kind: 'link', href: '#/fonti', label: 'Controlla la fonte' }]);
  if (x.run && (x.run.status === 'failed' || x.run.status === 'partial')) {
    add('problem', 'ricerca', x.run.status === 'failed' ? "L'ultima ricerca non è riuscita" : "L'ultima ricerca è incompleta",
      'Non significa che non ci siano annunci.', [{ kind: 'search', label: 'Ripeti la ricerca', off: searchOff }]);
  }

  const byId = new Map(x.opportunities.map((o) => [o.id, o]));
  const rows = applicationRows(x.applications);
  for (const r of rows) {
    const o = r.opportunityId ? byId.get(r.opportunityId) : undefined;
    const a = r.current;
    const target: Target = { opportunityId: o?.id ?? null, employer: a.employer, title: a.title };
    const what = [a.title, a.employer].filter(Boolean).join(', ');
    const sheet: TodoAction[] = o ? [{ kind: 'link', href: `#/annuncio/${o.id}`, label: 'Apri la scheda' }] : [{ kind: 'link', href: '#/candidature', label: 'Apri le candidature' }];
    if (a.status === 'interview') { add('followup', `cand-${r.key}`, 'Colloquio in corso: annota com\u2019è andato', what, [{ kind: 'link', href: '#/candidature', label: 'Aggiorna lo stato' }], o); continue; }
    if (r.sent || !(['saved', 'considering', 'drafting', 'ready'] as ApplicationStatus[]).includes(a.status)) continue;
    if (o?.assessment.gates.some((g) => g.id === 'open' && g.state === 'fail')) {
      add('decide', `cand-${r.key}`, 'Annuncio chiuso: archivialo', what, [{ kind: 'status', status: 'archived', target, label: 'Archivia' }, ...sheet], o);
      continue;
    }
    const url = o && webUrl(o.listing.url);
    const sent: TodoAction = { kind: 'status', status: 'applied', target, label: 'L\u2019ho inviata' };
    if (a.status === 'ready') {
      add('send', `cand-${r.key}`, 'Invia la candidatura pronta', `${what}. La invii tu: Vaglio non manda niente.`,
        [...(url ? [{ kind: 'external', href: url, label: 'Apri l\u2019annuncio' } as const] : sheet), sent], o);
    } else {
      add('decide', `cand-${r.key}`, a.status === 'drafting' ? 'Finisci di preparare la candidatura' : 'Decidi se candidarti', what, [...sheet, sent], o);
    }
  }

  for (const o of x.opportunities) {
    if (o.applicationStatus === 'archived') continue;
    const what = `${o.listing.title}, ${employerName(o)}`;
    const sheet: TodoAction = { kind: 'link', href: `#/annuncio/${o.id}`, label: 'Apri la scheda' };
    if (o.assessment.group === 'unverifiable') {
      const off = x.demo ? 'Nella demo non ci sono pagine da ricontrollare'
        : isAggregator(o.listing.provider) ? 'È una pista: cerca la pagina del datore e aggiungila'
          : webUrl(o.listing.url) ? undefined : 'Non c\u2019è un link da ricontrollare';
      add('verify', `annuncio-${o.id}`, 'Controlla se è ancora aperto', what, [{ kind: 'recheck', id: o.id, label: 'Ricontrolla', off }, sheet], o);
      continue;
    }
    if (!isLive(o)) continue;
    if (o.assessment.group === 'confirmed') {
      if (!o.applicationStatus) {
        add('decide', `annuncio-${o.id}`, 'Confermata: salvala o candidati', what,
          [{ kind: 'status', status: 'saved', target: { opportunityId: o.id, employer: employerName(o), title: o.listing.title }, label: 'Salva' }, sheet], o);
      }
      continue;
    }
    const open = openQuestions(o).map((q) => q.id);
    const title = CLARIFY_TITLE.find(([gate]) => open.includes(gate))?.[1] ?? 'Chiarisci i dubbi';
    const actions: TodoAction[] = [sheet];
    if (open.includes('commute') && !o.commute && s.commute.originLat != null) actions.unshift({ kind: 'commute', id: o.id, label: 'Calcola il tragitto', off: commuteOff });
    add('clarify', `annuncio-${o.id}`, title, `${what}. ${tidy(o.assessment.reasons.slice(0, 3).join('; '))}`, actions, o);
  }

  const day = today(now, s.schedule.timezone);
  if (x.opportunities.some(isLive) && !x.reports.some((r) => r.localDate === day)) {
    add('report', 'report', 'Prepara il report di oggi', 'La fotografia di ciò che è passato e di ciò che resta da chiarire.', [{ kind: 'report', label: 'Prepara il report' }]);
  }

  return out
    .sort((a, b) => TODO_ORDER.indexOf(a.type) - TODO_ORDER.indexOf(b.type) || b.score - a.score || a.id.localeCompare(b.id))
    .map(({ score: _, ...t }) => t);
}

/* ---------- nota ---------- */

/** Scrive il testo nella nota di una vista precisa, anche se nel frattempo se ne è aperta un'altra. */
export function withNote(prefs: Prefs, viewId: string, widgetId: string, note: string): Prefs {
  const patch = (w: Widget): Widget => (w.id === widgetId ? { ...w, config: { ...w.config, note } } : w);
  return { ...prefs, views: prefs.views.map((v) => (v.id === viewId ? { ...v, widgets: v.widgets.map(patch) } : v)) };
}
