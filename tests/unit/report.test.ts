import { describe, expect, it } from 'vitest';
import { criterionStops } from '../../src/domain/analytics.ts';
import { evaluate } from '../../src/domain/model.ts';
import { buildReport, toCsv, toMarkdown, type Coverage } from '../../src/domain/report.ts';
import type { ApplicationEvent, Opportunity } from '../../src/domain/types.ts';
import type { StoredItem } from '../../src/domain/model.ts';
import { DESCRIPTION, NOW, application, item, listing, settings } from '../fixtures/factory.ts';

const s = settings();
const report = (items: StoredItem[], apps: ApplicationEvent[] = [], coverage: Coverage = 'complete') => {
  const opportunities: Opportunity[] = evaluate(items, s, 1, apps, NOW);
  return buildReport({ opportunities, settings: s, settingsVersion: 1, coverage, limits: [], now: NOW });
};

describe('report', () => {
  it('le candidature inviate non compaiono', () => {
    const r = report([item()], [application({ opportunityId: '1' })]);
    expect([...r.confirmed, ...r.clarify, ...r.updates]).toEqual([]);
  });

  it('estratti e annunci chiusi non compaiono', () => {
    const r = report([
      item({ id: '1', verification: { state: 'discovered', checkedAt: '2026-12-23T08:00:00Z', note: '' } }),
      item({ id: '2', listing: { sourceJobId: '2' }, verification: { state: 'verified_closed', checkedAt: '2026-12-23T08:00:00Z', note: '' } }),
    ]);
    expect([...r.confirmed, ...r.clarify, ...r.updates]).toEqual([]);
  });

  it('un annuncio già segnalato e invariato non torna', () => {
    const r = report([item({ reportedAt: '2026-12-22T08:00:00Z', updatedAt: '2026-12-21T08:00:00Z' })]);
    expect([...r.confirmed, ...r.clarify, ...r.updates]).toEqual([]);
  });

  it('RAL cambiata su un annuncio segnalato => aggiornamento, non novità', () => {
    const r = report([item({
      reportedAt: '2026-12-21T08:00:00Z', updatedAt: '2026-12-22T08:00:00Z',
      previous: listing(), listing: { description: DESCRIPTION.replace('45.000 - 50.000', '50.000 - 55.000') },
    })]);
    expect(r.confirmed).toEqual([]);
    expect(r.clarify).toEqual([]);
    expect(r.updates).toHaveLength(1);
    expect(r.updates[0]!.changes.find((c) => c.field === 'RAL')).toEqual({ field: 'RAL', before: '45000–50000 EUR', after: '50000–55000 EUR' });
  });

  it('il datore di un cliente anonimo non diventa il recruiter', () => {
    const r = report([item({ recruiterSource: true, listing: { employer: 'Selezioni Fittizie', description: `Per il nostro cliente. ${DESCRIPTION}` } })]);
    expect(r.clarify).toHaveLength(1);
    expect(r.clarify[0]!.employer).toBe('Datore anonimo');
  });

  it.each<[Coverage, string]>([['complete', 'Nessuna.'], ['failed', 'questo non significa che non ci siano offerte']])(
    'zero risultati, copertura %s', (coverage, text) => {
      const r = report([], [], coverage);
      expect(r.counts).toEqual({ confirmed: 0, missing: 10, clarify: 0, updates: 0 });
      expect(toMarkdown(r)).toContain(text);
      expect(toCsv(r).trim().split('\r\n')).toHaveLength(1);
    });

  it('il totale non supera l\'obiettivo giornaliero', () => {
    const r = report(Array.from({ length: 15 }, (_, i) => item({ id: String(i), listing: { sourceJobId: String(i), url: `https://jobs.example.com/${i}` } })));
    expect(r.confirmed).toHaveLength(10);
    expect(r.counts.missing).toBe(0);
  });
});

describe('numeri, aggiornamenti e colonne dello storico', () => {
  const updated = () => item({
    id: '2', reportedAt: '2026-12-21T23:30:00Z', updatedAt: '2026-12-22T08:00:00Z',
    previous: listing(), listing: { sourceJobId: '2', url: 'https://jobs.example.com/2', description: DESCRIPTION.replace('45.000 - 50.000', '50.000 - 55.000') },
  });

  it('il report registra i numeri di tutti gli annunci archiviati', () => {
    const items = [item(), updated(), item({ id: '3', listing: { sourceJobId: '3', url: 'https://jobs.example.com/3', title: 'Graphic Designer' } })];
    const r = report(items);
    expect(r.stats!.total).toBe(3);
    expect(r.stats!.groups).toEqual({ confirmed: 2, clarify: 0, excluded: 1, unverifiable: 0 });
    expect(r.stats!.stops).toEqual(criterionStops(evaluate(items, s, 1, [], NOW)));
    expect(r.stats!.stops.map((x) => x.id)).toContain('role');
  });

  it('Markdown: gli aggiornamenti dicono quando erano già stati segnalati, nel fuso del report', () => {
    const text = toMarkdown(report([updated()]));
    expect(text).toContain('- Già segnalato il 22/12/2026');
    expect(toMarkdown(report([item()]))).not.toContain('Già segnalato');
  });

  it('Markdown: le schede nuove in tutto si dicono solo se ce ne sono da chiarire', () => {
    expect(toMarkdown(report([item()]))).not.toContain('Schede nuove in tutto');
    const r = report([item(), item({ id: '2', recruiterSource: true, listing: { sourceJobId: '2', url: 'https://jobs.example.com/2' } })]);
    expect(r.counts).toMatchObject({ confirmed: 1, clarify: 1 });
    expect(toMarkdown(r)).toContain('Schede nuove in tutto, confermate e da chiarire: 2/10. Ne mancano 8 per arrivare all\'obiettivo.');
  });

  it('CSV: segnalato_prima e cambiamenti stanno prima di schema', () => {
    const [head, row] = toCsv(report([updated()])).trim().split('\r\n');
    expect(head).toContain('"da_chiarire","segnalato_prima","cambiamenti","criteri","schema"');
    expect(row).toContain('"2026-12-21T23:30:00Z","RAL: 45000–50000 EUR → 50000–55000 EUR; Descrizione: versione precedente → testo modificato","1","1"');
    expect(toCsv(report([item()]))).toContain(',"","","1","1"');
  });
});

describe('CSV: niente formule iniettate', () => {
  it.each(['=', '+', '-', '@', '\t', '\r'])('campo che comincia con %j', (start) => {
    const bad = `${start}HYPERLINK("https://evil.example","x")`;
    const r = report([item({ listing: { title: `Supply Chain Manager`, location: bad, employer: bad, url: bad } })]);
    const csv = toCsv(r);
    expect(r.confirmed.length + r.clarify.length).toBe(1);
    expect(csv).toContain(`"'${bad.replace(/"/g, '""')}"`);
    expect(csv).not.toContain(`,"${bad.replace(/"/g, '""')}"`);
  });
});

describe('più report nello stesso giorno', () => {
  const build = (items: StoredItem[], earlier: ReturnType<typeof report> | null = null, apps: ApplicationEvent[] = [], now = NOW) =>
    buildReport({ opportunities: evaluate(items, s, 1, apps, NOW), settings: s, settingsVersion: 1, coverage: 'complete', limits: [], now, earlier });
  const reported = { reportedAt: '2026-12-23T08:30:00Z', updatedAt: '2026-12-23T08:00:00Z' };

  it('la seconda versione ripete le proposte di oggi e aggiunge le nuove', () => {
    const first = build([item()]);
    const second = build([item(reported), item({ id: '2', listing: { sourceJobId: '2', url: 'https://jobs.example.com/zorblat/2', employer: 'Quibix', publisher: 'Quibix' } })], first);
    expect(second.confirmed.map((c) => c.id).sort()).toEqual(['1', '2']);
    expect(second.confirmed.every((c) => c.previouslyReportedAt === null)).toBe(true);
    expect(second.counts.confirmed).toBe(2);
  });

  it('il report di ieri non viene ripetuto', () => {
    const first = build([item()]);
    const next = build([item(reported)], first, [], new Date('2026-12-24T07:00:00Z'));
    expect(next.confirmed).toEqual([]);
  });

  it('una proposta di oggi nel frattempo inviata esce, e il report lo dice', () => {
    const first = build([item()]);
    const second = build([item(reported)], first, [application({ opportunityId: '1' })]);
    expect(second.confirmed).toEqual([]);
    expect(second.limits.join(' ')).toContain('non passano più, o già inviate: 1');
  });

  it('due copie della stessa opportunità non diventano due proposte', () => {
    const copy = item({ id: '2', listing: { provider: 'lever', sourceJobId: 'abc', url: 'https://jobs.example.com/copia' } });
    const r = build([item(), copy]);
    expect(r.confirmed).toHaveLength(1);
    expect(r.limits.join(' ')).toContain('Doppioni non ripetuti: 1');
    // e non ricompare il giorno dopo perché l'originale è già stato proposto
    expect(build([item(reported), copy], null, [], new Date('2026-12-24T07:00:00Z')).confirmed).toEqual([]);
  });

  it('la versione dei criteri è nel Markdown e nel CSV', () => {
    const r = build([item()]);
    expect(toMarkdown(r)).toContain('Criteri: versione 1.');
    expect(toCsv(r).split('\r\n')[0]).toContain('"criteri","schema"');
  });

  it('il cambio mostrato oggi resta anche nella terza versione', () => {
    const first = build([item()]);
    const changed = { previous: listing(), listing: { description: DESCRIPTION.replace('45.000 - 50.000', '50.000 - 55.000') }, updatedAt: '2026-12-23T08:45:00Z' };
    const second = build([item({ ...changed, reportedAt: '2026-12-23T08:30:00Z' })], first);
    expect(second.confirmed[0]!.changes.map((c) => c.field)).toContain('RAL');
    // il salvataggio della seconda versione cancella la versione vecchia e sposta la data di segnalazione
    const third = build([item({ listing: changed.listing, updatedAt: changed.updatedAt, reportedAt: '2026-12-23T08:50:00Z' })], second);
    expect(third.confirmed[0]!.changes).toEqual(second.confirmed[0]!.changes);
    expect(third.confirmed[0]!.previouslyReportedAt).toBeNull();
  });
});
