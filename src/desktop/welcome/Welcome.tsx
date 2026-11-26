import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { guideUrl } from "../../data/guide";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useSetting } from "../../data/queries";
import Button from "../../ui/Button";
import { CheckIcon, PrismaMark } from "../../ui/icons";
import { useErrorToast } from "../../ui/Toast";
import WindowControls from "../../ui/WindowControls";
import { WELCOME_DONE_KEY } from "../settings/General";
import { useSave } from "../settings/useSave";
import { GROUPS, STEPS } from "./steps";
import "../settings/settings.css";
import "./welcome.css";

/** Passo aberto: trocar o modo ou a pasta das mídias reabre o launcher, que volta para o mesmo passo. */
export const STEP_KEY = "welcome.step";
const LAST = STEPS.length - 1;
const nn = (n: number) => String(n + 1).padStart(2, "0");

/**
 * Primeira execução em 14 passos, com o trilho à esquerda. Cada passo grava na hora (as mesmas peças das
 * Configurações); Continuar e Pular só andam e Pular tudo vai ao resumo. Nada pesado roda antes: só ao sair
 * do resumo o launcher grava `welcome.done` e começa a procurar os jogos (o núcleo espera essa chave).
 */
export default function Welcome() {
  const t = useT();
  const save = useSave();
  const qc = useQueryClient();
  const showError = useErrorToast();
  const stored = useSetting(STEP_KEY, "0");
  const i = Math.min(LAST, Math.max(0, Number(stored.value) || 0));
  const [seen, setSeen] = useState(i);
  // O passo gravado chega depois do primeiro render: o que veio antes dele conta como visto.
  useEffect(() => setSeen((s) => Math.max(s, i)), [i]);
  const [leaving, setLeaving] = useState(false);
  const step = STEPS[i];
  const Body = step.Body;

  const go = (n: number) => {
    setSeen((s) => Math.max(s, n, i));
    save(STEP_KEY, String(n), String(i));
  };

  async function finish() {
    if (leaving) return;
    setLeaving(true);
    try {
      // Reaberta pelas Configurações, a tela recomeça do primeiro passo.
      await api.setSetting(STEP_KEY, "0");
      // Grava antes de procurar: a varredura de ROMs e as lojas no núcleo esperam esta chave.
      await api.setSetting(WELCOME_DONE_KEY, "true");
      // A importação já varre as pastas de ROMs novas e, depois, as lojas e as conquistas.
      void api.refreshLibrary().catch(() => {});
      qc.setQueryData(keys.setting(WELCOME_DONE_KEY), "true");
    } catch (e) {
      setLeaving(false);
      showError(e);
    }
  }

  // Trocar de passo leva o foco ao título novo e a rolagem ao topo.
  const title = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
    if (moved.current) title.current?.focus();
    moved.current = true;
  }, [i]);

  if (stored.isPending) return null;
  const group = GROUPS.find((g) => i >= g.from && i < g.to) ?? GROUPS[0];

  return (
    <div className="wel">
      <header className="win-strip" data-tauri-drag-region>
        <span className="win-title" data-tauri-drag-region>
          <PrismaMark size={16} />
          Prisma Launcher
        </span>
        <WindowControls />
      </header>
      <div className="wel-shell">
        <nav className="wel-rail" aria-label={t("welcome.stepsLabel")}>
          <h1>{t("welcome.title")}</h1>
          <p className="wel-count mono">{t("welcome.count", { n: i + 1, total: STEPS.length })}</p>
          <div className="wel-bar-track" aria-hidden>
            <i style={{ transform: `scaleX(${i / LAST})` }} />
          </div>
          {GROUPS.map((g) => (
            <div className="wel-grp" key={g.id}>
              <b className="mono">{t(`welcome.group.${g.id}`)}</b>
              {STEPS.slice(g.from, g.to).map((s, k) => {
                const n = g.from + k;
                const done = n < seen && n !== i;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-current={n === i ? "step" : undefined}
                    data-done={done || undefined}
                    onClick={() => go(n)}
                  >
                    <span className="wel-n mono">{nn(n)}</span>
                    {t(`welcome.step.${s.id}`)}
                    {done && (
                      <>
                        <span className="wel-ok" aria-hidden>
                          <CheckIcon />
                        </span>
                        <span className="sr-only">, {t("welcome.stepDone")}</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="wel-main">
          <div className="wel-scroll" ref={scroll}>
            <section key={step.id} className="settings wel-step" aria-labelledby="wel-step-title">
              <p className="wel-kicker mono">
                <em>{nn(i)}</em>
                {t(`welcome.group.${group.id}`)}
              </p>
              <h2 id="wel-step-title" ref={title} tabIndex={-1}>
                {t(`welcome.title.${step.id}`)}
              </h2>
              <Body go={go} />
            </section>
          </div>
          <footer className="wel-foot">
            {i < LAST && (
              <Button variant="ghost" className="edit-btn" onClick={() => go(LAST)}>
                {t("welcome.skipAll")}
              </Button>
            )}
            <Button variant="ghost" className="edit-btn" onClick={() => void api.openExternal(guideUrl())}>
              {t("common.guide")}
            </Button>
            <span className="wel-grow" />
            {i > 0 && (
              <Button variant="outline" onClick={() => go(i - 1)}>
                {t("welcome.back")}
              </Button>
            )}
            {i < LAST ? (
              <>
                <Button variant="ghost" onClick={() => go(i + 1)}>
                  {t("welcome.skip")}
                </Button>
                <Button onClick={() => go(i + 1)}>{t("welcome.next")}</Button>
              </>
            ) : (
              <Button aria-disabled={leaving} onClick={() => void finish()}>
                {t("welcome.summary.go")}
              </Button>
            )}
          </footer>
        </div>
      </div>
    </div>
  );
}
