import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import * as api from "./api";

export const START_FULLSCREEN_KEY = "ui.start_fullscreen";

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
  const enter = useCallback(async () => {
    await setFullscreen(true);
    setMode("tv");
  }, []);
  const exit = useCallback(async () => {
    await setFullscreen(false);
    setMode("desktop");
  }, []);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      api.startFullscreen().catch(() => false),
      api.getSetting(START_FULLSCREEN_KEY).catch(() => null),
    ]).then(([arg, setting]) => {
      if (alive && (arg || setting === "1")) void enter();
    });
    // Segunda instância aberta com `--fullscreen`.
    const off = listen("enter-fullscreen", () => void enter()).catch(() => undefined);
    return () => {
      alive = false;
      void off.then((f) => f?.());
    };
  }, [enter]);

  const value = useMemo(() => ({ mode, enter, exit }), [mode, enter, exit]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
