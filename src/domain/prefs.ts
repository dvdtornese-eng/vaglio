import { z } from 'zod';

// Aspetto e composizione della dashboard: non cambiano il giudizio sugli annunci.
export const WIDGETS = {
  riepilogo: 'Riepilogo di oggi',
  confermate: 'Confermate',
  chiarire: 'Da chiarire',
  aggiornamenti: 'Aggiornamenti',
  candidature: 'Candidature in corso',
  ricerca: 'Ricerca e fonti',
  scarti: 'Perché sono state scartate',
  tragitti: 'Tragitti a confronto',
} as const;
export type WidgetId = keyof typeof WIDGETS;
export const CARD_FIELDS = { ral: 'RAL', modalita: 'Giorni in ufficio', tragitto: 'Tragitto', punteggio: 'Coerenza', mancanti: 'Requisiti mancanti', motivi: 'Cose da chiarire' } as const;
export const ACCENTS = { petrolio: 'Petrolio', indaco: 'Indaco', prugna: 'Prugna', bosco: 'Bosco', mattone: 'Mattone' } as const;

const widget = z.object({ id: z.enum(Object.keys(WIDGETS) as [WidgetId, ...WidgetId[]]), visible: z.boolean().default(true), wide: z.boolean().default(false), limit: z.number().int().min(1).max(50).default(5) });
export type Widget = z.infer<typeof widget>;
const DEFAULT: Widget[] = [
  { id: 'riepilogo', visible: true, wide: true, limit: 5 },
  { id: 'chiarire', visible: true, wide: false, limit: 5 },
  { id: 'confermate', visible: true, wide: false, limit: 5 },
  { id: 'candidature', visible: true, wide: false, limit: 5 },
  { id: 'ricerca', visible: true, wide: false, limit: 5 },
  { id: 'aggiornamenti', visible: true, wide: false, limit: 5 },
  { id: 'tragitti', visible: false, wide: false, limit: 8 },
  { id: 'scarti', visible: false, wide: false, limit: 8 },
];

export const prefsSchema = z.object({
  theme: z.enum(['auto', 'light', 'dark']).default('auto'),
  accent: z.enum(Object.keys(ACCENTS) as [keyof typeof ACCENTS]).default('petrolio'),
  density: z.enum(['comfortable', 'compact']).default('comfortable'),
  cardFields: z.array(z.enum(Object.keys(CARD_FIELDS) as [keyof typeof CARD_FIELDS])).default(['ral', 'modalita', 'tragitto', 'punteggio', 'mancanti', 'motivi']),
  widgets: z.array(widget).default(DEFAULT)
    // un riquadro nuovo compare in fondo anche per chi ha già salvato la sua disposizione
    .transform((w) => [...w.filter((x, i) => w.findIndex((y) => y.id === x.id) === i), ...DEFAULT.filter((d) => !w.some((x) => x.id === d.id))]),
});
export type Prefs = z.infer<typeof prefsSchema>;
export const defaultPrefs = (): Prefs => prefsSchema.parse({});

export function moveWidget(widgets: Widget[], id: WidgetId, to: number): Widget[] {
  const from = widgets.findIndex((w) => w.id === id);
  if (from < 0) return widgets;
  const next = [...widgets];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
  return next;
}
