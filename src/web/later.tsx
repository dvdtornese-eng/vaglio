// Le pagine che non servono all'apertura si scaricano dopo: il telefono mostra prima la pagina Oggi.
// Appena il browser è libero si scaricano tutte, così al tocco sono già pronte.
import { lazy, useState, type ComponentType } from 'react';

const waiting: (() => void)[] = [];

export function later<P extends object>(load: () => Promise<ComponentType<P>>) {
  let ready: ComponentType<P> | undefined;
  const get = () => load().then((c) => (ready = c));
  const Lazy = lazy(() => get().then((c) => ({ default: c }), () => ({ default: Missing as ComponentType<P> })));
  waiting.push(() => { get().catch(() => {}); });
  return function Later(props: P) {
    // scelto una volta sola: cambiare tipo a pagina aperta la farebbe ripartire da capo
    const [View] = useState<ComponentType<P>>(() => ready ?? (Lazy as unknown as ComponentType<P>));
    return <View {...props} />;
  };
}

/** Il pezzo non è arrivato: senza rete, oppure nel frattempo è uscita una versione nuova. */
function Missing() {
  return (
    <div className="empty" role="alert">
      <p className="empty-title">Questa pagina non si è scaricata</p>
      <p>Controlla la connessione e ricarica.</p>
      <button type="button" className="primary" onClick={() => location.reload()}>Ricarica</button>
    </div>
  );
}

export function preloadViews() {
  const run = () => waiting.forEach((w) => w());
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1200); // Safari non ha requestIdleCallback
}
