import { useEffect, useRef } from "react";
import { X } from "lucide-react";

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onCancel();
      }}
      style={{
        border: "none",
        padding: 0,
        background: "transparent",
        maxWidth: "90vw",
        width: "380px",
        margin: "auto",
        overflow: "visible",
      }}
    >
      <div className="card" style={{ padding: "20px" }}>
        <div className="bar" style={{ marginBottom: "10px" }}>
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button type="button" className="icon" onClick={onCancel}>
            <X />
          </button>
        </div>
        <p style={{ margin: "0 0 18px", color: "var(--muted)", fontSize: "14px" }}>
          {message}
        </p>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
          <button type="button" className="outline" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            style={
              danger
                ? { background: "#dc2626", borderColor: "#dc2626", color: "#fff" }
                : undefined
            }
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
