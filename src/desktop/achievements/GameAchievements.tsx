import { useVirtualizer } from "@tanstack/react-virtual";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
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
  const reach = useCallback((el: HTMLDivElement | null) => {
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
  const main = useRef<HTMLElement>(null);
  const pct = total ? Math.round((unlocked / total) * 100) : 0;

  return (
    <section ref={main} className="achp-main" aria-label={game.name}>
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
      {/* Filtro ou ordem novos remontam a grade: a entrada toca de novo nos blocos à vista. */}
      <TileGrid
        key={`${filter}-${sort}`}
        list={list}
        scroller={main}
        pending={pending}
        liRef={reach}
        now={now}
        shown={shown}
        onReveal={reveal}
      />
    </section>
  );
}

const TILE_MIN = 320;
const TILE_GAP = 10;
/** Blocos montados até este tempo depois da grade entram animados; os que chegam rolando, não. */
const ENTER_MS = 400;

/** Só as fileiras à vista ficam no DOM: com centenas de conquistas, montar todas custava ~0,6 s. */
function TileGrid({
  list,
  scroller,
  pending,
  liRef,
  now,
  shown,
  onReveal,
}: {
  list: AchievementView[];
  scroller: RefObject<HTMLElement | null>;
  /** Conquista a mostrar uma vez (Ir para › conquista); a grade rola até a fileira dela. */
  pending: RefObject<string | null>;
  liRef: Ref<HTMLDivElement>;
  now: number;
  shown: Set<string>;
  onReveal: (api: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(0);
  const [margin, setMargin] = useState(0);
  // Conta a partir do primeiro desenho com conquistas (os dados podem chegar bem depois da montagem).
  const born = useRef<number | null>(null);
  // Mesma conta do antigo `repeat(auto-fill, minmax(320px, 1fr))`.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setCols(Math.max(1, Math.floor((el.clientWidth + TILE_GAP) / (TILE_MIN + TILE_GAP))));
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Arte, números e ferramentas rolam junto, acima das fileiras.
  useLayoutEffect(() => setMargin(box.current?.offsetTop ?? 0));
  const virtualizer = useVirtualizer({
    count: cols ? Math.ceil(list.length / cols) : 0,
    getScrollElement: () => scroller.current,
    estimateSize: () => 104,
    gap: TILE_GAP,
    overscan: 2,
    scrollMargin: margin,
  });
  useEffect(() => {
    const i = pending.current ? list.findIndex((a) => a.apiName === pending.current) : -1;
    if (i >= 0 && cols) virtualizer.scrollToIndex(Math.floor(i / cols), { align: "center" });
  }, [list, cols, pending, virtualizer]);

  const rows = virtualizer.getVirtualItems();
  if (born.current === null && rows.length) born.current = performance.now();
  const entering = born.current !== null && performance.now() - born.current < ENTER_MS;
  return (
    <div
      ref={box}
      role="list"
      className="achp-tiles"
      style={{ height: virtualizer.getTotalSize(), "--cols": cols } as CSSProperties}
    >
      {rows.map((row) => (
        <div
          key={row.key}
          ref={virtualizer.measureElement}
          data-index={row.index}
          role="none"
          className="achp-tiles-row"
          style={{ transform: `translateY(${row.start - margin}px)` }}
        >
          {list.slice(row.index * cols, row.index * cols + cols).map((a, j) => (
            <Tile
              key={a.apiName}
              a={a}
              enter={entering ? Math.min((row.index - rows[0].index) * cols + j, STAGGER_MAX) : null}
              liRef={liRef}
              now={now}
              revealed={shown.has(a.apiName)}
              onReveal={onReveal}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

const pct1 = (r: number) =>
  `${r.toLocaleString(getLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const Tile = memo(function Tile({
  a,
  enter,
  now,
  revealed,
  onReveal,
  liRef,
}: {
  liRef: Ref<HTMLDivElement>;
  a: AchievementView;
  /** Passo da entrada escalonada; `null`: montado rolando, sem entrada. */
  enter: number | null;
  now: number;
  revealed: boolean;
  onReveal: (api: string) => void;
}) {
  const t = useT();
  const secret = isSecret(a) && !revealed;
  const rare = isRare(a);
  // Fixo desde a montagem: o bloco não perde a entrada no meio porque a grade rolou.
  const [i] = useState(enter);
  return (
    <div
      ref={liRef}
      role="listitem"
      data-api={a.apiName}
      tabIndex={-1}
      className={`achp-tile${a.unlockedAt === null ? " is-locked" : ""}${rare ? " is-rare" : ""}${i === null ? " no-enter" : ""}`}
      style={i === null ? undefined : ({ "--i": i } as CSSProperties)}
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
    </div>
  );
});
