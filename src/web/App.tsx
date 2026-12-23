import { useEffect, useRef, type ReactNode } from 'react';
import { useApp } from './store.tsx';
import { go, useUi, UiProvider } from './ui-state.tsx';
import { useCommands, PAGES } from './commands.ts';
import { Ribbon } from './Ribbon.tsx';
import { CommandSheet, ListingStrip, Nav, TopBar } from './Nav.tsx';
import { Palette } from './Palette.tsx';
import { AddDialog, DeleteDialog, HelpDialog } from './Dialogs.tsx';
import { Toasts } from './Toasts.tsx';
import { usePhone } from './phone.ts';
import { TrialBar, TrialPanel } from './TrialPanel.tsx';
import { Oggi } from './views/Oggi.tsx';
import { Opportunita } from './views/Opportunita.tsx';
import { Dettaglio } from './views/Dettaglio.tsx';
import { Candidature } from './views/Candidature.tsx';
import { Reports } from './views/Reports.tsx';
import { Criteri } from './views/Criteri.tsx';
import { Fonti } from './views/Fonti.tsx';

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['TEXTAREA', 'SELECT'].includes(el.tagName) || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes((el as HTMLInputElement).type)));

function useShortcuts() {
  const ui = useUi();
  const commands = useCommands();
  const latest = useRef({ ui, commands });
  latest.current = { ui, commands };
  useEffect(() => {
    let goAt = 0;
    const on = (e: KeyboardEvent) => {
      const { ui, commands } = latest.current;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!ui.dialog || ui.dialog === 'palette') ui.open(ui.dialog ? null : 'palette'); return; }
      if (e.ctrlKey && e.key === 'F1') { e.preventDefault(); ui.setCollapsed(!ui.collapsed); return; }
      if (e.defaultPrevented || ui.dialog || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') { if (ui.trialOpen) ui.setTrialOpen(false); return; }
      if (!ui.singleKeys || typing(e.target)) return;
      const run = (id: string) => { const c = commands.get(id); if (c && !c.off) { e.preventDefault(); c.run(); } };
      if (goAt && Date.now() - goAt < 1500) {
        goAt = 0;
        const page = PAGES.find((p) => p.key === e.key);
        if (page) { e.preventDefault(); go(page.path); }
        return;
      }
      if (e.key === 'g') { goAt = Date.now(); return; }
      if (e.key === '/') { e.preventDefault(); ui.open('palette'); }
      else if (e.key === '?') run('aiuto');
      else if (e.key === 'p') run('prova');
      else if (e.key === 'n') run('aggiungi');
      else if (e.key === 's') run('cerca');
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
}

function Frame() {
  const app = useApp();
  const ui = useUi();
  useShortcuts();
  useEffect(() => {
    const d = document.documentElement;
    d.dataset.theme = app.prefs.theme;
    d.dataset.accent = app.prefs.accent;
    d.dataset.density = app.prefs.density;
  }, [app.prefs]);
  usePhone(app, `${PAGES.find((p) => p.path === (ui.page === 'annuncio' ? 'annunci' : ui.page))!.label} · Vaglio`);

  const views: Record<string, ReactNode> = {
    oggi: <Oggi />, annunci: <Opportunita />, annuncio: <Dettaglio id={ui.arg ?? ''} />, candidature: <Candidature />,
    report: <Reports id={ui.arg} />, criteri: <Criteri section={ui.arg} />, fonti: <Fonti />,
  };
  const strip = ui.page === 'annuncio' && app.opportunities.some((o) => o.id === ui.arg);
  return (
    <div className={['shell', ui.trialOpen && 'has-trial', ui.collapsed && 'is-collapsed', strip && 'has-strip'].filter(Boolean).join(' ')}>
      <a className="skip" href="#contenuto" onClick={(e) => { e.preventDefault(); document.getElementById('contenuto')?.focus(); }}>Vai al contenuto</a>
      <Ribbon />
      <TopBar />
      <Nav />
      <div className="workspace">
        {app.backend.demo && <aside className="demo-note" aria-label="Modalità demo">Demo: aziende, annunci e tragitti sono inventati. Niente viene salvato.</aside>}
        <TrialBar />
        <main id="contenuto" className="content" tabIndex={-1}>
          {views[ui.page]}
        </main>
        <footer className="credits">
          <p>Orari dei mezzi da <a href="https://transitous.org/sources/" target="_blank" rel="noopener noreferrer">Transitous e le sue fonti</a>. Dati delle mappe © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">i collaboratori di OpenStreetMap</a>.</p>
        </footer>
      </div>
      {ui.trialOpen && <TrialPanel />}
      <ListingStrip />
      <Toasts />
      <p className="sr-only" role="status">{ui.said}</p>
      {ui.dialog === 'palette' && <Palette />}
      {ui.dialog === 'help' && <HelpDialog />}
      {ui.dialog === 'add' && <AddDialog />}
      {ui.dialog === 'delete' && <DeleteDialog />}
      {ui.dialog === 'sheet' && <CommandSheet />}
    </div>
  );
}

export const Shell = () => <UiProvider><Frame /></UiProvider>;
