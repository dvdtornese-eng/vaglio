import { useState, type FormEvent } from 'react';
import { AGGREGATORS, isAggregator, type Aggregator } from '../../domain/aggregators.ts';
import type { Source } from '../backend.ts';
import { useApp } from '../store.tsx';
import { Empty, Field, when } from '../ui.tsx';

/** I tipi di bacheca che il server sa leggere (vedi public/lib/fonti.php). */
export const SOURCE_KINDS = ['greenhouse', 'lever', 'lever-eu', 'ashby', 'smartrecruiters', 'workable', 'personio', 'teamtailor', 'pinpoint'] as const;
type Kind = (typeof SOURCE_KINDS)[number];

const KIND: Record<Kind, { label: string; url: string; code: string }> = {
  greenhouse: { label: 'Greenhouse', url: 'https://boards.greenhouse.io/acme', code: 'acme' },
  lever: { label: 'Lever', url: 'https://jobs.lever.co/acme', code: 'acme' },
  'lever-eu': { label: 'Lever Europa', url: 'https://jobs.eu.lever.co/acme', code: 'acme' },
  ashby: { label: 'Ashby', url: 'https://jobs.ashbyhq.com/acme', code: 'acme' },
  smartrecruiters: { label: 'SmartRecruiters', url: 'https://careers.smartrecruiters.com/Acme', code: 'Acme' },
  workable: { label: 'Workable', url: 'https://apply.workable.com/acme', code: 'acme' },
  personio: { label: 'Personio', url: 'https://acme.jobs.personio.de', code: 'acme' },
  teamtailor: { label: 'Teamtailor', url: 'https://acme.teamtailor.com/jobs (o il dominio intero, se è proprio)', code: 'acme' },
  pinpoint: { label: 'Pinpoint', url: 'https://acme.pinpointhq.com', code: 'acme' },
};
const kindLabel = (k: string) => (isAggregator(k) ? AGGREGATORS[k].name : KIND[k as Kind]?.label ?? k);

/* ---------- ricerche oltre le bacheche (Adzuna e Jooble, con la chiave della persona) ---------- */

const SERVICES = Object.keys(AGGREGATORS) as Aggregator[];
const RADII = [4, 8, 16, 26, 40, 80]; // gli stessi di public/lib/aggregatori.php
const COUNTRIES: [string, string][] = [
  ['it', 'Italia'], ['at', 'Austria'], ['au', 'Australia'], ['be', 'Belgio'], ['br', 'Brasile'], ['ca', 'Canada'], ['ch', 'Svizzera'], ['de', 'Germania'], ['fr', 'Francia'],
  ['in', 'India'], ['mx', 'Messico'], ['nl', 'Paesi Bassi'], ['nz', 'Nuova Zelanda'], ['pl', 'Polonia'], ['gb', 'Regno Unito'], ['sg', 'Singapore'], ['es', 'Spagna'], ['us', 'Stati Uniti'], ['za', 'Sudafrica'],
];
const SIGNUP: Record<Aggregator, { url: string; where: string; fields: [string, string][] }> = {
  adzuna: { url: 'https://developer.adzuna.com/signup', where: 'developer.adzuna.com', fields: [['appId', 'Application ID'], ['appKey', 'Application key']] },
  jooble: { url: 'https://it.jooble.org/api/about', where: 'it.jooble.org/api/about', fields: [['key', 'Chiave API']] },
};

/** La ricerca salvata, leggibile: «parole» a luogo, entro N km. */
function describeSearch(token: string): string {
  try {
    const r = JSON.parse(token) as { q: string; dove: string; km: number; paese: string };
    const country = r.paese === 'it' ? '' : `, ${COUNTRIES.find((c) => c[0] === r.paese)?.[1] ?? r.paese}`;
    return `«${r.q}»${r.dove ? ` a ${r.dove}` : ''}${r.km ? `, entro ${r.km} km` : ''}${country}`;
  } catch { return token; }
}

function Keys({ service }: { service: Aggregator }) {
  const app = useApp();
  const name = AGGREGATORS[service].name;
  const { url, where, fields } = SIGNUP[service];
  const saved = !!app.server.services?.[service];
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const trimmed = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]));
    if (await app.act('chiavi-salva', { service, ...trimmed }, `Chiavi di ${name} salvate.`)) setValues({});
    setBusy(false);
  };
  if (saved) {
    return (
      <div className="row">
        <span><strong>{name}</strong>: chiavi salvate sul server, non vengono più mostrate.</span>
        <button type="button" onClick={() => app.act('chiavi-togli', { service }, `Chiavi di ${name} tolte.`)}>Togli<span className="sr-only"> le chiavi di {name}</span></button>
      </div>
    );
  }
  return (
    <details>
      <summary>Collega {name}</summary>
      <form className="form" onSubmit={save}>
        <p className="sub">La chiave è gratuita e la richiedi tu su <a href={url} target="_blank" rel="noopener noreferrer">{where}</a>.</p>
        <fieldset className="form" disabled={app.backend.demo || busy}>
          <legend className="sr-only">Chiavi di {name}</legend>
          <div className="fields">
            {fields.map(([id, label]) => (
              <Field key={id} label={`${label} di ${name}`}>
                <input type="password" required minLength={6} maxLength={80} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  value={values[id] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [id]: e.target.value }))} />
              </Field>
            ))}
          </div>
          <div className="row"><button className="primary">{busy ? 'Provo la chiave…' : 'Salva la chiave'}</button></div>
        </fieldset>
      </form>
    </details>
  );
}

function Search() {
  const app = useApp();
  const ready = SERVICES.filter((s) => app.server.services?.[s]);
  const [chosen, setChosen] = useState<Aggregator>('adzuna');
  const [q, setQ] = useState('');
  const [where, setWhere] = useState('');
  const [km, setKm] = useState(0);
  const [country, setCountry] = useState('it');
  const [busy, setBusy] = useState(false);
  const service = ready.includes(chosen) ? chosen : ready[0];

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const search = { q: q.trim(), dove: where.trim(), km: where.trim() ? km : 0, paese: service === 'adzuna' ? country : 'it' };
    const name = `${search.q}${search.dove ? `, ${search.dove}` : ''}`.slice(0, 120);
    if (await app.act('fonte', { kind: service, token: JSON.stringify(search), name, recruiter: false }, 'Ricerca salvata: verrà eseguita alla prossima ricerca.')) { setQ(''); setWhere(''); setKm(0); }
    setBusy(false);
  };

  return (
    <section className="panel" aria-labelledby="oltre">
      <h2 id="oltre">Cerca oltre le bacheche</h2>
      <p>Adzuna e Jooble raccolgono annunci da molti siti. Ciò che trovano è una <strong>pista da verificare</strong>: ne danno solo un estratto e l'annuncio può essere già chiuso.</p>
      <p className="sub">Le parole e il luogo che scrivi qui vengono inviati al servizio scelto. Nient'altro di te.</p>
      {app.backend.demo && <p className="sub">Nella demo non si possono collegare i servizi.</p>}
      {SERVICES.map((s) => <Keys key={s} service={s} />)}
      {service && (
        <form className="form" onSubmit={add}>
          <fieldset className="form" disabled={busy}>
            <legend className="sr-only">Nuova ricerca</legend>
            <div className="fields">
              <Field label="Servizio">
                <select value={service} onChange={(e) => setChosen(e.target.value as Aggregator)}>
                  {ready.map((s) => <option key={s} value={s}>{AGGREGATORS[s].name}</option>)}
                </select>
              </Field>
              <Field label="Parole da cercare" hint="Un ruolo alla volta, per esempio «contabile»">
                <input required value={q} maxLength={120} onChange={(e) => setQ(e.target.value)} />
              </Field>
              <Field label="Luogo" hint={service === 'jooble' ? 'Jooble lo chiede sempre (solo Italia)' : 'Facoltativo'}>
                <input required={service === 'jooble'} value={where} maxLength={120} onChange={(e) => setWhere(e.target.value)} />
              </Field>
              <Field label="Raggio">
                <select value={km} onChange={(e) => setKm(Number(e.target.value))} disabled={!where.trim()}>
                  <option value={0}>Non indicato</option>
                  {RADII.map((r) => <option key={r} value={r}>{r} km</option>)}
                </select>
              </Field>
              {service === 'adzuna' && (
                <Field label="Paese">
                  <select value={country} onChange={(e) => setCountry(e.target.value)}>
                    {COUNTRIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </Field>
              )}
            </div>
            <div className="row"><button className="primary">{busy ? 'Controllo…' : 'Salva la ricerca'}</button></div>
          </fieldset>
        </form>
      )}
    </section>
  );
}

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
        Le bacheche non coprono tutto il web: per allargare c'è la ricerca con Adzuna e Jooble, più sotto. Ogni altro annuncio puoi aggiungerlo con il link o incollando il testo dalla pagina <a href="#/annunci">Annunci</a>.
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

      <Search />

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
        <p className="sub">{isAggregator(source.kind) ? `Ricerca su ${kindLabel(source.kind)}: ${describeSearch(source.token)}` : `${kindLabel(source.kind)}, codice ${source.token}`}</p>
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
      {!isAggregator(source.kind) && (
        <label className="check">
          <input type="checkbox" checked={source.recruiter} onChange={(e) => change({ recruiter: e.target.checked })} />
          <span>È di un selezionatore: datore non identificato<span className="sr-only">: {source.name}</span></span>
        </label>
      )}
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
