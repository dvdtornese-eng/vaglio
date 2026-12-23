import type { Settings } from './settings.ts';
import { effectiveEmployer, effectiveSalary, formatSalary, workModeLabel } from './assess.ts';
import { localParts } from './time.ts';
import { AGGREGATORS, isAggregator } from './aggregators.ts';
import { SENT_STATUSES, type Opportunity } from './types.ts';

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

export function buildReport(input: { opportunities: Opportunity[]; settings: Settings; settingsVersion: number; coverage: Coverage; limits: string[]; now?: Date }): Report {
  const now = input.now ?? new Date();
  const { settings } = input;
  const byScore = (a: Opportunity, b: Opportunity) => b.assessment.score - a.assessment.score || a.id.localeCompare(b.id);
  const sent = (o: Opportunity) => o.applicationStatus != null && SENT_STATUSES.includes(o.applicationStatus);
  const live = input.opportunities.filter((o) => (o.assessment.group === 'confirmed' || o.assessment.group === 'clarify') && !sent(o) && o.applicationStatus !== 'archived');
  const fresh = live.filter((o) => !o.reportedAt);
  const target = settings.search.dailyTarget;
  const confirmed = fresh.filter((o) => o.assessment.group === 'confirmed').sort(byScore).slice(0, target);
  const clarify = settings.search.includeClarification
    ? fresh.filter((o) => o.assessment.group === 'clarify').sort(byScore).slice(0, target - confirmed.length) : [];
  const updates = live.filter((o) => o.reportedAt && o.changes.some((c) => c.at > o.reportedAt!)).sort(byScore);
  const limits = [...input.limits];
  const excluded = new Map<string, number>();
  for (const o of input.opportunities) if (o.assessment.group === 'excluded')
    for (const g of o.assessment.gates) if (g.state === 'fail' && g.action === 'exclude') excluded.set(g.label, (excluded.get(g.label) ?? 0) + 1);
  if (excluded.size) limits.push(`Motivi di esclusione: ${[...excluded].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`).join(', ')}`);
  const leads = input.opportunities.filter((o) => o.verification.state === 'discovered' && o.assessment.group === 'unverifiable').length;
  if (leads) limits.push(`Piste da Adzuna o Jooble ancora da verificare: ${leads}. Non contano finché non controlli la pagina del datore.`);
  return {
    schemaVersion: 1,
    localDate: localParts(now, settings.schedule.timezone).date,
    generatedAt: now.toISOString(),
    timezone: settings.schedule.timezone,
    settingsVersion: input.settingsVersion,
    coverage: input.coverage,
    target,
    counts: { confirmed: confirmed.length, missing: Math.max(0, target - confirmed.length), clarify: clarify.length, updates: updates.length },
    confirmed: confirmed.map(toCard),
    clarify: clarify.map(toCard),
    updates: updates.map(toCard),
    limits,
  };
}

const md = (s: string) => s.replace(/[\\`*_[\]<>#|]/g, '\\$&').replace(/\s+/g, ' ');
const link = (url: string) => (/^https?:\/\//i.test(url) ? `<${url.replace(/[<>\s]/g, encodeURIComponent)}>` : 'non disponibile');

export function toMarkdown(r: Report): string {
  const when = new Date(r.generatedAt).toLocaleString('it-IT', { timeZone: r.timezone });
  const card = (c: Card) => [
    `### ${md(c.title)} — ${md(c.employer)}`,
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
    `Verifica: ${when} (${r.timezone}). Copertura: ${COVERAGE_LABEL[r.coverage]}.\nConfermate: ${r.counts.confirmed}/${r.target}. Mancanti: ${r.counts.missing}. Da chiarire: ${r.counts.clarify}. Aggiornamenti: ${r.counts.updates}.`,
    section('Nuove opportunità confermate', r.confirmed, none),
    section('Annunci aperti da chiarire', r.clarify, none),
    section('Aggiornamenti a opportunità già viste', r.updates, 'Nessuno.'),
    `## Limiti della ricerca\n\n${r.limits.length ? r.limits.map((x) => `- ${md(x)}`).join('\n') : '- La copertura riguarda solo le fonti configurate, non tutto il mercato.'}`,
  ].join('\n\n') + '\n';
}

const cell = (v: unknown): string => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export function toCsv(r: Report): string {
  const head = ['gruppo', 'datore', 'ruolo', 'link', 'pubblicato', 'verificato', 'sede', 'contratto', 'ral', 'modalita', 'tragitto', 'punteggio', 'mancanti', 'da_chiarire', 'schema'];
  const rows = ([['confermata', r.confirmed], ['da_chiarire', r.clarify], ['aggiornamento', r.updates]] as const).flatMap(([g, cards]) =>
    cards.map((c) => [g, c.employer, c.title, c.url, c.publishedAt, c.verifiedAt, c.location, c.contract, c.salary, c.workMode, c.commute, c.score, c.missing.join('; '), c.reasons.join('; '), r.schemaVersion]));
  return [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
