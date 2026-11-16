import { useState } from "react";
import { useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import type { Stage } from "../../data/types";
import HelpPopover from "../edit/game/HelpPopover";
import { STAGES } from "../edit/game/tabs/Scripts";
import { useSave } from "./useSave";
import "../edit/game/game-edit.css";

/** Um script global; grava ao sair do campo. */
function GlobalScript({ stage }: { stage: Stage }) {
  const t = useT();
  const save = useSave();
  const key = `scripts.global.${stage}`;
  const saved = useSetting(key, "").value;
  const [body, setBody] = useState<string | null>(null);
  const id = `set-script-${stage}`;
  return (
    <div className="set-field">
      <label className="mono set-label" htmlFor={id}>
        {t(`gameEdit.scripts.${stage}`)}
      </label>
      <textarea
        id={id}
        className="mono ge-code"
        rows={4}
        spellCheck={false}
        value={body ?? saved}
        onChange={(e) => setBody(e.target.value)}
        onBlur={() => {
          if (body !== null && body !== saved) save(key, body, saved);
          setBody(null);
        }}
      />
    </div>
  );
}

/** Scripts que rodam em todo jogo, antes do script do jogo (quando ele deixa). */
export default function Scripts() {
  const t = useT();
  return (
    <section className="set-section" aria-labelledby="set-scripts">
      <div className="set-row">
        <h2 id="set-scripts" className="set-title">
          {t("settings.scripts")}
        </h2>
        <HelpPopover />
      </div>
      <p className="set-hint">{t("settings.scriptsHint")}</p>
      {STAGES.map((s) => (
        <GlobalScript key={s} stage={s} />
      ))}
    </section>
  );
}
