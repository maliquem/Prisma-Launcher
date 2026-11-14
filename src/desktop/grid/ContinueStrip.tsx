import { assetUrl } from "../../data/assets";
import { formatPlaytime, formatRelativeDay } from "../../data/format";
import { useT } from "../../data/i18n";
import type { GameSummary } from "../../data/types";
import Button from "../../ui/Button";
import { useLaunching } from "./useLaunch";

/** Destaque "continuar jogando": o jogo instalado jogado mais recentemente, com a arte à direita. */
export default function ContinueStrip({
  game,
  onPlay,
  onDetails,
}: {
  game: GameSummary;
  onPlay: (id: number) => void;
  onDetails: (id: number) => void;
}) {
  const t = useT();
  const busy = useLaunching(game.id);
  const art = assetUrl(game.coverThumb);
  const when =
    game.lastPlayed === null
      ? t("format.never")
      : formatRelativeDay(game.lastPlayed, Math.floor(Date.now() / 1000));
  return (
    <div className="continue-strip" data-testid="continue-strip">
      {art && (
        <div
          className="continue-art"
          style={{ backgroundImage: `url("${art}")` }}
          aria-hidden
        />
      )}
      <div className="continue-text">
        <div className="continue-label mono">{t("grid.continue")}</div>
        <div className="continue-name" title={game.name}>
          {game.name}
        </div>
        <div className="continue-readout mono">
          {t("grid.continueReadout", {
            time: formatPlaytime(game.playtimeSecs),
            when,
          })}
        </div>
        <div className="continue-actions">
          <Button
            className="continue-play"
            aria-busy={busy}
            aria-disabled={busy}
            onClick={() => onPlay(game.id)}
          >
            {busy ? t("page.busy") : t("grid.play")}
          </Button>
          <Button variant="outline" onClick={() => onDetails(game.id)}>
            {t("grid.details")}
          </Button>
        </div>
      </div>
    </div>
  );
}
