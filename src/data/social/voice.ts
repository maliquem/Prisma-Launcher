import { useSyncExternalStore } from "react";
import { socialVoiceDeafen, socialVoiceJoin, socialVoiceLeave, socialVoiceMute } from "./api";
import { cell } from "./events";
import type { SocialEvent, VoiceMember } from "./types";

/** Máximo de pessoas numa chamada (igual ao crate). */
export const MAX_CALL = 8;

export type VoiceCall = { conv: string; members: VoiceMember[]; since: number };

const call = cell<VoiceCall | null>(null);
const deaf = cell(false);
const error = cell<string | null>(null);

// Níveis fora do React: chegam 10 vezes por segundo e só mexem no estilo (useVoiceLevels).
const levels = new Map<string, number>();
const levelSubs = new Set<() => void>();

export function onVoiceEvent(e: SocialEvent): void {
  if (e.type === "voiceRoster") {
    if (!e.members.length) {
      call.set(null);
      deaf.set(false);
      levels.clear();
      levelSubs.forEach((l) => l());
      return;
    }
    const old = call.get();
    call.set({ conv: e.conv, members: e.members, since: old?.conv === e.conv ? old.since : Date.now() });
    if (old?.conv !== e.conv) error.set(null);
  } else if (e.type === "voiceLevels") {
    for (const l of e.levels) levels.set(l.nodeId, l.level);
    levelSubs.forEach((l) => l());
  } else if (e.type === "voiceError") {
    error.set(e.code);
  }
}

export const useVoiceCall = () => useSyncExternalStore(call.subscribe, call.get);
export const useVoiceDeaf = () => useSyncExternalStore(deaf.subscribe, deaf.get);
export const useVoiceError = () => useSyncExternalStore(error.subscribe, error.get);

/** Estou mudo agora (eu sou o primeiro do roster). */
export const voiceMuted = (): boolean => call.get()?.members[0]?.muted ?? false;
export const voiceConv = (): string | null => call.get()?.conv ?? null;

export const levelOf = (id: string): number => levels.get(id) ?? 0;
export function subscribeLevels(l: () => void): () => void {
  levelSubs.add(l);
  return () => {
    levelSubs.delete(l);
  };
}

export const joinVoice = (conv: string) => {
  error.set(null);
  return socialVoiceJoin(conv);
};
export const leaveVoice = () => socialVoiceLeave();
export const setVoiceMuted = (m: boolean) => socialVoiceMute(m);
export function setVoiceDeaf(d: boolean) {
  deaf.set(d);
  return socialVoiceDeafen(d);
}
/** Entra se estiver fora dessa conversa; sai se já estiver nela. */
export const toggleVoice = (conv: string) => (voiceConv() === conv ? leaveVoice() : joinVoice(conv));

/** Zera tudo (testes). */
export function resetVoice(): void {
  call.set(null);
  deaf.set(false);
  error.set(null);
  levels.clear();
}
