import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import type { ButtonHTMLAttributes, ReactNode, RefObject } from "react";
import type { LucideIcon } from "lucide-react";

export function IconButton({ icon: Icon, label, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon; label: string;
}) {
  return <button type="button" aria-label={label} title={label} {...props}
    className={`button icon-button ${props.className ?? ""}`}><Icon size={19} aria-hidden="true" /></button>;
}

export function Dialog({ title, subtitle, toolbar, className, onClose, children, initialFocus, dismissOnBackdrop }: {
  title: string; onClose: () => void; children: ReactNode; initialFocus?: RefObject<HTMLElement | null>;
  subtitle?: string; toolbar?: ReactNode; className?: string; dismissOnBackdrop?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    dialog.current?.showModal();
    initialFocus?.current?.focus();
  }, [initialFocus]);
  function dismiss() {
    dialog.current?.close();
    onClose();
  }
  return <dialog ref={dialog} className={className} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={dismissOnBackdrop ? event => { if (event.target === event.currentTarget) dismiss(); } : undefined}>
    <header className="dialog-header"><div className="dialog-title"><h2 id={id}>{title}</h2>
      {subtitle && <p>{subtitle}</p>}</div>
      <IconButton icon={X} label="Close dialog" onClick={dismiss} />
    </header>
    {toolbar}
    <div className="dialog-content">{children}</div>
  </dialog>;
}
