import { z } from 'zod';

// Aspetto e composizione della dashboard: non cambiano il giudizio sugli annunci.

/** I tipi di riquadro. `span` è la larghezza di partenza su 6 colonne, `limit` quante righe, `many` se se ne possono avere più copie. */
export const WIDGETS = {
  riepilogo: { label: 'Setaccio', about: 'Ogni annuncio come un chicco: dove si ferma e perché.', span: 6, limit: 5, many: false, rows: false },
  numeri: { label: 'Numeri chiave', about: 'I conteggi che scegli tu, in grande. Toccane uno per aprire l\u2019elenco.', span: 6, limit: 5, many: true, rows: false },
  daFare: { label: 'Da fare', about: 'Le prossime mosse: cosa controllare, chiarire o inviare.', span: 3, limit: 6, many: false, rows: true },
  confermate: { label: 'Confermate', about: 'Gli annunci che superano tutti i tuoi criteri.', span: 3, limit: 5, many: false, rows: true },
  chiarire: { label: 'Da chiarire', about: 'Promettenti, ma manca un dato.', span: 3, limit: 5, many: false, rows: true },
  elenco: { label: 'Elenco su misura', about: 'Un tuo filtro: parole, stipendio, tragitto, ordine.', span: 3, limit: 5, many: true, rows: true },
  grafico: { label: 'Grafico', about: 'Come si distribuiscono gli annunci: motivi, sedi, fonti, stipendi.', span: 3, limit: 8, many: true, rows: true },
  aggiornamenti: { label: 'Aggiornamenti', about: 'Annunci già segnalati che sono cambiati.', span: 3, limit: 5, many: false, rows: true },
  candidature: { label: 'Candidature in corso', about: 'A che punto sei con ciascuna.', span: 3, limit: 5, many: false, rows: true },
  ricerca: { label: 'Ricerca e fonti', about: 'Quando parte la ricerca e quali fonti rispondono.', span: 3, limit: 5, many: false, rows: true },
  scarti: { label: 'Perché sono state scartate', about: 'I motivi che fermano più annunci.', span: 3, limit: 8, many: false, rows: true },
  tragitti: { label: 'Tragitti a confronto', about: 'Andata e ritorno di ogni annuncio contro il tuo limite.', span: 6, limit: 8, many: false, rows: true },
  nota: { label: 'Nota', about: 'Un promemoria tuo, scritto sulla pagina.', span: 2, limit: 5, many: true, rows: false },
} as const;
export type WidgetType = keyof typeof WIDGETS;
export const WIDGET_TYPES = Object.keys(WIDGETS) as [WidgetType, ...WidgetType[]];

export const SPANS = [2, 3, 4, 6] as const;
export type Span = (typeof SPANS)[number];
export const SPAN_LABEL: Record<Span, string> = { 2: 'Un terzo', 3: 'Metà', 4: 'Due terzi', 6: 'Tutta la riga' };
export const HEIGHTS = { auto: 'Quanto serve', basso: 'Basso', medio: 'Medio', alto: 'Alto' } as const;
export type Height = keyof typeof HEIGHTS;
export const METRICS = {
  confermate: 'Confermate', chiarire: 'Da chiarire', scartate: 'Scartate', nuove: 'Nuove oggi', raccolte: 'Annunci raccolti',
  inviate: 'Candidature inviate', colloqui: 'Colloqui', obiettivo: 'Obiettivo di oggi', fonti: 'Fonti attive',
} as const;
export type Metric = keyof typeof METRICS;
export const DIMENSIONS = { motivo: 'Motivo di scarto', sede: 'Sede', fonte: 'Fonte', ral: 'Stipendio', giorni: 'Giorni in ufficio', arrivo: 'Giorno di arrivo' } as const;
export type Dimension = keyof typeof DIMENSIONS;
export const LIST_GROUPS = { vive: 'Ancora in gioco', confermate: 'Confermate', chiarire: 'Da chiarire', scartate: 'Scartate', tutte: 'Tutte' } as const;
export type ListGroup = keyof typeof LIST_GROUPS;
export const LIST_SORTS = { punteggio: 'Coerenza', recenti: 'Più recenti', ral: 'Stipendio più alto', tragitto: 'Tragitto più corto' } as const;
export type ListSort = keyof typeof LIST_SORTS;

export const CARD_FIELDS = { ral: 'RAL', modalita: 'Giorni in ufficio', tragitto: 'Tragitto', punteggio: 'Coerenza', mancanti: 'Requisiti mancanti', motivi: 'Cose da chiarire' } as const;
export type CardField = keyof typeof CARD_FIELDS;
export const ACCENTS = { petrolio: 'Petrolio', indaco: 'Indaco', prugna: 'Prugna', bosco: 'Bosco', mattone: 'Mattone', mio: 'Il mio colore' } as const;
export type Accent = keyof typeof ACCENTS;
export const THEMES = { auto: 'Automatico', light: 'Chiaro', dark: 'Scuro' } as const;
export const DENSITIES = { comfortable: 'Comoda', compact: 'Compatta' } as const;
export const TEXT_SIZES = { piccolo: 'Piccolo', normale: 'Normale', grande: 'Grande', enorme: 'Molto grande' } as const;
export const CORNERS = { netti: 'Netti', morbidi: 'Morbidi', tondi: 'Tondi' } as const;
export const BACKGROUNDS = { freddo: 'Freddo', caldo: 'Caldo', neutro: 'Neutro', contrasto: 'Contrasto forte' } as const;
export const RIBBON_STYLES = { riga: 'Una riga', classico: 'Classico' } as const;

export const MAX_VIEWS = 12;
export const MAX_WIDGETS = 30;

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

const config = z.object({
  group: z.enum(keys(LIST_GROUPS)).default('vive'),
  sort: z.enum(keys(LIST_SORTS)).default('punteggio'),
  text: z.string().max(60).default(''),
  minSalary: z.number().int().min(0).max(10_000_000).nullable().default(null),
  maxMinutes: z.number().int().min(1).max(600).nullable().default(null),
  remoteOnly: z.boolean().default(false),
  dimension: z.enum(keys(DIMENSIONS)).default('motivo'),
  metrics: z.array(z.enum(keys(METRICS))).default(['confermate', 'chiarire', 'nuove', 'inviate', 'colloqui']),
  note: z.string().max(2000).default(''),
});
export type WidgetConfig = z.infer<typeof config>;

const widget = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(WIDGET_TYPES),
  /** Titolo scelto dalla persona; vuoto = nome del tipo. */
  title: z.string().max(40).default(''),
  span: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(6)]).default(3),
  height: z.enum(keys(HEIGHTS)).default('auto'),
  limit: z.number().int().min(1).max(50).default(5),
  config: config.prefault({}),
});
export type Widget = z.infer<typeof widget>;

const view = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(30),
  // un riquadro che questa versione non capisce si salta: gli altri restano
  widgets: z.array(z.unknown()).transform((list) => list.flatMap((w) => { const r = widget.safeParse(w); return r.success ? [r.data] : []; }).slice(0, MAX_WIDGETS)),
});
export type View = z.infer<typeof view>;

/** Un riquadro nuovo di un certo tipo, con le sue misure di partenza. */
export function makeWidget(type: WidgetType, id: string, patch: Partial<Omit<Widget, 'id' | 'type' | 'config'>> & { config?: Partial<WidgetConfig> } = {}): Widget {
  const { span, limit } = WIDGETS[type];
  return widget.parse({ span, limit, ...patch, id, type });
}

export const defaultViews = (): View[] => [
  { id: 'oggi', name: 'La mia giornata', widgets: [
    makeWidget('riepilogo', 'riepilogo'), makeWidget('daFare', 'daFare'), makeWidget('chiarire', 'chiarire'),
    makeWidget('confermate', 'confermate'), makeWidget('candidature', 'candidature'), makeWidget('ricerca', 'ricerca'),
    makeWidget('aggiornamenti', 'aggiornamenti'),
  ] },
  { id: 'analisi', name: 'Analisi', widgets: [
    makeWidget('numeri', 'numeri-a'), makeWidget('grafico', 'grafico-motivo'),
    makeWidget('grafico', 'grafico-sede', { config: { dimension: 'sede' } }),
    makeWidget('grafico', 'grafico-ral', { config: { dimension: 'ral' } }), makeWidget('scarti', 'scarti-a'),
    makeWidget('tragitti', 'tragitti-a'),
  ] },
  { id: 'candidature', name: 'Candidature', widgets: [
    makeWidget('numeri', 'numeri-c', { config: { metrics: ['inviate', 'colloqui', 'confermate', 'obiettivo'] } }),
    makeWidget('candidature', 'candidature-c', { span: 4, limit: 10 }), makeWidget('daFare', 'daFare-c', { span: 2 }),
    makeWidget('confermate', 'confermate-c', { span: 6 }),
  ] },
];

/** La disposizione salvata dalla versione precedente: un solo elenco di riquadri, con visibile e largo. */
function migrate(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const old = raw as { views?: unknown; widgets?: { id: string; visible?: boolean; wide?: boolean; limit?: number }[] };
  if (old.views || !Array.isArray(old.widgets)) return raw;
  const widgets = old.widgets
    .filter((w) => w.visible !== false && w.id in WIDGETS)
    .map((w) => ({ id: w.id, type: w.id, span: w.wide ? 6 : 3, limit: w.limit }));
  const [first, ...rest] = defaultViews();
  return { ...old, views: [{ ...first!, widgets }, ...rest], activeView: first!.id };
}

/* ---------- le barre: dove stanno, quanto sono grandi, se si vedono ---------- */

export const EDGES = ['top', 'bottom', 'left', 'right'] as const;
export type Edge = (typeof EDGES)[number];
export const EDGE_LABEL: Record<Edge, string> = { top: 'In alto', bottom: 'In basso', left: 'A sinistra', right: 'A destra' };
/** `commands` è il nastro (sul telefono la barra in alto), `sections` sono le sezioni dell'app. */
export const BARS = ['commands', 'sections'] as const;
export type BarId = (typeof BARS)[number];
export const BAR_LABEL: Record<BarId, string> = { commands: 'Barra dei comandi', sections: 'Barra delle sezioni' };
export type Device = 'wide' | 'phone';

/** Misure in pixel: larghezza quando la barra è verticale, altezza quando è orizzontale. */
export const BAR_SIZE = {
  commands: { width: { min: 200, max: 420, base: 256 }, height: { min: 44, max: 96, base: 58 } },
  sections: { width: { min: 56, max: 240, base: 92 }, height: { min: 44, max: 96, base: 62 } },
} as const;

const bar = (edge: Edge) => z.object({
  edge: z.enum(EDGES).default(edge).catch(edge),
  hidden: z.boolean().default(false).catch(false),
  width: z.number().int().min(40).max(480).nullable().default(null).catch(null),
  height: z.number().int().min(40).max(480).nullable().default(null).catch(null),
}).prefault({}).catch({ edge, hidden: false, width: null, height: null });

const device = (sections: Edge) => z.object({ commands: bar('top'), sections: bar(sections) }).prefault({})
  .catch({ commands: { edge: 'top', hidden: false, width: null, height: null }, sections: { edge: sections, hidden: false, width: null, height: null } });

const still = (edge: Edge) => ({ edge, hidden: false, width: null, height: null });
const bars = z.object({ wide: device('left'), phone: device('bottom') }).prefault({})
  .catch({ wide: { commands: still('top'), sections: still('left') }, phone: { commands: still('top'), sections: still('bottom') } });
export type Bars = z.infer<typeof bars>;
export type BarPlace = Bars[Device][BarId];
export const defaultBars = (): Bars => bars.parse({});

export const patchBar = <P extends { bars: Bars }>(p: P, d: Device, id: BarId, patch: Partial<BarPlace>): P =>
  ({ ...p, bars: { ...p.bars, [d]: { ...p.bars[d], [id]: { ...p.bars[d][id], ...patch } } } });

export const vertical = (edge: Edge) => edge === 'left' || edge === 'right';

/** La misura tenuta dentro i limiti di quella barra, per il verso in cui sta. */
export function clampSize(id: BarId, edge: Edge, size: number): number {
  const { min, max } = BAR_SIZE[id][vertical(edge) ? 'width' : 'height'];
  return Math.round(Math.min(max, Math.max(min, size)));
}

/** Il bordo della finestra più vicino a un punto. */
export function nearestEdge(x: number, y: number, width: number, height: number): Edge {
  const far: Record<Edge, number> = { top: y / height, bottom: 1 - y / height, left: x / width, right: 1 - x / width };
  return EDGES.reduce((best, e) => (far[e] < far[best] ? e : best));
}

/** Le barre sono dove stanno di partenza? Allora l'impaginazione resta quella di sempre. */
export const barsUntouched = (b: Bars[Device], d: Device) => BARS.every((id) => {
  const x = b[id], base = defaultBars()[d][id];
  return x.edge === base.edge && !x.hidden && x.width === null && x.height === null;
});

const shape = z.object({
  bars,
  theme: z.enum(keys(THEMES)).default('auto').catch('auto'),
  accent: z.enum(keys(ACCENTS)).default('petrolio').catch('petrolio'),
  /** Tinta di «Il mio colore», in gradi. */
  hue: z.number().int().min(0).max(359).default(200).catch(200),
  background: z.enum(keys(BACKGROUNDS)).default('freddo').catch('freddo'),
  density: z.enum(keys(DENSITIES)).default('comfortable').catch('comfortable'),
  textSize: z.enum(keys(TEXT_SIZES)).default('normale').catch('normale'),
  corners: z.enum(keys(CORNERS)).default('morbidi').catch('morbidi'),
  ribbon: z.enum(keys(RIBBON_STYLES)).default('riga').catch('riga'),
  /** Comandi fissati nella barra rapida, dopo Annulla e Ripeti. */
  quick: z.array(z.string().max(60)).max(10).default(['cerca', 'aggiungi']).catch(['cerca', 'aggiungi']),
  cardFields: z.array(z.enum(keys(CARD_FIELDS))).default(['ral', 'modalita', 'tragitto', 'punteggio', 'mancanti', 'motivi']),
  views: z.array(view).min(1).max(MAX_VIEWS).default(defaultViews),
  activeView: z.string().max(40).default('oggi'),
}).transform((p) => {
  // identificativi doppi e viste attive sparite si sistemano qui, una volta per tutte
  const views = p.views.filter((v, i) => p.views.findIndex((x) => x.id === v.id) === i)
    .map((v) => ({ ...v, widgets: v.widgets.filter((w, i) => v.widgets.findIndex((x) => x.id === w.id) === i) }));
  return { ...p, views, activeView: views.some((v) => v.id === p.activeView) ? p.activeView : views[0]!.id };
});

export const prefsSchema = z.preprocess(migrate, shape);
export type Prefs = z.infer<typeof shape>;
export const defaultPrefs = (): Prefs => prefsSchema.parse({});
