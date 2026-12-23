// Tutto schermo. Dove il browser lo concede alle pagine si usa il suo; dove no (iPhone) o se rifiuta, si tolgono il nastro
// e la barra in alto e, se Vaglio sta dentro il sito che lo ospita, si chiede al sito di togliere le sue barre.
import { useSyncExternalStore } from 'react';

/** Lo schermo intero «fatto in casa», quando quello del browser non c'è. */
let soft = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export const isFullScreen = () => soft || !!document.fullscreenElement;

/** Dentro il sito l'app sta in un riquadro: è il sito a togliere le sue barre, quando glielo si chiede. */
function tellHost(on: boolean) {
  if (window.parent !== window) window.parent.postMessage({ app: 'vaglio', tornil: 'immersa', si: on }, location.origin);
}

function setSoft(on: boolean) {
  if (soft === on) return;
  soft = on;
  if (on) document.documentElement.dataset.full = 'soft';
  else delete document.documentElement.dataset.full;
  tellHost(on);
  changed();
}

/** Entra o esce. Restituisce `soft` quando il browser non ha dato il suo schermo intero. */
export async function setFullScreen(on: boolean): Promise<'native' | 'soft' | 'off'> {
  if (!on) {
    setSoft(false);
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    return 'off';
  }
  if (document.fullscreenEnabled) {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      return 'native';
    } catch { /* rifiutato: si passa a quello fatto in casa */ }
  }
  setSoft(true);
  return 'soft';
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Esc e i tasti del sistema escono senza passare da qui
  document.addEventListener('fullscreenchange', listener);
  return () => { listeners.delete(listener); document.removeEventListener('fullscreenchange', listener); };
}

export const useFullScreen = () => useSyncExternalStore(subscribe, isFullScreen);
export const useSoftFullScreen = () => useSyncExternalStore(subscribe, () => soft);
