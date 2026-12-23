import { useState, type FormEvent } from 'react';
import type { Source } from '../backend.ts';
import { useApp } from '../store.tsx';
import { Empty, Field, when } from '../ui.tsx';

/** I tipi di bacheca che il server sa leggere (vedi public/lib/fonti.php). */
export const SOURCE_KINDS = ['greenhouse', 'lever', 'lever-eu', 'ashby', 'smartrecruiters'] as const;
type Kind = (typeof SOURCE_KINDS)[number];

const KIND: Record<Kind, { label: string; url: string; code: string }> = {
  greenhouse: { label: 'Greenhouse', url: 'https://boards.greenhouse.io/acme', code: 'acme' },
  lever: { label: 'Lever', url: 'https://jobs.lever.co/acme', code: 'acme' },
  'lever-eu': { label: 'Lever Europa', url: 'https://jobs.eu.lever.co/acme', code: 'acme' },
  ashby: { label: 'Ashby', url: 'https://jobs.ashbyhq.com/acme', code: 'acme' },
  smartrecruiters: { label: 'SmartRecruiters', url: 'https://careers.smartrecruiters.com/Acme', code: 'Acme' },
};
const kindLabel = (k: string) => KIND[k as Kind]?.label ?? k;

export function Fonti() {
  const app = useApp();
  const demo = app.backend.demo;
  const [kind, setKind] = useState<Kind>('greenhouse');
  const [token, setToken] = useState('');
  const [name, setName] = useState('');
  const [recruiter, setRecruiter] = useState(false);
  const [adding, setAdding] = useState(false);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setAdding(true);
    const ok = await app.act('fonte', { kind, token: token.trim(), name: name.trim(), recruiter }, 'Fonte aggiunta: verrà letta alla prossima ricerca.');
    setAdding(false);
    if (ok) { setToken(''); setName(''); setRecruiter(false); }
  };

  return (
    <>
      <div className="page-head"><h1>Fonti</h1></div>
      <p>Vaglio legge le bacheche di lavoro pubbliche dei datori che scegli tu, le stesse da cui ci si candida.</p>
      <p className="sub">
        Non cerca su tutto il web: ciò che non sta in queste bacheche non viene trovato. Gli altri annunci puoi aggiungerli con il link o incollando il testo dalla pagina <a href="#/annunci">Annunci</a>.
      </p>
      <p className="sub">
        Per i tragitti Vaglio usa gli orari di <a href="https://transitous.org/sources/" target="_blank" rel="noopener noreferrer">Transitous e delle sue fonti</a> e i dati delle mappe © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">i collaboratori di OpenStreetMap</a>.
      </p>

      <section className="panel" aria-labelledby="nuova-fonte">
        <h2 id="nuova-fonte">Aggiungi una bacheca</h2>
        {demo && <p className="sub">Nella demo non si possono aggiungere fonti: serve un server che legga la bacheca.</p>}
        <details>
          <summary>Dove trovo il codice</summary>
          <p>Apri la pagina «lavora con noi» dell'azienda e guarda l'indirizzo dell'elenco delle posizioni. Il codice è di solito la parte subito dopo il nome del servizio.</p>
          <div className="scroll">
            <table>
              <thead><tr><th scope="col">Tipo</th><th scope="col">Esempio di indirizzo</th><th scope="col">Codice</th></tr></thead>
              <tbody>
                {SOURCE_KINDS.map((k) => <tr key={k}><th scope="row">{KIND[k].label}</th><td>{KIND[k].url}</td><td><strong>{KIND[k].code}</strong></td></tr>)}
              </tbody>
            </table>
          </div>
        </details>
        <form className="form" onSubmit={add}>
          <fieldset className="form" disabled={demo || adding}>
            <legend className="sr-only">Dati della bacheca</legend>
            <div className="fields">
              <Field label="Tipo di bacheca">
                <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                  {SOURCE_KINDS.map((k) => <option key={k} value={k}>{KIND[k].label}</option>)}
                </select>
              </Field>
              <Field label="Codice" hint={`Per esempio «${KIND[kind].code}» da ${KIND[kind].url}`}>
                <input required value={token} maxLength={80} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  pattern="[A-Za-z0-9][A-Za-z0-9._\-]*" title="Solo il codice, senza indirizzo né spazi" onChange={(e) => setToken(e.target.value)} />
              </Field>
              <Field label="Nome da mostrare">
                <input required value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
              </Field>
            </div>
            <label className="check">
              <input type="checkbox" checked={recruiter} onChange={(e) => setRecruiter(e.target.checked)} />
              <span>È la bacheca di un selezionatore: il datore vero non è indicato</span>
            </label>
            <div className="row"><button className="primary">{adding ? 'Controllo la bacheca…' : 'Aggiungi'}</button></div>
          </fieldset>
        </form>
      </section>

      <h2>Le tue fonti</h2>
      {app.server.sources.length === 0
        ? <Empty title="Nessuna fonte"><p>Aggiungi la bacheca di un'azienda che ti interessa: si salva solo se risponde.</p></Empty>
        : <div className="stack">{app.server.sources.map((s) => <SourceRow key={s.id} source={s} />)}</div>}
    </>
  );
}

function SourceRow({ source }: { source: Source }) {
  const app = useApp();
  const [asking, setAsking] = useState(false);
  const change = (patch: { enabled?: boolean; recruiter?: boolean }) =>
    app.act('fonte-modifica', { id: source.id, enabled: source.enabled, recruiter: source.recruiter, ...patch });
  return (
    <article className="panel">
      <div>
        <h3>{source.name}</h3>
        <p className="sub">{kindLabel(source.kind)}, codice {source.token}</p>
      </div>
      <div className="tags">
        <span className={`mark ${source.result === 'ok' ? 'mark-confirmed' : source.result === 'errore' ? 'mark-excluded' : ''}`}>
          {source.result === 'ok' ? 'Letta correttamente' : source.result === 'errore' ? 'Lettura non riuscita' : 'Mai controllata'}
        </span>
        {!source.enabled && <span className="tag">Disattivata</span>}
      </div>
      <p className="hint">Ultimo controllo: {when(source.checkedAt, app.settings.schedule.timezone)}{source.message ? `. ${source.message}` : ''}</p>
      <label className="check">
        <input type="checkbox" checked={source.enabled} onChange={(e) => change({ enabled: e.target.checked })} />
        <span>Controllala durante le ricerche<span className="sr-only">: {source.name}</span></span>
      </label>
      <label className="check">
        <input type="checkbox" checked={source.recruiter} onChange={(e) => change({ recruiter: e.target.checked })} />
        <span>È di un selezionatore: datore non identificato<span className="sr-only">: {source.name}</span></span>
      </label>
      {asking ? (
        <div className="row" role="group" aria-label={`Conferma eliminazione di ${source.name}`}>
          <span>Eliminare questa fonte? Gli annunci già trovati restano.</span>
          <button type="button" className="danger" onClick={() => app.act('fonte-togli', { id: source.id }, 'Fonte eliminata.')}>Sì, elimina</button>
          <button type="button" autoFocus onClick={() => setAsking(false)}>Annulla</button>
        </div>
      ) : (
        <div className="row">
          <button type="button" className="danger" disabled={app.backend.demo} onClick={() => setAsking(true)}>Elimina<span className="sr-only"> {source.name}</span></button>
          {app.backend.demo && <span className="hint">Non disponibile nella demo.</span>}
        </div>
      )}
    </article>
  );
}
