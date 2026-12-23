// La nota si scrive sulla pagina e si salva da sola.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Widget } from '../../domain/prefs.ts';
import { widgetTitle } from '../dashboard.ts';
import { Icon } from '../icons.tsx';
import { useApp } from '../store.tsx';
import { withNote } from './data.ts';

const MAX = 2000;
const WAIT = 700;

export function Note({ widget }: { widget: Widget }) {
  const app = useApp();
  const latest = useRef(app);
  latest.current = app;
  const [viewId] = useState(app.prefs.activeView);
  const saved = widget.config.note;
  const [text, setText] = useState(saved);
  const [status, setStatus] = useState<'ferma' | 'attesa' | 'salvata'>('ferma');
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const note = pending.current;
    if (note == null) return;
    pending.current = null;
    const a = latest.current;
    a.savePrefs(withNote(a.currentPrefs(), viewId, widget.id, note), undefined, `nota-${widget.id}`);
    setStatus('salvata');
  }, [viewId, widget.id]);
  // se si cambia vista o pagina prima del salvataggio, si salva uscendo
  useEffect(() => flush, [flush]);
  // «Annulla» e «Ripeti» cambiano il testo anche da fuori
  useEffect(() => { if (pending.current == null) setText(saved); }, [saved]);

  const write = (value: string) => {
    setText(value);
    setStatus('attesa');
    pending.current = value;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, WAIT);
  };

  return (
    <div className="w-note">
      <textarea aria-label={`Testo di «${widgetTitle(widget)}»`} value={text} maxLength={MAX} placeholder="Scrivi un promemoria per te." onChange={(e) => write(e.target.value)} onBlur={flush} />
      <div className="w-note-foot">
        <p className="hint" role="status">
          {status === 'salvata' && <><Icon name="check" size={14} />{app.backend.demo ? 'Salvata solo per questa visita' : 'Salvata'}</>}
          {status === 'attesa' && <span aria-hidden="true">Sto salvando…</span>}
        </p>
        {text.length > MAX * 0.8 && <p className="hint">{text.length} di {MAX} caratteri</p>}
      </div>
    </div>
  );
}
