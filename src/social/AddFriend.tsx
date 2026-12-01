import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialAdd } from "../data/social/api";
import { useMyCode, useSocialStatus } from "../data/social/queries";
import Button from "../ui/Button";
import { CheckIcon, CopyIcon } from "./icons";
import { useNow } from "./presence";

/** Igual a CODE_TTL no crate social (30 min): base do anel que esvazia. */
const CODE_TTL_S = 30 * 60;

/** "29:59" até o código vencer. */
export function countdown(expiresAt: number, nowMs: number): string {
  const s = Math.max(0, Math.round(expiresAt - nowMs / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Meu código: QR, o código grande, quanto falta para vencer (com o anel) e Copiar link. */
export function CodeCard() {
  const t = useT();
  const code = useMyCode();
  const status = useSocialStatus().data;
  const now = useNow(1000);
  const [copied, setCopied] = useState(false);
  const localOnly = code.data?.localOnly ?? status?.localOnly ?? false;
  const left = code.data ? Math.max(0, code.data.expiresAt - now / 1000) : 0;
  // Circunferência do anel de raio 5: 31,4.
  const ring = 31.4 * (1 - Math.min(1, left / CODE_TTL_S));

  const copy = async () => {
    if (!code.data) return;
    try {
      await navigator.clipboard.writeText(code.data.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* sem área de transferência: o link continua no title do botão para copiar à mão */
    }
  };

  return (
    <div className="code">
      {/* O SVG do QR vem do nosso backend (crate qrcode), não de fora. */}
      <span className="qr" aria-hidden dangerouslySetInnerHTML={{ __html: code.data?.qrSvg ?? "" }} />
      <div className="bx">
        <span className="lbl">{t(localOnly ? "social.add.localBadge" : "social.add.yourCode")}</span>
        {localOnly ? (
          <small>{t("social.add.localQrNote")}</small>
        ) : (
          <>
            <b className="big">{code.data?.code ?? "····-····"}</b>
            {code.data && (
              <small>
                <svg className="tmr" viewBox="0 0 12 12" aria-hidden>
                  <circle className="bgc" cx="6" cy="6" r="5" />
                  <circle className="fg" cx="6" cy="6" r="5" style={{ strokeDashoffset: ring }} />
                </svg>
                {t("social.add.expires", { time: countdown(code.data.expiresAt, now) })}
              </small>
            )}
          </>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => void copy()}
          disabled={!code.data}
          title={code.data?.link}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? t("social.add.copied") : t("social.add.copy")}
        </Button>
      </div>
    </div>
  );
}

/** Campo para colar o código ou o link de outra pessoa. Link vindo do QR fica no campo até a pessoa confirmar. */
export function PasteBox({ initial = "", solid = false }: { initial?: string; solid?: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const id = useId();
  const [text, setText] = useState(initial);
  const add = useMutation({
    mutationFn: (s: string) => socialAdd(s),
    onSuccess: () => {
      setText("");
      void qc.invalidateQueries({ queryKey: keys.social.friends });
    },
  });

  return (
    <form
      className="paste"
      onSubmit={(e) => {
        e.preventDefault();
        const s = text.trim();
        if (s) add.mutate(s);
      }}
    >
      <label className="flabel" htmlFor={id}>
        {t("social.add.inputLabel")}
      </label>
      <div className="row">
        <div className="sfield">
          <input
            id={id}
            data-autofocus
            value={text}
            spellCheck={false}
            autoComplete="off"
            placeholder={t("social.add.placeholder")}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <Button type="submit" variant={solid ? "solid" : "outline"} disabled={!text.trim() || add.isPending}>
          {t("social.add.submit")}
        </Button>
      </div>
      {add.isSuccess && (
        <p className="ok-line" role="status">
          <CheckIcon />
          {t("social.add.sent")}
        </p>
      )}
      {add.isError && (
        <p className="err-line" role="alert">
          {errorText(add.error, t)}
        </p>
      )}
    </form>
  );
}

/** Corpo do diálogo Adicionar amigo: o texto, meu código à esquerda e o campo à direita. */
export function AddFriend({ initial = "" }: { initial?: string }) {
  const t = useT();
  const status = useSocialStatus().data;
  const localOnly = status?.localOnly ?? false;
  return (
    <div className="addf">
      <p>{t("social.add.lead")}</p>
      <div className="add-grid">
        <div>
          <CodeCard />
        </div>
        <div>
          <PasteBox initial={initial} solid />
          <p className="hint">{t(localOnly ? "social.add.localHint" : "social.add.relayHint")}</p>
          {localOnly && !!status?.localAddrs?.length && (
            <p className="hint mono">{t("social.add.myAddrs", { addrs: status.localAddrs.slice(0, 3).join(", ") })}</p>
          )}
        </div>
      </div>
    </div>
  );
}
