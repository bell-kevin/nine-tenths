import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { CloseIcon } from './Icons.tsx';

/**
 * A panel that slides up over the page. Escape, a tap outside it and the X all
 * close it, and so does the phone's Back button (see useBack).
 */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    // Start at the top of the panel, not on its X button.
    dialog.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="sheet"
      tabIndex={-1}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="sheet-body">
        <button type="button" className="round sheet-close" onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
        {children}
      </div>
    </dialog>
  );
}
