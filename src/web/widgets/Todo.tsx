// Da fare: le prossime mosse ricavate dallo stato vero, ciascuna con il suo comando.
import { useEffect, useId, useRef, useState } from 'react';
import type { Widget } from '../../domain/prefs.ts';
import { Icon, type IconName } from '../icons.tsx';
import { useApp } from '../store.tsx';
import { Empty, SourceBadge } from '../ui.tsx';
import { TODO_AREA, TODO_AREAS, todos, type Todo, type TodoAction, type TodoArea, type TodoType } from './data.ts';
import { Chips } from './parts.tsx';

const ICON: Record<TodoType, IconName> = {
  setup: 'sliders', problem: 'sources', send: 'send', verify: 'refresh', decide: 'bookmark', clarify: 'question', followup: 'clock', report: 'report',
};

export function TodoList({ widget }: { widget: Widget }) {
  const app = useApp();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const recover = useRef(false);
  const [wanted, setArea] = useState<TodoArea | ''>('');
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState<string | null>(null);

  // quando la riga usata sparisce il fuoco resta nel riquadro
  useEffect(() => {
    if (recover.current && document.activeElement === document.body) { box.current?.focus(); recover.current = false; }
  });

  const all = todos({
    opportunities: app.baseline, applications: app.server.applications, sources: app.server.sources, reports: app.server.reports,
    run: app.server.run, settings: app.saved, settingsVersion: app.server.settingsVersion, demo: app.backend.demo,
  });
  const areas = (Object.keys(TODO_AREAS) as TodoArea[]).map((value) => ({ value, label: TODO_AREAS[value], count: all.filter((t) => TODO_AREA[t.type] === value).length })).filter((a) => a.count);
  const area = areas.some((a) => a.value === wanted) ? wanted : '';
  const list = area ? all.filter((t) => TODO_AREA[t.type] === area) : all;

  const run = async (a: TodoAction, key: string) => {
    if (sending) return;
    recover.current = true;
    setSending(key);
    try {
      if (a.kind === 'search') await app.runSearch();
      else if (a.kind === 'report') await app.prepareReport();
      else if (a.kind === 'recheck') await app.act('riverifica', { id: a.id }, 'Verifica fatta.');
      else if (a.kind === 'commute') await app.checkCommute(a.id);
      else if (a.kind === 'status') await app.logStatus(a.target, a.status, `${a.target.title || a.target.employer}: stato annotato.`);
    } finally { setSending(null); }
  };

  const action = (t: Todo, a: TodoAction) => {
    const about = `${id}-${t.id}-titolo ${id}-${t.id}-dettaglio`;
    if (a.kind === 'link') return <a key={a.label} className="button small" href={a.href} aria-describedby={about}>{a.label}</a>;
    if (a.kind === 'external') return <a key={a.label} className="button small" href={a.href} target="_blank" rel="noopener noreferrer" aria-describedby={about}>{a.label}<Icon name="open" size={15} /><span className="sr-only"> (nuova scheda)</span></a>;
    const key = `${t.id}:${a.kind}`;
    const off = 'off' in a ? a.off : undefined;
    const busy = a.kind !== 'status' && !!app.busy;
    return (
      <button
        key={a.label} type="button" className="small" disabled={!!off} aria-disabled={busy || sending != null || undefined}
        aria-describedby={off ? `${about} ${id}-${t.id}-perche` : about}
        onClick={() => { if (!busy) void run(a, key); }}
      >{sending === key ? 'Un momento…' : a.label}</button>
    );
  };

  return (
    <div className="w-todo" ref={box} tabIndex={-1} role="group" aria-label="Cose da fare">
      {!all.length ? (
        <Empty title="Niente in sospeso"><p>Quando ci sarà qualcosa da controllare, chiarire o inviare comparirà qui.</p></Empty>
      ) : (
        <>
          {areas.length > 1 && (
            <Chips label="Tipo di cose da fare" value={area} onChange={(v) => { setArea(v); setOpen(false); }} options={[{ value: '', label: 'Tutto', count: all.length }, ...areas]} />
          )}
          <ul className="w-todos" id={`${id}-elenco`}>
            {list.slice(0, open ? list.length : widget.limit).map((t) => {
              const off = t.actions.map((a) => ('off' in a ? a.off : undefined)).find(Boolean);
              return (
                <li key={t.id} className={`is-${t.type}`}>
                  <span className="w-todo-icon"><Icon name={ICON[t.type]} size={16} /></span>
                  <div>
                    <h3 id={`${id}-${t.id}-titolo`}>{t.title}</h3>
                    <p className="hint" id={`${id}-${t.id}-dettaglio`}>{t.detail}</p>
                    {t.provider && <SourceBadge provider={t.provider} />}
                    <div className="w-todo-actions">{t.actions.map((a) => action(t, a))}</div>
                    {off && <p className="hint w-why" id={`${id}-${t.id}-perche`}>{off}.</p>}
                  </div>
                </li>
              );
            })}
          </ul>
          {list.length > widget.limit && (
            <div className="w-foot">
              <button type="button" className="small" aria-expanded={open} aria-controls={`${id}-elenco`} onClick={() => setOpen(!open)}>
                <Icon name={open ? 'chevronUp' : 'chevronDown'} size={16} />{open ? `Solo le prime ${widget.limit}` : `Mostra tutte (${list.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
