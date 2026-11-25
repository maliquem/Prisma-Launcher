import { useCallback, useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { isGamePalette } from "../../data/color";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useFetchMetadataOnOpen, useGame, useGameEdit, useSetting } from "../../data/queries";
import type { ActionRef } from "../../data/types";
import { COLOR_MODE_KEY, GameColorScope } from "../../data/theme";
import { modalOpen } from "../../ui/focusTrap";
import { DUR } from "../../ui/motion";
import Skeleton from "../../ui/Skeleton";
import { useLaunch, useLaunching } from "../grid/useLaunch";
import { useLibrary } from "../LibraryContext";
import AchievementsSection from "./AchievementsSection";
import About from "./About";
import ActionRow from "./ActionRow";
import CampaignSection from "./CampaignSection";
import CapturesSection from "./CapturesSection";
import DataBlock from "./DataBlock";
import Hero from "./Hero";
import PcgwSection from "./PcgwSection";
import PrismaBar from "./PrismaBar";
import OverlayToggle from "./OverlayToggle";
import SectionTitle from "./SectionTitle";
import SessionsChart from "./SessionsChart";
import { last30Days } from "./sessions";
import StatBlocks from "./StatBlocks";
import "./game.css";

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
  useFetchMetadataOnOpen(id, game.data?.metadataState);
  // Os valores efetivos (editados ou da fonte) dos campos novos da edição.
  const edit = useGameEdit(id).data;
  const colorMode = useSetting(COLOR_MODE_KEY, "mine").value === "game" ? "game" : "mine";
  const launch = useLaunch();
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement | null>(null);

  const detail = game.data;
  const installed = detail?.installed ?? false;
  const busy = useLaunching(id);

  /**
   * Um lançamento por vez (a guarda fica em `useLaunch`): vale para os botões Jogar e Instalar e
   * para o Enter. A loja (abrir ou instalar) vem das lojas da entrada.
   */
  const play = useCallback((action?: ActionRef) => {
    if (detail) void launch(detail, action);
  }, [detail, launch]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.metaKey || isTyping(e.target)) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      // Diálogo aberto (mesmo se o foco tiver caído fora dele): as teclas são dele.
      if (target?.closest('[role="dialog"]') || modalOpen()) return;
      if (e.key === "Enter" && !e.ctrlKey) {
        // Enter num botão ou link aciona o próprio controle.
        if (target?.closest("button, a, summary")) return;
        e.preventDefault();
        // Segurar Enter não lança de novo.
        if (e.repeat) return;
        if (installed) play();
      } else if ((e.key === "Escape" || e.key === "Backspace") && onBack) {
        e.preventDefault();
        onBack();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play, installed, onBack]);

  // Aberta da Grade: leva o foco para a página, para o teclado seguir valendo.
  const hasBack = useRef(false);
  hasBack.current = onBack !== undefined;
  useEffect(() => {
    if (hasBack.current) rootRef.current?.focus({ preventScroll: true });
  }, [id]);

  const fade = reduce ? { duration: 0 } : { duration: DUR.quick };
  const coverThumb = lib.games.find((g) => g.id === id)?.coverThumb ?? null;

  let body;
  if (game.isPending) {
    body = <Skeleton height={200} />;
  } else if (!detail) {
    body = <p className="page-error mono">{errorText(game.error)}</p>;
  } else {
    const hasChart = last30Days(detail.sessions, Math.floor(Date.now() / 1000)).some((x) => x > 0);
    const noPalette = colorMode === "game" && !isGamePalette(detail.palette);
    body = (
      <>
        <Hero game={detail} coverThumb={coverThumb} onBack={onBack}>
          <ActionRow game={detail} noPalette={noPalette} busy={busy} onPlay={play} />
        </Hero>
        <div className="page-body">
          <PrismaBar gameId={id} />
          <OverlayToggle gameId={id} />
          <StatBlocks game={detail} />
          <div className="page-columns">
            <div className="page-col">
              {hasChart && (
                <section data-section="sessions">
                  <SectionTitle n="01">{t("section.sessions")}</SectionTitle>
                  <SessionsChart sessions={detail.sessions} />
                </section>
              )}
              <CampaignSection game={detail} onOpenSettings={lib.openSettings} />
              <About game={detail} edit={edit} />
            </div>
            <div className="page-col">
              <DataBlock game={detail} edit={edit} />
            </div>
          </div>
          <PcgwSection id={id} />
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
        data-game={id}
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
