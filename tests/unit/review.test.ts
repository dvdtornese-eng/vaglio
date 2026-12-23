// Casi trovati dalla revisione indipendente: ognuno dava un esito sbagliato.
import { describe, expect, it } from 'vitest';
import { extractSalary, extractWorkMode } from '../../src/domain/extract.ts';
import { application, gate, item, one, settings } from '../fixtures/factory.ts';

describe('una cifra che non è la retribuzione', () => {
  it.each([
    "Gestirai un budget media di € 200.000 - 500.000 all'anno.",
    'Gestione di budget da 100.000 a 300.000 €.',
    'We raised €20,000 - 30,000 in donations',
  ])('%s', (text) => expect(extractSalary(text).value).toBeNull());

  it.each([
    'Gestirai un budget di 100.000 - 200.000 €. RAL 40.000 - 45.000 euro.',
    'Budget da gestire: € 100.000 - 200.000. Offriamo € 40.000 - 45.000 più benefit.',
    'Gestirai budget e team, RAL tra 40.000 e 45.000 euro',
  ])('la retribuzione vera resta: %s', (text) => {
    expect(extractSalary(text).value).toMatchObject({ min: 40_000, max: 45_000 });
  });
});

describe('la cifra e il periodo giusti', () => {
  it.each<[string, Record<string, unknown>]>([
    ['Bonus €10.000 - €15.000 on top of base salary of €60,000', { min: 60_000, max: 60_000 }],
    ['RAL 32.000. Gestirai budget da €50.000 a €80.000', { min: 32_000, max: 32_000 }],
    ['Salary: $90,000 - $110,000', { min: 90_000, max: 110_000, currency: 'USD' }],
    ['Salary: £30,000 - £35,000', { min: 30_000, max: 35_000, currency: 'GBP' }],
    ['Salary: €50,000 per year, plus monthly team lunches', { min: 50_000, period: 'year' }],
    ['40.000 - 45.000 € annui, erogata mensilmente', { min: 40_000, max: 45_000, period: 'year' }],
    ['RAL 30k+', { min: 30_000, max: null }],
    ['RAL minima 30.000', { min: 30_000, max: null }],
    ['RAL massima 38.000', { min: null, max: 38_000 }],
    ['RAL 30k + bonus', { min: 30_000, max: 30_000 }],
  ])('%s', (text, expected) => expect(extractSalary(text).value).toMatchObject(expected));
});

describe('giorni in ufficio', () => {
  it('due numeri diversi non ne confermano nessuno', () => {
    const w = extractWorkMode('Il primo mese 5 giorni in ufficio, poi 3 giorni in ufficio e 2 da remoto.', null);
    expect(w.officeDays.state).toBe('conflicting');
  });

  it('lo stesso numero ripetuto resta confermato', () => {
    const w = extractWorkMode('3 giorni in ufficio. We ask for 3 days in the office.', null);
    expect(w.officeDays).toMatchObject({ state: 'confirmed', value: 3 });
  });

  it.each(['Not a fully remote role.', 'Non è un ruolo full remote.', 'No full remote', 'Full remote is not an option', 'Lavorerai con un team fully remote'])('negazione: %s', (text) => {
    expect(extractWorkMode(text, null).officeDays.value).toBeNull();
  });
});

describe('giorni che non sono lo schema settimanale', () => {
  it.each(['I primi 5 giorni in presenza per la formazione.', 'We ask for 2 days per year in the office.'])('%s', (text) => {
    expect(extractWorkMode(text, null).officeDays.state).not.toBe('confirmed');
  });
});

describe('datore e candidature', () => {
  it('su un aggregatore, «per un nostro cliente» non identifica il datore', () => {
    const o = one(item({ listing: { provider: 'adzuna', description: 'Per un nostro cliente cerchiamo una persona.' } }),
      settings({ blacklist: [{ name: 'Ditta Proibita' }] }));
    expect(gate(o, 'blacklist')?.state).toBe('unknown');
  });

  it('candidatura inviata allo stesso datore senza ruolo: da riconciliare', () => {
    const o = one(item(), settings(), [application({ title: '' })]);
    expect(gate(o, 'applied')?.state).toBe('unknown');
    expect(o.assessment.group).not.toBe('confirmed');
  });
});
