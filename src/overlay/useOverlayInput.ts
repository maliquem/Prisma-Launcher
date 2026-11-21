import { useEffect, useRef, useState } from "react";
import { sonyPads, watchSonyPads } from "../data/sonyPads";
import { padActions, padKind, Repeater, type Action, type PadKind } from "../tv/input/pad";
import { typing } from "./nav";

export type InputMode = "mouse" | "pad";

/** Folga do analógico, a mesma do `pad_mouse` (Rust): abaixo dela o cursor não anda. */
const STICK_DEAD = 0.2;
/**
 * Por este tempo depois do controle em uso, mouse e teclado não trocam os ícones: o analógico
 * move o cursor do Windows e o A clica por ele (`pad_mouse`), e esses eventos vêm como mouse.
 */
export const PAD_ECHO_MS = 300;

/**
 * Entrada do overlay: controle (mesmo mapa da tela cheia) e as poucas teclas próprias (Esc, Q/E,
 * R). As setas, o Tab e o Enter do teclado ficam com o navegador, como em qualquer página.
 * O modo segue a última entrada: controle (botão ou analógico) → "pad"; mouse ou teclado → "mouse",
 * menos o eco do controle (`PAD_ECHO_MS`).
 */
export function useOverlayInput(active: boolean, onAction: (a: Action) => void) {
  const [mode, setMode] = useState<InputMode>("mouse");
  const [kind, setKind] = useState<PadKind>("xbox");
  const cb = useRef(onAction);
  cb.current = onAction;

  useEffect(() => {
    if (!active) return;
    const reps = new Map<number, Repeater>();
    let raf = 0;
    // O toque no Guia que abriu o overlay não pode virar ação: o primeiro quadro só registra.
    let primed = false;
    let padAt = -Infinity;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (!document.hasFocus()) {
        primed = false;
        return;
      }
      const now = performance.now();
      const web = (navigator.getGamepads?.() ?? []).flatMap((p) =>
        p ? [{ index: p.index, id: p.id, buttons: p.buttons.map((b) => b.pressed), axes: p.axes }] : [],
      );
      const all = web.some((p) => padKind(p.id) === "ps") ? web : [...web, ...sonyPads()];
      for (const p of all) {
        const k = padKind(p.id);
        let r = reps.get(p.index);
        if (!r) reps.set(p.index, (r = new Repeater()));
        // Analógicos não andam pelo overlay: o esquerdo é o cursor e o direito a rolagem (`pad_mouse`).
        const fired = r.step(padActions(k, p.buttons, []), now);
        const stick = p.axes.some((v) => Math.abs(v) > STICK_DEAD);
        if (stick || p.buttons.some(Boolean)) padAt = now;
        if (!primed || (!fired.length && !stick)) continue;
        setKind(k);
        setMode("pad");
        for (const a of fired) cb.current(a);
      }
      primed = true;
    };
    raf = requestAnimationFrame(frame);
    const stopSony = watchSonyPads();

    const KEYS: Record<string, Action> = { q: "prev", e: "next", r: "filters" };
    const toMouse = () => {
      if (performance.now() - padAt >= PAD_ECHO_MS) setMode("mouse");
    };
    const down = (e: KeyboardEvent) => {
      toMouse();
      if (e.key === "Escape") {
        e.preventDefault();
        cb.current("back");
        return;
      }
      const a = KEYS[e.key.toLowerCase()];
      if (!a || e.repeat || e.ctrlKey || e.altKey || e.metaKey || typing(e.target)) return;
      e.preventDefault();
      cb.current(a);
    };
    const mouse = (e: MouseEvent) => {
      if (e.type !== "mousemove" || e.movementX || e.movementY) toMouse();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("mousemove", mouse);
    window.addEventListener("mousedown", mouse);
    return () => {
      cancelAnimationFrame(raf);
      stopSony();
      window.removeEventListener("keydown", down);
      window.removeEventListener("mousemove", mouse);
      window.removeEventListener("mousedown", mouse);
    };
  }, [active]);

  return { mode, kind };
}
