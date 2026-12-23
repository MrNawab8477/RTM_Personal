"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export function FlyoutMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const titleId = `${id}-title`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    closeRef.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return <>
    <button type="button" className="menu-toggle" aria-label="Open navigation menu" aria-controls={id}
      aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d="M3 5h18M3 12h18M3 19h18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      Menu
    </button>
    <dialog id={id} ref={dialogRef} className="navigation-flyout" aria-labelledby={titleId} aria-modal="true"
      onCancel={() => setOpen(false)} onClose={() => setOpen(false)} onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          setOpen(false);
        }
      }} onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a[href]")) {
          setOpen(false);
        } else if (event.target === event.currentTarget) {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) setOpen(false);
        }
      }}>
      <div className="flyout-heading"><h2 id={titleId}>Navigation</h2>
        <button ref={closeRef} type="button" className="menu-close" aria-label="Close navigation menu" onClick={() => setOpen(false)}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      </div>
      {children}
    </dialog>
  </>;
}
