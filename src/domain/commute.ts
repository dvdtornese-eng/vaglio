import type { Settings } from './settings.ts';
import type { CommuteCheck, Destination, DirectionCheck, Itinerary } from './types.ts';
import { addDays, localParts, minutesBetween, weekdayOf, zonedToUtc } from './time.ts';
import { containsTerm, fold, words } from './text.ts';
import { normalizeEmployer } from './employer.ts';

type Cfg = Settings['commute'];

const inBlackout = (date: string, ranges: Cfg['blackout']): boolean => {
  const md = date.slice(5);
  return ranges.some(({ from, to }) => (from <= to ? md >= from && md <= to : md >= from || md <= to));
};

/** Date future rappresentative: giorni scelti, fuori dai periodi esclusi, prima i giorni diversi. */
export function sampleDates(cfg: Cfg, timeZone: string, now = new Date()): string[] {
  const today = localParts(now, timeZone).date;
  const eligible: string[] = [];
  for (let i = 2; i < 120; i++) {
    const d = addDays(today, i);
    if (cfg.days.includes(weekdayOf(d)) && !inBlackout(d, cfg.blackout)) eligible.push(d);
    if (eligible.length >= cfg.samples * 7) break;
  }
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const d of eligible) if (picked.length < cfg.samples && !seen.has(weekdayOf(d))) { picked.push(d); seen.add(weekdayOf(d)); }
  for (const d of eligible) if (picked.length < cfg.samples && !picked.includes(d)) picked.push(d);
  return picked.sort();
}

type Way = 'outbound' | 'inbound';
const addMinutes = (at: Date, n: number): Date => new Date(at.getTime() + n * 60_000);

/** L'orario di quel giorno: quello scritto per il giorno della settimana, altrimenti quello generale. */
export function timeFor(cfg: Cfg, direction: Way, date: string): string {
  const own = cfg.dayTimes.find((d) => d.day === weekdayOf(date));
  return direction === 'outbound' ? (own?.arriveBy ?? cfg.outbound.arriveBy) : (own?.departAt ?? cfg.inbound.departAt);
}

/**
 * Che cosa chiedere al pianificatore. All'andata: arrivare a destinazione in tempo per essere alla scrivania.
 * Al ritorno: partire dalla fermata dopo essere usciti. Flessibilità e minuti d'ufficio contano qui.
 */
export function searchPlan(cfg: Cfg, direction: Way, date: string, timeZone: string, weekdayFrom = date): { time: Date; arriveBy: boolean } {
  const out = direction === 'outbound';
  const target = zonedToUtc(date, timeFor(cfg, direction, weekdayFrom), timeZone);
  const shift = out ? cfg.outbound.flexMinutes - cfg.officeExtraMinutes : cfg.officeExtraMinutes - cfg.inbound.flexMinutes;
  return { time: addMinutes(target, shift), arriveBy: out };
}

const SPEED = { slow: 0.9, normal: null, fast: 1.5 } as const;

/** Le scelte che cambiano gli itinerari proposti, non solo il loro giudizio. */
export const routingOptions = (cfg: Cfg) => ({
  modes: cfg.modes,
  walkSpeed: SPEED[cfg.walkSpeed],
  maxWalkLegMinutes: cfg.maxWalkLegMinutes,
  minTransferMinutes: cfg.minTransferMinutes,
});

/** Lo stesso giorno della settimana, il primo da domani: lì gli orari pubblicati ci sono quasi sempre. */
export function nearbyDate(date: string, timeZone: string, now = new Date()): string {
  const tomorrow = addDays(localParts(now, timeZone).date, 1);
  let d = tomorrow;
  while (weekdayOf(d) !== weekdayOf(date)) d = addDays(d, 1);
  return d < date ? d : date;
}

/** La prima data da domani dello stesso tipo (feriale con feriale, sabato con sabato): è quella con gli orari più completi. */
export function soonestLikeDate(date: string, timeZone: string, now = new Date()): string {
  const working = (d: string) => !['SA', 'SU'].includes(weekdayOf(d));
  let d = addDays(localParts(now, timeZone).date, 1);
  while (working(date) ? !working(d) : weekdayOf(d) !== weekdayOf(date)) d = addDays(d, 1);
  return d < date ? d : date;
}

/** Gestori che passano in una data vicina e spariscono nella data di prova: i loro orari non arrivano fin lì. */
export const missingOperators = (nearby: string[], wanted: string[]): string[] => {
  const have = new Set(wanted);
  return [...new Set(nearby)].filter((x) => !have.has(x)).sort();
};

export const blackedOut = (cfg: Cfg, date: string): boolean => inBlackout(date, cfg.blackout);

export interface Candidate { label: string; name: string; lat: number; lon: number; precision: string }

const km = (a: Candidate, b: Candidate): number =>
  Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos((a.lat * Math.PI) / 180));

/** Parole che non distinguono un indirizzo da un altro. */
const ROAD = new Set(['via', 'viale', 'piazza', 'piazzale', 'piazzetta', 'corso', 'largo', 'vicolo', 'strada', 'alzaia', 'ripa', 'foro', 'street', 'road', 'avenue']);
const FILLER = new Set(['del', 'della', 'dei', 'degli', 'delle']);
const tokens = (text: string) => words(fold(text)).split(' ');
const keywords = (text: string) => tokens(text).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !ROAD.has(w) && !FILLER.has(w));

/** Un indirizzo vero: una parola come "via" seguita da un numero civico. Un CAP o "2 giorni in sede" non lo sono. */
export const looksLikeAddress = (text: string): boolean =>
  /(?<![\p{L}])(via|viale|piazza|piazzale|corso|largo|vicolo|strada|alzaia|ripa|foro|street|road|avenue)\s[^,]*?,?\s*\d+/iu.test(text);

/**
 * La sede fra i risultati della ricerca sulla mappa. Il servizio risponde sempre con qualcosa, anche per un nome che
 * non conosce: vale solo un risultato che porta le parole cercate. Una città o un quartiere non bastano, e cercando
 * il nome del datore servono un posto, non una via o una fermata che si chiamano allo stesso modo.
 */
export function pickDestination(places: Candidate[], wanted: { employer: string } | { address: string }): Destination | null {
  if ('address' in wanted) {
    // la via è la parte che dice «via», «piazza»…: la città può venire prima o dopo e da sola non dice quale via
    const parts = wanted.address.split(',');
    const keys = keywords(parts.find((part) => tokens(part).some((w) => ROAD.has(w))) ?? parts[0]!);
    // tutte le parole della via: «Via Giuseppe Mazzini» non è «Via Giuseppe Verdi»
    const found = keys.length
      ? places.find((p) => p.precision !== 'zona' && keys.every((k) => keywords(p.name).includes(k)))
      : undefined;
    return found ? { label: found.label, lat: found.lat, lon: found.lon, precision: found.precision } : null;
  }
  const employer = normalizeEmployer(wanted.employer);
  const named = employer ? places.filter((p) => p.precision === 'luogo' && ` ${normalizeEmployer(p.name)} `.includes(` ${employer} `)) : [];
  const first = named[0];
  if (!first) return null;
  return {
    label: first.label, lat: first.lat, lon: first.lon, precision: 'trovata dal nome del datore',
    byName: true, ambiguous: named.some((p) => km(first, p) > 0.3),
  };
}

const isWalk = (mode: string) => mode === 'walk';

function measure(it: Itinerary, cfg: Cfg) {
  const violations: string[] = [];
  const walks = it.legs.filter((l) => isWalk(l.mode)).map((l) => l.minutes);
  const walk = walks.reduce((a, b) => a + b, 0);
  const transit = it.legs.filter((l) => !isWalk(l.mode));
  let transferWait = 0;
  let maxTransferWait = 0;
  let slack = Infinity;
  let pending = 0;
  let boarded = false;
  for (const leg of it.legs) {
    if (boarded) pending += leg.waitBefore;
    if (!isWalk(leg.mode)) {
      if (boarded) { transferWait += pending; maxTransferWait = Math.max(maxTransferWait, pending); slack = Math.min(slack, pending); }
      boarded = true;
      pending = 0;
    }
  }
  for (const leg of transit) {
    if (!(cfg.modes as string[]).includes(leg.mode)) violations.push(`mezzo non ammesso (${leg.mode})`);
    if (leg.line && cfg.excludedLines.some((x) => containsTerm(leg.line!, x))) violations.push(`linea esclusa (${leg.line})`);
    if (leg.operator && cfg.excludedOperators.some((x) => containsTerm(leg.operator!, x))) violations.push(`operatore escluso (${leg.operator})`);
  }
  const transfers = Math.max(it.transfers, transit.length - 1, 0);
  if (transfers > cfg.maxTransfers) violations.push(`${transfers} cambi (massimo ${cfg.maxTransfers})`);
  if (walk > cfg.maxWalkTotalMinutes) violations.push(`${walk} min a piedi (massimo ${cfg.maxWalkTotalMinutes})`);
  const longest = Math.max(0, ...walks);
  if (longest > cfg.maxWalkLegMinutes) violations.push(`${longest} min di cammino di fila (massimo ${cfg.maxWalkLegMinutes})`);
  if (maxTransferWait > cfg.maxTransferWaitMinutes) violations.push(`${maxTransferWait} min di attesa a un cambio (massimo ${cfg.maxTransferWaitMinutes})`);
  if (slack < cfg.minTransferMinutes) violations.push(`coincidenza di soli ${slack} min (minimo ${cfg.minTransferMinutes})`);
  return { violations, walk, transferWait };
}

/** Quello che si sa della data usata: orari che mancano e data cambiata. */
export interface DayNote {
  missing?: string[] | undefined;
  insteadOf?: string | undefined;
  /** Anche la data vicina usata al suo posto non ha tutti gli orari. */
  partial?: boolean | undefined;
}

/** "Gestore (bus), Gestore (tram)" diventa "Gestore (bus, tram)". */
export function operatorList(names: string[]): string {
  const byName = new Map<string, string[]>();
  for (const n of names) {
    const [, name = n, mode] = /^(.*) \(([^()]*)\)$/.exec(n) ?? [];
    byName.set(name, [...(byName.get(name) ?? []), ...(mode ? [mode] : [])]);
  }
  return [...byName].map(([name, modes]) => (modes.length ? `${name} (${modes.join(', ')})` : name)).join(', ');
}

const shortDate = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;

export function evaluateDirection(cfg: Cfg, direction: Way, date: string, itineraries: Itinerary[], timeZone: string, note: DayNote = {}): DirectionCheck {
  const out = direction === 'outbound';
  const rule = out ? cfg.outbound : cfg.inbound;
  const target = zonedToUtc(date, timeFor(cfg, direction, note.insteadOf ?? date), timeZone);
  const max = rule.maxMinutes;
  const clock = (at: Date) => localParts(at, timeZone);
  const extra = cfg.originExtraMinutes + cfg.officeExtraMinutes;
  const options = itineraries
    .map((it) => ({
      it,
      // porta a porta: partenza da casa e arrivo alla scrivania (o il contrario al ritorno)
      from: addMinutes(new Date(it.start), out ? -cfg.originExtraMinutes : -cfg.officeExtraMinutes),
      to: addMinutes(new Date(it.end), out ? cfg.officeExtraMinutes : cfg.originExtraMinutes),
    }))
    .filter((o) => (out ? o.to <= addMinutes(target, cfg.outbound.flexMinutes) : o.from >= addMinutes(target, -cfg.inbound.flexMinutes)))
    .map(({ it, from, to }) => {
      const m = measure(it, cfg);
      const journey = minutesBetween(from, to);
      const wait = Math.max(0, out ? minutesBetween(to, target) : minutesBetween(target, from));
      const total = journey + wait;
      if (cfg.maxInitialWaitMinutes != null && wait > cfg.maxInitialWaitMinutes) m.violations.push(out ? `${wait} min di anticipo (massimo ${cfg.maxInitialWaitMinutes})` : `${wait} min di attesa prima di partire (massimo ${cfg.maxInitialWaitMinutes})`);
      const early = out ? cfg.outbound.notBefore : null;
      if (early && (clock(from).date < date || clock(from).time < early)) m.violations.push(`partenza da casa alle ${clock(from).time} (non prima delle ${early})`);
      const late = out ? null : cfg.inbound.homeBy;
      if (late && (clock(to).date > date || clock(to).time > late)) m.violations.push(`a casa alle ${clock(to).time} (entro le ${late})`);
      const metric = cfg.limitBasis === 'journey' ? journey : total;
      return { it, journey, total, wait, metric, ...m };
    });
  const missing = note.missing ?? [];
  const base = {
    direction, date,
    ...(missing.length ? { missing } : {}),
    ...(note.insteadOf ? { insteadOf: note.insteadOf } : {}),
    ...(note.partial ? { partial: true } : {}),
    ...(extra ? { extraMinutes: extra } : {}),
  };
  const gap = missing.length ? `Gli orari di ${operatorList(missing)} non arrivano ancora al ${shortDate(note.insteadOf ?? date)}` : '';
  if (!options.length) return { ...base, verdict: 'unknown', totalMinutes: null, journeyMinutes: null, waitMinutes: null, walkMinutes: null, itinerary: null, reasons: ['Nessun itinerario disponibile dal servizio per questa data e ora', ...(gap ? [gap] : [])] };
  const rank = (o: (typeof options)[number]) => (o.violations.length ? 3 : o.metric <= max ? 0 : o.metric <= max + cfg.toleranceMinutes ? 1 : 2);
  const preferred = (o: (typeof options)[number]) => (cfg.preference === 'transfers' ? o.it.transfers : cfg.preference === 'walk' ? o.walk : 0);
  const best = options.sort((a, b) => rank(a) - rank(b) || a.violations.length - b.violations.length || preferred(a) - preferred(b) || a.total - b.total || a.journey - b.journey)[0]!;
  const r = rank(best);
  const reasons = [...best.violations];
  if (!best.violations.length && r > 0) reasons.push(`${best.metric} min contro un limite di ${max}`);
  let verdict: DirectionCheck['verdict'] = r === 0 ? 'pass' : r === 1 ? 'borderline' : 'fail';
  if (note.insteadOf) {
    reasons.push(`${gap}: provato il ${shortDate(date)}`);
    // una data dentro ferie e festività dà solo un'idea, in un senso e nell'altro
    if (blackedOut(cfg, date)) { verdict = 'unknown'; reasons.push('È un periodo di ferie o festività: risultato solo indicativo'); }
    else if (note.partial && verdict !== 'pass') { verdict = 'unknown'; reasons.push('Anche in quella data manca qualche orario'); }
  } else if (missing.length && verdict !== 'pass') {
    // con orari in meno può esistere un percorso migliore: non si può dire che non va
    verdict = 'unknown';
    reasons.push(gap);
  }
  return { ...base, verdict, totalMinutes: best.total, journeyMinutes: best.journey, waitMinutes: best.wait, walkMinutes: best.walk, itinerary: best.it, reasons };
}

type Verdict = DirectionCheck['verdict'];
function combine(verdicts: Verdict[], rule: Cfg['daysRequired']): Verdict {
  const count = (v: Verdict) => verdicts.filter((x) => x === v).length;
  if (rule === 'any') return count('pass') ? 'pass' : count('borderline') ? 'borderline' : count('unknown') ? 'unknown' : 'fail';
  if (rule === 'majority') {
    const half = verdicts.length / 2;
    if (count('pass') > half) return 'pass';
    if (count('pass') + count('borderline') > half) return 'borderline';
    return count('fail') > half ? 'fail' : 'unknown';
  }
  return count('fail') ? 'fail' : count('unknown') ? 'unknown' : count('borderline') ? 'borderline' : 'pass';
}

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export function evaluateCommute(cfg: Cfg, checks: DirectionCheck[], destination: CommuteCheck['destination'], source: string, now = new Date()): CommuteCheck {
  const bits: string[] = [];
  const verdicts: Verdict[] = [];
  for (const dir of ['outbound', 'inbound'] as const) {
    if (!cfg[dir].enabled) continue;
    const list = checks.filter((c) => c.direction === dir);
    const v = list.length ? combine(list.map((c) => c.verdict), cfg.daysRequired) : 'unknown';
    verdicts.push(v);
    // Il riepilogo mostra il caso peggiore, sempre con il totale.
    const worst = list.filter((c) => c.totalMinutes != null).sort((a, b) => b.totalMinutes! - a.totalMinutes!)[0];
    const name = dir === 'outbound' ? 'Andata' : 'Ritorno';
    bits.push(worst ? `${name} ${worst.totalMinutes} min in tutto (${worst.journeyMinutes} di viaggio${worst.extraMinutes ? `, di cui ${worst.extraMinutes} aggiunti da te` : ''}, ${worst.waitMinutes} ${dir === 'outbound' ? 'di anticipo' : 'di attesa'})` : `${name} non verificato`);
  }
  let verdict: Verdict = verdicts.includes('fail') ? 'fail' : !verdicts.length || verdicts.includes('unknown') ? 'unknown' : verdicts.includes('borderline') ? 'borderline' : 'pass';
  if (cfg.maxDailyMinutes != null && verdict !== 'unknown') {
    const sum = (['outbound', 'inbound'] as const).filter((d) => cfg[d].enabled)
      .reduce((a, d) => a + (avg(checks.filter((c) => c.direction === d && c.totalMinutes != null).map((c) => c.totalMinutes!)) ?? 0), 0);
    if (sum > cfg.maxDailyMinutes) {
      // con orari in meno i minuti veri possono essere di meno: il superamento non è dimostrato
      verdict = checks.some((c) => c.missing?.length && (!c.insteadOf || c.partial)) ? 'unknown' : 'fail';
      bits.push(`${sum} min al giorno (massimo ${cfg.maxDailyMinutes})`);
    }
  }
  const gaps = [...new Set(checks.flatMap((c) => c.missing ?? []))];
  if (gaps.length) bits.push(`orari incompleti nelle date di prova: ${operatorList(gaps)}`);
  // una sede indovinata dal nome non conferma niente, né in un senso né nell'altro
  if (destination?.byName && (cfg.destinationByName === 'clarify' || destination.ambiguous) && verdict !== 'unknown') {
    verdict = 'unknown';
    bits.push(destination.ambiguous ? 'più posti con il nome del datore: scegli la sede giusta' : 'sede trovata dal nome del datore: confermala');
  }
  return {
    state: verdict === 'pass' ? 'pass' : verdict === 'fail' ? 'fail' : 'unknown',
    borderline: verdict === 'borderline',
    summary: bits.join(' · '), destination, checks, source, checkedAt: now.toISOString(),
  };
}
