import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import * as api from "../../data/api";
import { assetUrl } from "../../data/assets";
import { errorText } from "../../data/errors";
import { getLang, useT } from "../../data/i18n";
import { SESSIONS_UNTIL, useAfkMode, useSessions } from "../../data/queries";
import {
  afkSecs,
  allFileName,
  buckets,
  chartColumns,
  dayStart,
  exportName,
  formatDuration,
  formatHours,
  isoDate,
  isoTime,
  localTime,
  periodRange,
  PERIODS,
  played,
  ranking,
  reviewYear,
  segments,
  sessionYears,
  toCsv,
  totals,
  weekDayMonth,
  type AfkMode,
  type Period,
} from "../../data/sessions";
import type { SessionRow } from "../../data/types";
import { useLibrary } from "../../desktop/LibraryContext";
import {
  inPeriod,
  useGameColors,
  useGameMap,
  useNow,
  usePeriod,
  useYearReview,
  type PeriodState,
} from "../../desktop/sessions/hooks";
import SessionsChart from "../../desktop/sessions/SessionsChart";
import SessionTimeline from "../../desktop/sessions/SessionTimeline";
import GeneratedCover from "../../ui/GeneratedCover";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import { useFocus, useFocusAction } from "../focus/Focus";
import { buttonNames } from "../glyphs";
import type { Action } from "../input/pad";
import { usePadKind } from "../input/useInput";
import { useLayer } from "../overlays/layer";
import type { HintAction } from "../ui/Glyph";
import { HintBar } from "../ui/HintBar";
import { OptionRow } from "../ui/OptionRow";
import { Press } from "./Achievements";

/** Linhas desenhadas por vez: "Tudo" pode ter milhares. */
const PAGE = 30;
/** Os períodos que o Y percorre (o Personalizado só pela pílula, que abre a gaveta). */
const CYCLE: readonly Period[] = PERIODS.filter((p) => p !== "custom");

/** Camadas de dentro da tela: o que é da tela de baixo (Y, X, LB/RB) para nelas. */
const swallow = (a: Action) => a === "filters" || a === "details" || a === "prev" || a === "next";

/** Bloco Sessões da página do jogo: tempo total, quantas sessões e os últimos 30 dias. */
export function SessionsTile({
  gameId,
  playtimeSecs,
  onPress,
}: {
  gameId: number;
  playtimeSecs: number;
  onPress(): void;
}) {
  const t = useT();
  const kind = usePadKind();
  const now = useNow();
  const mode = useAfkMode();
  const rows = useSessions(gameId).data ?? [];
  const range = periodRange("month", now);
  return (
    <Press className="tv-panel tv-sestile" onPress={onPress}>
      <b>{formatDuration(playtimeSecs)}</b>
      <span>
        {rows.length
          ? t("tv.sessions.tileHint", {
              sessions: t("sessions.year.sessions", { count: rows.length }),
              ...buttonNames(kind, t("common.guide")),
            })
          : t("sessions.emptyAll")}
      </span>
      <div className="tv-sesmini">
        <SessionsChart columns={chartColumns(rows, buckets("month", range), mode, now)} today />
      </div>
    </Press>
  );
}

type Open = { kind: "session"; id: number } | { kind: "review"; year: number } | { kind: "custom" } | null;

/**
 * Sessões na tela cheia: os jogos à esquerda; período, números, gráfico e sessões à direita. É a aba
 * do Início; com `onBack` (aberta pela página do jogo) vira uma tela por cima, e B volta a ela.
 */
export function Sessions({ startGame = null, onBack }: { startGame?: number | null; onBack?(): void }) {
  const t = useT();
  const lang = getLang();
  const focus = useFocus();
  const toast = useToast();
  const root = useRef<HTMLDivElement>(null);
  const lib = useLibrary();
  const games = useGameMap();
  const q = useSessions(null);
  const all = useMemo(() => q.data ?? [], [q.data]);
  const now = useNow();
  const mode = useAfkMode();
  const period = usePeriod();
  const [picked, setPicked] = useState<number | null>(startGame);
  const [open, setOpen] = useState<Open>(null);

  const ranked = ranking(inPeriod(period, all, now).list, mode, now).filter((r) => games.has(r.gameId));
  const color = useGameColors(ranked.map((r) => r.gameId));
  const game = picked === null ? undefined : games.get(picked);
  const history = game ? all.filter((s) => s.gameId === game.id) : all;
  const { range, list } = inPeriod(period, history, now);
  const name = (id: number) => games.get(id)?.name ?? t("sessions.unknownGame");
  // O escolhido fica na coluna mesmo sem sessões no período (o foco não perde o lugar).
  const column = !game || ranked.some((r) => r.gameId === game.id) ? ranked : [...ranked, { gameId: game.id, secs: 0 }];
  const year = reviewYear(sessionYears(all), now);
  const loading = q.isLoading || lib.isLoading;
  const ready = !loading && !q.isError && history.length > 0;
  const q$ = <T extends HTMLElement = HTMLElement>(sel: string) => root.current?.querySelector<T>(sel);

  const { pushLayer, setFocus } = focus;
  const layered = !!onBack;
  useEffect(() => (layered && root.current ? pushLayer(root.current) : undefined), [layered, pushLayer]);
  // Ao abrir (e quando a biblioteca chega), o foco vai ao jogo escolhido na coluna.
  useEffect(() => {
    setFocus(q$('.tv-sesgame[aria-pressed="true"]'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setFocus, lib.isLoading]);

  const choose = (p: Period) => {
    // O foco fica no jogo em que está; fora da coluna, ou se a linha dele vai sumir, vai à pílula.
    const on = focus.focused?.dataset.game;
    const stays =
      on !== undefined &&
      (on === "" ||
        Number(on) === game?.id ||
        inPeriod({ ...period, period: p }, all, now).list.some((s) => s.gameId === Number(on)));
    period.setPeriod(p);
    if (!stays) setFocus(q$(`[data-p="${p}"]`));
  };

  const exportCsv = async () => {
    try {
      const file = exportName(game?.name, period.period, range, now, lang);
      const path = await api.saveCsv(file, toCsv(list, games, lang, mode, now));
      toast.show(t("sessions.exported", { path }), { duration: 8000 });
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    }
  };

  useFocusAction(root, (a) => {
    if (a === "back" && onBack) onBack();
    else if (a === "filters") {
      if (ready) choose(CYCLE[(CYCLE.indexOf(period.period) + 1) % CYCLE.length]);
    } else if (a === "details") {
      if (ready && list.length) void exportCsv();
    } else return false;
    return true;
  });

  const f = focus.focused;
  const hints: [HintAction, string][] = [
    ...(ready ? [["filters", t("sessions.period")] as [HintAction, string]] : []),
    ["confirm", f?.classList.contains("tv-sesrow") ? t("tv.sessions.open") : t("tv.select")],
    ...(ready && list.length ? [["details", t("tv.sessions.export")] as [HintAction, string]] : []),
    ...(onBack
      ? [["back", t("tv.back")] as [HintAction, string]]
      : ([
          ["lbrb", t("tv.sections")],
          ["menu", t("tv.menu")],
        ] as [HintAction, string][])),
  ];

  const shown = open?.kind === "session" ? all.find((s) => s.id === open.id) : undefined;
  const close = () => setOpen(null);

  return (
    <div ref={root} className={layered ? "tv-screen tv-achs" : "tv-seswrap"}>
      {layered && (
        <div className="tv-bar tv-abar">
          <span className="tv-acrumb">
            <b>{t("nav.sessions")}</b>
          </span>
        </div>
      )}
      <div className="tv-ses">
        <aside className="tv-sescol">
          <div className="tv-sesgames" data-sy data-pad="8">
            <Press className="tv-sesgame" data-game="" aria-pressed={!game} onPress={() => setPicked(null)}>
              <b>{t("sessions.allGames")}</b>
              <em>{formatDuration(ranked.reduce((sum, r) => sum + r.secs, 0))}</em>
            </Press>
            {column.map((r) => (
              <Press
                key={r.gameId}
                className="tv-sesgame"
                data-game={String(r.gameId)}
                aria-pressed={r.gameId === game?.id}
                onPress={() => setPicked(r.gameId)}
              >
                <b>{name(r.gameId)}</b>
                <em>{formatDuration(r.secs)}</em>
              </Press>
            ))}
          </div>
          {year !== undefined && (
            <Press className="tv-sesgame tv-sesreview" onPress={() => setOpen({ kind: "review", year })}>
              <b>{t("sessions.review", { year })}</b>
            </Press>
          )}
        </aside>
        <section className="tv-sesmain" aria-label={game?.name ?? t("sessions.allGames")}>
          <h2>{game?.name ?? t("sessions.allGames")}</h2>
          {loading ? (
            <Skeleton height={420} />
          ) : q.isError ? (
            <div role="alert">
              <p className="tv-empty">
                {t("state.loadFailed")} {errorText(q.error, t)}
              </p>
              <Press className="tv-pill tv-sesretry" onPress={() => void q.refetch()}>
                {t("common.retry")}
              </Press>
            </div>
          ) : history.length === 0 ? (
            <p className="tv-empty">{t("sessions.emptyAll")}</p>
          ) : (
            <>
              <div className="tv-seschips" role="group" aria-label={t("sessions.period")}>
                {PERIODS.map((p) => (
                  <Press
                    key={p}
                    className="tv-seschip"
                    data-p={p}
                    aria-pressed={p === period.period}
                    onPress={() => {
                      period.setPeriod(p);
                      if (p === "custom") setOpen({ kind: "custom" });
                    }}
                  >
                    {t(`sessions.period.${p}`)}
                  </Press>
                ))}
              </div>
              <Numbers sessions={list} mode={mode} now={now} />
              <div className="tv-seschart">
                <SessionsChart
                  key={`${period.period}-${range.from}-${range.to}-${game?.id}`}
                  columns={chartColumns(list, buckets(period.period, range), mode, now)}
                  today={period.period === "week" || period.period === "month"}
                  color={game ? undefined : color}
                  name={name}
                  axis
                />
              </div>
              {list.length === 0 ? (
                <div className="tv-sesnone">
                  <p className="tv-empty">{t("sessions.emptyPeriod")}</p>
                  {period.period !== "all" && (
                    <Press className="tv-pill tv-sesretry" onPress={() => choose("all")}>
                      {t("sessions.seeAll")}
                    </Press>
                  )}
                </div>
              ) : (
                <Rows
                  key={`${period.period}-${game?.id}`}
                  sessions={list}
                  mode={mode}
                  now={now}
                  name={game ? undefined : name}
                  onOpen={(id) => setOpen({ kind: "session", id })}
                />
              )}
            </>
          )}
        </section>
      </div>
      {!open && <HintBar items={hints} />}
      {shown && <Detail session={shown} game={name(shown.gameId)} mode={mode} now={now} onClose={close} />}
      {open?.kind === "review" && (
        <Review
          sessions={all}
          year={open.year}
          onYear={(y) => setOpen({ kind: "review", year: y })}
          mode={mode}
          now={now}
          onClose={close}
        />
      )}
      {open?.kind === "custom" && (
        <CustomDrawer period={period} first={all[all.length - 1]?.startedAt} now={now} onClose={close} />
      )}
    </div>
  );
}

function Numbers({ sessions, mode, now }: { sessions: readonly SessionRow[]; mode: AfkMode; now: number }) {
  const t = useT();
  const sum = totals(sessions, mode, now);
  return (
    <dl className="tv-sesnums">
      {(
        [
          ["played", formatDuration(sum.played)],
          ["count", String(sum.count)],
          ["average", formatDuration(sum.average)],
          [mode === "discount" ? "afkDiscounted" : "afk", formatDuration(sum.afk)],
        ] as const
      ).map(([k, v]) => (
        <div key={k}>
          <dt>{t(`sessions.num.${k}`)}</dt>
          {/* Unidades menores, como no mock. */}
          <dd>{v.split(/(h|min)/).map((part, i) => (i % 2 ? <small key={i}>{part}</small> : part))}</dd>
        </div>
      ))}
    </dl>
  );
}

const range = (s: SessionRow, now: string) =>
  `${isoTime(s.startedAt)} – ${s.endedAt === null ? now : isoTime(s.endedAt)}`;

/** As sessões do período, cada uma com a minilinha do tempo; A abre. */
function Rows({
  sessions,
  mode,
  now,
  name,
  onOpen,
}: {
  sessions: readonly SessionRow[];
  mode: AfkMode;
  now: number;
  /** Presente em "Todos os jogos": o nome vai embaixo da data. */
  name?: (id: number) => string;
  onOpen(id: number): void;
}) {
  const t = useT();
  const [limit, setLimit] = useState(PAGE);
  return (
    <div className="tv-sesrows" data-sy data-pad="8" data-apart={mode === "apart" || undefined}>
      {sessions.slice(0, limit).map((s) => {
        const length = Math.max(1, (s.endedAt ?? now) - s.startedAt);
        const afk = afkSecs(s, now);
        return (
          <Press key={s.id} className="tv-sesrow" onPress={() => onOpen(s.id)}>
            <span>
              {weekDayMonth(s.startedAt, getLang())}
              {name && <small>{name(s.gameId)}</small>}
            </span>
            <span className="tv-sestime">{range(s, t("sessions.now"))}</span>
            <span className="tv-sesline" aria-hidden>
              {segments(s, now)
                .filter((g) => g.afk)
                .map((g) => (
                  <i
                    key={g.from}
                    style={{
                      left: `${(100 * (g.from - s.startedAt)) / length}%`,
                      width: `${(100 * (g.to - g.from)) / length}%`,
                    }}
                  />
                ))}
            </span>
            <span className="tv-sesplayed">
              {formatDuration(played(s, mode, now))}
              {afk > 0 && <span className="sr-only">{t("sessions.tl.captionAfk", { time: formatDuration(afk) })}</span>}
            </span>
          </Press>
        );
      })}
      {sessions.length > limit && (
        <Press className="tv-pill tv-sesretry" onPress={() => setLimit(limit + PAGE)}>
          {t("sessions.more")}
        </Press>
      )}
    </div>
  );
}

/** A sessão com a linha do tempo grande. Só leitura: editar fica na janela. */
function Detail({
  session: s,
  game,
  mode,
  now,
  onClose,
}: {
  session: SessionRow;
  game: string;
  mode: AfkMode;
  now: number;
  onClose(): void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose, swallow);
  return (
    <div ref={ref} className="tv-sessub">
      <div className="tv-sesdetail">
        <h2>{game}</h2>
        <p>
          {weekDayMonth(s.startedAt, getLang())} · {range(s, t("sessions.now"))}
        </p>
        <Numbers sessions={[s]} mode={mode} now={now} />
        {/* Focável só para o B ter de onde partir. */}
        <div className="tv-sesbig" data-f data-inert>
          <SessionTimeline session={s} now={now} mode={mode} gameName={game} />
        </div>
      </div>
      <HintBar items={[["back", t("tv.back")]]} />
    </div>
  );
}

/** A retrospectiva do ano; o direcional rola a página bloco a bloco. */
function Review({
  sessions,
  year,
  onYear,
  mode,
  now,
  onClose,
}: {
  sessions: readonly SessionRow[];
  year: number;
  onYear(year: number): void;
  mode: AfkMode;
  now: number;
  onClose(): void;
}) {
  const t = useT();
  const lang = getLang();
  const games = useGameMap();
  const name = (id: number) => games.get(id)?.name ?? t("sessions.unknownGame");
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose, swallow);
  const { setFocus } = useFocus();
  useEffect(() => {
    setFocus(ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]'));
  }, [setFocus]);
  const { data, years, month, records } = useYearReview(sessions, year, mode, now);
  const hours = data.played / 3600;
  const focused = useFocus().focused;
  return (
    <div ref={ref} className="tv-sessub" data-testid="tv-year-review">
      <div className="tv-sesretro" data-sy data-pad="40">
        {years.length > 1 && (
          <div className="tv-seschips" role="group" aria-label={t("sessions.year.pick")}>
            {[...years].reverse().map((y) => (
              <Press key={y} className="tv-seschip" aria-pressed={y === year} onPress={() => onYear(y)}>
                {y}
              </Press>
            ))}
          </div>
        )}
        {/* A chave refaz a entrada quando o ano muda. */}
        <div key={year} className="tv-sesyear">
          <div className="tv-seshead" data-f data-inert>
            <span className="tv-lbl">
              {t(year === new Date(now * 1000).getFullYear() ? "sessions.year.toDate" : "sessions.year.whole", { year })}
            </span>
            <h2>
              {formatHours(data.played, lang)}
              <small> {t("sessions.year.hours", { count: Number(hours.toFixed(hours < 10 ? 1 : 0)) })}</small>
            </h2>
            <p>
              {t("sessions.year.sub", {
                sessions: t("sessions.year.sessions", { count: data.count }),
                games: t("sessions.year.games", { count: data.games.length }),
                days: t("sessions.year.days", { count: data.days }),
              })}
              {month !== null && data.topHour !== null && ` ${t("sessions.year.favorite", { month, hour: data.topHour })}`}
            </p>
          </div>
          <h3 className="tv-lbl">{t("sessions.year.top")}</h3>
          <ol className="tv-sestop">
            {data.games.slice(0, 5).map((g, i) => {
              const cover = assetUrl(games.get(g.gameId)?.coverThumb);
              return (
                <li key={g.gameId} data-f data-inert style={{ "--i": i } as CSSProperties}>
                  <div aria-hidden>
                    {cover ? <img src={cover} alt="" /> : <GeneratedCover name={name(g.gameId)} />}
                  </div>
                  <b>{formatDuration(g.secs)}</b>
                  <span>{name(g.gameId)}</span>
                </li>
              );
            })}
          </ol>
          <dl className="tv-sesrecords">
            {records.map((r, i) => (
              <div key={r.key} data-f data-inert style={{ "--i": 5 + i } as CSSProperties}>
                <dt>{t(`sessions.year.${r.key}`)}</dt>
                <dd>
                  {r.value}
                  <small>{r.sub}</small>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <HintBar
        items={[
          ...(focused && focused.dataset.inert === undefined ? [["confirm", t("tv.select")] as [HintAction, string]] : []),
          ["back", t("tv.back")],
        ]}
      />
    </div>
  );
}

/** "01 set 2026", como no mock: sem o "de" e o ponto do formato pt-BR. */
const drawerDate = (at: number) =>
  new Intl.DateTimeFormat(getLang(), { day: "2-digit", month: "short", year: "numeric" })
    .formatToParts(at * 1000)
    .filter((p) => p.type !== "literal")
    .map((p) => p.value.replace(".", ""))
    .join(" ");

/** Gaveta do Personalizado: as duas datas andam um dia por passo e dão a volta nos limites. */
function CustomDrawer({
  period,
  first,
  now,
  onClose,
}: {
  period: PeriodState;
  /** Início da sessão mais antiga. */
  first: number | undefined;
  now: number;
  onClose(): void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose, swallow);
  const today = dayStart(now);
  const min = dayStart(Math.min(first ?? now, dayStart(now, -365)));
  const wrap = (at: number) => (at < min ? today : at > today ? min : at);
  const row = (key: "from" | "to") => {
    const at = localTime(period.custom[key]) ?? today;
    return (
      <OptionRow
        kind="cycle"
        label={t(`sessions.custom.${key}`)}
        value={period.custom[key]}
        // Só o dia e os vizinhos: o ciclo não precisa da lista inteira.
        options={[wrap(dayStart(at, -1)), at, wrap(dayStart(at, 1))].map((d) => ({
          value: isoDate(d),
          label: drawerDate(d),
        }))}
        onChange={(v) => period.setCustom({ ...period.custom, [key]: v })}
      />
    );
  };
  return (
    <div ref={ref} className="tv-ov">
      <div className="tv-dim" />
      <div className="tv-drawer right">
        <h2>{t("sessions.period.custom")}</h2>
        <div className="tv-dbody" data-sy data-pad="80">
          {row("from")}
          {row("to")}
        </div>
      </div>
      <HintBar
        items={[
          ["confirm", t("tv.select")],
          ["back", t("tv.close")],
        ]}
      />
    </div>
  );
}

/** O CSV de todas as sessões, em Documentos (a tela cheia não tem janela de salvar). */
export async function exportAllSessions(
  games: ReadonlyMap<number, { name: string; platforms?: readonly string[] }>,
  mode: AfkMode,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const lang = getLang();
  const sessions = await api.sessionsList(0, SESSIONS_UNTIL, null);
  return api.saveCsv(allFileName(now, lang), toCsv(sessions, games, lang, mode, now));
}
