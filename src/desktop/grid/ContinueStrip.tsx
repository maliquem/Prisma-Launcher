import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { assetUrl } from "../../data/assets";
import { formatPlaytime, formatRelativeDay } from "../../data/format";
import { useT } from "../../data/i18n";
import { useGame } from "../../data/queries";
import type { GameSummary } from "../../data/types";
import Button from "../../ui/Button";
import { DUR, EASE_LINEAR, EASE_SMOOTH } from "../../ui/motion";
import { useTrimmedLogo } from "../../ui/useTrimmedLogo";
import { AchievementStar } from "../../ui/AchievementStar";
import { useLaunching } from "./useLaunch";
import { PauseIcon, PlayIcon } from "../../ui/icons";

/** Tempo de cada jogo no destaque antes de passar para o próximo. */
export const ROTATE_MS = 8000;

/**
 * Destaque "continuar jogando": gira entre os últimos jogos jogados (até 5), com a arte de fundo
 * à direita e o logo no lugar do nome quando houver. Para enquanto o mouse ou o foco estão nele.
 */
export default function ContinueStrip({
  games,
  onPlay,
  onDetails,
}: {
  games: GameSummary[];
  onPlay: (game: GameSummary) => void;
  onDetails: (id: number) => void;
}) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  // Pausa pedida pelo botão (WCAG 2.2.2): fica até a pessoa mandar continuar.
  const [stopped, setStopped] = useState(false);
  const paused = hovered || stopped;
  const i = index % games.length;
  const game = games[i];
  const busy = useLaunching(game.id);
  const detail = useGame(game.id, { keepPrevious: true }).data;
  const art = detail?.id === game.id ? detail.art : undefined;
  const bg = assetUrl(art?.background?.path ?? art?.background?.thumbPath) ?? assetUrl(game.coverThumb);
  const logo = useTrimmedLogo(assetUrl(art?.logo?.path ?? art?.logo?.thumbPath));
  const [logoBroken, setLogoBroken] = useState<string | null>(null);

  const reduced = useReducedMotion();
  useEffect(() => {
    // Com movimento reduzido o destaque não gira sozinho (WCAG 2.2.2); os pontos ainda trocam.
    if (paused || reduced || games.length < 2) return;
    const id = setTimeout(() => setIndex((n) => (n + 1) % games.length), ROTATE_MS);
    return () => clearTimeout(id);
  }, [paused, reduced, games.length, index]);

  const when =
    game.lastPlayed === null
      ? t("format.never")
      : formatRelativeDay(game.lastPlayed, Math.floor(Date.now() / 1000));
  const fade = {
    initial: { opacity: 0 },
    animate: { opacity: 1, transition: { duration: DUR.slow, ease: EASE_SMOOTH } },
    exit: { opacity: 0, transition: { duration: DUR.medium, ease: EASE_SMOOTH } },
  };
  const slide = {
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0, transition: { duration: DUR.medium, ease: EASE_SMOOTH } },
    exit: { opacity: 0, y: -8, transition: { duration: DUR.exit, ease: EASE_SMOOTH } },
  };
  return (
    <section
      className="continue-strip"
      data-testid="continue-strip"
      aria-roledescription="carousel"
      aria-label={t("grid.continue")}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHovered(false);
      }}
    >
      <AnimatePresence initial={false}>
        {bg && (
          <motion.div
            key={`${game.id}:${bg}`}
            {...fade}
            className="continue-art"
            style={{ backgroundImage: `url("${bg}")` }}
            aria-hidden
          />
        )}
      </AnimatePresence>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={game.id} {...slide} className="continue-text">
          <div className="continue-label mono">{t("grid.continue")}</div>
          <div className="continue-title">
          {logo && logoBroken !== logo ? (
            <img
              className="continue-logo"
              src={logo}
              alt={game.name}
              title={game.name}
              draggable={false}
              onError={() => setLogoBroken(logo)}
            />
          ) : (
            <div className="continue-name" title={game.name}>
              {game.name}
            </div>
          )}
          </div>
          <div className="continue-readout mono">
            {t("grid.continueReadout", { time: formatPlaytime(game.playtimeSecs), when })}
            {game.achievements && game.achievements.total > 0 && (
              <span className="continue-ach" role="img" aria-label={t("grid.achievements", game.achievements)}>
                <span aria-hidden>
                  · {game.achievements.unlocked}/{game.achievements.total}
                </span>
                {game.achievements.unlocked >= game.achievements.total && (
                  <AchievementStar label={t("stats.allAchievements")} />
                )}
              </span>
            )}
          </div>
          <div className="continue-actions">
            <Button
              className="continue-play"
              aria-busy={busy}
              aria-disabled={busy}
              onClick={() => onPlay(game)}
            >
              {busy ? t("page.busy") : <><PlayIcon /> {t("grid.play")}</>}
            </Button>
            <Button variant="outline" onClick={() => onDetails(game.id)}>
              {t("grid.details")}
            </Button>
          </div>
        </motion.div>
      </AnimatePresence>
      {games.length > 1 && (
        <div className="continue-dots">
          {!reduced && (
            <Button
              variant="icon"
              size="sm"
              className="continue-pause"
              aria-label={stopped ? t("grid.resumeRotation") : t("grid.pauseRotation")}
              onClick={() => setStopped(!stopped)}
            >
              {stopped ? <PlayIcon /> : <PauseIcon />}
            </Button>
          )}
          {games.map((g, n) => (
            <button
              key={g.id}
              type="button"
              className="continue-dot"
              aria-label={t("grid.showGame", { name: g.name })}
              aria-current={n === i || undefined}
              onClick={() => setIndex(n)}
            >
              {n === i && (
                <motion.span
                  key={`${index}:${paused}`}
                  className="continue-dot-fill"
                  initial={{ scaleX: paused ? 1 : 0 }}
                  animate={{ scaleX: 1 }}
                  transition={paused ? { duration: 0 } : { duration: ROTATE_MS / 1000, ease: EASE_LINEAR }}
                />
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
