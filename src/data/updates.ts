import { useSyncExternalStore } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export const AUTO_CHECK_KEY = "updates.auto_check";
export const LAST_CHECK_KEY = "updates.last_check";
const DAY = 24 * 60 * 60;

export type UpdateEvent = "Started" | "Progress" | "Finished";

/** Versão instalada do app via Tauri; `null` fora do runtime (ex.: testes ou preview). */
export async function currentVersion(): Promise<string | null> {
  try {
    return await getVersion();
  } catch {
    return null;
  }
}

/** Na abertura: só com a busca automática ligada (ausente = sim) e uma vez a cada 24 h. */
export function shouldCheck(nowSecs: number, autoCheck: string | null, lastCheck: string | null): boolean {
  if (autoCheck === "false") return false;
  const last = Number(lastCheck);
  return !lastCheck || !Number.isFinite(last) || nowSecs - last >= DAY;
}

export const checkNow = (): Promise<Update | null> => check();

/** Baixa, instala e reabre. `onProgress(recebido, total, evento)`; `onReady` roda antes de reabrir. */
export async function install(
  update: Update,
  onProgress: (got: number, total: number, event?: UpdateEvent) => void,
  onReady?: () => void,
) {
  let got = 0;
  let total = 0;
  await update.downloadAndInstall((e) => {
    if (e.event === "Started") total = e.data.contentLength ?? 0;
    else if (e.event === "Progress") got += e.data.chunkLength;
    onProgress(got, total, e.event);
  });
  onReady?.();
  try {
    await relaunch();
  } catch {
    // A atualização já foi aplicada; falha ao reabrir não invalida a instalação.
  }
}

// Versão nova achada, esperando o diálogo (que só abre com a janela visível).
let pending: Update | null = null;
const listeners = new Set<() => void>();

export function setPendingUpdate(u: Update | null): void {
  pending = u;
  listeners.forEach((l) => l());
}

export function usePendingUpdate(): Update | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
}
