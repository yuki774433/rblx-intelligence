import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

/** Janela central sobre o elemento nativo dialog: foco preso, Esc fecha, clique fora fecha. */
export function Dialog({ label, className, onClose, children }: { label: string; className: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    document.documentElement.classList.add("locked");
    return () => {
      document.documentElement.classList.remove("locked");
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref} aria-label={label} className={className}
      // No React o aviso de uma janela interna chega também à de fora: só a que recebeu o Esc fecha.
      onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {children}
    </dialog>
  );
}
