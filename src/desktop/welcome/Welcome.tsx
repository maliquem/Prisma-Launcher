import { useState } from "react";
import * as api from "../../data/api";
import { guideUrl } from "../../data/guide";
import { useT } from "../../data/i18n";
import Button from "../../ui/Button";
import { WELCOME_DONE_KEY } from "../settings/General";
import { useSave } from "../settings/useSave";
import { STEPS } from "./steps";
import "../settings/settings.css";
import "./welcome.css";

/**
 * Primeira execução: um passo por vez. Cada passo grava na hora, então fechar no meio não perde nada;
 * Continuar e Pular só andam. Terminar (ou Pular tudo) grava `welcome.done` e o App troca de tela.
 */
export default function Welcome() {
  const t = useT();
  const save = useSave();
  const [i, setI] = useState(0);
  const step = STEPS[i];
  const last = i === STEPS.length - 1;
  const finish = () => save(WELCOME_DONE_KEY, "true", "false");
  const Body = step.Body;

  return (
    <main className="welcome">
      <header className="welcome-head">
        <h1>{t("welcome.title")}</h1>
        <ol className="welcome-steps" aria-label={t("welcome.stepsLabel")}>
          {STEPS.map((s, n) => (
            <li key={s.id} data-done={n < i}>
              <button
                type="button"
                className="mono"
                aria-current={n === i ? "step" : undefined}
                onClick={() => setI(n)}
              >
                {t(`welcome.step.${s.id}`)}
              </button>
            </li>
          ))}
        </ol>
      </header>

      <section key={step.id} className="welcome-body" aria-labelledby="welcome-step-title">
        <h2 id="welcome-step-title" className="set-title">
          {t(`welcome.step.${step.id}`)}
        </h2>
        <Body onFinish={finish} />
      </section>

      <footer className="welcome-nav">
        <Button variant="ghost" onClick={finish}>
          {t("welcome.skipAll")}
        </Button>
        <Button variant="ghost" onClick={() => void api.openExternal(guideUrl())}>
          {t("common.guide")}
        </Button>
        <span className="welcome-spacer" />
        {i > 0 && (
          <Button variant="outline" onClick={() => setI(i - 1)}>
            {t("welcome.back")}
          </Button>
        )}
        {!last && (
          <>
            <Button variant="ghost" onClick={() => setI(i + 1)}>
              {t("welcome.skip")}
            </Button>
            <Button onClick={() => setI(i + 1)}>{t("welcome.next")}</Button>
          </>
        )}
      </footer>
    </main>
  );
}
