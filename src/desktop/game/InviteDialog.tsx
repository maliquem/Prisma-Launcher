import { useEffect, useRef, useState } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useFocusTrap } from "../../ui/focusTrap";
import type { PrismaInvite } from "../../data/types";
import { CornerButton } from "../../ui/Corners";
import { useToast } from "../../ui/Toast";

type State =
  | { kind: "waiting" }
  | { kind: "ready"; invite: PrismaInvite }
  | { kind: "failed"; message: string };

function CopyRow({ label, value }: { label: string; value: string }) {
  const t = useT();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      toast.show(t("invite.copyFailed"), { tone: "error" });
    }
  }
  return (
    <div className="invite-row">
      <span className="invite-label mono">{label}</span>
      <code className="invite-value" data-testid={`invite-${label}`}>
        {value}
      </code>
      <CornerButton
        className="invite-copy mono"
        aria-label={`${t("invite.copy")} ${label}`}
        onClick={copy}
      >
        {copied ? t("invite.copied") : t("invite.copy")}
      </CornerButton>
    </div>
  );
}

/** Pede um convite ao Prisma (até 30 s). Pode ser fechado durante a espera; a resposta tardia é descartada. */
export default function InviteDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [state, setState] = useState<State>({ kind: "waiting" });
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef);

  useEffect(() => {
    let alive = true;
    api
      .prismaShareInvite()
      .then((invite) => alive && setState({ kind: "ready", invite }))
      .catch((e: unknown) => alive && setState({ kind: "failed", message: errorText(e) }));
    closeRef.current?.focus();
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="dialog-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog chamfer-lg"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={t("invite.title")}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="dialog-head">
          <h2 className="mono">{t("invite.title")}</h2>
          <button
            ref={closeRef}
            type="button"
            className="dialog-close mono"
            aria-label={t("common.close")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        {state.kind === "waiting" && (
          <p className="dialog-note mono" role="status">
            {t("invite.waiting")}
          </p>
        )}
        {state.kind === "failed" && (
          <p className="dialog-note dialog-error" role="alert">
            {state.message}
          </p>
        )}
        {state.kind === "ready" && (
          <>
            <CopyRow label={t("invite.code")} value={state.invite.code} />
            <CopyRow label={t("invite.link")} value={state.invite.link} />
          </>
        )}
      </div>
    </div>
  );
}
