import { useRef, useState } from "react";
import { backloggdMark, openBackloggdPage } from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useBackloggdGame, useBackloggdStatus } from "../../data/queries";
import { BACKLOGGD_STATUSES, type GameDetail } from "../../data/types";
import Button from "../../ui/Button";
import Popover from "../../ui/Popover";
import { useToast } from "../../ui/Toast";

/** Botão "Backloggd" da página do jogo: marca como Jogado (com o estado) e abre a página no site. */
export default function BackloggdMenu({ game }: { game: GameDetail }) {
  const t = useT();
  const toast = useToast();
  const status = useBackloggdStatus().data;
  const slug = useBackloggdGame(game.id).data;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  if (!status?.enabled || !status.signedIn) return null;

  const fail = (e: unknown) => toast.show(errorText(e), { tone: "error" });
  const mark = (id: number) => {
    setOpen(false);
    backloggdMark(game.id, id)
      .then(() => toast.show(t("backloggd.marked", { status: t(`backloggd.status${id}`) })))
      .catch(fail);
  };

  return (
    <span className="chip-anchor">
      <Button
        ref={ref}
        variant="outline"
        data-testid="backloggd-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Backloggd
      </Button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref}>
        <div className="sort-menu" role="menu" aria-label={t("backloggd.menu")}>
          {BACKLOGGD_STATUSES.map((id) => (
            <button key={id} type="button" role="menuitem" className="sort-item" onClick={() => mark(id)}>
              {t(`backloggd.status${id}`)}
            </button>
          ))}
          {slug && (
            <button
              type="button"
              role="menuitem"
              className="sort-item"
              onClick={() => {
                setOpen(false);
                openBackloggdPage(slug).catch(fail);
              }}
            >
              {t("backloggd.open")}
            </button>
          )}
        </div>
      </Popover>
    </span>
  );
}
