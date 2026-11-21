import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useHltbStatus } from "../../data/queries";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { Check, Group, Row } from "./layout";

/** How Long to Beat: duração da campanha e envio das sessões. Desligado por padrão. */
export default function Hltb({ bare }: { bare?: boolean }) {
  const t = useT();
  const toast = useToast();
  const s = useHltbStatus().data;
  if (!s) return null;

  // O núcleo avisa pelo evento `hltb-changed`; aqui só mostra o erro, se houver.
  const run = (p: Promise<unknown>) => void p.catch((e) => toast.show(errorText(e), { tone: "error" }));

  let state = t("settings.hltbOk");
  if (s.state === "sign_in") state = t("settings.hltbSignInAgain");
  else if (s.state === "site_changed") state = t("settings.hltbChanged");
  else if (s.queued > 0) state = t("settings.hltbQueued", { n: s.queued });

  return (
    <Group title={t("settings.hltb")} bare={bare}>
      <Check
        label={t("settings.hltbEnable")}
        hint={t("settings.hltbEnableHint")}
        checked={s.enabled}
        onChange={(on) => run(api.hltbSetEnabled(on))}
      />
      {s.enabled && (
        <>
          <Row name={t("settings.hltbAccount")} hint={t("settings.hltbAccountHint")}>
            <p className="set-value" data-testid="hltb-account">
              {s.user ? t("settings.hltbSignedAs", { name: s.user }) : t("settings.hltbNoAccount")}
            </p>
            {/* Sessão vencida: entrar de novo sobrescreve o cookie; sair não apaga a fila. */}
            {(!s.user || s.state === "sign_in") && (
              <Button variant="outline" className="edit-btn" onClick={() => run(api.hltbLogin())}>
                {t("settings.hltbSignIn")}
              </Button>
            )}
            {s.user && (
              <Button variant="outline" className="edit-btn" onClick={() => run(api.hltbLogout())}>
                {t("settings.hltbSignOut")}
              </Button>
            )}
          </Row>
          <Row name={t("settings.hltbState")}>
            <p className="set-value" data-testid="hltb-state">
              {state}
            </p>
            {s.state === "site_changed" ? (
              <Button variant="outline" className="edit-btn" onClick={() => run(api.hltbFlush(true))}>
                {t("settings.hltbRetry")}
              </Button>
            ) : (
              s.queued > 0 &&
              s.state === "ok" &&
              s.user && (
                <Button variant="outline" className="edit-btn" onClick={() => run(api.hltbFlush(false))}>
                  {t("settings.hltbSendNow")}
                </Button>
              )
            )}
          </Row>
          <Row name={t("settings.hltbClear")} hint={t("settings.hltbClearHint")}>
            <Button variant="outline" className="edit-btn" onClick={() => run(api.hltbClear())}>
              {t("settings.hltbClear")}
            </Button>
          </Row>
        </>
      )}
      <p className="set-hint">{t("settings.hltbRisk")}</p>
    </Group>
  );
}
