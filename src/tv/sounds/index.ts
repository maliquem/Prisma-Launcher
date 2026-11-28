/**
 * Sons da tela cheia (arquivos CC0, ver LICENSE.txt), pelo Web Audio. Vêm embutidos no pacote
 * (`?inline`): o CSP não deixa buscá-los com `fetch`.
 */
import { useEffect } from "react";
import { useSetting } from "../../data/queries";
import back from "./back.ogg?inline";
import close from "./close.ogg?inline";
import confirm from "./confirm.ogg?inline";
import error from "./error.ogg?inline";
import move from "./move.ogg?inline";
import open from "./open.ogg?inline";

export type Sound = "move" | "confirm" | "back" | "open" | "close" | "error";
const FILES: Record<Sound, string> = { move, confirm, back, open, close, error };

/** "false" desliga. */
export const SOUNDS_KEY = "tv.sounds";
/** 0 a 100. */
export const VOLUME_KEY = "tv.sounds.volume";
export const DEFAULT_VOLUME = 60;

export function parseVolume(v: string): number {
  const n = v.trim() === "" ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : DEFAULT_VOLUME;
}

let ctx: AudioContext | undefined;
let buffers: Promise<Map<string, AudioBuffer>> | undefined;

/** Decodifica tudo uma vez só. */
function load(ac: AudioContext) {
  buffers ??= Promise.all(
    Object.entries(FILES).map(async ([name, url]) => {
      const bin = atob(url.slice(url.indexOf(",") + 1));
      return [name, await ac.decodeAudioData(Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer)] as const;
    }),
  )
    .then((all) => new Map(all))
    .catch((e) => {
      buffers = undefined; // o próximo som tenta decodificar de novo
      throw e;
    });
  return buffers;
}

function context() {
  // Sem Web Audio (jsdom dos testes) não há som.
  if (typeof AudioContext === "undefined") return undefined;
  return (ctx ??= new AudioContext());
}

/** Toca já, em qualquer modo (o botão "Ouvir"). `volume` de 0 a 100. */
export async function playSound(name: Sound, volume: number) {
  const ac = context();
  if (!ac || volume <= 0) return;
  try {
    const buffer = (await load(ac)).get(name);
    if (!buffer) return;
    if (ac.state === "suspended") void ac.resume();
    const source = ac.createBufferSource();
    const gain = ac.createGain();
    source.buffer = buffer;
    gain.gain.value = volume / 100;
    source.connect(gain).connect(ac.destination);
    source.start();
  } catch (e) {
    console.warn("som não tocou", e);
  }
}

/** Direcional segurado, roda e mouse: no máximo um som de foco neste intervalo. */
export const MOVE_GAP_MS = 60;
/** Um aperto gera mais de um evento (A abre um menu): neste intervalo toca só o mais importante. */
export const SETTLE_MS = 30;
const RANK: Record<Sound, number> = { move: 0, back: 1, close: 2, confirm: 3, open: 4, error: 5 };

// `null`: fora da tela cheia ou com os sons desligados.
let level: number | null = null;
let queued: Sound | null = null;
let lastMove = -Infinity;

export function setTvSounds(volume: number | null) {
  level = volume;
  // Fora da tela cheia o áudio fica em pausa (sem fluxo aberto à toa); o Ouvir retoma sozinho.
  if (volume === null) return void ctx?.suspend?.().catch(() => {});
  const ac = context();
  if (!ac) return;
  void ac.resume?.().catch(() => {});
  void load(ac).catch(() => {});
}

/**
 * Abre o áudio e decodifica os sons antes da tela cheia: o 1º contexto do WebView2 demora a ficar pronto,
 * e criá-lo só ao entrar deixava a navegação muda nos primeiros segundos. Pronto, fica em pausa até a TV.
 */
export function warmSounds() {
  const ac = context();
  if (!ac) return;
  void load(ac)
    .then(() => (level === null ? ac.suspend?.() : undefined))
    .catch(() => {});
}

/** Pede um som da tela cheia; fora dela não faz nada. */
export function tvSound(name: Sound) {
  if (level === null) return;
  if (name === "move") {
    const now = performance.now();
    if (now - lastMove < MOVE_GAP_MS) return;
    lastMove = now;
  }
  if (queued === null) {
    setTimeout(() => {
      const next = queued;
      queued = null;
      if (next && level !== null) void playSound(next, level);
    }, SETTLE_MS);
  }
  if (queued === null || RANK[name] > RANK[queued]) queued = name;
}

/** Lê a escolha dos sons quando o app monta (a TV a encontra pronta) e aquece o áudio passados `delayMs`. */
export function useSoundsWarmup(delayMs: number) {
  const on = useSetting(SOUNDS_KEY, "true");
  useSetting(VOLUME_KEY, String(DEFAULT_VOLUME));
  const off = on.isPending || on.value === "false";
  useEffect(() => {
    if (off) return;
    const t = setTimeout(warmSounds, delayMs);
    return () => clearTimeout(t);
  }, [off, delayMs]);
}

/** Liga os sons enquanto a tela cheia está montada, com a escolha das Configurações. */
export function useTvSounds() {
  const on = useSetting(SOUNDS_KEY, "true");
  const volume = useSetting(VOLUME_KEY, String(DEFAULT_VOLUME));
  const value = on.isPending || on.value === "false" ? null : parseVolume(volume.value);
  useEffect(() => {
    setTvSounds(value);
    return () => setTvSounds(null);
  }, [value]);
}
