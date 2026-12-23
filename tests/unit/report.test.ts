import { describe, expect, it } from 'vitest';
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
