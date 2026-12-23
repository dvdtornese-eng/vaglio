import { describe, expect, it } from 'vitest';
import { evaluateCommute, evaluateDirection, sampleDates } from '../../src/domain/commute.ts';
import { routeKey } from '../../src/domain/model.ts';
import { settingsSchema, type Settings } from '../../src/domain/settings.ts';
import { weekdayOf } from '../../src/domain/time.ts';
import type { DirectionCheck, Itinerary, Leg } from '../../src/domain/types.ts';
import { item, one, settings } from '../fixtures/factory.ts';

const TZ = 'Europe/Rome';
const DATE = '2027-01-12'; // martedì, ora solare (UTC+1)
const cfg = (p: Record<string, unknown> = {}): Settings['commute'] => settingsSchema.parse({ commute: { enabled: true, ...p } }).commute;
const leg = (mode: string, minutes: number, p: Partial<Leg> = {}): Leg => ({ mode, minutes, waitBefore: 0, line: null, operator: null, from: 'A', to: 'B', ...p });
// ritorno: partenza 17:46, arrivo 18:38 (ora di Roma)
const back = (legs: Leg[] = [leg('rail', 52, { line: 'R1' })], transfers = 0): Itinerary => ({ start: '2027-01-12T16:46:00Z', end: '2027-01-12T17:38:00Z', transfers, legs });
const check = (c: Settings['commute'], it_: Itinerary = back()) => evaluateDirection(c, 'inbound', DATE, [it_], TZ);

describe('ritorno: disponibile alle 17:30, parte 17:46, arriva 18:38', () => {
  it('totale 68 minuti, di viaggio 52, di attesa 16', () => {
    expect(check(cfg({ inbound: { departAt: '17:30', maxMinutes: 60 } }))).toMatchObject({ totalMinutes: 68, journeyMinutes: 52, waitMinutes: 16, verdict: 'pass' });
  });
  it('col limite sul totale non passa', () => {
    expect(check(cfg({ limitBasis: 'total' })).verdict).toBe('fail');
  });
  it('il riepilogo mostra sempre il totale', () => {
    const c = cfg({ outbound: { enabled: false } });
    expect(evaluateCommute(c, [check(c)], null, 'prova').summary).toMatch(/68 min in tutto \(52 di viaggio, 16 di attesa\)/);
  });
  it('chi parte prima delle 17:30 non vale', () => {
    const early: Itinerary = { ...back(), start: '2027-01-12T16:20:00Z' };
    expect(check(cfg(), early).verdict).toBe('unknown');
  });
});

describe('limiti', () => {
  it.each<[string, Record<string, unknown>, Itinerary, DirectionCheck['verdict']]>([
    ['cammino totale entro il limite', { maxWalkTotalMinutes: 30 }, back([leg('walk', 10), leg('rail', 32), leg('walk', 10)]), 'pass'],
    ['cammino totale oltre', { maxWalkTotalMinutes: 15 }, back([leg('walk', 10), leg('rail', 32), leg('walk', 10)]), 'fail'],
    ['singola tratta a piedi oltre', { maxWalkLegMinutes: 15 }, back([leg('walk', 20), leg('rail', 32)]), 'fail'],
    ['cambi entro il limite', { maxTransfers: 1 }, back([leg('rail', 20), leg('bus', 29, { waitBefore: 3 })], 1), 'pass'],
    ['troppi cambi', { maxTransfers: 0 }, back([leg('rail', 20), leg('bus', 29, { waitBefore: 3 })], 1), 'fail'],
    ['attesa al cambio oltre', { maxTransferWaitMinutes: 5 }, back([leg('rail', 20), leg('bus', 22, { waitBefore: 10 })], 1), 'fail'],
    ['coincidenza troppo stretta', { minTransferMinutes: 5 }, back([leg('rail', 20), leg('bus', 30, { waitBefore: 2 })], 1), 'fail'],
    ['linea esclusa', { excludedLines: ['R1'] }, back(), 'fail'],
    ['operatore escluso', { excludedOperators: ['Ferrovie Finte'] }, back([leg('rail', 52, { operator: 'Ferrovie Finte' })]), 'fail'],
    ['mezzo non ammesso', { modes: ['bus'] }, back(), 'fail'],
    ['attesa iniziale oltre', { maxInitialWaitMinutes: 10 }, back(), 'fail'],
    ['oltre il limite ma entro la tolleranza', { inbound: { maxMinutes: 47 }, toleranceMinutes: 5 }, back(), 'borderline'],
    ['un minuto oltre la tolleranza', { inbound: { maxMinutes: 47 }, toleranceMinutes: 4 }, back(), 'fail'],
    ['esattamente al limite', { inbound: { maxMinutes: 52 } }, back(), 'pass'],
  ])('%s', (_n, rules, itinerary, verdict) => {
    expect(check(cfg(rules), itinerary).verdict).toBe(verdict);
  });

  const day = (verdict: DirectionCheck['verdict']): DirectionCheck =>
    ({ direction: 'inbound', date: DATE, verdict, totalMinutes: 60, journeyMinutes: 50, waitMinutes: 10, walkMinutes: 0, itinerary: null, reasons: [] });
  it.each<['all' | 'majority' | 'any', DirectionCheck['verdict'][], string]>([
    ['all', ['pass', 'pass', 'fail'], 'fail'],
    ['majority', ['pass', 'pass', 'fail'], 'pass'],
    ['majority', ['pass', 'fail', 'fail'], 'fail'],
    ['any', ['pass', 'fail', 'fail'], 'pass'],
    ['any', ['fail', 'fail'], 'fail'],
    ['all', ['pass', 'unknown'], 'unknown'],
  ])('daysRequired=%s %j => %s', (daysRequired, verdicts, state) => {
    const c = cfg({ daysRequired, outbound: { enabled: false } });
    expect(evaluateCommute(c, verdicts.map(day), null, 'prova').state).toBe(state);
  });

  it('limite giornaliero superato', () => {
    const c = cfg({ maxDailyMinutes: 50, outbound: { enabled: false } });
    expect(evaluateCommute(c, [day('pass')], null, 'prova').state).toBe('fail');
  });

  it('tragitto non verificato con il controllo attivo => da chiarire', () => {
    const o = one(item(), settings({ commute: { enabled: true } }));
    expect(o.assessment.group).toBe('clarify');
  });
});

describe('cambi di criteri e destinazione', () => {
  it.each([
    ['indirizzo corretto', { officeAddress: 'Via Inventata 1, Borgo Finto' }],
    ['sede corretta', { location: 'Altrove' }],
    ['datore corretto (fa parte della destinazione cercata)', { employer: 'Quux Trasporti' }],
  ])('%s => il percorso va richiesto di nuovo', (_n, overrides) => {
    const s = settings({ commute: { enabled: true } });
    expect(routeKey(s, item({ overrides }))).not.toBe(routeKey(s, item()));
  });
});

describe('date campione', () => {
  it('saltano il periodo festivo predefinito e usano solo i giorni scelti', () => {
    const dates = sampleDates(cfg({ samples: 2 }), TZ, new Date('2026-12-18T10:00:00Z'));
    expect(dates).toEqual(['2027-01-12', '2027-01-14']);
    expect(dates.map(weekdayOf)).toEqual(['TU', 'TH']);
  });
  it('saltano agosto', () => {
    const dates = sampleDates(cfg({ samples: 3 }), TZ, new Date('2027-07-29T10:00:00Z'));
    expect(dates).toHaveLength(3);
    for (const d of dates) expect(d >= '2027-09-01').toBe(true);
  });
  it('senza periodi esclusi partono subito', () => {
    expect(sampleDates(cfg({ samples: 1, blackout: [] }), TZ, new Date('2026-12-18T10:00:00Z'))).toEqual(['2026-12-22']);
  });
});
