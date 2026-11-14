import { useEffect, useState } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import type { PrismaInvite } from "../../data/types";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import DialogFrame from "../edit/DialogFrame";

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
      <Button
        variant="outline"
        className="invite-copy"
        aria-label={`${t("invite.copy")} ${label}`}
        onClick={copy}
      >
        {copied ? t("invite.copied") : t("invite.copy")}
      </Button>
    </div>
  );
}

/** Pede um convite ao Prisma (até 30 s). Pode ser fechado durante a espera; a resposta tardia é descartada. */
export default function InviteDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [state, setState] = useState<State>({ kind: "waiting" });

  useEffect(() => {
    let alive = true;
    api
      .prismaShareInvite()
      .then((invite) => alive && setState({ kind: "ready", invite }))
      .catch((e: unknown) => alive && setState({ kind: "failed", message: errorText(e) }));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <DialogFrame title={t("invite.title")} onClose={onClose}>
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
    </DialogFrame>
  );
}
