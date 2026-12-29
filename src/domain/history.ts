// Lo storico dei report salvati: andamento nel tempo e proposte già fatte. I report non si modificano.
import type { CriterionStop } from './analytics.ts';
import { cell, type Coverage } from './report.ts';
import { normalizeEmployer } from './employer.ts';
import { fold } from './text.ts';
import { SENT_STATUSES, type ApplicationEvent, type ApplicationStatus, type Group } from './types.ts';

/** Fotografia dei numeri di tutti gli annunci archiviati al momento del report. */
export interface ReportStats {
  total: number;
  groups: Record<Group, number>;
  stops: CriterionStop[];
}

export interface HistoryCard { id: string; group: 'confirmed' | 'clarify' | 'updates'; employer: string; title: string; url: string; score: number }

/** Un report salvato in forma breve, come lo manda `api.php?azione=storico` (dal più recente). */
export interface HistoryEntry {
  id: string;
  localDate: string;
  version: number;
  createdAt: string;
  coverage: Coverage;
  target: number;
  counts: { confirmed: number; missing: number; clarify: number; updates: number };
  /** null per i report salvati prima che i numeri venissero registrati. */
  stats: ReportStats | null;
  cards: HistoryCard[];
}

export interface TrendDay {
  date: string;
  /** Proposte nuove nel giorno, sommate tra le versioni. */
  confirmed: number;
  clarify: number;
  updates: number;
  versions: number;
  /** Della versione più recente del giorno. */
  coverage: Coverage;
  target: number;
  stats: ReportStats | null;
}

export interface Proposal {
  id: string;
  employer: string;
  title: string;
  url: string;
  score: number;
  group: 'confirmed' | 'clarify';
  firstReportedAt: string;
  firstReportId: string;
  /** Volte in cui è tornata come aggiornamento. */
  updates: number;
}

/** I report nell'ordine in cui sono stati fatti, qualunque sia l'ordine in arrivo. */
const oldestFirst = (history: HistoryEntry[]): HistoryEntry[] =>
  [...history].sort((a, b) => a.localDate.localeCompare(b.localDate) || a.version - b.version || a.createdAt.localeCompare(b.createdAt));

/** Dal giorno più vecchio al più recente. Solo i giorni con almeno un report. */
export function dailyTrend(history: HistoryEntry[]): TrendDay[] {
  const days = new Map<string, HistoryEntry[]>();
  for (const e of oldestFirst(history)) days.set(e.localDate, [...days.get(e.localDate) ?? [], e]);
  return [...days].map(([date, versions]) => {
    // una versione può ripetere le schede della precedente: ogni annuncio conta una volta, nel gruppo più recente
    const fresh = new Map<string, 'confirmed' | 'clarify'>();
    const updates = new Set<string>();
    for (const c of versions.flatMap((v) => v.cards)) {
      if (c.group === 'updates') updates.add(c.id); else fresh.set(c.id, c.group);
    }
    const last = versions[versions.length - 1]!;
    const count = (g: 'confirmed' | 'clarify') => [...fresh.values()].filter((x) => x === g).length;
    return { date, confirmed: count('confirmed'), clarify: count('clarify'), updates: updates.size, versions: versions.length, coverage: last.coverage, target: last.target, stats: last.stats };
  });
}

/** Ogni annuncio proposto almeno una volta, dal più recente. */
export function proposals(history: HistoryEntry[]): Proposal[] {
  const found = new Map<string, Proposal>();
  // le versioni di un giorno ripetono lo stesso aggiornamento: conta una volta al giorno
  const counted = new Set<string>();
  for (const e of oldestFirst(history)) {
    for (const c of e.cards) {
      // l'archivio può riusare il numero di un annuncio eliminato: conta anche il link
      const key = `${c.id}|${c.url || c.title}`;
      const p = found.get(key);
      if (p) {
        // titolo, link e punteggio sono quelli visti per ultimi; la data e il gruppo quelli della proposta
        Object.assign(p, { employer: c.employer, title: c.title, url: c.url, score: c.score });
        if (c.group === 'updates' && !counted.has(`${key}|${e.localDate}`)) { counted.add(`${key}|${e.localDate}`); p.updates++; }
      } else if (c.group !== 'updates') {
        found.set(key, { id: c.id, employer: c.employer, title: c.title, url: c.url, score: c.score, group: c.group, firstReportedAt: e.createdAt, firstReportId: e.id, updates: 0 });
      }
      // solo un aggiornamento, senza la proposta: il report che la conteneva è fuori dallo storico ricevuto
    }
  }
  // a parità di data resta l'ordine del report: prima le confermate, poi per punteggio
  return [...found.values()].sort((a, b) => b.firstReportedAt.localeCompare(a.firstReportedAt));
}

/** CSV di tutte le proposte, con lo stato della candidatura se c'è. */
export function proposalsCsv(list: Proposal[], status: (p: Proposal) => string): string {
  const head = ['segnalato_il', 'gruppo', 'datore', 'ruolo', 'link', 'punteggio', 'aggiornamenti', 'candidatura'];
  const rows = list.map((p) => [p.firstReportedAt, p.group === 'confirmed' ? 'confermata' : 'da_chiarire', p.employer, p.title, p.url, p.score, p.updates, status(p)]);
  return [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Gli eventi di candidatura di una proposta: per numero dell'annuncio, oppure stesso datore e stesso ruolo. */
export function proposalEvents(p: Proposal, applications: ApplicationEvent[]): ApplicationEvent[] {
  const employer = normalizeEmployer(p.employer);
  const title = fold(p.title);
  return applications
    .filter((a) => (a.opportunityId === p.id && (!a.title || fold(a.title) === title)) || (!!employer && normalizeEmployer(a.employer) === employer && fold(a.title) === title))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || Number(a.id) - Number(b.id));
}

/** Lo stato attuale: un invio non si perde se poi si aggiunge una nota di altro tipo. */
export function proposalStatus(events: ApplicationEvent[]): ApplicationStatus | null {
  const newest = [...events].reverse();
  return (newest.find((a) => SENT_STATUSES.includes(a.status)) ?? newest[0])?.status ?? null;
}

export interface Outcomes { proposed: number; kept: number; sent: number; interview: number; offer: number }

/** Che fine hanno fatto le proposte. Conta ogni passo mai raggiunto, anche se poi è andata diversamente. */
export function outcomes(events: ApplicationEvent[][]): Outcomes {
  const reached = (statuses: ApplicationStatus[]) => events.filter((list) => list.some((a) => statuses.includes(a.status))).length;
  return {
    proposed: events.length,
    kept: reached(['saved', 'considering', 'drafting', 'ready', ...SENT_STATUSES]),
    sent: reached(SENT_STATUSES),
    interview: reached(['interview', 'offer']),
    offer: reached(['offer']),
  };
}
