import type { Settings } from './settings.ts';
import { isAggregator } from './aggregators.ts';
import { checkBlacklist, normalizeEmployer } from './employer.ts';
import { containsTerm, fold, matching } from './text.ts';
import { SENT_STATUSES, type ApplicationEvent, type Assessment, type Gate, type Group, type Opportunity, type Salary } from './types.ts';

export interface AssessContext { settings: Settings; settingsVersion: number; applications: ApplicationEvent[]; now?: Date }

/** null = datore non identificato: il recruiter che pubblica per un cliente anonimo non lo è. */
export function effectiveEmployer(o: Opportunity): string | null {
  if (o.overrides.employer) return o.overrides.employer;
  // Adzuna e Jooble riportano spesso annunci di agenzie: chi pubblica non è per forza il datore
  const imported = o.listing.provider === 'page' || o.listing.provider === 'manual' || isAggregator(o.listing.provider);
  if (o.recruiterSource || (imported && o.extraction.anonymousClient.value)) return null;
  return o.listing.employer;
}

export function effectiveSalary(o: Opportunity): Salary | null {
  const { salaryMin, salaryMax } = o.overrides;
  if (salaryMin == null && salaryMax == null) return o.extraction.salary.value;
  return { min: salaryMin ?? null, max: salaryMax ?? null, currency: o.extraction.salary.value?.currency ?? 'EUR', period: 'year' };
}

export type SalaryClass = 'undisclosed' | 'not_comparable' | 'below_target' | 'overlaps_target' | 'meets_target' | 'above_target';
export function classifySalary(s: Salary | null, c: Settings['compensation']): SalaryClass {
  if (!s || (s.min == null && s.max == null)) return 'undisclosed';
  if (s.period !== 'year' || s.currency !== c.currency || c.targetMin == null) return 'not_comparable';
  if (s.max != null && s.max < c.targetMin) return 'below_target';
  if (s.min != null && s.min >= c.targetMin) return c.targetMax != null && s.min > c.targetMax ? 'above_target' : 'meets_target';
  return 'overlaps_target';
}

export const formatSalary = (s: Salary | null): string => {
  if (!s || (s.min == null && s.max == null)) return 'non dichiarata';
  const n = (v: number) => v.toLocaleString('it-IT', { useGrouping: 'always' });
  const range = s.min != null && s.max != null ? (s.min === s.max ? n(s.min) : `${n(s.min)}–${n(s.max)}`) : s.min != null ? `da ${n(s.min)}` : `fino a ${n(s.max!)}`;
  return `${range} ${s.currency}${s.period === 'month' ? ' al mese' : ''}`;
};

export function workModeLabel(o: Opportunity): string {
  const office = o.overrides.officeDays ?? (o.extraction.officeDays.state === 'confirmed' ? o.extraction.officeDays.value : null);
  const home = o.extraction.remoteDays.state === 'confirmed' ? o.extraction.remoteDays.value : null;
  if (office === 0) return 'Da remoto';
  if (office != null) return `${office} in ufficio${home != null ? `, ${home} da casa` : ''}`;
  if (home != null) return `${home} giorni da casa, ufficio da verificare`;
  if (o.extraction.workLabel === 'hybrid' || o.extraction.workLabel === 'days_stated') return 'Ibrido: giorni da verificare';
  return 'Modalità non indicata';
}

function workGate(o: Opportunity, s: Settings): Gate | null {
  const w = s.workMode;
  if (w.officeDays == null) return null;
  const g = (state: Gate['state'], reason: string, excerpt: string | null = null): Gate =>
    ({ id: 'workMode', label: 'Giorni in ufficio', state, reason, excerpt, action: state === 'fail' ? w.onMismatch : w.onUnknown });
  const ok = (n: number) => (w.match === 'exact' ? n === w.officeDays : n <= w.officeDays!);
  const { officeDays, remoteDays } = o.extraction;
  const excerpt = officeDays.excerpt ?? remoteDays.excerpt;
  const want = `${w.match === 'exact' ? 'esattamente' : 'al massimo'} ${w.officeDays}`;
  if (o.overrides.officeDays != null) return g(ok(o.overrides.officeDays) ? 'pass' : 'fail', `${o.overrides.officeDays} giorni in ufficio (corretto a mano)`);
  if (officeDays.state === 'confirmed' && officeDays.value != null) {
    const n = officeDays.value;
    if (!ok(n)) return g('fail', `${n} giorni in ufficio, richiesti ${want}`, excerpt);
    if (w.match === 'exact' && n > 0 && n < 5 && remoteDays.state !== 'confirmed') return g('unknown', `${n} giorni in ufficio, giorni da casa non indicati`, excerpt);
    return g('pass', `${n} giorni in ufficio`, excerpt);
  }
  if (remoteDays.state === 'confirmed' && remoteDays.value != null) {
    const derived = 5 - remoteDays.value;
    if (!ok(derived)) return g('fail', `${remoteDays.value} giorni da casa: ${derived} in ufficio, richiesti ${want}`, excerpt);
    return g('unknown', `${remoteDays.value} giorni da casa; giorni in ufficio da confermare`, excerpt);
  }
  return g('unknown', o.extraction.workLabel === 'unknown' ? 'Modalità di lavoro non indicata' : 'Ibrido o smart working senza uno schema garantito', excerpt);
}

// Le maglie che una pista non supera anche senza testo completo: si basano su datore, titolo e dati dichiarati.
const HARD_GATES = ['blacklist', 'applied', 'role', 'salary', 'location', 'contract'];

export function assess(o: Opportunity, ctx: AssessContext): Assessment {
  const { settings: s } = ctx;
  const now = ctx.now ?? new Date();
  const gates: Gate[] = [];
  const add = (id: string, label: string, state: Gate['state'], action: Gate['action'], reason: string, excerpt: string | null = null) =>
    gates.push({ id, label, state, action, reason, excerpt });
  const x = o.extraction;
  const l = o.listing;
  const text = `${l.title}\n${l.description}`;
  const partial = isAggregator(l.provider);

  if (x.spontaneous.value) add('vacancy', 'Posizione specifica', 'fail', 'exclude', 'Candidatura spontanea o talent community', x.spontaneous.excerpt);

  const age = (now.getTime() - Date.parse(o.verification.checkedAt)) / 3_600_000;
  if (o.verification.state === 'verified_closed' || x.closedSignal.value) add('open', 'Apertura', 'fail', 'exclude', 'Annuncio chiuso o scaduto', x.closedSignal.excerpt ?? o.verification.note);
  else if (o.overrides.openConfirmed && age <= s.verification.ttlHours) add('open', 'Apertura', 'pass', 'exclude', 'Apertura confermata a mano');
  else if (o.verification.state !== 'verified_open') add('open', 'Apertura', 'unknown', 'exclude', o.verification.note || 'Apertura non verificata');
  else if (age > s.verification.ttlHours) add('open', 'Apertura', 'unknown', 'exclude', `Verifica più vecchia di ${s.verification.ttlHours} ore`);
  else add('open', 'Apertura', 'pass', 'exclude', o.verification.note);

  const employer = effectiveEmployer(o);
  const bl = checkBlacklist(employer, s.blacklist);
  if (bl.state === 'blocked') add('blacklist', 'Blacklist', 'fail', 'exclude', `Datore escluso: ${bl.entry}`);
  else if (bl.state === 'review') add('blacklist', 'Blacklist', 'unknown', 'clarify', `Il datore somiglia a "${bl.entry}": da controllare`);
  else if (bl.state === 'unidentified' || !employer) add('blacklist', 'Blacklist', 'unknown', s.anonymousEmployer, 'Datore non identificato: blacklist non verificabile');
  else add('blacklist', 'Blacklist', 'pass', 'exclude', 'Datore non in blacklist');

  const emp = employer ? normalizeEmployer(employer) : '';
  const mine = ctx.applications.filter((a) => a.opportunityId === o.id || (!!emp && normalizeEmployer(a.employer) === emp && (!a.title || fold(a.title) === fold(l.title))));
  const exact = mine.filter((a) => a.opportunityId === o.id || fold(a.title) === fold(l.title));
  if (exact.some((a) => SENT_STATUSES.includes(a.status))) add('applied', 'Candidature', 'fail', 'exclude', 'Candidatura già inviata');
  // una candidatura a questo datore senza il ruolo può essere proprio questa
  else if (mine.some((a) => a.status === 'unknown' || (!a.title && SENT_STATUSES.includes(a.status)))) add('applied', 'Candidature', 'unknown', 'clarify', 'Possibile candidatura nello storico: da riconciliare');

  const excluded = matching(l.title, s.search.excludedKeywords);
  if (excluded.length) add('role', 'Ruolo', 'fail', 'exclude', `Titolo escluso: ${excluded.join(', ')}`);
  const roleHit = matching(l.title, s.search.roleKeywords);
  if (s.search.roleKeywords.length && !excluded.length) {
    if (roleHit.length) add('role', 'Ruolo', 'pass', s.search.onIrrelevant, `Ruolo cercato: ${roleHit.join(', ')}`);
    else add('role', 'Ruolo', 'fail', s.search.onIrrelevant, 'Il titolo non corrisponde ai ruoli cercati');
  }

  const signals = matching(text, s.search.advancementKeywords);
  if (s.search.minAdvancementSignals > 0) {
    const enough = signals.length >= s.search.minAdvancementSignals;
    // di un aggregatore c'è solo un estratto: ciò che non vi compare non è per questo assente
    if (!enough && partial) add('advancement', 'Avanzamento', 'unknown', 'clarify', 'Testo parziale: segnali di crescita non valutabili');
    else add('advancement', 'Avanzamento', enough ? 'pass' : 'fail', s.search.onLowAdvancement, enough ? `Segnali: ${signals.join(', ')}` : 'Pochi segnali di responsabilità o crescita');
  }

  const salary = effectiveSalary(o);
  const cls = classifySalary(salary, s.compensation);
  const c = s.compensation;
  if (c.hardFloor != null && salary?.period === 'year' && salary.currency === c.currency && salary.max != null && salary.max < c.hardFloor) {
    add('salary', 'RAL', 'fail', 'exclude', `${formatSalary(salary)}: sotto il minimo assoluto`, x.salary.excerpt);
  } else if (c.targetMin == null && c.hardFloor != null) {
    // Solo il minimo assoluto: passa ciò che lo garantisce (stessa valuta, annuo, parte bassa sopra il minimo).
    if (cls === 'undisclosed') add('salary', 'RAL', 'unknown', c.undisclosed, 'RAL non dichiarata');
    else if (salary?.period !== 'year' || salary.currency !== c.currency) add('salary', 'RAL', 'unknown', 'clarify', `${formatSalary(salary)}: non confrontabile con il minimo annuo`, x.salary.excerpt);
    else if (salary.min != null && salary.min >= c.hardFloor) add('salary', 'RAL', 'pass', 'exclude', formatSalary(salary), x.salary.excerpt);
    else add('salary', 'RAL', 'unknown', 'clarify', `${formatSalary(salary)}: non garantisce il minimo`, x.salary.excerpt);
  } else if (c.targetMin != null) {
    const excerpt = x.salary.excerpt;
    if (cls === 'undisclosed') add('salary', 'RAL', 'unknown', c.undisclosed, 'RAL non dichiarata');
    else if (cls === 'not_comparable') add('salary', 'RAL', 'unknown', 'clarify', `${formatSalary(salary)}: non confrontabile con l'obiettivo annuo`, excerpt);
    else if (cls === 'below_target') add('salary', 'RAL', 'fail', c.belowTarget, `${formatSalary(salary)}: sotto l'obiettivo`, excerpt);
    else if (cls === 'overlaps_target') add('salary', 'RAL', 'unknown', 'clarify', `${formatSalary(salary)}: tocca l'obiettivo ma non lo garantisce`, excerpt);
    else add('salary', 'RAL', 'pass', 'exclude', formatSalary(salary), excerpt);
  }

  const wm = workGate(o, s);
  if (wm) gates.push(wm);

  const kind = o.overrides.contract ?? x.contract.value;
  if (kind) {
    const ok = s.contract.accepted.includes(kind);
    add('contract', 'Contratto', ok ? 'pass' : 'fail', s.contract.onMismatch, ok ? 'Tipo di contratto accettato' : 'Tipo di contratto non accettato', x.contract.excerpt);
  } else add('contract', 'Contratto', 'unknown', s.contract.onUnknown,
    x.contract.state === 'conflicting' ? 'Il testo indica due durate di contratto diverse' : 'Durata del contratto non indicata', x.contract.excerpt);

  const where = o.overrides.location ?? l.location;
  if (s.location.accepted.length) {
    if (!where) add('location', 'Sede', 'unknown', 'clarify', 'Sede del ruolo da confermare');
    else if (s.location.accepted.some((a) => containsTerm(where, a))) add('location', 'Sede', 'pass', s.location.onMismatch, where);
    else add('location', 'Sede', 'fail', s.location.onMismatch, `Sede non tra quelle accettate: ${where}`);
  }

  const office = o.overrides.officeDays ?? x.officeDays.value;
  if (s.commute.enabled && office !== 0) {
    const k = o.commute;
    if (!k) add('commute', 'Tragitto', 'unknown', s.commute.onUnknown, 'Tragitto non verificato');
    else if (k.state === 'fail') add('commute', 'Tragitto', 'fail', s.commute.onExceed, k.summary);
    else if (k.borderline) add('commute', 'Tragitto', 'unknown', 'clarify', `Al limite. ${k.summary}`);
    else add('commute', 'Tragitto', k.state, s.commute.onUnknown, k.summary);
  }

  const isOpenUnknown = gates.some((g) => g.id === 'open' && g.state === 'unknown');
  const certain = gates.some((g) => (g.id === 'vacancy' || g.id === 'open') && g.state === 'fail');
  // una pista già fuori per ciò che dichiara non merita di essere andata a verificare
  const hopeless = partial && gates.some((g) => HARD_GATES.includes(g.id) && g.state === 'fail' && g.action === 'exclude');
  const group: Group = certain ? 'excluded'
    : isOpenUnknown && !hopeless ? 'unverifiable'
    : gates.some((g) => g.state === 'fail' && g.action === 'exclude') || gates.some((g) => g.state === 'unknown' && g.action === 'exclude') ? 'excluded'
    : gates.some((g) => g.state !== 'pass' && g.action === 'clarify') ? 'clarify'
    : 'confirmed';

  const matched = matching(text, s.profile.skills);
  const missing = matching(text, s.profile.gaps);
  if (x.degreeRequired.value && s.profile.degree === 'not_completed') missing.push('laurea richiesta');

  const published = l.publishedAt ? (now.getTime() - Date.parse(l.publishedAt)) / 86_400_000 : null;
  const skillBase = Math.min(4, s.profile.skills.length || 4);
  const parts = {
    fit: (roleHit.length ? 0.5 : 0) + 0.5 * Math.min(1, matched.length / skillBase),
    advancement: Math.min(1, signals.length / 4),
    organization: !employer ? 0 : s.search.companyPreference === 'in_house' ? (x.agency ? 0 : 1) : s.search.companyPreference === 'agency' ? (x.agency ? 1 : 0) : 0.5,
    sector: matching(`${text}\n${employer ?? ''}`, s.profile.sectors).length ? 1 : 0,
    salary: cls === 'meets_target' || cls === 'above_target' ? 1 : cls === 'overlaps_target' ? 0.6 : 0,
    freshness: o.verification.state !== 'verified_open' ? 0 : published != null && published <= 14 ? 1 : 0.5,
  };
  const keys = Object.keys(parts) as (keyof typeof parts)[];
  const total = keys.reduce((a, k) => a + s.ranking[k], 0) || 1;
  const score = Math.round((keys.reduce((a, k) => a + s.ranking[k] * parts[k], 0) / total) * 100);

  const reasons = gates.filter((g) => g.state !== 'pass' && g.action !== 'ignore').map((g) => g.reason);
  return { group, gates, score, matched, missing, reasons, settingsVersion: ctx.settingsVersion, assessedAt: now.toISOString() };
}
