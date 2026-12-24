import { useState, type FormEvent } from 'react';
import { Dialog } from './Dialog.tsx';
import { useApp } from './store.tsx';
import { Field } from './ui.tsx';
import { go, useUi } from './ui-state.tsx';

export function AddDialog() {
  const app = useApp();
  const ui = useUi();
  const [mode, setMode] = useState<'link' | 'testo'>('link');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const get = (k: string) => String(data.get(k) ?? '').trim();
    setSending(true);
    setFailed(false);
    const ok = mode === 'link'
      ? await app.act('importa-link', { url: get('url') }, 'Annuncio aggiunto.')
      : await app.act('importa-testo', { title: get('title'), employer: get('employer'), location: get('location'), url: get('url'), description: get('description') }, 'Annuncio aggiunto. Conferma tu che è ancora aperto, dalla sua scheda.');
    setSending(false);
    if (ok) ui.open(null); else setFailed(true);
  };

  return (
    <Dialog title="Aggiungi un annuncio" className="drawer" onClose={() => ui.open(null)}>
      <div className="segmented" role="group" aria-label="Come aggiungerlo">
        <button type="button" aria-pressed={mode === 'link'} onClick={() => { setMode('link'); setFailed(false); }}>Con il link</button>
        <button type="button" aria-pressed={mode === 'testo'} onClick={() => { setMode('testo'); setFailed(false); }}>Incollando il testo</button>
      </div>
      <form key={mode} className="form" onSubmit={submit}>
        {mode === 'link' ? (
          <Field label="Link all'annuncio" hint="Se la pagina non si lascia leggere, incolla il testo.">
            <input data-autofocus type="url" name="url" required maxLength={2000} placeholder="https://" />
          </Field>
        ) : (
          <>
            <div className="fields">
              <Field label="Ruolo"><input name="title" required maxLength={300} /></Field>
              <Field label="Datore (facoltativo)"><input name="employer" maxLength={200} /></Field>
              <Field label="Sede (facoltativa)"><input name="location" maxLength={200} /></Field>
              <Field label="Link (facoltativo)"><input type="url" name="url" maxLength={2000} pattern="[hH][tT][tT][pP][sS]?://.+" placeholder="https://" /></Field>
            </div>
            <Field label="Testo dell'annuncio"><textarea name="description" required maxLength={20000} rows={8} /></Field>
          </>
        )}
        {failed && <p className="callout is-error" role="alert">Annuncio non aggiunto. {app.notice?.kind === 'error' ? app.notice.text : ''}</p>}
        <div className="row"><button type="submit" className="primary" disabled={sending}>{sending ? 'Aggiungo…' : 'Aggiungi'}</button></div>
      </form>
    </Dialog>
  );
}

export function DeleteDialog() {
  const app = useApp();
  const ui = useUi();
  const [sending, setSending] = useState(false);
  const o = app.opportunities.find((x) => x.id === ui.selectedId);
  if (!o) return null;
  const remove = async () => {
    setSending(true);
    const ok = await app.act('annuncio-togli', { id: o.id }, `Annuncio tolto: ${o.listing.title}`);
    setSending(false);
    ui.open(null);
    if (ok) { ui.select(null); if (ui.page === 'annuncio') go('annunci'); }
  };
  return (
    <Dialog title="Eliminare l'annuncio?" alert onClose={() => ui.open(null)}>
      <p><strong>{o.listing.title}</strong></p>
      <p>Perdi anche le correzioni. Se la fonte lo pubblica ancora, una nuova ricerca può riportarlo.</p>
      <div className="row">
        <button type="button" className="danger" disabled={sending} onClick={() => { void remove(); }}>Sì, eliminalo</button>
        <button type="button" data-autofocus onClick={() => ui.open(null)}>Tienilo</button>
      </div>
    </Dialog>
  );
}

const KEYS: [string[], string][] = [
  [['Ctrl', 'K'], 'Cerca comandi, pagine e annunci (su Mac: ⌘ K)'],
  [['Ctrl', 'Z'], 'Annulla l’ultima modifica a pagina e aspetto (su Mac: ⌘ Z)'],
  [['Ctrl', 'Y'], 'Ripeti (anche Ctrl Maiusc Z)'],
  [['Ctrl', 'F1'], 'Apri o riduci la barra dei comandi'],
  [['Maiusc', 'F10'], 'Su un comando della barra: fissalo nella barra rapida (o tasto destro)'],
  [['←', '→'], 'Spostati tra i comandi della barra e tra le schede'],
  [['↓'], 'Apri il menu del comando scelto'],
  [['Canc'], 'Elimina l’annuncio scelto, nella pagina Annunci (chiede conferma)'],
  [['Esc'], 'Chiudi il menu, la finestra o il pannello'],
  [['←', '→', '↑', '↓'], 'Sul bordo di una barra: cambia la sua misura'],
];
const SINGLE: [string[], string][] = [
  [['/'], 'Cerca'],
  [['?'], 'Mostra queste scorciatoie'],
  [['1', '9'], 'Apri la vista con quel numero (da 1 a 9)'],
  [['p'], 'Prova i criteri'],
  [['n'], 'Aggiungi un annuncio'],
  [['s'], 'Cerca adesso nelle fonti'],
  [['f'], 'Tutto schermo, e per uscirne (anche Esc)'],
  [['j'], 'Annuncio successivo, nella pagina Annunci'],
  [['k'], 'Annuncio precedente'],
  [['x'], 'Seleziona l’annuncio, per agire su più di uno (anche Ctrl o Maiusc con un clic)'],
  [['g', 'o'], 'Vai a Oggi'],
  [['g', 'a'], 'Vai ad Annunci'],
  [['g', 'c'], 'Vai a Candidature'],
  [['g', 'r'], 'Vai a Report'],
  [['g', 'i'], 'Vai a Criteri'],
  [['g', 'f'], 'Vai a Fonti'],
];

export function HelpDialog() {
  const ui = useUi();
  const rows = (list: [string[], string][]) => list.map(([keys, what]) => (
    <tr key={what}><th scope="row">{keys.map((k) => <kbd key={k}>{k}</kbd>)}</th><td>{what}</td></tr>
  ));
  return (
    <Dialog title="Scorciatoie da tastiera" onClose={() => ui.open(null)}>
      <table className="keys">
        <caption className="sr-only">Sempre attive</caption>
        <tbody>{rows(KEYS)}</tbody>
      </table>
      <label className="check">
        <input type="checkbox" checked={ui.singleKeys} onChange={(e) => ui.setSingleKeys(e.target.checked)} />
        <span>Usa anche le scorciatoie con un solo tasto</span>
      </label>
      <table className="keys" data-off={!ui.singleKeys}>
        <caption className="sr-only">Con un solo tasto</caption>
        <tbody>{rows(SINGLE)}</tbody>
      </table>
    </Dialog>
  );
}
