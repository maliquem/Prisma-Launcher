import { emit, listen } from "@tauri-apps/api/event";
import type { Notice, NoticeActionPayload, NoticeTarget } from "./types";

export function on<T>(name: string, cb: (v: T) => void, ready?: () => void): () => void {
  let stop: (() => void) | undefined;
  let cancelled = false;
  listen<T>(name, (ev) => cb(ev.payload))
    .then((u) => {
      if (cancelled) return u();
      stop = u;
      ready?.();
    })
    .catch(() => {
      // Fora do Tauri não há eventos.
    });
  return () => {
    cancelled = true;
    stop?.();
  };
}

/** Na janela de avisos: cada aviso que o Rust manda. */
export const onNotice = (cb: (n: Notice) => void) => on<Notice>("notice", cb);
/** Na `main`: o clique num aviso da janela própria. */
export const onNoticeOpen = (cb: (t: NoticeTarget | null) => void) => on<NoticeTarget | null>("notice-open", cb);
/** Na `main`: clique num botão de ação inline da janela própria (`avisos`). */
export const onNoticeAction = (cb: (a: NoticeActionPayload) => void) => on<NoticeActionPayload>("notice-action", cb);

/** Na janela de Amigos: qual conversa está na frente (null = nenhuma ou janela sem foco). */
export const shareOpenConversation = (conv: string | null) => void emit("social-open-conv", conv).catch(() => {});
/** Na `main`: a conversa na frente da janela de Amigos. */
export const onSharedConversation = (cb: (conv: string | null) => void) => on<string | null>("social-open-conv", cb);
/** Manda um evento a todas as janelas (fora do Tauri não faz nada). */
export const send = (name: string, payload?: unknown) => void emit(name, payload).catch(() => {});

/** Na janela de Amigos: abrir nesta conversa (botão, aviso). */
export const onFriendsOpen = (cb: (conv: string) => void) => on<string>("friends-open", cb);
