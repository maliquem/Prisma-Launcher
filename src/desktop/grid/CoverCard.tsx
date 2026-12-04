import { memo, useEffect, useState, type CSSProperties, type MouseEvent } from "react";
import { motion } from "motion/react";
import { assetUrl } from "../../data/assets";
import { formatPlaytime } from "../../data/format";
import { useT } from "../../data/i18n";
import type { GameSummary } from "../../data/types";
import GeneratedCover from "../../ui/GeneratedCover";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { morphItem, STILL, type Morph } from "../../ui/useMorph";
import { useLaunching } from "./useLaunch";
import { AchievementStar } from "../../ui/AchievementStar";

interface Props {
  game: GameSummary;
  selected: boolean;
  width: number;
  height: number;
  /** Clique na capa: abre a página do jogo (com Ctrl ou Shift, marca; quem decide é a grade). */
  onOpen: (id: number, e: MouseEvent) => void;
  /** Botão direito: o menu do jogo. */
  onMenu?: (id: number, e: MouseEvent) => void;
  /** Marcada na seleção múltipla (Ctrl/Shift+clique). */
  marked?: boolean;
  /** Botão Play que aparece no hover. */
  onPlay?: (game: GameSummary) => void;
  /** Variáveis da cor do jogo (só na capa selecionada, no modo "cor do jogo"). */
  colorStyle?: CSSProperties;
  /** Posição na entrada escalonada da primeira tela; `null` entra sem animação. */
  enterIndex?: number | null;
  /** Posição na grade achatada (cada capa fica sozinha, para poder deslizar ao filtrar). */
  top?: number;
  left?: number;
  /** Como a lista mudou: entra, sai ou desliza (Plano 6, Parte A). */
  morph?: Morph;
  /** Id da célula, para a linha da grade apontar para ela (`aria-owns`). */
  cellId?: string;
}

function CoverCardBase({
  game,
  selected,
  width,
  height,
  onOpen,
  onMenu,
  marked = false,
  onPlay,
  colorStyle,
  enterIndex = null,
  top,
  left,
  morph,
  cellId,
}: Props) {
  const t = useT();
  // Miniatura que não carrega (arquivo sumiu, corrompido): cai na capa gerada.
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [game.coverThumb]);
  const m = morphItem(morph ?? STILL, game.id);
  const busy = useLaunching(onPlay ? game.id : null);
  return (
    <motion.div
      {...m}
      {...(enterIndex === null
        ? null
        : {
            initial: { opacity: 0, y: 8 },
            transition: { duration: DUR.medium, ease: EASE_SMOOTH, delay: enterIndex * DUR.stagger },
          })}
      id={cellId}
      className="cover-card"
      data-testid="cover-card"
      data-enter={enterIndex ?? "none"}
      data-selected={selected}
      data-marked={marked || undefined}
      data-installed={game.installed}
      data-game-color={colorStyle ? "on" : "off"}
      style={{ ...colorStyle, width, top, left, "--cover-h": `${height}px` } as CSSProperties}
      role="gridcell"
      aria-selected={selected || marked}
      onClick={(e) => onOpen(game.id, e)}
      onContextMenu={onMenu && ((e) => onMenu(game.id, e))}
    >
      <span className="cover-ring" aria-hidden />
      <motion.div
        layoutId={"art-" + game.id}
        className="cover-art"
        style={{ width, height }}
      >
        {game.coverThumb && !broken ? (
          <img
            src={assetUrl(game.coverThumb)}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setBroken(true)}
          />
        ) : (
          <GeneratedCover name={game.name} />
        )}
        {!game.installed && <div className="cover-veil" data-testid="cover-veil" />}
        {onPlay && (
          // Fora da ordem do Tab: na grade o teclado joga com Ctrl+Enter.
          <button
            type="button"
            tabIndex={-1}
            className="cover-play"
            data-busy={busy}
            aria-label={t("grid.playGame", { name: game.name })}
            title={t("grid.playGame", { name: game.name })}
            onClick={(e) => {
              e.stopPropagation();
              onPlay(game);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
            </svg>
          </button>
        )}
      </motion.div>
      <div className="cover-name tx-color" data-selected={selected} title={game.name}>
        {game.name}
      </div>
      <div className="cover-hours">
        <i
          className="cover-dot"
          data-installed={game.installed}
          role="img"
          aria-label={game.installed ? t("grid.installed") : t("grid.notInstalled")}
        />
        {formatPlaytime(game.playtimeSecs)}
        {game.achievements && game.achievements.total > 0 && (
          <span
            className="cover-ach"
            data-complete={game.achievements.unlocked >= game.achievements.total}
            title={t("grid.achievements", game.achievements)}
            role="img"
            aria-label={t("grid.achievements", game.achievements)}
          >
            <span aria-hidden>
              {game.achievements.unlocked}/{game.achievements.total}
            </span>
            {game.achievements.unlocked >= game.achievements.total && (
              <AchievementStar label={t("stats.allAchievements")} />
            )}
          </span>
        )}
      </div>
    </motion.div>
  );
}

const CoverCard = memo(CoverCardBase);
export default CoverCard;
