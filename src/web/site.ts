// Ciò che riguarda il sito che ospita l'app e il dispositivo: uscire, tornare al sito, installare.
import type { Command } from './commands.ts';
import { installed } from './phone.ts';
import type { App } from './store.tsx';

interface InstallPrompt extends Event { prompt(): Promise<unknown> }
// il browser offre l'installazione una volta, presto: la si tiene da parte
let pending: InstallPrompt | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pending = e as InstallPrompt; });
  window.addEventListener('appinstalled', () => { pending = null; });
}

function install(app: App): void {
  if (pending) { const p = pending; pending = null; void p.prompt(); return; }
  app.notify({
    kind: 'ok',
    text: /iPhone|iPad|iPod/.test(navigator.userAgent)
      ? 'Su iPhone e iPad: tocca Condividi, poi «Aggiungi alla schermata Home».'
      : 'Apri il menu del browser e scegli «Installa» o «Aggiungi alla schermata Home».',
  });
}

async function leave(app: App): Promise<void> {
  try {
    if (app.server.standalone) await app.backend.post('esci');
    else {
      // l'accesso è del sito: si chiude dalla sua porta
      const res = await fetch('/api/esci.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csrf: app.server.csrf }) });
      if (!res.ok) throw new Error(String(res.status));
    }
    location.assign(app.server.standalone ? location.pathname : '/');
  } catch {
    app.notify({ kind: 'error', text: 'Non riesco a uscire: controlla la connessione e riprova.' });
  }
}

export function siteCommands(app: App): Command[] {
  const demo = app.backend.demo;
  const all: Command[] = [
    { id: 'installa', label: 'Installa app', long: 'Installa Vaglio su questo dispositivo', icon: 'download', tags: 'schermata home applicazione', off: installed() ? 'È già installata' : undefined, run: () => install(app) },
    { id: 'esci', label: 'Esci', long: 'Esci dal tuo account', icon: 'cross', tags: 'logout disconnetti account', off: demo ? 'Nella demo non c’è un account' : undefined, run: () => { void leave(app); } },
  ];
  // chi ha un account limitato a questa app non ha un sito a cui tornare
  if (!demo && !app.server.standalone && !app.server.confined) {
    all.push({ id: 'sito', label: 'Torna al sito', icon: 'open', tags: 'tornil uscita indietro', run: () => location.assign('/') });
  }
  return all;
}
