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

describe('giorni in ufficio', () => {
  it('due numeri diversi non ne confermano nessuno', () => {
    const w = extractWorkMode('Il primo mese 5 giorni in ufficio, poi 3 giorni in ufficio e 2 da remoto.', null);
    expect(w.officeDays.state).toBe('conflicting');
  });

  it('lo stesso numero ripetuto resta confermato', () => {
    const w = extractWorkMode('3 giorni in ufficio. We ask for 3 days in the office.', null);
    expect(w.officeDays).toMatchObject({ state: 'confirmed', value: 3 });
  });

  it.each(['Not a fully remote role.', 'Non è un ruolo full remote.'])('negazione: %s', (text) => {
    expect(extractWorkMode(text, null).officeDays.value).toBeNull();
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
