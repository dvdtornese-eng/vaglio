import { describe, expect, it } from 'vitest';
import { localParts, zonedToUtc } from '../../src/domain/time.ts';

describe('zonedToUtc, Europe/Rome', () => {
  it.each([
    ['2027-01-12', '18:00', '2027-01-12T17:00:00.000Z'],
    ['2027-03-27', '09:15', '2027-03-27T08:15:00.000Z'],
    ['2027-03-28', '09:15', '2027-03-28T07:15:00.000Z'], // giorno del passaggio all'ora legale
    ['2027-03-28', '01:30', '2027-03-28T00:30:00.000Z'],
    ['2027-03-29', '18:00', '2027-03-29T16:00:00.000Z'],
    ['2027-10-30', '18:00', '2027-10-30T16:00:00.000Z'],
    ['2027-10-31', '09:15', '2027-10-31T08:15:00.000Z'], // ritorno all'ora solare
    ['2027-11-01', '00:00', '2027-10-31T23:00:00.000Z'],
  ])('%s %s => %s', (date, time, utc) => {
    const at = zonedToUtc(date, time, 'Europe/Rome');
    expect(at.toISOString()).toBe(utc);
    expect(localParts(at, 'Europe/Rome')).toMatchObject({ date, time });
  });
});
