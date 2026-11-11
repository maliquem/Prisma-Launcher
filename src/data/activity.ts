import { useSyncExternalStore } from "react";
import type { SourceId } from "./types";

/** Estado de atividade em segundo plano, lido pela barra de status e pelos avisos. */
export interface ActivityState {
  refreshing: boolean;
  /** Fontes importando agora. */
  importing: SourceId[];
  /** Falhas de importação da atualização atual (código do erro por fonte). */
  importFailures: Partial<Record<SourceId, string>>;
  /** Última contagem importada por fonte. */
  importCounts: Partial<Record<SourceId, number>>;
  /** Jogos cujo lançamento passou do tempo sem o processo aparecer. */
  launchTimedOut: number[];
}

const initial: ActivityState = {
  refreshing: false,
  importing: [],
  importFailures: {},
  importCounts: {},
  launchTimedOut: [],
};

let state: ActivityState = initial;
const listeners = new Set<() => void>();

export function getActivity(): ActivityState {
  return state;
}

export function updateActivity(f: (s: ActivityState) => ActivityState): void {
  state = f(state);
  listeners.forEach((l) => l());
}

export function resetActivity(): void {
  state = initial;
  listeners.forEach((l) => l());
}

export function subscribeActivity(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useActivity(): ActivityState {
  return useSyncExternalStore(subscribeActivity, getActivity, getActivity);
}

export function dismissLaunchTimeout(gameId: number): void {
  updateActivity((s) => ({
    ...s,
    launchTimedOut: s.launchTimedOut.filter((g) => g !== gameId),
  }));
}
