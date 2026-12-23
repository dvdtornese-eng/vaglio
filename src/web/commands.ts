// Un solo elenco di comandi: lo usano la barra, il foglio sul telefono, la ricerca comandi e le scorciatoie.
import { isAggregator } from '../domain/aggregators.ts';
import { ACCENTS, CARD_FIELDS, WIDGETS, type Prefs } from '../domain/prefs.ts';
import type { IconName } from './icons.tsx';
import { useApp } from './store.tsx';
import { go, useUi } from './ui-state.tsx';
import { PRESETS, preset, type PresetId } from './dashboard.ts';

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
  danger?: boolean;
  keys?: string;
  swatch?: string;
}

export const PAGES: { path: string; label: string; icon: IconName; key: string }[] = [
  { path: 'oggi', label: 'Oggi', icon: 'sieve', key: 'o' },
  { path: 'annunci', label: 'Annunci', icon: 'list', key: 'a' },
  { path: 'candidature', label: 'Candidature', icon: 'board', key: 'c' },
  { path: 'report', label: 'Report', icon: 'report', key: 'r' },
  { path: 'criteri', label: 'Criteri', icon: 'sliders', key: 'i' },
  { path: 'fonti', label: 'Fonti', icon: 'sources', key: 'f' },
];

const THEMES = [['auto', 'Automatico', 'auto'], ['light', 'Chiaro', 'sun'], ['dark', 'Scuro', 'moon']] as const;
export const SWATCH: Record<Prefs['accent'], string> = { petrolio: '#0e5e66', indaco: '#3240a8', prugna: '#7a2a63', bosco: '#2f6135', mattone: '#9a3b1f' };

export function useCommands(): Map<string, Command> {
  const app = useApp();
  const ui = useUi();
  const { prefs } = app;
  const demo = app.backend.demo;
  const busy = app.busy ? 'Aspetta che finisca il lavoro in corso' : undefined;
  const save = (patch: Partial<Prefs>, undo?: string) => app.savePrefs({ ...prefs, ...patch }, undo);
  const o = app.opportunities.find((x) => x.id === ui.selectedId) ?? null;
  const commute = app.settings.commute;
  const remote = !!o && (o.overrides.officeDays ?? o.extraction.officeDays.value) === 0;
  const url = o && /^https?:\/\//i.test(o.listing.url) ? o.listing.url : null;
  const trialOff = app.trying ? undefined : 'Non stai provando niente';

  const all: Command[] = [
    { id: 'cerca', label: 'Cerca adesso', icon: 'refresh', keys: 's', off: demo ? 'Nella demo la ricerca è disattivata' : busy, run: () => { void app.runSearch(); } },
    { id: 'aggiungi', label: 'Aggiungi annuncio', icon: 'plus', keys: 'n', run: () => ui.open('add') },
    { id: 'report', label: 'Prepara report', icon: 'report', off: busy, run: () => { void app.prepareReport(); } },
    { id: 'esporta-criteri', label: 'Solo i criteri', long: 'Esporta solo i criteri', icon: 'download', run: () => { void app.exportData('criteri'); } },
    { id: 'esporta-tutto', label: 'Tutti i dati', long: 'Esporta tutto', icon: 'download', run: () => { void app.exportData('tutto'); } },
    { id: 'comandi', label: 'Cerca comandi', icon: 'search', keys: 'Ctrl K', run: () => ui.open('palette') },
    { id: 'aiuto', label: 'Scorciatoie', long: 'Scorciatoie da tastiera', icon: 'keyboard', keys: '?', run: () => ui.open('help') },

    { id: 'densita-comoda', label: 'Comoda', long: 'Spaziatura comoda', icon: 'rowsWide', pressed: prefs.density === 'comfortable', run: () => save({ density: 'comfortable' }) },
    { id: 'densita-compatta', label: 'Compatta', long: 'Spaziatura compatta', icon: 'rows', pressed: prefs.density === 'compact', run: () => save({ density: 'compact' }) },
    ...THEMES.map(([k, label, icon]): Command => ({ id: `tema-${k}`, label, long: `Tema ${label.toLowerCase()}`, icon, pressed: prefs.theme === k, run: () => save({ theme: k }) })),
    ...(Object.keys(ACCENTS) as Prefs['accent'][]).map((k): Command => ({ id: `accento-${k}`, label: ACCENTS[k], long: `Colore ${ACCENTS[k].toLowerCase()}`, icon: 'check', swatch: SWATCH[k], pressed: prefs.accent === k, run: () => save({ accent: k }) })),
    ...(Object.keys(CARD_FIELDS) as (keyof typeof CARD_FIELDS)[]).map((f): Command => {
      const on = prefs.cardFields.includes(f);
      return { id: `campo-${f}`, label: CARD_FIELDS[f], long: `Mostra negli annunci: ${CARD_FIELDS[f].toLowerCase()}`, icon: on ? 'eye' : 'hide', pressed: on, run: () => save({ cardFields: on ? prefs.cardFields.filter((x) => x !== f) : [...prefs.cardFields, f] }) };
    }),

    { id: 'personalizza', label: ui.editing ? 'Fine' : 'Personalizza', long: ui.editing ? 'Finisci di personalizzare la pagina Oggi' : 'Personalizza la pagina Oggi', icon: 'layout', pressed: ui.editing, run: () => { ui.setEditing(!ui.editing); if (ui.page !== 'oggi') go('oggi'); } },
    ...prefs.widgets.map((w): Command => ({
      id: `riquadro-${w.id}`, label: WIDGETS[w.id], long: `${w.visible ? 'Nascondi' : 'Mostra'} il riquadro ${WIDGETS[w.id].toLowerCase()}`, icon: w.visible ? 'eye' : 'hide', pressed: w.visible,
      run: () => save({ widgets: prefs.widgets.map((x) => (x.id === w.id ? { ...x, visible: !w.visible } : x)) }, `${WIDGETS[w.id]}: ${w.visible ? 'nascosto' : 'aggiunto'}.`),
    })),
    ...(Object.keys(PRESETS) as PresetId[]).map((p): Command => ({
      id: `disposizione-${p}`, label: PRESETS[p], long: `Disposizione ${PRESETS[p].toLowerCase()}`, icon: 'layout',
      run: () => { save({ widgets: preset(p, prefs.widgets) }, `Disposizione «${PRESETS[p]}» applicata.`); if (ui.page !== 'oggi') go('oggi'); },
    })),

    { id: 'prova', label: 'Prova i criteri', icon: 'flask', keys: 'p', pressed: ui.trialOpen, run: () => ui.setTrialOpen(!ui.trialOpen) },
    { id: 'prova-tragitto', label: 'Tragitto +15 min', long: 'Prova: 15 minuti in più di tragitto', icon: 'train', off: commute.enabled ? undefined : 'Il controllo del tragitto è spento', run: () => { app.setTrial({ outMax: Math.min(300, commute.outbound.maxMinutes + 15), inMax: Math.min(300, commute.inbound.maxMinutes + 15) }); ui.setTrialOpen(true); } },
    { id: 'prova-ral', label: 'RAL −5.000', long: 'Prova: RAL minima più bassa di 5.000', icon: 'down', off: app.settings.compensation.targetMin ? undefined : 'Non hai una RAL minima', run: () => { app.setTrial({ targetMin: Math.max(0, (app.settings.compensation.targetMin ?? 0) - 5000) }); ui.setTrialOpen(true); } },
    { id: 'prova-remoto', label: 'Solo da remoto', long: 'Prova: solo lavoro da remoto', icon: 'pin', run: () => { app.setTrial({ officeDays: 0 }); ui.setTrialOpen(true); } },
    { id: 'prova-applica', label: 'Applica ai criteri', long: 'Applica la prova ai criteri', icon: 'apply', off: trialOff, run: () => { void app.applyTrialToCriteria(); } },
    { id: 'prova-annulla', label: 'Annulla', long: 'Annulla la prova', icon: 'undo', off: trialOff, run: () => app.clearTrial() },

    ...PAGES.map((p): Command => ({ id: `vai-${p.path}`, label: p.label, long: `Vai a ${p.label}`, icon: p.icon, keys: `g ${p.key}`, run: () => { ui.open(null); go(p.path); } })),
  ];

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

export interface Group { label: string; layout: 'big' | 'stack' | 'swatches'; ids: string[] }
export type TabId = 'home' | 'vista' | 'dashboard' | 'prova' | 'annuncio';

export function ribbonTabs(commands: Map<string, Command>): { id: TabId; label: string; groups: Group[] }[] {
  const starting = (p: string) => [...commands.keys()].filter((k) => k.startsWith(p));
  return [
    { id: 'home', label: 'Home', groups: [
      { label: 'Ricerca', layout: 'big', ids: ['cerca', 'aggiungi'] },
      { label: 'Report', layout: 'big', ids: ['report'] },
      { label: 'Criteri', layout: 'big', ids: ['prova'] },
      { label: 'Pagina Oggi', layout: 'big', ids: ['personalizza'] },
      { label: 'Esporta', layout: 'stack', ids: ['esporta-criteri', 'esporta-tutto'] },
      { label: 'Aiuto', layout: 'stack', ids: ['comandi', 'aiuto'] },
    ] },
    { id: 'vista', label: 'Vista', groups: [
      { label: 'Densità', layout: 'stack', ids: ['densita-comoda', 'densita-compatta'] },
      { label: 'Tema', layout: 'stack', ids: ['tema-auto', 'tema-light', 'tema-dark'] },
      { label: 'Colore', layout: 'swatches', ids: starting('accento-') },
      { label: 'Cosa mostrare negli annunci', layout: 'stack', ids: starting('campo-') },
    ] },
    { id: 'dashboard', label: 'Dashboard', groups: [
      { label: 'Disposizione', layout: 'big', ids: ['personalizza'] },
      { label: 'Riquadri', layout: 'stack', ids: starting('riquadro-') },
      { label: 'Disposizioni pronte', layout: 'stack', ids: starting('disposizione-') },
    ] },
    { id: 'prova', label: 'Prova', groups: [
      { label: 'Criteri', layout: 'big', ids: ['prova'] },
      { label: 'Prove rapide', layout: 'stack', ids: ['prova-tragitto', 'prova-ral', 'prova-remoto'] },
      { label: 'Esito della prova', layout: 'big', ids: ['prova-applica', 'prova-annulla'] },
    ] },
    ...(commands.has('annuncio-scheda') ? [{ id: 'annuncio' as const, label: 'Annuncio', groups: [
      { label: 'Apri', layout: 'big' as const, ids: ['annuncio-scheda', 'annuncio-apri'] },
      { label: 'Candidatura', layout: 'big' as const, ids: ['annuncio-salva', 'annuncio-inviata'] },
      { label: 'Controlli', layout: 'big' as const, ids: ['annuncio-riverifica', 'annuncio-tragitto'] },
      { label: 'Elimina', layout: 'big' as const, ids: ['annuncio-elimina'] },
    ] }] : []),
  ];
}
