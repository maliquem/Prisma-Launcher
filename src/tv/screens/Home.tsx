import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { assetUrl } from "../../data/assets";
import { formatPlaytime } from "../../data/format";
import { useT } from "../../data/i18n";
import { useAfkMode, useCaptures, useCollections, useGame } from "../../data/queries";
import type { GameSummary, SmartList } from "../../data/types";
import type { SaveEmulator } from "../../data/saves";
import { storeNames } from "../../desktop/grid/storeChoice";
import { useLaunch } from "../../desktop/grid/useLaunch";
import { useLibrary } from "../../desktop/LibraryContext";
import { matchRules, type Rules, type Sort } from "../../desktop/library";
import { useFocus, useFocusAction } from "../focus/Focus";
import { Glyph } from "../ui/Glyph";
import { HintBar } from "../ui/HintBar";
import { Press } from "../ui/Press";
import { NavIcon } from "../../ui/NavIcon";
import { GameTitle } from "../ui/GameTitle";
import { useParallax } from "../ui/useParallax";
import { PrismaMark } from "../../ui/icons";
import { ControllersHud } from "../../ui/ControllersHud";
import { TvClock } from "../ui/Clock";
import { SwapText } from "../ui/SwapText";
import { BandMeta, BandStats, lastSessionText } from "../../ui/Band";
import { Overview as AchOverview } from "./Achievements";
import { SavesTab } from "./Saves";
import { Sessions } from "./Sessions";

export const SECTIONS = ["home", "library", "collections", "achievements", "sessions", "saves", "captures", "friends"] as const;
export type Section = (typeof SECTIONS)[number];

/** A seção ao lado (LB = -1, RB = +1), dando a volta. */
export const stepSection = (s: Section, d: 1 | -1): Section =>
  SECTIONS[(SECTIONS.indexOf(s) + d + SECTIONS.length) % SECTIONS.length];

type Row = { key: string; label: string; games: GameSummary[]; wide?: boolean };

/** Fileiras montadas acima e abaixo da fileira em foco; as outras são só a altura. */
const ROW_WINDOW = 4;

const initial = (s: string) => [...s.trim()][0]?.toUpperCase() ?? "#";

/**
 * A biblioteca em fileiras de 7. Na ordem por nome o rótulo é a faixa de letras; nas outras
 * ordens as letras não dizem nada, e o rótulo é a faixa de posições.
 */
export function libraryRows(games: readonly GameSummary[], sort: Sort): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < games.length; i += 7) {
    const part = games.slice(i, i + 7);
    const name = (g: GameSummary) => initial(g.sortName ?? g.name);
    const label =
      sort.key === "name" ? `${name(part[0])}–${name(part[part.length - 1])}` : `${i + 1}–${i + part.length}`;
    out.push({ key: `lib-${i}`, label, games: part });
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");

function listGames(games: GameSummary[], l: SmartList, now: number): GameSummary[] {
  try {
    const r = JSON.parse(l.rules) as Rules;
    return games.filter((g) => matchRules(g, r, now));
  } catch {
    return [];
  }
}

/** Cartão de jogo do modo TV: A joga, X abre os detalhes. */
export function TvCard({
  game,
  row,
  wide,
  onOpen,
}: {
  game: GameSummary;
  row?: string;
  wide?: boolean;
  onOpen(id: number): void;
}) {
  const t = useT();
  const launch = useLaunch();
  const ref = useRef<HTMLDivElement>(null);
  useFocusAction(ref, (a) => {
    if (a === "confirm") void launch(game);
    else if (a === "details") onOpen(game.id);
    else return false;
    return true;
  });
  // Cartão largo: o banner horizontal do jogo (já traz o nome); sem ele, a capa.
  const cover = assetUrl((wide && game.bannerThumb) || game.coverThumb);
  return (
    <div
      ref={ref}
      className={`tv-card${wide ? " wide" : ""}`}
      data-f
      data-g={game.id}
      data-row={row}
    >
      <div className={`tv-cover${wide ? " wide banner" : ""}`} data-rt>
        {cover ? <img src={cover} alt="" /> : <span className="tv-ct">{game.name}</span>}
      </div>
      <div className="tv-cn">{game.name}</div>
      <div className="tv-cs">
        {game.installed && <i className="tv-dot" />}
        {formatPlaytime(game.playtimeSecs)}
        {!game.installed && ` · ${t("tv.notInstalled")}`}
      </div>
    </div>
  );
}

function RowView({
  label,
  index,
  count,
  wide,
  children,
}: {
  label: string;
  index: number;
  count: number;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="tv-row" data-snap data-ri={index} data-wide={wide || undefined} aria-label={label}>
      <div className="tv-lbl">
        <b>{pad(index + 1)}</b>
        {label}
        <span className="tv-cnt">{count}</span>
      </div>
      <div className="tv-strip" data-sx data-pad="96">
        {children}
      </div>
    </section>
  );
}

function CaptureCard({ gameId, row, src, onOpen }: { gameId: number; row: string; src?: string; onOpen(id: number): void }) {
  const ref = useRef<HTMLDivElement>(null);
  // shortcut: A numa captura abre a página do jogo, onde as capturas estão; abrir o arquivo direto fica para depois.
  useFocusAction(ref, (a) => {
    if (a !== "confirm" && a !== "details") return false;
    onOpen(gameId);
    return true;
  });
  return (
    <div ref={ref} className="tv-card wide" data-f data-g={gameId} data-row={row}>
      <div className="tv-cover wide" data-rt>
        {src && <img src={src} alt="" />}
      </div>
    </div>
  );
}

function CaptureRow({ game, index, onOpen }: { game: GameSummary; index: number; onOpen(id: number): void }) {
  const caps = useCaptures(game.id).data ?? [];
  if (caps.length === 0) return null;
  return (
    <RowView label={game.name} index={index} count={caps.length}>
      {caps.slice(0, 12).map((c, k) => (
        <CaptureCard key={c.path ?? c.url ?? k} gameId={game.id} row={game.name} src={assetUrl(c.thumbPath ?? c.path)} onOpen={onOpen} />
      ))}
    </RowView>
  );
}

function HeroButton({
  full,
  glyph,
  label,
  onPress,
  onDetails,
}: {
  full?: boolean;
  glyph: "confirm" | "details";
  label: string;
  onPress(): void;
  onDetails(): void;
}) {
  return (
    <Press className={`tv-pill big${full ? " full" : ""}`} onPress={onPress} onAlt={onDetails}>
      <Glyph action={glyph} />
      {label}
    </Press>
  );
}

function Hero({ id, onOpen }: { id: number | null; onOpen(id: number): void }) {
  const t = useT();
  const lib = useLibrary();
  const launch = useLaunch();
  const g = lib.games.find((x) => x.id === id) ?? null;
  const loaded = useGame(id, { keepPrevious: true }).data;
  // O detalhe guarda o jogo anterior enquanto carrega: logo e sessões só valem se forem deste jogo.
  const detail = loaded?.id === g?.id ? loaded : undefined;
  const art = assetUrl(loaded?.art?.background?.path ?? loaded?.art?.cover?.path ?? g?.coverThumb);
  const afkMode = useAfkMode();
  const logo = detail?.art?.logo;
  if (!g) return <section className="tv-hero" />;
  const facts = [g.year, g.developer, g.genres.join(" · "), storeNames(g, t)].filter(Boolean).join(" · ");
  return (
    <section className="tv-hero" data-g={g.id}>
      <div className="tv-lays">{art && <img key={art} className="tv-lay tv-par" src={art} alt="" />}</div>
      <div className="tv-txt">
        {logo ? (
          <h1 className="has-logo">
            <GameTitle logo={logo} name={g.name} />
          </h1>
        ) : (
          <h1>
            <SwapText text={g.name} />
          </h1>
        )}
        <BandMeta facts={facts} last={lastSessionText(t, g.lastPlayed, detail?.sessions, afkMode)} installed={g.installed} />
        <div className="tv-brow">
          <div className="tv-acts">
            <HeroButton full glyph="confirm" label={t("tv.play")} onPress={() => void launch(g)} onDetails={() => onOpen(g.id)} />
            <HeroButton glyph="details" label={t("tv.details")} onPress={() => onOpen(g.id)} onDetails={() => onOpen(g.id)} />
          </div>
          <BandStats playtimeSecs={g.playtimeSecs} achievements={g.achievements} />
        </div>
      </div>
    </section>
  );
}

/** Início do modo TV: herói que segue o foco, fileiras e seções em LB/RB. */
export function Home({
  onOpenGame,
  onOpenAchievements,
  onOpenSaves,
  onOpenEmu,
  section: shown,
  onSection,
}: {
  onOpenGame(id: number): void;
  onOpenAchievements(id: number): void;
  /** A aba Saves abre os slots de um jogo por cima. */
  onOpenSaves?(game: { id: number; name: string }): void;
  /** A aba Saves abre a configuração de um emulador em tela cheia acima do Início. */
  onOpenEmu?(emu: SaveEmulator): void;
  /** Quem controla a seção (o TvApp, que abre Amigos na aba "friends"). */
  section?: Section;
  onSection?(s: Section): void;
}) {
  const t = useT();
  const lib = useLibrary();
  const focus = useFocus();
  const collections = useCollections().data;
  const [own, setOwn] = useState<Section>("home");
  const section = shown ?? own;
  const setSection = onSection ?? setOwn;
  const root = useRef<HTMLDivElement>(null);
  useParallax(root);

  const rows = useMemo<Row[]>(() => {
    // Os filtros (Y) valem em todas as seções: tudo sai de `visible`.
    const games = lib.visible;
    if (section === "home") {
      const now = Date.now() / 1000;
      const shown = new Set(games.map((g) => g.id));
      return [
        { key: "continue", label: t("tv.row.continue"), games: lib.continueGames.filter((g) => shown.has(g.id)), wide: true },
        { key: "fav", label: t("nav.favorites"), games: games.filter((g) => g.favorite) },
        ...lib.lists.map((l) => ({ key: `list-${l.id}`, label: l.name, games: listGames(games, l, now) })),
      ].filter((r) => r.games.length > 0);
    }
    if (section === "library") return libraryRows(lib.visible, lib.state.sort);
    if (section === "collections") {
      // Um passe só pela biblioteca, em vez de refiltrar todos os jogos a cada coleção.
      const byCol = new Map<number, GameSummary[]>();
      for (const g of games)
        for (const id of g.collections) {
          const list = byCol.get(id);
          if (list) list.push(g);
          else byCol.set(id, [g]);
        }
      return (collections ?? [])
        .map((c) => ({ key: `col-${c.id}`, label: c.name, games: byCol.get(c.id) ?? [] }))
        .filter((r) => r.games.length > 0);
    }
    return [];
  }, [section, lib.games, lib.continueGames, lib.lists, lib.visible, lib.state.sort, collections, t]);

  // Herói: o jogo do cartão de fileira em foco; antes disso, o primeiro da primeira fileira.
  const [hero, setHero] = useState<number | null>(null);
  const f = focus.focused;
  // Fileira em foco, por seção: ao trocar de seção a janela volta ao começo.
  const [at, setAt] = useState({ section, ri: 0 });
  const ri = at.section === section ? at.ri : 0;
  useEffect(() => {
    if (f?.dataset.g && f.dataset.row && root.current?.contains(f))
      setHero(Number(f.dataset.g));
    const r = f && root.current?.contains(f) ? f.closest<HTMLElement>("[data-ri]") : null;
    if (r) setAt({ section, ri: Number(r.dataset.ri) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);
  // Altura de uma fileira montada, para as de fora da janela guardarem o lugar na rolagem.
  const [rowH, setRowH] = useState(0);
  useLayoutEffect(() => {
    const h = root.current?.querySelector<HTMLElement>(".tv-row[data-ri]:not([data-wide])")?.offsetHeight;
    if (h && h !== rowH) setRowH(h);
  });
  const heroId = hero ?? rows[0]?.games[0]?.id ?? lib.continueGames[0]?.id ?? null;
  const firstRow = root.current?.querySelector(".tv-row");
  const deep = !!f?.closest(".tv-row") && f.closest(".tv-row") !== firstRow;

  // Ao abrir ou trocar de seção, o foco vai para o primeiro cartão (ou para o herói).
  // Só quando o conteúdo muda (não a cada troca de foco), senão o herói nunca segura o foco.
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const shape = `${section}|${rows.map((r) => `${r.key}:${r.games.length}`).join(",")}`;
  useEffect(() => {
    const focus = focusRef.current;
    const el = focus.focused;
    // Foco em outra camada (página do jogo, gaveta): não roubar.
    if (el?.isConnected && !root.current?.contains(el)) return;
    if (el?.isConnected && !el.closest(".tv-hero")) return;
    const pick =
      root.current?.querySelector<HTMLElement>(".tv-rows [data-f]") ??
      root.current?.querySelector<HTMLElement>("[data-f]");
    if (pick) focus.setFocus(pick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  useFocusAction(root, (a) => {
    // Da primeira fileira, cima vai ao botão principal do herói (Jogar), não ao vizinho mais perto.
    if (a === "up") {
      const cur = focusRef.current.focused;
      const play = root.current?.querySelector<HTMLElement>(".tv-hero [data-f]");
      if (!play || !cur || cur.closest(".tv-row") !== firstRow || !firstRow) return false;
      focusRef.current.setFocus(play);
      return true;
    }
    if (a !== "prev" && a !== "next") return false;
    setSection(stepSection(section, a === "next" ? 1 : -1));
    setHero(null);
    return true;
  });

  const ach = section === "achievements";
  // Conquistas, Sessões e Saves ocupam o lugar do herói e das fileiras (as duas últimas com a própria barra).
  const ownBar = section === "sessions" || section === "saves";
  const full = ach || ownBar;
  const empty = full ? false : section === "captures" ? lib.continueGames.length === 0 : rows.length === 0;
  return (
    <div ref={root} className={`tv-screen tv-home${deep ? " deep" : ""}`}>
      <header className="tv-bar">
        <div className="tv-brand">
          <PrismaMark size={34} />
          Prisma
        </div>
        <div className="tv-navw">
          <Glyph action="lb" pressable />
          <div className="tv-tabs" role="tablist">
            {SECTIONS.map((s) => (
              <span
                key={s}
                role="tab"
                aria-selected={s === section}
                className={s === section ? "on" : undefined}
                onClick={() => {
                  if (s === section) return;
                  setSection(s);
                  setHero(null);
                }}
              >
                <NavIcon name={s} />
                {t(`tv.section.${s}`)}
              </span>
            ))}
          </div>
          <Glyph action="rb" pressable />
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 16, flexShrink: 0 }}>
          <ControllersHud className="tv-pads" />
          <TvClock />
        </div>
      </header>
      {!empty && !full && <Hero id={heroId} onOpen={onOpenGame} />}
      {ach && <AchOverview onOpen={onOpenAchievements} />}
      {section === "sessions" && <Sessions />}
      {section === "saves" && <SavesTab onOpen={(g) => onOpenSaves?.(g)} onOpenEmu={onOpenEmu} onLibrary={() => setSection("library")} />}
      {/* Escondidas nas Sessões e nos Saves: a caixa das fileiras ficaria por cima delas para o mouse. */}
      <div className="tv-rows" data-sy="start" data-pad="0" hidden={ownBar}>
        {empty && (
          // Focável: sem nada na tela, LB/RB e Y ainda precisam de um ponto de partida.
          <p className="tv-empty" data-f>
            {t("tv.home.empty")}
          </p>
        )}
        {section === "captures"
          ? lib.continueGames.map((g, i) => <CaptureRow key={g.id} game={g} index={i} onOpen={onOpenGame} />)
          : rows.map((r, i) =>
              Math.abs(i - ri) > ROW_WINDOW ? (
                <section key={r.key} className="tv-row" data-snap aria-hidden style={{ height: rowH || undefined }} />
              ) : (
                <RowView key={r.key} label={r.label} index={i} count={r.games.length} wide={r.wide}>
                  {r.games.map((g) => (
                    <TvCard key={g.id} game={g} row={r.label} wide={r.wide} onOpen={onOpenGame} />
                  ))}
                </RowView>
              ),
            )}
      </div>
      {/* As abas Sessões e Saves trazem a própria barra (muda com o estado e o foco). */}
      {!ownBar && (
      <HintBar
        items={
          ach
            ? [
                ["confirm", t("tv.select")],
                ["view", t("tv.gameMenu")],
                ["lbrb", t("tv.sections")],
                ["menu", t("tv.menu")],
              ]
            : section === "captures"
              ? [
                  ["confirm", t("tv.open")],
                  ["view", t("tv.gameMenu")],
                  ["lbrb", t("tv.sections")],
                  ["menu", t("tv.menu")],
                ]
              : [
                ["confirm", t("tv.play")],
                ["details", t("tv.details")],
                ["filters", t("tv.filters")],
                ["view", t("tv.gameMenu")],
                ["lbrb", t("tv.sections")],
                ["menu", t("tv.menu")],
              ]
        }
      />
      )}
    </div>
  );
}
