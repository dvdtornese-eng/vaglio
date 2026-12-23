// Numeri chiave: ogni tessera porta all'elenco che conta.
import { useId, useState } from 'react';
import { METRICS, type Widget } from '../../domain/prefs.ts';
import { useApp } from '../store.tsx';
import { Empty } from '../ui.tsx';
import { metricValue, newToday, type MetricInput } from './data.ts';
import { MiniList } from './parts.tsx';

export function Numbers({ widget }: { widget: Widget }) {
  const app = useApp();
  const id = useId();
  const [open, setOpen] = useState(false);
  const metrics = [...new Set(widget.config.metrics)];
  if (!metrics.length) return <Empty title="Nessun numero scelto"><p>Apri le impostazioni del riquadro e scegli cosa contare.</p></Empty>;

  const input: MetricInput = { opportunities: app.opportunities, applications: app.server.applications, sources: app.server.sources, settings: app.settings };
  const before: MetricInput = { ...input, opportunities: app.baseline, settings: app.saved };
  const fresh = metrics.includes('nuove') ? newToday(app.opportunities, app.settings.schedule.timezone) : [];

  return (
    <>
      <ul className="w-tiles">
        {metrics.map((m) => {
          const v = metricValue(m, input);
          const delta = app.trying ? v.value - metricValue(m, before).value : 0;
          const body = (
            <>
              <span className="w-tile-label">{METRICS[m]}</span>
              <span className="w-tile-value"><strong>{v.value}</strong>{v.of != null && <span> su {v.of}</span>}</span>
              {v.of != null && <span className="w-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, (v.value / v.of) * 100)}%` }} /></span>}
              <span className="w-tile-hint">{v.hint}</span>
              {delta !== 0 && <span className="w-tile-delta">{delta > 0 ? '+' : '−'}{Math.abs(delta)} con la prova</span>}
            </>
          );
          return (
            <li key={m}>
              {v.href ? <a className="w-tile" href={v.href}>{body}</a> : (
                <button type="button" className="w-tile" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{body}</button>
              )}
            </li>
          );
        })}
      </ul>
      {metrics.includes('nuove') && (
        <div id={id} className="w-open" hidden={!open}>
          <h3>Raccolti oggi</h3>
          {fresh.length ? <MiniList items={fresh} /> : <p className="hint">Oggi non è arrivato nessun annuncio nuovo.</p>}
        </div>
      )}
    </>
  );
}
