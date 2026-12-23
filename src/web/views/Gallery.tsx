// La galleria dei riquadri e le impostazioni di quello scelto.
import { useState } from 'react';
import { HEIGHTS, SPANS, SPAN_LABEL, WIDGETS, WIDGET_TYPES, type Height, type WidgetType } from '../../domain/prefs.ts';
import { activeView, addWidget, cannotAdd, duplicateWidget, newId, patchWidget, removeWidget, widgetTitle } from '../dashboard.ts';
import { Dialog } from '../Dialog.tsx';
import { Icon } from '../icons.tsx';
import { useApp } from '../store.tsx';
import { Field } from '../ui.tsx';
import { go, useUi } from '../ui-state.tsx';
import { WidgetSettings } from '../widgets/Settings.tsx';

/** Il disegno in piccolo di ogni riquadro, per riconoscerlo a colpo d'occhio. */
const SKETCH: Record<WidgetType, string> = {
  riepilogo: 'M6 6h68L60 42H20zM14 16h52M18 26h44M22 35h36',
  numeri: 'M4 12h20v24H4zM30 12h20v24H30zM56 12h20v24H56zM9 22h10M35 22h10M61 22h10',
  daFare: 'M6 10l3 3 5-6M22 10h50M6 24l3 3 5-6M22 24h40M7 35h6v6H7zM22 38h46',
  confermate: 'M11 6a5 5 0 1 0 0 10 5 5 0 1 0 0-10M22 11h50M11 20a5 5 0 1 0 0 10 5 5 0 1 0 0-10M22 25h42M11 34a5 5 0 1 0 0 10 5 5 0 1 0 0-10M22 39h46',
  chiarire: 'M8 12a14 14 0 1 0 28 0M22 26v3M22 35v1M46 14h28M46 24h22M46 34h26',
  elenco: 'M8 6h64L48 22v14l-16 6V22z',
  grafico: 'M6 8h62M6 18h46M6 28h34M6 38h18',
  aggiornamenti: 'M22 24a18 16 0 0 1 32-9l6 6M60 8v13H47M58 26a18 16 0 0 1-32 9l-6-6M20 42V29h13',
  candidature: 'M6 8h20v34H6zM30 8h20v24H30zM54 8h20v14H54z',
  ricerca: 'M30 8a15 15 0 1 0 0 30 15 15 0 1 0 0-30M41 34l12 10M58 10h14M62 20h10',
  scarti: 'M6 10h50M6 22h34M6 34h20M66 6l8 8M74 6l-8 8',
  tragitti: 'M6 14h54M6 28h38M6 40h62M52 6v38',
  nota: 'M14 4h40l12 12v28H14zM54 4v12h12M22 20h30M22 28h36M22 36h24',
};

export function Gallery() {
  const app = useApp();
  const ui = useUi();
  const [added, setAdded] = useState<WidgetType[]>([]);
  const view = activeView(app.prefs);

  const add = (type: WidgetType) => {
    const current = app.currentPrefs();
    if (cannotAdd(current, type)) return;
    const id = newId();
    app.savePrefs(addWidget(current, type, id));
    setAdded((a) => [...a, type]);
    ui.announce(`${WIDGETS[type].label}: aggiunto`);
    if (ui.page !== 'oggi') go('oggi');
  };

  return (
    <Dialog title="Galleria dei riquadri" className="gallery" onClose={() => ui.open(null)}>
      <p className="sub">Vista «{view.name}»: {view.widgets.length} {view.widgets.length === 1 ? 'riquadro' : 'riquadri'}. Puoi aggiungerne più d’uno prima di chiudere.</p>
      <ul className="gallery-grid">
        {WIDGET_TYPES.map((type) => {
          const off = cannotAdd(app.prefs, type);
          const count = view.widgets.filter((w) => w.type === type).length;
          return (
            <li key={type}>
              <svg viewBox="0 0 80 48" aria-hidden="true" focusable="false"><path d={SKETCH[type]} /></svg>
              <h3>{WIDGETS[type].label}</h3>
              <p>{WIDGETS[type].about}</p>
              <button type="button" className="small" disabled={!!off} aria-label={`${off ? 'Già presente' : 'Aggiungi'}: ${WIDGETS[type].label}`} onClick={() => add(type)}>
                <Icon name={off ? 'check' : 'plus'} size={16} />{off ? 'Già presente' : added.includes(type) || (WIDGETS[type].many && count) ? 'Aggiungine un altro' : 'Aggiungi'}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="row gallery-foot">
        <p className="hint" role="status">{added.length ? `${added.length} ${added.length === 1 ? 'riquadro aggiunto' : 'riquadri aggiunti'}.` : ''}</p>
        <button type="button" className="primary" onClick={() => ui.open(null)}>Fatto</button>
      </div>
    </Dialog>
  );
}

export function WidgetDialog() {
  const app = useApp();
  const ui = useUi();
  const view = activeView(app.prefs);
  const widget = view.widgets.find((w) => w.id === ui.widgetId);
  if (!widget) return null;
  const merge = `riquadro-${widget.id}`;
  const patch = (p: Parameters<typeof patchWidget>[2]) => app.savePrefs(patchWidget(app.currentPrefs(), widget.id, p), undefined, merge);
  const full = cannotAdd(app.prefs, widget.type);
  const title = widgetTitle(widget);

  return (
    <Dialog title={`Impostazioni: ${title}`} className="drawer" onClose={() => ui.open(null)}>
      <div className="form">
        <Field label="Titolo" hint="Lascialo vuoto per il nome di partenza.">
          <input value={widget.title} maxLength={40} placeholder={WIDGETS[widget.type].label} onChange={(e) => patch({ title: e.target.value })} />
        </Field>
        <fieldset>
          <legend>Larghezza</legend>
          <div className="segmented">
            {SPANS.map((s) => <button key={s} type="button" aria-pressed={widget.span === s} onClick={() => patch({ span: s })}>{SPAN_LABEL[s]}</button>)}
          </div>
        </fieldset>
        <fieldset>
          <legend>Altezza</legend>
          <div className="segmented">
            {(Object.keys(HEIGHTS) as Height[]).map((h) => <button key={h} type="button" aria-pressed={widget.height === h} onClick={() => patch({ height: h })}>{HEIGHTS[h]}</button>)}
          </div>
        </fieldset>
        <WidgetSettings widget={widget} onChange={patch} />
      </div>
      <div className="row">
        <button type="button" className="primary" onClick={() => ui.open(null)}>Fatto</button>
        <button type="button" disabled={!!full} title={full ?? undefined} onClick={() => { const id = newId(); app.savePrefs(duplicateWidget(app.currentPrefs(), widget.id, id), `${title}: duplicato.`); ui.selectWidget(id); ui.open(null); }}>Duplica</button>
        <button type="button" className="danger" onClick={() => { app.savePrefs(removeWidget(app.currentPrefs(), widget.id), `${title}: tolto.`); ui.selectWidget(null); ui.open(null); }}>Togli dalla vista</button>
      </div>
    </Dialog>
  );
}
