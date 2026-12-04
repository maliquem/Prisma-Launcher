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

/** Fecha a Steam, roda o comando com ela fechada e abre de novo. `null` quando deu certo. */
async function steamRestart(cmd: string, args?: Record<string, unknown>): Promise<SteamRestartFail | null> {
  try {
    await invoke<void>(cmd, args);
    return null;
  } catch (e) {
    const m = isCommandError(e) ? String(e.params.message ?? "") : "";
    const why = (["game_running", "steam_still_open", "steam_not_found"] as const).find((k) => m.includes(k));
    if (why) return why;
    throw e;
  }
}

/** Desliga o overlay da Steam neste jogo. */
export const steamRestartOverlayOff = (id: number) => steamRestart("steam_restart_overlay_off", { id });
/** Configurações › Overlay: desliga o overlay geral da Steam já. */
export const steamRestartOverlayGlobal = () => steamRestart("steam_restart_overlay_global");

/** Lojas com overlay neste PC. `steam`: `null` sem Steam, senão se o overlay geral já está desligado. */
export interface StoreOverlays {
  steam: boolean | null;
  epic: boolean;
  gog: boolean;
  discord: boolean;
  nvidia: boolean;
}

/** Overlay do Prisma em todos os jogos, com o das lojas desligado de vez. */
export const overlayEverywhere = () => invoke<boolean>("overlay_everywhere");
export const setOverlayEverywhere = (on: boolean) => invoke<void>("set_overlay_everywhere", { on });
export const storeOverlays = () => invoke<StoreOverlays>("store_overlays");
/** Barra de Jogo do Windows desligada (gravação, botão do controle e Win+G). Também na boas-vindas. */
export const gameBarOff = () => invoke<boolean>("gamebar_off");
export const setGameBarOff = (off: boolean) => invoke<void>("set_gamebar_off", { off });

export const EVERYWHERE_QK = ["overlay-everywhere"] as const;
export const STORES_QK = ["store-overlays"] as const;
export const GAMEBAR_QK = ["gamebar-off"] as const;
export const SHORTCUT_QK = ["overlay-shortcut"] as const;

/** Atalho de teclado do overlay no formato do Rust (`shift+Tab`). */
export const overlayShortcut = () => invoke<string>("overlay_shortcut");
/** Troca o atalho; recusa com `overlay_shortcut_bad` ou `overlay_shortcut_taken`. Devolve o gravado. */
export const setOverlayShortcut = (keys: string) => invoke<string>("set_overlay_shortcut", { keys });

/** Atalho de um aperto de tecla (`KeyboardEvent`), no formato que o Rust lê; `null` sem modificador ou só modificador. */
export function shortcutOf(e: { code: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean }): string | null {
  if (/^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/.test(e.code)) return null;
  const mods = [e.shiftKey && "shift", e.ctrlKey && "control", e.altKey && "alt"].filter(Boolean);
  return mods.length ? [...mods, e.code].join("+") : null;
}

/** Texto do atalho para a tela: `shift+KeyA` → `Shift + A`. */
export function shortcutLabel(keys: string): string {
  const name: Record<string, string> = { shift: "Shift", control: "Ctrl", alt: "Alt", super: "Win" };
  return keys
    .split("+")
    .map((k) => name[k.toLowerCase()] ?? k.replace(/^Key|^Digit/, ""))
    .join(" + ");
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

/**
 * O overlay deste jogo: ligado?, ligar/desligar e a API gráfica vista (aviso do DirectX 9).
 * `everywhere`: ligado em todos pelas Configurações (o interruptor do jogo fica preso).
 */
export function useOverlayGame(gameId: number) {
  const qc = useQueryClient();
  const ids = useQuery({ queryKey: GAMES_QK, queryFn: overlayGames }).data ?? [];
  const everywhere = useQuery({ queryKey: EVERYWHERE_QK, queryFn: overlayEverywhere, staleTime: 30_000 }).data ?? false;
  const api = useQuery({ queryKey: ["graphics-api", gameId], queryFn: () => graphicsApi(gameId) }).data ?? null;
  async function set(on: boolean) {
    await setOverlayGame(gameId, on);
    await qc.invalidateQueries({ queryKey: GAMES_QK });
  }
  return { on: everywhere || ids.includes(gameId), everywhere, set, dx9: api === "dx9" };
}
