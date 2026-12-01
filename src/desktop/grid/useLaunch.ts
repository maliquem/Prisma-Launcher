import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { listenSavesBackupFailed } from "../../data/events";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { SaveError, type SaveFailCode } from "../../data/saves";
import { toSaveError } from "../../data/savesBridge";
import type { ActionRef, LaunchOutcome, LaunchSaveNotices, SaveConflict, SaveKeepChoice } from "../../data/types";
import { useToast } from "../../ui/Toast";
import { socialShowMain } from "../../data/social/api";
import { saveErrorText, stateFromText, type Translate } from "../saves/parts";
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

const SAVE_CODES: ReadonlySet<string> = new Set([
  "no_login", "drive", "not_found", "steam_open", "invalid", "failed", "not_supported", "busy", "disabled",
]);

function backupFailToError(code: string, reason: string): unknown {
  return SAVE_CODES.has(code) ? new SaveError(code as SaveFailCode, reason) : { code, params: { reason } };
}

/** Mostra avisos pós-sync de um lançamento e invalida o resumo se houve sync. */
export function showLaunchNotices(
  n: Pick<LaunchSaveNotices, "downloadedFrom" | "emuState" | "warnings" | "syncRan">,
  t: Translate,
  toast: ReturnType<typeof useToast>,
  qc: QueryClient,
): void {
  if (n.downloadedFrom) toast.show(t("saves.sync.downloaded", { pc: n.downloadedFrom }));
  for (const w of n.warnings) toast.show(saveErrorText(backupFailToError(w.code, w.reason), t), { tone: "error" });
  const emuWarn = n.emuState ? stateFromText(n.emuState, t) : null;
  if (emuWarn) toast.show(emuWarn, { duration: 10000 });
  if (n.syncRan) void qc.invalidateQueries({ queryKey: keys.savesAll });
}

/** Resolve um conflito "Qual save manter?" pendente (de UI ou atalho a frio). */
export async function resolveLaunchConflict(
  c: SaveConflict,
  choose: ReturnType<typeof useStoreChoice>,
  t: Translate,
  toast: ReturnType<typeof useToast>,
  qc: QueryClient,
  call: (keep: SaveKeepChoice) => Promise<LaunchOutcome | void>,
): Promise<void> {
  await socialShowMain().catch(() => {});
  const pick = await choose({ name: c.displayName, mode: "save", localChangedAt: c.localChangedAt, slot: c.slot });
  if (!pick) return;
  const keep: SaveKeepChoice =
    pick === "local" ? { kind: "local", game: c.gameName } : { kind: "remote", game: c.gameName, slot: c.slot.name };
  const next = await call(keep);
  if (next?.status === "launched") showLaunchNotices(next, t, toast, qc);
}

/**
 * Ouve falhas do backup automático ao fechar (`savesBackupFailed`, emitido pelo núcleo) e mostra o aviso.
 * Fica montado na janela e na TV.
 */
export function useBackupOnClose(): void {
  const toast = useToast();
  const t = useT();
  const now = useRef({ toast, t });
  now.current = { toast, t };
  useEffect(
    () =>
      listenSavesBackupFailed(({ code, reason }) => {
        now.current.toast.show(saveErrorText(backupFailToError(code, reason), now.current.t), { tone: "error" });
      }),
    [],
  );
}

/**
 * Abre a entrada na loja certa (perguntando qual, se for o caso) ou instala; se falhar, mostra o
 * erro num aviso. A promessa termina com a resposta (nunca rejeita). Um lançamento por entrada de
 * cada vez: repetir antes da resposta não abre de novo. Com `action`, roda a ação da própria entrada.
 * Jogo de vários discos: pergunta em qual começar (Esc desiste).
 * Sync de saves antes de abrir, conflito e backup ao fechar rodam no núcleo (`launch_game_with_saves` / `Tracker`).
 */
export function useLaunch(): (game: Entry, action?: ActionRef) => Promise<void> {
  const toast = useToast();
  const t = useT();
  const choose = useStoreChoice();
  const qc = useQueryClient();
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
      if (inFlight.has(game.id)) return inFlight.get(game.id);
      const callLaunch = (saveKeep?: SaveKeepChoice) =>
        saveKeep !== undefined
          ? api.launchGame(id, action ?? null, disc, saveKeep)
          : disc !== null
            ? api.launchGame(id, action ?? null, disc)
            : action === undefined
              ? api.launchGame(id)
              : api.launchGame(id, action);
      // `launch_game` sincroniza saves, roda o script "antes" e os companheiros e agenda o backup ao fechar.
      const p = (async () => {
        if (kind === "install") {
          await api.installGame(id);
          toast.show(t("page.installing", { store: t(`source.${source}`) }));
          return;
        }
        const res = await callLaunch();
        if (res?.status === "conflict") {
          await resolveLaunchConflict(res, choose, t, toast, qc, (k) => callLaunch(k));
        } else if (res?.status === "launched") {
          showLaunchNotices(res, t, toast, qc);
        }
      })()
        .catch((e: unknown) => {
          toast.show(saveErrorText(toSaveError(e), t), { tone: "error" });
        })
        .finally(() => {
          inFlight.delete(game.id);
          notify();
        });
      inFlight.set(game.id, p);
      notify();
      return p;
    },
    [toast, t, choose, qc],
  );
}
