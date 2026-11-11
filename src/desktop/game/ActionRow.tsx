import { formatPlaytime, formatRelativeDay } from "../../data/format";
import { useT } from "../../data/i18n";
import { useSetFavorite } from "../../data/queries";
import type { GameDetail } from "../../data/types";
import { CornerButton } from "../../ui/Corners";
import { PencilIcon, StarIcon } from "../../ui/icons";
import Readout from "../../ui/Readout";
import { useLibrary } from "../LibraryContext";
import { latestSession, sessionSeconds } from "./sessions";


/** `▶ JOGAR`, a última sessão e os botões Favorito e Editar. */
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
  const now = Math.floor(Date.now() / 1000);
  const last = latestSession(game.sessions);
  const when = game.lastPlayed ?? last?.startedAt ?? null;

  return (
    <div className="action-row">
      <CornerButton
        className="play-button chamfer-lg mono"
        data-testid="play-button"
        disabled={busy || !game.installed}
        aria-busy={busy}
        title={game.installed ? undefined : t("page.notInstalled")}
        onClick={onPlay}
      >
        {busy ? t("page.busy") : t("grid.play")}
      </CornerButton>
      <div className="action-readouts">
        <Readout tone="dim">
          {when === null
            ? t("page.lastSessionNever")
            : last
              ? t("page.lastSession", {
                  when: formatRelativeDay(when, now),
                  time: formatPlaytime(sessionSeconds(last, now)),
                })
              : t("page.lastSessionDay", { when: formatRelativeDay(when, now) })}
        </Readout>
        {noPalette && <Readout tone="dim">{t("page.noPalette")}</Readout>}
      </div>
      {game.metadataState === "needs_confirm" && (
        <CornerButton
          className="confirm-meta chamfer-sm mono"
          data-testid="choose-metadata"
          onClick={() => lib.chooseMetadata(game.id)}
        >
          {t("page.chooseMetadata")}
        </CornerButton>
      )}
      <div className="action-icons">
        <CornerButton
          className="icon-action chamfer-sm tx-color"
          data-active={fav}
          aria-pressed={fav}
          aria-label={t("page.favorite")}
          title={t("page.favorite")}
          onClick={() => favorite.mutate({ id: game.id, on: !fav })}
        >
          <StarIcon filled={fav} />
        </CornerButton>
        <CornerButton
          className="icon-action chamfer-sm tx-color"
          aria-label={t("page.edit")}
          title={t("page.edit")}
          onClick={() => lib.editGame(game.id)}
        >
          <PencilIcon />
        </CornerButton>
      </div>
    </div>
  );
}
