import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon } from './icons.tsx';
import { useDragToClose } from './phone.ts';

/** Finestra modale nativa: fuoco trattenuto, Esc chiude, il fuoco torna dov'era. */
export function Dialog({ title, onClose, className = '', children, alert }: { title: string; onClose: () => void; className?: string; children: ReactNode; alert?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => el.close();
  }, []);
  useDragToClose(ref, onClose);
  return (
    <dialog
      ref={ref} className={`dialog ${className}`} aria-label={title} role={alert ? 'alertdialog' : undefined}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="dialog-box">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="icon-button" aria-label="Chiudi" onClick={onClose}><Icon name="cross" /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
