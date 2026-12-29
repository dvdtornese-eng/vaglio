import type { Settings } from './settings.ts';
import { assess } from './assess.ts';
import { evaluateCommute, evaluateDirection } from './commute.ts';
import { diffOpportunity, findPossibleDuplicate } from './dedupe.ts';
import { extract } from './extract.ts';
import { normalizeEmployer } from './employer.ts';
import { fold } from './text.ts';
import { SENT_STATUSES, type ApplicationEvent, type CommuteCheck, type Itinerary, type Listing, type Opportunity, type Overrides, type Verification, type Gate, type Destination as Office } from './types.ts';

export interface RouteData {
  key: string;
  destination: Office;
  fetchedAt: string;
  days: { direction: 'outbound' | 'inbound'; date: string; itineraries: Itinerary[]; missing?: string[]; insteadOf?: string; partial?: boolean }[];
}
/** Ciò che il server conserva: fatti grezzi. Giudizi e punteggi si ricalcolano sempre dai criteri attuali. */
export interface StoredItem {
  id: string;
  sourceId: string | null;
  recruiterSource: boolean;
  listing: Listing;
  previous: Listing | null;
  verification: Verification;
  overrides: Overrides;
  routes: RouteData | null;
  firstSeenAt: string;
  updatedAt: string;
  reportedAt: string | null;
}

type Destination = Pick<StoredItem, 'listing' | 'overrides'> & Partial<Pick<StoredItem, 'recruiterSource'>>;

/** Testo da cercare sulla mappa. Vuoto se si conosce solo il recruiter: la sua sede non è quella del lavoro. */
export const destinationText = (item: Destination): string => {
  const { overrides: o, listing: l } = item;
  if (o.officeAddress) return o.officeAddress;
  if (item.recruiterSource && !o.employer) return '';
  return [o.employer ?? l.employer, o.location ?? l.location].filter(Boolean).join(', ');
};

/** Cambia se cambiano origine, destinazione, orari o giorni: allora il percorso va richiesto di nuovo. */
export const routeKey = (s: Settings, item: Destination): string => {
  const c = s.commute;
  const dest = item.overrides.officeLat != null ? `${item.overrides.officeLat},${item.overrides.officeLon}` : fold(destinationText(item));
  return ['v2', c.originLat, c.originLon, dest, c.outbound.enabled, c.outbound.arriveBy, c.outbound.flexMinutes, c.inbound.enabled, c.inbound.departAt, c.inbound.flexMinutes,
    s.schedule.timezone, c.days.join(''), c.samples, JSON.stringify(c.dayTimes), c.officeExtraMinutes, c.walkSpeed, c.maxWalkLegMinutes, c.minTransferMinutes,
    c.outsideCoverage, [...c.modes].sort().join(''), JSON.stringify(c.blackout)].join('|');
};

export function commuteOf(item: StoredItem, settings: Settings): CommuteCheck | null {
  const r = item.routes;
  const c = settings.commute;
  if (!c.enabled || !r || r.key !== routeKey(settings, item)) return null;
  const checks = r.days.filter((d) => c[d.direction].enabled).map((d) => evaluateDirection(c, d.direction, d.date, d.itineraries, settings.schedule.timezone, d));
  return evaluateCommute(c, checks, r.destination, 'Transitous (orari programmati)', new Date(r.fetchedAt));
}

export function applicationStatusOf(item: StoredItem, apps: ApplicationEvent[]): ApplicationEvent['status'] | null {
  const emp = normalizeEmployer(item.overrides.employer ?? item.listing.employer ?? '');
  const mine = apps.filter((a) => a.opportunityId === item.id || (!!emp && normalizeEmployer(a.employer) === emp && fold(a.title) === fold(item.listing.title)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || Number(b.id) - Number(a.id));
  return (mine.find((a) => SENT_STATUSES.includes(a.status)) ?? mine[0])?.status ?? null;
}

export function evaluate(items: StoredItem[], settings: Settings, settingsVersion: number, applications: ApplicationEvent[], now = new Date()): Opportunity[] {
  const out: Opportunity[] = [];
  for (const item of items) {
    const o: Opportunity = {
      id: item.id, listing: item.listing, recruiterSource: item.recruiterSource, verification: item.verification, extraction: extract(item.listing, now), overrides: item.overrides,
      assessment: null as never, commute: commuteOf(item, settings), firstSeenAt: item.firstSeenAt, updatedAt: item.updatedAt, reportedAt: item.reportedAt,
      changes: [], possibleDuplicateOf: findPossibleDuplicate(item.listing, out)?.id ?? null, applicationStatus: applicationStatusOf(item, applications),
    };
    if (item.previous) o.changes = diffOpportunity({ ...o, listing: item.previous, extraction: extract(item.previous, now) }, o, item.updatedAt);
    o.assessment = assess(o, { settings, settingsVersion, applications, now });
    out.push(o);
  }
  return out;
}

/** I criteri che da soli fermano l'annuncio. */
export const blockers = (o: Opportunity): Gate[] => o.assessment.gates.filter((g) =>
  ((g.id === 'vacancy' || g.id === 'open') && g.state === 'fail') || (g.state !== 'pass' && g.action === 'exclude'));

