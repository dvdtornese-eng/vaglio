// «Prova i criteri»: poche modifiche sopra i criteri salvati. Non si salva niente finché non si applica.
import type { Action, Settings } from '../domain/settings.ts';

export interface Trial {
  outMax?: number;
  inMax?: number;
  walk?: number;
  onExceed?: Action;
  targetMin?: number | null;
  belowTarget?: Action;
  officeDays?: number | null;
  match?: 'exact' | 'at_most';
}
export type TrialKey = keyof Trial;

const READ: { [K in TrialKey]-?: (s: Settings) => Exclude<Trial[K], undefined> } = {
  outMax: (s) => s.commute.outbound.maxMinutes,
  inMax: (s) => s.commute.inbound.maxMinutes,
  walk: (s) => s.commute.maxWalkTotalMinutes,
  onExceed: (s) => s.commute.onExceed,
  targetMin: (s) => s.compensation.targetMin,
  belowTarget: (s) => s.compensation.belowTarget,
  officeDays: (s) => s.workMode.officeDays,
  match: (s) => s.workMode.match,
};

export function applyTrial(s: Settings, t: Trial): Settings {
  const v = <K extends TrialKey>(k: K) => (t[k] === undefined ? READ[k](s) : t[k]) as Exclude<Trial[K], undefined>;
  const targetMin = v('targetMin');
  const max = s.compensation.targetMax;
  return {
    ...s,
    compensation: { ...s.compensation, targetMin, targetMax: max != null && targetMin != null && targetMin > max ? targetMin : max, belowTarget: v('belowTarget') },
    workMode: { ...s.workMode, officeDays: v('officeDays'), match: v('match') },
    commute: {
      ...s.commute,
      outbound: { ...s.commute.outbound, maxMinutes: v('outMax') },
      inbound: { ...s.commute.inbound, maxMinutes: v('inMax') },
      maxWalkTotalMinutes: v('walk'),
      onExceed: v('onExceed'),
    },
  };
}

/** Toglie dalla prova i valori tornati uguali a quelli salvati. */
export function mergeTrial(saved: Settings, trial: Trial, patch: Trial): Trial {
  const next: Trial = { ...trial, ...patch };
  for (const k of Object.keys(next) as TrialKey[]) if (next[k] === undefined || next[k] === READ[k](saved)) delete next[k];
  return next;
}

const ACTION = { exclude: 'escludi', clarify: 'da chiarire', ignore: 'ignora' } as const;
const money = (n: number | null) => (n == null ? 'non importa' : n.toLocaleString('it-IT', { useGrouping: 'always' }));
const days = (n: number | null) => (n == null ? 'non importa' : String(n));

const TEXT: { [K in TrialKey]-?: [string, (v: Exclude<Trial[K], undefined>) => string] } = {
  outMax: ['Andata', (v) => `${v} min`],
  inMax: ['Ritorno', (v) => `${v} min`],
  walk: ['A piedi', (v) => `${v} min`],
  onExceed: ['Tragitto oltre i limiti', (v) => ACTION[v]],
  targetMin: ['RAL minima', money],
  belowTarget: ['RAL sotto la minima', (v) => ACTION[v]],
  officeDays: ['Giorni in ufficio', days],
  match: ['Conteggio dei giorni', (v) => (v === 'exact' ? 'esatti' : 'al massimo')],
};

export function trialChanges(saved: Settings, t: Trial): string[] {
  return (Object.keys(t) as TrialKey[]).map((k) => {
    const [label, show] = TEXT[k] as [string, (v: unknown) => string];
    return `${label}: da ${show(READ[k](saved))} a ${show(t[k])}`;
  });
}
