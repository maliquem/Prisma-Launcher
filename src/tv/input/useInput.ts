import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { sonyPads, watchSonyPads } from "../../data/sonyPads";
import { notePadActivity } from "../../data/social/api";
import { padActions, padKind, Repeater, type Action, type PadKind } from "./pad";

const PadKindContext = createContext<PadKind>("xbox");
export const usePadKind = () => useContext(PadKindContext);

const KEYS: Record<string, Action> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "confirm",
  " ": "confirm",
  Backspace: "back",
  y: "filters",
  x: "details",
  m: "menu",
  v: "view",
  q: "prev",
  e: "next",
  "1": "prevGame",
  "3": "nextGame",
};
const EXIT_HOLD_MS = 1000;
const MOVES = new Set<Action>(["up", "down", "left", "right"]);

/**
 * Lê controles (Gamepad API, um quadro por vez, só com a janela em foco) e teclado, e chama
 * `onAction`. Devolve o tipo do último controle que mandou entrada.
 */
export function useInput(onAction: (a: Action) => void, onExitHold?: () => void): PadKind {
  const [kind, setKind] = useState<PadKind>("xbox");
  const cb = useRef({ onAction, onExitHold });
  cb.current = { onAction, onExitHold };

  useEffect(() => {
    const reps = new Map<number, Repeater>();
    let raf = 0;
    // Depois de a janela voltar ao foco, o primeiro quadro só registra o que já está apertado
    // (o A que fechou o jogo não pode relançá-lo).
    let primed = true;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (!document.hasFocus()) {
        primed = false;
        return;
      }
      const now = performance.now();
      const seen = new Set<number>();
      const web = (navigator.getGamepads?.() ?? []).flatMap((p) =>
        p ? [{ index: p.index, id: p.id, buttons: p.buttons.map((b) => b.pressed), axes: p.axes }] : [],
      );
      // Os da Sony lidos pelo Rust só valem se a Gamepad API não mostra nenhum (senão, em dobro).
      const all = web.some((p) => padKind(p.id) === "ps") ? web : [...web, ...sonyPads()];
      for (const p of all) {
        seen.add(p.index);
        const k = padKind(p.id);
        let r = reps.get(p.index);
        if (!r) reps.set(p.index, (r = new Repeater()));
        const fired = r.step(padActions(k, p.buttons, p.axes), now);
        if (!primed) continue;
        if (fired.length) {
          setKind(k);
          notePadActivity();
        }
        for (const a of fired) cb.current.onAction(a);
      }
      for (const i of reps.keys()) if (!seen.has(i)) reps.delete(i);
      primed = true;
    };
    raf = requestAnimationFrame(frame);
    const stopSony = watchSonyPads();

    // Esc: curto é voltar; segurado por 1 s sai da tela cheia.
    let escTimer: ReturnType<typeof setTimeout> | null = null;
    let escFired = false;
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (e.repeat || escTimer) return;
        escFired = false;
        escTimer = setTimeout(() => {
          escFired = true;
          cb.current.onExitHold?.();
        }, EXIT_HOLD_MS);
        return;
      }
      const a = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!a || (e.repeat && !MOVES.has(a))) return;
      e.preventDefault();
      cb.current.onAction(a);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !escTimer) return;
      clearTimeout(escTimer);
      escTimer = null;
      if (!escFired) cb.current.onAction("back");
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      cancelAnimationFrame(raf);
      stopSony();
      if (escTimer) clearTimeout(escTimer);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  return kind;
}

export function InputProvider({
  onAction,
  onExitHold,
  children,
}: {
  onAction: (a: Action) => void;
  onExitHold?: () => void;
  children: ReactNode;
}) {
  const kind = useInput(onAction, onExitHold);
  return createElement(PadKindContext.Provider, { value: kind }, children);
}

/** Para testes e telas soltas: fixa o tipo de controle. */
export const PadKindProvider = PadKindContext.Provider;
