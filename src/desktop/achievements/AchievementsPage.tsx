import { useMemo, useState } from "react";
import { assetUrl } from "../../data/assets";
import { useT } from "../../data/i18n";
import { useAchievementHighlights } from "../../data/queries";
import type { GameSummary, HighlightItem } from "../../data/types";
import { AchievementIcon, AchievementMeta } from "../game/AchievementParts";
import SectionTitle from "../game/SectionTitle";
import { useLibrary } from "../LibraryContext";
import GameAchievements from "./GameAchievements";
import { ACH_FILTERS, achGames, filterGames, totals, type AchFilter } from "./summary";
import "./achievements.css";

const HIGHLIGHTS = 12;

/** Aba Conquistas: totais, últimas e mais raras, e os jogos com o progresso de cada um. */
export default function AchievementsPage({ onOpenPage }: { onOpenPage: (id: number) => void }) {
  const t = useT();
  const lib = useLibrary();
  const [filter, setFilter] = useState<AchFilter>("all");
  const [openId, setOpenId] = useState<number | null>(null);
  const list = useMemo(() => achGames(lib.games), [lib.games]);
  const byId = useMemo(() => new Map(lib.games.map((g) => [g.id, g])), [lib.games]);
  const hl = useAchievementHighlights(HIGHLIGHTS).data;

  const opened = openId !== null ? byId.get(openId) : undefined;
  if (opened) {
    return (
      <div className="achp">
        <GameAchievements
          game={opened}
          onBack={() => setOpenId(null)}
          onOpenPage={() => onOpenPage(opened.id)}
        />
      </div>
    );
  }

  if (list.length === 0) {
    return (
      <div className="achp">
        <p className="achp-empty">{t("achPage.empty")}</p>
      </div>
    );
  }

  const sum = totals(list);
  const shown = filterGames(list, filter);
  return (
    <div className="achp">
      <dl className="achp-totals">
        <Stat label={t("achPage.unlocked")} value={`${sum.unlocked}/${sum.total}`} />
        <Stat label={t("achPage.complete")} value={String(sum.complete)} />
        <Stat label={t("achPage.games")} value={String(sum.games)} />
        <Stat label={t("achPage.average")} value={`${Math.round(sum.average * 100)}%`} />
      </dl>

      <Strip title={t("achPage.recent")} n="01" items={hl?.recent} byId={byId} onOpen={setOpenId} />
      <Strip title={t("achPage.rarest")} n="02" items={hl?.rarest} byId={byId} onOpen={setOpenId} />

      <section className="achp-section">
        <div className="ach-head">
          <SectionTitle n="03">{t("achPage.gamesTitle")}</SectionTitle>
          <div className="ach-filters" role="group" aria-label={t("achPage.filter")}>
            {ACH_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className="ach-filter mono"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {t(`achPage.filter.${f}`)}
              </button>
            ))}
          </div>
        </div>
        <ul className="achp-games">
          {shown.map((g) => (
            <li key={g.game.id}>
              <GameRow g={g.game} unlocked={g.unlocked} total={g.total} onOpen={() => setOpenId(g.game.id)} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="achp-stat">
      <dt className="mono">{label}</dt>
      <dd className="mono">{value}</dd>
    </div>
  );
}

function GameRow({
  g,
  unlocked,
  total,
  onOpen,
}: {
  g: GameSummary;
  unlocked: number;
  total: number;
  onOpen: () => void;
}) {
  const t = useT();
  const icon = assetUrl(g.iconThumb ?? g.coverThumb);
  return (
    <button
      type="button"
      className={`achp-row${unlocked === total ? " is-done" : ""}`}
      onClick={onOpen}
    >
      <span className="achp-row-icon">{icon && <img src={icon} alt="" draggable={false} />}</span>
      <span className="achp-row-name">
        <strong>{g.name}</strong>
        <span className="ach-meta mono">{t(`source.${g.source}`)}</span>
      </span>
      <span className="ach-progress achp-row-bar" aria-hidden>
        <i style={{ transform: `scaleX(${unlocked / total})` }} />
      </span>
      <span className="ach-count mono">
        {unlocked}/{total}
      </span>
    </button>
  );
}

function Strip({
  title,
  n,
  items,
  byId,
  onOpen,
}: {
  title: string;
  n: string;
  items: HighlightItem[] | undefined;
  byId: Map<number, GameSummary>;
  onOpen: (id: number) => void;
}) {
  if (!items || items.length === 0) return null;
  return (
    <section className="achp-section">
      <SectionTitle n={n}>{title}</SectionTitle>
      <ul className="achp-strip">
        {items.map((a) => (
          <li key={`${a.gameId}-${a.apiName}`}>
            <button type="button" className="achp-card" onClick={() => onOpen(a.gameId)}>
              <AchievementIcon a={a} />
              <span className="achp-card-text">
                <strong>{a.name}</strong>
                <span className="ach-desc">{byId.get(a.gameId)?.name ?? ""}</span>
                <AchievementMeta a={a} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
