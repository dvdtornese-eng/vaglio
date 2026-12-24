// Un solo elenco di comandi: lo usano il nastro, il foglio sul telefono, la ricerca comandi, la barra rapida e le scorciatoie.
// In fondo c'è anche la forma del nastro (schede, gruppi, menu): il telefono la rilegge tale e quale.
import { isAggregator } from '../domain/aggregators.ts';
import {
  ACCENTS, BACKGROUNDS, BAR_LABEL, BAR_SIZE, BARS, EDGE_LABEL, EDGES, barsUntouched, vertical, CARD_FIELDS, CORNERS, DENSITIES, HEIGHTS, MAX_VIEWS, RIBBON_STYLES, SPANS, SPAN_LABEL, TEXT_SIZES, THEMES,
  WIDGETS, WIDGET_TYPES, type Height, type Prefs,
} from '../domain/prefs.ts';
import {
  PRESETS, activeView, addView, addWidget, cannotAdd, duplicateWidget, exportLayout, importLayout, moveView, moveWidget, newId,
  openView, patchWidget, preset, removeView, removeWidget, widgetTitle, type PresetId,
} from './dashboard.ts';
import { barActions, sizeOf, useDevice } from './bars.ts';
import { download } from './files.ts';
import type { IconName } from './icons.tsx';
import { siteCommands } from './site.ts';
import { installed } from './phone.ts';
import { setFullScreen, useFullScreen } from './screen.ts';
import { useApp, type App } from './store.tsx';
import { go, useUi, type Ui } from './ui-state.tsx';

export interface Command {
  id: string;
  label: string;
  /** Nome più lungo per la ricerca comandi, dove manca il contesto della scheda. */
  long?: string;
  icon: IconName;
  run(): void;
  /** Perché non si può usare adesso. */
  off?: string;
  pressed?: boolean;
  /** Nei menu: scelta unica (`radio`) o casella che si spunta (`box`, il menu resta aperto). */
  check?: 'radio' | 'box';
  /** Il foglio del telefono resta aperto, così si vede l'effetto. */
  live?: boolean;
  danger?: boolean;
  keys?: string;
  swatch?: string;
  /** Altre parole con cui trovarlo nella ricerca. */
  tags?: string;
}

export const PAGES: { path: string; label: string; icon: IconName; key: string }[] = [
  { path: 'oggi', label: 'Oggi', icon: 'sieve', key: 'o' },
  { path: 'annunci', label: 'Annunci', icon: 'list', key: 'a' },
  { path: 'candidature', label: 'Candidature', icon: 'board', key: 'c' },
  { path: 'report', label: 'Report', icon: 'report', key: 'r' },
  { path: 'criteri', label: 'Criteri', icon: 'sliders', key: 'i' },
  { path: 'fonti', label: 'Fonti', icon: 'sources', key: 'f' },
];

export const SWATCH: Record<Exclude<Prefs['accent'], 'mio'>, string> = { petrolio: '#0e5e66', indaco: '#3240a8', prugna: '#7a2a63', bosco: '#2f6135', mattone: '#9a3b1f' };
/** Il colore «mio» ha sempre la stessa chiarezza: cambia solo la tinta, il contrasto resta. */
export const hueColor = (hue: number): string => `oklch(0.45 0.11 ${hue})`;
export const HUES: [number, string][] = [[25, 'Rosso'], [60, 'Arancio'], [95, 'Ocra'], [145, 'Verde'], [200, 'Ottanio'], [260, 'Blu'], [305, 'Viola'], [350, 'Rosa']];

/** Quanti comandi si possono fissare nella barra rapida (il limite dello schema). */
export const MAX_QUICK = 10;

/** Fissa o toglie un comando dalla barra rapida. */
export function toggleQuick(app: App, id: string): void {
  const p = app.currentPrefs();
  const on = p.quick.includes(id);
  if (!on && p.quick.length >= MAX_QUICK) {
    app.notify({ kind: 'error', text: `La barra rapida tiene al massimo ${MAX_QUICK} comandi: togline uno.` });
    return;
  }
  app.savePrefs({ ...p, quick: on ? p.quick.filter((x) => x !== id) : [...p.quick, id] });
}

/** Esegue qualcosa sulla pagina Oggi, andandoci prima se serve (il cambio pagina chiude le finestre). */
function onToday(ui: Ui, then?: () => void): void {
  if (ui.page === 'oggi') { then?.(); return; }
  if (then) window.addEventListener('hashchange', () => then(), { once: true });
  go('oggi');
}

function pickLayoutFile(app: App): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.hidden = true;
  const bad = () => app.notify({ kind: 'error', text: 'Questo file non è una disposizione di Vaglio: non ho cambiato niente.' });
  input.addEventListener('cancel', () => input.remove());
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    if (file.size > 1_000_000) { bad(); return; }
    void file.text().then((text) => {
      const next = importLayout(text);
      if (next) app.savePrefs(next, 'Disposizione importata.'); else bad();
    }, bad);
  });
  document.body.append(input);
  input.click();
}

/** Il nome del comando che apre una vista. Qualche nome è già dei comandi sulle viste. */
const RESERVED_VIEW = ['nuova', 'duplica', 'rinomina', 'elimina', 'prima', 'dopo'];
export const viewCommand = (id: string): string => (RESERVED_VIEW.includes(id) ? `vista-v:${id}` : `vista-${id}`);

export function useCommands(): Map<string, Command> {
  const app = useApp();
  const ui = useUi();
  const full = useFullScreen();
  const device = useDevice();
  const { prefs } = app;
  const demo = app.backend.demo;
  const busy = app.busy ? 'Aspetta che finisca il lavoro in corso' : undefined;
  // si parte sempre dalle preferenze di questo istante: due comandi di fila non si pestano
  const change = (fn: (p: Prefs) => Prefs, undo?: string) => app.savePrefs(fn(app.currentPrefs()), undo);
  const save = (patch: Partial<Prefs>) => change((p) => ({ ...p, ...patch }));
  const o = app.opportunities.find((x) => x.id === ui.selectedId) ?? null;
  const commute = app.settings.commute;
  const remote = !!o && (o.overrides.officeDays ?? o.extraction.officeDays.value) === 0;
  const url = o && /^https?:\/\//i.test(o.listing.url) ? o.listing.url : null;
  const trialOff = app.trying ? undefined : 'Non stai provando niente';

  const view = activeView(prefs);
  const bars = prefs.bars[device];
  const arrows = { top: 'up', bottom: 'down', left: 'left', right: 'right' } as const;
  const barCommands = BARS.flatMap((id): Command[] => {
    const b = bars[id];
    const name = id === 'commands' ? 'barra-comandi' : 'barra-sezioni';
    const side = vertical(b.edge) ? 'width' : 'height';
    const size = sizeOf(id, b);
    // il nastro disteso cambia altezza con lo stile, non a pixel
    const fixed = id === 'commands' && !vertical(b.edge) ? 'Con la barra distesa la misura si cambia da «Stile barra»' : device === 'phone' ? 'Sul telefono la misura è fissa' : undefined;
    const sized = b.hidden ? 'La barra è nascosta' : fixed;
    return [
      ...EDGES.map((edge): Command => ({
        id: `${name}-${edge}`, label: EDGE_LABEL[edge], long: `${BAR_LABEL[id]}: ${EDGE_LABEL[edge].toLowerCase()}`, icon: arrows[edge], check: 'radio', live: true,
        pressed: !b.hidden && b.edge === edge, tags: 'sposta posizione barre laterale superiore', run: () => barActions(app, device).move(id, edge),
      })),
      { id: `${name}-piu`, label: 'Più grande', long: `${BAR_LABEL[id]} più grande`, icon: 'wide', live: true, tags: 'misura larghezza altezza allarga', off: sized ?? (size >= BAR_SIZE[id][side].max ? 'È già al massimo' : undefined), run: () => barActions(app, device).resize(id, size + 24) },
      { id: `${name}-meno`, label: 'Più piccola', long: `${BAR_LABEL[id]} più piccola`, icon: 'narrow', live: true, tags: 'misura larghezza altezza stringi', off: sized ?? (size <= BAR_SIZE[id][side].min ? 'È già al minimo' : undefined), run: () => barActions(app, device).resize(id, size - 24) },
      { id: `${name}-nascondi`, label: 'Nascondi', long: `Nascondi la ${BAR_LABEL[id].toLowerCase()}`, icon: 'hide', check: 'box', live: true, pressed: b.hidden, tags: 'barre mostra togli', run: () => barActions(app, device).hide(id, !b.hidden) },
    ];
  });
  const viewAt = prefs.views.findIndex((v) => v.id === view.id);
  const fullViews = prefs.views.length >= MAX_VIEWS ? `Puoi avere al massimo ${MAX_VIEWS} viste` : undefined;

  /** Una scelta dell'aspetto: un comando per valore, spuntato quello in uso. */
  const choice = <K extends 'theme' | 'background' | 'textSize' | 'corners' | 'ribbon'>(
    prefix: string, key: K, names: Record<Prefs[K], string>, long: string, icon: IconName | ((v: Prefs[K]) => IconName), tags: string,
  ): Command[] => (Object.keys(names) as Prefs[K][]).map((v) => ({
    id: `${prefix}-${v}`, label: names[v], long: `${long}: ${names[v].toLowerCase()}`, icon: typeof icon === 'function' ? icon(v) : icon,
    check: 'radio', live: true, pressed: prefs[key] === v, tags, run: () => save({ [key]: v } as Partial<Prefs>),
  }));

  const all: Command[] = [
    { id: 'annulla', label: 'Annulla', long: 'Annulla l’ultima modifica a pagina e aspetto', icon: 'undo', keys: 'Ctrl Z', live: true, off: app.canUndo ? undefined : 'Niente da annullare', run: () => app.undoPrefs() },
    { id: 'ripeti', label: 'Ripeti', long: 'Ripeti la modifica annullata', icon: 'redo', keys: 'Ctrl Y', live: true, off: app.canRedo ? undefined : 'Niente da ripetere', run: () => app.redoPrefs() },

    { id: 'cerca', label: 'Cerca adesso', icon: 'refresh', keys: 's', off: demo ? 'Nella demo la ricerca è disattivata' : busy, run: () => { void app.runSearch(); } },
    { id: 'aggiungi', label: 'Aggiungi annuncio', icon: 'plus', keys: 'n', run: () => ui.open('add') },
    { id: 'report', label: 'Prepara report', icon: 'report', off: busy, run: () => { void app.prepareReport(); } },

    { id: 'esporta-disposizione', label: 'Esporta disposizione', long: 'Esporta la disposizione (viste, riquadri e aspetto)', icon: 'download', tags: 'salva file layout', run: () => { download('vaglio-disposizione.json', exportLayout(app.currentPrefs()), 'application/json'); app.notify({ kind: 'ok', text: 'File della disposizione scaricato.' }); } },
    { id: 'importa-disposizione', label: 'Importa disposizione', long: 'Importa una disposizione da file', icon: 'upload', tags: 'carica apri layout', run: () => pickLayoutFile(app) },
    { id: 'esporta-criteri', label: 'Solo i criteri', long: 'Esporta solo i criteri', icon: 'download', run: () => { void app.exportData('criteri'); } },
    { id: 'esporta-tutto', label: 'Tutti i dati', long: 'Esporta tutti i dati', icon: 'download', tags: 'copia backup', run: () => { void app.exportData('tutto'); } },
    { id: 'comandi', label: 'Cerca comandi', icon: 'search', keys: 'Ctrl K', run: () => ui.open('palette') },
    { id: 'aiuto', label: 'Aiuto e scorciatoie', long: 'Aiuto e scorciatoie da tastiera', icon: 'keyboard', keys: '?', run: () => ui.open('help') },
    { id: 'tasti-singoli', label: 'Tasti singoli', long: 'Scorciatoie con un solo tasto', icon: 'question', check: 'box', live: true, pressed: ui.singleKeys, run: () => ui.setSingleKeys(!ui.singleKeys) },
    { id: 'barra', label: ui.collapsed ? 'Apri la barra' : 'Riduci la barra', long: ui.collapsed ? 'Apri la barra dei comandi' : 'Riduci la barra dei comandi', icon: ui.collapsed ? 'chevronDown' : 'chevronUp', keys: 'Ctrl F1', tags: 'nastro', run: () => ui.setCollapsed(!ui.collapsed) },

    {
      id: 'schermo-intero', label: full ? 'Esci da tutto schermo' : 'Tutto schermo', long: full ? 'Esci da tutto schermo' : 'Tutto schermo',
      icon: full ? 'compress' : 'expand', keys: 'f', pressed: full, tags: 'schermo intero fullscreen ingrandisci barre',
      run: () => {
        void setFullScreen(!full).then((how) => {
          // su iPhone le barre di Safari le può togliere solo la schermata Home
          if (how === 'soft' && !installed() && !document.fullscreenEnabled) app.notify({ kind: 'ok', text: 'Per togliere anche le barre di Safari: tocca Condividi, poi «Aggiungi alla schermata Home».' });
        });
      },
    },

    ...barCommands,
    { id: 'barre-ripristina', label: 'Ripristina barre', long: 'Rimetti le barre come di partenza', icon: 'refresh', live: true, tags: 'reset predefinite sposta', off: barsUntouched(bars, device) ? 'Sono già come di partenza' : undefined, run: () => barActions(app, device).reset() },

    { id: 'personalizza', label: ui.editing ? 'Fine' : 'Personalizza', long: ui.editing ? 'Finisci di personalizzare la pagina Oggi' : 'Personalizza la pagina Oggi', icon: 'layout', pressed: ui.editing, tags: 'sposta riquadri dashboard', run: () => { ui.setEditing(!ui.editing); onToday(ui); } },
    { id: 'galleria', label: 'Galleria riquadri', long: 'Apri la galleria dei riquadri', icon: 'gallery', tags: 'inserisci aggiungi widget', run: () => onToday(ui, () => ui.open('gallery')) },
    ...WIDGET_TYPES.map((type): Command => ({
      id: `aggiungi-riquadro-${type}`, label: WIDGETS[type].label, long: `Aggiungi il riquadro ${WIDGETS[type].label.toLowerCase()}`, icon: 'plus',
      off: cannotAdd(prefs, type) ?? undefined, tags: `inserisci widget ${WIDGETS[type].about}`,
      run: () => {
        const id = newId();
        const before = app.currentPrefs();
        if (cannotAdd(before, type)) return;
        change((p) => addWidget(p, type, id), `${WIDGETS[type].label}: aggiunto.`);
        ui.selectWidget(id);
        onToday(ui);
      },
    })),

    ...prefs.views.map((v, i): Command => ({
      id: viewCommand(v.id), label: v.name, long: `Apri la vista ${v.name}`, icon: 'layout', check: 'radio', pressed: v.id === view.id,
      keys: i < 9 ? String(i + 1) : undefined,
      run: () => { ui.selectWidget(null); app.savePrefs(openView(app.currentPrefs(), v.id), undefined, 'vista'); onToday(ui); },
    })),
    { id: 'vista-nuova', label: 'Nuova vista', icon: 'plus', off: fullViews, run: () => { ui.selectWidget(null); change((p) => addView(p), 'Vista nuova creata.'); onToday(ui); } },
    { id: 'vista-duplica', label: 'Duplica vista', long: `Duplica la vista ${view.name}`, icon: 'copy', off: fullViews, run: () => { ui.selectWidget(null); change((p) => addView(p, view.id), `Vista «${view.name}» duplicata.`); onToday(ui); } },
    { id: 'vista-rinomina', label: 'Rinomina vista', long: `Rinomina la vista ${view.name}`, icon: 'pencil', tags: 'nome', run: () => { ui.setRenaming(view.id); onToday(ui); } },
    { id: 'vista-prima', label: 'Sposta prima', long: 'Sposta la vista più a sinistra', icon: 'left', live: true, off: viewAt === 0 ? 'È già la prima' : undefined, run: () => { change((p) => moveView(p, view.id, -1)); onToday(ui); } },
    { id: 'vista-dopo', label: 'Sposta dopo', long: 'Sposta la vista più a destra', icon: 'right', live: true, off: viewAt === prefs.views.length - 1 ? 'È già l’ultima' : undefined, run: () => { change((p) => moveView(p, view.id, 1)); onToday(ui); } },
    { id: 'vista-elimina', label: 'Elimina vista', long: `Elimina la vista ${view.name}`, icon: 'trash', danger: true, off: prefs.views.length === 1 ? 'Deve restarne almeno una' : undefined, run: () => { ui.selectWidget(null); change((p) => removeView(p, view.id), `Vista «${view.name}» eliminata.`); onToday(ui); } },

    ...(Object.keys(PRESETS) as PresetId[]).map((p): Command => ({
      id: `disposizione-${p}`, label: PRESETS[p], long: `Disposizione pronta: ${PRESETS[p].toLowerCase()}`, icon: 'layout', tags: 'modello layout',
      run: () => { ui.selectWidget(null); change((cur) => preset(cur, p), `Disposizione «${PRESETS[p]}» applicata.`); onToday(ui); },
    })),

    ...choice('tema', 'theme', THEMES, 'Tema', (v) => (v === 'auto' ? 'auto' : v === 'light' ? 'sun' : 'moon'), 'chiaro scuro notte aspetto'),
    ...(Object.keys(ACCENTS) as Prefs['accent'][]).map((k): Command => ({
      id: `accento-${k}`, label: ACCENTS[k], long: `Colore: ${ACCENTS[k].toLowerCase()}`, icon: 'palette', check: 'radio', live: true,
      swatch: k === 'mio' ? hueColor(prefs.hue) : SWATCH[k], pressed: prefs.accent === k, tags: 'accento aspetto', run: () => save({ accent: k }),
    })),
    ...HUES.map(([hue, name]): Command => ({
      id: `tinta-${hue}`, label: name, long: `Il mio colore: ${name.toLowerCase()}`, icon: 'palette', check: 'radio', live: true,
      swatch: hueColor(hue), pressed: prefs.accent === 'mio' && prefs.hue === hue, tags: 'tinta tonalità accento', run: () => save({ accent: 'mio', hue }),
    })),
    ...choice('sfondo', 'background', BACKGROUNDS, 'Sfondo', 'contrast', 'aspetto alto contrasto accessibilità'),
    { id: 'densita-comoda', label: DENSITIES.comfortable, long: 'Spaziatura comoda', icon: 'rowsWide', check: 'radio', live: true, pressed: prefs.density === 'comfortable', tags: 'densità aspetto', run: () => save({ density: 'comfortable' }) },
    { id: 'densita-compatta', label: DENSITIES.compact, long: 'Spaziatura compatta', icon: 'rows', check: 'radio', live: true, pressed: prefs.density === 'compact', tags: 'densità aspetto', run: () => save({ density: 'compact' }) },
    ...choice('testo', 'textSize', TEXT_SIZES, 'Dimensione del testo', 'text', 'carattere grande piccolo ingrandisci aspetto'),
    ...choice('angoli', 'corners', CORNERS, 'Angoli', 'corners', 'bordi arrotondati forma aspetto'),
    ...choice('nastro', 'ribbon', RIBBON_STYLES, 'Stile della barra', 'ribbon', 'nastro classico riga comandi'),
    ...(Object.keys(CARD_FIELDS) as (keyof typeof CARD_FIELDS)[]).map((f): Command => {
      const on = prefs.cardFields.includes(f);
      return {
        id: `campo-${f}`, label: CARD_FIELDS[f], long: `Mostra negli annunci: ${CARD_FIELDS[f].toLowerCase()}`, icon: on ? 'eye' : 'hide', check: 'box', live: true, pressed: on, tags: 'schede righe campi',
        run: () => change((p) => ({ ...p, cardFields: p.cardFields.includes(f) ? p.cardFields.filter((x) => x !== f) : [...p.cardFields, f] })),
      };
    }),

    { id: 'prova', label: 'Prova i criteri', icon: 'flask', keys: 'p', pressed: ui.trialOpen, run: () => ui.setTrialOpen(!ui.trialOpen) },
    { id: 'prova-tragitto', label: 'Tragitto +15 min', long: 'Prova: 15 minuti in più di tragitto', icon: 'train', off: commute.enabled ? undefined : 'Il controllo del tragitto è spento', run: () => { app.setTrial({ outMax: Math.min(300, commute.outbound.maxMinutes + 15), inMax: Math.min(300, commute.inbound.maxMinutes + 15) }); ui.setTrialOpen(true); } },
    { id: 'prova-ral', label: 'RAL −5.000', long: 'Prova: RAL minima più bassa di 5.000', icon: 'down', off: app.settings.compensation.targetMin ? undefined : 'Non hai una RAL minima', run: () => { app.setTrial({ targetMin: Math.max(0, (app.settings.compensation.targetMin ?? 0) - 5000) }); ui.setTrialOpen(true); } },
    { id: 'prova-remoto', label: 'Solo da remoto', long: 'Prova: solo lavoro da remoto', icon: 'pin', run: () => { app.setTrial({ officeDays: 0 }); ui.setTrialOpen(true); } },
    { id: 'prova-applica', label: 'Applica ai criteri', long: 'Applica la prova ai criteri', icon: 'apply', off: trialOff, run: () => { void app.applyTrialToCriteria(); } },
    { id: 'prova-annulla', label: 'Annulla prova', long: 'Annulla la prova dei criteri', icon: 'cross', off: trialOff, run: () => app.clearTrial() },

    ...siteCommands(app),
    ...PAGES.map((p): Command => ({ id: `vai-${p.path}`, label: p.label, long: `Vai a ${p.label}`, icon: p.icon, keys: `g ${p.key}`, run: () => { ui.open(null); go(p.path); } })),
  ];

  const at = view.widgets.findIndex((w) => w.id === ui.widgetId);
  const w = ui.page === 'oggi' ? view.widgets[at] : undefined;
  if (w) {
    const name = widgetTitle(w);
    const full = cannotAdd(prefs, w.type) ?? undefined;
    const move = (to: number) => {
      change((p) => moveWidget(p, w.id, to));
      ui.announce(`${name}: ora in posizione ${to + 1} di ${view.widgets.length}`);
    };
    all.push(
      { id: 'riquadro-impostazioni', label: 'Impostazioni', long: `Impostazioni del riquadro ${name}`, icon: 'sliders', tags: 'titolo filtri righe', run: () => ui.open('widget') },
      ...SPANS.map((span): Command => ({ id: `riquadro-larghezza-${span}`, label: SPAN_LABEL[span], long: `Larghezza del riquadro: ${SPAN_LABEL[span].toLowerCase()}`, icon: 'wide', check: 'radio', live: true, pressed: w.span === span, run: () => change((p) => patchWidget(p, w.id, { span })) })),
      ...(Object.keys(HEIGHTS) as Height[]).map((height): Command => ({ id: `riquadro-altezza-${height}`, label: HEIGHTS[height], long: `Altezza del riquadro: ${HEIGHTS[height].toLowerCase()}`, icon: 'height', check: 'radio', live: true, pressed: w.height === height, run: () => change((p) => patchWidget(p, w.id, { height })) })),
      { id: 'riquadro-su', label: 'Sposta su', long: `Sposta su il riquadro ${name}`, icon: 'up', live: true, off: at === 0 ? 'È già il primo' : undefined, run: () => move(at - 1) },
      { id: 'riquadro-giu', label: 'Sposta giù', long: `Sposta giù il riquadro ${name}`, icon: 'down', live: true, off: at === view.widgets.length - 1 ? 'È già l’ultimo' : undefined, run: () => move(at + 1) },
      { id: 'riquadro-duplica', label: 'Duplica', long: `Duplica il riquadro ${name}`, icon: 'copy', off: full, run: () => { const copy = newId(); change((p) => duplicateWidget(p, w.id, copy), `${name}: duplicato.`); ui.selectWidget(copy); } },
      { id: 'riquadro-togli', label: 'Togli', long: `Togli il riquadro ${name}`, icon: 'trash', danger: true, run: () => { ui.selectWidget(null); change((p) => removeWidget(p, w.id), `${name}: tolto.`); } },
    );
  }

  if (o) {
    all.push(
      { id: 'annuncio-scheda', label: 'Scheda completa', icon: 'report', run: () => { ui.open(null); go(`annuncio/${o.id}`); } },
      { id: 'annuncio-apri', label: 'Annuncio originale', long: "Apri l'annuncio originale", icon: 'open', off: url ? undefined : 'Nessun link disponibile', run: () => { window.open(url!, '_blank', 'noopener,noreferrer'); ui.open(null); } },
      { id: 'annuncio-salva', label: 'Salva', long: "Salva l'annuncio", icon: 'bookmark', off: o.applicationStatus ? "C'è già uno stato: cambialo dalla scheda" : undefined, run: () => { ui.open(null); void app.setStatusFor(o, 'saved'); } },
      { id: 'annuncio-inviata', label: 'Segna inviata', long: 'Segna la candidatura come inviata', icon: 'send', off: o.assessment.gates.some((g) => g.id === 'applied' && g.state === 'fail') ? 'Risulta già inviata' : undefined, run: () => { ui.open(null); void app.setStatusFor(o, 'applied'); } },
      { id: 'annuncio-riverifica', label: 'Ricontrolla', long: 'Ricontrolla se è ancora aperto', icon: 'refresh', off: demo ? 'Nella demo non ci sono pagine da ricontrollare' : isAggregator(o.listing.provider) ? 'È una pista: cerca la pagina del datore e aggiungila' : busy, run: () => { ui.open(null); void app.act('riverifica', { id: o.id }, 'Verifica fatta.'); } },
      {
        id: 'annuncio-tragitto', label: 'Calcola tragitto', long: 'Calcola il tragitto', icon: 'train',
        off: demo ? 'Nella demo i tragitti sono inventati' : remote ? 'Lavoro da remoto: non serve' : !commute.enabled || commute.originLat == null ? 'Imposta prima la partenza nei criteri' : busy,
        run: () => { ui.open(null); void app.checkCommute(o.id); },
      },
      { id: 'annuncio-elimina', label: 'Elimina', long: "Elimina l'annuncio", icon: 'trash', danger: true, run: () => ui.open('delete') },
    );
  }
  return new Map(all.map((c) => [c.id, c]));
}

// ---------- la forma del nastro ----------

export interface Section { label?: string; ids: string[]; swatches?: boolean }
export interface MenuDef {
  kind: 'menu';
  id: string;
  label: string;
  icon: IconName;
  /** La scelta in uso, scritta sul pulsante. */
  value?: string;
  swatch?: string;
  sections: Section[];
  /** Il menu dei colori ha anche il cursore della tinta. */
  hue?: boolean;
  named: boolean;
}
export type RibbonItem = { kind: 'cmd'; id: string; named: boolean } | MenuDef;
export interface Group { label: string; items: RibbonItem[] }
export type TabId = 'file' | 'home' | 'inserisci' | 'disposizione' | 'aspetto' | 'prova' | 'riquadro' | 'annuncio';
export interface Tab { id: TabId; label: string; contextual?: boolean; groups: Group[] }

/** I comandi di un elemento del nastro, anche quelli dentro un menu. */
export const itemIds = (i: RibbonItem): string[] => (i.kind === 'cmd' ? [i.id] : i.sections.flatMap((s) => s.ids));

export function ribbonTabs(commands: Map<string, Command>): Tab[] {
  const starting = (p: string) => [...commands.keys()].filter((k) => k.startsWith(p));
  const cmd = (id: string): RibbonItem => ({ kind: 'cmd', id, named: false });
  const main = (id: string): RibbonItem => ({ kind: 'cmd', id, named: true });
  const menu = (id: string, label: string, icon: IconName, sections: Section[], extra: { named?: boolean; current?: boolean; hue?: boolean } = {}): MenuDef => {
    const chosen = extra.current ? sections.flatMap((s) => s.ids).map((k) => commands.get(k)).find((c) => c?.pressed) : undefined;
    return { kind: 'menu', id, label, icon, sections, value: chosen?.label, swatch: chosen?.swatch, hue: extra.hue, named: extra.named ?? true };
  };

  const viewIds = [...commands.values()].filter((c) => c.id.startsWith('vista-') && c.check === 'radio').map((c) => c.id);
  const views = menu('viste', 'Vista', 'board', [{ label: 'Le tue viste', ids: viewIds }], { current: true });
  const accents = starting('accento-');

  const tabs: Tab[] = [
    { id: 'file', label: 'File', groups: [
      { label: 'Disposizione', items: [main('esporta-disposizione'), main('importa-disposizione')] },
      { label: 'I tuoi dati', items: [menu('dati', 'Esporta dati', 'download', [{ ids: ['esporta-criteri', 'esporta-tutto'] }])] },
      { label: 'Aiuto', items: [main('aiuto'), main('comandi'), cmd('tasti-singoli'), cmd('barra')] },
      { label: 'Questa app', items: ['installa', 'sito', 'esci'].filter((id) => commands.has(id)).map(main) },
    ] },
    { id: 'home', label: 'Home', groups: [
      { label: 'Ricerca', items: [main('cerca'), main('aggiungi')] },
      { label: 'Report', items: [main('report')] },
      { label: 'Criteri', items: [main('prova')] },
      { label: 'Pagina Oggi', items: [views, main('personalizza'), cmd('galleria')] },
      { label: 'Schermo', items: [main('schermo-intero')] },
    ] },
    { id: 'inserisci', label: 'Inserisci', groups: [
      { label: 'Riquadri', items: [main('galleria'), menu('nuovo-riquadro', 'Aggiungi riquadro', 'plus', [{ label: 'Riquadri', ids: starting('aggiungi-riquadro-') }])] },
      { label: 'Annunci', items: [main('aggiungi')] },
      { label: 'Viste', items: [main('vista-nuova')] },
    ] },
    { id: 'disposizione', label: 'Disposizione', groups: [
      { label: 'Vista', items: [views, main('vista-nuova'), cmd('vista-duplica'), cmd('vista-rinomina'), cmd('vista-prima'), cmd('vista-dopo'), cmd('vista-elimina')] },
      { label: 'Riquadri', items: [menu('pronte', 'Disposizioni pronte', 'layout', [{ label: 'Sostituisce i riquadri di questa vista', ids: starting('disposizione-') }]), main('personalizza')] },
    ] },
    { id: 'aspetto', label: 'Aspetto', groups: [
      { label: 'Colori', items: [
        menu('tema', 'Tema', 'auto', [{ ids: starting('tema-') }], { current: true }),
        menu('colore', 'Colore', 'palette', [{ label: 'Colore', ids: accents, swatches: true }, { label: 'Tinte per il mio colore', ids: starting('tinta-'), swatches: true }], { current: true, hue: true }),
        menu('sfondo', 'Sfondo', 'contrast', [{ ids: starting('sfondo-') }], { current: true }),
      ] },
      { label: 'Forma', items: [
        menu('densita', 'Densità', 'rows', [{ ids: starting('densita-') }], { current: true }),
        menu('testo', 'Testo', 'text', [{ label: 'Dimensione del testo', ids: starting('testo-') }], { current: true }),
        menu('angoli', 'Angoli', 'corners', [{ ids: starting('angoli-') }], { current: true }),
      ] },
      { label: 'Barre', items: [
        menu('nastro', 'Stile barra', 'ribbon', [{ label: 'Stile della barra', ids: starting('nastro-') }], { current: true }),
        menu('posto-comandi', 'Sposta comandi', 'ribbon', [{ label: BAR_LABEL.commands, ids: EDGES.map((e) => `barra-comandi-${e}`) }, { label: 'Comandi: misura', ids: ['barra-comandi-piu', 'barra-comandi-meno', 'barra-comandi-nascondi'] }]),
        menu('posto-sezioni', 'Sposta sezioni', 'layout', [{ label: BAR_LABEL.sections, ids: EDGES.map((e) => `barra-sezioni-${e}`) }, { label: 'Sezioni: misura', ids: ['barra-sezioni-piu', 'barra-sezioni-meno', 'barra-sezioni-nascondi'] }]),
        cmd('barre-ripristina'),
      ] },
      { label: 'Annunci', items: [menu('campi', 'Nelle schede', 'eye', [{ label: 'Cosa mostrare negli annunci', ids: starting('campo-') }])] },
    ] },
    { id: 'prova', label: 'Prova', groups: [
      { label: 'Criteri', items: [main('prova')] },
      { label: 'Prove rapide', items: [main('prova-tragitto'), main('prova-ral'), main('prova-remoto')] },
      { label: 'Esito della prova', items: [main('prova-applica'), main('prova-annulla')] },
    ] },
  ];

  if (commands.has('riquadro-impostazioni')) {
    tabs.push({ id: 'riquadro', label: 'Riquadro', contextual: true, groups: [
      { label: 'Contenuto', items: [main('riquadro-impostazioni')] },
      { label: 'Misure', items: [
        menu('larghezza', 'Larghezza', 'wide', [{ ids: starting('riquadro-larghezza-') }], { current: true }),
        menu('altezza', 'Altezza', 'height', [{ ids: starting('riquadro-altezza-') }], { current: true }),
      ] },
      { label: 'Ordine', items: [cmd('riquadro-su'), cmd('riquadro-giu'), main('riquadro-duplica'), main('riquadro-togli')] },
    ] });
  }
  if (commands.has('annuncio-scheda')) {
    tabs.push({ id: 'annuncio', label: 'Annuncio', contextual: true, groups: [
      { label: 'Apri', items: [main('annuncio-scheda'), main('annuncio-apri')] },
      { label: 'Candidatura', items: [main('annuncio-salva'), main('annuncio-inviata')] },
      { label: 'Controlli', items: [main('annuncio-riverifica'), main('annuncio-tragitto')] },
      { label: 'Elimina', items: [main('annuncio-elimina')] },
    ] });
  }
  return tabs;
}

/** I comandi che si possono fissare nella barra rapida, divisi come il nastro (Annulla e Ripeti ci sono sempre). */
export function quickChoices(commands: Map<string, Command>): { label: string; commands: Command[] }[] {
  const seen = new Set(['annulla', 'ripeti']);
  const fresh = (ids: string[]) => ids.filter((id) => !seen.has(id) && !!seen.add(id)).map((id) => commands.get(id)).filter((c): c is Command => !!c);
  return [
    ...ribbonTabs(commands).filter((t) => !t.contextual).map((t) => ({ label: t.label, commands: fresh(t.groups.flatMap((g) => g.items.flatMap(itemIds))) })),
    { label: 'Pagine', commands: fresh([...commands.keys()].filter((k) => k.startsWith('vai-'))) },
  ].filter((s) => s.commands.length);
}

/** La barra rapida di adesso: Annulla, Ripeti e i comandi fissati che ci sono. */
export const quickCommands = (commands: Map<string, Command>, quick: string[]): Command[] =>
  [...new Set(['annulla', 'ripeti', ...quick])].map((id) => commands.get(id)).filter((c): c is Command => !!c);
