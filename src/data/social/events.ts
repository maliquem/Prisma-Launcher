import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { keys } from "../keys";
import { on, send } from "./noticeBus";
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
const netOnline = cell(true);
let netSeeded = false;

/** Seed inicial vindo de `socialStatus`; eventos `netStatus` posteriores sobrescrevem. */
export function seedNetOnline(v: boolean): void {
  if (!netSeeded) {
    netSeeded = true;
    netOnline.set(v);
  }
}

export function setNetOnline(v: boolean): void {
  netSeeded = true;
  netOnline.set(v);
}

export function resetNetOnline(): void {
  netSeeded = false;
  netOnline.set(true);
}

export function useNetOnline(): boolean {
  return useSyncExternalStore(netOnline.subscribe, netOnline.get, netOnline.get);
}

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
  // Na janela de Amigos a lista é cópia: a principal tira lá e manda de volta.
  if (mirror) send("social-invite-drop", conv);
}

// ---------- Entre janelas ----------
// A principal é a dona das não lidas e dos convites de grupo (ouve o social desde que o app abre);
// a janela de Amigos só espelha o que ela manda.
let mirror = false;
type Shared = { unread: Record<string, number>; invites: GroupInviteIn[] };

/** O que esta janela tem agora (testes). */
export const sharedSnapshot = (): Shared => ({ unread: unread.get(), invites: groupInvites.get() });

/** Na principal: manda não lidas e convites a cada mudança e a quem pedir; relê as configurações quando mudam. */
export function shareSocialState(qc: QueryClient): () => void {
  const push = () => send("social-shared", { unread: unread.get(), invites: groupInvites.get() } satisfies Shared);
  const stops = [
    unread.subscribe(push),
    groupInvites.subscribe(push),
    on("social-shared-ask", push),
    on<string>("social-invite-drop", dropGroupInvite),
    on("social-settings-changed", () => void qc.invalidateQueries({ queryKey: keys.social.all })),
    on("social-status-changed", () => void qc.invalidateQueries({ queryKey: keys.social.status })),
  ];
  return () => stops.forEach((s) => s());
}

/** Na janela de Amigos: espelha a principal e pede o estado atual ao abrir. */
export function mirrorSocialState(qc: QueryClient): () => void {
  mirror = true;
  const stops = [
    on<Shared>("social-shared", (s) => {
      unread.set(s.unread);
      groupInvites.set(s.invites);
    }, () => send("social-shared-ask")),
    on("social-settings-changed", () => void qc.invalidateQueries({ queryKey: keys.social.all })),
    on("social-status-changed", () => void qc.invalidateQueries({ queryKey: keys.social.status })),
  ];
  return () => {
    mirror = false;
    stops.forEach((s) => s());
  };
}

/** Zera não lidas e convites (testes). */
export function resetSocialState(): void {
  unread.set({});
  groupInvites.set([]);
  netOnline.set(true);
  netSeeded = false;
  self = null;
  openConv = null;
  remoteConv = null;
  mirror = false;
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
      if (!mirror && e.author !== self && e.conv !== openConv && e.conv !== remoteConv) {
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
    case "inviteCanceled":
      inv(k.messages(e.conv));
      inv(k.conversations);
      break;
    case "netStatus":
      setNetOnline(e.online);
      inv(k.status);
      break;
    case "conversationsChanged":
      inv(k.conversations);
      break;
    case "groupInvite":
      if (mirror) break;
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
