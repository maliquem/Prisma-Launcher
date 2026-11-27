import { useMemo, useState, type CSSProperties } from "react";
import { assetUrl } from "../../data/assets";
import { useT } from "../../data/i18n";
import { useAchievementHighlights } from "../../data/queries";
import AnimatedNumber from "../../ui/AnimatedNumber";
import { AchievementStar } from "../../ui/AchievementStar";
import Button from "../../ui/Button";
import ResizeHandle, { useResizableWidth } from "../../ui/ResizeHandle";
import Segmented from "../../ui/Segmented";
import { useLibrary } from "../LibraryContext";
import GameAchievements from "./GameAchievements";
import { ACH_FILTERS, achGames, filterGames, totals, type AchFilter, type AchGame } from "./summary";
import "./achievements.css";

/** Aba Conquistas (Estante): jogos e totais à esquerda, as conquistas do escolhido à direita. */
export default function AchievementsPage({
  onOpenPage,
  initialId = null,
  initialItem = null,
}: {
  onOpenPage: (id: number) => void;
  /** Jogo já escolhido ao abrir (o "Ir para › Conquistas" do menu). */
  initialId?: number | null;
  /** Conquista de `initialId` a mostrar ao abrir. */
  initialItem?: string | null;
}) {
  const t = useT();
  const lib = useLibrary();
  const [filter, setFilter] = useState<AchFilter>("all");
  const [picked, setPicked] = useState<number | null>(initialId);
  const list = useMemo(() => achGames(lib.games), [lib.games]);
  // Sem escolha, abre no jogo da conquista mais recente.
  const recent = useAchievementHighlights(1).data?.recent[0]?.gameId;
  // O mínimo cabe os quatro filtros em PT numa linha.
  const side = useResizableWidth({ key: "ui.ach_side_width", def: 360, min: 360, max: 600 });

  // Biblioteca ainda carregando: nada, em vez do aviso de "nenhum jogo".
  if (lib.isLoading) return <div className="achp" />;
  if (list.length === 0) {
    return (
      <div className="achp">
        <div className="achp-empty">
          <p>{t("achPage.empty")}</p>
          <Button variant="outline" onClick={lib.openSettings}>
            {t("achPage.openSettings")}
          </Button>
        </div>
      </div>
    );
  }

  const sum = totals(list);
  const shown = filterGames(list, filter);
  // O jogo aberto à direita é sempre um dos que o filtro mostra.
  const selId = [picked, recent].find((id) => id != null && shown.some((g) => g.game.id === id)) ?? shown[0]?.game.id;
  const sel = shown.find((g) => g.game.id === selId);
  return (
    <div className="achp" style={{ "--side-w": `${side.width}px` } as CSSProperties}>
      <aside className="achp-side">
        <div className="achp-sum">
          <span className="achp-lbl mono">{t("achPage.collection")}</span>
          <div className="achp-big">
            <AnimatedNumber value={sum.unlocked} />
            <span> / {sum.total}</span>
          </div>
          <div className="achp-mix" aria-hidden>
            {list.map((g) => (
              <i key={g.game.id} className={g.unlocked === g.total ? "is-done" : undefined} style={{ flexGrow: g.unlocked }} />
            ))}
            <i className="rest" style={{ flexGrow: sum.total - sum.unlocked }} />
          </div>
          <dl className="achp-stats">
            <Stat label={t("achPage.games")} value={String(sum.games)} />
            <Stat label={t("achPage.complete")} value={String(sum.complete)} />
            <Stat label={t("achPage.average")} value={`${Math.round(sum.average * 100)}%`} />
            <Stat label={t("achPage.missing")} value={String(sum.total - sum.unlocked)} />
          </dl>
        </div>
        <Segmented<AchFilter>
          value={filter}
          label={t("achPage.filter")}
          onChange={setFilter}
          options={ACH_FILTERS.map((f) => ({ value: f, label: t(`achPage.filter.${f}`) }))}
        />
        {shown.length === 0 && (
          <div className="achp-filter-none">
            <p>{t("achPage.emptyGamesFilter")}</p>
            <Button variant="outline" size="sm" onClick={() => setFilter("all")}>
              {t("achPage.clearFilter")}
            </Button>
          </div>
        )}
        <ul className="achp-games">
          {shown.map((g, i) => (
            <li key={g.game.id} style={{ "--i": i } as React.CSSProperties}>
              <GameRow g={g} selected={g.game.id === selId} onOpen={() => setPicked(g.game.id)} />
            </li>
          ))}
        </ul>
      </aside>
      <ResizeHandle size={side} label={t("list.resize")} />
      {sel && (
        <GameAchievements
          key={sel.game.id}
          game={sel.game}
          known={sel}
          target={sel.game.id === initialId ? initialItem : null}
          onOpenPage={() => onOpenPage(sel.game.id)}
        />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="mono">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function GameRow({ g, selected, onOpen }: { g: AchGame; selected: boolean; onOpen: () => void }) {
  const t = useT();
  const icon = assetUrl(g.game.iconThumb ?? g.game.coverThumb);
  const done = g.unlocked === g.total;
  return (
    <button type="button" className="achp-row" aria-pressed={selected} onClick={onOpen}>
      <span className="achp-row-icon">{icon && <img src={icon} alt="" draggable={false} />}</span>
      <span className="achp-row-name">
        <strong>{g.game.name}</strong>
        <span className="mono">
          {g.unlocked}/{g.total} · {t(`source.${g.game.source}`)}
        </span>
      </span>
      <span className="achp-row-pc">
        {done && <AchievementStar label={t("stats.allAchievements")} />}
        {Math.round(g.ratio * 100)}%
      </span>
      <span className={`achp-bar achp-row-bar${done ? " is-done" : ""}`} aria-hidden>
        <i style={{ transform: `scaleX(${g.ratio})` }} />
      </span>
    </button>
  );
}
