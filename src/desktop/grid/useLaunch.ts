import { useCallback, useSyncExternalStore } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import type { ActionRef } from "../../data/types";
import { useToast } from "../../ui/Toast";
import { launchStateWarning } from "../saves/EmuSaves";
import { discsOf, storePlan, storesOf, useStoreChoice, type Entry } from "./storeChoice";

// Lançamentos em voo, por entrada (o id da linha principal, mesmo abrindo outra loja). Compartilhado por todos os pontos de lançamento (página, faixa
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
 * Abre a entrada na loja certa (perguntando qual, se for o caso) ou instala; se falhar, mostra o
 * erro num aviso. A promessa termina com a resposta (nunca rejeita). Um lançamento por entrada de
 * cada vez: repetir antes da resposta não abre de novo. Com `action`, roda a ação da própria entrada.
 * Jogo de vários discos: pergunta em qual começar (Esc desiste).
 */
export function useLaunch(): (game: Entry, action?: ActionRef) => Promise<void> {
  const toast = useToast();
  const t = useT();
  const choose = useStoreChoice();
  return useCallback(
    async (game: Entry, action?: ActionRef) => {
      const running = inFlight.get(game.id);
      if (running) return running;
      let plan = action === undefined ? storePlan(game) : ({ kind: "launch", id: game.id } as const);
      if (plan.kind === "ask") {
        const s = await choose({ name: game.name, mode: plan.mode, options: plan.options });
        if (!s || inFlight.has(game.id)) return;
        plan = { kind: plan.mode, id: s.id };
      }
      const { kind, id } = plan;
      // Os discos são os da própria entrada: outra loja escolhida não é este jogo de emulador. A ação (ou a
      // padrão, que é a última usada) pode ser um arquivo ou link: o núcleo diz se ela abre os discos. Se a
      // consulta falhar, não pergunta: o `launch_game` mostra o erro.
      const discs = kind === "launch" && id === game.id ? discsOf(game) : [];
      let disc: number | null = null;
      if (discs.length && (await api.launchUsesDiscs(id, action ?? null).catch(() => false))) {
        disc = await choose({ name: game.name, mode: "disc", discs });
        if (disc === null || inFlight.has(game.id)) return;
      }
      const source = storesOf(game).find((s) => s.id === id)?.source ?? game.source;
      // Não segura a abertura: o aviso chega junto com o emulador.
      if (kind === "launch" && id === game.id)
        void launchStateWarning(game.launch, t).then((m) => m && toast.show(m, { duration: 10000 }));
      // shortcut: o backup de saves ainda não entra aqui (não há ponte). Quando a ponte existir: no modo Só o Launcher,
      // sincronizar antes de abrir ("Qual save manter?" no conflito) e pedir o backup ao fechar o jogo.
      // `launch_game` roda o script "antes" e os companheiros; a falha do script vira o toast de erro.
      const p = (
        kind === "install"
          ? api.installGame(id).then(() => {
              toast.show(t("page.installing", { store: t(`source.${source}`) }));
            })
          : disc !== null
            ? api.launchGame(id, action ?? null, disc)
            : action === undefined
              ? api.launchGame(id)
              : api.launchGame(id, action)
      )
        .catch((e: unknown) => {
          toast.show(errorText(e), { tone: "error" });
        })
        .finally(() => {
          inFlight.delete(game.id);
          notify();
        });
      inFlight.set(game.id, p);
      notify();
      return p;
    },
    [toast, t, choose],
  );
}
