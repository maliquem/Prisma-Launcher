import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialAdd } from "../data/social/api";
import { useMyCode } from "../data/social/queries";
import Button from "../ui/Button";

/** "29:59" até o código vencer. */
export function countdown(expiresAt: number, nowMs: number): string {
  const s = Math.max(0, Math.round(expiresAt - nowMs / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function useNow(everyMs: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** Meu código curto com QR e link, e o campo para colar o código ou link de outra pessoa. */
export function AddFriend({ initial = "" }: { initial?: string }) {
  const t = useT();
  const qc = useQueryClient();
  const code = useMyCode();
  const now = useNow(1000);
  // Link vindo do QR: fica no campo e só vai quando a pessoa confirmar.
  const [text, setText] = useState(initial);
  const [copied, setCopied] = useState(false);
  const add = useMutation({
    mutationFn: (s: string) => socialAdd(s),
    onSuccess: () => {
      setText("");
      void qc.invalidateQueries({ queryKey: keys.social.friends });
    },
  });

  const submit = () => {
    const s = text.trim();
    if (s) add.mutate(s);
  };

  const copy = async () => {
    if (!code.data) return;
    try {
      await navigator.clipboard.writeText(code.data.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* sem área de transferência: o link continua visível para copiar à mão */
    }
  };

  return (
    <div className="addf">
      <h2>{t("social.add.title")}</h2>
      <p className="lead">{t("social.add.lead")}</p>
      <div className="addf-mine">
        {/* O SVG do QR vem do nosso backend (crate qrcode), não de fora. */}
        <div className="qr" aria-hidden dangerouslySetInnerHTML={{ __html: code.data?.qrSvg ?? "" }} />
        <div className="addf-code">
          <span className="ey">{t("social.add.yourCode")}</span>
          <b className="code">{code.data?.code ?? "····-····"}</b>
          {code.data && (
            <small>{t("social.add.expires", { time: countdown(code.data.expiresAt, now) })}</small>
          )}
          <div className="addf-link">
            <code>{code.data?.link}</code>
            <Button size="sm" variant="outline" onClick={() => void copy()} disabled={!code.data}>
              {copied ? t("social.add.copied") : t("social.add.copy")}
            </Button>
          </div>
        </div>
      </div>
      <form
        className="addf-in"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label>
          <span className="ey">{t("social.add.theirs")}</span>
          <input
            autoFocus
            value={text}
            spellCheck={false}
            placeholder="ABCD-1234"
            aria-label={t("social.add.inputLabel")}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <Button type="submit" disabled={!text.trim() || add.isPending}>
          {t("social.add.submit")}
        </Button>
      </form>
      {add.isSuccess && (
        <p className="ok-line" role="status">
          {t("social.add.sent")}
        </p>
      )}
      {add.isError && (
        <p className="err-line" role="alert">
          {errorText(add.error, t)}
        </p>
      )}
      <p className="hint">{t("social.add.relayHint")}</p>
    </div>
  );
}
