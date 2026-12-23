import { useEffect, useRef, type ReactNode } from 'react';
import { WIDGETS, moveWidget, type Widget, type WidgetId } from '../../domain/prefs.ts';
import { SENT_STATUSES, STATUS_LABEL, type ApplicationEvent } from '../../domain/types.ts';
import { useCommands } from '../commands.ts';
import { PRESETS, type PresetId } from '../dashboard.ts';
import { usePointerDrag } from '../drag.tsx';
import { Icon } from '../icons.tsx';
import { Sieve } from '../Sieve.tsx';
import { MESHES, byScore, employerName, isLive, stopOf, worstMinutes } from '../sieve.ts';
import { useApp, type App } from '../store.tsx';
import { Empty, ListingRow, SourceBadge, day, when } from '../ui.tsx';
import { go, useUi } from '../ui-state.tsx';

const RUN_LABEL = {
  running: 'in corso',
  completed: 'completata',
  partial: 'completata in parte: qualcosa non ha risposto',
  failed: 'non riuscita: non significa che non ci siano annunci',
  cancelled: 'interrotta prima della fine',
} as const;
const DAY_LABEL = { MO: 'lunedì', TU: 'martedì', WE: 'mercoledì', TH: 'giovedì', FR: 'venerdì', SA: 'sabato', SU: 'domenica' } as const;
const LIMITS = [3, 5, 8, 10, 15, 20, 30, 50];

export function Oggi() {
  const app = useApp();
  const ui = useUi();
  const commands = useCommands();
  const { prefs, server, settings } = app;
  const focusNext = useRef<string[]>([]);
  const run = server.run;
  const editing = ui.editing;

  // Dopo uno spostamento o un nascondi il fuoco resta su un comando utile.
  useEffect(() => {
    for (const id of focusNext.current) {
      const el = document.getElementById(id) as HTMLButtonElement | null;
      if (el && !el.disabled) { el.focus(); break; }
    }
    focusNext.current = [];
  });

  const save = (widgets: Widget[], undo?: string) => app.savePrefs({ ...prefs, widgets }, undo);
  const change = (id: WidgetId, patch: Partial<Widget>, undo?: string) => save(prefs.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)), undo);
  const visible = prefs.widgets.filter((w) => w.visible);
  const hidden = prefs.widgets.filter((w) => !w.visible);

  const move = (id: WidgetId, target: WidgetId, undo?: string) => {
    const widgets = moveWidget(prefs.widgets, id, prefs.widgets.findIndex((w) => w.id === target));
    save(widgets, undo);
    const shown = widgets.filter((w) => w.visible);
    ui.announce(`${WIDGETS[id]}: ora in posizione ${shown.findIndex((w) => w.id === id) + 1} di ${shown.length}`);
  };
  const step = (id: WidgetId, by: -1 | 1) => {
    const target = visible[visible.findIndex((w) => w.id === id) + by];
    if (!target) return;
    focusNext.current = by < 0 ? [`w-${id}-su`, `w-${id}-giu`] : [`w-${id}-giu`, `w-${id}-su`];
    move(id, target.id);
  };
  const drag = usePointerDrag('data-widget', (id, over) => { if (id !== over) move(id as WidgetId, over as WidgetId, 'Riquadro spostato.'); });

  const tools = (w: Widget, index: number) => (
    <div className="widget-tools">
      <button type="button" className="small handle" tabIndex={-1} aria-hidden="true" onPointerDown={(e) => drag.start(e, w.id, WIDGETS[w.id])}><Icon name="grip" size={16} />Trascina</button>
      <button type="button" className="small" id={`w-${w.id}-su`} disabled={index === 0} onClick={() => step(w.id, -1)} aria-label={`Sposta su ${WIDGETS[w.id]}`}><Icon name="up" size={16} />Su</button>
      <button type="button" className="small" id={`w-${w.id}-giu`} disabled={index === visible.length - 1} onClick={() => step(w.id, 1)} aria-label={`Sposta giù ${WIDGETS[w.id]}`}><Icon name="down" size={16} />Giù</button>
      <button type="button" className="small wide-only" aria-pressed={w.wide} aria-label={`Largo: ${WIDGETS[w.id]}`} onClick={() => change(w.id, { wide: !w.wide })}><Icon name={w.wide ? 'wide' : 'narrow'} size={16} />Largo</button>
      <button
        type="button" className="small" id={`w-${w.id}-nascondi`} aria-label={`Nascondi ${WIDGETS[w.id]}`}
        onClick={() => { focusNext.current = [`w-${w.id}-aggiungi`]; change(w.id, { visible: false }, `${WIDGETS[w.id]}: nascosto.`); }}
      ><Icon name="hide" size={16} />Nascondi</button>
      {w.id !== 'riepilogo' && (
        <label className="inline">
          <span>Quanti</span>
          <select value={w.limit} onChange={(e) => change(w.id, { limit: Number(e.target.value) })}>
            {[...new Set([...LIMITS, w.limit])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}
    </div>
  );

  const live = app.opportunities.filter(isLive);
  const confirmed = live.filter((o) => o.assessment.group === 'confirmed').length;
  const clarify = live.filter((o) => o.assessment.group === 'clarify').length;
  const total = app.opportunities.length;
  const target = settings.search.dailyTarget;
  const headline = total === 0 ? (run ? 'Nessun annuncio raccolto' : 'Non hai ancora cercato')
    : confirmed === 0 ? `Nessuna confermata, ${clarify === 0 ? 'niente da chiarire' : `${clarify} da chiarire`}`
      : `${confirmed} ${confirmed === 1 ? 'confermata' : 'confermate'}, ${clarify === 0 ? 'niente da chiarire' : `${clarify} da chiarire`}`;
  const cerca = commands.get('cerca')!;

  return (
    <>
      <header className="hero-head">
        <div>
          <h1><span className="sr-only">Oggi: </span>{headline}</h1>
          <p className="sub">
            {run ? `Ultima ricerca ${when(run.finishedAt ?? run.startedAt, settings.schedule.timezone)}, ${RUN_LABEL[run.status]}.` : 'Non hai ancora fatto nessuna ricerca.'}
            {app.backend.demo && ' Nella demo la ricerca è disattivata.'}
          </p>
        </div>
        {total > 0 && (
          <div className="goal">
            <p><strong>{confirmed}</strong> di {target} confermate oggi</p>
            <div className="goal-track" aria-hidden="true"><span style={{ width: `${Math.min(100, (confirmed / target) * 100)}%` }} /></div>
            <p className="hint">{confirmed >= target ? 'Obiettivo raggiunto.' : `Ne ${target - confirmed === 1 ? 'manca 1' : `mancano ${target - confirmed}`}.`}</p>
          </div>
        )}
        <div className="row head-actions">
          <button type="button" className="primary" disabled={!!cerca.off} onClick={cerca.run}><Icon name="refresh" size={18} />Cerca adesso</button>
          <button type="button" onClick={() => ui.open('add')}><Icon name="plus" size={18} />Aggiungi</button>
          <button type="button" className="icon-only" aria-pressed={editing} aria-label={editing ? 'Fine personalizzazione' : 'Personalizza la pagina'} title={editing ? 'Fine' : 'Personalizza'} onClick={() => ui.setEditing(!editing)}><Icon name={editing ? 'check' : 'layout'} size={20} /></button>
        </div>
      </header>

      {server.settingsVersion === 0 && (
        <section className="start" aria-labelledby="guida">
          <h2 id="guida">Per cominciare</h2>
          <ol>
            <li><a href="#/criteri">Scrivi i tuoi criteri</a>: ruoli, retribuzione, giorni in ufficio, tragitto.</li>
            <li><a href="#/fonti">Aggiungi almeno una fonte</a>: le bacheche delle aziende che ti interessano.</li>
            <li>Premi «Cerca adesso».</li>
          </ol>
        </section>
      )}

      {editing && (
        <div className="editbar" role="group" aria-label="Personalizza la pagina">
          <p><strong>Stai personalizzando.</strong> Trascina un riquadro dalla maniglia, oppure usa Su e Giù.</p>
          <div className="row">
            <label className="inline">
              <span>Disposizione pronta</span>
              <select value="" onChange={(e) => commands.get(`disposizione-${e.target.value as PresetId}`)?.run()}>
                <option value="" disabled>Scegli</option>
                {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            {hidden.map((w) => (
              <button
                key={w.id} type="button" className="small add-widget" id={`w-${w.id}-aggiungi`}
                onClick={() => { focusNext.current = [`w-${w.id}-nascondi`]; change(w.id, { visible: true }); ui.announce(`${WIDGETS[w.id]} aggiunto`); }}
              ><Icon name="plus" size={16} />Aggiungi {WIDGETS[w.id].toLowerCase()}</button>
            ))}
            <button type="button" className="small solid" onClick={() => ui.setEditing(false)}>Fine</button>
          </div>
        </div>
      )}

      {visible.length === 0 && (
        <Empty title="Hai nascosto tutti i riquadri"><p>Premi «Personalizza» e aggiungi quelli che ti servono.</p></Empty>
      )}
      <div className="dash">
        {visible.map((w, index) => (
          <section
            key={w.id} data-widget={w.id} aria-labelledby={`w-${w.id}-titolo`}
            className={['widget', `widget-${w.id}`, w.wide && 'wide', editing && 'editing', drag.dragging === w.id && 'dragging', drag.dragging && drag.over === w.id && drag.dragging !== w.id && 'target'].filter(Boolean).join(' ')}
          >
            <h2 id={`w-${w.id}-titolo`}>{WIDGETS[w.id]}</h2>
            {editing && tools(w, index)}
            <Body app={app} widget={w} />
          </section>
        ))}
      </div>
      {drag.ghost}
    </>
  );
}

function Body({ app, widget }: { app: App; widget: Widget }): ReactNode {
  switch (widget.id) {
    case 'riepilogo': return <Summary app={app} />;
    case 'confermate':
    case 'chiarire':
    case 'aggiornamenti': return <Cards app={app} kind={widget.id} limit={widget.limit} />;
    case 'candidature': return <Applications app={app} limit={widget.limit} />;
    case 'ricerca': return <Search app={app} limit={widget.limit} />;
    case 'scarti': return <Discards app={app} limit={widget.limit} />;
    case 'tragitti': return <Commutes app={app} limit={widget.limit} />;
  }
}

/** Lo stato vuoto di partenza: dice cosa manca prima di poter vedere annunci. */
function nothingYet(app: App): ReactNode {
  const { server } = app;
  if (server.items.length) return null;
  if (!server.sources.length) {
    return <Empty title="Nessuna fonte"><p><a href="#/fonti">Aggiungi una fonte</a> oppure <a href="#/annunci">aggiungi un annuncio a mano</a>.</p></Empty>;
  }
  if (server.run?.status === 'failed') {
    return <Empty title="L'ultima ricerca non è riuscita"><p>Non significa che non ci siano annunci. <a href="#/fonti">Controlla le fonti</a> e riprova.</p></Empty>;
  }
  if (!server.run) return <Empty title="Non hai ancora cercato"><p>Premi «Cerca adesso» in cima alla pagina.</p></Empty>;
  return <Empty title="Nessun annuncio raccolto"><p>Le fonti controllate non hanno dato annunci pertinenti. Puoi <a href="#/fonti">aggiungerne altre</a> o <a href="#/criteri">allargare i criteri</a>.</p></Empty>;
}

function Summary({ app }: { app: App }) {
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

function Cards({ app, kind, limit }: { app: App; kind: 'confermate' | 'chiarire' | 'aggiornamenti'; limit: number }) {
  const ui = useUi();
  const empty = nothingYet(app);
  if (empty) return empty;
  const list = app.opportunities.filter((o) => isLive(o) && (
    kind === 'confermate' ? o.assessment.group === 'confirmed'
      : kind === 'chiarire' ? o.assessment.group === 'clarify'
        : !!o.reportedAt && o.changes.some((c) => c.at > o.reportedAt!)
  )).sort(byScore);
  if (!list.length) {
    if (kind === 'aggiornamenti') {
      return <Empty title="Nessun cambiamento"><p>Gli annunci già segnalati non sono cambiati. I precedenti sono nei <a href="#/report">report</a>.</p></Empty>;
    }
    if (kind === 'chiarire') return <Empty title="Niente da chiarire"><p><a href="#/annunci">Guarda tutti gli annunci</a>.</p></Empty>;
    return (
      <Empty title="Nessuna confermata per ora">
        <p>Può succedere. Guarda <a href="#/annunci?gruppo=clarify">quelle da chiarire</a> o <button type="button" className="link" onClick={() => ui.setTrialOpen(true)}>prova criteri diversi</button>.</p>
      </Empty>
    );
  }
  const href = kind === 'confermate' ? '#/annunci?gruppo=confirmed' : kind === 'chiarire' ? '#/annunci?gruppo=clarify' : '#/annunci';
  return (
    <>
      <div className="rows">{list.slice(0, limit).map((o) => <ListingRow key={o.id} o={o} />)}</div>
      {list.length > limit && <p><a href={href}>Mostrate {limit} di {list.length}: vai agli annunci</a></p>}
    </>
  );
}
function Applications({ app, limit }: { app: App; limit: number }) {
  // Più righe per la stessa candidatura: conta lo stato inviato più recente, altrimenti l'ultimo.
  const groups = new Map<string, ApplicationEvent[]>();
  const newest = [...app.server.applications].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || Number(b.id) - Number(a.id));
  for (const a of newest) {
    const key = `${a.employer.trim().toLowerCase()}|${a.title.trim().toLowerCase()}`;
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  const current = [...groups.values()].map((list) => list.find((a) => SENT_STATUSES.includes(a.status)) ?? list[0]!);
  if (!current.length) {
    return <Empty title="Nessuna candidatura"><p>Apri un annuncio per annotare a che punto sei, oppure vai alle <a href="#/candidature">candidature</a>.</p></Empty>;
  }
  const counts = new Map<ApplicationEvent['status'], number>();
  for (const a of current) counts.set(a.status, (counts.get(a.status) ?? 0) + 1);
  return (
    <>
      <div className="pipeline">
        {(['saved', 'ready', 'applied', 'interview', 'offer'] as const).map((s) => (
          <p key={s} className={counts.get(s) ? 'has' : undefined}><strong>{counts.get(s) ?? 0}</strong><span>{STATUS_LABEL[s]}</span></p>
        ))}
      </div>
      <ul className="plain">
        {current.slice(0, limit).map((a) => (
          <li key={a.id}>
            <div>
              {a.opportunityId && app.opportunities.some((o) => o.id === a.opportunityId)
                ? <a href={`#/annuncio/${a.opportunityId}`}>{a.title || a.employer}</a>
                : <strong>{a.title || a.employer}</strong>}
              <p className="hint">{a.employer}, {a.date ? day(a.date) : 'data non indicata'}</p>
            </div>
            <span className="tag">{STATUS_LABEL[a.status]}</span>
          </li>
        ))}
      </ul>
      <p><a href="#/candidature">Tutte le candidature</a></p>
    </>
  );
}

function Search({ app, limit }: { app: App; limit: number }) {
  const { server, settings } = app;
  const plan = settings.schedule;
  const rank = (s: (typeof server.sources)[number]) => (s.enabled && s.result === 'errore' ? 0 : s.enabled ? 1 : 2);
  const sources = [...server.sources].sort((a, b) => rank(a) - rank(b));
  const otherProblems = (server.run?.results ?? []).filter((r) => !r.ok && !server.sources.some((s) => s.name === r.name));
  return (
    <>
      <p>
        {plan.enabled && plan.weekdays.length
          ? `Ricerca automatica attiva alle ${plan.time} (${plan.timezone}): ${plan.weekdays.length === 7 ? 'tutti i giorni' : plan.weekdays.map((d) => DAY_LABEL[d]).join(', ')}.`
          : 'Ricerca automatica spenta: parte solo quando premi «Cerca adesso».'}
        {' '}<a href="#/criteri/ricerca">Cambia orari</a>
      </p>
      {otherProblems.map((r, i) => <p key={i} className="callout is-error">{r.name}: {r.message}</p>)}
      {sources.length === 0 ? (
        <Empty title="Nessuna fonte"><p><a href="#/fonti">Aggiungi la prima fonte</a> per raccogliere annunci.</p></Empty>
      ) : (
        <>
          <ul className="plain">
            {sources.slice(0, limit).map((s) => {
              const state = !s.enabled ? ['tag', 'In pausa'] : s.result === 'errore' ? ['mark mark-excluded', 'Non ha risposto'] : s.result === 'ok' ? ['mark mark-confirmed', 'Letta'] : ['mark mark-clarify', 'Non ancora letta'];
              return (
                <li key={s.id}>
                  <div>
                    <strong>{s.name}</strong>
                    <p className="hint">{s.message ? `${s.message}. ` : ''}Controllo: {when(s.checkedAt, plan.timezone)}</p>
                  </div>
                  <span className={state[0]}>{state[1]}</span>
                </li>
              );
            })}
          </ul>
          <p><a href="#/fonti">{sources.length > limit ? `Tutte le ${sources.length} fonti` : 'Gestisci le fonti'}</a></p>
        </>
      )}
    </>
  );
}

function Discards({ app, limit }: { app: App; limit: number }) {
  const ui = useUi();
  const stopped = app.opportunities.flatMap((o) => { const s = stopOf(o); return s ? [s] : []; });
  if (!stopped.length) {
    return nothingYet(app) ?? <Empty title="Nessun annuncio scartato"><p>Tutti gli annunci raccolti sono ancora in gioco.</p></Empty>;
  }
  const counts = MESHES.map((m) => ({ m, n: stopped.filter((s) => s.mesh === m.id).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  return (
    <>
      <p className="sub">{stopped.length} {stopped.length === 1 ? 'annuncio fermato' : 'annunci fermati'}. Scegli un motivo per vederli nel setaccio.</p>
      <ul className="bars">
        {counts.slice(0, limit).map(({ m, n }) => (
          <li key={m.id}>
            <button type="button" onClick={() => { ui.setBin(m.id); document.querySelector('.widget-riepilogo')?.scrollIntoView({ block: 'start' }); }}>
              <span>{m.label}</span><span className="bar" aria-hidden="true"><span style={{ width: `${(n / counts[0]!.n) * 100}%` }} /></span><strong>{n}</strong>
            </button>
          </li>
        ))}
      </ul>
      <p><a href="#/annunci?gruppo=excluded">Vedi gli annunci scartati</a></p>
    </>
  );
}

/** Andata e ritorno di ogni annuncio, con la tacca del tuo limite. */
function Commutes({ app, limit }: { app: App; limit: number }) {
  const c = app.settings.commute;
  if (!c.enabled) {
    return <Empty title="Il tragitto è spento"><p><a href="#/criteri/tragitto">Attivalo nei criteri</a> per confrontare andata e ritorno.</p></Empty>;
  }
  const rows = app.opportunities.filter((o) => o.commute && isLive(o))
    .map((o) => ({ o, out: worstMinutes(o, 'outbound'), back: worstMinutes(o, 'inbound') }))
    .sort((a, b) => ((a.out ?? 9999) + (a.back ?? 9999)) - ((b.out ?? 9999) + (b.back ?? 9999)));
  if (!rows.length) {
    return <Empty title="Nessun tragitto da confrontare"><p>Apri un annuncio e premi «Calcola tragitto», oppure controlla la partenza nei <a href="#/criteri/tragitto">criteri</a>.</p></Empty>;
  }
  const scale = Math.max(c.outbound.maxMinutes, c.inbound.maxMinutes, ...rows.flatMap((r) => [r.out ?? 0, r.back ?? 0])) * 1.08;
  const bar = (label: string, minutes: number | null, max: number) => (
    <div className="ride">
      <span>{label}</span>
      <span className="ride-track" aria-hidden="true">
        {minutes != null && <span className={minutes > max ? 'over' : undefined} style={{ width: `${(minutes / scale) * 100}%` }} />}
        <i style={{ left: `${(max / scale) * 100}%` }} />
      </span>
      <strong>{minutes == null ? 'non verificato' : `${minutes} min`}{minutes != null && minutes > max && <span className="over-text">, oltre</span>}</strong>
    </div>
  );
  return (
    <>
      <p className="sub">Tempo totale nel giorno peggiore tra quelli controllati. La tacca è il tuo limite: {c.outbound.maxMinutes} min all'andata, {c.inbound.maxMinutes} al ritorno.</p>
      <ul className="rides">
        {rows.slice(0, limit).map(({ o, out, back }) => (
          <li key={o.id}>
            <p><button type="button" className="link" onClick={() => go(`annuncio/${o.id}`)}>{o.listing.title}</button> <span className="hint">{employerName(o)}</span> <SourceBadge provider={o.listing.provider} /></p>
            {c.outbound.enabled && bar('Andata', out, c.outbound.maxMinutes)}
            {c.inbound.enabled && bar('Ritorno', back, c.inbound.maxMinutes)}
          </li>
        ))}
      </ul>
      {rows.length > limit && <p className="hint">Mostrati {limit} di {rows.length}.</p>}
    </>
  );
}
