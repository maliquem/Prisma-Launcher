import { useEffect, useRef, type ReactNode } from "react";
import { assetUrl } from "../../data/assets";
import { errorText } from "../../data/errors";
import { campaignPercent, formatPlaytime, formatRelativeDay } from "../../data/format";
import { getLang, useT } from "../../data/i18n";
import { storeNames, storesOf } from "../../desktop/grid/storeChoice";
import { useAchievements, useCaptures, useGame, useHltbGame, useSetFavorite } from "../../data/queries";
import type { MetadataState } from "../../data/types";
import { useLaunch } from "../../desktop/grid/useLaunch";
import { useFocus, useFocusAction } from "../focus/Focus";
import type { Action } from "../input/pad";
import { Glyph, type HintAction } from "../ui/Glyph";
import { HintBar } from "../ui/HintBar";
import AnimatedNumber from "../../ui/AnimatedNumber";
import { GameOptions } from "./GameOptions";
import { GameTitle } from "../ui/GameTitle";
import { useParallax } from "../ui/useParallax";
import { ChevronRightIcon } from "../../ui/icons";
import RaModeNote from "../../ui/RaModeNote";
import { useToast } from "../../ui/Toast";

const META_KEY: Record<MetadataState, string> = {
  done: "data.metaDone",
  needs_confirm: "data.metaNeedsConfirm",
  pending: "data.metaPending",
  none: "data.metaNone",
};

/** Botão da página: A chama `onPress`. */
function Btn({
  className,
  label,
  inert,
  onPress,
  children,
}: {
  className: string;
  label?: string;
  /** Só para olhar: o foco passa, A não faz nada e a barra não mostra A. */
  inert?: boolean;
  onPress(): void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm" || inert) return false;
    onPress();
    return true;
  });
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      className={className}
      aria-label={label}
      data-f
      data-inert={inert ? "" : undefined}
      onClick={inert ? undefined : onPress}
    >
      {children}
    </button>
  );
}

function Block({ id, title, note, children }: { id?: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section id={id} className="tv-blk" aria-label={title}>
      <h2>
        {title}
        {note && <small>{note}</small>}
      </h2>
      {children}
    </section>
  );
}

const Star = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />
  </svg>
);

/** Página do jogo no modo TV: arte, ações, opções do Prisma, conquistas, capturas e o cartão "Seu jogo". */
export function GamePage({
  id,
  onBack,
  onEdit,
  onAchievements,
}: {
  id: number;
  onBack(): void;
  onEdit(id: number): void;
  onAchievements?(id: number): void;
}) {
  const t = useT();
  const focus = useFocus();
  const launch = useLaunch();
  const fav = useSetFavorite();
  const toast = useToast();
  const g = useGame(id).data;
  const ach = useAchievements(id).data;
  const story = useHltbGame(id).data;
  const caps = useCaptures(id).data ?? [];
  const root = useRef<HTMLDivElement>(null);
  const col = useRef<HTMLDivElement>(null);
  const play = useRef<HTMLDivElement>(null);
  useParallax(root);

  const focusOptions = () => focus.setFocus(root.current?.querySelector<HTMLElement>("#tv-opts [data-f]"));
  useFocusAction(root, (a: Action) => {
    if (a === "back") onBack();
    else if (a === "details") focusOptions();
    else if (a === "filters") onEdit(id);
    else if (a === "view" && onAchievements && ach && ach.total > 0) onAchievements(id);
    else if (a === "right" || a === "left") {
      // O cartão lateral fica longe na vertical: sem vizinho, direita vai a Editar e esquerda volta a Jogar.
      if (focus.move(a)) return true;
      const inSide = !!focus.focused?.closest(".tv-side");
      const to =
        a === "right" && !inSide
          ? root.current?.querySelector<HTMLElement>(".tv-edit")
          : a === "left" && inSide
            ? play.current?.querySelector<HTMLElement>("[data-f]")
            : null;
      if (!to) return false;
      focus.setFocus(to);
    } else return false;
    return true;
  });

  // Ao abrir, o foco vai para Jogar.
  const loaded = !!g;
  useEffect(() => {
    if (loaded) focus.setFocus(play.current?.querySelector<HTMLElement>("[data-f]"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // Foco fora das seções (topo e cartão lateral): a coluna volta ao topo.
  const f = focus.focused;
  useEffect(() => {
    if (f && root.current?.contains(f) && !f.closest(".tv-blk"))
      col.current?.scrollTo?.({ top: 0, behavior: "smooth" });
  }, [f]);

  if (!g) return <div ref={root} className="tv-screen tv-game" />;

  const art = assetUrl(g.art.background?.path ?? g.art.cover?.path);
  const genre = g.text.genres?.split(",")[0]?.trim();
  const year = g.text.release_date?.slice(0, 4);
  const now = Math.floor(Date.now() / 1000);
  const exe = g.launch.kind === "exe" ? g.launch.path.split(/[\\/]/).pop() : t("tv.game.byStore");
  const pct = ach && ach.total > 0 ? Math.round((ach.unlocked / ach.total) * 100) : null;
  const hours = Math.floor(g.playtimeSecs / 3600);
  const storyPct = story && story.main > 0 ? campaignPercent(g.playtimeSecs, story.main) : null;

  return (
    <div ref={root} className="tv-screen tv-game">
      <div className="tv-gbg">{art && <img key={art} className="tv-lay tv-par" src={art} alt="" />}</div>
      <div className="tv-gshade" />
      <div className="tv-gtop">
        <Btn className="tv-pill sm" onPress={onBack}>
          <Glyph action="back" />
          {t("tv.back")}
        </Btn>
      </div>
      <div ref={col} className="tv-gcol" data-sy data-pad="140">
        <div className="tv-tags">
          {storesOf(g).map((s) => (
            <span key={s.id} className="tv-tag solid">
              {t(`source.${s.source}`)}
            </span>
          ))}
          {genre && <span className="tv-tag">{genre}</span>}
          {year && <span className="tv-tag">{year}</span>}
          <span className="tv-tag">
            {g.installed && <i className="tv-dot" />}
            {g.installed ? t("tv.installed") : t("tv.notInstalled")}
          </span>
        </div>
        <h1 className={g.art.logo ? "has-logo" : undefined}>
          <GameTitle logo={g.art.logo} name={g.name} />
        </h1>
        <div className="tv-by">
          {g.lastPlayed
            ? t("tv.game.lastPlayed", { when: formatRelativeDay(g.lastPlayed, now) })
            : t("tv.game.neverPlayed")}
          {g.text.developer && ` · ${g.text.developer}`}
        </div>
        <div ref={play} className="tv-acts">
          <Btn className="tv-pill big full" onPress={() => void launch(g)}>
            <Glyph action="confirm" />
            {g.installed ? t("tv.play") : t("tv.install")}
          </Btn>
          <Btn className="tv-pill big" onPress={focusOptions}>
            <Glyph action="details" />
            {t("tv.game.options")}
          </Btn>
          <Btn
            className={`tv-pill big ic${g.favorite ? " on" : ""}`}
            label={t("page.favorite")}
            onPress={() =>
              fav.mutate(
                { id: g.id, on: !g.favorite },
                { onError: (e) => toast.show(errorText(e), { tone: "error" }) },
              )
            }
          >
            <Star />
          </Btn>
        </div>
        {g.tags.length > 0 && (
          <div className="tv-feats">
            {g.tags.map((x) => (
              <span key={x}>{x}</span>
            ))}
          </div>
        )}
        {g.text.description && (
          <Block title={t("tv.game.about")}>
            <div className="tv-panel">
              <p>{g.text.description}</p>
              <div className="tv-kv3">
                {g.text.release_date && (
                  <div>
                    <small>{t("data.release")}</small>
                    {g.text.release_date}
                  </div>
                )}
                {g.text.developer && (
                  <div>
                    <small>{t("data.studio")}</small>
                    {g.text.developer}
                  </div>
                )}
                {genre && (
                  <div>
                    <small>{t("tv.game.genre")}</small>
                    {genre}
                  </div>
                )}
              </div>
            </div>
          </Block>
        )}
        <Block id="tv-opts" title={t("tv.game.options")} note={t("tv.game.optionsNote")}>
          <GameOptions gameId={g.id} />
        </Block>
        <Block
          title={t("tv.game.achievements")}
          note={ach && ach.total > 0 ? t("tv.game.achCount", { n: ach.unlocked, total: ach.total }) : undefined}
        >
          {ach && ach.total > 0 ? (
            <>
            <RaModeNote id={g.id} />
            <div className="tv-strip" data-sx data-pad="96">
              {ach.items.map((a) => (
                <Btn
                  key={a.apiName}
                  className={`tv-ach${a.unlockedAt ? " got" : ""}`}
                  inert={!onAchievements}
                  onPress={() => onAchievements?.(g.id)}
                >
                  <span className="tv-bd">
                    {assetUrl(a.unlockedAt ? a.iconPath : a.iconLockedPath) && (
                      <img src={assetUrl(a.unlockedAt ? a.iconPath : a.iconLockedPath)} alt="" />
                    )}
                  </span>
                  <span className="tv-nm">
                    {a.hidden && !a.unlockedAt ? t("achievements.hidden") : a.name}
                    <small>{a.hidden && !a.unlockedAt ? "" : a.description}</small>
                  </span>
                  {a.rarity !== null && <span className="tv-pc">{Math.round(a.rarity)}%</span>}
                </Btn>
              ))}
              {onAchievements && (
                <Btn className="tv-ach tv-ach-all got" onPress={() => onAchievements(g.id)}>
                  <span className="tv-nm">{t("tv.game.viewAll")}</span>
                  <i aria-hidden><ChevronRightIcon size="1em" /></i>
                </Btn>
              )}
            </div>
            </>
          ) : (
            <p className="tv-empty">{t("tv.game.noAchievements")}</p>
          )}
        </Block>
        <Block title={t("tv.game.captures")} note={caps.length ? String(caps.length) : undefined}>
          {caps.length > 0 ? (
            <div className="tv-strip" data-sx data-pad="96">
              {caps.slice(0, 24).map((c, k) => (
                // Sem visualizador de capturas na TV: o foco só passeia pela fileira, A não faz nada.
                <div key={c.path ?? c.url ?? k} className="tv-card wide" data-f data-inert>
                  <div className="tv-cover wide" data-rt>
                    <img src={assetUrl(c.thumbPath ?? c.path)} alt="" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="tv-empty">{t("tv.game.noCaptures")}</p>
          )}
        </Block>
      </div>
      <aside className="tv-side">
        <h3>{t("tv.game.yours")}</h3>
        <div className="tv-big2">
          <div>
            <b>{hours > 0 ? <AnimatedNumber value={hours} /> : formatPlaytime(g.playtimeSecs)}</b>
            <small>{hours > 0 ? t("tv.game.hours") : t("tv.game.played")}</small>
          </div>
          <div>
            <b>{g.sessionCount}</b>
            <small>{t("tv.game.sessions")}</small>
          </div>
        </div>
        <div className="tv-prog">
          <div className="tv-pt">
            {t("tv.game.achievements")}
            <b>{pct === null ? "—" : <AnimatedNumber value={pct} format={(n) => `${n}%`} />}</b>
          </div>
          <div className="tv-bar2">
            <i style={{ width: `${pct ?? 0}%` }} />
          </div>
        </div>
        {story && storyPct !== null && (
          <div className="tv-kv">
            {t("tv.game.story")}
            <b>{`${formatPlaytime(story.main)} · ${storyPct}%`}</b>
          </div>
        )}
        {(
          [
            [t("data.source"), storeNames(g, t)],
            [t("tv.game.exe"), exe],
            [t("tv.game.added"), new Date(g.addedAt * 1000).toLocaleDateString(getLang())],
            [t("data.metadata"), t(META_KEY[g.metadataState])],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="tv-kv">
            {k}
            <b>{v}</b>
          </div>
        ))}
        <Btn className="tv-pill tv-edit" onPress={() => onEdit(g.id)}>
          <Glyph action="filters" />
          {t("tv.game.edit")}
        </Btn>
      </aside>
      <HintBar
        items={[
          ...(focus.focused?.dataset.inert === undefined ? [["confirm", t("tv.select")] as [HintAction, string]] : []),
          ["details", t("tv.game.options")],
          ["filters", t("page.edit")],
          ...(onAchievements && ach && ach.total > 0
            ? [["view", t("tv.game.achievements")] as [HintAction, string]]
            : []),
          ["back", t("tv.back")],
          ["menu", t("tv.menu")],
        ]}
      />
    </div>
  );
}
