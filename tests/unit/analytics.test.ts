import { describe, expect, it } from 'vitest';
import { analyze, criterionStops, inPlay, scenarios, type AnalysisInput, type Scenario } from '../../src/domain/analytics.ts';
import { blockers, evaluate, routeKey, type StoredItem } from '../../src/domain/model.ts';
import type { Settings } from '../../src/domain/settings.ts';
import type { ApplicationEvent, Itinerary } from '../../src/domain/types.ts';
import { applyTrial } from '../../src/web/trial.ts';
import { application, item, NOW, one, settings } from '../fixtures/factory.ts';

const text = (salary: string, extra = '3 giorni in ufficio, 2 giorni di smart working. Contratto a tempo indeterminato.') =>
  `Guiderai il team e gestirai il budget. ${extra} ${salary}`;
/** Annuncio con titolo e datore propri, per non sembrare il doppione di un altro. */
const ad = (id: string, listing: Partial<StoredItem['listing']> = {}, p: Partial<Omit<StoredItem, 'listing'>> = {}) =>
  item({ ...p, id, listing: { sourceJobId: id, url: `https://jobs.example.com/${id}`, employer: `Azienda ${id} S.r.l.`, ...listing } });

const input = (items: StoredItem[], s: Settings = settings(), applications: ApplicationEvent[] = []): AnalysisInput =>
  ({ items, settings: s, settingsVersion: 1, applications, sources: [{ id: '1', name: 'Bacheca Zorblat' }], now: NOW });
const judged = (items: StoredItem[], s: Settings = settings(), apps: ApplicationEvent[] = []) => evaluate(items, s, 1, apps, NOW);
const byId = (list: Scenario[], id: string) => list.find((x) => x.id === id);

const good = ad('ok');
const low = ad('low', { description: text('RAL 36.000 - 38.000 euro.') });
const overlap = ad('mid', { description: text('RAL 38.000 - 45.000 euro.') });
const closed = ad('closed', {}, { verification: { state: 'verified_closed', checkedAt: '2026-12-23T08:00:00Z', note: 'Rimosso' } });

describe('in gioco', () => {
  it('conta confermate e da chiarire, non le inviate né le archiviate', () => {
    expect(inPlay(one(good))).toBe(true);
    expect(inPlay(one(overlap))).toBe(true);
    expect(inPlay(one(closed))).toBe(false);
    expect(inPlay(one(good, settings(), [application({ opportunityId: 'ok', status: 'applied' })]))).toBe(false);
    expect(inPlay(one(good, settings(), [application({ opportunityId: 'ok', status: 'archived' })]))).toBe(false);
    expect(inPlay(one(good, settings(), [application({ opportunityId: 'ok', status: 'saved' })]))).toBe(true);
  });
});

describe('chi ferma cosa', () => {
  const excluding = settings({ compensation: { targetMin: 40_000, belowTarget: 'exclude' } });
  const both = ad('both', { title: 'Addetto vendite', description: text('RAL 30.000 - 32.000 euro.') });

  it('distingue fermati, fermati solo da quella regola e da chiarire', () => {
    const list = judged([good, low, both, overlap], excluding);
    const stops = criterionStops(list);
    expect(stops.find((x) => x.id === 'salary')).toEqual({ id: 'salary', label: 'RAL', stops: 2, only: 1, asks: 1 });
    expect(stops.find((x) => x.id === 'role')).toEqual({ id: 'role', label: 'Ruolo', stops: 1, only: 0, asks: 0 });
    expect(stops.map((x) => x.id)).toEqual(['salary', 'role']);
  });

  it('dice le stesse cose di blockers', () => {
    const list = judged([good, low, both, closed], excluding);
    for (const row of criterionStops(list)) {
      expect(row.stops).toBe(list.filter((o) => blockers(o).some((g) => g.id === row.id)).length);
    }
  });

  it('senza annunci non ha righe', () => {
    expect(criterionStops([])).toEqual([]);
  });
});

describe('analisi', () => {
  it('riepiloga per gruppo e conta le inviate qualunque sia il gruppo', () => {
    const a = analyze(input([good, overlap, closed, ad('sent')], settings(), [application({ opportunityId: 'sent' })]));
    expect(a.overview).toEqual({ total: 4, confirmed: 1, clarify: 1, excluded: 2, unverifiable: 0, sent: 1 });
  });

  it('dice cosa gli annunci non dicono, rispettando le correzioni a mano', () => {
    const mute = { description: 'Guiderai il team.', location: null, publishedAt: null, employer: null };
    const a = analyze(input([
      good,
      ad('mute', mute),
      ad('fixed', mute, { overrides: { salaryMin: 45_000, officeDays: 2, contract: 'permanent', location: 'Borgo Finto', employer: 'Quib' } }),
      ad('remote', { description: 'Ruolo full remote. Guiderai il team.' }),
    ]));
    expect(Object.fromEntries(a.missing.map((m) => [m.id, m.count]))).toEqual({ salary: 2, workMode: 1, contract: 2, location: 1, employer: 1, publishedAt: 2 });
    expect(a.missing.every((m) => m.of === 4)).toBe(true);
  });

  it('raggruppa per fonte e mette insieme ciò che non ne ha una', () => {
    const a = analyze(input([good, overlap, ad('manual', {}, { sourceId: null }), ad('gone', {}, { sourceId: '99' })]));
    expect(a.sources.map((x) => [x.label, x.total, x.confirmed, x.clarify])).toEqual([
      ['Aggiunti a mano', 2, 2, 0],
      ['Bacheca Zorblat', 2, 1, 1],
    ]);
  });

  it('mette le RAL annue in fasce contigue e lascia fuori le altre', () => {
    const pay = (id: string, salary: NonNullable<StoredItem['listing']['salary']>) => ad(id, { salary });
    const a = analyze(input([
      pay('a', { min: 30_000, max: 34_000, currency: 'EUR', period: 'year' }),
      pay('b', { min: 44_000, max: null, currency: 'EUR', period: 'year' }),
      pay('c', { min: null, max: 45_000, currency: 'EUR', period: 'year' }),
      pay('d', { min: 2_000, max: 2_500, currency: 'EUR', period: 'month' }),
      pay('e', { min: 50_000, max: 60_000, currency: 'CHF', period: 'year' }),
      ad('f', { description: 'Guiderai il team.' }),
    ], settings({ compensation: { targetMin: 40_000, hardFloor: 28_000 } })));
    expect(a.salary).toEqual({
      currency: 'EUR', declared: 5, undeclared: 1, notComparable: 2, target: 40_000, floor: 28_000,
      bins: [{ from: 30_000, to: 35_000, count: 1 }, { from: 35_000, to: 40_000, count: 0 }, { from: 40_000, to: 45_000, count: 1 }, { from: 45_000, to: 50_000, count: 1 }],
    });
  });

  it('allarga le fasce per non superarne dieci', () => {
    const pay = (id: string, max: number) => ad(id, { salary: { min: null, max, currency: 'EUR', period: 'year' } });
    const { bins } = analyze(input([pay('a', 20_000), pay('b', 210_000)])).salary;
    expect(bins.length).toBeLessThanOrEqual(10);
    expect(bins.every((b, i) => b.to - b.from === 20_000 && (i === 0 || b.from === bins[i - 1]!.to))).toBe(true);
    expect(bins.reduce((n, b) => n + b.count, 0)).toBe(2);
  });

  it('conta gli arrivi per giorno del fuso scelto, senza buchi', () => {
    // le 23:30 UTC del 20 sono già il 21 a Roma
    const a = analyze(input([ad('a', {}, { firstSeenAt: '2026-12-20T23:30:00Z' }), ad('b'), ad('c')]));
    expect(a.arrivals).toEqual([{ date: '2026-12-21', count: 1 }, { date: '2026-12-22', count: 0 }, { date: '2026-12-23', count: 2 }]);
  });

  it('si ferma a trenta giorni', () => {
    const { arrivals } = analyze(input([ad('old', {}, { firstSeenAt: '2026-09-01T10:00:00Z' }), ad('new')]));
    expect(arrivals).toHaveLength(30);
    expect(arrivals[0]).toEqual({ date: '2026-11-24', count: 0 });
    expect(arrivals.at(-1)).toEqual({ date: '2026-12-23', count: 1 });
  });

  it('senza annunci è vuota', () => {
    const a = analyze(input([]));
    expect(a.overview.total).toBe(0);
    expect([a.stops, a.sources, a.salary.bins, a.arrivals]).toEqual([[], [], [], []]);
    expect(scenarios(input([]))).toEqual([]);
  });
});

describe('prove di allentamento', () => {
  const excluding = settings({ compensation: { targetMin: 40_000, belowTarget: 'exclude' } });

  it('abbassando la RAL minima dice chi rientra', () => {
    const list = scenarios(input([good, low], excluding));
    expect(byId(list, 'salary-2000')).toMatchObject({ gained: ['low'], clarify: 1 }); // 38.000 tocca il massimo dichiarato: da chiarire
    expect(byId(list, 'salary-5000')).toMatchObject({
      criterion: 'salary', label: 'RAL minima più bassa di 5.000', detail: 'da 40.000 a 35.000 EUR',
      trial: { targetMin: 35_000 }, gained: ['low'], promoted: [], confirmed: 2, clarify: 0,
    });
  });

  it('distingue chi passa da da chiarire a confermata', () => {
    expect(byId(scenarios(input([overlap])), 'salary-2000')).toMatchObject({ gained: [], promoted: ['mid'], confirmed: 1, clarify: 0 });
  });

  it('non scende sotto il minimo assoluto', () => {
    const s = settings({ compensation: { targetMin: 40_000, hardFloor: 37_000, belowTarget: 'exclude' } });
    const ids = scenarios(input([low], s)).map((x) => x.id);
    expect(ids).toEqual(['salary-2000']);
  });

  it('allenta i giorni in ufficio, il contratto, la sede, la crescita e il titolo', () => {
    const s = settings({ search: { roleKeywords: ['supply chain'] }, location: { accepted: ['Borgo Finto'] } });
    const items = [
      ad('two', { description: text('RAL 45.000 - 50.000 euro.', '2 giorni in ufficio. Contratto a tempo indeterminato.') }),
      ad('four', { description: text('RAL 45.000 - 50.000 euro.', '4 giorni in ufficio. Contratto a tempo indeterminato.') }),
      ad('free', { description: text('RAL 45.000 - 50.000 euro.', '3 giorni in ufficio, 2 giorni di smart working. Collaborazione con partita IVA.') }),
      ad('far', { location: 'Valle Inventata' }),
      ad('flat', { title: 'Supply Chain Planner', description: 'Contratto a tempo indeterminato. 3 giorni in ufficio, 2 giorni di smart working. RAL 45.000 - 50.000 euro.' }),
      ad('other', { title: 'Addetto vendite' }),
    ];
    const list = scenarios(input(items, s));
    expect(byId(list, 'office-at-most')!.gained).toEqual(['two']);
    expect(byId(list, 'office-more')!.gained).toEqual(['two', 'four']);
    expect(byId(list, 'contract-freelance')).toMatchObject({ gained: ['free'], trial: null, detail: 'da tempo indeterminato, tempo determinato a tempo indeterminato, tempo determinato, partita IVA' });
    expect(byId(list, 'location-any')!.gained).toEqual(['far']);
    expect(byId(list, 'advancement-none')!.promoted).toEqual(['flat']);
    expect(byId(list, 'role-any-title')!.gained).toEqual(['other']);
    expect(byId(list, 'contract-internship')).toBeUndefined();
    expect(list[0]!.id).toBe('office-more');
    const counts = list.map((x) => x.gained.length);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });

  it('allunga il tragitto e il cammino usando i percorsi già salvati', () => {
    const s = settings({ commute: { enabled: true, originLat: 45, originLon: 9, days: ['TU'], samples: 1, onExceed: 'exclude' } });
    const trip = (start: string, end: string, walk: number): Itinerary => ({
      start, end, transfers: 0,
      legs: [{ mode: 'walk', minutes: walk, waitBefore: 0, line: null, operator: null, from: 'A', to: 'B' }, { mode: 'rail', minutes: 30, waitBefore: 0, line: null, operator: null, from: 'B', to: 'C' }],
    });
    // ora solare: le 09:00 di Roma sono le 08:00 UTC
    const routed = (id: string, outStart: string, walk: number): StoredItem => {
      const base = ad(id);
      return {
        ...base,
        routes: {
          key: routeKey(s, base), destination: { label: 'Sede finta', lat: 45.1, lon: 9.1, precision: 'address' }, fetchedAt: '2026-12-23T08:00:00Z',
          days: [
            { direction: 'outbound', date: '2027-01-12', itineraries: [trip(outStart, '2027-01-12T07:55:00Z', walk)] },
            { direction: 'inbound', date: '2027-01-12', itineraries: [trip('2027-01-12T16:35:00Z', '2027-01-12T17:15:00Z', 10)] },
          ],
        },
      };
    };
    // 75 minuti di andata; 40 minuti a piedi nella sola andata
    const list = scenarios(input([routed('long', '2027-01-12T06:40:00Z', 10), routed('walker', '2027-01-12T07:05:00Z', 20)], { ...s, commute: { ...s.commute, maxWalkTotalMinutes: 15 } }));
    expect(byId(list, 'walk-10')!.detail).toBe('da 15 a 25 min a piedi in tutto');
    expect(byId(list, 'walk-10')!.gained).toEqual(['walker']);
    const wide = scenarios(input([routed('long', '2027-01-12T06:40:00Z', 10)], s));
    expect(byId(wide, 'commute-10')).toBeUndefined();
    expect(byId(wide, 'commute-20')).toMatchObject({
      criterion: 'commute', label: 'Andata e ritorno: 20 minuti in più', detail: 'andata da 60 a 80 min, ritorno da 60 a 80 min',
      trial: { outMax: 80, inMax: 80 }, gained: ['long'],
    });
  });

  it('il cambio proposto per «Prova i criteri» dà lo stesso risultato', () => {
    const s = settings({ compensation: { targetMin: 40_000, targetMax: 42_000, belowTarget: 'exclude' } });
    const items = [good, low, overlap, ad('four', { description: text('RAL 45.000 - 50.000 euro.', '4 giorni in ufficio.') })];
    const tried = scenarios(input(items, s)).filter((x) => x.trial);
    expect(tried.length).toBeGreaterThan(1);
    for (const x of tried) {
      const live = judged(items, applyTrial(s, x.trial!)).filter(inPlay);
      expect([x.id, live.filter((o) => o.assessment.group === 'confirmed').length, live.length]).toEqual([x.id, x.confirmed, x.confirmed + x.clarify]);
    }
  });

  it('non propone mai di togliere la blacklist né di allungare la scadenza della verifica', () => {
    const blocked = ad('blocked', { employer: 'Zorblat S.r.l.' });
    const stale = ad('stale', {}, { verification: { state: 'verified_open', checkedAt: '2026-12-21T08:00:00Z', note: 'Presente' } });
    expect(scenarios(input([blocked, stale], settings({ blacklist: [{ name: 'Zorblat' }] })))).toEqual([]);
  });

  it('non conta come recuperato un annuncio già inviato', () => {
    expect(scenarios(input([low], excluding, [application({ opportunityId: 'low' })]))).toEqual([]);
  });
});
