import { useState, type ComponentType } from "react";
import { useT } from "../../data/i18n";
import Button from "../../ui/Button";
import Autostart from "../settings/Autostart";
import { AutoUpdateCheck, LanguageChoice, OnCloseChoice, StartFullscreenChoice } from "../settings/General";
import { importAchievementsAfterScan } from "./afterScan";

export interface StepProps {
  /** Grava `welcome.done` e vai para a biblioteca. */
  onFinish: () => void;
}

function Language() {
  return <LanguageChoice />;
}

function Behavior() {
  return (
    <>
      <Autostart />
      <OnCloseChoice />
      <StartFullscreenChoice />
      <AutoUpdateCheck />
    </>
  );
}

function Achievements() {
  const t = useT();
  const [queued, setQueued] = useState(false);
  return (
    <div className="set-field">
      <p className="welcome-text">{t("welcome.ach.text")}</p>
      <div className="set-row">
        <Button
          disabled={queued}
          onClick={() => {
            setQueued(true);
            importAchievementsAfterScan();
          }}
        >
          {queued ? t("welcome.ach.queued") : t("welcome.ach.import")}
        </Button>
      </div>
      <p className="set-hint">{t("welcome.ach.hint")}</p>
    </div>
  );
}

export const STEPS: { id: string; Body: ComponentType<StepProps> }[] = [
  { id: "language", Body: Language },
  { id: "behavior", Body: Behavior },
  { id: "achievements", Body: Achievements },
];
