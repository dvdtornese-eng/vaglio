// Ciò che le schermate delle candidature hanno in comune: raggruppamento, contesto dei passi, salvataggio.
import { useState } from 'react';
import {
  ANONYMOUS_EMPLOYER, applicationFor, groupApplications, isEmptyFollowUp, listingKey, parseFollowUp,
  type Application, type FollowUp, type StepContext,
} from '../domain/applications.ts';
import type { ApplicationEvent } from '../domain/types.ts';
import { effectiveEmployer } from '../domain/assess.ts';
import { questionsFor } from '../domain/questions.ts';
import { localParts } from '../domain/time.ts';
import type { Opportunity } from '../domain/types.ts';
import { useApp } from './store.tsx';
import { employerName } from './sieve.ts';

// il raggruppamento si rifà solo quando cambiano i dati, non a ogni scheda che lo chiede
let last: { events: ApplicationEvent[]; followUps: Record<string, unknown>; timeZone: string; out: Application[] } | null = null;
function grouped(events: ApplicationEvent[], followUps: Record<string, unknown>, timeZone: string): Application[] {
  if (last?.events !== events || last.followUps !== followUps || last.timeZone !== timeZone) {
    last = { events, followUps, timeZone, out: groupApplications(events, followUps, timeZone) };
  }
  return last.out;
}

export function useApplications() {
  const app = useApp();
  const timeZone = app.settings.schedule.timezone;
  const applications = grouped(app.server.applications, app.server.followUps, timeZone);
  const today = localParts(new Date(), timeZone).date;

  /** L'annuncio collegato, se esiste ancora. */
  const listingOf = (a: Application): Opportunity | null =>
    a.opportunityIds.map((id) => app.opportunities.find((o) => o.id === id)).find(Boolean) ?? null;
  const employerOf = (a: Application): string => {
    const o = listingOf(a);
    return a.employer === ANONYMOUS_EMPLOYER && o ? effectiveEmployer(o) ?? a.employer : a.employer;
  };
  const openQuestions = (a: Application, o = listingOf(a)): number => {
    if (!o) return 0;
    const answered = new Set(a.followUp.answers.filter((x) => x.state === 'answered').map((x) => x.id));
    return questionsFor(o, app.settings).filter((q) => q.essential && !answered.has(q.id)).length;
  };
  const context = (a: Application): StepContext => {
    const opportunity = listingOf(a);
    return { today, settings: app.settings, opportunity, openQuestions: openQuestions(a, opportunity) };
  };
  return { applications, today, timeZone, listingOf, employerOf, openQuestions, context };
}

/** Il seguito di un annuncio, con o senza una candidatura già segnata. */
export function useListingFollowUp(o: Opportunity): { application: Application | null; keys: string[]; followUp: FollowUp } {
  const app = useApp();
  const { applications } = useApplications();
  const application = applicationFor(applications, o, employerName(o));
  const keys = application?.keys ?? [listingKey(o.id)];
  return { application, keys, followUp: application?.followUp ?? parseFollowUp(app.server.followUps[keys[0]!]) };
}

/** Riscrive per intero il seguito. `saving` evita che due salvataggi si accavallino. */
export function useSaveFollowUp(keys: string[]) {
  const app = useApp();
  const [saving, setSaving] = useState(false);
  const save = async (next: FollowUp, ok?: string): Promise<boolean> => {
    setSaving(true);
    const done = await app.act('seguito', { key: keys[0], data: isEmptyFollowUp(next) ? null : next, old: keys.slice(1) }, ok);
    setSaving(false);
    return done;
  };
  return { save, saving };
}

export const newId = (): string => Math.random().toString(36).slice(2, 10);

export const ago = (date: string, today: string): string => {
  const n = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86_400_000);
  return n === 0 ? 'oggi' : n === 1 ? 'ieri' : n > 1 ? `${n} giorni fa` : n === -1 ? 'domani' : `fra ${-n} giorni`;
};
