import { application } from '../fixtures/factory.ts';
import { describe, expect, it } from 'vitest';
import { dailyTrend, proposals, proposalsCsv, type HistoryCard, type HistoryEntry, type Proposal, outcomes, proposalEvents, proposalStatus } from '../../src/domain/history.ts';
import { saveDailyReport } from '../../src/pipeline.ts';
import { demoBackend, demoSettings } from '../../src/web/demo.ts';

const card = (id: string, group: HistoryCard['group'] = 'confirmed', p: Partial<HistoryCard> = {}): HistoryCard =>
  ({ id, group, employer: 'Zorblat', title: `Ruolo ${id}`, url: `https://jobs.example.com/${id}`, score: 50, ...p });

const entry = (id: string, localDate: string, p: Partial<HistoryEntry> = {}): HistoryEntry => {
  const cards = p.cards ?? [];
  const n = (g: HistoryCard['group']) => cards.filter((c) => c.group === g).length;
  return {
    id, localDate, version: 1, createdAt: `${localDate}T07:00:00Z`, coverage: 'complete', target: 10,
    counts: { confirmed: n('confirmed'), missing: 10 - n('confirmed'), clarify: n('clarify'), updates: n('updates') },
    stats: null, ...p, cards,
  };
};

// come arriva dal server: dal più recente
const STATS = { total: 4, groups: { confirmed: 2, clarify: 1, excluded: 1, unverifiable: 0 }, stops: [] };
const HISTORY: HistoryEntry[] = [
  entry('4', '2026-12-22', { cards: [card('1', 'updates', { title: 'Ruolo nuovo', score: 70 }), card('9', 'updates')] }),
  entry('3', '2026-12-20', { version: 2, createdAt: '2026-12-20T13:00:00Z', coverage: 'partial', target: 8, stats: STATS, cards: [card('3', 'clarify')] }),
  entry('2', '2026-12-20', { cards: [card('2')] }),
  entry('1', '2026-12-19', { cards: [card('1'), card('4', 'clarify')] }),
];

describe('storico: andamento per giorno', () => {
  it('dal più vecchio, sommando le versioni e tenendo copertura e numeri dell\'ultima', () => {
    expect(dailyTrend(HISTORY)).toEqual([
      { date: '2026-12-19', confirmed: 1, clarify: 1, updates: 0, versions: 1, coverage: 'complete', target: 10, stats: null },
      { date: '2026-12-20', confirmed: 1, clarify: 1, updates: 0, versions: 2, coverage: 'partial', target: 8, stats: STATS },
      { date: '2026-12-22', confirmed: 0, clarify: 0, updates: 2, versions: 1, coverage: 'complete', target: 10, stats: null },
    ]);
  });
  it('l\'ordine in ingresso non conta e senza report non ci sono giorni', () => {
    expect(dailyTrend([...HISTORY].reverse())).toEqual(dailyTrend(HISTORY));
    expect(dailyTrend([])).toEqual([]);
  });
});

describe('storico: proposte già fatte', () => {
  it('una per annuncio, dal più recente, con gli aggiornamenti contati', () => {
    const list = proposals(HISTORY);
    // «9» compare solo come aggiornamento: la sua proposta non è nello storico
    expect(list.map((p) => p.id)).toEqual(['3', '2', '1', '4']);
    expect(list.find((p) => p.id === '1')).toEqual({
      id: '1', employer: 'Zorblat', title: 'Ruolo nuovo', url: 'https://jobs.example.com/1', score: 70, group: 'confirmed',
      firstReportedAt: '2026-12-19T07:00:00Z', firstReportId: '1', updates: 1,
    });
    expect(list.find((p) => p.id === '3')).toMatchObject({ group: 'clarify', updates: 0, firstReportId: '3' });
  });
  it('la stessa scheda in due report fatti insieme resta una proposta', () => {
    const twice = [entry('2', '2026-12-20', { version: 2, cards: [card('1')] }), entry('1', '2026-12-20', { cards: [card('1')] })];
    expect(proposals(twice)).toMatchObject([{ id: '1', firstReportId: '1', updates: 0 }]);
  });
});

describe('storico: CSV delle proposte', () => {
  const proposal: Proposal = { id: '1', employer: 'Zorblat', title: 'Buyer "senior"', url: 'https://jobs.example.com/1', score: 61, group: 'clarify', firstReportedAt: '2026-12-19T07:00:00Z', firstReportId: '1', updates: 2 };

  it('una riga per proposta, con lo stato della candidatura', () => {
    expect(proposalsCsv([proposal], () => 'Inviata')).toBe(
      '"segnalato_il","gruppo","datore","ruolo","link","punteggio","aggiornamenti","candidatura"\r\n'
      + '"2026-12-19T07:00:00Z","da_chiarire","Zorblat","Buyer ""senior""","https://jobs.example.com/1","61","2","Inviata"\r\n');
    expect(proposalsCsv([], () => '').trim().split('\r\n')).toHaveLength(1);
  });
  it.each(['=', '+', '-', '@', '\t', '\r'])('niente formule: campo che comincia con %j', (start) => {
    const bad = `${start}HYPERLINK("x")`;
    const csv = proposalsCsv([{ ...proposal, employer: bad, title: bad, url: bad }], () => bad);
    expect(csv.split(`"'${bad.replace(/"/g, '""')}"`)).toHaveLength(5);
    expect(csv).not.toContain(`,"${bad.replace(/"/g, '""')}"`);
  });
});

describe('storico della demo', () => {
  it('dieci giorni coerenti con le regole, una copertura parziale e un giorno con due versioni', async () => {
    const history = await demoBackend().history();
    const days = dailyTrend(history);
    expect(days).toHaveLength(10);
    expect(days.filter((d) => d.coverage === 'partial')).toHaveLength(1);
    expect(days.filter((d) => d.versions === 2)).toHaveLength(1);
    expect(history.map((e) => e.createdAt)).toEqual(history.map((e) => e.createdAt).sort().reverse());
    for (const e of history) {
      for (const g of ['confirmed', 'clarify', 'updates'] as const) expect(e.cards.filter((c) => c.group === g)).toHaveLength(e.counts[g]);
      expect(Object.values(e.stats!.groups).reduce((a, b) => a + b, 0)).toBe(e.stats!.total);
    }
    const list = proposals(history);
    expect(new Set(list.map((p) => p.id)).size).toBe(new Set(history.flatMap((e) => e.cards).filter((c) => c.group !== 'updates').map((c) => c.id)).size);
    expect(list.some((p) => p.updates > 0)).toBe(true);
  });

  it('il report di oggi non resta vuoto e non ripropone ciò che è già nello storico', async () => {
    const backend = demoBackend();
    const state = await backend.state();
    const before = proposals(await backend.history()).map((p) => p.id);
    await saveDailyReport(backend.post.bind(backend), demoSettings(), state);
    const today = (await backend.history())[0]!;
    expect(today.counts.confirmed).toBeGreaterThan(0);
    expect(today.counts.clarify).toBeGreaterThan(0);
    expect(today.stats!.total).toBe(state.items.length);
    expect(today.cards.filter((c) => before.includes(c.id))).toEqual([]);
    expect((await backend.report(today.id)).stats).toEqual(today.stats);
  });
});

describe('che fine hanno fatto le proposte', () => {
  const p = { id: '1', employer: 'Zorblat S.r.l.', title: 'Supply Chain Manager', url: 'https://jobs.example.com/1', score: 80, group: 'confirmed' as const, firstReportedAt: '2026-12-01T08:00:00Z', firstReportId: '1', updates: 0 };

  it('trova le candidature per numero o per datore e ruolo, non quelle di un altro annuncio', () => {
    const events = proposalEvents(p, [
      application({ id: '1', opportunityId: '1', status: 'saved' }),
      application({ id: '2', employer: 'Zorblat', status: 'applied', createdAt: '2026-12-11T10:00:00Z' }),
      application({ id: '3', opportunityId: '1', employer: 'Altra', title: 'Buyer', status: 'offer' }),
    ]);
    expect(events.map((e) => e.id)).toEqual(['1', '2']);
    expect(proposalStatus(events)).toBe('applied');
  });

  it('conta ogni passo raggiunto, anche dopo un rifiuto', () => {
    const list = [
      [application({ status: 'applied' }), application({ id: '2', status: 'interview' }), application({ id: '3', status: 'rejected' })],
      [application({ status: 'saved' })],
      [],
    ];
    expect(outcomes(list)).toEqual({ proposed: 3, kept: 2, sent: 1, interview: 1, offer: 0 });
    expect(proposalStatus(list[0]!)).toBe('rejected');
    expect(proposalStatus([])).toBeNull();
  });
});

describe('versioni dello stesso giorno', () => {
  const entry = (id: string, localDate: string, version: number, group: 'confirmed' | 'updates'): HistoryEntry => ({
    id, localDate, version, createdAt: `${localDate}T0${version}:00:00Z`, coverage: 'complete', target: 10,
    counts: { confirmed: 0, missing: 10, clarify: 0, updates: 0 }, stats: null,
    cards: [{ id: '1', group, employer: 'Zorblat', title: 'Buyer', url: 'https://jobs.example.com/1', score: 50 }],
  });

  it('lo stesso aggiornamento ripetuto conta una volta', () => {
    const list = proposals([entry('1', '2026-12-01', 1, 'confirmed'), entry('2', '2026-12-02', 1, 'updates'), entry('3', '2026-12-02', 2, 'updates')]);
    expect(list.map((p) => p.updates)).toEqual([1]);
  });
});
