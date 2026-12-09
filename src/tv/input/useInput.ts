import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { sonyPads, watchSonyPads, xinputPads } from "../../data/sonyPads";
import { GUIDE_HOLD_MS } from "../../data/screenMode";
import { notePadActivity } from "../../data/social/api";
import { glyphKind } from "../glyphs";
import { padActions, padKind, Repeater, type Action, type PadKind } from "./pad";

const PadKindContext = createContext<PadKind>("xbox");
export const usePadKind = () => useContext(PadKindContext);
const PressContext = createContext<(a: Action) => void>(() => {});
/** Dispara uma ação como se viesse do controle (clique numa dica da barra). */
export const usePress = () => useContext(PressContext);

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
const MOVES = new Set<Action>(["up", "down", "left", "right"]);
/**
 * Controle que o Prisma ou a Steam também mandam como teclado (setas, Enter, Esc): a mesma ação
 * pelos dois caminhos neste intervalo conta uma vez.
 * shortcut: um Esc solto depois disso volta de novo; se aparecer, comparar com o botão ainda apertado.
 */
export const DUP_MS = 250;
/**
 * Controle físico (ex.: DualSense via HID) espelhado pelo Steam Input como XInput virtual:
 * a mesma ação disparada por outro índice enquanto o primeiro ainda segura conta uma vez.
 */
const DUP_PAD_MS = 80;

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
    const fired = { pad: new Map<Action, number>(), key: new Map<Action, number>() };
    const padSrc = new Map<Action, { index: number; at: number }>();
    const heldBy = new Map<number, Set<Action>>();
    const fire = (a: Action, src: "pad" | "key", padIndex?: number) => {
      const now = performance.now();
      const other = fired[src === "pad" ? "key" : "pad"].get(a);
      if (other !== undefined && now - other < DUP_MS) return;
      if (src === "pad" && padIndex !== undefined) {
        const prev = padSrc.get(a);
        if (
          prev &&
          prev.index !== padIndex &&
          now - prev.at < DUP_PAD_MS &&
          heldBy.get(prev.index)?.has(a)
        ) {
          return;
        }
        padSrc.set(a, { index: padIndex, at: now });
      }
      fired[src].set(a, now);
      cb.current.onAction(a);
    };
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
        p
          ? [
              {
                index: p.index,
                id: p.id,
                buttons: p.buttons.map((b) => b.pressed || b.value > 0.5),
                axes: p.axes,
              },
            ]
          : [],
      );
      // Controles lidos pelo Rust (Sony HID e XInput/Steam Input) entram quando a Gamepad API
      // não mostra aquele tipo, evitando disparo em dobro.
      const extra = [
        ...(web.some((p) => padKind(p.id) === "ps") ? [] : sonyPads()),
        ...(web.some((p) => padKind(p.id) === "xbox") ? [] : xinputPads()),
      ];
      const all = [...web, ...extra];
      for (const p of all) {
        seen.add(p.index);
        const k = padKind(p.id);
        let r = reps.get(p.index);
        if (!r) reps.set(p.index, (r = new Repeater()));
        const cur = padActions(k, p.buttons, p.axes);
        heldBy.set(p.index, cur);
        const acts = r.step(cur, now);
        if (!primed) continue;
        if (acts.length) {
          setKind(k);
          notePadActivity();
        }
        for (const a of acts) fire(a, "pad", p.index);
      }
      for (const i of reps.keys()) {
        if (!seen.has(i)) {
          reps.delete(i);
          heldBy.delete(i);
        }
      }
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
        }, GUIDE_HOLD_MS);
        return;
      }
      const a = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!a || (e.repeat && !MOVES.has(a))) return;
      e.preventDefault();
      fire(a, "key");
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !escTimer) return;
      clearTimeout(escTimer);
      escTimer = null;
      if (!escFired) fire("back", "key");
    };
    // Janela perdeu o foco com Esc segurado: o keyup não chega, e o próximo Esc seria engolido.
    const blur = () => {
      if (escTimer) clearTimeout(escTimer);
      escTimer = null;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      cancelAnimationFrame(raf);
      stopSony();
      if (escTimer) clearTimeout(escTimer);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  return kind;
}

export function InputProvider({
  onAction,
  onExitHold,
  glyphs = "auto",
  children,
}: {
  onAction: (a: Action) => void;
  onExitHold?: () => void;
  /** Escolha dos ícones (`tv.glyphs`); o mapa dos botões segue sempre o controle de verdade. */
  glyphs?: string;
  children: ReactNode;
}) {
  const kind = glyphKind(glyphs, useInput(onAction, onExitHold));
  const latest = useRef(onAction);
  latest.current = onAction;
  const press = useCallback((a: Action) => latest.current(a), []);
  return createElement(
    PressContext.Provider,
    { value: press },
    createElement(PadKindContext.Provider, { value: kind }, children),
  );
}

/** Para testes e telas soltas: fixa o tipo de controle. */
export const PadKindProvider = PadKindContext.Provider;
