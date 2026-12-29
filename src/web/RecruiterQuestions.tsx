// Le domande da fare quando mancano dettagli: si scelgono, si copia il messaggio, si annota la risposta.
// La risposta strutturata corregge l'annuncio, che viene rigiudicato con le stesse regole.
import { useState, type FormEvent } from 'react';
import type { Answer, FollowUp } from '../domain/applications.ts';
import { effectiveEmployer } from '../domain/assess.ts';
import {
  CONTRACT_ANSWERS, answerToOverrides, languageOf, questionsFor, questionsMessage,
  type AnswerValue, type Language, type Question,
} from '../domain/questions.ts';
import type { Opportunity } from '../domain/types.ts';
import { newId, useApplications, useListingFollowUp, useSaveFollowUp } from './followup.ts';
import { useApp } from './store.tsx';
import { Field, day } from './ui.tsx';
import { MessageBox } from './MessageBox.tsx';
import './candidature.css';

export function RecruiterQuestions({ o }: { o: Opportunity }) {
  const app = useApp();
  const { today } = useApplications();
  const { keys, followUp } = useListingFollowUp(o);
  const { save, saving } = useSaveFollowUp(keys);
  const answered = new Set(followUp.answers.filter((a) => a.state === 'answered').map((a) => a.id));
  const questions = questionsFor(o, app.settings).filter((q) => !answered.has(q.id));
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [lang, setLang] = useState<Language>(() => languageOf(o.listing.description));
  const [answering, setAnswering] = useState<string | null>(null);
  const isPicked = (q: Question) => picked[q.id] ?? q.essential;
  const chosen = questions.filter(isPicked);
  const message = chosen.length ? questionsMessage({ title: o.listing.title, employer: effectiveEmployer(o), name: app.settings.profile.displayName, lang }, chosen) : '';
  const missing = questions.filter((q) => q.essential).length;

  const record = (id: string, question: string, state: Answer['state'], answer = ''): Answer => ({ id, question, state, date: today, answer });
  const withAnswers = (entries: Answer[]): FollowUp['answers'] => [...followUp.answers.filter((a) => !entries.some((e) => e.id === a.id)), ...entries].slice(-60);

  const sent = () => save({
    ...followUp,
    activities: [...followUp.activities, { id: newId(), kind: 'message' as const, date: today, text: `Domande al recruiter: ${chosen.map((q) => q.topic.toLowerCase()).join(', ')}` }].slice(-200),
    answers: withAnswers(chosen.map((q) => record(q.id, q.text.it, 'asked'))),
  }, 'Segnato: domande mandate da te.');

  return (
    <section className="panel" aria-labelledby="domande">
      <h2 id="domande">Domande da fare al recruiter</h2>
      <p className="sub">
        {missing === 0 ? "Ai tuoi criteri non manca niente di decisivo. Queste sono facoltative." : missing === 1 ? "Manca un'informazione che i tuoi criteri giudicano." : `Mancano ${missing} informazioni che i tuoi criteri giudicano.`}
        {' '}Vaglio prepara il testo: lo mandi tu.
      </p>

      <ul className="questions">
        {questions.map((q) => {
          const asked = followUp.answers.find((a) => a.id === q.id && a.state === 'asked');
          return (
            <li key={q.id} className={q.essential ? 'is-essential' : undefined}>
              <label className="check">
                <input type="checkbox" checked={isPicked(q)} onChange={(e) => setPicked({ ...picked, [q.id]: e.target.checked })} />
                <span>
                  <strong>{q.topic}</strong>{q.essential && <span className="tag tag-ask">Manca</span>}{asked && <span className="tag">Chiesto il {day(asked.date)}</span>}
                  <span className="hint">{q.why}</span>
                </span>
              </label>
              {answering === q.id ? (
                <AnswerForm
                  q={q} busy={saving} onCancel={() => setAnswering(null)}
                  onSave={async (value) => {
                    let summary = value.value?.trim() ?? '';
                    let overrides = null;
                    if (q.field && !(q.field === 'open' && summary !== 'yes')) {
                      const r = answerToOverrides(o.overrides, q.field, value, new Date().toISOString());
                      if ('error' in r) return r.error;
                      ({ summary, overrides } = r);
                    }
                    if (!summary) return 'Scrivi la risposta.';
                    const ok = await save({
                      ...followUp,
                      activities: [...followUp.activities, { id: newId(), kind: 'reply' as const, date: today, text: `${q.topic}: ${summary}` }].slice(-200),
                      answers: withAnswers([record(q.id, q.text.it, 'answered', summary)]),
                    }, 'Risposta annotata.');
                    if (ok && overrides) await app.act('correggi', { id: o.id, overrides, verifiedNow: q.field === 'open' }, 'Risposta annotata: annuncio rivalutato.');
                    if (ok) setAnswering(null);
                    return ok ? '' : "Non salvata: il motivo è nell'avviso in basso.";
                  }}
                />
              ) : (
                <button type="button" className="link" onClick={() => setAnswering(q.id)}>Segna la risposta<span className="sr-only">: {q.topic}</span></button>
              )}
            </li>
          );
        })}
      </ul>

      <div className="row">
        <div className="segmented" role="group" aria-label="Lingua del messaggio">
          <button type="button" aria-pressed={lang === 'it'} onClick={() => setLang('it')}>Italiano</button>
          <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>Inglese</button>
        </div>
      </div>
      {message ? (
        <MessageBox key={message} label="Messaggio con le domande scelte" text={message}>
          <button type="button" disabled={saving} onClick={() => { void sent(); }}>L'ho mandato</button>
        </MessageBox>
      ) : <p className="hint">Scegli almeno una domanda per avere il messaggio.</p>}

      {followUp.answers.some((a) => a.state === 'answered') && (
        <div>
          <h3>Risposte ricevute</h3>
          <ul className="history">
            {followUp.answers.filter((a) => a.state === 'answered').map((a) => (
              <li key={a.id}>
                <p><strong>{a.answer}</strong></p>
                <p className="hint">{a.question} ({day(a.date)})</p>
                <button type="button" className="link" disabled={saving} onClick={() => { void save({ ...followUp, answers: followUp.answers.filter((x) => x.id !== a.id) }, 'Risposta rimossa dall’elenco.'); }}>
                  Togli<span className="sr-only">: {a.question}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function AnswerForm({ q, busy, onSave, onCancel }: { q: Question; busy: boolean; onSave: (v: AnswerValue) => Promise<string>; onCancel: () => void }) {
  const [v, setV] = useState<AnswerValue>({});
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(await onSave(v));
  };
  return (
    <form className="form answer" onSubmit={submit} noValidate aria-label={`Risposta: ${q.topic}`}>
      {q.field === 'salary' ? (
        <div className="fields">
          <Field label="Minimo annuo lordo"><input inputMode="numeric" autoFocus value={v.min ?? ''} onChange={(e) => setV({ ...v, min: e.target.value })} /></Field>
          <Field label="Massimo annuo lordo"><input inputMode="numeric" value={v.max ?? ''} onChange={(e) => setV({ ...v, max: e.target.value })} /></Field>
        </div>
      ) : q.field === 'contract' ? (
        <Field label="Contratto">
          <select autoFocus value={v.value ?? ''} onChange={(e) => setV({ value: e.target.value })}>
            <option value="">Scegli</option>
            {CONTRACT_ANSWERS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
      ) : q.field === 'officeDays' ? (
        <Field label="Giorni in ufficio a settimana"><input type="number" inputMode="numeric" min={0} max={7} autoFocus value={v.value ?? ''} onChange={(e) => setV({ value: e.target.value })} /></Field>
      ) : q.field === 'open' ? (
        <Field label="È ancora aperta?" hint="Se è chiusa, poi sposta la candidatura in «Archiviata».">
          <select autoFocus value={v.value ?? ''} onChange={(e) => setV({ value: e.target.value })}>
            <option value="">Scegli</option>
            <option value="yes">Sì, è aperta</option>
            <option value="No, è chiusa">No, è chiusa</option>
          </select>
        </Field>
      ) : (
        <Field label="Cosa ti hanno risposto"><input autoFocus maxLength={q.field ? 200 : 1000} value={v.value ?? ''} onChange={(e) => setV({ value: e.target.value })} /></Field>
      )}
      {error && <p className="callout is-error" role="alert">{error}</p>}
      <div className="row">
        <button className="primary small" disabled={busy}>Salva la risposta</button>
        <button type="button" className="small" onClick={onCancel}>Annulla</button>
      </div>
    </form>
  );
}
