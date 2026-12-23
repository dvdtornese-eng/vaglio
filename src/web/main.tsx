import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque/standard.css';
import '@fontsource-variable/atkinson-hyperlegible-next';
import './styles.css';
import './themes.css';
import './ribbon.css';
import './dashboard.css';
import './widgets/widgets.css';
// fogli di pagine che si scaricano dopo: caricati qui perché phone.css resti l'ultimo
import './candidature.css';
import './report.css';
import './list.css';
import './bars.css';
import { httpBackend, type Backend, type ServerState } from './backend.ts';
import { demoBackend } from './demo.ts';
import { AppProvider } from './store.tsx';
import { Shell } from './App.tsx';
// per ultimo: corregge per il dito e lo schermo piccolo quello che viene prima
import './phone.css';

// Dal link pubblico del sito che la ospita (/p/…) il server non dà niente a nessuno: si mostra la demo, con dati inventati.
const demo = new URLSearchParams(location.search).has('demo') || location.pathname.startsWith('/p/');

function Root() {
  const [backend] = useState<Backend>(() => (demo ? demoBackend() : httpBackend()));
  const [state, setState] = useState<ServerState | null>(null);
  const [error, setError] = useState('');
  const load = () => backend.state().then((s) => { setError(''); setState(s); }).catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);

  const enter = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get('password');
    try { await backend.post(state!.setup ? 'configura' : 'entra', { password }); await load(); }
    catch (err) { setError((err as Error).message); }
  };

  if (state?.authenticated) return <AppProvider backend={backend} initial={state}><Shell /></AppProvider>;
  return (
    <main className="gate">
      <h1>Vaglio</h1>
      {state && !state.authenticated ? (
        <form onSubmit={enter}>
          <label className="field">
            <span className="field-label">{state.setup ? 'Scegli una password (almeno 10 caratteri)' : 'Password'}</span>
            <input type="password" name="password" required minLength={state.setup ? 10 : 1} autoComplete={state.setup ? 'new-password' : 'current-password'} />
          </label>
          <button className="primary">{state.setup ? 'Crea password ed entra' : 'Entra'}</button>
        </form>
      ) : !error && <p>Carico…</p>}
      {error && <p className="callout is-error" role="alert">{error}</p>}
      {error && !state && <button type="button" onClick={load}>Riprova</button>}
    </main>
  );
}

// i file dell'app restano sul telefono: dalla seconda volta si apre subito (public/sw.js)
if (import.meta.env.PROD && !demo && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js').catch(() => {});

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
