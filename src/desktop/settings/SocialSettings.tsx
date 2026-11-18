import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { AlertIcon } from "../../ui/icons";
import { keys } from "../../data/keys";
import { socialDisable } from "../../data/social/api";
import { useSocialSave, useSocialSettings, useSocialStatus } from "../../data/social/queries";
import type { NoticeType } from "../../data/social/types";
import Button from "../../ui/Button";
import Choice from "./Choice";
import { VoiceSettings } from "./VoiceSettings";

/** Relay próprio: só https (o iroh exige TLS). */
export function isRelayUrl(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" && !!u.hostname;
  } catch {
    return false;
  }
}

/** Tipos de aviso, na ordem da tela (desktop e tela cheia). */
export const NOTICE_TYPES: NoticeType[] = ["message", "friendRequest", "invite", "group", "online"];

export { useSocialSave } from "../../data/social/queries";

/** Seção Social: relay (com o aviso fixo), o que mostro, avisos e desligar. */
export default function SocialSettings() {
  const t = useT();
  const qc = useQueryClient();
  const save = useSocialSave();
  const status = useSocialStatus().data;
  const s = useSocialSettings().data;
  const [custom, setCustom] = useState(false);
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");

  // Só quando o valor gravado muda: recarregar outra opção não desfaz o que está sendo editado.
  const relay = s?.relay;
  useEffect(() => {
    if (relay === undefined) return;
    setCustom(!!relay);
    setUrl(relay ?? "");
  }, [relay]);

  const fail = (e: unknown) => setErr(errorText(e));
  // Cada gravação limpa o erro da anterior.
  const put = (x: Parameters<typeof save>[0]) => {
    setErr("");
    save(x).catch(fail);
  };
  const on = status?.enabled ?? false;
  const notify = s?.notify ?? {};

  const saveRelay = () => {
    if (!isRelayUrl(url)) {
      setErr(t("social.set.relayBad"));
      return;
    }
    put({ relay: url.trim() });
  };

  const title = (
    <h2 id="set-social" className="set-title">
      {t("settings.social")}
    </h2>
  );
  if (!s) {
    return (
      <section className="set-section" aria-labelledby="set-social">
        {title}
      </section>
    );
  }

  return (
    <section className="set-section" aria-labelledby="set-social">
      {title}
      {!on && <p className="set-hint">{t("social.set.off")}</p>}

      <Choice
        label={t("social.set.relay")}
        value={custom ? "custom" : "default"}
        options={[
          { value: "default", label: t("social.set.relay.default") },
          { value: "custom", label: t("social.set.relay.custom") },
        ]}
        onChange={(v) => {
          setErr("");
          setCustom(v === "custom");
          if (v === "default" && s?.relay) put({ relay: "" });
        }}
        hint={<span className="set-warn">{t("social.set.relayWarn")}</span>}
      />
      {custom && (
        <div className="set-field">
          <label className="set-label mono" htmlFor="social-relay">
            {t("social.set.relayUrl")}
          </label>
          <div className="set-row">
            <input
              id="social-relay"
              type="url"
              spellCheck={false}
              placeholder="https://"
              aria-invalid={err === t("social.set.relayBad") || undefined}
              aria-describedby={err ? "social-err" : undefined}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveRelay()}
            />
            <Button variant="outline" className="edit-btn" disabled={!url.trim()} onClick={saveRelay}>
              {t("common.save")}
            </Button>
          </div>
        </div>
      )}
      {err && (
        <p className="err-text" id="social-err" role="alert">
          <AlertIcon />
          {err}
        </p>
      )}

      <div className="set-field">
        <label className="edit-check">
          <input
            type="checkbox"
            checked={s?.showGame ?? true}
            onChange={(e) => put({ showGame: e.target.checked })}
          />
          <span>{t("social.set.showGame")}</span>
        </label>
      </div>

      <div className="set-field">
        <span className="set-label mono">{t("social.set.notify")}</span>
        {NOTICE_TYPES.map((k) => (
          <label key={k} className="edit-check" data-disabled={!!s?.dnd}>
            <input
              type="checkbox"
              checked={notify[k] !== false}
              disabled={!!s?.dnd}
              onChange={(e) => put({ notify: { [k]: e.target.checked } })}
            />
            <span>{t(`social.set.notify.${k}`)}</span>
          </label>
        ))}
        <label className="edit-check">
          <input type="checkbox" checked={!!s?.dnd} onChange={(e) => put({ dnd: e.target.checked })} />
          <span>{t("social.set.dnd")}</span>
        </label>
        <p className="set-hint">{t("social.set.dndHint")}</p>
      </div>

      {on && <VoiceSettings fail={fail} />}

      {on && (
        <div className="set-field">
          <div className="set-row">
            <Button
              variant="outline"
              className="edit-btn"
              onClick={() =>
                void socialDisable()
                  .then(() => qc.invalidateQueries({ queryKey: keys.social.all }))
                  .catch(fail)
              }
            >
              {t("social.set.disable")}
            </Button>
          </div>
          <p className="set-hint">{t("social.set.disableHint")}</p>
        </div>
      )}
    </section>
  );
}
