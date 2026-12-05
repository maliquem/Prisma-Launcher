import { forwardRef, type ReactNode } from "react";
import {
  AnimatePresence,
  motion,
  useIsPresent,
  useReducedMotion,
  useReducedMotionConfig,
  type Variants,
} from "motion/react";
import { DUR, EASE_SMOOTH, ZOOM_SWAP } from "./motion";

export type ViewSwapKind = "fade" | "zoom-in" | "zoom-out";

interface SwapConfig {
  kind: ViewSwapKind;
  origin: string;
  reduced: boolean;
}

const isReducedMotion = (hookVal: boolean | null, configVal: boolean | null) =>
  Boolean(
    configVal ||
      hookVal ||
      (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
  );

const SWAP_VARIANTS: Variants = {
  enter: ({ kind, origin, reduced }: SwapConfig) => {
    if (reduced || kind === "fade") return { opacity: 0 };
    const scale = kind === "zoom-in" ? ZOOM_SWAP.pageScale : ZOOM_SWAP.gridScale;
    return { opacity: 0, scale, transformOrigin: origin };
  },
  center: ({ kind, origin, reduced }: SwapConfig) => {
    const base = {
      opacity: 1,
      scale: 1,
      y: 0,
      // Limpa transform em repouso para não prender descendentes com position: fixed (ex.: CaptureViewer).
      transitionEnd: { transform: "none" },
    };
    if (reduced) return { ...base, transition: { duration: 0 } };
    if (kind === "fade") {
      return { ...base, transition: { duration: DUR.enter, ease: EASE_SMOOTH } };
    }
    return {
      ...base,
      transformOrigin: origin,
      transition: {
        duration: kind === "zoom-in" ? ZOOM_SWAP.enterPage : ZOOM_SWAP.enterGrid,
        delay: ZOOM_SWAP.enterDelay,
        ease: EASE_SMOOTH,
      },
    };
  },
  exit: ({ kind, origin, reduced }: SwapConfig) => {
    if (reduced) return { opacity: 0, transition: { duration: 0 } };
    if (kind === "fade") {
      return {
        opacity: 0,
        y: -4,
        transition: { duration: DUR.exit, ease: EASE_SMOOTH },
      };
    }
    return {
      opacity: 0,
      scale: kind === "zoom-in" ? ZOOM_SWAP.gridScale : ZOOM_SWAP.pageScale,
      transformOrigin: origin,
      transition: {
        duration: kind === "zoom-in" ? ZOOM_SWAP.exitGrid : ZOOM_SWAP.exitPage,
        ease: EASE_SMOOTH,
      },
    };
  },
};

const SwapPane = forwardRef<HTMLDivElement, { swap: SwapConfig; children: ReactNode }>(
  function SwapPane({ swap, children }, ref) {
    const isPresent = useIsPresent();
    return (
      <motion.div
        ref={ref}
        custom={swap}
        className="view-swap"
        variants={SWAP_VARIANTS}
        initial="enter"
        animate="center"
        exit="exit"
        style={{ pointerEvents: isPresent ? undefined : "none" }}
      >
        {children}
      </motion.div>
    );
  },
);

/**
 * Troca de tela (aba, Grade ↔ página, Configurações): usa fade curto nas abas comuns e Focus Zoom
 * com origem preservada na abertura/fechamento da página do jogo.
 */
export default function ViewSwap({
  view,
  kind = "fade",
  origin = "50% 50%",
  children,
}: {
  view: string;
  kind?: ViewSwapKind;
  origin?: string;
  children: ReactNode;
}) {
  const reduced = isReducedMotion(useReducedMotion(), useReducedMotionConfig());
  const swap: SwapConfig = { kind, origin, reduced };
  return (
    <AnimatePresence mode="popLayout" initial={false} custom={swap}>
      <SwapPane key={view} swap={swap}>
        {children}
      </SwapPane>
    </AnimatePresence>
  );
}
