import { useState, type FormEvent } from 'react';
import { normalizeEmployer } from '../../domain/employer.ts';
import { fold } from '../../domain/text.ts';
import { localParts } from '../../domain/time.ts';
import { APPLICATION_STATUSES, STATUS_LABEL, type ApplicationEvent, type ApplicationStatus } from '../../domain/types.ts';
import { usePointerDrag } from '../drag.tsx';
import { Icon } from '../icons.tsx';
import { useApp } from '../store.tsx';
import { Empty, Field, day } from '../ui.tsx';
import { useUi } from '../ui-state.tsx';

/** Gli eventi dello stesso datore e ruolo, dal più vecchio al più recente: l'ultimo è lo stato attuale. */
function groupEntries(events: ApplicationEvent[]): ApplicationEvent[][] {
  const groups = new Map<string, ApplicationEvent[]>();
  const sorted = [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || Number(a.id) - Number(b.id));
  for (const e of sorted) {
    const key = `${normalizeEmployer(e.employer) || fold(e.employer)}|${fold(e.title)}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()].reverse();
}

/** Le colonne sempre in vista; le altre compaiono solo se hanno qualcosa. */
const PIPELINE: ApplicationStatus[] = ['saved', 'ready', 'applied', 'interview', 'offer', 'rejected'];

const StatusSelect = ({ value, onChange }: { value: ApplicationStatus; onChange: (v: ApplicationStatus) => void }) => (
  <select value={value} onChange={(e) => onChange(e.target.value as ApplicationStatus)}>
    {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
  </select>
);

export function Candidature() {
  const app = useApp();
  const ui = useUi();
  const groups = groupEntries(app.server.applications);
  const statusOf = (g: ApplicationEvent[]) => g[g.length - 1]!.status;

  const listingOf = (g: ApplicationEvent[]) => [...g].reverse().find((e) => e.opportunityId && app.opportunities.some((o) => o.id === e.opportunityId))?.opportunityId ?? null;
  const moveTo = (g: ApplicationEvent[], status: ApplicationStatus) => {
    const current = g[g.length - 1]!;
    if (current.status === status) return;
    void app.logStatus({ opportunityId: listingOf(g), employer: current.employer, title: current.title }, status, `${current.title || current.employer}: ora in «${STATUS_LABEL[status]}».`);
  };
  const drag = usePointerDrag('data-column', (id, column) => {
    const g = groups.find((x) => x[0]!.id === id);
    if (g) moveTo(g, column as ApplicationStatus);
  });
  const columns = APPLICATION_STATUSES.filter((s) => PIPELINE.includes(s) || groups.some((g) => statusOf(g) === s));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Candidature</h1>
          <p className="sub">È il tuo registro: Vaglio non invia candidature e non contatta nessuno. Quello che segni qui lo hai fatto tu.</p>
        </div>
      </div>

      <AddForm />

      {groups.length === 0 ? (
        <Empty title="Nessuna candidatura segnata"><p>Aggiungine una qui sopra, oppure segnala dalla scheda di un annuncio.</p></Empty>
      ) : (
        <>
          <p className="hint">Trascina una candidatura dalla maniglia in un'altra colonna, oppure usa «Sposta in».</p>
          <div className={`board${drag.dragging ? ' is-dragging' : ''}`} data-autoscroll tabIndex={0} role="region" aria-label="Candidature per stato">
            {columns.map((status) => {
              const mine = groups.filter((g) => statusOf(g) === status);
              return (
                <section key={status} className={`column${mine.length ? '' : ' is-empty'}${drag.dragging && drag.over === status ? ' target' : ''}`} data-column={status} aria-labelledby={`stato-${status}`}>
                  <h2 id={`stato-${status}`}>{STATUS_LABEL[status]} <span>{mine.length}</span></h2>
                  {mine.map((g) => (
                    <Entry
                      key={g[0]!.id} events={g} listingId={listingOf(g)} dragging={drag.dragging === g[0]!.id}
                      onHandle={(e) => drag.start(e, g[0]!.id, g[g.length - 1]!.title || g[g.length - 1]!.employer)}
                      onMove={(s) => { moveTo(g, s); ui.announce(`Spostata in ${STATUS_LABEL[s]}`); }}
                    />
                  ))}
                  {!mine.length && <p className="column-none">Vuota</p>}
                </section>
              );
            })}
          </div>
        </>
      )}
      {drag.ghost}
    </>
  );
}

function AddForm() {
  const app = useApp();
  const empty = { employer: '', title: '', status: 'applied' as ApplicationStatus, date: '', note: '' };
  const [v, setV] = useState(empty);
  const [saving, setSaving] = useState(false);
  const put = (patch: Partial<typeof empty>) => setV((x) => ({ ...x, ...patch }));
  const add = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const ok = await app.act('candidatura', { ...v, employer: v.employer.trim(), title: v.title.trim() }, 'Candidatura aggiunta.');
    setSaving(false);
    if (ok) setV(empty);
  };
  return (
    <details className="panel">
      <summary>Aggiungi una candidatura fatta altrove o passata</summary>
      <form className="form" onSubmit={add}>
        <div className="fields">
          <Field label="Datore"><input required maxLength={200} value={v.employer} onChange={(e) => put({ employer: e.target.value })} /></Field>
          <Field label="Ruolo" hint="Facoltativo. Senza ruolo, uno stato da riconciliare vale per tutti gli annunci di quel datore."><input maxLength={300} value={v.title} onChange={(e) => put({ title: e.target.value })} /></Field>
          <Field label="Stato" hint="Se non ricordi com'è andata, scegli «Stato da riconciliare»."><StatusSelect value={v.status} onChange={(status) => put({ status })} /></Field>
          <Field label="Data" hint="Puoi lasciarla vuota se non la ricordi."><input type="date" value={v.date} onChange={(e) => put({ date: e.target.value })} /></Field>
        </div>
        <Field label="Nota"><textarea maxLength={2000} value={v.note} onChange={(e) => put({ note: e.target.value })} /></Field>
        <div className="row"><button className="primary" disabled={saving}>Aggiungi</button></div>
      </form>
    </details>
  );
}

function Entry({ events, listingId, dragging, onHandle, onMove }: {
  events: ApplicationEvent[]; listingId: string | null; dragging: boolean;
  onHandle: (e: React.PointerEvent) => void; onMove: (s: ApplicationStatus) => void;
}) {
  const app = useApp();
  const current = events[events.length - 1]!;
  const [form, setForm] = useState<{ status: ApplicationStatus; date: string; note: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const name = `${current.title || 'ruolo non indicato'}, ${current.employer}`;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const ok = await app.act('candidatura', { ...form!, opportunityId: listingId, employer: current.employer, title: current.title }, 'Stato aggiornato.');
    setSaving(false);
    if (ok) setForm(null);
  };

  return (
    <article className={`ticket${dragging ? ' dragging' : ''}`}>
      <div className="ticket-head">
        <div>
          <h3>{current.title || 'Ruolo non indicato'}</h3>
          <p>{current.employer}</p>
        </div>
        <span className="handle icon-button" aria-hidden="true" title="Trascina" onPointerDown={onHandle}><Icon name="grip" size={18} /></span>
      </div>
      <p className="hint">{day(current.date)}</p>
      {current.note && <p className="ticket-note">{current.note}</p>}
      {listingId && <a href={`#/annuncio/${listingId}`}>Apri l'annuncio<span className="sr-only">: {name}</span></a>}

      <label className="pick">
        <span>Sposta in<span className="sr-only">: {name}</span></span>
        <select value={current.status} onChange={(e) => onMove(e.target.value as ApplicationStatus)}>
          {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </label>

      {form ? (
        <form className="form" onSubmit={save} aria-label={`Cambia stato: ${name}`}>
          <Field label="Nuovo stato"><StatusSelect value={form.status} onChange={(status) => setForm({ ...form, status })} /></Field>
          <Field label="Data"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="Nota"><textarea maxLength={2000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <div className="row">
            <button className="primary small" disabled={saving}>Salva</button>
            <button type="button" className="small" onClick={() => setForm(null)}>Annulla</button>
          </div>
        </form>
      ) : (
        <button type="button" className="link" onClick={() => setForm({ status: current.status, date: localParts(new Date(), app.settings.schedule.timezone).date, note: '' })}>
          Annota con data e nota<span className="sr-only">: {name}</span>
        </button>
      )}

      <details>
        <summary>Storico ({events.length})<span className="sr-only">: {name}</span></summary>
        <ul className="history">
          {[...events].reverse().map((e) => (
            <li key={e.id}>
              <p><strong>{STATUS_LABEL[e.status]}</strong>, {day(e.date)}</p>
              {e.note && <p className="hint">{e.note}</p>}
              {removing === e.id ? (
                <div className="row">
                  <span>Eliminare questa voce?</span>
                  <button type="button" className="small danger" onClick={() => app.act('candidatura-togli', { id: e.id }, 'Voce eliminata.')}>Sì, elimina</button>
                  <button type="button" className="small" autoFocus onClick={() => setRemoving(null)}>Annulla</button>
                </div>
              ) : (
                <button type="button" className="link" onClick={() => setRemoving(e.id)}>
                  Elimina voce<span className="sr-only">: {STATUS_LABEL[e.status]}, {day(e.date)}, {name}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}
