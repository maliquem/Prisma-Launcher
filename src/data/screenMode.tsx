import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { modalOpen } from "../ui/focusTrap";
import { LogoMotion, reducedMotion } from "../ui/LogoMotion";
import * as api from "./api";
import { socialShowMain } from "./social/api";

export const START_FULLSCREEN_KEY = "ui.start_fullscreen";
/** "true": ligar um controle com o launcher na janela passa para a tela cheia. */
export const OPEN_ON_CONTROLLER_KEY = "tv.openOnController";
/** "true" depois da tela de boas-vindas. */
export const WELCOME_DONE_KEY = "welcome.done";
/** "false" desliga a Gema da abertura (lido em App.tsx). */
export const ANIM_OPEN_KEY = "ui.anim_open";
/** "false" desliga a Gema ao entrar e sair da tela cheia: a troca vira corte direto. */
export const ANIM_TRANSITIONS_KEY = "ui.anim_transitions";
/** Quanto segurar o Guia para abrir e para fechar a tela cheia, e o Esc para fechar (o mesmo tempo em tudo). */
export const GUIDE_HOLD_MS = 1000;
/** Depois de sair da tela cheia, conexões são ignoradas: o Prisma devolve o perfil, e o controle virtual pode reaparecer. */
export const PAD_REARM_MS = 5000;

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
    await api.trayRefresh();
  } catch {
    // Fora do Tauri (vite no navegador) não há janela: o modo muda mesmo assim.
  }
}

/** Desktop ou tela cheia (TV). Abre em TV com `--fullscreen` ou com `ui.start_fullscreen = 1`. */
export function ScreenModeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ScreenMode["mode"]>("desktop");
  const [motion, setMotion] = useState<{ kind: "enter" | "exit"; swap: () => void } | null>(null);
  const busy = useRef(false);
  const modeRef = useRef(mode);
  const leftTvAt = useRef(-Infinity);
  // Toca a Gema e resolve no meio da animação, quando a tela por baixo deve trocar.
  const play = (kind: "enter" | "exit") => new Promise<void>((swap) => setMotion({ kind, swap }));

  const change = useCallback(async (to: ScreenMode["mode"], animate: boolean) => {
    // Já estar no modo pedido não repete a transição (Guia segurado ao ligar o controle).
    if (busy.current || modeRef.current === to) return;
    busy.current = true;
    try {
      if (animate && (await transitionsOn())) await play(to === "tv" ? "enter" : "exit");
      await setFullscreen(to === "tv");
      modeRef.current = to;
      if (to === "desktop") leftTvAt.current = Date.now();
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
    // Segunda instância aberta com `--fullscreen` ou comando da bandeja para entrar/sair da tela cheia.
    const offEnter = listen("enter-fullscreen", () => void enter()).catch(() => undefined);
    const offExit = listen("exit-fullscreen", () => void exit()).catch(() => undefined);
    return () => {
      alive = false;
      void offEnter.then((f) => f?.());
      void offExit.then((f) => f?.());
    };
  }, [enter, exit, change]);

  // Botão Guia segurado com o launcher em foco: 1 s abre a tela cheia e 1 s nela volta ao desktop.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = listen<boolean>("pad-guide", ({ payload: held }) => {
      clearTimeout(timer);
      if (!held || !document.hasFocus()) return;
      const tv = modeRef.current === "tv";
      timer = setTimeout(() => {
        if (document.hasFocus()) void (tv ? exit() : enter());
      }, GUIDE_HOLD_MS);
    }).catch(() => undefined);
    return () => {
      clearTimeout(timer);
      void off.then((f) => f?.());
    };
  }, [enter, exit]);

  // Um controle ligou (o Rust só avisa com o launcher na janela, sem jogo nem tela cheia alheia). Não passa por
  // cima das boas-vindas nem de um diálogo aberto, que perderia o que está sendo editado.
  useEffect(() => {
    const off = listen("pad-connected", async () => {
      if (Date.now() - leftTvAt.current < PAD_REARM_MS) return;
      const read = (key: string) => api.getSetting(key).catch(() => null);
      const [on, welcomed] = await Promise.all([read(OPEN_ON_CONTROLLER_KEY), read(WELCOME_DONE_KEY)]);
      if (on !== "true" || welcomed !== "true" || modeRef.current === "tv" || modalOpen()) return;
      await socialShowMain().catch(() => {});
      await enter();
    }).catch(() => undefined);
    return () => void off.then((f) => f?.());
  }, [enter]);

  const value = useMemo(() => ({ mode, enter, exit }), [mode, enter, exit]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {motion && <LogoMotion kind={motion.kind} onSwap={motion.swap} onDone={() => setMotion(null)} />}
    </Ctx.Provider>
  );
}
