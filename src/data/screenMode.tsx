import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LogoMotion, reducedMotion } from "../ui/LogoMotion";
import * as api from "./api";

export const START_FULLSCREEN_KEY = "ui.start_fullscreen";
/** "false" desliga o hexágono da abertura (lido em App.tsx). */
export const ANIM_OPEN_KEY = "ui.anim_open";
/** "false" desliga o hexágono ao entrar e sair da tela cheia: a troca vira corte direto. */
export const ANIM_TRANSITIONS_KEY = "ui.anim_transitions";
/** Quanto segurar o botão Guia para abrir e para fechar a tela cheia. */
export const GUIDE_ENTER_MS = 1000;
export const GUIDE_EXIT_MS = 2000;

async function transitionsOn() {
  // Sem Web Animations (jsdom dos testes) não há o que tocar.
  if (reducedMotion() || typeof Element === "undefined" || typeof Element.prototype.animate !== "function") return false;
  return (await api.getSetting(ANIM_TRANSITIONS_KEY).catch(() => null)) !== "false";
}

export interface ScreenMode {
  mode: "desktop" | "tv";
  enter(): Promise<void>;
  exit(): Promise<void>;
}

const noop = async () => {};
// Sem provider (testes de telas do desktop) o modo é sempre desktop.
const Ctx = createContext<ScreenMode>({ mode: "desktop", enter: noop, exit: noop });

export const useScreenMode = () => useContext(Ctx);

async function setFullscreen(on: boolean) {
  try {
    await getCurrentWindow().setFullscreen(on);
  } catch {
    // Fora do Tauri (vite no navegador) não há janela: o modo muda mesmo assim.
  }
}

/** Desktop ou tela cheia (TV). Abre em TV com `--fullscreen` ou com `ui.start_fullscreen = 1`. */
export function ScreenModeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ScreenMode["mode"]>("desktop");
  const [motion, setMotion] = useState<{ kind: "enter" | "exit"; swap: () => void } | null>(null);
  const busy = useRef(false);
  // Toca o hexágono e resolve no meio dele, quando a tela por baixo deve trocar.
  const play = (kind: "enter" | "exit") => new Promise<void>((swap) => setMotion({ kind, swap }));

  const change = useCallback(async (to: ScreenMode["mode"], animate: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (animate && (await transitionsOn())) await play(to === "tv" ? "enter" : "exit");
      await setFullscreen(to === "tv");
      setMode(to);
    } finally {
      busy.current = false;
    }
  }, []);
  const enter = useCallback(() => change("tv", true), [change]);
  const exit = useCallback(() => change("desktop", true), [change]);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      api.startFullscreen().catch(() => false),
      api.getSetting(START_FULLSCREEN_KEY).catch(() => null),
    ]).then(([arg, setting]) => {
      // Ao abrir já em tela cheia quem toca é a abertura, não a transição.
      if (alive && (arg || setting === "1")) void change("tv", false);
    });
    // Segunda instância aberta com `--fullscreen`.
    const off = listen("enter-fullscreen", () => void enter()).catch(() => undefined);
    return () => {
      alive = false;
      void off.then((f) => f?.());
    };
  }, [enter, change]);

  // Botão Guia segurado com o launcher em foco: 1 s no desktop abre a tela cheia, 2 s nela volta.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = listen<boolean>("pad-guide", ({ payload: held }) => {
      clearTimeout(timer);
      if (!held || !document.hasFocus()) return;
      const tv = modeRef.current === "tv";
      timer = setTimeout(() => {
        if (document.hasFocus()) void (tv ? exit() : enter());
      }, tv ? GUIDE_EXIT_MS : GUIDE_ENTER_MS);
    }).catch(() => undefined);
    return () => {
      clearTimeout(timer);
      void off.then((f) => f?.());
    };
  }, [enter, exit]);

  const value = useMemo(() => ({ mode, enter, exit }), [mode, enter, exit]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {motion && <LogoMotion kind={motion.kind} onSwap={motion.swap} onDone={() => setMotion(null)} />}
    </Ctx.Provider>
  );
}
