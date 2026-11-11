import { assetUrl } from "../../data/assets";
import { formatPlaytime, formatRelativeDay } from "../../data/format";
import { useT } from "../../data/i18n";
import type { GameSummary } from "../../data/types";
import Chamfer from "../../ui/Chamfer";
import { CornerButton } from "../../ui/Corners";
import { useLaunching } from "./useLaunch";

/** Faixa "continuar jogando": o jogo instalado jogado mais recentemente. */
export default function ContinueStrip({
  game,
  onPlay,
}: {
  game: GameSummary;
  onPlay: (id: number) => void;
}) {
  const t = useT();
  const busy = useLaunching(game.id);
  const art = assetUrl(game.coverThumb);
  const when =
    game.lastPlayed === null
      ? t("format.never")
      : formatRelativeDay(game.lastPlayed, Math.floor(Date.now() / 1000));
  return (
    <Chamfer size="lg" className="continue-strip" data-testid="continue-strip">
      {art && (
        <div
          className="continue-art"
          style={{ backgroundImage: `url("${art}")` }}
          aria-hidden
        />
      )}
      <div className="continue-fade" aria-hidden />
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
      </div>
      <CornerButton
        className="continue-play chamfer-lg mono"
        aria-busy={busy}
        aria-disabled={busy}
        onClick={() => onPlay(game.id)}
      >
        {busy ? t("page.busy") : t("grid.play")}
      </CornerButton>
    </Chamfer>
  );
}
