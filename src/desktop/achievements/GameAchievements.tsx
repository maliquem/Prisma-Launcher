import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { assetUrl } from "../../data/assets";
import { formatRelativeDay } from "../../data/format";
import { getLang, useT } from "../../data/i18n";
import { useAchievements, useGame } from "../../data/queries";
import type { AchievementView, GameSummary } from "../../data/types";
import AnimatedNumber from "../../ui/AnimatedNumber";
import { AchievementStar } from "../../ui/AchievementStar";
import Button from "../../ui/Button";
import RaModeNote from "../../ui/RaModeNote";
import LoadError from "../../ui/LoadError";
import Segmented from "../../ui/Segmented";
import SoftcoreMark from "../../ui/SoftcoreMark";
import { AchievementIcon } from "../game/AchievementParts";
import {
  ACH_ITEM_FILTERS,
  ACH_SORTS,
  isRare,
  isSecret,
  matchesFilter,
  sortAchievements,
  type AchItemFilter,
  type AchSort,
} from "../game/achievements";
import { STAGGER_MAX } from "../../ui/motion";

const FILTER_KEY: Record<AchItemFilter, string> = {
  all: "achievements.all",
  unlocked: "achievements.unlocked",
  locked: "achievements.locked",
  rare: "achievements.rare",
};

/** Lado direito da Estante: arte do jogo, progresso, filtros, ordem e as conquistas em grade. */
export default function GameAchievements({
  game,
  known,
  target = null,
  onOpenPage,
}: {
  game: GameSummary;
  /** Contagem do resumo da biblioteca, mostrada enquanto a lista completa carrega. */
  known?: { unlocked: number; total: number };
  /** Conquista para rolar até ela e focar, uma vez. */
  target?: string | null;
  onOpenPage: () => void;
}) {
  const t = useT();
  const q = useAchievements(game.id);
  const data = q.data;
  const art = useGame(game.id).data?.art;
  const [filter, setFilter] = useState<AchItemFilter>("all");
  const [sort, setSort] = useState<AchSort>("recent");
  const [shown, setShown] = useState<Set<string>>(new Set());
  const pending = useRef(target);
  const reach = useCallback((el: HTMLLIElement | null) => {
    if (!el || el.dataset.api !== pending.current) return;
    pending.current = null;
    el.scrollIntoView?.({ block: "center" });
    el.focus({ preventScroll: true });
  }, []);
  const reveal = useCallback((api: string) => setShown((s) => new Set(s).add(api)), []);
  const items = data?.items;
  const total = data?.total ?? known?.total ?? 0;
  const unlocked = data?.unlocked ?? known?.unlocked ?? 0;
  const done = total > 0 && unlocked === total;
  // Preso aos dados: um valor novo a cada render faria todos os itens renderizarem de novo.
  // Só muda com dados novos ou na virada do dia ("hoje", "ontem"): assim o memo dos blocos vale.
  const day = new Date().toDateString();
  const now = useMemo(() => Math.floor(Date.now() / 1000), [data, day]);
  const { last, rarest, secrets, counts } = useMemo(() => {
    const all = items ?? [];
    return {
      last: Math.max(0, ...all.map((a) => a.unlockedAt ?? 0)),
      rarest: sortAchievements(all.filter((a) => a.unlockedAt !== null && a.rarity !== null), "rarity")[0],
      secrets: all.filter((a) => a.hidden).length,
      counts: ACH_ITEM_FILTERS.map((f) => all.filter((a) => matchesFilter(a, f)).length),
    };
  }, [items]);
  const bg = assetUrl(art?.background?.path ?? art?.background?.thumbPath ?? art?.cover?.thumbPath) ?? assetUrl(game.coverThumb);
  const list = useMemo(
    () => sortAchievements((items ?? []).filter((a) => matchesFilter(a, filter)), sort),
    [items, filter, sort],
  );
  const tiles = useRef<HTMLUListElement>(null);
  // Filtro ou ordem novos: a entrada toca de novo sem remontar os itens.
  useLayoutEffect(() => {
    for (const a of tiles.current?.getAnimations?.({ subtree: true }) ?? []) {
      a.currentTime = 0;
      a.play();
    }
  }, [filter, sort]);
  const pct = total ? Math.round((unlocked / total) * 100) : 0;

  return (
    <section className="achp-main" aria-label={game.name}>
      <header className="achp-hero">
        {bg && <img className="achp-hero-art" src={bg} alt="" draggable={false} />}
        <div className="achp-hero-cap">
          <span className="achp-lbl mono">
            {t(`source.${game.source}`)}
            {last > 0 && ` · ${t("achPage.last", { when: formatRelativeDay(last, now) })}`}
          </span>
          <h2>{game.name}</h2>
          <div className="achp-hero-meta">
            <b>
              <AnimatedNumber value={pct} />%
            </b>
            <span>{t("achPage.count", { n: unlocked, total })}</span>
            {done && (
              <>
                <AchievementStar label={t("stats.allAchievements")} />
                <span>
                  {t("achPage.completedOn", { date: new Date(last * 1000).toLocaleDateString(getLang()) })}
                </span>
              </>
            )}
          </div>
        </div>
        <Button variant="outline" onClick={onOpenPage}>
          {t("achPage.openGame")}
        </Button>
      </header>
      <span key={game.id} className={`achp-bar achp-main-bar${done ? " is-done" : ""}`} aria-hidden>
        <i style={{ transform: `scaleX(${total ? unlocked / total : 0})` }} />
      </span>
      <RaModeNote id={game.id} />
      {data && (
        <div className="achp-facts">
          {rarest ? (
            <span>
              {t("achPage.rarest")}: <b>{rarest.name}</b> ·{" "}
              <span className="achp-rare-t">{pct1(rarest.rarity as number)}</span>
            </span>
          ) : (
            <span>{t("achPage.noneYet")}</span>
          )}
          <span>
            {t("achPage.secrets")}: <b>{secrets}</b>
          </span>
          <span>
            {t("achPage.left")}: <b>{total - unlocked}</b>
          </span>
        </div>
      )}
      <div className="achp-tools">
        <Segmented<AchItemFilter>
          value={filter}
          label={t("achievements.filter")}
          onChange={setFilter}
          options={ACH_ITEM_FILTERS.map((f, i) => ({
            value: f,
            label: (
              <>
                {t(FILTER_KEY[f])}
                <em className="achp-n">{counts[i]}</em>
              </>
            ),
          }))}
        />
        <Segmented<AchSort>
          value={sort}
          label={t("achPage.sort")}
          onChange={setSort}
          options={ACH_SORTS.map((s) => ({ value: s, label: t(`achPage.sort.${s}`) }))}
        />
      </div>
      {q.isError && <LoadError error={q.error} onRetry={() => void q.refetch()} />}
      {data && list.length === 0 && <p className="achp-none">{t("achPage.emptyFilter")}</p>}
      <ul ref={tiles} className="achp-tiles">
        {list.map((a, i) => (
          <Tile
            key={a.apiName}
            a={a}
            i={Math.min(i, STAGGER_MAX)}
            liRef={reach}
            now={now}
            revealed={shown.has(a.apiName)}
            onReveal={reveal}
          />
        ))}
      </ul>
    </section>
  );
}

const pct1 = (r: number) =>
  `${r.toLocaleString(getLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const Tile = memo(function Tile({
  a,
  i,
  now,
  revealed,
  onReveal,
  liRef,
}: {
  liRef: Ref<HTMLLIElement>;
  a: AchievementView;
  i: number;
  now: number;
  revealed: boolean;
  onReveal: (api: string) => void;
}) {
  const t = useT();
  const secret = isSecret(a) && !revealed;
  const rare = isRare(a);
  return (
    <li
      ref={liRef}
      data-api={a.apiName}
      tabIndex={-1}
      className={`achp-tile${a.unlockedAt === null ? " is-locked" : ""}${rare ? " is-rare" : ""}`}
      style={{ "--i": i } as React.CSSProperties}
    >
      <AchievementIcon a={a} />
      <span className="achp-tile-text">
        <strong>{secret ? t("achievements.hidden") : a.name}</strong>
        <span className={secret ? "achp-secret" : undefined}>{secret ? t("achievements.secretDesc") : a.description}</span>
        {secret && (
          <button type="button" className="achp-reveal" onClick={() => onReveal(a.apiName)}>
            {t("achievements.reveal")}
          </button>
        )}
      </span>
      <span className="achp-tile-meta mono">
        <span>{a.unlockedAt !== null ? formatRelativeDay(a.unlockedAt, now) : t("achievements.lockedOne")}</span>
        <SoftcoreMark a={a} />
        {a.rarity !== null && (
          <>
            <span className="achp-rb" aria-hidden>
              <i style={{ transform: `scaleX(${Math.max(a.rarity / 100, 0.02)})` }} />
            </span>
            <span className="achp-rp">{pct1(a.rarity)}</span>
          </>
        )}
      </span>
    </li>
  );
});
