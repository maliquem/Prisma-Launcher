import { useRef, useState } from "react";
import { motion } from "motion/react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { usePlayActions, useSetFavorite } from "../../data/queries";
import type { ActionRef, GameDetail } from "../../data/types";
import Button from "../../ui/Button";
import { DownloadIcon, StarIcon, PlayIcon } from "../../ui/icons";
import Popover from "../../ui/Popover";
import { useToast } from "../../ui/Toast";
import { DUR, EASE_BOUNCE } from "../../ui/motion";
import { useLibrary } from "../LibraryContext";
import MoreMenu from "./MoreMenu";

import { storePlan, storesOf } from "../grid/storeChoice";

/** Botões da faixa: Jogar (o único cheio), Editar, Saves, Favorito e o menu "⋯" (contornados). */
export default function ActionRow({
  game,
  noPalette,
  busy,
  onPlay,
}: {
  game: GameDetail;
  busy: boolean;
  /** Sem ação: a padrão. Com o menu, a escolhida. */
  onPlay: (action?: ActionRef) => void;
  /** No modo "cor do jogo" sem paleta extraída. */
  noPalette: boolean;
}) {
  const t = useT();
  const lib = useLibrary();
  const favorite = useSetFavorite();
  const toast = useToast();

  const fav = favorite.isPending && favorite.variables ? favorite.variables.on : game.favorite;
  const playText = busy ? t("page.busy") : t("grid.play");
  // Mais de uma ação de jogar: o Jogar abre um menu para escolher.
  const actions = usePlayActions(game.id).data ?? [];
  const menu = actions.length > 1;
  const [open, setOpen] = useState(false);
  const playRef = useRef<HTMLButtonElement>(null);
  // Comprado e não instalado: o botão principal instala pelo app da loja (ou pergunta em qual).
  const plan = game.installed ? null : storePlan(game);
  const install = plan && (plan.kind === "install" || plan.kind === "ask");
  const target = plan?.kind === "install" ? storesOf(game).find((s) => s.id === plan.id) : undefined;

  return (
    <div className="action-row">
      {install ? (
        <Button
          className="play-button"
          data-testid="install-button"
          disabled={busy}
          aria-haspopup={target ? undefined : "dialog"}
          title={target ? t("page.installIn", { store: t(`source.${target.source}`) }) : undefined}
          onClick={() => onPlay()}
        >
          <DownloadIcon /> {t("page.install")}
        </Button>
      ) : (
      <span className="chip-anchor">
      <Button
        ref={playRef}
        className="play-button"
        data-testid="play-button"
        disabled={busy || !game.installed}
        aria-busy={busy}
        aria-haspopup={menu ? "menu" : undefined}
        aria-expanded={menu ? open : undefined}
        title={game.installed ? undefined : t("page.notInstalled")}
        onClick={() => (menu ? setOpen((o) => !o) : onPlay())}
      >
        {/* A chave remonta o texto a cada troca: entra subindo 4px. */}
        <motion.span
          key={playText}
          className="play-text"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DUR.quick }}
        >
          {!busy && <PlayIcon />} {playText}
        </motion.span>
      </Button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={playRef}>
        <div className="sort-menu" role="menu" aria-label={t("page.playMenu")}>
          {actions.map((a) => (
            <button
              key={a.action}
              type="button"
              role="menuitem"
              className="sort-item"
              data-default={a.isDefault || undefined}
              onClick={() => {
                setOpen(false);
                onPlay(a.action);
              }}
            >
              {a.action === "integration" ? t("page.playIntegration") : a.name}
              {a.isDefault && <span className="label" data-tone="dim"> · {t("page.playDefault")}</span>}
            </button>
          ))}
        </div>
      </Popover>
      </span>
      )}
      <Button variant="outline" onClick={() => lib.editGame(game.id)}>
        {t("page.edit")}
      </Button>
      {/* Como "Ir para > Backup de saves": com o backup desligado, a aba Saves pergunta se liga. Emulador tem o
          backup dele em Configurações → Emuladores, não por jogo. */}
      {game.source !== "emulator" && (
        <Button variant="outline" onClick={() => lib.openSaves(game.id)}>
          {t("nav.saves")}
        </Button>
      )}
      <Button
        variant="outline"
        className="icon-action tx-color"
        data-active={fav}
        aria-pressed={fav}
        aria-label={t("page.favorite")}
        title={t("page.favorite")}
        onClick={() =>
          favorite.mutate(
            { id: game.id, on: !fav },
            { onError: (e) => toast.show(errorText(e), { tone: "error" }) },
          )
        }
      >
        <motion.span
          key={fav ? "on" : "off"}
          className="icon-action-glyph"
          initial={fav ? { scale: 0.6 } : false}
          animate={{ scale: 1 }}
          transition={{ duration: DUR.fast, ease: EASE_BOUNCE }}
        >
          <StarIcon filled={fav} />
        </motion.span>
      </Button>
      <MoreMenu game={game} noPalette={noPalette} />
    </div>
  );
}
