import { Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useApp } from './store.tsx';
import { go, useUi, UiProvider } from './ui-state.tsx';
import { useCommands, viewCommand, PAGES } from './commands.ts';
import { Bars } from './Bars.tsx';
import { Ribbon } from './Ribbon.tsx';
import { CommandSheet, FullScreenExit, ListingStrip, Nav, TopBar } from './Nav.tsx';
import { Palette } from './Palette.tsx';
import { AddDialog, DeleteDialog, HelpDialog } from './Dialogs.tsx';
import { Toasts } from './Toasts.tsx';
import { usePhone } from './phone.ts';
import { isFullScreen, setFullScreen } from './screen.ts';
import { later, preloadViews } from './later.tsx';
import { TrialBar, TrialPanel } from './TrialPanel.tsx';
import { Oggi } from './views/Oggi.tsx';
import { Opportunita } from './views/Opportunita.tsx';

const Dettaglio = later(() => import('./views/Dettaglio.tsx').then((m) => m.Dettaglio));
const Candidature = later(() => import('./views/Candidature.tsx').then((m) => m.Candidature));
const Reports = later(() => import('./views/Reports.tsx').then((m) => m.Reports));
const Criteri = later(() => import('./views/Criteri.tsx').then((m) => m.Criteri));
const Fonti = later(() => import('./views/Fonti.tsx').then((m) => m.Fonti));
const Gallery = later(() => import('./views/Gallery.tsx').then((m) => m.Gallery));
const WidgetDialog = later(() => import('./views/Gallery.tsx').then((m) => m.WidgetDialog));

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['TEXTAREA', 'SELECT'].includes(el.tagName) || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range'].includes((el as HTMLInputElement).type)));

/** Finestre in cui Annulla e Ripeti restano utili: non quelle dove si sta compilando qualcosa. */
const UNDO_DIALOGS = [null, 'sheet', 'gallery', 'widget'];

function useShortcuts() {
  const app = useApp();
  const ui = useUi();
  const commands = useCommands();
  const latest = useRef({ app, ui, commands });
  latest.current = { app, ui, commands };
  useEffect(() => {
    let goAt = 0;
    const on = (e: KeyboardEvent) => {
      const { app, ui, commands } = latest.current;
      const run = (id: string) => { const c = commands.get(id); if (c && !c.off) { e.preventDefault(); c.run(); } };
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'k') { e.preventDefault(); if (!ui.dialog || ui.dialog === 'palette') ui.open(ui.dialog ? null : 'palette'); return; }
      if (e.ctrlKey && e.key === 'F1') { e.preventDefault(); ui.setCollapsed(!ui.collapsed); return; }
      // Annulla e Ripeti; dentro un campo restano quelli del testo
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'z' || (key === 'y' && e.ctrlKey))) {
        if (typing(e.target) || !UNDO_DIALOGS.includes(ui.dialog)) return;
        e.preventDefault();
        run(key === 'y' || e.shiftKey ? 'ripeti' : 'annulla');
        return;
      }
      if (e.defaultPrevented || ui.dialog || e.ctrlKey || e.metaKey || e.altKey) return;
      // un menu aperto si prende i suoi tasti, Esc compreso
      if (document.querySelector('[popover]:popover-open')) return;
      if (e.key === 'Escape') {
        if (ui.trialOpen) ui.setTrialOpen(false);
        else if (isFullScreen()) void setFullScreen(false);
        return;
      }
      if (!ui.singleKeys || typing(e.target)) return;
      if (goAt && Date.now() - goAt < 1500) {
        goAt = 0;
        const page = PAGES.find((p) => p.key === e.key);
        if (page) { e.preventDefault(); go(page.path); }
        return;
      }
      if (e.key === 'g') { goAt = Date.now(); return; }
      if (e.key === '/') { e.preventDefault(); ui.open('palette'); }
      else if (/^[1-9]$/.test(e.key)) { const view = app.prefs.views[Number(e.key) - 1]; if (view) run(viewCommand(view.id)); }
      else if (e.key === '?') run('aiuto');
      else if (e.key === 'p') run('prova');
      else if (e.key === 'n') run('aggiungi');
      else if (e.key === 's') run('cerca');
      else if (e.key === 'f') run('schermo-intero');
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
}

/** L'aspetto scelto passa alla radice della pagina: le regole stanno in themes.css. */
function useAppearance() {
  const { prefs } = useApp();
  useLayoutEffect(() => {
    const d = document.documentElement;
    d.dataset.theme = prefs.theme;
    d.dataset.accent = prefs.accent;
    d.dataset.background = prefs.background;
    d.dataset.density = prefs.density;
    d.dataset.text = prefs.textSize;
    d.dataset.corners = prefs.corners;
    d.dataset.ribbon = prefs.ribbon;
    // con la CSP gli stili si toccano solo da qui, proprietà per proprietà
    d.style.setProperty('--hue', String(prefs.hue));
  }, [prefs]);
}

function Frame() {
  const app = useApp();
  const ui = useUi();
  useShortcuts();
  useAppearance();
  useEffect(preloadViews, []);
  usePhone(app, `${PAGES.find((p) => p.path === (ui.page === 'annuncio' ? 'annunci' : ui.page))!.label} · Vaglio`);

  const views: Record<string, ReactNode> = {
    oggi: <Oggi />, annunci: <Opportunita />, annuncio: <Dettaglio id={ui.arg ?? ''} />, candidature: <Candidature id={ui.arg} />,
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
          <Suspense fallback={<p className="sub" role="status">Carico…</p>}>{views[ui.page]}</Suspense>
        </main>
        <footer className="credits">
          <p>Orari dei mezzi da <a href="https://transitous.org/sources/" target="_blank" rel="noopener noreferrer">Transitous e le sue fonti</a>. Dati delle mappe © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">i collaboratori di OpenStreetMap</a>.</p>
        </footer>
      </div>
      {ui.trialOpen && <TrialPanel />}
      <ListingStrip />
      <FullScreenExit />
      <Bars />
      <Toasts />
      <p className="sr-only" role="status">{ui.said}</p>
      {ui.dialog === 'palette' && <Palette />}
      {ui.dialog === 'help' && <HelpDialog />}
      {ui.dialog === 'add' && <AddDialog />}
      {ui.dialog === 'delete' && <DeleteDialog />}
      {ui.dialog === 'sheet' && <CommandSheet />}
      {ui.dialog === 'gallery' && <Suspense><Gallery /></Suspense>}
      {ui.dialog === 'widget' && <Suspense><WidgetDialog /></Suspense>}
    </div>
  );
}

export const Shell = () => <UiProvider><Frame /></UiProvider>;
