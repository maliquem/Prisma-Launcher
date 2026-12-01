import { useRef, useState } from "react";
import { useT } from "../../../data/i18n";
import Button from "../../../ui/Button";
import Popover from "../../../ui/Popover";

const VARS = ["PRISMA_GAME_ID", "PRISMA_GAME_NAME", "PRISMA_INSTALL_DIR", "PRISMA_STAGE"];

/** "Ajuda" das abas Ações e Scripts e das configurações: a ordem ao jogar e as variáveis dos scripts. */
export default function HelpPopover() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <span className="chip-anchor">
      <Button ref={ref} variant="outline" className="edit-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t("gameEdit.help")}
      </Button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} placement="bottom-end">
        <div className="ge-help" role="region" aria-label={t("gameEdit.help")} tabIndex={-1} autoFocus>
          <p className="mono ge-help-title">{t("gameEdit.helpOrder")}</p>
          <ol>
            {[1, 2, 3, 4, 5].map((n) => (
              <li key={n}>{t(`gameEdit.helpStep${n}`)}</li>
            ))}
          </ol>
          <p className="mono ge-help-title">{t("gameEdit.helpVars")}</p>
          <ul>
            {VARS.map((v) => (
              <li key={v}>
                <code>${`env:${v}`}</code>
              </li>
            ))}
          </ul>
          <p className="dialog-note">{t("gameEdit.helpPre")}</p>
        </div>
      </Popover>
    </span>
  );
}
