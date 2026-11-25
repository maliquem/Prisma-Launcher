import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getSetting, setSetting } from "./api";
import { isCommandError } from "./errors";

/** Overlay dentro do jogo (Plano 11). */

/** Chave em `settings`: ids dos jogos com o overlay ligado (lista JSON). */
export const OVERLAY_GAMES_KEY = "overlay_games";
/** Jogos em que o aviso de janela/borderless já apareceu ao ligar. */
export const OVERLAY_WARNED_KEY = "overlay.warned";
/** A faixa do overlay da Steam já apareceu. */
export const OVERLAY_STEAM_BANNER_KEY = "overlay.steam_banner";

export interface OverlayOpen {
  gameId: number;
  /** Foto do jogo para o fundo borrado. */
  shot: string | null;
}

export function parseIds(v: string | null | undefined): number[] {
  try {
    const ids: unknown = JSON.parse(v ?? "[]");
    return Array.isArray(ids) ? ids.filter((n): n is number => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}

export async function overlayGames(): Promise<number[]> {
  return parseIds(await getSetting(OVERLAY_GAMES_KEY));
}

/** Liga ou desliga o overlay de um jogo. */
export async function setOverlayGame(gameId: number, on: boolean): Promise<number[]> {
  const ids = (await overlayGames()).filter((id) => id !== gameId);
  if (on) ids.push(gameId);
  await setSetting(OVERLAY_GAMES_KEY, JSON.stringify(ids));
  return ids;
}

/** Marca uma lista de ids (`overlay.warned`) e diz se o id já estava nela. */
export async function markOnce(key: string, gameId: number): Promise<boolean> {
  const ids = parseIds(await getSetting(key));
  if (ids.includes(gameId)) return true;
  await setSetting(key, JSON.stringify([...ids, gameId]));
  return false;
}

/** Por que o reinício da Steam foi recusado (a mensagem certa para cada caso). */
export type SteamRestartFail = "game_running" | "steam_still_open" | "steam_not_found";

/** Fecha a Steam, desliga o overlay dela no jogo e abre a Steam de novo. `null` quando deu certo. */
export async function steamRestartOverlayOff(id: number): Promise<SteamRestartFail | null> {
  try {
    await invoke<void>("steam_restart_overlay_off", { id });
    return null;
  } catch (e) {
    const m = isCommandError(e) ? String(e.params.message ?? "") : "";
    const why = (["game_running", "steam_still_open", "steam_not_found"] as const).find((k) => m.includes(k));
    if (why) return why;
    throw e;
  }
}

export const graphicsApi = (id: number) => invoke<string | null>("game_graphics_api", { id });
export const overlayCurrent = () => invoke<OverlayOpen | null>("overlay_current");
export const overlayClose = () => invoke<void>("overlay_close");
/** `tv`: aberto pela tela cheia (B fecha, LB/RB andam no histórico). */
export const overlayBrowser = (url: string, rect: { x: number; y: number; w: number; h: number }, tv = false) =>
  invoke<void>("overlay_browser", { url, ...rect, tv });
export const overlayBrowserGo = (action: "back" | "forward" | "reload" | "focus") =>
  invoke<void>("overlay_browser_go", { action });
export const overlayBrowserClose = () => invoke<void>("overlay_browser_close");

/** Avisos da janela do overlay: abrir (com o jogo) e fechar (animar e então `overlayClose`). */
export function useOverlayEvents(onOpen: (o: OverlayOpen) => void, onClose: () => void) {
  const cb = useRef({ onOpen, onClose });
  cb.current = { onOpen, onClose };
  useEffect(() => {
    const offs = [
      listen<OverlayOpen>("overlay-open", (e) => cb.current.onOpen(e.payload)),
      listen("overlay-close", () => cb.current.onClose()),
    ];
    // A janela recém-criada pode ter perdido o primeiro aviso.
    overlayCurrent()
      .then((o) => o && cb.current.onOpen(o))
      .catch(() => undefined);
    return () => offs.forEach((p) => void p.then((f) => f()).catch(() => undefined));
  }, []);
}

/** LB/RB apertados com o navegador em foco (`prev` ou `next`): o launcher devolve o foco ao overlay. */
export function useOverlayPad(onPad: (action: string) => void) {
  useEvent("overlay-pad", onPad);
}

/** Quem aponta no overlay: `true` o cursor do analógico (o A clica nele), `false` o foco do direcional. */
export function useOverlayStick(onStick: (on: boolean) => void) {
  useEvent("overlay-stick", onStick);
}

/** Tela cheia: o navegador fechou pelo B do controle (o B vai à página, não à tela). */
export function useTvBrowserClosed(onClosed: () => void) {
  useEvent("tv-browser-closed", onClosed);
}

/** Tela cheia: endereço da página que acabou de carregar no navegador. */
export function useTvBrowserUrl(onUrl: (url: string) => void) {
  useEvent("tv-browser-url", onUrl);
}

function useEvent<T>(name: string, on: (payload: T) => void) {
  const cb = useRef(on);
  cb.current = on;
  useEffect(() => {
    const off = listen<T>(name, (e) => cb.current(e.payload)).catch(() => undefined);
    return () => void off.then((f) => f?.()).catch(() => undefined);
  }, [name]);
}

/** Na janela principal: o overlay não abriu porque o jogo estava em tela cheia exclusiva. */
export function useOverlayBlocked(onBlocked: (gameId: number) => void) {
  const cb = useRef(onBlocked);
  cb.current = onBlocked;
  useEffect(() => {
    const off = listen<number>("overlay-blocked", (e) => cb.current(e.payload)).catch(() => undefined);
    return () => void off.then((f) => f?.()).catch(() => undefined);
  }, []);
}

const GAMES_QK = ["overlay-games"] as const;

/** O overlay deste jogo: ligado?, ligar/desligar e a API gráfica vista (aviso do DirectX 9). */
export function useOverlayGame(gameId: number) {
  const qc = useQueryClient();
  const ids = useQuery({ queryKey: GAMES_QK, queryFn: overlayGames }).data ?? [];
  const api = useQuery({ queryKey: ["graphics-api", gameId], queryFn: () => graphicsApi(gameId) }).data ?? null;
  async function set(on: boolean) {
    await setOverlayGame(gameId, on);
    await qc.invalidateQueries({ queryKey: GAMES_QK });
  }
  return { on: ids.includes(gameId), set, dx9: api === "dx9" };
}
