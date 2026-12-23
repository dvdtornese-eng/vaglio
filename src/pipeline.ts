// I passi dopo la raccolta (tragitti e report), uguali nel browser e nel calcolo pianificato
// (scripts/report.ts). Le regole restano in src/domain: qui c'è solo l'ordine delle chiamate.
import { sampleDates } from './domain/commute.ts';
import { blockers, destinationText, evaluate, routeKey, type RouteData, type StoredItem } from './domain/model.ts';
import { buildReport, type Coverage, type Report } from './domain/report.ts';
import type { Settings } from './domain/settings.ts';
import { zonedToUtc } from './domain/time.ts';
import type { ApplicationEvent, Itinerary } from './domain/types.ts';

export interface Place { label: string; lat: number; lon: number; precision: string }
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

async function findRoutes(post: Post, s: Settings, item: StoredItem): Promise<RouteData | null> {
  const c = s.commute;
  if (c.originLat == null || c.originLon == null) return null;
  const o = item.overrides;
  let destination = o.officeLat != null && o.officeLon != null ? { label: o.officeAddress || 'Sede indicata', lat: o.officeLat, lon: o.officeLon, precision: 'indicata da te' } : null;
  if (!destination) {
    const text = destinationText(item);
    if (!text) return null;
    let places = (await post<{ places: Place[] }>('luoghi', { q: text })).places;
    const city = o.location ?? item.listing.location;
    if (!places.length && city) places = (await post<{ places: Place[] }>('luoghi', { q: city })).places.map((p) => ({ ...p, precision: 'solo la città' }));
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
      const { itineraries } = await post<{ itineraries: Itinerary[] }>('percorso', {
        fromLat: out ? c.originLat : destination.lat, fromLon: out ? c.originLon : destination.lon,
        toLat: out ? destination.lat : c.originLat, toLon: out ? destination.lon : c.originLon,
        time: zonedToUtc(date, out ? c.outbound.arriveBy : c.inbound.departAt, tz).toISOString(), arriveBy: out, modes: c.modes,
      });
      days.push({ direction, date, itineraries });
    }
  }
  return { key: routeKey(s, item), destination, fetchedAt: new Date().toISOString(), days };
}

export interface CommuteOptions { only?: string | undefined; stop?: () => boolean; progress?: (n: number, total: number) => void }

export async function computeCommutes(post: Post, cfg: Settings, s: PipelineState, { only, stop, progress }: CommuteOptions = {}): Promise<void> {
  if (!cfg.commute.enabled || cfg.commute.originLat == null) return;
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
    if (stop?.()) return;
    progress?.(n + 1, todo.length);
    const routes = await findRoutes(post, cfg, item);
    if (routes) await post('percorsi', { id: item.id, routes });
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
