// Riquadri che mostrano annunci: setaccio, confermate, da chiarire, aggiornamenti, elenco su misura.
import { useId, useState } from 'react';
import { LIST_GROUPS, LIST_SORTS, type ListGroup, type ListSort, type Widget, type WidgetConfig } from '../../domain/prefs.ts';
import { Icon } from '../icons.tsx';
import { Sieve } from '../Sieve.tsx';
import { byScore, employerName, isLive } from '../sieve.ts';
import { useApp } from '../store.tsx';
import { Empty, ListingRow, SourceBadge, day } from '../ui.tsx';
import { useUi } from '../ui-state.tsx';
import { NO_FILTERS, hasFilters, inGroup, listFor, matchesFilters, openQuestions, updatedSinceReport } from './data.ts';
import { Chips, nothingYet, useConfig } from './parts.tsx';

export function Summary() {
  const app = useApp();
  const empty = nothingYet(app);
  if (empty) return empty;
  const status = app.server.run?.status;
  return (
    <>
      {(status === 'failed' || status === 'partial') && (
        <p className="callout">
          {status === 'failed' ? "L'ultima ricerca non è riuscita" : "L'ultima ricerca è incompleta"}: questi numeri riguardano solo gli annunci già raccolti.
        </p>
      )}
      <Sieve />
    </>
  );
}

export function Confirmed({ widget }: { widget: Widget }) {
  const app = useApp();
  const ui = useUi();
  const [open, setOpen] = useState(false);
  const empty = nothingYet(app);
  if (empty) return empty;
  const list = app.opportunities.filter((o) => inGroup(o, 'confermate')).sort(byScore);
  if (!list.length) {
    return (
      <Empty title="Nessuna confermata per ora">
        <p>Può succedere. Guarda <a href="#/annunci?gruppo=clarify">quelle da chiarire</a> o <button type="button" className="link" onClick={() => ui.setTrialOpen(true)}>prova criteri diversi</button>.</p>
      </Empty>
    );
  }
  return (
    <>
      <div className="rows">{list.slice(0, open ? list.length : widget.limit).map((o) => <ListingRow key={o.id} o={o} />)}</div>
      <More total={list.length} limit={widget.limit} open={open} setOpen={setOpen} href="#/annunci?gruppo=confirmed" />
    </>
  );
}

export function Clarify({ widget }: { widget: Widget }) {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState('');
  const empty = nothingYet(app);
  if (empty) return empty;
  const list = app.opportunities.filter((o) => inGroup(o, 'chiarire')).sort(byScore);
  if (!list.length) return <Empty title="Niente da chiarire"><p><a href="#/annunci">Guarda tutti gli annunci</a>.</p></Empty>;

  const kinds = new Map<string, { label: string; count: number }>();
  for (const o of list) for (const q of openQuestions(o)) kinds.set(q.id, { label: q.label, count: (kinds.get(q.id)?.count ?? 0) + 1 });
  // se il dubbio scelto è stato risolto si torna a vederli tutti
  const only = kinds.has(wanted) ? wanted : '';
  const shown = only ? list.filter((o) => openQuestions(o).some((q) => q.id === only)) : list;
  return (
    <>
      {kinds.size > 1 && (
        <Chips
          label="Che cosa manca" value={only} onChange={(v) => { setWanted(v); setOpen(false); }}
          options={[{ value: '', label: 'Tutto', count: list.length }, ...[...kinds].sort((a, b) => b[1].count - a[1].count).map(([value, k]) => ({ value, ...k }))]}
        />
      )}
      <div className="rows">{shown.slice(0, open ? shown.length : widget.limit).map((o) => <ListingRow key={o.id} o={o} />)}</div>
      <More total={shown.length} limit={widget.limit} open={open} setOpen={setOpen} href="#/annunci?gruppo=clarify" />
    </>
  );
}

export function Updates({ widget }: { widget: Widget }) {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const empty = nothingYet(app);
  if (empty) return empty;
  const list = app.opportunities.filter((o) => isLive(o) && updatedSinceReport(o).length).sort(byScore);
  if (!list.length) {
    return <Empty title="Nessun cambiamento"><p>Gli annunci già segnalati non sono cambiati. I precedenti sono nei <a href="#/report">report</a>.</p></Empty>;
  }
  return (
    <>
      <ul className="w-updates">
        {list.slice(0, open ? list.length : widget.limit).map((o) => (
          <li key={o.id}>
            <h3><a href={`#/annuncio/${o.id}`}>{o.listing.title}</a></h3>
            <p className="hint">{employerName(o)} <SourceBadge provider={o.listing.provider} /></p>
            <dl>
              {updatedSinceReport(o).map((c, i) => (
                <div key={i}>
                  <dt>{c.field}, {day(c.at)}</dt>
                  <dd><s>{c.before}</s> <span aria-hidden="true">→</span><span className="sr-only">ora:</span> <strong>{c.after}</strong></dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <More total={list.length} limit={widget.limit} open={open} setOpen={setOpen} href="#/annunci" />
    </>
  );
}

function More({ total, limit, open, setOpen, href }: { total: number; limit: number; open: boolean; setOpen(v: boolean): void; href: string }) {
  if (total <= limit) return null;
  return (
    <div className="w-foot">
      <button type="button" className="small" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={16} />{open ? `Solo le prime ${limit}` : `Mostra tutte (${total})`}
      </button>
      <a href={href}>Vai agli annunci</a>
    </div>
  );
}

const GROUP_PAGE: Record<ListGroup, string> = {
  vive: '#/annunci', confermate: '#/annunci?gruppo=confirmed', chiarire: '#/annunci?gruppo=clarify', scartate: '#/annunci?gruppo=excluded', tutte: '#/annunci?gruppo=all',
};

/** Elenco su misura: gruppo e ordine si cambiano qui, gli altri filtri dalle impostazioni del riquadro. */
export function CustomList({ widget }: { widget: Widget }) {
  const app = useApp();
  const set = useConfig(widget);
  const id = useId();
  const [extra, setExtra] = useState(0);
  const empty = nothingYet(app);
  if (empty) return empty;
  const c = widget.config;
  const change = (patch: Partial<WidgetConfig>) => { setExtra(0); set(patch); };
  const filtered = app.opportunities.filter((o) => matchesFilters(o, c, app.settings));
  const list = listFor(app.opportunities, c, app.settings);
  const shown = list.slice(0, widget.limit + extra);
  const money = (n: number) => n.toLocaleString('it-IT', { useGrouping: 'always' });
  const active: { label: string; clear: Partial<WidgetConfig> }[] = [
    ...(c.text.trim() ? [{ label: `Parole: ${c.text.trim()}`, clear: { text: '' } }] : []),
    ...(c.minSalary != null ? [{ label: `RAL da ${money(c.minSalary)}`, clear: { minSalary: null } }] : []),
    ...(c.maxMinutes != null ? [{ label: `Tragitto fino a ${c.maxMinutes} min`, clear: { maxMinutes: null } }] : []),
    ...(c.remoteOnly ? [{ label: 'Solo da remoto', clear: { remoteOnly: false } }] : []),
  ];
  return (
    <>
      <div className="w-controls">
        <Chips
          label="Quali annunci" value={c.group} onChange={(group) => change({ group })}
          options={(Object.keys(LIST_GROUPS) as ListGroup[]).map((value) => ({ value, label: LIST_GROUPS[value], count: filtered.filter((o) => inGroup(o, value)).length }))}
        />
        <label className="inline w-sort">
          <span>Ordina per</span>
          <select value={c.sort} onChange={(e) => change({ sort: e.target.value as ListSort })}>
            {Object.entries(LIST_SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {active.length > 0 && (
          <ul className="w-filters" aria-label="Filtri attivi">
            {active.map((f) => (
              <li key={f.label}>
                <button type="button" className="w-chip" onClick={() => change(f.clear)}>
                  <span>{f.label}</span><Icon name="cross" size={14} /><span className="sr-only">: togli il filtro</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!list.length ? (
        <Empty title="Nessun annuncio con queste scelte">
          {hasFilters(c)
            ? <p><button type="button" className="link" onClick={() => change(NO_FILTERS)}>Togli i filtri</button></p>
            : <p>Scegli un altro gruppo qui sopra.</p>}
        </Empty>
      ) : (
        <div className="rows" id={id}>{shown.map((o) => <ListingRow key={o.id} o={o} />)}</div>
      )}
      <div className="w-foot">
        <p className="hint" role="status">{list.length ? `${shown.length} di ${list.length} ${list.length === 1 ? 'annuncio' : 'annunci'}` : ''}</p>
        {shown.length < list.length && <button type="button" className="small" aria-controls={id} onClick={() => setExtra(extra + widget.limit)}><Icon name="chevronDown" size={16} />Mostra altri</button>}
        {list.length > 0 && <a href={GROUP_PAGE[c.group]}>Vai agli annunci</a>}
      </div>
    </>
  );
}
