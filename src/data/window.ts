import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as api from "./api";
import { keys } from "./keys";

/** O que o X da janela faz fora de uma sessão de jogo. */
export const ON_CLOSE_KEY = "window.on_close";
export type OnClose = "ask" | "tray" | "quit";
export const ON_CLOSE_VALUES: readonly OnClose[] = ["ask", "tray", "quit"];

export function parseOnClose(v: unknown): OnClose {
  return v === "tray" || v === "quit" ? v : "ask";
}

/** Evento da casca quando o X pede o diálogo (`window.on_close = ask`, sem jogo em sessão). */
const CLOSE_REQUESTED = "close-requested";

/**
 * Chama `onRequest` cada vez que a casca pede o diálogo de fechar. Fora do Tauri (testes, vite no
 * navegador) não há evento e nada acontece.
 */
export function useCloseRequested(onRequest: () => void): void {
  const ref = useRef(onRequest);
  useEffect(() => {
    ref.current = onRequest;
  }, [onRequest]);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    listen(CLOSE_REQUESTED, () => ref.current())
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stop = unlisten;
      })
      .catch(() => {
        // Sem Tauri não há eventos.
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
}

/** Resposta do diálogo de fechar. Com `remember`, a casca grava `window.on_close`. */
export function useCloseChoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { choice: "quit" | "tray"; remember: boolean }) =>
      v.choice === "quit" ? api.quitLauncher(v.remember) : api.hideToTray(v.remember),
    onSuccess: (_d, v) => {
      if (v.remember) void qc.invalidateQueries({ queryKey: keys.setting(ON_CLOSE_KEY) });
    },
  });
}

/** Rótulo desta janela no Tauri; fora do Tauri (vite no navegador), `main`. */
export function windowLabel(): string {
  try {
    return getCurrentWindow().label;
  } catch {
    return "main";
  }
}
