import type { Settings } from './settings.ts';
import type { CommuteCheck, DirectionCheck, Itinerary } from './types.ts';
import { addDays, localParts, minutesBetween, weekdayOf, zonedToUtc } from './time.ts';
import { containsTerm } from './text.ts';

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

export function evaluateDirection(cfg: Cfg, direction: 'outbound' | 'inbound', date: string, itineraries: Itinerary[], timeZone: string): DirectionCheck {
  const out = direction === 'outbound';
  const rule = out ? cfg.outbound : cfg.inbound;
  const target = zonedToUtc(date, out ? cfg.outbound.arriveBy : cfg.inbound.departAt, timeZone);
  const max = rule.maxMinutes;
  const options = itineraries
    .filter((it) => (out ? Date.parse(it.end) <= target.getTime() : Date.parse(it.start) >= target.getTime()))
    .map((it) => {
      const m = measure(it, cfg);
      const journey = minutesBetween(it.start, it.end);
      const total = out ? minutesBetween(it.start, target) : minutesBetween(target, it.end);
      const wait = total - journey;
      if (cfg.maxInitialWaitMinutes != null && wait > cfg.maxInitialWaitMinutes) m.violations.push(out ? `${wait} min di anticipo (massimo ${cfg.maxInitialWaitMinutes})` : `${wait} min di attesa prima di partire (massimo ${cfg.maxInitialWaitMinutes})`);
      const metric = cfg.limitBasis === 'journey' ? journey : total;
      return { it, journey, total, wait, metric, ...m };
    });
  const base = { direction, date };
  if (!options.length) return { ...base, verdict: 'unknown', totalMinutes: null, journeyMinutes: null, waitMinutes: null, walkMinutes: null, itinerary: null, reasons: ['Nessun itinerario disponibile dal servizio per questa data e ora'] };
  const rank = (o: (typeof options)[number]) => (o.violations.length ? 3 : o.metric <= max ? 0 : o.metric <= max + cfg.toleranceMinutes ? 1 : 2);
  const best = options.sort((a, b) => rank(a) - rank(b) || a.violations.length - b.violations.length || a.total - b.total || a.journey - b.journey)[0]!;
  const r = rank(best);
  const reasons = [...best.violations];
  if (!best.violations.length && r > 0) reasons.push(`${best.metric} min contro un limite di ${max}`);
  return {
    ...base, verdict: r === 0 ? 'pass' : r === 1 ? 'borderline' : 'fail',
    totalMinutes: best.total, journeyMinutes: best.journey, waitMinutes: best.wait, walkMinutes: best.walk, itinerary: best.it, reasons,
  };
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
    bits.push(worst ? `${name} ${worst.totalMinutes} min in tutto (${worst.journeyMinutes} di viaggio, ${worst.waitMinutes} ${dir === 'outbound' ? 'di anticipo' : 'di attesa'})` : `${name} non verificato`);
  }
  let verdict: Verdict = verdicts.includes('fail') ? 'fail' : !verdicts.length || verdicts.includes('unknown') ? 'unknown' : verdicts.includes('borderline') ? 'borderline' : 'pass';
  if (cfg.maxDailyMinutes != null && verdict !== 'unknown') {
    const sum = (['outbound', 'inbound'] as const).filter((d) => cfg[d].enabled)
      .reduce((a, d) => a + (avg(checks.filter((c) => c.direction === d && c.totalMinutes != null).map((c) => c.totalMinutes!)) ?? 0), 0);
    if (sum > cfg.maxDailyMinutes) { verdict = 'fail'; bits.push(`${sum} min al giorno (massimo ${cfg.maxDailyMinutes})`); }
  }
  return {
    state: verdict === 'pass' ? 'pass' : verdict === 'fail' ? 'fail' : 'unknown',
    borderline: verdict === 'borderline',
    summary: bits.join(' · '), destination, checks, source, checkedAt: now.toISOString(),
  };
}
