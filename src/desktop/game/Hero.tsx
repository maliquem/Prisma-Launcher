import { useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { assetUrl } from "../../data/assets";
import { useT } from "../../data/i18n";
import { useAchievements, useAfkMode } from "../../data/queries";
import { storeNames } from "../grid/storeChoice";
import { useGameMenuTarget } from "../menu/GameMenu";
import type { ArtFile, GameDetail } from "../../data/types";
import Button from "../../ui/Button";
import GeneratedCover from "../../ui/GeneratedCover";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { BandMeta, BandStats, lastSessionText } from "../../ui/Band";
import { useTrimmedLogo } from "../../ui/useTrimmedLogo";
import { ArrowLeftIcon } from "../../ui/icons";

const artSrc = (a: ArtFile | undefined) => assetUrl(a?.path ?? a?.thumbPath);

/**
 * Imagem que esquece a falha quando a origem muda. A falha fica presa ao endereço: zerar num efeito
 * apagava um erro que chegasse antes dele (logo recortado bloqueado) e deixava o título vazio.
 */
function useBroken(src: string | null | undefined) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>();
  return [!!src && brokenSrc === src, () => setBrokenSrc(src)] as const;
}

/**
 * Faixa do jogo: texto à esquerda (logo ou nome, dados com a última sessão, ações e números) e o quadro
 * da arte à direita; a caixa do logo tem altura fixa (`.band-title`). O quadro tem o mesmo `layoutId` da capa na grade: ela se expande até aqui e
 * cruza com o background; a máscara entra depois que o quadro chega.
 */
export default function Hero({
  game,
  coverThumb,
  onBack,
  onOpenSessions,
  children,
}: {
  game: GameDetail;
  coverThumb: string | null;
  onBack?: () => void;
  /** O "Tempo total" abre as sessões do jogo. */
  onOpenSessions?: () => void;
  /** Os botões (ActionRow). */
  children?: ReactNode;
}) {
  const t = useT();
  const coverSrc = artSrc(game.art.cover) ?? assetUrl(coverThumb);
  const bgSrc = artSrc(game.art.background);
  const logoSrc = useTrimmedLogo(artSrc(game.art.logo));
  const [coverBroken, breakCover] = useBroken(coverSrc);
  const [bgBroken, breakBg] = useBroken(bgSrc);
  const [logoBroken, breakLogo] = useBroken(logoSrc);
  const showCover = !!coverSrc && !coverBroken;
  const showBg = !!bgSrc && !bgBroken;
  const showLogo = !!logoSrc && !logoBroken;

  const year = /\d{4}/.exec(game.text.release_date ?? "")?.[0];
  const genres = (game.text.genres ?? "")
    .split(/[,;]/)
    .map((g) => g.trim())
    .filter(Boolean)
    .join(" · ");
  const facts = [year, game.text.developer, genres, storeNames(game, t)].filter(Boolean).join(" · ");

  const ach = useAchievements(game.id).data;
  const menu = useGameMenuTarget(game.id);
  const afkMode = useAfkMode();
  const lastText = lastSessionText(t, game.lastPlayed, game.sessions, afkMode);

  const frame = { duration: DUR.fast, ease: EASE_SMOOTH };
  return (
    <>
      {onBack && (
        <Button variant="ghost" className="hero-back" onClick={onBack}>
          <ArrowLeftIcon /> {t("page.back")}
        </Button>
      )}
      <div className="hero" {...menu}>
        <motion.div
          layoutId={"art-" + game.id}
          className="hero-art"
          data-testid="hero-art"
          transition={frame}
        >
          {!showCover && !showBg && <GeneratedCover name={game.name} />}
          {showCover && <img className="hero-cover" src={coverSrc} alt="" draggable={false} onError={breakCover} />}
          {showBg && (
            <motion.img
              className="hero-bg"
              src={bgSrc}
              alt=""
              draggable={false}
              onError={breakBg}
              initial={showCover ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              transition={frame}
            />
          )}
        </motion.div>
        <motion.div
          className="hero-mask"
          aria-hidden
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: DUR.fast, delay: DUR.fast }}
        />
        <div className="hero-text">
          <h1 className="hero-title band-title" title={game.name}>
            {showLogo && <img className="band-logo" src={logoSrc} alt="" draggable={false} onError={breakLogo} />}
            <span className={showLogo || logoSrc === null ? "sr-only" : "band-name"}>{game.name}</span>
          </h1>
          <BandMeta facts={facts} last={lastText} installed={game.installed} />
          <div className="hero-row">
            {children}
            <BandStats playtimeSecs={game.playtimeSecs} achievements={ach} onOpenTotal={onOpenSessions} />
          </div>
        </div>
      </div>
    </>
  );
}
