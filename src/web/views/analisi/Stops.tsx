import { useState } from 'react';
import type { CriterionStop } from '../../../domain/analytics.ts';
import { blockers } from '../../../domain/model.ts';
import { useApp } from '../../store.tsx';
import { Empty } from '../../ui.tsx';
import { AdList } from './AdList.tsx';
import { count } from './format.ts';

/** Quanti annunci ferma ogni criterio, e quali. */
export function Stops({ stops }: { stops: CriterionStop[] }) {
  const app = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const rows = stops.filter((s) => s.stops > 0 || s.asks > 0).sort((a, b) => b.stops - a.stops || b.asks - a.asks);
  const max = Math.max(1, ...rows.map((s) => s.stops));

  const ads = (id: string) => app.baseline.flatMap((o) => {
    const stopping = blockers(o);
    if (stopping.some((g) => g.id === id)) return [{ o, note: stopping.every((g) => g.id === id) ? 'Fermato solo da questo' : 'Fermato anche da altro' }];
    // stesso conto di criterionStops: «da chiarire anche per questo» vale solo per chi è nel gruppo da chiarire
    const asks = o.assessment.group === 'clarify' && o.assessment.gates.some((g) => g.id === id && g.state !== 'pass' && g.action === 'clarify');
    return asks ? [{ o, note: 'Non fermato, da chiarire' }] : [];
  });

  return (
    <section className="panel" aria-labelledby="an-stops">
      <h2 id="an-stops">Cosa ferma gli annunci</h2>
      {rows.length === 0 ? <Empty title="Nessun criterio ferma o lascia in sospeso un annuncio" /> : (
        <>
          <p className="an-soft">Uno stesso annuncio può essere fermato da più criteri. Tocca una riga per vedere quali sono.</p>
          <p className="an-legend" aria-hidden="true">
            <span><i className="an-key is-single" />solo da questo</span>
            <span><i className="an-key is-also" />anche da altri</span>
          </p>
          <ul className="an-list">
            {rows.map((s) => (
              <li key={s.id}>
                <button type="button" className="an-stop" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <span className="an-stop-name">{s.label}</span>
                  <span className="an-stop-num">{count(s.stops, 'fermato', 'fermati')}</span>
                  <span className="an-track" aria-hidden="true">
                    {s.only > 0 && <span className="an-fill is-single" style={{ width: `${(s.only / max) * 100}%` }} />}
                    {s.stops > s.only && <span className="an-fill is-also" style={{ width: `${((s.stops - s.only) / max) * 100}%` }} />}
                  </span>
                  <span className="an-stop-text">
                    {[s.stops > 0 && `${s.only} solo da questo`, s.asks > 0 && `${s.asks} da chiarire anche per questo`].filter(Boolean).join(', ')}
                  </span>
                </button>
                {open === s.id && <AdList ads={ads(s.id)} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
