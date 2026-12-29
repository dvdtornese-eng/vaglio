// Colonne nel tempo, senza librerie. Una sola tappa con Tab, poi le frecce; il dettaglio sta sotto il grafico.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

export interface Column {
  key: string;
  /** Etichetta corta sotto la colonna. */
  tick: string;
  /** Un valore per serie, dal basso. */
  values: number[];
  flag?: 'partial' | 'failed';
  /** Tutto quello che la colonna dice, in una frase. */
  text: string;
}

export const FLAG = { partial: '!', failed: '✕' } as const;

/** Al massimo cinque tacche, con numeri interi e tondi. */
function scale(top: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((s) => s * 4 >= top) ?? Math.ceil(top / 4);
  return Array.from({ length: Math.max(1, Math.ceil(top / step)) + 1 }, (_, i) => i * step);
}

export function Columns({ label, series, columns, target }: { label: string; series: ('confirmed' | 'clarify' | 'single')[]; columns: Column[]; target?: number }) {
  const [picked, setPicked] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const found = columns.findIndex((c) => c.key === picked);
  const active = found >= 0 ? found : columns.length - 1;
  const ticks = scale(Math.max(1, target ?? 0, ...columns.map((c) => c.values.reduce((a, b) => a + b, 0))));
  const max = ticks[ticks.length - 1]!;
  const up = (n: number) => ({ bottom: `calc(var(--an-tail) + var(--an-h) * ${n / max})` });

  // si parte dai giorni più recenti
  const first = columns[0]?.key;
  useEffect(() => { const el = scroller.current; if (el) el.scrollLeft = el.scrollWidth; }, [first, columns.length]);

  const move = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? columns.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    (e.currentTarget.parentElement?.children[Math.max(0, Math.min(columns.length - 1, to))] as HTMLElement | undefined)?.focus();
  };

  return (
    <div className="an-chart">
      <div className="an-frame">
        <div className="an-axis" aria-hidden="true">
          <span className="an-axis-size">{max}</span>
          {ticks.map((t) => <span key={t} className="an-axis-tick" style={up(t)}>{t}</span>)}
        </div>
        <div className="an-scroller" ref={scroller}>
          <div className="an-plot">
            <div aria-hidden="true">
              {ticks.map((t) => <span key={t} className="an-gridline" style={up(t)} />)}
              {target != null && <span className="an-target" style={up(target)} />}
            </div>
            <div className="an-cols" role="group" aria-label={`${label}. Con le frecce sinistra e destra passi da un giorno all'altro.`}>
              {columns.map((c, i) => (
                <button key={c.key} type="button" className="an-col" aria-label={c.text} aria-current={i === active ? 'true' : undefined} tabIndex={i === active ? 0 : -1}
                  onFocus={() => setPicked(c.key)} onClick={() => setPicked(c.key)} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setPicked(c.key); }} onKeyDown={(e) => move(e, i)}>
                  <span className="an-stack">
                    {c.values.map((v, s) => v > 0 && <span key={series[s]} className={`an-seg is-${series[s]}`} style={{ height: `calc(var(--an-h) * ${v / max})` }} />)}
                  </span>
                  <span className="an-flag">{c.flag ? FLAG[c.flag] : ''}</span>
                  <span className="an-tick">{c.tick}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className="an-readout" aria-hidden="true">{columns[active]?.text}</p>
    </div>
  );
}
