import { defaultPrefs, type Widget, type WidgetId } from '../domain/prefs.ts';

export const PRESETS = {
  iniziale: 'Iniziale',
  essenziale: 'Essenziale',
  pendolare: 'Pendolare',
  seguito: 'Candidature',
  tutto: 'Tutto',
} as const;
export type PresetId = keyof typeof PRESETS;

/** [riquadro, largo] in ordine; gli altri restano nascosti. */
const LAYOUTS: Record<Exclude<PresetId, 'iniziale'>, [WidgetId, boolean][]> = {
  essenziale: [['riepilogo', true], ['confermate', false], ['chiarire', false]],
  pendolare: [['riepilogo', true], ['tragitti', true], ['confermate', false], ['chiarire', false]],
  seguito: [['candidature', true], ['aggiornamenti', false], ['confermate', false], ['riepilogo', true]],
  tutto: [['riepilogo', true], ['chiarire', false], ['confermate', false], ['tragitti', true], ['candidature', false], ['scarti', false], ['ricerca', false], ['aggiornamenti', false]],
};

export function preset(id: PresetId, current: Widget[]): Widget[] {
  const all = current.length ? current : defaultPrefs().widgets;
  if (id === 'iniziale') return defaultPrefs().widgets.map((d) => ({ ...d, limit: all.find((w) => w.id === d.id)?.limit ?? d.limit }));
  const shown = LAYOUTS[id].flatMap(([wid, wide]) => { const w = all.find((x) => x.id === wid); return w ? [{ ...w, visible: true, wide }] : []; });
  return [...shown, ...all.filter((w) => !LAYOUTS[id].some(([wid]) => wid === w.id)).map((w) => ({ ...w, visible: false }))];
}
