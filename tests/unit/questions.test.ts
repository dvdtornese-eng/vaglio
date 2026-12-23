import { describe, expect, it } from 'vitest';
import { answerToOverrides, followUpMessage, languageOf, questionsFor, questionsMessage } from '../../src/domain/questions.ts';
import type { Overrides } from '../../src/domain/types.ts';
import { gate, item, one, settings } from '../fixtures/factory.ts';

const VAGUE = 'Gestirai il budget e il team. Modalità ibrida.';
const s = settings({ blacklist: [{ name: 'Ombra Holding', aliases: [] }], compensation: { targetMin: 40_000, targetMax: 52_000 } });
const ids = (o: ReturnType<typeof one>, essential = true) => questionsFor(o, s).filter((q) => q.essential || !essential).map((q) => q.id);

describe('domande al recruiter', () => {
  it('chiede solo ciò che manca', () => {
    expect(ids(one(item(), s))).toEqual([]);
    const vague = one(item({ listing: { description: VAGUE } }), s);
    expect(ids(vague)).toEqual(['salary', 'officeDays']);
    // il contratto si chiede comunque, ma con i criteri di partenza non decide niente
    expect(ids(vague, false)).toEqual(expect.arrayContaining(['contract', 'process', 'reason']));
  });

  it('datore anonimo: chiede il nome, senza parlare di aziende escluse', () => {
    const o = one(item({ recruiterSource: true, listing: { description: VAGUE } }), s);
    const questions = questionsFor(o, s);
    expect(questions.map((q) => q.id)).toContain('employer');
    const message = questionsMessage({ title: o.listing.title, employer: null, name: 'Persona Di Prova', lang: 'it' }, questions);
    expect(message).not.toMatch(/ombra|escl|40\.000|52\.000/i);
    expect(message).toContain('Persona Di Prova');
  });

  it("un intervallo che tocca l'obiettivo va chiarito", () => {
    const o = one(item({ listing: { description: 'Contratto a tempo indeterminato. 3 giorni in ufficio, 2 giorni di smart working. RAL 35.000 - 45.000 euro.' } }), s);
    expect(ids(o)).toEqual(['salary']);
  });

  it('da remoto non si chiedono sede né giorni', () => {
    const o = one(item({ listing: { description: 'Full remote. Contratto a tempo indeterminato. RAL 45.000 euro.', location: null } }), s);
    expect(ids(o, false)).not.toEqual(expect.arrayContaining(['location']));
    expect(ids(o, false)).not.toEqual(expect.arrayContaining(['officeDays']));
  });

  it('riconosce la lingua e scrive in inglese', () => {
    expect(languageOf('We are looking for a manager to join our team and you will lead the plan')).toBe('en');
    expect(languageOf('Cerchiamo una persona per la pianificazione che sappia guidare il team')).toBe('it');
    expect(followUpMessage({ title: 'Planner', employer: 'Zorblat', name: '', lang: 'en' }, '2026-12-01')).toContain('I applied for Planner (Zorblat) on 1 December');
    expect(followUpMessage({ title: 'Planner', employer: null, name: '', lang: 'it' }, '2026-12-01', '2026-12-10')).toContain('dopo il colloquio del 10 dicembre');
  });
});

describe("la risposta diventa una correzione e l'annuncio si rigiudica", () => {
  const apply = (current: Overrides, ...args: [Parameters<typeof answerToOverrides>[1], Parameters<typeof answerToOverrides>[2]]) => {
    const r = answerToOverrides(current, args[0], args[1], '2026-12-23T09:00:00Z');
    if ('error' in r) throw new Error(r.error);
    return r;
  };

  it('retribuzione, giorni e contratto: da chiarire a confermata', () => {
    const vague = item({ listing: { description: VAGUE } });
    expect(one(vague, s).assessment.group).toBe('clarify');
    let { overrides } = apply({}, 'salary', { min: '42.000', max: '46000' });
    ({ overrides } = apply(overrides, 'officeDays', { value: '3' }));
    ({ overrides } = apply(overrides, 'contract', { value: 'permanent' }));
    const after = one({ ...vague, overrides }, s);
    expect(after.assessment.group).toBe('confirmed');
    expect(overrides.history!.map((h) => h.field)).toEqual(['salaryMin', 'salaryMax', 'officeDays', 'contract']);
  });

  it('il nome del datore fa scattare la blacklist', () => {
    const anon = item({ recruiterSource: true });
    const { overrides } = apply({}, 'employer', { value: 'Ombra Holding' });
    expect(gate(one({ ...anon, overrides }, s), 'blacklist')!.state).toBe('fail');
  });

  it.each<[Parameters<typeof answerToOverrides>[1], Parameters<typeof answerToOverrides>[2]]>([
    ['salary', {}], ['salary', { min: '50000', max: '40000' }], ['salary', { min: 'quaranta' }], ['salary', { min: '40' }],
    ['officeDays', { value: '8' }], ['officeDays', { value: '' }], ['contract', { value: 'boh' }], ['employer', { value: '  ' }], ['open', { value: 'no' }],
  ])('rifiuta %s %o', (field, value) => {
    expect(answerToOverrides({}, field, value, 'x')).toHaveProperty('error');
  });

  it('un indirizzo nuovo scarta le coordinate vecchie', () => {
    const { overrides } = apply({ officeLat: 1, officeLon: 2 }, 'officeAddress', { value: 'Via di Prova 1, Borgo Finto' });
    expect(overrides).not.toHaveProperty('officeLat');
  });
});
