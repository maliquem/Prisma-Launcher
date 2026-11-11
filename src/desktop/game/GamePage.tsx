import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useGame, useSetting } from "../../data/queries";
import { GameColorScope } from "../../data/theme";
import Skeleton from "../../ui/Skeleton";
import { useLaunch } from "../grid/useLaunch";
import { useLibrary } from "../LibraryContext";
import AchievementsSection from "./AchievementsSection";
import About from "./About";
import ActionRow from "./ActionRow";
import CapturesSection from "./CapturesSection";
import DataBlock from "./DataBlock";
import Hero from "./Hero";
import PrismaBar from "./PrismaBar";
import SectionTitle from "./SectionTitle";
import SessionsChart from "./SessionsChart";
import StatBlocks from "./StatBlocks";
import "./game.css";

export const COLOR_MODE_KEY = "ui.color_mode";

function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT"
  );
}

/**
 * A página do jogo: a mesma no modo Detalhe e quando aberta da Grade (com `onBack`).
 * Enter joga; Esc ou Backspace voltam quando há `onBack`.
 */
export default function GamePage({ id, onBack }: { id: number; onBack?: () => void }) {
  const t = useT();
  const lib = useLibrary();
  const game = useGame(id);
  const colorMode = useSetting(COLOR_MODE_KEY, "mine").value === "game" ? "game" : "mine";
  const launch = useLaunch();
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement | null>(null);

  const detail = game.data;
  const installed = detail?.installed ?? false;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.metaKey || isTyping(e.target)) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest('[role="dialog"]')) return;
      if (e.key === "Enter" && !e.ctrlKey) {
        // Enter num botão ou link aciona o próprio controle.
        if (target?.closest("button, a, summary")) return;
        if (!installed) return;
        e.preventDefault();
        void launch(id);
      } else if ((e.key === "Escape" || e.key === "Backspace") && onBack) {
        e.preventDefault();
        onBack();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, installed, launch, onBack]);

  // Aberta da Grade: leva o foco para a página, para o teclado seguir valendo.
  useEffect(() => {
    if (onBack) rootRef.current?.focus({ preventScroll: true });
  }, [onBack, id]);

  const fade = reduce ? { duration: 0 } : { duration: 0.15 };
  const coverThumb = lib.games.find((g) => g.id === id)?.coverThumb ?? null;

  let body;
  if (game.isPending) {
    body = <Skeleton height={200} />;
  } else if (!detail) {
    body = <p className="page-error mono">{errorText(game.error)}</p>;
  } else {
    const noPalette = colorMode === "game" && !(detail.palette && detail.palette.length >= 2);
    body = (
      <>
        <Hero game={detail} coverThumb={coverThumb} onBack={onBack} />
        <div className="page-body">
          <ActionRow game={detail} noPalette={noPalette} />
          <PrismaBar />
          <StatBlocks game={detail} />
          <div className="page-columns">
            <div className="page-col">
              <section>
                <SectionTitle n="01">{t("section.sessions")}</SectionTitle>
                <SessionsChart sessions={detail.sessions} />
              </section>
              <About game={detail} />
            </div>
            <div className="page-col">
              <DataBlock game={detail} />
            </div>
          </div>
          <AchievementsSection id={id} />
          <CapturesSection id={id} />
        </div>
      </>
    );
  }

  return (
    <GameColorScope palette={detail?.palette} enabled={colorMode === "game"}>
      <motion.div
        ref={rootRef}
        className="game-page"
        data-testid="game-page"
        tabIndex={-1}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={fade}
      >
        {body}
      </motion.div>
    </GameColorScope>
  );
}
