// Navigazione tra le pagine. Su schermi larghi è la colonna a sinistra, sul telefono la barra in basso,
// con «Comandi» al centro al posto della barra in alto.
import { useEffect, useState } from 'react';
import { PAGES, ribbonTabs, useCommands, type TabId } from './commands.ts';
import { Dialog } from './Dialog.tsx';
import { Icon } from './icons.tsx';
import { CommandButton, Swatch } from './Ribbon.tsx';
import { useApp } from './store.tsx';
import { useUi } from './ui-state.tsx';

export function Nav() {
  const ui = useUi();
  const current = ui.page === 'annuncio' ? 'annunci' : ui.page;
  const link = (p: (typeof PAGES)[number]) => (
    <a key={p.path} href={`#/${p.path}`} className={p.path === 'report' || p.path === 'fonti' ? 'wide-only' : undefined} aria-current={current === p.path ? 'page' : undefined}>
      <Icon name={p.icon} size={22} /><span>{p.label}</span>
    </a>
  );
  return (
    <nav className="nav" aria-label="Sezioni">
      {PAGES.slice(0, 2).map(link)}
      <button type="button" className="nav-commands" aria-haspopup="dialog" onClick={() => ui.open('sheet')}>
        <span className="nav-orb"><Icon name="command" size={22} /></span><span>Comandi</span>
      </button>
      {PAGES.slice(2).map(link)}
    </nav>
  );
}

export function TopBar() {
  const ui = useUi();
  const app = useApp();
  return (
    <header className="topbar">
      <a className="brand" href="#/oggi"><Icon name="sieve" size={24} />Vaglio</a>
      <button type="button" className="topbar-try" aria-pressed={ui.trialOpen} onClick={() => ui.setTrialOpen(!ui.trialOpen)}>
        <Icon name="flask" size={18} />Prova{app.trying && <span className="dot" aria-label="(prova in corso)" />}
      </button>
      <button type="button" className="icon-button" aria-label="Cerca comandi e annunci" onClick={() => ui.open('palette')}><Icon name="search" size={22} /></button>
    </header>
  );
}

/** Con un annuncio aperto, le azioni più usate stanno sotto il pollice. */
export function ListingStrip() {
  const ui = useUi();
  const commands = useCommands();
  if (ui.page !== 'annuncio' || !commands.has('annuncio-scheda')) return null;
  return (
    <div className="strip" role="region" aria-label="Azioni rapide sull'annuncio">
      {['annuncio-apri', 'annuncio-salva', 'annuncio-inviata'].map((id) => <CommandButton key={id} c={{ ...commands.get(id)!, label: id === 'annuncio-apri' ? 'Apri annuncio' : commands.get(id)!.label }} iconSize={20} />)}
      <button type="button" className="cmd" aria-haspopup="dialog" onClick={() => ui.open('sheet')}><Icon name="dots" size={20} /><span>Altro</span></button>
    </div>
  );
}

export function CommandSheet() {
  const ui = useUi();
  const commands = useCommands();
  const tabs = ribbonTabs(commands);
  const [chosen, setChosen] = useState<TabId>(commands.has('annuncio-scheda') ? 'annuncio' : 'home');
  const current = tabs.find((t) => t.id === chosen) ?? tabs[0]!;
  useEffect(() => { document.querySelector('.sheet .segmented [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [chosen]);
  return (
    <Dialog title="Comandi" className="sheet" onClose={() => ui.open(null)}>
      <div className="segmented" role="group" aria-label="Gruppi di comandi">
        {tabs.map((t) => <button key={t.id} type="button" aria-pressed={t.id === current.id} onClick={() => setChosen(t.id)}>{t.label}</button>)}
      </div>
      <div className="sheet-scroll">
        {current.groups.map((g) => (
          <div key={g.label} className="sheet-group" role="group" aria-label={g.label}>
            <h3>{g.label}</h3>
            <div className={`tiles is-${g.layout}`}>
              {g.ids.map((id) => {
                const c = commands.get(id);
                if (!c) return null;
                if (g.layout === 'swatches') return <Swatch key={id} c={c} />;
                // i comandi che aprono altro chiudono il foglio; le preferenze lasciano vedere l'effetto
                const closes = current.id === 'home' || id === 'prova' || id === 'personalizza' || id.startsWith('prova-') || id.startsWith('disposizione-');
                return <CommandButton key={id} iconSize={20} c={closes ? { ...c, run: () => { ui.open(null); c.run(); } } : c} />;
              })}
            </div>
            {g.ids.map((id) => commands.get(id)).filter((c) => c?.off).slice(0, 2).map((c) => <p key={c!.id} className="hint">{c!.label}: {c!.off}.</p>)}
          </div>
        ))}
        <div className="sheet-group" role="group" aria-label="Altre pagine">
          <h3>Altre pagine</h3>
          <div className="tiles">
            {['vai-report', 'vai-fonti'].map((id) => <CommandButton key={id} iconSize={20} c={commands.get(id)!} />)}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
