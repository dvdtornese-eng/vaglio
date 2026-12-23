// Un testo pronto, modificabile. Si copia o si condivide con un gesto della persona: Vaglio non spedisce.
import { useId, useRef, useState, type ReactNode } from 'react';
import { useApp } from './store.tsx';

export function MessageBox({ label, text, children }: { label: string; text: string; children?: ReactNode }) {
  const app = useApp();
  const id = useId();
  const [value, setValue] = useState(text);
  const area = useRef<HTMLTextAreaElement>(null);
  const canShare = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      app.notify({ kind: 'ok', text: 'Testo copiato: incollalo dove vuoi e mandalo tu.' });
    } catch {
      area.current?.select();
      app.notify({ kind: 'error', text: 'Copia non riuscita: il testo è selezionato, copialo a mano.' });
    }
  };
  return (
    <div className="message">
      <label className="field-label" htmlFor={id}>{label}</label>
      <textarea id={id} ref={area} rows={Math.min(14, value.split('\n').length + 2)} value={value} onChange={(e) => setValue(e.target.value)} />
      <div className="row">
        <button type="button" className="primary" onClick={() => { void copy(); }}>Copia il testo</button>
        {canShare && <button type="button" onClick={() => { void navigator.share({ text: value }).catch(() => { /* chiuso senza condividere */ }); }}>Condividi</button>}
        {children}
        {value !== text && <button type="button" className="link" onClick={() => setValue(text)}>Ripristina il testo</button>}
      </div>
    </div>
  );
}
