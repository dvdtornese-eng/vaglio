import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { evaluateCommute, evaluateDirection, looksLikeAddress, missingOperators, nearbyDate, operatorList, pickDestination, searchPlan, soonestLikeDate, timeFor, type Candidate } from '../../src/domain/commute.ts';
import { routeKey } from '../../src/domain/model.ts';
import { settingsSchema, type Settings } from '../../src/domain/settings.ts';
import type { Itinerary, Leg } from '../../src/domain/types.ts';
import { computeCommutes, type PipelineState, type Post } from '../../src/pipeline.ts';
import { item, settings } from '../fixtures/factory.ts';

const TZ = 'Europe/Rome';
const DATE = '2027-01-12'; // martedì, ora solare (UTC+1)
const cfg = (p: Record<string, unknown> = {}): Settings['commute'] => settingsSchema.parse({ commute: { enabled: true, ...p } }).commute;
const leg = (mode: string, minutes: number, p: Partial<Leg> = {}): Leg => ({ mode, minutes, waitBefore: 0, line: null, operator: null, from: 'A', to: 'B', ...p });
/** Orari scritti in ora di Roma. */
const trip = (from: string, to: string, p: Partial<Itinerary> = {}): Itinerary =>
  ({ start: `${DATE}T${from}:00+01:00`, end: `${DATE}T${to}:00+01:00`, transfers: 0, legs: [leg('rail', 40)], ...p });
const out = (c: Settings['commute'], ...its: Itinerary[]) => evaluateDirection(c, 'outbound', DATE, its, TZ);
const back = (c: Settings['commute'], ...its: Itinerary[]) => evaluateDirection(c, 'inbound', DATE, its, TZ);

describe('orari su misura', () => {
  it('un giorno può avere il suo orario, gli altri restano quelli generali', () => {
    const c = cfg({ dayTimes: [{ day: 'TU', departAt: '16:00' }] });
    expect(timeFor(c, 'inbound', DATE)).toBe('16:00');
    expect(timeFor(c, 'outbound', DATE)).toBe('09:00');
    expect(timeFor(c, 'inbound', '2027-01-14')).toBe('17:30');
  });
  it('flessibilità e minuti d\'ufficio spostano la richiesta al pianificatore', () => {
    const c = cfg({ outbound: { flexMinutes: 20 }, inbound: { flexMinutes: 15 }, officeExtraMinutes: 5 });
    expect(searchPlan(c, 'outbound', DATE, TZ)).toEqual({ time: new Date(`${DATE}T09:15:00+01:00`), arriveBy: true });
    expect(searchPlan(c, 'inbound', DATE, TZ)).toEqual({ time: new Date(`${DATE}T17:20:00+01:00`), arriveBy: false });
  });
  it('arrivare dopo l\'orario vale solo entro la flessibilità, senza contare anticipo', () => {
    expect(out(cfg(), trip('08:20', '09:10')).verdict).toBe('unknown');
    expect(out(cfg({ outbound: { flexMinutes: 20 } }), trip('08:20', '09:10'))).toMatchObject({ verdict: 'pass', totalMinutes: 50, waitMinutes: 0 });
  });
  it('uscendo in anticipo entro la flessibilità non c\'è attesa', () => {
    expect(back(cfg({ inbound: { flexMinutes: 15 } }), trip('17:20', '18:10'))).toMatchObject({ verdict: 'pass', totalMinutes: 50, waitMinutes: 0 });
    expect(back(cfg(), trip('17:20', '18:10')).verdict).toBe('unknown');
  });
  it('i minuti dichiarati entrano in viaggio e totale, non nel cammino', () => {
    const c = cfg({ originExtraMinutes: 7, officeExtraMinutes: 3 });
    expect(out(c, trip('08:00', '08:50'))).toMatchObject({ journeyMinutes: 60, waitMinutes: 7, totalMinutes: 67, walkMinutes: 0, extraMinutes: 10 });
    expect(back(c, trip('17:40', '18:20'))).toMatchObject({ journeyMinutes: 50, waitMinutes: 7, totalMinutes: 57 });
    // con 3 minuti fino alla scrivania, arrivare alle 08:59 è tardi
    expect(out(c, trip('08:00', '08:59')).verdict).toBe('unknown');
  });
  it('non uscire di casa prima di un\'ora e tornare entro un\'altra', () => {
    expect(out(cfg({ outbound: { notBefore: '07:45' } }), trip('07:30', '08:20')).reasons).toContain('partenza da casa alle 07:30 (non prima delle 07:45)');
    expect(back(cfg({ inbound: { homeBy: '18:30' } }), trip('17:46', '18:38')).reasons).toContain('a casa alle 18:38 (entro le 18:30)');
    expect(back(cfg({ inbound: { homeBy: '19:00' } }), trip('17:46', '18:38')).verdict).toBe('pass');
  });
  it('a parità di esito sceglie secondo la preferenza', () => {
    const fast = trip('08:10', '08:55', { transfers: 2, legs: [leg('walk', 15), leg('rail', 30)] });
    const direct = trip('08:00', '08:55', { transfers: 0, legs: [leg('walk', 2), leg('bus', 53)] });
    expect(out(cfg(), fast, direct).itinerary).toBe(fast);
    expect(out(cfg({ preference: 'transfers' }), fast, direct).itinerary).toBe(direct);
    expect(out(cfg({ preference: 'walk' }), fast, direct).itinerary).toBe(direct);
  });
  it('i treni a lunga percorrenza sono esclusi finché non li si sceglie', () => {
    const it_ = trip('08:00', '08:50', { legs: [leg('longdistance', 50)] });
    expect(out(cfg(), it_).verdict).toBe('fail');
    expect(out(cfg({ modes: ['longdistance'] }), it_).verdict).toBe('pass');
  });
});

describe('orari che mancano', () => {
  const slow = trip('07:30', '08:58');
  const quick = trip('08:10', '08:55');
  it('con orari in meno un percorso troppo lungo non dimostra niente', () => {
    const c = evaluateDirection(cfg(), 'outbound', DATE, [slow], TZ, { missing: ['Metro di esempio'] });
    expect(c.verdict).toBe('unknown');
    expect(c.reasons.join(' ')).toContain('Gli orari di Metro di esempio non arrivano ancora al 12/01');
  });
  it('un percorso che va bene resta valido', () => {
    expect(evaluateDirection(cfg(), 'outbound', DATE, [quick], TZ, { missing: ['Metro di esempio'] }).verdict).toBe('pass');
  });
  it('la data sostitutiva vale se è normale, è solo indicativa se cade nelle feste', () => {
    const note = { missing: ['Metro di esempio'], insteadOf: '2027-01-19' };
    expect(evaluateDirection(cfg(), 'outbound', DATE, [quick], TZ, note).verdict).toBe('pass');
    const holiday = evaluateDirection(cfg({ blackout: [{ from: '01-10', to: '01-15' }] }), 'outbound', DATE, [quick], TZ, note);
    expect(holiday.verdict).toBe('unknown');
    expect(holiday.totalMinutes).toBe(50);
  });
  it('per il confronto usa anche il primo giorno utile dello stesso tipo', () => {
    const now = new Date('2026-12-23T10:00:00Z'); // mercoledì
    expect(soonestLikeDate('2027-01-12', TZ, now)).toBe('2026-12-24');
    expect(soonestLikeDate('2027-01-16', TZ, now)).toBe('2026-12-26');
  });
  it('se anche la data vicina è incompleta, un percorso lungo non dimostra niente', () => {
    const c = evaluateDirection(cfg(), 'outbound', DATE, [slow], TZ, { missing: ['Metro'], insteadOf: '2027-01-19', partial: true });
    expect(c.verdict).toBe('unknown');
  });
  it('raggruppa i mezzi dello stesso gestore', () => {
    expect(operatorList(['Quux (bus)', 'Quux (tram)', 'Ferrovie finte (treno)', 'Altro'])).toBe('Quux (bus, tram), Ferrovie finte (treno), Altro');
  });
  it('con una data sostitutiva valgono gli orari del giorno che si voleva provare', () => {
    const c = cfg({ dayTimes: [{ day: 'TU', departAt: '13:00' }] });
    const note = { missing: ['Metro'], insteadOf: DATE };
    const early = { ...trip('13:10', '14:00'), start: '2027-01-14T13:10:00+01:00', end: '2027-01-14T14:00:00+01:00' };
    expect(evaluateDirection(c, 'inbound', '2027-01-14', [early], TZ, note)).toMatchObject({ verdict: 'pass', waitMinutes: 10 });
  });
  it('il limite giornaliero superato con orari in meno non è dimostrato', () => {
    const c = cfg({ inbound: { enabled: false }, maxDailyMinutes: 40 });
    const check = evaluateDirection(c, 'outbound', DATE, [quick], TZ, { missing: ['Metro'] });
    expect(evaluateCommute(c, [check], null, 'prova').state).toBe('unknown');
    expect(evaluateCommute(c, [evaluateDirection(c, 'outbound', DATE, [quick], TZ)], null, 'prova').state).toBe('fail');
  });
  it('confronta i gestori e sceglie lo stesso giorno della settimana, il primo da domani', () => {
    expect(missingOperators(['Treni', 'Metro', 'Metro'], ['Treni'])).toEqual(['Metro']);
    expect(nearbyDate('2027-01-12', TZ, new Date('2026-12-23T10:00:00Z'))).toBe('2026-12-29');
    expect(nearbyDate('2026-12-29', TZ, new Date('2026-12-23T10:00:00Z'))).toBe('2026-12-29');
  });
});

const place = (name: string, p: Partial<Candidate> = {}): Candidate => ({ label: `${name}, Borgo Finto`, name, lat: 43.1, lon: 12.2, precision: 'luogo', ...p });

describe('la sede del lavoro', () => {
  const employer = { employer: 'Quux Trasporti S.p.A.' };
  const address = { address: 'Via Inventata 4, Borgo Finto' };
  it('cercando il datore non vale un posto qualsiasi, né una via o una fermata omonime', () => {
    expect(pickDestination([place('Gelateria Centro'), place('Borgo Finto', { precision: 'zona' })], employer)).toBeNull();
    expect(pickDestination([place('Via Quux Trasporti', { precision: 'indirizzo' }), place('Quux Trasporti', { precision: 'fermata' })], employer)).toBeNull();
    expect(pickDestination([place('Gelateria'), place('Quux Trasporti magazzino')], employer)).toMatchObject({ byName: true, ambiguous: false, label: 'Quux Trasporti magazzino, Borgo Finto' });
  });
  it('più posti lontani con lo stesso nome sono un dubbio', () => {
    expect(pickDestination([place('Quux Trasporti'), place('Quux Trasporti', { lat: 43.2 })], employer)?.ambiguous).toBe(true);
  });
  it('per un indirizzo non vale un\'altra via con lo stesso numero, né la sola città', () => {
    expect(pickDestination([place('Via Vento 4', { precision: 'indirizzo' }), place('Borgo Finto', { precision: 'zona' })], address)).toBeNull();
    expect(pickDestination([place('Via Maria Inventata', { precision: 'indirizzo' })], address)).toMatchObject({ precision: 'indirizzo' });
  });
  it('la via si riconosce anche con la città davanti, e conta per intero', () => {
    const pick = (wanted: string, name: string) => pickDestination([place(name, { precision: 'indirizzo' })], { address: wanted })?.precision ?? null;
    expect(pick('Borgo Finto, Via Inventata 10', 'Via Inventata')).toBe('indirizzo');
    expect(pick('Borgo Finto, Via Inventata 10', 'Borgo Finto Centrale')).toBeNull();
    expect(pick('Via Inventata 10, Borgo Finto, Italia', 'Borgo Finto Centrale')).toBeNull();
    expect(pick('Via Primo Inventato 5, Borgo Finto', 'Via Primo Immaginato')).toBeNull();
  });
  it('un CAP o i giorni in sede non sono un indirizzo', () => {
    expect([looksLikeAddress('Via Inventata, 4 - Borgo Finto'), looksLikeAddress('20999 Borgo Finto'), looksLikeAddress('Borgo Finto, ibrido 2 giorni')]).toEqual([true, false, false]);
  });
  it.each<['clarify' | 'accept', boolean, string]>([['clarify', false, 'unknown'], ['accept', false, 'pass'], ['accept', true, 'unknown']])(
    'sede trovata dal nome, %s, più posti=%s => %s', (destinationByName, ambiguous, state) => {
      const c = cfg({ destinationByName, inbound: { enabled: false } });
      const destination = { label: 'x', lat: 1, lon: 1, precision: 'trovata dal nome del datore', byName: true, ambiguous };
      expect(evaluateCommute(c, [out(c, trip('08:10', '08:55'))], destination, 'prova').state).toBe(state);
    });
});

describe('il calcolo dall\'inizio alla fine', () => {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  // le date di prova cadono fra tre settimane o più; la metropolitana ha orari solo per dieci giorni
  const run = async (metroUntil: string, outsideCoverage: 'nearest' | 'keep' = 'nearest') => {
    const s = settings({ commute: { enabled: true, originLat: 43, originLon: 12, days: ['TU'], samples: 1, outsideCoverage, blackout: [{ from: day(0).slice(5), to: day(20).slice(5) }] } });
    const calls: { action: string; body: Record<string, unknown> }[] = [];
    let saved: any = null;
    const post = (async (action: string, body: Record<string, unknown> = {}) => {
      calls.push({ action, body });
      if (action === 'luoghi') return { places: [place('Via Inventata 1', { precision: 'indirizzo' })] };
      if (action === 'gestori') return { operators: String(body.time).slice(0, 10) <= metroUntil ? ['Treni', 'Metro'] : ['Treni'] };
      if (action === 'percorso') return { itineraries: [] };
      saved = body.routes;
      return {};
    }) as Post;
    const offer = item({ overrides: { officeAddress: 'Via Inventata 1' } });
    await computeCommutes(post, s, { items: [offer], applications: [], settingsVersion: 1, run: null, sources: [] }, { only: offer.id });
    expect(saved.key).toBe(routeKey(s, offer));
    return { calls, days: saved.days as { date: string; missing?: string[]; insteadOf?: string }[] };
  };
  it('quando mancano orari prova una data vicina e scrive quale', async () => {
    const { days, calls } = await run(day(10));
    expect(days).toHaveLength(2);
    expect(days[0]).toMatchObject({ missing: ['Metro'] });
    expect(days[0]!.date < day(10)).toBe(true);
    expect(days[0]!.insteadOf! > day(20)).toBe(true);
    expect(calls.filter((c) => c.action === 'percorso').map((c) => String(c.body.time).slice(0, 10))).toEqual([days[0]!.date, days[0]!.date]);
  });
  it('se si sceglie di tenere la data, la tiene e segnala i buchi', async () => {
    const { days } = await run(day(10), 'keep');
    expect(days[0]!.date > day(20)).toBe(true);
    expect(days[0]).toMatchObject({ missing: ['Metro'] });
    expect(days[0]!.insteadOf).toBeUndefined();
  });
  it('sceglie la data vicina con più orari, anche se non è lo stesso giorno della settimana', async () => {
    const first = soonestLikeDate(day(30), TZ);
    // se il primo feriale utile è già un martedì, le due date di confronto coincidono
    const { days } = await run(first);
    expect(days[0]).toMatchObject({ date: first, missing: ['Metro'] });
    expect(days[0]!.insteadOf! > day(20)).toBe(true);
  });
  it('gli annunci senza una sede trovata non bloccano quelli dopo', async () => {
    const s = settings({ commute: { enabled: true, originLat: 43, originLon: 12, samples: 1 } });
    // il calcolo usa l'ora vera: la verifica dell'annuncio deve essere recente, qualunque sia il giorno della prova
    const verification = { state: 'verified_open' as const, checkedAt: new Date().toISOString(), note: 'Presente in bacheca' };
    const unknown = Array.from({ length: 25 }, (_, i) => item({ id: String(i + 1), verification }));
    const good = item({ id: '99', verification, overrides: { officeAddress: 'Via Inventata 1' } });
    const saved: unknown[] = [];
    const post = (async (action: string, body: Record<string, unknown> = {}) => {
      if (action === 'luoghi') return { places: body.q === 'Via Inventata 1' ? [place('Via Inventata 1', { precision: 'indirizzo' })] : [] };
      if (action === 'gestori') return { operators: [] };
      if (action === 'percorso') return { itineraries: [] };
      saved.push(body.id);
      return {};
    }) as Post;
    await computeCommutes(post, s, { items: [...unknown, good], applications: [], settingsVersion: 1, run: null, sources: [] });
    expect(saved).toEqual(['99']);
  });
  it('con orari completi non aggiunge note', async () => {
    const { days } = await run('2099-01-01');
    expect(days.every((d) => !d.missing && !d.insteadOf)).toBe(true);
  });
});

describe('richiesta al servizio dei trasporti (PHP)', () => {
  const php = (code: string) => JSON.parse(execFileSync('php', ['-r', `require 'public/lib/trasporto.php'; echo json_encode(${code});`], { encoding: 'utf8' }));
  it('il treno non comprende la metropolitana, il cammino segue il limite, gli orari sono quelli programmati', () => {
    const q = php(`vg_domanda_percorso(['fromLat'=>43,'fromLon'=>12,'toLat'=>43.1,'toLon'=>12.1,'time'=>'2027-01-12T08:00:00Z','arriveBy'=>true,'modes'=>['rail'],'maxWalkLegMinutes'=>25,'walkSpeed'=>0.9,'minTransferMinutes'=>4])`);
    expect(q).toMatchObject({ transitModes: 'REGIONAL_RAIL,SUBURBAN', maxPreTransitTime: 1500, maxPostTransitTime: 1500, realtimeMode: 'OFF', pedestrianSpeed: 0.9, minTransferTime: 4 });
  });
  it('riconosce i mezzi e le zone', () => {
    expect(php(`array_map('vg_modo', ['HIGHSPEED_RAIL','REGIONAL_RAIL','SUBURBAN','SUBWAY','FUNICULAR'])`)).toEqual(['longdistance', 'rail', 'rail', 'subway', 'tram']);
    expect(php(`[vg_precisione(['type'=>'PLACE','category'=>'town']), vg_precisione(['type'=>'PLACE','category'=>'place_6']), vg_precisione(['type'=>'PLACE','category'=>'office_16']), vg_precisione(['type'=>'ADDRESS'])]`)).toEqual(['zona', 'zona', 'luogo', 'indirizzo']);
  });
});
