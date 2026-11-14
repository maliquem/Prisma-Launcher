import { motion } from "motion/react";
import { useT } from "../../data/i18n";
import { useSetFavorite } from "../../data/queries";
import type { GameDetail } from "../../data/types";
import Button from "../../ui/Button";
import { StarIcon } from "../../ui/icons";
import { DUR, EASE_BOUNCE } from "../../ui/motion";
import { useLibrary } from "../LibraryContext";

/** Botões do hero: Jogar (cheio), Editar e Favorito (contornados). */
export default function ActionRow({
  game,
  noPalette,
  busy,
  onPlay,
}: {
  game: GameDetail;
  busy: boolean;
  onPlay: () => void;
  /** No modo "cor do jogo" sem paleta extraída. */
  noPalette: boolean;
}) {
  const t = useT();
  const lib = useLibrary();
  const favorite = useSetFavorite();

  const fav = favorite.isPending && favorite.variables ? favorite.variables.on : game.favorite;
  const playText = busy ? t("page.busy") : t("grid.play");

  return (
    <div className="action-row">
      <Button
        className="play-button"
        data-testid="play-button"
        disabled={busy || !game.installed}
        aria-busy={busy}
        title={game.installed ? undefined : t("page.notInstalled")}
        onClick={onPlay}
      >
        {/* A chave remonta o texto a cada troca: entra subindo 4px. */}
        <motion.span
          key={playText}
          className="play-text"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DUR.quick }}
        >
          {playText}
        </motion.span>
      </Button>
      <Button variant="outline" onClick={() => lib.editGame(game.id)}>
        {t("page.edit")}
      </Button>
      <Button
        variant="outline"
        className="icon-action tx-color"
        data-active={fav}
        aria-pressed={fav}
        aria-label={t("page.favorite")}
        title={t("page.favorite")}
        onClick={() => favorite.mutate({ id: game.id, on: !fav })}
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
      {game.metadataState === "needs_confirm" && (
        <Button
          variant="outline"
          className="confirm-meta"
          data-testid="choose-metadata"
          onClick={() => lib.chooseMetadata(game.id)}
        >
          {t("page.chooseMetadata")}
        </Button>
      )}
      {noPalette && (
        <span className="label action-note" data-tone="dim">
          {t("page.noPalette")}
        </span>
      )}
    </div>
  );
}
