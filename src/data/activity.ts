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
  /** Atualização de conquistas em andamento (`null` parada). */
  achievements: { done: number; total: number } | null;
  /** Jogos em que a última atualização de conquistas falhou. */
  achievementsFailed: number;
  /** Atualização dos jogos comprados nas lojas em andamento. */
  storesRefreshing: boolean;
  /** Falhas da última atualização das lojas (código do erro por loja). */
  storeFailures: Partial<Record<SourceId, string>>;
  /** Download do Prisma na boas-vindas: bytes recebidos e total (0 = desconhecido). */
  prismaDownload: { got: number; total: number } | null;
}

const initial: ActivityState = {
  refreshing: false,
  importing: [],
  importFailures: {},
  importCounts: {},
  launchTimedOut: [],
  achievements: null,
  achievementsFailed: 0,
  storesRefreshing: false,
  storeFailures: {},
  prismaDownload: null,
};

let state: ActivityState = initial;
const listeners = new Set<() => void>();
/** Conta os eventos de início e fim de atualização; protege o retrato lido na abertura. */
let refreshSeq = 0;

export function getActivity(): ActivityState {
  return state;
}

export function updateActivity(f: (s: ActivityState) => ActivityState): void {
  state = f(state);
  listeners.forEach((l) => l());
}

export function resetActivity(): void {
  state = initial;
  refreshSeq = 0;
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

/** Aplica um evento de início ou fim de atualização. */
export function setRefreshing(on: boolean): void {
  refreshSeq += 1;
  updateActivity((s) =>
    on
      ? { ...s, refreshing: true, importFailures: {} }
      : { ...s, refreshing: false, importing: [] },
  );
}

/** Marca para `seedRefreshing`: tire antes de pedir o retrato ao núcleo. */
export function refreshMark(): number {
  return refreshSeq;
}

/**
 * Semeia "atualizando" com o retrato lido do núcleo na abertura. Se algum evento de início ou
 * fim chegou depois de `mark`, ele é mais novo que o retrato e vale no lugar dele: assim um
 * `refreshFinished` que chegue antes da resposta nunca deixa o estado preso em "ocupado".
 */
export function seedRefreshing(on: boolean, mark: number): void {
  if (mark !== refreshSeq || state.refreshing === on) return;
  updateActivity((s) => ({ ...s, refreshing: on }));
}
