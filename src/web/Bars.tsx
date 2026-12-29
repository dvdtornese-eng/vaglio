// Ciò che si vede sopra le barre: la maniglia con il suo menu, il bordo da tirare per la misura, il bersaglio mentre
// trascini e la linguetta per far tornare una barra nascosta.
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { BAR_LABEL, BARS, clampSize, EDGE_LABEL, EDGES, RIBBON_STYLES, vertical, type BarId, type Edge, type Prefs } from '../domain/prefs.ts';
import { barActions, sizeOf, useBarDrag, useBarLayout, useBars, useDevice } from './bars.ts';
import { useCommands } from './commands.ts';
import { Icon } from './icons.tsx';
import { MenuButton } from './Menu.tsx';
import { useApp } from './store.tsx';
import { useUi } from './ui-state.tsx';

const short = (id: BarId) => (id === 'commands' ? 'barra-comandi' : 'barra-sezioni');

/** La maniglia: trascinata sposta la barra, premuta apre le stesse scelte per chi non trascina. */
export function BarGrip({ id }: { id: BarId }) {
  const commands = useCommands();
  const found = (ids: string[]) => ids.map((k) => commands.get(k)!).filter(Boolean);
  const name = short(id);
  return (
    <span className="bar-grip">
      <MenuButton
        className="grip" icon="grip" caret={false} label={`Sposta: ${BAR_LABEL[id].toLowerCase()}`} title={`Trascina per spostare, premi per le scelte: ${BAR_LABEL[id].toLowerCase()}`}
        sections={[
          { label: BAR_LABEL[id], items: found(EDGES.map((e) => `${name}-${e}`)) },
          { items: found([`${name}-piu`, `${name}-meno`, `${name}-nascondi`, 'barre-ripristina']) },
        ]}
      />
    </span>
  );
}

const GROW: Record<Edge, [number, number]> = { left: [1, 0], right: [-1, 0], top: [0, 1], bottom: [0, -1] };

/** Il bordo interno da tirare. Il nastro orizzontale non ha pixel liberi: scatta tra chiuso, una riga e classico. */
function Sizer({ id }: { id: BarId }) {
  const app = useApp();
  const ui = useUi();
  const bar = useBars()[id];
  const drag = useRef<{ x: number; y: number; size: number } | null>(null);
  const root = document.documentElement;
  const stepped = id === 'commands' && !vertical(bar.edge);
  const styles = Object.keys(RIBBON_STYLES) as Prefs['ribbon'][];
  // 0 chiuso, poi gli stili del nastro dal più basso al più alto
  const level = ui.collapsed ? 0 : 1 + styles.indexOf(app.prefs.ribbon);
  const setLevel = (n: number) => {
    const to = Math.max(0, Math.min(styles.length, n));
    if (to === level) return;
    ui.setCollapsed(to === 0);
    if (to > 0 && app.prefs.ribbon !== styles[to - 1]) app.savePrefs({ ...app.currentPrefs(), ribbon: styles[to - 1]! });
  };
  const size = sizeOf(id, bar);
  const [dx, dy] = GROW[bar.edge];
  const grown = (e: PointerEvent) => (e.clientX - drag.current!.x) * dx + (e.clientY - drag.current!.y) * dy;

  const onKeyDown = (e: KeyboardEvent) => {
    const along = { ArrowRight: dx, ArrowLeft: -dx, ArrowDown: dy, ArrowUp: -dy }[e.key];
    if (!along) return;
    e.preventDefault();
    if (stepped) setLevel(level + along);
    else barActions(app, 'wide').resize(id, size + along * 16);
  };

  return (
    <div
      className="bar-sizer" data-for={id} role="separator" tabIndex={0} aria-orientation={vertical(bar.edge) ? 'vertical' : 'horizontal'}
      aria-label={`Misura: ${BAR_LABEL[id].toLowerCase()}`} aria-valuenow={stepped ? level : size} title="Tira per cambiare la misura"
      onKeyDown={onKeyDown}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, size }; }}
      onPointerMove={(e) => {
        if (!drag.current || stepped) return;
        root.style.setProperty(`--${id}-size`, `${clampSize(id, bar.edge, drag.current.size + grown(e))}px`);
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        const by = grown(e);
        if (stepped) { if (Math.abs(by) > 24) setLevel(level + Math.sign(by)); }
        else if (by) barActions(app, 'wide').resize(id, drag.current.size + by);
        drag.current = null;
      }}
      onPointerCancel={() => { drag.current = null; root.style.setProperty(`--${id}-size`, `${size}px`); }}
    />
  );
}

export function Bars() {
  const app = useApp();
  const device = useDevice();
  const bars = useBars();
  useBarLayout();
  const drag = useBarDrag();
  return (
    <>
      <div role="region" aria-label="Misure e barre nascoste">
        {device === 'wide' && BARS.map((id) => (bars[id].hidden ? null : <Sizer key={id} id={id} />))}
        {BARS.map((id) => (bars[id].hidden ? (
          <button key={id} type="button" className="bar-reveal" data-for={id} data-edge={bars[id].edge} onClick={() => barActions(app, device).hide(id, false)}>
            <Icon name={id === 'commands' ? 'ribbon' : 'layout'} size={16} />Mostra {id === 'commands' ? 'comandi' : 'sezioni'}
          </button>
        ) : null))}
      </div>
      {drag && (
        <div className="bar-targets" aria-hidden="true">
          {EDGES.map((e) => <div key={e} data-edge={e} data-on={drag.edge === e || undefined}><span>{EDGE_LABEL[e]}</span></div>)}
        </div>
      )}
    </>
  );
}
