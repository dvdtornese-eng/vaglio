// Gli avvisi restano in vista ovunque sei sulla pagina. Quelli riusciti se ne vanno da soli, gli errori no.
import { useEffect, useState } from 'react';
import { Icon } from './icons.tsx';
import { useApp, type Notice } from './store.tsx';

function Toast({ notice }: { notice: Notice }) {
  const app = useApp();
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (notice.kind === 'error' || held) return;
    const t = setTimeout(app.dismiss, notice.action ? 12_000 : 6000);
    return () => clearTimeout(t);
  }, [notice.id, held]);
  return (
    <div className={`toast is-${notice.kind}`} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <Icon name={notice.kind === 'ok' ? 'check' : 'question'} />
      <span className="toast-text">{notice.text}</span>
      {notice.action && <button type="button" className="toast-action" onClick={notice.action.run}>{notice.action.label}</button>}
      {/* dalla schermata Home non c'è il tasto «ricarica» del browser */}
      {!notice.action && /ricarica la pagina/i.test(notice.text) && <button type="button" className="toast-action" onClick={() => location.reload()}>Ricarica</button>}
      <button type="button" className="icon-button" aria-label="Chiudi l'avviso" onClick={app.dismiss}><Icon name="cross" size={16} /></button>
    </div>
  );
}

export function Toasts() {
  const { notice, busy, cancelSearch } = useApp();
  return (
    <div className="toasts">
      {busy && (
        <div className="toast is-busy" role="status">
          <span className="spinner" aria-hidden="true" />
          <span className="toast-text">{busy}…</span>
          <button type="button" className="toast-action" onClick={cancelSearch}>Interrompi</button>
        </div>
      )}
      <div role="status">{notice?.kind === 'ok' && <Toast key={notice.id} notice={notice} />}</div>
      <div role="alert">{notice?.kind === 'error' && <Toast key={notice.id} notice={notice} />}</div>
    </div>
  );
}
