import { describe, expect, it } from 'vitest';
import type { StoredItem } from '../../src/domain/model.ts';
import { evaluate } from '../../src/domain/model.ts';
import { defaultPrefs, makeWidget, prefsSchema, type WidgetConfig } from '../../src/domain/prefs.ts';
import type { ApplicationEvent, Opportunity } from '../../src/domain/types.ts';
import type { Source } from '../../src/web/backend.ts';
import {
  NO_FILTERS, applicationRows, chartBars, inGroup, listFor, matchesFilters, metricValue, sourceNames, todos, withNote, yearlyTop, type TodoInput,
} from '../../src/web/widgets/data.ts';
import { NOW, application, item, settings } from '../fixtures/factory.ts';

const cfg = (patch: Partial<WidgetConfig> = {}) => makeWidget('elenco', 'e', { config: patch }).config;
const judge = (items: StoredItem[], apps: ApplicationEvent[] = [], s = settings()): Opportunity[] => evaluate(items, s, 1, apps, NOW);
const pay = (n: string) => `Guiderai il team e gestirai il budget. Contratto a tempo indeterminato. 3 giorni in ufficio, 2 giorni di smart working. ${n}`;

// quattro annunci inventati: due confermati, uno da chiarire, uno scartato
const items = [
  item({ id: '1', listing: { title: 'Supply Chain Manager', description: pay('RAL 45.000 - 50.000 euro.') }, firstSeenAt: '2026-12-23T08:00:00Z' }),
  item({ id: '2', listing: { title: 'Supply Chain Manager Sud', url: 'https://jobs.example.com/zorblat/2', employer: 'Quarzo Finto', location: 'Porto Finto', description: pay('RAL 60.000 - 70.000 euro.'), publishedAt: '2026-12-22T08:00:00Z' }, firstSeenAt: '2026-12-20T08:00:00Z' }),
  item({ id: '3', listing: { title: 'Supply Chain Manager Nord', url: 'https://jobs.example.com/zorblat/3', employer: 'Lumen Finta', location: 'Borgo Finto', description: pay('') }, firstSeenAt: '2026-12-21T08:00:00Z' }),
  item({ id: '4', listing: { title: 'Addetto reception', url: 'https://jobs.example.com/zorblat/4', employer: 'Cobalto Finto' }, firstSeenAt: '2026-12-21T08:00:00Z' }),
];
const ids = (list: Opportunity[]) => list.map((o) => o.id);
const source: Source = { id: '1', kind: 'greenhouse', token: 'finto', name: 'Bacheca finta', recruiter: false, enabled: true, checkedAt: null, result: 'ok', message: null };
const todoInput = (p: Partial<TodoInput> = {}): TodoInput => ({
  opportunities: judge(items), applications: [], sources: [source], reports: [{ id: '1', localDate: '2026-12-23', version: 1, createdAt: NOW.toISOString() }],
  run: { id: '1', status: 'completed', trigger: 'manual', startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), results: [], pending: 0 },
  settings: settings(), settingsVersion: 1, demo: false, now: NOW, ...p,
});

describe('elenco su misura', () => {
  const all = judge(items);

  it('parte da quattro annunci con esiti diversi', () => {
    expect(all.map((o) => o.assessment.group)).toEqual(['confirmed', 'confirmed', 'clarify', 'excluded']);
  });

  it('filtra per gruppo', () => {
    expect(ids(all.filter((o) => inGroup(o, 'vive'))).sort()).toEqual(['1', '2', '3']);
    expect(ids(all.filter((o) => inGroup(o, 'scartate')))).toEqual(['4']);
    expect(all.filter((o) => inGroup(o, 'tutte'))).toHaveLength(4);
  });

  it('filtra per parole, senza badare a maiuscole, in titolo, datore e sede', () => {
    const found = (text: string) => ids(all.filter((o) => matchesFilters(o, { ...NO_FILTERS, text }, settings())));
    expect(found('QUARZO')).toEqual(['2']);
    expect(found('porto finto')).toEqual(['2']);
    expect(found('reception')).toEqual(['4']);
  });

  it('con uno stipendio minimo lascia fuori chi non lo dichiara', () => {
    expect(ids(listFor(all, cfg({ group: 'vive', minSalary: 55_000 }), settings()))).toEqual(['2']);
    expect(yearlyTop(all[2]!, 'EUR')).toBeNull();
    expect(yearlyTop(all[0]!, 'CHF')).toBeNull();
  });

  it('ordina per stipendio e per data, con i dati mancanti in fondo', () => {
    expect(ids(listFor(all, cfg({ sort: 'ral' }), settings()))).toEqual(['2', '1', '3']);
    expect(ids(listFor(all, cfg({ sort: 'recenti' }), settings()))[0]).toBe('2');
  });

  it('solo da remoto non inventa: conta i giorni scritti o corretti a mano', () => {
    const remote = judge([item({ id: '9', overrides: { officeDays: 0 } })]);
    expect(remote.filter((o) => matchesFilters(o, { ...NO_FILTERS, remoteOnly: true }, settings()))).toHaveLength(1);
    expect(all.filter((o) => matchesFilters(o, { ...NO_FILTERS, remoteOnly: true }, settings()))).toHaveLength(0);
  });

  it('un tragitto non calcolato non passa un limite di minuti', () => {
    expect(listFor(all, cfg({ maxMinutes: 600 }), settings())).toEqual([]);
  });
});

describe('grafico', () => {
  const all = judge(items);
  const ctx = { settings: settings(), limit: 8, sourceName: sourceNames(items, [source]) };
  const shape = (d: Parameters<typeof chartBars>[1], limit = 8) => chartBars(all, d, { ...ctx, limit }).map((b) => [b.label, b.items.length]);

  it('conta per sede e per fonte', () => {
    expect(shape('sede')).toEqual([['Borgo Finto', 3], ['Porto Finto', 1]]);
    expect(shape('fonte')).toEqual([['Bacheca finta', 4]]);
  });

  it('per motivo conta solo gli annunci fermati', () => {
    expect(shape('motivo')).toEqual([['Ruolo', 1]]);
  });

  it('gli stipendi vanno per fascia, con le fasce vuote in mezzo e i non dichiarati in fondo', () => {
    const bars = shape('ral');
    expect(bars.map((b) => b[1])).toEqual([2, 0, 1, 1]);
    expect(bars.at(-1)![0]).toBe('Non dichiarata');
  });

  it('oltre il limite somma il resto senza perdere annunci', () => {
    const bars = shape('arrivo', 2);
    expect(bars).toHaveLength(2);
    expect(bars.reduce((n, b) => n + (b[1] as number), 0)).toBe(4);
    expect(bars[1]![0]).toBe('Giorni precedenti');
  });
});

describe('numeri', () => {
  const applications = [
    application({ id: '1', employer: 'Vetreria Finta', title: 'Planner', status: 'applied', createdAt: '2026-12-10T10:00:00Z' }),
    application({ id: '2', employer: 'Vetreria Finta', title: 'Planner', status: 'interview', createdAt: '2026-12-12T10:00:00Z' }),
    application({ id: '3', employer: 'Torneria Finta', title: 'Buyer', status: 'saved' }),
  ];
  const input = { opportunities: judge(items), applications, sources: [source, { ...source, id: '2', result: 'errore' as const }], settings: settings(), now: NOW };

  it('conta annunci, candidature e fonti, con la pagina corrispondente', () => {
    expect(metricValue('confermate', input)).toMatchObject({ value: 2, href: '#/annunci?gruppo=confirmed' });
    expect(metricValue('chiarire', input).value).toBe(1);
    expect(metricValue('nuove', input)).toMatchObject({ value: 1, href: null });
    expect(metricValue('inviate', input).value).toBe(1);
    expect(metricValue('colloqui', input).value).toBe(1);
    expect(metricValue('fonti', input)).toMatchObject({ value: 2, hint: '1 non risponde' });
    expect(metricValue('obiettivo', input)).toMatchObject({ value: 2, of: 10, hint: 'ne mancano 8' });
  });

  it('una candidatura è una riga, con l’ultimo stato annotato', () => {
    const rows = applicationRows(applications);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.current.employer === 'Vetreria Finta')).toMatchObject({ sent: true, current: { status: 'interview' } });
  });
});

describe('da fare', () => {
  it('propone di salvare le confermate e di chiarire ciò che manca', () => {
    const list = todos(todoInput());
    expect(list.map((t) => t.id).sort()).toEqual(['annuncio-1', 'annuncio-2', 'annuncio-3']);
    expect(list.filter((t) => t.type === 'decide')).toHaveLength(2);
    expect(list.find((t) => t.id === 'annuncio-3')).toMatchObject({ type: 'clarify', title: 'Chiarisci lo stipendio' });
    expect(list.find((t) => t.id === 'annuncio-4')).toBeUndefined();
  });

  it('mette prima la candidatura pronta, con il link all’annuncio e il comando per annotarla', () => {
    const applications = [application({ opportunityId: '1', status: 'ready' })];
    const list = todos(todoInput({ opportunities: judge(items, applications), applications }));
    expect(list[0]).toMatchObject({ type: 'send', actions: [{ kind: 'external', href: 'https://jobs.example.com/zorblat/1001' }, { kind: 'status', status: 'applied' }] });
  });

  it('non ripropone una candidatura già inviata', () => {
    const applications = [application({ opportunityId: '1', status: 'applied' })];
    const list = todos(todoInput({ opportunities: judge(items, applications), applications }));
    expect(list.some((t) => t.id === 'annuncio-1' || t.type === 'send')).toBe(false);
  });

  it('segnala fonte che non risponde, criteri mancanti e report da preparare', () => {
    const list = todos(todoInput({ sources: [{ ...source, result: 'errore' }], settingsVersion: 0, reports: [] }));
    expect(list.slice(0, 2).map((t) => t.type)).toEqual(['setup', 'problem']);
    expect(list.at(-1)!.type).toBe('report');
  });

  it('chiede di ricontrollare ciò che non è verificato; nella demo il comando è spento con il motivo', () => {
    const opportunities = judge([item({ verification: { state: 'unverifiable', checkedAt: NOW.toISOString(), note: 'Da confermare' } })]);
    const action = (demo: boolean) => todos(todoInput({ opportunities, demo })).find((t) => t.type === 'verify')!.actions[0]!;
    expect(action(false)).toMatchObject({ kind: 'recheck', off: undefined });
    expect(action(true)).toMatchObject({ kind: 'recheck', off: 'Nella demo non ci sono pagine da ricontrollare' });
  });

  it('senza niente in sospeso è vuoto', () => {
    expect(todos(todoInput({ opportunities: [] }))).toEqual([]);
  });
});

describe('nota', () => {
  it('scrive nella vista giusta e resta una disposizione valida', () => {
    const prefs = prefsSchema.parse({
      activeView: 'b',
      views: ['a', 'b'].map((id) => ({ id, name: id, widgets: [makeWidget('nota', 'n')] })),
    });
    const next = withNote(prefs, 'a', 'n', 'richiamare lunedì');
    expect(next.views.map((v) => v.widgets[0]!.config.note)).toEqual(['richiamare lunedì', '']);
    expect(prefsSchema.safeParse(next).success).toBe(true);
    expect(withNote(defaultPrefs(), 'oggi', 'assente', 'x')).toEqual(defaultPrefs());
  });
});
