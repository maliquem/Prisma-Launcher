import { motion, useReducedMotion } from "motion/react";
import { assetUrl } from "../../data/assets";
import { useT } from "../../data/i18n";
import type { GameDetail } from "../../data/types";
import { CornerButton } from "../../ui/Corners";

/** Arte de fundo (200 px) com o selo da fonte, gêneros, ano e o nome do jogo. */
export default function Hero({
  game,
  coverThumb,
  onBack,
}: {
  game: GameDetail;
  coverThumb: string | null;
  onBack?: () => void;
}) {
  const t = useT();
  const reduce = useReducedMotion();
  const bg = game.art.background ?? game.art.cover;
  const src = assetUrl(bg?.path ?? bg?.thumbPath ?? coverThumb);
  const year = /\d{4}/.exec(game.text.release_date ?? "")?.[0];
  const genres = (game.text.genres ?? "")
    .split(/[,;]/)
    .map((g) => g.trim())
    .filter(Boolean)
    .join(" · ");
  const meta = [genres, year].filter(Boolean).join(" · ");
  const sourceName = t(`source.${game.source}`);
  return (
    <div className="hero">
      <motion.div
        layoutId={"art-" + game.id}
        className="hero-art"
        data-testid="hero-art"
        transition={reduce ? { duration: 0 } : { type: "spring", duration: 0.35, bounce: 0.1 }}
      >
        {src && <img src={src} alt="" draggable={false} />}
        <div className="hero-scan" aria-hidden />
        <div className="hero-fade" aria-hidden />
      </motion.div>
      {onBack && (
        <CornerButton className="hero-back mono" onClick={onBack}>
          {t("page.back")}
        </CornerButton>
      )}
      <div className="hero-text">
        <div className="hero-meta mono">
          <span className="source-seal" title={sourceName}>
            {sourceName.charAt(0)}
          </span>
          {meta && <span>{meta}</span>}
        </div>
        <h1 className="hero-title">{game.name}</h1>
      </div>
    </div>
  );
}
