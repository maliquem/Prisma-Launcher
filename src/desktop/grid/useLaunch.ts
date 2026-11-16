import { useCallback, useSyncExternalStore } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import type { ActionRef } from "../../data/types";
import { useToast } from "../../ui/Toast";

// Lançamentos em voo, por jogo. Compartilhado por todos os pontos de lançamento (página, faixa
// "continuar jogando", Ctrl+Enter na Grade): um segundo pedido do mesmo jogo antes da resposta
// recebe a mesma promessa e não chama o núcleo de novo.
const inFlight = new Map<number, Promise<void>>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Se há um lançamento deste jogo esperando resposta do núcleo. */
export function useLaunching(id: number | null): boolean {
  const get = () => id !== null && inFlight.has(id);
  return useSyncExternalStore(subscribe, get, get);
}

/** Só para testes: esquece os lançamentos em voo. */
export function resetLaunches(): void {
  inFlight.clear();
  notify();
}

/**
 * Abre o jogo; se falhar, mostra o erro num aviso. A promessa termina com a resposta (nunca
 * rejeita). Um lançamento por jogo de cada vez: repetir antes da resposta não abre de novo.
 */
export function useLaunch(): (id: number, action?: ActionRef) => Promise<void> {
  const toast = useToast();
  return useCallback(
    (id: number, action?: ActionRef) => {
      const running = inFlight.get(id);
      if (running) return running;
      // `launch_game` roda o script "antes" e os companheiros; a falha do script vira o toast de erro.
      const p = (action === undefined ? api.launchGame(id) : api.launchGame(id, action))
        .catch((e: unknown) => {
          toast.show(errorText(e), { tone: "error" });
        })
        .finally(() => {
          inFlight.delete(id);
          notify();
        });
      inFlight.set(id, p);
      notify();
      return p;
    },
    [toast],
  );
}
