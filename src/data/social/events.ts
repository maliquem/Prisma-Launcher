import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { keys } from "../keys";
import type { SocialEvent } from "./types";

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
    case "error":
      // Só os avisos usam; nada guardado muda.
      break;
  }
}
