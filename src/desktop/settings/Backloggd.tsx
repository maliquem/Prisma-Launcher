import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useBackloggdStatus } from "../../data/queries";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { useConfirm } from "../edit/ConfirmDialog";
import { Check, Group, Row } from "./layout";

/** Backloggd: "Jogando" ao abrir um jogo e "Jogado" escolhido na página dele. Desligado por padrão. */
export default function Backloggd({ bare }: { bare?: boolean }) {
  const t = useT();
  const toast = useToast();
  const [confirm, dialog] = useConfirm();
  const s = useBackloggdStatus().data;
  if (!s) return null;

  // O núcleo avisa pelo evento `backloggd-changed`; aqui só mostra o erro, se houver.
  const run = (p: Promise<unknown>) => void p.catch((e) => toast.show(errorText(e), { tone: "error" }));

  // Ligar escreve na conta da pessoa num site sem API: o aviso vem antes, toda vez.
  const setEnabled = async (on: boolean) => {
    if (
      on &&
      !(await confirm({
        title: t("settings.backloggdRiskTitle"),
        message: t("settings.backloggdRisk"),
        confirmLabel: t("settings.backloggdRiskConfirm"),
      }))
    )
      return;
    run(api.backloggdSetEnabled(on));
  };

  let state = t("settings.hltbOk");
  if (s.state === "sign_in") state = t("settings.backloggdSignInAgain");
  else if (s.state === "no_igdb") state = t("settings.backloggdNoIgdb");
  else if (s.state === "site_changed") state = t("settings.backloggdChanged");
  else if (s.queued > 0) state = t("settings.backloggdQueued", { n: s.queued });

  return (
    <Group title={t("settings.backloggd")} bare={bare}>
      <Check
        label={t("settings.backloggdEnable")}
        hint={t("settings.backloggdEnableHint")}
        checked={s.enabled}
        onChange={(on) => void setEnabled(on)}
      />
      {s.enabled && (
        <>
          <Row name={t("settings.hltbAccount")} hint={t("settings.backloggdAccountHint")}>
            <p className="set-value" data-testid="backloggd-account">
              {s.signedIn ? t("settings.backloggdSignedIn") : t("settings.hltbNoAccount")}
            </p>
            {(!s.signedIn || s.state === "sign_in") && (
              <Button variant="outline" className="edit-btn" onClick={() => run(api.backloggdLogin())}>
                {t("settings.hltbSignIn")}
              </Button>
            )}
            {s.signedIn && (
              <Button variant="outline" className="edit-btn" onClick={() => run(api.backloggdLogout())}>
                {t("settings.hltbSignOut")}
              </Button>
            )}
          </Row>
          <Row name={t("settings.hltbState")}>
            <p className="set-value" data-testid="backloggd-state">
              {state}
            </p>
            {(s.state === "site_changed" || s.state === "no_igdb") && s.signedIn && (
              <Button variant="outline" className="edit-btn" onClick={() => run(api.backloggdFlush(true))}>
                {t("settings.hltbRetry")}
              </Button>
            )}
          </Row>
          <Row name={t("settings.backloggdClear")} hint={t("settings.backloggdClearHint")}>
            <Button variant="outline" className="edit-btn" onClick={() => run(api.backloggdClear())}>
              {t("settings.backloggdClear")}
            </Button>
          </Row>
        </>
      )}
      <p className="set-hint">{t("settings.backloggdRisk")}</p>
      {dialog}
    </Group>
  );
}
