import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { assetUrl } from "../../data/assets";
import { formatRelativeDay } from "../../data/format";
import { getLang, useT } from "../../data/i18n";
import { useAchievements, useGame } from "../../data/queries";
import type { AchievementView } from "../../data/types";
import { useLibrary } from "../../desktop/LibraryContext";
import { achGames, filterGames, totals, type AchGame } from "../../desktop/achievements/summary";
import {
  ACH_ITEM_FILTERS,
  isRare,
  isSecret,
  matchesFilter,
  sortAchievements,
  type AchItemFilter,
  type AchSort,
} from "../../desktop/game/achievements";
import AnimatedNumber from "../../ui/AnimatedNumber";
import { AchievementStar } from "../../ui/AchievementStar";
import SoftcoreMark from "../../ui/SoftcoreMark";
import { useFocus, useFocusAction } from "../focus/Focus";
import type { Action } from "../input/pad";
import { useLayer } from "../overlays/layer";
import { buttonNames } from "../glyphs";
import { usePadKind } from "../input/useInput";
import { Glyph, type HintAction } from "../ui/Glyph";
import { GameTitle } from "../ui/GameTitle";
import { HintBar } from "../ui/HintBar";
import { ChevronRightIcon } from "../../ui/icons";
import RaModeNote from "../../ui/RaModeNote";

const FILTER_KEY: Record<AchItemFilter, string> = {
  all: "achievements.all",
  unlocked: "achievements.unlocked",
  locked: "achievements.locked",
  rare: "achievements.rare",
};
// Iguais ao `.tv-atiles-row` e ao `.tv-at` do tv.css.
const COLS = 4;
const TILE_H = 236;
const TILE_GAP = 24;
const pct1 = (r: number) =>
  `${r.toLocaleString(getLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** Jogos com conquistas, maior porcentagem primeiro. */
function useAchList(): AchGame[] {
  const games = useLibrary().games;
  return useMemo(() => filterGames(achGames(games), "all"), [games]);
}

/** Algo focável que reage ao A. */
export function Press({
  className,
  onPress,
  children,
  ...rest
}: {
  className: string;
  onPress(): void;
  children: ReactNode;
  /** Estado escolhido. Não vai na classe: o React a reescreveria e apagaria o `is-f` do foco. */
  "aria-pressed"?: boolean;
  style?: CSSProperties;
  [k: `data-${string}`]: string | undefined;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    onPress();
    return true;
  });
  return (
    <button ref={ref} type="button" tabIndex={-1} className={className} data-f {...rest}>
      {children}
    </button>
  );
}

/**
 * Conquistas na tela cheia: visão geral (totais e cartões dos jogos) e, ao abrir um jogo, a grade
 * das conquistas com o detalhe da focada. Aberta da página do jogo (`startGame`), B volta a ela.
 */
export function Achievements({ startGame, onBack }: { startGame: number | null; onBack(): void }) {
  const t = useT();
  const focus = useFocus();
  const root = useRef<HTMLDivElement>(null);
  const list = useAchList();
  const [gameId, setGameId] = useState<number | null>(startGame);
  // Jogo de onde a visão geral foi deixada: o foco volta ao cartão dele.
  const lastGame = useRef<number | null>(null);
  const [filter, setFilter] = useState<AchItemFilter>("all");
  const [sort, setSort] = useState<AchSort>("recent");

  const open = (id: number | null) => {
    lastGame.current = gameId;
    setFilter("all");
    setGameId(id);
  };
  const back = () => (gameId !== null && startGame === null ? open(null) : onBack());
  useLayer(root, back, (a: Action) => {
    if (gameId === null) return false;
    const n = ACH_ITEM_FILTERS.length;
    if (a === "prev" || a === "next")
      setFilter((f) => ACH_ITEM_FILTERS[(ACH_ITEM_FILTERS.indexOf(f) + (a === "next" ? 1 : n - 1)) % n]);
    else if (a === "details") setSort((s) => (s === "recent" ? "rarity" : "recent"));
    else if ((a === "prevGame" || a === "nextGame") && list.length > 1) {
      const i = list.findIndex((g) => g.game.id === gameId);
      open(list[(i + (a === "nextGame" ? 1 : list.length - 1)) % list.length].game.id);
    } else return false;
    return true;
  });

  // Ao trocar de nível, o foco vai ao primeiro item (ou ao cartão do jogo de onde voltou).
  useEffect(() => {
    const el = root.current;
    const card = gameId === null && lastGame.current !== null && el?.querySelector<HTMLElement>(`[data-g="${lastGame.current}"]`);
    const to = card || el?.querySelector<HTMLElement>(".tv-agrid [data-f]");
    if (to) focus.setFocus(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId]);

  const cur = list.find((g) => g.game.id === gameId);
  return (
    <div ref={root} className="tv-screen tv-achs">
      <div className="tv-bar tv-abar">
        <span className="tv-acrumb">
          {cur ? (
            <>
              {t("tv.menu.achievements")} <i aria-hidden><ChevronRightIcon size="1em" /></i> <b>{cur.game.name}</b>
            </>
          ) : (
            <b>{t("tv.menu.achievements")}</b>
          )}
        </span>
      </div>
      {cur ? (
        <GameLevel key={cur.game.id} g={cur} filter={filter} sort={sort} onFilter={setFilter} />
      ) : (
        <Overview onOpen={open} />
      )}
      <Hints game={!!cur} switchable={list.length > 1} />
    </div>
  );
}

function Hints({ game, switchable }: { game: boolean; switchable: boolean }) {
  const t = useT();
  const secret = useFocus().focused?.dataset.secret !== undefined;
  const items: [HintAction, string][] = game
    ? [
        ...(secret ? [["confirm", t("achievements.reveal")] as [HintAction, string]] : []),
        ["lbrb", t("tv.ach.filter")],
        ...(switchable ? [["ltrt", t("tv.ach.switch")] as [HintAction, string]] : []),
        ["details", t("tv.ach.sort")],
        ["back", t("tv.back")],
      ]
    : [
        ["confirm", t("tv.select")],
        ["view", t("tv.gameMenu")],
        ["back", t("tv.back")],
      ];
  return <HintBar items={items} />;
}

/** Totais e cartões dos jogos; também é a aba Conquistas do Início. */
export function Overview({ onOpen }: { onOpen(id: number): void }) {
  const t = useT();
  const list = useAchList();
  if (list.length === 0)
    return (
      // Focável: LB/RB e B ainda precisam de um ponto de partida.
      <p className="tv-empty tv-aempty" data-f>
        {t("achPage.empty")}
      </p>
    );
  const sum = totals(list);
  return (
    <div className="tv-abody">
      <aside className="tv-aleft tv-asum">
        <span className="tv-lbl">{t("achPage.collection")}</span>
        <div className="tv-abig">
          <AnimatedNumber value={sum.unlocked} />
          <span> / {sum.total}</span>
        </div>
        <div className="tv-amix" aria-hidden>
          {list.map((g) => (
            <i key={g.game.id} className={g.unlocked === g.total ? "is-done" : undefined} style={{ flexGrow: g.unlocked }} />
          ))}
          <i className="rest" style={{ flexGrow: sum.total - sum.unlocked }} />
        </div>
        <dl>
          <div>
            <dt>{t("achPage.games")}</dt>
            <dd>{sum.games}</dd>
          </div>
          <div>
            <dt>{t("achPage.complete")}</dt>
            <dd>{sum.complete}</dd>
          </div>
          <div>
            <dt>{t("achPage.average")}</dt>
            <dd>{Math.round(sum.average * 100)}%</dd>
          </div>
          <div>
            <dt>{t("achPage.missing")}</dt>
            <dd>{sum.total - sum.unlocked}</dd>
          </div>
        </dl>
      </aside>
      <div className="tv-aright">
        <div className="tv-agrid tv-acards" data-sy data-pad="40">
          {list.map((g, i) => {
            const cover = assetUrl(g.game.coverThumb);
            const done = g.unlocked === g.total;
            return (
              <Press
                key={g.game.id}
                className="tv-acard"
                data-g={g.game.id}
                onPress={() => onOpen(g.game.id)}
              >
                <span className="tv-acv" style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
                  {cover && <img src={cover} alt="" />}
                  <CardTitle id={g.game.id} name={g.game.name} />
                  {done && <AchievementStar size="big" label={t("stats.allAchievements")} />}
                </span>
                <span className="tv-aft">
                  <span>
                    <b>{Math.round(g.ratio * 100)}%</b>
                    <small>
                      {g.unlocked}/{g.total}
                    </small>
                  </span>
                  <span className={`tv-abar1${done ? " is-done" : ""}`} aria-hidden>
                    <i style={{ transform: `scaleX(${g.ratio})` }} />
                  </span>
                </span>
              </Press>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function GameLevel({
  g,
  filter,
  sort,
  onFilter,
}: {
  g: AchGame;
  filter: AchItemFilter;
  sort: AchSort;
  onFilter(f: AchItemFilter): void;
}) {
  const t = useT();
  const focus = useFocus();
  const data = useAchievements(g.game.id).data;
  const art = useGame(g.game.id).data?.art;
  const [shown, setShown] = useState<Set<string>>(new Set());
  const items = data?.items;
  // O detalhe segue o foco, então esta tela renderiza a cada passo: a lista só é refeita quando muda.
  const list = useMemo(
    () => sortAchievements((items ?? []).filter((a) => matchesFilter(a, filter)), sort),
    [items, filter, sort],
  );
  const counts = useMemo(() => ACH_ITEM_FILTERS.map((f) => (items ?? []).filter((a) => matchesFilter(a, f)).length), [items]);
  const reveal = useCallback((api: string) => setShown((s) => new Set(s).add(api)), []);
  const done = g.unlocked === g.total;
  const now = Math.floor(Date.now() / 1000);
  const bg = assetUrl(art?.background?.path ?? art?.cover?.path) ?? assetUrl(g.game.coverThumb);
  const api = focus.focused?.dataset.api;
  const sel = items?.find((a) => a.apiName === api) ?? list[0];

  // Só as fileiras à vista ficam montadas, mais duas regras: a do foco e as vizinhas (o próximo passo
  // do direcional acha o vizinho antes de a rolagem chegar, e o foco nunca sai do DOM) e a primeira
  // (filtro novo lá embaixo: o foco vai ao primeiro item antes de o virtualizador ver a volta ao topo).
  const at = api === undefined ? -1 : list.findIndex((a) => a.apiName === api);
  const focusRow = at < 0 ? -1 : Math.floor(at / COLS);
  const rowCount = Math.ceil(list.length / COLS);
  const rangeExtractor = useCallback(
    (r: Range) => {
      const out = new Set(defaultRangeExtractor(r));
      if (rowCount > 0) out.add(0);
      for (let i = focusRow - 1; i <= focusRow + 1; i++) if (focusRow >= 0 && i >= 0 && i < rowCount) out.add(i);
      return [...out].sort((a, b) => a - b);
    },
    [focusRow, rowCount],
  );

  // Dados chegando ou filtro mudando: o foco vai ao primeiro item da grade. Grade vazia fica com o
  // foco, para B, Y, X e LB/RB continuarem chegando à tela.
  const grid = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => grid.current,
    estimateSize: () => TILE_H,
    gap: TILE_GAP,
    overscan: 2,
    rangeExtractor,
  });
  const has = list.length > 0;
  const view = `${filter}-${sort}`;
  const shownView = useRef(view);
  useLayoutEffect(() => {
    const g = grid.current;
    if (!g) return;
    // Filtro ou ordem novos: a grade volta ao topo (sem remontar os itens).
    if (shownView.current !== view) g.scrollTop = 0;
    else if (g.contains(focus.focused) && focus.focused !== g) return;
    shownView.current = view;
    focus.setFocus(g.querySelector<HTMLElement>("[data-f]") ?? g);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [has, view]);

  return (
    <div className="tv-abody">
      <aside className="tv-aleft">
        <div className="tv-aart">
          {bg && <img src={bg} alt="" />}
          <div>
            <span className="tv-lbl">{t(`source.${g.game.source}`)}</span>
            <h2>
              <GameTitle logo={art?.logo} name={g.game.name} />
            </h2>
          </div>
        </div>
        <div className="tv-astats">
          <div>
            <b>
              <AnimatedNumber value={Math.round(g.ratio * 100)} />%
            </b>
            <span>{t("achPage.count", { n: g.unlocked, total: g.total })}</span>
            {done && <AchievementStar size="big" label={t("stats.allAchievements")} />}
          </div>
          <span className={`tv-abar1${done ? " is-done" : ""}`} aria-hidden>
            <i style={{ transform: `scaleX(${g.ratio})` }} />
          </span>
        </div>
        <RaModeNote id={g.game.id} />
        {sel && <Detail key={sel.apiName} a={sel} now={now} revealed={shown.has(sel.apiName)} />}
      </aside>
      <div className="tv-aright">
        <div className="tv-atools">
          <Glyph action="lb" pressable />
          {ACH_ITEM_FILTERS.map((f, i) => (
            <span
              key={f}
              role="button"
              aria-pressed={f === filter}
              className={`tv-achip${f === filter ? " on" : ""}`}
              onClick={() => onFilter(f)}
            >
              {t(FILTER_KEY[f])}
              <em>{counts[i]}</em>
            </span>
          ))}
          <Glyph action="rb" pressable />
          <span className="tv-asort">
            {t("achPage.sort")}: <b>{t(`achPage.sort.${sort}`)}</b>
          </span>
        </div>
        {data && !has && <p className="tv-empty tv-aempty">{t("achPage.emptyFilter")}</p>}
        <div ref={grid} className="tv-agrid tv-atiles" data-sy data-pad="40">
          <div className="tv-atiles-in" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((row) => (
              <div key={row.key} className="tv-atiles-row" style={{ transform: `translateY(${row.start}px)` }}>
                {list.slice(row.index * COLS, row.index * COLS + COLS).map((a) => (
                  <Tile key={a.apiName} a={a} secret={isSecret(a) && !shown.has(a.apiName)} onReveal={reveal} />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Nome do cartão: o logo do jogo quando há (a arte vem do detalhe, já em cache se foi aberto). */
function CardTitle({ id, name }: { id: number; name: string }) {
  const logo = useGame(id).data?.art.logo;
  return (
    <b className={logo ? "has-logo" : undefined}>
      <GameTitle logo={logo} name={name} />
    </b>
  );
}

const Tile = memo(function Tile({ a, secret, onReveal }: { a: AchievementView; secret: boolean; onReveal(api: string): void }) {
  const t = useT();
  const icon = assetUrl(a.unlockedAt !== null ? a.iconPath : a.iconLockedPath);
  return (
    <Press
      className={`tv-at${a.unlockedAt === null ? " is-locked" : ""}${isRare(a) ? " is-rare" : ""}`}
      data-api={a.apiName}
      data-secret={secret ? "" : undefined}
      onPress={() => secret && onReveal(a.apiName)}
    >
      <span className="tv-bd">{icon && <img src={icon} alt="" decoding="async" />}</span>
      <b>{secret ? t("achievements.hidden") : a.name}</b>
      <small>{a.rarity !== null ? pct1(a.rarity) : a.unlockedAt !== null ? "✓" : t("achievements.lockedOne")}</small>
    </Press>
  );
});

function Detail({ a, now, revealed }: { a: AchievementView; now: number; revealed: boolean }) {
  const t = useT();
  const kind = usePadKind();
  const secret = isSecret(a) && !revealed;
  const icon = assetUrl(a.unlockedAt !== null ? a.iconPath : a.iconLockedPath);
  return (
    <div className={`tv-adet${isRare(a) ? " is-rare" : ""}`}>
      <div className="tv-adet-hd">
        <span className="tv-bd">{icon && <img src={icon} alt="" />}</span>
        <div>
          <h3>{secret ? t("achievements.hidden") : a.name}</h3>
          <span className={`tv-adet-st${a.unlockedAt !== null ? " ok" : ""}`}>
            {a.unlockedAt !== null
              ? t("tv.ach.unlockedWhen", { when: formatRelativeDay(a.unlockedAt, now) })
              : t("achievements.lockedOne")}
            <SoftcoreMark a={a} />
          </span>
        </div>
      </div>
      <p className={secret ? "tv-asecret" : undefined}>{secret ? t("achievements.secretDesc") : a.description}</p>
      {secret && <p className="tv-areveal">{t("tv.ach.revealHint", buttonNames(kind, t("common.guide")))}</p>}
      {a.rarity !== null && (
        <div className="tv-arr">
          <span>{t("tv.ach.rarity")}</span>
          <span className="tv-arb" aria-hidden>
            <i style={{ transform: `scaleX(${Math.max(a.rarity / 100, 0.02)})` }} />
          </span>
          <b>{pct1(a.rarity)}</b>
        </div>
      )}
    </div>
  );
}
