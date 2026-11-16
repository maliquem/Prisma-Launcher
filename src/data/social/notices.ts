import { useSyncExternalStore } from "react";
import { cell } from "./events";
import type { Notice, NoticeTarget } from "./types";

const list = cell<Notice[]>([]);
const open = cell<{ target: NoticeTarget | null; seq: number } | null>(null);
let seq = 0;

export const pushNotice = (n: Notice) => list.set([...list.get(), n]);
export const dismissNotice = (id: string) => list.set(list.get().filter((n) => n.id !== id));
export const useNotices = () => useSyncExternalStore(list.subscribe, list.get);

/** Pedido para abrir o destino de um aviso (a tela de Amigos consome). */
export const requestOpen = (target: NoticeTarget | null) => open.set({ target, seq: ++seq });
export const useOpenRequest = () => useSyncExternalStore(open.subscribe, open.get);
export const clearOpenRequest = () => open.set(null);

/** Limpa tudo (testes). */
export function resetNotices(): void {
  list.set([]);
  open.set(null);
}
