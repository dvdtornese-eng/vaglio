// Analisi delle ricerche: conta solo ciò che è archiviato, con le stesse regole che giudicano gli annunci.
import { effectiveEmployer, effectiveSalary } from './assess.ts';
import { blockers, evaluate, type StoredItem } from './model.ts';
import type { Settings } from './settings.ts';
import { addDays, localParts } from './time.ts';
import { SENT_STATUSES, type ApplicationEvent, type ContractKind, type Gate, type Group, type Opportunity, type Salary } from './types.ts';

export interface CriterionStop {
  /** Id della regola in assess: vacancy, open, blacklist, applied, role, advancement, salary, workMode, contract, location, commute. */
  id: string;
  label: string;
  /** Annunci che questa regola ferma (lo stesso annuncio può essere fermato da più regole). */
  stops: number;
  /** Annunci fermati soltanto da questa regola. */
  only: number;
  /** Annunci non fermati, da chiarire anche per questa regola. */
  asks: number;
}

/** Un valore più largo per un criterio, ricalcolato su tutti gli annunci archiviati. */
export interface Scenario {
  id: string;
  /** Id della regola allentata (vedi CriterionStop.id). */
  criterion: string;
  label: string;
  /** Il cambio in parole: «da 40.000 a 38.000 EUR». */
  detail: string;
  /** Lo stesso cambio come modifica di «Prova i criteri», se si può provare lì. Chiavi di web/trial.ts. */
  trial: { outMax?: number; inMax?: number; walk?: number; targetMin?: number | null; officeDays?: number | null; match?: 'exact' | 'at_most' } | null;
  /** Annunci che da fuori diventano confermati o da chiarire. */
  gained: string[];
  /** Annunci che da «da chiarire» diventano confermati. */
  promoted: string[];
  /** Confermati e da chiarire in gioco con il criterio allentato. */
  confirmed: number;
  clarify: number;
}

export interface Overview { total: number; confirmed: number; clarify: number; excluded: number; unverifiable: number; sent: number }
/** Dati decisivi che gli annunci non dicono. */
export interface Missing { id: 'salary' | 'workMode' | 'contract' | 'location' | 'employer' | 'publishedAt'; label: string; count: number; of: number }
export interface SourceYield { id: string; label: string; total: number; confirmed: number; clarify: number; excluded: number; unverifiable: number }
export interface SalaryView {
  currency: string;
  declared: number;
  undeclared: number;
  /** Dichiarate ma non annue o in altra valuta: fuori dal grafico. */
  notComparable: number;
  /** Fasce contigue sull'estremo alto dichiarato (o quello basso se l'alto manca). */
  bins: { from: number; to: number; count: number }[];
  target: number | null;
  floor: number | null;
}
export interface Analysis {
  overview: Overview;
  stops: CriterionStop[];
  missing: Missing[];
  sources: SourceYield[];
  salary: SalaryView;
  /** Annunci visti per la prima volta, per giorno locale, senza buchi, al massimo gli ultimi 30 giorni. */
  arrivals: { date: string; count: number }[];
}

export interface AnalysisInput {
  items: StoredItem[];
  settings: Settings;
  settingsVersion: number;
  applications: ApplicationEvent[];
  sources: { id: string; name: string }[];
  now?: Date;
}

const wasSent = (o: Opportunity): boolean => o.applicationStatus != null && SENT_STATUSES.includes(o.applicationStatus);

/** Confermata o da chiarire, non inviata e non archiviata. */
export const inPlay = (o: Opportunity): o is Opportunity & { assessment: { group: Extract<Group, 'confirmed' | 'clarify'> } } =>
  (o.assessment.group === 'confirmed' || o.assessment.group === 'clarify') && o.applicationStatus !== 'archived' && !wasSent(o);

export function criterionStops(opportunities: Opportunity[]): CriterionStop[] {
  const rows = new Map<string, CriterionStop>();
  const row = (g: Gate): CriterionStop => {
    let r = rows.get(g.id);
    if (!r) rows.set(g.id, (r = { id: g.id, label: g.label, stops: 0, only: 0, asks: 0 }));
    return r;
  };
  for (const o of opportunities) {
    const stopping = blockers(o);
    for (const g of stopping) {
      const r = row(g);
      r.stops++;
      if (stopping.every((x) => x.id === g.id)) r.only++;
    }
    if (o.assessment.group !== 'clarify') continue;
    for (const g of o.assessment.gates) if (g.state !== 'pass' && g.action === 'clarify') row(g).asks++;
  }
  return [...rows.values()].sort((a, b) => b.stops - a.stops || b.asks - a.asks);
}

const officeDaysStated = (o: Opportunity): boolean => {
  const { officeDays, remoteDays, workLabel } = o.extraction;
  if (o.overrides.officeDays != null || (officeDays.state === 'confirmed' && officeDays.value != null)) return true;
  // da remoto del tutto: non ci sono giorni in ufficio da dire
  return workLabel === 'full_remote' || (remoteDays.state === 'confirmed' && remoteDays.value === 5);
};

const undisclosed = (s: Salary | null): s is null => !s || (s.min == null && s.max == null);

const MISSING: { id: Missing['id']; label: string; is: (o: Opportunity) => boolean }[] = [
  { id: 'salary', label: 'RAL', is: (o) => undisclosed(effectiveSalary(o)) },
  { id: 'workMode', label: 'Giorni in ufficio', is: (o) => !officeDaysStated(o) },
  { id: 'contract', label: 'Contratto', is: (o) => !(o.overrides.contract ?? o.extraction.contract.value) },
  { id: 'location', label: 'Sede', is: (o) => !(o.overrides.location ?? o.listing.location) },
  { id: 'employer', label: 'Datore', is: (o) => !effectiveEmployer(o) },
  { id: 'publishedAt', label: 'Data di pubblicazione', is: (o) => !o.listing.publishedAt },
];

/** Annunci incollati o di una fonte che non c'è più. */
const BY_HAND = { id: 'manuale', label: 'Aggiunti a mano' };

function sourceYields(items: StoredItem[], opportunities: Opportunity[], sources: AnalysisInput['sources']): SourceYield[] {
  const names = new Map(sources.map((s) => [s.id, s.name]));
  const rows = new Map<string, SourceYield>();
  // evaluate restituisce gli annunci nello stesso ordine in cui li riceve
  opportunities.forEach((o, i) => {
    const sourceId = items[i]!.sourceId;
    const name = sourceId == null ? undefined : names.get(sourceId);
    const { id, label } = name === undefined ? BY_HAND : { id: sourceId!, label: name };
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { id, label, total: 0, confirmed: 0, clarify: 0, excluded: 0, unverifiable: 0 }));
    r.total++;
    r[o.assessment.group]++;
  });
  return [...rows.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'it'));
}

const MAX_BINS = 10;

/** Fasce [from, to) di larghezza tonda: 5.000, 10.000, 20.000, 50.000 e così via. */
function salaryBins(values: number[]): SalaryView['bins'] {
  if (!values.length) return [];
  const low = Math.min(...values);
  const high = Math.max(...values);
  let width = 5_000;
  while (Math.floor(high / width) - Math.floor(low / width) >= MAX_BINS) width *= String(width).startsWith('2') ? 2.5 : 2;
  const first = Math.floor(low / width) * width;
  return Array.from({ length: Math.floor(high / width) - Math.floor(low / width) + 1 }, (_, i) => {
    const from = first + i * width;
    return { from, to: from + width, count: values.filter((v) => v >= from && v < from + width).length };
  });
}

function salaryView(opportunities: Opportunity[], c: Settings['compensation']): SalaryView {
  const declared = opportunities.map(effectiveSalary).filter((s): s is Salary => !undisclosed(s));
  const comparable = declared.filter((s) => s.period === 'year' && s.currency === c.currency);
  return {
    currency: c.currency,
    declared: declared.length,
    undeclared: opportunities.length - declared.length,
    notComparable: declared.length - comparable.length,
    bins: salaryBins(comparable.map((s) => (s.max ?? s.min)!)),
    target: c.targetMin,
    floor: c.hardFloor,
  };
}

const ARRIVAL_DAYS = 30;

function arrivalsByDay(opportunities: Opportunity[], timeZone: string, now: Date): Analysis['arrivals'] {
  if (!opportunities.length) return [];
  const day = (at: Date) => localParts(at, timeZone).date;
  const today = day(now);
  const counts = new Map<string, number>();
  let start = today;
  for (const o of opportunities) {
    const date = day(new Date(o.firstSeenAt));
    counts.set(date, (counts.get(date) ?? 0) + 1);
    if (date < start) start = date;
  }
  const oldest = addDays(today, 1 - ARRIVAL_DAYS);
  const out: Analysis['arrivals'] = [];
  for (let date = start < oldest ? oldest : start; date <= today; date = addDays(date, 1)) out.push({ date, count: counts.get(date) ?? 0 });
  return out;
}

export function analyze(input: AnalysisInput): Analysis {
  const { items, settings, now = new Date() } = input;
  const opportunities = evaluate(items, settings, input.settingsVersion, input.applications, now);
  const inGroup = (g: Group) => opportunities.filter((o) => o.assessment.group === g).length;
  return {
    overview: {
      total: opportunities.length,
      confirmed: inGroup('confirmed'),
      clarify: inGroup('clarify'),
      excluded: inGroup('excluded'),
      unverifiable: inGroup('unverifiable'),
      sent: opportunities.filter(wasSent).length,
    },
    stops: criterionStops(opportunities),
    missing: MISSING.map(({ id, label, is }) => ({ id, label, count: opportunities.filter(is).length, of: opportunities.length })),
    sources: sourceYields(items, opportunities, input.sources),
    salary: salaryView(opportunities, settings.compensation),
    arrivals: arrivalsByDay(opportunities, settings.schedule.timezone, now),
  };
}

type Loosening = Pick<Scenario, 'id' | 'criterion' | 'label' | 'detail' | 'trial'> & { settings: Settings };

const CONTRACT_NAME: Record<ContractKind, string> = {
  permanent: 'tempo indeterminato', fixed_term: 'tempo determinato', freelance: 'partita IVA', internship: 'stage',
};
const DIRECTION_NAME = { outbound: 'andata', inbound: 'ritorno' } as const;
const number = (n: number) => n.toLocaleString('it-IT', { useGrouping: 'always' });
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** I criteri allentati di un passo. Blacklist e scadenza della verifica non si toccano mai. */
function loosenings(s: Settings): Loosening[] {
  const out: Loosening[] = [];
  const { compensation: pay, commute, workMode, contract, location, search } = s;

  if (pay.targetMin != null) {
    for (const step of [2_000, 5_000, 10_000]) {
      const targetMin = pay.targetMin - step;
      // scendere sotto il minimo assoluto non avrebbe senso
      if (targetMin <= 0 || targetMin < (pay.hardFloor ?? 0)) continue;
      out.push({
        id: `salary-${step}`, criterion: 'salary', label: `RAL minima più bassa di ${number(step)}`,
        detail: `da ${number(pay.targetMin)} a ${number(targetMin)} ${pay.currency}`,
        trial: { targetMin }, settings: { ...s, compensation: { ...pay, targetMin } },
      });
    }
  }

  if (commute.enabled) {
    const directions = (['outbound', 'inbound'] as const).filter((d) => commute[d].enabled);
    for (const step of [10, 20, 30]) {
      // 300 e 180 sono i massimi ammessi dalle impostazioni
      if (!directions.length || directions.some((d) => commute[d].maxMinutes + step > 300)) continue;
      const next = { ...commute, outbound: { ...commute.outbound }, inbound: { ...commute.inbound } };
      const trial: NonNullable<Scenario['trial']> = {};
      for (const d of directions) {
        next[d].maxMinutes += step;
        trial[d === 'outbound' ? 'outMax' : 'inMax'] = next[d].maxMinutes;
      }
      out.push({
        id: `commute-${step}`, criterion: 'commute',
        label: `${capitalized(directions.map((d) => DIRECTION_NAME[d]).join(' e '))}: ${step} minuti in più`,
        detail: directions.map((d) => `${DIRECTION_NAME[d]} da ${commute[d].maxMinutes} a ${next[d].maxMinutes} min`).join(', '),
        trial, settings: { ...s, commute: next },
      });
    }
    const walk = commute.maxWalkTotalMinutes + 10;
    if (walk <= 180) {
      out.push({
        id: 'walk-10', criterion: 'commute', label: '10 minuti a piedi in più',
        detail: `da ${commute.maxWalkTotalMinutes} a ${walk} min a piedi in tutto`,
        trial: { walk }, settings: { ...s, commute: { ...commute, maxWalkTotalMinutes: walk } },
      });
    }
  }

  const days = workMode.officeDays;
  if (days != null) {
    const from = workMode.match === 'exact' ? `da esattamente ${days}` : `da al massimo ${days}`;
    const atMost = (officeDays: number): Settings => ({ ...s, workMode: { ...workMode, officeDays, match: 'at_most' } });
    if (workMode.match === 'exact' && days > 0) {
      out.push({
        id: 'office-at-most', criterion: 'workMode', label: 'Anche meno giorni in ufficio',
        detail: `${from} a al massimo ${days}`, trial: { match: 'at_most' }, settings: atMost(days),
      });
    }
    if (days < 5) {
      out.push({
        id: 'office-more', criterion: 'workMode', label: 'Un giorno in più in ufficio',
        detail: `${from} a al massimo ${days + 1}`,
        trial: workMode.match === 'exact' ? { officeDays: days + 1, match: 'at_most' } : { officeDays: days + 1 },
        settings: atMost(days + 1),
      });
    }
  }

  const accepted = contract.accepted.map((k) => CONTRACT_NAME[k]).join(', ') || 'nessuno';
  for (const kind of Object.keys(CONTRACT_NAME) as ContractKind[]) {
    if (contract.accepted.includes(kind)) continue;
    out.push({
      id: `contract-${kind}`, criterion: 'contract', label: `Accetta anche: ${CONTRACT_NAME[kind]}`,
      detail: `da ${accepted} a ${[...contract.accepted, kind].map((k) => CONTRACT_NAME[k]).join(', ')}`,
      trial: null, settings: { ...s, contract: { ...contract, accepted: [...contract.accepted, kind] } },
    });
  }

  if (location.accepted.length) {
    out.push({
      id: 'location-any', criterion: 'location', label: 'Qualsiasi sede',
      detail: `da ${location.accepted.join(', ')} a qualsiasi sede`,
      trial: null, settings: { ...s, location: { ...location, accepted: [] } },
    });
  }

  if (search.minAdvancementSignals > 0) {
    out.push({
      id: 'advancement-none', criterion: 'advancement', label: 'Anche ruoli senza segnali di crescita',
      detail: `segnali di crescita richiesti: da ${search.minAdvancementSignals} a nessuno`,
      trial: null, settings: { ...s, search: { ...search, minAdvancementSignals: 0 } },
    });
  }

  if (search.roleKeywords.length && search.onIrrelevant === 'exclude') {
    out.push({
      id: 'role-any-title', criterion: 'role', label: 'Anche titoli diversi dai ruoli cercati',
      detail: 'titoli che non corrispondono: da escludere a da chiarire',
      trial: null, settings: { ...s, search: { ...search, onIrrelevant: 'clarify' } },
    });
  }

  return out;
}

/** Solo le prove che hanno senso con i criteri di adesso, ordinate per quanti annunci recuperano. */
export function scenarios(input: AnalysisInput): Scenario[] {
  const { items, settings, settingsVersion, applications, now = new Date() } = input;
  const judge = (s: Settings) => evaluate(items, s, settingsVersion, applications, now);
  const before = judge(settings);
  const out: Scenario[] = [];
  for (const { settings: loosened, ...scenario } of loosenings(settings)) {
    const gained: string[] = [];
    const promoted: string[] = [];
    let confirmed = 0;
    let clarify = 0;
    judge(loosened).forEach((o, i) => {
      if (!inPlay(o)) return;
      const was = before[i]!;
      if (o.assessment.group === 'confirmed') confirmed++;
      else clarify++;
      if (!inPlay(was)) gained.push(o.id);
      else if (was.assessment.group === 'clarify' && o.assessment.group === 'confirmed') promoted.push(o.id);
    });
    if (gained.length || promoted.length) out.push({ ...scenario, gained, promoted, confirmed, clarify });
  }
  return out.sort((a, b) => b.gained.length - a.gained.length || b.promoted.length - a.promoted.length);
}
