import { useEffect, useRef, useState } from "react";
import { useT } from "../../data/i18n";
import { modalOpen } from "../../ui/focusTrap";
import Button from "../../ui/Button";
import ViewSwap from "../../ui/ViewSwap";
import Appearance from "./Appearance";
import EmulatorsPage from "./emulators/EmulatorsPage";
import General from "./General";
import Keys from "./Keys";
import Library from "./Library";
import PrismaSettings from "./PrismaSettings";
import Scripts from "./Scripts";
import SocialSettings from "./SocialSettings";
import "../edit/edit.css";
import "./settings.css";
import { ArrowLeftIcon } from "../../ui/icons";

function isTyping(el: EventTarget | null): boolean {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))
  );
}

/** As configurações, no lugar da área da biblioteca. Esc volta (fora de um campo). */
export default function SettingsPage({ onBack }: { onBack: () => void }) {
  const t = useT();
  const root = useRef<HTMLDivElement | null>(null);
  // A subpágina Emuladores fica no lugar das seções; voltar (ou Esc) volta às configurações.
  const [sub, setSub] = useState<"emulators" | null>(null);
  // Emuladores com rascunho não salvo pergunta antes de sair.
  const canLeave = useRef<(() => Promise<boolean>) | null>(null);
  const back = sub
    ? () => void (canLeave.current?.() ?? Promise.resolve(true)).then((ok) => ok && setSub(null))
    : onBack;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !isTyping(e.target) && !modalOpen()) {
        e.preventDefault();
        back();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back]);

  // Ao abrir e a cada troca de subpágina: o botão que abriu sumiu, o foco não cai no body.
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, [sub]);

  return (
    <div
      className="settings"
      ref={root}
      tabIndex={-1}
      data-testid="settings-page"
      data-wide={sub ? "" : undefined}
    >
      <div className="settings-head">
        <Button variant="ghost" className="settings-back" onClick={back}>
          <ArrowLeftIcon /> {t("page.back")}
        </Button>
        <h1 className="mono">{t(sub ? "emu.title" : "settings.title")}</h1>
      </div>
      <ViewSwap view={sub ?? "main"}>
        {sub === "emulators" ? (
          <EmulatorsPage canLeave={canLeave} />
        ) : (
          <div className="settings-body">
            <Appearance />
            <Library />
            <section className="set-section" aria-labelledby="set-emulators">
              <h2 id="set-emulators" className="set-title">
                {t("emu.title")}
              </h2>
              <div className="set-field">
                <Button
                  variant="outline"
                  className="edit-btn"
                  onClick={() => setSub("emulators")}
                >
                  {t("emu.open")}
                </Button>
                <p className="set-hint">{t("emu.openHint")}</p>
              </div>
            </section>
            <Keys />
            <PrismaSettings />
            <Scripts />
            <SocialSettings />
            <General />
          </div>
        )}
      </ViewSwap>
    </div>
  );
}
