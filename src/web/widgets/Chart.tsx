// Barre orizzontali di un solo colore: il numero è sempre scritto, e ogni barra apre i suoi annunci.
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DIMENSIONS, type Dimension, type Widget } from '../../domain/prefs.ts';
import { activeView } from '../dashboard.ts';
import { Icon } from '../icons.tsx';
import { MESHES, stopOf, type MeshId } from '../sieve.ts';
import { useApp } from '../store.tsx';
import { Empty } from '../ui.tsx';
import { useUi } from '../ui-state.tsx';
import { chartBars, hasFilters, matchesFilters, sourceNames, stopReason, type Bar } from './data.ts';
import { Chips, MiniList, nothingYet, useConfig } from './parts.tsx';

const CAPTION: Record<Dimension, string> = {
  motivo: 'La prima maglia che ferma ogni annuncio.',
  sede: 'La sede scritta nell\u2019annuncio, o quella che hai corretto.',
  fonte: 'Da dove arriva ogni annuncio.',
  ral: 'La cifra annua più alta dichiarata.',
  giorni: 'Solo i giorni scritti chiaramente; il resto è da verificare.',
  arrivo: 'Quando Vaglio ha raccolto l\u2019annuncio.',
};

/** Frecce su e giù per passare da una barra all'altra, oltre a Tab. */
function arrows(e: KeyboardEvent<HTMLUListElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const bars = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button.w-bar')];
  const at = bars.indexOf(e.target as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  bars[(at + (e.key === 'ArrowDown' ? 1 : -1) + bars.length) % bars.length]!.focus();
}

function Bars({ bars, sub, panel }: { bars: Bar[]; sub?: (bar: Bar) => ReactNode; panel: (bar: Bar) => ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState<string | null>(null);
  const total = bars.reduce((n, b) => n + b.items.length, 0);
  const max = Math.max(1, ...bars.map((b) => b.items.length));
  return (
    <ul className="w-bars" onKeyDown={arrows}>
      {bars.map((b) => {
        const n = b.items.length;
        const pct = total ? Math.round((n / total) * 100) : 0;
        const on = open === b.key && n > 0;
        const row = (
          <>
            <span className="w-bar-label">{b.label}{sub && <span className="hint">{sub(b)}</span>}</span>
            <span className="w-bar-track" aria-hidden="true"><span style={{ width: `${(n / max) * 100}%` }} /></span>
            <span className="w-bar-value"><strong>{n}</strong><span className="sr-only"> {n === 1 ? 'annuncio' : 'annunci'}</span> <span className="w-pct">{pct}%</span></span>
          </>
        );
        return (
          <li key={b.key}>
            {n ? (
              <button type="button" className="w-bar" aria-expanded={on} aria-controls={`${id}-${b.key}`} title={`${b.label}: ${n} di ${total}`} onClick={() => setOpen(on ? null : b.key)}>{row}</button>
            ) : <div className="w-bar is-empty">{row}</div>}
            <div id={`${id}-${b.key}`} className="w-open" hidden={!on}>{on && panel(b)}</div>
          </li>
        );
      })}
    </ul>
  );
}

export function Chart({ widget }: { widget: Widget }) {
  const app = useApp();
  const set = useConfig(widget);
  const empty = nothingYet(app);
  if (empty) return empty;
  const c = widget.config;
  const list = app.opportunities.filter((o) => matchesFilters(o, c, app.settings));
  const bars = chartBars(list, c.dimension, { settings: app.settings, limit: widget.limit, sourceName: sourceNames(app.server.items, app.server.sources) });
  const total = bars.reduce((n, b) => n + b.items.length, 0);
  const currency = c.dimension === 'ral' ? ` In ${app.settings.compensation.currency}.` : '';
  return (
    <>
      <Chips label="Raggruppa per" value={c.dimension} onChange={(dimension) => set({ dimension })} options={(Object.keys(DIMENSIONS) as Dimension[]).map((value) => ({ value, label: DIMENSIONS[value] }))} />
      <p className="hint" role="status">
        {total} {total === 1 ? 'annuncio' : 'annunci'}{c.dimension === 'motivo' ? (total === 1 ? ' fermato' : ' fermati') : ''}{hasFilters(c) ? ' con i filtri del riquadro' : ''}. {CAPTION[c.dimension]}{currency}
      </p>
      {total === 0 ? (
        <Empty title="Niente da contare">
          <p>{hasFilters(c) ? <button type="button" className="link" onClick={() => set({ text: '', minSalary: null, maxMinutes: null, remoteOnly: false })}>Togli i filtri del riquadro</button> : 'Nessun annuncio è stato fermato.'}</p>
        </Empty>
      ) : (
        <Bars
          key={c.dimension} bars={bars}
          panel={(b) => <MiniList items={b.items} note={c.dimension === 'motivo' ? (o) => { const r = stopReason(o); return r && <p className="w-reason">{r.reason}</p>; } : undefined} />}
        />
      )}
    </>
  );
}

/** Il motivo scritto più spesso dentro una maglia. */
function commonest(bar: Bar): string {
  const counts = new Map<string, number>();
  for (const o of bar.items) {
    for (const g of stopOf(o)?.gates ?? []) counts.set(g.reason, (counts.get(g.reason) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export function Discards({ widget }: { widget: Widget }) {
  const app = useApp();
  const ui = useUi();
  const bars = chartBars(app.opportunities, 'motivo', { settings: app.settings, limit: widget.limit, sourceName: () => '' });
  const total = bars.reduce((n, b) => n + b.items.length, 0);
  if (!total) return nothingYet(app) ?? <Empty title="Nessun annuncio scartato"><p>Tutti gli annunci raccolti sono ancora in gioco.</p></Empty>;
  // il setaccio c'è solo in alcune viste: il comando compare dove porta davvero da qualche parte
  const sieve = activeView(app.prefs).widgets.some((w) => w.type === 'riepilogo');
  const isMesh = (key: string): key is MeshId => MESHES.some((m) => m.id === key);
  return (
    <>
      <p className="sub">{total} {total === 1 ? 'annuncio fermato' : 'annunci fermati'}. Apri un motivo per vedere quali e perché.</p>
      <Bars
        bars={bars}
        sub={(b) => commonest(b)}
        panel={(b) => (
          <>
            {sieve && isMesh(b.key) && (
              <p>
                <button type="button" className="small" onClick={() => { ui.setBin(b.key as MeshId); document.querySelector('.widget-riepilogo')?.scrollIntoView({ block: 'start' }); }}>
                  <Icon name="sieve" size={16} />Vedi nel setaccio
                </button>
              </p>
            )}
            <MiniList items={b.items} note={(o) => {
              const r = stopReason(o);
              return r && <><p className="w-reason">{r.reason}</p>{r.excerpt && <blockquote className="w-excerpt">«{r.excerpt}»</blockquote>}</>;
            }} />
          </>
        )}
      />
      <p><a href="#/annunci?gruppo=excluded">Vedi gli annunci scartati</a></p>
    </>
  );
}
