import { useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { assetUrl } from "../../data/assets";
import { formatPlaytime, formatRelativeDay } from "../../data/format";
import { useT } from "../../data/i18n";
import { storeNames } from "../grid/storeChoice";
import type { ArtFile, GameDetail } from "../../data/types";
import Button from "../../ui/Button";
import GeneratedCover from "../../ui/GeneratedCover";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { useTrimmedLogo } from "../../ui/useTrimmedLogo";
import { latestSession, sessionSeconds } from "./sessions";
import { ArrowLeftIcon } from "../../ui/icons";

const artSrc = (a: ArtFile | undefined) => assetUrl(a?.path ?? a?.thumbPath);

/**
 * Imagem que esquece a falha quando a origem muda. A falha fica presa ao endereço: zerar num efeito
 * apagava um erro que chegasse antes dele (logo recortado bloqueado) e deixava o título vazio.
 */
function useBroken(src: string | undefined) {
  const [brokenSrc, setBrokenSrc] = useState<string>();
  return [!!src && brokenSrc === src, () => setBrokenSrc(src)] as const;
}

/**
 * Hero de 300 px: texto à esquerda (última vez, logo ou nome, meta e ações) e o quadro da arte
 * à direita. O quadro tem o mesmo `layoutId` da capa na grade: ela se expande até aqui e
 * cruza com o background; a máscara entra depois que o quadro chega.
 */
export default function Hero({
  game,
  coverThumb,
  onBack,
  children,
}: {
  game: GameDetail;
  coverThumb: string | null;
  onBack?: () => void;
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
  const meta = [year, game.text.developer, genres, storeNames(game, t)]
    .filter(Boolean)
    .join(" · ");

  const now = Math.floor(Date.now() / 1000);
  const last = latestSession(game.sessions);
  const when = game.lastPlayed ?? last?.startedAt ?? null;
  const lastText =
    when === null
      ? t("page.lastSessionNever")
      : last
        ? t("page.lastSession", {
            when: formatRelativeDay(when, now),
            time: formatPlaytime(sessionSeconds(last, now)),
          })
        : t("page.lastSessionDay", { when: formatRelativeDay(when, now) });

  const frame = { duration: DUR.fast, ease: EASE_SMOOTH };
  return (
    <>
      {onBack && (
        <Button variant="ghost" className="hero-back" onClick={onBack}>
          <ArrowLeftIcon /> {t("page.back")}
        </Button>
      )}
      <div className="hero">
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
          <div className="hero-last mono">
            <i className="hero-dot" data-installed={game.installed} aria-hidden />
            {lastText}
          </div>
          <h1 className="hero-title" title={game.name}>
            {showLogo && <img className="hero-logo" src={logoSrc} alt="" draggable={false} onError={breakLogo} />}
            <span className={showLogo ? "sr-only" : undefined}>{game.name}</span>
          </h1>
          {meta && <div className="hero-meta mono">{meta}</div>}
          <div className="hero-bottom">{children}</div>
        </div>
      </div>
    </>
  );
}
