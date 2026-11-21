import { useRef, useState } from "react";
import { openManual, openRecompLauncher } from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useBackloggdStatus } from "../../data/queries";
import type { GameDetail } from "../../data/types";
import Button from "../../ui/Button";
import { MoreIcon } from "../../ui/icons";
import Popover from "../../ui/Popover";
import { useToast } from "../../ui/Toast";
import { useLibrary } from "../LibraryContext";
import BackloggdItems from "./BackloggdMenu";

/** Botão "⋯" da faixa do jogo: Backloggd, manual, abrir o launcher, escolher metadados e o aviso de arte sem cor. */
export default function MoreMenu({ game, noPalette }: { game: GameDetail; noPalette: boolean }) {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  const bk = useBackloggdStatus().data;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);

  const backloggd = !!bk?.enabled && bk.signedIn;
  const manual = !!(game.overrides.manual || game.recomp?.manual);
  const launcher = !!game.recomp?.launcher;
  const choose = game.metadataState === "needs_confirm";
  if (!backloggd && !manual && !launcher && !choose && !noPalette) return null;

  const close = () => setOpen(false);
  const run = (fn: () => unknown) => () => {
    close();
    Promise.resolve(fn()).catch((e) => toast.show(errorText(e), { tone: "error" }));
  };
  const item = (label: string, onClick: () => void, testId?: string) => (
    <button type="button" role="menuitem" className="sort-item" data-testid={testId} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <span className="chip-anchor">
      <Button
        ref={ref}
        variant="outline"
        className="icon-action tx-color"
        data-testid="more-button"
        data-note={noPalette || undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("page.more")}
        title={t("page.more")}
        onClick={() => setOpen((o) => !o)}
      >
        <MoreIcon />
      </Button>
      <Popover open={open} onClose={close} anchorRef={ref}>
        <div className="sort-menu" role="menu" aria-label={t("page.more")}>
          {manual && item(t("page.manual"), run(() => openManual(game.id)))}
          {launcher && item(t("page.openLauncher"), run(() => openRecompLauncher(game.id)))}
          {choose && item(t("page.chooseMetadata"), run(() => lib.chooseMetadata(game.id)), "choose-metadata")}
          {backloggd && <BackloggdItems game={game} close={close} />}
          {noPalette && (
            <span className="label more-note" data-tone="dim">
              {t("page.noPalette")}
            </span>
          )}
        </div>
      </Popover>
    </span>
  );
}
