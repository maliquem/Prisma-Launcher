import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { listenSessionEnded } from "../../data/events";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import {
  backupEmuSave,
  backupSave,
  launchSave,
  restoreSave,
  saveOf,
  savesQuery,
  syncEmuSave,
  syncSave,
  useSaves,
  type SavesOverview,
} from "../../data/saves";
import type { ActionRef } from "../../data/types";
import { useToast } from "../../ui/Toast";
import { socialShowMain } from "../../data/social/api";
import { launchEmuSave, launchStateWarning } from "../saves/EmuSaves";
import { saveErrorText } from "../saves/parts";
import { discsOf, storePlan, storesOf, useStoreChoice, type Entry, type SaveKeep } from "./storeChoice";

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

// Jogos abertos pelo Launcher com backup: o id da loja aberta (o da sessão) → o jogo e o emulador a guardar ao fechar.
// shortcut: fica só na memória; fechar o Launcher com o jogo aberto cai no caminho de "aberto fora" (pede o resumo
// ao Prisma se não estiver em cache), e jogo com rastreio "Nenhum" nunca manda `sessionEnded`. Guardar no núcleo se incomodar.
type OnClose = { game?: string; emu?: string };
const backupOnClose = new Map<number, OnClose>();

/** Só para testes: esquece os lançamentos em voo. */
export function resetLaunches(): void {
  inFlight.clear();
  backupOnClose.clear();
  notify();
}

/**
 * Um jogo com backup fechou (`sessionEnded`): pede o backup dele e o do emulador. Vale também para o jogo aberto fora
 * do Launcher (sem o sync de antes). Fica montado na janela e na TV.
 */
export function useBackupOnClose(): void {
  const toast = useToast();
  const t = useT();
  const qc = useQueryClient();
  const now = useRef({ toast, t });
  now.current = { toast, t };
  useEffect(() => {
    /** Aberto fora do Launcher: o que tem backup, pelo resumo (em cache, ou pedido agora). */
    async function openedOutside(id: number): Promise<OnClose | null> {
      const o = qc.getQueryData<SavesOverview>(keys.saves) ?? (await qc.fetchQuery(savesQuery).catch(() => undefined));
      if (o?.bridge !== "ready") return null;
      const g = o.games.find((x) => x.gameId === id && x.state !== "nopath");
      if (g) return { game: g.name };
      if (!o.emulators.some((e) => e.saves)) return null;
      const e = await launchEmuSave((await api.getGame(id)).launch, o);
      return e ? { emu: e.id } : null;
    }
    return listenSessionEnded((id) => {
      const known = backupOnClose.get(id);
      backupOnClose.delete(id);
      void (async () => {
        const c = known ?? (await openedOutside(id).catch(() => null));
        if (!c) return;
        try {
          await Promise.all([c.game && backupSave(c.game), c.emu && backupEmuSave(c.emu)]);
        } catch (err) {
          now.current.toast.show(saveErrorText(err, now.current.t), { tone: "error" });
        } finally {
          void qc.invalidateQueries({ queryKey: keys.savesAll });
        }
      })();
    });
  }, [qc]);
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
  const qc = useQueryClient();
  // Lido já ao montar: com o retrato em cache, o Jogar de um jogo sem backup abre sem esperar.
  useSaves();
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
      const o = kind === "launch" ? (qc.getQueryData<SavesOverview>(keys.saves) ?? (await qc.fetchQuery(savesQuery).catch(() => undefined))) : undefined;
      // Só espera no jogo de emulador: com o resumo em cache, o Jogar dos outros abre sem esperar.
      const emu = kind === "launch" && id === game.id && game.launch?.kind === "emulator" ? await launchEmuSave(game.launch, o) : null;
      if (inFlight.has(game.id)) return inFlight.get(game.id);
      // O sync de antes fica fora do modo junto com a Steam; o backup ao fechar vale para todo jogo com pasta.
      const save = launchSave(o, game);
      const kept = o?.bridge === "ready" ? saveOf(o, game) : undefined;
      const onClose: OnClose = { game: kept && kept.state !== "nopath" ? kept.name : undefined, emu: emu?.id };
      const start = () =>
        kind === "install"
          ? api.installGame(id).then(() => {
              toast.show(t("page.installing", { store: t(`source.${source}`) }));
            })
          : disc !== null
            ? api.launchGame(id, action ?? null, disc)
            : action === undefined
              ? api.launchGame(id)
              : api.launchGame(id, action);
      // `launch_game` roda o script "antes" e os companheiros; a falha do script vira o toast de erro.
      const p = (async () => {
        if (save && o?.config.syncBeforeLaunch && !(await syncFirst(save.name))) return;
        // A falha do sync do emulador não trava: avisa e abre com os arquivos daqui.
        if (emu && o?.config.syncBeforeLaunch)
          await syncEmuSave(emu.id).catch((e: unknown) => void toast.show(saveErrorText(e, t), { tone: "error" }));
        // Não segura a abertura: o aviso chega junto com o emulador (depois do sync, que pode trazer o state novo).
        if (kind === "launch" && id === game.id)
          void launchStateWarning(game.launch, t).then((m) => m && toast.show(m, { duration: 10000 }));
        await start();
        if (onClose.game || onClose.emu) backupOnClose.set(id, onClose);
      })()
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

      /**
       * `SaveSync` antes de abrir: `false` = a pessoa desistiu em "Qual save manter?". A falha não trava: avisa e abre,
       * menos a do restore do outro PC (abriria com o save que ela não quis).
       */
      async function syncFirst(name: string): Promise<boolean> {
        let keep: SaveKeep | null = null;
        try {
          const r = await syncSave(name);
          if (r.kind === "downloaded") toast.show(t("saves.sync.downloaded", { pc: r.slot.pc }));
          if (r.kind !== "ask") return true;
          // Aberto pela bandeja ou pelo atalho, a janela pode estar escondida.
          await socialShowMain().catch(() => {});
          keep = await choose({ name: game.name, mode: "save", localChangedAt: r.localChangedAt, slot: r.slot });
          if (!keep) return false;
          await (keep === "local" ? backupSave(name) : restoreSave(name, r.slot.name));
        } catch (e) {
          toast.show(saveErrorText(e, t), { tone: "error" });
          return keep !== "remote";
        } finally {
          void qc.invalidateQueries({ queryKey: keys.savesAll });
        }
        return true;
      }
    },
    [toast, t, choose, qc],
  );
}
