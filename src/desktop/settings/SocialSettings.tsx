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
import { Category, Check, Group, Row } from "./layout";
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

/** Relay do Social (em Avançado): padrão ou próprio, só https, com o aviso fixo. */
export function RelaySettings() {
  const t = useT();
  const save = useSocialSave();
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

  if (!s) return null;
  const put = (relay: string) => {
    setErr("");
    save({ relay }).catch((e) => setErr(errorText(e)));
  };
  const saveRelay = () => {
    if (!isRelayUrl(url)) {
      setErr(t("social.set.relayBad"));
      return;
    }
    put(url.trim());
  };

  return (
    <Group title={t("settings.grp.relay")}>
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
          if (v === "default" && s.relay) put("");
        }}
        hint={<span className="set-warn">{t("social.set.relayWarn")}</span>}
      />
      {custom && (
        <Row data-sub name={t("social.set.relayUrl")} htmlFor="social-relay">
          <input
            id="social-relay"
            className="field set-url"
            type="url"
            spellCheck={false}
            placeholder="https://"
            aria-invalid={err === t("social.set.relayBad") || undefined}
            aria-describedby={err ? "social-relay-err" : undefined}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && saveRelay()}
          />
          <Button variant="outline" className="edit-btn" disabled={!url.trim()} onClick={saveRelay}>
            {t("common.save")}
          </Button>
        </Row>
      )}
      {err && (
        <p className="err-text" id="social-relay-err" role="alert">
          <AlertIcon />
          {err}
        </p>
      )}
    </Group>
  );
}

/** Categoria Social: o que mostro, avisos, voz e desligar (o relay fica em Avançado). */
export default function SocialSettings() {
  const t = useT();
  const qc = useQueryClient();
  const save = useSocialSave();
  const status = useSocialStatus().data;
  const s = useSocialSettings().data;
  const [err, setErr] = useState("");

  const fail = (e: unknown) => setErr(errorText(e));
  // Cada gravação limpa o erro da anterior.
  const put = (x: Parameters<typeof save>[0]) => {
    setErr("");
    save(x).catch(fail);
  };
  const on = status?.enabled ?? false;
  const notify = s?.notify ?? {};

  return (
    <Category id="social" title={t("settings.social")}>
      {s && (
        <>
          {!on && <p className="set-hint set-intro">{t("social.set.off")}</p>}
          {err && (
            <p className="err-text" id="social-err" role="alert">
              <AlertIcon />
              {err}
            </p>
          )}

          <Group title={t("settings.grp.presence")}>
            <Check label={t("social.set.showGame")} checked={s.showGame ?? true} onChange={(v) => put({ showGame: v })} />
          </Group>

          <Group title={t("social.set.notify")}>
            {NOTICE_TYPES.map((k) => (
              <Check
                key={k}
                label={t(`social.set.notify.${k}`)}
                checked={notify[k] !== false}
                disabled={!!s.dnd}
                onChange={(v) => put({ notify: { [k]: v } })}
              />
            ))}
            <Check label={t("social.set.dnd")} hint={t("social.set.dndHint")} checked={!!s.dnd} onChange={(v) => put({ dnd: v })} />
          </Group>

          {on && (
            <Group title={t("social.set.voice")}>
              <VoiceSettings fail={fail} />
            </Group>
          )}

          {on && (
            <Group title={t("settings.grp.socialOff")}>
              <Row name={t("social.set.disable")} hint={t("social.set.disableHint")}>
                <Button
                  variant="outline"
                  className="edit-btn"
                  onClick={() =>
                    void socialDisable()
                      .then(() => qc.invalidateQueries({ queryKey: keys.social.all }))
                      .catch(fail)
                  }
                >
                  {t("settings.row.disableBtn")}
                </Button>
              </Row>
            </Group>
          )}
        </>
      )}
    </Category>
  );
}
