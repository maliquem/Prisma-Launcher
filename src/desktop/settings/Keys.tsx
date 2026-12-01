import { useState } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useClearCredential, useHasCredential, useSetCredential } from "../../data/queries";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { useConfirm } from "../edit/ConfirmDialog";
import { Group, Opt } from "./layout";

/** Chaves do cofre (constantes de `sys/credentials.rs`) com o texto do passo a passo. */
export const CREDENTIALS = [
  {
    key: "steamgriddb.key",
    name: "settings.key.steamgriddb",
    steps: "settings.key.steamgriddb.steps",
    url: "https://www.steamgriddb.com/profile/preferences/api",
  },
  {
    key: "igdb.client_id",
    name: "settings.key.igdbId",
    steps: "settings.key.igdbId.steps",
    url: "https://dev.twitch.tv/console/apps",
  },
  {
    key: "igdb.client_secret",
    name: "settings.key.igdbSecret",
    steps: "settings.key.igdbSecret.steps",
    url: "https://dev.twitch.tv/console/apps",
  },
  {
    key: "steam.web_api_key",
    name: "settings.key.steamWeb",
    steps: "settings.key.steamWeb.steps",
    url: "https://steamcommunity.com/dev/apikey",
  },
  {
    key: "retroachievements.user",
    name: "settings.key.raUser",
    steps: "settings.key.raUser.steps",
    url: "https://retroachievements.org/settings",
  },
  {
    key: "retroachievements.key",
    name: "settings.key.raKey",
    steps: "settings.key.raKey.steps",
    url: "https://retroachievements.org/settings",
  },
] as const;

function KeyRow({ credKey, name, steps, url }: { credKey: string; name: string; steps: string; url: string }) {
  const t = useT();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const has = useHasCredential(credKey);
  const set = useSetCredential();
  const clear = useClearCredential();
  const [value, setValue] = useState("");
  const label = t(name);
  // Três estados: verificando, falha do cofre (a usuária não sabe se a chave existe) e o
  // resultado. Na falha, a linha mostra o erro e mantém REMOVER à mão (spec §9).
  const state: "checking" | "error" | "saved" | "missing" = has.isPending
    ? "checking"
    : has.isError
      ? "error"
      : has.data
        ? "saved"
        : "missing";
  const saved = state === "saved";
  const busy = set.isPending || clear.isPending;

  function onSave() {
    const v = value.trim();
    if (!v || busy) return;
    set.mutate(
      { key: credKey, value: v },
      {
        onSuccess: () => {
          setValue("");
          toast.show(t("settings.key.savedToast"));
        },
        onError: (e) => toast.show(errorText(e), { tone: "error" }),
      },
    );
  }

  return (
    <Opt className="set-key" data-testid={`key-${credKey}`}>
      <div className="set-key-head">
        <label className="set-label set-name mono" htmlFor={`key-${credKey}`}>
          {label}
        </label>
        <span
          className="set-state mono"
          data-saved={saved}
          data-state={state}
          aria-live="polite"
          aria-busy={state === "checking"}
          role={state === "error" ? "alert" : undefined}
        >
          {state === "checking"
            ? t("settings.key.checking")
            : state === "error"
              ? errorText(has.error)
              : saved
                ? t("settings.key.saved")
                : t("settings.key.notSaved")}
        </span>
      </div>
      <div className="set-row">
        <input
          id={`key-${credKey}`}
          className="field set-key-input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder={t("settings.key.placeholder")}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSave()}
        />
        <Button
          variant="outline"
          className="edit-btn"
          disabled={value.trim() === "" || busy}
          aria-label={`${t("settings.key.save")}: ${label}`}
          onClick={onSave}
        >
          {t("settings.key.save")}
        </Button>
        {state === "error" && (
          <Button
            variant="outline"
            className="edit-btn"
            aria-label={`${t("common.retry")}: ${label}`}
            onClick={() => void has.refetch()}
          >
            {t("common.retry")}
          </Button>
        )}
        {(saved || state === "error") && (
          <Button
            variant="outline"
            className="edit-btn"
            disabled={busy}
            aria-label={`${t("settings.key.remove")}: ${label}`}
            onClick={async () => {
              const ok = await confirm({
                title: t("settings.key.removeTitle", { name: label }),
                message: t("settings.key.removeBody"),
                confirmLabel: t("settings.key.remove"),
              });
              if (!ok) return;
              clear.mutate(credKey, {
                onSuccess: () => toast.show(t("settings.key.removedToast")),
                onError: (e) => toast.show(errorText(e, t), { tone: "error" }),
              });
            }}
          >
            {t("settings.key.remove")}
          </Button>
        )}
        {confirmDialog}
      </div>
      <p className="set-hint">
        <span className="mono">{t("settings.key.stepsTitle")}: </span>
        {t(steps)}{" "}
        <Button variant="ghost" size="sm" className="set-link" onClick={() => void api.openExternal(url)}>
          {t("settings.key.openPage")}
        </Button>
      </p>
    </Opt>
  );
}

/** Botão "Testar" do login do RetroAchievements: mostra "Conectado como …" ou o que fazer. */
function RaTest() {
  const t = useT();
  const [state, setState] = useState<"idle" | "testing" | "ok" | "noKeys" | "failed" | "offline">("idle");
  const [info, setInfo] = useState("");
  async function run() {
    setState("testing");
    try {
      const r = await api.raStatus();
      setInfo(t("settings.ra.connected", { user: r.user, points: new Intl.NumberFormat().format(r.points) }));
      setState("ok");
    } catch (e) {
      // Sem chave salva, chave recusada pelo site ou o site fora do ar.
      const code = (e as { code?: string })?.code;
      setState(code === "credentials" ? "noKeys" : code === "invalid_argument" ? "failed" : "offline");
    }
  }
  const failed = state === "noKeys" || state === "failed" || state === "offline";
  return (
    <Opt className="set-key" data-testid="ra-test">
      <div className="set-row">
        <Button variant="outline" className="edit-btn" disabled={state === "testing"} onClick={() => void run()}>
          {state === "testing" ? t("settings.ra.testing") : t("settings.ra.test")}
        </Button>
        <span
          className="set-state mono"
          data-saved={state === "ok"}
          data-state={failed ? "error" : undefined}
          aria-live="polite"
          role={failed ? "alert" : undefined}
        >
          {state === "ok" ? info : failed ? t(`settings.ra.${state}`) : ""}
        </span>
      </div>
    </Opt>
  );
}

/** `bare`: só a explicação e as chaves, para o passo da Boas-vindas, que já tem título. */
export default function Keys({ bare = false }: { bare?: boolean }) {
  const t = useT();
  const rows = CREDENTIALS.flatMap((c) => [
    <KeyRow key={c.key} credKey={c.key} name={c.name} steps={c.steps} url={c.url} />,
    ...(c.key === "retroachievements.key" ? [<RaTest key="ra-test" />] : []),
  ]);
  if (bare)
    return (
      <>
        <p className="set-hint">{t("settings.keysIntro")}</p>
        {rows}
      </>
    );
  return (
    <Group title={t("settings.keys")}>
      <p className="set-hint set-intro">{t("settings.keysIntro")}</p>
      {rows}
    </Group>
  );
}
