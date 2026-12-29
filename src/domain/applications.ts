// Seguito delle candidature: raggruppa gli eventi, ricostruisce la storia e propone il prossimo passo.
// Solo regole deterministiche. Vaglio prepara testi e promemoria: non invia niente a nessuno.
import { z } from 'zod';
import { normalizeEmployer } from './employer.ts';
import type { Settings } from './settings.ts';
import { fold } from './text.ts';
import { addDays, localParts } from './time.ts';
import { SENT_STATUSES, type ApplicationEvent, type ApplicationStatus, type Opportunity } from './types.ts';

export const ANONYMOUS_EMPLOYER = 'Datore anonimo';

/* ---------- ciò che la persona annota oltre allo stato ---------- */

export const ACTIVITY_KINDS = ['note', 'cv', 'letter', 'message', 'reply', 'call', 'interview'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  note: 'Appunto', cv: 'CV preparato', letter: 'Lettera preparata', message: 'Messaggio mandato da te',
  reply: 'Risposta ricevuta', call: 'Telefonata', interview: 'Colloquio fissato',
};

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const activity = z.object({ id: z.string().max(40), kind: z.enum(ACTIVITY_KINDS), date: day, text: z.string().max(2000).default('') });
const answer = z.object({
  id: z.string().max(60),
  question: z.string().max(500),
  state: z.enum(['asked', 'answered']),
  date: day,
  answer: z.string().max(1000).default(''),
});
export const followUpSchema = z.object({
  nextStep: z.object({ text: z.string().max(200), date: day.nullable().default(null) }).nullable().default(null),
  snoozedUntil: day.nullable().default(null),
  contact: z.string().max(300).default(''),
  documents: z.string().max(300).default(''),
  activities: z.array(activity).max(200).default([]),
  answers: z.array(answer).max(60).default([]),
});
export type FollowUp = z.infer<typeof followUpSchema>;
export type Activity = FollowUp['activities'][number];
export type Answer = FollowUp['answers'][number];
export const emptyFollowUp = (): FollowUp => followUpSchema.parse({});
export const isEmptyFollowUp = (f: FollowUp): boolean => JSON.stringify(f) === JSON.stringify(emptyFollowUp());
export const parseFollowUp = (raw: unknown): FollowUp => { const r = followUpSchema.safeParse(raw); return r.success ? r.data : emptyFollowUp(); };

/* ---------- raggruppamento ---------- */

export interface Application {
  /** Identificativo stabile per l'indirizzo della scheda: l'evento più vecchio. */
  id: string;
  /** Chiavi del seguito: la prima è quella in cui si scrive, le altre sono vecchi nomi da riassorbire. */
  keys: string[];
  employer: string;
  title: string;
  /** In ordine di storia: l'ultimo è lo stato attuale. */
  events: ApplicationEvent[];
  status: ApplicationStatus;
  statusSince: string;
  sentOn: string | null;
  opportunityIds: string[];
  followUp: FollowUp;
  lastActivity: string;
}

const employerKey = (employer: string) => normalizeEmployer(employer) || fold(employer);
/** null per i datori anonimi: due annunci senza datore non sono la stessa candidatura solo perché hanno lo stesso titolo. */
export const nameKey = (employer: string, title: string): string | null =>
  !employer || employer === ANONYMOUS_EMPLOYER ? null : `nome:${employerKey(employer)}|${fold(title)}`.slice(0, 600);
export const listingKey = (opportunityId: string): string => `annuncio:${opportunityId}`;

const localDay = (iso: string, timeZone: string): string => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : localParts(at, timeZone).date;
};
/** Il giorno di un evento. Una data futura (o mancante) non riscrive l'ordine: vale il giorno in cui è stata annotata. */
export const eventDay = (e: ApplicationEvent, timeZone: string): string => {
  const noted = localDay(e.createdAt, timeZone);
  return e.date && (!noted || e.date <= noted) ? e.date : noted;
};
const byHistory = (timeZone: string) => (a: ApplicationEvent, b: ApplicationEvent) =>
  eventDay(a, timeZone).localeCompare(eventDay(b, timeZone)) || a.createdAt.localeCompare(b.createdAt) || Number(a.id) - Number(b.id);

export function groupApplications(events: ApplicationEvent[], followUps: Record<string, unknown>, timeZone: string): Application[] {
  // prima per annuncio, poi per datore e ruolo: due annunci diversi restano due candidature
  const groups: { events: ApplicationEvent[]; listings: Set<string>; names: Set<string> }[] = [];
  const sorted = [...events].sort(byHistory(timeZone));
  const add = (g: (typeof groups)[number], e: ApplicationEvent) => {
    g.events.push(e);
    if (e.opportunityId) g.listings.add(e.opportunityId);
    const n = nameKey(e.employer, e.title);
    if (n) g.names.add(n);
  };
  const create = (e: ApplicationEvent) => { const g = { events: [], listings: new Set<string>(), names: new Set<string>() }; groups.push(g); add(g, e); };
  for (const e of sorted.filter((x) => x.opportunityId)) {
    const g = groups.find((x) => x.listings.has(e.opportunityId!));
    if (g) add(g, e); else create(e);
  }
  for (const e of sorted.filter((x) => !x.opportunityId)) {
    const n = nameKey(e.employer, e.title);
    const same = n ? groups.filter((x) => x.names.has(n)) : [];
    // con più annunci dallo stesso nome non si sa a quale appartenga: resta una voce a sé
    if (same.length === 1) add(same[0]!, e);
    else if (n && same.length > 1) {
      const loose = same.find((x) => !x.listings.size);
      if (loose) add(loose, e); else create(e);
    } else create(e);
  }

  return groups.map((g): Application => {
    g.events.sort(byHistory(timeZone));
    const last = g.events[g.events.length - 1]!;
    const listings = [...g.events].reverse().flatMap((e) => (e.opportunityId ? [e.opportunityId] : []));
    const opportunityIds = [...new Set(listings)];
    const first = g.events.reduce((min, e) => (Number(e.id) < Number(min.id) ? e : min));
    const names = [...g.names];
    const keys = [...opportunityIds.map(listingKey), ...names];
    if (!keys.length) keys.push(`evento:${first.id}`);
    const stored = keys.find((k) => followUps[k] !== undefined);
    const followUp = stored ? parseFollowUp(followUps[stored]) : emptyFollowUp();
    let since = g.events.length - 1;
    while (since > 0 && g.events[since - 1]!.status === last.status) since--;
    const sent = g.events.find((e) => SENT_STATUSES.includes(e.status));
    const lastActivity = [eventDay(last, timeZone), ...followUp.activities.map((a) => a.date)].sort().pop()!;
    return {
      id: first.id, keys, employer: last.employer, title: last.title, events: g.events, status: last.status,
      statusSince: eventDay(g.events[since]!, timeZone), sentOn: sent ? eventDay(sent, timeZone) : null, opportunityIds, followUp, lastActivity,
    };
  }).sort((a, b) => b.lastActivity.localeCompare(a.lastActivity) || Number(b.id) - Number(a.id));
}

/** La candidatura di un annuncio, se c'è: per numero dell'annuncio, altrimenti per datore e ruolo. */
export function applicationFor(apps: Application[], o: Opportunity, employer: string): Application | null {
  const byId = apps.find((a) => a.opportunityIds.includes(o.id));
  if (byId) return byId;
  const n = nameKey(employer, o.listing.title);
  return (n ? apps.find((a) => !a.opportunityIds.length && a.keys.includes(n)) : null) ?? null;
}

/* ---------- storia ---------- */

export type TimelineEntry =
  | { type: 'status'; id: string; date: string; status: ApplicationStatus; text: string }
  | { type: 'activity'; id: string; date: string; kind: ActivityKind; text: string };

/** Stati e annotazioni insieme, dal più recente. */
export function timeline(app: Application, timeZone: string): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...app.events.map((e): TimelineEntry => ({ type: 'status', id: e.id, date: e.date ?? eventDay(e, timeZone), status: e.status, text: e.note })),
    ...app.followUp.activities.map((a): TimelineEntry => ({ type: 'activity', id: a.id, date: a.date, kind: a.kind, text: a.text })),
  ];
  return entries.reverse().sort((a, b) => b.date.localeCompare(a.date));
}

/* ---------- prossimi passi ---------- */

export type StepKind = 'mine' | 'interview' | 'thanks' | 'followup' | 'stale' | 'waiting' | 'decide' | 'questions' | 'finish' | 'send' | 'offer' | 'reconcile' | 'closed' | 'changed';
export type Urgency = 'late' | 'today' | 'soon' | 'later';
export interface Step { kind: StepKind; text: string; due: string | null; urgency: Urgency }

export interface StepContext {
  today: string;
  settings: Settings;
  opportunity?: Opportunity | null;
  openQuestions?: number;
}

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
const itDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('it-IT', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const urgencyOf = (due: string | null, today: string): Urgency => {
  if (!due) return 'soon';
  const d = daysBetween(today, due);
  return d < 0 ? 'late' : d === 0 ? 'today' : d <= 7 ? 'soon' : 'later';
};
const ORDER: Record<Urgency, number> = { late: 0, today: 1, soon: 2, later: 3 };
const CLOSED: ApplicationStatus[] = ['rejected', 'withdrawn', 'archived'];
export const isClosed = (s: ApplicationStatus): boolean => CLOSED.includes(s);

/** Il prossimo colloquio annotato da oggi in poi. */
export function nextInterview(app: Application, today: string): string | null {
  const dates = [
    ...app.followUp.activities.filter((a) => a.kind === 'interview').map((a) => a.date),
    ...app.events.filter((e) => e.status === 'interview' && e.date).map((e) => e.date!),
  ].filter((d) => d >= today).sort();
  return dates[0] ?? null;
}

/** Il primo è quello da mostrare sulla scheda. Il promemoria scritto a mano viene sempre rispettato. */
export function nextSteps(app: Application, ctx: StepContext): Step[] {
  const { today, settings, opportunity: o } = ctx;
  const { followUpDays, closeAfterDays } = settings.applications;
  const f = app.followUp;
  const steps: Step[] = [];
  const add = (kind: StepKind, text: string, due: string | null = null, urgency = urgencyOf(due, today)) => steps.push({ kind, text, due, urgency });
  if (f.nextStep) add('mine', f.nextStep.text, f.nextStep.date);
  if (isClosed(app.status)) return steps;

  const interview = nextInterview(app, today);
  if (interview) add('interview', `Colloquio il ${itDay(interview)}: preparalo`, interview);

  if (o && app.sentOn && o.changes.some((c) => localDay(c.at, settings.schedule.timezone) > app.sentOn!)) add('changed', "L'annuncio è cambiato dopo l'invio: controlla cosa", null, 'soon');
  const gone = !!o && (o.verification.state === 'verified_closed' || !!o.extraction.closedSignal.value);

  const questions = ctx.openQuestions ?? 0;
  const snoozed = !!f.snoozedUntil && f.snoozedUntil > today;
  // con un promemoria proprio o rimandato, niente suggerimenti a tempo
  const planned = !!f.nextStep || snoozed;

  switch (app.status) {
    case 'saved':
    case 'considering':
      if (gone) add('closed', "L'annuncio risulta chiuso: archivia", null, 'soon');
      else if (planned) break;
      else if (questions > 0) add('questions', questions === 1 ? 'Chiarisci un punto col recruiter' : `Chiarisci ${questions} punti col recruiter`);
      else add('decide', 'Decidi se candidarti');
      break;
    case 'drafting':
      if (gone) add('closed', "L'annuncio risulta chiuso: controlla prima di continuare", null, 'soon');
      else if (!planned) add('finish', 'Completa la candidatura');
      break;
    case 'ready':
      if (gone) add('closed', "L'annuncio risulta chiuso: controlla prima di inviare", null, 'soon');
      else if (!planned) add('send', 'Inviala tu dal sito, poi segnala qui');
      break;
    case 'applied':
    case 'interview': {
      if (planned || interview) break;
      const contacts = f.activities.filter((a) => (a.kind === 'message' || a.kind === 'reply' || a.kind === 'call') && a.date <= today).map((a) => a.date);
      const passed = app.status === 'interview'
        ? [app.statusSince, ...f.activities.filter((a) => a.kind === 'interview').map((a) => a.date)].filter((d) => d <= today).sort().pop()!
        : app.sentOn ?? app.statusSince;
      const since = [passed, ...contacts].sort().pop()!;
      const days = daysBetween(since, today);
      const thanked = f.activities.some((a) => a.kind === 'message' && a.date >= passed);
      if (app.status === 'interview' && !thanked && daysBetween(passed, today) <= 2) add('thanks', 'Ringrazia per il colloquio', addDays(passed, 2));
      else if (days >= closeAfterDays) add('stale', `Nessuna notizia da ${days} giorni: sollecita o chiudi`, null, 'soon');
      else if (days >= followUpDays) add('followup', app.status === 'interview' ? `Chiedi l'esito: nessuna notizia da ${days} giorni` : `Puoi sollecitare: nessuna notizia da ${days} giorni`, null, 'today');
      else add('waiting', 'In attesa di risposta', addDays(since, followUpDays), 'later');
      break;
    }
    case 'offer':
      if (!planned) add('offer', "Valuta l'offerta e rispondi");
      break;
    case 'unknown':
      if (!planned) add('reconcile', "Controlla se l'hai inviata davvero e aggiorna lo stato");
      break;
  }
  return steps.sort((a, b) => ORDER[a.urgency] - ORDER[b.urgency] || (a.due ?? '9999').localeCompare(b.due ?? '9999'));
}

/** Ciò che chiede attenzione adesso, attraverso tutte le candidature. */
export function agenda(apps: Application[], context: (a: Application) => StepContext): { app: Application; step: Step }[] {
  return apps.flatMap((app) => nextSteps(app, context(app)).filter((s) => s.kind !== 'waiting' && s.urgency !== 'later').map((step) => ({ app, step })))
    .sort((a, b) => ORDER[a.step.urgency] - ORDER[b.step.urgency] || (a.step.due ?? '9999').localeCompare(b.step.due ?? '9999'));
}

/** Numeri onesti: quante sono partite e a quante qualcuno ha risposto. */
export function applicationStats(apps: Application[]): { open: number; sent: number; answered: number; interviews: number; offers: number } {
  const had = (a: Application, s: ApplicationStatus) => a.events.some((e) => e.status === s);
  const sent = apps.filter((a) => a.sentOn);
  return {
    open: apps.filter((a) => !isClosed(a.status)).length,
    sent: sent.length,
    answered: sent.filter((a) => had(a, 'interview') || had(a, 'offer') || had(a, 'rejected') || a.followUp.activities.some((x) => x.kind === 'reply' || x.kind === 'interview')).length,
    interviews: apps.filter((a) => had(a, 'interview') || a.followUp.activities.some((x) => x.kind === 'interview')).length,
    offers: apps.filter((a) => had(a, 'offer')).length,
  };
}

/* ---------- promemoria per il calendario ---------- */

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Un evento di un giorno in formato iCalendar: lo aggiunge la persona al suo calendario, Vaglio non lo manda. */
export function calendarFile(title: string, date: string, description: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const compact = (d: string) => d.replace(/-/g, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vaglio//Candidature//IT', 'BEGIN:VEVENT',
    `UID:vaglio-${compact(date)}-${stamp}@vaglio`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(addDays(date, 1))}`,
    `SUMMARY:${icsText(title)}`, `DESCRIPTION:${icsText(description)}`, 'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
