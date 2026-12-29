import type { Settings } from './settings.ts';
import { effectiveEmployer, effectiveSalary, formatSalary, workModeLabel } from './assess.ts';
import { localParts } from './time.ts';
import { fold } from './text.ts';
import { AGGREGATORS, isAggregator } from './aggregators.ts';
import { criterionStops } from './analytics.ts';
import type { ReportStats } from './history.ts';
import { SENT_STATUSES, type Group, type Opportunity } from './types.ts';

export type Coverage = 'complete' | 'partial' | 'failed';
export const COVERAGE_LABEL: Record<Coverage, string> = { complete: 'completa rispetto al piano', partial: 'parziale', failed: 'fallita' };

export interface Card {
  id: string; employer: string; title: string; url: string; publishedAt: string | null; verifiedAt: string; location: string;
  contract: string; salary: string; workMode: string; commute: string; matched: string[]; missing: string[]; reasons: string[];
  score: number; changes: { field: string; before: string; after: string }[]; previouslyReportedAt: string | null;
  source?: { name: string; url: string };
}
export interface Report {
  schemaVersion: 1; localDate: string; generatedAt: string; timezone: string; settingsVersion: number; coverage: Coverage;
  target: number; counts: { confirmed: number; missing: number; clarify: number; updates: number };
  confirmed: Card[]; clarify: Card[]; updates: Card[]; limits: string[];
  /** Manca nei report salvati prima che i numeri venissero registrati. */
  stats?: ReportStats;
}

const CONTRACT: Record<string, string> = { permanent: 'tempo indeterminato', fixed_term: 'tempo determinato', freelance: 'partita IVA', internship: 'stage' };

export function toCard(o: Opportunity): Card {
  const kind = o.overrides.contract ?? o.extraction.contract.value;
  return {
    id: o.id,
    employer: effectiveEmployer(o) ?? 'Datore anonimo',
    title: o.listing.title,
    url: o.listing.url,
    ...(isAggregator(o.listing.provider) ? { source: AGGREGATORS[o.listing.provider] } : {}),
    publishedAt: o.listing.publishedAt,
    verifiedAt: o.verification.checkedAt,
    location: o.overrides.location ?? o.listing.location ?? 'da confermare',
    contract: kind ? CONTRACT[kind]! : 'non indicato',
    salary: formatSalary(effectiveSalary(o)),
    workMode: workModeLabel(o),
    commute: o.commute?.summary || 'non verificato',
    matched: o.assessment.matched,
    missing: o.assessment.missing,
    reasons: o.assessment.reasons,
    score: o.assessment.score,
    changes: o.changes.filter((c) => !o.reportedAt || c.at > o.reportedAt).map(({ field, before, after }) => ({ field, before, after })),
    previouslyReportedAt: o.reportedAt,
  };
}

export function buildReport(input: { opportunities: Opportunity[]; settings: Settings; settingsVersion: number; coverage: Coverage; limits: string[]; now?: Date;
  /** L'ultimo report salvato: se è di oggi, le sue proposte restano in quello nuovo. */
  earlier?: Report | null }): Report {
  const now = input.now ?? new Date();
  const { settings } = input;
  const byScore = (a: Opportunity, b: Opportunity) => b.assessment.score - a.assessment.score || a.id.localeCompare(b.id);
  const sent = (o: Opportunity) => o.applicationStatus != null && SENT_STATUSES.includes(o.applicationStatus);
  const live = input.opportunities.filter((o) => (o.assessment.group === 'confirmed' || o.assessment.group === 'clarify') && !sent(o) && o.applicationStatus !== 'archived');
  const today = localParts(now, settings.schedule.timezone).date;
  // ogni versione di un giorno è completa: quello che la precedente ha proposto oggi non sparisce
  const earlier = input.earlier?.localDate === today ? input.earlier : null;
  const proposed = new Set([...earlier?.confirmed ?? [], ...earlier?.clarify ?? []].map((c) => c.id));
  const updated = new Map((earlier?.updates ?? []).map((c) => [c.id, c]));
  const carried = live.filter((o) => proposed.has(o.id));
  const dropped = [...proposed, ...updated.keys()].filter((id) => !live.some((o) => o.id === id)).length;

  // Due copie della stessa opportunità non diventano due proposte: resta quella già proposta, altrimenti la migliore.
  const byId = new Map(input.opportunities.map((o) => [o.id, o]));
  // Una copia è lo stesso ruolo visto da un'altra fonte, nella stessa sede. Due numeri diversi della stessa
  // bacheca restano due posizioni.
  const copyOf = (o: Opportunity): Opportunity | undefined => {
    const first = o.possibleDuplicateOf ? byId.get(o.possibleDuplicateOf) : undefined;
    if (!first) return undefined;
    const a = o.listing, b = first.listing;
    const twoPositions = a.provider === b.provider && !!a.sourceJobId && !!b.sourceJobId && a.sourceJobId !== b.sourceJobId;
    const otherPlace = !!a.location && !!b.location && fold(a.location) !== fold(b.location);
    return twoPositions || otherPlace ? undefined : first;
  };
  const root = (o: Opportunity): string => {
    let x = o;
    for (let n = 0, next = copyOf(x); next && n < 20; n++, next = copyOf(x)) x = next;
    return x.id;
  };
  const taken = new Set(input.opportunities.filter((o) => o.reportedAt || sent(o) || proposed.has(o.id)).map(root));
  const rank = (a: Opportunity, b: Opportunity) => Number(b.assessment.group === 'confirmed') - Number(a.assessment.group === 'confirmed') || byScore(a, b);
  let copies = 0;
  const fresh = live.filter((o) => !o.reportedAt && !proposed.has(o.id) && !updated.has(o.id)).sort(rank).filter((o) => {
    const key = root(o);
    if (taken.has(key)) { copies++; return false; }
    taken.add(key);
    return true;
  });

  const target = settings.search.dailyTarget;
  const pick = (group: 'confirmed' | 'clarify', room: number) => {
    const kept = carried.filter((o) => o.assessment.group === group);
    return [...kept, ...fresh.filter((o) => o.assessment.group === group).sort(byScore).slice(0, Math.max(0, room - kept.length))].sort(byScore);
  };
  const confirmed = pick('confirmed', target);
  const clarify = pick('clarify', settings.search.includeClarification ? target - confirmed.length : 0);
  const changedSince = (o: Opportunity) => o.changes.some((c) => c.at > o.reportedAt!);
  const updates = live.filter((o) => !proposed.has(o.id) && (updated.has(o.id) || (o.reportedAt && changedSince(o)))).sort(byScore);
  // Il confronto fatto prima oggi resta: dopo il salvataggio il server non ha più la versione vecchia dell'annuncio.
  const earlierCards = new Map([...earlier?.confirmed ?? [], ...earlier?.clarify ?? [], ...earlier?.updates ?? []].map((c) => [c.id, c]));
  const card = (o: Opportunity): Card => {
    const next = toCard(o);
    const before = earlierCards.get(o.id);
    const seen = new Set(before?.changes.map((c) => JSON.stringify(c)));
    return {
      ...next,
      changes: before ? [...before.changes, ...next.changes.filter((c) => !seen.has(JSON.stringify(c)))] : next.changes,
      previouslyReportedAt: before ? before.previouslyReportedAt : o.reportedAt,
    };
  };
  const limits = [...input.limits];
  const excluded = new Map<string, number>();
  for (const o of input.opportunities) if (o.assessment.group === 'excluded')
    for (const g of o.assessment.gates) if (g.state === 'fail' && g.action === 'exclude') excluded.set(g.label, (excluded.get(g.label) ?? 0) + 1);
  if (excluded.size) limits.push(`Motivi di esclusione: ${[...excluded].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`).join(', ')}`);
  const leads = input.opportunities.filter((o) => o.verification.state === 'discovered' && o.assessment.group === 'unverifiable').length;
  if (leads) limits.push(`Piste da Adzuna o Jooble ancora da verificare: ${leads}. Non contano finché non controlli la pagina del datore.`);
  if (copies) limits.push(`Doppioni non ripetuti: ${copies}. Sembrano lo stesso ruolo di un annuncio già proposto.`);
  if (dropped) limits.push(`Proposte di prima oggi che ora non passano più, o già inviate: ${dropped}.`);
  const groups: Record<Group, number> = { confirmed: 0, clarify: 0, excluded: 0, unverifiable: 0 };
  for (const o of input.opportunities) groups[o.assessment.group]++;
  return {
    schemaVersion: 1,
    localDate: localParts(now, settings.schedule.timezone).date,
    generatedAt: now.toISOString(),
    timezone: settings.schedule.timezone,
    settingsVersion: input.settingsVersion,
    coverage: input.coverage,
    target,
    counts: { confirmed: confirmed.length, missing: Math.max(0, target - confirmed.length), clarify: clarify.length, updates: updates.length },
    confirmed: confirmed.map(card),
    clarify: clarify.map(card),
    updates: updates.map(card),
    limits,
    stats: { total: input.opportunities.length, groups, stops: criterionStops(input.opportunities) },
  };
}

const md = (s: string) => s.replace(/[\\`*_[\]<>#|]/g, '\\$&').replace(/\s+/g, ' ');
const link = (url: string) => (/^https?:\/\//i.test(url) ? `<${url.replace(/[<>\s]/g, encodeURIComponent)}>` : 'non disponibile');

export function toMarkdown(r: Report): string {
  const when = new Date(r.generatedAt).toLocaleString('it-IT', { timeZone: r.timezone });
  // le schede nuove sono confermate e da chiarire: gli aggiornamenti non contano per l'obiettivo
  const found = r.counts.confirmed + r.counts.clarify;
  const overall = r.counts.clarify ? `\nSchede nuove in tutto, confermate e da chiarire: ${found}/${r.target}. Ne mancano ${Math.max(0, r.target - found)} per arrivare all'obiettivo.` : '';
  const card = (c: Card) => [
    `### ${md(c.title)} — ${md(c.employer)}`,
    c.previouslyReportedAt ? `- Già segnalato il ${new Date(c.previouslyReportedAt).toLocaleDateString('it-IT', { timeZone: r.timezone })}` : '',
    `- Link: ${link(c.url)}`,
    c.source ? `- Annuncio da ${c.source.name}: <${c.source.url}>` : '',
    `- Pubblicato: ${c.publishedAt?.slice(0, 10) ?? 'data non disponibile'}; verificato: ${new Date(c.verifiedAt).toLocaleString('it-IT', { timeZone: r.timezone })}`,
    `- Sede: ${md(c.location)}; contratto: ${c.contract}`,
    `- RAL: ${md(c.salary)}; modalità: ${md(c.workMode)}`,
    `- Tragitto: ${md(c.commute)}`,
    `- Coerenza (${c.score}/100): ${c.matched.length ? md(c.matched.join(', ')) : 'nessuna competenza dichiarata trovata nel testo'}`,
    c.missing.length ? `- Requisiti mancanti: ${md(c.missing.join(', '))}` : '',
    c.reasons.length ? `- Da chiarire: ${md(c.reasons.join('; '))}` : '',
    ...c.changes.map((x) => `- Cambiato ${x.field}: ${md(x.before)} → ${md(x.after)}`),
  ].filter(Boolean).join('\n');
  const section = (title: string, cards: Card[], empty: string) => `## ${title}\n\n${cards.length ? cards.map(card).join('\n\n') : empty}`;
  const none = r.coverage === 'failed' ? 'La ricerca è fallita: questo non significa che non ci siano offerte.' : 'Nessuna.';
  return [
    `# Opportunità di lavoro — ${r.localDate}`,
    `Verifica: ${when} (${r.timezone}). Copertura: ${COVERAGE_LABEL[r.coverage]}. Criteri: versione ${r.settingsVersion}.\nConfermate: ${r.counts.confirmed}/${r.target}. Mancanti: ${r.counts.missing}. Da chiarire: ${r.counts.clarify}. Aggiornamenti: ${r.counts.updates}.${overall}`,
    section('Nuove opportunità confermate', r.confirmed, none),
    section('Annunci aperti da chiarire', r.clarify, none),
    section('Aggiornamenti a opportunità già viste', r.updates, 'Nessuno.'),
    `## Limiti della ricerca\n\n${r.limits.length ? r.limits.map((x) => `- ${md(x)}`).join('\n') : '- La copertura riguarda solo le fonti configurate, non tutto il mercato.'}`,
  ].join('\n\n') + '\n';
}

/** Un campo CSV tra virgolette, con le formule neutralizzate. */
export const cell = (v: unknown): string => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export function toCsv(r: Report): string {
  const head = ['gruppo', 'datore', 'ruolo', 'link', 'pubblicato', 'verificato', 'sede', 'contratto', 'ral', 'modalita', 'tragitto', 'punteggio', 'mancanti', 'da_chiarire', 'segnalato_prima', 'cambiamenti', 'criteri', 'schema'];
  const rows = ([['confermata', r.confirmed], ['da_chiarire', r.clarify], ['aggiornamento', r.updates]] as const).flatMap(([g, cards]) =>
    cards.map((c) => [g, c.employer, c.title, c.url, c.publishedAt, c.verifiedAt, c.location, c.contract, c.salary, c.workMode, c.commute, c.score, c.missing.join('; '), c.reasons.join('; '),
      c.previouslyReportedAt, c.changes.map((x) => `${x.field}: ${x.before} → ${x.after}`).join('; '), r.settingsVersion, r.schemaVersion]));
  return [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
