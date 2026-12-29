// Operazioni sulla disposizione: funzioni pure, prendono le preferenze e ne restituiscono di nuove.
import { DIMENSIONS, MAX_VIEWS, MAX_WIDGETS, WIDGETS, defaultViews, makeWidget, prefsSchema, type Prefs, type View, type Widget, type WidgetType } from '../domain/prefs.ts';

export const newId = (): string => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const activeView = (p: Prefs): View => p.views.find((v) => v.id === p.activeView) ?? p.views[0]!;
export const widgetTitle = (w: Widget): string => w.title.trim()
  // di grafici ce ne sono spesso più d'uno: il titolo dice che cosa conta ciascuno
  || (w.type === 'grafico' ? `Grafico: ${DIMENSIONS[w.config.dimension].toLowerCase()}` : WIDGETS[w.type].label);

const withWidgets = (p: Prefs, widgets: Widget[]): Prefs => {
  const id = activeView(p).id;
  return { ...p, views: p.views.map((v) => (v.id === id ? { ...v, widgets } : v)) };
};

/** Si può aggiungere un riquadro di questo tipo alla vista aperta? Se no, perché. */
export function cannotAdd(p: Prefs, type: WidgetType): string | null {
  const { widgets } = activeView(p);
  if (widgets.length >= MAX_WIDGETS) return `Una vista tiene al massimo ${MAX_WIDGETS} riquadri`;
  if (!WIDGETS[type].many && widgets.some((w) => w.type === type)) return 'C\u2019è già in questa vista';
  return null;
}

export function addWidget(p: Prefs, type: WidgetType, id = newId(), at?: number): Prefs {
  if (cannotAdd(p, type)) return p;
  const widgets = [...activeView(p).widgets];
  widgets.splice(at ?? widgets.length, 0, makeWidget(type, id));
  return withWidgets(p, widgets);
}

export const removeWidget = (p: Prefs, id: string): Prefs => withWidgets(p, activeView(p).widgets.filter((w) => w.id !== id));

export function duplicateWidget(p: Prefs, id: string, copy = newId()): Prefs {
  const widgets = [...activeView(p).widgets];
  const at = widgets.findIndex((w) => w.id === id);
  const source = widgets[at];
  if (!source || cannotAdd(p, source.type)) return p;
  widgets.splice(at + 1, 0, { ...structuredClone(source), id: copy });
  return withWidgets(p, widgets);
}

export function patchWidget(p: Prefs, id: string, patch: Partial<Omit<Widget, 'id' | 'type' | 'config'>> & { config?: Partial<Widget['config']> }): Prefs {
  return withWidgets(p, activeView(p).widgets.map((w) => (w.id === id ? { ...w, ...patch, config: { ...w.config, ...patch.config } } : w)));
}

export function moveWidget(p: Prefs, id: string, to: number): Prefs {
  const widgets = [...activeView(p).widgets];
  const from = widgets.findIndex((w) => w.id === id);
  if (from < 0) return p;
  const [item] = widgets.splice(from, 1);
  widgets.splice(Math.max(0, Math.min(widgets.length, to)), 0, item!);
  return withWidgets(p, widgets);
}

export const openView = (p: Prefs, id: string): Prefs => (p.views.some((v) => v.id === id) ? { ...p, activeView: id } : p);

const freeName = (p: Prefs, base: string): string => {
  const taken = new Set(p.views.map((v) => v.name));
  let name = base.slice(0, 30), n = 2;
  while (taken.has(name)) name = `${base.slice(0, 26)} ${n++}`;
  return name;
};

/** Nuova vista, vuota oppure copia di un'altra; diventa quella aperta. */
export function addView(p: Prefs, from?: string, id = newId()): Prefs {
  if (p.views.length >= MAX_VIEWS) return p;
  const source = p.views.find((v) => v.id === from);
  const view: View = { id, name: freeName(p, source ? `${source.name} (copia)` : 'Nuova vista'), widgets: source ? structuredClone(source.widgets) : [] };
  return { ...p, views: [...p.views, view], activeView: id };
}

export function renameView(p: Prefs, id: string, name: string): Prefs {
  const clean = name.trim().slice(0, 30);
  return clean ? { ...p, views: p.views.map((v) => (v.id === id ? { ...v, name: clean } : v)) } : p;
}

export function removeView(p: Prefs, id: string): Prefs {
  const at = p.views.findIndex((v) => v.id === id);
  if (at < 0 || p.views.length === 1) return p;
  const views = p.views.filter((v) => v.id !== id);
  return { ...p, views, activeView: p.activeView === id ? views[Math.max(0, at - 1)]!.id : p.activeView };
}

export function moveView(p: Prefs, id: string, by: -1 | 1): Prefs {
  const from = p.views.findIndex((v) => v.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= p.views.length) return p;
  const views = [...p.views];
  [views[from], views[to]] = [views[to]!, views[from]!];
  return { ...p, views };
}

/** Disposizioni pronte: sostituiscono i riquadri della vista aperta. */
export const PRESETS = {
  iniziale: 'Iniziale',
  essenziale: 'Essenziale',
  pendolare: 'Pendolare',
  seguito: 'Candidature',
  analisi: 'Analisi',
  tutto: 'Tutto',
} as const;
export type PresetId = keyof typeof PRESETS;

type Spec = [WidgetType, Widget['span']?];
const LAYOUTS: Record<Exclude<PresetId, 'iniziale' | 'analisi'>, Spec[]> = {
  essenziale: [['riepilogo'], ['confermate'], ['chiarire']],
  pendolare: [['riepilogo'], ['tragitti'], ['confermate'], ['chiarire']],
  seguito: [['numeri'], ['candidature', 4], ['daFare', 2], ['aggiornamenti'], ['confermate']],
  tutto: [['riepilogo'], ['numeri'], ['daFare'], ['chiarire'], ['confermate'], ['elenco'], ['grafico'], ['candidature'], ['scarti'], ['ricerca'], ['aggiornamenti'], ['tragitti'], ['nota']],
};

export function preset(p: Prefs, id: PresetId): Prefs {
  const [first, analysis] = defaultViews();
  if (id === 'iniziale') return withWidgets(p, first!.widgets);
  if (id === 'analisi') return withWidgets(p, analysis!.widgets);
  const current = activeView(p).widgets;
  return withWidgets(p, LAYOUTS[id].map(([type, span]) => {
    // chi c'era già conserva titolo, filtri e nota
    const kept = current.find((w) => w.type === type);
    return { ...(kept ?? makeWidget(type, newId())), span: span ?? WIDGETS[type].span };
  }));
}

/** Il file della disposizione: viste e aspetto, nessun dato sugli annunci né criteri. */
export const exportLayout = (p: Prefs): string => JSON.stringify({ file: 'vaglio-disposizione', version: 1, prefs: p }, null, 2);

export function importLayout(text: string): Prefs | null {
  try {
    const data = JSON.parse(text) as { file?: unknown; version?: unknown; prefs?: unknown };
    if (data.file !== 'vaglio-disposizione' || data.version !== 1 || !data.prefs || typeof data.prefs !== 'object' || !('views' in data.prefs)) return null;
    const parsed = prefsSchema.safeParse(data.prefs);
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}
