// La pagina Oggi: viste salvate, ognuna con i suoi riquadri. Si trascinano vedendo subito il risultato,
// si ridimensionano dall'angolo e ogni comando ha un equivalente da tastiera e nel nastro.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { HEIGHTS, SPANS, SPAN_LABEL, type Height, type Prefs, type Span, type Widget } from '../../domain/prefs.ts';
import { useCommands, type Command } from '../commands.ts';
import { activeView, addView, moveWidget, openView, patchWidget, removeView, removeWidget, renameView, widgetTitle, PRESETS, type PresetId } from '../dashboard.ts';
import { usePointerDrag } from '../drag.tsx';
import { Icon } from '../icons.tsx';
import { MenuItem, menuKeys, placePopover } from '../Menu.tsx';
import { isLive } from '../sieve.ts';
import { useApp } from '../store.tsx';
import { when } from '../ui.tsx';
import { useUi } from '../ui-state.tsx';
import { WidgetBody } from '../widgets/index.tsx';

const RUN_LABEL = {
  running: 'in corso',
  completed: 'completata',
  partial: 'completata in parte: qualcosa non ha risposto',
  failed: 'non riuscita: non significa che non ci siano annunci',
  cancelled: 'interrotta prima della fine',
} as const;

/** Altezze in pixel usate mentre si tira l'angolo; le stesse sono in dashboard.css. */
const HEIGHT_PX: Record<Exclude<Height, 'auto'>, number> = { basso: 260, medio: 420, alto: 620 };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Oggi() {
  const app = useApp();
  const ui = useUi();
  const commands = useCommands();
  const { prefs, server, settings } = app;
  const run = server.run;
  const editing = ui.editing;
  const view = activeView(prefs);

  const live = app.opportunities.filter(isLive);
  const confirmed = live.filter((o) => o.assessment.group === 'confirmed').length;
  const clarify = live.filter((o) => o.assessment.group === 'clarify').length;
  const total = app.opportunities.length;
  const target = settings.search.dailyTarget;
  const headline = total === 0 ? (run ? 'Nessun annuncio raccolto' : 'Non hai ancora cercato')
    : confirmed === 0 ? `Nessuna confermata, ${clarify === 0 ? 'niente da chiarire' : `${clarify} da chiarire`}`
      : `${confirmed} ${confirmed === 1 ? 'confermata' : 'confermate'}, ${clarify === 0 ? 'niente da chiarire' : `${clarify} da chiarire`}`;
  const cerca = commands.get('cerca')!;

  // Esc lascia il riquadro scelto (se non c'è un menu o una finestra che se lo prende)
  useEffect(() => {
    if (!ui.widgetId) return;
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !ui.dialog && !document.querySelector(':popover-open')) ui.selectWidget(null);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [ui.widgetId, ui.dialog]);

  return (
    <>
      <header className="hero-head">
        <div>
          <h1><span className="sr-only">Oggi: </span>{headline}</h1>
          <p className="sub">
            {run ? `Ultima ricerca ${when(run.finishedAt ?? run.startedAt, settings.schedule.timezone)}, ${RUN_LABEL[run.status]}.` : 'Non hai ancora fatto nessuna ricerca.'}
            {app.backend.demo && ' Nella demo la ricerca è disattivata.'}
          </p>
        </div>
        {total > 0 && (
          <div className="goal">
            <p><strong>{confirmed}</strong> di {target} confermate oggi</p>
            <div className="goal-track" aria-hidden="true"><span style={{ width: `${Math.min(100, (confirmed / target) * 100)}%` }} /></div>
            <p className="hint">{confirmed >= target ? 'Obiettivo raggiunto.' : `Ne ${target - confirmed === 1 ? 'manca 1' : `mancano ${target - confirmed}`}.`}</p>
          </div>
        )}
        <div className="row head-actions">
          <button type="button" className="primary" disabled={!!cerca.off} onClick={cerca.run}><Icon name="refresh" size={18} />Cerca adesso</button>
          <button type="button" onClick={() => ui.open('add')}><Icon name="plus" size={18} />Aggiungi</button>
        </div>
      </header>

      {server.settingsVersion === 0 && (
        <section className="start" aria-labelledby="guida">
          <h2 id="guida">Per cominciare</h2>
          <ol>
            <li><a href="#/criteri">Scrivi i tuoi criteri</a>: ruoli, retribuzione, giorni in ufficio, tragitto.</li>
            <li><a href="#/fonti">Aggiungi almeno una fonte</a>: le bacheche delle aziende che ti interessano.</li>
            <li>Premi «Cerca adesso».</li>
          </ol>
        </section>
      )}

      <ViewBar />
      {editing && <EditBar />}
      <Grid key={view.id} widgets={view.widgets} />
    </>
  );
}

/** Le viste salvate: un tocco per cambiare, doppio tocco per rinominare. */
function ViewBar() {
  const app = useApp();
  const ui = useUi();
  const { prefs } = app;
  const view = activeView(prefs);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => { bar.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [view.id, prefs.views.length]);

  const open = (id: string) => { ui.selectWidget(null); app.savePrefs(openView(app.currentPrefs(), id)); };
  const keys = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!by || (e.target as HTMLElement).tagName === 'INPUT') return;
    const i = prefs.views.findIndex((v) => v.id === view.id);
    const next = prefs.views[(i + by + prefs.views.length) % prefs.views.length]!;
    e.preventDefault();
    open(next.id);
    requestAnimationFrame(() => bar.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus());
  };
  const rename = (id: string, name: string) => {
    app.savePrefs(renameView(app.currentPrefs(), id, name));
    ui.setRenaming(null);
  };
  const add = () => {
    ui.selectWidget(null);
    const next = addView(app.currentPrefs());
    app.savePrefs(next, 'Vista nuova creata.');
    ui.setRenaming(next.activeView);
  };

  return (
    <div className="viewbar">
      <div className="views" role="group" aria-label="Le tue viste" ref={bar} onKeyDown={keys}>
        {prefs.views.map((v) => (ui.renaming === v.id ? (
          <RenameView key={v.id} name={v.name} onDone={(name) => rename(v.id, name)} />
        ) : (
          <button
            key={v.id} type="button" className="view-tab" aria-pressed={v.id === view.id} tabIndex={v.id === view.id ? 0 : -1}
            onClick={() => open(v.id)} onDoubleClick={() => ui.setRenaming(v.id)}
          >{v.name}</button>
        )))}
      </div>
      <div className="view-actions">
        <button type="button" className="icon-button" aria-label="Nuova vista" title="Nuova vista" onClick={add}><Icon name="plus" /></button>
        {ui.editing && <button type="button" className="icon-button" aria-label={`Rinomina la vista ${view.name}`} title="Rinomina la vista" onClick={() => ui.setRenaming(view.id)}><Icon name="pencil" /></button>}
        {ui.editing && prefs.views.length > 1 && (
          <button type="button" className="icon-button" aria-label={`Elimina la vista ${view.name}`} title="Elimina la vista" onClick={() => app.savePrefs(removeView(app.currentPrefs(), view.id), `Vista «${view.name}» eliminata.`)}><Icon name="trash" /></button>
        )}
        <button type="button" className="view-edit" aria-pressed={ui.editing} onClick={() => { ui.setEditing(!ui.editing); ui.selectWidget(null); }}>
          <Icon name={ui.editing ? 'check' : 'layout'} size={18} /><span>{ui.editing ? 'Fine' : 'Personalizza'}</span>
        </button>
      </div>
    </div>
  );
}

function RenameView({ name, onDone }: { name: string; onDone(name: string): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (value: string) => { if (done.current) return; done.current = true; onDone(value); };
  // il menu che ha chiesto il nome si sta ancora chiudendo: il campo prende il fuoco subito dopo
  useEffect(() => { const t = setTimeout(() => ref.current?.select(), 30); return () => clearTimeout(t); }, []);
  const submit = (e: FormEvent) => { e.preventDefault(); finish(ref.current!.value); };
  return (
    <form className="view-rename" onSubmit={submit}>
      <input
        ref={ref} aria-label="Nome della vista" defaultValue={name} maxLength={30} required
        onBlur={(e) => finish(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(name); } }}
      />
    </form>
  );
}

function EditBar() {
  const app = useApp();
  const ui = useUi();
  const commands = useCommands();
  return (
    <div className="editbar" role="group" aria-label="Personalizza la pagina">
      <p><strong>Stai personalizzando.</strong> <span>Trascina un riquadro dalla sua testata, tira l’angolo per le misure, tocca un riquadro per le sue opzioni.</span></p>
      <div className="row">
        <button type="button" className="small" onClick={() => ui.open('gallery')}><Icon name="plus" size={16} />Aggiungi riquadro</button>
        <label className="inline">
          <span className="sr-only">Disposizione pronta</span>
          <select value="" onChange={(e) => commands.get(`disposizione-${e.target.value as PresetId}`)?.run()}>
            <option value="" disabled>Disposizioni pronte</option>
            {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button type="button" className="small" disabled={!app.canUndo} onClick={app.undoPrefs}><Icon name="undo" size={16} />Annulla</button>
        <button type="button" className="small" disabled={!app.canRedo} onClick={app.redoPrefs}><Icon name="redo" size={16} />Ripeti</button>
        <button type="button" className="small solid" onClick={() => { ui.setEditing(false); ui.selectWidget(null); }}>Fine</button>
      </div>
    </div>
  );
}

/** I riquadri scivolano al posto nuovo invece di saltare. */
function useGlide(dash: React.RefObject<HTMLDivElement | null>) {
  const before = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const now = new Map<string, { x: number; y: number }>();
    for (const el of dash.current?.querySelectorAll<HTMLElement>(':scope > [data-widget]') ?? []) {
      const id = el.dataset.widget!;
      const at = { x: el.offsetLeft, y: el.offsetTop };
      const was = before.current.get(id);
      now.set(id, at);
      if (was && (was.x !== at.x || was.y !== at.y) && !calm()) {
        el.animate([{ transform: `translate(${was.x - at.x}px, ${was.y - at.y}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
      }
    }
    before.current = now;
  });
}

interface Resize { id: string; span: Span; height: Height }

function Grid({ widgets }: { widgets: Widget[] }) {
  const app = useApp();
  const ui = useUi();
  const dash = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Prefs | null>(null);
  const previewRef = useRef<Prefs | null>(null);
  const lastTarget = useRef<string | null>(null);
  const [resize, setResize] = useState<Resize | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const menuFor = useRef<{ x: number; y: number } | null>(null);
  const [menu, setMenu] = useState(0);
  const shown = preview ? activeView(preview).widgets : widgets;
  useGlide(dash);

  // un riquadro appena aggiunto si mostra: la pagina ci arriva e lo segnala
  const known = useRef(new Set(widgets.map((w) => w.id)));
  useEffect(() => {
    const added = widgets.filter((w) => !known.current.has(w.id));
    known.current = new Set(widgets.map((w) => w.id));
    if (added.length !== 1) return;
    const id = added[0]!.id;
    setFresh(id);
    dash.current?.querySelector(`[data-widget="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
    const t = setTimeout(() => setFresh(null), 1600);
    return () => clearTimeout(t);
  }, [widgets]);

  const setLive = (p: Prefs | null) => { previewRef.current = p; setPreview(p); };
  const drag = usePointerDrag('data-widget', () => {}, {
    onOver(id, over) {
      if (!over || over === id || over === lastTarget.current) return;
      lastTarget.current = over;
      const base = previewRef.current ?? app.currentPrefs();
      setLive(moveWidget(base, id, activeView(base).widgets.findIndex((w) => w.id === over)));
    },
    onEnd(id, committed) {
      const next = previewRef.current;
      lastTarget.current = null;
      setLive(null);
      if (!committed || !next) return;
      app.savePrefs(next, 'Riquadro spostato.');
      const list = activeView(next).widgets;
      const at = list.findIndex((w) => w.id === id);
      ui.announce(`${widgetTitle(list[at]!)}: ora in posizione ${at + 1} di ${list.length}`);
    },
  });

  /** Tira l'angolo: la larghezza scatta sulle colonne, l'altezza sulle tre misure o «quanto serve». */
  const startResize = (e: ReactPointerEvent<HTMLButtonElement>, w: Widget) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const section = e.currentTarget.closest<HTMLElement>('[data-widget]')!;
    const box = section.getBoundingClientRect();
    const body = section.querySelector<HTMLElement>('.w-scroll')!.getBoundingClientRect();
    const full = dash.current!.clientWidth;
    const from = { x: e.clientX, y: e.clientY };
    let next: Resize = { id: w.id, span: w.span, height: w.height };
    const move = (ev: PointerEvent) => {
      const wanted = ((box.width + ev.clientX - from.x) / full) * 6;
      const span = SPANS.reduce<Span>((best, s) => (Math.abs(s - wanted) < Math.abs(best - wanted) ? s : best), 2);
      const dy = ev.clientY - from.y;
      let height: Height = w.height;
      if (Math.abs(dy) > 40) {
        const px = body.height + dy;
        height = px > HEIGHT_PX.alto + 140 ? 'auto' : (Object.keys(HEIGHT_PX) as (keyof typeof HEIGHT_PX)[]).reduce((best, h) => (Math.abs(HEIGHT_PX[h] - px) < Math.abs(HEIGHT_PX[best] - px) ? h : best), 'basso');
      }
      next = { id: w.id, span, height };
      setResize(next);
    };
    const end = (commit: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      setResize(null);
      if (commit && (next.span !== w.span || next.height !== w.height)) {
        app.savePrefs(patchWidget(app.currentPrefs(), w.id, { span: next.span, height: next.height }), `${widgetTitle(w)}: ${SPAN_LABEL[next.span].toLowerCase()}, ${HEIGHTS[next.height].toLowerCase()}.`);
      }
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: globalThis.KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
    setResize(next);
  };

  const resizeKeys = (e: KeyboardEvent, w: Widget) => {
    const heights = Object.keys(HEIGHTS) as Height[];
    const span = e.key === 'ArrowRight' ? SPANS[SPANS.indexOf(w.span) + 1] : e.key === 'ArrowLeft' ? SPANS[SPANS.indexOf(w.span) - 1] : undefined;
    const height = e.key === 'ArrowDown' ? heights[heights.indexOf(w.height) + 1] : e.key === 'ArrowUp' ? heights[heights.indexOf(w.height) - 1] : undefined;
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    if (!span && !height) return;
    app.savePrefs(patchWidget(app.currentPrefs(), w.id, span ? { span } : { height: height! }), undefined, `misure-${w.id}`);
    ui.announce(span ? SPAN_LABEL[span] : `Altezza: ${HEIGHTS[height!].toLowerCase()}`);
  };

  const openMenu = (id: string, x: number, y: number) => {
    menuFor.current = { x, y };
    ui.selectWidget(id);
    setMenu((n) => n + 1);
  };
  const onContext = (e: MouseEvent, w: Widget) => {
    // dentro il contenuto resta il menu del browser: copiare, aprire in un'altra scheda
    if (!ui.editing && !(e.target as HTMLElement).closest('.widget-head')) return;
    e.preventDefault();
    openMenu(w.id, e.clientX, e.clientY);
  };

  const step = (id: string, by: -1 | 1) => {
    const at = widgets.findIndex((w) => w.id === id);
    if (at + by < 0 || at + by >= widgets.length) return;
    app.savePrefs(moveWidget(app.currentPrefs(), id, at + by));
    ui.announce(`${widgetTitle(widgets[at]!)}: ora in posizione ${at + by + 1} di ${widgets.length}`);
    requestAnimationFrame(() => {
      const root = dash.current?.querySelector(`[data-widget="${CSS.escape(id)}"]`);
      const wanted = root?.querySelector<HTMLButtonElement>(by < 0 ? '[data-step="su"]' : '[data-step="giu"]');
      (wanted && !wanted.disabled ? wanted : root?.querySelector<HTMLButtonElement>('[data-step]:not(:disabled)'))?.focus();
    });
  };

  if (!shown.length) {
    return (
      <div className="empty view-empty">
        <p className="empty-title">Questa vista è vuota</p>
        <p>Scegli i riquadri uno per uno oppure parti da una disposizione pronta.</p>
        <div className="row">
          <button type="button" className="primary" onClick={() => ui.open('gallery')}><Icon name="plus" size={18} />Apri la galleria</button>
          <EmptyPresets />
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={`dash${drag.dragging ? ' is-moving' : ''}`} ref={dash}>
        {shown.map((w, index) => {
          const size = resize?.id === w.id ? resize : w;
          const selected = ui.widgetId === w.id;
          const title = widgetTitle(w);
          const quiet = w.type === 'riepilogo' && !ui.editing && !w.title;
          return (
            <section
              key={w.id} data-widget={w.id} data-span={size.span} data-h={size.height} aria-labelledby={`w-${w.id}-titolo`}
              className={['widget', `widget-${w.type}`, ui.editing && 'editing', selected && 'is-selected', drag.dragging === w.id && 'dragging', resize?.id === w.id && 'resizing', fresh === w.id && 'is-fresh'].filter(Boolean).join(' ')}
              onContextMenu={(e) => onContext(e, w)}
              onClick={(e) => { if (ui.editing && !(e.target as HTMLElement).closest('button, a, input, select, textarea, label')) ui.selectWidget(w.id); }}
            >
              <div
                className={`widget-head${quiet ? ' is-quiet' : ''}`}
                onPointerDown={(e) => { if (ui.editing && e.pointerType === 'mouse' && !(e.target as HTMLElement).closest('button')) drag.start(e, w.id, title); }}
              >
                {ui.editing && (
                  <button type="button" className="icon-button handle" tabIndex={-1} aria-hidden="true" title="Trascina" onPointerDown={(e) => drag.start(e, w.id, title)}><Icon name="grip" size={18} /></button>
                )}
                <h2 id={`w-${w.id}-titolo`}>{title}</h2>
                <div className="widget-tools">
                  {ui.editing && (
                    <>
                      <button type="button" className="icon-button" data-step="su" disabled={index === 0} onClick={() => step(w.id, -1)} aria-label={`Sposta su ${title}`} title="Sposta su"><Icon name="up" size={16} /></button>
                      <button type="button" className="icon-button" data-step="giu" disabled={index === shown.length - 1} onClick={() => step(w.id, 1)} aria-label={`Sposta giù ${title}`} title="Sposta giù"><Icon name="down" size={16} /></button>
                      <button type="button" className="icon-button" onClick={() => { ui.selectWidget(null); app.savePrefs(removeWidget(app.currentPrefs(), w.id), `${title}: tolto.`); }} aria-label={`Togli ${title}`} title="Togli"><Icon name="cross" size={16} /></button>
                    </>
                  )}
                  <button
                    type="button" className="icon-button widget-more" aria-haspopup="menu" aria-label={`Opzioni di ${title}`} title="Opzioni del riquadro"
                    onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(w.id, r.left, r.bottom); }}
                  ><Icon name="dots" size={18} /></button>
                </div>
              </div>
              <div
                className="w-scroll"
                {...(size.height === 'auto' ? {} : { tabIndex: 0, role: 'region', 'aria-label': `Contenuto di ${title}` })}
              >
                <WidgetBody widget={w} />
              </div>
              <button
                type="button" className="resizer" aria-label={`Misure di ${title}: ${SPAN_LABEL[size.span]}, ${HEIGHTS[size.height].toLowerCase()}. Frecce per cambiare`}
                title="Trascina per ridimensionare" onPointerDown={(e) => startResize(e, w)} onKeyDown={(e) => resizeKeys(e, w)}
              ><span aria-hidden="true" /></button>
              {resize?.id === w.id && <p className="resize-badge" aria-hidden="true">{SPAN_LABEL[size.span]}, {HEIGHTS[size.height].toLowerCase()}</p>}
            </section>
          );
        })}
      </div>
      <WidgetMenu open={menu} at={menuFor} />
      {drag.ghost}
    </>
  );
}

function EmptyPresets() {
  const commands = useCommands();
  return (
    <>
      {(['iniziale', 'essenziale', 'analisi'] as const).map((p) => (
        <button key={p} type="button" onClick={() => commands.get(`disposizione-${p}`)?.run()}>{PRESETS[p]}</button>
      ))}
    </>
  );
}

const MENU_GROUPS: { label: string; match: (id: string) => boolean }[] = [
  { label: 'Riquadro', match: (id) => id === 'riquadro-impostazioni' || id === 'riquadro-duplica' },
  { label: 'Larghezza', match: (id) => id.startsWith('riquadro-larghezza-') },
  { label: 'Altezza', match: (id) => id.startsWith('riquadro-altezza-') },
  { label: 'Posizione', match: (id) => id === 'riquadro-su' || id === 'riquadro-giu' || id === 'riquadro-togli' },
];

/** Il menu del riquadro (puntini o tasto destro): le stesse voci della scheda «Riquadro» del nastro. */
function WidgetMenu({ open, at }: { open: number; at: React.RefObject<{ x: number; y: number } | null> }) {
  const commands = useCommands();
  const ref = useRef<HTMLDivElement>(null);
  const items: Command[] = [...commands.values()].filter((c) => c.id.startsWith('riquadro-'));

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !open || !at.current) return;
    if (!el.matches(':popover-open')) el.showPopover();
    placePopover(el, { left: at.current.x, top: at.current.y, bottom: at.current.y });
    el.querySelector<HTMLElement>('button')?.focus();
  }, [open]);

  return (
    <div ref={ref} popover="auto" className="menu widget-menu" role="menu" aria-label="Opzioni del riquadro" onKeyDown={(e) => menuKeys(e, true)}>
      {MENU_GROUPS.map((g) => (
        <div key={g.label} role="group" aria-label={g.label}>
          <p className="menu-label" role="presentation">{g.label}</p>
          {items.filter((c) => g.match(c.id)).map((c) => <MenuItem key={c.id} c={c} asMenu onDone={() => ref.current?.hidePopover()} />)}
        </div>
      ))}
    </div>
  );
}
