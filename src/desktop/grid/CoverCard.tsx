import { memo, useEffect, useState, type CSSProperties } from "react";
import { motion } from "motion/react";
import { assetUrl } from "../../data/assets";
import { formatPlaytime } from "../../data/format";
import { useT } from "../../data/i18n";
import type { GameSummary } from "../../data/types";
import Corners from "../../ui/Corners";
import GeneratedCover from "../../ui/GeneratedCover";

interface Props {
  game: GameSummary;
  selected: boolean;
  width: number;
  height: number;
  onSelect: (id: number) => void;
  onOpen: (id: number) => void;
  /** Variáveis da cor do jogo (só na capa selecionada, no modo "cor do jogo"). */
  colorStyle?: CSSProperties;
}

function CoverCardBase({ game, selected, width, height, onSelect, onOpen, colorStyle }: Props) {
  const t = useT();
  // Miniatura que não carrega (arquivo sumiu, corrompido): cai na capa gerada.
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [game.coverThumb]);
  return (
    <div
      className="cover-card"
      data-testid="cover-card"
      data-selected={selected}
      data-installed={game.installed}
      data-game-color={colorStyle ? "on" : "off"}
      style={{ ...colorStyle, width }}
      role="gridcell"
      aria-selected={selected}
      onClick={() => onSelect(game.id)}
      onDoubleClick={() => onOpen(game.id)}
    >
      <motion.div
        layoutId={"art-" + game.id}
        className="cover-art chamfer-sm"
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
        <span className="cover-badge mono" data-installed={game.installed}>
          {game.installed ? t("grid.installed") : t("grid.notInstalled")}
        </span>
      </motion.div>
      {selected && <Corners size={10} />}
      <div className="cover-name tx-color" data-selected={selected} title={game.name}>
        {game.name}
      </div>
      <div className="cover-hours mono">{formatPlaytime(game.playtimeSecs)}</div>
    </div>
  );
}

const CoverCard = memo(CoverCardBase);
export default CoverCard;
