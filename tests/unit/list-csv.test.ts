import { describe, expect, it } from 'vitest';
import { listCsv } from '../../src/web/listing-tools.tsx';

describe('CSV degli annunci selezionati', () => {
  it('ha l’intestazione anche senza righe e neutralizza le formule', () => {
    expect(listCsv([]).split('\r\n')[0]).toContain('"datore"');
    const row = listCsv([{
      assessment: { group: 'confirmed', score: 90, gates: [] }, overrides: {}, extraction: { salary: { value: null }, officeDays: { value: null }, remoteDays: { value: null }, anonymousClient: { value: false } }, commute: null, applicationStatus: null,
      listing: { title: '=CMD()', employer: 'Ditta (demo)', location: null, url: 'https://example.org/1', provider: 'manual' },
    } as never]);
    expect(row).toContain(`"'=CMD()"`);
  });
});
