import { memo, useEffect, useState, type CSSProperties } from "react";
import { motion } from "motion/react";
import { assetUrl } from "../../data/assets";
import { formatPlaytime } from "../../data/format";
import { useT } from "../../data/i18n";
import type { GameSummary } from "../../data/types";
import GeneratedCover from "../../ui/GeneratedCover";
import { DUR, EASE_SMOOTH } from "../../ui/motion";

interface Props {
  game: GameSummary;
  selected: boolean;
  width: number;
  height: number;
  onSelect: (id: number) => void;
  onOpen: (id: number) => void;
  /** Variáveis da cor do jogo (só na capa selecionada, no modo "cor do jogo"). */
  colorStyle?: CSSProperties;
  /** Posição na entrada escalonada da primeira tela; `null` entra sem animação. */
  enterIndex?: number | null;
}

function CoverCardBase({ game, selected, width, height, onSelect, onOpen, colorStyle, enterIndex = null }: Props) {
  const t = useT();
  // Miniatura que não carrega (arquivo sumiu, corrompido): cai na capa gerada.
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [game.coverThumb]);
  return (
    <motion.div
      className="cover-card"
      data-testid="cover-card"
      data-enter={enterIndex ?? "none"}
      initial={enterIndex === null ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DUR.medium, ease: EASE_SMOOTH, delay: (enterIndex ?? 0) * DUR.stagger }}
      data-selected={selected}
      data-installed={game.installed}
      data-game-color={colorStyle ? "on" : "off"}
      style={{ ...colorStyle, width, "--cover-h": `${height}px` } as CSSProperties}
      role="gridcell"
      aria-selected={selected}
      onClick={() => onSelect(game.id)}
      onDoubleClick={() => onOpen(game.id)}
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
            draggable={false}
            onError={() => setBroken(true)}
          />
        ) : (
          <GeneratedCover name={game.name} />
        )}
        {!game.installed && <div className="cover-veil" data-testid="cover-veil" />}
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
      </div>
    </motion.div>
  );
}

const CoverCard = memo(CoverCardBase);
export default CoverCard;
