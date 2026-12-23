import { describe, expect, it } from 'vitest';
import { formatSalary } from '../../src/domain/assess.ts';
import type { Group } from '../../src/domain/types.ts';
import { DESCRIPTION, application, gate, item, one, settings } from '../fixtures/factory.ts';

const BASE = 'Guiderai il team e gestirai il budget. Contratto a tempo indeterminato. RAL 45.000 - 50.000 euro. ';
const work = (text: string) => item({ listing: { description: BASE + text } });

describe('base di confronto', () => {
  it('un annuncio aperto che rispetta tutti i criteri è confermato', () => {
    const o = one(item());
    expect(o.assessment.reasons).toEqual([]);
    expect(o.assessment.group).toBe('confirmed');
  });
});

describe('apertura: un estratto di ricerca o una pagina chiusa non entrano mai', () => {
  it.each<[string, 'discovered' | 'unverifiable' | 'verified_closed', Group]>([
    ['estratto di un motore di ricerca', 'discovered', 'unverifiable'],
    ['pagina non leggibile', 'unverifiable', 'unverifiable'],
    ['pagina chiusa', 'verified_closed', 'excluded'],
  ])('%s', (_n, state, group) => {
    const o = one(item({ verification: { state, checkedAt: '2026-12-23T08:00:00Z', note: '' } }));
    expect(o.assessment.group).toBe(group);
    expect(['confirmed', 'clarify']).not.toContain(o.assessment.group);
  });

  it.each([
    'Questa posizione è stata chiusa.', 'Annuncio scaduto.', 'We are no longer accepting applications.',
    'This position has been filled.', 'This job is no longer available.',
  ])('testo di chiusura: %s', (text) => {
    expect(one(work(`3 giorni in ufficio, 2 giorni da remoto. ${text}`)).assessment.group).toBe('excluded');
  });

  it('scadenza passata nei dati strutturati', () => {
    expect(one(item({ listing: { validThrough: '2026-12-01' } })).assessment.group).toBe('excluded');
  });

  it.each([
    'Applications will be reviewed on a rolling basis until the position is filled.',
    'We accept applications until the role is filled.',
  ])('"finché la posizione non è coperta" non è un annuncio chiuso: %s', (text) => {
    const o = one(work(`3 giorni in ufficio, 2 giorni da remoto. ${text}`));
    expect(gate(o, 'open')?.state).toBe('pass');
  });

  it('una verifica più vecchia del limite non conferma', () => {
    const o = one(item({ verification: { state: 'verified_open', checkedAt: '2026-12-20T08:00:00Z', note: '' } }));
    expect(o.assessment.group).toBe('unverifiable');
  });
});

describe('candidature spontanee', () => {
  it.each([
    ['Candidatura spontanea', DESCRIPTION],
    ['Spontaneous Application', DESCRIPTION],
    ['Join our Talent Community', DESCRIPTION],
    ['Supply Chain Manager', `${DESCRIPTION} Questa è una candidatura spontanea.`],
  ])('%s => esclusa', (title, description) => {
    const o = one(item({ listing: { title, description } }));
    expect(gate(o, 'vacancy')?.state).toBe('fail');
    expect(o.assessment.group).toBe('excluded');
  });

  it('il piè di pagina "join our talent community" non rende spontanea una posizione specifica', () => {
    const o = one(item({ listing: { description: `${DESCRIPTION} Not the right role for you? Join our talent community.` } }));
    expect(gate(o, 'vacancy')).toBeUndefined();
    expect(o.assessment.group).toBe('confirmed');
  });

  it('un titolo "Don\'t see what you\'re looking for?" è una candidatura spontanea', () => {
    const o = one(item({ listing: { title: "Don't see what you're looking for?" } }));
    expect(o.assessment.group).not.toBe('confirmed');
  });
});

describe('giorni in ufficio (richiesti esattamente 3)', () => {
  it.each<[string, Group]>([
    ['Modalità ibrida.', 'clarify'],
    ['Hybrid role.', 'clarify'],
    ['Smart working disponibile.', 'clarify'],
    ['Up to 2 remote days per week.', 'clarify'],
    ['Up to 2 days of remote work per week.', 'clarify'],
    ['Fino a 2 giorni di smart working a settimana.', 'clarify'],
    ['4 giorni in ufficio, 1 giorno di smart working.', 'excluded'],
    ['4 days per week in the office.', 'excluded'],
    ['4 office days per week.', 'excluded'],
    ['Full remote.', 'excluded'],
    ['Posizione 100% remoto.', 'excluded'],
    ['Fully remote.', 'excluded'],
    ['Si lavora completamente in smart working.', 'excluded'],
    ['3 giorni in ufficio, 2 giorni da remoto.', 'confirmed'],
    ['3 days in the office and 2 days of remote work.', 'confirmed'],
    ['3 giorni in ufficio e 2 da remoto.', 'confirmed'],
    ['3 office days and 2 remote days per week.', 'confirmed'],
    ['2 to 3 days in the office, 2 days of remote work.', 'clarify'],
    ['Da 2 a 3 giorni in ufficio, 2 giorni da remoto.', 'clarify'],
    ['2-3 giorni in ufficio.', 'clarify'],
  ])('"%s" => %s', (text, group) => {
    expect(one(work(text)).assessment.group).toBe(group);
  });

  it.each(['smart working fino a 2 giorni a settimana', 'smart working up to 2 days per week'])(
    'un massimo non è un numero garantito: "%s" (con 4 in ufficio richiesti resta da chiarire)',
    (text) => {
      const o = one(work(`Offriamo ${text}.`), settings({ workMode: { officeDays: 4, match: 'exact' } }));
      expect(o.extraction.remoteDays.state).not.toBe('confirmed');
      expect(o.assessment.group).toBe('clarify');
    });

  it('"in ufficio almeno 3 giorni" non garantisce al massimo 3', () => {
    const o = one(work('In ufficio almeno 3 giorni a settimana.'), settings({ workMode: { officeDays: 3, match: 'at_most' } }));
    expect(o.extraction.officeDays.state).not.toBe('confirmed');
    expect(o.assessment.group).toBe('clarify');
  });
});

describe('contratto', () => {
  it('citare collaboratori freelance non rende freelance un posto a tempo indeterminato', () => {
    const o = one(item({ listing: { description: `${DESCRIPTION} Coordinerai designer freelance e fornitori.` } }));
    expect(o.extraction.contract.value).toBe('permanent');
    expect(o.assessment.group).toBe('confirmed');
  });
});

describe('datore e blacklist', () => {
  const blacklist = [{ name: 'Zorblat', aliases: ['Quux Trasporti'] }];

  it('cliente anonimo di un recruiter => blacklist non verificabile', () => {
    const o = one(item({ recruiterSource: true, listing: { employer: 'Selezioni Fittizie', description: `Per il nostro cliente. ${DESCRIPTION}` } }), settings({ blacklist }));
    expect(gate(o, 'blacklist')).toMatchObject({ state: 'unknown', action: 'clarify' });
    expect(o.assessment.group).toBe('clarify');
  });

  it.each(['manual', 'page'])('testo importato (%s) con "our client": il datore resta ignoto', (provider) => {
    const o = one(item({ listing: { provider, description: `Our client is hiring. ${DESCRIPTION}` } }), settings({ blacklist }));
    expect(gate(o, 'blacklist')?.state).toBe('unknown');
  });

  it.each([
    'Zorblat', 'ZORBLAT S.p.A.', 'Zorblat Italia S.r.l.', 'Zorblat Group', 'Quux Trasporti Ltd',
  ])('"%s" è escluso (alias o forma giuridica)', (employer) => {
    const o = one(item({ listing: { employer } }), settings({ blacklist }));
    expect(gate(o, 'blacklist')?.state).toBe('fail');
    expect(o.assessment.group).toBe('excluded');
  });

  it.each([
    ['Zorblat S.p.A.', 'Zorblat'],
    ['Zorblat S.p.A.', 'Zorblat SpA'],
    ['Zorblat S.r.l.', 'Zorblat Srl'],
    ['Acme Italia', 'Acme Italia S.p.A.'],
  ])('voce "%s" esclude il datore "%s"', (name, employer) => {
    const o = one(item({ listing: { employer } }), settings({ blacklist: [{ name, aliases: [] }] }));
    expect(gate(o, 'blacklist')?.state).toBe('fail');
  });

  it('una possibile controllata richiede revisione, non esclusione', () => {
    const o = one(item({ listing: { employer: 'Zorblat Digital' } }), settings({ blacklist }));
    expect(o.assessment.group).toBe('clarify');
  });

  it('un nome in blacklist che compare solo nel testo non blocca', () => {
    const o = one(item({ listing: { description: `${DESCRIPTION} Coordinerai le prove pilota con Trallallero.` } }), settings({ blacklist: [{ name: 'Trallallero', aliases: [] }] }));
    expect(gate(o, 'blacklist')?.state).toBe('pass');
    expect(o.assessment.group).toBe('confirmed');
  });
});

describe('laurea', () => {
  it('richiesta ma non completata => requisito mancante, non esclusione', () => {
    const o = one(item({ listing: { description: `${DESCRIPTION} È richiesta la laurea.` } }), settings({ profile: { degree: 'not_completed' } }));
    expect(o.assessment.missing).toContain('laurea richiesta');
    expect(o.assessment.group).toBe('confirmed');
  });
});

describe('RAL', () => {
  const noPay = 'Guiderai il team. Contratto a tempo indeterminato. 3 giorni in ufficio, 2 giorni da remoto.';

  it('assente => "non dichiarata" e da chiarire', () => {
    const o = one(item({ listing: { description: noPay } }));
    expect(o.extraction.salary.value).toBeNull();
    expect(formatSalary(o.extraction.salary.value)).toBe('non dichiarata');
    expect(o.assessment.reasons).toContain('RAL non dichiarata');
    expect(o.assessment.group).toBe('clarify');
  });

  it.each<[string, Group]>([
    ['RAL 35.000 - 45.000 euro', 'clarify'],
    ['RAL 40.000 - 45.000 euro', 'confirmed'],
    ['RAL 30.000 - 35.000 euro', 'clarify'],
    ['RAL fino a 45.000 euro', 'clarify'],
  ])('obiettivo 40.000: "%s" => %s', (pay, group) => {
    expect(one(item({ listing: { description: `${noPay} ${pay}.` } })).assessment.group).toBe(group);
  });

  it('sotto il minimo assoluto => esclusa', () => {
    const o = one(item({ listing: { description: `${noPay} RAL 25.000 euro.` } }), settings({ compensation: { targetMin: 40_000, hardFloor: 30_000 } }));
    expect(o.assessment.group).toBe('excluded');
  });

  it.each(['RAL 45.000 euro su 14 mensilità.', 'RAL 45.000 euro, 14 mensilità.'])('le mensilità non rendono mensile una RAL: "%s"', (pay) => {
    const o = one(item({ listing: { description: `${noPay} ${pay}` } }));
    expect(o.extraction.salary.value).toMatchObject({ min: 45_000, period: 'year' });
    expect(o.assessment.group).toBe('confirmed');
  });
});

describe('candidature già inviate', () => {
  it.each([
    ['per id', application({ opportunityId: '1', employer: 'Altro', title: 'Altro' })],
    ['per datore e ruolo, con forma giuridica diversa', application({ employer: 'ZORBLAT SpA' })],
    ['anche se ormai in colloquio', application({ status: 'interview' })],
  ])('%s => esclusa', (_n, app) => {
    expect(one(item(), settings(), [app]).assessment.group).toBe('excluded');
  });
});

describe('piste da Adzuna e Jooble', () => {
  const lead = (p: Parameters<typeof item>[0] = {}) => item({ ...p, listing: { provider: 'adzuna', ...p.listing }, verification: { state: 'discovered', checkedAt: '2026-12-23T08:00:00Z', note: 'Pista' } });

  it('una pista che rispetta i criteri resta da verificare, finché non la confermi a mano', () => {
    expect(one(lead()).assessment.group).toBe('unverifiable');
    expect(one(lead({ overrides: { openConfirmed: true } })).assessment.group).toBe('confirmed');
  });

  it('una pista di un datore escluso non va verificata: è esclusa', () => {
    expect(one(lead(), settings({ blacklist: [{ name: 'Zorblat' }] })).assessment.group).toBe('excluded');
  });

  it('il testo parziale non basta per dire che mancano i segnali di crescita', () => {
    const s = settings({ search: { roleKeywords: ['supply chain manager'], minAdvancementSignals: 2, advancementKeywords: ['successione', 'promozione'], onLowAdvancement: 'exclude' } });
    const o = one(lead({ overrides: { openConfirmed: true } }), s);
    expect(gate(o, 'advancement')).toMatchObject({ state: 'unknown', action: 'clarify' });
    expect(o.assessment.group).toBe('clarify');
  });
});
