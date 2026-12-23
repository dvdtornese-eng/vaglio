// Dati di prova inventati: aziende e luoghi fittizi, indirizzi example.*.
import { evaluate, type StoredItem } from '../../src/domain/model.ts';
import { settingsSchema, type Settings } from '../../src/domain/settings.ts';
import type { ApplicationEvent, Listing } from '../../src/domain/types.ts';

export const NOW = new Date('2026-12-23T09:00:00Z');
export const DESCRIPTION = 'Guiderai il team e gestirai il budget. Contratto a tempo indeterminato. 3 giorni in ufficio, 2 giorni di smart working. RAL 45.000 - 50.000 euro.';

export const listing = (p: Partial<Listing> = {}): Listing => ({
  provider: 'greenhouse', sourceJobId: '1001', url: 'https://jobs.example.com/zorblat/1001', title: 'Supply Chain Manager',
  employer: 'Zorblat S.r.l.', publisher: 'Zorblat', location: 'Borgo Finto', description: DESCRIPTION, publishedAt: '2026-12-20T08:00:00Z',
  updatedAt: null, salary: null, workplace: null, employmentType: null, validThrough: null, ...p,
});

export const item = (p: Partial<Omit<StoredItem, 'listing'>> & { listing?: Partial<Listing> } = {}): StoredItem => {
  const { listing: l, ...rest } = p;
  return {
    id: '1', sourceId: '1', recruiterSource: false, listing: listing(l), previous: null,
    verification: { state: 'verified_open', checkedAt: '2026-12-23T08:00:00Z', note: 'Presente in bacheca' },
    overrides: {}, routes: null, firstSeenAt: '2026-12-23T08:00:00Z', updatedAt: '2026-12-23T08:00:00Z', reportedAt: null, ...rest,
  };
};

type Input = Parameters<typeof settingsSchema.parse>[0] & Record<string, unknown>;
export const settings = (p: Input = {}): Settings => settingsSchema.parse({
  search: { roleKeywords: ['supply chain manager'] },
  workMode: { officeDays: 3, match: 'exact' },
  compensation: { targetMin: 40_000 },
  ...p,
});

export const application = (p: Partial<ApplicationEvent> = {}): ApplicationEvent => ({
  id: '1', opportunityId: null, employer: 'Zorblat', title: 'Supply Chain Manager', status: 'applied', date: null, note: '', createdAt: '2026-12-10T10:00:00Z', ...p,
});

export const one = (i: StoredItem, s: Settings = settings(), apps: ApplicationEvent[] = []) => evaluate([i], s, 1, apps, NOW)[0]!;
export const gate = (o: ReturnType<typeof one>, id: string) => o.assessment.gates.find((g) => g.id === id);
