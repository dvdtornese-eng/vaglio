// La scheda di una candidatura: a che punto è, cosa fare adesso, la sua storia, le domande e i testi pronti.
import { useState, type FormEvent } from 'react';
import {
  ACTIVITY_KINDS, ACTIVITY_LABEL, calendarFile, nextInterview, nextSteps, timeline,
  type ActivityKind, type Application,
} from '../../domain/applications.ts';
import { followUpMessage, languageOf, thanksMessage, type Language } from '../../domain/questions.ts';
import { addDays } from '../../domain/time.ts';
import { APPLICATION_STATUSES, STATUS_LABEL, type ApplicationStatus } from '../../domain/types.ts';
import { download } from '../files.ts';
import { newId, useApplications, useSaveFollowUp } from '../followup.ts';
import { Icon } from '../icons.tsx';
import { MessageBox } from '../MessageBox.tsx';
import { RecruiterQuestions } from '../RecruiterQuestions.tsx';
import { useApp } from '../store.tsx';
import { Empty, Field, day } from '../ui.tsx';
import { go } from '../ui-state.tsx';
import { StatusSelect, StepChip } from './Candidature.tsx';

const STAGES: ApplicationStatus[] = ['saved', 'considering', 'drafting', 'ready', 'applied', 'interview', 'offer'];
const OUTCOMES = APPLICATION_STATUSES.filter((s) => !STAGES.includes(s));

export function Candidatura({ id }: { id: string }) {
  const { applications } = useApplications();
  const a = applications.find((x) => x.events.some((e) => e.id === id));
  if (!a) {
    return (
      <Empty title="Candidatura non trovata">
        <p>Forse è stata eliminata. <a href="#/candidature">Torna alle candidature</a>.</p>
      </Empty>
    );
  }
  return <Sheet a={a} />;
}

function Sheet({ a }: { a: Application }) {
  const { listingOf, employerOf } = useApplications();
  const o = listingOf(a);
  return (
    <>
      <p className="back"><a href="#/candidature">Torna alle candidature</a></p>
      <header className="page-head">
        <div>
          <h1>{a.title || 'Ruolo non indicato'}</h1>
          <p className="sub">
            {employerOf(a)}. {STATUS_LABEL[a.status]}{a.statusSince ? ` dal ${day(a.statusSince)}` : ''}.
            {o && <> <a href={`#/annuncio/${o.id}`}>Apri l'annuncio</a></>}
          </p>
        </div>
      </header>

      <Stage key={a.status} a={a} />

      <div className="detail">
        <div className="stack">
          <NextStep a={a} />
          {o && <RecruiterQuestions o={o} />}
          <Messages a={a} />
          <History a={a} />
        </div>
        <div className="stack">
          <Notes a={a} />
          <Remove a={a} />
        </div>
      </div>
    </>
  );
}

function Stage({ a }: { a: Application }) {
  const app = useApp();
  const { listingOf, today } = useApplications();
  const target = { opportunityId: listingOf(a)?.id ?? null, employer: a.employer, title: a.title };
  const [form, setForm] = useState<{ status: ApplicationStatus; date: string; note: string }>({ status: a.status, date: today, note: '' });
  const [saving, setSaving] = useState(false);
  const move = (status: ApplicationStatus) => { if (status !== a.status) void app.logStatus(target, status, `Ora in «${STATUS_LABEL[status]}».`); };
  const reached = STAGES.indexOf(a.status);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const ok = await app.act('candidatura', { ...target, ...form, date: form.date || null, note: form.note.trim() }, 'Stato aggiornato.');
    setSaving(false);
    if (ok) setForm({ ...form, note: '' });
  };

  return (
    <section className="panel" aria-labelledby="punto">
      <h2 id="punto">A che punto sei</h2>
      <ol className="stages" aria-label="Fasi">
        {STAGES.map((s, i) => (
          <li key={s} className={i < reached ? 'is-done' : undefined}>
            <button type="button" aria-pressed={a.status === s} onClick={() => move(s)}>{STATUS_LABEL[s]}</button>
          </li>
        ))}
      </ol>
      <div className="row choices" role="group" aria-label="Esiti">
        {OUTCOMES.map((s) => <button key={s} type="button" className="small" aria-pressed={a.status === s} onClick={() => move(s)}>{STATUS_LABEL[s]}</button>)}
      </div>
      <details>
        <summary>Cambia stato con data e nota</summary>
        <form className="form stage-form" onSubmit={submit}>
          <div className="fields">
            <Field label="Stato"><StatusSelect value={form.status} onChange={(status) => setForm({ ...form, status })} /></Field>
            <Field label="Data"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          </div>
          <Field label="Nota"><textarea maxLength={2000} rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <div className="row"><button className="primary small" disabled={saving}>Salva</button></div>
        </form>
      </details>
    </section>
  );
}

function NextStep({ a }: { a: Application }) {
  const { context, employerOf, today } = useApplications();
  const { save, saving } = useSaveFollowUp(a.keys);
  const f = a.followUp;
  const steps = nextSteps(a, context(a));
  const [text, setText] = useState(f.nextStep?.text ?? '');
  const [date, setDate] = useState(f.nextStep?.date ?? '');
  const suggested = steps.filter((s) => s.kind !== 'mine');
  const snoozed = f.snoozedUntil && f.snoozedUntil > today;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    await save({ ...f, nextStep: { text: text.trim(), date: date || null }, snoozedUntil: null }, 'Promemoria salvato.');
  };
  const done = async () => {
    const step = f.nextStep!.text;
    if (await save({ ...f, nextStep: null, activities: [...f.activities, { id: newId(), kind: 'note' as const, date: today, text: `Fatto: ${step}` }].slice(-200) }, 'Segnato come fatto.')) { setText(''); setDate(''); }
  };
  const calendar = () => {
    const step = f.nextStep!;
    download('vaglio-promemoria.ics', calendarFile(`${step.text}: ${employerOf(a)}`, step.date!, `${a.title} (${employerOf(a)})`), 'text/calendar');
  };

  return (
    <section className="panel" aria-labelledby="passo">
      <h2 id="passo">Prossimo passo</h2>
      {suggested.length > 0 && (
        <ul className="agenda">
          {suggested.map((s) => (
            <li key={s.kind}>
              <StepChip step={s} />
              {s.kind !== 'interview' && s.kind !== 'closed' && s.kind !== 'changed' && s.kind !== 'waiting' && (
                <button type="button" className="small" disabled={saving} onClick={() => { void save({ ...f, snoozedUntil: addDays(today, 3) }, 'Rimandato di 3 giorni.'); }}>Fra 3 giorni</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {snoozed && (
        <p className="hint">Suggerimenti rimandati al {day(f.snoozedUntil)}. <button type="button" className="link" disabled={saving} onClick={() => { void save({ ...f, snoozedUntil: null }); }}>Riattivali</button></p>
      )}
      {f.nextStep && steps.find((s) => s.kind === 'mine') && <StepChip step={steps.find((s) => s.kind === 'mine')!} />}
      <form className="form" onSubmit={submit}>
        <div className="fields">
          <Field label="Cosa devi fare"><input maxLength={200} value={text} onChange={(e) => setText(e.target.value)} placeholder="Per esempio: richiamare" /></Field>
          <Field label="Entro"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <div className="row choices" role="group" aria-label="Scegli la data">
          {([['Domani', 1], ['Fra 3 giorni', 3], ['Fra una settimana', 7], ['Fra due settimane', 14]] as const).map(([label, n]) => (
            <button key={n} type="button" className="small" aria-pressed={date === addDays(today, n)} onClick={() => setDate(addDays(today, n))}>{label}</button>
          ))}
        </div>
        <div className="row">
          <button className="primary small" disabled={saving || !text.trim()}>Salva il promemoria</button>
          {f.nextStep && <button type="button" className="small" disabled={saving} onClick={() => { void done(); }}><Icon name="check" size={16} />Fatto</button>}
          {f.nextStep?.date && <button type="button" className="small" onClick={calendar}><Icon name="download" size={16} />Aggiungi al calendario</button>}
        </div>
      </form>
    </section>
  );
}

function Messages({ a }: { a: Application }) {
  const app = useApp();
  const { listingOf, employerOf, today } = useApplications();
  const { save, saving } = useSaveFollowUp(a.keys);
  const o = listingOf(a);
  const [lang, setLang] = useState<Language>(() => (o ? languageOf(o.listing.description) : 'it'));
  const talked = a.status === 'interview' || a.events.some((e) => e.status === 'interview') || a.followUp.activities.some((x) => x.kind === 'interview');
  // prima del colloquio non c'è niente da ringraziare
  const thanks = talked && !(nextInterview(a, today) && a.events.filter((e) => e.status === 'interview').length === 0);
  if (!a.sentOn || !['applied', 'interview'].includes(a.status)) return null;
  const employer = employerOf(a);
  const ctx = { title: a.title, employer: employer === 'Datore anonimo' ? null : employer, name: app.settings.profile.displayName, lang };
  const sent = (what: string) => () => {
    void save({ ...a.followUp, snoozedUntil: null, activities: [...a.followUp.activities, { id: newId(), kind: 'message' as const, date: today, text: what }].slice(-200) }, 'Segnato: mandato da te.');
  };
  const interviewOn = a.status === 'interview'
    ? [...a.events.filter((e) => e.status === 'interview').map((e) => e.date), ...a.followUp.activities.filter((x) => x.kind === 'interview').map((x) => x.date)]
      .filter((d): d is string => !!d && d <= today).sort().pop() ?? null
    : null;
  const reminder = followUpMessage(ctx, a.sentOn, interviewOn);
  const gratitude = thanksMessage(ctx);

  return (
    <section className="panel" aria-labelledby="messaggi">
      <h2 id="messaggi">Messaggi pronti</h2>
      <p className="sub">Controlla il testo, copialo e mandalo tu. Poi segnalo qui: il conto dei giorni riparte.</p>
      <div className="row">
        <div className="segmented" role="group" aria-label="Lingua dei messaggi">
          <button type="button" aria-pressed={lang === 'it'} onClick={() => setLang('it')}>Italiano</button>
          <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>Inglese</button>
        </div>
      </div>
      {thanks && (
        <details open={a.status === 'interview'}>
          <summary>Ringraziamento dopo il colloquio</summary>
          <MessageBox key={gratitude} label="Testo del ringraziamento" text={gratitude}>
            <button type="button" disabled={saving} onClick={sent('Ringraziamento dopo il colloquio')}>L'ho mandato</button>
          </MessageBox>
        </details>
      )}
      <details open={!thanks}>
        <summary>Sollecito</summary>
        <MessageBox key={reminder} label="Testo del sollecito" text={reminder}>
          <button type="button" disabled={saving} onClick={sent('Sollecito')}>L'ho mandato</button>
        </MessageBox>
      </details>
    </section>
  );
}

function History({ a }: { a: Application }) {
  const app = useApp();
  const { timeZone, today } = useApplications();
  const { save, saving } = useSaveFollowUp(a.keys);
  const [kind, setKind] = useState<ActivityKind>('note');
  const [date, setDate] = useState(today);
  const [text, setText] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const entries = timeline(a, timeZone);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await save({ ...a.followUp, activities: [...a.followUp.activities, { id: newId(), kind, date: date || today, text: text.trim() }].slice(-200) }, 'Aggiunto alla storia.')) setText('');
  };
  const remove = async (entry: (typeof entries)[number]) => {
    if (entry.type === 'activity') {
      await save({ ...a.followUp, activities: a.followUp.activities.filter((x) => x.id !== entry.id) }, 'Voce eliminata.');
    } else {
      // tolto l'ultimo stato la candidatura non esiste più: si porta via anche appunti e promemoria
      const rest = a.events.filter((e) => e.id !== entry.id);
      if (!rest.length) await app.act('seguito', { key: a.keys[0], data: null, old: a.keys.slice(1) });
      const ok = await app.act('candidatura-togli', { id: entry.id }, 'Voce eliminata.');
      if (ok) go(rest.length ? `candidature/${rest[0]!.id}` : 'candidature');
    }
    setRemoving(null);
  };

  return (
    <section className="panel" aria-labelledby="storia">
      <h2 id="storia">Storia</h2>
      <form className="form" onSubmit={add} aria-label="Aggiungi alla storia">
        <div className="fields">
          <Field label="Cosa è successo">
            <select value={kind} onChange={(e) => setKind(e.target.value as ActivityKind)}>
              {ACTIVITY_KINDS.map((k) => <option key={k} value={k}>{ACTIVITY_LABEL[k]}</option>)}
            </select>
          </Field>
          <Field label={kind === 'interview' ? 'Giorno del colloquio' : 'Quando'}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label="Dettagli (facoltativi)"><textarea rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="row"><button className="small" disabled={saving}><Icon name="plus" size={16} />Aggiungi alla storia</button></div>
      </form>
      <ol className="timeline">
        {entries.map((e) => {
          const label = e.type === 'status' ? STATUS_LABEL[e.status] : ACTIVITY_LABEL[e.kind];
          return (
            <li key={`${e.type}-${e.id}`} className={`is-${e.type}`}>
              <p><strong>{label}</strong> <span className="hint">{day(e.date)}</span></p>
              {e.text && <p className="timeline-text">{e.text}</p>}
              {removing === e.id ? (
                <div className="row">
                  <span>Eliminare questa voce?</span>
                  <button type="button" className="small danger" disabled={saving} onClick={() => { void remove(e); }}>Sì, elimina</button>
                  <button type="button" className="small" autoFocus onClick={() => setRemoving(null)}>Annulla</button>
                </div>
              ) : (
                <button type="button" className="link" onClick={() => setRemoving(e.id)}>Elimina<span className="sr-only">: {label}, {day(e.date)}</span></button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Notes({ a }: { a: Application }) {
  const { save, saving } = useSaveFollowUp(a.keys);
  const [contact, setContact] = useState(a.followUp.contact);
  const [documents, setDocuments] = useState(a.followUp.documents);
  const changed = contact !== a.followUp.contact || documents !== a.followUp.documents;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await save({ ...a.followUp, contact: contact.trim(), documents: documents.trim() }, 'Dettagli salvati.');
  };
  return (
    <section className="panel" aria-labelledby="dettagli">
      <h2 id="dettagli">Contatto e documenti</h2>
      <form className="form" onSubmit={submit}>
        <Field label="Con chi parli"><input maxLength={300} value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
        <Field label="CV e documenti usati" hint="Solo il nome: i file restano da te."><input maxLength={300} value={documents} onChange={(e) => setDocuments(e.target.value)} /></Field>
        <div className="row"><button className="small" disabled={saving || !changed}>Salva</button></div>
      </form>
    </section>
  );
}

function Remove({ a }: { a: Application }) {
  const app = useApp();
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const remove = async () => {
    setWorking(true);
    await app.act('seguito', { key: a.keys[0], data: null, old: a.keys.slice(1) });
    let ok = true;
    // l'evento più vecchio dà l'indirizzo alla scheda: si toglie per ultimo
    for (const e of [...a.events].sort((x, y) => Number(y.id) - Number(x.id))) ok = ok && await app.act('candidatura-togli', { id: e.id }, 'Candidatura eliminata.');
    setWorking(false);
    if (ok) go('candidature');
  };
  return asking ? (
    <div className="row">
      <span>Eliminare la candidatura con storia e appunti?</span>
      <button type="button" className="danger" disabled={working} onClick={() => { void remove(); }}>Sì, elimina</button>
      <button type="button" autoFocus onClick={() => setAsking(false)}>Annulla</button>
    </div>
  ) : (
    <div className="row"><button type="button" className="danger" onClick={() => setAsking(true)}><Icon name="trash" size={16} />Elimina la candidatura</button></div>
  );
}
