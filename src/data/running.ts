import { useSyncExternalStore } from "react";

// shortcut: só vê os jogos abertos depois que o Launcher subiu (vem dos eventos de sessão); um jogo
// aberto antes conta como fechado até a sessão terminar. Quando o núcleo expuser as sessões ativas, ler de lá.
const open = new Set<number>();
const subs = new Set<() => void>();
let version = 0;

/** `sessionStarted`/`sessionEnded`: o id é da loja (linha), não da entrada. */
export function setRunning(id: number, on: boolean): void {
  if (on === open.has(id)) return;
  if (on) open.add(id);
  else open.delete(id);
  version++;
  subs.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};

/** Algum dos ids (a entrada e as lojas dela) está com o jogo aberto agora. */
export const isRunning = (ids: readonly number[]): boolean => ids.some((id) => open.has(id));

/** `isRunning` que redesenha quando um jogo abre ou fecha. */
export function useRunning(ids: readonly number[]): boolean {
  useSyncExternalStore(subscribe, () => version);
  return isRunning(ids);
}
