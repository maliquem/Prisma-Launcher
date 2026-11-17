import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { keys } from "../keys";
import type { SocialEvent } from "./types";
import { onVoiceEvent } from "./voice";

/** Quanto o "escrevendo" fica de pé sem sinal novo (o outro lado manda a cada 3 s). */
export const TYPING_TTL_MS = 5000;

// ---------- Quem está escrevendo, por conversa ----------

const typers = new Map<string, Map<string, ReturnType<typeof setTimeout>>>();
const snapshots = new Map<string, string[]>();
const listeners = new Set<() => void>();
const EMPTY: string[] = [];

function changed(conv: string) {
  const m = typers.get(conv);
  if (m && m.size) snapshots.set(conv, [...m.keys()]);
  else {
    typers.delete(conv);
    snapshots.delete(conv);
  }
  listeners.forEach((l) => l());
}

function dropTyper(conv: string, node: string) {
  const m = typers.get(conv);
  const t = m?.get(node);
  if (t === undefined) return;
  clearTimeout(t);
  m!.delete(node);
  changed(conv);
}

function addTyper(conv: string, node: string) {
  let m = typers.get(conv);
  if (!m) typers.set(conv, (m = new Map()));
  const old = m.get(node);
  if (old !== undefined) clearTimeout(old);
  m.set(node, setTimeout(() => dropTyper(conv, node), TYPING_TTL_MS));
  if (old === undefined) changed(conv);
}

/** Zera o estado (testes). */
export function resetTypers(): void {
  typers.forEach((m) => m.forEach(clearTimeout));
  typers.clear();
  snapshots.clear();
  listeners.forEach((l) => l());
}

/** Quem está escrevendo na conversa agora, na ordem em que começou. */
export function useTypers(conv: string): string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshots.get(conv) ?? EMPTY,
  );
}

// ---------- Não lidas e convites de grupo ----------

/** Pequeno store observável: valor imutável trocado a cada mudança. */
export function cell<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      subs.forEach((l) => l());
    },
    subscribe(l: () => void) {
      subs.add(l);
      return () => {
        subs.delete(l);
      };
    },
  };
}

// shortcut: não lidas só na memória desta janela; somem ao fechar o launcher. Guardar no banco se pedirem.
const unread = cell<Record<string, number>>({});
let self: string | null = null;
let openConv: string | null = null;
/** A conversa aberta e com foco na janela de Amigos (chega por evento). */
let remoteConv: string | null = null;

export type GroupInviteIn = { conv: string; name: string; from: string };
const groupInvites = cell<GroupInviteIn[]>([]);

/** Meu NodeId: mensagens minhas não contam como não lidas. */
export function setSelf(id: string | null): void {
  self = id;
}

/** A conversa aberta na tela agora (ou nenhuma); abrir zera as não lidas dela. */
export function setOpenConversation(conv: string | null): void {
  openConv = conv;
  clearUnread(conv);
}

/** A janela de Amigos contou qual conversa está na frente: aqui ela também não conta como não lida. */
export function setRemoteConversation(conv: string | null): void {
  remoteConv = conv;
  clearUnread(conv);
}

export const remoteConversation = (): string | null => remoteConv;

function clearUnread(conv: string | null): void {
  if (conv && unread.get()[conv]) {
    const { [conv]: _, ...rest } = unread.get();
    unread.set(rest);
  }
}

/** A conversa aberta agora (os avisos não repetem o que já está na tela). */
export const openConversation = (): string | null => openConv;

export function useUnread(): Record<string, number> {
  return useSyncExternalStore(unread.subscribe, unread.get);
}

export function useUnreadTotal(): number {
  const u = useUnread();
  return Object.values(u).reduce((a, b) => a + b, 0);
}

export function useGroupInvites(): GroupInviteIn[] {
  return useSyncExternalStore(groupInvites.subscribe, groupInvites.get);
}

/** Tira o convite de grupo da lista (respondido). */
export function dropGroupInvite(conv: string): void {
  groupInvites.set(groupInvites.get().filter((g) => g.conv !== conv));
}

/** Zera não lidas e convites (testes). */
export function resetSocialState(): void {
  unread.set({});
  groupInvites.set([]);
  self = null;
  openConv = null;
  remoteConv = null;
}

// ---------- Eventos ----------

/** Aplica um evento do social: invalida as consultas afetadas e cuida do "escrevendo". */
export function handleSocialEvent(qc: QueryClient, e: SocialEvent): void {
  const inv = (queryKey: readonly unknown[]) => void qc.invalidateQueries({ queryKey });
  const k = keys.social;

  switch (e.type) {
    case "friendsChanged":
      inv(k.friends);
      // Virar amigo cria a conversa em dupla.
      inv(k.conversations);
      break;
    case "friendRequest":
      inv(k.friends);
      break;
    case "presence":
      inv(k.presence);
      break;
    case "typing":
      addTyper(e.conv, e.nodeId);
      break;
    case "message":
      dropTyper(e.conv, e.author);
      if (e.author !== self && e.conv !== openConv && e.conv !== remoteConv) {
        const u = unread.get();
        unread.set({ ...u, [e.conv]: (u[e.conv] ?? 0) + 1 });
      }
      inv(k.messages(e.conv));
      // A lista de conversas mostra a última mensagem.
      inv(k.conversations);
      break;
    case "delivery":
      // O evento não diz a conversa: todas as abertas relêem.
      inv(k.messagesAll);
      break;
    case "inviteReady":
      inv(k.messages(e.conv));
      break;
    case "conversationsChanged":
      inv(k.conversations);
      break;
    case "groupInvite":
      groupInvites.set([
        ...groupInvites.get().filter((g) => g.conv !== e.conv),
        { conv: e.conv, name: e.name, from: e.from },
      ]);
      break;
    case "error":
      // Só os avisos usam; nada guardado muda.
      break;
    case "voiceRoster":
    case "voiceLevels":
    case "voiceError":
      onVoiceEvent(e);
      break;
  }
}
