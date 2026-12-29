// Pezzi condivisi dai riquadri della pagina Oggi.
import type { ReactNode } from 'react';
import type { Widget, WidgetConfig } from '../../domain/prefs.ts';
import { GROUP_LABEL, type Opportunity } from '../../domain/types.ts';
import { patchWidget } from '../dashboard.ts';
import { employerName, placeName } from '../sieve.ts';
import { useApp, type App } from '../store.tsx';
import { Empty, Grain, SourceBadge } from '../ui.tsx';

/** Salva una scelta fatta dentro il riquadro. Scelte di fila si annullano in un colpo solo. */
export function useConfig(widget: Widget): (patch: Partial<WidgetConfig>) => void {
  const app = useApp();
  return (patch) => app.savePrefs(patchWidget(app.currentPrefs(), widget.id, { config: patch }), undefined, `riquadro-${widget.id}`);
}

/** Lo stato vuoto di partenza: dice cosa manca prima di poter vedere annunci. */
export function nothingYet(app: App): ReactNode {
  const { server } = app;
  if (server.items.length) return null;
  if (!server.sources.length) {
    return <Empty title="Nessuna fonte"><p><a href="#/fonti">Aggiungi una fonte</a> oppure <a href="#/annunci">aggiungi un annuncio a mano</a>.</p></Empty>;
  }
  if (server.run?.status === 'failed') {
    return <Empty title="L'ultima ricerca non è riuscita"><p>Non significa che non ci siano annunci. <a href="#/fonti">Controlla le fonti</a> e riprova.</p></Empty>;
  }
  if (!server.run) return <Empty title="Non hai ancora cercato"><p>Premi «Cerca adesso» per leggere le tue fonti.</p></Empty>;
  return <Empty title="Nessun annuncio raccolto"><p>Le fonti controllate non hanno dato annunci pertinenti. Puoi <a href="#/fonti">aggiungerne altre</a> o <a href="#/criteri">allargare i criteri</a>.</p></Empty>;
}

/** Scelta a pulsanti: uno solo premuto, va a capo quando lo spazio è poco. */
export function Chips<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string; count?: number }[]; onChange(value: T): void;
}) {
  return (
    <div className="w-chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="w-chip" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}{o.count != null && <span className="w-chip-n">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Un annuncio in due righe, per gli elenchi che si aprono sotto una barra o un numero. */
export function MiniRow({ o, children }: { o: Opportunity; children?: ReactNode }) {
  return (
    <li className="w-mini">
      <Grain o={o} size={30} />
      <div>
        <p><a href={`#/annuncio/${o.id}`}>{o.listing.title}</a></p>
        <p className="hint">{employerName(o)}, {placeName(o)}. {GROUP_LABEL[o.assessment.group]}.</p>
        {children}
        <SourceBadge provider={o.listing.provider} />
      </div>
    </li>
  );
}

export function MiniList({ items, max = 20, note }: { items: Opportunity[]; max?: number; note?: (o: Opportunity) => ReactNode }) {
  return (
    <>
      <ul className="w-minis">{items.slice(0, max).map((o) => <MiniRow key={o.id} o={o}>{note?.(o)}</MiniRow>)}</ul>
      {items.length > max && <p className="hint">Qui ne vedi {max} di {items.length}: gli altri sono in <a href="#/annunci">Annunci</a>.</p>}
    </>
  );
}
