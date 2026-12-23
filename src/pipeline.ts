// I passi dopo la raccolta (tragitti e report), uguali nel browser e nel calcolo pianificato
// (scripts/report.ts). Le regole restano in src/domain: qui c'è solo l'ordine delle chiamate.
import { looksLikeAddress, missingOperators, nearbyDate, pickDestination, routingOptions, sampleDates, searchPlan, soonestLikeDate, timeFor, type Candidate } from './domain/commute.ts';
import { blockers, destinationText, evaluate, routeKey, type RouteData, type StoredItem } from './domain/model.ts';
import { buildReport, type Coverage, type Report } from './domain/report.ts';
import type { Settings } from './domain/settings.ts';
import { zonedToUtc } from './domain/time.ts';
import type { ApplicationEvent, Destination, Itinerary } from './domain/types.ts';

export type Place = Candidate;
/** Una scrittura verso il server: la fa il browser con la sessione, o il calcolo pianificato con la chiave. */
export type Post = <T = unknown>(action: string, body?: Record<string, unknown>) => Promise<T>;
export interface PipelineState {
  items: StoredItem[];
  applications: ApplicationEvent[];
  settingsVersion: number;
  run: { status: string; results: { name: string; ok: boolean; message: string }[] } | null;
  sources: { enabled: boolean }[];
}

const MAX_COMMUTES = 20;
/** Dopo quanti giorni si riprova un tragitto calcolato con orari incompleti: intanto i gestori li pubblicano. */
const RETRY_GAPS_MS = 3 * 86_400_000;

async function findDestination(post: Post, item: StoredItem): Promise<Destination | null> {
  const o = item.overrides;
  if (o.officeLat != null && o.officeLon != null) return { label: o.officeAddress || 'Sede indicata', lat: o.officeLat, lon: o.officeLon, precision: 'indicata da te' };
  const employer = o.employer ?? item.listing.employer;
  // un indirizzo scritto da te, o una via con il civico nell'annuncio; altrimenti si cerca il datore per nome
  const listed = o.location ?? item.listing.location ?? '';
  const address = o.officeAddress || (looksLikeAddress(listed) ? listed : '');
  const text = address || destinationText(item);
  if (!text || (!address && !employer)) return null;
  const { places } = await post<{ places: Place[] }>('luoghi', { q: text });
  return pickDestination(places, address ? { address } : { employer: employer! });
}

async function findRoutes(post: Post, s: Settings, item: StoredItem): Promise<RouteData | null> {
  const c = s.commute;
  if (c.originLat == null || c.originLon == null) return null;
  const origin = { lat: c.originLat, lon: c.originLon };
  const destination = await findDestination(post, item);
  if (!destination) return null;
  const tz = s.schedule.timezone;
  // chi passa alle 8 vicino a partenza e arrivo, tenendo distinti i due punti
  const asked = new Map<string, string[]>();
  const operators = async (date: string): Promise<string[]> => {
    let all = asked.get(date);
    if (!all) {
      const time = zonedToUtc(date, '08:00', tz).toISOString();
      all = [];
      for (const [n, p] of [origin, destination].entries()) {
        all.push(...(await post<{ operators: string[] }>('gestori', { lat: p.lat, lon: p.lon, time })).operators.map((o) => `${n}|${o}`));
      }
      asked.set(date, all);
    }
    return all;
  };
  const names = (keys: string[]) => [...new Set(keys.map((k) => k.slice(2)))];
  /** La data da usare per quella voluta: se mancano orari, quella vicina che ne ha di più. */
  const usable = async (wanted: string): Promise<{ date: string; note: { missing?: string[]; insteadOf?: string; partial?: boolean } }> => {
    const near = [...new Set([nearbyDate(wanted, tz), soonestLikeDate(wanted, tz)])].filter((d) => d !== wanted);
    const seen = new Map<string, string[]>();
    for (const d of [wanted, ...near]) seen.set(d, await operators(d));
    const all = [...seen.values()].flat();
    const lacks = (d: string) => missingOperators(all, seen.get(d)!);
    const missing = lacks(wanted);
    if (!missing.length) return { date: wanted, note: {} };
    const best = near.sort((a, b) => lacks(a).length - lacks(b).length)[0];
    if (c.outsideCoverage === 'keep' || !best || lacks(best).length >= missing.length) return { date: wanted, note: { missing: names(missing) } };
    return { date: best, note: { missing: names(missing), insteadOf: wanted, ...(lacks(best).length ? { partial: true } : {}) } };
  };
  const days: RouteData['days'] = [];
  const used = new Set<string>();
  for (const wanted of sampleDates(c, tz)) {
    const { date, note } = await usable(wanted);
    const same = `${date}|${timeFor(c, 'outbound', wanted)}|${timeFor(c, 'inbound', wanted)}`;
    if (used.has(same)) continue;
    used.add(same);
    for (const direction of ['outbound', 'inbound'] as const) {
      if (!c[direction].enabled) continue;
      const out = direction === 'outbound';
      const plan = searchPlan(c, direction, date, tz, wanted);
      const from = out ? origin : destination;
      const to = out ? destination : origin;
      const { itineraries } = await post<{ itineraries: Itinerary[] }>('percorso', {
        fromLat: from.lat, fromLon: from.lon, toLat: to.lat, toLon: to.lon,
        time: plan.time.toISOString(), arriveBy: plan.arriveBy, ...routingOptions(c),
      });
      days.push({ direction, date, itineraries, ...note });
    }
  }
  return { key: routeKey(s, item), destination, fetchedAt: new Date().toISOString(), days };
}

/** Da calcolare: mai calcolato, criteri cambiati, oppure calcolato quando mancavano degli orari. */
const stale = (s: Settings, item: StoredItem): boolean => {
  const r = item.routes;
  if (r?.key !== routeKey(s, item)) return true;
  return r.days.some((d) => d.missing?.length) && Date.now() - Date.parse(r.fetchedAt) > RETRY_GAPS_MS;
};

export interface CommuteOptions { only?: string | undefined; stop?: () => boolean; progress?: (n: number, total: number) => void }

export async function computeCommutes(post: Post, cfg: Settings, s: PipelineState, { only, stop, progress }: CommuteOptions = {}): Promise<void> {
  if (!cfg.commute.enabled || cfg.commute.originLat == null) return;
  const judged = evaluate(s.items, cfg, s.settingsVersion, s.applications);
  const waiting = s.items.filter((i) => {
    if (only) return i.id === only;
    const o = judged.find((j) => j.id === i.id)!;
    // anche chi è fuori solo perché il tragitto non è ancora noto va controllato, altrimenti non rientra mai
    const stopping = blockers(o);
    const onlyCommute = stopping.length > 0 && stopping.every((g) => g.id === 'commute' && g.state === 'unknown');
    const worth = o.assessment.group === 'confirmed' || o.assessment.group === 'clarify' || onlyCommute;
    return worth && (i.overrides.officeDays ?? o.extraction.officeDays.value) !== 0 && stale(cfg, i);
  });
  // il tetto vale sui tragitti calcolati: gli annunci di cui non si trova la sede non devono occupare tutti i posti
  const todo = waiting.slice(0, MAX_COMMUTES * 3);
  let done = 0;
  for (const [n, item] of todo.entries()) {
    if (stop?.() || done >= MAX_COMMUTES) return;
    progress?.(n + 1, todo.length);
    const routes = await findRoutes(post, cfg, item);
    if (routes) { await post('percorsi', { id: item.id, routes }); done++; }
    else if (only) throw new Error('Non trovo un indirizzo preciso per la sede: scrivilo nelle correzioni.');
  }
}

export async function saveDailyReport(post: Post, cfg: Settings, s: PipelineState, earlier: Report | null = null): Promise<void> {
  const run = s.run;
  const coverage: Coverage = !run || run.status === 'failed' ? 'failed' : run.status === 'completed' ? 'complete' : 'partial';
  const limits = (run?.results ?? []).filter((r) => !r.ok).map((r) => `${r.name}: ${r.message}`);
  limits.push(`Fonti controllate: ${s.sources.filter((f) => f.enabled).length}. La copertura riguarda solo queste, non tutto il mercato.`);
  const all = evaluate(s.items, cfg, s.settingsVersion, s.applications);
  const report: Report = buildReport({ opportunities: all, settings: cfg, settingsVersion: s.settingsVersion, coverage, limits, earlier });
  await post('report-salva', { report, ids: [...report.confirmed, ...report.clarify, ...report.updates].map((c) => c.id) });
}
