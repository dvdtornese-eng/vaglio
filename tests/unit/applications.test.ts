import { describe, expect, it } from 'vitest';
import {
  agenda, applicationFor, applicationStats, calendarFile, emptyFollowUp, groupApplications, nextSteps, parseFollowUp, timeline,
  type Application, type FollowUp,
} from '../../src/domain/applications.ts';
import { application, item, one, settings } from '../fixtures/factory.ts';

const TZ = 'Europe/Rome';
const TODAY = '2026-12-23';
const s = settings();
const at = (d: string) => `${d}T10:00:00Z`;
const follow = (p: Partial<FollowUp> = {}): FollowUp => ({ ...emptyFollowUp(), ...p });
const group = (events: ReturnType<typeof application>[], followUps: Record<string, unknown> = {}) => groupApplications(events, followUps, TZ);
const first = (a: Application, extra: Partial<Parameters<typeof nextSteps>[1]> = {}) => nextSteps(a, { today: TODAY, settings: s, ...extra })[0];

describe('raggruppamento', () => {
  it('unisce stesso datore (anche con la forma giuridica diversa) e stesso ruolo', () => {
    const apps = group([application({ id: '1', status: 'saved', createdAt: at('2026-12-01') }), application({ id: '2', employer: 'Zorblat S.p.A.', createdAt: at('2026-12-05') })]);
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ id: '1', status: 'applied', sentOn: '2026-12-05', statusSince: '2026-12-05' });
  });

  it('due datori anonimi con lo stesso titolo restano due candidature', () => {
    const apps = group([application({ id: '1', employer: 'Datore anonimo' }), application({ id: '2', employer: 'Datore anonimo' })]);
    expect(apps).toHaveLength(2);
    expect(apps.map((a) => a.keys)).toEqual(expect.arrayContaining([['evento:1'], ['evento:2']]));
  });

  it('due annunci diversi con lo stesso datore e ruolo non si fondono', () => {
    expect(group([application({ id: '1', opportunityId: '7' }), application({ id: '2', opportunityId: '8' })])).toHaveLength(2);
  });

  it('la voce senza annuncio si unisce a quella con annuncio, se è una sola', () => {
    const apps = group([application({ id: '1', status: 'saved', opportunityId: '7', createdAt: at('2026-12-01') }), application({ id: '2', createdAt: at('2026-12-02') })]);
    expect(apps).toHaveLength(1);
    expect(apps[0]!.keys).toEqual(['annuncio:7', 'nome:zorblat|supply chain manager']);
  });

  it("il datore scoperto dopo non spezza la candidatura dello stesso annuncio", () => {
    const apps = group([
      application({ id: '1', opportunityId: '7', employer: 'Datore anonimo', status: 'saved', createdAt: at('2026-12-01') }),
      application({ id: '2', opportunityId: '7', employer: 'Zorblat', createdAt: at('2026-12-02') }),
    ], { 'annuncio:7': follow({ contact: 'Persona di prova' }) });
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ employer: 'Zorblat', followUp: { contact: 'Persona di prova' } });
  });

  it('una candidatura passata annotata oggi non sovrascrive lo stato più recente', () => {
    const [a] = group([
      application({ id: '1', status: 'interview', date: '2026-12-10', createdAt: at('2026-12-10') }),
      application({ id: '2', status: 'applied', date: '2026-11-01', createdAt: at('2026-12-20') }),
    ]);
    expect(a).toMatchObject({ status: 'interview', sentOn: '2026-11-01' });
  });

  it('un colloquio con data futura non blocca gli stati annotati dopo', () => {
    const [a] = group([
      application({ id: '1', status: 'interview', date: '2027-01-10', createdAt: at('2026-12-10') }),
      application({ id: '2', status: 'withdrawn', date: '2026-12-12', createdAt: at('2026-12-12') }),
    ]);
    expect(a!.status).toBe('withdrawn');
  });

  it("ritrova la candidatura di un annuncio per numero o per nome", () => {
    const apps = group([application({ id: '1' })]);
    expect(applicationFor(apps, one(item()), 'Zorblat S.r.l.')?.id).toBe('1');
    expect(applicationFor(apps, one(item()), 'Datore anonimo')).toBeNull();
  });

  it('un seguito rovinato non fa cadere la pagina', () => {
    expect(parseFollowUp({ activities: 'no' })).toEqual(emptyFollowUp());
    expect(parseFollowUp(null)).toEqual(emptyFollowUp());
  });
});

describe('prossimo passo', () => {
  const sent = (date: string, followUp?: FollowUp) => group([application({ date, createdAt: at(date) })], followUp ? { 'nome:zorblat|supply chain manager': followUp } : {})[0]!;

  it.each<[string, string, string]>([
    ['appena inviata: si aspetta', '2026-12-20', 'waiting'],
    ['dopo i giorni scelti: si sollecita', '2026-12-13', 'followup'],
    ['dopo molto silenzio: sollecita o chiudi', '2026-11-01', 'stale'],
  ])('%s', (_n, date, kind) => {
    expect(first(sent(date))!.kind).toBe(kind);
  });

  it('i giorni del sollecito si possono cambiare', () => {
    expect(nextSteps(sent('2026-12-20'), { today: TODAY, settings: settings({ applications: { followUpDays: 2 } }) })[0]!.kind).toBe('followup');
  });

  it('una risposta o un messaggio fanno ripartire il conto', () => {
    const f = follow({ activities: [{ id: 'a', kind: 'message', date: '2026-12-21', text: '' }] });
    expect(first(sent('2026-12-01', f))!.kind).toBe('waiting');
  });

  it('il promemoria scritto a mano prende il posto del suggerimento a tempo', () => {
    const steps = nextSteps(sent('2026-12-01', follow({ nextStep: { text: 'Richiamare', date: '2026-12-22' } })), { today: TODAY, settings: s });
    expect(steps.map((x) => x.kind)).toEqual(['mine']);
    expect(steps[0]!.urgency).toBe('late');
  });

  it('rimandato: niente sollecito fino alla data scelta', () => {
    expect(nextSteps(sent('2026-12-01', follow({ snoozedUntil: '2026-12-30' })), { today: TODAY, settings: s })).toEqual([]);
    expect(first(sent('2026-12-01', follow({ snoozedUntil: TODAY })))!.kind).toBe('followup');
  });

  it('colloquio annotato nel futuro, poi ringraziamento, poi esito', () => {
    const talk = (date: string) => group([application({ status: 'interview', date, createdAt: at('2026-12-01') })])[0]!;
    expect(first(talk('2026-12-28'))).toMatchObject({ kind: 'interview', due: '2026-12-28' });
    expect(first(talk('2026-12-01'))!.kind).toBe('followup');
    const yesterday = group([application({ status: 'interview', date: '2026-12-22', createdAt: at('2026-12-22') })])[0]!;
    expect(first(yesterday)).toMatchObject({ kind: 'thanks', due: '2026-12-24' });
  });

  it('salvata: domande aperte, decisione, oppure annuncio chiuso', () => {
    const [a] = group([application({ status: 'saved' })]);
    expect(first(a!)!.kind).toBe('decide');
    expect(first(a!, { openQuestions: 2 })!.text).toBe('Chiarisci 2 punti col recruiter');
    const closed = one(item({ verification: { state: 'verified_closed', checkedAt: at(TODAY), note: '' } }));
    expect(first(a!, { opportunity: closed })!.kind).toBe('closed');
  });

  it('una candidatura chiusa non propone niente', () => {
    for (const status of ['rejected', 'withdrawn', 'archived'] as const) {
      expect(first(group([application({ status })])[0]!)).toBeUndefined();
    }
  });

  it("l'agenda mette prima ciò che è in ritardo e ignora le attese", () => {
    const apps = group([
      application({ id: '1', title: 'A', date: '2026-12-22', createdAt: at('2026-12-22') }),
      application({ id: '2', title: 'B', date: '2026-12-01', createdAt: at('2026-12-01') }),
      application({ id: '3', title: 'C', status: 'offer', date: '2026-12-22', createdAt: at('2026-12-22') }),
    ]);
    expect(agenda(apps, () => ({ today: TODAY, settings: s })).map((x) => x.step.kind)).toEqual(['followup', 'offer']);
  });
});

describe('storia, numeri e calendario', () => {
  it('stati e annotazioni insieme, dal più recente', () => {
    const [a] = group([application({ date: '2026-12-05', createdAt: at('2026-12-05') })], {
      'nome:zorblat|supply chain manager': follow({ activities: [{ id: 'a', kind: 'cv', date: '2026-12-04', text: 'v2' }, { id: 'b', kind: 'reply', date: '2026-12-09', text: '' }] }),
    });
    expect(timeline(a!, TZ).map((e) => e.id)).toEqual(['b', '1', 'a']);
  });

  it('conta le risposte solo fra le candidature inviate', () => {
    const apps = group([
      application({ id: '1', title: 'A' }), application({ id: '2', title: 'B', status: 'rejected' }),
      application({ id: '3', title: 'C', status: 'saved' }), application({ id: '4', title: 'D', status: 'interview' }),
    ]);
    expect(applicationStats(apps)).toEqual({ open: 3, sent: 3, answered: 2, interviews: 1, offers: 0 });
  });

  it('il file del calendario è di un giorno intero e protegge i caratteri speciali', () => {
    const ics = calendarFile('Richiama; Zorblat, oggi', '2026-12-31', 'riga 1\nriga 2', new Date('2026-12-23T09:00:00Z'));
    expect(ics).toContain('SUMMARY:Richiama\\; Zorblat\\, oggi\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101');
    expect(ics).toContain('DESCRIPTION:riga 1\\nriga 2');
  });
});
