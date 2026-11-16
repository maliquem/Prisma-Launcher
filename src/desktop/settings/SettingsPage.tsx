import { useEffect, useRef } from "react";
import { useT } from "../../data/i18n";
import Button from "../../ui/Button";
import Appearance from "./Appearance";
import General from "./General";
import Keys from "./Keys";
import Library from "./Library";
import PrismaSettings from "./PrismaSettings";
import Scripts from "./Scripts";
import SocialSettings from "./SocialSettings";
import "../edit/edit.css";
import "./settings.css";

function isTyping(el: EventTarget | null): boolean {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))
  );
}

/** As configurações, no lugar da área da biblioteca. Esc volta (fora de um campo). */
export default function SettingsPage({ onBack }: { onBack: () => void }) {
  const t = useT();
  const root = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !isTyping(e.target)) {
        e.preventDefault();
        onBack();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="settings" ref={root} tabIndex={-1} data-testid="settings-page">
      <div className="settings-head">
        <Button variant="ghost" className="settings-back" onClick={onBack}>
          {t("page.back")}
        </Button>
        <h1 className="mono">{t("settings.title")}</h1>
      </div>
      <div className="settings-body">
        <Appearance />
        <Library />
        <Keys />
        <PrismaSettings />
        <Scripts />
        <SocialSettings />
        <General />
      </div>
    </div>
  );
}
