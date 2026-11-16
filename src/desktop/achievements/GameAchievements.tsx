import { useT } from "../../data/i18n";
import { useAchievements } from "../../data/queries";
import type { GameSummary } from "../../data/types";
import Button from "../../ui/Button";
import { FilteredAchievements } from "../game/AchievementsList";
import { orderAchievements } from "../game/achievements";

/** Conquistas de um jogo dentro da aba, com Voltar e o atalho para a página do jogo. */
export default function GameAchievements({
  game,
  onBack,
  onOpenPage,
}: {
  game: GameSummary;
  onBack: () => void;
  onOpenPage: () => void;
}) {
  const t = useT();
  const data = useAchievements(game.id).data;
  return (
    <section className="achp-game" aria-label={game.name}>
      <div className="achp-game-head">
        <Button variant="ghost" onClick={onBack}>
          {t("achPage.back")}
        </Button>
        <h2 className="achp-game-name">{game.name}</h2>
        {data && (
          <span className="ach-count mono">
            {data.unlocked}/{data.total}
          </span>
        )}
        <Button variant="outline" onClick={onOpenPage}>
          {t("achPage.openGame")}
        </Button>
      </div>
      {data && data.total > 0 && (
        <div className="ach-progress" aria-hidden>
          <i style={{ transform: `scaleX(${data.unlocked / data.total})` }} />
        </div>
      )}
      {data && <FilteredAchievements items={orderAchievements(data.items)} />}
    </section>
  );
}
