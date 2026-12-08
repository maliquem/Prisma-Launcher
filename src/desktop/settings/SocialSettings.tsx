import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { AlertIcon } from "../../ui/icons";
import { keys } from "../../data/keys";
import { socialDisable } from "../../data/social/api";
import { useSocialSave, useSocialSettings, useSocialStatus } from "../../data/social/queries";
import type { NoticeType, SocialSettings as Settings } from "../../data/social/types";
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

/** Lista de URLs de relay separadas por vírgula, quebra de linha ou ponto e vírgula. */
export function parseRelayList(raw: string): string[] | null {
  const parts = raw
    .split(/[\n\r,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length || parts.some((p) => !isRelayUrl(p))) return null;
  return [...new Set(parts)];
}

/** Tipos de aviso, na ordem da tela (desktop e tela cheia). */
export const NOTICE_TYPES: NoticeType[] = ["message", "friendRequest", "invite", "group", "online"];

export { useSocialSave } from "../../data/social/queries";

/** Relay do Social (em Avançado): padrão, relés próprios com fallback ou modo só ZeroTier/LAN. */
export function RelaySettings() {
  const t = useT();
  const save = useSocialSave();
  const status = useSocialStatus().data;
  const s = useSocialSettings().data;
  const [mode, setMode] = useState<"default" | "custom" | "local">("default");
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");

  // Só quando o valor gravado muda: recarregar outra opção não desfaz o que está sendo editado.
  const relay = s?.relay;
  const localOnly = s?.localOnly;
  useEffect(() => {
    if (localOnly === undefined && relay === undefined) return;
    setMode(localOnly ? "local" : relay ? "custom" : "default");
    setUrl(relay ?? "");
  }, [relay, localOnly]);

  if (!s) return null;
  const put = (patch: { relay?: string; localOnly?: boolean }) => {
    setErr("");
    save(patch).catch((e) => setErr(errorText(e)));
  };
  const saveRelay = () => {
    const urls = parseRelayList(url);
    if (!urls) {
      setErr(t("social.set.relayBad"));
      return;
    }
    put({ relay: urls.join("\n"), localOnly: false });
  };

  return (
    <Group title={t("settings.grp.relay")}>
      <Choice
        stack
        label={t("social.set.relay")}
        value={mode}
        options={[
          { value: "default", label: t("social.set.relay.default") },
          { value: "custom", label: t("social.set.relay.custom") },
          { value: "local", label: t("social.set.relay.local") },
        ]}
        onChange={(v) => {
          setErr("");
          const next = v as "default" | "custom" | "local";
          setMode(next);
          if (next === "default") put({ relay: "", localOnly: false });
          else if (next === "local") put({ localOnly: true });
        }}
        hint={
          <span className="set-warn">
            {t(mode === "local" ? "social.set.relayLocalHint" : mode === "default" ? "social.set.relayDefaultWarn" : "social.set.relayWarn")}
          </span>
        }
      />
      {mode === "custom" && (
        <Row data-sub name={t("social.set.relayUrl")} htmlFor="social-relay" hint={t("social.set.relayMultiHint")}>
          <textarea
            id="social-relay"
            className="field set-url-area"
            rows={3}
            spellCheck={false}
            placeholder={"https://relay1.exemplo.com\nhttps://relay2.exemplo.com"}
            aria-invalid={err === t("social.set.relayBad") || undefined}
            aria-describedby={err ? "social-relay-err" : undefined}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && saveRelay()}
          />
          <Button variant="outline" className="edit-btn" disabled={!url.trim()} onClick={saveRelay}>
            {t("common.save")}
          </Button>
        </Row>
      )}
      {mode === "local" && !!status?.localAddrs?.length && (
        <Row data-sub name={t("social.set.localAddrs")} hint={t("social.set.localAddrsHint")}>
          <code className="set-addrs">{status.localAddrs.join(", ")}</code>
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

const DIRECT = "direto";
const RELAY = "rele";

/** As redes da tela: as deste PC e as bloqueadas que sumiram (para liberar de novo), o relé por último. */
export function netList(s: Settings): { key: string; gone: boolean }[] {
  const here = s.networks ?? [DIRECT, RELAY];
  const gone = (s.netsOff ?? []).filter((k) => !here.includes(k));
  const mid = here.filter((k) => k !== DIRECT && k !== RELAY);
  return [
    { key: DIRECT, gone: false },
    ...mid.map((key) => ({ key, gone: false })),
    ...gone.filter((k) => k !== DIRECT && k !== RELAY).map((key) => ({ key, gone: true })),
    { key: RELAY, gone: false },
  ];
}

/** Nome, dica e posição de uma rede, iguais na janela e na tela cheia. */
export function netText(t: ReturnType<typeof useT>, key: string, gone: boolean) {
  const name = key === DIRECT ? t("social.set.net.direct") : key === RELAY ? t("social.set.net.relay") : key;
  const hint =
    key === DIRECT
      ? t("social.set.net.directHint")
      : key === RELAY
        ? t("social.set.net.relayHint")
        : t(gone ? "social.set.net.goneHint" : "social.set.net.vpnHint");
  return { name, hint };
}

/** Liga ou desliga uma rede na lista de bloqueadas. */
export function toggleNet(off: string[], key: string, on: boolean): string[] {
  return on ? off.filter((k) => k !== key) : [...off.filter((k) => k !== key), key];
}

/** Liga ou desliga uma rede a partir do cache, já trocado na hora: dois cliques seguidos não se desfazem. */
export function useNetToggle(fail: (e: unknown) => void) {
  const qc = useQueryClient();
  const save = useSocialSave();
  return (key: string, on: boolean) => {
    const cur = qc.getQueryData<Settings>(keys.social.settings);
    const netsOff = toggleNet(cur?.netsOff ?? [], key, on);
    qc.setQueryData<Settings>(keys.social.settings, { ...cur, netsOff });
    save({ netsOff }).catch((e) => {
      void qc.invalidateQueries({ queryKey: keys.social.settings });
      fail(e);
    });
  };
}

/** Com todas as redes bloqueadas, nada passa. */
export const allNetsOff = (s: Settings) => netList(s).every(({ key }) => (s.netsOff ?? []).includes(key));

/** Redes da conexão: direto e VPN primeiro, relé por último; desmarcada fica fora com todos. */
export function NetworkSettings({
  s,
  toggle,
  onVpnAutoAdd,
}: {
  s: Settings;
  toggle(key: string, on: boolean): void;
  onVpnAutoAdd?: (on: boolean) => void;
}) {
  const t = useT();
  const off = s.netsOff ?? [];
  const list = netList(s);
  return (
    <Group title={t("social.set.nets")}>
      <p className="set-hint set-intro">{t("social.set.netsLead")}</p>
      {list.map(({ key, gone }) => {
        const on = !off.includes(key);
        const { name, hint } = netText(t, key, gone);
        return (
          <Check
            key={key}
            label={name}
            hint={hint}
            checked={on}
            onChange={(v) => toggle(key, v)}
            extra={
              <span className="set-net-ord mono" data-state={!on ? "off" : key === RELAY ? "last" : "first"}>
                {t(!on ? "social.set.net.off" : key === RELAY ? "social.set.net.last" : "social.set.net.first")}
              </span>
            }
          />
        );
      })}
      {list.length === 2 && <p className="set-hint set-intro">{t("social.set.netsNoVpn")}</p>}
      {allNetsOff(s) && (
        <p className="set-net-warn" role="status">
          <AlertIcon />
          {t("social.set.netsNone")}
        </p>
      )}
      {onVpnAutoAdd && (
        <Check
          label={t("social.set.vpnAutoAdd")}
          hint={t("social.set.vpnAutoAddHint")}
          checked={!!s.vpnAutoAdd}
          onChange={onVpnAutoAdd}
        />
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
  const toggle = useNetToggle(fail);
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

          <NetworkSettings
            s={s}
            toggle={(k, v) => {
              setErr("");
              toggle(k, v);
            }}
            onVpnAutoAdd={(v) => put({ vpnAutoAdd: v })}
          />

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
